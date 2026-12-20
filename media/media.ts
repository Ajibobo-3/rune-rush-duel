// Renders the X launch video frame by frame, plus the profile picture and banner.
// Deterministic: everything is a function of time t, so frames can be captured one by one.
import '@fontsource/unbounded/800.css';
import '@fontsource/unbounded/900.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/700.css';
import '@fontsource/jetbrains-mono/500.css';
import { createGame, step, speedAt, multiplier, PLAYER_Y, LANES, type GameState, type Move } from '../shared/game.js';
import { drawSprite } from '../client/gameview.js';
import { drawCard } from '../client/share.js';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let W = 1080, H = 1080;
const GLYPHS = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ'.split('');
const GOLD = '#f7b33b', BTC = '#f7931a', VIOLET = '#9b6bff', TEAL = '#2ef2c9', RED = '#ff4d6d', INK = '#f3eee6';
const DISPLAY = '"Unbounded"', BODY = '"Manrope"', MONO = '"JetBrains Mono"';

const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const easeBack = (x: number) => { x = Math.min(1, Math.max(0, x)); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const win = (t: number, a: number, b: number) => t >= a && t < b;
function rand(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// ---------------------------------------------------------------- primitives
function bg(alpha = 1) {
  const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, W * 0.8);
  g.addColorStop(0, '#160d22'); g.addColorStop(0.6, '#0a0710'); g.addColorStop(1, '#050409');
  ctx.globalAlpha = alpha; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
}

const STARS = (() => { const r = rand(11); return Array.from({ length: 380 }, () => ({ a: r() * Math.PI * 2, rr: r(), z0: r(), c: r() })); })();
function warp(t: number, travel: number, strength: number) {
  const cx = W / 2, cy = H / 2, R = Math.min(W, H);
  ctx.lineCap = 'round';
  for (const s of STARS) {
    const z = ((s.z0 - travel * (0.6 + s.c)) % 1 + 1) % 1 + 0.02;
    const k = 1 / z, len = 10 * strength * k;
    const x = cx + Math.cos(s.a) * s.rr * R * 0.09 * k, y = cy + Math.sin(s.a) * s.rr * R * 0.09 * k;
    const a = (0.15 + (1 - z) * 0.75) * clamp(strength * 1.4);
    ctx.strokeStyle = s.c > 0.72 ? `rgba(155,107,255,${a})` : `rgba(255,${180 + s.c * 60},90,${a})`;
    ctx.lineWidth = Math.max(0.6, (1 - z) * 3);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(s.a) * len, y + Math.sin(s.a) * len); ctx.stroke();
  }
}

function coin(x: number, y: number, r: number, spinT: number, glow = 1, face?: string) {
  r = Math.max(0.5, r);
  const spin = Math.cos(spinT);
  const cw = Math.max(3, Math.abs(spin) * r);
  ctx.save(); ctx.translate(x, y);
  if (glow > 0) {
    const g = ctx.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 2.6);
    g.addColorStop(0, `rgba(247,147,26,${0.55 * glow})`); g.addColorStop(1, 'rgba(247,147,26,0)');
    ctx.fillStyle = g; ctx.fillRect(-r * 2.6, -r * 2.6, r * 5.2, r * 5.2);
  }
  ctx.fillStyle = '#8a4500';
  ctx.beginPath(); ctx.ellipse(spin > 0 ? r * 0.06 : -r * 0.06, 0, Math.max(cw, r * 0.08), r, 0, 0, Math.PI * 2); ctx.fill();
  const g2 = ctx.createLinearGradient(-r, -r, r, r);
  g2.addColorStop(0, '#fff2c2'); g2.addColorStop(0.38, GOLD); g2.addColorStop(0.72, BTC); g2.addColorStop(1, '#9c4f00');
  ctx.fillStyle = g2; ctx.beginPath(); ctx.ellipse(0, 0, cw, r, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,200,.6)'; ctx.lineWidth = Math.max(1.5, r * 0.03);
  ctx.beginPath(); ctx.ellipse(0, 0, cw * 0.82, r * 0.82, 0, 0, Math.PI * 2); ctx.stroke();
  if (cw > r * 0.15) {
    ctx.save(); ctx.scale(Math.abs(spin), 1);
    ctx.fillStyle = 'rgba(60,25,0,.85)'; ctx.font = `900 ${r * 1.05}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(face ?? (spin > 0 ? 'ᚱ' : '₿'), 0, r * 0.06); ctx.restore();
  }
  // sheen
  const sx = (((spinT * 0.5) % 2) - 1) * r * 1.6;
  ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, cw, r, 0, 0, Math.PI * 2); ctx.clip();
  const g3 = ctx.createLinearGradient(sx - r * 0.3, 0, sx + r * 0.3, 0);
  g3.addColorStop(0, 'rgba(255,255,255,0)'); g3.addColorStop(0.5, 'rgba(255,255,255,.5)'); g3.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g3; ctx.fillRect(-r, -r, r * 2, r * 2); ctx.restore();
  ctx.restore();
}

function goldFill(y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#fff3cf'); g.addColorStop(0.5, GOLD); g.addColorStop(1, BTC);
  return g;
}

/** Kinetic headline: slams in (scale + blur-ish glow), holds, fades out. */
function slam(text: string, t: number, t0: number, t1: number, y: number, size: number, opts: { gold?: boolean; color?: string; font?: string; out?: boolean } = {}) {
  if (t < t0 || t > t1 + 0.35) return;
  const inP = ease((t - t0) / 0.28), outP = opts.out === false ? 0 : clamp((t - t1) / 0.3);
  ctx.save();
  ctx.font = `${opts.font ?? '900'} ${size}px ${DISPLAY}, sans-serif`;
  const fit = Math.min(1, (W * 0.86) / ctx.measureText(text).width);
  const sc = (1.3 - 0.3 * easeBack((t - t0) / 0.32) + outP * 0.08) * fit;
  ctx.translate(W / 2, y); ctx.scale(sc, sc);
  ctx.globalAlpha = inP * (1 - outP);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = opts.gold ? 'rgba(247,147,26,.7)' : 'rgba(0,0,0,.6)'; ctx.shadowBlur = size * 0.35;
  ctx.fillStyle = opts.gold ? goldFill(-size / 2, size / 2) : (opts.color ?? INK);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function small(text: string, x: number, y: number, size: number, color = '#a39cb3', alpha = 1, font = `600 ${size}px ${BODY}, sans-serif`, align: CanvasTextAlign = 'center') {
  ctx.save(); ctx.globalAlpha = alpha; ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y); ctx.restore();
}

function flash(t: number, at: number, dur = 0.9, color = '255,240,210') {
  const f = t - at; if (f < 0 || f > dur) return;
  const a = (1 - f / dur) ** 3;
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgba(${color},${a * 0.45})`; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'source-over';
}
function shockwave(t: number, at: number, cx: number, cy: number) {
  const f = t - at; if (f < 0 || f > 1.4) return;
  ctx.strokeStyle = `rgba(255,214,140,${1 - f / 1.4})`; ctx.lineWidth = 6 * (1 - f / 1.4) + 1;
  ctx.beginPath(); ctx.arc(cx, cy, ease(f / 1.2) * W * 0.75, 0, Math.PI * 2); ctx.stroke();
}
const SHARDS = (() => { const r = rand(5); return Array.from({ length: 120 }, () => ({ a: r() * Math.PI * 2, v: 3 + r() * 12, s: 1.5 + r() * 4 })); })();
function shards(t: number, at: number, cx: number, cy: number, n = 120) {
  const f = t - at; if (f < 0 || f > 1.8) return;
  for (let i = 0; i < n; i++) {
    const s = SHARDS[i % SHARDS.length], d = f * s.v * 55, a = 1 - f / 1.8;
    ctx.fillStyle = `rgba(255,${190 + s.v * 4},100,${a})`;
    ctx.beginPath(); ctx.arc(cx + Math.cos(s.a) * d, cy + Math.sin(s.a) * d + f * f * 60, s.s, 0, Math.PI * 2); ctx.fill();
  }
}

