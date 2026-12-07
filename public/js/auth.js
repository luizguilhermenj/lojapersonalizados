import { api, setSession, getSession, getDashboardPath } from '/js/app.js';

const requested = new URLSearchParams(location.search).get('next') || '';
const next = ['/pages/carrinho.html', '/pages/pedidos.html'].includes(requested)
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
