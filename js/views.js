import * as C from './calc.js';
import { db, cfg, saveCfg, load, saveEquipment, exportAll, importAll, testConnection, canWrite, sync } from './store.js';
import { esc, $, $$, sg, fmtDate, toast, stat, field, download, lineChart } from './ui.js';
import { rerender } from './app.js';

// ---------------- Tools ----------------
export function tools(view) {
  const e = db.equipment;
  view.innerHTML = `<h1>Brew tools</h1><p class="muted">Quick calculators for brew day.</p>
  <div class="grid g2">
    <div class="card" data-calc="grav"><h3>SG ⇄ Brix</h3><div class="grid g2">${field('SG', 'sg', '', { type: 'number', ph: '1.042' })}${field('Brix', 'bx', '', { type: 'number', ph: '10.5' })}</div><div class="out muted"></div></div>
    <div class="card" data-calc="refrac"><h3>Refractometer FG</h3><p class="dim" style="font-size:.8rem;margin-top:0">Alcohol skews Brix readings once fermentation starts.</p><div class="grid g2">${field('Original Brix', 'ob', '', { type: 'number', unit: '°Bx' })}${field('Current Brix', 'fb', '', { type: 'number', unit: '°Bx' })}</div><div class="out"></div></div>
    <div class="card" data-calc="abv"><h3>ABV & attenuation</h3><div class="grid g2">${field('OG', 'og', '', { type: 'number', ph: '1.042' })}${field('FG', 'fg', '', { type: 'number', ph: '1.009' })}</div><div class="out"></div></div>
    <div class="card" data-calc="hyd"><h3>Hydrometer temperature</h3><div class="grid g3">${field('Reading', 'sg', '', { type: 'number', ph: '1.040' })}${field('Sample', 't', '', { type: 'number', unit: '°C' })}${field('Calibrated', 'c', 20, { type: 'number', unit: '°C' })}</div><div class="out"></div></div>
    <div class="card" data-calc="water"><h3>AMS / CRS dose</h3><div class="grid g3">${field('Water', 'v', 30, { type: 'number', unit: 'L' })}${field('Alkalinity', 'a', e.sourceAlkalinity, { type: 'number', unit: 'ppm' })}${field('Target', 'tg', 35, { type: 'number', unit: 'ppm' })}</div><div class="out"></div></div>
    <div class="card" data-calc="carb"><h3>Keg carbonation</h3><div class="grid g2">${field('Beer temp', 't', 4, { type: 'number', unit: '°C' })}${field('CO₂ volumes', 'v', 2.0, { type: 'number' })}</div><div class="out"></div></div>
    <div class="card" data-calc="dilute"><h3>Hit target OG (dilute / boil)</h3><div class="grid g3">${field('Volume', 'v', 25, { type: 'number', unit: 'L' })}${field('Measured', 'g1', '', { type: 'number', ph: '1.048' })}${field('Target', 'g2', '', { type: 'number', ph: '1.042' })}</div><div class="out"></div></div>
  </div>`;
  const calcs = {
    grav: (g, out, src) => {
      if (src === 'sg' && g.sg) { g._set('bx', C.sgToBrix(+g.sg)); out(''); }
      if (src === 'bx' && g.bx) { g._set('sg', C.brixToSG(+g.bx, e.wcf).toFixed(3)); out(`Wort correction factor ${e.wcf}`); }
    },
    refrac: (g, out) => g.ob && g.fb && out(`<b class="big">${sg(C.refracFG(+g.ob, +g.fb, e.wcf))}</b> corrected SG · ${C.abv(C.brixToSG(+g.ob, e.wcf), C.refracFG(+g.ob, +g.fb, e.wcf))}% ABV`),
    abv: (g, out) => g.og && g.fg && out(`<b>${C.abv(+g.og, +g.fg)}% ABV</b> · ${C.attenuation(+g.og, +g.fg)}% apparent attenuation`),
    hyd: (g, out) => {
      if (!g.sg || g.t === '') return;
      const f = c => { const F = c * 9 / 5 + 32; return 1.00130346 - 0.000134722124 * F + 0.00000204052596 * F * F - 0.00000000232820948 * F ** 3; };
      out(`Corrected: <b>${sg(+g.sg * f(+g.t) / f(+g.c || 20))}</b>`);
    },
    water: (g, out) => { const per = Math.max(0, (+g.a - +g.tg) / e.crsFactor); out(`<b>${C.round(per * +g.v, 1)} ml</b> (${C.round(per, 2)} ml/L) · factor ${e.crsFactor} ppm per ml/L`); },
    carb: (g, out) => { const T = +g.t * 9 / 5 + 32, V = +g.v; const psi = -16.6999 - 0.0101059 * T + 0.00116512 * T * T + 0.173354 * T * V + 4.24267 * V - 0.0684226 * V * V; out(`Set regulator to <b>${C.round(psi, 1)} psi</b> (${C.round(psi * 0.0689476, 2)} bar)`); },
    dilute: (g, out) => {
      if (!g.g1 || !g.g2) return;
      const v2 = +g.v * C.pts(+g.g1) / C.pts(+g.g2), d = C.round(v2 - +g.v, 1);
      out(d >= 0 ? `Add <b>${d} L</b> water → ${C.round(v2, 1)} L` : `Boil off <b>${-d} L</b> more → ${C.round(v2, 1)} L`);
    },
  };
  $$('[data-calc]', view).forEach(card => {
    const fn = calcs[card.dataset.calc], o = card.querySelector('.out');
    const run = src => {
      const g = { _set: (n, v) => { card.querySelector(`[name=${n}]`).value = v; } };
      card.querySelectorAll('input').forEach(i => g[i.name] = i.value);
      o.innerHTML = ''; fn(g, h => o.innerHTML = h, src);
    };
    card.querySelectorAll('input').forEach(i => i.addEventListener('input', () => run(i.name)));
    run();
  });
}

