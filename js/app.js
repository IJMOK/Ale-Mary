import * as C from './calc.js';
import { db, cfg, load, onChange, getStatus, sync, saveRecipe, deleteRecipe, saveLog, uniqueId, canWrite } from './store.js';
import { esc, $, $$, sg, today, fmtDate, clone, toast, glass, stat, field, download } from './ui.js';
import { parseBeerXML } from './beerxml.js';
import { brewDay, logView, brewsList } from './brewday.js';
import { tools, insights, settings } from './views.js';

const view = $('#view');
let cleanup = null;
export const eq = () => db.equipment;
export const nav = h => { location.hash = h; };

// ---------------- Router ----------------
const routes = [
  [/^$/, library, 'library'],
  [/^recipe\/new$/, () => editor(null), 'library'],
  [/^recipe\/([\w-]+)\/edit$/, (m) => editor(m[1]), 'library'],
  [/^recipe\/([\w-]+)$/, (m) => recipe(m[1]), 'library'],
  [/^print\/([\w-]+)$/, (m, q) => printSheet(m[1], q), 'library'],
  [/^brews$/, () => brewsList(view), 'brews'],
  [/^brew\/([\w-]+)$/, (m) => brewDay(view, m[1]), 'brews'],
  [/^log\/([\w-]+)$/, (m, q) => logView(view, m[1], q), 'brews'],
  [/^tools$/, () => tools(view), 'tools'],
  [/^insights$/, () => insights(view), 'insights'],
  [/^settings$/, () => settings(view), 'settings'],
];
function route() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  document.body.classList.remove('printing');
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  for (const [re, fn, tab] of routes) {
    const m = path.match(re);
    if (m) {
      $$('.tabbar a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
      cleanup = fn(m, q) || null;
      if (!q.keep) window.scrollTo(0, 0);
      return;
    }
  }
  view.innerHTML = `<div class="empty">Nothing here. <a href="#/">Back to the library</a></div>`;
}
window.addEventListener('hashchange', route);
export const rerender = () => { const y = scrollY; route(); scrollTo(0, y); };

// ---------------- Sync indicator ----------------
const syncBtn = $('#sync');
function paintStatus(s = getStatus()) { syncBtn.dataset.s = s.state; $('.txt', syncBtn).textContent = s.msg || s.state; }
onChange(paintStatus);
syncBtn.onclick = () => canWrite() ? (sync(), toast('Syncing…')) : nav('#/settings');

// ---------------- Helpers ----------------
const recipes = () => Object.values(db.recipes).sort((a, b) => a.name.localeCompare(b.name));
const logsFor = id => Object.values(db.logs).filter(l => l.recipeId === id).sort((a, b) => b.date.localeCompare(a.date));
const planOpts = {};
export function planFor(r) { return C.plan(r, eq(), planOpts[r.id] || {}); }

