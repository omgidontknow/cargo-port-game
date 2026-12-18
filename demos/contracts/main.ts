/**
 * Contracts demo: page, the weekly berth chart and input. The sim (sim.ts) is headless; this file only reads it and
 * sends commands. Branch preview only.
 */
import { ContractSim, EXISTING, NEW, ASK, WEEK, WEEKS, GANGS, DAYS, LIMITS, OVERTIME_K, GOODWILL_K, RENEW_K, REALISM, hhmm, stayOf, playWeek, runYes, runPlanner, type Cmd, type Terms, type CallResult } from './sim';

declare const __BUILD__: string;
const BUILD = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'dev';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const cv = $<HTMLCanvasElement>('cv'), ctx = cv.getContext('2d')!;
const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed')) || 1 + Math.floor(Math.random() * 9999);
let sim = new ContractSim(seed);
let offer: Terms = { ...ASK };
let overtime = false, first = false;

// ------------------------------------------------------------------ selectable text (owner rule)
let pressed: HTMLElement | null = null;
addEventListener('pointerdown', (e) => { pressed = e.target as HTMLElement; }, true);
addEventListener('pointerup', () => { setTimeout(() => { pressed = null; refresh(); }, 0); }, true);
addEventListener('pointercancel', () => { pressed = null; }, true);
addEventListener('click', (e) => {
  const s = getSelection();
  if (s && !s.isCollapsed && s.toString().trim() && !(e.target as HTMLElement).closest('button')) e.stopPropagation();
}, true);
function held(el: HTMLElement): boolean {
  if (pressed && el.contains(pressed)) return true;
  const s = getSelection();
  return !!s && !s.isCollapsed && ((!!s.anchorNode && el.contains(s.anchorNode)) || (!!s.focusNode && el.contains(s.focusNode)));
}
function put(el: HTMLElement, html: string): void { const e = el as HTMLElement & { _h?: string }; if (e._h !== html && !held(el)) { el.innerHTML = html; e._h = html; } }
function send(cmd: Cmd): void { const err = sim.command(cmd); if (err) toast(err, true); refresh(); }
let toastT = 0;
function toast(text: string, err = false): void { const t = $('toast'); t.textContent = text; t.className = err ? 'err' : ''; clearTimeout(toastT); toastT = window.setTimeout(() => { t.textContent = ''; }, 3200); }
const k = (x: number) => `£${Math.round(x)}k`;

