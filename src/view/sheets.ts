/** The modal sheets' content: stint brief, debrief, codex (step C, C3: out of main.ts). */
import type { Sim } from '../sim/sim';
import type { StintReport } from '../sim/stint';
import { TERMS, TERM_CATS } from '../data/terms';
import { hhmm, term } from './fmt';
import { traceText } from './yard';

/** Personal bests per scenario (overall total and each dimension), kept in this browser. */
export type Pb = { total: number; dims: Record<string, number> };

export function briefHtml(sim: Sim, plain: boolean): string {
  const st = sim.scenario.stint!;
  return `<div class="kicker">Act I · hands-on stint</div><h2>${st.title}</h2>
    <p class="dim">${sim.scenario.blurb}</p>
    <ul>${st.brief.map((b) => `<li>${b}</li>`).join('')}</ul>
    ${plain ? `<div class="plain">${st.role === 'quay' && sim.manager
    ? 'In plain words: two ships are being worked at once, one at each berth. Each has a supervisor who decides which crane works which part of the ship. You decide who works where: a crane only works with a gang of dockers, and there are fewer gangs than cranes. Send a gang to the crane that needs it most, or pay for an extra gang on overtime. When a ship is running late, a call comes to you showing what each answer does to both ships.'
    : st.role === 'quay'
    ? 'In plain words: a ship is being unloaded and loaded by up to three big cranes. First you decide which crane works which part of the ship (the split): tap a bay, then a crane. Each crane then works its own row of bays (its lane). The ship is done when the slowest crane is done, and she must be done by a set time. Some problems come to you as calls with two or three answers; each shows what it does to the finish time and to how many hours of dock labour you pay for. Pick one, or the supervisor picks a safe default for you.'
    : st.role === 'gate'
    ? 'In plain words: lorries arrive at the terminal gate one by one. For each, read the card: green ticks are fine, red crosses are problems. Let good trucks in, send fixable problems to the office (the trouble window), and turn away trucks whose problem only someone else can fix. Unsure? Press "What should I do?".'
    : 'In plain words: you drive the machine that stacks containers. Lorries and tractors wait beside your stacks. Pick one, then tap where its box goes, or dig out the box it wants. Boxes buried under others take extra moves, so think about what will be needed first.'}</div>` : ''}
    <p class="dim">${st.endsWithShip && sim.manager ? `The shift ends with the last ship's last box: at ×${st.speed} about ${Math.round(st.length / st.speed / 60 * 0.75)} real minutes, plus the time you spend on calls.` : st.endsWithShip ? `The shift ends with her last box, about five game hours: at ×${st.speed} about ${Math.round(5 * 3600 / st.speed / 60)} real minutes, plus the time you spend on calls (a call slows the game to ×1).` : `Shift length ${st.length / 60} game minutes at ×${st.speed} (about ${Math.round(st.length / st.speed / 60)} real minutes).`} Space pauses. Dotted words explain themselves: hover or tap them.</p>
    ${st.variants ? `<div class="variants"><span class="dim">Reach stackers:</span> <div class="seg" role="group" aria-label="How the machines work">${st.variants.map((v) => `<button class="${v.id === sim.scenario.id ? 'on' : ''}" data-action="stint.variant:${v.id}" aria-pressed="${v.id === sim.scenario.id}">${v.label}</button>`).join('')}</div></div>` : ''}
    <div class="btns"><button class="primary" data-action="stint.begin">Start the shift</button><button data-action="codex.open">Codex</button></div>`;
}

/** The end-of-shift (or so-far) report, with personal bests (`old`). */
export function debriefHtml(r: StintReport, old: Pb | null, shiftStart: number): string {
  const best = (v: number, b: number | undefined) => b === undefined ? '' : v > b ? ' <span class="ok">new best!</span>' : ` <span class="dim">best ${b}</span>`;
  const dimRows = r.dims.map((d) => `<tr><th>${d.label}</th><td><span class="grade g${d.grade}">${d.grade}</span> ${d.score}${best(d.score, old?.dims[d.key])}</td></tr>`).join('');
  const losses = r.losses.length ? `<h3>Biggest time losses</h3><ul class="mist">${r.losses.map((l) => `<li><span class="dim">${hhmm(l.t)}</span> ${traceText(l, shiftStart)}</li>`).join('')}</ul>` : '';
  return `<div class="kicker">${r.over ? 'Shift over' : `Debrief so far (${Math.round(r.minutes)} min)`}</div><h2>${r.title}: <span class="grade g${r.grade}">${r.grade}</span> <span class="score">${r.score}/100</span>${best(r.score, old?.total)}</h2>
    <table class="rep dims">${dimRows}</table>
    ${losses}
    ${r.timeWent?.length ? `<h3>Where the time went</h3><ul class="mist">${r.timeWent.map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}
    ${r.calls.length ? `<h3>The calls</h3><ul class="mist">${r.calls.map((c) => `<li>${c}</li>`).join('')}</ul>` : ''}
    ${r.decisions?.some((d) => d.whatIf) ? `<h3>What if you hadn't?</h3><p class="dim small">Replays the night from the same start without that one decision${r.decisions.some((d) => d.whatIf === 'split') ? ' (your split: with the supervisor\'s even split instead)' : ''}. Everything else as it happened; calls answered as you did where they still come up.</p>
    <ul class="mist wif">${r.decisions.filter((d) => d.whatIf).map((d) => `<li><span class="dim">${hhmm(d.t)}</span> ${d.text} <button class="small" data-action="debrief.whatif:${d.idx}">${d.whatIf === 'split' ? 'Replay with the even split' : 'Replay without it'}</button> <span class="wifr" id="wif-${d.idx}"></span></li>`).join('')}</ul>` : ''}
    <h3>The numbers</h3>
    <table class="rep">${r.lines.map((l) => `<tr><th>${l.term ? term(l.term, l.label) : l.label}</th><td>${l.value}</td></tr>${l.note ? `<tr class="note"><td colspan="2">${l.note}</td></tr>` : ''}`).join('')}</table>
    ${r.penalties.length ? `<h3>Points lost</h3><ul class="pen">${r.penalties.map((p) => `<li>${p.what}: <b>−${Math.round(p.points)}</b></li>`).join('')}</ul>` : '<p class="ok">No points lost. Clean shift.</p>'}
    ${r.mistakes.length ? `<h3>Mistakes</h3><ul class="mist">${r.mistakes.map((m, i) => `<li>${m}${r.mistakeRefs[i] !== undefined ? ` <button class="small" data-action="gate.review:d${r.mistakeRefs[i]}">Review</button>` : ''}</li>`).join('')}</ul>` : ''}
    <p class="dim small">Score is a game measure (INVENTED, see ASSUMPTIONS A-022). The KPI names are real.</p>
    <div class="btns"><button class="primary" data-action="stint.continue">${r.over ? 'Keep playing' : 'Back to work'}</button><button data-action="stint.again">Try again (new night)</button><button data-action="codex.open">Codex</button></div>`;
}

export function codexHtml(key?: string): string {
  const groups = TERM_CATS.map((cat) => {
    const items = Object.entries(TERMS).filter(([, t]) => t.cat === cat).map(([k, t]) => `<div class="cx ${k === key ? 'hit' : ''}" id="cx-${k}"><b>${t.term}</b> <span class="tag t${t.tag}">${t.tag}</span><div>${t.def}</div></div>`).join('');
    return `<h3>${cat}</h3>${items}`;
  }).join('');
  return `<div class="kicker">Codex</div><h2>Terms of the trade</h2><p class="dim small">REAL = how real terminals do it; SIMPLIFIED = real idea, simplified here; INVENTED = a game device.</p>${groups}<div class="btns"><button class="primary" data-action="codex.close">Close</button></div>`;
}