// ---------------- Library ----------------
function library() {
  const active = Object.values(db.logs).filter(l => l.status === 'brewing' || l.status === 'fermenting').sort((a, b) => b.date.localeCompare(a.date));
  const rs = recipes();
  view.innerHTML = `
    <section class="hero">
      <h1>Hail, <em>Ale Mary</em></h1>
      <p class="muted">Your library of brews, scaled to the ${esc(eq().name)} and your keg.</p>
    </section>
    ${active.map(l => `
      <a class="active-brew" href="#/${l.status === 'brewing' ? 'brew' : 'log'}/${l.id}">
        <div class="glass">${glass(l.plan?.ebc)}</div>
        <div><div class="chip amber">${l.status === 'brewing' ? 'Brew day in progress' : 'Fermenting'}</div>
        <h3 style="margin:4px 0 0">${esc(l.recipe?.name)}</h3><small>Started ${fmtDate(l.date)}</small></div>
        <span class="spacer"></span><span class="btn sm">Open →</span>
      </a>`).join('')}
    <div class="row between" style="margin:18px 0 10px">
      <h2 style="margin:0">Recipes <span class="dim">(${rs.length})</span></h2>
      <div class="row">
        <label class="btn sm ghost">Import BeerXML<input type="file" accept=".xml,.beerxml,text/xml" hidden id="imp"></label>
        <a class="btn sm primary" href="#/recipe/new">+ New recipe</a>
      </div>
    </div>
    <div class="recipes">
      ${rs.map(r => {
        const p = planFor(r), ls = logsFor(r.id), rated = ls.filter(l => l.tasting?.rating);
        const avg = rated.length ? rated.reduce((s, l) => s + +l.tasting.rating, 0) / rated.length : 0;
        return `<a class="rcard" href="#/recipe/${r.id}">
          <div class="glass">${glass(p.ebc)}</div>
          <div style="min-width:0">
            <h3>${esc(r.name)}</h3>
            <div class="meta">${esc(r.style || '')}</div>
            <div class="meta" style="margin-top:6px">${sg(p.og)} · ${p.abv}% · ${p.ibu} IBU · ${p.volume} L</div>
            <div class="row" style="gap:6px;margin-top:8px">
              ${ls.length ? `<span class="chip">Brewed ${ls.length}× · last ${fmtDate(ls[0].date)}</span>` : '<span class="chip">Not brewed yet</span>'}
              ${avg ? `<span class="chip amber">${'★'.repeat(Math.round(avg))}</span>` : ''}
              ${(r.tags || []).map(t => `<span class="chip hop">${esc(t)}</span>`).join('')}
            </div>
          </div></a>`;
      }).join('') || '<div class="empty">No recipes yet. Add one or import a BeerXML file from Brewfather, BeerSmith or the Grainfather app.</div>'}
    </div>
    <p class="dim" style="margin-top:24px;font-size:.8rem">Old static sheets live on at <a href="legacy/">legacy/</a>.</p>`;
  $('#imp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const list = parseBeerXML(await f.text());
      list.forEach(r => { r.id = uniqueId(r.name, 'recipes'); saveRecipe(r, `Import recipe: ${r.name}`); });
      toast(`Imported ${list.length} recipe${list.length > 1 ? 's' : ''}`);
      nav(`#/recipe/${list[0].id}/edit`);
    } catch (err) { toast(err.message); }
  };
}

