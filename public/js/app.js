import { initNavigation } from '/js/navigation.js';
const storageKeys={cart:'artize_cart_v1',session:'artize_session_v1'};
function cartKey() {
  const userId = getSession()?.user?.id;
  return userId ? `${storageKeys.cart}:${userId}` : storageKeys.cart;
}
function readStoredCart(key) {
  try {
    const cart = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(cart) ? cart.filter(item => typeof item?.productId === 'string'
      && Number.isInteger(item.quantity) && item.quantity > 0 && Number.isFinite(item.price)) : [];
  } catch { return []; }
}
export function readCart() { return readStoredCart(cartKey()); }
export function isCartStorageEvent(event) {
  return event.key === null || event.key === storageKeys.session || event.key === cartKey();
}
const isStudioPreview = () => window.parent !== window && new URLSearchParams(location.search).get('studioPreview') === '1';

function mergeGuestCart() {
  const key = cartKey();
  if (isStudioPreview() || key === storageKeys.cart) return;
  const guest = readStoredCart(storageKeys.cart);
  if (!guest.length) return;
  const cart = readStoredCart(key);
  const remaining = [];
  let units = cart.reduce((sum, item) => sum + item.quantity, 0);
  for (const item of guest) {
    const existing = cart.find(row => (row.cartKey || row.productId) === (item.cartKey || item.productId));
    const moved = existing || cart.length < 50 ? Math.min(item.quantity, Math.max(0, 100 - units)) : 0;
    if (moved) {
      if (existing) existing.quantity += moved;
      else cart.push({ ...item, quantity: moved });
      units += moved;
    }
    if (moved < item.quantity) remaining.push({ ...item, quantity: item.quantity - moved });
  }
  localStorage.setItem(key, JSON.stringify(cart));
  if (remaining.length) localStorage.setItem(storageKeys.cart, JSON.stringify(remaining));
  else localStorage.removeItem(storageKeys.cart);
}

