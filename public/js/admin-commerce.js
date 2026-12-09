import { api, getSession } from '/js/app.js';

const panel = document.getElementById('commercePanel');
const feedback = document.getElementById('commerceFeedback');
const priceList = document.getElementById('adminPrices');
const couponList = document.getElementById('adminCoupons');
const couponForm = document.getElementById('adminCouponForm');
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const coupons = new Map();

function decimalToCents(value) {
  const match = /^(\d{1,6})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Informe um valor em reais com até duas casas decimais.');
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
}

function showFeedback(message, success) {
  feedback.className = `feedback ${success ? 'success' : 'error'}`;
  feedback.textContent = message;
}

function priceForm(product, size) {
  const form = document.createElement('form');
  form.className = 'production-product';
  const label = document.createElement('label');
  label.textContent = `${product.name}${size ? ` · ${size.label}` : product.sizes ? ' · todos os tamanhos' : ''} (R$)`;
  const input = document.createElement('input');
  Object.assign(input, { className: 'field', inputMode: 'decimal', required: true, value: (size?.price ?? product.price).toFixed(2).replace('.', ',') });
  label.append(input);
  const button = document.createElement('button');
  Object.assign(button, { className: 'ghost-btn', type: 'submit', textContent: 'Salvar preço' });
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  form.append(label, button, status);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = input.disabled = true;
    try {
      const { price } = await api(`/api/admin/prices/${encodeURIComponent(product.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ priceCents: decimalToCents(input.value), ...(size && { sizeId: size.id }) })
      });
      input.value = price.toFixed(2).replace('.', ',');
      status.textContent = `Preço salvo em ${BRL.format(price)}.`;
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = input.disabled = false;
    }
  });
  return form;
}

function renderCoupons() {
  couponList.replaceChildren(...[...coupons.values()].sort((a, b) => a.code.localeCompare(b.code)).map(coupon => {
    const row = document.createElement('li');
    const amount = coupon.type === 'percent' ? `${coupon.value}%` : BRL.format(coupon.value / 100);
    row.textContent = `${coupon.code} · ${amount} · ${coupon.active ? 'Ativo' : 'Inativo'} `;
    const edit = document.createElement('button');
    Object.assign(edit, { type: 'button', className: 'ghost-btn', textContent: `Editar ${coupon.code}` });
    edit.addEventListener('click', () => {
      couponForm.elements.code.value = coupon.code;
      couponForm.elements.type.value = coupon.type;
      couponForm.elements.value.value = coupon.type === 'percent' ? coupon.value : (coupon.value / 100).toFixed(2).replace('.', ',');
      couponForm.elements.active.checked = coupon.active;
      couponForm.elements.value.focus();
    });
    row.append(edit);
    return row;
  }));
}

couponForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = couponForm.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const { code, type, value, active } = couponForm.elements;
  const normalized = code.value.trim().toUpperCase();
  submit.disabled = true;
  try {
    const saved = await api(`/api/admin/coupons/${encodeURIComponent(normalized)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: type.value, value: type.value === 'percent' ? Number(value.value) : decimalToCents(value.value), active: active.checked })
    });
    coupons.set(saved.code, saved);
    renderCoupons();
    showFeedback(`Cupom ${saved.code} salvo.`, true);
  } catch (error) {
    showFeedback(error.message, false);
  } finally {
    submit.disabled = false;
  }
});

async function load() {
  if (getSession()?.user?.role !== 'admin') {
    panel.hidden = true;
    return;
  }
  try {
    const data = await api('/api/admin/commerce');
    for (const coupon of data.coupons) coupons.set(coupon.code, coupon);
    document.getElementById('commerceStorage').hidden = !data.ephemeral;
    priceList.replaceChildren(...data.products.flatMap(product => product.sizePricing
      ? product.sizes.map(size => priceForm(product, size)) : priceForm(product)));
    renderCoupons();
  } catch (error) {
    showFeedback(error.message, false);
  }
}
load();