// ---------------- Recipe view + planner ----------------
function recipe(id) {
  const r = db.recipes[id];
  if (!r) { view.innerHTML = '<div class="empty">Recipe not found. <a href="#/">Library</a></div>'; return; }
  const o = planOpts[id] ||= { volume: r.planVolume || eq().defaultBatch, efficiency: eq().efficiency, scale: true };
  const p = C.plan(r, eq(), o);
  const ls = logsFor(id);
  const lessons = ls.filter(l => l.lessons).map(l => ({ date: l.date, text: l.lessons, id: l.id }));
  const totalKg = p.fermentables.reduce((s, f) => s + f.kg, 0);
  const pub = [r.og && `OG ${sg(r.og)}`, r.fg && `FG ${sg(r.fg)}`, r.ibu && `${r.ibu} IBU`, r.abv && `${r.abv}%`].filter(Boolean).join(' · ');

  view.innerHTML = `
    <div class="row" style="gap:16px;align-items:flex-start;margin-bottom:12px">
      <div class="glass" style="width:58px;height:80px">${glass(p.ebc)}</div>
      <div style="flex:1;min-width:0">
        <h1>${esc(r.name)}</h1>
        <div class="muted">${esc(r.style || '')}${r.source ? ` · ${esc(r.source)}` : ''}</div>
        ${pub ? `<div class="dim" style="font-size:.8rem">Published: ${pub} @ ${r.batch?.volume} L</div>` : ''}
      </div>
    </div>
    ${r.description ? `<p class="muted">${esc(r.description)}</p>` : ''}
    <div class="row" style="margin-bottom:14px">
      <button class="btn primary big" id="start">🍺 Start brew day</button>
      <a class="btn" href="#/print/${id}?vol=${o.volume}&eff=${o.efficiency}&scale=${o.scale ? 1 : 0}">🖨 Brewsheet</a>
      <a class="btn ghost" href="#/recipe/${id}/edit">Edit</a>
    </div>

    <div class="card">
      <h2>Plan this brew</h2>
      <div class="grid g3">
        ${field('Into fermenter', 'volume', o.volume, { type: 'number', unit: 'L' })}
        ${field('Mash efficiency', 'efficiency', o.efficiency, { type: 'number', unit: '%' })}
        <div class="field"><label class="f">Grain bill</label>
          <select name="scale"><option value="1" ${o.scale ? 'selected' : ''}>Scale to hit recipe OG</option><option value="0" ${!o.scale ? 'selected' : ''}>Use recipe amounts as-is</option></select></div>
      </div>
      ${p.overfill ? `<div class="note red">${p.volume} L is over your fermenter's ${eq().fermenterMax} L max fill.</div>` : ''}
      <div class="stats" style="margin-top:8px">
        ${stat('OG', sg(p.og), `${C.sgToBrix(p.og)} °Bx`)}
        ${stat('Pre-boil', sg(p.preBoilSG), `${C.sgToBrix(p.preBoilSG)} °Bx`)}
        ${stat('FG', sg(p.fg), `${C.sgToBrix(p.fg)} °Bx`)}
        ${stat('ABV', p.abv + '%')}
        ${stat('IBU', p.ibu, r.ibu ? `pub. ${r.ibu}` : '')}
        ${stat('Colour', p.ebc + ' EBC')}
      </div>
      <div class="row" style="margin-top:10px"><button class="btn sm ghost" id="savedef">Save ${o.volume} L as this recipe's default</button></div>
    </div>

    <div class="grid g2">
      <div class="card"><h3>Grist · ${C.round(totalKg, 2)} kg</h3>
        <table class="tbl">${p.fermentables.map(f => `<tr><td>${esc(f.name)}</td><td class="num">${f.kg < 1 ? Math.round(f.kg * 1000) + ' g' : f.kg.toFixed(2) + ' kg'}</td><td class="num dim">${Math.round(f.kg / totalKg * 100)}%</td></tr>`).join('')}</table>
        <div class="dim" style="font-size:.78rem;margin-top:6px">${o.scale ? `×${p.gScale} of published amounts` : 'Published amounts'}</div>
      </div>
      <div class="card"><h3>Hops & additions</h3>
        <table class="tbl">${[...p.hops.map(h => ({ t: h.use === 'dry' ? `Dry ${h.time}d` : h.use === 'whirlpool' ? 'WP' : h.time + ' min', n: `${h.name} <span class="dim">${h.aa}%</span>`, q: h.g + ' g', s: h.use === 'dry' ? -1 : +h.time })),
          ...p.others.map(x => ({ t: x.use === 'boil' ? x.time + ' min' : '—', n: esc(x.name), q: `${C.fraction(+x.amount)} ${x.unit || ''}`, s: +x.time || 0 }))]
          .sort((a, b) => b.s - a.s).map(x => `<tr><td class="num" style="text-align:left">${x.t}</td><td>${x.n}</td><td class="num">${x.q}</td></tr>`).join('')}</table>
        ${r.yeast?.name ? `<div style="margin-top:8px">🧫 <b>${esc(r.yeast.name)}</b> <span class="muted">${esc(r.yeast.amount || '')}</span></div>` : ''}
      </div>
      <div class="card"><h3>Water & volumes</h3>
        <table class="tbl">
          <tr><td>Total liquor</td><td class="num"><b>${p.vol.total} L</b></td></tr>
          <tr><td>Mash / sparge</td><td class="num">${p.vol.mash} L / ${p.vol.sparge} L</td></tr>
          <tr><td>Pre-boil → post-boil</td><td class="num">${p.vol.preBoil} → ${p.vol.postBoil} L</td></tr>
          <tr><td>Campden</td><td class="num">${C.fraction(p.water.campden)} tablet</td></tr>
          <tr><td>AMS / CRS</td><td class="num">${p.water.crsMl} ml <span class="dim">(${p.water.crsPerL} ml/L)</span></td></tr>
          <tr><td>DWB into grain</td><td class="num">${p.water.dwbG} g</td></tr>
          <tr><td>Strike temp</td><td class="num">${p.strike} °C</td></tr>
        </table>
        <div class="dim" style="font-size:.78rem;margin-top:6px">Alkalinity ${p.water.source} → ${p.water.residual} ppm (${esc(C.WATER_PROFILES[r.water?.profile]?.label || 'Bitter')})</div>
      </div>
      <div class="card"><h3>Mash & fermentation</h3>
        <table class="tbl">
          ${(r.mash || []).map(m => `<tr><td>${esc(m.name)}</td><td class="num">${m.temp} °C · ${m.mins} min</td></tr>`).join('')}
          ${(r.fermentation || []).map(f => `<tr><td>${esc(f.phase)}</td><td class="num">${f.temp} °C · ${f.days} d</td></tr>`).join('')}
        </table>
      </div>
    </div>
    ${r.notes ? `<div class="card flat"><h3>Notes</h3><p style="white-space:pre-wrap">${esc(r.notes)}</p></div>` : ''}
    <div class="card"><h3>Brew history & lessons</h3>
      ${ls.length ? `<table class="tbl">${ls.map(l => {
        const L = C.learnFromLog(l, eq());
        return `<tr><td><a href="#/log/${l.id}">${fmtDate(l.date)}</a></td><td>${l.status}</td><td class="num">${L.og ? 'OG ' + sg(L.og) : ''}</td><td class="num">${L.efficiency ? L.efficiency + '% eff' : ''}</td><td class="num">${l.tasting?.rating ? '★'.repeat(l.tasting.rating) : ''}</td></tr>`;
      }).join('')}</table>` : '<p class="muted">Not brewed yet.</p>'}
      ${lessons.map(x => `<div class="note hop" style="margin-top:8px"><b>${fmtDate(x.date)}:</b> ${esc(x.text)}</div>`).join('')}
    </div>
    <div class="row"><button class="btn sm ghost" id="dup">Duplicate</button><button class="btn sm ghost" id="exp">Export JSON</button><span class="spacer"></span><button class="btn sm danger ghost" id="del">Delete recipe</button></div>`;

  view.querySelectorAll('[name=volume],[name=efficiency],[name=scale]').forEach(i => i.addEventListener('change', () => {
    o.volume = +view.querySelector('[name=volume]').value || o.volume;
    o.efficiency = +view.querySelector('[name=efficiency]').value || o.efficiency;
    o.scale = view.querySelector('[name=scale]').value === '1';
    rerender();
  }));
  $('#savedef').onclick = () => { r.planVolume = o.volume; saveRecipe(r, `Set default volume for ${r.name}`); toast('Saved'); };
  $('#start').onclick = () => startBrew(r, o);
  $('#dup').onclick = () => { const c = clone(r); c.name += ' (copy)'; c.id = uniqueId(c.name, 'recipes'); saveRecipe(c, `Duplicate recipe: ${c.name}`); nav(`#/recipe/${c.id}/edit`); };
  $('#exp').onclick = () => download(`${r.id}.json`, JSON.stringify(r, null, 2));
  $('#del').onclick = () => { if (confirm(`Delete "${r.name}"? Brew logs are kept.`)) { deleteRecipe(id); nav('#/'); } };
}

