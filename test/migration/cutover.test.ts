import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { addInterval, decideCharge, decideStart, engageKillSwitch, releaseKillSwitch, type SourceSnapshot } from '../../src/migration/cutover.ts';
import { completeReauth, issueReauthToken, lookupReauthToken } from '../../src/migration/reauth.ts';
import { Kit, card, D, NTI } from './cutover-kit.ts';
import { addSubscriber, baseStore, FakeLs, useDatabase } from './helpers.ts';

const db = useDatabase();
const ls = new FakeLs();
before(() => ls.start());
after(() => ls.stop());
let kit: Kit;
beforeEach(() => { baseStore(ls); kit = new Kit(db.pool, ls); });

const RENEWS = '2027-02-15T08:00:00.000Z';
const deletes = (): number => ls.count(/^DELETE/);
/** LS renews: a new period starts and is paid. */
const lsRenews = (id: number, to: string, extra: Record<string, unknown> = {}): void => { Object.assign(ls.sub(id), { renews_at: to, ...extra }); };

describe('decisions', () => {
  const s = (over: Partial<SourceSnapshot> = {}): SourceSnapshot => ({ status: 'active', paidThrough: new Date(RENEWS), updatedAt: D('2027-01-01'), priceId: '1', quantity: 1, ...over });
  const c = { route: 'auto' as const, noticeSentAt: D('2027-01-20') };
  test('start', () => {
    assert.equal(decideStart(s(), c, D('2027-02-02')).do, 'wait', '13 days after the notice');
    assert.equal(decideStart(s(), c, D('2027-02-03')).do, 'cancel_source');
    assert.equal(decideStart(s(), { ...c, noticeSentAt: null }, D('2027-02-10')).do, 'wait');
    assert.equal(decideStart(s(), { route: 'reauth', noticeSentAt: null }, D('2027-02-01')).do, 'cancel_source');
    assert.equal(decideStart(s(), c, new Date('2027-02-14T07:59:59Z')).do, 'cancel_source');
    assert.equal(decideStart(s(), c, new Date('2027-02-14T08:00:00Z')).do, 'wait', 'exactly 24 hours before renewal');
    assert.equal(decideStart(s({ status: 'cancelled' }), c, D('2027-02-05')).do, 'stop');
    assert.equal(decideStart(s({ status: 'past_due' }), c, D('2027-02-05')).do, 'wait');
    assert.equal(decideStart(s({ paidThrough: null }), c, D('2027-02-05')).do, 'block');
    // A renewal after LS has certainly stopped cannot race.
    assert.equal(decideStart(s({ paidThrough: D('2027-04-02') }), c, new Date('2027-04-01T10:00:00Z')).do, 'cancel_source');
  });
  test('charge', () => {
    const paid = { paidThrough: new Date(RENEWS), cancelConfirmed: true };
    const cancelled = s({ status: 'cancelled' });
    assert.equal(decideCharge(cancelled, paid, new Date('2027-02-15T07:59:59.999Z')).do, 'wait');
    assert.equal(decideCharge(cancelled, paid, new Date(RENEWS)).do, 'charge');
    assert.equal(decideCharge(s(), paid, D('2027-02-15')).do, 'block');
    assert.equal(decideCharge(s({ status: 'cancelled', paidThrough: D('2027-03-15') }), paid, D('2027-02-15')).do, 'wait');
    assert.equal(decideCharge(null, paid, D('2027-02-15')).do, 'wait');
    assert.equal(decideCharge(null, paid, D('2027-04-02')).do, 'charge');
    assert.equal(decideCharge(null, { ...paid, cancelConfirmed: false }, D('2027-04-02')).do, 'block');
  });
  test('billing dates keep the anchor day', () => {
    const d = (x: string): Date => new Date(`${x}T08:00:00Z`);
    assert.deepEqual(addInterval(d('2027-01-31'), 'month', 1, 31), d('2027-02-28'));
    assert.deepEqual(addInterval(d('2027-02-28'), 'month', 1, 31), d('2027-03-31'));
    assert.deepEqual(addInterval(d('2027-11-30'), 'month', 3, null), d('2028-02-29'));
    assert.deepEqual(addInterval(d('2028-02-29'), 'year', 1, null), d('2029-02-28'));
    assert.deepEqual(addInterval(d('2027-03-20'), 'week', 2, null), d('2027-04-03'));
  });
});

