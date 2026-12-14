// ProView : point d'entrée (état, navigation, import, palette de recherche).
import { readWorkbookFile, parsePlan, parseEurecia, norm } from './parse.js';
import { buildModel } from './model.js';
import { buildExample } from './exemple.js';
import * as store from './store.js';
import { esc, j, dateFr, icon, avatar, toast } from './ui.js';
import { welcome, overview, projectsView, projectView, teamView, personView, dataView } from './views.js';

const $ = (s, r = document) => r.querySelector(s);

const app = {
  state: store.emptyState(),
  model: null,
  me: localStorage.getItem('proview.me'),
  ui: { projects: { q: '', filter: 'all', cat: '', ref: '', group: 'categorie', sort: 'planned', dir: -1 }, allActions: null },
  resizers: [],

  rebuild() { this.model = buildModel(this.state); },
  async persist() { try { await store.save(this.state); } catch (e) { console.error(e); toast("Impossible d'enregistrer dans ce navigateur.", 'err'); } },

  render() { render(); },
  onResize(fn) { this.resizers.push(fn); },
  setMe(id) {
    this.me = id;
    if (id) localStorage.setItem('proview.me', id); else localStorage.removeItem('proview.me');
    render();
  },
  labelOf(k) { return this.state.mappingLabels?.[k] || k; },

  async importFiles(files) {
    if (!files.length) return;
    const done = [];
    busy(`Lecture de ${files.length > 1 ? `${files.length} fichiers` : files[0].name}…`);
    try {
      for (const f of files) {
        await new Promise((r) => setTimeout(r, 30)); // laisse l'indicateur s'afficher
        try {
          const { wb, kind } = await readWorkbookFile(f);
          if (kind === 'plan') {
            const plan = parsePlan(wb, f.name);
            this.state.plan = plan;
            done.push(`plan de charge ${plan.annee} (${plan.items.length} lignes)`);
          } else {
            const ex = parseEurecia(wb, f.name);
            if (this.state.eurecia.some((x) => x.id === ex.id)) { done.push(`${f.name} déjà importé`); continue; }
            this.state.eurecia = this.state.eurecia.filter((x) => x.fileName !== ex.fileName); // nouvelle version du même fichier
            this.state.eurecia.push(ex);
            done.push(`extraction ${ex.type} (${ex.lines.length} lignes)`);
          }
        } catch (e) {
          console.error(e);
          toast(`<b>${esc(f.name)}</b> : ${esc(e.message || e)}`, 'err');
        }
      }
      this.rebuild();
      await this.persist();
    } finally { busy(false); }
    if (done.length) toast(`Importé : ${done.join(' · ')}`);
    if (!location.hash || location.hash === '#/' || location.hash === '#/donnees') render(); else location.hash = '#/';
  },

  async removePlan() {
    if (!confirm('Retirer le plan de charge ? Les extractions Eurécia sont conservées.')) return;
    this.state.plan = null; this.rebuild(); await this.persist(); render();
  },
  async removeFile(id) {
    this.state.eurecia = this.state.eurecia.filter((f) => f.id !== id);
    this.rebuild(); await this.persist(); render();
  },
  async setMapping(key, projectId) {
    this.state.mappings = { ...(this.state.mappings || {}) };
    this.state.mappingLabels = { ...(this.state.mappingLabels || {}) };
    if (projectId) {
      this.state.mappings[key] = projectId;
      const u = this.model.unmatched.find((x) => x.key === key);
      if (u) this.state.mappingLabels[key] = u.label;
    } else { delete this.state.mappings[key]; delete this.state.mappingLabels[key]; }
    const y = window.scrollY;
    this.rebuild(); await this.persist(); render(); window.scrollTo(0, y);
  },
  async setSetting(k, v) { this.state.settings = { ...this.state.settings, [k]: v }; this.rebuild(); await this.persist(); render(); },
  async resetAll() {
    if (!confirm('Effacer le plan de charge, les extractions et les rattachements enregistrés dans ce navigateur ?')) return;
    await store.clear(); this.state = store.emptyState(); this.rebuild(); location.hash = '#/'; render();
  },

  // extraction Eurécia fictive tirée du plan chargé : à télécharger ou à importer directement
  async example(mode) {
    if (!this.state.plan) return;
    try {
      const ex = buildExample(this.state.plan);
      if (mode === 'download') { window.XLSX.writeFile(ex.wb, ex.fileName); toast(`Téléchargé : <b>${esc(ex.fileName)}</b> (${ex.lines} lignes)`); return; }
      const buf = window.XLSX.write(ex.wb, { type: 'array', bookType: 'xlsx' });
      await this.importFiles([new File([buf], ex.fileName)]);
    } catch (e) { console.error(e); toast(esc(e.message || e), 'err'); }
  },

  // données de démonstration : présentes seulement en local (dossier non publié)
  demo: undefined,
  async offerDemo(slot) {
    if (!slot) return;
    if (this.demo === undefined && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) this.demo = null; // démo jamais publiée
    if (this.demo === undefined) {
      try { const r = await fetch('donnees-demo/demo.json', { cache: 'no-store' }); this.demo = r.ok ? await r.json() : null; } catch { this.demo = null; }
    }
    if (!this.demo) return;
    slot.innerHTML = `<div class="demo-card"><span class="di">${icon('sparkle', 18)}</span>
      <span><b>${esc(this.demo.titre)}</b><small>${esc(this.demo.description)}</small></span>
      <button class="btn primary" data-demo>Charger la démo</button></div>`;
    slot.querySelector('[data-demo]').addEventListener('click', async () => {
      busy('Chargement de la démo…');
      try {
        const files = [];
        for (const name of this.demo.fichiers) {
          const r = await fetch('donnees-demo/' + encodeURIComponent(name));
          if (!r.ok) throw new Error(`${name} introuvable`);
          files.push(new File([await r.arrayBuffer()], name));
        }
        busy(false);
        await this.importFiles(files);
      } catch (e) { busy(false); toast(esc(e.message), 'err'); }
    });
  },
};

