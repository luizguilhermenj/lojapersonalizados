import { orderStatusMessage } from '../public/js/order-status-message.js';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function createOrderConfirmation(options) {
  return createOrderEmail(options, 'confirmation', (order, baseUrl) => ({
    to: [order.customer.email],
    subject: `Pagamento confirmado · Artize #${order.id.slice(0, 8)}`,
    text: [
      `Recebemos o pagamento do pedido #${order.id.slice(0, 8)}.`,
      ...order.items.map(item => `${item.quantity} × ${item.name}`),
      `Total: ${BRL.format(order.total)}`,
      `Entrega: ${order.shipping.label}`,
      `Acompanhe o pedido na sua conta: ${baseUrl}/pages/resultado.html?order_id=${order.id}`
    ].join('\n')
  }));
}

export function createSaleNotification(options) {
  const recipient = options.to?.trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return null;
  return createOrderEmail(options, 'sale-notification', (order, baseUrl) => {
    const { shipping, customer } = order;
    const address = shipping.address;
    const destination = address && [
      [address.street, address.number, address.complement].filter(Boolean).join(', '),
      [address.district, address.city, address.state, shipping.cep].filter(Boolean).join(' · ')
    ].filter(Boolean).join(' — ');
    return {
      to: [recipient],
      subject: `Venda aprovada · Artize #${order.id.slice(0, 8)}`,
      text: [
        `Pedido: ${order.id}`,
        `Cliente: ${customer.name} <${customer.email}>`,
        customer.phone && `Telefone / WhatsApp: +${customer.phone}`,
        `Pagamento Mercado Pago: ${order.paymentId}`,
        order.paidAt && `Aprovado em: ${new Intl.DateTimeFormat('pt-BR', {
          dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
        }).format(new Date(order.paidAt))}`,
        '',
        'Itens do pedido',
        ...order.items.map(item => [
          `${item.quantity} × ${item.name} · ${BRL.format(item.unitPrice)} por unidade`,
          `Produto: ${item.productId}`,
          item.variationId && `Arte: ${item.variationId}`,
          item.personalization && 'Arquivo privado disponível no painel'
        ].filter(Boolean).join(' · ')),
        '',
        `Subtotal: ${BRL.format(order.subtotal)}`,
        `Desconto: ${BRL.format(order.discount ?? 0)}${order.couponCode ? ` (${order.couponCode})` : ''}`,
        `Entrega: ${shipping.label} · ${BRL.format(shipping.price)}`,
        destination && `Endereço: ${destination}`,
        order.productionDays != null && `Confecção: ${order.productionDays} dia(s) útil(eis)`,
        `Total pago: ${BRL.format(order.total)}`,
        '',
        `Painel administrativo: ${baseUrl}/pages/admin.html`
      ].filter(line => line !== false && line != null).join('\n')
    };
  });
}

export function createOrderStatusNotification(options) {
  return createOrderEmail(options, 'status', (order, baseUrl) => ({
    to: [order.customer.email],
    ...orderStatusMessage(order, baseUrl)
  }));
}

function createOrderEmail({ apiKey, from, baseUrl, fetcher = fetch }, kind, message) {
  if (!apiKey || !from || !baseUrl.startsWith('https://')) return null;
  return async (order, eventId = order.id) => {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `artize-${kind}-${eventId}`
      },
      body: JSON.stringify({ from, ...message(order, baseUrl) })
    });
    if (!response.ok) throw new Error('Falha ao enviar confirmação.');
  };
}
