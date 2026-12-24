import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { containsPan, PanDetectedError, parseManifest } from '../../src/migration/card-import.ts';
import { lastSafeCardRoute, LS_CANCEL_FREEZE } from '../../src/migration/dates.ts';
import {
  dispatchDue, enqueue, enrolDue, enrolReauth, intoSendWindow, planCardNotice, planPaymentFailed, planReauth, reauthDeadline, resolveTimeZone, suppress, type Mailer, type Template,
} from '../../src/migration/dunning.ts';
import { assignCohorts, engageKillSwitch, releaseCohort, releaseKillSwitch } from '../../src/migration/cutover.ts';
import { completeReauth, issueReauthToken } from '../../src/migration/reauth.ts';
import { receiveWebhook, verifySignature } from '../../src/migration/webhook.ts';
import { loadCredential } from '../../src/migration/secrets.ts';
import { card, D, Kit, manifest } from './cutover-kit.ts';
import { addSubscriber, baseStore, FakeLs, kek, sign, useDatabase } from './helpers.ts';

const db = useDatabase();
const ls = new FakeLs();
before(() => ls.start());
after(() => ls.stop());
let kit: Kit;
beforeEach(() => { baseStore(ls); kit = new Kit(db.pool, ls); });

describe('card manifest', () => {
  test('anything shaped like a card number refuses the whole file, before parsing', async () => {
    assert.ok(containsPan('4242424242424242') && containsPan('x 4242 4242-4242 4242 y') && containsPan('378282246310005'));
    assert.ok(!containsPan('4242424242424241') && !containsPan('tok_abc 123456'));
    for (const bad of [{ vault_token: '4242424242424242' }, { source_customer_ref: 'cus 5555 5555 5555 4444' }, { number: '4242424242424242' }]) {
      assert.throws(() => parseManifest(manifest(card(1), card(2, bad))), (e: unknown) => e instanceof PanDetectedError && e.line === 2 && !e.message.includes('4242'));
    }
    assert.throws(() => parseManifest(manifest(card(1, { cvc: '123' }))), /unrecognized_keys/);
    addSubscriber(ls, 1);
    await kit.load();
    await assert.rejects(kit.cards(card(1), card(2, { vault_token: '4242424242424242' })), PanDetectedError);
    assert.equal((await db.pool.query('SELECT 1 FROM imported_cards WHERE job_id = $1', [kit.jobId])).rowCount, 0);
  });

  test('links by email, brand and last four; routes the rest; ingesting twice changes nothing', async () => {
    for (let i = 1; i <= 8; i += 1) addSubscriber(ls, i);
    await kit.load();
    const rows = [
      card(1), card(2, { issuer_country: 'IN' }), card(3, { wallet: 'google_pay' }), card(4, { exp_month: 1, exp_year: 2027 }), card(5, { issuer_country: null }),
      card(6), card(6, { vault_token: 'tok_card_6b', exp_year: 2030 }), card(7, { last4: '0005' }), card(8, { network_transaction_id: null, email: 'BUYER8@example.com' }),
    ];
    const report = await kit.cards(...rows);
    assert.deepEqual(report, {
      imported: 9, ready: 2, reauth: { india_issued_card: 1, wallet_google_pay: 1, card_expired_before_first_charge: 1 },
      held: { issuer_country_unknown: 1, several_cards_match: 1 }, unmatched: ['7'],
    });
    const states = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(async (i) => (await kit.cut(i)).state));
    assert.deepEqual(states, ['ready', 'awaiting_reauth', 'awaiting_reauth', 'awaiting_reauth', 'blocked', 'blocked', 'pending', 'ready']);
    const again = await kit.cards(...rows);
    assert.deepEqual([again.imported, again.ready, again.unmatched], [0, 0, ['7']]);
    // A corrected manifest completes the missing ones.
    assert.equal((await kit.cards(card(5), card(7))).ready, 2);
    assert.equal((await kit.cut(5)).state, 'ready');
  });
});