function startBrew(r, o) {
  const existing = Object.values(db.logs).find(l => l.recipeId === r.id && l.status === 'brewing');
  if (existing && !confirm('A brew day for this recipe is already in progress. Start a new one anyway?')) return nav(`#/brew/${existing.id}`);
  const p = C.plan(r, eq(), o);
  let id = `${today()}-${r.id}`, n = 2; while (db.logs[id]) id = `${today()}-${r.id}-${n++}`;
  const log = { id, recipeId: r.id, recipe: clone(r), date: today(), status: 'brewing', plan: p, equipment: clone(eq()), readings: {}, steps: {}, timers: {}, ferment: [], tasting: {}, lessons: '', notes: '' };
  saveLog(log, `Start brew day: ${r.name}`, 2000);
  nav(`#/brew/${id}`);
}

// ---------------- Recipe editor ----------------
const blankRecipe = () => ({
  name: '', style: '', source: '', description: '', batch: { volume: 20, efficiency: 75 }, og: null, fg: null, ibu: null, abv: null, boilMins: 60,
  fermentables: [{ name: 'Maris Otter', kg: 4, potential: 317, ebc: 6 }], hops: [{ name: 'East Kent Goldings', g: 30, aa: 5.5, time: 60, use: 'boil' }],
  yeast: { name: 'Fermentis SafAle S-04', amount: '1 sachet', attenuation: 75 }, others: [{ name: 'Protafloc tablet', amount: 0.5, unit: 'tab', time: 10, use: 'boil', scale: false }],
  mash: [{ name: 'Main mash', temp: 66, mins: 60 }, { name: 'Mash out', temp: 75, mins: 10 }],
  fermentation: [{ phase: 'Pitch & primary', temp: 19, days: 10, notes: '' }], carbonation: 2.0, water: { profile: 'bitter' }, notes: '', tags: [],
});