// ------------------------------------------------------------------ the week chart
const LINE_COL: Record<string, string> = { Northline: '#56b4e9', Merida: '#e69f00', 'Kestrel Lines': '#a78bfa', 'Orient Star': '#f0e442' };
let W = 0, H = 0, L = 60, R = 10, T = 30, ROW = 46;
function fit(): void {
  const wrap = cv.parentElement!, r0 = wrap.getBoundingClientRect();
  if (r0.width < 700) wrap.style.height = '300px'; else wrap.style.height = '';
  const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
  W = r.width; H = r.height;
  cv.width = Math.round(W * d); cv.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
  L = W < 600 ? 34 : 60; ROW = Math.min(110, Math.max(40, (H - 150) / 3));
}
addEventListener('resize', () => { fit(); draw(); });
const xh = (h: number) => L + (h / WEEK) * (W - L - R);
/** What the chart shows: the plan on time (talking), or this week's ETAs with your choices (running). */
function shown(): { calls: CallResult[]; terms: Terms; label: string } {
  if (sim.phase === 'talk' || sim.phase === 'walked') return { calls: playWeek(offer, [...EXISTING, null].map(() => 0), false, false).calls, terms: offer, label: 'Your offer, if every ship came on time' };
  if (sim.phase === 'run') return { calls: sim.preview(overtime, first).calls, terms: sim.terms, label: `Week ${sim.weeks.length + 1}: this week's ETAs, with your choices` };
  const last = sim.weeks[sim.weeks.length - 1];
  return { calls: last ? last.calls : [], terms: sim.terms, label: `Week ${WEEKS}, as it happened` };
}
function gangUse(calls: CallResult[], terms: Terms): number[] {
  // Approximate gangs in use per hour from the shown calls (working between berthed+2 and done-2).
  const use = Array(WEEK).fill(0);
  const all = [...EXISTING, { ...EXISTING[0], name: NEW.name, cranes: terms.cranes }];
  calls.forEach((c, i) => { for (let h = Math.max(0, c.berthed + 2); h < Math.min(WEEK, c.done - 2); h++) use[h] += all[i].cranes; });
  return use;
}
function draw(): void {
  ctx.clearRect(0, 0, W, H);
  const narrow = W < 600;
  const { calls, terms, label } = shown();
  ctx.font = `bold ${narrow ? 12 : 13}px system-ui`; ctx.fillStyle = '#d9e2ea'; ctx.fillText(label, L, 18);
  // Days.
  for (let d = 0; d <= 7; d++) {
    const x = xh(d * 24); ctx.strokeStyle = '#2a353e'; ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, T + ROW * 2 + 26 + Math.max(40, ROW * 0.8)); ctx.stroke();
    if (d < 7) { ctx.fillStyle = '#8796a3'; ctx.font = `${narrow ? 10 : 12}px system-ui`; ctx.fillText(narrow ? DAYS[d].slice(0, 2) : DAYS[d], x + 4, T + 12); }
  }
  // Berth rows.
  for (let b = 0; b < 2; b++) {
    const y = T + 18 + b * ROW;
    ctx.fillStyle = '#16212a'; ctx.fillRect(L, y, W - L - R, ROW - 6);
    ctx.fillStyle = '#d9e2ea'; ctx.font = `bold ${narrow ? 11 : 13}px system-ui`; ctx.fillText(b ? 'B2' : 'B1', 6, y + ROW / 2);
  }
  const all = [...EXISTING, { name: NEW.name, line: NEW.line, berth: 0, window: terms.window, moves: NEW.moves, cranes: terms.cranes }];
  calls.forEach((c, i) => {
    const call = all[i], y = T + 18 + call.berth * ROW + 4, h = ROW - 14, isNew = i === all.length - 1;
    const col = LINE_COL[call.line] ?? '#888';
    // Waiting at anchor: hatched from arrival to berthing.
    if (c.wait > 0) { ctx.fillStyle = '#e8643c55'; ctx.fillRect(xh(c.arrive), y + h - 6, xh(c.berthed) - xh(c.arrive), 6); }
    const x0 = xh(Math.max(0, c.berthed)), x1 = xh(Math.min(WEEK + 24, c.done));
    ctx.globalAlpha = isNew ? 0.95 : 0.75; ctx.fillStyle = col; ctx.fillRect(x0, y, Math.max(2, x1 - x0), h - 8); ctx.globalAlpha = 1;
    if (isNew) {
      // The guarantee: from the window (or arrival if later) for the promised stay.
      const g0 = Math.max(c.arrive, terms.window), g1 = g0 + stayOf(terms);
      ctx.strokeStyle = '#ffffff'; ctx.setLineDash([4, 3]); ctx.lineWidth = 2; ctx.strokeRect(xh(g0), y - 2, xh(g1) - xh(g0), h - 4); ctx.setLineDash([]); ctx.lineWidth = 1;
      if (c.done > g1 + 0.5) { ctx.fillStyle = '#e8643c'; ctx.fillRect(xh(g1), y + h - 12, xh(c.done) - xh(g1), 4); }
    }
    ctx.fillStyle = '#0f1418'; ctx.font = `bold ${narrow ? 9 : 11}px system-ui`;
    const name = narrow ? call.name.split(' ').map((s) => s[0]).join('') : call.name;
    if (x1 - x0 > ctx.measureText(name).width + 6) ctx.fillText(name, x0 + 4, y + 14);
    if (!narrow && x1 - x0 > 60) { ctx.font = '10px system-ui'; ctx.fillText(`${call.cranes} cranes`, x0 + 4, y + 27); }
  });
  // Gangs strip.
  const gy = T + 18 + ROW * 2 + 8, gh = Math.max(40, ROW * 0.8);
  ctx.fillStyle = '#d9e2ea'; ctx.font = `bold ${narrow ? 10 : 12}px system-ui`; ctx.fillText(narrow ? 'Gangs' : 'Gangs', 4, gy + 24);
  const use = gangUse(calls, terms);
  for (let h = 0; h < WEEK; h++) {
    const u = use[h]; if (!u) continue;
    const over = u > GANGS;
    ctx.fillStyle = over ? '#e8643c' : u === GANGS ? '#f0b84a' : '#2f7a55';
    const bh = (Math.min(u, GANGS + 2) / (GANGS + 2)) * gh;
    ctx.fillRect(xh(h), gy + gh - bh, Math.max(1, xh(h + 1) - xh(h)), bh);
  }
  ctx.strokeStyle = '#ffffff55'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(L, gy + gh - (GANGS / (GANGS + 2)) * gh); ctx.lineTo(W - R, gy + gh - (GANGS / (GANGS + 2)) * gh); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#8796a3'; ctx.font = '10px system-ui'; ctx.fillText(`${GANGS} gangs`, W - R - 46, gy + gh - (GANGS / (GANGS + 2)) * gh - 3);
  // Key.
  ctx.font = `${narrow ? 10 : 11}px system-ui`; ctx.fillStyle = '#8796a3';
  const ky = gy + gh + 22;
  ctx.fillText(narrow ? 'dashed: guarantee · red: over it, or waiting' : 'white dashed box: what you guarantee · red bar: over the guarantee · red strip under a ship: waiting at anchor · gangs: red when ships want more than you have', L, ky);
  if (sim.phase === 'talk') { ctx.fillStyle = '#f0e442'; ctx.fillText(narrow ? 'drag the yellow ship to move the window' : 'Drag the yellow ship (Gulf Express) along B1 to move the berth window.', L, ky + 16); }
}
// Drag the new call's window (talking only).
let dragging = false;
function windowAt(e: PointerEvent): number { const r = cv.getBoundingClientRect(); const h = ((e.clientX - r.left - L) / (W - L - R)) * WEEK - stayOf(offer) / 2; return ((Math.round(h / 2) * 2) % WEEK + WEEK) % WEEK; }
cv.addEventListener('pointerdown', (e) => {
  if (sim.phase !== 'talk') return;
  const r = cv.getBoundingClientRect(), y = e.clientY - r.top;
  if (y < T + 18 || y > T + 18 + ROW) return;
  dragging = true; cv.setPointerCapture(e.pointerId); offer.window = windowAt(e); refresh();
});
cv.addEventListener('pointermove', (e) => { if (dragging) { offer.window = windowAt(e); refresh(); } });
cv.addEventListener('pointerup', () => { dragging = false; });

