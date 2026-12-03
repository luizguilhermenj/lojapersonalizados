import { api, escapeHtml, getSession, readCart, writeCart } from '/js/app.js';

const cartItems = document.getElementById('cartItems');
const subtotalValue = document.getElementById('subtotalValue');
const shippingValue = document.getElementById('shippingValue');
const totalValue = document.getElementById('totalValue');
const cepInput = document.getElementById('cepInput');
const quoteButton = document.getElementById('quoteShippingBtn');
const shippingOptions = document.getElementById('shippingOptions');
const checkoutButton = document.getElementById('checkoutBtn');
const feedback = document.getElementById('cartFeedback');
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const jsonHeaders = { 'Content-Type': 'application/json' };

let selectedShipping = null;
let quoteRequest = null;
let checkingOut = false;

function announce(message, state = '') {
  feedback.className = state ? `feedback ${state}` : 'feedback';
  feedback.textContent = message;
}

function updateSummary(cart = readCart()) {
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  subtotalValue.textContent = currency.format(subtotal);
  shippingValue.textContent = selectedShipping ? currency.format(selectedShipping.price) : 'A calcular';
  totalValue.textContent = selectedShipping ? currency.format(subtotal + selectedShipping.price) : '—';
  quoteButton.disabled = !cart.length || Boolean(quoteRequest) || checkingOut;
  checkoutButton.disabled = !cart.length || !selectedShipping || checkingOut;
  cepInput.disabled = checkingOut;
  shippingOptions.disabled = checkingOut;
  cartItems.querySelectorAll('button').forEach(button => {
    button.disabled = checkingOut || button.dataset.minimum === 'true';
  });
}

function invalidateQuote() {
  const hadQuote = selectedShipping || quoteRequest;
  quoteRequest?.abort();
  quoteRequest = null;
  selectedShipping = null;
  shippingOptions.replaceChildren();
  announce(hadQuote && readCart().length ? 'Calcule o frete novamente para atualizar o total.' : '');
  updateSummary();
}

function renderCart() {
  const cart = readCart();
  cartItems.innerHTML = cart.length ? cart.map((item, index) => {
    const name = escapeHtml(item.baseName || item.name);
    return `<article class="cart-item">
      <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}">
      <div>
        <h3>${name}</h3>
        <p>${item.variation ? `Arte escolhida: ${escapeHtml(item.variation)}<br>` : ''}${currency.format(item.price)} por unidade</p>
        <div class="qty-row">
          <button type="button" data-index="${index}" data-action="decrease" data-minimum="${item.quantity <= 1}" aria-label="Diminuir quantidade de ${name}">−</button>
          <span>${escapeHtml(item.quantity)}</span>
          <button type="button" data-index="${index}" data-action="increase" aria-label="Aumentar quantidade de ${name}">+</button>
          <button type="button" data-index="${index}" data-action="remove" class="ghost-btn remove" aria-label="Remover ${name}">Remover</button>
        </div>
      </div>
      <strong>${currency.format(item.price * item.quantity)}</strong>
    </article>`;
  }).join('') : '<p class="feedback">Seu carrinho está vazio.</p>';
  updateSummary(cart);
}

cartItems.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button || checkingOut) return;

  const cart = readCart();
  const index = Number(button.dataset.index);
  const { action } = button.dataset;
  if (!cart[index]) return;
  if (action === 'remove') cart.splice(index, 1);
  else cart[index].quantity = Math.max(1, cart[index].quantity + (action === 'increase' ? 1 : -1));

  writeCart(cart);
  invalidateQuote();
  renderCart();
  const sameButton = cartItems.querySelector(`[data-index="${index}"][data-action="${action}"]:enabled`);
  const nextButton = cartItems.querySelector(`[data-index="${Math.min(index, cart.length - 1)}"][data-action="increase"]`);
  (sameButton || nextButton || document.querySelector('.back-link'))?.focus();
});

cepInput.addEventListener('input', invalidateQuote);
window.addEventListener('storage', event => {
  if (event.key !== 'artize_cart_v1' && event.key !== null) return;
  invalidateQuote();
  renderCart();
});

quoteButton.addEventListener('click', async () => {
  const items = readCart();
  if (!items.length || quoteRequest || checkingOut) return;

  selectedShipping = null;
  shippingOptions.replaceChildren();
  const request = new AbortController();
  quoteRequest = request;
  announce('Calculando frete...');
  updateSummary();
  try {
    const quote = await api('/api/shipping/quote', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ cep: cepInput.value, items }),
      signal: request.signal
    });
    if (quoteRequest !== request) return;

    shippingOptions.innerHTML = quote.options.map((option, index) => `
      <label class="shipping-option ${index === 0 ? 'active' : ''}">
        <input type="radio" name="shipping" value="${escapeHtml(option.id)}" ${index === 0 ? 'checked' : ''}>
        <div><strong>${escapeHtml(option.label)} — ${currency.format(option.price)}</strong>
        <small>${escapeHtml(option.regionLabel)} • até ${escapeHtml(option.days)} dias úteis</small></div>
      </label>`).join('');
    selectedShipping = quote.options[0];
    shippingOptions.onchange = event => {
      selectedShipping = quote.options.find(option => option.id === event.target.value);
      shippingOptions.querySelectorAll('.shipping-option').forEach(label => {
        label.classList.toggle('active', label.querySelector('input').checked);
      });
      updateSummary();
    };
    announce('Frete calculado. Confira a opção selecionada.', 'success');
  } catch (error) {
    if (quoteRequest === request) announce(error.message, 'error');
  } finally {
    if (quoteRequest === request) {
      quoteRequest = null;
      updateSummary();
    }
  }
});

checkoutButton.addEventListener('click', async () => {
  const items = readCart();
  if (!items.length || !selectedShipping || checkingOut) return;
  if (!getSession()) {
    location.href = '/pages/login.html?continuar=carrinho';
    return;
  }

  checkingOut = true;
  announce('Preparando pagamento...');
  updateSummary();
  try {
    const data = await api('/api/checkout/create-preference', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ items, shipping: { id: selectedShipping.id }, cep: cepInput.value })
    });
    const checkoutUrl = data.initPoint || data.sandboxInitPoint;
    if (!checkoutUrl) throw new Error('O link para pagamento está indisponível.');
    location.assign(checkoutUrl);
  } catch (error) {
    checkingOut = false;
    announce(error.message, 'error');
    updateSummary();
  }
});

window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  checkingOut = false;
  invalidateQuote();
  renderCart();
});

renderCart();