const TABLES = {
  fermentables: { title: 'Fermentables', cols: [['name', 'Malt / sugar', 'text', 'malts'], ['kg', 'kg', 'number'], ['potential', 'Pts/kg/L', 'number'], ['ebc', 'EBC', 'number']], add: () => ({ name: '', kg: 0.1, potential: 300, ebc: 5 }) },
  hops: { title: 'Hops', cols: [['name', 'Hop', 'text', 'hops'], ['g', 'g', 'number'], ['aa', 'AA %', 'number'], ['aaActual', 'Your AA %', 'number'], ['time', 'Min / days', 'number'], ['use', 'Use', ['boil', 'whirlpool', 'dry']]], add: () => ({ name: '', g: 10, aa: 5, time: 10, use: 'boil' }) },
  others: { title: 'Other additions', cols: [['name', 'Item', 'text'], ['amount', 'Amount', 'number'], ['unit', 'Unit', 'text'], ['time', 'Min', 'number'], ['use', 'Use', ['boil', 'mash', 'ferment', 'other']]], add: () => ({ name: '', amount: 1, unit: 'g', time: 10, use: 'boil' }) },
  mash: { title: 'Mash steps', cols: [['name', 'Step', 'text'], ['temp', '°C', 'number'], ['mins', 'Min', 'number']], add: () => ({ name: 'Rest', temp: 66, mins: 15 }) },
  fermentation: { title: 'Fermentation', cols: [['phase', 'Phase', 'text'], ['temp', '°C', 'number'], ['days', 'Days', 'number'], ['notes', 'Notes', 'text']], add: () => ({ phase: '', temp: 19, days: 3, notes: '' }) },
};

