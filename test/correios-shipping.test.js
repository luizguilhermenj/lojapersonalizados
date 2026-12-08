import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCorreios, packCart, protectProduct, suggestCartBoxes, validatePackaging } from '../lib/correios-shipping.js';

const boxes = [
  { id: 'P', lengthCm: 16, widthCm: 15, heightCm: 15, innerLengthCm: 15, innerWidthCm: 14, innerHeightCm: 14, weightGrams: 100 },
  { id: 'M', lengthCm: 26, widthCm: 25, heightCm: 25, innerLengthCm: 25, innerWidthCm: 24, innerHeightCm: 24, weightGrams: 200 }
];
const products = {
  caneca: { lengthCm: 12, widthCm: 13, heightCm: 11, weightGrams: 450 },
  azulejo: { lengthCm: 22, widthCm: 22, heightCm: 3, weightGrams: 340 }
};
const cart = (id, quantity) => ({ product: { id }, quantity });

test('mede caixa externa, inclui tara e separa volumes sem exceder capacidade', () => {
  const packaging = validatePackaging({ boxes, products });
  const single = packCart([cart('caneca', 1)], packaging);
  assert.deepEqual(single, [{ boxId: 'P', lengthCm: 16, widthCm: 15, heightCm: 15, weightGrams: 550, products: { caneca: 1 } }]);
  const group = packCart([cart('caneca', 3)], packaging);
  assert.deepEqual(group.map(({ boxId, weightGrams }) => [boxId, weightGrams]), [['M', 1100], ['P', 550]]);
  const mixed = packCart([cart('caneca', 1), cart('azulejo', 1)], packaging);
  assert.deepEqual(mixed.map(parcel => parcel.weightGrams), [990]);
  assert.deepEqual(mixed[0].products, { azulejo: 1, caneca: 1 });
  assert.deepEqual(mixed, packCart([cart('azulejo', 1), cart('caneca', 1)], packaging));
  assert.equal(packCart([cart('sem-medidas', 1)], packaging), null);
  const fragile = validatePackaging({ boxes, products: { ...products, azulejo: { ...products.azulejo, stackable: false } } });
  assert.equal(packCart([cart('azulejo', 1), cart('caneca', 1)], fragile).length, 2);

  const limited = validatePackaging({ boxes: [{ ...boxes[1], maxWeightGrams: 1000 }], products });
  assert.equal(packCart([cart('caneca', 2)], limited).length, 2);
  assert.throws(() => validatePackaging({ boxes: [{ ...boxes[0], lengthCm: 101 }], products }));
  assert.throws(() => validatePackaging({ boxes: [{ ...boxes[0], innerLengthCm: 17 }], products }));
});

test('sugere dimensões internas com folga e usa caixas reais para cotação', () => {
  const protectedMug = protectProduct(products.caneca);
  const packaging = validatePackaging({ boxes, products: { caneca: protectedMug } });
  assert.deepEqual(suggestCartBoxes([cart('caneca', 2)], packaging), [
    { lengthCm: 16, widthCm: 15, heightCm: 28, weightGrams: 900, products: { caneca: 2 } }
  ]);
  assert.deepEqual(packCart([cart('caneca', 2)], packaging).map(parcel => parcel.boxId), ['M', 'M']);
  assert.equal(protectProduct({ weightGrams: 410 }), null);
  assert.equal(protectProduct({ weightGrams: 410 }, products.caneca).lengthCm, 12);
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
  const parcels = packCart([cart('caneca', 3)], validatePackaging({ boxes, products }));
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

test('cota estimativas individuais e agrupadas com medidas externas e tara única', async () => {
  const { readFile } = await import('node:fs/promises');
  const estimates = JSON.parse(await readFile(new URL('../data/shipping-estimates.json', import.meta.url)));
  const catalog = Object.fromEntries(Object.entries(estimates).map(([id, entry]) => [id, protectProduct(entry)]));
  const one = packCart([cart('caneca-chopp', 1)], { products: catalog, boxes: [] });
  const grouped = validatePackaging({
    products: catalog,
    boxes: [{
      id: 'caixa-mista', lengthCm: 26, widthCm: 23, heightCm: 34,
      innerLengthCm: 25, innerWidthCm: 22, innerHeightCm: 33, weightGrams: 150, includesItemProtection: false
    }]
  });
  const double = packCart([cart('caneca-chopp', 2)], grouped);
  const mixed = packCart([cart('caneca-chopp', 1), cart('squeeze-termico-bambu', 1)], grouped);
  assert.equal(double.length, 1);
  assert.equal(mixed.length, 1);
  assert.deepEqual(mixed[0].products, { 'caneca-chopp': 1, 'squeeze-termico-bambu': 1 });
  assert.equal(double[0].fragile, true);
  assert.equal(double[0].estimated, true);
  const previousBox = { ...grouped.boxes[0], includesItemProtection: true };
  assert.equal(packCart([cart('caneca-chopp', 2)], { ...grouped, boxes: [previousBox] })[0].weightGrams, 1530);
  assert.equal(packCart([cart('caneca-chopp', 2)], { products: catalog, boxes: [] }).length, 2);

  const sent = [];
  const correios = createCorreios({
    env: { CORREIOS_USUARIO: 'fixture', CORREIOS_CODIGO_ACESSO: 'fixture', CORREIOS_CARTAO_POSTAGEM: '123', CORREIOS_PAC: '03298' },
    fetcher: async (url, options) => {
      const input = JSON.parse(options.body);
      if (url.includes('/token/')) return Response.json({ token: 'fixture' });
      if (url.includes('/prazo/')) return Response.json([{ coProduto: '03298', prazoEntrega: 5, entregaDomiciliar: 'S' }]);
      sent.push(...input.parametrosProduto.map(row => [row.comprimento, row.largura, row.altura, row.psObjeto]));
      return Response.json(input.parametrosProduto.map(row => ({ ...row, pcFinal: '19,90' })));
    }
  });
  for (const parcels of [one, double, mixed]) {
    assert.equal((await correios.quote('19801001', parcels))[0].price, 19.9);
  }
  assert.deepEqual(sent, [
    ['17', '13', '20', '900'],
    ['26', '23', '34', '1610'],
    ['26', '23', '34', '1240']
  ]);
});