// ------------------------------------------------------------ rendu

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  return { parts, query };
}

function render() {
  app.resizers = [];
  const M = app.model;
  const { parts, query } = route();
  const hasData = !!(app.state.plan || app.state.eurecia.length);
  let v;
  if (!hasData && parts[0] !== 'donnees') v = welcome(app);
  else if (parts[0] === 'projets' && parts[1]) v = projectView(M, app, parts[1]);
  else if (parts[0] === 'projets') v = projectsView(M, app, query);
  else if (parts[0] === 'equipe' && parts[1]) v = personView(M, app, parts[1]);
  else if (parts[0] === 'equipe') v = teamView(M, app);
  else if (parts[0] === 'donnees') v = dataView(M, app);
  else v = overview(M, app);

  const view = $('#view');
  view.innerHTML = v.html;
  document.title = `${v.title} · ProView`;
  $('#crumbs').innerHTML = (v.crumbs || []).map((c, i, a) =>
    (c.href && i < a.length - 1 ? `<a href="${c.href}">${esc(c.label)}</a>` : `<span class="cur">${esc(c.label)}</span>`) + (i < a.length - 1 ? '<span class="sep">/</span>' : '')).join('');
  renderSide(parts[0] || '', parts[1]);
  v.mount?.(view);
}

function renderSide(section, sub) {
  const M = app.model;
  const hasData = !!(app.state.plan || app.state.eurecia.length);
  const nav = [
    ['', "Vue d'ensemble", 'overview', ''],
    ['projets', 'Projets', 'projects', hasData ? M.projects.length : ''],
    ['equipe', 'Équipe', 'team', hasData ? M.people.filter((p) => !p.placeholder && (p.planned || p.realised)).length : ''],
    ['donnees', 'Données', 'data', M?.unmatched.length ? `<span class="badge" title="Libellés Eurécia à rattacher">${M.unmatched.length}</span>` : ''],
  ];
  $('#nav').innerHTML = nav.map(([k, label, ic, count]) => `<a href="#/${k}" class="${section === k && !(k === 'equipe' && sub && sub === app.me) ? 'on' : ''}">${icon(ic, 17)}<span>${label}</span>${typeof count === 'number' ? `<span class="count">${count}</span>` : count}</a>`).join('');

  const me = app.me && M?.personById.get(app.me);
  const people = (M?.people || []).filter((p) => !p.placeholder && p.inPlan).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  $('#me').innerHTML = !hasData ? '' : me
    ? `<div class="side-title">Ma page</div><a class="me-link ${section === 'equipe' && sub === me.id ? 'on' : ''}" href="#/equipe/${me.id}">${avatar(me, 22)}<span>${esc(me.name)}</span></a>`
    : `<div class="side-title">Ma page</div><div class="side-me"><select data-pick-me><option value="">Qui êtes-vous ?</option>${people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>`;
  $('[data-pick-me]')?.addEventListener('change', (e) => { if (e.target.value) { app.setMe(e.target.value); location.hash = `#/equipe/${e.target.value}`; } });

  const files = app.state.eurecia.length;
  $('#foot').innerHTML = hasData
    ? `Plan de charge <b>${app.state.plan ? app.state.plan.annee : '—'}</b><br>${files} extraction${files > 1 ? 's' : ''} Eurécia<br>${M.refDate ? `saisies jusqu'au <b>${dateFr(M.refDate)}</b>` : ''}`
    : 'Aucune donnée chargée';
  $('#date-chip').innerHTML = M?.refDate ? `<i></i>Eurécia au ${dateFr(M.refDate)}` : '';
  $('#date-chip').hidden = !M?.refDate;
}