function editor(id) {
  const isNew = !id;
  const r = isNew ? blankRecipe() : clone(db.recipes[id] || blankRecipe());
  const draw = () => {
    const p = C.plan(r, eq(), { volume: r.batch.volume, efficiency: r.batch.efficiency, scale: false });
    const tableHTML = key => {
      const t = TABLES[key];
      return `<div class="card"><div class="row between"><h3 style="margin:0">${t.title}</h3><button class="btn sm" data-add="${key}">+ Add</button></div>
        <div class="scroll-x"><table class="tbl" style="min-width:${t.cols.length * 95}px"><tr>${t.cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr>
        ${r[key].map((row, i) => `<tr>${t.cols.map(([k, , type, list]) => `<td>${Array.isArray(type)
          ? `<select data-t="${key}" data-i="${i}" data-k="${k}">${type.map(v => `<option ${row[k] === v ? 'selected' : ''}>${v}</option>`).join('')}</select>`
          : `<input data-t="${key}" data-i="${i}" data-k="${k}" type="${type}" ${type === 'number' ? 'step="any" inputmode="decimal"' : ''} ${list ? `list="${list}"` : ''} value="${esc(row[k] ?? '')}" style="${k === 'name' || k === 'phase' || k === 'notes' ? 'min-width:150px' : 'width:80px'}">`}</td>`).join('')}
        <td><button class="btn sm ghost" data-del="${key}" data-i="${i}" aria-label="Remove">✕</button></td></tr>`).join('')}
        </table></div></div>`;
    };
    view.innerHTML = `
      <h1>${isNew ? 'New recipe' : 'Edit ' + esc(r.name)}</h1>
      <div class="card"><div class="grid g2">
        ${field('Name', 'name', r.name)}${field('Style', 'style', r.style)}
        ${field('Source (kit, book, site)', 'source', r.source)}${field('Tags (comma separated)', 'tags', (r.tags || []).join(', '))}
      </div>${'<div class="field"><label class="f">Description</label><textarea name="description">' + esc(r.description) + '</textarea></div>'}</div>
      <div class="card"><h3>As published</h3><div class="grid g3">
        ${field('Batch size', 'batch.volume', r.batch.volume, { type: 'number', unit: 'L' })}${field('Efficiency', 'batch.efficiency', r.batch.efficiency, { type: 'number', unit: '%' })}
        ${field('OG', 'og', r.og, { type: 'number', ph: '1.045' })}${field('FG', 'fg', r.fg, { type: 'number', ph: '1.010' })}
        ${field('IBU', 'ibu', r.ibu, { type: 'number' })}${field('ABV', 'abv', r.abv, { type: 'number', unit: '%' })}
        ${field('Boil', 'boilMins', r.boilMins, { type: 'number', unit: 'min' })}${field('Carbonation', 'carbonation', r.carbonation, { type: 'number', unit: 'vols' })}
      </div>
      <div class="stats">${stat('Calc OG', sg(p.og))}${stat('Calc IBU', p.ibu)}${stat('EBC', p.ebc)}${stat('ABV', p.abv + '%')}</div>
      <p class="dim" style="font-size:.78rem;margin:8px 0 0">Calculated at the published batch size and efficiency. If the published OG is set, the planner scales your grist to hit it.</p></div>
      ${tableHTML('fermentables')}${tableHTML('hops')}
      <div class="card"><h3>Yeast</h3><div class="grid g3">
        ${field('Yeast', 'yeast.name', r.yeast?.name)}${field('Amount', 'yeast.amount', r.yeast?.amount)}${field('Attenuation', 'yeast.attenuation', r.yeast?.attenuation, { type: 'number', unit: '%' })}
      </div></div>
      ${tableHTML('others')}${tableHTML('mash')}${tableHTML('fermentation')}
      <div class="card"><h3>Water</h3><div class="grid g3">
        <div class="field"><label class="f">Profile</label><select name="water.profile">${Object.entries(C.WATER_PROFILES).map(([k, v]) => `<option value="${k}" ${r.water?.profile === k ? 'selected' : ''}>${v.label}${v.alk != null ? ` (${v.alk} ppm)` : ''}</option>`).join('')}</select></div>
        ${field('Target alkalinity (override)', 'water.targetAlk', r.water?.targetAlk, { type: 'number', unit: 'ppm' })}
        ${field('DWB rate (override)', 'water.dwbPerL', r.water?.dwbPerL, { type: 'number', unit: 'g/L' })}
      </div></div>
      <div class="card"><div class="field"><label class="f">Brew notes</label><textarea name="notes">${esc(r.notes)}</textarea></div></div>
      <div class="row" style="position:sticky;bottom:calc(76px + var(--safe-b));background:var(--bg);padding:10px 0">
        <button class="btn primary big" id="save">Save recipe</button><a class="btn ghost" href="${isNew ? '#/' : '#/recipe/' + id}">Cancel</a>
      </div>
      <datalist id="malts">${C.MALTS.map(m => `<option value="${m[0]}">`).join('')}</datalist>
      <datalist id="hops">${C.HOPS.map(h => `<option value="${h[0]}">`).join('')}</datalist>`;

    // field bindings
    view.querySelectorAll('[name]').forEach(inp => inp.addEventListener('change', () => {
      const path = inp.name.split('.'); let v = inp.value;
      if (inp.type === 'number') v = v === '' ? null : +v;
      if (inp.name === 'tags') v = v.split(',').map(s => s.trim()).filter(Boolean);
      let o = r; for (let i = 0; i < path.length - 1; i++) o = o[path[i]] ||= {};
      o[path.at(-1)] = v;
    }));
    view.querySelectorAll('[data-t]').forEach(inp => inp.addEventListener('change', () => {
      const row = r[inp.dataset.t][+inp.dataset.i], k = inp.dataset.k;
      row[k] = inp.type === 'number' ? (inp.value === '' ? null : +inp.value) : inp.value;
      if (k === 'name' && inp.dataset.t === 'fermentables') { const m = C.MALTS.find(x => x[0].toLowerCase() === inp.value.toLowerCase() || inp.value.toLowerCase().includes(x[0].toLowerCase())); if (m) { row.potential = m[1]; row.ebc = m[2]; draw(); } }
      if (k === 'name' && inp.dataset.t === 'hops') { const h = C.HOPS.find(x => inp.value.toLowerCase().includes(x[0].toLowerCase())); if (h && !row.aa) { row.aa = h[1]; draw(); } }
    }));
    view.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { r[b.dataset.add].push(TABLES[b.dataset.add].add()); draw(); });
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { r[b.dataset.del].splice(+b.dataset.i, 1); draw(); });
    $('#save').onclick = () => {
      document.activeElement?.blur?.();
      if (!r.name.trim()) return toast('Give it a name first');
      if (isNew) r.id = uniqueId(r.name, 'recipes');
      saveRecipe(r, `${isNew ? 'Add' : 'Update'} recipe: ${r.name}`);
      toast('Recipe saved'); nav(`#/recipe/${r.id}`);
    };
  };
  draw();
}

