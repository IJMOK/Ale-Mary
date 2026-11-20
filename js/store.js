// Data layer: local cache (works offline) + GitHub repo as the source of truth.
// Files: data/equipment.json, data/recipes/<id>.json (+index.json), data/logs/<id>.json (+index.json)
import { DEFAULT_EQUIPMENT } from './calc.js';

const LS_CFG = 'brew.cfg', LS_CACHE = 'brew.cache';
const ls = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn(e); } },
};

function guessRepo() {
  const h = location.hostname, seg = location.pathname.split('/').filter(Boolean)[0];
  if (h.endsWith('.github.io')) return { owner: h.split('.')[0], repo: seg || h };
  return { owner: '', repo: '' };
}

export const cfg = Object.assign({ branch: 'main', token: '' }, guessRepo(), ls.get(LS_CFG, {}));
export const saveCfg = () => ls.set(LS_CFG, cfg);

const blank = () => ({ recipes: {}, logs: {}, equipment: { ...DEFAULT_EQUIPMENT }, shas: {}, dirty: {}, deleted: {} });
export const db = Object.assign(blank(), ls.get(LS_CACHE, {}));
db.equipment = { ...DEFAULT_EQUIPMENT, ...db.equipment };
const persist = () => ls.set(LS_CACHE, db);

const listeners = new Set();
export const onChange = fn => listeners.add(fn);
let status = { state: 'idle', msg: '' };
export const getStatus = () => status;
function setStatus(state, msg = '') { status = { state, msg }; listeners.forEach(f => f(status)); }

export const canWrite = () => !!(cfg.token && cfg.owner && cfg.repo);
const api = (path, init = {}) => fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/${path}`, {
  ...init,
  headers: { Accept: 'application/vnd.github+json', ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}), ...(init.headers || {}) },
});
const b64 = s => btoa(unescape(encodeURIComponent(s)));
const unb64 = s => decodeURIComponent(escape(atob(s.replace(/\n/g, ''))));

async function readFile(path) {
  if (canWrite()) {
    const res = await api(`contents/${path}?ref=${cfg.branch}&t=${Date.now()}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub ${res.status} reading ${path}`);
    const j = await res.json();
    db.shas[path] = j.sha;
    return JSON.parse(unb64(j.content));
  }
  const res = await fetch(`./${path}?t=${Date.now()}`);
  if (!res.ok) return null;
  return res.json();
}

async function writeFile(path, obj, msg) {
  const body = { message: msg, content: b64(JSON.stringify(obj, null, 2) + '\n'), branch: cfg.branch };
  if (db.shas[path]) body.sha = db.shas[path];
  let res = await api(`contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
  if (res.status === 409 || res.status === 422) { // stale sha: refetch and retry once
    const cur = await api(`contents/${path}?ref=${cfg.branch}`);
    if (cur.ok) { body.sha = (await cur.json()).sha; } else delete body.sha;
    res = await api(`contents/${path}`, { method: 'PUT', body: JSON.stringify(body) });
  }
  if (!res.ok) throw new Error(`GitHub ${res.status} saving ${path}: ${(await res.json().catch(() => ({}))).message || ''}`);
  db.shas[path] = (await res.json()).content.sha;
}

async function deleteFile(path, msg) {
  let sha = db.shas[path];
  if (!sha) { const cur = await api(`contents/${path}?ref=${cfg.branch}`); if (!cur.ok) return; sha = (await cur.json()).sha; }
  const res = await api(`contents/${path}`, { method: 'DELETE', body: JSON.stringify({ message: msg, sha, branch: cfg.branch }) });
  if (!res.ok && res.status !== 404) throw new Error(`GitHub ${res.status} deleting ${path}`);
  delete db.shas[path];
}

const recipePath = id => `data/recipes/${id}.json`;
const logPath = id => `data/logs/${id}.json`;

export async function load() {
  setStatus('loading', 'Loading library…');
  try {
    const [rIdx, lIdx, eq] = await Promise.all([readFile('data/recipes/index.json'), readFile('data/logs/index.json'), readFile('data/equipment.json')]);
    if (eq && !db.dirty['data/equipment.json']) db.equipment = { ...DEFAULT_EQUIPMENT, ...eq };
    const fetchAll = async (idx, kind, pathFn) => {
      await Promise.all((idx || []).map(async e => {
        const p = pathFn(e.id);
        if (db.dirty[p] || db.deleted[p]) return;
        const obj = await readFile(p).catch(() => null);
        if (obj) db[kind][e.id] = obj;
      }));
      // drop cached items removed upstream (unless locally edited)
      const ids = new Set((idx || []).map(e => e.id));
      if (idx) for (const id of Object.keys(db[kind])) if (!ids.has(id) && !db.dirty[pathFn(id)]) delete db[kind][id];
    };
    await Promise.all([fetchAll(rIdx, 'recipes', recipePath), fetchAll(lIdx, 'logs', logPath)]);
    persist();
    setStatus(Object.keys(db.dirty).length ? 'dirty' : 'ok', canWrite() ? 'Synced with GitHub' : 'Read-only (add a token in Settings to save to GitHub)');
    if (canWrite() && Object.keys(db.dirty).length) sync();
  } catch (e) {
    console.error(e);
    setStatus('offline', 'Offline — using saved copy');
  }
}

