import * as C from './calc.js';
import { db, saveLog, deleteLog } from './store.js';
import { esc, $, $$, sg, today, fmtDate, toast, glass, stat, lineChart } from './ui.js';
import { nav, rerender } from './app.js';

const gravReading = (key, label) => ({ key, label, grav: true });
const numReading = (key, label, unit) => ({ key, label, unit });

// ---------- Brew list ----------
export function brewsList(view) {
  const logs = Object.values(db.logs).sort((a, b) => b.date.localeCompare(a.date));
  const group = s => logs.filter(l => l.status === s);
  const row = l => {
    const L = C.learnFromLog(l, l.equipment || db.equipment);
    return `<a class="active-brew" style="background:var(--card);border-color:var(--line)" href="#/${l.status === 'brewing' ? 'brew' : 'log'}/${l.id}">
      <div class="glass">${glass(l.plan?.ebc)}</div>
      <div style="min-width:0"><h3 style="margin:0">${esc(l.recipe?.name)}</h3>
      <small>${fmtDate(l.date)} · ${l.plan?.volume} L${L.og ? ' · OG ' + sg(L.og) : ''}${L.abv ? ' · ' + L.abv + '%' : ''}</small></div>
      <span class="spacer"></span>${l.tasting?.rating ? `<span class="chip amber">${'★'.repeat(l.tasting.rating)}</span>` : ''}</a>`;
  };
  const sect = (t, s) => group(s).length ? `<h2 style="margin-top:18px">${t}</h2>${group(s).map(row).join('')}` : '';
  view.innerHTML = `<h1>Brews</h1>
    ${logs.length ? sect('On the go', 'brewing') + sect('Fermenting', 'fermenting') + sect('Conditioning & on tap', 'conditioning') + sect('Finished', 'done')
      : '<div class="empty">No brews logged yet. Open a recipe and hit <b>Start brew day</b>.</div>'}`;
}

