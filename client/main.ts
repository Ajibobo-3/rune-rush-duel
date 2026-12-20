import './styles.css';
import { api, session, ApiError, type Config, type Match, type Stats } from './api.js';
import { signIn, sendStake } from './wallet.js';
import { startHero } from './hero.js';
import { runGame } from './gameview.js';

const app = document.getElementById('app')!;
const walletBtn = document.getElementById('wallet-btn') as HTMLButtonElement;
let cfg: Config | null = null;
let cleanup: (() => void)[] = [];
let leaveGuard: ((e: BeforeUnloadEvent) => void) | null = null;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const short = (a?: string | null) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '—');
const sym = () => cfg?.symbol ?? 'ETCHY';
const fmt = (v: string | number) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
const potOf = (stakeUi: string) => (Number(stakeUi) * 2 * (1 - (cfg?.feeBps ?? 500) / 10000));

function toast(msg: string, err = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (err ? ' err' : '');
  el.textContent = msg;
  document.getElementById('toast-root')!.append(el);
  setTimeout(() => el.remove(), 4200);
}
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function modal(html: string): HTMLElement {
  const root = document.getElementById('modal-root')!;
  root.innerHTML = `<div class="modal-bg"><div class="modal">${html}</div></div>`;
  const bg = root.firstElementChild as HTMLElement;
  bg.addEventListener('click', (e) => { if (e.target === bg) root.innerHTML = ''; });
  return bg;
}
const closeModal = () => { document.getElementById('modal-root')!.innerHTML = ''; };

/** Age and jurisdiction gate, required before any staking. */
function ensureEligible(): Promise<boolean> {
  if (localStorage.getItem('rr_eligible') === '1') return Promise.resolve(true);
  return new Promise((resolve) => {
    const m = modal(`
      <h3>Before you play for stakes</h3>
      <p>Rune Rush Duel lets you stake tokens on your own skill against another player. Tokens can lose value, and you can lose your stake.</p>
      <label><input type="checkbox" id="elig"> I am 18 or older, and wagering on games of skill is legal where I live.</label>
      <div style="display:flex;gap:10px;justify-content:flex-end">
        <button class="btn btn-ghost btn-sm" id="no">Not now</button>
        <button class="btn btn-gold btn-sm" id="yes" disabled>Continue</button>
      </div>`);
    const cb = m.querySelector('#elig') as HTMLInputElement, yes = m.querySelector('#yes') as HTMLButtonElement;
    cb.onchange = () => { yes.disabled = !cb.checked; };
    yes.onclick = () => { localStorage.setItem('rr_eligible', '1'); closeModal(); resolve(true); };
    (m.querySelector('#no') as HTMLButtonElement).onclick = () => { closeModal(); resolve(false); };
  });
}

async function requireWallet(): Promise<string | null> {
  if (session.token) return session.wallet;
  if (!cfg) { toast('Game server is offline', true); return null; }
  if (!(await ensureEligible())) return null;
  try { const w = await signIn(cfg); renderWallet(); toast('Signed in'); return w; }
  catch (e) { toast(errMsg(e), true); return null; }
}

function renderWallet() {
  walletBtn.textContent = session.wallet ? short(session.wallet) : cfg?.mode === 'mock' ? 'Play demo' : 'Connect wallet';
}
walletBtn.onclick = async () => {
  if (session.wallet) {
    const m = modal(`<h3>${esc(short(session.wallet))}</h3><p class="addr">${esc(session.wallet)}</p><div style="display:flex;gap:10px;margin-top:22px"><a class="btn btn-ghost btn-sm" href="#/me" id="mine">My duels</a><button class="btn btn-ghost btn-sm" id="out">Disconnect</button></div>`);
    (m.querySelector('#out') as HTMLButtonElement).onclick = () => { session.clear(); renderWallet(); closeModal(); route(); };
    (m.querySelector('#mine') as HTMLElement).onclick = closeModal;
  } else await requireWallet();
};