// ---------------- Printable brewsheet ----------------
function printSheet(id, q) {
  const log = q.log ? db.logs[q.log] : null;
  const r = log ? log.recipe : db.recipes[id];
  if (!r) { view.innerHTML = '<div class="empty">Recipe not found.</div>'; return; }
  const e = log?.equipment || eq();
  const p = log ? log.plan : C.plan(r, e, { volume: +q.vol, efficiency: +q.eff, scale: q.scale !== '0' });
  const rd = log?.readings || {};
  const act = (k, suf = '') => rd[k] ? `<b style="color:#000">Actual: ${esc(rd[k])}${suf}</b>` : 'Actual:';
  const boilRows = [
    ...p.hops.filter(h => h.use !== 'dry').map(h => ({ t: h.use === 'whirlpool' ? 0 : +h.time, d: h.use === 'whirlpool' ? `${h.name} (whirlpool)` : h.name, q: `${h.g} g`, n: `${h.aa}% AA` })),
    ...p.others.filter(o => o.use === 'boil').map(o => ({ t: +o.time, d: o.name, q: `${C.fraction(+o.amount)} ${o.unit || ''}`, n: 'Kettle addition' })),
  ].sort((a, b) => b.t - a.t);
  const dry = p.hops.filter(h => h.use === 'dry');
  let day = 0;
  view.innerHTML = `
    <div class="print-bar no-print"><button class="btn primary" onclick="window.print()">🖨 Print / Save PDF</button><button class="btn ghost" onclick="history.back()">Back</button></div>
    <div class="sheet">
      <div class="hd"><h1>${esc(r.name)}${r.style ? ' – ' + esc(r.style) : ''}</h1>
        <p>All-Grain Brew Day Sheet | ${esc(e.name)} | ${p.volume} L into keg${log ? ' | Brewed ' + fmtDate(log.date) : ' | Date: ____________'}</p></div>
      <div class="tg">
        <div class="mb"><div class="mt">Batch Volume</div><div class="mv">${p.volume} L</div><div class="ms">(${p.vol.postBoil} L post-boil / ${p.vol.preBoil} L pre-boil)</div><div class="act">${act('intoFermVol', ' L')}</div></div>
        <div class="mb"><div class="mt">Pre-Boil Gravity</div><div class="mv">${sg(p.preBoilSG)}</div><div class="ms">${C.sgToBrix(p.preBoilSG)} °Brix @ ${p.vol.preBoil} L</div><div class="act">${act('preBoilSG')}</div></div>
        <div class="mb"><div class="mt">Original Gravity</div><div class="mv">${sg(p.og)}</div><div class="ms">${C.sgToBrix(p.og)} °Brix · ${p.ibu} IBU</div><div class="act">${act('og')}</div></div>
        <div class="mb"><div class="mt">Final Gravity</div><div class="mv">${sg(p.fg)}</div><div class="ms">${C.sgToBrix(p.fg)} °Brix · ${p.abv}% ABV</div><div class="act">${act('fg')}</div></div>
      </div>
      <div class="sec">1. Water Treatment &amp; Chemistry (Single-Vessel Full-Volume Prep)</div>
      <table><tr><th>✓</th><th>Parameter / Chemical</th><th>Value / Dose</th><th>Actual</th></tr>
        <tr><td class="cb">☐</td><td><b>Starting Water Alkalinity</b></td><td>${p.water.source} ppm → target ${p.water.residual} ppm</td><td class="w">${esc(rd.alkalinity || '')}</td></tr>
        <tr><td class="cb">☐</td><td><b>Total Water Required</b></td><td>${p.vol.total} L (${p.vol.mash} L mash / ${p.vol.sparge} L sparge)</td><td class="w">${esc(rd.totalWater || '')}</td></tr>
        <tr><td class="cb">☐</td><td><b>Campden Tablet</b> (dechlorination)</td><td>${C.fraction(p.water.campden)} tablet, crushed into the full volume</td><td class="w"></td></tr>
        <tr><td class="cb">☐</td><td><b>AMS / CRS</b> (acid)</td><td>${p.water.crsMl} ml (${p.water.crsPerL} ml/L) into cold water before heating</td><td class="w"></td></tr>
        <tr><td class="cb">☐</td><td><b>DWB</b> (Burtonisation)</td><td>${p.water.dwbG} g mixed into the dry grain</td><td class="w"></td></tr>
      </table>
      <div class="notes"><b>Water &amp; Mash Routine:</b> Campden and AMS into the full ${p.vol.total} L of cold water in the ${esc(e.name)}. Heat to ${p.strike} °C${e.spargeMethod === 'cooler' ? ` and pump ${p.vol.sparge} L into the insulated cooler for sparging` : ''}. Mix the DWB into the dry grain before doughing in. Cool gravity samples to 20 °C (or use the refractometer).</div>
      <div class="sec">2. Grist &amp; Mash Schedule</div>
      <table><tr><th>✓</th><th>Step</th><th>Detail</th><th>Value / Schedule</th></tr>
        <tr><td class="cb">☐</td><td><b>Grain Bill</b></td><td>${C.round(p.fermentables.reduce((s, f) => s + f.kg, 0), 2)} kg</td><td>${p.fermentables.map(f => `${f.kg < 1 ? Math.round(f.kg * 1000) + ' g' : f.kg.toFixed(2) + ' kg'} ${esc(f.name)}`).join(', ')}</td></tr>
        <tr><td class="cb">☐</td><td><b>Mash Water</b></td><td>${p.vol.mash} L (${e.mashThickness} L/kg + ${e.mashDeadspace} L deadspace)</td><td>Strike ${p.strike} °C</td></tr>
        ${(r.mash || []).map(m => `<tr><td class="cb">☐</td><td><b>${esc(m.name)}</b></td><td>${m.temp} °C for ${m.mins} mins</td><td>${esc(m.notes || '')}</td></tr>`).join('')}
        <tr><td class="cb">☐</td><td><b>Sparge</b></td><td>${p.vol.sparge} L at ${e.spargeTemp} °C</td><td>${e.spargeMethod === 'cooler' ? 'From insulated cooler' : 'From sparge heater'}</td></tr>
      </table>
      <div class="sec">3. Kettle &amp; Hop Schedule (${r.boilMins || 60} Min Boil)</div>
      <table><tr><th>Time</th><th>Addition</th><th>Qty</th><th>Notes</th><th>✓</th></tr>
        ${boilRows.map(b => `<tr><td>${b.t} min</td><td>${esc(b.d)}</td><td>${b.q}</td><td>${esc(b.n)}</td><td class="cb">☐</td></tr>`).join('')}
        ${dry.map(h => `<tr><td>Dry ${h.time} d</td><td>${esc(h.name)}</td><td>${h.g} g</td><td>Dry hop</td><td class="cb">☐</td></tr>`).join('')}
      </table>
      <div class="notes"><b>Boil &amp; chill:</b> False bottom plate over the pump inlet filter. At flameout stir a gentle whirlpool, rest covered 10–15 mins, then pump through the counterflow chiller to ${r.fermentation?.[0]?.temp || 19} °C.</div>
      <div class="sec">4. Fermentation (Keg Fermenter)</div>
      <table><tr><th>Phase</th><th>Temp</th><th>Days</th><th>Details</th><th>✓</th></tr>
        ${(r.fermentation || []).map(f => { const s = day + 1; day += +f.days || 0; return `<tr><td>${esc(f.phase)}</td><td>${f.temp} °C</td><td>${s}–${day}</td><td>${f === r.fermentation[0] ? `Pitch ${esc(r.yeast?.name || '')} (${esc(r.yeast?.amount || '')}). ` : ''}${esc(f.notes || '')}</td><td class="cb">☐</td></tr>`; }).join('')}
      </table>
      <div class="two">
        <table><tr><th></th><th>Volume</th><th>Gravity</th></tr>
          <tr><td>Pre-boil</td><td>${esc(rd.preBoilVol || '')}</td><td>${esc(rd.preBoilSG || '')}</td></tr>
          <tr><td>Post-boil</td><td>${esc(rd.postBoilVol || '')}</td><td>${esc(rd.og || '')}</td></tr>
          <tr><td>Into fermenter</td><td>${esc(rd.intoFermVol || '')}</td><td></td></tr>
          <tr><td>Final</td><td></td><td>${esc(rd.fg || '')}</td></tr></table>
        <div class="write">Notes / tasting:<br>${esc(log?.lessons || r.notes || '')}</div>
      </div>
    </div>`;
  document.body.classList.add('printing');
  return () => document.body.classList.remove('printing');
}

// ---------------- Boot ----------------
paintStatus();
route();
load().then(() => { if (/^#?\/?(recipe\/[\w-]+|brews|insights)?$/.test(location.hash) && !location.hash.endsWith('/new')) rerender(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
