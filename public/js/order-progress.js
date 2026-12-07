import { escapeHtml } from '/js/app.js';

const steps = [
  ['aguardando_pagamento', 'Pagamento'],
  ['aguardando_processamento', 'Preparação'],
  ['em_producao', 'Produção'],
  ['enviado', 'Enviado'],
  ['entregue', 'Entregue']
];

export function orderProgress(order) {
  const pickup = order.shipping?.id === 'pickup';
  const status = order.paymentStatus === 'approved' && !order.paymentVerified ? 'aguardando_pagamento' : order.orderStatus;
  const progress = steps.findIndex(([id]) => id === status);
  const onHold = ['refunded', 'charged_back', 'in_mediation'].includes(order.paymentStatus);
  if (onHold) return '<p>Confira a situação do pagamento antes de acompanhar o envio.</p>';
  if (order.orderStatus === 'cancelado') return '<p>Pedido cancelado.</p>';
  const tracking = order.trackingCode && /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(order.trackingCode);
  return `<ol class="order-progress" aria-label="Andamento do pedido">${steps.map(([id, text], index) => {
    const label = pickup && id === 'enviado' ? 'Pronto para retirada' : pickup && id === 'entregue' ? 'Retirado' : text;
    return `<li${index === progress ? ' aria-current="step"' : ''}>${index < progress ? '✓ ' : ''}${label}</li>`;
  }).join('')}</ol>
  ${tracking ? `<p>Rastreio <strong>${escapeHtml(order.trackingCode)}</strong> · <a href="https://rastreamento.correios.com.br/app/index.php" target="_blank" rel="noopener">Consultar nos Correios</a></p>` : ''}`;
}
