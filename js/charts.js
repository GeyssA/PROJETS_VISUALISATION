// Graphiques en SVG / HTML, sans bibliothèque.
import { MONTHS, workingDays } from './model.js';
import { esc, j, jj, pct } from './ui.js';

const dayOfYear = (iso, year) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(year, 0, 1)) / 86400000;

function niceStep(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
function niceScale(v, ticks = 4) {
  if (v <= 0) return { max: 4, step: 1 };
  const step = Math.max(1, niceStep(v / ticks));
  return { max: Math.ceil(v / step) * step, step };
}

/**
 * Courbe cumulée : réalisé (aire) contre prévu réparti sur les jours ouvrés (pointillés).
 * series : [{ date: 'AAAA-MM-JJ', value: cumul }]
 */
export function burnup(el, { year, series, planned, refDate, height = 260, compact = false }) {
  const W = Math.max(320, el.clientWidth || 640);
  const H = height;
  const m = { l: 44, r: 16, t: 14, b: 28 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const days = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
  const wd = workingDays(year);
  const last = series.length ? series[series.length - 1].value : 0;
  const scale = niceScale(Math.max(planned, last) * 1.02);
  const yMax = scale.max;
  const X = (d) => m.l + (d / days) * iw;
  const Y = (v) => m.t + ih - (v / yMax) * ih;

  // prévu cumulé au fil des jours ouvrés
  const planPts = [[0, 0]];
  wd.forEach((d, i) => { if (i % 5 === 4 || i === wd.length - 1) planPts.push([dayOfYear(d, year) + 1, planned * (i + 1) / wd.length]); });
  const planPath = planPts.map(([d, v], i) => `${i ? 'L' : 'M'}${X(d).toFixed(1)},${Y(v).toFixed(1)}`).join('');

  const pts = [[0, 0], ...series.map((s) => [dayOfYear(s.date, year) + 7, s.value])];
  if (refDate) pts.push([dayOfYear(refDate, year) + 1, last]);
  const line = pts.map(([d, v], i) => `${i ? 'L' : 'M'}${X(Math.min(d, days)).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  const area = `${line}L${X(Math.min(pts[pts.length - 1][0], days)).toFixed(1)},${Y(0)}L${X(0)},${Y(0)}Z`;

  const grid = Array.from({ length: Math.round(yMax / scale.step) + 1 }, (_, i) => i * scale.step).map((v) => {
    const y = Y(v).toFixed(1);
    return `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" class="grid"/><text x="${m.l - 8}" y="${+y + 4}" class="axis" text-anchor="end">${j(v)}</text>`;
  }).join('');
  const months = MONTHS.map((lab, i) => {
    const d = dayOfYear(`${year}-${String(i + 1).padStart(2, '0')}-01`, year);
    const x = X(d + 15).toFixed(1);
    return (compact && i % 2) ? '' : `<text x="${x}" y="${H - 8}" class="axis" text-anchor="middle">${lab}</text>`;
  }).join('');

  let today = '';
  if (refDate) {
    const x = X(dayOfYear(refDate, year) + 1);
    const elapsedIdx = wd.filter((d) => d <= refDate).length;
    const exp = planned * elapsedIdx / wd.length;
    today = `<line x1="${x}" x2="${x}" y1="${m.t}" y2="${m.t + ih}" class="today"/>
      <circle cx="${x}" cy="${Y(exp)}" r="3.5" class="dot-plan"/>
      <circle cx="${x}" cy="${Y(last)}" r="4.5" class="dot-real"/>`;
  }

  el.innerHTML = `<svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Jours réalisés cumulés comparés au prévu">
    ${grid}${months}
    <path d="${area}" class="area"/>
    <path d="${planPath}" class="plan"/>
    <path d="${line}" class="real"/>
    ${today}
    <line class="hover-line" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" style="display:none"/>
  </svg><div class="chart-tip" style="display:none"></div>`;

  // infobulle au survol
  const svg = el.querySelector('svg'); const tip = el.querySelector('.chart-tip'); const hl = el.querySelector('.hover-line');
  svg.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (x < m.l || x > W - m.r) { tip.style.display = 'none'; hl.style.display = 'none'; return; }
    const d = ((x - m.l) / iw) * days;
    const dt = new Date(Date.UTC(year, 0, 1) + d * 86400000).toISOString().slice(0, 10);
    const idx = wd.filter((w) => w <= dt).length;
    const plan = planned * idx / wd.length;
    let real = null;
    if (!refDate || dt <= refDate) { real = 0; for (const s of series) { if (s.date <= dt) real = s.value; else break; } }
    hl.setAttribute('x1', x); hl.setAttribute('x2', x); hl.style.display = '';
    tip.style.display = '';
    tip.innerHTML = `<b>${new Date(dt + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</b>
      ${real != null ? `<span><i class="sw real"></i>Réalisé ${jj(real)}</span>` : ''}
      <span><i class="sw plan"></i>Prévu ${jj(plan)}</span>`;
    const tx = Math.min(x + 12, W - 170);
    tip.style.left = `${tx}px`; tip.style.top = `${m.t + 6}px`;
  });
  svg.addEventListener('mouseleave', () => { tip.style.display = 'none'; hl.style.display = 'none'; });
}