// ---------- Step generator ----------
function buildSteps(log) {
  const p = log.plan, r = log.recipe, e = log.equipment || db.equipment, rd = log.readings || {};
  const measuredAlk = +rd.alkalinity || null;
  const w = measuredAlk ? C.water(e, p.vol.total, p.water.target, measuredAlk) : p.water;
  const S = [];
  const add = (phase, id, title, detail = '', extra = {}) => S.push({ phase, id, title, detail, ...extra });
  add('Prep', 'clean', 'Clean & sanitise', 'Keg fermenter, counterflow chiller, hoses, hydrometer jar. Check the false bottom plate is over the pump inlet.');
  add('Water', 'alk', 'Test starting alkalinity', `Planned on ${p.water.source} ppm. Enter today's reading to recalculate the AMS dose.`, { readings: [numReading('alkalinity', 'Alkalinity', 'ppm')] });
  add('Water', 'fill', `Fill the ${e.name} with ${p.vol.total} L`, `${p.vol.mash} L mash + ${p.vol.sparge} L sparge, all treated together.`, { readings: [numReading('totalWater', 'Actual water', 'L')] });
  add('Water', 'campden', `Add ${C.fraction(w.campden)} Campden tablet`, 'Crushed, stirred into the cold water.');
  add('Water', 'ams', `Add ${w.crsMl} ml AMS / CRS`, `${w.crsPerL} ml/L into the cold water before heating → residual ≈ ${w.residual} ppm.${measuredAlk && measuredAlk !== p.water.source ? ` <b style="color:var(--amber2)">Adjusted for today's ${measuredAlk} ppm (plan was ${p.water.crsMl} ml).</b>` : ''}`);
  add('Water', 'heat', `Heat to ${p.strike} °C strike`, `Targets a ${r.mash?.[0]?.temp || 66} °C mash.`);
  if (e.spargeMethod === 'cooler') add('Water', 'sparge-out', `Pump ${p.vol.sparge} L into the sparge cooler`, `Leaves ${p.vol.mash} L in the ${e.name} for the mash.`);
  add('Mash', 'dwb', `Mix ${p.water.dwbG} g DWB into the dry grain`, `${p.fermentables.map(f => `${f.kg < 1 ? Math.round(f.kg * 1000) + ' g' : f.kg.toFixed(2) + ' kg'} ${f.name}`).join(' · ')}`);
  add('Mash', 'doughin', `Dough in ${p.grain} kg`, 'Stir out dough balls, fit the top plate and start recirculating.', { readings: [numReading('mashTemp', 'Mash temp', '°C')] });
  (r.mash || []).forEach((m, i) => add('Mash', `mash${i}`, `${m.name}: ${m.temp} °C`, `${i ? 'Raise to' : 'Hold at'} ${m.temp} °C for ${m.mins} min.`, { timer: m.mins * 60 }));
  add('Mash', 'sparge', `Lift basket & sparge with ${p.vol.sparge} L at ${e.spargeTemp} °C`, 'Sparge slowly; let it drain fully.');
  add('Boil', 'preboil', 'Pre-boil readings', `Target ${p.vol.preBoil} L at ${sg(p.preBoilSG)} (${C.sgToBrix(p.preBoilSG)} °Bx). Cool the sample or use the refractometer.`, { readings: [numReading('preBoilVol', 'Volume', 'L'), gravReading('preBoilSG', 'Gravity (SG or °Bx)')] });
  const adds = [
    ...p.hops.filter(h => h.use === 'boil').map(h => ({ t: +h.time, what: `${h.g} g ${h.name}` })),
    ...p.others.filter(o => o.use === 'boil').map(o => ({ t: +o.time, what: `${C.fraction(+o.amount)} ${o.unit || ''} ${o.name}` })),
  ].sort((a, b) => b.t - a.t);
  add('Boil', 'boil', `Boil ${r.boilMins || 60} min`, 'Start the timer at a rolling boil. You\'ll get a beep and buzz at each addition.', { timer: (r.boilMins || 60) * 60, adds });
  const wp = p.hops.filter(h => h.use === 'whirlpool');
  add('Chill', 'whirlpool', 'Flameout: whirlpool & rest', `${wp.length ? 'Add ' + wp.map(h => `${h.g} g ${h.name}`).join(', ') + '. ' : ''}Stir a gentle whirlpool, cover and rest.`, { timer: 15 * 60 });
  add('Chill', 'chill', `Chill to ${r.fermentation?.[0]?.temp || 19} °C into the keg`, 'Pump through the counterflow chiller; aerate as it goes in.', { readings: [numReading('postBoilVol', 'Post-boil vol', 'L'), gravReading('og', 'OG (SG or °Bx)'), numReading('intoFermVol', 'Into keg', 'L')] });
  add('Ferment', 'pitch', `Pitch ${r.yeast?.name || 'yeast'}`, `${r.yeast?.amount || ''}. Set the chamber to ${r.fermentation?.[0]?.temp || 19} °C, probe insulated on the keg side.`);
  return S;
}

// ---------- Audio / alerts ----------
let actx;
function beep(n = 3) {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < n; i++) {
      const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.35;
      o.frequency.value = 880; o.type = 'triangle'; o.connect(g); g.connect(actx.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t); o.stop(t + 0.32);
    }
  } catch {}
}
function alertUser(msg) {
  beep(); navigator.vibrate?.([300, 150, 300, 150, 300]); toast(msg);
  if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
    navigator.serviceWorker?.getRegistration().then(reg => reg ? reg.showNotification('Ale Mary', { body: msg, tag: 'brew', renotify: true, vibrate: [300, 150, 300] }) : new Notification('Ale Mary', { body: msg }));
  }
}