describe('normal cutover', () => {
  test('notice, access, cancel, wait, one charge, check', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-02');
    assert.equal(deletes(), 0, 'nothing is cancelled inside the notice period');
    let accessAtCancel: Promise<Date> | undefined;
    ls.onCancel = () => { accessAtCancel = kit.cut(1).then((c) => c.access_until); };
    await kit.at('2027-02-04');
    await kit.expect(1, 'armed');
    assert.equal((await accessAtCancel)!.toISOString(), '2027-02-18T08:00:00.000Z', 'access was extended before LS was cancelled');
    assert.equal(deletes(), 1);
    await kit.at(new Date('2027-02-15T07:59:00Z'));
    await kit.expect(1, 'armed');
    await kit.at(new Date(RENEWS));
    await kit.expect(1, 'completed', 1);
    const req = kit.payments.requests[0]!;
    assert.deepEqual([req.amount, req.currency, req.vaultToken, req.networkTransactionId, req.initiatedBy], [2261n, 'USD', 'tok_card_1', NTI, 'merchant']);
    const c = await kit.cut(1);
    assert.deepEqual([c.billing_enabled, c.status, c.next_charge_at!.toISOString()], [true, 'active', '2027-03-15T08:00:00.000Z']);
    await kit.at('2027-02-18');
    assert.equal((await kit.reasons(1)).at(-1), 'verified_single_billing');
    await kit.at('2027-03-20');
    await kit.expect(1, 'completed', 1);
    const topics = (await db.pool.query<{ topic: string }>('SELECT topic FROM outbox WHERE merchant_id = $1 ORDER BY 1', [kit.merchantId])).rows.map((r) => r.topic);
    assert.deepEqual(topics, ['subscription.moved', 'subscription.renewed']);
  });

  test('close to a renewal it lets LS renew and moves at the next one', async () => {
    addSubscriber(ls, 1);
    kit.now = D('2027-01-31');
    await kit.ready(1);
    await kit.at(new Date('2027-02-14T12:00:00Z'));
    await kit.expect(1, 'ready');
    lsRenews(1, '2027-03-15T08:00:00Z');
    await kit.at('2027-02-16');
    await kit.expect(1, 'armed');
    await kit.at('2027-02-20');
    await kit.expect(1, 'armed');
    await kit.at('2027-03-15');
    await kit.expect(1, 'completed', 1);
  });

  test('only released cohorts move', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await db.pool.query('UPDATE migration_jobs SET released_cohort = 0 WHERE id = $1', [kit.jobId]);
    await kit.at('2027-02-05');
    assert.equal(deletes(), 0);
    assert.equal(await kit.engine().step((await kit.cut(1)).id), 'ready');
    assert.equal(deletes(), 0);
  });

  test('an annual plan that renews after LS stops is charged on its own date, even with the LS API gone', async () => {
    addSubscriber(ls, 1, { renews_at: '2027-06-01T08:00:00Z' });
    await kit.ready(1);
    ls.down = true;
    await kit.at('2027-02-05');
    await kit.expect(1, 'ready');
    await kit.at('2027-04-02');
    await kit.expect(1, 'armed');
    await kit.at('2027-05-31');
    await kit.expect(1, 'armed');
    await kit.at('2027-06-01');
    await kit.expect(1, 'completed', 1);
  });
});