/** Barres mensuelles (HTML). values : 12 nombres ; ref : mois courant (index) ; capacity : repère optionnel */
export function monthBars(values, { refMonth = 11, planned = null, height = 120, unit = 'j' } = {}) {
  const max = Math.max(...values, planned || 0, 1);
  return `<div class="mbars" style="--h:${height}px">${values.map((v, i) => `
    <div class="mbar ${i > refMonth ? 'future' : ''}" title="${MONTHS[i]} : ${j(v)} ${unit}">
      <div class="mbar-col"><div class="mbar-fill" style="height:${(v / max) * 100}%"></div>${planned ? `<div class="mbar-plan" style="bottom:${(planned / max) * 100}%"></div>` : ''}</div>
      <span>${MONTHS[i].replace('.', '')}</span>
    </div>`).join('')}</div>`;
}

/** Barres mensuelles empilées par projet. stacks : [{ name, color, values[12] }] */
export function stackedMonthBars(stacks, { refMonth = 11, height = 150, capacity = null } = {}) {
  const totals = new Array(12).fill(0);
  stacks.forEach((s) => s.values.forEach((v, i) => (totals[i] += v)));
  const max = Math.max(...totals, ...(capacity || [0]), 1);
  return `<div class="mbars stacked" style="--h:${height}px">${totals.map((t, i) => `
    <div class="mbar ${i > refMonth ? 'future' : ''}">
      <div class="mbar-col" title="${MONTHS[i]} : ${j(t)} j">
        ${stacks.map((s) => (s.values[i] ? `<div class="mseg ${s.cls || ''}" style="height:${(s.values[i] / max) * 100}%" title="${esc(s.name)} · ${j(s.values[i])} j"></div>` : '')).join('')}
        ${capacity ? `<div class="mbar-plan" style="bottom:${(capacity[i] / max) * 100}%" title="Jours ouvrés : ${capacity[i]}"></div>` : ''}
      </div>
      <span>${MONTHS[i].replace('.', '')}</span>
    </div>`).join('')}</div>`;
}

/** Anneau de progression (SVG). */
export function ring(ratio, { size = 64, stroke = 7, tone = 'accent', label = null } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(ratio, 1));
  return `<svg class="ring tone-${tone}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-bg"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" class="ring-fg" stroke-dasharray="${(v * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="50%" y="50%" dy="0.35em" text-anchor="middle">${label ?? pct(ratio)}</text>
  </svg>`;
}

/** Barre de répartition des statuts. */
export function statusBar(counts, order, meta) {
  const total = order.reduce((s, k) => s + (counts[k] || 0), 0) || 1;
  return `<div class="sbar">${order.filter((k) => counts[k]).map((k) => `<span class="tone-${meta[k].tone}" style="flex:${counts[k]}" title="${meta[k].label} : ${counts[k]}"></span>`).join('')}</div>
  <div class="sbar-legend">${order.filter((k) => counts[k]).map((k) => `<span><i class="tone-${meta[k].tone}"></i>${meta[k].label} <b>${counts[k]}</b></span>`).join('')}</div>`;
}

// Palette catégorielle (ordre fixe, validé daltonisme) : voir css, variables --c1 à --c8
export const SERIES = 7;
