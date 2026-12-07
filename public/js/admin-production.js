import { api, businessDays, getSession } from '/js/app.js';

const panel = document.getElementById('productionPanel');
const products = document.getElementById('productionProducts');
const feedback = document.getElementById('productionFeedback');

function productForm(item, fallback) {
  const form = document.createElement('form');
  form.className = 'production-product';
  const label = document.createElement('label');
  label.textContent = item.name;
  const input = document.createElement('input');
  Object.assign(input, {
    className: 'field', type: 'number', min: 1, max: 90, step: 1, inputMode: 'numeric',
    value: item.override ?? '', placeholder: fallback == null ? 'A confirmar' : String(fallback)
  });
  label.append(input);
  const button = document.createElement('button');
  Object.assign(button, { className: 'ghost-btn', type: 'submit', textContent: 'Salvar prazo' });
  form.append(label, button);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const deadline = input.value === '' ? null : input.valueAsNumber;
    button.disabled = true;
    input.disabled = true;
    try {
      const saved = await api(`/api/admin/production-days/${encodeURIComponent(item.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productionDays: deadline })
      });
      input.value = saved.override ?? '';
      const effective = saved.productionDays == null ? 'a confirmar' : businessDays(saved.productionDays);
      feedback.className = 'feedback success';
      feedback.textContent = `${item.name} · prazo atualizado para ${effective}.`;
    } catch (error) {
      feedback.className = 'feedback error';
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
      input.disabled = false;
    }
  });
  return form;
}

async function load() {
  if (getSession()?.user?.role !== 'admin') {
    panel.hidden = true;
    return;
  }
  try {
    const { items, defaultDays, ephemeral } = await api('/api/admin/production-days');
    const fallback = defaultDays == null ? 'a confirmar' : businessDays(defaultDays);
    document.getElementById('productionDefault').textContent =
      `Informe os dias úteis após a confirmação do pagamento. Campo em branco usa o prazo padrão (${fallback}).`;
    products.replaceChildren(...items.map(item => productForm(item, defaultDays)));
    if (ephemeral) feedback.textContent = 'Neste serviço Render, configure um diretório persistente para manter os prazos entre deploys.';
  } catch (error) {
    feedback.className = 'feedback error';
    feedback.textContent = error.message;
  }
}
load();
