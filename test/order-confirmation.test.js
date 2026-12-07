import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrderConfirmation } from '../lib/order-confirmation.js';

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