let syncTimer = null, syncing = false;
function queue(delay = 4000) {
  persist();
  if (!canWrite()) { setStatus('local', 'Saved on this device'); return; }
  setStatus('dirty', 'Unsaved changes…');
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, delay);
}

export async function sync() {
  if (syncing || !canWrite()) return;
  syncing = true; setStatus('saving', 'Committing to GitHub…');
  try {
    const paths = Object.keys(db.dirty);
    let touchedR = false, touchedL = false;
    for (const p of paths) {
      const msg = db.dirty[p];
      let obj = null;
      if (p === 'data/equipment.json') obj = db.equipment;
      else if (p.startsWith('data/recipes/')) { obj = db.recipes[p.slice(13, -5)]; touchedR = true; }
      else if (p.startsWith('data/logs/')) { obj = db.logs[p.slice(10, -5)]; touchedL = true; }
      if (obj) await writeFile(p, obj, msg);
      delete db.dirty[p]; persist();
    }
    for (const p of Object.keys(db.deleted)) {
      await deleteFile(p, db.deleted[p]); delete db.deleted[p]; persist();
      if (p.startsWith('data/recipes/')) touchedR = true; else touchedL = true;
    }
    if (touchedR) await writeFile('data/recipes/index.json', recipeIndex(), 'Update recipe index');
    if (touchedL) await writeFile('data/logs/index.json', logIndex(), 'Update brew log index');
    persist();
    setStatus('ok', `Saved to GitHub ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  } catch (e) {
    console.error(e);
    setStatus('error', navigator.onLine ? e.message : 'Offline — will save when back online');
  } finally { syncing = false; }
}
window.addEventListener('online', () => sync());

const recipeIndex = () => Object.values(db.recipes).map(r => ({ id: r.id, name: r.name, style: r.style })).sort((a, b) => a.name.localeCompare(b.name));
const logIndex = () => Object.values(db.logs).map(l => ({ id: l.id, recipeId: l.recipeId, name: l.recipe?.name, date: l.date, status: l.status })).sort((a, b) => b.date.localeCompare(a.date));

export const slug = s => (s || 'recipe').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 40);
export function uniqueId(base, coll) { let id = slug(base), n = 2; while (db[coll][id]) id = `${slug(base)}-${n++}`; return id; }

export function saveRecipe(r, msg) { db.recipes[r.id] = r; delete db.deleted[recipePath(r.id)]; db.dirty[recipePath(r.id)] = msg || `Update recipe: ${r.name}`; queue(); }
export function deleteRecipe(id) { const r = db.recipes[id]; delete db.recipes[id]; delete db.dirty[recipePath(id)]; db.deleted[recipePath(id)] = `Delete recipe: ${r?.name || id}`; queue(500); }
export function saveLog(l, msg, delay) { db.logs[l.id] = l; db.dirty[logPath(l.id)] = msg || `Brew log: ${l.recipe?.name} ${l.date}`; queue(delay ?? 15000); }
export function deleteLog(id) { delete db.logs[id]; delete db.dirty[logPath(id)]; db.deleted[logPath(id)] = `Delete brew log ${id}`; queue(500); }
export function saveEquipment(msg) { db.dirty['data/equipment.json'] = msg || 'Update equipment profile'; queue(1500); }

export function exportAll() { return { exported: new Date().toISOString(), equipment: db.equipment, recipes: Object.values(db.recipes), logs: Object.values(db.logs) }; }
export function importAll(data) {
  if (data.equipment) { db.equipment = { ...DEFAULT_EQUIPMENT, ...data.equipment }; saveEquipment('Import equipment'); }
  (data.recipes || []).forEach(r => saveRecipe(r, `Import recipe: ${r.name}`));
  (data.logs || []).forEach(l => saveLog(l, `Import log ${l.id}`, 2000));
}

export async function testConnection() {
  const res = await api('');
  if (!res.ok) throw new Error(res.status === 404 ? 'Repo not found (check owner/repo, and token access)' : `GitHub said ${res.status}`);
  const j = await res.json();
  if (!j.permissions?.push) throw new Error('Token can read but not write — give it Contents: Read and write');
  cfg.branch = cfg.branch || j.default_branch;
  return j;
}