let busyEl = null;
function busy(msg) {
  if (msg === false) { busyEl?.remove(); busyEl = null; return; }
  if (!busyEl) { busyEl = document.createElement('div'); busyEl.className = 'busy'; document.body.appendChild(busyEl); }
  busyEl.innerHTML = `<div><span class="spin"></span>${esc(msg)}</div>`;
}

// ------------------------------------------------------------ palette de recherche (Ctrl K)

const palette = {
  el: null, items: [], sel: 0,
  open() {
    if (this.el) return;
    this.el = document.createElement('div');
    this.el.className = 'palette-back';
    this.el.innerHTML = `<div class="palette" role="dialog" aria-label="Rechercher">
      <div class="palette-input">${icon('search', 18)}<input placeholder="Aller à un projet, une personne…" aria-label="Rechercher"><kbd>Échap</kbd></div>
      <div class="palette-list"></div></div>`;
    document.body.appendChild(this.el);
    const input = this.el.querySelector('input');
    input.addEventListener('input', () => this.fill(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); this.move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); this.go(this.items[this.sel]); }
      else if (e.key === 'Escape') this.close();
    });
    this.el.addEventListener('mousedown', (e) => { if (e.target === this.el) this.close(); });
    this.el.querySelector('.palette-list').addEventListener('click', (e) => {
      const it = e.target.closest('[data-i]'); if (it) this.go(this.items[+it.dataset.i]);
    });
    this.fill('');
    input.focus();
  },
  close() { this.el?.remove(); this.el = null; },
  go(it) { if (!it) return; this.close(); location.hash = it.href; },
  move(d) { if (!this.items.length) return; this.sel = (this.sel + d + this.items.length) % this.items.length; this.paint(); },
  fill(q) {
    const M = app.model; const n = norm(q).split(' ').filter(Boolean);
    const match = (s) => n.every((t) => norm(s).includes(t));
    const views = [["Vue d'ensemble", '#/', 'overview'], ['Projets', '#/projets', 'projects'], ['Projets à surveiller', '#/projets?f=watch', 'projects'], ['Équipe', '#/equipe', 'team'], ['Données et imports', '#/donnees', 'data']]
      .filter(([l]) => match(l)).map(([l, href, ic]) => ({ sec: 'Vues', label: l, href, ic }));
    const projects = (M?.projects || []).filter((p) => match(`${p.name} ${[...p.codes].join(' ')}`)).slice(0, 8)
      .map((p) => ({ sec: 'Projets', label: p.name, href: `#/projets/${p.id}`, ic: 'projects', small: `${j(p.realised)} / ${j(p.planned)} j` }));
    const people = (M?.people || []).filter((p) => !p.placeholder && (p.planned || p.realised) && match(p.name)).slice(0, 6)
      .map((p) => ({ sec: 'Équipe', label: p.name, href: `#/equipe/${p.id}`, person: p, small: `${p.projectList.filter((x) => x.planned).length} projets` }));
    this.items = n.length ? [...projects, ...people, ...views] : [...views, ...people.slice(0, 4), ...projects.slice(0, 4)];
    this.sel = 0; this.paint();
  },
  paint() {
    const list = this.el.querySelector('.palette-list');
    if (!this.items.length) { list.innerHTML = '<div class="palette-empty">Aucun résultat</div>'; return; }
    let sec = ''; let html = '';
    this.items.forEach((it, i) => {
      if (it.sec !== sec) { sec = it.sec; html += `<div class="palette-sec">${sec}</div>`; }
      html += `<div class="palette-item ${i === this.sel ? 'sel' : ''}" data-i="${i}">${it.person ? avatar(it.person, 24) : `<span class="pi">${icon(it.ic, 15)}</span>`}<span class="t">${esc(it.label)}</span>${it.small ? `<small>${esc(it.small)}</small>` : ''}</div>`;
    });
    list.innerHTML = html;
    list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
  },
};

