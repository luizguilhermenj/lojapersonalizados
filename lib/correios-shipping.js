import { randomUUID } from 'node:crypto';

const POSTING_CEP = '86041346';
export const packagingDimensions = ['lengthCm', 'widthCm', 'heightCm'];
const dimensions = packagingDimensions;
const protectionCm = 3;
const volume = (length, width, height) => length * width * height;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const validUnit = item => item && [...dimensions, 'weightGrams'].every(key => positiveInteger(item[key]));

export function protectProduct(item, existing) {
  const protectedItem = { ...item };
  for (const key of dimensions) {
    protectedItem[key] = item.protected?.[key] ?? (item[key] == null ? existing?.[key] : Math.ceil(item[key] + protectionCm));
  }
  protectedItem.rawWeightGrams = item.weightGrams;
  protectedItem.weightGrams = item.protected?.weightGrams ?? item.weightGrams;
  return validUnit(protectedItem) ? protectedItem : null;
}

export function suggestCartBoxes(cart, packaging) {
  return buildParcels(cart, packaging.products, stack =>
    stack.weightGrams < 30000 && dimensions.every(key => stack[key] <= 100)
      && Math.max(11, stack.lengthCm) + Math.max(6, stack.widthCm) + stack.heightCm <= 200
      ? stack : null)
    ?.map(({ stack, products }) => ({
      lengthCm: stack.lengthCm, widthCm: stack.widthCm, heightCm: stack.heightCm,
      weightGrams: stack.weightGrams, products, ...(stack.fragile && { fragile: true }), ...(stack.estimated && { estimated: true })
    })) ?? null;
}

export function packCart(cart, packaging) {
  const gross = (stack, box) =>
    (box.includesItemProtection === false ? stack.weightGrams : stack.rawWeightGrams ?? stack.weightGrams) + box.weightGrams;
  const chooseBox = stack => packaging.boxes.find(box => gross(stack, box) <= Math.min(box.maxWeightGrams ?? 30000, 30000)
    && stack.lengthCm <= box.innerLengthCm && stack.widthCm <= box.innerWidthCm && stack.heightCm <= box.innerHeightCm);
  const individualBox = stack => {
    const item = stack.individual;
    if (!validUnit(item) || item.weightGrams < stack.weightGrams || item.weightGrams > 30000
      || item.lengthCm < Math.max(11, stack.lengthCm) || item.widthCm < Math.max(6, stack.widthCm)
      || item.heightCm < stack.heightCm || dimensions.some(key => item[key] > 100)
      || item.lengthCm + item.widthCm + item.heightCm > 200) return null;
    return { ...item, id: `individual-${stack.productId}`, individual: true };
  };
  return buildParcels(cart, packaging.products, chooseBox, individualBox)
    ?.map(({ stack, box, products }) => ({
      boxId: box.id, lengthCm: box.lengthCm, widthCm: box.widthCm,
      heightCm: box.heightCm, weightGrams: box.individual ? box.weightGrams : gross(stack, box), products,
      ...(stack.fragile && { fragile: true }), ...(stack.estimated && { estimated: true })
    })) ?? null;
}

function buildParcels(cart, catalog, chooseBox, individualBox = () => null) {
  const units = [];
  for (const { product, quantity } of cart) {
    const unit = Object.hasOwn(catalog, product.id) && catalog[product.id];
    if (!validUnit(unit) || !positiveInteger(quantity) || quantity > 100) return null;
    for (let i = 0; i < quantity; i++) units.push({ ...unit, productId: product.id });
  }
  units.sort((a, b) => b.lengthCm * b.widthCm - a.lengthCm * a.widthCm
    || b.weightGrams - a.weightGrams || b.heightCm - a.heightCm || a.productId.localeCompare(b.productId));

  const parcels = [];
  for (const unit of units) {
    const lengthCm = Math.max(unit.lengthCm, unit.widthCm);
    const widthCm = Math.min(unit.lengthCm, unit.widthCm);
    const previous = parcels.at(-1);
    if (previous?.stackable && unit.stackable !== false) {
      const base = previous.stack;
      const weightGrams = base.weightGrams + unit.weightGrams;
      const rawWeightGrams = (base.rawWeightGrams ?? base.weightGrams) + (unit.rawWeightGrams ?? unit.weightGrams);
      const fragile = Boolean(base.fragile || unit.fragile);
      const estimated = Boolean(base.estimated || unit.estimated);
      const byHeight = !fragile && previous.axis !== 'width' && {
        lengthCm: Math.max(base.lengthCm, lengthCm), widthCm: Math.max(base.widthCm, widthCm),
        heightCm: base.heightCm + unit.heightCm
      };
      const byWidth = previous.axis !== 'height' && [
        [lengthCm, widthCm], [widthCm, lengthCm]
      ].map(([length, width]) => {
        const edges = [Math.max(base.lengthCm, length), base.widthCm + width];
        return { lengthCm: Math.max(...edges), widthCm: Math.min(...edges), heightCm: Math.max(base.heightCm, unit.heightCm) };
      });
      const placements = [[byHeight, 'height'], ...(byWidth || []).map(shape => [shape, 'width'])];
      const fit = placements.flatMap(([shape, axis]) => {
        if (!shape) return [];
        const stack = { ...shape, weightGrams, rawWeightGrams, fragile, estimated };
        const box = chooseBox(stack);
        return box ? [{ stack, box, axis }] : [];
      }).sort((a, b) => volume(...dimensions.map(key => a.box[key])) - volume(...dimensions.map(key => b.box[key])))[0];
      if (fit) {
        Object.assign(previous, fit);
        previous.products[unit.productId] = (previous.products[unit.productId] || 0) + 1;
        continue;
      }
    }
    const stack = { ...unit, lengthCm, widthCm };
    const box = chooseBox(stack) ?? individualBox(stack);
    if (!box) return null;
    parcels.push({ stack, box, stackable: unit.stackable !== false, products: { [unit.productId]: 1 } });
  }
  return parcels;
}

