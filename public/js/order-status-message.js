export function orderStatusMessage(order, baseUrl) {
  const pickup = order.shipping?.id === 'pickup';
  const labels = {
    aguardando_pagamento: 'Aguardando pagamento',
    aguardando_processamento: 'Em preparação',
    em_producao: 'Em produção',
    enviado: pickup ? 'Pronto para retirada' : 'Enviado',
    entregue: pickup ? 'Retirado' : 'Entregue',
    cancelado: 'Cancelado'
  };
  const number = order.id.slice(0, 8);
  const status = labels[order.orderStatus] ?? 'Atualizado';
  const tracking = /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(order.trackingCode ?? '') ? order.trackingCode : null;
  return {
    subject: `Pedido #${number} · ${status} · Artize`,
    text: [
      `Olá, ${order.customer?.name || 'cliente'}!`,
      `Seu pedido #${number} na Artize está com a etapa: ${status}.`,
      tracking && `Rastreio dos Correios: ${tracking}`,
      `Acompanhe o pedido na sua conta: ${baseUrl}/pages/resultado.html?order_id=${encodeURIComponent(order.id)}`
    ].filter(Boolean).join('\n')
  };
}
