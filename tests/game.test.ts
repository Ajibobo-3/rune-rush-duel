import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, validateInputs, RUN_TICKS, createGame, step } from '../shared/game.js';

test('simulation is deterministic for the same seed and inputs', () => {
  const inputs = [{ t: 10, a: 'L' as const }, { t: 200, a: 'R' as const }, { t: 400, a: 'R' as const }];
  const a = simulate('abc123', inputs);
  const b = simulate('abc123', inputs);
  assert.deepEqual(a, b);
  assert.ok(a.ticks <= RUN_TICKS);
});

test('different seeds give different courses', () => {
  const a = simulate('seed-one', []);
  const b = simulate('seed-two', []);
  assert.notDeepEqual([a.score, a.runes, a.ticks], [b.score, b.runes, b.ticks]);
});

test('input validation rejects spam, bad ticks and bad moves', () => {
  assert.equal(validateInputs([{ t: 5, a: 'L' }, { t: 6, a: 'R' }]), false);
  assert.equal(validateInputs([{ t: -1, a: 'L' }]), false);
  assert.equal(validateInputs([{ t: RUN_TICKS, a: 'L' }]), false);
  assert.equal(validateInputs([{ t: 5, a: 'X' }]), false);
  assert.equal(validateInputs([{ t: 20, a: 'L' }, { t: 10, a: 'R' }]), false);
  assert.equal(validateInputs([{ t: 5, a: 'L' }, { t: 9, a: 'R' }]), true);
});

test('a greedy dodging bot scores more than standing still (the game rewards skill)', () => {
  const seed = 'skill-check';
  const idle = simulate(seed, []);
  // bot: look ahead and move toward safe lane with a rune, recording inputs like a player
  const s = createGame(seed);
  const inputs: { t: number; a: 'L' | 'R' }[] = [];
  let last = -10;
  while (!s.done) {
    let move: 'L' | 'R' | undefined;
    const near = s.entities.filter((e) => e.y > 600 && e.y < 850);
    const danger = (l: number) => near.some((e) => e.kind === 'block' && e.lane === l);
    const reward = (l: number) => near.filter((e) => e.kind !== 'block' && e.lane === l).length;
    let best = s.lane, bestV = -99;
    for (const l of [s.lane - 1, s.lane, s.lane + 1]) {
      if (l < 0 || l > 2) continue;
      const v = (danger(l) ? -10 : 0) + reward(l) - (l === s.lane ? 0 : 0.1);
      if (v > bestV) { bestV = v; best = l; }
    }
    if (best !== s.lane && s.tick - last >= 4) { move = best < s.lane ? 'L' : 'R'; inputs.push({ t: s.tick, a: move }); last = s.tick; }
    step(s, move);
  }
  const replay = simulate(seed, inputs);
  assert.equal(replay.score, s.score, 'server replay must match client score');
  assert.ok(replay.score > idle.score, `bot ${replay.score} should beat idle ${idle.score}`);
});
