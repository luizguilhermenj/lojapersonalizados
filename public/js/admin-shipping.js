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

const referenceEndpoint = '/api/admin/shipping-references';
const referenceList = document.getElementById('shippingReferences');
const referenceEditor = document.getElementById('shippingReferenceEditor');
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function renderReferences(references) {
  referenceList.innerHTML = references.map(reference => `<div class="toolbar">
    <span>${escapeHtml(reference.cep)} · ${escapeHtml(reference.service)} · ${brl.format(reference.priceCents / 100)} ·
      ${reference.lengthCm} × ${reference.widthCm} × ${reference.heightCm} cm · ${reference.weightGrams} g · ${reference.days} dias úteis</span>
    <button type="button" class="ghost-btn" data-reference="${escapeHtml(reference.id)}">Remover</button>
  </div>`).join('');
  for (const button of referenceList.querySelectorAll('button')) {
    button.onclick = async () => {
      button.disabled = true;
      try {
        const result = await api(`${referenceEndpoint}/${encodeURIComponent(button.dataset.reference)}`, { method: 'DELETE' });
        renderReferences(result.references);
        report('Referência removida.');
      } catch (error) {
        report(error.message, true);
        button.disabled = false;
      }
    };
  }
}

function setupReferenceForm() {
  referenceEditor.innerHTML = `<form class="stack shipping-package-form">
    <div class="shipping-package-fields">
      <label class="form-field"><span>CEP</span><input class="field" name="cep" maxlength="9" inputmode="numeric" required></label>
      <label class="form-field"><span>Serviço</span><select class="field" name="service"><option>PAC</option><option>SEDEX</option></select></label>
      <label class="form-field"><span>Preço (R$)</span><input class="field" name="price" type="number" min="0.01" max="10000" step="0.01" required></label>
      <label class="form-field"><span>Prazo (dias úteis)</span><input class="field" name="days" type="number" min="0" max="90" step="1" required></label>
      ${numericField('weightGrams', 'Peso bruto (g)', {}, 30000)}
      ${dimensions.map(([key, label]) => numericField(key, `${label} externo (cm)`, {}, 100)).join('')}
    </div>
    <button type="submit" class="ghost-btn">Salvar referência</button>
  </form>`;
  const form = referenceEditor.querySelector('form');
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    const fields = Object.fromEntries(new FormData(form));
    const body = { cep: fields.cep.trim(), service: fields.service, priceCents: Math.round(Number(fields.price) * 100) };
    for (const key of ['days', 'weightGrams', ...dimensions.map(([key]) => key)]) body[key] = Number(fields[key]);
    try {
      const result = await api(referenceEndpoint, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      renderReferences(result.references);
      report('Referência salva.');
    } catch (error) {
      report(error.message, true);
    } finally {
      button.disabled = false;
    }
  };
}

async function load() {
  if (getSession()?.user?.role !== 'admin') return;
  panel.hidden = false;
  try {
    const { products, boxes, correiosConfigured, shippingReferences } = await api(endpoint);
    document.getElementById('shippingPackagingStatus').textContent = correiosConfigured
      ? 'Credenciais dos Correios configuradas.'
      : 'As referências à vista aparecem como estimativas no carrinho.';
    setupReferenceForm();
    renderReferences(shippingReferences ?? []);
    renderProducts(products);
    renderBoxes(boxes);
    editBox();
  } catch (error) {
    report(error.message, true);
  }
}

load();

async function loadMelhorEnvio() {
  if (getSession()?.user?.role !== 'admin') return;
  const panel = document.getElementById('melhorEnvioPanel');
  const status = document.getElementById('melhorEnvioStatus');
  const controls = document.getElementById('melhorEnvioControls');
  const form = document.getElementById('melhorEnvioSettings');
  const connect = document.getElementById('melhorEnvioConnect');
  const companies = document.getElementById('melhorEnvioCompanies');
  const endpoint = '/api/admin/melhor-envio';
  const outcome = new URLSearchParams(location.search).get('melhor-envio');
  if (outcome) panel.open = true;
  const showStatus = data => {
    const mode = data.mode === 'production' ? 'produção' : 'Sandbox';
    status.textContent = data.configured
      ? (data.connected ? `Conta conectada em ${mode}.` : `Conecte a conta do Melhor Envio em ${mode}.`)
      : 'Configure as variáveis do Melhor Envio no Render.';
    controls.hidden = !data.configured;
    form.elements.enabled.checked = data.options.enabled;
    form.elements.correios.checked = data.options.correios;
    form.elements.originCep.value = data.options.originCep;
    form.elements.productionExtraDays.value = data.options.productionExtraDays;
    companies.querySelectorAll('label').forEach(label => label.remove());
    for (const company of data.companies) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = company.id;
      input.checked = !data.options.blockedCompanies.includes(company.id);
      label.append(input, ' ' + company.name);
      companies.append(label);
    }
  };
  try {
    showStatus(await api(endpoint));
    if (outcome === 'falha') status.textContent = 'Não foi possível concluir a autorização. Tente conectar novamente.';
  } catch (error) { status.textContent = error.message; }
  connect.onclick = async () => {
    connect.disabled = true;
    try {
      const { url } = await api(endpoint + '/authorize', { method: 'POST' });
      location.assign(url);
    } catch (error) {
      status.textContent = error.message;
      connect.disabled = false;
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      showStatus(await api(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: form.elements.enabled.checked, correios: form.elements.correios.checked,
          originCep: form.elements.originCep.value.replace(/\D/g, ''),
          productionExtraDays: form.elements.productionExtraDays.valueAsNumber,
          blockedCompanies: [...companies.querySelectorAll('input:not(:checked)')].map(input => input.value) })
      }));
      status.textContent += ' Configuração salva.';
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
}
loadMelhorEnvio();
