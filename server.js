import { createMelhorEnvio } from './lib/melhor-envio.js';
import { createNeonStoreData } from './lib/neon-store-data.js';
import { artworkFile, mugPersonalization, parsePersonalization, sanitizeArtwork, storeArtwork } from './lib/personalized-art.js';
import { cents, couponCode, validCouponCode, couponDiscount, productSubtotal, paymentItems } from './lib/commerce.js';
import { createOrderConfirmation, createSaleNotification, createOrderStatusNotification } from './lib/order-confirmation.js';
import { createCorreios, packCart, packagingDimensions, protectedMeasurement, validatePackaging } from './lib/correios-shipping.js';
import { publishedSqueezeArts } from './lib/squeeze-arts.js';
import { createCatalog } from './lib/art-catalog.js';
import { SyncError, cloudinaryConfig } from './lib/cloudinary-arts.js';
import { createNeonArtStore } from './lib/neon-art-store.js';
import { createDurableCatalog } from './lib/durable-art-catalog.js';
import 'dotenv/config';
import { createThemeStore } from './themes/store.js';
import { themeRoutes } from './routes/themes.js';
import express from 'express';
import compression from 'compression';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
const WHATSAPP_STORE_NUMBER = process.env.WHATSAPP_STORE_NUMBER || '5543984244532';
const MP_ACCESS_TOKEN = process.env.MP_ACCESS_TOKEN?.trim().replace(/^APP_USR_SEU_TOKEN$/, '') || '';
const configuredProductionDays = Number(process.env.STORE_PRODUCTION_DAYS);
const defaultProductionDays = Number.isInteger(configuredProductionDays) && configuredProductionDays >= 1
  && configuredProductionDays <= 90 ? configuredProductionDays : null;
const emailOptions = { apiKey: process.env.RESEND_API_KEY, from: process.env.STORE_EMAIL_FROM, baseUrl: BASE_URL };
const sendOrderStatus = createOrderStatusNotification(emailOptions);
const orderEmails = [
  ['confirmationEmail', createOrderConfirmation(emailOptions)],
  ['saleNotificationEmail', createSaleNotification({ ...emailOptions, to: process.env.STORE_SALES_EMAIL_TO })]
].filter(([, send]) => send);
const DATA_DIR = path.join(__dirname, 'data');
const STORE_DIR = process.env.STORE_DATA_DIR ? path.resolve(process.env.STORE_DATA_DIR) : DATA_DIR;
const MP_WEBHOOK_SECRET = process.env.MP_WEBHOOK_SECRET || '';
const MP_SANDBOX = process.env.MP_SANDBOX === 'true';
const storeBackend = process.env.STORE_DATA_BACKEND?.trim() || 'local';
if (!['local', 'neon'].includes(storeBackend)) throw new Error('STORE_DATA_BACKEND deve ser local ou neon.');
if (storeBackend === 'neon' && !process.env.DATABASE_URL?.trim()) {
  throw new Error('Configure DATABASE_URL para usar o Neon como armazenamento da loja.');
}
const neonData = storeBackend === 'neon' ? createNeonStoreData(process.env.DATABASE_URL.trim()) : null;
const durableStore = Boolean(neonData || process.env.STORE_DATA_DIR);
const route = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const ARTWORK_DIR = path.join(STORE_DIR, 'customer-art');
const PUBLIC_DIR = path.join(__dirname, 'public');
const FILES = {
  products: path.join(DATA_DIR, 'products.json'),
  users: path.join(STORE_DIR, 'users.json'),
  orders: path.join(STORE_DIR, 'orders.json'),
  sessions: path.join(STORE_DIR, 'sessions.json'),
  production: path.join(STORE_DIR, 'production-days.json'),
  commerce: path.join(STORE_DIR, 'commerce.json')
};
const ADMIN_ORDER_STATUSES = ['aguardando_pagamento', 'aguardando_processamento', 'em_producao', 'enviado', 'entregue', 'cancelado'];

app.disable('x-powered-by');
app.use(compression());
const contentPolicy = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:", "object-src 'none'", "base-uri 'none'",
  "frame-ancestors 'self'", "form-action 'self'"
].join('; ');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', contentPolicy);
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.get('/resultado.html', (req, res) => {
  const params = new URLSearchParams();
  const orderId = req.query.order_id;
  const paymentId = req.query.payment_id || req.query.collection_id;
  if (typeof orderId === 'string' && /^[a-f0-9-]{36}$/i.test(orderId)) params.set('order_id', orderId);
  if (typeof paymentId === 'string' && /^\d{1,24}$/.test(paymentId)) params.set('payment_id', paymentId);
  const query = params.toString();
  res.redirect(302, '/pages/resultado.html' + (query ? '?' + query : ''));
});
app.use(express.static(PUBLIC_DIR, {
  setHeaders(res, file) {
    // Recursos sem hash: imagens podem ser reutilizadas; documentos e código revalidam.
    const image = /\.(?:svg|webp|avif|png|jpe?g)$/i.test(file);
    res.setHeader('Cache-Control', image ? 'public, max-age=86400' : 'public, max-age=0, must-revalidate');
  }
}));

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf-8')); }
function writeJson(file, data) {
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
const defaults = { users: [], orders: [], sessions: [], production: {}, commerce: { prices: {}, coupons: {} } };
function readLocal(key) {
  try { return readJson(FILES[key]); }
  catch (error) {
    if (error.code === 'ENOENT') return structuredClone(defaults[key]);
    throw error;
  }
}
const readData = key => neonData ? neonData.read(key) : readLocal(key);
async function mutateData(key, change) {
  if (neonData) return neonData.mutate(key, change);
  const data = readLocal(key);
  const before = JSON.stringify(data);
  const result = change(data);
  if (before !== JSON.stringify(data)) writeJson(FILES[key], data);
  return result;
}
const productionOverrides = () => readData('production');
const commerceSettings = () => readData('commerce');
async function products() {
  const [overrides, { prices }] = await Promise.all([productionOverrides(), commerceSettings()]);
  return readJson(FILES.products).map(product => {
    const basePrice = Object.hasOwn(prices, product.id) ? prices[product.id] / 100 : product.price;
    const sizePricing = product.sizes?.some(size => size.price != null) ?? false;
    const sizes = product.sizes?.map(size => ({
      ...size, price: (prices[`${product.id}:${size.id}`] ?? ((size.price ?? basePrice) * 100)) / 100
    }));
    return {
      ...product, ...(sizes && { sizes, sizePricing }),
      price: sizePricing ? Math.min(...sizes.map(size => size.price)) : basePrice,
      productionDays: Object.hasOwn(overrides, product.id) ? overrides[product.id] : defaultProductionDays
    };
  });
}
function cartProductionDays(cart) {
  const deadlines = cart.map(({ product }) => product.productionDays);
  return deadlines.some(days => days == null) ? null : Math.max(...deadlines);
}
const users = () => readData('users');
const orders = () => readData('orders');
const sessions = () => readData('sessions');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('base64');
  return `scrypt$${salt}$${derived}`;
}
function verifyPassword(password, stored) {
  const [algo, salt, hash] = String(stored || '').split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('base64');
  const storedHash = Buffer.from(hash);
  const actualHash = Buffer.from(derived);
  return storedHash.length === actualHash.length && crypto.timingSafeEqual(storedHash, actualHash);
}
function normalizeBrazilPhone(value) {
  if (typeof value !== 'string' || value.length > 24 || !/^[+\d().\s-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  const hasCountryCode = digits.length >= 12 || value.trim().startsWith('+');
  const local = hasCountryCode && digits.startsWith('55') ? digits.slice(2) : digits;
  if ((hasCountryCode && !digits.startsWith('55')) || !/^[1-9]{2}(?:9\d{8}|[2-5]\d{7})$/.test(local)) return null;
  return `55${local}`;
}
function safeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    ...(user.phone && { phone: user.phone }),
    role: user.role,
    lastAdminSeenAt: user.lastAdminSeenAt || null
  };
}
const SESSION_DURATION = 7 * 86400000;
const activeSession = session => Date.now() - Date.parse(session.createdAt) < SESSION_DURATION;

