import { initNavigation } from '/js/navigation.js';
const storageKeys={cart:'artize_cart_v1',session:'artize_session_v1'};
export function readCart() {
  try {
    const cart = JSON.parse(localStorage.getItem(storageKeys.cart) || '[]');
    return Array.isArray(cart) ? cart.filter(item => typeof item?.productId === 'string'
      && Number.isInteger(item.quantity) && item.quantity > 0 && Number.isFinite(item.price)) : [];
  } catch { return []; }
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
export function writeCart(items){if (window.parent !== window && new URLSearchParams(location.search).get('studioPreview') === '1') return;localStorage.setItem(storageKeys.cart,JSON.stringify(items)); updateCartBadge();}
export function addToCart(item){
  const cart=readCart();
  const cartKey=item.cartKey||item.productId;
  const existing=cart.find(p=>(p.cartKey||p.productId)===cartKey);
  const quantity = item.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1) return false;
  if ((!existing && cart.length >= 50) || cart.reduce((sum, row) => sum + row.quantity, 0) + quantity > 100) return false;
  if (existing) existing.quantity += quantity;
  else cart.push({ ...item, cartKey, quantity });
  writeCart(cart);
  return true;
}
export function removeFromCart(cartKey){writeCart(readCart().filter(item=>(item.cartKey||item.productId)!==cartKey))}
export function updateCartBadge(){const badge=document.getElementById('cartCountBadge'); if(!badge) return; const qty=readCart().reduce((sum,item)=>sum+item.quantity,0); badge.textContent=qty; badge.closest('a')?.setAttribute('aria-label',`Carrinho, ${qty} ${qty===1?'item':'itens'}`)}
export function getSession(){try{return JSON.parse(localStorage.getItem(storageKeys.session)||'null')}catch{return null}}
export function getDashboardPath(){const session=getSession(); return session?.user?.role==='admin'?'/pages/admin.html':'/pages/pedidos.html'}
export function setSession(session){localStorage.setItem(storageKeys.session,JSON.stringify(session)); updateAccountLinks()}
export function clearSession(){localStorage.removeItem(storageKeys.session); updateAccountLinks()}
export function authHeaders(extra={}){const session=getSession(); return {...extra, ...(session?.token?{Authorization:`Bearer ${session.token}`}:{})}}
export async function api(url, options={}){const headers=authHeaders(options.headers||{}); const response=await fetch(url,{...options,headers}); const text=await response.text(); let data={}; try{data=text?JSON.parse(text):{}}catch{data={raw:text}} if(!response.ok) {
  if (response.status === 401 && !url.startsWith('/api/auth/')) clearSession();
  throw Object.assign(new Error(data.error || data.details || 'Erro na requisição'), { status: response.status, code: data.code });
} return data}
export function updateAccountLinks(){
  const session=getSession();const dashboardPath=getDashboardPath();
  const accountLink=document.getElementById('accountLink');
  if(accountLink){accountLink.textContent=session?`Olá, ${session.user.name.split(' ')[0]}`:'Entrar na minha conta';accountLink.href=session?dashboardPath:'/pages/login.html';}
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
updateCartBadge(); updateAccountLinks(); initNavigation();
