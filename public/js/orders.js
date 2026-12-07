import { api, escapeHtml, getSession, loginPath, paymentLabel, safeCheckoutUrl } from '/js/app.js';

const list = document.getElementById('ordersList');
const feedback = document.getElementById('ordersFeedback');
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
let loading = false;

function orderCard(order) {
  const paymentStatus = escapeHtml(order.paymentStatus || 'pending');
  const orderStatus = escapeHtml(String(order.orderStatus || 'aguardando_pagamento').replaceAll('_', ' '));
  const checkoutUrl = safeCheckoutUrl(order.checkoutUrl);
  const paymentText = order.paymentStatus === 'approved' && !order.paymentVerified
    ? 'Confirmação do pagamento pendente' : paymentLabel(order.paymentStatus);
  return `<article class="order-card"><header>
    <div><strong>Pedido ${escapeHtml(order.id.slice(0, 8))}</strong><div class="feedback">${new Date(order.createdAt).toLocaleString('pt-BR')}</div></div>
    <div><span class="status-pill status-${paymentStatus}">${paymentText}</span></div>
    </header><div class="order-meta">
      <div><strong>Total</strong><div>${BRL.format(order.total)}</div></div>
      <div><strong>Frete</strong><div>${escapeHtml(order.shipping?.label || '—')} • ${BRL.format(order.shipping?.price || 0)}</div></div>
      <div><strong>Itens</strong><div>${escapeHtml(order.items.map(item => `${item.quantity}x ${item.name}`).join(', '))}</div></div>
      <div><strong>Andamento</strong><div>${orderStatus}</div></div>
    </div><div class="toolbar">
      <a class="ghost-btn" href="/pages/resultado.html?order_id=${encodeURIComponent(order.id)}">Ver pedido e pagamento</a>
      ${checkoutUrl ? `<a class="primary-btn" href="${escapeHtml(checkoutUrl)}">Ir ao pagamento</a>` : ''}
      ${order.whatsappUrl ? `<a class="ghost-btn" href="${escapeHtml(order.whatsappUrl)}" target="_blank" rel="noopener">Notificar vendedor</a>` : ''}
    </div></article>`;
}

async function render() {
  if (loading) return;
  const session = getSession();
  if (!session) return location.assign('/pages/login.html');
  if (session.user?.role === 'admin') document.getElementById('adminShortcut')?.classList.remove('hidden');
  loading = true;
  try {
    const orders = await api('/api/orders/my');
    feedback.textContent = '';
    list.innerHTML = orders.length ? orders.map(orderCard).join('') : '<p class="feedback">Você ainda não possui pedidos.</p>';
  } catch (error) {
    if (error.status === 401) return location.assign(loginPath('/pages/pedidos.html'));
    feedback.className = 'feedback error';
    feedback.textContent = error.message;
  } finally {
    loading = false;
  }
}
window.addEventListener('focus', render);
window.addEventListener('storage', event => { if (event.key === 'artize_payment_refresh') render(); });
setInterval(() => { if (document.visibilityState === 'visible') render(); }, 15000);
render();