async function createSession(userId) {
  const token = crypto.randomUUID();
  await mutateData('sessions', all => {
    all.splice(0, all.length, ...all.filter(activeSession));
    all.push({ token, userId, createdAt: new Date().toISOString() });
  });
  return token;
}
const auth = route(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Não autenticado.' });
  const session = (await sessions()).find(item => item.token === token && activeSession(item));
  if (!session) return res.status(401).json({ error: 'Sessão inválida.' });
  const user = (await users()).find(item => item.id === session.userId);
  if (!user || (user.role === 'admin' && legacyAdminHash && user.passwordHash === legacyAdminHash)) return res.status(401).json({ error: 'Usuário não encontrado.' });
  req.user = user;
  req.token = token;
  next();
});
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Acesso restrito ao administrador.' });
  next();
}
function normalizeOrderStatus(status, fallback = 'aguardando_processamento') {
  const clean = String(status || '').trim();
  return ADMIN_ORDER_STATUSES.includes(clean) ? clean : fallback;
}
function normalizeAdminOrder(order) {
  const normalizedStatus = normalizeOrderStatus(
    order.orderStatus === 'pago' || (order.orderStatus === 'aguardando_pagamento' && order.paymentStatus === 'approved')
      ? 'aguardando_processamento'
      : (!order.paidAt && order.paymentStatus !== 'approved' && order.orderStatus === 'aguardando_processamento')
        ? 'aguardando_pagamento' : order.orderStatus,
    normalizeOrderStatus(order.shippingStatus, 'aguardando_processamento')
  );
  return {
    ...order,
    orderStatus: normalizedStatus,
    shippingStatus: normalizedStatus,
    adminPopupSeenAt: order.adminPopupSeenAt || null,
    lastStatusChangeAt: order.lastStatusChangeAt || order.updatedAt || order.createdAt || new Date().toISOString()
  };
}
function cepToRegion(cepRaw) {
  if (typeof cepRaw !== 'string' || !/^\d{5}-?\d{3}$/.test(cepRaw.trim())) {
    throw new CheckoutError('Informe um CEP válido com 8 dígitos.');
  }
  const cep = cepRaw.trim().replace('-', '');
  const prefix = Number(cep.slice(0, 5));
  const ranges = [
    [19999, 'SP', 'sudeste'], [28999, 'RJ', 'sudeste'], [29999, 'ES', 'sudeste'], [39999, 'MG', 'sudeste'],
    [48999, 'BA', 'nordeste'], [49999, 'SE', 'nordeste'], [56999, 'PE', 'nordeste'], [57999, 'AL', 'nordeste'],
    [58999, 'PB', 'nordeste'], [59999, 'RN', 'nordeste'], [63999, 'CE', 'nordeste'], [64999, 'PI', 'nordeste'],
    [65999, 'MA', 'nordeste'], [68899, 'PA', 'norte'], [68999, 'AP', 'norte'], [69299, 'AM', 'norte'],
    [69399, 'RR', 'norte'], [69899, 'AM', 'norte'], [69999, 'AC', 'norte'], [72799, 'DF', 'centro-oeste'],
    [72999, 'GO', 'centro-oeste'], [73699, 'DF', 'centro-oeste'], [76799, 'GO', 'centro-oeste'],
    [76999, 'RO', 'norte'], [77999, 'TO', 'norte'], [78999, 'MT', 'centro-oeste'], [79999, 'MS', 'centro-oeste'],
    [87999, 'PR', 'sul'], [89999, 'SC', 'sul'], [99999, 'RS', 'sul']
  ];
  if (prefix < 1000) throw new CheckoutError('Informe um CEP válido.');
  const [, state, region] = ranges.find(([end]) => prefix <= end);
  return { cep, region, state };
}
class CheckoutError extends Error {}
async function validateCart(items) {
  if (!Array.isArray(items) || !items.length || items.length > 50) {
    throw new CheckoutError('O carrinho deve ter entre 1 e 50 linhas de produtos.');
  }
  const catalog = new Map((await products()).map(product => [product.id, product]));
  let quantity = 0;
  return items.map(item => {
    const product = catalog.get(item?.productId);
    if (!product || !Number.isFinite(product.price) || product.price <= 0) {
      throw new CheckoutError('Há um produto indisponível no carrinho.');
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || (quantity += item.quantity) > 100) {
      throw new CheckoutError('O carrinho deve ter entre 1 e 100 unidades inteiras.');
    }
    if (item.variationId != null && (typeof item.variationId !== 'string' || item.variationId.length > 200)) {
      throw new CheckoutError('Arte inválida.');
    }
    const personalization = item.personalization == null ? null : parsePersonalization(item.personalization, product.id, item.variationId);
    if (item.personalization != null && !personalization) throw new CheckoutError('Personalização inválida.');
    const size = product.sizes?.find(option => option.id === item.sizeId);
    if ((product.sizes || item.sizeId != null) && !size) {
      throw new CheckoutError(`Escolha um tamanho válido para ${product.name}.`);
    }
    return { product: size ? { ...product, price: size.price } : product,
      quantity: item.quantity, variationId: item.variationId, personalization, size };
  });
}
const correios = createCorreios();
const shippingEstimates = readJson(path.join(DATA_DIR, 'shipping-estimates.json'));
let filePackaging;
if (process.env.CORREIOS_EMBALAGENS_FILE) {
  try {
    filePackaging = validatePackaging(readJson(path.resolve(process.env.CORREIOS_EMBALAGENS_FILE)));
  } catch {
    console.error('Cadastro de embalagens dos Correios inválido. Entregas indisponíveis.');
  }
}

function activePackaging(settings) {
  const registered = settings.correiosPackaging;
  const products = { ...shippingEstimates };
  for (const [id, item] of Object.entries(filePackaging?.products ?? {})) {
    products[id] = protectedMeasurement(null, item);
  }
  for (const [id, item] of Object.entries(registered?.products ?? {})) {
    products[id] = protectedMeasurement(item, filePackaging?.products[id]);
  }
  // Old box weights may include the wrap, which is now recorded on the product.
  const boxes = (registered?.boxes ?? filePackaging?.boxes ?? []).filter(box => box.includesItemProtection === false);
  return { products, boxes };
}

const melhorEnvioStorage = process.env.MELHOR_ENVIO_ENV === 'production' ? 'melhorEnvioProduction' : 'melhorEnvio';
const melhorEnvio = createMelhorEnvio({
  persistent: Boolean(neonData),
  read: async () => (await commerceSettings())[melhorEnvioStorage],
  mutate: change => mutateData('commerce', settings => {
    settings[melhorEnvioStorage] ??= {};
    return change(settings[melhorEnvioStorage]);
  })
});

const pickupShipping = { id: 'pickup', label: 'Retirar em mãos', price: 0, days: 1, regionLabel: 'Retirada em Londrina/PR' };

async function melhorEnvioShippingQuote(cep, cart, discover = false) {
  const productionDays = cartProductionDays(cart);
  const pickupQuote = { origin: 'Londrina/PR', options: [pickupShipping], productionDays };
  if (cep == null || (typeof cep === 'string' && !cep.trim())) return pickupQuote;
  const destination = cepToRegion(cep);
  const parcels = packCart(cart, activePackaging(await commerceSettings()));
  const quote = { ...pickupQuote, ...destination };
  if (!parcels) return { ...quote, notice: 'Confira as medidas dos produtos. O pedido precisa caber em uma caixa.' };
  try {
    const result = await melhorEnvio.quote(destination.cep, parcels[0], productSubtotal(cart), { discover });
    return { ...quote, ...result, options: [...result.options, pickupShipping], packageSummary: parcels[0],
      productionDays: productionDays == null ? null : productionDays + result.productionExtraDays,
      notice: result.options.length ? null : 'Nenhuma modalidade do Melhor Envio disponível para este pedido.' };
  } catch (error) {
    const notice = error.status === 503 ? error.message
      : error.name === 'TimeoutError' ? 'O Melhor Envio demorou a responder. Tente novamente.'
        : 'A consulta ao Melhor Envio está indisponível.';
    return { ...quote, notice };
  }
}

async function shippingQuote(cep, items) {
  const origin = 'Londrina/PR';
  if (cep == null || (typeof cep === 'string' && !cep.trim())) return { origin, options: [pickupShipping] };

  const destination = cepToRegion(cep);
  const quote = { origin, ...destination, options: [pickupShipping] };
  const settings = await commerceSettings();
  const parcels = packCart(items, activePackaging(settings));
  if (!parcels) return { ...quote, notice: 'Não foi possível acomodar o pedido em uma caixa dentro dos limites de postagem. Consulte a loja ou selecione retirada.' };
  const { lengthCm, widthCm, heightCm, weightGrams, estimated, estimatedBox } = parcels[0];
  const packageSummary = { lengthCm, widthCm, heightCm, weightGrams, estimated: Boolean(estimated || estimatedBox) };
  const references = (settings.shippingReferences ?? []).filter(reference => reference.cep === destination.cep
    && reference.weightGrams >= weightGrams && packagingDimensions.every(key => reference[key] >= packageSummary[key]));
  const estimates = ['PAC', 'SEDEX'].flatMap(service => {
    const reference = references.filter(item => item.service === service).sort((a, b) => a.priceCents - b.priceCents)[0];
    return reference ? [{ service, price: reference.priceCents / 100, days: reference.days }] : [];
  });
  const fallback = {
    ...quote, packageSummary, estimates,
    notice: estimates.length
      ? 'Estimativa de entrega. Confirme o valor com a loja antes de pagar.'
      : 'Frete sob consulta. Use as medidas abaixo para simular nos Correios ou solicite o valor à loja.'
  };
  if (!correios.configured) return fallback;
  try {
    const options = await correios.quote(destination.cep, parcels);
    return options.length ? {
      ...quote, packageSummary, options: [pickupShipping, ...options.map(option => ({
        ...option, regionLabel: '1 volume · prazo após postagem'
      }))]
    } : fallback;
  } catch {
    return fallback;
  }
}
async function calculateDiscount(rawCode, cart, subtotal) {
  if (rawCode == null || rawCode === '') return null;
  const code = couponCode(rawCode);
  const { coupons } = await commerceSettings();
  if (!validCouponCode(code) || !Object.hasOwn(coupons, code) || !coupons[code].active) {
    throw new CheckoutError('Cupom inválido ou inativo.');
  }
  const units = cart.reduce((sum, item) => sum + item.quantity, 0);
  const discountCents = couponDiscount(coupons[code], subtotal, units);
  if (discountCents == null) throw new CheckoutError('Este cupom não se aplica ao valor dos produtos do carrinho.');
  return { code, discountCents };
}