// ------------------------------------------------------------------ panels
function kpis(): string {
  const s = sim.score();
  return `<span class="kpi"><small>Stage</small><b>${sim.phase === 'talk' ? `Talking · round ${sim.round + 1}` : sim.phase === 'run' ? `Week ${sim.weeks.length + 1} / ${WEEKS}` : sim.phase === 'walked' ? 'They walked' : 'Done'}</b></span>
    <span class="kpi"><small>Earned so far</small><b>${k(s.revenue - s.penalty - s.overtime - s.goodwill)}</b></span>
    <span class="kpi ${s.penalty ? 'bad' : ''}"><small>Penalties</small><b>${k(s.penalty)}</b></span>
    <span class="kpi ${sim.rating < 55 ? 'warn' : 'ok'}"><small>Orient Star's rating</small><b>${Math.round(sim.rating)}</b></span>`;
}
function termsLine(t: Terms): string { return `berth ${hhmm(t.window)} · ${t.cranes} cranes (stay ${stayOf(t).toFixed(0)} h) · £${t.price} a move · £${t.penalty}k an hour over`; }
function talkCard(): string {
  const p = playWeek(offer, [...EXISTING, null].map(() => 0), false, false).calls;
  const nc = p[p.length - 1], over = Math.max(0, nc.stay - nc.wait - stayOf(offer)) + Math.max(0, nc.wait - 2);
  const usual = EXISTING.map((c) => c.moves / (c.cranes * 25) + 4);
  const lostH = p.slice(0, -1).reduce((a, c, i) => a + Math.max(0, c.stay - usual[i] - 1), 0);
  const step = (id: string, label: string, val: string) => `<div class="row"><span class="lbl">${label}</span><button data-st="${id}" data-d="-1">−</button><b class="val">${val}</b><button data-st="${id}" data-d="1">+</button></div>`;
  return `<div class="card ask"><div class="t">Your offer (round ${sim.round + 1})</div>
    ${step('window', 'Berth', hhmm(offer.window))}
    <div class="row"><span class="lbl">Cranes</span>${[2, 3, 4].map((c) => `<button data-cr="${c}" class="${offer.cranes === c ? 'on' : ''}">${c}</button>`).join('')}<span class="sb">guaranteed stay ${stayOf(offer).toFixed(0)} h</span></div>
    ${step('price', 'Price', `£${offer.price} a move`)}
    ${step('penalty', 'Penalty', `£${offer.penalty}k an hour`)}
    <p class="sb">Each call earns ${k((NEW.moves * offer.price) / 1000)}. If every ship came on time: ${over > 0.5 ? `<span class="badt">${over.toFixed(0)} h over the guarantee (${k(over * offer.penalty)} a week)</span>` : 'inside the guarantee'}${lostH > 0.5 ? `, other lines lose ${lostH.toFixed(0)} ship-hours (${k(lostH * GOODWILL_K)})` : ''}. Ships are rarely on time.</p>
    <div class="row"><button class="primary" data-offer>Send offer</button><button data-accept>Accept their terms</button><button data-reset title="Back to what they asked for">Reset</button></div></div>
    <div class="card"><b>Orient Star asked for</b><p class="sb">${termsLine(ASK)}</p><p class="hint">They won't say what matters most to them; their replies hint at it. They won't talk forever.</p></div>`;
}
function weekCard(): string {
  if (sim.phase !== 'run') return '';
  const p = sim.preview(overtime, first), nc = p.calls[p.calls.length - 1];
  const late = p.calls.map((c, i) => ({ c, i })).filter(({ c, i }) => i < EXISTING.length && c.arrive - EXISTING[i].window >= 4).map(({ c, i }) => `${EXISTING[i].name} ${c.arrive - EXISTING[i].window} h late`);
  return `<div class="card ask"><div class="t">Week ${sim.weeks.length + 1} of ${WEEKS}</div>
    <p>ETAs: ${late.length ? late.join(', ') : 'everyone near their window'}; ${NEW.name} ${(() => { const d = nc.arrive - sim.terms.window; return d > 0 ? `${d} h late` : d < 0 ? `${-d} h early` : 'on time'; })()}.</p>
    <p>Forecast: alongside ${hhmm(nc.berthed)}, sails ${hhmm(nc.done)}. ${p.overrunH > 0.5 ? `<span class="badt">${p.overrunH.toFixed(0)} h over the guarantee: ${k(p.overrunH * sim.terms.penalty)} penalty</span>` : 'Inside the guarantee.'} ${p.goodwillH > 0.5 ? `Other lines lose ${p.goodwillH.toFixed(0)} ship-hours (${k(p.goodwillH * GOODWILL_K)}).` : ''}</p>
    <div class="row"><button data-ot class="${overtime ? 'on' : ''}">Overtime gang on ${NEW.name} (${k(OVERTIME_K)})</button><button data-first class="${first ? 'on' : ''}">${NEW.name} first for gangs</button></div>
    <div class="row"><button class="primary" data-week>Run the week</button></div></div>`;
}
function weeksTable(): string {
  if (!sim.weeks.length) return '';
  const rows = sim.weeks.map((w) => `<tr><td>${w.w + 1}</td><td>${w.overrunH > 0.5 ? `${w.overrunH.toFixed(0)} h` : '–'}</td><td>${k(w.revenue - w.penalty - w.overtime - w.goodwill)}</td><td class="sb">${[w.penalty ? `pen ${k(w.penalty)}` : '', w.overtime ? 'OT' : '', w.first ? 'first' : '', w.goodwill ? `others ${k(w.goodwill)}` : ''].filter(Boolean).join(' · ')}</td><td>${Math.round(w.rating)}</td></tr>`).join('');
  return `<div class="card"><b>Weeks</b><table class="cat"><tr><th>#</th><th>Over</th><th>Net</th><th></th><th>Rating</th></tr>${rows}</table>${sim.phase === 'done' || sim.phase === 'walked' ? '<div class="row"><button class="primary" data-debrief>Debrief</button></div>' : ''}</div>`;
}
function chat(): string { return sim.chat.slice(-30).reverse().map((r) => `<div><b>${r.who}</b> <span class="${r.tone === 'ok' ? 'good' : r.tone}">${r.text}</span></div>`).join(''); }
function refresh(): void {
  put($('kpiBar'), kpis());
  put($('main1'), sim.phase === 'talk' ? talkCard() : sim.phase === 'walked' ? `<div class="card"><b>No deal.</b> <p class="sb">Orient Star took ${NEW.name} to a rival.</p><div class="row"><button class="primary" data-debrief>Debrief</button></div></div>` : `${weekCard()}<div class="card"><b>Signed</b><p class="sb">${termsLine(sim.terms)}</p></div>`);
  put($('weeks'), weeksTable());
  put($('radio'), chat());
  draw();
}
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.id === 'help') { brief(); return; }
  if (d.st) {
    const n = Number(d.d);
    if (d.st === 'window') offer.window = ((offer.window + n * 2) % WEEK + WEEK) % WEEK;
    if (d.st === 'price') offer.price = Math.max(LIMITS.price[0], Math.min(LIMITS.price[1], offer.price + n * 2));
    if (d.st === 'penalty') offer.penalty = Math.max(LIMITS.penalty[0], Math.min(LIMITS.penalty[1], offer.penalty + n));
    refresh(); return;
  }
  if (d.cr) { offer.cranes = Number(d.cr); refresh(); return; }
  if (d.reset !== undefined) { offer = { ...ASK }; refresh(); return; }
  if (d.offer !== undefined) { send({ c: 'offer', terms: { ...offer } }); return; }
  if (d.accept !== undefined) { send({ c: 'accept' }); return; }
  if (d.ot !== undefined) { overtime = !overtime; refresh(); return; }
  if (d.first !== undefined) { first = !first; refresh(); return; }
  if (d.week !== undefined) { send({ c: 'week', overtime, first }); overtime = false; first = false; refresh(); if (sim.phase === 'done') setTimeout(debrief, 600); return; }
  if (d.debrief !== undefined) { debrief(); return; }
  if (d.again) { restart(Number(d.again)); return; }
  if (d.start !== undefined) { $('sheet').hidden = true; return; }
});

