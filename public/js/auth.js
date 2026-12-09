import { api, setSession, getSession, getDashboardPath } from '/js/app.js';

const requested = new URLSearchParams(location.search).get('next') || '';
const next = ['/pages/carrinho.html', '/pages/carrinho.html?melhor-envio=sandbox', '/pages/carrinho.html?melhor-envio=loja', '/pages/pedidos.html'].includes(requested)
  || /^\/pages\/resultado\.html\?order_id=[a-f0-9-]{36}(?:&payment_id=\d{1,24})?$/i.test(requested)
  ? requested : '';

if (getSession()) location.assign(next || getDashboardPath());

function bindAccountForm(formId, endpoint, feedbackId, pendingMessage, destination) {
  const form = document.getElementById(formId);
  const feedback = document.getElementById(feedbackId);
  const submit = form.querySelector('[type="submit"]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    feedback.className = 'feedback';
    feedback.textContent = pendingMessage;
    try {
      const payload = Object.fromEntries(new FormData(form));
      const session = await api(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      setSession(session);
      location.assign(next || destination());
    } catch (error) {
      feedback.className = 'feedback error';
      feedback.textContent = error.message;
      submit.disabled = false;
      form.removeAttribute('aria-busy');
    }
  });
}
bindAccountForm('loginForm', '/api/auth/login', 'loginFeedback', 'Entrando…', getDashboardPath);
bindAccountForm('registerForm', '/api/auth/register', 'registerFeedback', 'Criando conta…', () => '/pages/home.html');

const registerPhone = document.getElementById('register-phone');
function maskRegisterPhone() {
  const value = registerPhone.value;
  const digits = value.replace(/\D/g, '');
  const hasPlus = value.trimStart().startsWith('+');
  if (hasPlus && !digits.startsWith('55')) return;

  const countryCode = hasPlus || (digits.length > 11 && digits.startsWith('55'));
  const local = countryCode ? digits.slice(2) : digits;
  if (local.length > 11) return;

  const area = local.slice(0, 2);
  const number = local.slice(2);
  const prefixLength = local.length === 11 ? 5 : 4;
  const subscriber = number.length > prefixLength
    ? `${number.slice(0, prefixLength)}-${number.slice(prefixLength)}`
    : number;
  const formatted = `${countryCode ? '+55' + (area ? ' ' : '') : ''}${area ? `(${area}` : ''}${subscriber ? `) ${subscriber}` : ''}`;
  if (formatted === value) return;

  const cursor = registerPhone.selectionStart ?? value.length;
  let digitsBeforeCursor = value.slice(0, cursor).replace(/\D/g, '').length;
  let position = 0;
  while (position < formatted.length && digitsBeforeCursor > 0) {
    if (/\d/.test(formatted[position])) digitsBeforeCursor--;
    position++;
  }
  registerPhone.value = formatted;
  registerPhone.setSelectionRange(position, position);
}
registerPhone?.addEventListener('input', maskRegisterPhone);
registerPhone?.addEventListener('change', maskRegisterPhone);
