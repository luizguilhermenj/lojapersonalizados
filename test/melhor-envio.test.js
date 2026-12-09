import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createMelhorEnvio } from '../lib/melhor-envio.js';
import { packCart } from '../lib/correios-shipping.js';

const sandbox = 'https://sandbox.melhorenvio.com.br';
const env = {
  MELHOR_ENVIO_ENABLED: 'true', MELHOR_ENVIO_ENV: 'sandbox',
  MELHOR_ENVIO_CLIENT_ID: 'fixture', MELHOR_ENVIO_CLIENT_SECRET: 'secret-fixture',
  MELHOR_ENVIO_REDIRECT_URI: 'https://artize.example/api/melhor-envio/callback'
};

test('OAuth Sandbox exige vínculo de sessão, consome state, cifra e renova tokens', async () => {
  const data = {};
  const calls = [];
  const adapter = createMelhorEnvio({
    env, persistent: true, read: async () => structuredClone(data), mutate: async change => change(data),
    fetcher: async (url, request) => {
      const payload = JSON.parse(request.body);
      calls.push({ url, payload });
      if (url.endsWith('/oauth/token')) return Response.json({
        access_token: payload.grant_type === 'refresh_token' ? 'novo-acesso' : 'acesso-inicial',
        refresh_token: 'refresh-privado', expires_in: payload.grant_type === 'refresh_token' ? 3600 : 10
      });
      assert.equal(request.headers.Authorization, 'Bearer novo-acesso');
      return Response.json([
        { id: 2, name: 'SEDEX', price: '32.50', delivery_time: 3, company: { id: 1, name: 'Correios' } },
        { id: 11, name: 'Expresso', price: '20.50', delivery_time: 5, company: { id: 2, name: 'Outra' } },
        { id: 7, error: 'Sem cobertura', company: { id: 3, name: 'Sem cobertura' } }
      ]);
    }
  });
  const { url, cookie } = await adapter.authorize('admin-session');
  assert.equal(new URL(url).origin, sandbox);
  const state = new URL(url).searchParams.get('state');
  const validSessions = new Set([createHash('sha256').update('admin-session').digest('hex')]);
  assert.equal(await adapter.callback({ state, cookie, code: 'code', validSessions: new Set() }), false);
  assert.equal(await adapter.callback({ state, cookie, code: 'code', validSessions }), true);
  assert.equal(await adapter.callback({ state, cookie, code: 'code', validSessions }), false);
  assert.ok(!JSON.stringify(data).includes('refresh-privado'));
  assert.equal((await adapter.status()).connected, true);

  const products = JSON.parse(await readFile(new URL('../data/shipping-estimates.json', import.meta.url)));
  products.camiseta = { lengthCm: 24, widthCm: 20, heightCm: 3, weightGrams: 230 };
  products.relogio = { lengthCm: 23, widthCm: 23, heightCm: 7, weightGrams: 800, fragile: true };
  const item = (id, quantity = 1) => ({ product: { id }, quantity });
  const scenarios = [
    [item('caneca-chopp')],
    [item('caneca-chopp', 2)],
    [item('caneca-chopp'), item('camiseta')],
    [item('caneca-chopp'), item('camiseta'), item('relogio')],
    [item('caneca-chopp')]
  ];
  const packages = [];
  for (const cart of scenarios) {
    const [parcel] = packCart(cart, { products, boxes: [] });
    packages.push(parcel);
    const result = await adapter.quote('19802001', parcel, 5500, { discover: true });
    assert.deepEqual(result.options.map(option => option.price), [20.5, 32.5]);
  }
  const quotes = calls.filter(call => call.url === sandbox + '/api/v2/me/shipment/calculate');
  assert.equal(quotes.length, scenarios.length);
  assert.deepEqual(quotes.map(({ payload }) => payload.package), packages.map(parcel => ({
    length: parcel.lengthCm, width: parcel.widthCm, height: parcel.heightCm, weight: parcel.weightGrams / 1000
  })));
  assert.ok(quotes[1].payload.package.weight > quotes[0].payload.package.weight);
  assert.deepEqual(quotes.at(-1).payload, quotes[0].payload);
  assert.equal(quotes[0].payload.options.insurance_value, 55);
  assert.equal(quotes[0].payload.from.postal_code, '86041346');
  assert.equal(quotes[0].payload.to.postal_code, '19802001');
  assert.equal(calls.filter(call => call.payload.grant_type === 'refresh_token').length, 1);
  assert.equal((await adapter.status()).companies.length, 3);

  await adapter.saveSettings({ enabled: true, originCep: '86041346', productionExtraDays: 2, blockedCompanies: [], correios: false });
  const filtered = await adapter.quote('19802001', packages[0], 5500);
  assert.deepEqual(filtered.options.map(option => option.id), ['me-sandbox-11']);
  assert.equal(filtered.productionExtraDays, 2);
  await assert.rejects(adapter.quote('invalido', packages[0], 5500), { status: 400 });
  assert.equal(packCart([item('caneca-chopp', 100)], { products, boxes: [] }), null);
});

test('exige URL compatível com o ambiente e armazenamento persistente', () => {
  assert.equal(createMelhorEnvio({ env: { ...env, MELHOR_ENVIO_ENV: 'production', MELHOR_ENVIO_BASE_URL: 'https://melhorenvio.com.br' }, persistent: true }).configured, true);
  assert.equal(createMelhorEnvio({ env: { ...env, MELHOR_ENVIO_BASE_URL: 'https://melhorenvio.com.br' }, persistent: true }).configured, false);
  assert.equal(createMelhorEnvio({ env, persistent: false }).configured, false);
});
