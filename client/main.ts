import './styles.css';
import { api, session, ApiError, type Config, type Match, type Stats, type Me } from './api.js';
import { listWallets, onWalletsChanged, signInWithWallet, signUpEmail, logInEmail, stake as stakeTokens, disconnect } from './wallet.js';
import { startHero } from './hero.js';
import { runGame, drawSprite } from './gameview.js';
import { playIntro } from './intro.js';

const app = document.getElementById('app')!;
const walletBtn = document.getElementById('wallet-btn') as HTMLButtonElement;
let cfg: Config | null = null;
let cleanup: (() => void)[] = [];
let leaveGuard: ((e: BeforeUnloadEvent) => void) | null = null;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const short = (a?: string | null) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '—');
const sym = () => cfg?.symbol ?? 'RUNE';
import { shareWinCard, challengeButtons } from './share.js';
const fmt = (v: string | number) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
const fmtShort = (v: number) => v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(1)}K` : String(v);
function presets() {
  const min = cfg?.minStake ?? 100, max = cfg?.maxStake ?? 1_000_000;
  return [...new Set([1, 5, 10, 50, 100].map((k) => Math.min(max, min * k)))];
}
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

/** Opens the sign-in modal if needed. Resolves with the wallet address, or null if the person closes it. */
async function requireWallet(): Promise<string | null> {
  if (session.token) return session.wallet;
  if (!cfg) { toast("The game server isn't reachable right now. Try again in a minute.", true); return null; }
  if (!(await ensureEligible())) return null;
  return openSignIn();
}

function openSignIn(): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (w: string | null) => { if (settled) return; settled = true; stopWatch(); closeModal(); renderWallet(); if (w) { toast('Signed in ✓'); if (location.hash.startsWith('#/me')) route(); } resolve(w); };
    const m = modal(`
      <h3>Sign in to play</h3>
      <p>Connect a Solana wallet, or create a free account and we'll make an e-wallet for you.</p>
      <div class="wallet-list" id="wl"></div>
      <div class="or"><span>or use email</span></div>
      <div class="tabs"><button class="tab on" data-t="signup">Create account</button><button class="tab" data-t="login">Log in</button></div>
      <form id="ef" class="eform">
        <input id="em" type="email" autocomplete="email" placeholder="Email" required>
        <input id="pw" type="password" autocomplete="new-password" placeholder="Password (8+ characters)" minlength="8" required>
        <button class="btn btn-gold" style="width:100%" id="eb">Create account &amp; e-wallet</button>
        <p class="fine" id="ehint">You get your own Solana wallet instantly. We keep its key encrypted on our server.</p>
      </form>
      <button class="link-btn" id="cancel">Cancel</button>`);
    const bg = m; // backdrop click also cancels
    bg.addEventListener('click', (e) => { if (e.target === bg) done(null); });
    (m.querySelector('#cancel') as HTMLButtonElement).onclick = () => done(null);
    const wl = m.querySelector('#wl')!;
    const drawWallets = () => {
      wl.innerHTML = listWallets().map((o, i) => `<button class="wallet-opt" data-i="${i}">
        ${o.icon ? `<img src="${esc(o.icon)}" alt="">` : `<span class="wicon">${esc(o.name[0])}</span>`}
        <span>${esc(o.name)}</span><small>${o.wallet ? 'Detected' : 'Install'}</small></button>`).join('');
      const opts = listWallets();
      wl.querySelectorAll<HTMLButtonElement>('.wallet-opt').forEach((b) => (b.onclick = async () => {
        const o = opts[Number(b.dataset.i)];
        b.disabled = true; b.querySelector('small')!.textContent = o.wallet ? 'Check your wallet…' : 'Opening…';
        try { done(await signInWithWallet(o)); }
        catch (e) { toast(errMsg(e), true); b.disabled = false; b.querySelector('small')!.textContent = o.wallet ? 'Detected' : 'Install'; }
      }));
    };
    drawWallets();
    const stopWatch = onWalletsChanged(drawWallets);
    let mode: 'signup' | 'login' = 'signup';
    const eb = m.querySelector('#eb') as HTMLButtonElement, pw = m.querySelector('#pw') as HTMLInputElement;
    m.querySelectorAll<HTMLButtonElement>('.tab').forEach((t) => (t.onclick = () => {
      mode = t.dataset.t as typeof mode;
      m.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
      eb.textContent = mode === 'signup' ? 'Create account & e-wallet' : 'Log in';
      pw.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
      (m.querySelector('#ehint') as HTMLElement).style.display = mode === 'signup' ? '' : 'none';
    }));
    (m.querySelector('#ef') as HTMLFormElement).onsubmit = async (e) => {
      e.preventDefault();
      const email = (m.querySelector('#em') as HTMLInputElement).value;
      eb.disabled = true; eb.textContent = mode === 'signup' ? 'Creating your wallet…' : 'Logging in…';
      try { done(mode === 'signup' ? await signUpEmail(email, pw.value) : await logInEmail(email, pw.value)); }
      catch (err) { toast(errMsg(err), true); eb.disabled = false; eb.textContent = mode === 'signup' ? 'Create account & e-wallet' : 'Log in'; }
    };
  });
}

function renderWallet() {
  walletBtn.textContent = session.wallet ? (session.kind === 'ewallet' && session.email ? session.email.split('@')[0] : short(session.wallet)) : 'Sign in';
}

async function openAccount() {
  const m = modal(`<h3>Your account</h3><div id="acct"><p>Loading…</p></div>`);
  const box = m.querySelector('#acct')!;
  let me: Me;
  try { me = await api<Me>('/api/me'); } catch (e) { box.innerHTML = `<p>${esc(errMsg(e))}</p>`; return; }
  const isE = me.kind === 'ewallet';
  box.innerHTML = `
    <div class="acct-row"><span>${isE ? 'E-wallet' : esc(session.walletName || 'Wallet')}</span>${me.email ? `<b>${esc(me.email)}</b>` : ''}</div>
    <div class="bal">${esc(fmt(me.balanceUi))} <small>${esc(sym())}</small></div>
    <div class="addr-box"><span class="addr" id="ad">${esc(me.wallet)}</span><button class="btn btn-ghost btn-sm" id="cp">Copy</button></div>
    ${isE ? `<p class="fine">To add ${esc(sym())}, send it to this address on Solana${cfg?.cluster !== 'mainnet-beta' ? ` ${esc(cfg?.cluster ?? '')}` : ''}. Network fees are covered for you.</p>` : ''}
    <div class="acct-actions">
      ${cfg?.faucet ? `<button class="btn btn-gold btn-sm" id="fc">Get ${esc(fmt(cfg.faucetAmount))} free test ${esc(sym())}</button>` : ''}
      ${isE ? `<button class="btn btn-ghost btn-sm" id="wd">Withdraw</button>` : ''}
      <a class="btn btn-ghost btn-sm" href="#/me" id="mine">My duels</a>
      <button class="btn btn-ghost btn-sm" id="out">Sign out</button>
    </div>
    <form id="wf" class="eform" style="display:none">
      <input id="wto" placeholder="Send to (Solana address)" required>
      <input id="wam" type="number" step="any" min="${cfg?.minWithdraw ?? 0}" placeholder="Amount (min ${esc(fmt(cfg?.minWithdraw ?? 0))})" required>
      <input id="wpw" type="password" autocomplete="current-password" placeholder="Your password" required>
      <button class="btn btn-gold" style="width:100%">Withdraw</button>
    </form>`;
  (box.querySelector('#cp') as HTMLButtonElement).onclick = async () => { try { await navigator.clipboard.writeText(me.wallet); toast('Address copied'); } catch { toast('Copy failed. Select the address and copy it.', true); } };
  (box.querySelector('#out') as HTMLButtonElement).onclick = async () => { await disconnect(); renderWallet(); closeModal(); toast('Signed out'); route(); };
  (box.querySelector('#mine') as HTMLElement).onclick = closeModal;
  const fc = box.querySelector('#fc') as HTMLButtonElement | null;
  if (fc) fc.onclick = async () => {
    fc.disabled = true; fc.textContent = 'Minting test tokens…';
    try { const r = await api<{ amountUi: string }>('/api/me/faucet', {}); toast(`${fmt(r.amountUi)} test ${sym()} added ✓`); openAccount(); }
    catch (e) { toast(errMsg(e), true); fc.disabled = false; fc.textContent = `Get ${fmt(cfg!.faucetAmount)} free test ${sym()}`; }
  };
  const wd = box.querySelector('#wd') as HTMLButtonElement | null, wf = box.querySelector('#wf') as HTMLFormElement;
  if (wd) wd.onclick = () => { wf.style.display = wf.style.display === 'none' ? 'grid' : 'none'; };
  wf.onsubmit = async (e) => {
    e.preventDefault();
    const b = wf.querySelector('button')!; b.disabled = true; b.textContent = 'Sending…';
    try {
      await api('/api/me/withdraw', { to: (wf.querySelector('#wto') as HTMLInputElement).value.trim(), amount: Number((wf.querySelector('#wam') as HTMLInputElement).value), password: (wf.querySelector('#wpw') as HTMLInputElement).value });
      toast('Withdrawal sent ✓'); openAccount();
    } catch (err) { toast(errMsg(err), true); b.disabled = false; b.textContent = 'Withdraw'; }
  };
}

walletBtn.onclick = async () => {
  if (session.token) await openAccount();
  else await requireWallet();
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
      <div class="ca-chip"><span class="ca-tag">$RUNE CA</span><code>ECdhfYmdaVcAN6H3NCkWMYkf6EZvs6XeEpcXF7SMETCH</code><button class="ca-copy" data-ca="ECdhfYmdaVcAN6H3NCkWMYkf6EZvs6XeEpcXF7SMETCH">Copy</button></div>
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

  <section class="section">
    <h2 class="reveal">Know your <span class="gold-text">runes.</span></h2>
    <p class="sub reveal">Three things fall toward you. Read them fast.</p>
    <div class="anatomy">
      ${SPRITES.map((x) => `<div class="sprite-card reveal"><canvas data-sprite="${x.kind}"></canvas><h3>${x.name}</h3><div class="pts" style="color:${x.color}">${x.pts}</div><p>${x.text}</p></div>`).join('')}
    </div>
  </section>

  <section class="section">
    <h2 class="reveal">Explore the arena.</h2>
    <div class="explore">
      <a class="xcard reveal" href="#/leaderboard"><canvas data-fx="podium"></canvas><h3>Leaderboard</h3><p>The top winners by ${esc(sym())} won, plus the highest score on record.</p><span class="go">See the rankings →</span></a>
      <a class="xcard reveal" href="#/rules"><canvas data-fx="sigil"></canvas><h3>Rules &amp; fair play</h3><p>Scoring, payouts, refunds and how every run is checked.</p><span class="go">Read the rules →</span></a>
      <a class="xcard reveal" href="#/practice"><canvas data-fx="lanes"></canvas><h3>Practice</h3><p>A free 45-second run with no wallet needed. Learn the course before you stake.</p><span class="go">Start a run →</span></a>
    </div>
  </section>

  <section class="cta-band reveal">
    <h2>The arena is <span class="gold-text">open.</span></h2>
    <p>Warm up for free, then put your ${esc(sym())} where your reflexes are.</p>
    <div class="ctas" style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap"><a class="btn btn-gold" href="#/arena">Find a duel</a><a class="btn btn-ghost" href="#/practice">Practice first</a></div>
  </section>
  ${footer()}`;

  cleanup.push(startHero(document.getElementById('hero-canvas') as HTMLCanvasElement));
  cleanup.push(animateSprites(), animateCards());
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
  return `<footer class="big">
    <div><div class="brand" style="margin-bottom:14px"><span class="brand-mark">ᚱ</span><span>RUNE<b>RUSH</b></span></div>
    Skill duels for the Etchy community. Not affiliated with or endorsed by Etchy unless stated.<div class="ca-chip"><span class="ca-tag">$RUNE CA</span><code>ECdhfYmdaVcAN6H3NCkWMYkf6EZvs6XeEpcXF7SMETCH</code><button class="ca-copy" data-ca="ECdhfYmdaVcAN6H3NCkWMYkf6EZvs6XeEpcXF7SMETCH">Copy</button></div>${cfg ? `<br><span class="addr">Stake token: ${esc(cfg.mint)}</span>` : ''}</div>
    <div class="col"><h4>Play</h4><a href="#/arena">Arena</a><a href="#/practice">Practice</a><a href="#/me">My duels</a></div>
    <div class="col"><h4>Learn</h4><a href="#/rules">Rules &amp; fair play</a><a href="#/leaderboard">Leaderboard</a><a href="#/welcome">Replay intro</a></div>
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
    <div class="presets">${presets().map((v) => `<button data-v="${v}">${fmtShort(v)}</button>`).join('')}</div>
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
      if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { toast(errMsg(e), true); refresh().catch(() => renderOverlay()); } finally { b.disabled = false; } };
    }
  };

  const stake = async () => {
    if (!(await requireWallet())) return;
    await stakeTokens(cfg!, id, (msg) => { ov.innerHTML = `<div><div class="spinner"></div><p>${esc(msg)}</p></div>`; });
    toast('Stake confirmed ✓');
    await refresh();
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

  const challengeHandlers = () => ({
    '#copylink': async () => { const u = `${location.origin}/#/duel/${id}`; try { await navigator.clipboard.writeText(u); toast('Challenge link copied ✓'); } catch { prompt('Copy your challenge link', u); } },
    '#xchallenge': () => {
      const u = `${location.origin}/#/duel/${id}`;
      const text = `I just locked in my score on Rune Rush ⚔️\n\nStake ${fmt(m.stakeUi)} $${sym()} and try to beat it. Same course, one run, winner takes the pot.\n\n${u}`;
      window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    },
  });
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
        if (isCreator) return act(`<h2>${justScored ?? m.creatorScore ?? ''}</h2><p>Score locked in 🔒 Your challenge is live in the arena. You'll be paid automatically if your score holds up.</p><p style="margin-top:-4px"><b>Send it to a rival:</b></p>${challengeButtons()} <a class="btn btn-ghost" href="#/arena">Back to arena</a>`, challengeHandlers());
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
          ${won && !tie ? '<button class="btn btn-gold" id="share">Share my win on X</button> <button class="btn btn-ghost" id="card">Save win card</button> ' : ''}<a class="btn ${won && !tie ? 'btn-ghost' : 'btn-gold'}" href="#/arena">Next duel</a>`,
          won && !tie ? { '#share': () => shareWinCard(m, sym(), 'share'), '#card': () => shareWinCard(m, sym(), 'save') } : {});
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


// --------------------------------------------------------------- SHARED VISUALS
const SPRITES = [
  { kind: 'rune', name: 'Gold rune', pts: '+10 × combo', color: 'var(--gold)', text: 'Your bread and butter. Every 5 in a row raises your multiplier, up to x5.' },
  { kind: 'gem', name: 'Void gem', pts: '+50 × combo', color: '#c9a8ff', text: 'Rare. Worth five runes, and the combo multiplier still applies.' },
  { kind: 'block', name: 'Obsidian monolith', pts: '−1 life', color: 'var(--red)', text: 'Dodge it. A hit costs a life and resets your combo. Three hits ends the run.' },
];

/** Tracks which canvases are on screen, so off-screen ones skip drawing. */
const visObservers: IntersectionObserver[] = [];
function watchVisible(els: Element[]): Set<Element> {
  const set = new Set<Element>();
  const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? set.add(e.target) : set.delete(e.target))), { rootMargin: '100px' });
  els.forEach((el) => io.observe(el));
  visObservers.push(io);
  return set;
}

function fitCanvas(c: HTMLCanvasElement) {
  const dpr = Math.min(1.5, devicePixelRatio || 1);
  c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const ctx = c.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function animateSprites(): () => void {
  const cs = [...document.querySelectorAll<HTMLCanvasElement>('canvas[data-sprite]')];
  const ctxs = cs.map(fitCanvas);
  const vis = watchVisible(cs);
  let raf = 0;
  const loop = (ms: number) => {
    const t = ms / 1000;
    cs.forEach((c, i) => {
      if (!vis.has(c) || document.hidden) return;
      const ctx = ctxs[i], w = c.clientWidth, h = c.clientHeight;
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, 'rgba(247,147,26,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      const k = c.dataset.sprite!; drawSprite(ctx, w / 2, h * (k === 'block' ? 0.86 : 0.72) + Math.sin(t * 2 + i) * 6, w * (k === 'block' ? 0.34 : 0.42), k, t);
    });
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}

/** Small ambient animations behind the Explore cards. */
function animateCards(): () => void {
  const cs = [...document.querySelectorAll<HTMLCanvasElement>('canvas[data-fx]')];
  const ctxs = cs.map(fitCanvas);
  const vis = watchVisible(cs);
  let raf = 0;
  const loop = (ms: number) => {
    const t = ms / 1000;
    cs.forEach((c, i) => {
      if (!vis.has(c) || document.hidden) return;
      const ctx = ctxs[i], w = c.clientWidth, h = c.clientHeight, fx = c.dataset.fx;
      ctx.fillStyle = '#0c0a13'; ctx.fillRect(0, 0, w, h);
      if (fx === 'podium') {
        [[0.2, 0.45, '#9b6bff'], [0.5, 0.65, '#f7b33b'], [0.8, 0.35, '#2ef2c9']].forEach(([x, ht, col], k) => {
          const bh = (ht as number) * h * (0.85 + 0.15 * Math.sin(t * 1.5 + k));
          const g = ctx.createLinearGradient(0, h - bh, 0, h); g.addColorStop(0, col as string); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g; ctx.globalAlpha = 0.55; ctx.fillRect((x as number) * w - w * 0.1, h - bh, w * 0.2, bh); ctx.globalAlpha = 1;
          ctx.fillStyle = col as string; ctx.font = `900 ${w * 0.09}px Unbounded, sans-serif`; ctx.textAlign = 'center';
          ctx.fillText(String([2, 1, 3][k]), (x as number) * w, h - bh - 12);
        });
      } else if (fx === 'sigil') {
        const cx = w / 2, cy = h * 0.4, r = Math.min(w, h) * 0.3;
        ctx.strokeStyle = 'rgba(247,179,59,.55)'; ctx.lineWidth = 1.2; ctx.shadowColor = '#f7931a'; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(cx, cy, r * 1.1, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath();
        for (let k = 0; k <= 7; k++) { const a = (k * 3 / 7) * Math.PI * 2 + t * 0.3; const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        ctx.stroke(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#f7b33b'; ctx.font = `${r * 0.6}px serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('ᛟ', cx, cy);
      } else {
        const hz = h * 0.15;
        for (const l of [-1.5, -0.5, 0.5, 1.5]) { ctx.strokeStyle = Math.abs(l) > 1 ? 'rgba(247,179,59,.6)' : 'rgba(155,107,255,.3)'; ctx.beginPath(); ctx.moveTo(w / 2 + l * 8, hz); ctx.lineTo(w / 2 + l * w * 0.3, h); ctx.stroke(); }
        for (let k = 0; k < 6; k++) {
          const z = ((t * 0.5 + k / 6) % 1), y = hz + (h - hz) * z * z, lane = (k * 7) % 3 - 1;
          drawSprite(ctx, w / 2 + lane * w * 0.2 * (0.1 + z * z), y, 6 + z * z * w * 0.12, k % 3 === 0 ? 'block' : 'rune', t);
        }
      }
    });
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}