describe('webhooks', () => {
  test('signature: raw bytes, constant-time compare, malformed headers', () => {
    const body = Buffer.from('{"a":  1}');
    assert.ok(verifySignature(body, sign(body, 'secret'), 'secret'));
    assert.ok(!verifySignature(body, sign(body, 'other'), 'secret'));
    assert.ok(!verifySignature(Buffer.from('{"a":1}'), sign(body, 'secret'), 'secret'), 're-serialised JSON does not verify');
    for (const h of [undefined, '', 'abc', 'z'.repeat(64)]) assert.ok(!verifySignature(body, h, 'secret'));
  });
  test('unsigned, unknown and oversized requests store nothing; personal data is not kept', async () => {
    addSubscriber(ls, 1);
    await kit.load();
    const req = (over: Partial<{ jobId: string; rawBody: Buffer; signature: string }>) => receiveWebhook(db.pool, kek, { jobId: kit.jobId, rawBody: Buffer.from('{}'), signature: '0'.repeat(64), ...over }, kit.now);
    const secret = (await loadCredential(db.pool, kek, kit.jobId, 'webhook_secret'))!;
    assert.equal((await req({})).status, 401);
    assert.equal((await req({ jobId: 'not-a-uuid' })).status, 401);
    assert.equal((await req({ jobId: '00000000-0000-4000-8000-000000000000' })).status, 401);
    assert.equal((await req({ rawBody: Buffer.alloc(300_000) })).status, 413);
    assert.equal((await req({ signature: sign('{}', secret) })).status, 400);
    assert.equal((await db.pool.query('SELECT 1 FROM source_webhook_events WHERE job_id = $1', [kit.jobId])).rowCount, 0);
    assert.equal((await kit.webhook('subscription_updated', 1)).status, 200);
    const e = (await db.pool.query('SELECT attributes::text AS a FROM source_webhook_events WHERE job_id = $1', [kit.jobId])).rows[0].a as string;
    assert.ok(!/buyer1|4242/.test(e) && e.includes('renews_at'));
  });
  test('an event that cannot be processed stays queued', async () => {
    addSubscriber(ls, 1);
    await kit.load();
    Object.assign(ls.sub(1), { status: 'cancelled', cancelled: true, ends_at: '2027-02-15T08:00:00Z' });
    await kit.webhook('subscription_cancelled', 1);
    ls.down = true;
    assert.deepEqual(await kit.process(), { processed: 0, deferred: 1 });
    ls.down = false;
    assert.deepEqual(await kit.process(), { processed: 1, deferred: 0 });
    await kit.expect(1, 'buyer_cancelled');
  });
  test('an unsubscribe in LS is honoured at once', async () => {
    addSubscriber(ls, 1);
    await kit.load();
    const body = Buffer.from(JSON.stringify({ meta: { event_name: 'customer_updated' }, data: { type: 'customers', id: '1', attributes: { email: 'Buyer1@example.com', status: 'unsubscribed' } } }));
    const secret = (await loadCredential(db.pool, kek, kit.jobId, 'webhook_secret'))!;
    await receiveWebhook(db.pool, kek, { jobId: kit.jobId, rawBody: body, signature: sign(body, secret) }, kit.now);
    await kit.process();
    assert.equal((await db.pool.query('SELECT marketing_consent AS c FROM customers WHERE merchant_id = $1', [kit.merchantId])).rows[0].c, 'unsubscribed');
  });
});

describe('dates', () => {
  test('last safe dates run backwards from the stop and stay in order', () => {
    const d = lastSafeCardRoute();
    assert.deepEqual(d, {
      lsFormSubmittedBy: '2027-02-01', sellerApprovesStripeEmailBy: '2027-02-08', exportReadyBy: '2027-02-23', importTestedBy: '2027-03-02', buyerNoticeSentBy: '2027-03-03',
      cutoverStartsBy: '2027-03-17', allLsCancelsConfirmedBy: '2027-03-24', lsStops: '2027-03-31', exportExpiresIfReadyOnLastDay: '2027-03-25',
    });
  });
});

