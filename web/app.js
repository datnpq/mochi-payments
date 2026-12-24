(function () {
  'use strict';
  const C = globalThis.MochiCalc;
  const S = JSON.parse(document.getElementById('strings').textContent);
  const $ = (q, r = document) => r.querySelector(q);
  const meta = (n) => ($(`meta[name="${n}"]`)?.content || '').trim();

  /* Language links keep the reader's place. */
  const keepHash = () => document.querySelectorAll('a[hreflang]').forEach((l) => { l.hash = location.hash; });
  addEventListener('hashchange', keepHash);
  keepHash();

  /* ---- Days to 2027-03-31, in the reader's own calendar ---- */
  const SPAN = 135; /* 2026-11-16 to 2027-03-31 */
  let timer;
  function deadline() {
    const now = new Date(), n = C.daysLeft(now);
    $('[data-days]').textContent = n > 1 ? S.days[3].replace('2', n) : S.days[Math.max(-1, n) + 1];
    const pct = Math.min(100, Math.max(0, (SPAN - n) / SPAN * 100));
    $('[data-rail]').style.width = pct + '%';
    const today = $('[data-today]');
    today.hidden = n < 0 || n > SPAN;
    today.style.left = Math.min(92, Math.max(8, pct)) + '%';
    clearTimeout(timer);
    timer = setTimeout(deadline, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1) - now);
  }
  deadline();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) deadline(); });

  /* ---- Price calculator ---- */
  const calc = $('[data-calc]');
  $('[data-js]', calc).hidden = false;
  const price = $('#c-price'), tax = $('#c-tax'), fx = $('#c-fx'), cErr = $('#c-err');
  function recalc() {
    const cents = Math.round(Number(price.value) * 100);
    const ok = price.value !== '' && cents >= 100 && cents <= 1000000;
    cErr.hidden = ok;
    cErr.textContent = ok ? '' : S.bad;
    price.setAttribute('aria-invalid', String(!ok));
    if (!ok) return;
    const s = C.sale(cents, Number(tax.value), Number(fx.value));
    const out = { total: C.usd(s.total), tax: (s.tax ? '−' : '') + C.usd(s.tax), fee: '−' + C.usd(s.fee), reserve: '−' + C.usd(s.reserve),
      fx: (s.fxNow ? '−' : '') + C.usd(s.fxNow), now: C.usd(s.now), later: C.usd(s.later), received: C.usd(s.received),
      cost: `${C.usd(s.cost)} (${(s.cost / s.price * 100).toFixed(1)}%)` };
    for (const k in out) calc.querySelectorAll(`[data-out="${k}"]`).forEach((e) => { e.textContent = out[k]; });
    const d = C.slices([s.tax, s.fee + s.fxNow + s.fxLater, s.later, s.now]);
    ['tax', 'fee', 'reserve', 'now'].forEach((k, i) => $(`#calc-${k} path`).setAttribute('d', d[i]));
    $('.slice-tax', calc).style.display = s.tax ? '' : 'none';
    $('.m-amt', calc).style.fontSize = out.now.length > 6 ? '84px' : '';
    $('.mochi', calc).setAttribute('aria-label', `${out.now} ${S.inside}`);
  }
  [price, tax, fx].forEach((e) => e.addEventListener('input', recalc));
  recalc();

  /* ---- AI credit wallet demo ---- */
  const log = $('[data-log]'), num = (n) => n.toLocaleString('en-US');
  let bal;
  function line(text) {
    const li = document.createElement('li'), b = document.createElement('b');
    b.textContent = num(bal);
    li.append(text, b);
    log.prepend(li);
    while (log.children.length > 4) log.lastChild.remove();
  }
  function paint() {
    $('[data-bal]').textContent = num(bal);
    $('[data-meter]').style.transform = `scaleX(${Math.min(1, bal / 1200)})`;
  }
  function use() { bal -= 120; line(S.log.use); }
  function reset() { bal = 1000; log.textContent = ''; line(S.log.start); use(); use(); paint(); }
  $('[data-run]').addEventListener('click', () => {
    if (bal < 120) line(S.log.no);
    else use();
    if (bal < 200 && $('[data-auto]').checked) { bal += 1000; line(S.log.top); }
    paint();
  });
  $('[data-reset]').addEventListener('click', reset);
  $('[data-wallet]').hidden = false;
  reset();

  /* ---- Waitlist form ---- */
  const form = $('[data-form]'), msg = $('[data-msg]'), btn = $('button[type=submit]', form);
  const endpoint = meta('mochi-waitlist-endpoint'), sitekey = meta('mochi-turnstile-sitekey');
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  btn.disabled = false;
  form.elements.target_date.min = today();

  const val = (n) => form.elements[n].value.trim();
  const subsText = () => val('active_subscribers').replace(/[.,\s]/g, '');
  function urlOk(v) {
    if (!v || /[\s<>"]/.test(v)) return false;
    try {
      const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) && !/^[^/]+:\d/.test(v) ? v : 'https://' + v);
      return /^https?:$/.test(u.protocol) && !u.username && /^[^.]+(\.[^.]+)+$/.test(u.hostname);
    } catch { return false; }
  }
  const checks = {
    email: () => /^[^\s@<>",;]{1,64}@[^\s@<>",;.]+(\.[^\s@<>",;.]+)+$/.test(val('email')),
    product_url: () => urlOk(val('product_url')),
    country: () => !!val('country'),
    provider: () => !!val('provider'),
    gmv_band: () => !!val('gmv_band'),
    active_subscribers: () => /^\d*$/.test(subsText()) && Number(subsText()) <= 1e6,
    target_date: () => { const e = form.elements.target_date; return !e.validity.badInput && (!e.value || (e.value >= today() && e.value <= '2028-12-31')); },
    consent: () => form.elements.consent.checked,
  };
  function mark(name, ok) {
    const e = $(`#${name}-err`);
    form.elements[name].setAttribute('aria-invalid', String(!ok));
    e.textContent = ok ? '' : S.errors[name];
    e.hidden = ok;
    return ok;
  }
  for (const n in checks) {
    form.elements[n].addEventListener('change', () => { if (form.elements[n].hasAttribute('aria-invalid')) mark(n, checks[n]()); });
  }
  /* S.errors holds our own copy only; nothing from the visitor or the server is put in as HTML. */
  function say(html) { msg.innerHTML = html; msg.hidden = false; }
  function failFields(names) {
    names.forEach((n) => mark(n, false));
    say(names.length === 1 ? S.summary[0] : S.summary[1].replace('2', names.length));
    form.elements[names[0]].focus();
  }

  let widget = null;
  if (sitekey) {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => { widget = window.turnstile.render('[data-turnstile]', { sitekey, action: 'waitlist', language: document.documentElement.lang }); };
    document.head.append(s);
  }

  let busy = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    msg.hidden = true;
    const bad = Object.keys(checks).filter((n) => !mark(n, checks[n]()));
    if (bad.length) return failFields(bad);
    if (!endpoint) return say(S.errors.config);
    const token = widget !== null ? window.turnstile.getResponse(widget) : '';
    if (sitekey && !token) return say(S.errors.captcha);

    const body = {
      email: val('email'), product_url: val('product_url'), country: val('country'), provider: val('provider'), gmv_band: val('gmv_band'),
      active_subscribers: subsText() === '' ? null : Number(subsText()), target_date: val('target_date') || null,
      intent: form.elements.intent.checked, consent: true, consent_version: S.version,
      lang: document.documentElement.lang, contact_fax: form.elements.contact_fax.value, turnstile_token: token || null,
    };
    busy = true; btn.disabled = true; btn.textContent = S.sending; form.setAttribute('aria-busy', 'true');
    const idle = () => { busy = false; btn.disabled = false; btn.textContent = S.submit; form.removeAttribute('aria-busy'); };
    const stop = new AbortController(), limit = setTimeout(() => stop.abort(), 15000);
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: stop.signal, credentials: 'omit' });
      const data = await res.json().catch(() => null);
      idle();
      /* Only an explicit confirmation from the Worker counts as saved. */
      if (res.status === 201 && data?.ok === true && data.id) {
        $('[data-done-email]').textContent = body.email;
        const done = $('[data-done]');
        form.reset(); form.hidden = true; done.hidden = false; done.focus();
        return;
      }
      const fields = res.status === 422 && Array.isArray(data?.fields) ? data.fields.filter((n) => Object.hasOwn(checks, n)) : [];
      if (fields.length) failFields(fields);
      else say(res.status === 429 ? S.errors.rate : data?.error === 'bot_check' ? S.errors.captcha : S.errors.server);
    } catch {
      idle();
      say(S.errors.network);
    } finally {
      clearTimeout(limit);
      if (widget !== null) window.turnstile.reset(widget);
    }
  });
})();
