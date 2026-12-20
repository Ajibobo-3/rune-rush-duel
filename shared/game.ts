// Deterministic Rune Rush simulation.
// The browser and the server run this exact code. The server replays the
// player's recorded inputs to compute the official score, so a faked score
// sent from the browser is impossible. Integer math only, for determinism.

export const TICK_RATE = 60;
export const RUN_TICKS = 45 * TICK_RATE; // 45 seconds
export const LANES = 3;
export const WORLD_H = 1000;
export const PLAYER_Y = 850;
export const START_LIVES = 3;
export const MIN_INPUT_GAP = 4; // ticks between moves (~67ms), blocks inhuman spam
export const MAX_INPUTS = 1200;

export type Move = 'L' | 'R';
export interface InputEvent { t: number; a: Move }

export type EntityKind = 'rune' | 'block' | 'gem';
export interface Entity { id: number; kind: EntityKind; lane: number; y: number; done: boolean }

export interface GameEvent { t: number; type: 'collect' | 'hit' | 'gem'; lane: number; points: number }

export interface GameState {
  tick: number;
  lane: number;
  lives: number;
  score: number;
  combo: number;
  bestCombo: number;
  runes: number;
  invuln: number;
  entities: Entity[];
  nextSpawn: number;
  nextId: number;
  rng: () => number;
  done: boolean;
  events: GameEvent[]; // events from the latest step, for effects
}

function hashSeed(seedHex: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedHex.length; i++) {
    h ^= seedHex.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0; // uint32
  };
}

export function speedAt(tick: number): number {
  return 9 + Math.floor(tick / 300); // 9 -> 18 units per tick
}
export function spawnGapAt(tick: number): number {
  return Math.max(16, 42 - Math.floor(tick / 110));
}
export function multiplier(combo: number): number {
  return Math.min(5, 1 + Math.floor(combo / 5));
}

export function createGame(seedHex: string): GameState {
  return {
    tick: 0, lane: 1, lives: START_LIVES, score: 0, combo: 0, bestCombo: 0, runes: 0,
    invuln: 0, entities: [], nextSpawn: 30, nextId: 1,
    rng: mulberry32(hashSeed(seedHex)), done: false, events: [],
  };
}

function spawnRow(s: GameState) {
  const r = s.rng();
  const blockLane = r % LANES;
  const pattern = (r >>> 8) % 100;
  const add = (kind: EntityKind, lane: number) =>
    s.entities.push({ id: s.nextId++, kind, lane, y: -40, done: false });

  if (pattern < 22 && s.tick > 600) {
    // double wall: one free lane, with a rune in it
    const free = (r >>> 16) % LANES;
    for (let l = 0; l < LANES; l++) if (l !== free) add('block', l);
    add('rune', free);
  } else if (pattern < 70) {
    add('block', blockLane);
    add('rune', (blockLane + 1 + ((r >>> 16) % 2)) % LANES);
  } else if (pattern < 94) {
    add('rune', blockLane);
    add('rune', (blockLane + 1) % LANES);
  } else {
    add('gem', blockLane);
  }
}

export function step(s: GameState, move?: Move): void {
  s.events = [];
  if (s.done) return;
  if (move === 'L' && s.lane > 0) s.lane--;
  if (move === 'R' && s.lane < LANES - 1) s.lane++;

  if (s.tick >= s.nextSpawn) {
    spawnRow(s);
    s.nextSpawn = s.tick + spawnGapAt(s.tick);
  }

  const v = speedAt(s.tick);
  for (const e of s.entities) {
    if (e.done) continue;
    const prev = e.y;
    e.y += v;
    if (prev < PLAYER_Y && e.y >= PLAYER_Y) {
      if (e.lane === s.lane) {
        e.done = true;
        if (e.kind === 'block') {
          if (s.invuln === 0) {
            s.lives--;
            s.combo = 0;
            s.invuln = 60;
            s.events.push({ t: s.tick, type: 'hit', lane: e.lane, points: 0 });
          }
        } else {
          s.combo++;
          s.bestCombo = Math.max(s.bestCombo, s.combo);
          s.runes++;
          const pts = (e.kind === 'gem' ? 50 : 10) * multiplier(s.combo);
          s.score += pts;
          s.events.push({ t: s.tick, type: e.kind === 'gem' ? 'gem' : 'collect', lane: e.lane, points: pts });
        }
      }
    }
  }
  s.entities = s.entities.filter((e) => !e.done && e.y < WORLD_H + 60);
  if (s.invuln > 0) s.invuln--;
  if (s.tick % 30 === 29) s.score += 1; // survival points
  s.tick++;
  if (s.lives <= 0 || s.tick >= RUN_TICKS) s.done = true;
}

export function validateInputs(inputs: unknown): inputs is InputEvent[] {
  if (!Array.isArray(inputs) || inputs.length > MAX_INPUTS) return false;
  let last = -MIN_INPUT_GAP;
  for (const i of inputs) {
    if (!i || typeof i !== 'object') return false;
    const { t, a } = i as InputEvent;
    if (!Number.isInteger(t) || t < 0 || t >= RUN_TICKS) return false;
    if (a !== 'L' && a !== 'R') return false;
    if (t - last < MIN_INPUT_GAP) return false;
    last = t;
  }
  return true;
}

export interface RunResult { score: number; runes: number; bestCombo: number; lives: number; ticks: number }

export function simulate(seedHex: string, inputs: InputEvent[]): RunResult {
  const s = createGame(seedHex);
  let i = 0;
  while (!s.done) {
    let move: Move | undefined;
    if (i < inputs.length && inputs[i].t === s.tick) move = inputs[i++].a;
    step(s, move);
  }
  return { score: s.score, runes: s.runes, bestCombo: s.bestCombo, lives: s.lives, ticks: s.tick };
}
