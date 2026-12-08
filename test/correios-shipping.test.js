import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCorreios, packCart, protectedMeasurement, validatePackaging } from '../lib/correios-shipping.js';

const boxes = [
  { id: 'P', lengthCm: 16, widthCm: 15, heightCm: 15, innerLengthCm: 15, innerWidthCm: 14, innerHeightCm: 14, weightGrams: 100 },
  { id: 'M', lengthCm: 26, widthCm: 25, heightCm: 25, innerLengthCm: 25, innerWidthCm: 24, innerHeightCm: 24, weightGrams: 200 }
];
const products = {
  caneca: { lengthCm: 12, widthCm: 13, heightCm: 11, weightGrams: 450 },
  azulejo: { lengthCm: 22, widthCm: 22, heightCm: 3, weightGrams: 340 }
};
const cart = (id, quantity) => ({ product: { id }, quantity });

test('agrupa em caixa única, inclui tara e preserva as medidas protegidas', () => {
  const dimensions = products.caneca;
  assert.deepEqual(protectedMeasurement(null, dimensions), { ...dimensions, protectedUnit: true });
  assert.equal(protectedMeasurement({ ...dimensions, protectedUnit: true }).heightCm, 11);
  assert.equal(protectedMeasurement(dimensions).heightCm, 14);
  assert.equal(protectedMeasurement({ ...dimensions, protected: { ...dimensions, weightGrams: 470 } }).weightGrams, 470);
  const packaging = validatePackaging({ boxes, products });
  const [single] = packCart([cart('caneca', 1)], packaging);
  assert.equal(single.boxId, 'P');
  assert.equal(single.weightGrams, 550);
  const group = packCart([cart('caneca', 3)], packaging);
  assert.equal(group.length, 1);
  assert.equal(group[0].products.caneca, 3);
  assert.equal(packCart([cart('caneca', 100)], packaging), null);
  assert.equal(packCart([cart('sem-medidas', 1)], packaging), null);
  assert.throws(() => validatePackaging({ boxes: [{ ...boxes[0], lengthCm: 101 }], products }));
});

test('consulta lotes, descarta serviço incompleto, reaproveita token e cotação', async () => {
  const calls = [];
  const env = {
    CORREIOS_USUARIO: 'fixture', CORREIOS_CODIGO_ACESSO: 'fixture',
    CORREIOS_CARTAO_POSTAGEM: '123', CORREIOS_PAC: '03298', CORREIOS_SEDEX: '03220'
  };
  const fetcher = async (input, options) => {
    const path = new URL(input).pathname;
    const body = JSON.parse(options.body);
    calls.push([path, body]);
    if (path.startsWith('/token/')) return Response.json({ token: 'example' });
    assert.equal(options.headers.Authorization, 'Bearer example');
    if (path.startsWith('/prazo/')) return Response.json([
      { coProduto: '03298', prazoEntrega: 6, entregaDomiciliar: 'S' },
      { coProduto: '03220', prazoEntrega: 2, entregaDomiciliar: 'S' }
    ]);
    return Response.json(body.parametrosProduto.map(request => request.nuRequisicao === '4'
      ? { ...request, txErro: 'Serviço indisponível' }
      : { ...request, pcFinal: '20,17' }).reverse(), { status: 206 });
  };
  const provider = createCorreios({ env, fetcher });
  const parcels = [
    { lengthCm: 26, widthCm: 25, heightCm: 25, weightGrams: 1100 },
    { lengthCm: 16, widthCm: 15, heightCm: 15, weightGrams: 550 }
  ];
  const [first, second] = await Promise.all([provider.quote('68000000', parcels), provider.quote('68000000', parcels)]);
  assert.deepEqual(second, first);
  assert.equal(calls.length, 3);
  assert.deepEqual(first.map(({ id, price, days }) => [id, price, days]), [['pac', 40.34, 6]]);
  const outgoing = calls.find(([path]) => path.startsWith('/preco/'))[1].parametrosProduto;
  assert.deepEqual(outgoing.slice(0, 2).map(({ psObjeto, altura, comprimento, largura }) =>
    [psObjeto, altura, comprimento, largura]), [['1100', '25', '26', '25'], ['550', '15', '16', '15']]);
  await provider.quote('01001000', parcels);
  assert.equal(calls.length, 5);
  await provider.quote('86010000', Array.from({ length: 51 }, () => parcels[0]));
  const batchSizes = calls.filter(([path]) => path.startsWith('/preco/')).slice(-2)
    .map(([, body]) => body.parametrosProduto.length);
  assert.deepEqual(batchSizes, [100, 2]);
  assert.deepEqual(await createCorreios({ env: {}, fetcher }).quote('68000000', parcels), []);
});

test('estima uma caixa para uma caneca, duas canecas e pedido misto', async () => {
  const { readFile } = await import('node:fs/promises');
  const estimates = JSON.parse(await readFile(new URL('../data/shipping-estimates.json', import.meta.url)));
  const products = {
    ...estimates,
    relogio: { lengthCm: 23, widthCm: 23, heightCm: 7, weightGrams: 800, fragile: true },
    camiseta: { lengthCm: 24, widthCm: 20, heightCm: 3, weightGrams: 230 }
  };
  const packaging = { products, boxes: [] };
  const one = packCart([cart('caneca-chopp', 1)], packaging);
  const double = packCart([cart('caneca-chopp', 2)], packaging);
  const mixed = packCart([cart('caneca-chopp', 1), cart('relogio', 1), cart('camiseta', 1)], packaging);
  for (const parcels of [one, double, mixed]) {
    assert.equal(parcels.length, 1);
    assert.equal(parcels[0].estimatedBox, true);
    assert.equal(parcels[0].fragile, true);
  }
  assert.equal(one[0].innerHeightCm, 18);
  assert.equal(double[0].innerHeightCm, 18);
  assert.deepEqual(mixed[0].products, { 'caneca-chopp': 1, relogio: 1, camiseta: 1 });
  assert.ok(mixed[0].weightGrams > 1760);
  assert.equal(packCart([cart('camiseta', 1), cart('relogio', 1), cart('caneca-chopp', 1)], packaging)[0].weightGrams, mixed[0].weightGrams);
  const oversized = { lengthCm: 100, widthCm: 100, heightCm: 100, weightGrams: 800 };
  assert.equal(packCart([cart('grande', 1)], { boxes: [], products: { grande: oversized } }), null);
});