function sigil(t: number, start: number, collapseAt: number, cx: number, cy: number) {
  const ringIn = ease((t - start) / 0.6), col = ease((t - collapseAt) / 0.4);
  if (t < start || t > collapseAt + 0.45) return;
  const n = 12, rr = Math.min(W, H) * 0.32 * (1 - col * 0.97);
  const spin = (t - start) * (2.4 - ringIn * 1.7);
  const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 + spin; return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]; });
  const draw = ease((t - start - 0.15) / 0.9);
  ctx.save();
  ctx.strokeStyle = `rgba(247,179,59,${0.85 * ringIn})`; ctx.lineWidth = 2.2; ctx.shadowColor = BTC; ctx.shadowBlur = 22;
  ctx.beginPath();
  const steps = Math.floor(n * draw);
  for (let i = 0; i <= steps; i++) { const p = pts[(i * 5) % n]; i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, rr * 1.13, 0, Math.PI * 2 * draw); ctx.stroke();
  ctx.font = `${W * 0.05}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  pts.forEach((p, i) => { ctx.fillStyle = `rgba(255,${205 - i * 4},120,${ringIn})`; ctx.fillText(GLYPHS[(i * 3) % GLYPHS.length], p[0], p[1]); });
  ctx.restore();
}

function rays(cx: number, cy: number, t: number, alpha: number) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(t * 0.18); ctx.globalAlpha = alpha;
  for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.fillStyle = GOLD; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, -W * 0.07); ctx.lineTo(W, W * 0.07); ctx.fill(); }
  ctx.restore();
}

function runeRing(cx: number, cy: number, R: number, t: number, alpha: number) {
  const rings = [{ n: 24, r: 0.42, sp: 0.35, c: '247,179,59', s: 30 }, { n: 16, r: 0.3, sp: -0.5, c: '155,107,255', s: 24 }, { n: 32, r: 0.56, sp: 0.2, c: '46,242,201', s: 20 }];
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [ri, ring] of rings.entries()) for (let i = 0; i < ring.n; i++) {
    const a = (i / ring.n) * Math.PI * 2 + t * ring.sp;
    const z = Math.sin(a), depth = (z + 1) / 2;
    const x = cx + Math.cos(a) * ring.r * R, y = cy + z * ring.r * R * 0.32;
    ctx.globalAlpha = alpha * (0.25 + depth * 0.75);
    ctx.font = `${ring.s * (0.6 + depth * 0.8)}px serif`;
    ctx.fillStyle = `rgb(${ring.c})`; ctx.shadowColor = `rgb(${ring.c})`; ctx.shadowBlur = 12;
    ctx.fillText(GLYPHS[(i * 7 + ri * 3) % GLYPHS.length], x, y);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- gameplay
let game: GameState | null = null;
let lastTick = -1;
const fx: { x: number; y: number; text: string; c: string; born: number }[] = [];
function bot(s: GameState): Move | undefined {
  const v = speedAt(s.tick);
  const near = s.entities.filter((e) => e.y < PLAYER_Y + 5 && (PLAYER_Y - e.y) / v < 40);
  const val = (l: number) => near.reduce((acc, e) => {
    if (e.lane !== l) return acc;
    const eta = (PLAYER_Y - e.y) / v;
    return acc + (e.kind === 'block' ? (eta < 12 ? -100 : -20) : e.kind === 'gem' ? 6 : 2) / (1 + eta / 20);
  }, 0);
  let best = s.lane, bv = val(s.lane);
  for (const l of [s.lane - 1, s.lane + 1]) if (l >= 0 && l < LANES && val(l) > bv) { bv = val(l); best = l; }
  return best < s.lane ? 'L' : best > s.lane ? 'R' : undefined;
}
let lastMove = -10;
function advanceGame(targetTick: number) {
  if (!game) { game = createGame('launch-254'); lastTick = 0; }
  while (game.tick < targetTick && !game.done) {
    let m: Move | undefined;
    if (game.tick - lastMove >= 4) { m = bot(game); if (m) lastMove = game.tick; }
    step(game, m);
    for (const ev of game.events) fx.push({ x: ev.lane, y: 0, text: ev.type === 'hit' ? 'HIT' : `+${ev.points}`, c: ev.type === 'gem' ? '#c9a8ff' : ev.type === 'hit' ? RED : GOLD, born: game.tick });
  }
}
function drawGame(t: number, tick: number, alpha: number) {
  const s = game!; const w = W, h = H;
  const hz = h * 0.22;
  const proj = (y: number) => { const z = Math.max(0, y / 1000); return z * z * 0.85 + z * 0.15; };
  const laneX = (lane: number, d: number) => w / 2 + (lane - 1) * (w * 0.3) * (0.12 + d * 0.88);
  const scrY = (d: number) => hz + (h * 1.02 - hz) * d;
  ctx.save(); ctx.globalAlpha = alpha;
  let g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0b0814'); g.addColorStop(0.35, '#150c22'); g.addColorStop(1, '#05040a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  g = ctx.createRadialGradient(w / 2, hz, 0, w / 2, hz, w * 0.6); g.addColorStop(0, 'rgba(247,147,26,.55)'); g.addColorStop(0.3, 'rgba(155,107,255,.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(16,11,26,.92)';
  ctx.beginPath(); ctx.moveTo(laneX(-0.5, 0), hz); ctx.lineTo(laneX(2.5, 0), hz); ctx.lineTo(laneX(2.5, 1.05), scrY(1.05)); ctx.lineTo(laneX(-0.5, 1.05), scrY(1.05)); ctx.fill();
  for (const l of [-0.5, 0.5, 1.5, 2.5]) {
    const edge = l === -0.5 || l === 2.5;
    ctx.strokeStyle = edge ? 'rgba(247,179,59,.8)' : 'rgba(155,107,255,.3)'; ctx.lineWidth = edge ? 3 : 1.5;
    ctx.shadowColor = edge ? BTC : 'transparent'; ctx.shadowBlur = edge ? 16 : 0;
    ctx.beginPath(); ctx.moveTo(laneX(l, 0), hz); ctx.lineTo(laneX(l, 1.05), scrY(1.05)); ctx.stroke();
  }
  ctx.shadowBlur = 0;
  const speed = speedAt(s.tick);
  const phase = (s.tick * speed / 120) % 1;
  for (let i = 0; i < 12; i++) { const d = proj(((i + phase) / 12) * 1000); ctx.strokeStyle = `rgba(247,179,59,${0.04 + d * 0.14})`; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(laneX(-0.5, d), scrY(d)); ctx.lineTo(laneX(2.5, d), scrY(d)); ctx.stroke(); }
  for (const e of [...s.entities].sort((a, b) => a.y - b.y)) {
    if (e.y < 0) continue; const d = proj(e.y);
    ctx.globalAlpha = alpha * Math.min(1, d * 4);
    drawSprite(ctx, laneX(e.lane, d), scrY(d), 12 + d * w * 0.1, e.kind, t);
  }
  ctx.globalAlpha = alpha;
  const pd = proj(PLAYER_Y), px = laneX(s.lane, pd), py = scrY(pd), ps = 12 + pd * w * 0.1;
  ctx.save(); ctx.translate(px, py - ps * 0.5); ctx.shadowColor = TEAL; ctx.shadowBlur = 36;
  g = ctx.createLinearGradient(0, -ps, 0, ps * 0.4); g.addColorStop(0, '#e9fffa'); g.addColorStop(0.5, TEAL); g.addColorStop(1, '#0b6b5a');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -ps * 0.9); ctx.lineTo(ps * 0.55, ps * 0.35); ctx.lineTo(0, ps * 0.15); ctx.lineTo(-ps * 0.55, ps * 0.35); ctx.fill();
  ctx.shadowBlur = 0; ctx.fillStyle = `rgba(247,179,59,${0.7 + 0.3 * Math.sin(t * 40)})`;
  ctx.beginPath(); ctx.moveTo(-ps * 0.16, ps * 0.25); ctx.lineTo(0, ps * (0.7 + 0.15 * Math.sin(t * 33))); ctx.lineTo(ps * 0.16, ps * 0.25); ctx.fill();
  ctx.restore();
  // pickup popups
  for (const f of fx) {
    const age = (tick - f.born) / 60; if (age < 0 || age > 0.8) continue;
    ctx.globalAlpha = alpha * (1 - age / 0.8);
    ctx.fillStyle = f.c; ctx.font = `900 ${W * 0.045}px ${DISPLAY}`; ctx.textAlign = 'center';
    ctx.fillText(f.text, laneX(f.x, pd), py - ps - age * 140);
  }
  ctx.globalAlpha = alpha;
  // HUD
  const pad = W * 0.045;
  small('SCORE', pad, pad + 10, W * 0.022, '#a39cb3', alpha, `700 ${W * 0.022}px ${BODY}`, 'left');
  small(String(s.score), pad, pad + W * 0.06, W * 0.07, INK, alpha, `900 ${W * 0.07}px ${DISPLAY}`, 'left');
  const m = multiplier(s.combo);
  if (m > 1) small(`x${m} COMBO`, pad, pad + W * 0.125, W * 0.032, GOLD, alpha, `800 ${W * 0.032}px ${DISPLAY}`, 'left');
  small('♥'.repeat(Math.max(0, s.lives)) + '♡'.repeat(3 - Math.max(0, s.lives)), W - pad, pad + 14, W * 0.04, RED, alpha, `${W * 0.04}px serif`, 'right');
  ctx.restore();
}

// ---------------------------------------------------------------- the video timeline (seconds)
function videoFrame(t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const cx = W / 2, cy = H / 2;
  // beat pulse for subtle zoom on every kick (120 BPM from 4 s)
  const beatPhase = t >= 4 && t < 24 ? ((t - 4) % 0.5) / 0.5 : 1;
  const pulse = 1 + 0.012 * Math.exp(-beatPhase * 8);

  ctx.save(); ctx.translate(cx, cy); ctx.scale(pulse, pulse); ctx.translate(-cx, -cy);
  // ---- 0-4: warp + "ARE YOU FAST ENOUGH?" + sigil collapse
  if (t < 4.6) {
    bg();
    const travel = t < 3.2 ? t * 0.55 : 3.2 * 0.55 + (t - 3.2) * 0.25;
    warp(t, travel, t < 3.2 ? 1 : Math.max(0.15, 1 - (t - 3.2)));
    slam('ARE YOU', t, 0.5, 1.35, cy - 40, W * 0.1);
    slam('FAST', t, 1.5, 2.35, cy - 40, W * 0.2, { gold: true });
    slam('ENOUGH?', t, 2.5, 3.2, cy - 40, W * 0.13);
    sigil(t, 2.6, 3.6, cx, cy);
    flash(t, 4.0, 0.45);
    shockwave(t, 4.0, cx, cy);
  }
  // ---- 4-8: coin reveal + title
  if (win(t, 4.0, 8.4)) {
    const a = t < 4.6 ? clamp((t - 4.0) / 0.25) : 1;
    ctx.globalAlpha = a; bg(); ctx.globalAlpha = 1;
    const out = clamp((t - 8.0) / 0.4);
    rays(cx, cy - H * 0.1, t, 0.08 * a * (1 - out));
    runeRing(cx, cy - H * 0.1, W, t, 0.8 * a * (1 - out));
    coin(cx, cy - H * 0.1 - Math.sin(t * 1.6) * 8, W * 0.13 * (0.4 + 0.6 * easeBack((t - 4.0) / 0.7)) * (1 - out), (t - 4) * 2.2);
    shards(t, 4.0, cx, cy - H * 0.1);
    flash(t, 4.0, 0.45);
    // title letters
    const title = 'RUNE RUSH';
    ctx.save(); ctx.font = `900 ${W * 0.12}px ${DISPLAY}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(title).width; let x = cx - tw / 2;
    for (let i = 0; i < title.length; i++) {
      const ch = title[i], cw = ctx.measureText(ch).width, p = ease((t - 4.6 - i * 0.06) / 0.45);
      ctx.globalAlpha = p * (1 - out); ctx.fillStyle = goldFill(cy + H * 0.2 - 60, cy + H * 0.2 + 60);
      ctx.shadowColor = 'rgba(247,147,26,.6)'; ctx.shadowBlur = 30;
      ctx.fillText(ch, x, cy + H * 0.2 + (1 - p) * 60); x += cw;
    }
    ctx.restore();
    small('1v1 skill duels on Solana', cx, cy + H * 0.3, W * 0.034, '#cfc6dd', ease((t - 5.6) / 0.5) * (1 - out), `600 ${W * 0.034}px ${BODY}`);
  }
  // ---- 8-11: STAKE ETCHY, two coins collide
  if (win(t, 8.0, 11.4)) {
    const a = clamp((t - 8.0) / 0.3) * (1 - clamp((t - 11.0) / 0.4));
    ctx.globalAlpha = a; bg(); ctx.globalAlpha = 1;
    ctx.save(); ctx.globalAlpha = a;
    const meet = ease((t - 8.2) / 0.8);
    const r = W * 0.1;
    if (t < 9.0) {
      coin(W * 0.12 + (cx - r * 0.9 - W * 0.12) * meet, cy, r, t * 5, 0.8);
      coin(W * 0.88 - (W * 0.88 - cx - r * 0.9) * meet, cy, r, t * 5 + 1, 0.8);
      small('YOU', W * 0.12 + (cx - r * 0.9 - W * 0.12) * meet, cy + r * 1.5, W * 0.03, TEAL, 1, `800 ${W * 0.03}px ${DISPLAY}`);
      small('RIVAL', W * 0.88 - (W * 0.88 - cx - r * 0.9) * meet, cy + r * 1.5, W * 0.03, VIOLET, 1, `800 ${W * 0.03}px ${DISPLAY}`);
    } else {
      coin(cx, cy, r * (1.3 + 0.15 * Math.exp(-(t - 9) * 5)), t * 3, 1.3);
      shards(t, 9.0, cx, cy, 70); shockwave(t, 9.0, cx, cy);
    }
    ctx.restore();
    slam('STAKE ETCHY', t, 8.0, 10.9, H * 0.2, W * 0.095, { gold: true });
    if (t > 9.1) slam('WINNER TAKES THE POT', t, 9.2, 10.9, H * 0.8, W * 0.055);
    flash(t, 9.0, 0.35, '255,220,160');
  }
  // ---- 11-21: gameplay with captions
  if (win(t, 11.0, 21.4)) {
    const startTick = 900; // course already at speed
    const tick = startTick + Math.round((t - 11.0) * 60);
    advanceGame(tick);
    const a = clamp((t - 11.0) / 0.35) * (1 - clamp((t - 21.0) / 0.4));
    drawGame(t, tick, a);
    const caps: [string, number, string?][] = [['GRAB THE RUNES', 11.2, GOLD], ['STACK x5 COMBOS', 13.0, GOLD], ['DODGE THE MONOLITHS', 15.0, RED], ['SAME COURSE AS YOUR RIVAL', 17.0], ['45 SECONDS. ONE SHOT.', 19.0]];
    for (const [txt, at, col] of caps) {
      if (t < at || t > at + 1.9) continue;
      const p = ease((t - at) / 0.25), o = clamp((t - at - 1.6) / 0.3);
      ctx.save(); ctx.globalAlpha = a * p * (1 - o);
      let size = W * 0.058; ctx.font = `900 ${size}px ${DISPLAY}`;
      const raw = ctx.measureText(txt).width;
      if (raw + size > W * 0.9) { size *= (W * 0.9) / (raw + size); ctx.font = `900 ${size}px ${DISPLAY}`; }
      const tw = ctx.measureText(txt).width + size;
      const y = H * 0.83, x = cx + (1 - p) * -30;
      ctx.fillStyle = 'rgba(7,6,10,.78)'; ctx.beginPath(); ctx.roundRect(x - tw / 2, y - size * 0.85, tw, size * 1.7, size * 0.3); ctx.fill();
      ctx.fillStyle = col ?? INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x, y + 2);
      ctx.restore();
    }
  }
  // ---- 21-25: YOU vs RIVAL score race, win at 24
  if (win(t, 21.0, 25.4)) {
    const a = clamp((t - 21.0) / 0.35) * (1 - clamp((t - 25.0) / 0.4));
    ctx.globalAlpha = a; bg(); ctx.globalAlpha = 1;
    const you = Math.round(2847 * ease((t - 21.3) / 2.6)), rival = Math.round(2610 * ease((t - 21.3) / 2.4));
    const won = t >= 24.0;
    ctx.save(); ctx.globalAlpha = a;
    // vs panels
    const pw = W * 0.4, ph = H * 0.36, py = H * 0.3;
    for (const [i, name, val, col] of [[0, 'YOU', you, TEAL], [1, 'RIVAL', rival, VIOLET]] as const) {
      const x = i === 0 ? W * 0.07 : W * 0.53;
      const highlight = won && i === 0;
      ctx.fillStyle = highlight ? 'rgba(247,179,59,.12)' : 'rgba(255,255,255,.04)';
      ctx.strokeStyle = highlight ? 'rgba(247,179,59,.8)' : 'rgba(255,214,150,.15)'; ctx.lineWidth = highlight ? 4 : 2;
      ctx.beginPath(); ctx.roundRect(x, py, pw, ph, 36); ctx.fill(); ctx.stroke();
      small(name, x + pw / 2, py + ph * 0.2, W * 0.035, col, 1, `800 ${W * 0.035}px ${DISPLAY}`);
      small(String(val), x + pw / 2, py + ph * 0.55, W * 0.1, highlight ? GOLD : INK, won && i === 1 ? 0.45 : 1, `900 ${W * 0.1}px ${DISPLAY}`);
      small('SCORE', x + pw / 2, py + ph * 0.82, W * 0.022, '#a39cb3', 1, `700 ${W * 0.022}px ${BODY}`);
    }
    small('VS', cx, py + ph / 2, W * 0.045, INK, 1, `900 ${W * 0.045}px ${DISPLAY}`);
    ctx.restore();
    if (won) {
      // coin shower
      const r = rand(42);
      for (let i = 0; i < 26; i++) {
        const x0 = r() * W, sp = 500 + r() * 700, ph0 = r() * 6;
        const y = -80 + (t - 24.0) * sp; if (y > H + 80) continue;
        coin(x0, y, W * 0.028, t * 6 + ph0, 0.4);
      }
      slam('TAKE THE POT', t, 24.0, 25.0, H * 0.82, W * 0.1, { gold: true });
      flash(t, 24.0, 0.4, '255,225,170');
      shockwave(t, 24.0, W * 0.27, H * 0.48);
    } else {
      small('SAME COURSE · HIDDEN SCORES', cx, H * 0.82, W * 0.03, '#a39cb3', ease((t - 21.5) / 0.4) * a, `700 ${W * 0.03}px ${BODY}`);
    }
  }
  // ---- 25-30: end card
  if (t >= 25.0) {
    const a = clamp((t - 25.0) / 0.4);
    ctx.globalAlpha = a; bg(); ctx.globalAlpha = 1;
    rays(cx, H * 0.33, t, 0.06 * a);
    runeRing(cx, H * 0.33, W * 0.9, t, 0.65 * a);
    coin(cx, H * 0.33 + Math.sin(t * 1.5) * 6, W * 0.11 * easeBack((t - 25.0) / 0.6), (t - 25) * 1.8);
    ctx.save(); ctx.globalAlpha = ease((t - 25.4) / 0.5);
    ctx.font = `900 ${W * 0.115}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = goldFill(H * 0.6 - 60, H * 0.6 + 60); ctx.shadowColor = 'rgba(247,147,26,.55)'; ctx.shadowBlur = 30;
    ctx.fillText('RUNE RUSH', cx, H * 0.6); ctx.restore();
    small('Stake ETCHY. Outrun your rival. Take the pot.', cx, H * 0.69, W * 0.032, '#d8d0e4', ease((t - 25.9) / 0.5), `600 ${W * 0.032}px ${BODY}`);
    // url pill
    const p = ease((t - 26.4) / 0.5);
    ctx.save(); ctx.globalAlpha = p;
    const pw = W * 0.52, ph = W * 0.095, px = cx - pw / 2, py = H * 0.77;
    const g = ctx.createLinearGradient(px, py, px + pw, py + ph); g.addColorStop(0, '#ffe7a6'); g.addColorStop(0.45, GOLD); g.addColorStop(1, BTC);
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(247,160,40,.6)'; ctx.shadowBlur = 40;
    ctx.beginPath(); ctx.roundRect(px, py + (1 - p) * 30, pw, ph, ph / 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#140d02'; ctx.font = `800 ${W * 0.042}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('runerush.online', cx, py + ph / 2 + (1 - p) * 30 + 2);
    ctx.restore();
    small('Free practice live now', cx, H * 0.905, W * 0.028, TEAL, ease((t - 26.9) / 0.5), `700 ${W * 0.028}px ${BODY}`);
    small('18+ · Play responsibly', cx, H * 0.955, W * 0.02, '#6c6580', ease((t - 27.2) / 0.5), `600 ${W * 0.02}px ${BODY}`);
  }
  ctx.restore();
  // vignette + letterbox grain feel
  const v = ctx.createRadialGradient(cx, cy, W * 0.35, cx, cy, W * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  // final fade out
  if (t > 29.3) { ctx.fillStyle = `rgba(0,0,0,${clamp((t - 29.3) / 0.7)})`; ctx.fillRect(0, 0, W, H); }
}

