// Cinematic welcome: warp-speed embers -> a ring of runes draws a sigil ->
// it collapses into a flash and shockwave -> the gold coin appears and the
// title assembles letter by letter. Skippable, plays once per visit.
const GLYPHS = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ'.split('');
const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

export function playIntro(onDone: () => void) {
  const root = document.createElement('div');
  root.className = 'intro';
  root.innerHTML = `
    <canvas></canvas>
    <div class="intro-title">
      <div class="intro-kicker">The Etchy arena presents</div>
      <h1>${'RUNE RUSH'.split('').map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('')}</h1>
      <p>1v1 skill duels · stake $RUNE · winner takes the pot</p>
      <button class="btn btn-gold intro-enter">Enter the arena</button>
    </div>
    <button class="intro-skip">Skip intro →</button>`;
  document.body.append(root);
  document.body.style.overflow = 'hidden';
  const canvas = root.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;
  let w = 0, h = 0, raf = 0, done = false;
  const resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    w = innerWidth; h = innerHeight; canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize(); addEventListener('resize', resize);

  const stars = Array.from({ length: 420 }, () => ({ a: Math.random() * Math.PI * 2, r: Math.random(), z: Math.random(), c: Math.random() }));
  const shards = Array.from({ length: 90 }, () => ({ a: Math.random() * Math.PI * 2, v: 2 + Math.random() * 9, s: 1 + Math.random() * 3 }));
  const t0 = performance.now();

  const finish = () => {
    if (done) return; done = true;
    root.classList.add('leaving');
    try { sessionStorage.setItem('rr_intro', '1'); } catch {}
    setTimeout(() => { cancelAnimationFrame(raf); removeEventListener('resize', resize); root.remove(); document.body.style.overflow = ''; }, 900);
    onDone();
  };
  (root.querySelector('.intro-enter') as HTMLButtonElement).onclick = finish;
  (root.querySelector('.intro-skip') as HTMLButtonElement).onclick = finish;
  addEventListener('keydown', function k(e) { if (e.key === 'Escape' || e.key === 'Enter') { removeEventListener('keydown', k); finish(); } });

  const frame = (now: number) => {
    const t = (now - t0) / 1000;
    const cx = w / 2, cy = h / 2, R = Math.min(w, h);
    ctx.fillStyle = 'rgba(5,4,9,0.35)'; ctx.fillRect(0, 0, w, h); // motion trails

    // 1) warp tunnel (0 - 2.4s), slows down after
    const warp = t < 2.2 ? 1 : Math.max(0.08, 1 - (t - 2.2) * 0.9);
    for (const s of stars) {
      s.z -= 0.012 * warp * (0.6 + s.c);
      if (s.z <= 0.02) { s.z = 1; s.a = Math.random() * Math.PI * 2; s.r = Math.random(); }
      const k = 1 / s.z, len = 8 * warp * k;
      const x = cx + Math.cos(s.a) * s.r * R * 0.08 * k, y = cy + Math.sin(s.a) * s.r * R * 0.08 * k;
      ctx.strokeStyle = s.c > 0.7 ? `rgba(155,107,255,${0.15 + (1 - s.z) * 0.6})` : `rgba(255,${180 + s.c * 60},90,${0.15 + (1 - s.z) * 0.7})`;
      ctx.lineWidth = Math.max(0.5, (1 - s.z) * 2.2);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(s.a) * len, y + Math.sin(s.a) * len); ctx.stroke();
    }

    // 2) rune ring + sigil (1.2 - 3.4s)
    const ringIn = ease((t - 1.2) / 0.9), collapse = ease((t - 3.0) / 0.45);
    if (t > 1.2 && t < 3.5) {
      const n = 12, rr = R * 0.3 * (1 - collapse * 0.97);
      const spin = t * (2.2 - ringIn * 1.6);
      const pts = Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + spin;
        return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr] as const;
      });
      // sigil: star polygon drawn progressively
      const draw = ease((t - 1.8) / 1.0);
      ctx.strokeStyle = `rgba(247,179,59,${0.75 * ringIn})`; ctx.lineWidth = 1.4;
      ctx.shadowColor = '#f7931a'; ctx.shadowBlur = 18;
      ctx.beginPath();
      const steps = Math.floor(n * draw);
      for (let i = 0; i <= steps; i++) { const p = pts[(i * 5) % n]; i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, rr * 1.12, 0, Math.PI * 2 * draw); ctx.stroke();
      ctx.font = `${Math.max(16, R * 0.045)}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      pts.forEach((p, i) => {
        ctx.fillStyle = `rgba(255,${200 - i * 4},120,${ringIn})`;
        ctx.fillText(GLYPHS[(i * 3) % GLYPHS.length], p[0], p[1]);
      });
      ctx.shadowBlur = 0;
    }

    // 3) flash + shockwave (3.4s)
    const fl = t - 3.4;
    if (fl > 0 && fl < 1.6) {
      const a = Math.max(0, 1 - fl * 1.6);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.9);
      g.addColorStop(0, `rgba(255,245,215,${a})`); g.addColorStop(0.3, `rgba(247,147,26,${a * 0.6})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = `rgba(255,220,150,${Math.max(0, 1 - fl)})`; ctx.lineWidth = 3 * (1 - fl / 1.6) + 0.5;
      ctx.beginPath(); ctx.arc(cx, cy, ease(fl / 1.4) * R * 0.9, 0, Math.PI * 2); ctx.stroke();
      for (const s of shards) {
        const d = fl * s.v * 60;
        ctx.fillStyle = `rgba(255,${190 + s.v * 6},100,${Math.max(0, 1 - fl * 0.8)})`;
        ctx.beginPath(); ctx.arc(cx + Math.cos(s.a) * d, cy + Math.sin(s.a) * d, s.s, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 4) coin (from 3.4s), rises to sit above title
    if (t > 3.4) {
      const k = ease((t - 3.4) / 0.9), lift = ease((t - 4.3) / 0.9);
      const coinR = Math.min(90, R * 0.1) * (0.3 + 0.7 * k);
      const y = cy - lift * Math.min(h * 0.24, 190);
      const spin = Math.cos((t - 3.4) * 1.6);
      const cw = Math.max(3, Math.abs(spin) * coinR);
      ctx.save(); ctx.translate(cx, y + Math.sin(t * 1.3) * 5); ctx.globalAlpha = k;
      ctx.shadowColor = 'rgba(247,147,26,1)'; ctx.shadowBlur = 70;
      ctx.fillStyle = '#8a4500'; ctx.beginPath(); ctx.ellipse(spin > 0 ? 4 : -4, 0, cw, coinR, 0, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createLinearGradient(-coinR, -coinR, coinR, coinR);
      g.addColorStop(0, '#fff2c2'); g.addColorStop(0.4, '#f7b33b'); g.addColorStop(0.75, '#f7931a'); g.addColorStop(1, '#9c4f00');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, cw, coinR, 0, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      if (cw > 10) { ctx.scale(Math.abs(spin), 1); ctx.fillStyle = 'rgba(60,25,0,.85)'; ctx.font = `900 ${coinR}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(spin > 0 ? 'ᚱ' : '₿', 0, coinR * 0.06); }
      ctx.restore();
      // light rays
      ctx.save(); ctx.translate(cx, y); ctx.rotate(t * 0.15); ctx.globalAlpha = 0.07 * k;
      for (let i = 0; i < 12; i++) { ctx.rotate(Math.PI / 6); ctx.fillStyle = '#f7b33b'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R, -R * 0.06); ctx.lineTo(R, R * 0.06); ctx.fill(); }
      ctx.restore();
    }
    if (t > 4.4) root.classList.add('show-title');
    raf = requestAnimationFrame(frame);
  };
  ctx.fillStyle = '#050409'; ctx.fillRect(0, 0, w, h);
  raf = requestAnimationFrame(frame);
}