// --------------------------------------------------------------- HOME
async function home() {
  app.innerHTML = `
  <section class="hero">
    <canvas id="hero-canvas"></canvas>
    <div class="hero-inner">
      <span class="eyebrow"><i></i> Live on Solana · Built for the Etchy community</span>
      <h1><span class="line"><span>Stake ${esc(sym())}.</span></span><span class="line"><span>Outrun your rival.</span></span><span class="line"><span class="gold-text">Take the pot.</span></span></h1>
      <p class="lede">1v1 skill duels on the same rune course. Both players stake, both run, and the higher score wins the pot, paid on-chain the moment the duel settles.</p>
      <div class="ctas">
        <a class="btn btn-gold" href="#/arena">Enter the arena →</a>
        <a class="btn btn-ghost" href="#/practice">Free practice run</a>
      </div>
    </div>
    <div class="scroll-cue">SCROLL</div>
  </section>
  <div class="stats" id="stats">
    ${['Duels settled', 'Volume staked', 'Paid to winners', 'Biggest single win'].map((k) => `<div class="stat"><div class="k">${k}</div><div class="v">—</div></div>`).join('')}
  </div>
  <div class="ticker" id="ticker"><div class="ticker-track"></div></div>

  <section class="section" id="how">
    <h2 class="reveal">Three moves.<br><span class="gold-text">One winner.</span></h2>
    <p class="sub reveal">No house to beat, no dice. You play the same seeded course as your opponent, so the better run wins.</p>
    <div class="steps">
      <div class="card reveal"><div class="step-n">01</div><h3>Stake</h3><p>Open a challenge for any amount, or accept one from the arena. Your ${esc(sym())} goes into the duel vault with a single wallet approval.</p></div>
      <div class="card reveal"><div class="step-n">02</div><h3>Run</h3><p>45 seconds. Three lanes. Grab runes and stack combos up to x5, dodge the obsidian monoliths, and catch rare gems for +50.</p></div>
      <div class="card reveal"><div class="step-n">03</div><h3>Take the pot</h3><p>Higher score wins both stakes, minus a ${((cfg?.feeBps ?? 500) / 100).toFixed(0)}% fee, sent straight to the winner's wallet. A tie refunds both players in full.</p></div>
    </div>
  </section>

  <section class="section">
    <div class="feature-row">
      <div>
        <h2 class="reveal">Built so nobody<br>can fake a win.</h2>
        <p class="sub reveal">Every run is recorded as inputs and replayed on our server with the same seed. The score you see is the score the server computes, so an edited score never counts.</p>
        <div class="chips reveal">
          <span class="chip"><b>✓</b> Server-verified replays</span>
          <span class="chip"><b>✓</b> Opponent's score hidden until settle</span>
          <span class="chip"><b>✓</b> One run per player, no restarts</span>
          <span class="chip"><b>✓</b> Auto-refund if nobody answers in 24h</span>
          <span class="chip"><b>✓</b> On-chain payouts you can check</span>
        </div>
      </div>
      <div class="mini-game reveal"><canvas id="demo-canvas"></canvas></div>
    </div>
  </section>

  <section class="cta-band reveal">
    <h2>The arena is <span class="gold-text">open.</span></h2>
    <p>Warm up for free, then put your ${esc(sym())} where your reflexes are.</p>
    <div class="ctas" style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap"><a class="btn btn-gold" href="#/arena">Find a duel</a><a class="btn btn-ghost" href="#/practice">Practice first</a></div>
  </section>
  ${footer()}`;

  cleanup.push(startHero(document.getElementById('hero-canvas') as HTMLCanvasElement));
  const demo = runGame({ canvas: document.getElementById('demo-canvas') as HTMLCanvasElement, seed: 'demo', autopilot: true });
  cleanup.push(() => demo.stop());

  const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add('in')), { threshold: 0.15 });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
  cleanup.push(() => io.disconnect());
  document.querySelectorAll<HTMLElement>('.card').forEach((c) => c.addEventListener('pointermove', (e) => {
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }));

  try {
    const s = await api<Stats>('/api/stats');
    const vals = [String(s.settledMatches), fmt(s.volumeUi), fmt(s.paidOutUi), fmt(s.biggestWinUi)];
    document.querySelectorAll('#stats .v').forEach((el, i) => countUp(el as HTMLElement, vals[i], i > 0));
    const items = s.recent.length
      ? s.recent.map((r) => `<span>⚔ <b>${esc(short(r.winner))}</b> won ${esc(fmt(r.prizeUi))} ${esc(sym())} · score ${r.score}</span>`)
      : [`<span>⚔ The first duel winner gets their name here</span>`, `<span>${s.openMatches} open challenge${s.openMatches === 1 ? '' : 's'} right now</span>`, `<span>Ties refund both players in full</span>`];
    const track = document.querySelector('.ticker-track')!;
    track.innerHTML = [...items, ...items, ...items, ...items].join('');
  } catch {
    document.querySelector('.ticker-track')!.innerHTML = Array(8).fill(`<span>⚔ 1v1 skill duels · <b>${esc(sym())}</b> stakes · on-chain payouts</span>`).join('');
  }
}

