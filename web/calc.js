/* Money and drawing maths shared by the page, the build script and the tests.
   Money is integer US cents, rates are basis points, rounding is half-up. */
(function (g) {
  'use strict';
  const RATES = Object.freeze({
    feeBps: 450, feeFixed: 40, reserveBps: 500, reserveDays: 60,
    chargeback: 1500,
  });

  const share = (cents, bps) => Math.floor((cents * bps + 5000) / 10000);

  /* price: what you charge before tax. taxBps: the buyer's VAT/GST/sales tax.
     fxBps: Mochi's conversion spread. 0 for USD payouts, which is how Vietnam is paid. */
  function sale(price, taxBps = 0, fxBps = 0) {
    if (!Number.isSafeInteger(price) || price < 0) throw new RangeError('price must be whole cents');
    const tax = share(price, taxBps);
    const total = price + tax;
    const fee = share(total, RATES.feeBps) + RATES.feeFixed;
    const reserve = share(price, RATES.reserveBps);
    const converted = Math.max(0, total - tax - fee - reserve);
    const fxNow = share(converted, fxBps);
    const fxLater = share(reserve, fxBps);
    const now = converted - fxNow;
    const later = reserve - fxLater;
    return { price, tax, total, fee, reserve, converted, fxNow, fxLater, now, later,
      received: now + later, cost: price - now - later };
  }

  const usd = (cents) => '$' + (cents / 100).toLocaleString('en-US',
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* Share of the mochi's area above the S-cut when the cut is moved by dy, measured
     from the outline in steps of 10 units, so each slice's area matches its money. */
  const AREA = [0.01993, 0.02876, 0.03868, 0.04958, 0.06144, 0.07421, 0.08785, 0.10236, 0.11771, 0.13388,
    0.15086, 0.16864, 0.18719, 0.20652, 0.22659, 0.24739, 0.26888, 0.29106, 0.31387, 0.33726, 0.36117,
    0.38553, 0.41026, 0.43527, 0.46053, 0.48599, 0.51163, 0.53739, 0.56325, 0.58915, 0.61503, 0.64082,
    0.66648, 0.69191, 0.71703, 0.74167, 0.76565, 0.78869, 0.8105, 0.83096, 0.85013, 0.8681, 0.88496, 0.90076];
  const DOME = 'M513.1 270.7C353.9 270.7 262 412 244 480C236.5 508 233.1 530 233.1 559.2C233.1 708.8 353.9 751.7 511 751.7C668.5 751.7 790.3 708.4 790.3 559.1C790.3 530 783 500 772.6 466.9C745 374 641.9 270.7 513.1 270.7Z';

  function offsetFor(fraction) {
    if (fraction <= AREA[0]) return -240 - 60 * (1 - fraction / AREA[0]);
    for (let i = 1; i < AREA.length; i++) {
      if (fraction <= AREA[i]) return -250 + 10 * (i + (fraction - AREA[i - 1]) / (AREA[i] - AREA[i - 1]));
    }
    return 190;
  }

  /* The logo's groove, as a clip path covering everything between two cuts. */
  function band(from, to) {
    const y = (v, d) => Math.round((v + d) * 10) / 10;
    const right = (d) => `C190 ${y(500, d)} 250 ${y(580.1, d)} 345.6 ${y(580.1, d)}C414 ${y(580.1, d)} 477.5 ${y(535, d)} 507 ${y(515.2, d)}C549 ${y(486.5, d)} 609.5 ${y(443.2, d)} 677.6 ${y(443.2, d)}C735 ${y(443.2, d)} 775 ${y(470, d)} 850 ${y(560, d)}`;
    const left = (d) => `C775 ${y(470, d)} 735 ${y(443.2, d)} 677.6 ${y(443.2, d)}C609.5 ${y(443.2, d)} 549 ${y(486.5, d)} 507 ${y(515.2, d)}C477.5 ${y(535, d)} 414 ${y(580.1, d)} 345.6 ${y(580.1, d)}C250 ${y(580.1, d)} 190 ${y(500, d)} 150 ${y(420, d)}`;
    const top = from === null ? 'M150 0H850' : `M150 ${y(420, from)}` + right(from);
    const bottom = to === null ? 'V900H150Z' : `V${y(560, to)}` + left(to) + 'Z';
    return top + bottom;
  }

  /* parts: money amounts from the top slice down; the last one is the big piece. */
  function slices(parts) {
    const sum = parts.reduce((a, b) => a + b, 0) || 1;
    let acc = 0, prev = null;
    return parts.map((p, i) => {
      acc += p;
      const cut = i === parts.length - 1 ? null : offsetFor(acc / sum);
      const d = band(prev, cut);
      prev = cut;
      return d;
    });
  }

  /* Whole calendar days from one local date to 2027-03-31. */
  function daysLeft(now) {
    return Math.round((Date.UTC(2027, 2, 31) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
  }

  g.MochiCalc = { RATES, share, sale, usd, slices, daysLeft, DOME };
})(globalThis);