// ------------------------------------------------------------ événements globaux

function bindGlobal() {
  window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => app.resizers.forEach((f) => f()), 120); });
  window.addEventListener('scroll', () => $('.top').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  $('#search-btn').addEventListener('click', () => palette.open());
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette.el ? palette.close() : palette.open(); return; }
    if (e.key === '/' && !palette.el && !/input|select|textarea/i.test(document.activeElement?.tagName || '')) { e.preventDefault(); palette.open(); }
  });
  // lignes de tableau cliquables
  $('#view').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-href]');
    if (tr && !e.target.closest('a,button,select,input')) location.hash = tr.dataset.href;
  });
  // glisser-déposer n'importe où
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { depth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('dragging'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault(); depth = 0; document.body.classList.remove('dragging');
    const files = [...(e.dataTransfer?.files || [])].filter((f) => /\.xls[xm]?$/i.test(f.name));
    if (files.length) app.importFiles(files); else if (e.dataTransfer?.files?.length) toast('Seuls les fichiers Excel (.xlsx) sont acceptés.', 'err');
  });
}

// ------------------------------------------------------------ thème clair / sombre

function bindTheme() {
  const btn = $('#theme-switch');
  const sys = matchMedia('(prefers-color-scheme: dark)');
  const apply = (t) => {
    document.documentElement.dataset.theme = t;
    $('meta[name="theme-color"]').content = t === 'dark' ? '#0e0f11' : '#f6f6f4';
    btn.setAttribute('aria-checked', String(t === 'dark'));
    btn.title = t === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre';
  };
  apply(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  btn.addEventListener('click', () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('proview.theme', t); } catch { /* navigation privée */ }
    apply(t);
  });
  // tant que rien n'est choisi, on suit le système
  sys.addEventListener('change', (e) => { let saved = null; try { saved = localStorage.getItem('proview.theme'); } catch { /* */ } if (!saved) apply(e.matches ? 'dark' : 'light'); });
}

async function start() {
  if (!window.XLSX) { $('#view').innerHTML = '<p class="note">La bibliothèque de lecture Excel n\'a pas pu être chargée (connexion ?).</p>'; }
  const saved = await store.load();
  if (saved) app.state = { ...store.emptyState(), ...saved, settings: { ...store.emptyState().settings, ...(saved.settings || {}) } };
  app.rebuild();
  bindGlobal();
  bindTheme();
  render();
}

start();
window.proview = app; // pratique pour déboguer dans la console
