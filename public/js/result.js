import { orderArtwork, bindArtworkDownloads } from '/js/order-artwork.js';
import { orderProgress } from '/js/order-progress.js';
import { api, businessDays, escapeHtml, getSession, loginPath, paymentLabel, readCart, safeCheckoutUrl, writeCart } from '/js/app.js';

const status = document.getElementById('resultStatus');
const details = document.getElementById('orderDetails');
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const params = new URLSearchParams(location.search);
const orderId = params.get('order_id');
const rawPayment = params.get('payment_id') || params.get('collection_id');
const paymentId = /^\d{1,24}$/.test(rawPayment || '') ? rawPayment : undefined;
const endpoint = `/api/orders/${encodeURIComponent(orderId || '')}`;

function returnPath() {
  const query = new URLSearchParams({ order_id: orderId });
  if (paymentId) query.set('payment_id', paymentId);
  return `/pages/resultado.html?${query}`;
}

function clearPurchasedCart() {
  const key = `artize_checkout_cart:${orderId}`;
  const snapshot = JSON.parse(sessionStorage.getItem(key) || 'null');
  if (!snapshot || snapshot.userId !== getSession()?.user?.id) return;
  const current = readCart().map(({ productId, quantity, variationId, sizeId, personalization }) => ({ productId, quantity, variationId, sizeId, personalization }));
  if (JSON.stringify(current) === JSON.stringify(snapshot.items)) writeCart([]);
  sessionStorage.removeItem(key);
}

function showOrder(order) {
  const approved = order.paymentStatus === 'approved' && order.paymentVerified;
  status.className = `feedback ${approved ? 'success' : 'info'}`;
  status.textContent = order.paymentStatus === 'approved' && !approved ? 'Confirmação do pagamento pendente' : paymentLabel(order.paymentStatus);
  const checkoutUrl = safeCheckoutUrl(order.checkoutUrl);
  const address = order.shipping?.address;
  const addressLabel = address && [address.street, address.number, address.district, address.city,
    address.state, order.shipping.cep, address.complement].filter(Boolean).join(', ');
  details.innerHTML = `<article class="order-card">
    <header><strong>Pedido ${escapeHtml(order.id.slice(0, 8))}</strong></header>
    <div class="order-meta">
      ${order.discount ? `<div><strong>Desconto</strong><div>${escapeHtml(order.couponCode)} · − ${BRL.format(order.discount)}</div></div>` : ''}
      <div><strong>Total</strong><div>${BRL.format(order.total)}</div></div>
      <div><strong>Itens</strong><div>${escapeHtml(order.items.map(item => `${item.quantity}x ${item.name}`).join(', '))}</div></div>
      ${order.productionDays ? `<div><strong>Prazo de confecção</strong><div>Até ${businessDays(order.productionDays)} após o pagamento</div></div>` : ''}
      <div><strong>Frete</strong><div>${escapeHtml(order.shipping?.label || '—')}</div></div>
      ${addressLabel ? `<div><strong>Endereço</strong><div>${escapeHtml(addressLabel)}</div></div>` : ''}
      <div><strong>Pagamento</strong><div>${escapeHtml(order.paymentId || '—')}</div></div>
    </div>
    ${orderProgress(order)}
    ${orderArtwork(order)}
    <div class="toolbar">
      ${checkoutUrl ? `<a class="primary-btn" href="${escapeHtml(checkoutUrl)}">Ir ao pagamento</a>` : ''}
      ${order.whatsappUrl ? `<a class="primary-btn" href="${escapeHtml(order.whatsappUrl)}" target="_blank" rel="noopener">Notificar vendedor</a>` : ''}
      ${approved ? '' : `<button class="ghost-btn" type="button" id="refreshPayment">Atualizar pagamento</button>`}
    </div></article>`;
  details.querySelector('#refreshPayment')?.addEventListener('click', refresh);
  bindArtworkDownloads(details, status);
  if (approved) {
    clearPurchasedCart();
    localStorage.setItem('artize_payment_refresh', String(Date.now()));
  }
}

async function refresh() {
  const button = details.querySelector('#refreshPayment');
  if (button) button.disabled = true;
  try {
    const response = await api(`${endpoint}/sync-payment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId })
    });
    showOrder(response.order);
  } catch (error) {
    if (error.status === 401) return location.assign(loginPath(returnPath()));
    try { showOrder(await api(endpoint)); }
    catch (readError) {
      if (readError.status === 401) return location.assign(loginPath(returnPath()));
    }
    status.className = 'feedback error';
    status.textContent = error.message;
  } finally {
    if (button) button.disabled = false;
  }
}

if (!/^[a-f0-9-]{36}$/i.test(orderId || '')) {
  status.className = 'feedback error';
  status.textContent = 'Pedido não identificado no retorno.';
} else if (!getSession()) {
  location.assign(loginPath(returnPath()));
} else {
  refresh();
}
