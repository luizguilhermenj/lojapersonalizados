import { randomUUID } from 'node:crypto';

const POSTING_CEP = '86041346';
export const packagingDimensions = ['lengthCm', 'widthCm', 'heightCm'];
const dimensions = packagingDimensions;
const volume = (length, width, height) => length * width * height;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const validUnit = item => item && [...dimensions, 'weightGrams'].every(key => positiveInteger(item[key]));
const axes = ['x', 'y', 'z'];
const overlap = (a, b, axis) => a[axis] < b.end[axis] && b[axis] < a.end[axis];

export function protectedMeasurement(item, existing) {
  if (!item) return existing ? { ...existing, protectedUnit: true } : null;
  if (item.protectedUnit === true) return item;
  const protectedItem = item.protected;
  return {
    ...Object.fromEntries(dimensions.map(key => [key, protectedItem?.[key]
      ?? (item[key] == null ? existing?.[key] ?? null : Math.ceil(item[key] + 3))])),
    weightGrams: protectedItem?.weightGrams ?? item.weightGrams,
    fragile: Boolean(item.fragile),
    stackable: item.stackable !== false,
    estimated: Boolean(item.estimated || !protectedItem),
    protectedUnit: true
  };
}

function fitsPostalLimits(length, width, height, weight) {
  return length >= 11 && width >= 6 && height >= 1
    && Math.max(length, width, height) <= 100 && length + width + height <= 200
    && weight <= 30000;
}

function placeItems(items, reverseBase) {
  let bounds = { x: 0, y: 0, z: 0 };
  const placed = [];
  const corners = new Map([['0,0,0', bounds]]);
  function corner(x, y, z) {
    corners.set(`${x},${y},${z}`, { x, y, z });
  }

  for (const { length, width, height, noLoad } of items) {
    let best;
    const orientations = [[length, width], [width, length]];
    if (reverseBase) orientations.reverse();
    for (const point of corners.values()) {
      for (const [x, y] of orientations) {
        const end = { x: point.x + x, y: point.y + y, z: point.z + height };
        const candidate = { ...point, end, noLoad };
        if (placed.some(part => overlap(part, candidate, 'x') && overlap(part, candidate, 'y')
          && (overlap(part, candidate, 'z') || (part.noLoad && candidate.z >= part.end.z)
            || (noLoad && part.z >= candidate.end.z)))) continue;
        if (point.z && !placed.some(part => !part.noLoad && part.end.z === point.z
          && part.x <= point.x && part.y <= point.y && part.end.x >= end.x && part.end.y >= end.y)) continue;
        const outer = Object.fromEntries(axes.map(axis => [axis, Math.max(bounds[axis], end[axis])]));
        if (Math.max(...Object.values(outer)) > 1000 || outer.x + outer.y + outer.z > 2000) continue;
        const score = volume(outer.x, outer.y, outer.z);
        if (!best || score < best.score || (score === best.score && point.z < best.part.z)) {
          best = { score, part: candidate, outer };
        }
      }
    }
    if (!best) return null;
    const { part } = best;
    placed.push(part);
    bounds = best.outer;
    corner(part.end.x, part.y, part.z);
    corner(part.x, part.end.y, part.z);
    if (!noLoad) corner(part.x, part.y, part.end.z);
  }
  const lengthCm = Math.ceil(Math.max(bounds.x, bounds.y) / 10);
  const widthCm = Math.ceil(Math.min(bounds.x, bounds.y) / 10);
  return { lengthCm, widthCm, heightCm: Math.ceil(bounds.z / 10) };
}

export function packCart(cart, packaging) {
  const items = [];
  const products = {};
  let contentsWeight = 0;
  let fragile = false;
  let estimated = false;
  for (const { product, quantity } of cart) {
    const item = Object.hasOwn(packaging.products, product.id) && packaging.products[product.id];
    if (!item || !dimensions.every(key => Number.isFinite(item[key]) && item[key] > 0)
      || !positiveInteger(item.weightGrams) || !positiveInteger(quantity) || items.length + quantity > 100) return null;
    contentsWeight += item.weightGrams * quantity;
    if (contentsWeight >= 30000) return null;
    fragile ||= Boolean(item.fragile);
    estimated ||= Boolean(item.estimated);
    products[product.id] = (products[product.id] ?? 0) + quantity;
    const millimeters = key => Math.ceil(item[key] * 10);
    const length = millimeters('lengthCm');
    const width = millimeters('widthCm');
    const height = millimeters('heightCm');
    for (let i = 0; i < quantity; i++) items.push({ length, width, height, noLoad: item.fragile || item.stackable === false });
  }
  if (!items.length) return null;

  const byVolume = (a, b) => volume(b.length, b.width, b.height) - volume(a.length, a.width, a.height);
  items.sort(byVolume);
  const arrangements = [
    placeItems(items, false),
    placeItems([...items].sort((a, b) => Number(a.noLoad) - Number(b.noLoad) || b.length * b.width - a.length * a.width || byVolume(a, b)), true),
    placeItems([...items].sort((a, b) => b.height - a.height || byVolume(a, b)), false)
  ].filter(Boolean);

  function parcel(box) {
    const weightGrams = contentsWeight + box.weightGrams;
    return {
      boxId: box.id, lengthCm: box.lengthCm, widthCm: box.widthCm, heightCm: box.heightCm,
      weightGrams, products, ...(fragile && { fragile: true }), ...((estimated || box.estimated) && { estimated: true }),
      ...(box.estimated && { estimatedBox: true, innerLengthCm: box.innerLengthCm, innerWidthCm: box.innerWidthCm, innerHeightCm: box.innerHeightCm })
    };
  }
  const registered = packaging.boxes.find(box => contentsWeight + box.weightGrams <= (box.maxWeightGrams ?? 30000)
    && fitsPostalLimits(box.lengthCm, box.widthCm, box.heightCm, contentsWeight + box.weightGrams)
    && arrangements.some(inner => inner.lengthCm <= box.innerLengthCm
      && inner.widthCm <= box.innerWidthCm && inner.heightCm <= box.innerHeightCm));
  if (registered) return [parcel(registered)];

  const alternatives = arrangements.map(inner => {
    const lengthCm = Math.max(11, inner.lengthCm + 1);
    const widthCm = Math.max(6, inner.widthCm + 1);
    const heightCm = inner.heightCm + 1;
    const surfaceCm2 = 2 * (lengthCm * widthCm + lengthCm * heightCm + widthCm * heightCm);
    // 600 g/m² de papelão ondulado com 20% adicionais para abas e junções.
    const weightGrams = Math.ceil(surfaceCm2 * 0.072);
    return {
      id: 'caixa-sugerida', lengthCm, widthCm, heightCm, weightGrams, estimated: true,
      innerLengthCm: inner.lengthCm, innerWidthCm: inner.widthCm, innerHeightCm: inner.heightCm
    };
  }).filter(box => fitsPostalLimits(box.lengthCm, box.widthCm, box.heightCm, contentsWeight + box.weightGrams))
    .sort((a, b) => volume(a.lengthCm, a.widthCm, a.heightCm) - volume(b.lengthCm, b.widthCm, b.heightCm));
  return alternatives.length ? [parcel(alternatives[0])] : null;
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
