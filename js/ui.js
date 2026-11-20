import { ebcToHex } from './calc.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const sg = v => (v && Number.isFinite(+v)) ? (+v).toFixed(3) : '—';
export const today = () => new Date().toISOString().slice(0, 10);
export const fmtDate = d => d ? new Date(d + (d.length === 10 ? 'T12:00' : '')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const clone = o => JSON.parse(JSON.stringify(o));

let toastT;
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

export function glass(ebc, foam = true) {
  const c = ebcToHex(ebc || 10);
  return `<svg viewBox="0 0 46 64" aria-hidden="true">
    <defs><linearGradient id="g${c.slice(1)}" x1="0" x2="1"><stop offset="0" stop-color="${c}" stop-opacity=".85"/><stop offset=".5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity=".75"/></linearGradient></defs>
    <path d="M6 6h34l-4 54a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" fill="url(#g${c.slice(1)})"/>
    ${foam ? '<path d="M5 4c0-3 36-3 36 0v7H5z" fill="#fff3d6"/><circle cx="12" cy="11" r="3" fill="#fff3d6"/><circle cx="25" cy="12" r="3.5" fill="#fff3d6"/><circle cx="35" cy="11" r="3" fill="#fff3d6"/>' : ''}
    <path d="M6 6h34l-4 54a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="1.2"/>
    <path d="M11 16l2.5 40" stroke="rgba(255,255,255,.25)" stroke-width="2" stroke-linecap="round"/>
  </svg>`;
}

export function stat(label, value, sub = '') {
  return `<div class="stat"><span>${esc(label)}</span><b>${value}</b>${sub ? `<i>${sub}</i>` : ''}</div>`;
}

export function field(label, name, value, opts = {}) {
  const { type = 'text', unit, step, list, ph, cls = '' } = opts;
  const input = `<input name="${name}" type="${type}" value="${esc(value ?? '')}" ${step ? `step="${step}"` : type === 'number' ? 'step="any"' : ''} ${list ? `list="${list}"` : ''} ${ph ? `placeholder="${esc(ph)}"` : ''} ${type === 'number' ? 'inputmode="decimal"' : ''}>`;
  return `<div class="field ${cls}"><label class="f">${esc(label)}</label>${unit ? `<div class="unit" data-u="${esc(unit)}">${input}</div>` : input}</div>`;
}

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Small dependency-free line chart. series: [{points:[[x,y]], color, axis:'left'|'right'}]
export function lineChart(series, { yFmt = v => v, y2Fmt = v => v, xFmt = v => v, h = 220 } = {}) {
  const W = 640, H = h, P = { l: 46, r: 40, t: 12, b: 24 };
  const all = series.flatMap(s => s.points);
  if (all.length < 2) return '<div class="empty">Add a couple of readings to see the curve.</div>';
  const xs = all.map(p => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs) || 1;
  const ext = axis => { const pts = series.filter(s => (s.axis || 'left') === axis).flatMap(s => s.points.map(p => p[1])); if (!pts.length) return null; let a = Math.min(...pts), b = Math.max(...pts); if (a === b) { a -= 1; b += 1; } const pad = (b - a) * .1; return [a - pad, b + pad]; };
  const L = ext('left'), R = ext('right');
  const X = x => P.l + (x - x0) / ((x1 - x0) || 1) * (W - P.l - P.r);
  const Y = (y, e) => P.t + (1 - (y - e[0]) / (e[1] - e[0])) * (H - P.t - P.b);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const yy = P.t + i * (H - P.t - P.b) / 4;
    g += `<line x1="${P.l}" x2="${W - P.r}" y1="${yy}" y2="${yy}" stroke="#3d2c1e" stroke-width="1"/>`;
    if (L) g += `<text x="${P.l - 6}" y="${yy + 3}" text-anchor="end">${yFmt(L[1] - i * (L[1] - L[0]) / 4)}</text>`;
    if (R) g += `<text x="${W - P.r + 6}" y="${yy + 3}">${y2Fmt(R[1] - i * (R[1] - R[0]) / 4)}</text>`;
  }
  for (let i = 0; i <= 4; i++) { const xv = x0 + i * (x1 - x0) / 4; g += `<text x="${X(xv)}" y="${H - 6}" text-anchor="middle">${xFmt(xv)}</text>`; }
  for (const s of series) {
    const e = (s.axis || 'left') === 'right' ? R : L;
    const pts = s.points.slice().sort((a, b) => a[0] - b[0]);
    g += `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" points="${pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1], e).toFixed(1)}`).join(' ')}"/>`;
    if (pts.length < 60) g += pts.map(p => `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1], e).toFixed(1)}" r="3" fill="${s.color}"/>`).join('');
    if (s.target != null) g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(s.target, e)}" y2="${Y(s.target, e)}" stroke="${s.color}" stroke-dasharray="4 4" opacity=".6"/>`;
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">${g}</svg>`;
}
