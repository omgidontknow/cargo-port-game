// D0 golden runs: every scenario, two seeds, bots where there are calls; a hash every 30 game min plus the end state.
import { createSim } from '../src/sim/sim';
import { SCENARIOS } from '../src/sim/scenarios';
import { makeQuayBot, makeBot } from '../src/game/bots';
import { stintReport } from '../src/sim/stint';
import { writeFileSync, readFileSync, existsSync } from 'fs';
const out: Record<string, string[]> = {};
const only = process.argv[3];
for (const sc of SCENARIOS) for (const seed of [1, 2]) {
  if (only && !sc.id.includes(only)) continue;
  const s = createSim(sc, seed);
  const qb = sc.cards ? makeQuayBot(seed === 1 ? 'fuzz' : 'best', seed) : null;
  const gb = makeBot('good', seed);
  const send = (c: any) => s.dispatch(c);
  const h: string[] = [];
  const end = Math.min(16 * 3600, (sc.stint ? sc.stint.start + sc.stint.length : 16 * 3600));
  while (s.t < end) {
    qb?.step(s, send); gb.step(s, send);
    s.step();
    if (s.tick % 3600 === 0) h.push(s.fingerprint());
    if (s.stintEnded) break;
  }
  h.push(s.fingerprint(), JSON.stringify(s.kpi), String(s.cards.length), JSON.stringify(s.ledger.total), String(s.commandLog.length));
  if (sc.stint && s.stintEnded) h.push(JSON.stringify(stintReport(s)?.score ?? null));
  out[`${sc.id}/${seed}`] = h;
}
const f = process.argv[2];
if (existsSync(f)) {
  const base = JSON.parse(readFileSync(f, 'utf8'));
  let bad = 0;
  for (const k of Object.keys(out)) {
    const a = base[k], b = out[k];
    if (!a) { console.log('NEW', k); continue; }
    const i = a.findIndex((x: string, j: number) => x !== b[j]);
    if (i >= 0 || a.length !== b.length) { bad++; console.log('DIFF', k, 'at', i, a.length, b.length); }
  }
  console.log(bad ? `${bad} differ` : `all ${Object.keys(out).length} identical`);
} else { writeFileSync(f, JSON.stringify(out)); console.log('wrote', Object.keys(out).length); }
