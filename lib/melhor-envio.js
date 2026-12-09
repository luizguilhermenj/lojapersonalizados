import crypto from 'node:crypto';

const hosts = { sandbox: 'https://sandbox.melhorenvio.com.br', production: 'https://melhorenvio.com.br' };
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const nonce = () => crypto.randomBytes(32).toString('base64url');
const cep = value => /^\d{8}$/.test(value);
const oauthError = () => Object.assign(new Error('Conecte novamente a conta do Melhor Envio.'), { status: 503 });

export function createMelhorEnvio({ env = process.env, read, mutate, fetcher = fetch, persistent }) {
  const { MELHOR_ENVIO_CLIENT_ID: clientId, MELHOR_ENVIO_CLIENT_SECRET: secret,
    MELHOR_ENVIO_REDIRECT_URI: redirectUri } = env;
  const originCep = env.MELHOR_ENVIO_ORIGIN_CEP || '86041346';
  const mode = env.MELHOR_ENVIO_ENV;
  const expectedBase = Object.hasOwn(hosts, mode) ? hosts[mode] : '';
  const base = (env.MELHOR_ENVIO_BASE_URL || expectedBase).replace(/\/$/, '');
  let callbackValid = false;
  try {
    const url = new URL(redirectUri);
    callbackValid = url.protocol === 'https:' && url.pathname === '/api/melhor-envio/callback'
      && !url.search && !url.hash && !url.username && !url.password;
  } catch { /* Awaiting configuration. */ }
  const configured = Boolean(env.MELHOR_ENVIO_ENABLED === 'true' && expectedBase
    && base === expectedBase && clientId && secret && callbackValid && cep(originCep) && persistent);
  const key = configured ? crypto.scryptSync(secret, `artize-melhor-envio-${mode}-v1`, 32) : null;
  const defaults = { enabled: true, originCep, productionExtraDays: 0, blockedCompanies: [], correios: true };
  const options = state => ({ ...defaults, ...state?.options });

  function seal(tokens) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens)), cipher.final()]);
    return [iv, cipher.getAuthTag(), ciphertext].map(part => part.toString('base64url')).join('.');
  }
  function open(value) {
    try {
      const [iv, tag, content] = value.split('.').map(part => Buffer.from(part, 'base64url'));
      const cipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      cipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([cipher.update(content), cipher.final()]).toString());
    } catch {
      throw oauthError();
    }
  }
  async function post(path, body, token) {
    const result = await fetcher(base + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6500),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json',
        'User-Agent': 'Artize (artizepersonalizados@gmail.com)', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body)
    });
    if (!result.ok) throw Object.assign(new Error('O Melhor Envio não respondeu à solicitação.'), { upstreamStatus: result.status });
    return result.json();
  }
  async function exchange(body) {
    const data = await post('/oauth/token', { client_id: clientId, client_secret: secret, ...body });
    if (typeof data.access_token !== 'string' || !data.access_token || typeof data.refresh_token !== 'string'
      || !data.refresh_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0) throw oauthError();
    return { access: data.access_token, refresh: data.refresh_token, expiresAt: Date.now() + data.expires_in * 1000 };
  }

  async function token(forceAccess) {
    const state = await read();
    if (!state?.tokens) throw oauthError();
    const current = open(state.tokens);
    if (current.expiresAt > Date.now() + 60000 && current.access !== forceAccess) return current.access;
    const owner = nonce();
    const lease = await mutate(data => {
      if (data.tokens !== state.tokens) return 'changed';
      if (data.refreshLease?.until > Date.now()) return 'busy';
      data.refreshLease = { owner, until: Date.now() + 15000 };
      return 'won';
    });
    if (lease === 'changed') {
      const latest = open((await read()).tokens);
      if (latest.expiresAt > Date.now() && latest.access !== forceAccess) return latest.access;
      throw oauthError();
    }
    if (lease !== 'won') throw Object.assign(new Error('A conexão com o Melhor Envio está sendo renovada. Tente de novo em instantes.'), { status: 503 });
    try {
      const next = await exchange({ grant_type: 'refresh_token', refresh_token: current.refresh });
      const encrypted = seal(next);
      const saved = await mutate(data => {
        if (data.refreshLease?.owner !== owner || data.tokens !== state.tokens) return false;
        data.tokens = encrypted;
        data.expiresAt = next.expiresAt;
        return true;
      });
      if (!saved) throw oauthError();
      return next.access;
    } catch (error) {
      if ([400, 401].includes(error.upstreamStatus)) {
        await mutate(data => {
          if (data.refreshLease?.owner === owner && data.tokens === state.tokens) {
            delete data.tokens;
            delete data.expiresAt;
          }
        });
        throw oauthError();
      }
      throw error;
    } finally {
      await mutate(data => {
        if (data.refreshLease?.owner === owner) delete data.refreshLease;
      });
    }
  }

  return {
    configured,
    mode: expectedBase ? mode : null,
    async status() {
      const state = await read();
      return { configured, mode: expectedBase ? mode : null, connected: Boolean(configured && state?.tokens), expiresAt: configured ? state?.expiresAt ?? null : null,
        options: options(state), companies: state?.companies ?? [] };
    },
    async saveSettings(input) {
      const { enabled, originCep, productionExtraDays, blockedCompanies, correios } = input;
      if (typeof enabled !== 'boolean' || typeof correios !== 'boolean' || typeof originCep !== 'string' || !cep(originCep)
        || !Number.isInteger(productionExtraDays) || productionExtraDays < 0 || productionExtraDays > 90
        || !Array.isArray(blockedCompanies) || blockedCompanies.length > 100
        || !blockedCompanies.every(id => /^\d{1,12}$/.test(id))) {
        throw Object.assign(new Error('Configuração do Melhor Envio inválida.'), { status: 400 });
      }
      await mutate(data => { data.options = { enabled, originCep, productionExtraDays, blockedCompanies: [...new Set(blockedCompanies)], correios }; });
    },
    async authorize(sessionToken) {
      if (!configured) throw oauthError();
      const state = nonce();
      const cookie = nonce();
      await mutate(data => {
        data.pending = { state: sha(state), cookie: sha(cookie), session: sha(sessionToken), expiresAt: Date.now() + 600000 };
      });
      const url = new URL('/oauth/authorize', base);
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri,
        response_type: 'code', scope: 'shipping-calculate', state });
      return { url: url.href, cookie };
    },
    async callback({ state, cookie, code, validSessions }) {
      if (!configured || typeof state !== 'string' || typeof cookie !== 'string' || typeof code !== 'string'
        || !code || code.length > 4096 || !/^[\w-]{43}$/.test(state) || !/^[\w-]{43}$/.test(cookie)) return false;
      const claimed = await mutate(data => {
        const pending = data.pending;
        if (!pending || pending.expiresAt < Date.now() || pending.state !== sha(state)
          || pending.cookie !== sha(cookie) || !validSessions.has(pending.session)) return false;
        delete data.pending;
        return true;
      });
      if (!claimed) return false;
      const tokens = await exchange({ grant_type: 'authorization_code', code, redirect_uri: redirectUri });
      const encrypted = seal(tokens);
      await mutate(data => {
        data.tokens = encrypted;
        data.expiresAt = tokens.expiresAt;
        delete data.refreshLease;
      });
      return true;
    },
    async quote(destination, parcel, declaredValueCents, { discover = false } = {}) {
      const config = options(await read());
      if (!configured || !config.enabled) throw Object.assign(new Error('Melhor Envio desativado ou sem configuração.'), { status: 503 });
      if (!cep(destination) || !Number.isSafeInteger(parcel.weightGrams) || parcel.weightGrams < 1
        || ![parcel.lengthCm, parcel.widthCm, parcel.heightCm].every(value => Number.isFinite(value) && value > 0)
        || !Number.isSafeInteger(declaredValueCents) || declaredValueCents < 1) {
        throw Object.assign(new Error('Confira o CEP, peso e medidas do volume.'), { status: 400 });
      }
      const body = {
        from: { postal_code: config.originCep }, to: { postal_code: destination },
        package: { length: parcel.lengthCm, width: parcel.widthCm, height: parcel.heightCm, weight: parcel.weightGrams / 1000 },
        options: { insurance_value: declaredValueCents / 100 }
      };
      const path = '/api/v2/me/shipment/calculate';
      const access = await token();
      let result;
      try { result = await post(path, body, access); }
      catch (error) {
        if (error.upstreamStatus !== 401) throw error;
        result = await post(path, body, await token(access));
      }
      if (!Array.isArray(result)) throw new Error('Resposta de cotação do Melhor Envio inválida.');
      const companies = new Map();
      const modes = new Map();
      for (const row of result) {
        const company = row?.company;
        if (!company || !/^\d{1,12}$/.test(company.id) || typeof company.name !== 'string') continue;
        const companyId = String(company.id);
        companies.set(companyId, { id: companyId, name: company.name.slice(0, 100) });
        const quotedPrice = row.custom_price ?? row.price;
        const quotedDays = row.custom_delivery_time ?? row.delivery_time;
        const price = /^\d{1,7}(?:\.\d{1,2})?$/.test(String(quotedPrice)) ? Number(quotedPrice) : NaN;
        const days = /^\d{1,3}$/.test(String(quotedDays)) ? Number(quotedDays) : NaN;
        const isCorreios = companyId === '1' || /correios/i.test(company.name);
        if (row.error || !/^\d{1,12}$/.test(row.id) || typeof row.name !== 'string'
          || !Number.isFinite(price) || price <= 0 || !Number.isSafeInteger(days) || days < 0 || days > 365
          || config.blockedCompanies.includes(companyId) || (!config.correios && isCorreios)) continue;
        const id = `me-${mode}-${row.id}`;
        let logo;
        try { const url = new URL(company.picture); if (url.protocol === 'https:' && !url.username && !url.password) logo = url.href; } catch {}
        modes.set(id, { id, label: `${company.name.slice(0, 100)} · ${row.name.slice(0, 100)}`,
          logo, days, price: Math.round(price * 100) / 100, regionLabel: '1 volume · prazo após postagem', parcels: [parcel] });
      }
      if (discover) await mutate(data => {
        const known = new Map((data.companies ?? []).map(company => [company.id, company]));
        for (const [id, company] of companies) known.set(id, company);
        data.companies = [...known.values()].slice(0, 100);
      });
      return { options: [...modes.values()].sort((a, b) => a.price - b.price), originCep: config.originCep,
        productionExtraDays: config.productionExtraDays };
    }
  };
}
