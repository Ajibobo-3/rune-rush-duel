import {
  createGame, step, speedAt, multiplier, LANES, PLAYER_Y, RUN_TICKS, TICK_RATE, MIN_INPUT_GAP,
  type GameState, type InputEvent, type Move,
} from '../shared/game.js';

interface Particle { x: number; y: number; vx: number; vy: number; life: number; c: string; s: number }
interface Floater { x: number; y: number; text: string; life: number; c: string }

export interface RunOptions {
  canvas: HTMLCanvasElement;
  seed: string;
  autopilot?: boolean; // home page demo
  hud?: boolean;
  onEnd?: (inputs: InputEvent[], s: GameState) => void;
}

/** Picks a lane like a decent player would. Used only for the home-page demo. */
function botMove(s: GameState): Move | undefined {
  const near = s.entities.filter((e) => e.y > 560 && e.y < PLAYER_Y);
  const val = (l: number) => near.reduce((v, e) => v + (e.lane !== l ? 0 : e.kind === 'block' ? -10 : e.kind === 'gem' ? 3 : 1), 0);
  let best = s.lane, bv = val(s.lane);
  for (const l of [s.lane - 1, s.lane + 1]) if (l >= 0 && l < LANES && val(l) > bv) { bv = val(l); best = l; }
  return best < s.lane ? 'L' : best > s.lane ? 'R' : undefined;
}

export function drawSprite(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, kind: string, t: number) {
  if (kind === 'block') {
    const bw = size * 1.5, bh = size * 1.9;
    const g = ctx.createLinearGradient(x, y - bh, x, y);
    g.addColorStop(0, '#2a1830'); g.addColorStop(1, '#0d0712');
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(255,77,109,.9)'; ctx.shadowBlur = size * 0.6;
    ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh, bw, bh, size * 0.15); ctx.fill();
    ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,77,109,.85)'; ctx.lineWidth = Math.max(1, size * 0.06); ctx.stroke();
    ctx.fillStyle = 'rgba(255,77,109,.9)'; ctx.font = `${size * 0.9}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('ᛉ', x, y - bh / 2);
  } else if (kind === 'gem') {
    const r = size * 0.7, sp = t * 4;
    ctx.save(); ctx.translate(x, y - r); ctx.scale(Math.cos(sp) * 0.4 + 0.8, 1);
    ctx.shadowColor = '#b48cff'; ctx.shadowBlur = size;
    ctx.fillStyle = '#c9a8ff';
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.8, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.8, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r * 0.3, 0); ctx.lineTo(0, r * 0.2); ctx.closePath(); ctx.fill();
    ctx.restore(); ctx.shadowBlur = 0;
  } else {
    const r = size * 0.55, sp = Math.cos(t * 3 + x);
    ctx.save(); ctx.translate(x, y - r * 1.1); ctx.scale(Math.abs(sp) * 0.7 + 0.3, 1);
    ctx.shadowColor = '#f7931a'; ctx.shadowBlur = size * 0.8;
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
    g.addColorStop(0, '#fff0b8'); g.addColorStop(0.5, '#f7b33b'); g.addColorStop(1, '#b85f00');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(70,30,0,.8)'; ctx.font = `900 ${r * 1.2}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('ᚱ', 0, r * 0.05); ctx.restore();
  }
}


