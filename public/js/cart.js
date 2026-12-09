import { api, readCart, writeCart, getSession, removeFromCart, escapeHtml, loginPath, safeCheckoutUrl, businessDays, isCartStorageEvent } from '/js/app.js';

const shippingMode = new URLSearchParams(location.search).get('melhor-envio');
async function melhorEnvioMode() {
  if (shippingMode === 'loja') return null;
  try {
    const status = await api('/api/melhor-envio/status', { cache: 'no-store' });
    if (shippingMode === 'sandbox') return status.mode === 'sandbox' ? 'sandbox' : null;
    return status.active ? status.mode : null;
  } catch {
    return null;
  }
}
const cartItems = document.getElementById('cartItems');
const couponForm = document.getElementById('couponForm');
const couponInput = document.getElementById('couponInput');
const removeCoupon = document.getElementById('removeCoupon');
const discountRow = document.getElementById('discountRow');
const discountLabel = document.getElementById('discountLabel');
const discountValue = document.getElementById('discountValue');
const subtotalValue = document.getElementById('subtotalValue');
const shippingValue = document.getElementById('shippingValue');
const totalValue = document.getElementById('totalValue');
const cep = document.getElementById('cepInput');
const quoteButton = document.getElementById('quoteShippingBtn');
const options = document.getElementById('shippingOptions');
const estimatePanel = document.getElementById('shippingEstimate');
const address = document.getElementById('deliveryAddress');
const checkout = document.getElementById('checkoutBtn');
const addressLookupStatus = document.getElementById('addressLookupStatus');
const addressFields = [...address.querySelectorAll('input')];
const feedback = document.getElementById('cartFeedback');
const review = document.getElementById('orderReview');
const reviewDetails = document.getElementById('reviewDetails');
const confirmCheckout = document.getElementById('confirmCheckout');
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const modePending = shippingMode !== 'loja';
if (modePending) {
  cep.disabled = true;
  quoteButton.disabled = true;
  checkout.disabled = true;
}
const melhorEnvio = await melhorEnvioMode();
const sizesByProduct = new Map();
const sandboxShipping = melhorEnvio === 'sandbox';
if (modePending) cep.disabled = false;

let quote;
let selectedShipping;
let quoteRevision = 0;
let openingCheckout = false;
let quotePending = false;
let appliedCoupon = '';
let quoteTimer;
let preferredDelivery;
let addressCep;
let addressLoaded = false;
let addressRequest;
const destinationKey = 'artize_shipping_destination';
const returnDraftKey = 'artize_cart_login_draft';

function goToLogin() {
  sessionStorage.setItem(returnDraftKey, JSON.stringify({ cep: cep.value, shippingId: selectedShipping?.id, coupon: appliedCoupon }));
  location.assign(loginPath(shippingMode === 'sandbox' || shippingMode === 'loja' ? `/pages/carrinho.html?melhor-envio=${shippingMode}` : '/pages/carrinho.html'));
}

function showMessage(message, style = '') {
  feedback.className = `feedback ${style}`;
  feedback.textContent = message;
}

function updateTotals() {
  const cart = readCart();
  const subtotal = quote?.subtotal ?? cart.reduce((sum, item) => sum + Math.round(item.price * 100) * item.quantity, 0) / 100;
  subtotalValue.textContent = BRL.format(subtotal);
  shippingValue.textContent = selectedShipping ? BRL.format(selectedShipping.price) : '—';
  const discount = quote?.discount ?? 0;
  discountRow.hidden = !discount;
  discountLabel.textContent = quote?.couponCode ? `Cupom ${quote.couponCode}` : 'Desconto';
  discountValue.textContent = '− ' + BRL.format(discount);
  removeCoupon.hidden = !appliedCoupon;
  totalValue.textContent = BRL.format(subtotal - discount + (selectedShipping?.price ?? 0));
  address.hidden = !selectedShipping || selectedShipping.id === 'pickup';
  checkout.disabled = !cart.length || openingCheckout || quotePending;
}

function invalidateQuote() {
  clearTimeout(quoteTimer);
  quoteRevision++;
  quotePending = false;
  if (review.open) review.close('edit');
  quote = null;
  selectedShipping = null;
  options.replaceChildren();
  estimatePanel.hidden = true;
  updateTotals();
}

function recalculateCart() {
  invalidateQuote();
  if (openingCheckout || !readCart().length) return;
  quotePending = true;
  updateTotals();
  showMessage('Recalculando frete…');
  quoteTimer = setTimeout(() => calculateQuote(preferredDelivery), 350);
}