// ---------------------------------------------------------------- profile picture & banner
function avatar() {
  W = H = 1000; canvas.width = W; canvas.height = H;
  bg();
  const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.55);
  g.addColorStop(0, 'rgba(247,147,26,.35)'); g.addColorStop(1, 'rgba(7,6,10,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // rune ring
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 - Math.PI / 2;
    ctx.font = `${W * 0.06}px serif`; ctx.fillStyle = i % 2 ? 'rgba(247,179,59,.85)' : 'rgba(46,242,201,.75)';
    ctx.shadowColor = i % 2 ? BTC : TEAL; ctx.shadowBlur = 18;
    ctx.fillText(GLYPHS[(i * 5) % GLYPHS.length], W / 2 + Math.cos(a) * W * 0.4, H / 2 + Math.sin(a) * W * 0.4);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(247,179,59,.35)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(W / 2, H / 2, W * 0.335, 0, Math.PI * 2); ctx.stroke();
  coin(W / 2, H / 2, W * 0.27, 0, 0.9, 'ᚱ');
}

function banner() {
  W = 3000; H = 1000; canvas.width = W; canvas.height = H;
  bg();
  // horizon glow + perspective grid
  const cx = W * 0.865, cy = H * 0.47;
  let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, H * 1.2);
  g.addColorStop(0, 'rgba(247,147,26,.30)'); g.addColorStop(0.45, 'rgba(155,107,255,.08)'); g.addColorStop(1, 'rgba(7,6,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(247,179,59,.12)'; ctx.lineWidth = 2;
  const hy = cy + H * 0.08;
  ctx.beginPath(); for (let i = -30; i <= 30; i++) { ctx.moveTo(cx + i * 14, hy); ctx.lineTo(cx + i * W * 0.09, H + 50); } ctx.stroke();
  for (let i = 1; i < 12; i++) { const z = i / 12, y = hy + (H - hy + 50) * z * z; ctx.globalAlpha = z; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // embers
  const r = rand(9);
  for (let i = 0; i < 160; i++) { const x = r() * W, y = r() * H, s = r() * 3 + 1; ctx.fillStyle = `rgba(255,${170 + r() * 60},90,${0.2 + r() * 0.6})`; ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill(); }
  runeRing(cx, cy, H * 1.15, 0.6, 0.9);
  coin(cx, cy, H * 0.19, 0.35, 1);
  // headline (left, clear of the avatar circle which sits bottom-left on X)
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const lx = W * 0.27;
  ctx.font = `900 ${H * 0.11}px ${DISPLAY}`; ctx.fillStyle = INK; ctx.fillText('STAKE ETCHY.', lx, H * 0.33);
  ctx.fillText('OUTRUN YOUR RIVAL.', lx, H * 0.47);
  ctx.fillStyle = goldFill(H * 0.51, H * 0.62); ctx.shadowColor = 'rgba(247,147,26,.5)'; ctx.shadowBlur = 40;
  ctx.fillText('TAKE THE POT.', lx, H * 0.61); ctx.shadowBlur = 0;
  ctx.font = `600 ${H * 0.045}px ${BODY}`; ctx.fillStyle = '#cfc6dd';
  ctx.fillText('1v1 skill duels on Solana  ·  runerush.online', lx, H * 0.74);
}

function articleCover() {
  W = 2500; H = 1000; canvas.width = W; canvas.height = H;
  bg();
  const cx = W * 0.5, cy = H * 0.44;
  let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, H * 1.1);
  g.addColorStop(0, 'rgba(247,147,26,.32)'); g.addColorStop(0.45, 'rgba(155,107,255,.10)'); g.addColorStop(1, 'rgba(7,6,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // warp streaks radiating from the coin
  const r0 = rand(21);
  ctx.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const a = r0() * Math.PI * 2, d0 = H * (0.25 + r0() * 0.9), len = H * (0.05 + r0() * 0.25);
    ctx.strokeStyle = r0() > 0.75 ? `rgba(155,107,255,${0.15 + r0() * 0.4})` : `rgba(255,${180 + r0() * 60},90,${0.12 + r0() * 0.45})`;
    ctx.lineWidth = 1 + r0() * 2.5;
    ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * d0, cy + Math.sin(a) * d0 * 0.75); ctx.lineTo(cx + Math.cos(a) * (d0 + len), cy + Math.sin(a) * (d0 + len) * 0.75); ctx.stroke();
  }
  // perspective floor
  ctx.strokeStyle = 'rgba(247,179,59,.12)'; ctx.lineWidth = 2;
  const hy = H * 0.62;
  ctx.beginPath(); for (let i = -30; i <= 30; i++) { ctx.moveTo(cx + i * 12, hy); ctx.lineTo(cx + i * W * 0.06, H + 40); } ctx.stroke();
  for (let i = 1; i < 10; i++) { const z = i / 10, y = hy + (H - hy + 40) * z * z; ctx.globalAlpha = z; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // sigil ring behind the coin
  ctx.save(); ctx.strokeStyle = 'rgba(247,179,59,.55)'; ctx.lineWidth = 3; ctx.shadowColor = BTC; ctx.shadowBlur = 24;
  const rr = H * 0.3;
  ctx.beginPath(); ctx.arc(cx, cy, rr * 1.12, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); for (let k = 0; k <= 12; k++) { const a = ((k * 5) % 12 / 12) * Math.PI * 2 - Math.PI / 2; const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
  ctx.font = `${H * 0.06}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(255,214,140,.95)';
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2 - Math.PI / 2; ctx.fillText(GLYPHS[(k * 3) % GLYPHS.length], cx + Math.cos(a) * rr * 1.26, cy + Math.sin(a) * rr * 1.26); }
  ctx.restore();
  coin(cx, cy, H * 0.17, 0.3, 1.1);
  // YOU vs RIVAL tags either side
  for (const [x, name, col] of [[W * 0.2, 'YOU', TEAL], [W * 0.8, 'RIVAL', VIOLET]] as const) {
    ctx.save(); ctx.globalAlpha = 0.9;
    ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.shadowColor = col; ctx.shadowBlur = 20;
    ctx.beginPath(); ctx.roundRect(x - H * 0.15, cy - H * 0.07, H * 0.3, H * 0.14, H * 0.07); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = col; ctx.font = `800 ${H * 0.06}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(name, x, cy + 3); ctx.restore();
  }
  // title
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = `900 ${H * 0.085}px ${DISPLAY}`; ctx.fillStyle = INK; ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 30;
  ctx.fillText('TWO PLAYERS. ONE COURSE.', cx, H * 0.86);
  ctx.font = `900 ${H * 0.07}px ${DISPLAY}`; ctx.fillStyle = goldFill(H * 0.88, H * 0.96); ctx.shadowColor = 'rgba(247,147,26,.5)';
  ctx.fillText('WINNER TAKES THE POT.', cx, H * 0.955);
  ctx.shadowBlur = 0;
  // small brand mark top-left
  ctx.textAlign = 'left'; ctx.font = `800 ${H * 0.04}px ${DISPLAY}`; ctx.fillStyle = INK; ctx.fillText('RUNE', W * 0.04, H * 0.09);
  const rw = ctx.measureText('RUNE').width; ctx.fillStyle = GOLD; ctx.fillText('RUSH', W * 0.04 + rw, H * 0.09);
  ctx.textAlign = 'right'; ctx.font = `600 ${H * 0.032}px ${BODY}`; ctx.fillStyle = '#cfc6dd'; ctx.fillText('runerush.online', W * 0.96, H * 0.09);
}


