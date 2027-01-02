// Smoke checks for scripts/smoke/run.mjs. Each takes { page, base, view, shot } and returns a list of problems
// (empty: passed). Page errors are caught by the runner. Add a check here when a change needs one.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Open a scenario fresh; begin the stint if it has a brief. */
async function open(page, base, scenario, extra = '') {
  await page.goto(`${base}/?scenario=${scenario}&seed=1&new=1${extra}`);
  // The brief (Begin) or, for scenarios without one, the running game (its time controls).
  await page.waitForSelector('[data-action="stint.begin"], [data-action="time.togglePause"]', { state: 'attached', timeout: 20000 });
  const begin = await page.$('[data-action="stint.begin"]');
  if (begin) await begin.click();
  await page.waitForSelector('[data-action="time.togglePause"]', { state: 'attached', timeout: 20000 });
}
const speed = (page, x) => page.evaluate((x) => document.querySelector(`[data-action="time.speed:${x}"]`)?.click(), x);
const pause = (page) => page.evaluate(() => document.querySelector('[data-action="time.togglePause"]')?.click());

/** Order the first drop job at a TP into a free stack (yard Acts). */
async function orderDrop(page) {
  await page.evaluate(() => document.querySelector('.jobs .job.k-drop:not(.done)')?.click());
  await wait(150);
  await page.evaluate(() => { const st = [...document.querySelectorAll('.plan .stk:not(.full)')]; st[st.length - 1]?.click(); });
  await wait(250);
}

