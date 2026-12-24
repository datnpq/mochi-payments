/* Waitlist endpoint: POST JSON, validate, store in D1 with a consent record.
   Answers 201 {ok:true,id} only after the write has committed. */
const COUNTRIES = ['VN', 'ID', 'IN', 'PH', 'TH', 'MY', 'SG', 'TW', 'HK', 'KR', 'JP', 'OTHER'];
const PROVIDERS = ['lemon_squeezy', 'dodo', 'creem', 'paddle', 'polar', 'gumroad', 'stripe', 'paypal', 'other', 'none'];
const BANDS = ['0', '1-999', '1000-4999', '5000-9999', '10000-49999', '50000+'];

/* The exact words people agree to. Add a new version when the wording changes; never edit an old one. */
const CONSENT = {
  '2026-12-24': {
    vi: 'Tôi đồng ý để Mochi Payments Inc. lưu thông tin trong form này và email cho tôi về việc ra mắt và chuyển đổi. Tôi có thể rút lại bất cứ lúc nào.',
    en: 'I agree that Mochi Payments Inc. may store the details in this form and email me about the launch and moving over. I can withdraw at any time.',
  },
};
const MAX_BODY = 8192;

function parseUrl(raw) {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (!v || v.length > 500 || /[\s<>"]/.test(v)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^/]+:\d/.test(v);
  try {
    const u = new URL(hasScheme ? v : 'https://' + v);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
    if (!/^[^.]+(\.[^.]+)+$/.test(u.hostname) || /^[\d.]+$/.test(u.hostname)) return null;
    return u.href;
  } catch { return null; }
}

function parseDate(raw, now) {
  if (typeof raw !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(raw)) return null;
  const d = new Date(raw + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== raw) return null;
  /* Two days of slack, because "today" differs between time zones. */
  if (d.getTime() < now.getTime() - 2 * 864e5 || raw > '2028-12-31') return null;
  return raw;
}

/* Returns the cleaned values and the names of every invalid field. */
function validate(input, now = new Date()) {
  const i = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fields = [], bad = (n) => { fields.push(n); return null; };
  const oneOf = (n, list) => (list.includes(i[n]) ? i[n] : bad(n));

  const email = typeof i.email === 'string' ? i.email.trim().toLowerCase() : '';
  const v = {
    email: email.length <= 254 && /^[^\s@<>",;]{1,64}@[^\s@<>",;.]+(\.[^\s@<>",;.]+)+$/.test(email) ? email : bad('email'),
    product_url: parseUrl(i.product_url) ?? bad('product_url'),
    country: oneOf('country', COUNTRIES),
    provider: oneOf('provider', PROVIDERS),
    gmv_band: oneOf('gmv_band', BANDS),
    active_subscribers: null, target_date: null,
    intent: i.intent === true,
    lang: i.lang === 'vi' ? 'vi' : 'en',
    consent_version: null, consent_text: null,
  };
  if (i.active_subscribers != null) {
    const n = i.active_subscribers;
    v.active_subscribers = Number.isInteger(n) && n >= 0 && n <= 1e6 ? n : bad('active_subscribers');
  }
  if (i.target_date != null && i.target_date !== '') v.target_date = parseDate(i.target_date, now) ?? bad('target_date');
  if (i.consent === true && typeof i.consent_version === 'string' && Object.hasOwn(CONSENT, i.consent_version)) {
    v.consent_version = i.consent_version;
    v.consent_text = CONSENT[i.consent_version][v.lang];
  } else bad('consent');
  return { value: v, fields };
}

/* Returns null when the body is over the limit, without buffering the rest. */
async function readBody(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) return null;
  if (!request.body) return '';
  const reader = request.body.getReader(), dec = new TextDecoder();
  let size = 0, text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + dec.decode();
    size += value.byteLength;
    if (size > MAX_BODY) { await reader.cancel(); return null; }
    text += dec.decode(value, { stream: true });
  }
}

/* Off until TURNSTILE_SECRET is set. Once set, anything short of a clean pass is refused. */
async function botCheck(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const hosts = (env.TURNSTILE_HOSTNAMES ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, ...(ip ? { remoteip: ip } : {}) }),
    });
    const d = await r.json();
    return r.ok && d.success === true && d.action === 'waitlist' && hosts.includes(d.hostname);
  } catch { return false; }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin');
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
    const ok = origin !== null && allowed.includes(origin);
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Origin',
      ...(ok ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } : {}) };
    const reply = (status, body, extra) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...headers, ...extra } });

    if (new URL(request.url).pathname !== '/api/waitlist') return reply(404, { ok: false, error: 'not_found' });
    if (request.method === 'OPTIONS') return reply(ok ? 204 : 403, null);
    if (request.method !== 'POST') return reply(405, { ok: false, error: 'method' }, { allow: 'POST, OPTIONS' });
    if (!ok) return reply(403, { ok: false, error: 'origin' });
    if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return reply(415, { ok: false, error: 'content_type' });

    const ip = request.headers.get('cf-connecting-ip');
    try {
      if (env.RATE_LIMITER) {
        const { success } = await env.RATE_LIMITER.limit({ key: ip ?? 'unknown' });
        if (!success) return reply(429, { ok: false, error: 'rate' }, { 'retry-after': '60' });
      }
      const text = await readBody(request);
      if (text === null) return reply(413, { ok: false, error: 'too_large' });
      let input;
      try { input = JSON.parse(text); } catch { return reply(400, { ok: false, error: 'json' }); }

      /* Honeypot. Refused openly: a person whose browser filled it in must not be told they're signed up. */
      if (input?.contact_fax) return reply(403, { ok: false, error: 'bot_check' });
      const { value: v, fields } = validate(input);
      if (fields.length) return reply(422, { ok: false, error: 'fields', fields });
      if (!(await botCheck(env, input.turnstile_token, ip))) return reply(403, { ok: false, error: 'bot_check' });

      const id = crypto.randomUUID(), at = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO waitlist_submissions
          (id, created_at, email, product_url, country, provider, gmv_band, active_subscribers, target_date, intent, lang)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(id, at, v.email, v.product_url, v.country, v.provider, v.gmv_band, v.active_subscribers, v.target_date, v.intent ? 1 : 0, v.lang),
        env.DB.prepare(`INSERT INTO waitlist_consents (submission_id, granted_at, consent_version, consent_text, lang, source)
          VALUES (?, ?, ?, ?, ?, ?)`).bind(id, at, v.consent_version, v.consent_text, v.lang, origin),
      ]);
      return reply(201, { ok: true, id });
    } catch (e) {
      console.error('waitlist failed', e?.name, e?.message);
      return reply(500, { ok: false, error: 'server' });
    }
  },
};
