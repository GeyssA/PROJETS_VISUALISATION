// Extraction Eurécia FICTIVE, inventée à partir du plan de charge chargé :
// mêmes personnes, mêmes projets, jours tirés au hasard jusqu'à la fin du dernier mois écoulé.
// Sert à montrer ce que donnera le suivi mensuel avant d'avoir les vraies extractions.
// Tout est calculé dans le navigateur : aucun nom n'est écrit dans ce code ni publié.
import { workingDays } from './model.js';

const PLACEHOLDER = /^(\?|cdd\b.*|stagiaire.*|a recruter.*|à recruter.*)$/i;
const SOCIETE = "CONSERVATOIRE D'ESPACES NATURELS CORSE";

const TERRAIN = ['Prospection terrain', 'Suivi terrain', 'Relevés sur site', 'Inventaire', 'Sortie terrain', 'Pose / relève du matériel'];
const BUREAU = ['Saisie des données', 'Rédaction du rapport', 'Réunion de coordination', 'Préparation du terrain', 'Analyse des données',
  'Échanges avec les partenaires', 'Bilan intermédiaire', 'Compte rendu de réunion', 'Cartographie SIG', 'Relecture'];
const COORD = ['Réunion de coordination', 'Échanges avec les partenaires', 'Point d\'avancement', 'Préparation du COPIL', 'Suivi administratif'];
const RAPPORT = ['Rédaction du rapport', 'Bilan intermédiaire', 'Relecture', 'Mise en forme du rapport', 'Analyse des données'];
const COMM = ['Préparation de l\'animation', 'Support de communication', 'Intervention', 'Article / post'];
const HORS_PLAN = ['Fonctionnement - Réunions d\'équipe', 'Formation interne', 'Vie associative - Assemblée générale'];

function rng(seedText) {
  let a = 0; for (const c of String(seedText)) a = (a * 31 + c.charCodeAt(0)) | 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** « GEYSSELS Arnaud », « Arnaud Geyssels », « Arnaud » → { nom, prenom } */
function splitName(raw) {
  const parts = raw.trim().split(/\s+/);
  if (parts.length === 1) return { nom: parts[0].toUpperCase(), prenom: '' };
  const caps = parts.filter((w) => /^[A-ZÀ-Ý'-]{2,}$/.test(w));
  if (caps.length && caps.length < parts.length) return { nom: caps.join(' '), prenom: parts.filter((w) => !caps.includes(w)).join(' ') };
  return { nom: parts.slice(1).join(' ').toUpperCase(), prenom: parts[0] };
}

const excelSerial = (iso) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000;
function isoWeek(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); // jeudi de la semaine
  const y = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(y, 0, 4));
  return { y, w: 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7) };
}

/** Dernier jour du dernier mois écoulé, borné à l'année du plan. */
export function exampleEnd(year, today = new Date()) {
  const last = new Date(Date.UTC(today.getFullYear(), today.getMonth(), 0)).toISOString().slice(0, 10);
  if (last > `${year}-12-31`) return `${year}-12-31`;
  if (last < `${year}-01-31`) return `${year}-01-31`;
  return last;
}