function slugToThemeLabel(slug) {
  const map = {
    pascoa: 'Páscoa',
    maes: 'Dia das Mães',
    namorados: 'Dia dos Namorados',
    pais: 'Dia dos Pais',
    avos: 'Dia dos Avós',
    'cactus-flores': 'Cactus e Flores',
    flores: 'Cactus e Flores',
    diversas: 'Diversas',
    diversos: 'Diversas'
  };
  return map[slug] || slug.replace(/-/g, ' ').replace(/\w/g, (char) => char.toUpperCase());
}

function buildCeramicMugArts() {
  const baseDir = path.join(PUBLIC_DIR, 'img', 'artes', 'caneca');
  const accepted = new Set(['.jpg', '.jpeg', '.png', '.webp']);
  if (!fs.existsSync(baseDir)) return [];

  const normalizeThemeSlug = (value) => String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' e ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^diversos$/, 'diversas')
    .replace(/^flores$/, 'cactus-flores');

  const prettifyName = (filename, fallbackLabel, index) => {
    const raw = filename.replace(/\.[^.]+$/, '');
    const numericOnly = /^\d+$/.test(raw.replace(/\s+/g, ''));
    if (numericOnly) return `${fallbackLabel} ${String(index).padStart(2, '0')}`;
    return raw
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const folders = fs.readdirSync(baseDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  const arts = [];

  for (const folder of folders) {
    const theme = normalizeThemeSlug(folder.name);
    const themeLabel = slugToThemeLabel(theme);
    const folderPath = path.join(baseDir, folder.name);
    const files = fs.readdirSync(folderPath)
      .filter((file) => accepted.has(path.extname(file).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' }));

    files.forEach((file, index) => {
      const fileUrl = `/img/artes/caneca/${encodeURIComponent(folder.name)}/${encodeURIComponent(file)}`;
      const name = prettifyName(file, themeLabel, index + 1);
      arts.push({
        id: `${theme}-${String(index + 1).padStart(3, '0')}`,
        name,
        description: `Arte temática de ${themeLabel.toLowerCase()} para caneca de cerâmica.`,
        theme,
        themeLabel,
        image: fileUrl
      });
    });
  }

  const themeRank = {
    pascoa: 1,
    maes: 2,
    namorados: 3,
    pais: 4,
    avos: 5,
    'cactus-flores': 6,
    diversas: 7
  };

  return arts.sort((a, b) => {
    const rankDiff = (themeRank[a.theme] || 999) - (themeRank[b.theme] || 999);
    if (rankDiff !== 0) return rankDiff;
    return a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
  });
}
function whatsappOrderUrl(order) {
  if (!WHATSAPP_STORE_NUMBER) return null;
  const number = String(WHATSAPP_STORE_NUMBER).replace(/\D/g, '');
  const items = order.items.map(item => `${item.quantity}x ${item.name}`).join(', ');
  const message = [
    `Olá! Acabei de concluir uma compra na Artize 🎉`,
    `Pedido: ${order.id.slice(0, 8)}`,
    `Cliente: ${order.customer.name}`,
    `Itens: ${items}`,
    `Entrega: ${order.shipping?.label || '-'}`,
    `Total: R$ ${order.total.toFixed(2).replace('.', ',')}`,
    '',
    'Pode me confirmar se ficou tudo certo com o pedido?'
  ].join('\n');
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
async function mpGetJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    headers: {
      Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    }
  });
  if (!response.ok) throw new Error(`Mercado Pago respondeu ${response.status}`);
  return response.json();
}
async function fetchPaymentById(paymentId) {
  if (!validPaymentId(paymentId) || !MP_ACCESS_TOKEN) return null;
  return mpGetJson(`https://api.mercadopago.com/v1/payments/${paymentId}`);
}
async function searchPaymentsByExternalReference(externalReference) {
  if (!externalReference || !MP_ACCESS_TOKEN) return [];
  const query = new URLSearchParams({ external_reference: externalReference, sort: 'date_created', criteria: 'desc' });
  const data = await mpGetJson(`https://api.mercadopago.com/v1/payments/search?${query.toString()}`);
  return Array.isArray(data?.results) ? data.results : [];
}
const validPaymentId = id => (typeof id === 'string' || Number.isSafeInteger(id)) && /^\d{1,24}$/.test(String(id));
const paymentStatuses = new Set(['approved', 'pending', 'in_process', 'authorized', 'rejected', 'cancelled', 'refunded', 'charged_back', 'in_mediation']);

function matchesPayment(order, payment) {
  return payment?.external_reference === order.id && validPaymentId(payment.id)
    && payment.currency_id === 'BRL' && Number.isFinite(payment.transaction_amount)
    && Math.round(payment.transaction_amount * 100) === Math.round(order.total * 100)
    && paymentStatuses.has(payment.status)
    && (!order.checkout?.collectorId || String(payment.collector_id) === order.checkout.collectorId)
    && (order.sandbox === undefined || payment.live_mode === !order.sandbox);
}

function updateOrder(id, change) {
  return mutateData('orders', all => {
    const order = all.find(item => item.id === id);
    if (!order) return null;
    change(order);
    return order;
  });
}

function reconcilePayment(order, payment) {
  if (!matchesPayment(order, payment)) return false;
  const paymentId = String(payment.id);
  const samePayment = String(order.paymentId) === paymentId;
  if (!samePayment && order.paymentUpdatedAt && ['approved', 'refunded', 'charged_back', 'in_mediation'].includes(order.paymentStatus)) return false;
  const timestamp = Date.parse(payment.date_last_updated);
  if (!Number.isFinite(timestamp)) return false;
  if ((samePayment || payment.status !== 'approved') && Date.parse(order.paymentUpdatedAt) >= timestamp) return false;
  const wasApproved = order.paymentStatus === 'approved';
  order.paymentStatus = payment.status;
  order.paymentId = paymentId;
  order.paymentUpdatedAt = new Date(timestamp).toISOString();
  order.updatedAt = new Date().toISOString();
  if (!wasApproved && payment.status === 'approved') order.paidAt ||= order.updatedAt;
  if (durableStore && order.sandbox === false && payment.status === 'approved') {
    for (const [field] of orderEmails) {
      if (field === 'confirmationEmail' || !wasApproved) order[field] ??= { attempts: 0, nextAt: Date.now() };
    }
  }
  Object.assign(order, normalizeAdminOrder(order));
  return true;
}

let sendingOrderEmails = false;
async function deliverQueuedOrderEmails() {
  if (sendingOrderEmails) return;
  sendingOrderEmails = true;
  try {
    const all = await orders();
    const ready = entry => entry && !entry.sentAt && entry.attempts < 8 && entry.nextAt <= Date.now();
    const jobs = orderEmails.flatMap(([field, send]) => {
      const order = all.find(order => order.paymentStatus === 'approved' && ready(order[field]));
      return order ? [{ order, send, select: current => current[field] }] : [];
    });
    if (sendOrderStatus) {
      const order = all.find(order => order.statusEmails?.some(ready));
      const entry = order?.statusEmails.find(ready);
      if (entry) jobs.push({
        order, send: sendOrderStatus, entry,
        select: current => current.statusEmails?.find(job => job.id === entry.id)
      });
    }
    for (const { order, send, select, entry } of jobs) {
      let sent = false;
      try {
        await send(entry ? { ...order, ...entry.status } : order, entry?.id);
        sent = true;
      } catch {
        console.warn('Envio de e-mail de pedido falhou. Uma nova tentativa foi programada.');
      }
      await updateOrder(order.id, current => {
        const job = select(current);
        if (!job || job.sentAt) return false;
        if (sent) job.sentAt = new Date().toISOString();
        else {
          job.attempts++;
          job.nextAt = Date.now() + 60000 * 2 ** (job.attempts - 1);
        }
        return true;
      });
    }
  } catch {
    console.error('Fila de e-mails de pedido indisponível.');
  } finally {
    sendingOrderEmails = false;
  }
}

function orderView(order) {
  const { checkoutKey, checkoutFingerprint, checkout, confirmationEmail, saleNotificationEmail, statusEmails, ...visible } = normalizeAdminOrder(order);
  return {
    ...visible,
    paymentVerified: Boolean(visible.paymentUpdatedAt),
    checkoutUrl: visible.orderStatus === 'aguardando_pagamento'
      && (!visible.paymentId || ['rejected', 'cancelled'].includes(visible.paymentStatus)) ? (visible.sandbox ? checkout?.sandboxInitPoint : checkout?.initPoint) : undefined,
    whatsappUrl: visible.paymentStatus === 'approved' && visible.paymentUpdatedAt ? whatsappOrderUrl(order) : null
  };
}

async function syncOrderPayment(order, explicitPaymentId) {
  const candidate = explicitPaymentId ? await fetchPaymentById(explicitPaymentId).catch(() => null) : null;
  let payment = matchesPayment(order, candidate) ? candidate : null;
  if (!payment) {
    const found = await searchPaymentsByExternalReference(order.id);
    const matching = found.filter(item => matchesPayment(order, item));
    payment = matching.find(item => String(item.id) === String(order.paymentId) && ['approved','refunded','charged_back','in_mediation'].includes(order.paymentStatus))
      || matching.find(item => item.status === 'approved') || matching[0];
  }
  return (await updateOrder(order.id, current => reconcilePayment(current, payment))) || order;
}
async function getUnseenSalesForAdmin(adminUser) {
  const lastSeenAt = adminUser?.lastAdminSeenAt ? new Date(adminUser.lastAdminSeenAt).getTime() : 0;
  return (await orders())
    .filter(order => order.paymentStatus === 'approved' && order.paymentUpdatedAt)
    .filter(order => new Date(order.paidAt || order.createdAt || 0).getTime() > lastSeenAt)
    .sort((a, b) => new Date(b.paidAt || b.createdAt || 0).getTime() - new Date(a.paidAt || a.createdAt || 0).getTime());
}

if (!neonData) {
  fs.mkdirSync(STORE_DIR, { recursive: true, mode: 0o700 });
  const relative = path.relative(fs.realpathSync(PUBLIC_DIR), fs.realpathSync(STORE_DIR));
  if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('STORE_DATA_DIR deve ficar fora do diretório público.');
  }
}
if (neonData) await Promise.all(Object.keys(defaults).map(readData));

const legacyAdminHash = (await users()).find(user => user.role === 'admin'
  && user.email?.toLowerCase() === 'admin@artize.com.br'
  && verifyPassword('123456', user.passwordHash))?.passwordHash;
const adminEmail = process.env.STORE_ADMIN_EMAIL?.trim().toLowerCase();
const adminPassword = process.env.STORE_ADMIN_PASSWORD;
if (adminEmail || adminPassword) {
  if (!adminEmail || !adminPassword || adminPassword.length < 12 || adminPassword.length > 128) {
    throw new Error('Configure STORE_ADMIN_EMAIL e STORE_ADMIN_PASSWORD com senha de 12 a 128 caracteres.');
  }
  const rotatedAdminId = await mutateData('users', all => {
    const admin = all.find(user => user.email.toLowerCase() === adminEmail);
    if (admin && admin.role !== 'admin') throw new Error('O e-mail de administração já está cadastrado como cliente.');
    if (!admin) {
      all.push({ id: crypto.randomUUID(), name: 'Administração', email: adminEmail, role: 'admin', passwordHash: hashPassword(adminPassword) });
    } else if (!verifyPassword(adminPassword, admin.passwordHash)) {
      admin.passwordHash = hashPassword(adminPassword);
      return admin.id;
    }
  });
  if (rotatedAdminId) await mutateData('sessions', all => {
    all.splice(0, all.length, ...all.filter(session => session.userId !== rotatedAdminId));
  });
}

const themeStore = createThemeStore({ localDir: path.join(DATA_DIR, 'appearance') });
app.use('/api', themeRoutes({ store: themeStore, auth, adminOnly }));

app.get('/api/health', (req, res) => res.json({ ok: true, envConfigured: Boolean(MP_ACCESS_TOKEN), release: process.env.RENDER_GIT_COMMIT || null,
  storeData: { backend: storeBackend, durable: durableStore },
  artsSync: durableArts ? artCatalog.operationalStatus() : { state:'local' } }));
const productArts = readJson(path.join(DATA_DIR, 'product-arts.json'));

app.get('/api/products', route(async (req, res) => {
  const number = WHATSAPP_STORE_NUMBER.replace(/\D/g, '');
  const catalog = (await products()).map(product => product.price == null && number ? {
    ...product, quoteUrl: `https://wa.me/${number}?text=${encodeURIComponent(`Olá! Gostaria de consultar o preço de ${product.name}.`)}`
  } : product);
  res.set('Cache-Control', 'public, max-age=60').json(catalog);
}));
const baseArtFile = path.join(PUBLIC_DIR, 'data', 'caneca-ceramica-artes.json');
const durableArts = Boolean(String(process.env.DATABASE_URL || '').trim());
const artCatalog = durableArts ? createDurableCatalog({
  baseFile: baseArtFile,
  store: createNeonArtStore(process.env.DATABASE_URL),
  credentialsReady: cloudinaryConfig().configured
}) : createCatalog({
  enabled: process.env.RENDER !== 'true' && process.env.NODE_ENV !== 'production',
  baseFile: path.join(PUBLIC_DIR, 'data', 'caneca-ceramica-artes.json'),
  syncFile: path.join(DATA_DIR, 'cloudinary-arts.json')
});
app.get('/api/admin/arts/status', auth, adminOnly, async (req, res) => {
  if (durableArts) return res.set('Cache-Control', 'no-store').json(await artCatalog.status());
  const enabled = process.env.RENDER !== 'true' && process.env.NODE_ENV !== 'production';
  res.set('Cache-Control', 'no-store').json({ enabled, durable: false, message: enabled
    ? 'Teste local: as artes são salvas em arquivo neste computador. Não há garantia de persistência em hospedagem.'
    : 'Homologação: sincronização indisponível até configurar armazenamento durável. As 195 artes originais continuam disponíveis.' });
});
async function listProductArts(product) {
  if (Object.hasOwn(productArts, product)) return productArts[product];
  if (product === 'caneca-ceramica') return artCatalog.get();
  if (product === 'camiseta') return readJson(path.join(DATA_DIR, 'camiseta-arts-index.json'));
  return publishedSqueezeArts(product);
}
app.get(['/api/squeeze-arts/:product', '/api/product-arts/:product'], async (req, res) => {
  try {
    const arts = await listProductArts(req.params.product);
    if (!arts) return res.status(404).json({ error: 'Modelo não encontrado.' });
    res.json(arts);
  } catch {
    res.status(503).json({ error: 'Não foi possível carregar as estampas.' });
  }
});
app.get('/api/caneca-ceramica-arts', async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json(await artCatalog.get()); }
  catch { res.status(500).json({ error: 'Não foi possível carregar o catálogo de artes.' }); }
});
app.post('/api/admin/arts/sync', auth, adminOnly, async (req, res) => {
  try { res.json(await artCatalog.sync()); }
  catch (error) { res.status(error instanceof SyncError ? error.status : 500).json({ error: error instanceof SyncError ? error.message : 'Não foi possível salvar o catálogo. As artes anteriores foram preservadas.' }); }
});
if (durableArts) {
  artCatalog.bootstrap().then(result => {
    if (result) console.log(`Catálogo de artes salvo no Neon: ${result.total} artes.`);
  }).catch(() => console.error('Importação inicial de artes não concluída. Consulte o painel administrativo para tentar novamente.'));
}
function rateLimit(maximum, windowMs, keyForRequest) {
  const attempts = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = keyForRequest(req);
    if (attempts.size >= 10000) {
      for (const [id, entry] of attempts) if (entry.until <= now) attempts.delete(id);
      if (attempts.size >= 10000 && !attempts.has(key)) {
        return res.status(429).set('Retry-After', '60').json({ error: 'Muitas solicitações. Tente novamente mais tarde.' });
      }
    }
    let entry = attempts.get(key);
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + windowMs };
      attempts.set(key, entry);
    }
    if (++entry.count > maximum) return res.status(429).set('Retry-After', String(Math.ceil((entry.until - now) / 1000)))
      .json({ error: 'Muitas solicitações. Tente novamente em instantes.' });
    next();
  };
}
const limitAuth = rateLimit(30, 600000, req => req.ip);
const limitQuotes = rateLimit(30, 60000, req => req.ip);
const limitCheckout = rateLimit(12, 60000, req => req.user.id);
const limitPaymentSync = rateLimit(15, 60000, req => req.user.id);
if (process.env.RENDER === 'true') app.set('trust proxy', 1);