function countUp(el: HTMLElement, target: string, withSym: boolean) {
  const n = Number(target.replace(/,/g, ''));
  const suffix = withSym ? `<small>${esc(sym())}</small>` : '';
  if (!Number.isFinite(n) || n === 0) { el.innerHTML = esc(target) + suffix; return; }
  const t0 = performance.now();
  const tick = (t: number) => {
    const p = Math.min(1, (t - t0) / 1400), e = 1 - Math.pow(1 - p, 3);
    el.innerHTML = esc(fmt(Math.round(n * e))) + suffix;
    if (p < 1) requestAnimationFrame(tick); else el.innerHTML = esc(target) + suffix;
  };
  requestAnimationFrame(tick);
}

function footer() {
  return `<footer>
    <div><div class="brand" style="margin-bottom:14px"><span class="brand-mark">ᚱ</span><span>RUNE<b>RUSH</b></span></div>
    Skill duels for the Etchy community. Not affiliated with or endorsed by Etchy unless stated.${cfg ? `<br><span class="addr">Stake token: ${esc(cfg.mint)}</span>` : ''}</div>
    <div><b style="color:var(--muted)">Play responsibly.</b> 18+ only. Staking can lose you money; only stake what you can afford to lose. Wagering on games of skill is restricted in some regions, and it's your responsibility to check your local laws.</div>
  </footer>`;
}

// --------------------------------------------------------------- ARENA
async function arena() {
  app.innerHTML = `<div class="page">
    <div class="page-head">
      <div><span class="eyebrow"><i></i> Arena</span><h1 style="margin-top:16px">Open challenges</h1></div>
      <form class="create" id="create"><input id="stake" type="number" min="${cfg?.minStake ?? 100}" step="any" placeholder="Stake" value="${cfg?.minStake ?? 100}"><span class="sym">${esc(sym())}</span><button class="btn btn-gold btn-sm">Open challenge</button></form>
    </div>
    <div class="presets">${[100, 500, 1000, 5000, 25000].map((v) => `<button data-v="${v}">${fmt(v)}</button>`).join('')}</div>
    <div class="grid" id="list"><div class="empty">Loading…</div></div>
  </div>${footer()}`;
  const input = document.getElementById('stake') as HTMLInputElement;
  document.querySelectorAll<HTMLButtonElement>('.presets button').forEach((b) => (b.onclick = () => { input.value = b.dataset.v!; }));
  (document.getElementById('create') as HTMLFormElement).onsubmit = async (e) => {
    e.preventDefault();
    if (!(await requireWallet())) return;
    try { const m = await api<Match>('/api/matches', { stake: Number(input.value) }); location.hash = `#/duel/${m.id}`; }
    catch (err) { toast(errMsg(err), true); }
  };
  const load = async () => {
    const list = document.getElementById('list');
    if (!list) return;
    try {
      const ms = await api<Match[]>('/api/matches');
      list.innerHTML = ms.length ? ms.map(duelCard).join('') : `<div class="empty" style="grid-column:1/-1"><h3>No open challenges yet</h3>Open the first one and set the price.</div>`;
    } catch {
      list.innerHTML = `<div class="empty" style="grid-column:1/-1"><h3>Game server offline</h3>This preview has no backend running. You can still try a <a href="#/practice" style="color:var(--gold)">free practice run</a>.</div>`;
    }
  };
  await load();
  const iv = setInterval(load, 5000);
  cleanup.push(() => clearInterval(iv));
}