export function buildExample(plan) {
  const year = plan.annee;
  const end = exampleEnd(year);
  const all = workingDays(year);
  const days = all.filter((d) => d <= end);
  const elapsed = days.length / all.length;
  const R = rng(`${plan.fileName}|${year}`);
  const pick = (a) => a[Math.floor(R() * a.length)];
  // commentaire cohérent avec l'action saisie
  const comment = (action, terrain) => {
    const a = action.toLowerCase();
    if (terrain || /terrain|prospect|inventaire|suivi|relev|comptage/.test(a)) return pick(TERRAIN);
    if (/coord|r[ée]union|copil|animation/.test(a)) return pick(COORD);
    if (/rapport|r[ée]daction|bilan|synth/.test(a)) return pick(RAPPORT);
    if (/commun|sensibil|anim/.test(a)) return pick(COMM);
    return pick(BUREAU);
  };

  // part du prévu réalisée, propre à chaque projet : la plupart dans les temps,
  // quelques retards, quelques avances (sans dépasser), de rares dépassements
  const share = new Map();
  const shareOf = (projet) => {
    if (!share.has(projet)) {
      const x = R();
      share.set(projet, x < 0.05 ? 0
        : x < 0.20 ? elapsed * (0.35 + R() * 0.35)
          : x < 0.80 ? elapsed * (0.92 + R() * 0.12)
            : x < 0.94 ? Math.min(elapsed * (1.15 + R() * 0.2), 0.96 + R() * 0.04)
              : 1.06 + R() * 0.2);
    }
    return share.get(projet);
  };
  // un projet dont le libellé Eurécia diffère du plan : il faudra le rattacher dans « Données »
  const projets = [...new Set(plan.items.filter((it) => it.statut === 'engage').map((it) => it.projet))];
  const renamed = projets.length > 3 ? projets[Math.floor(R() * projets.length)] : null;

  // tâches par personne
  const people = new Map();
  for (const it of plan.items) {
    if (it.statut !== 'engage' || PLACEHOLDER.test(it.intervenant.trim())) continue;
    let target = it.total * shareOf(it.projet) * (0.96 + R() * 0.08);
    target = Math.round(target * 2) / 2;
    if (target <= 0) continue;
    const codeLike = it.n1 && /^\S{3,16}$/.test(it.n1) && !/[a-z]{4}/.test(it.n1);
    let axe1 = codeLike ? it.projet : (it.n1 || it.projet);
    if (it.projet === renamed) axe1 = `${year} - ${it.projet}`.toUpperCase();
    const task = { axe1, code1: codeLike ? it.n1 : '', axe2: it.n2 || it.action || '', terrainShare: it.total ? it.terrain / it.total : 0, hours: Math.round(target * 7) };
    if (!people.has(it.intervenant)) people.set(it.intervenant, []);
    people.get(it.intervenant).push(task);
  }

  const rows = [];
  for (const [who, tasks] of people) {
    const { nom, prenom } = splitName(who);
    const used = new Map(days.map((d) => [d, 0]));
    // congés : une partie d'août et quelques jours épars
    days.forEach((d) => { if ((d.slice(5, 7) === '08' && R() < 0.6) || R() < 0.05) used.set(d, 7); });
    // un peu de hors plan pour chacun
    tasks.push({ axe1: pick(HORS_PLAN), code1: '', axe2: '', terrainShare: 0, hours: Math.round(days.length * 7 * (0.01 + R() * 0.03)) });

    for (const t of tasks.sort((a, b) => b.hours - a.hours)) {
      let left = t.hours;
      let guard = 0;
      while (left > 0 && guard++ < 4000) {
        const terrain = R() < t.terrainShare;
        let h = terrain ? 7 : pick([1, 2, 2, 3, 3, 4, 7]);
        h = Math.min(h, left);
        // le terrain se concentre au printemps et en été
        const d = days[Math.floor(R() * days.length)];
        const m = +d.slice(5, 7);
        if (terrain && (m < 3 || m > 10) && R() < 0.7) continue;
        const free = 7 - used.get(d);
        if (free <= 0) continue;
        h = Math.min(h, free);
        used.set(d, used.get(d) + h);
        left -= h;
        const wk = isoWeek(d);
        rows.push([`${wk.y} Semaine ${wk.w}`, SOCIETE, nom, prenom, excelSerial(d), Math.round((h / 7) * 100000) / 100000, h,
          comment(t.axe2, terrain), t.axe1, t.code1, t.axe2, d]);
      }
    }
  }
  rows.sort((a, b) => (a[11] < b[11] ? 1 : a[11] > b[11] ? -1 : a[2].localeCompare(b[2])));

  const XLSX = window.XLSX;
  const header = ['Description de la feuille de temps', 'Société', 'Nom', 'Prénom', "Date de l'activité", 'Nb jours', 'Nb heures', 'Commentaires', 'Axe 1', 'Code axe 1', 'Axe 2'];
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows.map((r) => r.slice(0, 11))]);
  for (let i = 1; i <= rows.length; i++) {
    const c = ws[XLSX.utils.encode_cell({ r: i, c: 4 })]; if (c) c.z = 'dd/mm/yyyy';
    const n = ws[XLSX.utils.encode_cell({ r: i, c: 5 })]; if (n) n.z = '0.00';
  }
  ws['!cols'] = [16, 34, 14, 13, 15, 8, 9, 30, 48, 11, 40].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '1');
  const mois = (iso) => iso.slice(0, 7);
  return { wb, end, lines: rows.length, fileName: `Eurecia_EXEMPLE_FICTIF_${mois(days[0] || `${year}-01-01`)}_a_${mois(end)}.xlsx` };
}