app.post('/api/auth/register', limitAuth, route(async (req, res) => {
  const { name, email, password, phone } = req.body || {};
  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanName || cleanName.length > 120 || cleanEmail.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || typeof password !== 'string'
    || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Informe nome, e-mail válido e senha de 8 a 128 caracteres.' });
  }
  const cleanPhone = normalizeBrazilPhone(phone);
  if (!cleanPhone) return res.status(400).json({ error: 'Informe um telefone ou WhatsApp brasileiro válido, com DDD.' });
  const user = {
    id: crypto.randomUUID(), name: cleanName, email: cleanEmail, phone: cleanPhone, passwordHash: hashPassword(password),
    role: 'customer', createdAt: new Date().toISOString()
  };
  const registered = await mutateData('users', all => {
    if (all.some(entry => entry.email.toLowerCase() === cleanEmail)) return false;
    all.push(user);
    return true;
  });
  if (!registered) return res.status(409).json({ error: 'Este e-mail já está cadastrado.' });
  res.status(201).json({ token: await createSession(user.id), user: safeUser(user) });
}));
app.post('/api/auth/login', limitAuth, route(async (req, res) => {
  const { email, password } = req.body || {};
  const user = typeof email === 'string' && email.length <= 254
    ? (await users()).find(item => item.email.toLowerCase() === email.trim().toLowerCase()) : null;
  if (!user || typeof password !== 'string' || password.length > 128
    || (user.role === 'admin' && legacyAdminHash && user.passwordHash === legacyAdminHash) || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Credenciais inválidas.' });
  }
  res.json({ token: await createSession(user.id), user: safeUser(user) });
}));
app.post('/api/auth/logout', auth, route(async (req, res) => {
  await mutateData('sessions', all => {
    all.splice(0, all.length, ...all.filter(session => session.token !== req.token && activeSession(session)));
  });
  res.sendStatus(204);
}));
app.get('/api/auth/me', auth, (req, res) => res.json({ user: safeUser(req.user) }));
const limitArtwork = rateLimit(12, 600000, req => req.user.id);
let processingArtwork = 0;
app.post('/api/artwork', auth, limitArtwork, express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '6mb' }), route(async (req, res, next) => {
  if ((process.env.RENDER === 'true' || process.env.NODE_ENV === 'production') && !MP_SANDBOX && !durableStore) {
    return res.status(503).json({ error: 'O armazenamento de artes está indisponível.' });
  }
  if (processingArtwork >= 4) return res.status(429).json({ error: 'Muitos arquivos em processamento. Tente novamente.' });
  processingArtwork++;
  try {
    const type = req.get('Content-Type')?.split(';')[0].toLowerCase();
    const sanitized = await sanitizeArtwork(req.body, type);
    if (!sanitized) return res.status(400).json({ error: 'Envie uma imagem PNG, JPEG ou WebP válida, de até 6 MB e 25 megapixels.' });
    const id = crypto.randomUUID();
    const file = artworkFile(ARTWORK_DIR, req.user.id, id);
    if (neonData) await neonData.saveArtwork(artworkKey(file), sanitized);
    else await storeArtwork(file, sanitized);
    res.status(201).json({ id });
  } catch (error) {
    next(error);
  } finally {
    processingArtwork--;
  }
}));
const artworkKey = file => ({ owner: path.basename(path.dirname(file)), name: path.basename(file) });
app.get('/api/orders/:id/artwork/:artworkId', auth, route(async (req, res) => {
  const order = (await orders()).find(entry => entry.id === req.params.id
    && (entry.customer.id === req.user.id || req.user.role === 'admin'));
  const id = req.params.artworkId.toLowerCase();
  const artwork = order?.items.find(item => item.personalization?.uploadId === id);
  const file = artwork && artworkFile(ARTWORK_DIR, order.customer.id, id);
  if (file && neonData) {
    const bytes = await neonData.readArtwork(artworkKey(file));
    if (!bytes) return res.status(404).json({ error: 'Arquivo não encontrado.' });
    return res.attachment('arte-personalizada.png').set('Cache-Control', 'private, no-store').send(bytes);
  }
  if (!file || !fs.existsSync(file)) return res.status(404).json({ error: 'Arquivo não encontrado.' });
  res.download(file, 'arte-personalizada.png');
}));
const quoteCart = useMelhorEnvio => route(async (req, res, next) => {
  try {
    const { cep, items, coupon } = req.body || {};
    const cart = await validateCart(items);
    const subtotalCents = productSubtotal(cart);
    const promotion = await calculateDiscount(coupon, cart, subtotalCents);
    const subtotal = subtotalCents / 100;
    const quote = useMelhorEnvio ? await melhorEnvioShippingQuote(cep, cart, true) : await shippingQuote(cep, cart);
    const options = quote.options.map(({ parcels, ...option }) => option);
    const unitPrices = cart.map(({ product }) => product.price);
    const specifications = cart.map(({ product }) => product.specifications || null);
    res.json({ ...quote, options, subtotal, productionDays: useMelhorEnvio ? quote.productionDays : cartProductionDays(cart), unitPrices, specifications,
      couponCode: promotion?.code ?? null, discount: (promotion?.discountCents ?? 0) / 100 });
  } catch (error) {
    if (!(error instanceof CheckoutError)) return next(error);
    res.status(400).json({ error: error.message });
  }
});
app.post('/api/shipping/quote', limitQuotes, quoteCart(false));
app.get('/api/address/cep/:cep', rateLimit(30, 60000, req => req.ip), route(async (req, res) => {
  const { cep } = req.params;
  if (!/^\d{8}$/.test(cep)) return res.status(400).json({ error: 'Informe um CEP com 8 dígitos.' });
  try {
    const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {
      redirect: 'error', signal: AbortSignal.timeout(3500)
    });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result?.erro === true || result?.erro === 'true') {
      return res.status(404).json({ error: 'CEP não encontrado. Preencha o endereço manualmente.' });
    }
    const clean = value => typeof value === 'string' ? value.trim().slice(0, 120) : '';
    const city = clean(result?.localidade);
    if (!city) throw new Error();
    res.json({ street: clean(result.logradouro), district: clean(result.bairro), city });
  } catch {
    res.status(503).json({ error: 'Consulta de CEP indisponível. Preencha o endereço manualmente.' });
  }
}));
app.get('/api/melhor-envio/status', route(async (_req, res) => {
  const status = await melhorEnvio.status();
  res.set('Cache-Control', 'no-store').json({ active: status.configured && status.connected && status.options.enabled, mode: status.mode });
}));
app.post('/api/melhor-envio/quote', limitQuotes, quoteCart(true));