describe('email schedule', () => {
  const names = (steps: { template: Template; at: Date }[]): string[] => steps.map((s) => `${s.template}@${s.at.toISOString().slice(0, 10)}`);
  test('counts down to the freeze, or to the renewal when that is after the stop', () => {
    assert.equal(reauthDeadline(D('2027-03-15')).getTime(), LS_CANCEL_FREEZE.getTime());
    assert.equal(reauthDeadline(D('2027-04-20')).getTime(), D('2027-04-20').getTime());
    const end = D('2027-04-20');
    assert.deepEqual(names(planReauth(end, end, D('2027-02-01'))), [
      'reauth_t30@2027-03-21', 'reauth_t14@2027-04-06', 'reauth_t7@2027-04-13', 'reauth_t3@2027-04-17', 'reauth_t1@2027-04-19', 'reauth_expired@2027-04-20', 'reauth_grace@2027-04-25']);
    // Joining late: the first message goes now, steps less than two days away are dropped.
    assert.deepEqual(names(planReauth(end, end, D('2027-04-12'))).slice(0, 3), ['reauth_t30@2027-04-12', 'reauth_t3@2027-04-17', 'reauth_t1@2027-04-19']);
    assert.deepEqual(names(planReauth(end, end, D('2027-04-21'))), ['reauth_grace@2027-04-25']);
    assert.deepEqual(names(planCardNotice(D('2027-02-15'), D('2027-01-20'))), ['card_move_notice@2027-01-20', 'card_move_reminder@2027-02-12']);
  });
  test('send window 09:00-20:00 local, across time zones and a clock change', () => {
    const at = (iso: string, tz: string, latest?: string): string => intoSendWindow(new Date(iso), tz, latest ? new Date(latest) : undefined).toISOString();
    assert.equal(at('2027-02-01T03:00:00Z', 'Asia/Ho_Chi_Minh'), '2027-02-01T03:00:00.000Z'); // 10:00
    assert.equal(at('2027-02-01T19:00:00Z', 'Asia/Ho_Chi_Minh'), '2027-02-02T02:00:00.000Z'); // 02:00 -> 09:00
    assert.equal(at('2027-02-01T13:00:00Z', 'Asia/Ho_Chi_Minh'), '2027-02-02T02:00:00.000Z'); // 20:00 is outside
    assert.equal(at('2027-03-14T04:00:00Z', 'America/New_York'), '2027-03-14T13:00:00.000Z'); // US clocks change that night
    assert.equal(at('2027-02-01T22:00:00Z', 'UTC', '2027-02-02T06:00:00Z'), '2027-02-01T19:00:00.000Z'); // back, not past the deadline
    assert.deepEqual([resolveTimeZone('Mars/Base', 'IN'), resolveTimeZone(null, 'XX', 'Asia/Ho_Chi_Minh'), resolveTimeZone(null, null)], ['Asia/Kolkata', 'Asia/Ho_Chi_Minh', 'UTC']);
  });
});

