import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';

test('checkout local reconcilia frete, preferência e pagamento sem contato externo', t => testCheckout(t, 'local'));
test('checkout Neon preserva o pedido, as configurações e as artes após reiniciar', t => testCheckout(t, 'neon'));

test('Melhor Envio em produção inclui o frete revalidado na preferência do Mercado Pago', t => testCheckout(t, 'neon', 'production'));

async function testCheckout(t, backend, mode = 'sandbox') {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'artize-payment-'));
  let child;
  let database;
  let databaseServer;
  let databaseEndpoint;
  if (backend === 'neon') {
    database = new PGlite();
    const encodeRow = row => row.map(value => value == null ? null : typeof value === 'object'
      ? JSON.stringify(value) : String(value));
    databaseServer = createHttpServer(async (req, res) => {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const payload = JSON.parse(Buffer.concat(chunks));
        const query = async (connection, { query, params }) => {
          const result = await connection.query(query, params, { rowMode: 'array' });
          return { ...result, rows: result.rows.map(encodeRow), rowCount: result.rows.length };
        };
        const result = payload.queries
          ? { results: await database.transaction(async tx => {
            const results = [];
            for (const statement of payload.queries) results.push(await query(tx, statement));
            return results;
          }) }
          : await query(database, payload);
        res.end(JSON.stringify(result));
      } catch (error) {
        res.writeHead(400).end(JSON.stringify({ message: error.message }));
      }
    }).listen(0, '127.0.0.1');
    await once(databaseServer, 'listening');
    databaseEndpoint = `http://127.0.0.1:${databaseServer.address().port}`;
  }
  t.after(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const ended = once(child, 'exit');
      child.kill();
      await ended;
    }
    if (databaseServer) await new Promise(resolve => databaseServer.close(resolve));
    if (database) await database.close();
    await fs.rm(directory, { recursive: true, force: true });
  });

  const port = await new Promise((resolve, reject) => {
    const socket = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
      const { port } = socket.address();
      socket.close(error => error ? reject(error) : resolve(port));
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const packaging = path.join(directory, 'packaging.json');
  await fs.writeFile(packaging, JSON.stringify({
    products: { 'caneca-ceramica': { lengthCm: 12, widthCm: 11, heightCm: 10, weightGrams: 420 } },
    boxes: [{ id: 'test-box', lengthCm: 26, widthCm: 14, heightCm: 15,
      innerLengthCm: 25, innerWidthCm: 13, innerHeightCm: 14, weightGrams: 80, includesItemProtection: false }]
  }));
  const mock = path.join(directory, 'provider.mjs');
  const paymentFile = path.join(directory, 'payment.json');
  const requestsFile = path.join(directory, 'preferences.jsonl');
  await fs.writeFile(mock, `
    import fs from 'node:fs';
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, options) => {
      const url = new URL(input);
      if (url.hostname === 'viacep.com.br') {
        if (url.pathname.includes('01001000')) return Response.json({ logradouro: 'Praça da Sé', bairro: 'Sé', localidade: 'São Paulo', complemento: 'ignorar' });
        if (url.pathname.includes('68000000')) return Response.json({ logradouro: '', bairro: '', localidade: 'Santarém' });
        if (url.pathname.includes('99999999')) return Response.json({ erro: true });
        return new Response(null, { status: 503 });
      }
      if (url.hostname.endsWith('.neon.tech')) return realFetch(${JSON.stringify(databaseEndpoint)}, options);
      if (url.hostname === ${JSON.stringify(mode === 'production' ? 'melhorenvio.com.br' : 'sandbox.melhorenvio.com.br')}) {
        if (url.pathname === '/oauth/token') return Response.json({
          access_token: 'sandbox-fixture', refresh_token: 'refresh-fixture', expires_in: 3600
        });
        const { from, to, package: parcel } = JSON.parse(options.body);
        if (from.postal_code !== '86041346' || ![0.5, 0.92].includes(parcel.weight)) throw new Error('Invalid Sandbox parcel');
        if (to.postal_code === '19802002') return Response.json([]);
        if (to.postal_code === '19802003') throw new DOMException('Timeout fixture', 'TimeoutError');
        return Response.json([{ id: 88, name: 'Entrega', price: parcel.weight > 0.5 ? '24.90' : '14.90',
          delivery_time: 3, company: { id: 2, name: 'Transportadora fixture' } }]);
      }
      if (url.hostname === 'apihom.correios.com.br') {
        const body = JSON.parse(options.body);
        if (url.pathname.startsWith('/token/')) return Response.json({ token: 'correios-fixture' });
        if (url.pathname.startsWith('/preco/')) {
          return Response.json(body.parametrosProduto.map(row => {
            if (!['500', '920'].includes(row.psObjeto) || row.altura !== '15' || row.tpObjeto !== '2' || row.cepOrigem !== '86041346') {
              throw new Error('Incorrect parcel');
            }
            return { coProduto: row.coProduto, nuRequisicao: row.nuRequisicao, pcFinal: row.coProduto === '03298' ? '21,55' : '35,80' };
          }));
        }
        return Response.json(body.parametrosPrazo.map(row => ({ coProduto: row.coProduto, prazoEntrega: 5, entregaDomiciliar: 'S' })));
      }
      if (url.hostname !== 'api.mercadopago.com') throw new Error('External calls disabled');
      if (url.pathname === '/checkout/preferences') {
        const body = JSON.parse(options.body);
        fs.appendFileSync(${JSON.stringify(requestsFile)}, JSON.stringify({ body, key: options.headers['X-Idempotency-Key'] }) + '\\n');
        return Response.json({ collector_id: 998877, sandbox_init_point: 'https://sandbox.mercadopago.com.br/checkout/v1/redirect' });
      }
      const payment = JSON.parse(fs.readFileSync(${JSON.stringify(paymentFile)}, 'utf8'));
      return Response.json(url.pathname.endsWith('/search') ? { results: [payment] } : payment);
    };`);
  const databaseUrl = backend === 'neon' ? 'postgresql://fixture:fixture@test.neon.tech/fixture' : '';
  if (database) {
    const importData = () => new Promise((resolve, reject) => {
      const migration = spawn(process.execPath, ['--import', mock, 'scripts/migrate-store-to-neon.mjs', directory, '--empty'], {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: ['ignore', 'ignore', 'pipe']
      });
      let error = '';
      migration.stderr.on('data', chunk => { error += chunk; });
      migration.once('error', reject);
      migration.once('exit', code => code === 0 ? resolve() : reject(new Error(error)));
    });
    await fs.writeFile(path.join(directory, 'production-days.json'), '{"squeeze-termico-bambu":11}');
    await importData();
    await fs.writeFile(path.join(directory, 'production-days.json'), '{"squeeze-termico-bambu":12}');
    await importData();
    const { rows } = await database.query("SELECT payload FROM artize_store_data WHERE name = 'production'");
    assert.equal(rows[0].payload['squeeze-termico-bambu'], 11);
  }
  const secret = 'sandbox-fixture-secret';
  async function startServer() {
    child = spawn(process.execPath, ['--import', mock, 'server.js'], {
      env: {
        ...process.env, PORT: String(port), NODE_ENV: 'test', RENDER: '', BASE_URL: base, DATABASE_URL: databaseUrl, STORE_DATA_BACKEND: backend,
        STORE_DATA_DIR: database ? '' : path.join(directory, 'store'), STORE_ADMIN_EMAIL: 'admin@example.test',
        STORE_ADMIN_PASSWORD: 'fixture-admin-password', STORE_PRODUCTION_DAYS: '3', MP_ACCESS_TOKEN: 'provider-fixture',
        MP_SANDBOX: 'true', MP_WEBHOOK_SECRET: secret,
        MELHOR_ENVIO_ENABLED: 'true', MELHOR_ENVIO_ENV: mode, MELHOR_ENVIO_CLIENT_ID: 'test',
        MELHOR_ENVIO_CLIENT_SECRET: 'fixture-secret', MELHOR_ENVIO_REDIRECT_URI: 'https://artize.example/api/melhor-envio/callback',
        CORREIOS_EMBALAGENS_FILE: packaging, CORREIOS_HOMOLOGACAO: 'true',
        CORREIOS_USUARIO: 'fixture', CORREIOS_CODIGO_ACESSO: 'fixture', CORREIOS_CARTAO_POSTAGEM: '123',
        CORREIOS_PAC: '03298', CORREIOS_SEDEX: '03220'
      }, stdio: ['ignore', 'pipe', 'pipe']
    });
    let log = '';
    child.stderr.on('data', chunk => { log += chunk; });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await fetch(base + '/api/health').then(r => r.ok).catch(() => false)) break;
      if (child.exitCode !== null || attempt === 99) assert.fail(log || 'Servidor indisponível');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  }
  await startServer();

  function request(url, { body, token, headers = {}, method = body === undefined ? 'GET' : 'POST' } = {}) {
    return fetch(base + url, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers
      },
      ...(body !== undefined && { body: JSON.stringify(body) })
    });
  }
  assert.deepEqual(await request('/api/address/cep/01001000').then(r => r.json()),
    { street: 'Praça da Sé', district: 'Sé', city: 'São Paulo' });
  assert.deepEqual(await request('/api/address/cep/68000000').then(r => r.json()),
    { street: '', district: '', city: 'Santarém' });
  assert.equal((await request('/api/address/cep/123')).status, 400);
  assert.equal((await request('/api/address/cep/99999999')).status, 404);
  assert.equal((await request('/api/address/cep/19802001')).status, 503);

  const registration = { name: 'Cliente Teste', email: 'validation@example.test', password: 'fixture-password' };
  assert.equal((await request('/api/auth/register', { body: registration })).status, 400);
  assert.equal((await request('/api/auth/register', { body: { ...registration, phone: '123456' } })).status, 400);
  async function register(email) {
    const res = await request('/api/auth/register', { body: { name: email.split('@')[0], email, password: 'fixture-password', phone: '+55 (43) 99999-9999' } });
    assert.equal(res.status, 201);
    return (await res.json()).token;
  }
  const token = await register('buyer@example.test');
  const another = await register('other@example.test');
  const admin = await request('/api/auth/login', { body: { email: 'admin@example.test', password: 'fixture-admin-password' } }).then(r => r.json());
  const [art] = await request('/api/caneca-ceramica-arts').then(r => r.json());
  const items = [{ productId: 'caneca-ceramica', variationId: art.id, quantity: 2 }];
  if (database) {
    const connect = await request('/api/admin/melhor-envio/authorize', { method: 'POST', token: admin.token });
    assert.equal(connect.status, 200);
    const cookie = connect.headers.get('set-cookie').split(';')[0];
    const state = new URL((await connect.json()).url).searchParams.get('state');
    const callback = await fetch(base + `/api/melhor-envio/callback?state=${state}&code=fixture`, { headers: { cookie }, redirect: 'manual' });
    assert.match(callback.headers.get('location'), /conectado/);

    const endpoint = '/api/melhor-envio/quote';
    const input = { items, cep: '19802001' };
    assert.deepEqual(await request('/api/melhor-envio/status').then(r => r.json()), { active: true, mode });
    assert.equal((await request('/api/admin/melhor-envio', { token })).status, 403);
    const preview = await request(endpoint, { body: input }).then(r => r.json());
    assert.equal(preview.options[0].price, 24.9);
    assert.equal(preview.options.find(option => option.id === 'pickup').price, 0);
    const pickup = await request(endpoint, { body: { items } }).then(r => r.json());
    assert.deepEqual(pickup.options.map(option => option.id), ['pickup']);
    const single = await request(endpoint, { body: { ...input, items: [{ ...items[0], quantity: 1 }] }, token: admin.token }).then(r => r.json());
    // With a registered box, one protected mug plus the box weighs 500 g.
    assert.equal(single.options[0].price, 14.9);
    const attempt = { ...input, shippingId: preview.options[0].id, quotedShippingDays: 3,
      quotedTotal: Math.round((preview.subtotal + 24.9) * 100),
      address: { street: 'Teste', number: '1', district: 'Centro', city: 'Assis' } };
    const checkout = (body, authToken = admin.token) => request('/api/checkout/create-preference', {
      body, token: authToken, headers: { 'Idempotency-Key': randomUUID() }
    });
    if (mode === 'production') {
      assert.equal(preview.options[0].id, 'me-production-88');
      assert.equal((await checkout({ ...attempt, shippingId: 'me-sandbox-88' }, token)).status, 409);
      assert.equal((await checkout({ ...attempt, quotedShippingDays: 2 }, token)).status, 409);
      assert.equal((await checkout({ ...attempt, quotedTotal: attempt.quotedTotal - 1 }, token)).status, 409);
      const response = await checkout(attempt, token);
      assert.equal(response.status, 200);
      const { orderId, checkoutUrl } = await response.json();
      assert.match(checkoutUrl, /^https:\/\/sandbox\.mercadopago\.com\.br\//);
      const stored = await request(`/api/orders/${orderId}`, { token }).then(r => r.json());
      assert.equal(stored.shipping.originCep, '86041346');
      assert.equal(stored.shipping.cep, '19802001');
      assert.equal(stored.shipping.price, 24.9);
      assert.equal(stored.total, attempt.quotedTotal / 100);
      const preferences = (await fs.readFile(requestsFile, 'utf8')).trim().split('\n').map(JSON.parse);
      assert.equal(preferences.length, 1);
      assert.equal(preferences[0].body.items.find(row => row.id === 'shipping-me-production-88').unit_price, 24.9);
      return;
    }
    const customerPreview = await checkout(attempt, token).then(r => r.json());
    assert.equal(customerPreview.sandbox, true);
    assert.equal(customerPreview.checkoutUrl, undefined);
    assert.equal((await checkout({ ...attempt, quotedShippingDays: 2 })).status, 409);
    assert.equal((await checkout({ ...attempt, quotedTotal: attempt.quotedTotal - 1 })).status, 409);
    const validated = await checkout(attempt).then(r => r.json());
    assert.equal(validated.sandbox, true);
    assert.equal(validated.total, attempt.quotedTotal / 100);
    assert.equal(validated.checkoutUrl, undefined);
    assert.equal((await request('/api/orders/my', { token: admin.token }).then(r => r.json())).length, 0);
    for (const [cep, message] of [['19802002', /Nenhuma modalidade/], ['19802003', /demorou/]]) {
      const result = await request(endpoint, { body: { ...input, cep }, token: admin.token }).then(r => r.json());
      assert.deepEqual(result.options.map(option => option.id), ['pickup']);
      assert.match(result.notice, message);
    }
    assert.equal((await request(endpoint, { body: { ...input, cep: '123' }, token: admin.token })).status, 400);
  }
  const { subtotal, options, state } = await request('/api/shipping/quote', { body: { items, cep: '68000-000' } }).then(r => r.json());
  const shipping = options.find(option => option.id === 'pac');
  assert.equal(state, 'PA');
  assert.equal(shipping.price, 21.55);
  assert.equal(shipping.parcels, undefined);
  const total = Math.round((subtotal + shipping.price) * 100);
  const body = {
    items, shippingId: shipping.id, cep: '68000-000', quotedTotal: total,
    address: { street: 'Rua das Flores', number: '20', district: 'Centro', city: 'Santarém' }
  };
  const commerce = '/api/admin/commerce';
  const pricePath = '/api/admin/prices/squeeze-termico-bambu';
  const couponPath = '/api/admin/coupons/ARTIZE10';
  assert.equal((await request(commerce)).status, 401);
  assert.equal((await request(commerce, { token })).status, 403);
  assert.equal((await request(pricePath, { method: 'PATCH', body: { priceCents: 6000 }, token })).status, 403);
  assert.equal((await request(pricePath, { method: 'PATCH', body: { priceCents: 6000 }, token: admin.token })).status, 200);
  const bamboo = await request('/api/products').then(r => r.json()).then(products => products.find(product => product.id === 'squeeze-termico-bambu'));
  assert.equal(bamboo.price, 60);
  const setCoupon = (url, coupon, authToken = admin.token) => request(url, { method: 'PUT', body: coupon, token: authToken });
  assert.equal((await setCoupon(couponPath, { active: true, value: 10, type: 'percent' }, token)).status, 403);
  assert.equal((await setCoupon(couponPath, { active: true, value: 100, type: 'percent' })).status, 400);
  assert.equal((await setCoupon(couponPath, { active: true, value: 10, type: 'percent' })).status, 200);
  const discounted = await request('/api/shipping/quote', { body: { items, cep: body.cep, coupon: 'artize10' } }).then(r => r.json());
  assert.equal(discounted.discount, 6.98);
  assert.equal(discounted.options.find(option => option.id === 'pac').price, shipping.price);
  const inactiveCoupon = '/api/admin/coupons/INATIVO';
  await setCoupon(inactiveCoupon, { active: false, value: 175, type: 'fixed' });
  assert.equal((await request('/api/shipping/quote', { body: { items, coupon: 'INATIVO' } })).status, 400);
  const fixedCoupon = '/api/admin/coupons/TESTE';
  await setCoupon(fixedCoupon, { active: true, value: 125, type: 'fixed' });

  const sizedTiles = [
    { productId: 'porta-retrato-azulejo', quantity: 1, sizeId: '10x10' },
    { productId: 'porta-retrato-azulejo', quantity: 1, sizeId: '20x20' }
  ];
  const quoteSizes = items => request('/api/shipping/quote', { body: { items } });
  assert.deepEqual((await (await quoteSizes(sizedTiles)).json()).unitPrices, [15, 59.9]);
  assert.equal((await quoteSizes([{ ...sizedTiles[0], sizeId: undefined }])).status, 400);
  assert.equal((await quoteSizes([{ ...sizedTiles[0], sizeId: '15x15' }])).status, 400);
  assert.equal((await request('/api/admin/prices/porta-retrato-azulejo', {
    method: 'PATCH', body: { sizeId: '10x10', priceCents: 1600 }, token: admin.token
  })).status, 200);
  assert.deepEqual((await (await quoteSizes(sizedTiles)).json()).unitPrices, [16, 59.9]);
  const shirts = ['P', 'M', 'G', 'G1', 'G2', 'G3', 'G4'].map(sizeId => ({ productId: 'camiseta', quantity: 1, sizeId }));
  const shirtPrices = (await (await quoteSizes(shirts)).json()).unitPrices;
  assert.equal(shirtPrices.length, 7);
  assert.equal(new Set(shirtPrices).size, 1);

  const deadlines = '/api/admin/production-days';
  const ceramicDeadline = deadlines + '/caneca-ceramica';
  assert.equal((await request(deadlines)).status, 401);
  assert.equal((await request(deadlines, { token })).status, 403);
  const changeDeadline = days => request(ceramicDeadline, {
    method: 'PATCH', body: { productionDays: days }, token: admin.token
  });
  assert.equal((await changeDeadline(1.5)).status, 400);
  assert.equal((await changeDeadline(7)).status, 200);
  const mixed = await request('/api/shipping/quote', {
    body: { items: [...items, { productId: 'camiseta', quantity: 1, sizeId: 'G' }] }
  }).then(res => res.json());
  assert.equal(mixed.productionDays, 7);
  const stale = await request('/api/checkout/create-preference', {
    body: { ...body, quotedProductionDays: 3 }, token, headers: { 'Idempotency-Key': randomUUID() }
  });
  assert.equal(stale.status, 409);
  assert.equal((await changeDeadline(null)).status, 200);

  const preference = '/api/checkout/create-preference';
  const headers = { 'Idempotency-Key': randomUUID() };
  assert.equal((await request(preference, { body, headers })).status, 401);
  assert.equal((await request(preference, { body: { ...body, address: {} }, token, headers })).status, 400);
  assert.equal((await request(preference, { body: { ...body, quotedTotal: total - 1 }, token, headers })).status, 409);

  const first = await Promise.all([request(preference, { body, token, headers }), request(preference, { body, token, headers })]);
  assert.deepEqual(first.map(r => r.status), [200, 200]);
  const [checkout, duplicate] = await Promise.all(first.map(r => r.json()));
  assert.equal(checkout.orderId, duplicate.orderId);
  const providerRequests = (await fs.readFile(requestsFile, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(providerRequests.length, 1);
  assert.equal(providerRequests[0].key, checkout.orderId);
  assert.equal(providerRequests[0].body.items[0].id, art.id);
  assert.equal(providerRequests[0].body.items[1].unit_price, shipping.price);

  const orderUrl = `/api/orders/${checkout.orderId}`;
  const legacyReturn = await fetch(base + '/resultado.html?order_id=' + checkout.orderId + '&status=approved', { redirect: 'manual' });
  assert.equal(legacyReturn.headers.get('location'), '/pages/resultado.html?order_id=' + checkout.orderId);
  const catalogResponse = await request('/api/products', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(catalogResponse.headers.get('content-encoding'), 'gzip');
  assert.equal(catalogResponse.headers.get('cache-control'), 'public, max-age=60');
  assert.match(catalogResponse.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await request(orderUrl)).status, 401);
  assert.equal((await request(orderUrl, { token: another })).status, 404);
  const mine = await request('/api/orders/my', { token }).then(r => r.json());
  assert.equal(mine.length, 1);
  assert.equal(mine[0].shipping.address.city, 'Santarém');
  assert.equal(mine[0].productionDays, 3);
  assert.equal(mine[0].shipping.parcels.length, 1);
  assert.equal(mine[0].shipping.parcels[0].weightGrams, 920);
  assert.equal(mine[0].orderStatus, 'aguardando_pagamento');
  assert.equal(mine[0].checkoutUrl, checkout.checkoutUrl);
  assert.equal(mine[0].checkoutKey, undefined);
  assert.equal(mine[0].customer.phone, '5543999999999');
  assert.equal((await request(`/api/admin/orders/${checkout.orderId}/status`, {
    method: 'PATCH', body: { orderStatus: 'em_producao' }, token: admin.token
  })).status, 409);
  const notifications = () => request('/api/admin/notifications/new-sales', { token: admin.token }).then(r => r.json());
  assert.equal((await notifications()).count, 0);

  const payment = {
    id: 1234567, external_reference: checkout.orderId, currency_id: 'BRL', status: 'approved',
    live_mode: false, collector_id: 998877, date_last_updated: '2026-01-01T10:00:00Z', transaction_amount: total / 100
  };
  await fs.writeFile(paymentFile, JSON.stringify({ ...payment, transaction_amount: total / 100 + 1 }));
  const sync = () => request(`${orderUrl}/sync-payment`, { body: { paymentId: String(payment.id) }, token }).then(r => r.json());
  assert.equal((await sync()).order.paymentStatus, 'pending');

  await fs.writeFile(paymentFile, JSON.stringify({ ...payment, collector_id: 112233 }));
  const adminSync = await request(`/api/admin/orders/${checkout.orderId}/sync-payment`, {
    method: 'POST', token: admin.token
  });
  assert.equal(adminSync.status, 200);
  assert.equal((await adminSync.json()).paymentVerified, false);

  const ts = String(Date.now());
  const requestId = randomUUID();
  const v1 = createHmac('sha256', secret).update(`id:${payment.id};request-id:${requestId};ts:${ts};`).digest('hex');
  const notification = `/api/payments/webhook?data.id=${payment.id}`;
  await fs.writeFile(paymentFile, JSON.stringify(payment));
  assert.equal((await request(notification, { body: { type: 'payment' } })).status, 401);
  const sendWebhook = () => request(notification, {
    body: { type: 'payment' }, headers: { 'x-request-id': requestId, 'x-signature': `ts=${ts},v1=${v1}` }
  });
  assert.equal((await sendWebhook()).status, 200);
  assert.equal((await sendWebhook()).status, 200);
  const approved = await request(orderUrl, { token }).then(r => r.json());
  assert.equal(approved.paymentStatus, 'approved');
  assert.equal(approved.orderStatus, 'aguardando_processamento');
  assert.equal(approved.checkoutUrl, undefined);
  assert.equal((await notifications()).count, 1);
  assert.equal((await request(`/api/admin/orders/${checkout.orderId}/status`, {
    method: 'PATCH', body: { orderStatus: 'em_producao' }, token: admin.token
  })).status, 200);

  const statusEndpoint = `/api/admin/orders/${checkout.orderId}/status`;
  const tracking = { orderStatus: 'enviado', trackingCode: 'aa123456789br' };
  assert.equal((await request(statusEndpoint, { method: 'PATCH', body: tracking, token })).status, 403);
  assert.equal((await request(statusEndpoint, { method: 'PATCH', body: tracking, token: admin.token })).status, 200);
  const shipped = await request(orderUrl, { token }).then(r => r.json());
  assert.equal(shipped.orderStatus, 'enviado');
  assert.equal(shipped.trackingCode, 'AA123456789BR');
  const storedOrders = database
    ? (await database.query("SELECT payload FROM artize_store_data WHERE name = 'orders'")).rows[0].payload
    : JSON.parse(await fs.readFile(path.join(directory, 'store', 'orders.json'), 'utf8'));
  assert.equal(storedOrders.find(order => order.id === checkout.orderId).trackingCode, 'AA123456789BR');
  await fs.writeFile(paymentFile, JSON.stringify({ ...payment, status: 'pending', date_last_updated: '2026-01-01T09:00:00Z' }));
  assert.equal((await sync()).order.paymentStatus, 'approved');
  assert.equal((await request('/api/auth/logout', { method: 'POST', token })).status, 204);
  assert.equal((await request(orderUrl, { token })).status, 401);
  const { default: sharp } = await import('sharp');
  const artworkBytes = await sharp({
    create: { width: 24, height: 24, channels: 4, background: '#ef4c6999' }
  }).png().toBuffer();
  const upload = (authToken, buffer = artworkBytes) => fetch(base + '/api/artwork', {
    method: 'POST', headers: { 'Content-Type': 'image/png', ...(authToken && { Authorization: `Bearer ${authToken}` }) }, body: buffer
  });
  assert.equal((await upload()).status, 401);
  assert.equal((await upload(another, Buffer.from('not an image'))).status, 400);
  const ownResponse = await upload(another);
  assert.equal(ownResponse.status, 201);
  const ownArtwork = (await ownResponse.json()).id;
  const faceArtwork = (await upload(another).then(response => response.json())).id;
  const settings = { x: 52, y: 45, scale: 28 };
  const personalized = [
    { productId: 'caneca-ceramica', quantity: 1, personalization: { ...settings, uploadId: ownArtwork, mode: 'own' } },
    { ...items[0], quantity: 1, personalization: { ...settings, uploadId: faceArtwork, mode: 'face' } }
  ];
  const renderOrder = (authToken, rows) => request(preference, {
    headers: { 'Idempotency-Key': randomUUID() }, token: authToken,
    body: { items: rows, shippingId: 'pickup', quotedTotal: 6980, quotedProductionDays: 3 }
  });
  const otherSession = await request('/api/auth/login', {
    body: { email: 'buyer@example.test', password: 'fixture-password' }
  }).then(response => response.json());
  assert.equal((await renderOrder(otherSession.token, personalized)).status, 400);
  const personalResponse = await renderOrder(another, personalized);
  assert.equal(personalResponse.status, 200);
  const personalId = (await personalResponse.json()).orderId;
  const personalOrder = await request(`/api/orders/${personalId}`, { token: another }).then(response => response.json());
  assert.deepEqual(personalOrder.items.map(item => item.personalization.mode), ['own', 'face']);
  const download = `/api/orders/${personalId}/artwork/${ownArtwork}`;
  assert.equal((await request(download)).status, 401);
  assert.equal((await request(download, { token: otherSession.token })).status, 404);
  const file = await request(download, { token: another });
  assert.equal(file.status, 200);
  assert.match(file.headers.get('content-disposition'), /attachment/);
  assert.equal((await sharp(Buffer.from(await file.arrayBuffer())).metadata()).format, 'png');

  if (process.env.ARTIZE_BROWSER_TEST === 'true') {
    await t.test('cada card da vitrine oferece compra com quantidade ou consulta de preço', async () => {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox']
      });
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page.route('https://res.cloudinary.com/**', route => route.abort());
        await page.goto(base + '/pages/home.html', { waitUntil: 'domcontentloaded' });
        await page.locator('.product-card .choose-btn').first().waitFor();
        const cards = await page.locator('.product-card .choose-btn').evaluateAll(links =>
          links.map(link => ({
            href: link.href, label: link.textContent.trim(),
            requiresQuote: link.closest('.product-card').querySelector('.price').textContent === 'Preço sob consulta'
          })));
        assert.equal(cards.length, 8);
        assert.ok(cards.every(card => card.label === 'Ver +'));
        for (const card of cards) {
          await page.goto(card.href, { waitUntil: 'domcontentloaded' });
          await page.locator('.art-card').first().waitFor();
          assert.equal(await page.locator('.customizer-hero').count(), 0);
          if (card.requiresQuote) {
            const quote = page.getByRole('link', { name: 'Consultar preço no WhatsApp' });
            await quote.waitFor();
            assert.match(await quote.getAttribute('href'), /^https:\/\/wa\.me\//);
            assert.equal(await page.locator('.art-card-buy:visible').count(), 0);
            continue;
          }
          const art = page.locator('.art-card').first();
          const original = page.url();
          const view = art.getByRole('button', { name: /^Ver prévia de/ });
          await view.click();
          const dialog = page.getByRole('dialog');
          await dialog.locator('.art-dialog-image').waitFor();
          const mockup = await dialog.locator('.art-dialog-image').getAttribute('src');
          assert.ok(mockup);
          assert.equal(await dialog.getByLabel('Quantidade', { exact: true }).isVisible(), false);
          await page.keyboard.press('Escape');
          assert.equal(await view.evaluate(node => document.activeElement === node), true);
          await art.getByRole('button', { name: /^Adicionar ao carrinho/ }).click();
          assert.equal(await dialog.locator('.art-dialog-image').getAttribute('src'), mockup);
          await dialog.getByRole('button', { name: 'Aumentar quantidade' }).click();
          await dialog.getByRole('spinbutton', { name: 'Quantidade', exact: true }).fill('3');
          const size = dialog.getByLabel('Tamanho', { exact: true });
          if (await size.isVisible()) await size.selectOption({ index: 1 });
          await dialog.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
          await page.locator('#customizerFeedback').getByText('3 unidades adicionadas ao carrinho.').waitFor();
          assert.equal(page.url(), original);
        }
        await page.goto(base + '/pages/home.html');
        const floatingCart = page.locator('.floating-cart');
        await floatingCart.waitFor();
        assert.equal(await floatingCart.getAttribute('aria-label'), 'Carrinho, 24 itens');
        await floatingCart.click();
        await page.waitForURL('**/pages/carrinho.html');
        const quantities = await page.evaluate(async () => (await import('/js/app.js')).readCart().map(item => item.quantity));
        assert.deepEqual(quantities, Array(8).fill(3));

        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(base + '/pages/camiseta.html?categoria=natal');
        await page.locator('.art-card').nth(1).getByRole('button', { name: /^Adicionar ao carrinho/ }).click();
        const dialog = page.getByRole('dialog');
        const artId = await page.locator('.art-card').nth(1).getAttribute('data-art-id');
        await dialog.getByLabel('Tamanho', { exact: true }).selectOption('G4');
        await dialog.getByRole('spinbutton', { name: 'Quantidade', exact: true }).fill('4');
        await dialog.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
        assert.equal(await page.evaluate(async id => (await import('/js/app.js')).readCart()
          .find(item => item.variationId === id).quantity, artId), 4);

        const buyer = await request('/api/auth/login', {
          body: { email: 'buyer@example.test', password: 'fixture-password' }
        }).then(r => r.json());
        await page.evaluate(async session => (await import('/js/app.js')).setSession(session), buyer);
        await page.goto(base + '/pages/pedidos.html');
        assert.equal(await floatingCart.getAttribute('aria-label'), 'Carrinho, 28 itens');
        await page.evaluate(async session => (await import('/js/app.js')).setSession(session), admin);
        assert.equal(await floatingCart.isVisible(), false);
        await page.evaluate(async session => (await import('/js/app.js')).setSession(session), buyer);
        assert.equal(await floatingCart.getAttribute('aria-label'), 'Carrinho, 28 itens');
      } finally {
        await browser.close();
      }
    });
    await t.test('personaliza a caneca no navegador com arte própria e com foto', async () => {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox']
      });
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(base + '/pages/caneca-ceramica.html', { waitUntil: 'domcontentloaded' });
        await page.getByRole('button', { name: 'Personalizar com minha arte' }).click();
        const dialog = page.getByRole('dialog');
        const image = { name: 'desenho.png', mimeType: 'image/png', buffer: artworkBytes };
        await dialog.getByLabel('Enviar imagem').setInputFiles(image);
        await dialog.locator('.mug-preview-base').waitFor();
        await dialog.locator('.art-dialog-overlay').waitFor();
        await dialog.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
        await dialog.getByText('Sua prévia ficará aberta aqui.', { exact: false }).waitFor();
        await page.evaluate(async session => (await import('/js/app.js')).setSession(session), otherSession);
        await dialog.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('.art-card-buy').first().click();
        await dialog.getByLabel('Adicionar um rosto à arte').check();
        await dialog.getByLabel('Enviar imagem').setInputFiles(image);
        await dialog.locator('.art-dialog-overlay').waitFor();
        assert.equal(await dialog.locator('input[type=range]').count(), 0);
        await dialog.getByRole('button', { name: 'Adicionar ao carrinho' }).click();
        await dialog.waitFor({ state: 'hidden' });
        const cart = await page.evaluate(async () => (await import('/js/app.js')).readCart());
        assert.deepEqual(cart.map(item => item.personalization.mode), ['own', 'face']);
        assert.equal(cart[1].personalization.x, 50);
        assert.equal(cart[1].personalization.scale, 24);
        assert.equal(cart[0].personalization.scale, 46);
        assert.ok(cart[1].variationId);
        assert.deepEqual(errors, []);
      } finally {
        await browser.close();
      }
    });
    await t.test('Chrome móvel: arte, frete, login, pagamento e retorno', async () => {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox']
      });
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route(url => url.hostname === 'sandbox.mercadopago.com.br',
          route => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Checkout de teste</h1>' }));
        await page.goto(base + '/pages/caneca-ceramica.html', { waitUntil: 'domcontentloaded' });
        assert.equal(await page.getByLabel('CEP para simular o frete').count(), 0);
        await page.locator('.art-card-buy').first().click();
        await page.locator('#artPurchaseForm button[type="submit"]').click();
        await page.goto(base + '/pages/carrinho.html');
        await page.locator('.cart-item').waitFor();
        await page.locator('#cepInput').fill('68000000');
        await page.locator('#quoteShippingBtn').click();
        await page.locator('input[value="pac"]').check();
        await page.locator('#checkoutBtn').click();
        await page.waitForURL('**/pages/login.html?next=*');
        await page.locator('#login-email').fill('buyer@example.test');
        await page.locator('#login-password').fill('fixture-password');
        await page.locator('#loginForm button').click();
        await page.waitForURL('**/pages/carrinho.html');
        await page.locator('input[value="pac"]:checked').waitFor();
        assert.equal(await page.locator('#cepInput').inputValue(), '68000-000');
        assert.equal(await page.locator('#deliveryAddress').isVisible(), true);
        await page.getByText('Confira os dados e preencha os campos que faltam.').waitFor();
        assert.equal(await page.getByLabel('Cidade', { exact: true }).inputValue(), 'Santarém');
        assert.equal(await page.getByLabel('Rua', { exact: true }).inputValue(), '');
        assert.equal(await page.getByLabel('Número', { exact: true }).inputValue(), '');
        await page.getByLabel('Rua', { exact: true }).fill('Rua informada pelo comprador');
        await page.locator('.increase').click();
        assert.equal(await page.locator('.shipping-option').count(), 0);
        assert.equal(await page.locator('#deliveryAddress').isVisible(), false);
        await page.locator('input[value="pac"]:checked').waitFor();
        assert.equal(await page.getByLabel('Rua', { exact: true }).inputValue(), 'Rua informada pelo comprador');
        await page.goto(base + '/pages/carrinho.html?melhor-envio=sandbox');
        await page.locator('#cepInput').fill('');
        await page.locator('input[value="pickup"]:checked').waitFor();
        assert.equal(await page.locator('#deliveryAddress').isVisible(), false);
        await page.getByLabel('Cupom de desconto').fill('teste');
        await page.getByRole('button', { name: 'Aplicar cupom' }).click();
        await page.locator('#discountLabel').getByText('Cupom TESTE').waitFor();
        const providerResponse = page.waitForResponse(url => url.url().endsWith(preference));
        await page.locator('#checkoutBtn').click();
        await page.locator('#orderReview').getByText('Retirada em Londrina/PR', { exact: false }).first().waitFor();
        assert.equal(await page.locator('#orderReview img').count(), 1);
        await page.locator('#orderReview').getByText('Material: Cerâmica').waitFor();
        await page.locator('#orderReview').getByText('Até 3 dias úteis', { exact: false }).waitFor();
        await page.locator('#confirmCheckout').click();
        const response = await providerResponse;
        assert.equal(response.status(), 200);
        await page.waitForURL('https://sandbox.mercadopago.com.br/**');
        const browserLogin = await request('/api/auth/login', {
          body: { email: 'buyer@example.test', password: 'fixture-password' }
        }).then(r => r.json());
        const browserOrders = await request('/api/orders/my', { token: browserLogin.token }).then(r => r.json());
        const newOrder = browserOrders.find(order => order.orderStatus === 'aguardando_pagamento');
        assert.ok(newOrder);
        assert.equal(newOrder.couponCode, 'TESTE');
        assert.equal(newOrder.total, subtotal - 1.25);
        const recorded = (await fs.readFile(requestsFile, 'utf8')).trim().split('\n').map(JSON.parse)
          .find(entry => entry.body.external_reference === newOrder.id);
        assert.equal(recorded.body.items.reduce((sum, row) => sum + Math.round(row.unit_price * 100) * row.quantity, 0),
          Math.round(newOrder.total * 100));
        const returnUrl = base + '/pages/resultado.html?order_id=' + newOrder.id;
        const newPayment = { ...payment, external_reference: newOrder.id, id: payment.id + 1, transaction_amount: newOrder.total };
        await fs.writeFile(paymentFile, JSON.stringify({ ...newPayment, status: 'pending' }));
        await page.goto(returnUrl);
        await page.getByText('Aguardando pagamento', { exact: true }).waitFor();
        assert.equal(await page.evaluate(async () => (await import('/js/app.js')).readCart()[0].quantity), 2);
        await fs.writeFile(paymentFile, JSON.stringify({ ...newPayment, date_last_updated: '2026-01-01T11:00:00Z' }));
        await page.getByRole('button', { name: 'Atualizar pagamento' }).click();
        await page.getByText('Pagamento aprovado', { exact: true }).waitFor();
        assert.deepEqual(await page.evaluate(async () => (await import('/js/app.js')).readCart()), []);
        await request('/api/admin/notifications/new-sales/ack', { method: 'POST', token: admin.token });
        await page.evaluate(async currentAdmin => {
          const { setSession } = await import('/js/app.js');
          setSession(currentAdmin);
        }, admin);
        await page.goto(base + '/pages/admin.html');
        const form = page.locator('#productionProducts form').filter({ hasText: 'Caneca de Cerâmica' });
        await form.getByLabel('Caneca de Cerâmica').fill('6');
        await form.getByRole('button', { name: 'Salvar prazo' }).click();
        await page.locator('#productionFeedback').getByText('prazo atualizado para 6 dias úteis', { exact: false }).waitFor();
        await page.reload();
        assert.equal(await form.getByLabel('Caneca de Cerâmica').inputValue(), '6');
        const price = page.locator('#adminPrices form').filter({ hasText: 'Caneca de Cerâmica' });
        await price.getByLabel('Caneca de Cerâmica (R$)').fill('39,95');
        await price.getByRole('button', { name: 'Salvar preço' }).click();
        await price.getByRole('status').getByText('39,95', { exact: false }).waitFor();
        await page.getByRole('button', { name: 'Editar TESTE', exact: true }).click();
        await page.getByLabel('Cupom ativo').uncheck();
        await page.getByRole('button', { name: 'Salvar cupom', exact: true }).click();
        await page.locator('#adminCoupons li').filter({ hasText: 'TESTE' }).getByText('Inativo', { exact: false }).waitFor();
        assert.deepEqual(errors, []);
      } finally {
        await browser.close();
      }
    });
  }

  assert.equal((await changeDeadline(9)).status, 200);
  const packagingPath = '/api/admin/shipping-packaging';
  const productPath = `${packagingPath}/products/caneca-ceramica`;
  const putPackaging = (url, body, authToken = admin.token) => request(url, { method: 'PUT', token: authToken, body });
  assert.equal((await putPackaging(productPath, { weightGrams: 420 }, another)).status, 403);
  assert.equal((await putPackaging(productPath, { weightGrams: 0 })).status, 400);
  assert.equal((await putPackaging(productPath, { weightGrams: 420 })).status, 200);
  const measure = { weightGrams: 420, lengthCm: 9, widthCm: 8, heightCm: 7 };
  assert.equal((await putPackaging(productPath, measure)).status, 200);
  const box = {
    weightGrams: 80, lengthCm: 20, widthCm: 14, heightCm: 15,
    innerLengthCm: 19, innerWidthCm: 13, innerHeightCm: 14
  };
  assert.equal((await putPackaging(`${packagingPath}/boxes/caixa-p`, { ...box, innerWidthCm: 99 })).status, 400);
  assert.equal((await putPackaging(`${packagingPath}/boxes/caixa-p`, box)).status, 200);
  assert.equal((await request(`${packagingPath}/boxes/test-box`, { method: 'DELETE', token: admin.token })).status, 200);
  const exited = once(child, 'exit');
  child.kill();
  await exited;
  await startServer();
  const persisted = await request('/api/admin/orders?status=enviado', { token: admin.token }).then(r => r.json());
  const persistedOrder = persisted.orders.find(order => order.id === checkout.orderId);
  assert.equal(persistedOrder.trackingCode, 'AA123456789BR');
  assert.equal(persistedOrder.productionDays, 3);
  assert.equal(persistedOrder.shipping.parcels[0].boxId, 'test-box');
  const storedPackaging = await request(packagingPath, { token: admin.token }).then(r => r.json());
  assert.deepEqual(storedPackaging.products.find(item => item.id === 'caneca-ceramica').measurement, { ...measure, stackable: true, fragile: true, estimated: false, protectedUnit: true });
  const initialChopp = storedPackaging.products.find(item => item.id === 'caneca-chopp').measurement;
  assert.equal(initialChopp.estimated, true);
  assert.equal(initialChopp.heightCm, 18);
  assert.equal(initialChopp.weightGrams, 730);
  assert.equal(initialChopp.fragile, true);
  assert.equal((await putPackaging(`${packagingPath}/products/caneca-chopp`, initialChopp)).status, 200);
  assert.deepEqual(storedPackaging.boxes, [{ id: 'caixa-p', ...box, includesItemProtection: false }]);
  const adminOrders = await request('/api/admin/orders', { token: admin.token }).then(r => r.json());
  const recommendation = adminOrders.orders.find(order => order.id === personalId).suggestedBoxes;
  assert.equal(recommendation.length, 1);
  assert.equal(recommendation[0].boxId, 'caixa-p');
  const newQuote = await request('/api/shipping/quote', { body: { cep: '19801001', items } }).then(r => r.json());
  assert.ok(newQuote.options.some(option => option.id === 'pac'));

  const storedDeadlines = await request(deadlines, { token: admin.token }).then(r => r.json());
  assert.equal(storedDeadlines.items.find(item => item.id === 'caneca-ceramica').productionDays, 9);
  const storedCommerce = await request(commerce, { token: admin.token }).then(r => r.json());
  assert.equal(storedCommerce.products.find(item => item.id === 'squeeze-termico-bambu').price, 60);
  assert.equal(storedCommerce.coupons.find(item => item.code === 'ARTIZE10').active, true);
  assert.equal((await request(download, { token: another })).status, 200);
  await fs.writeFile(paymentFile, JSON.stringify({
    ...payment, external_reference: personalId, transaction_amount: personalOrder.total
  }));
  const notificationsAfterRestart = await Promise.all([sendWebhook(), sendWebhook()]);
  assert.deepEqual(notificationsAfterRestart.map(response => response.status), [200, 200]);
  const confirmedAfterRestart = await request(`/api/orders/${personalId}`, { token: another }).then(response => response.json());
  assert.equal(confirmedAfterRestart.paymentStatus, 'approved');

  const [tileArt] = await request('/api/product-arts/porta-retrato-azulejo').then(r => r.json());
  const tileOrder = await request(preference, {
    body: {
      items: sizedTiles.map(item => ({ ...item, variationId: tileArt.id })),
      shippingId: 'pickup', quotedTotal: 7590
    }, token: another, headers: { 'Idempotency-Key': randomUUID() }
  });
  assert.equal(tileOrder.status, 200);
  const { orderId: tileOrderId } = await tileOrder.json();
  const storedTiles = await request(`/api/orders/${tileOrderId}`, { token: another }).then(r => r.json());
  assert.deepEqual(storedTiles.items.map(item => [item.sizeId, item.unitPrice]), [['10x10', 16], ['20x20', 59.9]]);
  const paymentRows = (await fs.readFile(requestsFile, 'utf8')).trim().split('\n').map(JSON.parse).at(-1).body.items;
  assert.deepEqual(paymentRows.map(item => item.id), [`${tileArt.id}-10x10`, `${tileArt.id}-20x20`]);

}
