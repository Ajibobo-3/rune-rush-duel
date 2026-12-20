// Home page animation: a 3D ring of glowing runes orbiting a spinning
// Bitcoin-orange coin, with rising embers and a perspective light grid.
// Performance: every glow is pre-rendered once into a sprite, so each frame
// is plain drawImage calls (no per-frame shadowBlur), and the loop pauses
// when the hero is off-screen or the tab is hidden.
const GLYPHS = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ'.split('');
const SPRITE = 64; // px, glyph sprite size (glow included)

function glyphSprite(ch: string, rgb: number[]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const x = c.getContext('2d')!;
  x.font = `${SPRITE * 0.48}px serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = `rgba(${rgb.join(',')},1)`; x.shadowBlur = SPRITE * 0.2;
  x.fillStyle = `rgb(${rgb.join(',')})`;
  x.fillText(ch, SPRITE / 2, SPRITE / 2);
  x.fillText(ch, SPRITE / 2, SPRITE / 2); // second pass = stronger glow
  return c;
}

function glowSprite(size: number, stops: [number, string][]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g; x.fillRect(0, 0, size, size);
  return c;
}

export function startHero(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d')!;
  let w = 0, h = 0, raf = 0, mx = 0, my = 0, visible = true, running = false;
  const resize = () => {
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);
  const onMove = (e: PointerEvent) => { mx = e.clientX / w - 0.5; my = e.clientY / h - 0.5; };
  window.addEventListener('pointermove', onMove, { passive: true });

  const rings = [
    { n: 24, r: 0.42, speed: 0.12, tilt: 1.15, size: 26, color: [247, 179, 59] },
    { n: 16, r: 0.3, speed: -0.2, tilt: 1.25, size: 20, color: [155, 107, 255] },
    { n: 34, r: 0.58, speed: 0.06, tilt: 1.05, size: 16, color: [46, 242, 201] },
  ];
  const sprites = rings.map((ring, ri) => Array.from({ length: ring.n }, (_, i) => glyphSprite(GLYPHS[(i * 7 + ri * 3) % GLYPHS.length], ring.color)));
  const backGlow = glowSprite(512, [[0, 'rgba(247,147,26,0.22)'], [0.4, 'rgba(155,107,255,0.08)'], [1, 'rgba(7,6,10,0)']]);
  const coinGlow = glowSprite(256, [[0, 'rgba(247,147,26,0.85)'], [0.35, 'rgba(247,147,26,0.35)'], [1, 'rgba(247,147,26,0)']]);
  const ember = glowSprite(16, [[0, 'rgba(255,210,120,1)'], [0.4, 'rgba(255,170,80,0.6)'], [1, 'rgba(255,150,60,0)']]);

  const embers = Array.from({ length: 90 }, () => ({
    x: Math.random(), y: Math.random(), v: 0.0006 + Math.random() * 0.0018, s: Math.random() * 6 + 3, p: Math.random() * 6.28,
  }));
  let cmx = 0, cmy = 0;
  type P = { x: number; y: number; z: number; img: HTMLCanvasElement; size: number };
  const pts: P[] = [];

  const draw = (ms: number) => {
    if (!running) return;
    const t = ms / 1000;
    cmx += (mx - cmx) * 0.04; cmy += (my - cmy) * 0.04;
    ctx.clearRect(0, 0, w, h);
    const wide = w > 980;
    const cx = (wide ? w * 0.78 : w / 2) + cmx * 40, cy = h * (wide ? 0.5 : 0.42) + cmy * 30;
    const R = wide ? Math.min(w * 0.5, h * 1.1) : Math.min(w, h * 1.4);
    const dim = wide ? 1 : 0.35;

    ctx.globalAlpha = 1;
    ctx.drawImage(backGlow, cx - R * 0.7, cy - R * 0.7, R * 1.4, R * 1.4);

    ctx.strokeStyle = 'rgba(247,179,59,0.10)'; ctx.lineWidth = 1;
    const hy = cy + R * 0.12;
    ctx.beginPath();
    for (let i = -14; i <= 14; i++) { ctx.moveTo(cx + i * 8, hy); ctx.lineTo(cx + i * w * 0.18, h + 40); }
    ctx.stroke();
    const off = (t * 0.35) % 1;
    for (let i = 0; i < 14; i++) {
      const z = (i + off) / 14, y = hy + (h - hy + 40) * z * z;
      ctx.globalAlpha = z; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    pts.length = 0;
    rings.forEach((ring, ri) => {
      const tilt = Math.cos(ring.tilt + cmy * 0.3) * 0.35;
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * Math.PI * 2 + t * ring.speed;
        const z = Math.sin(a) * ring.r * R;
        pts.push({ x: cx + Math.cos(a) * ring.r * R + cmx * z * 0.08, y: cy + z * tilt + Math.sin(t * 0.8 + i + ri) * 6, z, img: sprites[ri][i], size: ring.size });
      }
    });
    pts.sort((a, b) => a.z - b.z);
    const depthMax = R * 0.6;
    const drawPt = (p: P) => {
      const depth = (p.z / depthMax + 1) / 2;
      const s = p.size * (0.55 + depth * 0.8) * 2.4;
      ctx.globalAlpha = (0.25 + depth * 0.75) * dim;
      ctx.drawImage(p.img, p.x - s / 2, p.y - s / 2, s, s);
    };
    let i = 0;
    for (; i < pts.length && pts[i].z < 0; i++) drawPt(pts[i]);

    const coinR = Math.min(110, R * 0.11);
    const spin = Math.cos(t * 1.4), cw = Math.max(Math.abs(spin) * coinR, 3);
    const bob = Math.sin(t * 1.2) * 8;
    ctx.globalAlpha = dim;
    ctx.drawImage(coinGlow, cx - coinR * 2.4, cy + bob - coinR * 2.4, coinR * 4.8, coinR * 4.8);
    ctx.save();
    ctx.translate(cx, cy + bob);
    ctx.fillStyle = '#8a4500';
    ctx.beginPath(); ctx.ellipse(spin > 0 ? 5 : -5, 0, Math.max(cw, 6), coinR, 0, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createLinearGradient(-coinR, -coinR, coinR, coinR);
    g.addColorStop(0, '#fff0b8'); g.addColorStop(0.35, '#f7b33b'); g.addColorStop(0.7, '#f7931a'); g.addColorStop(1, '#a35400');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, cw, coinR, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,200,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, Math.max(cw * 0.82, 2), coinR * 0.82, 0, 0, Math.PI * 2); ctx.stroke();
    if (cw > 12) {
      ctx.save(); ctx.scale(Math.abs(spin), 1);
      ctx.fillStyle = 'rgba(60,25,0,0.85)'; ctx.font = `900 ${coinR * 1.05}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(spin > 0 ? 'ᚱ' : '₿', 0, coinR * 0.06);
      ctx.restore();
    }
    ctx.restore();

    for (; i < pts.length; i++) drawPt(pts[i]);

    ctx.globalCompositeOperation = 'lighter';
    for (const e of embers) {
      e.y -= e.v; if (e.y < -0.05) { e.y = 1.05; e.x = Math.random(); }
      ctx.globalAlpha = Math.min(1, (1 - e.y) * 1.4) * (0.5 + 0.5 * Math.sin(t * 3 + e.p)) * 0.8;
      ctx.drawImage(ember, e.x * w + Math.sin(t + e.p) * 14 - e.s / 2, e.y * h - e.s / 2, e.s, e.s);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(draw);
  };

  const update = () => {
    const should = visible && !document.hidden;
    if (should && !running) { running = true; raf = requestAnimationFrame(draw); }
    else if (!should && running) { running = false; cancelAnimationFrame(raf); }
  };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; update(); });
  io.observe(canvas);
  document.addEventListener('visibilitychange', update);
  update();
  return () => {
    running = false; cancelAnimationFrame(raf); io.disconnect();
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('resize', resize); window.removeEventListener('pointermove', onMove);
  };
}