describe('races', () => {
  test('LS renews while the cancel is in flight: the new end date is followed', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    ls.onCancel = (id) => { ls.sub(id).ends_at = '2027-03-15T08:00:00Z'; };
    await kit.at('2027-02-05');
    await kit.at('2027-02-16');
    await kit.expect(1, 'armed');
    assert.ok((await kit.cut(1)).access_until > D('2027-03-15'));
    await kit.at('2027-03-15');
    await kit.expect(1, 'completed', 1);
  });

  test('a late renewal webhook before the charge postpones it; the same delivery twice counts once', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    ls.sub(1).ends_at = '2027-03-15T08:00:00Z';
    kit.now = new Date('2027-02-15T07:59:00Z');
    assert.deepEqual(await kit.webhook('subscription_payment_success', 1), { status: 200, duplicate: false });
    assert.deepEqual(await kit.webhook('subscription_payment_success', 1), { status: 200, duplicate: true });
    // Unprocessed events hold the charge back.
    await kit.at(new Date(RENEWS));
    await kit.expect(1, 'armed');
    assert.deepEqual(await kit.process(), { processed: 1, deferred: 0 });
    assert.equal((await kit.cut(1)).source_paid_through.toISOString(), '2027-03-15T08:00:00.000Z');
    await kit.at('2027-02-16');
    await kit.expect(1, 'armed');
  });

  test('a lost webhook changes nothing: LS is read again before the charge', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    ls.sub(1).ends_at = '2027-03-15T08:00:00Z';
    await kit.at(new Date(RENEWS));
    await kit.expect(1, 'armed');
    assert.ok((await kit.reasons(1)).includes('source_period_extended'));
  });

  for (const how of ['webhook', 'follow-up check'] as const) {
    test(`LS turns out to have billed the same period after Mochi did: refunded, found by ${how}`, async () => {
      addSubscriber(ls, 1);
      await kit.ready(1);
      await kit.at('2027-02-05');
      await kit.at(new Date(RENEWS));
      await kit.expect(1, 'completed', 1);
      ls.sub(1).ends_at = '2027-03-15T08:00:00Z';
      if (how === 'webhook') {
        await kit.webhook('subscription_payment_success', 1);
        await kit.process();
        await kit.expect(1, 'refund_required', 1);
        assert.equal((await kit.cut(1)).billing_enabled, false);
      }
      await kit.at('2027-02-18');
      await kit.expect(1, 'armed', 1);
      assert.equal(kit.payments.net, 0);
      await kit.at('2027-03-15');
      await kit.expect(1, 'completed', 2);
      assert.equal(kit.payments.net, 1);
    });
  }

  test('buyer cancelled in LS first: never charged', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    Object.assign(ls.sub(1), { status: 'cancelled', cancelled: true, ends_at: RENEWS });
    await kit.at('2027-02-05');
    await kit.expect(1, 'buyer_cancelled');
    await kit.at('2027-02-16');
    await kit.expect(1, 'buyer_cancelled');
    assert.equal(deletes(), 0);
  });

  test('buyer cancels in LS between the access extension and our cancel: still never charged', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    const { id } = await kit.cut(1);
    await db.pool.query("UPDATE subscription_cutovers SET state = 'cancelling_source' WHERE id = $1", [id]); // a worker died here
    Object.assign(ls.sub(1), { status: 'cancelled', cancelled: true, ends_at: RENEWS });
    await kit.at('2027-02-05');
    await kit.expect(1, 'buyer_cancelled');
  });

  test('buyer resumes in LS after the move: held, not charged', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    Object.assign(ls.sub(1), { status: 'active', cancelled: false, ends_at: null });
    await kit.at(new Date(RENEWS));
    await kit.expect(1, 'blocked');
    assert.equal((await kit.cut(1)).block_reason, 'engine:resumed_in_source');
    await kit.import();
    await kit.expect(1, 'blocked');
  });

  test('LS goes down right after accepting the cancel: recognised as ours, not as the buyer leaving', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    ls.onCancel = () => { ls.down = true; };
    ls.faults.push({ match: /^DELETE/, times: 1, drop: 'after' });
    await kit.at('2027-02-05');
    await kit.expect(1, 'cancelling_source');
    ls.down = false;
    await kit.at(new Date('2027-02-05T10:00:00Z'));
    await kit.expect(1, 'armed');
    assert.equal(ls.sub(1).cancelled, true);
  });

  test('a cancel LS refuses is retried and nothing is charged meanwhile', async () => {
    addSubscriber(ls, 1, { payment_processor: 'stripe' });
    await kit.ready(1);
    ls.sub(1).payment_processor = 'paypal_locked';
    await kit.at('2027-02-05');
    await kit.at('2027-02-16');
    await kit.expect(1, 'cancelling_source');
    Object.assign(ls.sub(1), { status: 'cancelled', cancelled: true, ends_at: '2027-03-15T08:00:00Z' }); // seller cancels by hand
    await kit.at('2027-02-17');
    await kit.expect(1, 'armed');
  });

  test('two workers at the same moment make one charge', async () => {
    for (let i = 1; i <= 6; i += 1) addSubscriber(ls, i);
    await kit.ready(1, 2, 3, 4, 5, 6);
    await kit.at('2027-02-05');
    kit.now = new Date(RENEWS);
    const results = await Promise.allSettled(['a', 'b', 'c', 'd'].map((w) => kit.engine(w).tick()));
    for (const r of results) if (r.status === 'rejected') assert.equal(r.reason.name, 'CutoverBusyError');
    await kit.engine().tick();
    for (let i = 1; i <= 6; i += 1) assert.equal((await kit.cut(i)).state, 'completed');
    assert.equal(kit.payments.captured.size, 6);
    assert.equal(kit.payments.requests.length, 6);
  });
});

