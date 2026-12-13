// Croise le plan de charge (prévu) et les extractions Eurécia (réalisé).
import { norm } from './parse.js';

export const IGNORE = '__ignore__';

// ---------------------------------------------------------------- calendrier

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
    f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
    mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, mo - 1, da));
}
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

/** Jours ouvrés de l'année (lundi-vendredi hors jours fériés français). */
export function workingDays(year) {
  const e = easter(year);
  const off = new Set([`${year}-01-01`, iso(addDays(e, 1)), `${year}-05-01`, `${year}-05-08`, iso(addDays(e, 39)),
    iso(addDays(e, 50)), `${year}-07-14`, `${year}-08-15`, `${year}-11-01`, `${year}-11-11`, `${year}-12-25`]);
  const out = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d = addDays(d, 1)) {
    const w = d.getUTCDay();
    if (w > 0 && w < 6 && !off.has(iso(d))) out.push(iso(d));
  }
  return out;
}

export const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

// ---------------------------------------------------------------- identité

export const slug = (s) => norm(s).replace(/\s+/g, '-').slice(0, 80) || 'x';

function displayName(variants) {
  // variante la plus fréquente, accentuée de préférence, première lettre en capitale
  const best = Object.entries(variants)
    .sort((a, b) => b[1] - a[1] || (/[À-ÿ]/.test(b[0]) - /[À-ÿ]/.test(a[0])))[0][0];
  return best.split(/(\s|-)/).map((w) => (/^[A-ZÀ-Ý]{2,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w))
    .join('').replace(/^./, (c) => c.toUpperCase());
}

export const personKey = (s) => norm(s).split(' ').filter(Boolean).sort().join(' ');
const PLACEHOLDER = /^(\?|cdd\b.*|stagiaire.*|a recruter.*|à recruter.*)$/i;

function tokens(s) { return new Set(norm(s).split(' ').filter((w) => w.length > 2 && !/^20\d\d$/.test(w))); }
export function similarity(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach((t) => B.has(t) && n++);
  return n / Math.min(A.size, B.size);
}

// ---------------------------------------------------------------- modèle

/**
 * @param state { plan, eurecia: [files], mappings: {normLabel: projectId|IGNORE}, settings }
 */
export function buildModel(state) {
  const { plan } = state;
  const files = state.eurecia || [];
  const mappings = state.mappings || {};
  const includePipeline = !!state.settings?.includePipeline;

  // --- personnes
  const people = new Map();
  const person = (raw, from) => {
    const k = PLACEHOLDER.test(raw.trim()) ? 'non-attribue-' + norm(raw) : personKey(raw);
    if (!people.has(k)) {
      people.set(k, {
        id: slug(k), key: k, variants: {}, placeholder: k.startsWith('non-attribue'),
        planned: 0, pipeline: 0, realised: 0, horsPlan: 0, capacity: 0,
        projects: new Map(), byMonth: new Array(12).fill(0), byProjectMonth: new Map(), lines: 0, inPlan: false, inEurecia: false, recent: [],
      });
    }
    const p = people.get(k);
    p.variants[raw.trim()] = (p.variants[raw.trim()] || 0) + (from === 'plan' ? 10 : 1);
    if (from === 'plan') p.inPlan = true; else p.inEurecia = true;
    return p;
  };

  // --- projets
  const projects = new Map();
  const codeVotes = new Map();
  const project = (name) => {
    const id = slug(name);
    if (!projects.has(id)) {
      projects.set(id, {
        id, name, cats: {}, subs: {}, refs: {}, funds: {}, prios: {},
        planned: 0, pipeline: 0, deferred: 0, terrain: 0, realised: 0,
        team: new Map(), actions: new Map(), byMonth: new Array(12).fill(0), byWeek: new Map(), recent: [], codes: new Set(), lines: 0,
      });
    }
    return projects.get(id);
  };
  const bump = (o, k, v = 1) => { if (k) o[k] = (o[k] || 0) + v; };

  if (plan) {
    for (const it of plan.items) {
      const pr = project(it.projet);
      const pe = person(it.intervenant, 'plan');
      bump(pr.cats, it.categorie, it.total); bump(pr.subs, it.sousCategorie, it.total);
      bump(pr.refs, it.referent, it.total); bump(pr.funds, it.financement, it.total); bump(pr.prios, it.priorite, it.total);
      if (it.n1) {
        pr.codes.add(it.n1);
        const k = norm(it.n1);
        if (!codeVotes.has(k)) codeVotes.set(k, {});
        bump(codeVotes.get(k), pr.id, it.total);
      }
      if (it.statut === 'reporte') { pr.deferred += it.total; continue; }
      const counts = it.statut === 'engage' || includePipeline;
      if (it.statut === 'pipeline') { pr.pipeline += it.total; pe.pipeline += it.total; }
      if (!counts) continue;
      pr.planned += it.total; pr.terrain += it.terrain; pe.planned += it.total;
      // équipe du projet
      if (!pr.team.has(pe.key)) pr.team.set(pe.key, { key: pe.key, planned: 0, realised: 0 });
      pr.team.get(pe.key).planned += it.total;
      // actions du projet
      const ak = norm(it.n2 || it.action) || 'autre';
      if (!pr.actions.has(ak)) pr.actions.set(ak, { key: ak, name: it.n2 || it.action || 'Sans action', planned: 0, realised: 0, n2: norm(it.n2), action: norm(it.action) });
      pr.actions.get(ak).planned += it.total;
      // projets de la personne
      if (!pe.projects.has(pr.id)) pe.projects.set(pr.id, { id: pr.id, planned: 0, realised: 0 });
      pe.projects.get(pr.id).planned += it.total;
    }
    for (const [k, v] of Object.entries(plan.capacites || {})) {
      const p = people.get(personKey(k)); if (p) p.capacity = v;
    }
  }

  // index de rattachement : libellé Eurécia → projet
  const codeIndex = new Map();
  codeVotes.forEach((votes, k) => codeIndex.set(k, Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0]));
  const nameIndex = new Map();
  projects.forEach((p) => nameIndex.set(norm(p.name), p.id));

  function resolve(labels) {
    for (const l of labels) {
      const k = norm(l);
      if (mappings[k]) return mappings[k];
      if (codeIndex.has(k)) return codeIndex.get(k);
      if (nameIndex.has(k)) return nameIndex.get(k);
    }
    return null;
  }

  // --- réalisé : dédoublonnage entre fichiers (une même ligne peut figurer dans la générale et la mensuelle)
  const seen = new Map();
  let duplicates = 0;
  const merged = [];
  for (const f of files) {
    const local = new Map();
    for (const l of f.lines) {
      const key = `${l.m || norm(l.p)}|${l.d}|${l.a.join('¦')}|${l.j}|${l.t}`;
      const n = (local.get(key) || 0) + 1;
      local.set(key, n);
      if (n > (seen.get(key) || 0)) { seen.set(key, n); merged.push(l); } else duplicates++;
    }
  }

  // année et date de référence
  const year = plan?.annee || (merged.length ? +merged.map((l) => l.d).sort().pop().slice(0, 4) : new Date().getFullYear());
  const lines = merged.filter((l) => +l.d.slice(0, 4) === year);
  const outOfYear = merged.length - lines.length;
  const refDate = lines.length ? lines.reduce((m, l) => (l.d > m ? l.d : m), '') : null;
  const wd = workingDays(year);
  const elapsedDays = refDate ? wd.filter((d) => d <= refDate).length : 0;
  const elapsed = refDate ? elapsedDays / wd.length : 0;
  const wdByMonth = new Array(12).fill(0); wd.forEach((d) => wdByMonth[+d.slice(5, 7) - 1]++);
  const wdElapsedByMonth = new Array(12).fill(0); if (refDate) wd.forEach((d) => { if (d <= refDate) wdElapsedByMonth[+d.slice(5, 7) - 1]++; });
  const refMonth = refDate ? +refDate.slice(5, 7) - 1 : -1;

  const unmatched = new Map();
  let realisedTotal = 0; let realisedProjects = 0;
  const weekly = new Map();

  for (const l of lines) {
    const pe = person(l.p, 'eurecia');
    const m = +l.d.slice(5, 7) - 1;
    pe.realised += l.j; pe.byMonth[m] += l.j; pe.lines++;
    realisedTotal += l.j;
    const wk = isoWeekStart(l.d);

    const pid = resolve(l.a);
    const pmKey = pid && pid !== IGNORE && projects.has(pid) ? pid : '__hors__';
    if (!pe.byProjectMonth.has(pmKey)) pe.byProjectMonth.set(pmKey, new Array(12).fill(0));
    pe.byProjectMonth.get(pmKey)[m] += l.j;
    pe.recent.push({ ...l, pid: pmKey === '__hors__' ? null : pid });
    if (pid === IGNORE) { pe.horsPlan += l.j; continue; }
    if (!pid || !projects.has(pid)) {
      const label = l.a[0] || '(sans libellé)';
      const k = norm(label);
      if (!unmatched.has(k)) unmatched.set(k, { key: k, label, days: 0, lines: 0, people: new Set(), codes: new Set(), samples: new Set() });
      const u = unmatched.get(k);
      u.days += l.j; u.lines++; u.people.add(pe.key); if (l.c[0]) u.codes.add(l.c[0]); if (l.a[1] && u.samples.size < 4) u.samples.add(l.a[1]);
      pe.horsPlan += l.j;
      continue;
    }
    const pr = projects.get(pid);
    pr.realised += l.j; pr.byMonth[m] += l.j; pr.lines++;
    pr.byWeek.set(wk, (pr.byWeek.get(wk) || 0) + l.j);
    realisedProjects += l.j;
    weekly.set(wk, (weekly.get(wk) || 0) + l.j);
    if (!pr.team.has(pe.key)) pr.team.set(pe.key, { key: pe.key, planned: 0, realised: 0 });
    pr.team.get(pe.key).realised += l.j;
    if (!pe.projects.has(pid)) pe.projects.set(pid, { id: pid, planned: 0, realised: 0 });
    const pp = pe.projects.get(pid);
    pp.realised += l.j;
    if (!pp.planned) pe.horsPlan += l.j;
    // action : 2e axe rapproché des actions du plan
    const a2 = norm(l.a[1] || '');
    let act = null;
    if (a2) for (const a of pr.actions.values()) { if (a.n2 === a2 || a.action === a2 || a.key === a2) { act = a; break; } }
    if (!act) {
      const ak = a2 ? 'eu-' + a2 : 'autre';
      if (!pr.actions.has(ak)) pr.actions.set(ak, { key: ak, name: l.a[1] || 'Sans action', planned: 0, realised: 0, unplanned: true });
      act = pr.actions.get(ak);
    }
    act.realised += l.j;
    pr.recent.push(l);
  }

  // --- indicateurs
  const statusOf = (planned, realised, pipeline = 0) => {
    const expected = planned * elapsed;
    if (!planned) return pipeline > 0 ? 'enprojet' : realised > 0 ? 'horsplan' : 'vide';
    const ratio = realised / planned;
    if (ratio > 1.02) return 'depasse';
    if (ratio >= 0.97) return 'termine';
    if (realised === 0) return expected >= 1 ? 'nondemarre' : 'avenir';
    const pace = expected ? realised / expected : 1;
    if (pace < 0.8) return 'retard';
    if (pace > 1.12) return 'avance';
    return 'ok';
  };

  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const projectList = [...projects.values()].map((p) => {
    const expected = p.planned * elapsed;
    p.recent.sort((a, b) => (a.d < b.d ? 1 : -1));
    return Object.assign(p, {
      categorie: top(p.cats), sousCategorie: top(p.subs), referent: top(p.refs), financement: top(p.funds), priorite: top(p.prios),
      fonctionnement: /fonctionnement/i.test(p.name) || /fonctionnement/i.test(top(p.cats)),
      expected, gap: p.realised - expected, progress: p.planned ? p.realised / p.planned : 0,
      pace: expected ? p.realised / expected : 0, status: statusOf(p.planned, p.realised, p.pipeline),
      teamList: [...p.team.values()].sort((a, b) => b.planned - a.planned || b.realised - a.realised),
      actionList: [...p.actions.values()].sort((a, b) => b.planned - a.planned || b.realised - a.realised),
      recent: p.recent.slice(0, 40),
      burn: cumulate(p.byWeek),
    });
  }).filter((p) => p.planned || p.realised || p.pipeline);

  const peopleList = [...people.values()].map((p) => {
    const capacity = p.capacity || (p.placeholder ? 0 : 220);
    const expected = p.planned * elapsed;
    const realisedPlan = p.realised - p.horsPlan;
    p.recent.sort((a, b) => (a.d < b.d ? 1 : -1));
    return Object.assign(p, {
      recent: p.recent.slice(0, 30),
      name: p.placeholder ? (p.key === 'non-attribue-' ? 'Non attribué' : Object.keys(p.variants)[0]) : displayName(p.variants),
      capacity,
      saturation: capacity ? p.planned / capacity : 0,
      expected, realisedPlan, gap: realisedPlan - expected,
      pace: expected ? realisedPlan / expected : 0,
      status: statusOf(p.planned, realisedPlan),
      projectList: [...p.projects.values()].map((x) => Object.assign(x, { project: projects.get(x.id) }))
        .sort((a, b) => b.planned - a.planned || b.realised - a.realised),
    });
  });

  // série cumulée hebdomadaire (vue d'ensemble)
  const plannedTotal = projectList.reduce((s, p) => s + p.planned, 0);
  const burn = cumulate(weekly);

  const counts = {};
  projectList.forEach((p) => { counts[p.status] = (counts[p.status] || 0) + 1; });

  return {
    year, refDate, refMonth, elapsed, elapsedDays, workingDaysCount: wd.length, wdByMonth, wdElapsedByMonth,
    plan, files, duplicates, outOfYear,
    projects: projectList, people: peopleList,
    projectById: new Map(projectList.map((p) => [p.id, p])),
    personById: new Map(peopleList.map((p) => [p.id, p])),
    unmatched: [...unmatched.values()].sort((a, b) => b.days - a.days),
    totals: { planned: plannedTotal, realised: realisedTotal, realisedProjects, expected: plannedTotal * elapsed },
    burn, counts, includePipeline, statusOf,
  };
}

function cumulate(map) {
  let cum = 0;
  return [...map.keys()].sort().map((w) => { cum += map.get(w); return { date: w, value: cum }; });
}

function isoWeekStart(isoDate) {
  const d = new Date(isoDate + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7;
  return iso(addDays(d, -day));
}

/** Projets les plus proches d'un libellé Eurécia (pour proposer un rattachement). */
export function suggestProjects(label, model, n = 5) {
  return model.projects
    .map((p) => ({ p, s: Math.max(similarity(label, p.name), ...[...p.codes].map((c) => similarity(label, c))) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n);
}