function changeQuantity(key, delta) {
  const cart = readCart();
  const item = cart.find(row => (row.cartKey || row.productId) === key);
  if (!item) return;
  if (delta > 0 && cart.reduce((sum, row) => sum + row.quantity, 0) >= 100) {
    showMessage('Limite de 100 unidades por carrinho.', 'error');
    return;
  }
  if (delta < 0 && item.quantity === 1) return;
  item.quantity += delta;
  writeCart(cart);
  recalculateCart();
  renderCart();
  const action = delta > 0 ? '.increase' : '.decrease';
  [...cartItems.querySelectorAll(action)].find(button => button.dataset.key === key)?.focus({ preventScroll: true });
}

function renderCart() {
  const cart = readCart();
  cartItems.innerHTML = cart.length ? cart.map((item, index) => {
    const unitPrice = quote?.unitPrices?.[index] ?? item.price;
    const key = escapeHtml(item.cartKey || item.productId);
    const pendingSizes = !item.sizeId && sizesByProduct.get(item.productId);
    return `<article class="cart-item">
      <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" width="96" height="96" loading="lazy" decoding="async">
      <div><h3>${escapeHtml(item.baseName || item.name)}</h3>
        <p>${item.sizeLabel ? `Tamanho: ${escapeHtml(item.sizeLabel)}<br>` : ''}${item.variation ? `Arte escolhida: ${escapeHtml(item.variation)}<br>` : ''}${BRL.format(unitPrice)} por unidade</p>
        ${pendingSizes ? `<label>Tamanho<select class="field" data-size-for="${key}">
          <option value="">Escolha o tamanho</option>
          ${pendingSizes.map(size => `<option value="${escapeHtml(size.id)}">${escapeHtml(size.label)} — ${BRL.format(size.price)}</option>`).join('')}
        </select></label>` : ''}
        <div class="qty-row">
          <button class="decrease" data-action="decrease" aria-label="Diminuir quantidade" type="button" data-key="${key}">−</button>
          <span>${item.quantity}</span>
          <button class="increase" data-action="increase" aria-label="Aumentar quantidade" type="button" data-key="${key}">+</button>
          <button class="ghost-btn remove" data-action="remove" type="button" data-key="${key}">Remover</button>
        </div>
      </div><strong>${BRL.format(unitPrice * item.quantity)}</strong>
    </article>`;
  }).join('') : '<p class="feedback">Seu carrinho está vazio.</p>';
  quoteButton.disabled = !cart.length;
  updateTotals();
}

cartItems.addEventListener('change', event => {
  const select = event.target.closest('select[data-size-for]');
  if (!select || openingCheckout) return;
  const cart = readCart();
  const key = select.dataset.sizeFor;
  const index = cart.findIndex(item => (item.cartKey || item.productId) === key);
  const item = cart[index];
  if (!item || item.sizeId) return;
  const size = sizesByProduct.get(item.productId)?.find(option => option.id === select.value);
  if (!size) return;
  const cartKey = `${key}::${size.id}`;
  const existing = cart.find(row => row.cartKey === cartKey);
  if (existing) {
    existing.quantity += item.quantity;
    cart.splice(index, 1);
  } else {
    cart[index] = { ...item, cartKey, sizeId: size.id, sizeLabel: size.label, price: size.price };
  }
  writeCart(cart);
  recalculateCart();
  renderCart();
});

cartItems.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button || openingCheckout) return;
  const { action, key } = button.dataset;
  showMessage('');
  if (action === 'remove') {
    removeFromCart(key);
    recalculateCart();
    renderCart();
  } else {
    changeQuantity(key, action === 'increase' ? 1 : -1);
  }
});
async function fillAddressFromCep() {
  const destination = cep.value;
  if (!/^\d{5}-\d{3}$/.test(destination)) {
    addressRequest?.abort();
    addressLookupStatus.hidden = true;
    return;
  }
  if (addressCep !== destination) {
    addressRequest?.abort();
    if (addressCep) addressFields.forEach(field => { field.value = ''; });
    addressCep = destination;
    addressLoaded = false;
  }
  if (addressLoaded || (addressRequest && !addressRequest.signal.aborted)) return;

  const request = new AbortController();
  addressRequest = request;
  addressLookupStatus.hidden = false;
  addressLookupStatus.textContent = 'Buscando endereço pelo CEP…';
  try {
    const result = await api(`/api/address/cep/${destination.replace('-', '')}`, { signal: request.signal });
    if (request.signal.aborted || cep.value !== destination) return;
    for (const field of addressFields) {
      if (!field.value.trim() && Object.hasOwn(result, field.name)) field.value = result[field.name];
    }
    addressLoaded = true;
    addressLookupStatus.textContent = 'Confira os dados e preencha os campos que faltam.';
  } catch (error) {
    if (!request.signal.aborted && cep.value === destination) {
      addressLookupStatus.textContent = error.status === 404
        ? 'CEP não encontrado. Preencha o endereço manualmente.'
        : 'Não foi possível buscar o endereço. Preencha os campos manualmente.';
    }
  } finally {
    if (addressRequest === request) addressRequest = undefined;
  }
}

