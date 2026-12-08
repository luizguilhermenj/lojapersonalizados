import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrderConfirmation, createSaleNotification, createOrderStatusNotification } from '../lib/order-confirmation.js';

test('envia confirmação com chave idempotente e link do pedido, sem endereço de entrega', async () => {
  const options = {
    apiKey: 'mock-key', from: 'Artize <pedidos@example.test>', baseUrl: 'https://shop.example.test',
    fetcher: async (url, request) => {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(request.headers['Idempotency-Key'], 'artize-confirmation-pedido-teste');
      const mail = JSON.parse(request.body);
      assert.deepEqual(mail.to, ['cliente@example.test']);
      assert.match(mail.text, /2 × Caneca/);
      assert.match(mail.text, /https:\/\/shop.example.test\/pages\/resultado.html\?order_id=pedido-teste/);
      assert.ok(!mail.text.includes('Endereço privado'));
      return { ok: true };
    }
  };
  const order = {
    id: 'pedido-teste', customer: { email: 'cliente@example.test' }, total: 80,
    items: [{ name: 'Caneca', quantity: 2 }], shipping: { label: 'PAC', address: { street: 'Endereço privado' } }
  };
  assert.equal(createOrderConfirmation({ ...options, baseUrl: 'http://localhost' }), null);
  assert.equal(createOrderConfirmation({ ...options, apiKey: '' }), null);
  await createOrderConfirmation(options)(order);
  await assert.rejects(createOrderConfirmation({ ...options, fetcher: async () => ({ ok: false }) })(order), /Falha/);
});

test('envia aviso interno com valores, personalização e dados de entrega', async () => {
  const send = createSaleNotification({
    apiKey: 'mock-key', from: 'Artize <pedidos@example.test>', baseUrl: 'https://shop.example.test',
    to: 'artizepersonalizados@gmail.com',
    fetcher: async (_url, request) => {
      assert.equal(request.headers['Idempotency-Key'], 'artize-sale-notification-pedido-teste');
      const mail = JSON.parse(request.body);
      assert.deepEqual(mail.to, ['artizepersonalizados@gmail.com']);
      for (const fragment of ['Cliente Teste', 'Rua Teste', '9001', 'TESTE10', 'Marca da arte', 'Arquivo privado', '39,90', 'admin.html']) {
        assert.ok(mail.text.includes(fragment), fragment);
      }
      return { ok: true };
    }
  });
  await send({
    id: 'pedido-teste', customer: { name: 'Cliente Teste', email: 'cliente@example.test' },
    items: [{ name: 'Caneca · Marca da arte', productId: 'caneca-chopp', quantity: 1, unitPrice: 39.9, personalization: { uploadId: 'arte-privada' } }],
    subtotal: 39.9, discount: 10, couponCode: 'TESTE10', total: 39.9, paymentId: '9001',
    paidAt: '2026-12-07T21:00:00Z', productionDays: 3,
    shipping: { label: 'PAC', price: 10, address: { street: 'Rua Teste', number: '12', city: 'Londrina', state: 'PR' } }
  });
});

test('avisa a nova etapa de retirada com chave única para a mudança', async () => {
  const send = createOrderStatusNotification({
    apiKey: 'mock-key', from: 'Artize <pedidos@example.test>', baseUrl: 'https://shop.example.test',
    fetcher: async (_url, request) => {
      assert.equal(request.headers['Idempotency-Key'], 'artize-status-mudanca-1');
      const mail = JSON.parse(request.body);
      assert.deepEqual(mail.to, ['cliente@example.test']);
      assert.match(mail.text, /Pronto para retirada/);
      assert.match(mail.text, /order_id=pedido-teste/);
      return { ok: true };
    }
  });
  await send({
    id: 'pedido-teste', customer: { name: 'Cliente', email: 'cliente@example.test' },
    orderStatus: 'enviado', shipping: { id: 'pickup' }
  }, 'mudanca-1');
});
