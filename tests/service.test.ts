import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createMockChain } from '../server/chain.js';
import { createService, HttpError } from '../server/service.js';
import { simulate } from '../shared/game.js';

const A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const C = 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';

function setup() {
  let clock = 1_000_000;
  const db = openDb(':memory:');
  const chain = createMockChain();
  const svc = createService(db, chain, {
    feeBps: 500, minStake: 100, maxStake: 1_000_000, openMatchTtlMs: 24 * 3600_000,
    reserveTtlMs: 5 * 60_000, runGraceMs: 60_000, now: () => clock,
  });
  return { db, chain, svc, advance: (ms: number) => { clock += ms; } };
}

async function play(env: ReturnType<typeof setup>, id: string, wallet: string, inputs: any[]) {
  const run = env.svc.startRun(id, wallet);
  env.advance(46_000);
  return env.svc.submitRun(id, wallet, run.runId, inputs);
}

test('full match: winner gets pot minus 5% fee, paid once', async () => {
  const env = setup();
  const m = env.svc.create(A, 1000);
  await env.svc.confirmDeposit(m.id, A, 'mock:sig-a1-0000');
  const r1 = await play(env, m.id, A, []); // idle run
  assert.equal(r1.match.state, 'open');
  assert.equal(env.svc.listOpen(B)[0].creatorScore, null, 'opponent must not see the target score');
  env.svc.join(m.id, B);
  await env.svc.confirmDeposit(m.id, B, 'mock:sig-b1-0000');
  const r2 = await play(env, m.id, B, [{ t: 30, a: 'L' }, { t: 400, a: 'R' }, { t: 800, a: 'R' }]);
  const final = r2.match;
  assert.equal(final.state, 'settled');
  const idle = simulate(env.db.prepare('SELECT seed FROM matches').get()!.seed as string, []).score;
  assert.equal(final.creatorScore, idle);
  if (final.winner) {
    assert.equal(final.prizeUi, '1900');
    await env.svc.processPayouts();
    await env.svc.processPayouts();
    await env.svc.processPayouts();
    assert.equal(env.chain.sent.length, 1);
    assert.equal(env.chain.sent[0].amount, 1900n * 10n ** 6n);
    assert.equal(env.chain.sent[0].to, final.winner);
  } else {
    await env.svc.processPayouts(); await env.svc.processPayouts();
    assert.equal(env.chain.sent.length, 2);
  }
});

test('deposit signature cannot be reused', async () => {
  const env = setup();
  const m1 = env.svc.create(A, 500);
  const m2 = env.svc.create(A, 500);
  await env.svc.confirmDeposit(m1.id, A, 'mock:sig-same-0000');
  await assert.rejects(env.svc.confirmDeposit(m2.id, A, 'mock:sig-same-0000'), (e: HttpError) => e.status === 409);
});

test('one run per player, no restart scumming, no instant submits', async () => {
  const env = setup();
  const m = env.svc.create(A, 500);
  await env.svc.confirmDeposit(m.id, A, 'mock:sig-x-0000');
  const run = env.svc.startRun(m.id, A);
  assert.throws(() => env.svc.startRun(m.id, A), /already started/);
  assert.throws(() => env.svc.submitRun(m.id, A, run.runId, []), /faster than/);
});

test('creator cannot cancel after playing; stale challenge refunds in full', async () => {
  const env = setup();
  const m = env.svc.create(A, 500);
  await env.svc.confirmDeposit(m.id, A, 'mock:sig-y-0000');
  await play(env, m.id, A, []);
  assert.throws(() => env.svc.cancel(m.id, A), /only end/);
  env.advance(25 * 3600_000);
  env.svc.sweep();
  assert.equal(env.svc.get(m.id).state, 'expired');
  await env.svc.processPayouts(); await env.svc.processPayouts();
  assert.equal(env.chain.sent[0].amount, 500n * 10n ** 6n);
});

test('abandoned run scores 0; reservation frees after timeout; late deposit is refunded', async () => {
  const env = setup();
  const m = env.svc.create(A, 200);
  await env.svc.confirmDeposit(m.id, A, 'mock:sig-c-0000');
  await play(env, m.id, A, []);
  env.svc.join(m.id, B);
  assert.throws(() => env.svc.join(m.id, C), /just taken/);
  env.advance(6 * 60_000);
  env.svc.join(m.id, C); // B's reservation lapsed
  await assert.rejects(env.svc.confirmDeposit(m.id, B, 'mock:sig-late-0000'), /refunded/);
  await env.svc.confirmDeposit(m.id, C, 'mock:sig-c2-0000');
  env.svc.startRun(m.id, C);
  env.advance(2 * 60_000);
  env.svc.sweep(); // C abandoned -> 0
  const f = env.svc.get(m.id);
  assert.equal(f.state, 'settled');
  assert.equal(f.winner, A);
  await env.svc.processPayouts(); await env.svc.processPayouts();
  const amounts = env.chain.sent.map((s) => s.amount).sort();
  assert.deepEqual(amounts, [200n * 10n ** 6n, 380n * 10n ** 6n].sort());
});

test('leaderboard ranks winners by amount won', async () => {
  const env = setup();
  const m = env.svc.create(A, 1000);
  await env.svc.confirmDeposit(m.id, A, 'mock:sig-lb-a-0000');
  await play(env, m.id, A, []);
  env.svc.join(m.id, B);
  await env.svc.confirmDeposit(m.id, B, 'mock:sig-lb-b-0000');
  env.svc.startRun(m.id, B); env.advance(2 * 60_000); env.svc.sweep(); // B abandons -> A wins
  const lb = env.svc.leaderboard();
  assert.equal(lb.players[0].wallet, A);
  assert.equal(lb.players[0].wonUi, '1900');
  assert.equal(lb.players[0].wins, 1);
});