cep.addEventListener('input', () => {
  const digits = cep.value.replace(/\D/g, '').slice(0, 8);
  cep.value = digits.length > 5 ? digits.slice(0, 5) + '-' + digits.slice(5) : digits;
  if (!sandboxShipping) {
    if (digits.length === 8) sessionStorage.setItem(destinationKey, cep.value);
    else sessionStorage.removeItem(destinationKey);
  }
  showMessage('');
  fillAddressFromCep();
  recalculateCart();
});
window.addEventListener('storage', event => {
  if (!isCartStorageEvent(event)) return;
  recalculateCart();
  renderCart();
});
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  recalculateCart();
  renderCart();
});

function requestItems(cart) {
  return cart.map(({ productId, quantity, variationId, sizeId, personalization }) => ({ productId, quantity, variationId, sizeId, personalization }));
}

function renderEstimate(result) {
  const parcel = result.packageSummary;
  estimatePanel.hidden = Boolean(melhorEnvio) || !parcel || !result.notice;
  if (estimatePanel.hidden) return;
  const { lengthCm, widthCm, heightCm, weightGrams } = parcel;
  const weight = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(weightGrams / 1000);
  const quotes = (result.estimates ?? []).map(({ service, price, days }) =>
    `<li>${escapeHtml(service)} · ${BRL.format(price)} · até ${days} ${days === 1 ? 'dia útil' : 'dias úteis'} após postagem</li>`);
  estimatePanel.innerHTML = `
    <strong>${quotes.length ? 'Frete estimado' : 'Frete sob consulta'}</strong>
    ${quotes.length ? `<ul>${quotes.join('')}</ul>` : ''}
    <small>Caixa ${parcel.estimated ? 'estimada' : 'calculada'}: ${lengthCm} × ${widthCm} × ${heightCm} cm · ${weight} kg</small>
    <a href="https://www2.correios.com.br/sistemas/precosprazos/" target="_blank" rel="noopener">Simular nos Correios (origem 86041-346)</a>
  `;
}