describe('outages and controls', () => {
  test('LS unreachable on the due date: waits, then charges once LS is certainly over', async () => {
    addSubscriber(ls, 1, { renews_at: '2027-03-30T08:00:00Z' });
    await kit.ready(1);
    await kit.at('2027-02-05');
    ls.down = true;
    await kit.at('2027-03-30');
    await kit.expect(1, 'armed');
    assert.ok((await kit.cut(1)).access_until > D('2027-04-01'), 'the buyer keeps access while we wait');
    await kit.at(new Date('2027-04-01T11:00:00Z'));
    await kit.expect(1, 'armed');
    await kit.at(new Date('2027-04-01T12:30:00Z'));
    await kit.expect(1, 'completed', 1);
  });

  test('never confirmed cancelled and renewal due before the stop: held for a person', async () => {
    addSubscriber(ls, 1, { renews_at: '2027-03-30T08:00:00Z' });
    await kit.ready(1);
    ls.down = true;
    await kit.at('2027-04-02');
    await kit.expect(1, 'blocked');
    assert.equal((await kit.cut(1)).block_reason, 'engine:source_state_unverifiable');
    await kit.engine().confirmSourceStopped((await kit.cut(1)).id, 'ops', 'no LS invoice after 28 February');
    await kit.at('2027-04-02');
    await kit.expect(1, 'completed', 1);
  });

  test('an unknown payment result repeats the same key and captures once', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    kit.payments.script = ['lost'];
    await kit.at(new Date(RENEWS));
    await kit.expect(1, 'charging', 1);
    await kit.at(new Date('2027-02-15T08:11:00Z'));
    await kit.expect(1, 'completed', 1);
    assert.deepEqual(new Set(kit.payments.requests.map((r) => r.idempotencyKey)).size, 1);
    assert.equal(kit.payments.requests.length, 2);
  });

  test('kill switch: global and per merchant, stops cancels and charges, and work continues after release', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await engageKillSwitch(db.pool, 'ops', 'drill');
    await kit.at('2027-02-05');
    assert.equal(deletes(), 0);
    assert.equal(await kit.engine().step((await kit.cut(1)).id), 'ready');
    await releaseKillSwitch(db.pool, 'ops');
    await kit.at('2027-02-05');
    await kit.expect(1, 'armed');
    await engageKillSwitch(db.pool, 'ops', 'drill', kit.merchantId);
    await kit.at('2027-02-16');
    await kit.expect(1, 'armed');
    await releaseKillSwitch(db.pool, 'ops', kit.merchantId);
    await kit.at('2027-02-16');
    await kit.expect(1, 'completed', 1);
  });

  test('rollback hands billing back to LS, and is refused when LS could not bill the renewal', async () => {
    addSubscriber(ls, 1);
    addSubscriber(ls, 2, { renews_at: '2027-04-10T08:00:00Z' });
    await kit.ready(1, 2);
    await kit.at('2027-02-05');
    await kit.engine().rollback((await kit.cut(1)).id, 'seller asked');
    assert.deepEqual([ls.sub(1).status, ls.sub(1).ends_at], ['active', null]);
    await kit.at('2027-02-16');
    await kit.expect(1, 'rolled_back');
    await assert.rejects(kit.engine().rollback((await kit.cut(2)).id, 'x'), /will not bill/);
  });

  test('opt-out: Mochi never charges and LS is cancelled, also when LS was down at first', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    ls.down = true;
    await kit.engine().optOut((await kit.cut(1)).id);
    await kit.expect(1, 'opted_out');
    assert.equal(ls.sub(1).cancelled, false);
    ls.down = false;
    await kit.at('2027-01-21');
    assert.equal(ls.sub(1).cancelled, true);
    await kit.at('2027-02-16');
    await kit.expect(1, 'opted_out');
    assert.equal(deletes(), 1);
  });

  test('a plan change in LS after the import stops the move until a delta run', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    (ls.sub(1).first_subscription_item as Record<string, unknown>).quantity = 3;
    ls.put('subscription-invoices', 1, { ...ls.data.get('subscription-invoices')!.get('1'), subtotal: 5700, total: 5700 });
    await kit.at('2027-02-05');
    await kit.expect(1, 'blocked');
    assert.equal(deletes(), 0);
    await kit.import();
    const c = await kit.cut(1);
    assert.deepEqual([c.state, c.vault_token, c.notice_sent_at], ['ready', 'tok_card_1', null], 'the new amount needs a new notice');
  });

  test('the database itself refuses an early charge and a second live charge', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    const { id } = await kit.cut(1);
    const insert = (period: string, at: string, key: string) => db.pool.query(
      `INSERT INTO cutover_charges (cutover_id, period_start, attempt, idempotency_key, status, amount, currency, created_at) VALUES ($1,$2,$3,$4,'pending',1,'USD',$5)`,
      [id, period, Number(key), `k${key}-${id}`, at]);
    await assert.rejects(insert(RENEWS, RENEWS, '1'), /not charging/);
    await db.pool.query("UPDATE subscription_cutovers SET state = 'charging' WHERE id = $1", [id]);
    await assert.rejects(insert(RENEWS, '2027-02-14T00:00:00Z', '1'), /before source paid-through/);
    await assert.rejects(insert('2027-01-15T08:00:00Z', RENEWS, '1'), /starts before/);
    await insert(RENEWS, RENEWS, '1');
    await assert.rejects(insert(RENEWS, RENEWS, '2'), /cutover_charges_one_live/);
    await assert.rejects(db.pool.query('UPDATE cutover_events SET reason = $1', ['x']), /append-only/);
  });
});

