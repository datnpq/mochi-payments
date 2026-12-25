/* Generates index.html, en/index.html and landing-copy.md from content.mjs.
   Run: node web/src/build.mjs
   Optional: WAITLIST_ENDPOINT=https://… TURNSTILE_SITE_KEY=… (both default to empty). */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { vi, en, SRC, MAIL, CONSENT_VERSION } from './content.mjs';
import '../calc.js';
const { sale, usd, slices, DOME } = globalThis.MochiCalc;
const root = new URL('../', import.meta.url);
const SITE = 'https://mochipayments.com/';
const attr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const endpoint = process.env.WAITLIST_ENDPOINT ?? '';
const sitekey = process.env.TURNSTILE_SITE_KEY ?? '';
const s30 = sale(3000);
const costs = s30.fee + s30.fxNow + s30.fxLater;
const costPct = `${usd(s30.cost)} (${(s30.cost / s30.price * 100).toFixed(1)}%)`;
const mark = readFileSync(new URL('assets/mochi-mark.svg', root), 'utf8');
const inlineMark = (id) => mark.trim().replace(/id="(\w)"/g, `id="${id}$1"`).replace(/#([lm])([")])/g, `#${id}$1$2`)
  .replace(/ role="img"><title>.*?<\/title>/, ' aria-hidden="true" class="mark">');

const mochi = (id, parts, keys, inside, label) => {
  const d = slices(parts);
  return `<svg class="mochi" viewBox="195 215 625 550" role="img" aria-label="${attr(label)}">
      <defs><path id="${id}-dome" d="${DOME}"/>${d.map((p, i) => `<clipPath id="${id}-${keys[i]}"><path d="${p}"/></clipPath>`).join('')}</defs>
      ${keys.map((k) => `<g class="slice slice-${k}"><use href="#${id}-dome" clip-path="url(#${id}-${k})"/></g>`).join('\n      ')}
      <text class="m-amt" x="530" y="610" text-anchor="middle" data-out="now">${usd(s30.now)}</text>
      <text class="m-cap" x="530" y="655" text-anchor="middle">${inside}</text>
    </svg>`;
};

function page(t) {
  const isVi = t.lang === 'vi', up = isVi ? '' : '../', to = isVi ? 'en' : 'vi';
  const url = SITE + (isVi ? '' : 'en/'), otherHref = isVi ? 'en/index.html' : '../index.html';
  const f = t.form, p = t.price;
  const money = { fee: usd(costs), reserve: usd(s30.later), now: usd(s30.now) };
  const opts = (list) => list.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  const optTag = ` <span class="opt">(${f.opt})</span>`;
  const field = (name, label, control, { hint, optional } = {}) => `<div class="field" data-field="${name}">
        <label for="${name}">${label}${optional ? optTag : ''}</label>
        ${hint ? `<p class="hint" id="${name}-hint">${hint}</p>` : ''}${control}
        <p class="err" id="${name}-err" hidden></p>
      </div>`;
  const desc = (name, hint) => `aria-describedby="${hint ? name + '-hint ' : ''}${name}-err"`;
  const pick = `<option value="">${f.pick}</option>`;
  const row = (k, v, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${p.rows[k]}</th><td data-out="${k}">${v}</td></tr>`;
  const strings = { days: [-1, 0, 1, 2].map(t.deadline.days), summary: [1, 2].map(f.errors.summary),
    errors: Object.fromEntries(Object.entries(f.errors).filter(([, v]) => typeof v === 'string')),
    sending: f.sending, submit: f.submit, bad: p.bad, log: t.ai.log, version: CONSENT_VERSION, inside: t.hero.inside };
  const cols = t.cmp.head;

  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.meta.title}</title>
<meta name="description" content="${attr(t.meta.desc)}">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="vi" href="${SITE}">
<link rel="alternate" hreflang="en" href="${SITE}en/">
<link rel="alternate" hreflang="x-default" href="${SITE}en/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Mochi Payments">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="${isVi ? 'vi_VN' : 'en_US'}">
<meta property="og:title" content="${attr(t.meta.ogTitle)}">
<meta property="og:description" content="${attr(t.meta.ogDesc)}">
<meta property="og:image" content="${SITE}assets/og-${t.lang}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${attr(t.meta.ogAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#FF6B35">
<!-- Waitlist: URL of the deployed Worker, and the Turnstile site key if used. With no endpoint the form says it can't send. -->
<meta name="mochi-waitlist-endpoint" content="${attr(endpoint)}">
<meta name="mochi-turnstile-sitekey" content="${attr(sitekey)}">
<link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}styles.css">
</head>
<body>
<a class="skip" href="#main">${t.skip}</a>
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="#main" aria-label="Mochi Payments">${inlineMark('h')}<span>Mochi<span class="b2"> Payments</span></span></a>
    <nav aria-label="${t.langNav}"><a class="lang" href="${otherHref}" hreflang="${to}" lang="${to}">${t.other.label}</a></nav>
    <a class="btn btn-dark btn-s" href="#waitlist">${t.cta}</a>
  </div>
</header>

<main id="main" tabindex="-1">
<section class="hero">
  <div class="wrap hero-in">
    <div class="hero-copy">
      <h1>${t.hero.h.split(/(?<=,) /).map((x) => `<span>${x}</span>`).join(' ')}</h1>
      <p class="lede">${t.hero.sub}</p>
      <p class="hero-act"><a class="btn btn-dark" href="#waitlist">${t.cta}</a></p>
      <p class="status">${t.hero.status}</p>
    </div>
    <figure class="hero-fig">
      ${mochi('hero', [costs, s30.later, s30.now], ['fee', 'reserve', 'now'], t.hero.inside, t.meta.ogAlt)}
      <figcaption>
        <p class="fig-t">${t.hero.fig}</p>
        <dl class="legend">
          ${t.hero.legend.map(([l, k]) => `<div><dt><i class="sw sw-${k}"></i>${l}</dt><dd>${money[k]}</dd></div>`).join('\n          ')}
        </dl>
        <a href="#pricing">${t.hero.more}</a>
      </figcaption>
    </figure>
  </div>
</section>

<section class="sec" id="deadline">
  <div class="wrap">
    <p class="days" data-days>${t.deadline.static}</p>
    <h2>${t.deadline.h}</h2>
    <p class="measure">${t.deadline.p}</p>
    <div class="rail">
      <div class="rail-line" aria-hidden="true"><span class="rail-done" data-rail></span><span class="rail-today" data-today hidden>${t.deadline.today}</span></div>
      <ol>${t.deadline.marks.map(([d, l]) => `<li><b>${d}</b><span>${l}</span></li>`).join('')}</ol>
    </div>
  </div>
</section>

<section class="sec sec-tint" id="stripe">
  <div class="wrap gap">
    <div>
      <h2>${t.gap.h}</h2>
      <p class="measure">${t.gap.p}</p>
      <p class="measure">${t.gap.p2}</p>
    </div>
    <div class="out">
      <h3>${t.gap.outLabel}</h3>
      <ul>${t.gap.out.map((c) => `<li>${c}</li>`).join('')}</ul>
    </div>
  </div>
</section>

<section class="sec" id="how">
  <div class="wrap">
    <h2>${t.how.h}</h2>
    <ol class="steps">${t.how.steps.map(([h, b]) => `<li><h3>${h}</h3><p>${b}</p></li>`).join('')}</ol>
    <p class="aside">${t.how.note}</p>
  </div>
</section>

<section class="sec sec-line" id="moves">
  <div class="wrap">
    <h2>${t.moves.h}</h2>
    <p class="measure">${t.moves.p}</p>
    <div class="moves">${t.moves.groups.map(([g, items]) => `
      <section><h3>${g}</h3><dl>${items.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></section>`).join('')}
    </div>
  </div>
</section>

<section class="sec sec-tint" id="pricing">
  <div class="wrap">
    <h2>${p.h}</h2>
    <p class="measure">${p.p}</p>
    <div class="calc" data-calc>
      <div>
        <div class="calc-f" data-js hidden>
          <div class="field"><label for="c-price">${p.fPrice}</label><input id="c-price" type="number" inputmode="decimal" min="1" max="10000" step="0.01" value="30" aria-describedby="c-err"><p class="err" id="c-err" role="alert" hidden></p></div>
          <div class="field"><label for="c-tax">${p.fTax}</label><select id="c-tax">${opts(p.taxes)}</select></div>
          <div class="field"><label for="c-fx">${p.fFx}</label><select id="c-fx">${opts(p.fx)}</select></div>
        </div>
        <div class="calc-m">${mochi('calc', [0, costs, s30.later, s30.now], ['tax', 'fee', 'reserve', 'now'], t.hero.inside, t.meta.ogAlt)}</div>
      </div>
      <table class="receipt">
        <caption>${p.caption}</caption>
        <tbody>
          ${row('total', usd(s30.total))}
          ${row('tax', usd(s30.tax), 'k-tax')}
          ${row('fee', '−' + usd(s30.fee), 'k-fee')}
          ${row('reserve', '−' + usd(s30.reserve), 'k-reserve')}
          ${row('fx', usd(s30.fxNow), 'k-fee')}
          ${row('now', usd(s30.now), 'big k-now')}
          ${row('later', usd(s30.later))}
          ${row('received', usd(s30.received), 'sum')}
          ${row('cost', costPct)}
        </tbody>
      </table>
    </div>
    <ul class="notes">${p.notes.map((n) => `<li>${n}</li>`).join('')}</ul>
  </div>
</section>

<section class="sec" id="compare">
  <div class="wrap">
    <h2>${t.cmp.h}</h2>
    <p class="measure">${t.cmp.asof}</p>
    <table class="cmp" role="table">
      <thead role="rowgroup"><tr role="row"><td role="cell"></td>${cols.slice(1).map((c) => `<th scope="col" role="columnheader">${c}</th>`).join('')}</tr></thead>
      <tbody role="rowgroup">${t.cmp.rows.map((r) => `
        <tr role="row"><th scope="row" role="rowheader">${r[0]}${r[1] ? ` <span class="tag">${r[1]}</span>` : ''}</th>${r.slice(2).map((c, i) => `<td role="cell" data-l="${attr(cols[i + 1])}"${i === 1 || i === 2 ? ' class="num"' : ''}><span>${c}</span></td>`).join('')}</tr>`).join('')}
      </tbody>
    </table>
    <p class="aside">${t.cmp.note}</p>
  </div>
</section>

<section class="sec sec-line" id="kiba">
  <div class="wrap kiba">
    <img src="${up}assets/kiba-mark.svg" width="279" height="255" alt="">
    <div><h2>${t.kiba.h}</h2>${t.kiba.ps.map((x) => `<p class="measure">${x}</p>`).join('')}</div>
  </div>
</section>

<section class="sec sec-dark" id="credits">
  <div class="wrap credits">
    <div>
      <h2>${t.ai.h}</h2>
      <p class="measure">${t.ai.p}</p>
      <p class="measure">${t.ai.foot}</p>
      <noscript><p class="measure">${t.ai.nojs}</p></noscript>
    </div>
    <div class="wallet" data-wallet hidden>
      <h3>${t.ai.demo}</h3>
      <p class="bal"><span>${t.ai.balance}</span><b data-bal>1,000</b></p>
      <div class="meter" aria-hidden="true"><span data-meter></span></div>
      <label class="check"><input type="checkbox" data-auto checked><span>${t.ai.auto}</span></label>
      <p class="wallet-b"><button type="button" class="btn btn-coral" data-run>${t.ai.run}</button><button type="button" class="btn-text" data-reset>${t.ai.reset}</button></p>
      <ol class="log" data-log aria-live="polite" aria-relevant="additions"></ol>
    </div>
  </div>
</section>

<section class="sec" id="faq">
  <div class="wrap faq">
    <h2>${t.faq.h}</h2>
    <div>${t.faq.items.map(([q, ans], i) => `
      <details${i < 3 ? ' open' : ''}><summary>${q}</summary><p>${ans}</p></details>`).join('')}
    </div>
  </div>
</section>

<section class="join" id="waitlist">
  <div class="wrap join-in">
    <div class="join-copy"><h2>${f.h}</h2><p>${f.p}</p><p class="status">${t.hero.status}</p></div>
    <form class="card" data-form method="post" novalidate>
      <p class="req">${f.req}</p>
      ${field('email', f.email, `<input id="email" name="email" type="email" autocomplete="email" required maxlength="254" ${desc('email')}>`)}
      ${field('product_url', f.url, `<input id="product_url" name="product_url" type="text" inputmode="url" autocomplete="url" autocapitalize="none" spellcheck="false" required maxlength="500" ${desc('product_url', 1)}>`, { hint: f.urlHint })}
      ${field('country', f.country, `<select id="country" name="country" required ${desc('country', 1)}>${pick}${opts(f.countries)}</select>`, { hint: f.countryHint })}
      <div class="two">
      ${field('provider', f.provider, `<select id="provider" name="provider" required ${desc('provider')}>${pick}${opts(f.providers)}</select>`)}
      ${field('gmv_band', f.gmv, `<select id="gmv_band" name="gmv_band" required ${desc('gmv_band')}>${pick}${opts(f.bands)}</select>`)}
      </div>
      <div class="two">
      ${field('active_subscribers', f.subs, `<input id="active_subscribers" name="active_subscribers" type="text" inputmode="numeric" maxlength="9" ${desc('active_subscribers')}>`, { optional: 1 })}
      ${field('target_date', f.date, `<input id="target_date" name="target_date" type="date" max="2028-12-31" ${desc('target_date')}>`, { optional: 1 })}
      </div>
      <div class="hp" aria-hidden="true"><label for="contact_fax">Fax</label><input id="contact_fax" name="contact_fax" type="text" tabindex="-1" autocomplete="off"></div>
      <label class="check"><input type="checkbox" name="intent" value="1"><span>${f.intent}${optTag}</span></label>
      <div class="field" data-field="consent">
        <label class="check"><input type="checkbox" id="consent" name="consent" value="1" required aria-describedby="consent-err"><span>${f.consent}</span></label>
        <p class="err" id="consent-err" hidden></p>
      </div>
      <details class="priv"><summary>${f.privacy}</summary><p>${f.privacyText}</p></details>
      <div data-turnstile></div>
      <div class="form-msg" data-msg role="alert" hidden></div>
      <button class="btn btn-dark btn-w" type="submit" disabled>${f.submit}</button>
      <noscript><p class="form-msg">${f.nojs}</p></noscript>
    </form>
    <div class="card done" data-done tabindex="-1" hidden>
      <h3>${f.done.h}</h3>
      <p>${f.done.p} <b data-done-email></b>.</p>
      <p>${f.done.next}</p>
      <ol>${f.done.list.map((x) => `<li>${x}</li>`).join('')}</ol>
    </div>
  </div>
</section>
</main>

<footer class="foot">
  <div class="wrap">
    <p class="foot-b">${inlineMark('f')}<span>${t.foot.copy}</span> <a href="mailto:${MAIL}">${MAIL}</a> <a href="${otherHref}" hreflang="${to}" lang="${to}">${t.other.label}</a></p>
    <p>${t.foot.legal}</p>
    <p>${t.foot.marks} ${t.foot.kiba}</p>
  </div>
</footer>
<script type="application/json" id="strings">${JSON.stringify(strings).replace(/</g, '\\u003c')}</script>
<script src="${up}calc.js" defer></script>
<script src="${up}app.js" defer></script>
</body>
</html>
`;
}

/* ---------- landing-copy.md ---------- */
const md = (h) => h.replace(/<a href="mailto:[^"]*">(.*?)<\/a>/g, '$1').replace(/<a href="(.*?)">(.*?)<\/a>/g, '[$2]($1)');
function copy(t, title) {
  const o = [], h = (s) => o.push(`### ${s}`), x = (s) => o.push(md(s)), list = (l) => o.push(l.map((i) => `- ${md(i)}`).join('\n'));
  const num = (l) => o.push(l.map((i, n) => `${n + 1}. ${md(i)}`).join('\n'));
  const f = t.form, p = t.price, r = p.rows, s = s30;
  const L = (a, b) => (t.lang === 'vi' ? a : b);
  const m = { fee: usd(costs), reserve: usd(s.later), now: usd(s.now) };
  const names = (l) => l.map((i) => i[1]).join('; ');
  o.push(`## ${title}`);
  h('Meta'); list([`Title: ${t.meta.title}`, `Description: ${t.meta.desc}`, `OG title: ${t.meta.ogTitle}`, `OG description: ${t.meta.ogDesc}`, `OG image alt: ${t.meta.ogAlt}`]);
  h('Hero'); x(`**H1:** ${t.hero.h}`); x(`**Sub:** ${t.hero.sub}`); x(`**CTA:** ${t.cta}`); x(`**Status:** ${t.hero.status}`);
  x(`**Figure:** ${t.hero.fig}`); list(t.hero.legend.map(([l, k]) => `${l}: ${m[k]}`)); x(`Link: ${t.hero.more}`);
  h(t.deadline.h);
  list([`${L('Đếm ngược', 'Countdown')}: ${t.deadline.days(97)}`, `${L('Không có JavaScript', 'Without JavaScript')}: ${t.deadline.static}`, `${L('Ngày cuối', 'Last day')}: ${t.deadline.days(0)}`, `${L('Sau đó', 'Afterwards')}: ${t.deadline.days(-1)}`]);
  x(t.deadline.p); list(t.deadline.marks.map(([a, b]) => `${a}: ${b}`));
  h(t.gap.h); x(t.gap.p); x(`**${t.gap.outLabel}:** ${t.gap.out.join(', ')}`); x(t.gap.p2);
  h(t.how.h); num(t.how.steps.map(([a, b]) => `**${a}.** ${b}`)); x(t.how.note);
  h(t.moves.h); x(t.moves.p); t.moves.groups.forEach(([g, l]) => { x(`**${g}**`); list(l.map(([a, b]) => `${a}: ${b}`)); });
  h(p.h); x(p.p);
  o.push([`| ${p.caption} | $30 |`, '|---|---:|', ...[[r.total, usd(s.total)], [r.tax, usd(s.tax)], [r.fee, '−' + usd(s.fee)], [r.reserve, '−' + usd(s.reserve)], [r.fx, usd(s.fxNow)], [`**${r.now}**`, `**${usd(s.now)}**`], [r.later, usd(s.later)], [r.received, usd(s.received)], [r.cost, costPct]].map(([a, b]) => `| ${a} | ${b} |`)].join('\n'));
  x(L('Cách tính, bằng cent: 3000 × 4.5% = 135, cộng 40 thành 175. Giữ lại 3000 × 5% = 150. Còn 3000 − 175 − 150 = 2675. Trả bằng USD nên không trừ gì thêm. Ở kỳ trả sau 60 ngày, trả nốt 150, tổng cộng 2825, trước phí ngân hàng.',
    'Working, in cents: 3000 × 4.5% = 135, plus 40 makes 175. Hold 3000 × 5% = 150. That leaves 3000 − 175 − 150 = 2675. Payout is in USD, so nothing else comes off. The held 150 follows at the next payout after 60 days, 2825 in total, before bank fees.'));
  list(p.notes);
  x(`**${L('Máy tính', 'Calculator')}**`); list([p.fPrice, `${p.fTax}: ${names(p.taxes)}`, `${p.fFx}: ${names(p.fx)}`, `${L('Lỗi', 'Error')}: ${p.bad}`]);
  h(t.cmp.h); x(t.cmp.asof);
  o.push([`| ${t.cmp.head.join(' | ')} |`, '|---|---|---:|---:|---|---|', ...t.cmp.rows.map((q) => `| ${q[0]}${q[1] ? ` (${q[1]})` : ''} | ${q.slice(2).map(md).join(' | ')} |`)].join('\n')); x(t.cmp.note);
  h(t.kiba.h); t.kiba.ps.forEach(x);
  h(t.ai.h); x(t.ai.p); x(t.ai.foot); x(`**${t.ai.demo}**`); list([t.ai.balance, t.ai.auto, t.ai.run, t.ai.reset, ...Object.values(t.ai.log), t.ai.nojs]);
  h(t.faq.h); t.faq.items.forEach(([q, ans]) => { x(`**${q}**`); x(ans); });
  h(`Form: ${f.h}`); x(f.p); x(f.req);
  const er = f.errors;
  o.push([`| ${L('Ô', 'Field')} | ${L('Tên gửi đi', 'Sent as')} | ${L('Lựa chọn', 'Options')} | ${L('Lỗi', 'Error')} |`, '|---|---|---|---|',
    ...[[f.email, 'email', '', er.email], [f.url, 'product_url', f.urlHint, er.product_url], [f.country, 'country', `${f.countryHint} ${names(f.countries)}`, er.country], [f.provider, 'provider', names(f.providers), er.provider], [f.gmv, 'gmv_band', names(f.bands), er.gmv_band], [`${f.subs} (${f.opt})`, 'active_subscribers', '', er.active_subscribers], [`${f.date} (${f.opt})`, 'target_date', '', er.target_date], [`${f.intent} (${f.opt})`, 'intent', '', ''], [f.consent, 'consent', '', er.consent]].map((c) => `| ${c.join(' | ')} |`)].join('\n'));
  x(`**${f.privacy}.** ${f.privacyText}`); x(`**${L('Nút', 'Button')}:** ${f.submit} / ${f.sending}`);
  x(`**${L('Lỗi khi gửi', 'Sending errors')}**`); list([er.summary(1), er.summary(2), er.config, er.network, er.rate, er.captcha, er.server, f.nojs]);
  h(L('Màn hình xác nhận', 'Confirmation')); x(`**${f.done.h}**`); x(`${f.done.p} {email}.`); x(f.done.next); num(f.done.list);
  h(L('Email cảm ơn', 'Thank-you email')); x(`**${L('Tiêu đề', 'Subject')}:** ${t.email.subject}`); x(`**${L('Dòng xem trước', 'Preview')}:** ${t.email.preview}`); o.push('```text\n' + t.email.body + '\n```');
  h('Footer'); x(t.foot.legal); x(`${t.foot.marks} ${t.foot.kiba}`); x(t.foot.copy);
  return o.join('\n\n');
}

mkdirSync(new URL('en/', root), { recursive: true });
writeFileSync(new URL('index.html', root), page(vi));
writeFileSync(new URL('en/index.html', root), page(en));
writeFileSync(new URL('landing-copy.md', root), `# mochipayments.com waitlist copy

This file and both pages are generated from \`web/src/content.mjs\`. Edit that file, then run \`node web/src/build.mjs\`.

Competitor prices and country lists were checked on the linked pages on 2026-12-24. Recheck them before launch. The thank-you email is copy only: nothing sends it yet, and its \`{{…}}\` fields are filled by whichever email tool is chosen.

${copy(vi, 'Tiếng Việt')}

${copy(en, 'English')}

## Sources

${Object.values(SRC).map((u) => `- ${u}`).join('\n')}
`);
console.log('built, endpoint:', endpoint || 'not configured');