const melhorEnvioCookie = 'artize_me_oauth';
const melhorEnvioCookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/melhor-envio/callback' };
app.get('/api/admin/melhor-envio', auth, adminOnly, route(async (_req, res) => {
  res.set('Cache-Control', 'no-store').json(await melhorEnvio.status());
}));
app.put('/api/admin/melhor-envio', auth, adminOnly, route(async (req, res) => {
  if (!melhorEnvio.configured) return res.status(503).json({ error: 'Configure o Melhor Envio no Render.' });
  try {
    await melhorEnvio.saveSettings(req.body ?? {});
    res.json(await melhorEnvio.status());
  } catch (error) {
    if (error.status !== 400) throw error;
    res.status(400).json({ error: error.message });
  }
}));
app.post('/api/admin/melhor-envio/authorize', auth, adminOnly, limitCheckout, route(async (req, res) => {
  if (!melhorEnvio.configured) return res.status(503).json({ error: 'Configure o Melhor Envio no Render.' });
  const { url, cookie } = await melhorEnvio.authorize(req.token);
  res.cookie(melhorEnvioCookie, cookie, { ...melhorEnvioCookieOptions, maxAge: 600000 })
    .set('Cache-Control', 'no-store').json({ url });
}));
app.get('/api/melhor-envio/callback', limitAuth, route(async (req, res) => {
  res.clearCookie(melhorEnvioCookie, melhorEnvioCookieOptions)
    .set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
  const cookie = req.get('Cookie')?.match(/(?:^|; *)artize_me_oauth=([\w-]{43})(?:;|$)/)?.[1];
  let success = false;
  try {
    if (cookie && melhorEnvio.configured) {
      const admins = new Set((await users()).filter(user => user.role === 'admin').map(user => user.id));
      const validSessions = new Set((await sessions()).filter(session => admins.has(session.userId) && activeSession(session))
        .map(session => crypto.createHash('sha256').update(session.token).digest('hex')));
      success = await melhorEnvio.callback({ state: req.query.state, code: req.query.code, cookie, validSessions });
    }
  } catch {
    // Avoid exposing upstream errors or OAuth data.
  }
  res.redirect(303, `/pages/admin.html?melhor-envio=${success ? 'conectado' : 'falha'}#melhorEnvioPanel`);
}));