// --------------------------------------------------------------- LEADERBOARD
async function leaderboard() {
  app.innerHTML = `<div class="page">
    <div class="page-head"><div><span class="eyebrow"><i></i> Hall of winners</span><h1 style="margin-top:16px">Leaderboard</h1></div>
    <div class="stat" style="border:1px solid var(--line);border-radius:18px"><div class="k">Highest score on record</div><div class="v" id="best">—</div></div></div>
    <div class="podium" id="podium"></div>
    <div id="lb-table"></div>
  </div>${footer()}`;
  const podium = document.getElementById('podium')!, table = document.getElementById('lb-table')!;
  const pod = (p: { wallet: string; wonUi: string; wins: number } | undefined, rank: number) =>
    p ? `<div class="pod p${rank}"><div class="rank">${rank}</div><div class="addr" style="margin-top:12px">${esc(short(p.wallet))}</div><div class="amt">${esc(fmt(p.wonUi))} <small class="addr">${esc(sym())}</small></div><div class="addr">${p.wins} win${p.wins === 1 ? '' : 's'}</div></div>`
      : `<div class="pod p${rank} empty-pod"><div class="rank">${rank}</div><div class="addr" style="margin-top:12px">Unclaimed</div><div class="amt">—</div></div>`;
  try {
    const lb = await api<{ bestScore: number; players: { wallet: string; wins: number; played: number; wonUi: string }[] }>('/api/leaderboard');
    document.getElementById('best')!.textContent = lb.bestScore ? String(lb.bestScore) : '—';
    const [a, b, c] = lb.players;
    podium.innerHTML = pod(b, 2) + pod(a, 1) + pod(c, 3);
    table.innerHTML = lb.players.length
      ? `<table class="table"><tr><th>#</th><th>Player</th><th>Wins</th><th>Win rate</th><th>Total won</th></tr>${lb.players.map((p, i) => `<tr${p.wallet === session.wallet ? ' style="background:rgba(247,179,59,.06)"' : ''}><td>${i + 1}</td><td class="addr">${esc(short(p.wallet))}</td><td>${p.wins}</td><td>${Math.round((p.wins / Math.max(1, p.played)) * 100)}%</td><td><b>${esc(fmt(p.wonUi))}</b> ${esc(sym())}</td></tr>`).join('')}</table>`
      : `<div class="empty"><h3>No winners yet</h3>The first player to win a duel takes the top spot. <a href="#/arena" style="color:var(--gold)">Open a challenge →</a></div>`;
  } catch {
    podium.innerHTML = pod(undefined, 2) + pod(undefined, 1) + pod(undefined, 3);
    table.innerHTML = `<div class="empty"><h3>Rankings go live with the game server</h3>Every settled duel will show up here automatically. Meanwhile, <a href="#/practice" style="color:var(--gold)">sharpen up in practice →</a></div>`;
  }
}