const remaining = t => { if (!t) return null; const el = t.paused != null ? t.paused : (Date.now() - t.start) / 1000; return t.dur - el; };
const fmtClock = s => { const neg = s < 0; s = Math.abs(Math.round(s)); return `${neg ? '+' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// ---------- Brew day ----------
export function brewDay(view, id) {
  const log = db.logs[id];
  if (!log) { view.innerHTML = '<div class="empty">Brew not found.</div>'; return; }
  log.steps ||= {}; log.timers ||= {}; log.readings ||= {}; log.addsDone ||= {};
  const alerted = new Set(Object.keys(log.addsDone));
  const e = log.equipment || db.equipment;
  let wake = null;
  const getWake = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch {} };
  getWake();
  const onVis = () => { if (!document.hidden) { getWake(); tick(); } };
  document.addEventListener('visibilitychange', onVis);

  const draw = () => {
    const steps = buildSteps(log);
    const doneN = steps.filter(s => log.steps[s.id]).length;
    const cur = steps.find(s => !log.steps[s.id]);
    const boilT = log.timers.boil;
    view.innerHTML = `
      <div class="row between"><div><div class="chip amber">Brew day · ${fmtDate(log.date)}</div><h1 style="margin-top:6px">${esc(log.recipe.name)}</h1></div>
      <a class="btn sm ghost" href="#/log/${id}">Log →</a></div>
      <div class="stats">${stat('Into keg', log.plan.volume + ' L')}${stat('Pre-boil', sg(log.plan.preBoilSG))}${stat('OG', sg(log.plan.og))}${stat('IBU', log.plan.ibu)}</div>
      ${(() => { const ls = Object.values(db.logs).filter(o => o.recipeId === log.recipeId && o.id !== id && o.lessons); return ls.length ? `<details class="note hop" style="margin:10px 0" open><summary style="color:inherit"><b>Lessons from last time</b></summary>${ls.map(o => `<div style="margin-top:6px"><b>${fmtDate(o.date)}:</b> ${esc(o.lessons)}</div>`).join('')}</details>` : ''; })()}
      <div class="progress"><div style="width:${doneN / steps.length * 100}%"></div></div>
      ${boilT && !log.steps.boil ? `<div class="boilbar"><span>🔥 Boil</span><span class="clock" data-clock="boil">--:--</span><span class="spacer"></span><a href="#step-boil" class="btn sm">View</a></div>` : ''}
      ${'Notification' in window && Notification.permission === 'default' ? '<div class="note" style="margin-bottom:10px">Allow notifications so hop alerts can reach you if the screen is off. <button class="btn sm" id="notif">Allow</button></div>' : ''}
      <ol class="steps">${steps.map(s => {
        const t = log.timers[s.id];
        return `<li class="step ${log.steps[s.id] ? 'done' : ''} ${cur === s ? 'current' : ''}" id="step-${s.id}">
          <button class="ck" data-step="${s.id}" aria-label="Mark done">✓</button>
          <div><div class="phase">${s.phase}</div><h4>${esc(s.title)}</h4><div class="detail">${s.detail}</div>
          ${s.readings ? `<div class="reading">${s.readings.map(rd => `<div><label class="f">${esc(rd.label)}</label>
            <div class="unit" data-u="${rd.unit || ''}"><input data-read="${rd.key}" ${rd.grav ? 'data-grav="1"' : ''} inputmode="decimal" value="${esc(log.readings[rd.key] || '')}" placeholder="${rd.grav ? '1.040 or 10.2' : ''}"></div>
            <div class="conv" data-conv="${rd.key}"></div></div>`).join('')}</div>` : ''}
          ${s.timer ? `<div class="timer" data-timer="${s.id}"><span class="clock" data-clock="${s.id}">${fmtClock(t ? remaining(t) : s.timer)}</span>
            ${!t ? `<button class="btn sm primary" data-tstart="${s.id}" data-dur="${s.timer}">Start ${s.timer / 60} min</button>`
              : `<button class="btn sm" data-tpause="${s.id}">${t.paused != null ? 'Resume' : 'Pause'}</button><button class="btn sm ghost" data-treset="${s.id}">Reset</button>`}</div>` : ''}
          ${s.adds ? `<div class="adds">${s.adds.map((a, i) => `<label class="add ${log.addsDone[`boil:${i}`] === 'done' ? 'done' : ''}" data-add="${i}" data-at="${a.t}"><span class="t">${a.t} min</span><span style="flex:1">${esc(a.what)}</span><input type="checkbox" data-addck="${i}" ${log.addsDone[`boil:${i}`] === 'done' ? 'checked' : ''}></label>`).join('')}</div>` : ''}
          </div></li>`;
      }).join('')}</ol>
      ${doneN === steps.length ? `<div class="card" style="text-align:center"><h2>Nice work 🍻</h2><p class="muted">Wort's in the keg. Move on to fermentation tracking.</p><button class="btn primary big" id="finish">Finish brew day → Fermenting</button></div>`
        : `<div class="row" style="justify-content:center"><button class="btn ghost sm" id="finish">Skip to fermentation</button></div>`}`;

    $$('[data-step]', view).forEach(b => b.onclick = () => {
      const sid = b.dataset.step;
      log.steps[sid] = log.steps[sid] ? null : new Date().toISOString();
      if (!log.steps[sid]) delete log.steps[sid];
      saveLog(log, `Brew day progress: ${log.recipe.name}`);
      draw();
      if (log.steps[sid]) document.querySelector('.step.current')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    $$('[data-read]', view).forEach(inp => {
      const conv = () => {
        const k = inp.dataset.read, out = view.querySelector(`[data-conv="${k}"]`);
        if (inp.dataset.grav && inp.value) {
          const g = C.parseGravity(inp.value, e.wcf);
          out.textContent = g ? (+inp.value > 1.2 ? `= ${sg(g)} SG` : `= ${C.sgToBrix(g)} °Bx`) : 'Enter SG (1.042) or Brix (10.5)';
        }
      };
      conv();
      inp.addEventListener('input', conv);
      inp.addEventListener('change', () => {
        const k = inp.dataset.read; log.readings[k] = inp.value.trim();
        if (inp.dataset.grav) { const n = +inp.value; if (n > 1.2) log.readings[k + 'Brix'] = n; else delete log.readings[k + 'Brix']; }
        saveLog(log, `Brew day reading: ${log.recipe.name}`);
        if (k === 'alkalinity') draw();
      });
    });
    $$('[data-tstart]', view).forEach(b => b.onclick = () => { log.timers[b.dataset.tstart] = { start: Date.now(), dur: +b.dataset.dur }; beep(1); saveLog(log); draw(); });
    $$('[data-tpause]', view).forEach(b => b.onclick = () => {
      const t = log.timers[b.dataset.tpause];
      if (t.paused != null) { t.start = Date.now() - t.paused * 1000; delete t.paused; } else t.paused = (Date.now() - t.start) / 1000;
      saveLog(log); draw();
    });
    $$('[data-treset]', view).forEach(b => b.onclick = () => { if (confirm('Reset this timer?')) { delete log.timers[b.dataset.treset]; saveLog(log); draw(); } });
    $$('[data-addck]', view).forEach(c => c.onchange = () => { const k = `boil:${c.dataset.addck}`; if (c.checked) log.addsDone[k] = 'done'; else delete log.addsDone[k]; alerted.add(k); saveLog(log); draw(); });
    $('#notif') && ($('#notif').onclick = () => Notification.requestPermission().then(draw));
    $('#finish').onclick = () => {
      log.status = 'fermenting'; log.pitchDate ||= today();
      saveLog(log, `Brew day done: ${log.recipe.name}`, 1000);
      nav(`#/log/${id}?tab=ferment`);
    };
    tick();
  };

  function tick() {
    for (const [sid, t] of Object.entries(log.timers)) {
      const rem = remaining(t);
      $$(`[data-clock="${sid}"]`, view).forEach(el => { el.textContent = fmtClock(rem); });
      const box = view.querySelector(`[data-timer="${sid}"]`);
      if (box) { box.classList.toggle('run', t.paused == null && rem > 0); box.classList.toggle('over', rem <= 0 && !log.steps[sid]); }
      if (rem <= 0 && !alerted.has(`end:${sid}`) && !log.steps[sid]) { alerted.add(`end:${sid}`); alertUser(`⏰ ${sid === 'boil' ? 'Boil' : 'Timer'} finished`); }
      if (sid === 'boil' && t.paused == null) {
        $$('.add', view).forEach(el => {
          const i = el.dataset.add, at = +el.dataset.at, k = `boil:${i}`;
          const due = rem <= at * 60 + 0.5;
          el.classList.toggle('due', due && log.addsDone[k] !== 'done');
          if (due && !alerted.has(k)) { alerted.add(k); log.addsDone[k] ||= 'alerted'; alertUser(`🌿 Add now: ${el.querySelector('span:nth-child(2)').textContent}`); saveLog(log); }
        });
      }
    }
  }
  draw();
  const iv = setInterval(tick, 1000);
  return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onVis); wake?.release?.(); };
}