function duelCard(m: Match) {
  const mine = m.creator === session.wallet;
  const taken = m.state === 'reserved';
  return `<div class="duel">
    <div style="display:flex;justify-content:space-between;align-items:center"><span class="tag ${taken ? 'warn' : ''}">${taken ? 'Being answered' : 'Open'}</span><span class="addr">${esc(short(m.creator))}</span></div>
    <div class="pot">${esc(fmt(potOf(m.stakeUi)))} <small>${esc(sym())}</small></div>
    <div class="addr">winner takes · stake ${esc(fmt(m.stakeUi))} each</div>
    <div class="meta"><span>Score hidden 🔒</span><span>${m.expiresAt ? timeLeft(m.expiresAt) : ''}</span></div>
    <a class="btn ${mine ? 'btn-ghost' : 'btn-gold'} btn-sm" style="width:100%" href="#/duel/${esc(m.id)}">${mine ? 'View your challenge' : taken ? 'View' : 'Accept duel'}</a>
  </div>`;
}
function timeLeft(ts: number) {
  const ms = ts - Date.now(); if (ms <= 0) return 'expiring';
  const h = Math.floor(ms / 3600_000), m = Math.floor((ms % 3600_000) / 60_000);
  return h ? `${h}h ${m}m left` : `${m}m left`;
}