// ---------------- Insights ----------------
const LEARN = [['efficiency', 'Mash efficiency', '%'], ['boilOffPerHr', 'Boil-off', 'L/hr'], ['grainAbsorption', 'Grain absorption', 'L/kg'], ['kettleLoss', 'Kettle → keg loss', 'L']];
export function insights(view) {
  const e = db.equipment;
  const logs = Object.values(db.logs).sort((a, b) => a.date.localeCompare(b.date));
  const learned = logs.map(l => ({ l, L: C.learnFromLog(l, l.equipment || e) }));
  const avg = k => { const v = learned.map(x => x.L[k]).filter(Number.isFinite); return v.length ? { n: v.length, v: C.round(v.slice(-5).reduce((s, x) => s + x, 0) / Math.min(5, v.length), 2) } : null; };
  view.innerHTML = `<h1>Insights</h1><p class="muted">What your brews say about your kit. Uses the last 5 brews with readings.</p>
    <div class="card"><h3>Equipment profile vs reality</h3><table class="tbl"><tr><th></th><th class="num">Profile</th><th class="num">Measured</th><th></th></tr>
      ${LEARN.map(([k, l, u]) => { const a = avg(k); return `<tr><td>${l}</td><td class="num">${e[k]} ${u}</td><td class="num">${a ? `<b>${a.v} ${u}</b> <span class="dim">(${a.n})</span>` : '<span class="dim">need data</span>'}</td><td class="num">${a && Math.abs(a.v - e[k]) > 0.01 ? `<button class="btn sm" data-apply="${k}" data-v="${a.v}">Use</button>` : ''}</td></tr>`; }).join('')}
    </table><p class="dim" style="font-size:.78rem;margin:8px 0 0">Log pre-boil volume and gravity, post-boil volume and into-keg volume on brew day to fill this in.</p></div>
    <div class="card"><h3>Efficiency trend</h3>${lineChart([{ points: learned.filter(x => x.L.efficiency).map((x, i) => [i + 1, x.L.efficiency]), color: '#f0a830' }], { yFmt: v => Math.round(v) + '%', xFmt: v => '#' + Math.round(v), h: 180 })}</div>
    <div class="card"><h3>All brews</h3>${logs.length ? `<div class="scroll-x"><table class="tbl"><tr><th>Date</th><th>Beer</th><th class="num">OG plan/act</th><th class="num">FG</th><th class="num">ABV</th><th class="num">Eff</th><th class="num">★</th></tr>
      ${learned.slice().reverse().map(({ l, L }) => `<tr><td><a href="#/log/${l.id}">${fmtDate(l.date)}</a></td><td>${esc(l.recipe?.name)}</td><td class="num">${sg(l.plan?.og)} / ${sg(L.og)}</td><td class="num">${sg(L.fg)}</td><td class="num">${L.abv ?? '—'}</td><td class="num">${L.efficiency ? L.efficiency + '%' : '—'}</td><td class="num">${l.tasting?.rating || ''}</td></tr>`).join('')}
    </table></div>` : '<div class="empty">No brews yet.</div>'}</div>`;
  $$('[data-apply]', view).forEach(b => b.onclick = () => { e[b.dataset.apply] = +b.dataset.v; saveEquipment(`Learned ${b.dataset.apply} = ${b.dataset.v} from brew logs`); toast('Equipment profile updated'); rerender(); });
}