const activeCheckouts = new Map();
function buildPreference(order) {
  const items = paymentItems(order.items, cents(order.discount ?? 0));
  if (order.shipping.price > 0) items.push({
    id: `shipping-${order.shipping.id}`, title: order.shipping.label, quantity: 1,
    currency_id: 'BRL', unit_price: order.shipping.price
  });
  const returnUrl = `${BASE_URL}/pages/resultado.html?order_id=${order.id}`;
  const useWebhook = BASE_URL.startsWith('https://') && MP_WEBHOOK_SECRET;
  return {
    items,
    payer: { name: order.customer.name, email: order.customer.email },
    back_urls: { success: returnUrl, failure: returnUrl, pending: returnUrl },
    ...(BASE_URL.startsWith('https://') && { auto_return: 'approved' }),
    external_reference: order.id,
    ...(useWebhook && { notification_url: `${BASE_URL}/api/payments/webhook?source_news=webhooks` })
  };
}

function checkoutLink(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !/(^|\.)mercadopago\.com(\.br)?$/.test(url.hostname) || url.username || url.password) {
    throw new Error('URL inesperada do Mercado Pago.');
  }
  return url.href;
}

async function createPreference(order) {
  const result = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${MP_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': order.id
    },
    signal: AbortSignal.timeout(7000),
    body: JSON.stringify(buildPreference(order))
  });
  if (!result.ok) throw new Error(`Mercado Pago respondeu ${result.status}`);
  const response = await result.json();
  const checkout = { initPoint: checkoutLink(response.init_point), sandboxInitPoint: checkoutLink(response.sandbox_init_point) };
  const checkoutUrl = order.sandbox ? checkout.sandboxInitPoint : checkout.initPoint;
  if (!checkoutUrl) throw new Error('URL de checkout indisponível.');
  await updateOrder(order.id, current => {
    current.checkout = { ...checkout, collectorId: validPaymentId(response.collector_id) ? String(response.collector_id) : null };
    return true;
  });
  return { orderId: order.id, checkoutUrl, ...checkout };
}

async function resolveOrderItems(cart, ownerId) {
  const artLists = new Map();
  return Promise.all(cart.map(async ({ product, quantity, variationId, personalization, size }) => {
    const file = personalization && artworkFile(ARTWORK_DIR, ownerId, personalization.uploadId);
    if (file && !(neonData ? await neonData.hasArtwork(artworkKey(file)) : fs.existsSync(file))) {
      throw new CheckoutError('Arquivo da personalização indisponível. Envie a imagem novamente na página da caneca.');
    }
    const needsArt = personalization?.mode !== 'own' && (variationId || ['caneca-ceramica', 'camiseta', 'relogio-azulejo'].includes(product.id)
      || product.category === 'Squeezes' || Object.hasOwn(productArts, product.id));
    if (needsArt && !artLists.has(product.id)) artLists.set(product.id, listProductArts(product.id));
    const collection = needsArt ? await artLists.get(product.id) : null;
    const art = variationId ? collection?.find(entry => entry.id === variationId) : null;
    if (needsArt && !art) {
      throw new CheckoutError(`Escolha uma arte válida para ${product.name}.`);
    }
    return {
      productId: product.id,
      name: [product.name, size?.label, art?.name, personalization && (art ? 'Foto personalizada' : 'Arte própria')].filter(Boolean).join(' • '),
      quantity, unitPrice: product.price, image: art?.image ?? product.image,
      ...(art && { variationId: art.id }),
      ...(size && { sizeId: size.id, sizeLabel: size.label }),
      ...(personalization && { personalization })
    };
  }));
}

app.post('/api/checkout/create-preference', auth, limitCheckout, route(async (req, res) => {
  try {
    const { items, shipping, shippingId = shipping?.id, cep, address, quotedTotal, quotedProductionDays, coupon } = req.body || {};
    const key = req.get('Idempotency-Key');
    if (!key || !/^[a-z0-9-]{16,80}$/i.test(key)) throw new CheckoutError('Identificador de tentativa inválido.');
    const cart = await validateCart(items);
    const melhorEnvioShipping = typeof shippingId === 'string' && /^me-(?:sandbox|production)-\d{1,12}$/.test(shippingId);
    const sandboxShipping = melhorEnvioShipping && shippingId.startsWith('me-sandbox-');
    if (melhorEnvioShipping && !shippingId.startsWith(`me-${melhorEnvio.mode}-`)) {
      return res.status(409).json({ code: 'quote_changed', error: 'O ambiente de frete mudou. Recalcule antes de continuar.' });
    }
    const quote = melhorEnvioShipping ? await melhorEnvioShippingQuote(cep, cart) : await shippingQuote(shippingId === 'pickup' ? null : cep, cart);
    const productionDays = melhorEnvioShipping ? quote.productionDays : cartProductionDays(cart);
    if (quotedProductionDays !== undefined && quotedProductionDays !== productionDays) {
      return res.status(409).json({ code: 'quote_changed', error: 'O prazo de confecção mudou. Recalcule o frete para revisar seu pedido.' });
    }
    const selected = quote.options.find(option => option.id === shippingId);
    if (!selected) {
      if (melhorEnvioShipping || shippingId === 'pac' || shippingId === 'sedex') {
        return res.status(409).json({ code: 'quote_changed', error: quote.notice || 'Este frete está indisponível. Calcule novamente.' });
      }
      throw new CheckoutError('Selecione uma modalidade de frete disponível.');
    }
    const delivery = selected.id === 'pickup' ? null : Object.fromEntries(
      ['street', 'number', 'district', 'city', 'complement'].map(field => [
        field, typeof address?.[field] === 'string' ? address[field].trim() : ''
      ])
    );
    if (delivery && (['street', 'number', 'district', 'city'].some(field => !delivery[field])
      || Object.values(delivery).some(value => value.length > 120))) {
      throw new CheckoutError('Preencha rua, número, bairro e cidade para entrega.');
    }
    if (melhorEnvioShipping && req.body?.quotedShippingDays !== selected.days) {
      return res.status(409).json({ code: 'quote_changed', error: 'O prazo do frete mudou. Recalcule o frete para revisar seu pedido.' });
    }
    if (!sandboxShipping && (!MP_ACCESS_TOKEN || ((process.env.RENDER === 'true' || process.env.NODE_ENV === 'production') && !MP_SANDBOX && (!durableStore || !MP_WEBHOOK_SECRET || !BASE_URL.startsWith('https://'))))) {
      return res.status(503).json({ error: 'Pagamento indisponível no momento.' });
    }

    const subtotal = productSubtotal(cart);
    let promotion;
    try {
      promotion = await calculateDiscount(coupon, cart, subtotal);
    } catch (error) {
      if (!(error instanceof CheckoutError)) throw error;
      return res.status(409).json({ code: 'quote_changed', error: error.message });
    }
    const discount = promotion?.discountCents ?? 0;
    const expectedTotal = subtotal - discount + cents(selected.price);
    if (quotedTotal !== expectedTotal) {
      return res.status(409).json({ code: 'quote_changed', error: 'O total mudou. Calcule o frete novamente antes de pagar.' });
    }
    if (sandboxShipping) {
      return res.json({ sandbox: true, total: expectedTotal / 100, shipping: {
        label: selected.label, price: selected.price, days: selected.days
      } });
    }
    const fingerprint = crypto.createHash('sha256').update(JSON.stringify([
      cart.map(item => [item.product.id, item.quantity, item.variationId || null, ...(item.size ? [item.size.id] : []), ...(item.personalization ? [item.personalization] : [])]),
      shippingId, selected.id === 'pickup' ? null : quote.cep, delivery, ...(promotion ? [promotion.code] : [])
    ])).digest('hex');
    let order = (await orders()).find(item => item.customer.id === req.user.id && item.checkoutKey === key);
    if (!order) {
      const orderItems = await resolveOrderItems(cart, req.user.id);
      order = await mutateData('orders', all => {
        const existing = all.find(item => item.customer.id === req.user.id && item.checkoutKey === key);
        if (existing) return existing;
        const now = new Date().toISOString();
        const created = normalizeAdminOrder({
          id: crypto.randomUUID(), checkoutKey: key, checkoutFingerprint: fingerprint, sandbox: MP_SANDBOX,
          customer: { id: req.user.id, name: req.user.name, email: req.user.email, ...(req.user.phone && { phone: req.user.phone }) },
          items: orderItems, subtotal: subtotal / 100, discount: discount / 100, total: expectedTotal / 100,
          ...(promotion && { couponCode: promotion.code }),
          shipping: { ...selected, cep: delivery ? quote.cep : '', origin: quote.origin, ...(delivery && { originCep: melhorEnvioShipping ? quote.originCep : correios.origin }), ...(delivery && { address: { ...delivery, state: quote.state } }) },
          paymentStatus: 'pending', orderStatus: 'aguardando_pagamento', paymentId: null, productionDays, createdAt: now, updatedAt: now
        });
        all.unshift(created);
        return created;
      });
    }
    if (order.checkoutFingerprint !== fingerprint) return res.status(409).json({ error: 'O carrinho mudou. Recalcule o frete e tente novamente.' });
    if ((order.paymentId && !['rejected', 'cancelled'].includes(order.paymentStatus)) || order.orderStatus !== 'aguardando_pagamento') {
      return res.status(409).json({ error: 'Esta compra já está em acompanhamento na página de pedidos.' });
    }
    if (cents(order.total) !== expectedTotal || cents(order.discount ?? 0) !== discount || (quotedProductionDays !== undefined && (order.productionDays ?? null) !== productionDays)) {
      return res.status(409).json({ code: 'attempt_changed', error: 'O valor ou o prazo desta tentativa mudou. Recalcule o frete para iniciar outra.' });
    }
    if (order.checkout) return res.json({
      orderId: order.id, checkoutUrl: order.sandbox ? order.checkout.sandboxInitPoint : order.checkout.initPoint,
      initPoint: order.checkout.initPoint, sandboxInitPoint: order.checkout.sandboxInitPoint
    });
    if (!activeCheckouts.has(order.id)) {
      activeCheckouts.set(order.id, createPreference(order).finally(() => activeCheckouts.delete(order.id)));
    }
    res.json(await activeCheckouts.get(order.id));
  } catch (error) {
    if (error instanceof CheckoutError) return res.status(400).json({ error: error.message });
    res.status(502).json({ error: 'Não foi possível abrir o pagamento. Tente novamente em instantes.' });
  }
}));