// --------------------------------------------------------------- RULES
function rules() {
  const fee = (cfg?.feeBps ?? 500) / 100;
  const secs: [string, string, string][] = [
    ['duel', 'How a duel works', `<ul>
      <li>A challenger opens a duel with a stake, plays one 45-second run, and the score is locked and hidden.</li>
      <li>An opponent accepts by staking the same amount, then plays the exact same course (same seed).</li>
      <li>Higher score wins both stakes minus a ${fee}% fee. Payment goes straight to the winner's wallet on-chain.</li></ul>`],
    ['scoring', 'Scoring', `<ul>
      <li>Gold rune: 10 points × your combo multiplier. Void gem: 50 × multiplier.</li>
      <li>Your multiplier rises by 1 for every 5 pickups in a row, up to x5.</li>
      <li>Hitting a monolith costs one of your 3 lives and resets the combo. You get 1 second of protection after a hit.</li>
      <li>You also earn 1 point for every half second you survive. Losing all 3 lives ends the run early.</li></ul>`],
    ['payouts', 'Payouts', `<p>Drag to see what a duel pays.</p>
      <div class="calc"><div class="row"><span>Stake each</span><b id="c-stake">1,000 ${esc(sym())}</b></div>
      <input type="range" id="c-range" min="100" max="50000" step="100" value="1000">
      <div class="bar"><i id="c-win" style="background:linear-gradient(90deg,var(--gold),var(--btc))"></i><i id="c-fee" style="background:var(--violet)"></i></div>
      <div class="row"><span>Winner receives</span><b id="c-prize"></b></div><div class="row"><span>Fee (${fee}%)</span><b id="c-feev"></b></div></div>`],
    ['refunds', 'Ties & refunds', `<ul>
      <li>Tie: both players get their full stake back with no fee.</li>
      <li>Nobody accepts your challenge within 24 hours: full refund.</li>
      <li>You can cancel and get a refund before you start your run. Once you've played, the challenge stays open until it's answered or expires.</li>
      <li>If a stake arrives after someone else took the slot, it's refunded automatically.</li></ul>`],
    ['fair', 'Fair play', `<ul>
      <li>Your browser records only your lane changes. The server replays them on the same seed and computes the official score, so a fake score can't be submitted.</li>
      <li>Each player gets exactly one run per duel. Closing the tab mid-run scores 0.</li>
      <li>A run can't be submitted faster than it takes to play it.</li>
      <li>Every stake is checked on-chain (the right token, the exact amount, signed by you), and a transaction can never be reused.</li></ul>`],
    ['faq', 'FAQ', `<div class="faq">
      <details><summary>Do I need ${esc(sym())} to practice?</summary><p>No. Practice is free and needs no wallet.</p></details>
      <details><summary>Which wallets work?</summary><p>Phantom, Solflare and Backpack on Solana.</p></details>
      <details><summary>Can I see my opponent's score before I play?</summary><p>No. Scores stay hidden until the duel settles, so neither player knows the target.</p></details>
      <details><summary>Where do my winnings go?</summary><p>Straight to the wallet you played with, usually within seconds. You can see each payout transaction under My duels.</p></details>
      <details><summary>Is this gambling?</summary><p>It's a game of skill with real stakes, and it's restricted in some places. You must be 18+ and it must be legal where you live.</p></details></div>`],
    ['responsible', 'Play responsibly', `<p>Only stake what you can afford to lose. Set yourself a limit and take breaks. If staking stops being fun, stop playing.</p>`],
  ];
  app.innerHTML = `<div class="page"><span class="eyebrow"><i></i> The rulebook</span><h1 style="margin-top:16px;font-family:var(--display);font-weight:900;font-size:clamp(34px,5vw,64px);letter-spacing:-.03em">Rules &amp; fair play</h1>
    <div class="anatomy">${SPRITES.map((x) => `<div class="sprite-card"><canvas data-sprite="${x.kind}"></canvas><h3>${x.name}</h3><div class="pts" style="color:${x.color}">${x.pts}</div></div>`).join('')}</div>
    <div class="rules-grid"><nav class="toc">${secs.map(([id, t]) => `<a href="#/rules" data-to="${id}">${t}</a>`).join('')}</nav>
    <div>${secs.map(([id, t, body]) => `<section class="rule-sec" id="r-${id}"><h2>${t}</h2>${body}</section>`).join('')}</div></div></div>${footer()}`;
  cleanup.push(animateSprites());
  document.querySelectorAll<HTMLAnchorElement>('.toc a').forEach((a) => (a.onclick = (e) => { e.preventDefault(); document.getElementById('r-' + a.dataset.to)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  const range = document.getElementById('c-range') as HTMLInputElement;
  const upd = () => {
    const st = Number(range.value), pot = st * 2, f = pot * fee / 100;
    document.getElementById('c-stake')!.textContent = `${fmt(st)} ${sym()}`;
    document.getElementById('c-prize')!.textContent = `${fmt(pot - f)} ${sym()}`;
    document.getElementById('c-feev')!.textContent = `${fmt(f)} ${sym()}`;
    (document.getElementById('c-win') as HTMLElement).style.width = `${100 - fee}%`;
    (document.getElementById('c-fee') as HTMLElement).style.width = `${fee}%`;
  };
  range.oninput = upd; upd();
}

// --------------------------------------------------------------- ROUTER
async function route() {
  cleanup.forEach((f) => f()); cleanup = [];
  visObservers.splice(0).forEach((io) => io.disconnect());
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
    else if (page === 'leaderboard') await leaderboard();
    else if (page === 'rules') rules();
    else if (page === 'welcome') { await home(); playIntro(() => { location.hash = '#/'; }); }
    else { await home(); if (page === 'how') document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' }); }
  } catch (e) { toast(errMsg(e), true); }
}

async function boot() {
  try {
    cfg = await api<Config>('/api/config');
    document.getElementById('net-badge')!.textContent = cfg.mode === 'mock' ? 'demo mode' : cfg.cluster === 'mainnet-beta' ? 'live' : cfg.cluster;
  } catch { cfg = null; document.getElementById('net-badge')!.textContent = 'preview'; }
  renderWallet();
  window.addEventListener('hashchange', route);
  let seen = false;
  try { seen = sessionStorage.getItem('rr_intro') === '1'; } catch {}
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!seen && !reduce && !location.hash.startsWith('#/duel') && !location.hash.startsWith('#/welcome')) playIntro(() => {});
  route();
}
boot();

document.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest('.ca-copy') as HTMLButtonElement | null;
  if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.ca!); } catch { const t = document.createElement('textarea'); t.value = b.dataset.ca!; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
  b.textContent = 'Copied ✓'; setTimeout(() => (b.textContent = 'Copy'), 1500);
});
