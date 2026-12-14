// Les écrans de ProView. Chaque vue renvoie { title, crumbs, html, mount(root) }.
import { MONTHS, IGNORE, suggestProjects, personKey } from './model.js';
import { norm } from './parse.js';
import { esc, j, jj, signed, pct, dateFr, STATUS, STATUS_ORDER, pill, progress, avatar, avatarStack, icon, kpi, empty } from './ui.js';
import { exampleEnd } from './exemple.js';
import { burnup, monthBars, stackedMonthBars, statusBar, SERIES } from './charts.js';

const WATCH = ['depasse', 'retard', 'nondemarre'];
const realPeople = (M) => M.people.filter((p) => !p.placeholder && (p.planned || p.realised));

function delta(gap, status, planned) {
  const tol = Math.max(1, planned * 0.03);
  const cls = status === 'depasse' ? 'over' : gap < -tol ? 'neg' : gap > tol ? 'pos' : '';
  return `<span class="delta ${cls}" title="Écart entre le réalisé et ce qui était attendu à date (rythme linéaire sur les jours ouvrés)">${signed(gap)} j</span>`;
}

function remainingWeeks(M) { return Math.max(0, (M.workingDaysCount - M.elapsedDays) / 5); }

function dateRef(M, long = false) {
  return M.refDate ? dateFr(M.refDate, long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' }) : '—';
}

// ================================================================= accueil sans données

export function welcome(app) {
  return {
    title: 'Bienvenue', crumbs: [],
    html: `<div class="page-head"><div><h1>ProView</h1><p class="sub">Le suivi des plans de charge du CEN Corse : ce qui était prévu, ce qui est fait, où en est chacun.</p></div></div>
    <div class="grid g-1-1">
      <section class="card"><header><h2>1. Le plan de charge</h2></header><div class="body explain">En début d'année, déposez le fichier Excel du plan de charge : <b>les jours prévus par personne et par projet</b>. ProView lit la feuille « plan charge » et les capacités de la feuille de synthèse ; les coûts ne sont jamais lus.</div></section>
      <section class="card"><header><h2>2. Les extractions Eurécia</h2></header><div class="body explain">Chaque mois, ajoutez l'extraction des temps Eurécia (mensuelle ou générale). <b>Les doublons entre fichiers sont ignorés</b> et chaque libellé d'axe est rattaché à son projet.</div></section>
    </div>
    ${dropZone()}
    <div id="demo-slot"></div>
    <p class="note">Les fichiers sont lus dans votre navigateur et restent sur cet ordinateur : rien n'est envoyé en ligne.</p>`,
    mount: (root) => { bindDrop(root, app); app.offerDemo(root.querySelector('#demo-slot')); },
  };
}

function dropZone(compact = false) {
  return `<label class="drop ${compact ? 'compact' : ''}" data-drop>
    <span class="ic-wrap">${icon('data', 20)}</span>
    <span class="txt"><h3>Déposez vos fichiers Excel ici</h3>
    <p>Plan de charge et extractions Eurécia, plusieurs à la fois si besoin. Le type de fichier est reconnu tout seul.</p></span>
    <span class="btn">Choisir des fichiers</span>
    <input type="file" accept=".xlsx,.xls,.xlsm" multiple hidden>
  </label>`;
}

function bindDrop(root, app) {
  const z = root.querySelector('[data-drop]');
  if (!z) return;
  const input = z.querySelector('input');
  input.addEventListener('change', () => { app.importFiles([...input.files]); input.value = ''; });
}

// ================================================================= vue d'ensemble

export function overview(M, app) {
  const T = M.totals;
  const people = realPeople(M);
  const horsPlan = T.realised - T.realisedProjects;
  const ecart = T.realisedProjects - T.expected;
  const watch = M.projects
    .filter((p) => WATCH.includes(p.status))
    .map((p) => ({ p, score: p.status === 'depasse' ? p.realised - p.planned : p.expected - p.realised }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 7);
  const nWatch = M.projects.filter((p) => WATCH.includes(p.status)).length;

  const html = `
  <div class="page-head">
    <div><h1>Vue d'ensemble ${M.year}</h1>
      <p class="sub">Données Eurécia jusqu'au ${dateRef(M, true)} · ${M.projects.length} projets · ${people.length} personnes</p></div>
    <div class="year-meter" title="Jours ouvrés écoulés (hors week-ends et jours fériés)">
      <div class="row"><span>Année écoulée</span><span><b>${pct(M.elapsed)}</b> · ${M.elapsedDays} / ${M.workingDaysCount} jours ouvrés</span></div>
      <div class="meter"><i style="width:${M.elapsed * 100}%"></i></div>
    </div>
  </div>

  <div class="kpis">
    ${kpi({ label: 'Prévu au plan de charge', value: j(T.planned), unit: 'j', sub: M.includePipeline ? 'lignes « En projet » comprises' : 'lignes engagées (hors « En projet »)' })}
    ${kpi({ label: 'Réalisé sur les projets', value: j(T.realisedProjects), unit: 'j', sub: `${pct(T.planned ? T.realisedProjects / T.planned : 0)} du prévu`, extra: `<div class="meter"><i style="width:${Math.min(100, T.planned ? (T.realisedProjects / T.planned) * 100 : 0)}%"></i></div>` })}
    ${kpi({ label: 'Écart au rythme attendu', value: signed(ecart), unit: 'j', tone: ecart < -T.expected * 0.05 ? 'amber' : '', sub: `attendu au ${dateRef(M)} : ${jj(T.expected)}` })}
    ${kpi({ label: 'Temps hors plan', value: j(horsPlan), unit: 'j', sub: M.unmatched.length ? `<a href="#/donnees" class="lnk">${M.unmatched.length} libellé${M.unmatched.length > 1 ? 's' : ''} Eurécia à rattacher →</a>` : 'saisi hors des projets du plan' })}
  </div>

  <div class="grid g-2-1">
    <section class="card">
      <header><h2>Avancement cumulé</h2>
        <div class="legend"><span><i class="sw real"></i>Réalisé</span><span><i class="sw plan"></i>Prévu, au rythme des jours ouvrés</span></div></header>
      <div class="body"><div class="chart-wrap" id="burn"></div></div>
    </section>
    <section class="card">
      <header><h2>État des projets</h2><a class="hint" href="#/projets?f=watch">${nWatch} à surveiller →</a></header>
      <div class="body" style="padding-bottom:10px">${statusBar(M.counts, STATUS_ORDER, STATUS)}</div>
      <div class="watch">${watch.length ? watch.map(({ p }) => `
        <a href="#/projets/${p.id}"><b>${esc(p.name)}</b>${delta(p.status === 'depasse' ? p.realised - p.planned : p.gap, p.status, p.planned)}
          <small>${STATUS[p.status].label} · ${j(p.realised)} / ${j(p.planned)} j</small></a>`).join('') : '<p class="note" style="padding:0 18px 14px">Aucun projet en difficulté. 🎉</p>'}
      </div>
    </section>
  </div>

  <section class="card">
    <header><h2>Activité de l'équipe, mois par mois</h2>
      <div class="heat-legend">jours saisis / jours ouvrés du mois
        <i style="background:var(--s1)"></i><i style="background:var(--s2)"></i><i style="background:var(--s3)"></i><i style="background:var(--s4)"></i><i style="background:var(--s5)"></i><i style="background:var(--s6)"></i></div></header>
    <div class="body flush heat-scroll">${heatmap(M, people)}</div>
  </section>`;

  return {
    title: "Vue d'ensemble", crumbs: [{ label: "Vue d'ensemble" }], html,
    mount(root) {
      const el = root.querySelector('#burn');
      const draw = () => burnup(el, { year: M.year, series: M.burn, planned: T.planned, refDate: M.refDate });
      draw(); app.onResize(draw);
    },
  };
}

function heatLevel(r) { return r <= 0 ? 0 : r < 0.2 ? 1 : r < 0.4 ? 2 : r < 0.6 ? 3 : r < 0.8 ? 4 : r < 0.95 ? 5 : 6; }

function heatmap(M, people) {
  const list = [...people].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return `<table class="heat"><thead><tr><th class="who">Personne</th>${MONTHS.map((m) => `<th>${m.replace('.', '')}</th>`).join('')}<th class="sum">Réalisé / prévu</th></tr></thead>
  <tbody>${list.map((p) => `<tr>
    <td class="who"><a href="#/equipe/${p.id}">${avatar(p, 22)}<span>${esc(p.name)}</span></a></td>
    ${p.byMonth.map((v, m) => {
      if (m > M.refMonth) return '<td class="fut"></td>';
      const wd = m === M.refMonth ? M.wdElapsedByMonth[m] : M.wdByMonth[m];
      const r = wd ? v / wd : 0;
      return `<td class="h${heatLevel(r)}" title="${esc(p.name)} · ${MONTHS[m]} : ${j(v)} j saisis sur ${wd} jours ouvrés${m === M.refMonth ? ' écoulés' : ''}">${v >= 0.5 ? Math.round(v) : v > 0 ? '·' : ''}</td>`;
    }).join('')}
    <td class="sum">${progress(p.realisedPlan, p.planned, M.elapsed, { compact: true })}</td>
  </tr>`).join('')}</tbody></table>`;
}

// ================================================================= projets

const P_COLS = 'minmax(0,1fr) 104px 64px 64px 190px 76px 124px';

export function projectsView(M, app, query) {
  const ui = app.ui.projects;
  if (query.f) ui.filter = query.f;
  const cats = [...new Set(M.projects.map((p) => p.categorie).filter(Boolean))].sort();
  const refs = [...new Set(M.projects.map((p) => p.referent).filter(Boolean))].sort();
  const n = (f) => M.projects.filter(f).length;
  const segs = [
    ['all', 'Tous', M.projects.length],
    ['watch', 'À surveiller', n((p) => WATCH.includes(p.status))],
    ['ok', 'Dans les temps', n((p) => ['ok', 'avance'].includes(p.status))],
    ['done', 'Terminés', n((p) => p.status === 'termine')],
  ];
  const html = `
  <div class="page-head"><div><h1>Projets</h1><p class="sub">Jours réalisés comparés aux jours prévus ; le trait vertical marque ce qui était attendu au ${dateRef(M)}.</p></div></div>
  <div class="toolbar">
    <label class="field">${icon('search', 16)}<input type="search" placeholder="Filtrer les projets…" data-k="q" value="${esc(ui.q)}"></label>
    <div class="seg" role="tablist">${segs.map(([k, l, c]) => `<button data-f="${k}" class="${ui.filter === k ? 'on' : ''}">${l}<span class="c">${c}</span></button>`).join('')}</div>
    <select class="select" data-k="cat"><option value="">Toutes catégories</option>${cats.map((c) => `<option ${ui.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select class="select" data-k="ref"><option value="">Tous référents</option>${refs.map((c) => `<option ${ui.ref === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select class="select" data-k="group">${[['categorie', 'Grouper par catégorie'], ['referent', 'Grouper par référent'], ['status', 'Grouper par statut'], ['', 'Sans groupe']].map(([v, l]) => `<option value="${v}" ${ui.group === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
  </div>
  <div id="plist"></div>`;

  function renderList(root) {
    const q = norm(ui.q);
    let list = M.projects.filter((p) => {
      if (q && !norm(`${p.name} ${[...p.codes].join(' ')} ${p.referent} ${p.financement}`).includes(q)) return false;
      if (ui.cat && p.categorie !== ui.cat) return false;
      if (ui.ref && p.referent !== ui.ref) return false;
      if (ui.filter === 'watch') return WATCH.includes(p.status);
      if (ui.filter === 'ok') return ['ok', 'avance'].includes(p.status);
      if (ui.filter === 'done') return p.status === 'termine';
      return true;
    });
    const key = {
      name: (p) => p.name.toLowerCase(), planned: (p) => p.planned, realised: (p) => p.realised,
      progress: (p) => p.progress, gap: (p) => p.gap, status: (p) => STATUS_ORDER.indexOf(p.status),
    }[ui.sort] || ((p) => p.planned);
    list.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * ui.dir || b.planned - a.planned; });

    const head = (k, label, r = false, cls = '') => `<button data-sort="${k}" class="${ui.sort === k ? 'on' : ''} ${r ? 'r' : ''} ${cls}">${label}${ui.sort === k ? (ui.dir > 0 ? ' ↑' : ' ↓') : ''}</button>`;
    let out = `<div class="list" style="--cols:${P_COLS}">
      <div class="list-head">${head('name', 'Projet')}<span class="hide-m">Équipe</span>${head('planned', 'Prévu', true, 'r hide-m')}${head('realised', 'Réalisé', true, 'r')}${head('progress', 'Avancement')}${head('gap', 'Écart', true, 'r hide-m')}${head('status', 'Statut')}</div>`;
    if (!list.length) out += '<p class="note" style="padding:18px">Aucun projet ne correspond à ces filtres.</p>';
    const groups = new Map();
    const gk = ui.group === 'status' ? (p) => STATUS[p.status].label : ui.group ? (p) => p[ui.group] || 'Non renseigné' : () => '';
    list.forEach((p) => { const g = gk(p); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); });
    let gs = [...groups.entries()];
    if (ui.group === 'status') gs.sort((a, b) => STATUS_ORDER.indexOf(a[1][0].status) - STATUS_ORDER.indexOf(b[1][0].status));
    else gs.sort((a, b) => b[1].reduce((s, p) => s + p.planned, 0) - a[1].reduce((s, p) => s + p.planned, 0));
    for (const [g, ps] of gs) {
      if (ui.group) {
        const pl = ps.reduce((s, p) => s + p.planned, 0), re = ps.reduce((s, p) => s + p.realised, 0);
        out += `<div class="group-head">${esc(g)} <span class="count">${ps.length}</span><span class="tot">${j(re)} / ${j(pl)} j</span></div>`;
      }
      out += ps.map((p) => projectRow(M, p)).join('');
    }
    out += '</div>';
    root.querySelector('#plist').innerHTML = out;
  }

  return {
    title: 'Projets', crumbs: [{ label: 'Projets' }], html,
    mount(root) {
      renderList(root);
      root.querySelector('.toolbar').addEventListener('input', (e) => {
        const k = e.target.dataset.k; if (!k) return;
        ui[k] = e.target.value; renderList(root);
      });
      root.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => {
        ui.filter = b.dataset.f;
        root.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b));
        history.replaceState(null, '', '#/projets' + (ui.filter !== 'all' ? `?f=${ui.filter}` : ''));
        renderList(root);
      }));
      root.querySelector('#plist').addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort]'); if (!b) return;
        const k = b.dataset.sort;
        if (ui.sort === k) ui.dir = -ui.dir; else { ui.sort = k; ui.dir = k === 'name' || k === 'status' ? 1 : -1; }
        renderList(root);
      });
    },
  };
}

function projectRow(M, p) {
  const team = p.teamList.map((t) => M.people.find((x) => x.key === t.key)).filter(Boolean);
  const meta = [p.referent && `Réf. ${p.referent}`, p.financement, p.priorite && !/incontournable/i.test(p.priorite) ? p.priorite : ''].filter(Boolean).join(' · ');
  return `<a class="row" href="#/projets/${p.id}">
    <span class="name c-nm"><b>${esc(p.name)}</b><small>${esc(meta || p.sousCategorie || p.categorie || '')}</small></span>
    <span class="hide-m">${avatarStack(team, 4)}</span>
    <span class="n hide-m">${j(p.planned)}</span>
    <span class="n c-re">${j(p.realised)}</span>
    ${progress(p.realised, p.planned, M.elapsed, { compact: true })}
    <span class="n hide-m">${p.planned ? delta(p.gap, p.status, p.planned) : ''}</span>
    <span class="c-st">${pill(p.status)}</span>
  </a>`;
}

// ================================================================= fiche projet

export function projectView(M, app, id) {
  const p = M.projectById.get(id);
  if (!p) return notFound('Ce projet n\'existe pas (ou plus) dans le plan de charge.', '#/projets', 'Projets');
  const reste = Math.max(0, p.planned - p.realised);
  const weeks = remainingWeeks(M);
  const team = p.teamList.map((t) => ({ ...t, person: M.people.find((x) => x.key === t.key) })).filter((t) => t.person);
  const actions = p.actionList;
  const showAll = app.ui.allActions === p.id;
  const chips = [
    p.referent && ['Référent', p.referent], p.financement && ['Financement', p.financement],
    p.sousCategorie && ['Thème', p.sousCategorie], p.priorite && ['Priorité', p.priorite],
    p.terrain && ['Terrain', jj(p.terrain)], p.pipeline && !M.includePipeline && ['En projet (non compté)', jj(p.pipeline)],
    p.deferred && ['Reporté', jj(p.deferred)],
    ...[...p.codes].slice(0, 3).map((c) => ['Eurécia', c]),
  ].filter(Boolean);

  const html = `
  <div class="page-head" style="align-items:flex-start">
    <div style="min-width:0">
      <div class="eyebrow"><a href="#/projets">Projets</a>${p.categorie ? ` <span>›</span> <a href="#/projets" data-cat="${esc(p.categorie)}">${esc(p.categorie)}</a>` : ''}</div>
      <div class="hero"><h1>${esc(p.name)}</h1>${pill(p.status)}</div>
      <div class="chips">${chips.map(([k, v]) => `<span class="chip"><b>${esc(k)}</b><span title="${esc(v)}">${esc(v)}</span></span>`).join('')}</div>
    </div>
  </div>

  <div class="kpis" style="--n:5">
    ${kpi({ label: 'Prévu', value: j(p.planned), unit: 'j', sub: `${team.filter((t) => t.planned).length} personne${team.filter((t) => t.planned).length > 1 ? 's' : ''} au plan` })}
    ${kpi({ label: 'Réalisé', value: j(p.realised), unit: 'j', sub: `${pct(p.progress)} du prévu`, tone: p.status === 'depasse' ? 'red' : '', extra: `<div class="meter"><i style="width:${Math.min(100, p.progress * 100)}%;${p.status === 'depasse' ? 'background:var(--red)' : ''}"></i></div>` })}
    ${kpi({ label: `Attendu au ${dateRef(M)}`, value: j(p.expected), unit: 'j', sub: `${pct(M.elapsed)} des jours ouvrés écoulés` })}
    ${kpi({ label: 'Écart', value: signed(p.gap), unit: 'j', tone: p.status === 'depasse' ? 'red' : p.status === 'retard' || p.status === 'nondemarre' ? 'amber' : '', sub: p.status === 'depasse' ? `${jj(p.realised - p.planned)} au-delà du prévu` : 'réalisé − attendu' })}
    ${kpi({ label: 'Reste à faire', value: j(reste), unit: 'j', sub: reste && weeks ? `≈ ${j(reste / weeks)} j par semaine d'ici le 31/12` : reste ? '' : 'plus rien de prévu' })}
  </div>

  <div class="grid g-2-1">
    <section class="card"><header><h2>Avancement cumulé</h2><div class="legend"><span><i class="sw real"></i>Réalisé</span><span><i class="sw plan"></i>Prévu</span></div></header>
      <div class="body"><div class="chart-wrap" id="burn"></div></div></section>
    <section class="card"><header><h2>Jours saisis par mois</h2></header>
      <div class="body">${monthBars(p.byMonth, { refMonth: M.refMonth, planned: p.planned / 12, height: 170 })}<p class="note"><i class="sw plan" style="display:inline-block;vertical-align:middle;margin-right:6px"></i>moyenne mensuelle du prévu : ${jj(p.planned / 12)}</p></div></section>
  </div>

  <div class="grid g-1-1">
    <section class="card"><header><h2>Équipe</h2><span class="hint">réalisé / prévu</span></header>
      <div class="body flush"><div class="mini">${team.map((t) => `
        <a class="mini-row" href="#/equipe/${t.person.id}">
          <span class="person-cell">${avatar(t.person, 26)}<span class="nm">${esc(t.person.name)}</span>${t.planned ? '' : '<span class="tag">hors plan</span>'}</span>
          <span class="n">${j(t.realised)}<span class="muted"> / ${j(t.planned)}</span></span>
          ${progress(t.realised, t.planned, M.elapsed, { compact: true, label: false })}
        </a>`).join('') || '<p class="note" style="padding:4px 18px 14px">Personne n\'est encore affecté.</p>'}</div></div></section>
    <section class="card"><header><h2>Dernières saisies</h2></header>
      <div class="body flush">${feed(M, p.recent.slice(0, Math.max(6, Math.min(12, team.length + 1))), 'person')}</div></section>
  </div>

  <section class="card"><header><h2>Actions</h2><span class="hint">${actions.length} action${actions.length > 1 ? 's' : ''}</span></header>
    <div class="body flush"><table class="t"><thead><tr><th>Action</th><th class="n">Prévu</th><th class="n">Réalisé</th><th class="hide-m">Avancement</th></tr></thead><tbody>
    ${(showAll ? actions : actions.slice(0, 10)).map((a) => `<tr><td>${esc(a.name)}${a.unplanned ? '<span class="tag">non prévue</span>' : ''}</td><td class="n">${a.planned ? j(a.planned) : '—'}</td><td class="n">${j(a.realised)}</td><td class="w hide-m">${progress(a.realised, a.planned, M.elapsed, { compact: true })}</td></tr>`).join('')}
    </tbody></table>${actions.length > 10 ? `<p style="padding:6px 18px 10px;margin:0"><button class="btn ghost sm" data-all-actions>${showAll ? 'Réduire' : `Voir les ${actions.length} actions`}</button></p>` : ''}
    <p class="note" style="padding:0 18px 12px">Le réalisé par action vient du 2ᵉ axe Eurécia, quand il reprend le code N2 ou l'intitulé de l'action du plan.</p></div></section>`;

  return {
    title: p.name, crumbs: [{ label: 'Projets', href: '#/projets' }, { label: p.name }], html,
    mount(root) {
      const el = root.querySelector('#burn');
      const draw = () => burnup(el, { year: M.year, series: p.burn, planned: p.planned, refDate: M.refDate, height: 240 });
      draw(); app.onResize(draw);
      root.querySelector('[data-all-actions]')?.addEventListener('click', () => { app.ui.allActions = showAll ? null : p.id; app.render(); });
      root.querySelector('[data-cat]')?.addEventListener('click', () => { app.ui.projects.cat = p.categorie; });
    },
  };
}

function feed(M, lines, show) {
  if (!lines.length) return '<p class="note" style="padding:4px 18px 14px">Aucune saisie pour l\'instant.</p>';
  return `<div class="feed">${lines.map((l) => {
    const who = show === 'person'
      ? esc(M.people.find((x) => x.key === personKey(l.p))?.name || l.p)
      : esc(l.pid ? M.projectById.get(l.pid)?.name || l.a[0] : l.a[0] || '—');
    const what = [show === 'person' ? l.a[1] : l.a[1], l.t].filter(Boolean).join(' · ');
    return `<div class="it"><span class="d">${dateFr(l.d, { day: 'numeric', month: 'short' })}</span><span class="w"><b>${who}</b>${what ? `<small>${esc(what)}</small>` : ''}</span><span class="v">${j(l.j)} j</span></div>`;
  }).join('')}</div>`;
}

// ================================================================= équipe

const T_COLS = 'minmax(0,1fr) 64px 168px 64px 190px 64px 124px';

function satBar(planned, capacity) {
  if (!capacity) return `<span class="n">${j(planned)} j</span>`;
  const r = planned / capacity;
  return `<div class="prog compact" title="${j(planned)} j prévus pour ${j(capacity)} j de capacité">
    <div class="prog-track"><div class="prog-fill ${r > 1.02 ? 't-red' : ''}" style="width:${Math.min(r, 1) * 100}%;${r <= 1.02 ? 'background:var(--ink-3)' : ''}"></div>${r > 1.02 ? `<div class="prog-over" style="width:${Math.min((r - 1) * 100, 40)}%"></div>` : ''}</div>
    <span class="prog-val" style="width:72px">${j(planned)} · ${pct(r)}</span></div>`;
}

export function teamView(M, app) {
  const all = realPeople(M);
  const inPlan = all.filter((p) => p.inPlan).sort((a, b) => b.saturation - a.saturation);
  const outPlan = all.filter((p) => !p.inPlan).sort((a, b) => b.realised - a.realised);
  const holders = M.people.filter((p) => p.placeholder && p.planned);
  const cap = inPlan.reduce((s, p) => s + p.capacity, 0);
  const planned = inPlan.reduce((s, p) => s + p.planned, 0);
  const over = inPlan.filter((p) => p.saturation > 1.02);
  const realisedPlan = inPlan.reduce((s, p) => s + p.realisedPlan, 0);
  const expected = inPlan.reduce((s, p) => s + p.expected, 0);
  const horsPlan = all.reduce((s, p) => s + p.horsPlan, 0);

  const row = (p) => `<a class="row ${p.placeholder ? 'dim' : ''}" href="#/equipe/${p.id}">
    <span class="person-cell c-nm">${avatar(p, 28)}<span class="name"><b>${esc(p.name)}</b><small>${p.projectList.filter((x) => x.planned).length} projet${p.projectList.filter((x) => x.planned).length > 1 ? 's' : ''} au plan</small></span></span>
    <span class="n hide-m">${p.capacity ? j(p.capacity) : '—'}</span>
    <span class="hide-m">${satBar(p.planned, p.capacity)}</span>
    <span class="n c-re">${j(p.realisedPlan)}</span>
    ${progress(p.realisedPlan, p.planned, M.elapsed, { compact: true })}
    <span class="n hide-m">${p.horsPlan >= 0.5 ? j(p.horsPlan) : '—'}</span>
    <span class="c-st">${p.planned ? pill(p.status, true) : p.realised ? pill('horsplan') : ''}</span>
  </a>`;

  const html = `
  <div class="page-head"><div><h1>Équipe</h1><p class="sub">Charge prévue au regard de la capacité de chacun, et avancement sur ses projets au ${dateRef(M)}.</p></div></div>
  <div class="kpis">
    ${kpi({ label: 'Capacité de l\'équipe', value: j(cap), unit: 'j', sub: `${inPlan.length} personnes au plan de charge` })}
    ${kpi({ label: 'Prévu', value: j(planned), unit: 'j', sub: `${pct(cap ? planned / cap : 0)} de la capacité`, extra: `<div class="meter"><i style="width:${Math.min(100, cap ? (planned / cap) * 100 : 0)}%"></i></div>` })}
    ${kpi({ label: 'Au-delà de leur capacité', value: over.length, unit: over.length > 1 ? 'personnes' : 'personne', tone: over.length ? 'red' : '', sub: over.length ? over.slice(0, 3).map((p) => p.name.split(' ')[0]).join(', ') + (over.length > 3 ? '…' : '') : 'personne en surcharge' })}
    ${kpi({ label: 'Réalisé sur les projets prévus', value: j(realisedPlan), unit: 'j', sub: `attendu : ${jj(expected)} · hors plan : ${jj(horsPlan)}` })}
  </div>
  <div class="list" style="--cols:${T_COLS}">
    <div class="list-head"><span>Personne</span><span class="r hide-m">Capacité</span><span class="hide-m">Prévu / capacité</span><span class="r">Réalisé</span><span>Avancement</span><span class="r hide-m">Hors plan</span><span>Statut</span></div>
    ${inPlan.map(row).join('')}
    ${outPlan.length ? `<div class="group-head">Absents du plan de charge <span class="count">${outPlan.length}</span><span class="tot">présents dans Eurécia</span></div>${outPlan.map(row).join('')}` : ''}
    ${holders.length ? `<div class="group-head">Postes non nominatifs <span class="count">${holders.length}</span><span class="tot">${j(holders.reduce((s, p) => s + p.planned, 0))} j prévus</span></div>${holders.map(row).join('')}` : ''}
  </div>
  <p class="note">« Réalisé » compte les jours saisis sur les projets où la personne est prévue ; le reste apparaît en « Hors plan ».</p>`;
  return { title: 'Équipe', crumbs: [{ label: 'Équipe' }], html };
}

// ================================================================= fiche personne

export function personView(M, app, id) {
  const p = M.personById.get(id);
  if (!p) return notFound('Cette personne n\'apparaît ni dans le plan de charge ni dans Eurécia.', '#/equipe', 'Équipe');
  const isMe = app.me === p.id;
  const projs = p.projectList;
  const planned = projs.filter((x) => x.planned);
  const weeks = remainingWeeks(M);
  const reste = planned.reduce((s, x) => s + Math.max(0, x.planned - x.realised), 0);

  // empilement mensuel : 7 projets principaux, puis « autres », puis hors plan
  const ranked = [...p.byProjectMonth.entries()].filter(([k]) => k !== '__hors__')
    .map(([k, v]) => ({ k, v, t: v.reduce((a, b) => a + b, 0) })).sort((a, b) => b.t - a.t);
  const stacks = ranked.slice(0, SERIES - 1).map((r, i) => ({ name: M.projectById.get(r.k)?.name || r.k, cls: `c${i + 1}`, values: r.v }));
  const rest = ranked.slice(SERIES - 1);
  if (rest.length) stacks.push({ name: `${rest.length} autres projets`, cls: 'c7', values: MONTHS.map((_, m) => rest.reduce((s, r) => s + r.v[m], 0)) });
  if (p.byProjectMonth.has('__hors__')) stacks.push({ name: 'Hors plan / non rattaché', cls: 'c8', values: p.byProjectMonth.get('__hors__') });
  const capacity = M.wdByMonth.map((w, m) => (m === M.refMonth ? M.wdElapsedByMonth[m] : w));

  const html = `
  <div class="page-head" style="align-items:flex-start">
    <div>
      <div class="eyebrow"><a href="#/equipe">Équipe</a></div>
      <div class="hero">${avatar(p, 44)}<div><h1>${esc(p.name)}</h1>
        <p class="sub" style="margin:2px 0 0">${planned.length} projet${planned.length > 1 ? 's' : ''} au plan · capacité ${p.capacity ? jj(p.capacity) : '—'}</p></div>
        ${p.planned ? pill(p.status, true) : ''}</div>
    </div>
    ${p.placeholder ? '' : `<button class="btn ${isMe ? '' : 'ghost'}" data-me>${isMe ? icon('check', 16) + ' Ma page' : "C'est moi"}</button>`}
  </div>

  <div class="kpis" style="--n:5">
    ${kpi({ label: 'Prévu', value: j(p.planned), unit: 'j', tone: p.saturation > 1.02 ? 'red' : '', sub: p.capacity ? `${pct(p.saturation)} de sa capacité (${j(p.capacity)} j)` : '' })}
    ${kpi({ label: 'Réalisé sur ses projets', value: j(p.realisedPlan), unit: 'j', sub: `${pct(p.planned ? p.realisedPlan / p.planned : 0)} du prévu`, extra: `<div class="meter"><i style="width:${Math.min(100, p.planned ? (p.realisedPlan / p.planned) * 100 : 0)}%"></i></div>` })}
    ${kpi({ label: 'Écart au rythme', value: signed(p.gap), unit: 'j', tone: p.gap < -p.planned * 0.05 ? 'amber' : '', sub: `attendu au ${dateRef(M)} : ${jj(p.expected)}` })}
    ${kpi({ label: 'Hors plan', value: j(p.horsPlan), unit: 'j', sub: 'fonctionnement non prévu, appuis, libellés non rattachés' })}
    ${kpi({ label: 'Reste sur ses projets', value: j(reste), unit: 'j', sub: reste && weeks ? `≈ ${j(reste / weeks)} j par semaine d'ici le 31/12` : '' })}
  </div>

  <section class="card" style="margin-bottom:16px"><header><h2>Activité mensuelle</h2>
    <div class="legend">${stacks.map((s) => `<span><i class="sw ${s.cls}"></i>${esc(s.name.length > 34 ? s.name.slice(0, 33) + '…' : s.name)}</span>`).join('')}<span><i class="sw plan"></i>jours ouvrés</span></div></header>
    <div class="body">${stackedMonthBars(stacks, { refMonth: M.refMonth, capacity, height: 160 })}</div></section>

  <div class="grid g-3-2">
    <section class="card"><header><h2>Ses projets</h2><span class="hint">réalisé / prévu, repère = attendu à date</span></header>
      <div class="body flush"><table class="t"><thead><tr><th>Projet</th><th class="n">Réalisé</th><th class="hide-m">Avancement</th><th class="n hide-m">Écart</th></tr></thead><tbody>
      ${projs.map((x) => {
        const st = M.statusOf(x.planned, x.realised);
        const gap = x.realised - x.planned * M.elapsed;
        return `<tr class="link" data-href="#/projets/${x.id}">
          <td>${esc(x.project?.name || x.id)}${x.planned ? '' : '<span class="tag">hors plan</span>'}<span class="sub">${x.planned ? `Ma part : ${(STATUS[st]?.label || '').toLowerCase()}` : 'Non prévu pour cette personne'}${x.project ? ` · projet ${STATUS[x.project.status].label.toLowerCase()}` : ''}</span></td>
          <td class="n">${j(x.realised)}<span class="muted"> / ${j(x.planned)}</span></td>
          <td class="hide-m" style="width:28%">${progress(x.realised, x.planned, M.elapsed, { compact: true })}</td>
          <td class="n hide-m">${x.planned ? delta(gap, st, x.planned) : ''}</td></tr>`;
      }).join('') || '<tr><td class="muted">Aucun projet.</td></tr>'}
      </tbody></table></div></section>
    <section class="card"><header><h2>Dernières saisies</h2></header><div class="body flush">${feed(M, p.recent.slice(0, 12), 'project')}</div></section>
  </div>`;

  return {
    title: p.name, crumbs: [{ label: 'Équipe', href: '#/equipe' }, { label: p.name }], html,
    mount(root) { root.querySelector('[data-me]')?.addEventListener('click', () => app.setMe(isMe ? null : p.id)); },
  };
}

// ================================================================= données

export function dataView(M, app) {
  const S = app.state;
  const files = [...S.eurecia].sort((a, b) => (a.from < b.from ? -1 : 1));
  const maps = Object.entries(S.mappings || {});
  const projOptions = [...M.projects].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const sumDays = (f) => f.lines.reduce((s, l) => s + l.j, 0);

  const html = `
  <div class="page-head"><div><h1>Données</h1><p class="sub">Les fichiers sont lus dans le navigateur et gardés sur cet ordinateur uniquement.</p></div></div>
  ${dropZone(true)}
  <div id="demo-slot"></div>

  <div class="grid g-1-1" style="margin-top:16px">
    <section class="card"><header><h2>Plan de charge</h2>${S.plan ? `<span class="hint">année ${S.plan.annee}</span>` : ''}</header>
      <div class="body flush"><div class="files">${S.plan ? `
        <div class="file plan"><span class="fi">${icon('file', 16)}</span>
          <span style="min-width:0"><b>${esc(S.plan.fileName)}</b><small>importé le ${dateFr(S.plan.importedAt.slice(0, 10))} · feuille « ${esc(S.plan.sheet)} »</small></span>
          <span class="meta">${S.plan.items.length} lignes<br>${M.projects.length} projets</span>
          <button class="btn ghost sm" data-remove-plan title="Retirer le plan">${icon('trash', 15)}</button></div>` : '<p class="note" style="padding:4px 18px 14px">Aucun plan de charge chargé.</p>'}
      </div></div></section>

    <section class="card"><header><h2>Extractions Eurécia</h2><span class="hint">${files.length} fichier${files.length > 1 ? 's' : ''}${M.duplicates ? ` · ${M.duplicates} doublons ignorés` : ''}</span></header>
      <div class="body flush"><div class="files">${files.map((f) => `
        <div class="file"><span class="fi">${icon('file', 16)}</span>
          <span style="min-width:0"><b>${esc(f.fileName)}</b><small>${f.type} · du ${dateFr(f.from)} au ${dateFr(f.to)}</small></span>
          <span class="meta">${f.lines.length} lignes<br>${jj(sumDays(f))}</span>
          <button class="btn ghost sm" data-remove-file="${esc(f.id)}" title="Retirer ce fichier">${icon('trash', 15)}</button></div>`).join('') || '<p class="note" style="padding:4px 18px 14px">Aucune extraction chargée.</p>'}
      </div>${M.outOfYear ? `<p class="note" style="padding:0 18px 12px">${M.outOfYear} lignes hors de l'année ${M.year} ne sont pas comptées.</p>` : ''}</div></section>
  </div>

  ${S.plan ? `<div class="demo-card" style="margin:0 0 16px"><span class="di">${icon('sparkle', 18)}</span>
    <span><b>Exemple d'extraction Eurécia (fictive)</b><small>Un fichier au format Eurécia inventé à partir du plan de charge chargé : mêmes personnes et mêmes projets, jours tirés au hasard jusqu'au ${dateFr(exampleEnd(S.plan.annee))}. Pour montrer le suivi mensuel avant les vraies extractions.</small></span>
    <span class="demo-actions"><button class="btn" data-example="download">${icon('data', 15)} Télécharger</button><button class="btn primary" data-example="import">Importer ici</button></span></div>` : ''}

  <section class="card" style="margin-bottom:16px"><header><h2>Libellés Eurécia à rattacher</h2><span class="hint">${M.unmatched.length ? `${M.unmatched.length} libellé${M.unmatched.length > 1 ? 's' : ''} · ${jj(M.unmatched.reduce((s, u) => s + u.days, 0))}` : 'tout est rattaché'}</span></header>
    <div class="body flush">
      <p class="explain" style="padding:0 18px 10px;margin:0">Les temps sont rattachés automatiquement quand le libellé de l'axe Eurécia reprend le code Eurécia N1 ou le nom du projet du plan. Pour les autres, choisissez le projet une fois : ProView s'en souviendra.</p>
      ${M.unmatched.map((u) => {
        const sug = suggestProjects(u.label, M, 4).filter((x) => x.s > 0);
        return `<div class="map-row">
          <span style="min-width:0"><b title="${esc(u.label)}">${esc(u.label)}</b><small>${[...u.samples].slice(0, 2).map(esc).join(' · ') || '&nbsp;'}</small></span>
          <span class="n" style="text-align:right"><b>${jj(u.days)}</b><small>${u.people.size} pers.</small></span>
          <select class="select" data-map="${esc(u.key)}">
            <option value="">Rattacher à…</option>
            ${sug.length ? `<optgroup label="Suggestions">${sug.map((x) => `<option value="${x.p.id}">${esc(x.p.name)}</option>`).join('')}</optgroup>` : ''}
            <optgroup label="Autre choix"><option value="${IGNORE}">Hors plan (ne rattacher à aucun projet)</option></optgroup>
            <optgroup label="Tous les projets">${projOptions.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>
          </select></div>`;
      }).join('')}
    </div></section>

  ${maps.length ? `<section class="card" style="margin-bottom:16px"><header><h2>Rattachements enregistrés</h2><span class="hint">${maps.length}</span></header>
    <div class="body flush">${maps.map(([k, v]) => `<div class="map-row done">
      <span style="min-width:0"><b>${esc(app.labelOf(k))}</b></span><span class="muted" style="text-align:center">→</span>
      <span style="display:flex;gap:8px;align-items:center;min-width:0"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${v === IGNORE ? '<span class="muted">Hors plan</span>' : esc(M.projectById.get(v)?.name || v)}</span>
      <button class="btn ghost sm" data-unmap="${esc(k)}" title="Annuler ce rattachement">${icon('x', 14)}</button></span></div>`).join('')}</div></section>` : ''}

  <section class="card"><header><h2>Réglages</h2></header>
    <div class="body" style="display:flex;flex-direction:column;gap:12px;align-items:flex-start">
      <label class="check"><input type="checkbox" data-setting="includePipeline" ${S.settings.includePipeline ? 'checked' : ''}> Compter les lignes « En projet » du plan de charge dans le prévu</label>
      <button class="btn danger" data-reset>${icon('trash', 15)} Effacer toutes les données de ce navigateur</button>
    </div></section>`;

  return {
    title: 'Données', crumbs: [{ label: 'Données' }], html,
    mount(root) {
      bindDrop(root, app);
      app.offerDemo(root.querySelector('#demo-slot'));
      root.querySelectorAll('[data-example]').forEach((b) => b.addEventListener('click', () => app.example(b.dataset.example)));
      root.querySelector('[data-remove-plan]')?.addEventListener('click', () => app.removePlan());
      root.querySelectorAll('[data-remove-file]').forEach((b) => b.addEventListener('click', () => app.removeFile(b.dataset.removeFile)));
      root.querySelectorAll('[data-map]').forEach((s) => s.addEventListener('change', () => s.value && app.setMapping(s.dataset.map, s.value)));
      root.querySelectorAll('[data-unmap]').forEach((b) => b.addEventListener('click', () => app.setMapping(b.dataset.unmap, null)));
      root.querySelector('[data-setting]')?.addEventListener('change', (e) => app.setSetting(e.target.dataset.setting, e.target.checked));
      root.querySelector('[data-reset]')?.addEventListener('click', () => app.resetAll());
    },
  };
}

function notFound(text, href, label) {
  return { title: 'Introuvable', crumbs: [{ label, href }, { label: 'Introuvable' }], html: empty('Introuvable', text, `<a class="btn" href="${href}">Retour à ${label.toLowerCase()}</a>`) };
}