const ownOrder = route(async (req, res, next) => {
  const order = (await orders()).find(item => item.id === req.params.id && item.customer.id === req.user.id);
  if (!order) return res.status(404).json({ error: 'Pedido não encontrado.' });
  req.order = order;
  next();
});

app.get('/api/orders/my', auth, route(async (req, res) => {
  res.json((await orders()).filter(order => order.customer.id === req.user.id).map(orderView));
}));
app.get('/api/orders/:id', auth, ownOrder, (req, res) => res.json(orderView(req.order)));
app.post('/api/orders/:id/sync-payment', auth, ownOrder, limitPaymentSync, route(async (req, res) => {
  const { paymentId } = req.body || {};
  if (paymentId != null && !validPaymentId(paymentId)) return res.status(400).json({ error: 'Identificador de pagamento inválido.' });
  try {
    const order = orderView(await syncOrderPayment(req.order, paymentId));
    res.json({ order, whatsappUrl: order.whatsappUrl });
  } catch {
    res.status(502).json({ error: 'A confirmação está temporariamente indisponível. Tente novamente em instantes.' });
  }
}));
app.get('/api/admin/commerce', auth, adminOnly, route(async (req, res) => {
  const { coupons } = await commerceSettings();
  res.json({
    products: (await products()).map(({ id, name, price, sizes, sizePricing }) => ({ id, name, price, sizes, sizePricing })),
    coupons: Object.values(coupons),
    ephemeral: process.env.RENDER === 'true' && !durableStore
  });
}));
app.patch('/api/admin/prices/:productId', auth, adminOnly, route(async (req, res) => {
  const { priceCents, sizeId } = req.body || {};
  if (!Number.isInteger(priceCents) || priceCents < 1 || priceCents > 10000000) {
    return res.status(400).json({ error: 'Informe um preço entre R$ 0,01 e R$ 100.000,00.' });
  }
  const product = (await products()).find(item => item.id === req.params.productId);
  if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
  const size = product.sizes?.find(option => option.id === sizeId);
  if (product.sizePricing ? !size : sizeId != null) {
    return res.status(400).json({ error: 'Escolha uma opção válida para editar esse preço.' });
  }
  const priceKey = size ? `${product.id}:${size.id}` : product.id;
  await mutateData('commerce', settings => { settings.prices[priceKey] = priceCents; });
  res.json({ price: priceCents / 100 });
}));
app.put('/api/admin/coupons/:code', auth, adminOnly, route(async (req, res) => {
  const code = couponCode(req.params.code);
  const { type, value, active } = req.body || {};
  if (!validCouponCode(code) || !['percent', 'fixed'].includes(type) || !Number.isInteger(value)
    || value < 1 || value > (type === 'percent' ? 99 : 10000000) || typeof active !== 'boolean') {
    return res.status(400).json({ error: 'Informe um código de 3 a 32 caracteres e um desconto válido.' });
  }
  const coupon = { code, type, value, active };
  await mutateData('commerce', settings => { settings.coupons[code] = coupon; });
  res.json(coupon);
}));
app.get('/api/admin/production-days', auth, adminOnly, route(async (req, res) => {
  const overrides = await productionOverrides();
  const items = (await products()).map(({ id, name, productionDays }) => ({
    id, name, productionDays, override: Object.hasOwn(overrides, id) ? overrides[id] : null
  }));
  res.json({ items, defaultDays: defaultProductionDays,
    ephemeral: process.env.RENDER === 'true' && !durableStore });
}));
app.patch('/api/admin/production-days/:productId', auth, adminOnly, route(async (req, res) => {
  const { productionDays } = req.body || {};
  if (productionDays !== null && (!Number.isInteger(productionDays) || productionDays < 1 || productionDays > 90)) {
    return res.status(400).json({ error: 'Informe entre 1 e 90 dias úteis ou deixe o campo em branco para usar o padrão.' });
  }
  const product = (await products()).find(item => item.id === req.params.productId);
  if (!product) return res.status(404).json({ error: 'Produto não encontrado.' });
  await mutateData('production', overrides => {
    if (productionDays === null) delete overrides[product.id];
    else overrides[product.id] = productionDays;
  });
  res.json({ id: product.id, override: productionDays, productionDays: productionDays ?? defaultProductionDays });
}));
app.get('/api/admin/shipping-packaging', auth, adminOnly, route(async (req, res) => {
  const settings = await commerceSettings();
  const { products } = activePackaging(settings);
  res.json({
    products: readJson(FILES.products).map(({ id, name }) => ({ id, name, measurement: products[id] ?? null })),
    boxes: settings.correiosPackaging?.boxes ?? filePackaging?.boxes ?? [],
    correiosConfigured: correios.configured,
    shippingReferences: settings.shippingReferences ?? []
  });
}));

app.put('/api/admin/shipping-references', auth, adminOnly, route(async (req, res) => {
  const { cep, service, priceCents, days, weightGrams } = req.body || {};
  const destination = typeof cep === 'string' ? cep.replace(/-/g, '') : '';
  const measures = Object.fromEntries(packagingDimensions.map(key => [key, req.body?.[key]]));
  if (!/^[0-9]{8}$/.test(destination) || !['PAC', 'SEDEX'].includes(service)
    || !Number.isSafeInteger(priceCents) || priceCents < 1 || priceCents > 1000000
    || !Number.isSafeInteger(days) || days < 0 || days > 90
    || !Number.isSafeInteger(weightGrams) || weightGrams < 1 || weightGrams > 30000
    || packagingDimensions.some(key => !Number.isSafeInteger(measures[key]) || measures[key] < 1 || measures[key] > 100)
    || measures.lengthCm < 11 || measures.widthCm < 6 || Object.values(measures).reduce((a, b) => a + b, 0) > 200) {
    return res.status(400).json({ error: 'Confira CEP, preço, prazo, peso e dimensões da simulação.' });
  }
  const id = [destination, service, weightGrams, ...Object.values(measures)].join('-');
  const reference = { id, cep: destination, service, priceCents, days, weightGrams, ...measures };
  const references = await mutateData('commerce', settings => {
    const rows = (settings.shippingReferences ?? []).filter(row => row.id !== id);
    if (rows.length >= 500) return null;
    settings.shippingReferences = [...rows, reference];
    return settings.shippingReferences;
  });
  if (!references) return res.status(400).json({ error: 'Limite de referências atingido.' });
  res.json({ references });
}));

app.delete('/api/admin/shipping-references/:id', auth, adminOnly, route(async (req, res) => {
  const references = await mutateData('commerce', settings => {
    settings.shippingReferences = (settings.shippingReferences ?? []).filter(row => row.id !== req.params.id);
    return settings.shippingReferences;
  });
  res.json({ references });
}));

app.put('/api/admin/shipping-packaging/products/:id', auth, adminOnly, route(async (req, res) => {
  const id = req.params.id;
  if (!readJson(FILES.products).some(product => product.id === id)) {
    return res.status(404).json({ error: 'Produto não encontrado.' });
  }
  const { weightGrams, stackable = true, fragile = shippingEstimates[id]?.fragile ?? false, estimated = false } = req.body || {};
  const measurements = Object.fromEntries(packagingDimensions.map(key => [key, req.body?.[key] ?? null]));
  if (!Number.isSafeInteger(weightGrams) || weightGrams < 1 || weightGrams > 30000 || typeof stackable !== 'boolean'
    || typeof fragile !== 'boolean' || typeof estimated !== 'boolean'
    || Object.values(measurements).some(value => value !== null && (!Number.isFinite(value) || value < 1 || value > 100))) {
    return res.status(400).json({ error: 'Informe o peso em gramas e medidas entre 1 e 100 cm, já com plástico-bolha.' });
  }
  const item = { weightGrams, ...measurements, stackable, fragile, estimated, protectedUnit: true };
  await mutateData('commerce', settings => {
    settings.correiosPackaging ??= {};
    settings.correiosPackaging.products ??= {};
    settings.correiosPackaging.products[id] = item;
  });
  res.json(item);
}));