describe('email sending', () => {
  class Box implements Mailer {
    sent: { template: Template; to: string; key: string }[] = [];
    fail = 0;
    send(m: { idempotencyKey: string; template: Template; to: string }): Promise<{ ref: string }> {
      if (this.fail > 0) { this.fail -= 1; return Promise.reject(new Error('smtp')); }
      if (!this.sent.some((s) => s.key === m.idempotencyKey)) this.sent.push({ template: m.template, to: m.to, key: m.idempotencyKey });
      return Promise.resolve({ ref: 'm1' });
    }
    get templates(): Template[] { return this.sent.map((s) => s.template); }
  }
  let box: Box;
  const paypal = { payment_processor: 'paypal', card_brand: null, card_last_four: null, renews_at: '2027-04-20T08:00:00Z' };
  const run = (when: string): Promise<{ sent: number; stopped: number; deferred: number }> => { kit.now = D(when); return dispatchDue(db.pool, box, kit.now); };
  beforeEach(async () => {
    box = new Box();
    await db.pool.query('DELETE FROM migration_emails');
    addSubscriber(ls, 1, paypal);
    await kit.ready();
  });
  const enrol = async (): Promise<string> => { const { id } = await kit.cut(1); await enrolReauth(db.pool, id, kit.now); return id; };

  test('the full sequence is sent once each, enrolling twice adds nothing', async () => {
    await enrol();
    await enrol();
    for (let d = D('2027-03-15'); d < D('2027-05-01'); d = new Date(d.getTime() + 12 * 3_600_000)) { kit.now = d; await dispatchDue(db.pool, box, d); }
    assert.deepEqual(box.templates, ['reauth_t30', 'reauth_t14', 'reauth_t7', 'reauth_t3', 'reauth_t1', 'reauth_expired', 'reauth_grace']);
  });
  test('stops the moment the buyer adds a card', async () => {
    const id = await enrol();
    await run('2027-03-21');
    const token = await issueReauthToken(db.pool, id, D('2027-05-01'));
    await completeReauth(db.pool, { token, vaultToken: 'tok_new', networkTransactionId: null, consentVersion: 'v1' }, kit.now);
    await run('2027-04-07');
    await run('2027-04-21');
    assert.deepEqual(box.templates, ['reauth_t30']);
    assert.ok((await db.pool.query<{ stop_reason: string }>("SELECT stop_reason FROM migration_emails WHERE status = 'stopped'")).rows.every((r) => r.stop_reason === 'state_ready'));
  });
  test('reminder opt-out keeps the final service notices; a complaint stops everything', async () => {
    await enrol();
    await suppress(db.pool, kit.merchantId, ' Buyer1@Example.com', 'reminders', 'unsubscribe');
    for (const d of ['2027-03-21', '2027-04-06', '2027-04-13', '2027-04-17', '2027-04-19']) await run(d);
    assert.deepEqual(box.templates, ['reauth_t30', 'reauth_t1']);
    await suppress(db.pool, kit.merchantId, 'buyer1@example.com', 'all', 'complaint');
    await run('2027-04-21');
    assert.equal(box.sent.length, 2);
  });
  test('quiet hours, kill switch, retry with the same key, and only the latest message after an outage', async () => {
    await enrol();
    await engageKillSwitch(db.pool, 'ops', 'drill');
    assert.deepEqual(await run('2027-04-06'), { sent: 0, stopped: 1, deferred: 1 }, 't30 is replaced by t14, which waits');
    await releaseKillSwitch(db.pool, 'ops');
    assert.equal((await run('2027-04-06T23:00:00Z')).deferred, 1, 'one in the morning in Germany');
    box.fail = 1;
    await run('2027-04-07T10:00:00Z');
    assert.equal(box.sent.length, 0);
    await run('2027-04-07T11:00:00Z');
    assert.deepEqual(box.templates, ['reauth_t14']);
    const parallel = await Promise.all([run('2027-04-13T10:00:00Z'), run('2027-04-13T10:00:00Z')]);
    assert.equal(parallel[0].sent + parallel[1].sent, 1);
  });
  test('the card notice starts the 14 days only when it has really been sent', async () => {
    addSubscriber(ls, 2);
    await kit.import();
    await kit.cards(card(2));
    const c = await kit.cut(2);
    await enqueue(db.pool, c.id, planCardNotice(c.source_paid_through, kit.now), c.source_paid_through);
    assert.equal((await kit.cut(2)).notice_sent_at, null);
    box.fail = 1;
    await run('2027-01-20');
    assert.equal((await kit.cut(2)).notice_sent_at, null);
    await run('2027-01-20T10:00:00Z');
    assert.equal((await kit.cut(2)).notice_sent_at!.toISOString(), '2027-01-20T10:00:00.000Z');
  });
  test('enrolment follows the state, only for released cohorts, and a changed amount gets a new notice', async () => {
    addSubscriber(ls, 2);
    await kit.import();
    await kit.cards(card(2));
    await assignCohorts(db.pool, kit.jobId);
    await db.pool.query('UPDATE migration_jobs SET released_cohort = 0 WHERE id = $1', [kit.jobId]);
    assert.equal(await enrolDue(db.pool, kit.jobId, kit.now), 0);
    await releaseCohort(db.pool, kit.jobId, 3);
    assert.equal(await enrolDue(db.pool, kit.jobId, kit.now), 9, 'seven for the PayPal buyer, two for the card buyer');
    assert.equal(await enrolDue(db.pool, kit.jobId, kit.now), 0);
    await run('2027-01-20');
    assert.equal(await enrolDue(db.pool, kit.jobId, kit.now), 0);
    assert.ok((await kit.cut(2)).notice_sent_at);
    await db.pool.query('UPDATE subscription_cutovers SET notice_sent_at = NULL WHERE id = $1', [(await kit.cut(2)).id]);
    await enrolDue(db.pool, kit.jobId, D('2027-01-21'));
    await run('2027-01-21');
    assert.deepEqual(box.templates, ['card_move_notice', 'card_move_notice']);
  });
  test('payment-failed messages stop after recovery', async () => {
    addSubscriber(ls, 3);
    await kit.import();
    await kit.cards(card(3));
    const { id } = await kit.cut(3);
    await db.pool.query("UPDATE subscription_cutovers SET state = 'payment_failed' WHERE id = $1", [id]);
    await enqueue(db.pool, id, planPaymentFailed(D('2027-02-15'), D('2027-03-01')), D('2027-02-15'));
    await run('2027-02-15');
    await db.pool.query("UPDATE subscription_cutovers SET state = 'completed' WHERE id = $1", [id]);
    await run('2027-02-28');
    assert.deepEqual(box.templates, ['payment_failed']);
  });
});