export function runGame(o: RunOptions) {
  const { canvas } = o;
  const ctx = canvas.getContext('2d')!;
  let s = createGame(o.seed);
  const inputs: InputEvent[] = [];
  let pending: Move | undefined;
  let lastInputTick = -MIN_INPUT_GAP;
  let acc = 0, last = performance.now(), raf = 0, ended = false, shake = 0, flash = 0;
  let laneVis = s.lane;
  const particles: Particle[] = [];
  const floaters: Floater[] = [];
  const stars = Array.from({ length: 120 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() }));
  let w = 0, h = 0, dpr = 1;

  const resize = () => {
    dpr = Math.min(o.autopilot ? 1.25 : 2, window.devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  let onScreen = true;
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; });
  io.observe(canvas);

  const press = (m: Move) => { if (!o.autopilot && !s.done) pending = m; };
  const onKey = (e: KeyboardEvent) => {
    if (['ArrowLeft', 'a', 'A'].includes(e.key)) { press('L'); e.preventDefault(); }
    if (['ArrowRight', 'd', 'D'].includes(e.key)) { press('R'); e.preventDefault(); }
  };
  const onPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    press(e.clientX - r.left < r.width / 2 ? 'L' : 'R');
  };
  if (!o.autopilot) { window.addEventListener('keydown', onKey); canvas.addEventListener('pointerdown', onPointer); }

  // projection: world y (0..1000) -> depth 0 (horizon) .. 1 (bottom)
  const horizon = () => h * 0.2;
  const proj = (y: number) => { const z = Math.max(0, y / 1000); return z * z * 0.85 + z * 0.15; };
  const laneX = (lane: number, d: number) => w / 2 + (lane - 1) * (w * 0.3) * (0.12 + d * 0.88);
  const scrY = (d: number) => horizon() + (h * 1.02 - horizon()) * d;

  function burst(x: number, y: number, c: string, n: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 5;
      particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, life: 1, c, s: 1.5 + Math.random() * 3 });
    }
  }

  function tick() {
    let move: Move | undefined;
    if (o.autopilot) move = s.tick - lastInputTick >= 8 ? botMove(s) : undefined;
    else if (pending && s.tick - lastInputTick >= MIN_INPUT_GAP) { move = pending; pending = undefined; }
    if (move) { lastInputTick = s.tick; if (!o.autopilot) inputs.push({ t: s.tick, a: move }); }
    step(s, move);
    for (const ev of s.events) {
      const d = proj(PLAYER_Y), x = laneX(ev.lane, d), y = scrY(d);
      if (ev.type === 'hit') { shake = 14; flash = 1; burst(x, y, '#ff4d6d', 30); floaters.push({ x, y: y - 30, text: 'HIT', life: 1, c: '#ff4d6d' }); }
      else {
        const c = ev.type === 'gem' ? '#b48cff' : '#f7b33b';
        burst(x, y, c, ev.type === 'gem' ? 40 : 16);
        floaters.push({ x, y: y - 40, text: `+${ev.points}`, life: 1, c });
      }
    }
  }

  function render(alpha: number, ms: number) {
    const t = ms / 1000;
    ctx.save();
    if (shake > 0) { ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.86; if (shake < 0.5) shake = 0; }
    // sky
    let g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#0b0814'); g.addColorStop(0.35, '#150c22'); g.addColorStop(1, '#05040a');
    ctx.fillStyle = g; ctx.fillRect(-20, -20, w + 40, h + 40);
    const speed = speedAt(s.tick);
    for (const st of stars) {
      st.y += 0.0006 * st.z * speed * 0.1; if (st.y > 1) st.y = 0;
      ctx.fillStyle = `rgba(255,230,200,${0.15 + st.z * 0.5})`; ctx.fillRect(st.x * w, st.y * horizon() * 1.2, st.z * 1.6, st.z * 1.6);
    }
    // sun
    const hy = horizon();
    g = ctx.createRadialGradient(w / 2, hy, 0, w / 2, hy, w * 0.6);
    g.addColorStop(0, 'rgba(247,147,26,.55)'); g.addColorStop(0.3, 'rgba(155,107,255,.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // road
    ctx.fillStyle = 'rgba(16,11,26,.92)';
    ctx.beginPath(); ctx.moveTo(laneX(-0.5, 0), hy); ctx.lineTo(laneX(2.5, 0), hy); ctx.lineTo(laneX(2.5, 1.05), scrY(1.05)); ctx.lineTo(laneX(-0.5, 1.05), scrY(1.05)); ctx.closePath(); ctx.fill();
    // lane rails
    for (const l of [-0.5, 0.5, 1.5, 2.5]) {
      const edge = l === -0.5 || l === 2.5;
      ctx.strokeStyle = edge ? 'rgba(247,179,59,.7)' : 'rgba(155,107,255,.28)'; ctx.lineWidth = edge ? 2 : 1;
      ctx.shadowColor = edge ? '#f7931a' : 'transparent'; ctx.shadowBlur = edge ? 12 : 0;
      ctx.beginPath(); ctx.moveTo(laneX(l, 0), hy); ctx.lineTo(laneX(l, 1.05), scrY(1.05)); ctx.stroke();
    }
    ctx.shadowBlur = 0;
    // moving cross lines
    const phase = ((s.tick + alpha) * speed / 120) % 1;
    for (let i = 0; i < 12; i++) {
      const wy = ((i + phase) / 12) * 1000, d = proj(wy);
      ctx.strokeStyle = `rgba(247,179,59,${0.04 + d * 0.12})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(laneX(-0.5, d), scrY(d)); ctx.lineTo(laneX(2.5, d), scrY(d)); ctx.stroke();
    }
    // entities (far first)
    const ents = [...s.entities].sort((a, b) => a.y - b.y);
    for (const e of ents) {
      const y = e.y + speed * alpha;
      if (y < 0) continue;
      const d = proj(y);
      ctx.globalAlpha = Math.min(1, d * 4);
      drawSprite(ctx, laneX(e.lane, d), scrY(d), 10 + d * w * 0.09, e.kind, t);
      ctx.globalAlpha = 1;
    }
    // player
    laneVis += (s.lane - laneVis) * 0.35;
    const pd = proj(PLAYER_Y), px = laneX(laneVis, pd), py = scrY(pd), ps = 10 + pd * w * 0.09;
    const blink = s.invuln > 0 && Math.floor(s.invuln / 5) % 2 === 0;
    if (!blink) {
      ctx.save(); ctx.translate(px, py - ps * 0.5);
      ctx.shadowColor = '#2ef2c9'; ctx.shadowBlur = 30;
      g = ctx.createLinearGradient(0, -ps, 0, ps * 0.4);
      g.addColorStop(0, '#e9fffa'); g.addColorStop(0.5, '#2ef2c9'); g.addColorStop(1, '#0b6b5a');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, -ps * 0.9); ctx.lineTo(ps * 0.55, ps * 0.35); ctx.lineTo(0, ps * 0.15); ctx.lineTo(-ps * 0.55, ps * 0.35); ctx.closePath(); ctx.fill();
      ctx.shadowBlur = 0;
      // thruster
      ctx.fillStyle = `rgba(247,179,59,${0.6 + Math.random() * 0.4})`;
      ctx.beginPath(); ctx.moveTo(-ps * 0.16, ps * 0.25); ctx.lineTo(0, ps * (0.6 + Math.random() * 0.3)); ctx.lineTo(ps * 0.16, ps * 0.25); ctx.fill();
      ctx.restore();
    }
    // particles
    for (const p of particles) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= 0.025;
      ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
    for (const f of floaters) {
      f.y -= 1.2; f.life -= 0.02;
      ctx.globalAlpha = Math.max(0, f.life); ctx.fillStyle = f.c; ctx.font = `800 ${Math.max(16, w * 0.04)}px Unbounded, sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(f.text, f.x, f.y);
    }
    for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].life <= 0) floaters.splice(i, 1);
    ctx.globalAlpha = 1;
    if (flash > 0) { ctx.fillStyle = `rgba(255,77,109,${flash * 0.25})`; ctx.fillRect(0, 0, w, h); flash *= 0.85; }
    ctx.restore();

    if (o.hud !== false) {
      const pad = Math.max(14, w * 0.035), fs = Math.max(13, w * 0.028);
      ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(163,156,179,.9)'; ctx.font = `600 ${fs * 0.75}px Manrope, sans-serif`;
      ctx.fillText('SCORE', pad, pad);
      ctx.fillStyle = '#fff'; ctx.font = `900 ${fs * 2}px Unbounded, sans-serif`; ctx.fillText(String(s.score), pad, pad + fs);
      const m = multiplier(s.combo);
      if (m > 1) { ctx.fillStyle = '#f7b33b'; ctx.font = `800 ${fs}px Unbounded, sans-serif`; ctx.fillText(`x${m} COMBO`, pad, pad + fs * 3.3); }
      ctx.textAlign = 'right';
      ctx.font = `${fs * 1.3}px serif`; ctx.fillStyle = '#ff4d6d';
      ctx.fillText('♥'.repeat(Math.max(0, s.lives)) + '♡'.repeat(Math.max(0, 3 - s.lives)), w - pad, pad);
      ctx.fillStyle = '#fff'; ctx.font = `700 ${fs}px "JetBrains Mono", monospace`;
      ctx.fillText(`${Math.max(0, Math.ceil((RUN_TICKS - s.tick) / TICK_RATE))}s`, w - pad, pad + fs * 1.8);
      // time bar
      const prog = s.tick / RUN_TICKS;
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(0, h - 4, w, 4);
      g = ctx.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#2ef2c9'); g.addColorStop(1, '#f7b33b');
      ctx.fillStyle = g; ctx.fillRect(0, h - 4, w * prog, 4);
    }
  }

  const loop = (ms: number) => {
    if (!onScreen || document.hidden) { last = ms; raf = requestAnimationFrame(loop); return; }
    const dt = Math.min(250, ms - last); last = ms;
    acc += dt;
    const stepMs = 1000 / TICK_RATE;
    while (acc >= stepMs && !s.done) { tick(); acc -= stepMs; }
    render(s.done ? 0 : acc / stepMs, ms);
    if (s.done && !ended) {
      ended = true;
      if (o.autopilot) { setTimeout(() => { s = createGame(Math.random().toString(36)); ended = false; lastInputTick = -10; }, 1200); }
      else o.onEnd?.(inputs, s);
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame((ms) => { last = ms; loop(ms); });

  return {
    stop() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); window.removeEventListener('keydown', onKey); canvas.removeEventListener('pointerdown', onPointer); },
    state: () => s,
  };
}