export const checks = {
  /** #68: the dev menu opens with dev-only tools; no speed or pause buttons (the top bar has them). */
  async dev({ page, base, shot }) {
    await page.goto(`${base}/?scenario=gate-stint&seed=1&new=1`);
    await page.waitForSelector('#devBtn', { state: 'attached' });
    const begin = await page.$('[data-action="stint.begin"]'); if (begin) await begin.click();
    await page.click('#devBtn');
    await page.waitForSelector('#dev h4');
    const r = await page.$$eval('#dev', ([d]) => ({ heads: [...d.querySelectorAll('h4')].map((h) => h.textContent), speed: d.querySelectorAll('[data-action^="time.speed"], [data-action="time.togglePause"], [data-action="dev.plain"], [data-action^="dev.grant"]').length, step: !!d.querySelector('[data-action="time.step"]') }));
    await shot('menu');
    const fails = [];
    if (r.speed) fails.push(`dev menu still has ${r.speed} top-bar duplicate(s)`);
    if (!r.step) fails.push('no Step button');
    if (!r.heads.includes('Debug') || !r.heads.includes('Send trucks now')) fails.push(`sections: ${r.heads.join(', ')}`);
    return fails;
  },
  /** The demo pages (on main at demos/<name>/, not linked from the game) load and draw without a page error. */
  async demos({ page, base }) {
    const fails = [];
    for (const d of ['quay', 'bay', 'berths', 'control', 'dispatch', 'berthplan', 'yardplan', 'grow', 'contracts']) {
      const r = await page.goto(`${base}/demos/${d}/`);
      if (!r || !r.ok()) { fails.push(`${d}: HTTP ${r?.status()}`); continue; }
      await page.waitForTimeout(800);
      if (!(await page.evaluate(() => document.body.innerText.trim().length > 20))) fails.push(`${d}: page is blank`);
    }
    return fails;
  },
  /** The #6 style frame (PixiJS, WebGL) draws the live sim: a canvas fills the map and no page error. */
  async styleframe({ page, base, view, shot }) {
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(`${base}/demos/styleframe/?light=night&still=1`);
    await page.waitForFunction(() => window.__frameReady, null, { timeout: 30000 }).catch(() => errs.push('never ready'));
    const r = await page.evaluate(() => { const c = document.querySelector('#map canvas'); return c ? c.getBoundingClientRect().height : 0; });
    await shot('frame');
    if (view === 'phone') {
      // Touch: a one-finger swipe pans, a two-finger pinch zooms (owner playtest: neither was reliable).
      const cdp = await page.context().newCDPSession(page);
      const T = (type, ps) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ps.map(([x, y], id) => ({ x, y, id })) });
      const cam = () => page.evaluate(() => window.__cam());
      const c0 = await cam();
      await T('touchStart', [[200, 400]]); for (let i = 1; i <= 10; i++) await T('touchMove', [[200 - i * 10, 400]]); await T('touchEnd', []);
      const c1 = await cam();
      await T('touchStart', [[180, 400], [220, 400]]); for (let i = 1; i <= 10; i++) await T('touchMove', [[180 - i * 8, 400], [220 + i * 8, 400]]); await T('touchEnd', []);
      const c2 = await cam();
      if (Math.abs((c1.x - c0.x) * c0.scale - 100) > 2) errs.push(`swipe moved ${((c1.x - c0.x) * c0.scale).toFixed(0)} px, not 100`);
      if (Math.abs(c2.scale / c1.scale - 5) > 0.1) errs.push(`pinch zoomed ×${(c2.scale / c1.scale).toFixed(2)}, not ×5`);
    }
    return [...errs, ...(r > 100 ? [] : [`canvas height ${r}`])];
  },
  /** #6: the site plan draws its art in WebGL under the Canvas overlay (labels, rings) and takes taps through it. */
  async mapgl({ page, base, shot }) {
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('so.mapMode', 'plan'));
    await page.goto(`${base}/?new=1&scenario=sb-three&seed=1`);
    await page.waitForFunction(() => document.body.dataset.art === 'gl', null, { timeout: 30000 }).catch(() => errs.push('WebGL art layer never started'));
    await page.waitForTimeout(2500);
    const r = await page.evaluate(() => {
      const w = document.getElementById('world'), gl = w.parentElement.querySelector('canvas:not(#world)');
      const b = w.getBoundingClientRect(), top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return { gl: !!gl, glH: gl ? gl.getBoundingClientRect().height : 0, wH: b.height, onTop: top === w };
    });
    await shot('plan');
    if (!r.gl) errs.push('no WebGL canvas');
    else if (Math.abs(r.glH - r.wH) > 2) errs.push(`WebGL canvas ${r.glH} px tall, map ${r.wH} px`);
    if (!r.onTop) errs.push('the overlay canvas is not on top (taps and labels would be hidden)');
    return errs;
  },
  /** Every scenario in the picker loads, starts with its speed button on, and runs a few seconds without a page error. */
  async acts({ page, base }) {
    await page.goto(`${base}/?new=1`);
    await page.waitForSelector('#scenario option', { state: 'attached' });
    const ids = await page.$$eval('#scenario option', (o) => o.map((x) => x.value).filter(Boolean));
    const fails = [];
    for (const id of ids) {
      try {
        await open(page, base, id);
        // Owner playtest (2027-01-01): the speed it starts at is one of the buttons, and that button shows as on.
        if (!(await page.$('[data-action^="time.speed"].on'))) fails.push(`${id}: no speed button shows as on at the start`);
        await speed(page, 30); await wait(1500);
      }
      catch (e) { fails.push(`${id}: ${e.message.split('\n')[0]}`); }
    }
    return fails;
  },

  /** #91/#92: TP job rows in fixed columns, one line (two on a phone), never overflowing; badges in the orders. */
  async yard({ page, base, view, shot }) {
    const fails = [];
    for (const sc of ['yard-stint', 'yard-two-stint']) {
      await open(page, base, sc);
      await speed(page, 5);
      await page.waitForFunction(() => document.querySelectorAll('.jobs .job.k-drop').length >= 1, null, { timeout: 60000 }).catch(() => fails.push(`${sc}: no drop job within 60 s`));
      await pause(page);
      await orderDrop(page);
      const rows = await page.$$eval('.jobs .job', (e) => e.map((x) => ({ h: Math.round(x.getBoundingClientRect().height), over: x.scrollWidth > x.clientWidth + 1 })));
      if (rows.some((r) => r.over)) fails.push(`${sc}: a TP row overflows`);
      if (new Set(rows.map((r) => r.h)).size > 1) fails.push(`${sc}: TP rows differ in height (${rows.map((r) => r.h).join(', ')})`);
      const lefts = await page.$$eval('.jobs .job:not(.empty) .jk', (e) => [...new Set(e.map((x) => Math.round(x.getBoundingClientRect().left)))]);
      if (lefts.length > 1) fails.push(`${sc}: drop/collect column not aligned (${lefts.join(', ')})`);
      if (!(await page.$('.jobs .jobst'))) fails.push(`${sc}: no tag after ordering a drop`);
      // Two machines: the picked one is busy, so the drop is queued and its badge shows in the orders list.
      if (sc === 'yard-two-stint' && !(await page.$('.qlist .qwho .vb'))) fails.push(`${sc}: no vehicle badge in the orders list`);
      // #105: the move under way heads its list with a lock and no drag handle; no Now / Queued labels.
      if (await page.$('.qlist .q.qnow .qh')) fails.push(`${sc}: the move under way has a drag handle`);
      if ((await page.$$('.qlist .q.qnow')).length && !(await page.$('.qlist .q.qnow:first-child .qlock'))) fails.push(`${sc}: the move under way is not first with a lock`);
      if (await page.$('.nowcard .orow')) fails.push(`${sc}: Now / Queued labels still shown`);
      await page.$eval('.jobs', (e) => e.scrollIntoView());
      await shot(sc);
    }
    return fails;
  },

  /** M7 stations view (optional, yard Acts): toggles on, shows every station, orders a drop from a TP card, sets the
   *  holding rule; toggles back off so later checks see the normal console. */
  async stations({ page, base, shot }) {
    const fails = [];
    await open(page, base, 'yard-two-stint');
    await page.click('#stationsBtn').catch(() => fails.push('no Stations view button'));
    await page.waitForSelector('body.stations #stations .sv-blk', { timeout: 10000 }).catch(() => fails.push('stations view did not open'));
    if (await page.$eval('#mapArea', (e) => e.offsetParent !== null).catch(() => false)) fails.push('the map still shows under the stations view');
    // #116 (owner 2027-01-02): the This ship card keeps one height through her stages; note it now, check it later.
    const shipH = () => page.evaluate(() => Math.round(document.querySelector('#stations .sv-top > .sv-berth')?.getBoundingClientRect().height ?? -1));
    const shipStage = () => page.evaluate(() => document.querySelector('#stations .sv-berth .sv-hd .dim')?.textContent ?? '');
    const h0 = await shipH(), st0 = await shipStage();
    for (const k of ['sv-sts', 'sv-pool', 'sv-yq', 'sv-hold', 'sv-trb', 'sv-gate', 'sv-out', 'sv-caps']) if (!(await page.$(`#stations .${k}`))) fails.push(`no .${k} station`);
    if ((await page.$$('#stations .sv-tp')).length !== 4) fails.push('not 4 TP cards');
    if (await page.$('#stations .sv-radio')) fails.push('the radio feed is still in the stations view');
    // #114: number plates in the truck lists are one width, so the text after them lines up.
    const plates = await page.$$eval('#stations .sv-trk .vb.trk', (e) => [...new Set(e.map((x) => Math.round(x.getBoundingClientRect().width)))]);
    if (plates.length > 1) fails.push(`number plates differ in width: ${plates.join(', ')} px`);
    if (await page.$('#stations .dues')) fails.push('the dig-out list is still a panel (it belongs at the trucks\' stations)');
    await speed(page, 30);
    await page.waitForFunction(() => document.querySelectorAll('#stations .sv-tp .job.k-drop').length >= 1, null, { timeout: 60000 }).catch(() => fails.push('no drop job on a TP card within 60 s'));
    await pause(page);
    const before = await page.$$eval('#stations .qlist .q', (e) => e.length);
    await page.evaluate(() => document.querySelector('#stations .sv-tp .job.k-drop:not(.done)')?.click());
    await wait(150);
    await page.evaluate(() => { const st = [...document.querySelectorAll('#stations .plan .stk:not(.full)')]; st[st.length - 1]?.click(); });
    await wait(300);
    const after = await page.$$eval('#stations .qlist .q', (e) => e.length);
    if (after <= before && !(await page.$('#stations .sv-tp .jobst'))) fails.push('ordering a drop from a TP card did nothing');
    // Owner (2027-01-01), M11: the berth view is drawn (ship and crane), no taller than the other cards in its row.
    const bv = await page.evaluate(() => { const b = document.querySelector('#stations .sv-berth'); if (!b) return null;
      const hs = [...document.querySelectorAll('#stations .sv-top > .sv-card:not(.sv-berth)')].map((c) => c.getBoundingClientRect().height);
      return { drawn: b.querySelectorAll('svg.bv rect').length, h: b.getBoundingClientRect().height, rowMax: Math.max(...hs), phone: innerWidth <= 900 }; });
    if (!bv) fails.push('no berth view in the stations top row');
    else {
      if (bv.drawn < 10) fails.push(`berth view not drawn (${bv.drawn} shapes)`);
      if (!bv.phone && bv.h > bv.rowMax + 1) fails.push(`berth view ${Math.round(bv.h)} px tall, taller than its row's cards (${Math.round(bv.rowMax)})`);
    }
    // #116: her targets (or her stage's phase line) are on the card, and its height has not moved.
    const h1 = await shipH(), st1 = await shipStage();
    const tg = await page.evaluate(() => { const c = document.querySelector('#stations .sv-berth .sv-shc'); return c ? { sails: /sails|first move|last box/.test(c.textContent), over: c.scrollHeight > c.clientHeight + 1 } : null; });
    if (!tg?.sails) fails.push('This ship card shows no target or stage (sails / first move / last box)');
    if (tg?.over) fails.push('This ship card\'s figures overflow the card');
    if (!bv?.phone && h0 !== h1) fails.push(`This ship card changed height ${h0} → ${h1} px (${st0} → ${st1})`);
    // Owner (2027-01-01), M10: the In-gate card opens with the truck forecast, six half-hour bars, inside the card.
    const fc = await page.evaluate(() => { const f = document.querySelector('#stations .sv-gate .sv-fc'); if (!f) return null;
      const c = f.closest('.sv-card').getBoundingClientRect(), r = f.getBoundingClientRect();
      return { bars: f.querySelectorAll('.fcb').length, inside: r.left >= c.left - 1 && r.right <= c.right + 1 }; });
    if (!fc) fails.push('In-gate card has no truck forecast');
    else { if (fc.bars !== 6) fails.push(`truck forecast has ${fc.bars} bars, want 6`); if (!fc.inside) fails.push('truck forecast spills out of the In-gate card'); }
    // Owner (2027-01-01): on desktop every TP card is one fixed height, busy or empty, so nothing moves.
    if (await page.evaluate(() => innerWidth >= 1400)) {
      const hs = await page.$$eval('#stations .sv-tp', (cs) => [...new Set(cs.map((c) => Math.round(c.getBoundingClientRect().height)))]);
      const over = await page.$$eval('#stations .sv-tp .jobs', (js) => js.filter((j) => j.scrollHeight > j.clientHeight + 1).length);
      if (hs.length > 1) fails.push(`TP cards differ in height: ${hs.join(', ')}`);
      if (over) fails.push(`${over} TP job(s) taller than the card`);
    }
    // Owner rule (2026-12-31): each TP marker on the lines sits over the bay column its TP stands by in the block plan.
    const off = await page.$$eval('#stations .sv-caps .cap', (caps) => {
      const cols = [...document.querySelectorAll('#stations .plan .bayhead span:not(.rl)')];
      return caps.map((c) => {
        const col = cols[Number(c.dataset.col)];
        if (!col) return `${c.textContent}: no bay column`;
        const a = c.getBoundingClientRect(), b = col.getBoundingClientRect();
        const d = Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2);
        return d > 3 ? `${c.textContent}: ${Math.round(d)} px off its bay column` : '';
      }).filter(Boolean);
    });
    if (off.length) fails.push(`TP markers not over their bays: ${off.join(', ')}`);
    // v2: selecting a collect job whose box is in the yard marks its stack and its bay, and dims the rest.
    const lift = await page.evaluate(() => { const j = document.querySelector('#stations .sv-tp .job.k-collect:not(.done)'); if (!j) return 'none'; j.click(); return 'clicked'; });
    if (lift === 'clicked') {
      await wait(300);
      const ok = await page.evaluate(() => !document.querySelector('#stations .plan i.b.want') || (!!document.querySelector('#stations .plan.sel .stk.lift i.b.want') && !!document.querySelector('#stations .plan .bayhead span.hi')));
      if (!ok) fails.push('the box to lift is not marked (stack, bay) in the block plan');
    }
    await page.click('#stations [data-action="hold.rule:ship"]');
    await wait(300);
    if (!(await page.$('#stations [data-action="hold.rule:ship"].on'))) fails.push('Ship first did not switch on');
    // The station dots sit on the line, outside their card on purpose: leave them out of the overflow test.
    const over = await page.$$eval('#stations .sv-card', (e) => { document.body.classList.add('nodots'); const o = e.filter((x) => x.scrollWidth > x.clientWidth + 2).map((x) => x.className); document.body.classList.remove('nodots'); return o; });
    if (over.length) fails.push(`cards overflow sideways: ${over.join(', ')}`);
    // Owner: the dev menu opens in the stations view too (it lives in the hidden map area otherwise).
    if (await page.$eval('#devBtn', (b) => !b.hidden).catch(() => false)) {
      await page.click('#devBtn');
      const shown = await page.waitForSelector('#dev h4', { state: 'visible', timeout: 3000 }).then(() => true, () => false);
      if (!shown) fails.push('the dev menu does not open in the stations view');
      else await page.click('#devBtn');
    }
    await shot('stations');
    await page.click('#stationsBtn');
    await page.waitForSelector('body:not(.stations) #mapArea', { timeout: 5000 }).catch(() => fails.push('stations view did not close'));
    return fails;
  },

  /** 3d (owner, 2027-01-02): two berths feed the yard. The stations view shows a card per berth, each with its own
   *  live picture, and the Next ships card a section per berth; the strip fits the screen. */
  async twin({ page, base, shot }) {
    const fails = [];
    await open(page, base, 'yard-twin-stint');
    await page.click('#stationsBtn').catch(() => fails.push('no Stations view button'));
    await page.waitForSelector('body.stations #stations .sv-blk', { timeout: 10000 }).catch(() => fails.push('stations view did not open'));
    await speed(page, 300);
    // Both ships alongside: berth 2's first ship comes 20 min after berth 1's.
    await page.waitForFunction(() => /^0?0:(4|5)\d|^0?1:/.test(document.querySelector('#clock, .clock')?.textContent ?? ''), null, { timeout: 60000 }).catch(() => fails.push('the clock did not reach 00:40'));
    await pause(page);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const top = document.querySelector('#stations .sv-top');
      const cards = [...document.querySelectorAll('#stations .sv-top > .sv-berth')];
      return {
        multi: !!top?.classList.contains('multi'),
        names: cards.map((c) => c.querySelector('.sv-hd b')?.textContent ?? ''),
        drawn: cards.map((c) => !!c.querySelector('svg.bv')?.firstChild),
        nx: document.querySelectorAll('#stations .sv-ship.nx .sv-nxb').length,
        skip: !!document.querySelector('#stations .sv-skip'),
        over: top ? top.scrollWidth > top.clientWidth + 1 : true,
        tps: document.querySelectorAll('#stations .sv-tp').length,
      };
    });
    if (!info.multi) fails.push('the top strip is not in its two-berth layout');
    if (info.names.join('|') !== 'Berth 1|Berth 2') fails.push(`berth cards: ${info.names.join('|') || 'none'}`);
    if (info.drawn.some((d) => !d)) fails.push('a berth picture is not drawn');
    if (info.nx !== 2) fails.push(`Next ships has ${info.nx} sections, not 2`);
    if (info.skip) fails.push('Skip shows with two berths working');
    if (info.over) fails.push('the top strip overflows');
    if (info.tps !== 8) fails.push(`${info.tps} TP cards, not 8`);
    await shot('twin');
    return fails;
  },

  /** 3c (owner, 2027-01-01): four machines. The brief switches between one TP each and pairs; the stations view shows
   *  the whole block with each machine's orders over its own bays; a job at another TP picks that TP's machine. */
  async three_c({ page, base, shot }) {
    const fails = [];
    await page.goto(`${base}/?scenario=yard-four-stint&seed=1&new=1`);
    await page.waitForSelector('[data-action="stint.variant:yard-halves-stint"]', { state: 'attached', timeout: 20000 }).catch(() => fails.push('no "In pairs" switch on the brief'));
    await page.click('[data-action="stint.variant:yard-halves-stint"]').catch(() => {});
    await page.waitForSelector('[data-action="stint.variant:yard-halves-stint"].on', { state: 'attached', timeout: 10000 }).catch(() => fails.push('the pairs switch did not load 3c in pairs'));
    await page.click('[data-action="stint.variant:yard-four-stint"]').catch(() => {});
    await page.waitForSelector('[data-action="stint.variant:yard-four-stint"].on', { state: 'attached', timeout: 10000 }).catch(() => fails.push('the one-TP-each switch did not come back'));
    await page.click('[data-action="stint.begin"]');
    await page.waitForSelector('[data-action="time.togglePause"]', { state: 'attached', timeout: 20000 });
    if (!(await page.$('body.stations'))) await page.click('#stationsBtn').catch(() => fails.push('no Stations view button'));
    await page.waitForSelector('body.stations #stations .sv-blk', { timeout: 10000 }).catch(() => fails.push('stations view did not open'));
    if ((await page.$$('#stations .sv-tp')).length !== 4) fails.push('not 4 TP cards');
    if ((await page.$$('#stations .plan .bayhead span:not(.rl)')).length !== 16) fails.push('the plan does not show all 16 bays');
    if ((await page.$$('#stations .rscols.whole > .rscol')).length !== 4) fails.push('not 4 order queues');
    // Desktop: each queue spans its own quarter of the plan.
    const wide = await page.evaluate(() => innerWidth > 900);
    if (wide) {
      // Give the layout a moment to settle (a redraw can land mid-measure), then measure.
      await page.waitForFunction(() => { const qs = [...document.querySelectorAll('#stations .rscols.whole > .rscol')], cols = [...document.querySelectorAll('#stations .plan .bayhead span:not(.rl)')];
        return qs.length === 4 && qs.every((q, i) => Math.abs(q.getBoundingClientRect().left - cols[i * 4].getBoundingClientRect().left) <= 4); }, null, { timeout: 4000 }).catch(() => {});
      const bad = await page.$$eval('#stations .rscols.whole > .rscol', (qs) => {
        const cols = [...document.querySelectorAll('#stations .plan .bayhead span:not(.rl)')];
        return qs.map((q, i) => {
          const a = q.getBoundingClientRect(), l = cols[i * 4].getBoundingClientRect(), r = cols[i * 4 + 3].getBoundingClientRect();
          return Math.abs(a.left - l.left) > 4 || Math.abs(a.right - r.right) > 4 ? `queue ${i + 1}` : '';
        }).filter(Boolean);
      });
      if (bad.length) fails.push(`order queues not over their bays: ${bad.join(', ')}`);
    }
    await speed(page, 30);
    await page.waitForFunction(() => document.querySelectorAll('#stations .sv-tp .job.k-drop, #stations .sv-tp .job.k-collect').length >= 2, null, { timeout: 60000 }).catch(() => fails.push('no jobs at the TPs within 60 s'));
    await pause(page);
    // Tapping a job on a TP card picks that TP's machine.
    const picked = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#stations .sv-tp')].reverse();
      const card = cards.find((c) => c.querySelector('.job.k-drop, .job.k-collect'));
      if (!card) return null;
      const tp = card.querySelector('.sv-hd b')?.textContent;
      card.querySelector('.job.k-drop, .job.k-collect')?.click();
      return tp;
    });
    if (picked) {
      await wait(300);
      const want = { TP4: 'RS1', TP3: 'RS2', TP2: 'RS3', TP1: 'RS4' }[picked];
      const on = await page.$eval('#stations .rsp.on b', (e) => e.textContent).catch(() => '');
      if (on !== want) fails.push(`a job at ${picked} picked ${on || 'nothing'}, not ${want}`);
    }
    const over = await page.$$eval('#stations .sv-card', (e) => { document.body.classList.add('nodots'); const o = e.filter((x) => x.scrollWidth > x.clientWidth + 2).map((x) => x.className); document.body.classList.remove('nodots'); return o; });
    if (over.length) fails.push(`cards overflow sideways: ${over.join(', ')}`);
    // Owner bug: a stack picked on a zone's first bay (bay 13) showed no ring (the zone divider's shadow replaced it).
    await page.evaluate(() => document.querySelector('#stations .sv-tp .job.on')?.click());
    const zs = await page.$('#stations .plan .stk.zs[data-action="yard.stack:12-2"]');
    if (!zs) fails.push('no zone-start stack at bay 13');
    else {
      await zs.scrollIntoViewIfNeeded(); await wait(200);
      const bb = await zs.boundingBox();
      await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await wait(300);
      const ring = await page.$eval('#stations .plan [data-action="yard.stack:12-2"]', (e) => e.classList.contains('src') ? getComputedStyle(e).boxShadow : 'not picked').catch(() => 'gone');
      if (!/240, 228, 66/.test(ring)) fails.push(`a picked stack on bay 13 shows no yellow ring (${ring})`);
      await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await wait(300);
    }
    await shot('three_c');
    await page.click('#stationsBtn');
    return fails;
  },

  /** #87: drag an order to reorder it, and onto the other machine (Act I · 3b). */
  async drag({ page, base, shot }) {
    const fails = [];
    await open(page, base, 'yard-two-stint');
    await page.waitForSelector('.rscols');
    await pause(page);
    for (let k = 0; k < 3; k++) {
      await page.evaluate((k) => { const full = [...document.querySelectorAll('.plan .stk')].filter((e) => e.querySelector('i.b:not(.plan)')); full[k * 2]?.click(); }, k);
      await wait(100);
      await page.evaluate((k) => { const st = [...document.querySelectorAll('.plan .stk:not(.full)')]; st[st.length - 1 - k]?.click(); }, k);
      await wait(150);
    }
    const q = (sel) => page.$$eval(sel, (e) => e.map((x) => x.textContent));
    const before = await q('.rscol.on .qlist .q[data-i] .qt');
    if (before.length < 2) return [`only ${before.length} order(s) queued`];
    const drag = async (from, to) => {
      await page.locator(from).first().scrollIntoViewIfNeeded();
      const a = await page.locator(from).first().boundingBox(), c = await page.locator(to).first().boundingBox();
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 4, { steps: 3 });
      await page.mouse.move(c.x + c.width / 2, c.y + 3, { steps: 8 });
      await wait(150); await page.mouse.up(); await wait(600);
    };
    await drag('.rscol.on .qlist .q[data-i]:last-child .qh', '.rscol.on .qlist .q[data-i]');
    const after = await q('.rscol.on .qlist .q[data-i] .qt');
    if (after[0]?.replace(/^\d+\. /, '') !== before[before.length - 1].replace(/^\d+\. /, '')) fails.push(`reorder: expected the last order first, got ${JSON.stringify(after)}`);
    const otherBefore = (await q('.rscol:not(.on) .qlist .q[data-i] .qt')).length;
    await drag('.rscol.on .qlist .q[data-i] .qh', '.rscol:not(.on) .qlist');
    if ((await q('.rscol:not(.on) .qlist .q[data-i] .qt')).length !== otherBefore + 1) fails.push('give: the order did not move to the other machine');
    await shot('3b');
    return fails;
  },

  /** #93: a call slows the game to ×1 and answering it restores the speed (Act I · 6 needs a split sent first). */
  async calls({ page, base }) {
    const fails = [];
    await page.addInitScript(() => localStorage.setItem('so.callMode', 'slow'));
    await open(page, base, 'quay-two');
    await page.waitForSelector('#lanes .pbay');
    for (const k of [0, 0, 0, 1, 1, 1, 1]) {
      const a = await page.locator('#lanes .pbay').first().boundingBox(), t = await page.locator(`#lanes .track[data-crane="${k}"]`).first().boundingBox();
      if (!a || !t) break;
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 15, a.y + a.height / 2 + 5, { steps: 3 });
      await page.mouse.move(t.x + t.width * 0.97, t.y + t.height / 2, { steps: 8 }); await page.mouse.up(); await wait(150);
    }
    await page.click('[data-action="plan.send"]');
    const sp = () => page.evaluate(() => [...document.querySelectorAll('[data-action^="time.speed"]')].find((e) => e.classList.contains('on'))?.innerText ?? 'paused');
    await speed(page, 300); await wait(500);
    const before = await sp();
    await page.waitForSelector('#calls [data-action^="quay.answer"]', { timeout: 180000 });
    await wait(300);
    if ((await sp()) !== '×1') fails.push(`on a call the speed is ${await sp()}, not ×1`);
    await page.evaluate(() => document.querySelector('#calls [data-action^="quay.answer"]').click());
    await wait(1500);
    if ((await sp()) !== before) fails.push(`after answering the speed is ${await sp()}, not ${before}`);
    return fails;
  },
};