// ---------------------------------------------------------------- $RUNE hype video (20 s, 128 BPM)
const B = 60 / 128, BAR = B * 4;
const CA_ADDR = 'ECdhfYmdaVcAN6H3NCkWMYkf6EZvs6XeEpcXF7SMETCH';
function beatCut(t: number, list: [string, number, { gold?: boolean; color?: string; size?: number }?][], y: number, base: number) {
  for (let i = 0; i < list.length; i++) {
    const [txt, at, o] = list[i]; const end = i + 1 < list.length ? list[i + 1][1] : at + B * 2;
    if (t < at || t >= end) continue;
    const p = (t - at) / 0.12, k = 1.25 - 0.25 * easeBack(p);
    ctx.save(); ctx.font = `900 ${base * (o?.size ?? 1)}px ${DISPLAY}, sans-serif`;
    const fit = Math.min(1, (W * 0.88) / ctx.measureText(txt).width);
    ctx.translate(W / 2, y); ctx.scale(k * fit, k * fit); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.globalAlpha = clamp(p * 2);
    ctx.shadowColor = o?.gold ? 'rgba(247,147,26,.75)' : 'rgba(0,0,0,.7)'; ctx.shadowBlur = base * 0.3;
    ctx.fillStyle = o?.gold ? goldFill(-base / 2, base / 2) : (o?.color ?? INK); ctx.fillText(txt, 0, 0);
    ctx.restore();
  }
}
function chromaShake(t: number, at: number, amt: number) { const f = t - at; if (f < 0 || f > 0.35) return 0; return Math.sin(f * 90) * amt * (1 - f / 0.35); }
function hypeFrame(t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const cx = W / 2, cy = H / 2;
  const drops = [BAR, BAR * 8];
  const inBeat = (t >= BAR && t < BAR * 7) || t >= BAR * 8;
  const bp = ((t % B) / B);
  const pulse = inBeat ? 1 + 0.022 * Math.exp(-bp * 7) : 1;
  const shake = drops.reduce((a, d) => a + chromaShake(t, d, W * 0.012), 0);
  ctx.save(); ctx.translate(cx + shake, cy); ctx.scale(pulse, pulse); ctx.translate(-cx, -cy);

  // ---- bar 0: build. "$RUNE" "IS" "LIVE" on heartbeat
  if (t < BAR + 0.1) {
    bg(); warp(t, t * 0.9, 0.4 + t / BAR);
    beatCut(t, [['THE ARENA', 0.05], ['JUST GOT', B * 1], ['A TOKEN', B * 2], ['⚡', B * 3, { size: 1.6 }]], cy, W * 0.13);
  }
  // ---- bars 1-2: DROP. coin + identity cuts
  if (win(t, BAR, BAR * 3 + 0.2)) {
    const a = 1 - clamp((t - BAR * 3) / 0.2);
    ctx.globalAlpha = a; bg(); ctx.globalAlpha = 1;
    ctx.save(); ctx.globalAlpha = a;
    rays(cx, cy - H * 0.12, t * 2, 0.1);
    runeRing(cx, cy - H * 0.12, W, t * 1.6, 0.85);
    const r = W * 0.15 * easeBack((t - BAR) / 0.35) * (1 + 0.05 * Math.exp(-bp * 6));
    coin(cx, cy - H * 0.12, r, (t - BAR) * 3.2, 1.3, 'ᚱ');
    shards(t, BAR, cx, cy - H * 0.12);
    ctx.restore();
    beatCut(t, [['$RUNE', BAR, { gold: true, size: 1.5 }], ['IS LIVE', BAR + B * 2, { size: 1.2 }], ['ON ETCHY', BAR + B * 4, { gold: true }], ['BITCOIN RUNES', BAR + B * 5], ['SOLANA SPEED', BAR + B * 6, { color: TEAL }], ['PAIRED WITH WBTC', BAR + B * 7, { gold: true, size: 0.85 }]], H * 0.8, W * 0.12);
    flash(t, BAR, 0.5); shockwave(t, BAR, cx, cy - H * 0.12);
    flash(t, BAR + B * 4, 0.25, '255,200,120');
  }
  // ---- bars 3-5: gameplay, hard captions every half bar
  if (win(t, BAR * 3, BAR * 6 + 0.2)) {
    const tick = 900 + Math.round((t - BAR * 3) * 60 * 1.15);
    advanceGame(tick);
    const a = clamp((t - BAR * 3) / 0.15) * (1 - clamp((t - BAR * 6) / 0.2));
    drawGame(t, tick, a);
    const caps: [string, number, string?][] = [['1v1 SKILL DUELS', BAR * 3], ['SAME COURSE', BAR * 3.5, TEAL], ['NO LUCK. NO BOTS.', BAR * 4], ['BEST SCORE WINS', BAR * 4.5, GOLD], ['WINNER', BAR * 5, GOLD], ['TAKES THE POT', BAR * 5.5, GOLD]];
    for (let i = 0; i < caps.length; i++) {
      const [txt, at, col] = caps[i]; const end = i + 1 < caps.length ? caps[i + 1][1] : BAR * 6;
      if (t < at || t >= end) continue;
      const p = ease((t - at) / 0.12);
      ctx.save(); ctx.globalAlpha = a;
      let size = W * 0.075; ctx.font = `900 ${size}px ${DISPLAY}`;
      const raw = ctx.measureText(txt).width; if (raw + size > W * 0.9) { size *= (W * 0.9) / (raw + size); ctx.font = `900 ${size}px ${DISPLAY}`; }
      const tw = ctx.measureText(txt).width + size, y = H * 0.82;
      ctx.translate(cx, y); ctx.scale(1.15 - 0.15 * p, 1.15 - 0.15 * p);
      ctx.fillStyle = 'rgba(7,6,10,.82)'; ctx.beginPath(); ctx.roundRect(-tw / 2, -size * 0.85, tw, size * 1.7, size * 0.3); ctx.fill();
      ctx.fillStyle = col ?? INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, 0, 2);
      ctx.restore();
    }
    for (let k = 0; k < 6; k++) flash(t, BAR * 3 + k * BAR / 2, 0.12, '255,230,190');
  }
  // ---- bar 6: BUILT, NOT PROMISED checklist
  if (win(t, BAR * 6, BAR * 7 + 0.1)) {
    bg();
    const t0 = BAR * 6;
    slam('ALREADY BUILT', t, t0, BAR * 7 - 0.05, H * 0.22, W * 0.1, { gold: true, out: false });
    const items = ['LIVE GAME', 'ON-CHAIN PAYOUTS', 'PHANTOM · METAMASK · EMAIL', 'SERVER-CHECKED SCORES'];
    items.forEach((it, i) => {
      const at = t0 + B * (i * 0.75 + 0.5), p = ease((t - at) / 0.15); if (t < at) return;
      const y = H * (0.4 + i * 0.12);
      ctx.save(); ctx.globalAlpha = p; ctx.translate((1 - p) * -60, 0);
      ctx.fillStyle = 'rgba(46,242,201,.14)'; ctx.strokeStyle = 'rgba(46,242,201,.7)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(W * 0.12, y - W * 0.04, W * 0.08, W * 0.08, 16); ctx.fill(); ctx.stroke();
      small('✓', W * 0.16, y + 2, W * 0.05, TEAL, 1, `900 ${W * 0.05}px ${BODY}`);
      ctx.font = `800 ${W * 0.042}px ${DISPLAY}`; const fs = W * 0.042 * Math.min(1, (W * 0.7) / ctx.measureText(it).width); small(it, W * 0.24, y + 2, fs, INK, 1, `800 ${fs}px ${DISPLAY}`, 'left');
      ctx.restore();
    });
  }
  // ---- bar 7: breakdown + riser
  if (win(t, BAR * 7, BAR * 8 + 0.05)) {
    bg(); const f = (t - BAR * 7) / BAR;
    warp(t, t * (0.5 + f * 2), 0.3 + f * 1.2);
    sigil(t, BAR * 7, BAR * 8 - 0.25, cx, cy);
    beatCut(t, [['ARE YOU', BAR * 7], ['EARLY', BAR * 7 + B * 2, { gold: true, size: 1.6 }], ['?', BAR * 7 + B * 3, { gold: true, size: 2.4 }]], cy, W * 0.12);
  }
  // ---- bars 8+: final drop end card with CA
  if (t >= BAR * 8) {
    const t0 = BAR * 8;
    bg();
    rays(cx, H * 0.27, t * 1.5, 0.08);
    runeRing(cx, H * 0.27, W * 0.95, t * 1.3, 0.75);
    coin(cx, H * 0.27, W * 0.11 * easeBack((t - t0) / 0.4) * (1 + 0.06 * Math.exp(-bp * 6)), (t - t0) * 2.4, 1.2, 'ᚱ');
    shards(t, t0, cx, H * 0.27); flash(t, t0, 0.55); shockwave(t, t0, cx, H * 0.27);
    ctx.save(); const tp = easeBack((t - t0 - 0.1) / 0.35); ctx.globalAlpha = clamp((t - t0) / 0.15);
    ctx.font = `900 ${W * 0.16}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.translate(cx, H * 0.5); ctx.scale(0.7 + 0.3 * tp, 0.7 + 0.3 * tp);
    ctx.fillStyle = goldFill(-80, 80); ctx.shadowColor = 'rgba(247,147,26,.7)'; ctx.shadowBlur = 40; ctx.fillText('$RUNE', 0, 0); ctx.restore();
    small('RUNE / WBTC  ·  LIVE ON ETCHY', cx, H * 0.6, W * 0.032, '#d8d0e4', ease((t - t0 - 0.4) / 0.3), `800 ${W * 0.032}px ${DISPLAY}`);
    // CA box
    const cp = ease((t - t0 - B * 2) / 0.3);
    ctx.save(); ctx.globalAlpha = cp;
    const bw = W * 0.9, bh = W * 0.13, bx = cx - bw / 2, by = H * 0.65 + (1 - cp) * 30;
    ctx.fillStyle = 'rgba(247,179,59,.09)'; ctx.strokeStyle = 'rgba(247,179,59,.75)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 22); ctx.fill(); ctx.stroke();
    small('CA', bx + W * 0.04, by + bh * 0.3, W * 0.024, GOLD, 1, `900 ${W * 0.024}px ${DISPLAY}`, 'left');
    ctx.font = `500 ${W * 0.031}px ${MONO}`; const mw = ctx.measureText(CA_ADDR).width;
    const ms = Math.min(W * 0.031, W * 0.031 * (bw - W * 0.08) / mw);
    small(CA_ADDR, cx, by + bh * 0.66, ms, INK, 1, `500 ${ms}px ${MONO}`);
    ctx.restore();
    // url pill
    const p = ease((t - t0 - B * 4) / 0.35);
    ctx.save(); ctx.globalAlpha = p;
    const pw = W * 0.56, ph = W * 0.095, px = cx - pw / 2, py = H * 0.83 + (1 - p) * 30;
    const g = ctx.createLinearGradient(px, py, px + pw, py + ph); g.addColorStop(0, '#ffe7a6'); g.addColorStop(0.45, GOLD); g.addColorStop(1, BTC);
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(247,160,40,.6)'; ctx.shadowBlur = 36 * (1 + Math.exp(-bp * 5));
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, ph / 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#140d02'; ctx.font = `800 ${W * 0.044}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('runerush.online', cx, py + ph / 2 + 2); ctx.restore();
    small('Play free · 18+ · DYOR', cx, H * 0.965, W * 0.02, '#6c6580', ease((t - t0 - B * 6) / 0.4), `600 ${W * 0.02}px ${BODY}`);
  }
  ctx.restore();
  const v = ctx.createRadialGradient(cx, cy, W * 0.35, cx, cy, W * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (t > 19.4) { ctx.fillStyle = `rgba(0,0,0,${clamp((t - 19.4) / 0.6)})`; ctx.fillRect(0, 0, W, H); }
}
(window as any).hype = (t: number) => { hypeFrame(t); return canvas.toDataURL('image/jpeg', 0.92); };