// --------------------------------------------------------------- DUEL
async function duel(id: string) {
  app.innerHTML = `<div class="page"><div class="play-wrap">
    <div class="stage" id="stage"><canvas id="game"></canvas><div class="overlay" id="ov"><p>Loading duel…</p></div></div>
    <aside class="side" id="side"></aside></div></div>`;
  const ov = document.getElementById('ov')!;
  const side = document.getElementById('side')!;
  let m: Match;
  const refresh = async () => { m = await api<Match>(`/api/matches/${id}`); renderSide(); renderOverlay(); };

  const renderSide = () => {
    const pot = potOf(m.stakeUi);
    side.innerHTML = `
      <div><div class="addr">Winner takes</div><div class="big-pot gold-text">${esc(fmt(pot))}</div><div class="addr">${esc(sym())}</div></div>
      <div class="row"><span>Stake each</span><b>${esc(fmt(m.stakeUi))}</b></div>
      <div class="row"><span>Fee</span><b>${((cfg?.feeBps ?? 500) / 100).toFixed(1)}%</b></div>
      <div class="row"><span>Challenger</span><b>${esc(short(m.creator))}</b></div>
      <div class="row"><span>Opponent</span><b>${esc(short(m.opponent))}</b></div>
      <div class="row"><span>Status</span><b>${esc(m.state.replace('_', ' '))}</b></div>
      <div style="font-size:13px;color:var(--muted);line-height:1.6">Controls: ← → or A / D. On a phone, tap the left or right half of the screen. You get one run, and leaving mid-run scores 0.</div>`;
  };

  const me = session.wallet;
  const act = (html: string, handlers: Record<string, () => Promise<void> | void>) => {
    ov.innerHTML = `<div>${html}</div>`;
    ov.style.display = 'grid';
    for (const [sel, fn] of Object.entries(handlers)) {
      const b = ov.querySelector(sel) as HTMLButtonElement | null;
      if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { toast(errMsg(e), true); } finally { b.disabled = false; } };
    }
  };

  const stake = async () => {
    if (!(await requireWallet())) return;
    toast('Approve the stake in your wallet…');
    const sig = await sendStake(cfg!, id);
    toast('Stake sent, confirming…');
    for (let i = 0; i < 20; i++) {
      try { await api(`/api/matches/${id}/deposit`, { signature: sig }); toast('Stake confirmed ✓'); return refresh(); }
      catch (e) { if (e instanceof ApiError && e.status === 425) { await new Promise((r) => setTimeout(r, 2000)); continue; } throw e; }
    }
    throw new Error('Still confirming. Refresh in a minute; your stake is safe.');
  };

  const play = async () => {
    const run = await api<{ runId: string; seed: string }>(`/api/matches/${id}/start`, {});
    leaveGuard = (e) => { e.preventDefault(); };
    window.addEventListener('beforeunload', leaveGuard);
    for (const n of ['3', '2', '1']) { ov.innerHTML = `<div class="countdown">${n}</div>`; await new Promise((r) => setTimeout(r, 800)); }
    ov.style.display = 'none';
    const g = runGame({
      canvas: document.getElementById('game') as HTMLCanvasElement, seed: run.seed,
      onEnd: async (inputs, s) => {
        ov.style.display = 'grid';
        ov.innerHTML = `<div><h2>${s.score}</h2><p>Verifying your run…</p></div>`;
        try {
          const r = await api<{ result: { score: number }; match: Match }>(`/api/matches/${id}/submit`, { runId: run.runId, inputs });
          if (leaveGuard) window.removeEventListener('beforeunload', leaveGuard);
          m = r.match; renderSide(); renderOverlay(r.result.score);
        } catch (e) { ov.innerHTML = `<div><h2>Submit failed</h2><p>${esc(errMsg(e))}</p></div>`; }
      },
    });
    cleanup.push(() => g.stop());
  };

  const renderOverlay = (justScored?: number) => {
    const isCreator = me === m.creator, isOpp = me && me === m.opponent;
    switch (m.state) {
      case 'awaiting_deposit':
        return isCreator
          ? act(`<h2>Fund your challenge</h2><p>Stake ${esc(fmt(m.stakeUi))} ${esc(sym())}. Then you play your run, and it goes live in the arena.</p><button class="btn btn-gold" id="s">Stake ${esc(fmt(m.stakeUi))} ${esc(sym())}</button> <button class="btn btn-ghost" id="c">Cancel</button>`,
            { '#s': stake, '#c': async () => { await api(`/api/matches/${id}/cancel`, {}); location.hash = '#/arena'; } })
          : act(`<h2>Not open yet</h2><p>The challenger hasn't staked yet.</p>`, {});
      case 'creator_turn':
      case 'opponent_turn':
        if ((m.state === 'creator_turn' && isCreator) || (m.state === 'opponent_turn' && isOpp)) {
          return act(`<h2>Your run</h2><p>45 seconds. One attempt. Highest score takes ${esc(fmt(potOf(m.stakeUi)))} ${esc(sym())}.</p><button class="btn btn-gold" id="p">I'm ready →</button>${m.state === 'creator_turn' ? ' <button class="btn btn-ghost" id="c">Cancel & refund</button>' : ''}`,
            { '#p': play, '#c': async () => { await api(`/api/matches/${id}/cancel`, {}); toast('Refund queued'); location.hash = '#/arena'; } });
        }
        return act(`<h2>Run in progress</h2><p>A player is running right now.</p>`, {});
      case 'open':
        if (isCreator) return act(`<h2>${justScored ?? m.creatorScore ?? ''}</h2><p>Score locked in 🔒 Your challenge is live in the arena. You'll be paid automatically if your score holds up.</p><a class="btn btn-ghost" href="#/arena">Back to arena</a>`, {});
        return act(`<h2>Accept this duel?</h2><p>Stake ${esc(fmt(m.stakeUi))} ${esc(sym())} and beat a hidden score on the same course. Winner takes ${esc(fmt(potOf(m.stakeUi)))}.</p><button class="btn btn-gold" id="j">Accept & stake</button>`,
          { '#j': async () => { if (!(await requireWallet())) return; await api(`/api/matches/${id}/join`, {}); await refresh(); if (m.state === 'reserved') await stake(); } });
      case 'reserved':
        if (isOpp) return act(`<h2>Slot held for you</h2><p>Stake within 5 minutes to lock it in.</p><button class="btn btn-gold" id="s">Stake ${esc(fmt(m.stakeUi))} ${esc(sym())}</button>`, { '#s': stake });
        return act(`<h2>Being answered</h2><p>Someone is taking this duel.</p>`, {});
      case 'settled': {
        const won = m.winner === me, tie = !m.winner;
        const title = tie ? 'Dead heat' : !me || (!isCreator && !isOpp) ? 'Settled' : won ? '<span class="win">You won</span>' : 'Defeated';
        return act(`<h2>${title}</h2>
          <div class="result-score"><div><div class="n ${m.winner === m.creator ? 'win' : ''}">${m.creatorScore ?? 0}</div><div class="l">Challenger</div></div><div><div class="n ${m.winner === m.opponent ? 'win' : ''}">${m.opponentScore ?? 0}</div><div class="l">Opponent</div></div></div>
          <p>${tie ? 'Both stakes refunded in full.' : `${esc(short(m.winner))} takes <b class="gold-text">${esc(fmt(m.prizeUi ?? 0))} ${esc(sym())}</b>, paid on-chain.`}</p>
          <a class="btn btn-gold" href="#/arena">Next duel</a>`, {});
      }
      default:
        return act(`<h2>${esc(m.state)}</h2><p>This duel is closed. Any stake was refunded.</p><a class="btn btn-ghost" href="#/arena">Back to arena</a>`, {});
    }
  };

  try { await refresh(); } catch (e) { ov.innerHTML = `<div><h2>Unavailable</h2><p>${esc(errMsg(e))}</p></div>`; return; }
  const iv = setInterval(() => { if (ov.style.display !== 'none' && ['open', 'reserved', 'opponent_turn'].includes(m.state)) refresh().catch(() => {}); }, 6000);
  cleanup.push(() => clearInterval(iv));
}