// ---------------- Settings ----------------
const EQ_FIELDS = [
  ['name', 'Equipment name', 'text'], ['defaultBatch', 'Default into-keg volume', 'L'], ['fermenterMax', 'Fermenter max fill', 'L'],
  ['efficiency', 'Mash efficiency', '%'], ['boilOffPerHr', 'Boil-off rate', 'L/hr'], ['grainAbsorption', 'Grain absorption', 'L/kg'],
  ['mashThickness', 'Mash thickness', 'L/kg'], ['mashDeadspace', 'Mash deadspace', 'L'], ['kettleLoss', 'Kettle → keg loss', 'L'],
  ['strikeOffset', 'Strike above mash temp', '°C'], ['spargeTemp', 'Sparge temp', '°C'], ['sourceAlkalinity', 'Tap water alkalinity', 'ppm'],
  ['crsFactor', 'CRS strength (ppm per ml/L)', 'ppm'], ['dwbPerL', 'DWB rate', 'g/L'], ['campdenLitresPerTablet', 'Litres per Campden tablet', 'L'], ['wcf', 'Refractometer WCF', ''],
];
export function settings(view) {
  const e = db.equipment;
  view.innerHTML = `<h1>Settings</h1>
    <div class="card"><h2>GitHub saving</h2>
      <p class="muted">Recipes and brew logs are saved as JSON files in your repo, so every change is a commit with full history. Without a token the app is read-only on GitHub, and changes stay on this device until you add one.</p>
      <div class="grid g3">${field('Owner', 'owner', cfg.owner)}${field('Repo', 'repo', cfg.repo)}${field('Branch', 'branch', cfg.branch)}</div>
      ${field('Fine-grained personal access token', 'token', cfg.token, { type: 'password', ph: 'github_pat_…' })}
      <div class="row"><button class="btn primary" id="gsave">Save & test</button>${canWrite() ? '<button class="btn ghost" id="gsync">Sync now</button><button class="btn ghost danger" id="gforget">Forget token</button>' : ''}</div>
      <details style="margin-top:12px"><summary>How to make a token (2 minutes)</summary>
        <ol class="muted" style="font-size:.88rem">
          <li>On GitHub: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Settings → Developer settings → Fine-grained tokens → Generate new token</a>.</li>
          <li>Repository access: <b>Only select repositories</b> → <b>${esc(cfg.repo || 'Ale-Mary')}</b>.</li>
          <li>Permissions → Repository → <b>Contents: Read and write</b>. Nothing else.</li>
          <li>Pick an expiry (e.g. 1 year), generate, and paste it above on each device you brew from.</li>
        </ol>
        <p class="dim" style="font-size:.8rem">The token is kept only in this browser's storage and sent only to api.github.com. Scoped like this, it can only edit files in this one repo.</p>
      </details>
    </div>
    <div class="card"><h2>Equipment profile</h2><p class="muted" style="margin-top:0">Drives all volumes, water and scaling maths. The Insights tab can tune these from your brew logs.</p>
      <div class="grid g3">${EQ_FIELDS.map(([k, l, u]) => u === 'text' ? field(l, 'eq.' + k, e[k]) : field(l, 'eq.' + k, e[k], { type: 'number', unit: u })).join('')}
        <div class="field"><label class="f">Sparge water from</label><select name="eq.spargeMethod"><option value="cooler" ${e.spargeMethod === 'cooler' ? 'selected' : ''}>Insulated cooler (pump out at strike)</option><option value="heater" ${e.spargeMethod === 'heater' ? 'selected' : ''}>Separate sparge heater</option></select></div>
      </div>
      <button class="btn primary" id="eqsave">Save equipment</button></div>
    <div class="card"><h2>Backup</h2><div class="row">
      <button class="btn" id="exp">Export everything (JSON)</button>
      <label class="btn ghost">Import backup<input type="file" accept=".json" id="imp" hidden></label>
      <button class="btn ghost" id="reload">Reload from GitHub</button></div></div>
    <p class="dim" style="font-size:.8rem;text-align:center">Ale Mary · water maths after The Homebrew Forum's CRS/AMS + DWB approach · gravity via Tinseth, Morey & Terrill.</p>`;
  $('#gsave').onclick = async () => {
    ['owner', 'repo', 'branch', 'token'].forEach(k => cfg[k] = view.querySelector(`[name=${k}]`).value.trim());
    saveCfg();
    try { if (cfg.token) { await testConnection(); toast('Connected ✓ — saving to GitHub'); } else toast('Saved (read-only)'); await load(); rerender(); }
    catch (err) { toast(err.message); }
  };
  $('#gsync') && ($('#gsync').onclick = () => sync());
  $('#gforget') && ($('#gforget').onclick = () => { cfg.token = ''; saveCfg(); toast('Token removed from this device'); rerender(); });
  $('#eqsave').onclick = () => {
    view.querySelectorAll('[name^="eq."]').forEach(i => { const k = i.name.slice(3); e[k] = i.type === 'number' ? +i.value : i.value; });
    saveEquipment(); toast('Equipment saved');
  };
  $('#exp').onclick = () => download(`ale-mary-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportAll(), null, 2));
  $('#imp').onchange = async ev => { try { importAll(JSON.parse(await ev.target.files[0].text())); toast('Imported'); } catch (err) { toast('Could not read that file'); } };
  $('#reload').onclick = async () => { await load(); toast('Reloaded'); rerender(); };
}