export function validatePackaging(packaging) {
  if (!packaging?.products || typeof packaging.products !== 'object' || !Array.isArray(packaging.boxes) || !packaging.boxes.length) {
    throw new Error('Cadastro de embalagens inválido.');
  }
  const ids = new Set();
  const boxes = packaging.boxes.map(box => {
    if (!validUnit(box) || typeof box.id !== 'string' || !box.id || ids.has(box.id)
      || (box.includesItemProtection != null && typeof box.includesItemProtection !== 'boolean')
      || dimensions.some(key => box[key] > 100)
      || box.lengthCm < 11 || box.widthCm < 6
      || box.lengthCm + box.widthCm + box.heightCm > 200
      || (box.maxWeightGrams != null && (!positiveInteger(box.maxWeightGrams) || box.maxWeightGrams <= box.weightGrams))
      || [['innerLengthCm','lengthCm'], ['innerWidthCm','widthCm'], ['innerHeightCm','heightCm']]
        .some(([inner, outer]) => !positiveInteger(box[inner]) || box[inner] > box[outer])) {
      throw new Error('Caixa fora dos limites ou com medidas inválidas.');
    }
    ids.add(box.id);
    return { ...box, innerLengthCm: Math.max(box.innerLengthCm, box.innerWidthCm),
      innerWidthCm: Math.min(box.innerLengthCm, box.innerWidthCm) };
  }).sort((a, b) => volume(a.lengthCm, a.widthCm, a.heightCm) - volume(b.lengthCm, b.widthCm, b.heightCm)
    || a.weightGrams - b.weightGrams || a.id.localeCompare(b.id));
  if (!Object.values(packaging.products).every(unit => validUnit(unit) && (unit.stackable == null || typeof unit.stackable === 'boolean'))) throw new Error('Produto com medidas inválidas.');
  return { products: packaging.products, boxes };
}

function priceInCents(value) {
  if (typeof value !== 'string' || !/^\d{1,7}[,.]\d{2}$/.test(value)) return null;
  const cents = Number(value.replace(/[,.]/, ''));
  return cents > 0 ? cents : null;
}