// --------------------------------------------------------------- PRACTICE
function practice() {
  app.innerHTML = `<div class="page"><div class="play-wrap">
    <div class="stage"><canvas id="game"></canvas><div class="overlay" id="ov"></div></div>
    <aside class="side"><span class="tag">Free · nothing staked</span><h3>Practice run</h3>
      <p style="color:var(--muted);line-height:1.6;font-size:14px">Same rules as a real duel. Grab the gold runes to build your combo (x5 max), dodge the red monoliths, and catch the purple gems for +50 × your combo. You have 3 hits.</p>
      <div class="row"><span>Move</span><b>← → / A D / tap</b></div><a class="btn btn-gold btn-sm" href="#/arena">Play for stakes</a></aside></div></div>`;
  const ov = document.getElementById('ov')!;
  const start = async () => {
    for (const n of ['3', '2', '1']) { ov.innerHTML = `<div class="countdown">${n}</div>`; await new Promise((r) => setTimeout(r, 700)); }
    ov.style.display = 'none';
    const g = runGame({
      canvas: document.getElementById('game') as HTMLCanvasElement, seed: Math.random().toString(36),
      onEnd: (_i, s) => {
        ov.style.display = 'grid';
        ov.innerHTML = `<div><h2 class="gold-text">${s.score}</h2><p>${s.runes} runes · best combo ${s.bestCombo}. Good enough to stake it?</p><button class="btn btn-gold" id="again">Run again</button> <a class="btn btn-ghost" href="#/arena">Arena</a></div>`;
        (document.getElementById('again') as HTMLButtonElement).onclick = () => { g.stop(); start(); };
      },
    });
    cleanup.push(() => g.stop());
  };
  ov.innerHTML = `<div><h2>Warm up</h2><p>45 seconds, free. Nothing is staked.</p><button class="btn btn-gold" id="go">Start</button></div>`;
  (document.getElementById('go') as HTMLButtonElement).onclick = start;
}

