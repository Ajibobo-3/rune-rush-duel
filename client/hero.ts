// Home page animation: a 3D ring of glowing runes orbiting a spinning
// Bitcoin-orange coin, with rising embers and a perspective light grid.
const GLYPHS = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ'.split('');

export function startHero(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d')!;
  let w = 0, h = 0, dpr = 1, raf = 0, mx = 0, my = 0;
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);
  const onMove = (e: PointerEvent) => { mx = e.clientX / w - 0.5; my = e.clientY / h - 0.5; };
  window.addEventListener('pointermove', onMove);

  const rings = [
    { n: 24, r: 0.42, speed: 0.12, tilt: 1.15, size: 26, color: [247, 179, 59] },
    { n: 16, r: 0.3, speed: -0.2, tilt: 1.25, size: 20, color: [155, 107, 255] },
    { n: 34, r: 0.58, speed: 0.06, tilt: 1.05, size: 16, color: [46, 242, 201] },
  ];
  const embers = Array.from({ length: 140 }, () => ({
    x: Math.random(), y: Math.random(), v: 0.0006 + Math.random() * 0.0018, s: Math.random() * 2 + 0.4, p: Math.random() * 6.28,
  }));
  let cmx = 0, cmy = 0;

  const draw = (ms: number) => {
    const t = ms / 1000;
    cmx += (mx - cmx) * 0.04; cmy += (my - cmy) * 0.04;
    ctx.clearRect(0, 0, w, h);
    const wide = w > 980;
    const cx = (wide ? w * 0.72 : w / 2) + cmx * 40, cy = h * (wide ? 0.5 : 0.42) + cmy * 30;
    const R = wide ? Math.min(w * 0.62, h * 1.25) : Math.min(w, h * 1.4);
    ctx.globalAlpha = 1;

    // backdrop glow
    let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.7);
    g.addColorStop(0, 'rgba(247,147,26,0.22)'); g.addColorStop(0.4, 'rgba(155,107,255,0.08)'); g.addColorStop(1, 'rgba(7,6,10,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);

    // perspective floor grid
    ctx.save();
    ctx.strokeStyle = 'rgba(247,179,59,0.10)'; ctx.lineWidth = 1;
    const hy = cy + R * 0.12;
    for (let i = -14; i <= 14; i++) {
      ctx.beginPath(); ctx.moveTo(cx + i * 8, hy); ctx.lineTo(cx + i * w * 0.18, h + 40); ctx.stroke();
    }
    const off = (t * 0.35) % 1;
    for (let i = 0; i < 14; i++) {
      const z = (i + off) / 14; const y = hy + (h - hy + 40) * z * z;
      ctx.globalAlpha = z; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.restore();

    // collect ring points for depth sort
    type P = { x: number; y: number; z: number; ch: string; size: number; c: number[] };
    const pts: P[] = [];
    for (const [ri, ring] of rings.entries()) {
      for (let i = 0; i < ring.n; i++) {
        const a = (i / ring.n) * Math.PI * 2 + t * ring.speed;
        const x = Math.cos(a) * ring.r * R;
        const z = Math.sin(a) * ring.r * R;
        const tilt = ring.tilt + cmy * 0.3;
        const y = z * Math.cos(tilt) * 0.35 + Math.sin(t * 0.8 + i + ri) * 6;
        pts.push({ x: cx + x + cmx * z * 0.08, y: cy + y, z, ch: GLYPHS[(i * 7 + ri * 3) % GLYPHS.length], size: ring.size, c: ring.color });
      }
    }
    pts.sort((a, b) => a.z - b.z);
    const back = pts.filter((p) => p.z < 0), front = pts.filter((p) => p.z >= 0);
    const drawPts = (list: P[]) => {
      for (const p of list) {
        const depth = (p.z / (R * 0.6) + 1) / 2; // 0 back .. 1 front
        const s = p.size * (0.55 + depth * 0.8);
        ctx.font = `${s}px serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.shadowColor = `rgba(${p.c.join(',')},0.9)`; ctx.shadowBlur = 8 + depth * 18;
        ctx.fillStyle = `rgba(${p.c.join(',')},${0.25 + depth * 0.75})`;
        ctx.fillText(p.ch, p.x, p.y);
      }
      ctx.shadowBlur = 0;
    };
    if (!wide) ctx.globalAlpha = 0.35;
    drawPts(back);

    // central coin (spins on Y axis)
    const coinR = Math.min(110, R * 0.11);
    const spin = Math.cos(t * 1.4);
    const cw = Math.abs(spin) * coinR;
    ctx.save();
    ctx.translate(cx, cy + Math.sin(t * 1.2) * 8);
    ctx.shadowColor = 'rgba(247,147,26,0.9)'; ctx.shadowBlur = 60;
    // edge
    ctx.fillStyle = '#8a4500';
    ctx.beginPath(); ctx.ellipse(spin > 0 ? 5 : -5, 0, Math.max(cw, 6), coinR, 0, 0, Math.PI * 2); ctx.fill();
    g = ctx.createLinearGradient(-coinR, -coinR, coinR, coinR);
    g.addColorStop(0, '#fff0b8'); g.addColorStop(0.35, '#f7b33b'); g.addColorStop(0.7, '#f7931a'); g.addColorStop(1, '#a35400');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, Math.max(cw, 3), coinR, 0, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,240,200,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, Math.max(cw * 0.82, 2), coinR * 0.82, 0, 0, Math.PI * 2); ctx.stroke();
    if (cw > 12) {
      ctx.save(); ctx.scale(Math.abs(spin), 1);
      ctx.fillStyle = 'rgba(60,25,0,0.85)'; ctx.font = `900 ${coinR * 1.05}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(spin > 0 ? 'ᚱ' : '₿', 0, coinR * 0.06);
      ctx.restore();
    }
    // sheen
    const sx = ((t * 0.6) % 2 - 1) * coinR * 1.6;
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, Math.max(cw, 3), coinR, 0, 0, Math.PI * 2); ctx.clip();
    g = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(-coinR, -coinR, coinR * 2, coinR * 2);
    ctx.restore(); ctx.restore();

    drawPts(front);

    ctx.globalAlpha = 1;
    // embers
    for (const e of embers) {
      e.y -= e.v; if (e.y < -0.05) { e.y = 1.05; e.x = Math.random(); }
      const x = e.x * w + Math.sin(t + e.p) * 14, y = e.y * h;
      const a = Math.min(1, (1 - e.y) * 1.4) * (0.5 + 0.5 * Math.sin(t * 3 + e.p));
      ctx.fillStyle = `rgba(255,${170 + (e.p * 10) % 60},80,${a * 0.8})`;
      ctx.beginPath(); ctx.arc(x, y, e.s, 0, Math.PI * 2); ctx.fill();
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); window.removeEventListener('pointermove', onMove); };
}
