// Petits composants d'interface partagés par les vues.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
/** Nombre de jours : 1 décimale sous 100, entier au-delà */
export const j = (n) => (Math.abs(n) >= 100 ? nf0 : nf1).format(n || 0);
export const jj = (n) => `${j(n)} j`;
export const signed = (n) => `${n > 0.05 ? '+' : n < -0.05 ? '−' : ''}${j(Math.abs(n))}`;
export const pct = (r) => `${nf0.format(Math.round((r || 0) * 100))} %`;
export const dateFr = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  iso ? new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', opts) : '—';

export const STATUS = {
  depasse: { label: 'Dépassé', tone: 'red', hint: 'Plus de jours réalisés que prévus sur l\'année' },
  retard: { label: 'En retard', tone: 'amber', hint: 'Moins de 80 % du rythme attendu à cette date' },
  ok: { label: 'Dans les temps', tone: 'green', hint: 'Entre 80 % et 112 % du rythme attendu' },
  avance: { label: 'En avance', tone: 'blue', hint: 'Plus de 112 % du rythme attendu, sans dépasser le prévu' },
  termine: { label: 'Terminé', tone: 'teal', hint: '97 à 102 % des jours prévus réalisés' },
  nondemarre: { label: 'Non démarré', tone: 'gray', hint: 'Aucun jour saisi alors que des jours étaient attendus' },
  avenir: { label: 'À venir', tone: 'gray', hint: 'Pas encore de jours attendus' },
  horsplan: { label: 'Hors plan', tone: 'violet', hint: 'Des jours saisis sans jours prévus au plan de charge' },
  enprojet: { label: 'En projet', tone: 'violet', hint: 'Lignes « En projet » au plan de charge, pas encore comptées dans le prévu' },
  vide: { label: '—', tone: 'gray', hint: '' },
};
export const STATUS_ORDER = ['depasse', 'retard', 'nondemarre', 'ok', 'avance', 'termine', 'avenir', 'enprojet', 'horsplan', 'vide'];

// sur une personne, « Terminé » se lit « Plan atteint »
const PERSON_LABEL = { termine: 'Plan atteint', nondemarre: 'Rien de saisi' };
export function pill(status, forPerson = false) {
  const s = STATUS[status] || { label: status, tone: 'gray' };
  const label = (forPerson && PERSON_LABEL[status]) || s.label;
  return `<span class="pill tone-${s.tone}" title="${esc(s.hint || '')}"><i></i>${esc(label)}</span>`;
}

/**
 * Barre d'avancement : 100 % = prévu ; repère vertical = attendu à la date des données.
 */
export function progress(realised, planned, elapsed, { compact = false, label = true } = {}) {
  if (!planned) {
    return `<div class="prog ${compact ? 'compact' : ''}"><div class="prog-track none"></div>${label ? `<span class="prog-val muted">${realised ? jj(realised) : '—'}</span>` : ''}</div>`;
  }
  const r = realised / planned;
  const fill = Math.min(r, 1) * 100;
  const over = r > 1 ? Math.min((r - 1) * 100, 60) : 0;
  const tone = r > 1.02 ? 'red' : realised < planned * elapsed * 0.8 ? 'amber' : 'ok';
  return `<div class="prog ${compact ? 'compact' : ''}" title="${j(realised)} j réalisés sur ${j(planned)} j prévus · attendu à date : ${j(planned * elapsed)} j">
    <div class="prog-track"><div class="prog-fill t-${tone}" style="width:${fill}%"></div>${over ? `<div class="prog-over" style="width:${over}%"></div>` : ''}<div class="prog-mark" style="left:${elapsed * 100}%"></div></div>
    ${label ? `<span class="prog-val">${pct(r)}</span>` : ''}
  </div>`;
}

// avatars : initiales + couleur stable
const HUES = [212, 152, 28, 262, 190, 340, 96, 8, 236, 48, 300, 170];
function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
export function initials(name) {
  const parts = String(name).replace(/[^A-Za-zÀ-ÿ\s-]/g, '').split(/[\s-]+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
export function avatar(p, size = 28) {
  if (!p) return '';
  const hue = HUES[hash(p.key || p.name) % HUES.length];
  return `<span class="av" style="--s:${size}px;--h:${hue}" title="${esc(p.name)}">${p.placeholder ? '?' : esc(initials(p.name))}</span>`;
}
export function avatarStack(list, max = 4) {
  const shown = list.slice(0, max).map((p) => avatar(p, 24)).join('');
  const more = list.length > max ? `<span class="av av-more" style="--s:24px">+${list.length - max}</span>` : '';
  return `<span class="av-stack">${shown}${more}</span>`;
}

export const ICONS = {
  overview: '<path d="M3.5 3.5h7v7h-7zM13.5 3.5h7v4h-7zM13.5 10.5h7v10h-7zM3.5 13.5h7v7h-7z"/>',
  projects: '<path d="M4 6.5h16M4 12h16M4 17.5h10"/>',
  team: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.8 14.6c2.3.1 4 1.6 4.6 4.4"/>',
  data: '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/><path d="M4.5 15.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  file: '<path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M14 3.5v5h5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.1"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5"/>',
  sparkle: '<path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4M6 6l2.6 2.6M15.4 15.4 18 18M6 18l2.6-2.6M15.4 8.6 18 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
};
export const icon = (name, size = 18) => `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export function kpi({ label, value, unit = '', sub = '', extra = '', tone = '' }) {
  return `<div class="kpi ${tone ? 'tone-' + tone : ''}">
    <div class="kpi-label">${label}</div>
    <div class="kpi-value">${value}${unit ? `<span class="kpi-unit">${unit}</span>` : ''}</div>
    ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}${extra}
  </div>`;
}

export function empty(title, text, action = '') {
  return `<div class="empty"><div class="empty-ic">${icon('sparkle', 22)}</div><h3>${title}</h3><p>${text}</p>${action}</div>`;
}

export function toast(msg, tone = '') {
  const t = document.createElement('div');
  t.className = `toast ${tone}`;
  t.innerHTML = msg;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, 3800);
}
