// Lecture des fichiers Excel : plan de charge (début d'année) et extractions Eurécia.
// Tout se passe dans le navigateur : aucun fichier n'est envoyé nulle part.

export const norm = (s) => String(s ?? '')
  .toLowerCase()
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const num = (v) => {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/** Date Excel (numéro de série), objet Date ou texte → 'AAAA-MM-JJ' */
export function toIsoDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') {
    const d = new Date(Math.round((v - 25569) * 86400000));
    return isNaN(d) ? null : d.toISOString().slice(0, 10);
  }
  if (v instanceof Date) {
    return isNaN(v) ? null : new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function sheetRows(ws) {
  return window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
}

/** Cherche la ligne d'en-tête contenant toutes les colonnes demandées (comparaison souple). */
function findHeader(rows, required, maxScan = 12) {
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
    const cells = rows[i].map(norm);
    if (required.every((r) => cells.some((c) => c === norm(r)))) return i;
  }
  return -1;
}

function colIndex(header, ...names) {
  const cells = header.map(norm);
  for (const n of names) {
    const i = cells.indexOf(norm(n));
    if (i >= 0) return i;
  }
  for (const n of names) {
    const i = cells.findIndex((c) => c.startsWith(norm(n)));
    if (i >= 0) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- plan de charge

export function parsePlan(wb, fileName) {
  let ws = null; let rows = null; let h = -1;
  const order = [...wb.SheetNames].sort((a, b) => (norm(b) === 'plan charge') - (norm(a) === 'plan charge'));
  for (const name of order) {
    const r = sheetRows(wb.Sheets[name]);
    const i = findHeader(r, ['Objet/projet', 'Intervenant']);
    if (i >= 0) { ws = name; rows = r; h = i; break; }
  }
  if (!ws) throw new Error("Aucune feuille avec les colonnes « Objet/projet » et « Intervenant » : est-ce bien un plan de charge ?");

  const H = rows[h];
  const C = {
    fait: colIndex(H, 'Fait ?', 'Fait'),
    referent: colIndex(H, 'CM/Pôle référent', 'Référent'),
    categorie: colIndex(H, 'catégorie'),
    sousCategorie: colIndex(H, 'sous-catégorie'),
    projet: colIndex(H, 'Objet/projet'),
    action: colIndex(H, 'Action'),
    priorite: colIndex(H, 'priorité'),
    terrain: colIndex(H, 'Nbre j terrain'),
    bureau: colIndex(H, 'Nbre bureau'),
    total: colIndex(H, 'Nbre jours total'),
    intervenant: colIndex(H, 'Intervenant'),
    financement: colIndex(H, 'sources financements'),
    n1: colIndex(H, 'CODE EURECIA N1'),
    n2: colIndex(H, 'CODE EURECIA N2'),
  };
  const get = (r, k) => (C[k] >= 0 ? r[C[k]] : '');

  const items = [];
  for (const r of rows.slice(h + 1)) {
    const projet = String(get(r, 'projet')).trim();
    const intervenant = String(get(r, 'intervenant')).trim();
    const terrain = num(get(r, 'terrain'));
    const bureau = num(get(r, 'bureau'));
    let total = num(get(r, 'total'));
    if (!total && (terrain || bureau)) total = terrain + bureau;
    if (!projet || !total) continue;
    if (/annul/i.test(String(get(r, 'fait')))) continue;
    const priorite = String(get(r, 'priorite')).trim();
    items.push({
      projet,
      action: String(get(r, 'action')).trim(),
      priorite,
      statut: /report/i.test(priorite) ? 'reporte' : /projet|attente/i.test(priorite) ? 'pipeline' : 'engage',
      terrain, bureau, total,
      intervenant: intervenant || '?',
      categorie: String(get(r, 'categorie')).trim(),
      sousCategorie: String(get(r, 'sousCategorie')).trim(),
      referent: String(get(r, 'referent')).trim(),
      financement: String(get(r, 'financement')).trim(),
      n1: String(get(r, 'n1')).trim(),
      n2: String(get(r, 'n2')).trim(),
    });
  }
  if (!items.length) throw new Error('Plan de charge vide : aucune ligne avec un projet et un nombre de jours.');

  // capacités (« Nb de jours max PdC ») si la feuille de synthèse existe
  const capacites = {};
  for (const name of wb.SheetNames) {
    const r = sheetRows(wb.Sheets[name]);
    const i = findHeader(r, ['SALARIE']);
    if (i < 0) continue;
    const ci = r[i].findIndex((c) => /jours max/i.test(String(c)));
    if (ci < 0) continue;
    for (const row of r.slice(i + 1)) {
      const nom = String(row[0]).trim();
      if (!nom || /^total$/i.test(nom)) continue;
      const v = num(row[ci]);
      if (v > 0) capacites[norm(nom)] = v;
    }
    break;
  }

  // année : la plus citée dans le nom du fichier ou les libellés
  const years = {};
  const scan = (s) => (String(s).match(/20\d\d/g) || []).forEach((y) => (years[y] = (years[y] || 0) + 1));
  scan(fileName); scan(fileName); items.forEach((it) => { scan(it.projet); scan(it.n1); });
  const annee = +(Object.entries(years).sort((a, b) => b[1] - a[1])[0]?.[0] || new Date().getFullYear());

  return { fileName, importedAt: new Date().toISOString(), sheet: ws, annee, items, capacites };
}

// ---------------------------------------------------------------- Eurécia

export function parseEurecia(wb, fileName) {
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = sheetRows(ws);
  const h = findHeader(rows, ['Nom', 'Prénom']);
  if (h < 0) throw new Error('Colonnes « Nom » et « Prénom » introuvables : est-ce bien une extraction Eurécia des temps ?');
  const H = rows[h];
  const C = {
    nom: colIndex(H, 'Nom'),
    prenom: colIndex(H, 'Prénom'),
    matricule: colIndex(H, 'Matricule'),
    date: colIndex(H, "Date de l'activité", 'Date'),
    jours: colIndex(H, 'Nb jours'),
    heures: colIndex(H, 'Nb heures'),
    commentaire: colIndex(H, 'Commentaires', 'Commentaire'),
    statut: colIndex(H, 'Statut'),
  };
  if (C.jours < 0 && C.heures < 0) throw new Error('Colonnes « Nb jours » / « Nb heures » introuvables.');
  // axes analytiques : « Axe 1 », « Axe 2 »… (projet, action)
  const axes = [];
  H.forEach((cell, i) => {
    const m = String(cell).match(/^\s*axe\s*(\d+)\s*$/i);
    if (m) axes.push({ n: +m[1], label: i, code: colIndex(H, `Code axe ${m[1]}`) });
  });
  axes.sort((a, b) => a.n - b.n);

  const lines = [];
  let ignored = 0;
  for (const r of rows.slice(h + 1)) {
    const nom = String(r[C.nom] ?? '').trim();
    const prenom = String(r[C.prenom] ?? '').trim();
    if (!nom && !prenom) continue;
    if (C.statut >= 0 && /refus|reject/i.test(String(r[C.statut]))) { ignored++; continue; }
    const heures = C.heures >= 0 ? num(r[C.heures]) : 0;
    let jours = C.jours >= 0 ? num(r[C.jours]) : 0;
    if (!jours && heures) jours = heures / 7;
    if (!jours) continue;
    const date = toIsoDate(r[C.date]);
    if (!date) { ignored++; continue; }
    const ax = []; const codes = [];
    for (const a of axes) {
      const v = String(r[a.label] ?? '').trim();
      if (v) { ax.push(v); codes.push(a.code >= 0 ? String(r[a.code] ?? '').trim() : ''); }
    }
    lines.push({
      p: `${prenom} ${nom}`.trim(),
      m: C.matricule >= 0 ? String(r[C.matricule] ?? '').trim() : '',
      d: date,
      j: Math.round(jours * 100000) / 100000,
      h: heures,
      a: ax,
      c: codes,
      t: C.commentaire >= 0 ? String(r[C.commentaire] ?? '').trim() : '',
    });
  }
  if (!lines.length) throw new Error('Aucune ligne de temps lisible dans ce fichier.');
  const dates = lines.map((l) => l.d).sort();
  const from = dates[0]; const to = dates[dates.length - 1];
  const span = (new Date(to) - new Date(from)) / 86400000;
  return {
    id: `${fileName}·${lines.length}·${from}·${to}`,
    fileName, importedAt: new Date().toISOString(),
    from, to,
    type: span <= 31 && from.slice(0, 7) === to.slice(0, 7) ? 'mensuelle' : 'générale',
    lines, ignored,
  };
}

/** Lit un File (input / glisser-déposer) et devine son type. */
export async function readWorkbookFile(file) {
  const buf = await file.arrayBuffer();
  const wb = window.XLSX.read(buf, { type: 'array', dense: true, cellDates: false });
  const first = sheetRows(wb.Sheets[wb.SheetNames[0]]).slice(0, 12).flat().map(norm);
  const isEurecia = first.includes('nom') && first.includes('prenom') && (first.includes('nb jours') || first.includes('nb heures'));
  return { wb, kind: isEurecia ? 'eurecia' : 'plan' };
}