describe('failed payments and re-authorisation', () => {
  const soft = { status: 'declined', code: 'insufficient_funds', retryable: true } as const;
  test('soft declines: four attempts inside the 14-day grace, then lapse', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    kit.payments.script = [soft, soft, soft, soft];
    for (const day of ['2027-02-15', '2027-02-16', '2027-02-18', '2027-02-20', '2027-02-22', '2027-02-27', '2027-02-28']) await kit.at(day);
    await kit.expect(1, 'payment_failed');
    assert.equal(kit.payments.requests.length, 4);
    await kit.at(new Date('2027-03-01T07:59:00Z'));
    assert.equal((await kit.cut(1)).status, 'past_due');
    await kit.at('2027-03-01');
    await kit.expect(1, 'lapsed');
    assert.equal((await kit.cut(1)).status, 'expired');
    assert.ok(new Set(kit.payments.requests.map((r) => r.idempotencyKey)).size === kit.payments.requests.length);
  });

  test('a hard decline is not retried on the same card; a new card is charged at once for the same period', async () => {
    addSubscriber(ls, 1);
    await kit.ready(1);
    await kit.at('2027-02-05');
    kit.payments.script = [{ status: 'declined', code: 'stolen_card', retryable: false }];
    await kit.at('2027-02-15');
    await kit.at('2027-02-20');
    await kit.expect(1, 'payment_failed');
    assert.equal(kit.payments.requests.length, 1);
    const token = await issueReauthToken(db.pool, (await kit.cut(1)).id, D('2027-03-10'));
    assert.equal(await completeReauth(db.pool, { token, vaultToken: 'tok_new_card', networkTransactionId: null, consentVersion: 'v1' }, kit.now), 'retrying_payment');
    await kit.at('2027-02-20');
    await kit.expect(1, 'completed', 1);
    assert.equal(kit.payments.requests[1]!.vaultToken, 'tok_new_card');
    assert.equal((await kit.cut(1)).next_charge_at!.toISOString(), '2027-03-15T08:00:00.000Z', 'the billing date does not drift');
  });

  test('PayPal subscriber: link, new card, LS cancelled, first charge at the end of the paid period', async () => {
    addSubscriber(ls, 1, { payment_processor: 'paypal', card_brand: null, card_last_four: null });
    await kit.ready();
    await kit.expect(1, 'awaiting_reauth');
    const { id } = await kit.cut(1);
    const old = await issueReauthToken(db.pool, id, D('2027-01-25'));
    const token = await issueReauthToken(db.pool, id, D('2027-03-10'));
    const other = await issueReauthToken(db.pool, id, D('2027-03-10'));
    const stored = await db.pool.query<{ h: string }>("SELECT encode(token_hash,'hex') AS h FROM reauth_tokens WHERE cutover_id = $1", [id]);
    assert.ok(stored.rows.every((r) => r.h !== Buffer.from(token).toString('hex')));
    kit.now = D('2027-02-01');
    const use = (t: string) => completeReauth(db.pool, { token: t, vaultToken: 'tok_new', networkTransactionId: '987654321098765', consentVersion: 'v1' }, kit.now);
    assert.equal(await use(old), 'invalid_token', 'expired');
    assert.deepEqual(await lookupReauthToken(db.pool, token, kit.now), { cutoverId: id });
    assert.deepEqual(await Promise.all([use(token), use(token)]).then((r) => r.sort()), ['invalid_token', 'ready']);
    assert.equal(await use(other), 'invalid_token', 'revoked once one link has been used');
    await kit.at('2027-02-02');
    await kit.expect(1, 'armed');
    await kit.at('2027-02-15');
    await kit.expect(1, 'completed', 1);
  });

  test('nobody re-authorises: access ends seven days after the last paid LS period, not earlier', async () => {
    addSubscriber(ls, 1, { payment_processor: 'paypal', card_brand: null, card_last_four: null });
    await kit.ready();
    lsRenews(1, '2027-03-15T08:00:00Z');
    await kit.at('2027-02-23');
    await kit.expect(1, 'awaiting_reauth');
    lsRenews(1, '2027-04-15T08:00:00Z');
    await kit.at('2027-03-23');
    ls.down = true;
    await kit.at('2027-04-20');
    await kit.expect(1, 'awaiting_reauth');
    await kit.at('2027-04-22');
    await kit.expect(1, 'lapsed');
  });

  test('a delta run keeps what the card export decided', async () => {
    addSubscriber(ls, 1);
    await kit.load();
    await kit.cards(card(1, { wallet: 'apple_pay' }));
    await kit.expect(1, 'awaiting_reauth');
    lsRenews(1, '2027-03-15T08:00:00Z');
    await kit.import();
    await kit.expect(1, 'awaiting_reauth');
  });
});
