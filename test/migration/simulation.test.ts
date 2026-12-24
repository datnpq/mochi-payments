/**
 * Runs whole migrations against a Lemon Squeezy that renews, lags, drops calls and loses webhooks, then
 * checks the one property that matters: no buyer pays twice for the same time, and nobody pays after leaving.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ACCESS_BUFFER_MS, addInterval, CutoverBusyError } from '../../src/migration/cutover.ts';
import { D, Kit } from './cutover-kit.ts';
import { addSubscriber, baseStore, FakeLs, useDatabase } from './helpers.ts';

const db = useDatabase();
const ls = new FakeLs();
before(() => ls.start());
after(() => ls.stop());

function rng(seed: number): () => number {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}
const HOUR = 3_600_000;
const LS_STOPS = Date.parse('2027-03-31T12:00:00Z');
const N = 15;

for (const seed of [1, 2, 3, 4, 5, 6]) {
  test(`simulated migration, seed ${seed}`, async () => {
    const rand = rng(seed);
    const kit = new Kit(db.pool, ls);
    baseStore(ls);
    const paid = new Map<number, [number, number][]>(); // time bought from LS
    const left = new Map<number, number>();
    const lateRenewal = new Map<number, number>();
    const ids = Array.from({ length: N }, (_, i) => i + 1);
    for (const id of ids) {
      const renews = new Date(D('2027-01-22').getTime() + Math.floor(rand() * 60 * 24) * HOUR);
      addSubscriber(ls, id, { renews_at: renews.toISOString(), billing_anchor: null });
      paid.set(id, [[addInterval(renews, 'month', -1, null).getTime(), renews.getTime()]]);
    }
    ls.onCancel = (id) => { if (rand() < 0.3) lateRenewal.set(Number(id), kit.now.getTime() + Math.floor(rand() * 40 * 24) * HOUR); };
    kit.now = D('2027-01-20');
    await kit.ready(...ids);

    const renew = (id: number, from: string, key: 'renews_at' | 'ends_at'): void => {
      const start = new Date(from);
      const end = addInterval(start, 'month', 1, null);
      ls.sub(id)[key] = end.toISOString();
      paid.get(id)!.push([start.getTime(), end.getTime()]);
    };
    for (let t = kit.now.getTime(); t < Date.parse('2027-05-10T00:00:00Z'); t += 8 * HOUR) {
      kit.now = new Date(t);
      for (const id of ids) {
        const s = ls.sub(id);
        if (t < LS_STOPS) {
          let event: string | null = null;
          if (s.status === 'active' && Date.parse(s.renews_at as string) <= t) { renew(id, s.renews_at as string, 'renews_at'); event = 'subscription_payment_success'; }
          else if (s.status === 'active' && rand() < 0.0015) { Object.assign(s, { status: 'cancelled', cancelled: true, ends_at: s.renews_at }); left.set(id, t); event = 'subscription_cancelled'; }
          else if ((lateRenewal.get(id) ?? Infinity) <= t && s.status === 'cancelled') { lateRenewal.delete(id); renew(id, s.ends_at as string, 'ends_at'); event = 'subscription_payment_success'; }
          if (event && rand() < 0.6) await kit.webhook(event, id);
        }
      }
      ls.down = t >= LS_STOPS + 24 * HOUR || rand() < 0.1;
      if (rand() < 0.1) kit.payments.script.push('lost');
      await kit.process();
      await Promise.all(['a', 'b'].map((w) => kit.engine(w).tick().catch((e: unknown) => { if (!(e instanceof CutoverBusyError)) throw e; })));
      // Nobody is locked out in Mochi from the start of the move to the second charge, which belongs to the recurring billing engine.
      for (const id of ids) {
        const c = await kit.cut(id);
        if (c.state === 'completed' && c.next_charge_at && c.next_charge_at <= kit.now) continue;
        if (['cancelling_source', 'armed', 'charging', 'completed'].includes(c.state)) assert.ok(c.access_until.getTime() > t, `subscriber ${id} locked out in ${c.state} at ${kit.now.toISOString()}`);
      }
    }

    const charges = (await db.pool.query<{ sid: string; period_start: Date; status: string }>(
      `SELECT c.source_subscription_id AS sid, h.period_start, h.status FROM cutover_charges h JOIN subscription_cutovers c ON c.id = h.cutover_id WHERE c.job_id = $1`, [kit.jobId])).rows;
    assert.equal(kit.payments.captured.size, charges.length, 'every capture is on record');
    assert.equal(kit.payments.refunded.size, charges.filter((c) => c.status === 'refunded').length);
    for (const id of ids) {
      const spans = [...paid.get(id)!];
      for (const c of charges.filter((x) => Number(x.sid) === id && x.status === 'succeeded')) spans.push([c.period_start.getTime(), addInterval(c.period_start, 'month', 1, null).getTime()]);
      spans.sort((a, b) => a[0] - b[0]);
      spans.forEach((s, i) => { if (i > 0) assert.ok(s[0] >= spans[i - 1]![1], `subscriber ${id} paid twice for ${new Date(s[0]).toISOString()}`); });
      const { state } = await kit.cut(id);
      if (left.has(id)) assert.ok(state !== 'completed', `subscriber ${id} left and was charged`);
      else {
        assert.equal(state, 'completed', `subscriber ${id}: ${(await kit.reasons(id)).join(' > ')}`);
        spans.forEach((s, i) => { if (i > 0) assert.ok(s[0] - spans[i - 1]![1] <= ACCESS_BUFFER_MS, `gap for ${id}`); });
      }
    }
  });
}