export function createCorreios({ env = process.env, fetcher = fetch } = {}) {
  const { CORREIOS_USUARIO: user, CORREIOS_CODIGO_ACESSO: accessCode,
    CORREIOS_CARTAO_POSTAGEM: card,
    CORREIOS_PAC: pac, CORREIOS_SEDEX: sedex } = env;
  const productionUrl = 'https://api.correios.com.br';
  const base = env.CORREIOS_HOMOLOGACAO === 'true' ? 'https://apihom.correios.com.br' : productionUrl;
  const services = [{ id: 'pac', label: 'PAC · Correios', code: pac }, { id: 'sedex', label: 'SEDEX · Correios', code: sedex }]
    .filter(service => /^\d{5}$/.test(service.code || ''));
  const configured = Boolean(user && accessCode && /^\d+$/.test(card || '')
    && services.length && (!pac || /^\d{5}$/.test(pac)) && (!sedex || /^\d{5}$/.test(sedex)) && (!pac || pac !== sedex));
  const cache = new Map();
  let tokenPromise;
  let token;
  let expires = 0;
  let activeQuotes = 0;

  async function post(path, authorization, body) {
    const response = await fetcher(base + path, {
      method: 'POST', redirect: 'error',
      headers: { Authorization: authorization, Accept: 'application/json', 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4500), body: JSON.stringify(body)
    });
    if (!response.ok) throw Object.assign(new Error('Consulta Correios indisponível.'), { status: response.status });
    return response.json();
  }

  function getToken() {
    if (token && Date.now() < expires) return Promise.resolve(token);
    tokenPromise ??= post('/token/v1/autentica/cartaopostagem',
      'Basic ' + Buffer.from(`${user}:${accessCode}`).toString('base64'), { numero: card })
      .then(result => {
        if (typeof result.token !== 'string' || !result.token) throw new Error('Token Correios inválido.');
        token = result.token;
        const upstreamExpiration = Date.parse(result.expiraEm || result.expiracao || '');
        expires = Number.isFinite(upstreamExpiration)
          ? Math.min(Date.now() + 20 * 60000, upstreamExpiration - 60000) : Date.now() + 5 * 60000;
        return token;
      }).finally(() => { tokenPromise = null; });
    return tokenPromise;
  }

  async function requestQuotes(cep, parcels, retry = true) {
    const currentToken = await getToken();
    const bearer = 'Bearer ' + currentToken;
    const idLote = randomUUID().replaceAll('-', '').slice(0, 10);
    const route = { cepOrigem: POSTING_CEP, cepDestino: cep };
    const priceRows = services.flatMap(({ code }, index) => parcels.map((parcel, number) => ({
      ...route, coProduto: code, nuRequisicao: String(index * parcels.length + number + 1),
      psObjeto: String(parcel.weightGrams), tpObjeto: '2', comprimento: String(parcel.lengthCm),
      largura: String(parcel.widthCm), altura: String(parcel.heightCm)
    })));
    const timeRows = services.map(({ code }, index) => ({ ...route, coProduto: code, nuRequisicao: String(index + 1) }));
    let prices, times;
    try {
      const batches = [];
      for (let i = 0; i < priceRows.length; i += 100) {
        batches.push(post('/preco/v1/nacional', bearer, { idLote: `${idLote}-${batches.length + 1}`, parametrosProduto: priceRows.slice(i, i + 100) }));
      }
      const [quotedBatches, quotedTimes] = await Promise.all([
        Promise.all(batches), post('/prazo/v1/nacional', bearer, { idLote, parametrosPrazo: timeRows })
      ]);
      if (!quotedBatches.every(Array.isArray) || !Array.isArray(quotedTimes)) throw new Error('Resposta Correios inválida.');
      prices = quotedBatches.flat();
      times = quotedTimes;
    } catch (error) {
      if (!retry || error.status !== 401) throw error;
      if (token === currentToken) token = null;
      return requestQuotes(cep, parcels, false);
    }
    return services.flatMap((service, index) => {
      const time = times.find(row => row?.coProduto === service.code);
      if (!time || time.txErro || time.entregaDomiciliar !== 'S' || !Number.isInteger(time.prazoEntrega) || time.prazoEntrega < 0) return [];
      const servicePrices = priceRows.filter(row => row.coProduto === service.code).map(request => {
        const price = prices.find(row => row?.coProduto === service.code && String(row.nuRequisicao) === request.nuRequisicao);
        return price?.txErro ? null : priceInCents(price?.pcFinal);
      });
      if (servicePrices.includes(null)) return [];
      return [{
        id: service.id, label: service.label, serviceCode: service.code,
        price: servicePrices.reduce((sum, price) => sum + price, 0) / 100,
        days: time.prazoEntrega, parcels: parcels.map((parcel, i) => ({ ...parcel, price: servicePrices[i] / 100 }))
      }];
    });
  }

  async function quote(cep, parcels) {
    if (!configured) return [];
    const key = JSON.stringify([cep, parcels]);
    const cached = cache.get(key);
    if (cached && cached.until > Date.now()) return cached.result;
    if (activeQuotes >= 8) throw new Error('Limite de consultas simultâneas.');
    if (cache.size >= 256) {
      for (const [oldKey, entry] of cache) if (entry.until <= Date.now()) cache.delete(oldKey);
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
    }
    activeQuotes++;
    const result = requestQuotes(cep, parcels);
    const entry = { until: Infinity, result };
    cache.set(key, entry);
    try {
      const options = await result;
      entry.until = Date.now() + 120000;
      return options;
    } catch (error) {
      if (cache.get(key) === entry) cache.delete(key);
      throw error;
    } finally {
      activeQuotes--;
    }
  }
  return { configured, origin: POSTING_CEP, quote };
}