// --------------------------------------------------------------- MY DUELS
async function mine() {
  app.innerHTML = `<div class="page"><div class="page-head"><h1>My duels</h1></div><div id="mine"></div><h2 style="font-family:var(--display);margin:50px 0 16px;font-size:22px">Payouts</h2><div id="pays"></div></div>${footer()}`;
  if (!(await requireWallet())) { document.getElementById('mine')!.innerHTML = `<div class="empty">Connect a wallet to see your duels.</div>`; return; }
  const [ms, ps] = await Promise.all([api<Match[]>('/api/me/matches'), api<any[]>('/api/me/payouts')]);
  document.getElementById('mine')!.innerHTML = ms.length ? `<table class="table"><tr><th>Duel</th><th>Stake</th><th>Status</th><th>Result</th></tr>${ms.map((m) => `<tr>
    <td><a href="#/duel/${esc(m.id)}" class="addr">${esc(m.id.slice(0, 8))}</a></td><td>${esc(fmt(m.stakeUi))} ${esc(sym())}</td><td>${esc(m.state.replace('_', ' '))}</td>
    <td>${m.state === 'settled' ? (m.winner === session.wallet ? `<span class="tag">Won ${esc(fmt(m.prizeUi ?? 0))}</span>` : m.winner ? '<span class="tag bad">Lost</span>' : '<span class="tag warn">Tie</span>') : '—'}</td></tr>`).join('')}</table>` : `<div class="empty">No duels yet. <a href="#/arena" style="color:var(--gold)">Open one →</a></div>`;
  const explorer = (sig: string) => `https://solscan.io/tx/${sig}${cfg?.cluster && cfg.cluster !== 'mainnet-beta' ? `?cluster=${cfg.cluster}` : ''}`;
  document.getElementById('pays')!.innerHTML = ps.length ? `<table class="table"><tr><th>Amount</th><th>Reason</th><th>Status</th><th>Tx</th></tr>${ps.map((p) => `<tr><td>${esc(fmt(p.amountUi))} ${esc(sym())}</td><td>${esc(p.reason.replace('_', ' '))}</td><td>${esc(p.status)}</td><td>${p.signature && cfg?.mode === 'solana' ? `<a class="addr" target="_blank" rel="noopener" href="${explorer(p.signature)}">${esc(short(p.signature))} ↗</a>` : '—'}</td></tr>`).join('')}</table>` : `<div class="empty">No payouts yet.</div>`;
}

// --------------------------------------------------------------- ROUTER
async function route() {
  cleanup.forEach((f) => f()); cleanup = [];
  if (leaveGuard) { window.removeEventListener('beforeunload', leaveGuard); leaveGuard = null; }
  closeModal();
  const [, page, id] = location.hash.replace(/^#/, '').split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', (a as HTMLElement).dataset.nav === page));
  window.scrollTo(0, 0);
  try {
    if (page === 'arena') await arena();
    else if (page === 'duel' && id) await duel(id);
    else if (page === 'practice') practice();
    else if (page === 'me') await mine();
    else { await home(); if (page === 'how') document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' }); }
  } catch (e) { toast(errMsg(e), true); }
}

async function boot() {
  try {
    cfg = await api<Config>('/api/config');
    document.getElementById('net-badge')!.textContent = cfg.mode === 'mock' ? 'demo mode' : cfg.cluster;
  } catch { cfg = null; document.getElementById('net-badge')!.textContent = 'preview'; }
  renderWallet();
  window.addEventListener('hashchange', route);
  route();
}
boot();
