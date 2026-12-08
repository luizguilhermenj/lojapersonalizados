import { api, escapeHtml, getSession } from '/js/app.js';

const panel = document.getElementById('shippingPackagingPanel');
const feedback = document.getElementById('shippingPackagingFeedback');
const productList = document.getElementById('shippingProducts');
const boxList = document.getElementById('shippingBoxes');
const boxEditor = document.getElementById('shippingBoxForm');
const endpoint = '/api/admin/shipping-packaging';
const dimensions = [
  ['lengthCm', 'Comprimento'], ['widthCm', 'Largura'], ['heightCm', 'Altura']
];

function numericField(key, label, values, max, required = true, step = 1) {
  return `<label class="form-field"><span>${label}</span><input class="field" type="number" name="${key}"
    min="1" max="${max}" step="${step}" inputmode="${step === 1 ? 'numeric' : 'decimal'}" value="${escapeHtml(values[key] ?? '')}" ${required ? 'required' : ''}></label>`;
}

function report(message, error = false) {
  feedback.className = `feedback ${error ? 'error' : 'success'}`;
  feedback.textContent = message;
}

async function save(event, url, onSaved) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type="submit"]');
  const payload = Object.fromEntries([...form.querySelectorAll('input[type="number"]')]
    .map(input => [input.name, input.value === '' ? null : input.valueAsNumber]));
  for (const key of ['stackable', 'fragile', 'estimated']) {
    if (form.elements[key]) payload[key] = form.elements[key].checked;
  }
  button.disabled = true;
  try {
    const result = await api(url, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    });
    onSaved(result);
  } catch (error) {
    report(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function renderProducts(products) {
  productList.innerHTML = products.map(({ id, name, measurement }) => {
    const values = measurement ?? {};
    return `<form class="stack shipping-package-form" data-product="${escapeHtml(id)}">
      <strong>${escapeHtml(name)}${values.estimated ? ' · Medidas estimadas' : ''}</strong>
      <div class="shipping-package-fields">
        ${numericField('weightGrams', 'Peso com plástico-bolha (g)', values, 30000)}
        ${dimensions.map(([key, label]) => numericField(key, `${label} (cm)`, values, 100, false, 'any')).join('')}
      </div>
      <label><input type="checkbox" name="fragile" ${values.fragile ? 'checked' : ''}> Produto frágil</label>
      <label><input type="checkbox" name="estimated" ${values.estimated ? 'checked' : ''}> Medidas estimadas, ainda sem conferência física</label>
      <label><input type="checkbox" name="stackable" ${values.stackable !== false ? 'checked' : ''}> Pode receber outro produto por cima</label>
      <button class="ghost-btn" type="submit">Salvar medidas</button>
    </form>`;
  }).join('');
  for (const form of productList.querySelectorAll('form')) {
    form.addEventListener('submit', event => save(event, `${endpoint}/products/${encodeURIComponent(form.dataset.product)}`,
      () => report('Medidas do produto salvas. Recarregue os pedidos para ver as sugestões atualizadas.')));
  }
}

function editBox(values = {}) {
  boxEditor.innerHTML = `<form class="stack shipping-package-form">
    <label class="form-field"><span>Código da caixa</span><input class="field" name="boxId" maxlength="32"
      pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,31}" placeholder="ex.: caixa-p" value="${escapeHtml(values.id ?? '')}"
      ${values.id ? 'readonly' : ''} required></label>
    <div class="shipping-package-fields">
      ${dimensions.map(([key, label]) => numericField(key, `${label} externo (cm)`, values, 100)).join('')}
      ${dimensions.map(([key, label]) => numericField(`inner${key[0].toUpperCase()}${key.slice(1)}`, `${label} interno (cm)`, values, 100)).join('')}
      ${numericField('weightGrams', 'Peso da caixa vazia (g)', values.id && values.includesItemProtection !== false ? {} : values, 29999)}
    </div>
    <div class="toolbar">
      <button class="ghost-btn" type="submit">Salvar caixa</button>
      ${values.id ? '<button class="ghost-btn" type="button" data-new-box>Nova caixa</button>' : ''}
    </div>
  </form>`;
  const form = boxEditor.querySelector('form');
  boxEditor.querySelector('[data-new-box]')?.addEventListener('click', () => editBox());
  form.addEventListener('submit', event => save(event, `${endpoint}/boxes/${encodeURIComponent(form.elements.boxId.value.trim())}`, ({ boxes }) => {
    renderBoxes(boxes);
    editBox();
    report('Caixa salva.');
  }));
}

function renderBoxes(boxes) {
  boxList.innerHTML = boxes.map((box, index) => `<div class="toolbar">
    <strong>${escapeHtml(box.id)}</strong>
    <span>${box.lengthCm} × ${box.widthCm} × ${box.heightCm} cm externos · ${box.weightGrams} g${box.includesItemProtection !== false ? ' · confirme o peso vazio para usar este modelo' : ''}</span>
    <button class="ghost-btn" type="button" data-box-edit="${index}">Editar</button>
    <button class="ghost-btn" type="button" data-box-remove="${index}">Remover</button>
  </div>`).join('');
  boxList.querySelectorAll('[data-box-edit]').forEach(button => {
    button.addEventListener('click', () => {
      editBox(boxes[button.dataset.boxEdit]);
      boxEditor.querySelector('input[name="lengthCm"]').focus();
    });
  });
  boxList.querySelectorAll('[data-box-remove]').forEach(button => {
    button.addEventListener('click', async () => {
      const box = boxes[button.dataset.boxRemove];
      if (!window.confirm(`Remover a caixa ${box.id} das próximas cotações?`)) return;
      button.disabled = true;
      try {
        const result = await api(`${endpoint}/boxes/${encodeURIComponent(box.id)}`, { method: 'DELETE' });
        renderBoxes(result.boxes);
        editBox();
        report('Caixa removida.');
      } catch (error) {
        report(error.message, true);
        button.disabled = false;
      }
    });
  });
}

async function load() {
  if (getSession()?.user?.role !== 'admin') return;
  panel.hidden = false;
  try {
    const { products, boxes, correiosConfigured } = await api(endpoint);
    document.getElementById('shippingPackagingStatus').textContent = correiosConfigured
      ? 'Credenciais dos Correios configuradas.'
      : 'A cotação de entrega precisa das credenciais dos Correios.';
    renderProducts(products);
    renderBoxes(boxes);
    editBox();
  } catch (error) {
    report(error.message, true);
  }
}

load();