async function calculateQuote(preferredShippingId = selectedShipping?.id ?? preferredDelivery, requestedCoupon = appliedCoupon) {
  clearTimeout(quoteTimer);
  if (openingCheckout || !readCart().length) return;
  const revision = ++quoteRevision;
  quotePending = true;
  updateTotals();
  showMessage('Calculando frete…');
  try {
    const result = await api(melhorEnvio ? '/api/melhor-envio/quote' : '/api/shipping/quote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cep: /^\d{5}-\d{3}$/.test(cep.value) ? cep.value : '', items: requestItems(readCart()), coupon: requestedCoupon })
    });
    if (revision !== quoteRevision) return;
    quote = result;
    renderEstimate(result);
    appliedCoupon = result.couponCode || '';
    couponInput.value = appliedCoupon;
    options.innerHTML = quote.options.map(option => `<label class="shipping-option">
      <input type="radio" name="shipping" value="${escapeHtml(option.id)}">
      ${option.logo ? `<img src="${escapeHtml(option.logo)}" alt="" width="44" height="32" loading="lazy" referrerpolicy="no-referrer">` : ''}
      <div><strong>${escapeHtml(option.label)} · ${BRL.format(option.price)}</strong>
      <small>${escapeHtml(option.regionLabel)} • até ${option.days} dias úteis</small></div>
    </label>`).join('');
    selectedShipping = result.options.length === 1 ? result.options[0]
      : result.options.find(option => option.id === preferredShippingId);
    if (selectedShipping) {
      if (!result.notice) preferredDelivery = selectedShipping.id;
      const input = [...options.querySelectorAll('input')].find(element => element.value === selectedShipping.id);
      input.checked = true;
      input.closest('label').classList.add('active');
    }
    renderCart();
    showMessage(result.notice || (appliedCoupon ? `Cupom ${appliedCoupon} aplicado.` : result.options.length === 1 ? 'Retirada disponível.' : 'Selecione uma opção de entrega ou retirada.'), result.notice ? 'info' : 'success');
  } catch (error) {
    if (revision === quoteRevision) showMessage(error.message, 'error');
  } finally {
    if (revision === quoteRevision) {
      quotePending = false;
      updateTotals();
    }
  }
}
couponForm.addEventListener('submit', event => {
  event.preventDefault();
  const code = couponInput.value.trim().toUpperCase();
  if (!code) return showMessage('Informe o código do cupom.', 'error');
  if (!readCart().length) return showMessage('Adicione produtos antes de aplicar um cupom.', 'error');
  calculateQuote(selectedShipping?.id, code);
});
removeCoupon.addEventListener('click', () => {
  if (!readCart().length) {
    appliedCoupon = '';
    couponInput.value = '';
    invalidateQuote();
    return;
  }
  calculateQuote(selectedShipping?.id, '');
});
function quoteDelivery() {
  if (!/^\d{5}-\d{3}$/.test(cep.value)) {
    showMessage('Informe um CEP de 8 dígitos para calcular a entrega.', 'error');
    return;
  }
  fillAddressFromCep();
  calculateQuote();
}
quoteButton.addEventListener('click', quoteDelivery);
cep.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !quoteButton.disabled) quoteDelivery();
});

options.addEventListener('change', event => {
  if (!quote || openingCheckout) return;
  selectedShipping = quote.options.find(option => option.id === event.target.value);
  preferredDelivery = selectedShipping?.id;
  options.querySelectorAll('label').forEach(label => label.classList.toggle('active', label.querySelector('input').checked));
  updateTotals();
});

function selectedProductionDays() {
  return selectedShipping.id === 'pickup' && quote.productionDays != null
    ? quote.productionDays - (quote.productionExtraDays ?? 0)
    : quote.productionDays;
}

checkout.addEventListener('click', () => {
  if (openingCheckout || quotePending) return;
  const cart = readCart();
  if (!cart.length || !selectedShipping) {
    showMessage('Escolha retirar em mãos ou calcule o frete para entrega.', 'error');
    return;
  }
  if (!getSession()) return goToLogin();
  if (!address.hidden && !addressFields.every(input => input.reportValidity())) return;
  const formAddress = Object.fromEntries(addressFields.map(input => [input.name, input.value.trim()]));
  const toDoor = selectedShipping.id !== 'pickup';
  const productionDays = selectedProductionDays();
  confirmCheckout.textContent = selectedShipping.id.startsWith('me-sandbox-') ? 'Concluir simulação de frete' : 'Ir para pagamento';
  const destination = toDoor
    ? [formAddress.street, formAddress.number, formAddress.district, formAddress.city, formAddress.complement, cep.value].filter(Boolean).join(', ')
    : 'Retirada em Londrina/PR';
  const specRow = (index) => {
    const detail = quote.specifications?.[index];
    if (!detail) return '';
    const labels = [['Material', detail.material], ['Capacidade', detail.capacity], ['Dimensões', detail.dimensions]];
    const content = labels.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join(' · ');
    return content ? `<div><small>${escapeHtml(content)}</small></div>` : '';
  };
  reviewDetails.innerHTML = `
    <ul class="review-items">${cart.map((item, index) => `<li>
      <img src="${escapeHtml(item.image)}" alt="" width="56" height="56">
      <div><strong>${escapeHtml(item.baseName || item.name)}</strong>
      ${item.sizeLabel ? `<div>Tamanho: ${escapeHtml(item.sizeLabel)}</div>` : ''}
      ${item.variation ? `<div>${escapeHtml(item.variation)}</div>` : ''}
      ${specRow(index)}
      <small>${item.quantity} × ${BRL.format(quote.unitPrices[index])}</small></div></li>`).join('')}</ul>
    <dl class="review-totals">
      <div><dt>Recebimento</dt><dd>${escapeHtml(selectedShipping.label)} · ${escapeHtml(destination)}</dd></div>
      <div><dt>Produção</dt><dd>${productionDays ? `Até ${businessDays(productionDays)} após confirmação do pagamento` : 'Prazo a confirmar com a loja'}</dd></div>
      ${toDoor ? `<div><dt>Transporte</dt><dd>Até ${businessDays(selectedShipping.days)} após postagem</dd></div>` : ''}
      <div><dt>Subtotal</dt><dd>${BRL.format(quote.subtotal)}</dd></div>
      ${quote.discount ? `<div><dt>Desconto</dt><dd>${escapeHtml(quote.couponCode)} · − ${BRL.format(quote.discount)}</dd></div>` : ''}
      <div><dt>Frete</dt><dd>${BRL.format(selectedShipping.price)}</dd></div>
      <div><dt><strong>Total</strong></dt><dd><strong>${BRL.format(quote.subtotal - quote.discount + selectedShipping.price)}</strong></dd></div>
    </dl>`;
  review.returnValue = 'edit';
  review.showModal();
});