const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => htmlEntities[char]);
export const businessDays = days => days === 1 ? '1 dia útil' : `${days} dias úteis`;
export const loginPath = destination => `/pages/login.html?next=${encodeURIComponent(destination)}`;
export function safeCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)mercadopago\.com(\.br)?$/.test(url.hostname) && !url.username && !url.password
      ? url.href : '';
  } catch { return ''; }
}
const paymentLabels = Object.assign(Object.create(null), {
  approved: 'Pagamento aprovado', pending: 'Aguardando pagamento', in_process: 'Pagamento em análise',
  authorized: 'Pagamento autorizado', rejected: 'Pagamento recusado', cancelled: 'Pagamento cancelado',
  refunded: 'Pagamento estornado', charged_back: 'Pagamento contestado', in_mediation: 'Pagamento em mediação'
});
export const paymentLabel = status => paymentLabels[status] || 'Pagamento a confirmar';
export function writeCart(items) {
  if (isStudioPreview()) return false;
  localStorage.setItem(cartKey(), JSON.stringify(items));
  updateCartBadge();
  return true;
}
export function addToCart(item){
  const cart=readCart();
  const cartKey=item.cartKey||item.productId;
  const existing=cart.find(p=>(p.cartKey||p.productId)===cartKey);
  const quantity = item.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) return false;
  if ((!existing && cart.length >= 50) || cart.reduce((sum, row) => sum + row.quantity, 0) + quantity > 100) return false;
  if (existing) existing.quantity += quantity;
  else cart.push({ ...item, cartKey, quantity });
  return writeCart(cart);
}
export function removeFromCart(cartKey){writeCart(readCart().filter(item=>(item.cartKey||item.productId)!==cartKey))}
let floatingCart;
export function updateCartBadge() {
  const quantity = readCart().reduce((sum, item) => sum + item.quantity, 0);
  const label = `Carrinho, ${quantity} ${quantity === 1 ? 'item' : 'itens'}`;
  const badge = document.getElementById('cartCountBadge');
  if (badge) {
    badge.textContent = quantity;
    badge.closest('a')?.setAttribute('aria-label', label);
  }
  if (isStudioPreview()) return;
  if (!floatingCart && quantity) {
    floatingCart = document.createElement('a');
    floatingCart.className = 'floating-cart primary-btn';
    floatingCart.href = '/pages/carrinho.html';
    floatingCart.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2.5 4h2.8l2.1 9.6a2 2 0 0 0 2 1.6h8.4a2 2 0 0 0 2-1.6L21 7H6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="17.5" cy="19.5" r="1.4"/></svg><span aria-hidden="true"></span>';
    document.body.append(floatingCart);
  }
  document.body.classList.toggle('has-floating-cart', Boolean(quantity));
  if (floatingCart) {
    floatingCart.hidden = !quantity;
    floatingCart.setAttribute('aria-label', label);
    floatingCart.querySelector('span').textContent = quantity;
  }
}
export function getSession(){try{return JSON.parse(localStorage.getItem(storageKeys.session)||'null')}catch{return null}}
const isArtizeAdmin = user => user?.role === 'admin' && user.email?.toLowerCase() === 'artizepersonalizados@gmail.com';
export function getDashboardPath() {
  return isArtizeAdmin(getSession()?.user) ? '/pages/admin.html' : '/pages/pedidos.html';
}
export function setSession(session) {
  localStorage.setItem(storageKeys.session, JSON.stringify(session));
  mergeGuestCart();
  updateCartBadge();
  updateAccountLinks();
}
export function clearSession() {
  localStorage.removeItem(storageKeys.session);
  updateCartBadge();
  updateAccountLinks();
}
export function authHeaders(extra={}){const session=getSession(); return {...extra, ...(session?.token?{Authorization:`Bearer ${session.token}`}:{})}}
export async function api(url, options={}){const headers=authHeaders(options.headers||{}); const response=await fetch(url,{...options,headers}); const text=await response.text(); let data={}; try{data=text?JSON.parse(text):{}}catch{data={raw:text}} if(!response.ok) {
  if (response.status === 401 && !url.startsWith('/api/auth/')) clearSession();
  throw Object.assign(new Error(data.error || data.details || 'Erro na requisição'), { status: response.status, code: data.code });
} return data}
let accountRevision = 0;
export function updateAccountLinks(){
  const revision = ++accountRevision;
  const session=getSession();
  const adminLink = document.getElementById('adminPanelLink');
  if (adminLink) adminLink.hidden = true;
  if (session?.token && isArtizeAdmin(session.user)) {
    api('/api/auth/me', { cache: 'no-store' }).then(({ user }) => {
      if (revision !== accountRevision || session.token !== getSession()?.token || !isArtizeAdmin(user)) return;
      if (adminLink) adminLink.hidden = false;
      if (accountLink) accountLink.href = '/pages/admin.html';
    }).catch(() => {});
  }
  const accountLink=document.getElementById('accountLink');
  if(accountLink){accountLink.textContent=session?`Olá, ${session.user.name.split(' ')[0]}`:'Entrar na minha conta';accountLink.href=session?'/pages/pedidos.html':'/pages/login.html';}
  const miniUserArea=document.getElementById('miniUserArea');
  if(miniUserArea){
    miniUserArea.replaceChildren();
    if(session){
      const name=document.createElement('span');name.textContent=session.user.name;
      const button=document.createElement('button');button.id='logoutMini';button.className='ghost-btn';button.type='button';button.textContent='Sair';
      button.onclick=async()=>{button.disabled=true;await api('/api/auth/logout',{method:'POST'}).catch(()=>{});clearSession();location.href='/pages/login.html';};miniUserArea.append(name,button);
    }else{const link=document.createElement('a');link.className='ghost-btn';link.href='/pages/login.html';link.textContent='Entrar ou criar conta';miniUserArea.append(link);}
  }
}
if (!localStorage.getItem(cartKey())) mergeGuestCart();
updateCartBadge();
updateAccountLinks();
initNavigation();
window.addEventListener('storage', event => {
  if (isCartStorageEvent(event)) updateCartBadge();
  if (event.key === storageKeys.session || event.key === null) updateAccountLinks();
});
window.addEventListener('pageshow', event => {
  updateCartBadge();
  if (event.persisted) updateAccountLinks();
});