app.put('/api/admin/shipping-packaging/boxes/:id', auth, adminOnly, route(async (req, res) => {
  const id = req.params.id.toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(id)) {
    return res.status(400).json({ error: 'Use até 32 letras sem acento, números, hífens ou sublinhados no código da caixa.' });
  }
  const fields = [...packagingDimensions, 'innerLengthCm', 'innerWidthCm', 'innerHeightCm', 'weightGrams'];
  const box = { id, ...Object.fromEntries(fields.map(key => [key, req.body?.[key]])) };
  if (!Number.isSafeInteger(box.weightGrams) || box.weightGrams >= 30000) {
    return res.status(400).json({ error: 'Informe o peso da caixa com a proteção, em gramas.' });
  }
  let validated;
  try { [validated] = validatePackaging({ boxes: [box], products: {} }).boxes; }
  catch { return res.status(400).json({ error: 'Confira as dimensões internas, externas e os limites dos Correios.' }); }
  const boxes = await mutateData('commerce', settings => {
    const current = (settings.correiosPackaging?.boxes ?? filePackaging?.boxes ?? []).filter(entry => entry.id.toLowerCase() !== id);
    if (current.length >= 50) return null;
    settings.correiosPackaging ??= {};
    return settings.correiosPackaging.boxes = validatePackaging({ boxes: [...current, { ...validated, includesItemProtection: false }], products: {} }).boxes;
  });
  if (!boxes) return res.status(400).json({ error: 'Limite de 50 caixas atingido.' });
  res.json({ boxes });
}));

app.delete('/api/admin/shipping-packaging/boxes/:id', auth, adminOnly, route(async (req, res) => {
  const boxes = await mutateData('commerce', settings => {
    const current = settings.correiosPackaging?.boxes ?? filePackaging?.boxes ?? [];
    settings.correiosPackaging ??= {};
    return settings.correiosPackaging.boxes = current.filter(box => box.id !== req.params.id);
  });
  res.json({ boxes });
}));

app.get('/api/admin/orders', auth, adminOnly, route(async (req, res) => {
  const selectedStatus = String(req.query.status || 'todos');
  const normalized = (await orders()).map(orderView);
  const packaging = activePackaging(await commerceSettings());
  const filtered = (selectedStatus === 'todos' ? normalized : normalized.filter(order => order.orderStatus === selectedStatus))
    .map(order => {
      if (order.shipping?.parcels?.length || !order.items?.length) return order;
      const cart = order.items.map(({ productId, quantity }) => ({ product: { id: productId }, quantity }));
      const boxes = packCart(cart, packaging);
      return { ...order, suggestedBoxes: boxes };
    });
  const approved = normalized.filter(order => order.paymentStatus === 'approved' && order.paymentVerified);
  const summary = {
    total: normalized.length, approved: approved.length,
    inProduction: normalized.filter(order => order.orderStatus === 'em_producao').length,
    gross: approved.reduce((cents, order) => cents + Math.round(order.total * 100), 0) / 100
  };
  res.json({ statuses: ADMIN_ORDER_STATUSES, orders: filtered, totalOrders: normalized.length, summary });
}));
app.post('/api/admin/orders/:id/sync-payment', auth, adminOnly, limitPaymentSync, route(async (req, res) => {
  const order = (await orders()).find(item => item.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Pedido não encontrado.' });
  try {
    res.json(orderView(await syncOrderPayment(order)));
  } catch {
    res.status(502).json({ error: 'A confirmação está temporariamente indisponível.' });
  }
}));
app.patch('/api/admin/orders/:id/status', auth, adminOnly, route(async (req, res) => {
  const requestedStatus = normalizeOrderStatus(req.body?.orderStatus || req.body?.shippingStatus, null);
  if (!requestedStatus) return res.status(400).json({ error: 'Status inválido.' });
  const suppliedTracking = req.body?.trackingCode;
  const trackingCode = typeof suppliedTracking === 'string' ? suppliedTracking.trim().toUpperCase() : '';
  if (suppliedTracking != null && (typeof suppliedTracking !== 'string' || (trackingCode && !/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(trackingCode)))) {
    return res.status(400).json({ error: 'Informe um código de rastreio no formato AA123456789BR.' });
  }
  const result = await mutateData('orders', all => {
    const order = all.find(item => item.id === req.params.id);
    if (!order) return { status: 404, error: 'Pedido não encontrado.' };
    if (!['aguardando_pagamento', 'cancelado'].includes(requestedStatus) && (order.paymentStatus !== 'approved' || !order.paymentUpdatedAt)) {
      return { status: 409, error: 'Aguarde a confirmação do pagamento para iniciar o atendimento.' };
    }
    if (requestedStatus === 'aguardando_pagamento' && order.paymentStatus === 'approved') {
      return { status: 409, error: 'Este pagamento já foi confirmado.' };
    }
    if (trackingCode && !['pac', 'sedex'].includes(order.shipping?.id)) {
      return { status: 400, error: 'O rastreio se aplica a pedidos enviados pelos Correios.' };
    }
    const changed = normalizeAdminOrder(order).orderStatus !== requestedStatus;
    if (suppliedTracking != null) order.trackingCode = trackingCode || null;
    order.orderStatus = requestedStatus;
    order.shippingStatus = requestedStatus;
    order.lastStatusChangeAt = new Date().toISOString();
    order.updatedAt = order.lastStatusChangeAt;
    if (changed && sendOrderStatus && durableStore && order.sandbox !== true
      && order.paymentStatus === 'approved' && order.paymentUpdatedAt && order.customer?.email) {
      order.statusEmails ??= [];
      order.statusEmails = order.statusEmails.filter(job => !job.sentAt && job.attempts < 8);
      order.statusEmails.push({
        id: crypto.randomUUID(), attempts: 0, nextAt: Date.now(),
        status: { orderStatus: requestedStatus, trackingCode: order.trackingCode ?? null }
      });
    }
    return { order };
  });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(orderView(result.order));
}));
app.get('/api/admin/notifications/new-sales', auth, adminOnly, route(async (req, res) => {
  const unseen = (await getUnseenSalesForAdmin(req.user)).map(order => ({
    id: order.id,
    customerName: order.customer?.name || 'Cliente',
    total: order.total || 0,
    createdAt: order.createdAt,
    orderStatus: normalizeOrderStatus(order.orderStatus, 'aguardando_processamento')
  }));
  res.json({
    hasNewSales: unseen.length > 0,
    count: unseen.length,
    orders: unseen.slice(0, 5),
    lastAdminSeenAt: req.user.lastAdminSeenAt || null
  });
}));
app.post('/api/admin/notifications/new-sales/ack', auth, adminOnly, route(async (req, res) => {
  const lastAdminSeenAt = await mutateData('users', all => {
    const admin = all.find(item => item.id === req.user.id);
    if (admin) return admin.lastAdminSeenAt = new Date().toISOString();
  });
  if (!lastAdminSeenAt) return res.status(404).json({ error: 'Administrador não encontrado.' });
  res.json({ ok: true, lastAdminSeenAt });
}));
app.post('/api/payments/webhook', route(async (req, res) => {
  if (!MP_ACCESS_TOKEN || !MP_WEBHOOK_SECRET) return res.sendStatus(503);
  const paymentId = req.query['data.id'];
  const requestId = req.get('x-request-id');
  const signature = Object.fromEntries((req.get('x-signature') || '').split(',').map(part => part.trim().split('=')));
  const { ts, v1 } = signature;
  if (!validPaymentId(paymentId) || !requestId || !/^\d{10,13}$/.test(ts || '') || !/^[a-f0-9]{64}$/i.test(v1 || '')) {
    return res.sendStatus(401);
  }
  const expected = crypto.createHmac('sha256', MP_WEBHOOK_SECRET)
    .update(`id:${paymentId};request-id:${requestId};ts:${ts};`).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(v1, 'hex'))) return res.sendStatus(401);
  if (req.body?.type !== 'payment' && req.query.type !== 'payment') return res.sendStatus(200);
  try {
    const payment = await fetchPaymentById(paymentId);
    if (payment?.external_reference) await updateOrder(payment.external_reference, order => reconcilePayment(order, payment));
    res.sendStatus(200);
  } catch {
    res.sendStatus(503);
  }
}));
app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
app.use('/api', (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = [400, 413, 415].includes(error.status) ? error.status : 500;
  res.status(status).json({ error: status === 500 ? 'Não foi possível concluir a solicitação.' : 'Corpo da solicitação inválido.' });
});
app.get('*', (req, res) => {
  if (req.path === '/' || req.path === '') return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

if ((orderEmails.length || sendOrderStatus) && durableStore) setInterval(deliverQueuedOrderEmails, 30000).unref();

app.listen(PORT, () => console.log(`🚀 Artize rodando em ${BASE_URL}`));