// ---------- Log view ----------
const READ_FIELDS = [
  ['alkalinity', 'Alkalinity', 'ppm'], ['totalWater', 'Total water', 'L'], ['mashTemp', 'Mash temp', '°C'],
  ['preBoilVol', 'Pre-boil volume', 'L'], ['preBoilSG', 'Pre-boil gravity', 'SG/°Bx'], ['postBoilVol', 'Post-boil volume', 'L'],
  ['og', 'OG', 'SG/°Bx'], ['intoFermVol', 'Into keg', 'L'], ['fg', 'FG (hydrometer)', 'SG'], ['fgBrix', 'FG refractometer', '°Bx'],
];

export function logView(view, id, q) {
  const log = db.logs[id];
  if (!log) { view.innerHTML = '<div class="empty">Brew log not found.</div>'; return; }
  log.ferment ||= []; log.tasting ||= {}; log.readings ||= {};
  let tab = q.tab || (log.status === 'fermenting' ? 'ferment' : 'summary');
  const e = log.equipment || db.equipment, p = log.plan, r = log.recipe;

  const draw = () => {
    const L = C.learnFromLog(log, e), sugg = C.suggestions(log, e), rd = log.readings;
    let body = '';
    if (tab === 'summary') {
      const cmp = (label, plan, act, fmt = v => v) => `<tr><td>${label}</td><td class="num">${plan != null ? fmt(plan) : '—'}</td><td class="num"><b>${act != null && act !== '' ? fmt(act) : '—'}</b></td></tr>`;
      body = `
        <div class="card"><h3>Plan vs actual</h3><table class="tbl"><tr><th></th><th class="num">Plan</th><th class="num">Actual</th></tr>
          ${cmp('Pre-boil volume', p.vol.preBoil + ' L', rd.preBoilVol ? rd.preBoilVol + ' L' : null)}
          ${cmp('Pre-boil gravity', p.preBoilSG, C.parseGravity(rd.preBoilSG, e.wcf), sg)}
          ${cmp('Post-boil volume', p.vol.postBoil + ' L', rd.postBoilVol ? rd.postBoilVol + ' L' : null)}
          ${cmp('OG', p.og, L.og, sg)}
          ${cmp('Into keg', p.volume + ' L', rd.intoFermVol ? rd.intoFermVol + ' L' : null)}
          ${cmp('FG', p.fg, L.fg, sg)}
          ${cmp('ABV', p.abv + '%', L.abv != null ? L.abv + '%' : null)}
          ${cmp('Mash efficiency', p.efficiency + '%', L.efficiency != null ? L.efficiency + '%' : null)}
        </table></div>
        ${sugg.length ? `<div class="card"><h3>What this brew is telling you</h3>${sugg.map(s => `<div class="note" style="margin-bottom:6px">${esc(s)}</div>`).join('')}</div>` : ''}
        <div class="card"><h3>Readings</h3><div class="grid g3">${READ_FIELDS.map(([k, l, u]) => `<div class="field"><label class="f">${l}</label><div class="unit" data-u="${u}"><input data-r="${k}" inputmode="decimal" value="${esc(rd[k] || '')}"></div></div>`).join('')}</div>
          ${rd.fgBrix && (rd.ogBrix || L.og) ? `<div class="note hop">Refractometer FG corrected for alcohol: <b>${sg(C.refracFG(+rd.ogBrix || C.sgToBrix(L.og), +rd.fgBrix, e.wcf))}</b></div>` : ''}
        </div>
        <div class="card"><div class="field"><label class="f">Brew-day notes</label><textarea data-notes="notes">${esc(log.notes || '')}</textarea></div></div>`;
    } else if (tab === 'ferment') {
      const start = new Date((log.pitchDate || log.date) + 'T12:00');
      let d = 0; const now = Date.now();
      const sched = (r.fermentation || []).map(f => { const a = new Date(start.getTime() + d * 864e5); d += +f.days || 0; const b = new Date(start.getTime() + d * 864e5); return { ...f, a, b, now: now >= a && now < b }; });
      const pts = log.ferment.filter(x => x.sg).map(x => [(new Date(x.t) - start) / 864e5, x.sg]);
      const tps = log.ferment.filter(x => x.temp != null && x.temp !== '').map(x => [(new Date(x.t) - start) / 864e5, +x.temp]);
      const latest = log.ferment.filter(x => x.sg).sort((a, b) => a.t.localeCompare(b.t)).at(-1);
      const og = L.og || p.og;
      body = `
        <div class="card"><div class="row between"><h3 style="margin:0">Schedule</h3><label class="row" style="gap:6px;font-size:.85rem">Pitched <input type="date" id="pitch" value="${log.pitchDate || log.date}" style="width:auto"></label></div>
          <table class="tbl" style="margin-top:8px">${sched.map(s => `<tr style="${s.now ? 'background:#3b240d' : ''}"><td>${s.now ? '▶ ' : ''}<b>${esc(s.phase)}</b><div class="dim" style="font-size:.78rem">${esc(s.notes || '')}</div></td><td class="num">${s.temp} °C</td><td class="num">${s.a.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} → ${s.b.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</td></tr>`).join('')}</table></div>
        <div class="stats" style="margin-bottom:14px">${stat('Day', Math.max(0, Math.floor((now - start) / 864e5)) + 1)}${stat('Latest', latest ? sg(latest.sg) : '—')}${stat('Target FG', sg(p.fg))}${stat('Attenuation', latest ? C.attenuation(og, latest.sg) + '%' : '—')}${stat('ABV so far', latest ? C.abv(og, latest.sg) + '%' : '—')}</div>
        <div class="card"><div class="legend"><span><i style="background:var(--amber)"></i>Gravity</span><span><i style="background:var(--blue)"></i>Temp °C</span></div>
          ${lineChart([{ points: pts, color: '#f0a830', target: p.fg }, { points: tps, color: '#6fb3d9', axis: 'right' }], { yFmt: v => v.toFixed(3), y2Fmt: v => v.toFixed(1), xFmt: v => 'd' + Math.round(v) })}</div>
        <div class="card"><h3>Add reading</h3><div class="grid g3">
          <div class="field"><label class="f">When</label><input type="datetime-local" id="ft" value="${new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16)}"></div>
          <div class="field"><label class="f">Gravity (SG, or °Bx = refractometer)</label><input id="fg" inputmode="decimal" placeholder="1.012 or 6.2"></div>
          <div class="field"><label class="f">Temp</label><div class="unit" data-u="°C"><input id="ftemp" inputmode="decimal"></div></div>
        </div><div class="field"><label class="f">Note</label><input id="fnote" placeholder="Krausen dropping, dry hopped, raised temp…"></div>
          <div class="row"><button class="btn primary" id="fadd">Add reading</button>
          <label class="btn ghost sm">Import iSpindel / BrewPiLess CSV<input type="file" accept=".csv,text/csv" id="fcsv" hidden></label>
          ${latest ? `<button class="btn ghost sm" id="usefg">Use ${sg(latest.sg)} as FG</button>` : ''}</div></div>
        ${log.ferment.length ? `<div class="card"><h3>Readings (${log.ferment.length})</h3><div class="scroll-x"><table class="tbl"><tr><th>When</th><th class="num">SG</th><th class="num">°C</th><th>Note</th><th></th></tr>
          ${log.ferment.slice().sort((a, b) => b.t.localeCompare(a.t)).slice(0, 60).map(x => `<tr><td>${new Date(x.t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td class="num">${sg(x.sg)}${x.brix ? ` <span class="dim">(${x.brix}°Bx)</span>` : ''}</td><td class="num">${x.temp ?? ''}</td><td>${esc(x.note || '')}</td><td><button class="btn sm ghost" data-fdel="${x.t}">✕</button></td></tr>`).join('')}
          </table></div>${log.ferment.length > 60 ? '<p class="dim">Showing latest 60.</p>' : ''}</div>` : ''}`;
    } else {
      body = `<div class="card"><h3>Verdict</h3>
          <div class="row" style="gap:4px;font-size:2rem">${[1, 2, 3, 4, 5].map(n => `<button class="btn ghost" data-star="${n}" style="font-size:1.6rem;padding:4px 8px;color:${n <= (log.tasting.rating || 0) ? 'var(--amber)' : 'var(--dim)'}">★</button>`).join('')}</div>
          <div class="field" style="margin-top:10px"><label class="f">Tasting notes (appearance, aroma, flavour, mouthfeel)</label><textarea data-t="notes">${esc(log.tasting.notes || '')}</textarea></div>
          <div class="field"><label class="f">Lessons for next time (shown on the recipe and on future brew days)</label><textarea data-lessons="1" placeholder="e.g. Pre-boil came up 1.5 L short — bump grain absorption to 0.9">${esc(log.lessons || '')}</textarea></div>
        </div>`;
    }
    view.innerHTML = `
      <div class="row" style="gap:14px;align-items:flex-start"><div class="glass" style="width:44px;height:62px">${glass(p.ebc)}</div>
        <div style="flex:1"><h1 style="margin:0">${esc(r.name)}</h1><div class="muted">${fmtDate(log.date)} · ${p.volume} L · <a href="#/recipe/${log.recipeId}">recipe</a></div></div>
        <select id="status" style="width:auto">${['brewing', 'fermenting', 'conditioning', 'done'].map(s => `<option ${log.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="seg" style="margin-top:14px">${[['summary', 'Summary'], ['ferment', 'Fermentation'], ['tasting', 'Tasting & lessons']].map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${body}
      <div class="row" style="margin-top:6px"><a class="btn sm" href="#/brew/${id}">Brew-day checklist</a><a class="btn sm" href="#/print/${log.recipeId}?log=${id}">🖨 Filled sheet</a><span class="spacer"></span><button class="btn sm danger ghost" id="ldel">Delete log</button></div>`;

    $$('[data-tab]', view).forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
    $('#status').onchange = ev => { log.status = ev.target.value; saveLog(log, `${r.name}: ${log.status}`, 1000); toast('Status updated'); };
    $('#ldel').onclick = () => { if (confirm('Delete this brew log permanently?')) { deleteLog(id); nav('#/brews'); } };
    $$('[data-r]', view).forEach(i => i.onchange = () => {
      const k = i.dataset.r; log.readings[k] = i.value.trim();
      if (k === 'og' || k === 'preBoilSG') { const n = +i.value; if (n > 1.2) log.readings[k + 'Brix'] = n; else delete log.readings[k + 'Brix']; }
      saveLog(log, `Update readings: ${r.name}`, 3000); draw();
    });
    $$('[data-notes]', view).forEach(t => t.onchange = () => { log.notes = t.value; saveLog(log, `Notes: ${r.name}`, 3000); });
    $$('[data-t]', view).forEach(t => t.onchange = () => { log.tasting.notes = t.value; saveLog(log, `Tasting notes: ${r.name}`, 3000); });
    $$('[data-lessons]', view).forEach(t => t.onchange = () => { log.lessons = t.value; saveLog(log, `Lessons: ${r.name}`, 3000); });
    $$('[data-star]', view).forEach(b => b.onclick = () => { log.tasting.rating = +b.dataset.star; saveLog(log, `Rated ${r.name} ${b.dataset.star}★`, 3000); draw(); });
    if (tab === 'ferment') {
      $('#pitch').onchange = ev => { log.pitchDate = ev.target.value; saveLog(log, undefined, 3000); draw(); };
      $('#fadd').onclick = () => {
        const raw = $('#fg').value.trim(), n = +raw;
        let sgv = null, brix = null;
        if (raw) { if (n > 1.2) { brix = n; const ob = +log.readings.ogBrix || C.sgToBrix(L.og || p.og); sgv = C.refracFG(ob, n, e.wcf); } else sgv = n; }
        const tv = $('#ftemp').value.trim();
        if (!sgv && !tv && !$('#fnote').value) return toast('Enter a gravity, temp or note');
        log.ferment.push({ t: new Date($('#ft').value).toISOString(), sg: sgv, brix, temp: tv === '' ? null : +tv, note: $('#fnote').value.trim() });
        saveLog(log, `Fermentation reading: ${r.name}`, 3000); draw(); toast('Reading added');
      };
      $('#usefg') && ($('#usefg').onclick = () => { const lt = log.ferment.filter(x => x.sg).sort((a, b) => a.t.localeCompare(b.t)).at(-1); log.readings.fg = lt.sg.toFixed(3); saveLog(log, `FG set: ${r.name}`, 2000); toast('FG recorded'); draw(); });
      $$('[data-fdel]', view).forEach(b => b.onclick = () => { log.ferment = log.ferment.filter(x => x.t !== b.dataset.fdel); saveLog(log, undefined, 3000); draw(); });
      $('#fcsv').onchange = async ev => {
        const f = ev.target.files[0]; if (!f) return;
        const rows = (await f.text()).trim().split(/\r?\n/).map(l => l.split(/[,;\t]/).map(s => s.trim().replace(/^"|"$/g, '')));
        const hd = rows.shift().map(h => h.toLowerCase());
        const ci = re => hd.findIndex(h => re.test(h));
        const it = ci(/time|date/), ig = ci(/grav|sg|plato/), itp = ci(/temp/);
        if (it < 0 || (ig < 0 && itp < 0)) return toast('CSV needs a time column plus gravity and/or temperature');
        const plato = /plato/.test(hd[ig] || '');
        let added = 0;
        for (const row of rows) {
          const t = new Date(isNaN(row[it]) ? row[it] : +row[it] * (row[it].length <= 10 ? 1000 : 1));
          if (isNaN(t)) continue;
          let g = ig >= 0 ? +row[ig] : null; if (g && plato) g = 1 + g / (258.6 - g / 258.2 * 227.1); if (g && g > 1.2) g = g / 1000;
          log.ferment.push({ t: t.toISOString(), sg: g ? C.round(g, 4) : null, temp: itp >= 0 && row[itp] !== '' ? C.round(+row[itp], 1) : null, note: '', src: 'csv' });
          added++;
        }
        saveLog(log, `Import ${added} fermentation readings: ${r.name}`, 1000); toast(`Imported ${added} readings`); draw();
      };
    }
  };
  draw();
}
