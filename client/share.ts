// Shareable win card + challenge buttons.
import type { Match } from './api.js';

const fmt = (v: string | number) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
const short = (a?: string | null) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '—');

export function challengeButtons() {
  return '<button class="btn btn-gold" id="xchallenge">Challenge on X</button> <button class="btn btn-ghost" id="copylink">Copy challenge link</button>';
}

function drawCard(m: Match, symbol: string): HTMLCanvasElement {
  const W = 1200, H = 675;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  let g = x.createRadialGradient(W * 0.72, H * 0.45, 0, W * 0.72, H * 0.45, W * 0.75);
  g.addColorStop(0, '#2a1532'); g.addColorStop(0.55, '#0e0915'); g.addColorStop(1, '#06050a');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // rays
  x.save(); x.translate(W * 0.78, H * 0.48); x.globalAlpha = 0.07; x.fillStyle = '#f7b33b';
  for (let i = 0; i < 12; i++) { x.rotate(Math.PI / 6); x.beginPath(); x.moveTo(0, 0); x.lineTo(W, -70); x.lineTo(W, 70); x.fill(); }
  x.restore();
  // coin
  const cx = W * 0.78, cy = H * 0.46, r = 150;
  g = x.createRadialGradient(cx, cy, r * 0.3, cx, cy, r * 2.4); g.addColorStop(0, 'rgba(247,147,26,.5)'); g.addColorStop(1, 'rgba(247,147,26,0)');
  x.fillStyle = g; x.fillRect(cx - r * 2.4, cy - r * 2.4, r * 4.8, r * 4.8);
  g = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, '#fff2c2'); g.addColorStop(0.4, '#f7b33b'); g.addColorStop(0.75, '#f7931a'); g.addColorStop(1, '#9c4f00');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(255,240,200,.6)'; x.lineWidth = 5; x.beginPath(); x.arc(cx, cy, r * 0.82, 0, Math.PI * 2); x.stroke();
  x.fillStyle = 'rgba(60,25,0,.85)'; x.font = `900 ${r * 1.1}px serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('ᚱ', cx, cy + 8);
  // text
  x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  x.font = '800 30px Unbounded, sans-serif'; x.fillStyle = '#f3eee6'; x.fillText('RUNE', 64, 84);
  const rw = x.measureText('RUNE').width; x.fillStyle = '#f7b33b'; x.fillText('RUSH', 64 + rw, 84);
  x.font = '900 92px Unbounded, sans-serif';
  g = x.createLinearGradient(0, 160, 0, 250); g.addColorStop(0, '#fff3cf'); g.addColorStop(0.5, '#f7b33b'); g.addColorStop(1, '#f7931a');
  x.fillStyle = g; x.shadowColor = 'rgba(247,147,26,.55)'; x.shadowBlur = 30; x.fillText('I WON', 60, 250); x.shadowBlur = 0;
  const prize = `${fmt(m.prizeUi ?? 0)} $${symbol}`;
  let fs = 64; x.font = `900 ${fs}px Unbounded, sans-serif`;
  while (x.measureText(prize).width > 640 && fs > 30) { fs -= 2; x.font = `900 ${fs}px Unbounded, sans-serif`; }
  x.fillStyle = '#f3eee6'; x.fillText(prize, 62, 340);
  const mine = m.winner === m.creator ? m.creatorScore : m.opponentScore;
  const theirs = m.winner === m.creator ? m.opponentScore : m.creatorScore;
  x.font = '700 30px Manrope, sans-serif'; x.fillStyle = '#cfc6dd';
  x.fillText(`Score ${fmt(mine ?? 0)}  vs  ${fmt(theirs ?? 0)}`, 64, 410);
  x.fillText('1v1 skill duel · same course · one run', 64, 456);
  // url pill
  g = x.createLinearGradient(64, 520, 444, 600); g.addColorStop(0, '#ffe7a6'); g.addColorStop(0.45, '#f7b33b'); g.addColorStop(1, '#f7931a');
  x.fillStyle = g; x.beginPath(); x.roundRect(64, 520, 400, 76, 38); x.fill();
  x.fillStyle = '#140d02'; x.font = '800 30px Unbounded, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('runerush.online', 264, 560);
  x.textAlign = 'right'; x.font = '600 20px Manrope, sans-serif'; x.fillStyle = '#7d7590'; x.fillText(`Winner ${short(m.winner)} · paid on-chain`, W - 48, H - 36);
  return c;
}

export async function shareWinCard(m: Match, symbol: string, mode: 'share' | 'save') {
  await document.fonts.ready;
  const canvas = drawCard(m, symbol);
  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), 'image/png'));
  const file = new File([blob], 'rune-rush-win.png', { type: 'image/png' });
  const mine = m.winner === m.creator ? m.creatorScore : m.opponentScore;
  const text = `I just won ${fmt(m.prizeUi ?? 0)} $${symbol} on Rune Rush ⚔️\n\nScored ${fmt(mine ?? 0)} on the same course as my rival. Think you can beat me?\n\nhttps://runerush.online`;
  if (mode === 'share') {
    const nav = navigator as any;
    if (nav.canShare?.({ files: [file] })) { try { await nav.share({ files: [file], text }); return; } catch { /* fall through */ } }
    download(blob);
    window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    return;
  }
  download(blob);
}

function download(blob: Blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'rune-rush-win.png';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// exported for the media renderer
export { drawCard };