review.addEventListener('close', async () => {
  if (review.returnValue !== 'pay' || !selectedShipping || openingCheckout) return;
  const session = getSession();
  if (!session) return goToLogin();
  const cart = readCart();
  const formAddress = Object.fromEntries(addressFields.map(input => [input.name, input.value.trim()]));
  const payload = JSON.stringify({
    items: requestItems(cart), shippingId: selectedShipping.id,
    cep: selectedShipping.id === 'pickup' ? '' : cep.value.trim(),
    address: address.hidden ? null : formAddress,
    quotedProductionDays: selectedProductionDays(),
    ...(selectedShipping.id.startsWith('me-') && { quotedShippingDays: selectedShipping.days }),
    coupon: appliedCoupon,
    quotedTotal: Math.round((quote.subtotal - quote.discount + selectedShipping.price) * 100)
  });
  openingCheckout = true;
  updateTotals();
  showMessage('Preparando pagamento…');
  try {
    const storageKey = `artize_checkout_attempt:${session.user.id}`;
    const previous = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    // Keep a digest rather than delivery details in browser storage.
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)))].join(',');
    const key = previous?.digest === digest ? previous.key : crypto.randomUUID();
    sessionStorage.setItem(storageKey, JSON.stringify({ digest, key }));
    const data = await api('/api/checkout/create-preference', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: payload
    });
    if (data.sandbox === true) {
      showMessage(`Simulação concluída. Total de ${BRL.format(data.total)} com ${data.shipping.label}. Nenhuma cobrança foi gerada.`, 'success');
      return;
    }
    sessionStorage.setItem(`artize_checkout_cart:${data.orderId}`, JSON.stringify({ userId: session.user.id, items: requestItems(cart) }));
    const url = safeCheckoutUrl(data.checkoutUrl);
    if (!url) throw new Error('O endereço do Mercado Pago está indisponível.');
    location.assign(url);
  } catch (error) {
    if (error.status === 401) goToLogin();
    else {
      if (error.status === 409 && ['quote_changed', 'attempt_changed'].includes(error.code)) {
        if (error.code === 'attempt_changed') sessionStorage.removeItem(`artize_checkout_attempt:${session.user.id}`);
        invalidateQuote();
      }
      showMessage(error.message, 'error');
    }
  } finally {
    openingCheckout = false;
    updateTotals();
  }
});

const savedDestination = shippingMode === 'sandbox' ? '19802-001' : sessionStorage.getItem(destinationKey);
if (sandboxShipping) {
  const banner = document.getElementById('sandboxShippingNotice');
  banner.hidden = false;
}
if (/^\d{5}-\d{3}$/.test(savedDestination ?? '')) cep.value = savedDestination;
renderCart();
const returnDraft = sessionStorage.getItem(returnDraftKey);
if (returnDraft && getSession()) {
  sessionStorage.removeItem(returnDraftKey);
  try {
    const saved = JSON.parse(returnDraft);
    cep.value = typeof saved?.cep === 'string' ? saved.cep : '';
    calculateQuote(saved?.shippingId, saved?.coupon || '');
  } catch { recalculateCart(); }
} else {
  recalculateCart();
}

if (readCart().length) fillAddressFromCep();

if (readCart().some(item => !item.sizeId)) {
  api('/api/products').then(catalog => {
    for (const { id, sizes } of catalog) {
      if (sizes?.length) sizesByProduct.set(id, sizes);
    }
    if (readCart().some(item => !item.sizeId && sizesByProduct.has(item.productId))) renderCart();
  }).catch(() => {});
}