// ------------------------------------------------------------------ brief and debrief
function brief(): void {
  $('sheetBox').innerHTML = `<div class="kick">Demo · commercial manager</div><h2>Contracts</h2>
    <p>Orient Star wants to bring <b>${NEW.name}</b> to Coldharbour: one call a week, ${NEW.moves} moves, ${NEW.loa} m ships that only fit B1. Your berths already run a weekly plan for six services, and you have ${GANGS} crane gangs a shift.</p>
    <p>Agree the terms: the <b>berth window</b> (when she's due), the <b>cranes</b> you guarantee (which sets her guaranteed time alongside), the <b>price</b> a move, and the <b>penalty</b> for every hour she stays beyond the guarantee. Then live with them for ${WEEKS} weeks: ships come early and late, and gangs can only be in one place.</p>
    <h4>What you can do</h4><ul><li>Set an offer and send it; the line replies. Or accept their terms.</li><li>Each week: see the ETAs and the forecast, put an overtime gang on her (${k(OVERTIME_K)}), or give her the gangs first (other lines then wait, which costs goodwill).</li></ul>
    <p>Score: what the contract earned (moves × price, less penalties, overtime and goodwill), plus ${k(RENEW_K)} if they renew.</p>
    <p class="small">Seed ${seed}: the same seed gives the same line and the same ETAs.</p>
    <div class="btns"><button class="primary" data-start>Start</button></div>`;
  $('sheet').hidden = false;
}
function debrief(): void {
  const s = sim.score(), y = runYes(seed).score(), p = runPlanner(seed).score();
  const row = (n: string, x: typeof s) => `<tr><th>${n}</th><td>${k(x.total)}</td><td>earned ${k(x.revenue)} · penalties ${k(x.penalty)} · overtime ${k(x.overtime)} · other lines ${k(x.goodwill)}${x.renewal ? ' · renewed' : ''}</td></tr>`;
  $('sheetBox').innerHTML = `<div class="kick">${sim.phase === 'walked' ? 'No deal' : `${WEEKS} weeks done`}</div><h2>Debrief</h2>
    <div class="big">${k(s.total)}</div><p class="small">grade <span class="gr g${s.grade}">${s.grade}</span>${sim.phase === 'done' ? ` · signed: ${termsLine(sim.terms)}` : ''}</p>
    <table class="res">${row('You', s)}${row('Say yes', y)}${row('Simple planner', p)}</table>
    <p class="small"><b>Say yes</b> takes the line's terms: Tuesday 06:00 lands her right behind North Sea Express. <b>Simple planner</b> picks the window that fits if every ship is on time, haggles a few rounds, and buys overtime when it's cheaper than the penalty.</p>
    <div class="btns"><button class="primary" data-again="${seed}">Replay this line</button><button data-again="0">Another line</button></div>`;
  $('sheet').hidden = false;
}
function restart(sd: number): void {
  seed = sd || 1 + Math.floor(Math.random() * 9999);
  sim = new ContractSim(seed); offer = { ...ASK }; overtime = false; first = false;
  history.replaceState(null, '', `?seed=${seed}`);
  brief(); refresh();
}

$('build').textContent = BUILD;
put($('realList'), REALISM.map(([tag, text]) => `<div><span class="tag ${tag}">${tag}</span>${text}</div>`).join(''));
fit(); refresh(); brief();
