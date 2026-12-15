import { it } from 'vitest';
import { writeFileSync } from 'fs';
import { buildLayout } from '../src/sim/layout';
import { Diagram } from '../src/view/diagram';
it('dump', () => {
  const L = buildLayout({ zones: 2, tractors: 6, landside: true });
  const D = new Diagram(L);
  const f = (ps: {x:number;y:number}[]) => ps.map((p) => `(${p.x.toFixed(0)},${p.y.toFixed(0)})`).join(' ');
  const out = L.net.links.map((l) => `${l.name} [${l.kind}] ${l.from}->${l.to} len ${l.line.length.toFixed(1)}\n   W ${f(l.line.pts)}\n   D ${f(D.lines[l.id].pts)}`).join('\n');
  const st = L.net.stands.map((s) => `${s.name} ${s.kind} link ${s.link} x ${s.x}`).join('\n');
  writeFileSync('/tmp/claude-0/s/800305578207/scratchpad/links.txt', out + '\nSTANDS\n' + st + '\nbounds ' + L.bounds + ' D ' + D.bounds + '\n' + JSON.stringify(Object.keys(L)));
});