// ---------------------------------------------------------------- update video (30 s, 128 BPM): $RUNE duels, challenge links, win cards
let winCardImg: HTMLCanvasElement | null = null;
function chip(x: number, y: number, w: number, h: number, text: string, on: boolean, a: number) {
  ctx.save(); ctx.globalAlpha = a;
  if (on) { const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, '#ffe7a6'); g.addColorStop(0.5, GOLD); g.addColorStop(1, BTC); ctx.fillStyle = g; ctx.shadowColor = 'rgba(247,160,40,.6)'; ctx.shadowBlur = 30; }
  else { ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.strokeStyle = 'rgba(247,179,59,.45)'; ctx.lineWidth = 3; }
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill(); if (!on) ctx.stroke(); ctx.shadowBlur = 0;
  ctx.fillStyle = on ? '#140d02' : INK; ctx.font = `800 ${h * 0.42}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + w / 2, y + h / 2 + 2);
  ctx.restore();
}
function label(text: string, t: number, at: number, y: number, color = INK, size = W * 0.034) {
  const p = ease((t - at) / 0.3); if (p <= 0) return;
  small(text, W / 2, y + (1 - p) * 20, size, color, p, `700 ${size}px ${BODY}`);
}
function sectionTag(text: string, t: number, at: number) {
  const p = ease((t - at) / 0.25); if (p <= 0) return;
  ctx.save(); ctx.globalAlpha = p; ctx.font = `800 ${W * 0.026}px ${MONO}`; const tw = ctx.measureText(text).width + W * 0.06;
  ctx.fillStyle = 'rgba(46,242,201,.12)'; ctx.strokeStyle = 'rgba(46,242,201,.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, H * 0.06, tw, W * 0.06, W * 0.03); ctx.fill(); ctx.stroke();
  ctx.fillStyle = TEAL; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, W / 2, H * 0.06 + W * 0.03 + 1); ctx.restore();
}
function updateFrame(t: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const cx = W / 2, cy = H / 2;
  const drops = [BAR, BAR * 14];
  const full = (t >= BAR && t < BAR * 13) || t >= BAR * 14;
  const bp = (t % B) / B;
  const pulse = full ? 1 + 0.018 * Math.exp(-bp * 7) : 1;
  const shake = drops.reduce((a, d) => a + chromaShake(t, d, W * 0.012), 0);
  ctx.save(); ctx.translate(cx + shake, cy); ctx.scale(pulse, pulse); ctx.translate(-cx, -cy);

  // bar 0: build
  if (t < BAR + 0.1) {
    bg(); warp(t, t * 0.9, 0.4 + t / BAR);
    beatCut(t, [['UPDATE', 0.05, { gold: true }], ['JUST', B], ['DROPPED', B * 2], ['⚡', B * 3, { size: 1.6 }]], cy, W * 0.14);
  }
  // bars 1-2: $RUNE is the stake
  if (win(t, BAR, BAR * 3 + 0.15)) {
    bg(); rays(cx, cy - H * 0.13, t * 2, 0.1); runeRing(cx, cy - H * 0.13, W, t * 1.6, 0.85);
    coin(cx, cy - H * 0.13, W * 0.14 * easeBack((t - BAR) / 0.35) * (1 + 0.05 * Math.exp(-bp * 6)), (t - BAR) * 3.2, 1.3, 'ᚱ');
    shards(t, BAR, cx, cy - H * 0.13); flash(t, BAR, 0.5); shockwave(t, BAR, cx, cy - H * 0.13);
    beatCut(t, [['DUELS ARE NOW', BAR, { size: 0.8 }], ['STAKED IN', BAR + B * 2, { size: 0.8 }], ['$RUNE', BAR + B * 4, { gold: true, size: 1.5 }], ['', BAR * 3]], H * 0.8, W * 0.12);
    flash(t, BAR + B * 4, 0.3, '255,200,120');
  }
  // bars 3-5: stake presets + gameplay behind
  if (win(t, BAR * 3, BAR * 6 + 0.15)) {
    const t0 = BAR * 3;
    bg(); const tick = 900 + Math.round((t - t0) * 60 * 1.15); advanceGame(tick); drawGame(t, tick, 0.35);
    ctx.fillStyle = 'rgba(7,6,10,.45)'; ctx.fillRect(0, 0, W, H);
    sectionTag('NEW · 01', t, t0);
    slam('STAKE $RUNE', t, t0 + 0.05, BAR * 6 - 0.1, H * 0.24, W * 0.11, { gold: true, out: false });
    slam('WIN $RUNE', t, t0 + B * 2, BAR * 6 - 0.1, H * 0.36, W * 0.11, { out: false });
    const vals = ['100K', '500K', '1M', '5M', '10M'];
    const sel = Math.min(4, Math.floor(clamp((t - t0 - B * 4) / (B * 1.5), 0, 4.99)));
    const cw = W * 0.16, gap = W * 0.02, tot = cw * 5 + gap * 4;
    vals.forEach((v, i) => { const at = t0 + B * (4 + i * 0.5); const p = ease((t - at) / 0.2); if (p > 0) chip(cx - tot / 2 + i * (cw + gap), H * 0.55 + (1 - p) * 30, cw, W * 0.08, v, i === sel && t > t0 + B * 4, p); });
    label('Pick your stake. Winner takes the pot, paid on-chain.', t, t0 + B * 7, H * 0.7, '#d8d0e4');
    for (let k = 0; k < 3; k++) flash(t, t0 + k * BAR, 0.15, '255,230,190');
  }
  // bars 6-8: challenge links
  if (win(t, BAR * 6, BAR * 9 + 0.15)) {
    const t0 = BAR * 6; bg();
    sectionTag('NEW · 02', t, t0);
    slam('CHALLENGE', t, t0 + 0.05, BAR * 9 - 0.1, H * 0.19, W * 0.11, { gold: true, out: false });
    slam('YOUR RIVALS', t, t0 + B, BAR * 9 - 0.1, H * 0.3, W * 0.09, { out: false });
    // post mock
    const p = easeBack((t - t0 - B * 2) / 0.45); if (p > 0) {
      const pw = W * 0.82, ph = H * 0.42, px = cx - pw / 2, py = H * 0.38 + (1 - p) * 60;
      ctx.save(); ctx.globalAlpha = clamp(p);
      ctx.fillStyle = '#121019'; ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 2; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 40;
      ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 28); ctx.fill(); ctx.shadowBlur = 0; ctx.stroke();
      coin(px + W * 0.07, py + W * 0.07, W * 0.032, 0, 0, 'ᚱ');
      small('You', px + W * 0.12, py + W * 0.055, W * 0.03, INK, 1, `800 ${W * 0.03}px ${BODY}`, 'left');
      small('@rushers · now', px + W * 0.12, py + W * 0.09, W * 0.024, '#7d7590', 1, `600 ${W * 0.024}px ${BODY}`, 'left');
      const lines = ['I just locked in my score on Rune Rush ⚔️', 'Stake 1,000,000 $RUNE and try to beat it.', 'Same course, one run, winner takes the pot.'];
      const shown = Math.floor(clamp((t - t0 - B * 3) / (B * 2), 0, 1) * lines.join('\n').length);
      let left = shown;
      lines.forEach((ln, i) => { const part = ln.slice(0, Math.max(0, left)); left -= ln.length + 1; small(part, px + W * 0.05, py + W * (0.17 + i * 0.05), W * 0.03, INK, 1, `600 ${W * 0.03}px ${BODY}`, 'left'); });
      const lp = ease((t - t0 - B * 5.5) / 0.3);
      if (lp > 0) { ctx.globalAlpha = lp; ctx.fillStyle = 'rgba(247,179,59,.1)'; ctx.strokeStyle = 'rgba(247,179,59,.6)'; ctx.beginPath(); ctx.roundRect(px + W * 0.05, py + ph - W * 0.1, pw - W * 0.1, W * 0.07, 16); ctx.fill(); ctx.stroke();
        small('runerush.online/#/duel/…', px + W * 0.08, py + ph - W * 0.065, W * 0.028, GOLD, lp, `500 ${W * 0.028}px ${MONO}`, 'left'); }
      ctx.restore();
    }
    const bpp = ease((t - t0 - B * 8) / 0.3);
    if (bpp > 0) { chip(cx - W * 0.4, H * 0.835, W * 0.44, W * 0.08, 'Challenge on X', true, bpp); chip(cx + W * 0.07, H * 0.835, W * 0.33, W * 0.08, 'Copy link', false, bpp); }
    label('One tap. Your friends land straight in your duel.', t, t0 + B * 9, H * 0.955, '#d8d0e4', W * 0.028);
  }
  // bars 9-11: win cards
  if (win(t, BAR * 9, BAR * 12 + 0.15)) {
    const t0 = BAR * 9; bg();
    if (!winCardImg) winCardImg = drawCard({ creator: 'A1b2xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx9Rk2', opponent: '8sqBxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx7vB7', winner: '8sqBxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx7vB7', creatorScore: 2610, opponentScore: 2847, prizeUi: '1900000', stakeUi: '1000000' } as any, 'RUNE');
    sectionTag('NEW · 03', t, t0);
    slam('FLEX', t, t0 + 0.05, BAR * 12 - 0.1, H * 0.19, W * 0.13, { gold: true, out: false });
    slam('EVERY WIN', t, t0 + B, BAR * 12 - 0.1, H * 0.31, W * 0.1, { out: false });
    const p = easeBack((t - t0 - B * 2) / 0.5);
    if (p > 0) {
      const cw = W * 0.86, chh = cw * 675 / 1200, tilt = (1 - clamp(p)) * 0.25 + Math.sin(t * 1.4) * 0.012;
      ctx.save(); ctx.translate(cx, H * 0.62); ctx.rotate(-tilt); ctx.scale(0.6 + 0.4 * p, 0.6 + 0.4 * p); ctx.globalAlpha = clamp(p);
      ctx.shadowColor = 'rgba(247,147,26,.45)'; ctx.shadowBlur = 60;
      ctx.beginPath(); ctx.roundRect(-cw / 2, -chh / 2, cw, chh, 24); ctx.clip(); ctx.drawImage(winCardImg, -cw / 2, -chh / 2, cw, chh);
      // sheen
      const sx = ((t - t0) * 0.9 % 2 - 0.5) * cw; const g = ctx.createLinearGradient(sx - 80, 0, sx + 80, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(-cw / 2, -chh / 2, cw, chh);
      ctx.restore();
    }
    label('Win a duel → your win card is ready to post on X.', t, t0 + B * 6, H * 0.93, '#d8d0e4', W * 0.03);
  }
  // bar 12: fast gameplay
  if (win(t, BAR * 12, BAR * 13 + 0.1)) {
    const tick = 1300 + Math.round((t - BAR * 12) * 60 * 1.4); advanceGame(tick); drawGame(t, tick, 1);
    beatCut(t, [['PLAY', BAR * 12, { gold: true }], ['WIN', BAR * 12 + B], ['POST', BAR * 12 + B * 2, { color: TEAL }], ['REPEAT', BAR * 12 + B * 3, { gold: true }]], H * 0.82, W * 0.13);
  }
  // bar 13: breakdown
  if (win(t, BAR * 13, BAR * 14 + 0.05)) {
    bg(); const f = (t - BAR * 13) / BAR; warp(t, t * (0.5 + f * 2), 0.3 + f * 1.2);
    sigil(t, BAR * 13, BAR * 14 - 0.25, cx, cy);
    beatCut(t, [['LIVE', BAR * 13, { gold: true, size: 1.4 }], ['RIGHT', BAR * 13 + B * 2], ['NOW', BAR * 13 + B * 3, { gold: true, size: 1.5 }]], cy, W * 0.13);
  }
  // bars 14+: end card
  if (t >= BAR * 14) {
    const t0 = BAR * 14; bg();
    rays(cx, H * 0.25, t * 1.5, 0.08); runeRing(cx, H * 0.25, W * 0.95, t * 1.3, 0.75);
    coin(cx, H * 0.25, W * 0.1 * easeBack((t - t0) / 0.4) * (1 + 0.06 * Math.exp(-bp * 6)), (t - t0) * 2.4, 1.2, 'ᚱ');
    shards(t, t0, cx, H * 0.25); flash(t, t0, 0.55); shockwave(t, t0, cx, H * 0.25);
    ctx.save(); const tp = easeBack((t - t0 - 0.1) / 0.35); ctx.globalAlpha = clamp((t - t0) / 0.15);
    ctx.font = `900 ${W * 0.15}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.translate(cx, H * 0.46); ctx.scale(0.7 + 0.3 * tp, 0.7 + 0.3 * tp);
    ctx.fillStyle = goldFill(-80, 80); ctx.shadowColor = 'rgba(247,147,26,.7)'; ctx.shadowBlur = 40; ctx.fillText('$RUNE', 0, 0); ctx.restore();
    const feats = ['STAKE $RUNE', 'CHALLENGE LINKS', 'WIN CARDS'];
    feats.forEach((f, i) => { const at = t0 + B * (1 + i * 0.6); const p = ease((t - at) / 0.25); if (p > 0) small('✓ ' + f, cx, H * (0.55 + i * 0.045), W * 0.03, i === 0 ? GOLD : INK, p, `800 ${W * 0.03}px ${DISPLAY}`); });
    const cp = ease((t - t0 - B * 3.5) / 0.3);
    ctx.save(); ctx.globalAlpha = cp;
    const bw = W * 0.9, bh = W * 0.11, bx = cx - bw / 2, by = H * 0.7 + (1 - cp) * 30;
    ctx.fillStyle = 'rgba(247,179,59,.09)'; ctx.strokeStyle = 'rgba(247,179,59,.75)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 20); ctx.fill(); ctx.stroke();
    small('CA', bx + W * 0.04, by + bh * 0.3, W * 0.022, GOLD, 1, `900 ${W * 0.022}px ${DISPLAY}`, 'left');
    ctx.font = `500 ${W * 0.031}px ${MONO}`; const ms = Math.min(W * 0.031, W * 0.031 * (bw - W * 0.08) / ctx.measureText(CA_ADDR).width);
    small(CA_ADDR, cx, by + bh * 0.66, ms, INK, 1, `500 ${ms}px ${MONO}`); ctx.restore();
    const p = ease((t - t0 - B * 5) / 0.35);
    ctx.save(); ctx.globalAlpha = p;
    const pw = W * 0.56, ph = W * 0.09, px = cx - pw / 2, py = H * 0.85 + (1 - p) * 30;
    const g = ctx.createLinearGradient(px, py, px + pw, py + ph); g.addColorStop(0, '#ffe7a6'); g.addColorStop(0.45, GOLD); g.addColorStop(1, BTC);
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(247,160,40,.6)'; ctx.shadowBlur = 36 * (1 + Math.exp(-bp * 5));
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, ph / 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#140d02'; ctx.font = `800 ${W * 0.042}px ${DISPLAY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('runerush.online', cx, py + ph / 2 + 2); ctx.restore();
    small('18+ · Play responsibly · DYOR', cx, H * 0.972, W * 0.019, '#6c6580', ease((t - t0 - B * 7) / 0.4), `600 ${W * 0.019}px ${BODY}`);
  }
  ctx.restore();
  const v = ctx.createRadialGradient(cx, cy, W * 0.35, cx, cy, W * 0.78);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.5)'); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  if (t > 29.4) { ctx.fillStyle = `rgba(0,0,0,${clamp((t - 29.4) / 0.6)})`; ctx.fillRect(0, 0, W, H); }
}
(window as any).update = (t: number) => { updateFrame(t); return canvas.toDataURL('image/jpeg', 0.92); };

// ---------------------------------------------------------------- API for the capture script
(window as any).ready = document.fonts.ready.then(() => Promise.all([
  document.fonts.load(`900 40px ${DISPLAY}`), document.fonts.load(`800 40px ${DISPLAY}`),
  document.fonts.load(`600 40px ${BODY}`), document.fonts.load(`700 40px ${BODY}`), document.fonts.load(`500 40px ${MONO}`),
]));
(window as any).setupVideo = (size = 1080) => { W = H = size; canvas.width = W; canvas.height = H; game = null; fx.length = 0; lastMove = -10; };
(window as any).frame = (t: number) => { videoFrame(t); return canvas.toDataURL('image/jpeg', 0.92); };
(window as any).avatar = () => { avatar(); return canvas.toDataURL('image/png'); };
(window as any).banner = () => { banner(); return canvas.toDataURL('image/png'); };
(window as any).cover = () => { articleCover(); return canvas.toDataURL('image/png'); };
