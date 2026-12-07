const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function createOrderConfirmation({ apiKey, from, baseUrl, fetcher = fetch }) {
  if (!apiKey || !from || !baseUrl.startsWith('https://')) return null;

  return async order => {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `artize-confirmation-${order.id}`
      },
      body: JSON.stringify({
        from, to: [order.customer.email],
        subject: `Pagamento confirmado · Artize #${order.id.slice(0, 8)}`,
        text: [
          `Recebemos o pagamento do pedido #${order.id.slice(0, 8)}.`,
          ...order.items.map(item => `${item.quantity} × ${item.name}`),
          `Total: ${BRL.format(order.total)}`,
          `Entrega: ${order.shipping.label}`,
          `Acompanhe o pedido na sua conta: ${baseUrl}/pages/resultado.html?order_id=${order.id}`
        ].join('\n')
      })
    });
    if (!response.ok) throw new Error('Falha ao enviar confirmação.');
  };
}
