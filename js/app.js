/**
 * Suivi projet CEN Corse — Eurécia (réalisé) + Supabase (prévisions)
 */
(function () {
    'use strict';

    // ========== STATE ==========
    let supabaseClient = null;
    let dbEnabled = false;
    let forecastsLoaded = false;

    let fullRawData = [];
    let missions = [];
    let collaborators = [];
    let objectives = {};
    let detectedYears = [];

    let manualTotalObjective = null;
    let manualMissionObjectives = {};
    let manualCollaboratorObjectives = {};
    let carryOverDays = 0;

    let projectStartDate = null;
    let projectEndDate = null;
    let missionLabelPrefix = '';
    let charts = {};

    let currentProject = null;
    let forecastYear = new Date().getFullYear();
    let isTotalYearView = false;
    const YEAR_VIEW_TOTAL = 'total';
    let viewScope = 'year';
    let projectForecasts = [];
    let pendingFileName = '';
    let activeSlug = null;
    let renameTargetSlug = null;

    const INDEX_KEY = 'cen_projects_index';
    /** Salariés : réalisé / prévu détaillé uniquement pour l'année calendaire en cours */
    const COLLAB_DISPLAY_YEAR = new Date().getFullYear();

    // ========== DOM ==========
    const $ = (id) => document.getElementById(id);
    const homeScreen = $('home-screen');
    const fileInputNew = $('file-input-new');
    const fileInputReplace = $('file-input-replace');
    const dashboard = $('dashboard');
    const manualTotalObjectiveInput = $('manual-total-objective');
    const dbBanner = $('db-banner');
    const saveStatusEl = $('save-status');

    // ========== INIT ==========
    initSupabase();
    bindEvents();
    void showHome();

    function bindEvents() {
        $('btn-new-project').addEventListener('click', () => fileInputNew.click());
        fileInputNew.addEventListener('change', (e) => {
            if (e.target.files[0]) processFile(e.target.files[0], { mode: 'new' });
            e.target.value = '';
        });

        $('btn-replace-excel').addEventListener('click', () => fileInputReplace.click());
        fileInputReplace.addEventListener('change', (e) => {
            if (e.target.files[0]) processFile(e.target.files[0], { mode: 'replace' });
            e.target.value = '';
        });

        $('btn-home').addEventListener('click', () => { void showHome(); });

        $('project-start').addEventListener('change', updateAll);
        $('project-end').addEventListener('change', updateAll);

        $('forecast-scope').addEventListener('change', (e) => { viewScope = e.target.value; });

        document.addEventListener('click', (e) => {
            const btn = e.target.closest?.('.year-tab');
            if (!btn?.dataset?.year || !dashboard.classList.contains('active')) return;
            if (btn.dataset.year === YEAR_VIEW_TOTAL) {
                if (isTotalYearView) return;
                isTotalYearView = true;
                onYearViewChange();
                return;
            }
            const y = parseInt(btn.dataset.year, 10);
            if (!Number.isFinite(y)) return;
            if (!isTotalYearView && y === forecastYear) return;
            isTotalYearView = false;
            forecastYear = y;
            $('forecast-year').value = y;
            onYearViewChange();
        });

        $('btn-load-forecast').addEventListener('click', () => loadForecasts());
        $('btn-save-forecast').addEventListener('click', () => saveForecasts());

        $('btn-rename-project')?.addEventListener('click', () => {
            if (activeSlug) openRenameModal(activeSlug);
        });
        $('rename-cancel')?.addEventListener('click', closeRenameModal);
        $('rename-confirm')?.addEventListener('click', () => confirmRename());
        $('rename-modal')?.addEventListener('click', (e) => {
            if (e.target.id === 'rename-modal') closeRenameModal();
        });
        $('rename-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); confirmRename(); }
            if (e.key === 'Escape') closeRenameModal();
        });

        $('btn-add-year')?.addEventListener('click', () => {
            const input = $('year-add-input');
            const val = input?.value?.trim() || suggestNextPlanningYear();
            addPlanningYearToActiveProject(val);
            if (input) input.value = '';
        });
        $('year-add-input')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                $('btn-add-year')?.click();
            }
        });

        $('btn-add-mission')?.addEventListener('click', () => addCustomMission());
        const addMissionEnter = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); addCustomMission(); }
        };
        $('new-mission-name')?.addEventListener('keydown', addMissionEnter);
        $('new-mission-days')?.addEventListener('keydown', addMissionEnter);
    }

    // ========== SUPABASE ==========
    function parseSupabaseRefFromKey(key) {
        if (!key || key.split('.').length < 2) return null;
        try {
            const payload = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
            return payload.ref || null;
        } catch { return null; }
    }

    function resolveSupabaseUrl(url, key) {
        const clean = (url || '').trim().replace(/\/$/, '');
        if (/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(clean)) return clean;
        const ref = parseSupabaseRefFromKey(key);
        return ref ? `https://${ref}.supabase.co` : null;
    }

    function isNetworkError(err) {
        const msg = (err?.message || String(err)).toLowerCase();
        return msg.includes('failed to fetch') || msg.includes('network') || err?.name === 'TypeError';
    }

    function formatDbError(err) {
        if (isNetworkError(err)) return 'Connexion impossible';
        return err?.message || 'Erreur Supabase';
    }

    function initSupabase() {
        const key = window.SUPABASE_ANON_KEY;
        const url = resolveSupabaseUrl(window.SUPABASE_URL, key);
        if (url && key && typeof supabase !== 'undefined') {
            supabaseClient = supabase.createClient(url, key);
            dbEnabled = true;
            window.SUPABASE_URL = url;
            dbBanner.textContent = 'Synchronisation cloud active';
            dbBanner.classList.add('visible', 'is-online');
        } else {
            dbEnabled = false;
            dbBanner.textContent = 'Mode local uniquement — config.js absent ou invalide';
            dbBanner.classList.remove('is-online');
            dbBanner.classList.add('visible');
        }
    }

    async function refreshProjectSelect() {
        const sel = $('forecast-project-select');
        if (!sel || !dbEnabled) return;
        try {
            const { data, error } = await supabaseClient.from('projects').select('id, name').order('name');
            if (error) throw error;
            const cur = sel.value;
            sel.innerHTML = '<option value="">— Projet enregistré —</option>' +
                (data || []).map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
            if (cur) sel.value = cur;
        } catch (e) { console.warn(e); }
    }

    async function ensureProject(name) {
        const trimmed = name.trim();
        if (!trimmed) throw new Error('Indiquez un nom de projet.');
        if (!dbEnabled) return { id: null, name: trimmed };

        const { data: existing, error: rErr } = await supabaseClient.from('projects').select('id, name').eq('name', trimmed).maybeSingle();
        if (rErr) throw rErr;
        if (existing) return existing;

        const { data: created, error } = await supabaseClient.from('projects').insert({ name: trimmed }).select('id, name').single();
        if (error) throw error;
        await refreshProjectSelect();
        return created;
    }

    async function fetchForecastsForProject(projectId) {
        const { data: forecasts, error: fErr } = await supabaseClient
            .from('project_forecasts')
            .select('id, year, total_days_global, carry_over_days')
            .eq('project_id', projectId)
            .order('year');
        if (fErr) throw fErr;
        if (!forecasts?.length) return [];

        const ids = forecasts.map((f) => f.id);
        const [{ data: missionsRows }, { data: collabRows }] = await Promise.all([
            supabaseClient.from('forecast_missions').select('forecast_id, mission_name, days_planned').in('forecast_id', ids),
            supabaseClient.from('forecast_collaborators').select('forecast_id, collaborator_name, days_planned').in('forecast_id', ids),
        ]);

        return forecasts.map((f) => ({
            ...f,
            missions: (missionsRows || []).filter((m) => m.forecast_id === f.id),
            collaborators: (collabRows || []).filter((c) => c.forecast_id === f.id),
        }));
    }

    async function resolveCurrentProjectForSave() {
        const selId = $('forecast-project-select').value;
        const newName = $('forecast-project-new').value.trim();
        if (selId) {
            const label = $('forecast-project-select').options[$('forecast-project-select').selectedIndex].text;
            return { id: selId, name: label };
        }
        if (newName) return ensureProject(newName);
        throw new Error('Sélectionnez un projet ou saisissez un nouveau nom.');
    }

    async function loadForecasts() {
        const btn = $('btn-load-forecast');
        btn.disabled = true;
            setSaveStatus('…', false);
        try {
            forecastYear = parseInt($('forecast-year').value, 10) || forecastYear;
            viewScope = $('forecast-scope').value;

            currentProject = await resolveProjectForForecastPersistence();
            $('project-name').textContent = currentProject.name;
            syncForecastToolbarToEntry(getActiveProjectEntry());

            if (currentProject.id && dbEnabled) {
                projectForecasts = filterProjectForecastsToScope(
                    await fetchForecastsForProject(currentProject.id),
                );
            } else {
                projectForecasts = filterProjectForecastsToScope(
                    loadAllLocalForecasts(currentProject.storageKey),
                );
            }

            applyForecastsToState();
            forecastsLoaded = hasForecastForYear(forecastYear);
            if (activeSlug) {
                upsertIndexMeta(activeSlug, {
                    projectId: currentProject.id || null,
                    forecastYear,
                });
            }
            updateAll();
            syncForecastToolbarToEntry(getActiveProjectEntry());
            setSaveStatus(forecastsLoaded ? 'OK' : '', !!forecastsLoaded);
        } catch (e) {
            alert(formatDbError(e));
            setSaveStatus('Échec du chargement', false);
        } finally {
            btn.disabled = false;
        }
    }

    async function saveForecasts() {
        if (isTotalYearView) {
            alert('Sélectionnez une année pour enregistrer les prévisions.');
            return;
        }
        const btn = $('btn-save-forecast');
        btn.disabled = true;
        setSaveStatus('…', false);
        try {
            forecastYear = parseInt($('forecast-year').value, 10) || forecastYear;
            viewScope = $('forecast-scope').value;
            filterManualObjectivesToProject();
            currentProject = await resolveProjectForForecastPersistence();
            $('project-name').textContent = currentProject.name;
            syncForecastToolbarToEntry(getActiveProjectEntry());

            syncManualFromInputs();

            if (dbEnabled && currentProject.id) {
                await upsertForecastToDb();
                projectForecasts = filterProjectForecastsToScope(
                    await fetchForecastsForProject(currentProject.id),
                );
                setSaveStatus('OK', true);
            } else {
                saveLocalForecast(currentProject.storageKey, forecastYear);
                projectForecasts = filterProjectForecastsToScope(
                    loadAllLocalForecasts(currentProject.storageKey),
                );
                setSaveStatus('OK (local)', true);
            }

            forecastsLoaded = hasForecastForYear(forecastYear);
            $('progress-block').classList.toggle('inactive', !forecastsLoaded);
            applyForecastsToState();
            updateAll();
            await refreshProjectSelect();
            if (activeSlug) {
                upsertIndexMeta(activeSlug, {
                    projectId: currentProject.id || null,
                    forecastYear,
                });
            }
            syncForecastToolbarToEntry(getActiveProjectEntry());
        } catch (e) {
            alert(formatDbError(e));
            setSaveStatus('Erreur', false);
        } finally {
            btn.disabled = false;
        }
    }

    function syncManualFromInputs() {
        const sumM = Object.values(manualMissionObjectives).reduce((s, v) => s + (v || 0), 0);
        manualTotalObjective = sumM > 0 ? sumM : null;
        refreshComputedCarry();
    }

    async function upsertForecastToDb() {
        const { data: existing } = await supabaseClient
            .from('project_forecasts')
            .select('id')
            .eq('project_id', currentProject.id)
            .eq('year', forecastYear)
            .maybeSingle();

        let forecastId = existing?.id;
        refreshComputedCarry();
        const payload = {
            project_id: currentProject.id,
            year: forecastYear,
            total_days_global: manualTotalObjective,
            carry_over_days: carryOverDays,
        };

        if (forecastId) {
            const { error } = await supabaseClient.from('project_forecasts').update(payload).eq('id', forecastId);
            if (error) throw error;
        } else {
            const { data: created, error } = await supabaseClient.from('project_forecasts').insert(payload).select('id').single();
            if (error) throw error;
            forecastId = created.id;
        }

        await supabaseClient.from('forecast_missions').delete().eq('forecast_id', forecastId);

        const missionRows = Object.entries(manualMissionObjectives)
            .filter(([name, d]) => d > 0 && missionBelongsToCurrentProject(name))
            .map(([mission_name, days_planned]) => ({
                forecast_id: forecastId,
                mission_name: resolveMissionCanonicalName(mission_name),
                days_planned,
            }));

        if (missionRows.length) {
            const { error } = await supabaseClient.from('forecast_missions').insert(missionRows);
            if (error) throw error;
        }

        if (forecastYear === COLLAB_DISPLAY_YEAR) {
            await supabaseClient.from('forecast_collaborators').delete().eq('forecast_id', forecastId);
            const collabRows = Object.entries(manualCollaboratorObjectives)
                .filter(([, d]) => d > 0)
                .map(([collaborator_name, days_planned]) => ({ forecast_id: forecastId, collaborator_name, days_planned }));
            if (collabRows.length) {
                const { error } = await supabaseClient.from('forecast_collaborators').insert(collabRows);
                if (error) throw error;
            }
        }
    }

    function storageKey(projectKey, year) {
        return `cen_forecast_${projectKey}_${year}`;
    }

    function saveLocalForecast(projectKey, year) {
        refreshComputedCarry();
        const prev = loadLocalForecast(projectKey, year);
        let collaborators = prev?.collaborators || [];
        if (year === COLLAB_DISPLAY_YEAR) {
            collaborators = Object.entries(manualCollaboratorObjectives)
                .filter(([, d]) => d > 0)
                .map(([collaborator_name, days_planned]) => ({ collaborator_name, days_planned }));
        }
        localStorage.setItem(storageKey(projectKey, year), JSON.stringify({
            year,
            total_days_global: manualTotalObjective,
            carry_over_days: computeAutoCarryOver(year, projectForecasts, fullRawData, forecastYear, manualMissionObjectives),
            missions: Object.entries(manualMissionObjectives)
                .filter(([name, d]) => d > 0 && missionBelongsToCurrentProject(name))
                .map(([mission_name, days_planned]) => ({
                    mission_name: resolveMissionCanonicalName(mission_name),
                    days_planned,
                })),
            collaborators,
        }));
    }

    function loadAllLocalForecasts(projectKey) {
        if (!projectKey) return [];
        const prefix = `cen_forecast_${projectKey}_`;
        const list = [];
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k || !k.startsWith(prefix)) continue;
                const y = parseInt(k.slice(prefix.length), 10);
                if (!Number.isFinite(y)) continue;
                const fc = loadLocalForecast(projectKey, y);
                if (fc) list.push(fc);
            }
        } catch { /* ignore */ }
        return list.sort((a, b) => a.year - b.year);
    }

    function hasForecastForYear(year) {
        const row = projectForecasts.find((f) => f.year === year);
        if (row) {
            const hasM = (row.missions || []).some((m) => (parseFloat(m.days_planned) || 0) > 0);
            const hasG = row.total_days_global != null && parseFloat(row.total_days_global) > 0;
            if (hasM || hasG) return true;
        }
        if (year === forecastYear) {
            if (Object.keys(manualMissionObjectives).some((k) => manualMissionObjectives[k] > 0)) return true;
        }
        return false;
    }

    function loadLocalForecast(projectKey, year) {
        try {
            const raw = localStorage.getItem(storageKey(projectKey, year));
            if (!raw) return null;
            const d = JSON.parse(raw);
            return {
                year,
                total_days_global: d.total_days_global,
                carry_over_days: d.carry_over_days,
                missions: d.missions || [],
                collaborators: d.collaborators || [],
            };
        } catch { return null; }
    }

    function applyForecastsToState() {
        manualMissionObjectives = {};
        manualCollaboratorObjectives = {};
        manualTotalObjective = null;
        carryOverDays = 0;

        const yearRow = projectForecasts.find((f) => f.year === forecastYear);
        if (yearRow) {
            if (yearRow.total_days_global != null) {
                manualTotalObjective = parseFloat(yearRow.total_days_global);
            }
            (yearRow.missions || []).forEach((m) => {
                if (!missionBelongsToCurrentProject(m.mission_name)) return;
                const planned = parseFloat(m.days_planned) || 0;
                const key = findMissionKey(m.mission_name) || m.mission_name;
                manualMissionObjectives[key] = planned;
            });
            if (forecastYear === COLLAB_DISPLAY_YEAR) {
                (yearRow.collaborators || []).forEach((c) => {
                    if (!collaboratorBelongsToCurrentProject(c.collaborator_name)) return;
                    manualCollaboratorObjectives[c.collaborator_name] = parseFloat(c.days_planned);
                });
            }
        }

        filterManualObjectivesToProject();
        refreshComputedCarry();
    }

    async function onYearViewChange() {
        if (!isTotalYearView) {
            forecastYear = parseInt($('forecast-year').value, 10) || forecastYear;
            if (activeSlug) upsertIndexMeta(activeSlug, { forecastYear });
            applyForecastsToState();
        }
        forecastsLoaded = isTotalYearView ? projectForecasts.length > 0 : hasForecastForYear(forecastYear);
        $('progress-block').classList.toggle('inactive', !forecastsLoaded);
        updateAll();
    }

    function findMissionKey(forecastName) {
        const norm = normalizeKey(forecastName);
        return missions.find((m) => normalizeKey(m) === norm) || null;
    }

    /** Action présente dans l'Excel (ou ajoutée explicitement) de ce projet — pas une autre fiche */
    function missionBelongsToCurrentProject(missionName) {
        if (!missionName) return false;
        const canonical = findMissionKey(missionName);
        if (canonical) return true;
        if (missions.includes(missionName)) return true;
        const norm = missionNormKey(missionName);
        return fullRawData.some((r) => r.mission && missionNormKey(r.mission) === norm);
    }

    function collaboratorBelongsToCurrentProject(personName) {
        if (!personName) return false;
        if (collaborators.includes(personName)) return true;
        return fullRawData.some((r) => r.person === personName);
    }

    function filterForecastRowToProject(row) {
        if (!row) return row;
        return {
            ...row,
            missions: (row.missions || []).filter((m) => missionBelongsToCurrentProject(m.mission_name)),
            collaborators: (row.collaborators || []).filter((c) =>
                collaboratorBelongsToCurrentProject(c.collaborator_name),
            ),
        };
    }

    function filterProjectForecastsToScope(list) {
        return (list || []).map(filterForecastRowToProject);
    }

    function filterManualObjectivesToProject() {
        Object.keys(manualMissionObjectives).forEach((k) => {
            if (!missionBelongsToCurrentProject(k)) delete manualMissionObjectives[k];
        });
        Object.keys(manualCollaboratorObjectives).forEach((k) => {
            if (!collaboratorBelongsToCurrentProject(k)) delete manualCollaboratorObjectives[k];
        });
    }

    /** Toujours la fiche ouverte (accueil) : nom + slug + projet Supabase du même nom uniquement */
    async function resolveProjectForForecastPersistence() {
        const entry = getActiveProjectEntry();
        if (!entry) throw new Error('Aucune fiche projet ouverte.');

        let projectId = await resolveLinkedProjectId(entry);
        if (!projectId && dbEnabled) {
            const p = await ensureProject(entry.name);
            projectId = p.id;
            upsertIndexMeta(entry.slug, { projectId });
            migrateForecastStorageToSlug({ ...entry, projectId });
        }

        return { id: projectId, name: entry.name, storageKey: entry.slug };
    }

    function syncForecastToolbarToEntry(entry) {
        const hiddenName = $('forecast-project-new');
        const sel = $('forecast-project-select');
        const label = $('forecast-fiche-name');
        const syncBadge = $('forecast-fiche-sync');
        const displayName = entry?.name || '—';

        if (hiddenName) hiddenName.value = entry?.name || '';
        if (sel) sel.value = entry?.projectId || '';
        if (label) label.textContent = displayName;
        if (syncBadge) {
            if (entry?.projectId && dbEnabled) {
                syncBadge.hidden = false;
                syncBadge.textContent = 'Synchronisé Supabase';
                syncBadge.classList.add('is-online');
            } else if (dbEnabled) {
                syncBadge.hidden = false;
                syncBadge.textContent = 'Enregistrement local (lien Supabase à la 1re sauvegarde)';
                syncBadge.classList.remove('is-online');
            } else {
                syncBadge.hidden = false;
                syncBadge.textContent = 'Hors ligne · données dans ce navigateur';
                syncBadge.classList.remove('is-online');
            }
        }
    }

    /** Même libellé (normalisé) qu’une mission Eurécia ou déjà enregistrée */
    function resolveMissionCanonicalName(name) {
        const trimmed = String(name || '').trim();
        if (!trimmed) return '';
        return findMissionKey(trimmed) || trimmed;
    }

    function missionNormKey(mission) {
        return normalizeKey(findMissionKey(mission) || mission);
    }

    function getRealizedForMissionInYear(mission, year) {
        const norm = missionNormKey(mission);
        return (fullRawData || []).filter((r) => {
            if (r.date && r.date.getFullYear() !== year) return false;
            return missionNormKey(r.mission) === norm;
        }).reduce((s, r) => s + r.days, 0);
    }

    function missionHasExcelInYear(mission, year) {
        return getRealizedForMissionInYear(mission, year) > 0;
    }

    function getExcelObjectiveForMissionInYear(mission, year) {
        const norm = missionNormKey(mission);
        let max = 0;
        fullRawData.forEach((r) => {
            if (!r.mission || missionNormKey(r.mission) !== norm) return;
            if (r.date && r.date.getFullYear() !== year) return;
            if (r.objective > max) max = r.objective;
        });
        return max;
    }

    function getMissionPlannedForYear(mission, year) {
        const canonical = findMissionKey(mission) || mission;
        const norm = missionNormKey(canonical);
        const row = projectForecasts.find((f) => f.year === year);
        if (row) {
            const pm = (row.missions || []).find(
                (m) =>
                    missionBelongsToCurrentProject(m.mission_name)
                    && missionNormKey(findMissionKey(m.mission_name) || m.mission_name) === norm,
            );
            if (pm) {
                const planned = parseFloat(pm.days_planned) || 0;
                if (planned > 0) return planned;
            }
        }
        if (year === forecastYear) {
            if (manualMissionObjectives[canonical] !== undefined) return manualMissionObjectives[canonical];
            if (manualMissionObjectives[mission] !== undefined) return manualMissionObjectives[mission];
        }
        return getExcelObjectiveForMissionInYear(canonical, year);
    }

    /**
     * Report vers l'année `year` pour une action : prévu effectif (N−1) − réalisé (N−1).
     * Positif = jours non prestés ; négatif = sur-réalisation reportée.
     */
    function getMissionCarryIntoYear(mission, year) {
        if (isTotalYearView) return 0;
        const earliest = getEarliestYear(projectForecasts, fullRawData);
        if (earliest == null || year <= earliest) return 0;
        const prev = year - 1;
        const effectivePrev =
            getMissionPlannedForYear(mission, prev) + getMissionCarryIntoYear(mission, prev);
        const realizedPrev = getRealizedForMissionInYear(mission, prev);
        return +(effectivePrev - realizedPrev).toFixed(2);
    }

    function getMissionUnspentFromPrev(mission) {
        return getMissionCarryIntoYear(mission, forecastYear);
    }

    function formatMissionCarryTag(carry, fromYear) {
        if (Math.abs(carry) < 0.001) return null;
        if (carry > 0) {
            return `+${carry.toFixed(1)} j reportés depuis ${fromYear} (même libellé)`;
        }
        return `${carry.toFixed(1)} j reportés depuis ${fromYear} (sur-réalisation · même libellé)`;
    }

    function addCustomMission() {
        if (isTotalYearView) {
            alert('Passez sur une année précise pour ajouter une action.');
            return;
        }
        const name = resolveMissionCanonicalName($('new-mission-name')?.value || '');
        const days = parseDays($('new-mission-days')?.value);
        if (!name) {
            alert('Indiquez un nom d\'action.');
            return;
        }
        if (days <= 0) {
            alert('Indiquez un nombre de jours prévus supérieur à 0.');
            return;
        }
        manualMissionObjectives[name] = days;
        if (!missions.includes(name)) {
            missions.push(name);
            missions.sort();
        }
        forecastsLoaded = true;
        $('progress-block')?.classList.remove('inactive');
        const nameEl = $('new-mission-name');
        const daysEl = $('new-mission-days');
        if (nameEl) nameEl.value = '';
        if (daysEl) daysEl.value = '';
        updateAll();
    }

    function removeCustomMission(missionKey) {
        delete manualMissionObjectives[missionKey];
        updateAll();
    }

    function normalizeKey(s) {
        return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
    }

    function setSaveStatus(text, ok) {
        if (!saveStatusEl) return;
        saveStatusEl.textContent = text;
        saveStatusEl.classList.toggle('saved', !!ok);
    }

    // ========== STOCKAGE PROJETS (mémoire navigateur) ==========
    function slugify(name) {
        return String(name).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'projet';
    }

    function uniqueSlugForNew(name) {
        let slug = slugify(name);
        const index = getProjectsIndex();
        if (!index.some((p) => p.slug === slug)) return slug;
        return `${slug}-${Date.now().toString(36).slice(-5)}`;
    }

    function getProjectsIndex() {
        try {
            const raw = localStorage.getItem(INDEX_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch { return []; }
    }

    function saveProjectsIndex(list) {
        localStorage.setItem(INDEX_KEY, JSON.stringify(list));
    }

    function dataKey(slug) {
        return `cen_project_data_${slug}`;
    }

    function serializeRows(rows) {
        return rows.map((r) => ({
            person: r.person,
            mission: r.mission,
            days: r.days,
            objective: r.objective,
            date: r.date instanceof Date && !isNaN(r.date) ? r.date.toISOString() : null,
        }));
    }

    function deserializeRows(rows) {
        return rows.map((r) => ({
            ...r,
            date: r.date ? new Date(r.date) : null,
        }));
    }

    function saveProjectToStorage(slug, entry, rows) {
        localStorage.setItem(dataKey(slug), JSON.stringify({
            rows: serializeRows(rows),
            fileName: entry.fileName,
            importedAt: entry.importedAt,
            projectStart: entry.projectStart,
            projectEnd: entry.projectEnd,
        }));
        const index = getProjectsIndex();
        const i = index.findIndex((p) => p.slug === slug);
        const item = { slug, ...entry };
        if (i >= 0) index[i] = { ...index[i], ...item };
        else index.push(item);
        index.sort((a, b) => (b.importedAt || '').localeCompare(a.importedAt || ''));
        saveProjectsIndex(index);
        const saved = index.find((p) => p.slug === slug) || item;
        void syncProjectWorkbookToCloud(saved, rows);
    }

    function mergeIndexEntry(entry) {
        const index = getProjectsIndex();
        const i = index.findIndex(
            (p) => p.slug === entry.slug || (entry.projectId && p.projectId === entry.projectId),
        );
        const merged = i >= 0 ? { ...index[i], ...entry } : { ...entry };
        if (i >= 0) index[i] = merged;
        else index.push(merged);
        index.sort((a, b) => (b.importedAt || '').localeCompare(a.importedAt || ''));
        saveProjectsIndex(index);
        return merged;
    }

    function slugForSupabaseProject(name, projectId) {
        const base = slugify(name);
        const index = getProjectsIndex();
        const taken = index.some((p) => p.slug === base && p.projectId && p.projectId !== projectId);
        return taken ? `${base}-${String(projectId).slice(0, 8)}` : base;
    }

    function workbookPayloadFromEntry(projectId, entry, rows) {
        const toDate = (iso) => (iso ? String(iso).split('T')[0] : null);
        return {
            project_id: projectId,
            slug: entry.slug,
            file_name: entry.fileName || null,
            imported_at: entry.importedAt || new Date().toISOString(),
            project_start: toDate(entry.projectStart),
            project_end: toDate(entry.projectEnd),
            forecast_year: entry.forecastYear ?? null,
            extra_years: entry.extraYears || [],
            rows: serializeRows(rows || []),
        };
    }

    async function upsertWorkbookToSupabase(projectId, entry, rows) {
        if (!dbEnabled || !projectId) return;
        const { error } = await supabaseClient
            .from('project_workbooks')
            .upsert(workbookPayloadFromEntry(projectId, entry, rows), { onConflict: 'project_id' });
        if (error) throw error;
    }

    async function syncProjectWorkbookToCloud(entry, rows) {
        if (!dbEnabled || !entry || !rows?.length) return;
        try {
            let projectId = entry.projectId || null;
            if (!projectId) {
                const p = await ensureProject(entry.name);
                projectId = p.id;
                upsertIndexMeta(entry.slug, { projectId });
                entry.projectId = projectId;
            }
            await upsertWorkbookToSupabase(projectId, entry, rows);
        } catch (e) {
            console.warn('Sync cloud workbook', e);
        }
    }

    async function fetchWorkbookFromSupabase(projectId) {
        if (!dbEnabled || !projectId) return null;
        const { data, error } = await supabaseClient
            .from('project_workbooks')
            .select('*')
            .eq('project_id', projectId)
            .maybeSingle();
        if (error) throw error;
        if (!data) return null;
        return {
            slug: data.slug,
            fileName: data.file_name,
            importedAt: data.imported_at,
            projectStart: data.project_start,
            projectEnd: data.project_end,
            forecastYear: data.forecast_year,
            extraYears: data.extra_years || [],
            rows: deserializeRows(data.rows || []),
        };
    }

    async function pushLocalProjectsToSupabase() {
        if (!dbEnabled) return;
        const index = getProjectsIndex();
        for (const entry of index) {
            const stored = loadProjectFromStorage(entry.slug);
            if (!stored?.rows?.length) continue;
            await syncProjectWorkbookToCloud(entry, stored.rows);
        }
    }

    async function pullProjectsFromSupabase() {
        if (!dbEnabled) return;
        const { data: projects, error: pErr } = await supabaseClient
            .from('projects')
            .select('id, name, created_at')
            .order('name');
        if (pErr) throw pErr;
        if (!projects?.length) return;

        const { data: workbooks, error: wErr } = await supabaseClient
            .from('project_workbooks')
            .select('*');
        if (wErr) throw wErr;

        const wbMap = new Map((workbooks || []).map((w) => [w.project_id, w]));

        for (const p of projects) {
            const wb = wbMap.get(p.id);
            const slug = wb?.slug || slugForSupabaseProject(p.name, p.id);
            const entry = mergeIndexEntry({
                slug,
                name: p.name,
                projectId: p.id,
                fileName: wb?.file_name || null,
                importedAt: wb?.imported_at || p.created_at,
                forecastYear: wb?.forecast_year ?? undefined,
                extraYears: wb?.extra_years || [],
                projectStart: wb?.project_start ? `${wb.project_start}T00:00:00.000Z` : null,
                projectEnd: wb?.project_end ? `${wb.project_end}T00:00:00.000Z` : null,
            });
            if (wb?.rows?.length) {
                localStorage.setItem(dataKey(slug), JSON.stringify({
                    rows: wb.rows,
                    fileName: wb.file_name,
                    importedAt: wb.imported_at,
                    projectStart: entry.projectStart,
                    projectEnd: entry.projectEnd,
                }));
            }
        }
    }

    async function syncWithSupabase() {
        if (!dbEnabled) return;
        await pushLocalProjectsToSupabase();
        await pullProjectsFromSupabase();
    }

    function loadProjectFromStorage(slug) {
        try {
            const raw = localStorage.getItem(dataKey(slug));
            if (!raw) return null;
            const d = JSON.parse(raw);
            return {
                rows: deserializeRows(d.rows || []),
                fileName: d.fileName,
                importedAt: d.importedAt,
                projectStart: d.projectStart,
                projectEnd: d.projectEnd,
            };
        } catch { return null; }
    }

    function upsertIndexMeta(slug, patch) {
        const index = getProjectsIndex();
        const i = index.findIndex((p) => p.slug === slug);
        if (i < 0) return;
        index[i] = { ...index[i], ...patch };
        saveProjectsIndex(index);
    }

    /** Clé localStorage des prévisions : une clé par fiche (slug), jamais partagée entre projets */
    function getProjectStorageKey(entry) {
        if (!entry) return null;
        return entry.slug;
    }

    function getActiveProjectEntry() {
        if (!activeSlug) return null;
        return getProjectsIndex().find((p) => p.slug === activeSlug) || null;
    }

    function getActiveStorageKey() {
        const entry = getActiveProjectEntry();
        return entry ? entry.slug : null;
    }

    /** Anciennes versions stockaient sous l’UUID Supabase : rapatrier vers le slug de la fiche */
    function migrateForecastStorageToSlug(entry) {
        if (!entry?.slug || !entry.projectId || entry.projectId === entry.slug) return;
        migrateLocalForecastKeys([entry.projectId, entry.name], entry.slug);
    }

    async function resolveLinkedProjectId(entry) {
        if (!entry?.projectId || !dbEnabled) return entry?.projectId || null;
        try {
            const { data, error } = await supabaseClient
                .from('projects')
                .select('id, name')
                .eq('id', entry.projectId)
                .maybeSingle();
            if (error) throw error;
            if (data && normalizeKey(data.name) === normalizeKey(entry.name)) return entry.projectId;
            upsertIndexMeta(entry.slug, { projectId: null });
            return null;
        } catch {
            return entry.projectId;
        }
    }

    function migrateLocalForecastKeys(oldKeys, newKey) {
        const targets = [...new Set(oldKeys.filter((k) => k && k !== newKey))];
        if (!newKey || !targets.length) return;
        targets.forEach((oldKey) => {
            const oldPrefix = `cen_forecast_${oldKey}_`;
            const newPrefix = `cen_forecast_${newKey}_`;
            const toMove = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith(oldPrefix)) toMove.push(k);
            }
            toMove.forEach((k) => {
                const dest = newPrefix + k.slice(oldPrefix.length);
                if (!localStorage.getItem(dest)) {
                    localStorage.setItem(dest, localStorage.getItem(k));
                }
                localStorage.removeItem(k);
            });
        });
    }

    async function renameProject(slug, newName) {
        const trimmed = newName.trim();
        if (!trimmed) throw new Error('Le nom ne peut pas être vide.');
        const entry = getProjectsIndex().find((p) => p.slug === slug);
        if (!entry) throw new Error('Projet introuvable.');
        if (trimmed === entry.name) return trimmed;

        const oldName = entry.name;

        if (entry.projectId && dbEnabled) {
            const { data: conflict } = await supabaseClient
                .from('projects')
                .select('id')
                .eq('name', trimmed)
                .neq('id', entry.projectId)
                .maybeSingle();
            if (conflict) throw new Error('Un projet avec ce nom existe déjà dans la base.');

            const { error } = await supabaseClient
                .from('projects')
                .update({ name: trimmed })
                .eq('id', entry.projectId);
            if (error) throw error;
        }

        migrateLocalForecastKeys([oldName], getProjectStorageKey(entry));
        upsertIndexMeta(slug, { name: trimmed });
        return trimmed;
    }

    function openRenameModal(slug) {
        const entry = getProjectsIndex().find((p) => p.slug === slug);
        if (!entry) return;
        renameTargetSlug = slug;
        $('rename-input').value = entry.name;
        const modal = $('rename-modal');
        modal.classList.add('active');
        modal.setAttribute('aria-hidden', 'false');
        setTimeout(() => {
            $('rename-input').focus();
            $('rename-input').select();
        }, 50);
    }

    function closeRenameModal() {
        renameTargetSlug = null;
        $('rename-modal').classList.remove('active');
        $('rename-modal').setAttribute('aria-hidden', 'true');
    }

    async function confirmRename() {
        if (!renameTargetSlug) return;
        const slug = renameTargetSlug;
        try {
            const finalName = await renameProject(slug, $('rename-input').value);
            closeRenameModal();
            if (activeSlug === slug) {
                if (currentProject) currentProject.name = finalName;
                $('project-name').textContent = finalName;
            }
            await refreshProjectSelect();
            const entry = getProjectsIndex().find((p) => p.slug === slug);
            syncForecastToolbarToEntry(entry);
            if (!homeScreen.classList.contains('hidden')) await renderHomeProjects();
        } catch (e) {
            alert(e.message || 'Impossible de renommer le projet.');
        }
    }

    function getYearsInData(data) {
        const set = new Set();
        data.forEach((r) => { if (r.date && !isNaN(r.date)) set.add(r.date.getFullYear()); });
        return [...set].sort((a, b) => a - b);
    }

    function getDataSpanFromRows(rows, stored) {
        const dates = rows.map((r) => r.date).filter((d) => d instanceof Date && !isNaN(d));
        dates.sort((a, b) => a - b);
        let dateMin = dates[0] || null;
        let dateMax = dates[dates.length - 1] || null;
        if (!dateMin && stored?.projectStart) {
            dateMin = new Date(stored.projectStart);
            dateMax = new Date(stored.projectEnd || stored.projectStart);
            if (isNaN(dateMin.getTime())) dateMin = null;
            if (isNaN(dateMax.getTime())) dateMax = dateMin;
        }
        let years = getYearsInData(rows);
        if (!years.length && dateMin && dateMax) {
            for (let y = dateMin.getFullYear(); y <= dateMax.getFullYear(); y++) years.push(y);
        }
        return { years, dateMin, dateMax };
    }

    function formatProjectDataDescription(span) {
        const parts = [];
        if (span.years.length) parts.push(`Années : ${span.years.join(', ')}`);
        if (span.dateMin && span.dateMax) {
            const opt = { day: 'numeric', month: 'short', year: 'numeric' };
            const from = span.dateMin.toLocaleDateString('fr-FR', opt);
            const to = span.dateMax.toLocaleDateString('fr-FR', opt);
            parts.push(`${from} – ${to}`);
        }
        if (!parts.length) return 'Période non identifiée dans l\'Excel';
        return parts.join(' · ');
    }

    function missionBelongsToRows(missionName, rows) {
        if (!missionName || !rows?.length) return false;
        const norm = normalizeKey(missionName);
        return rows.some((r) => r.mission && normalizeKey(r.mission) === norm);
    }

    function getMissionPlannedSumForYear(year, forecasts, rows, editYear, manualObj) {
        const row = (forecasts || []).find((f) => f.year === year);
        if (row) {
            const global = row.total_days_global != null ? parseFloat(row.total_days_global) : null;
            if (global > 0) return global;
            return (row.missions || []).reduce((s, m) => {
                if (rows?.length && !missionBelongsToRows(m.mission_name, rows)) return s;
                return s + (parseFloat(m.days_planned) || 0);
            }, 0);
        }
        if (editYear != null && year === editYear && manualObj) {
            return Object.entries(manualObj).reduce((s, [k, v]) => {
                if (rows?.length && !missionBelongsToRows(k, rows) && !missionBelongsToCurrentProject(k)) return s;
                return s + (v || 0);
            }, 0);
        }
        return 0;
    }

    function getRealizedSumForYear(year, rows) {
        return (rows || []).filter((r) => !r.date || r.date.getFullYear() === year).reduce((s, r) => s + r.days, 0);
    }

    function getEarliestYear(forecasts, rows) {
        const ys = [...getYearsInData(rows || []), ...(forecasts || []).map((f) => f.year)];
        return ys.length ? Math.min(...ys) : null;
    }

    /** Report = max(0, prévu(n-1) + report(n-1) − réalisé(n-1)) */
    function computeAutoCarryOver(year, forecasts, rows, editYear, manualObj) {
        const prevYear = year - 1;
        const earliest = getEarliestYear(forecasts, rows);
        if (earliest == null || prevYear < earliest) return 0;
        const prevPlanned = getMissionPlannedSumForYear(prevYear, forecasts, rows, editYear, manualObj);
        const prevCarry = computeAutoCarryOver(prevYear, forecasts, rows, editYear, manualObj);
        const prevObjective = prevPlanned + prevCarry;
        const prevRealized = getRealizedSumForYear(prevYear, rows);
        return Math.max(0, +(prevObjective - prevRealized).toFixed(2));
    }

    function refreshComputedCarry() {
        if (isTotalYearView) {
            carryOverDays = 0;
            return;
        }
        carryOverDays = computeAutoCarryOver(
            forecastYear,
            projectForecasts,
            fullRawData,
            forecastYear,
            manualMissionObjectives,
        );
    }

    function getExtraYearsForActiveProject() {
        const entry = getActiveProjectEntry();
        return entry?.extraYears || [];
    }

    function suggestNextPlanningYear() {
        const years = getAvailableYears().filter((y) => y !== YEAR_VIEW_TOTAL);
        return years.length ? Math.max(...years) + 1 : COLLAB_DISPLAY_YEAR + 1;
    }

    function addPlanningYearToActiveProject(year) {
        const y = parseInt(year, 10);
        if (!Number.isFinite(y) || y < 2000 || y > 2100) {
            alert('Indiquez une année valide (2000–2100).');
            return false;
        }
        const entry = getActiveProjectEntry();
        if (!entry) return false;

        const known = new Set([
            ...detectedYears,
            ...projectForecasts.map((f) => f.year),
            ...(entry.extraYears || []),
        ]);
        if (!known.has(y)) {
            const extras = [...(entry.extraYears || []), y].sort((a, b) => a - b);
            upsertIndexMeta(entry.slug, { extraYears: extras });
        }

        isTotalYearView = false;
        forecastYear = y;
        $('forecast-year').value = String(y);
        upsertIndexMeta(entry.slug, { forecastYear: y });
        applyForecastsToState();
        forecastsLoaded = hasForecastForYear(y);
        $('progress-block').classList.toggle('inactive', !forecastsLoaded);
        updateAll();
        return true;
    }

    /** Raccourcis : années de planification connues pour certains projets */
    function ensureProjectExtraYears(entry) {
        if (!entry?.slug) return entry;
        const extras = [...(entry.extraYears || [])];
        const nameKey = normalizeKey(entry.name || '');
        const slugKey = normalizeKey(entry.slug || '');
        const autoYears = [];
        if (nameKey.includes('bvi') || slugKey.includes('bvi')) autoYears.push(2027);
        if (nameKey.includes('biophonia') || slugKey.includes('biophonia')) autoYears.push(2027);
        autoYears.forEach((y) => { if (!extras.includes(y)) extras.push(y); });
        extras.sort((a, b) => a - b);
        const changed =
            extras.length !== (entry.extraYears || []).length
            || extras.some((y, i) => y !== (entry.extraYears || [])[i]);
        if (changed) {
            upsertIndexMeta(entry.slug, { extraYears: extras });
            return { ...entry, extraYears: extras };
        }
        return entry;
    }

    function getAvailableYears() {
        return [...new Set([
            ...detectedYears,
            ...projectForecasts.map((f) => f.year),
            ...getExtraYearsForActiveProject(),
            forecastYear,
            COLLAB_DISPLAY_YEAR,
        ])].filter((y) => Number.isFinite(y)).sort((a, b) => a - b);
    }

    function renderYearTabs() {
        const years = getAvailableYears().filter((y) => y !== YEAR_VIEW_TOTAL);
        const yearBtns = years.map((y) => `<button type="button" class="year-tab${!isTotalYearView && y === forecastYear ? ' active' : ''}" data-year="${y}">${y}</button>`).join('');
        const totalBtn = `<button type="button" class="year-tab year-tab-total${isTotalYearView ? ' active' : ''}" data-year="${YEAR_VIEW_TOTAL}">Total</button>`;
        const html = years.length ? `${yearBtns}${totalBtn}` : `<span class="year-tabs-empty">—</span>${totalBtn}`;
        ['year-tabs', 'year-tabs-charts'].forEach((id) => {
            const nav = $(id);
            if (nav) nav.innerHTML = html;
        });
        const hidden = $('forecast-year');
        if (hidden && !isTotalYearView) hidden.value = String(forecastYear);
        const yearAddInput = $('year-add-input');
        if (yearAddInput && document.activeElement !== yearAddInput) {
            yearAddInput.placeholder = String(suggestNextPlanningYear());
        }
    }

    /** Année affichée sur les cartes de l'accueil : toujours l'année calendaire en cours */
    function getHomeCardYear() {
        return COLLAB_DISPLAY_YEAR;
    }

    function computeSummaryForEntry(entry) {
        const stored = loadProjectFromStorage(entry.slug);
        if (!stored?.rows?.length) {
            return {
                realized: 0,
                objective: 0,
                percent: null,
                hasForecast: false,
                summaryYear: getHomeCardYear(),
                fileName: stored?.fileName,
                importedAt: stored?.importedAt,
                dataDescription: '—',
            };
        }

        const rows = stored.rows;
        const dataDescription = formatProjectDataDescription(getDataSpanFromRows(rows, stored));
        const realized = rows.reduce((s, r) => s + r.days, 0);
        const year = getHomeCardYear();
        const key = getProjectStorageKey(entry);
        let objective = 0;
        let hasForecast = false;

        const allFc = loadAllLocalForecasts(key);
        const fcForYear = allFc.find((f) => f.year === year);
        if (fcForYear) {
            hasForecast = true;
            if (fcForYear.total_days_global > 0) objective = fcForYear.total_days_global;
            else {
                objective = (fcForYear.missions || []).reduce((s, m) => {
                    if (!missionBelongsToRows(m.mission_name, rows)) return s;
                    return s + (parseFloat(m.days_planned) || 0);
                }, 0);
            }
        }
        if (hasForecast || allFc.length) {
            objective += computeAutoCarryOver(year, allFc, rows, null, null);
            hasForecast = hasForecast || objective > 0;
        }

        const compRows = rows.filter((r) => !r.date || r.date.getFullYear() === year);
        const realizedYear = compRows.reduce((s, r) => s + r.days, 0);
        const percent = hasForecast && objective > 0 ? (realizedYear / objective) * 100 : null;

        return {
            realized,
            realizedYear,
            objective,
            percent,
            hasForecast,
            summaryYear: year,
            fileName: stored.fileName,
            importedAt: stored.importedAt,
            dataDescription,
        };
    }

    async function enrichSummaryFromSupabase(entry, summary) {
        if (!dbEnabled || !entry.projectId) return summary;
        try {
            const stored = loadProjectFromStorage(entry.slug);
            const forecasts = await fetchForecastsForProject(entry.projectId);
            const year = getHomeCardYear();
            const row = forecasts.find((f) => f.year === year);
            if (!row) return summary;

            const rows = stored?.rows || [];
            let objective = row.total_days_global != null ? parseFloat(row.total_days_global) : 0;
            if (!objective) {
                objective = (row.missions || []).reduce((s, m) => {
                    if (!missionBelongsToRows(m.mission_name, rows)) return s;
                    return s + (parseFloat(m.days_planned) || 0);
                }, 0);
            }
            objective += computeAutoCarryOver(year, forecasts, rows, null, null);

            const compRows = (stored?.rows || []).filter((r) => !r.date || r.date.getFullYear() === year);
            const realizedYear = compRows.reduce((s, r) => s + r.days, 0);
            const percent = objective > 0 ? (realizedYear / objective) * 100 : null;

            return { ...summary, objective, realizedYear, percent, hasForecast: true, summaryYear: year };
        } catch { return summary; }
    }

    async function renderHomeProjects() {
        const grid = $('projects-grid');
        const empty = $('home-empty');

        if (dbEnabled) {
            empty.textContent = 'Synchronisation avec Supabase…';
            empty.classList.add('visible');
            grid.innerHTML = '';
            try {
                await syncWithSupabase();
            } catch (e) {
                console.warn('Sync Supabase accueil', e);
            }
            empty.textContent = 'Aucun projet — importez un Excel Eurécia ou synchronisez depuis un autre poste';
        }

        const index = getProjectsIndex();

        if (!index.length) {
            grid.innerHTML = '';
            empty.classList.add('visible');
            return;
        }
        empty.classList.remove('visible');

        const cards = await Promise.all(index.map(async (entry) => {
            let sum = computeSummaryForEntry(entry);
            sum = await enrichSummaryFromSupabase(entry, sum);
            const pct = sum.percent;
            const isOver = pct > 100;
            const pctText = pct != null ? `${pct.toFixed(0)} %` : '—';
            const yr = sum.summaryYear || getHomeCardYear();
            const sub = sum.hasForecast
                ? `${yr} · ${(sum.realizedYear ?? sum.realized).toFixed(1)} / ${sum.objective.toFixed(1)} j`
                : `${yr} · ${(sum.realizedYear ?? sum.realized).toFixed(1)} j réalisés (pas de prévu ${yr})`;
            const importStr = sum.importedAt
                ? new Date(sum.importedAt).toLocaleDateString('fr-FR')
                : '—';

            return `
                <article class="project-card" data-slug="${escapeHtml(entry.slug)}">
                    <div class="project-card-title-row">
                        <h2>${escapeHtml(entry.name)}</h2>
                        <button type="button" class="btn btn-ghost btn-rename-card" data-action="rename">Renommer</button>
                    </div>
                    <p class="project-card-desc">${escapeHtml(sum.dataDescription || '—')}</p>
                    <div class="project-card-kpi-block">
                        <span class="project-card-kpi-label">Avancement ${yr}</span>
                        <div class="project-card-kpi ${pct == null ? 'none' : ''} ${isOver ? 'over' : ''}">${pctText}</div>
                    </div>
                    <div class="project-card-meta">${escapeHtml(sub)}</div>
                    <div class="project-card-meta project-card-file">${escapeHtml(sum.fileName || '')}</div>
                    <div class="project-card-meta">Importé le ${escapeHtml(importStr)}</div>
                    <div class="project-card-bar">
                        <div class="project-card-bar-fill ${isOver ? 'over' : ''}" style="width:${pct != null ? Math.min(pct, 100) : 0}%"></div>
                    </div>
                    <div class="project-card-actions">
                        <button type="button" class="btn btn-primary btn-open">Ouvrir</button>
                        <button type="button" class="btn btn-outline btn-replace">Remplacer</button>
                    </div>
                </article>`;
        }));

        grid.innerHTML = cards.join('');

        grid.querySelectorAll('.project-card').forEach((card) => {
            const slug = card.dataset.slug;
            card.querySelector('.btn-open').addEventListener('click', () => openProject(slug));
            card.querySelector('.btn-replace').addEventListener('click', () => {
                activeSlug = slug;
                fileInputReplace.click();
            });
            const renameBtn = card.querySelector('[data-action="rename"]');
            if (renameBtn) {
                renameBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openRenameModal(slug);
                });
            }
        });
    }

    async function showHome() {
        activeSlug = null;
        resetProjectState();
        forecastsLoaded = false;
        isTotalYearView = false;
        fullRawData = [];
        missions = [];
        collaborators = [];
        dashboard.classList.remove('active');
        homeScreen.classList.remove('hidden');
        const sel = $('forecast-project-select');
        if (sel) sel.value = '';
        const hiddenName = $('forecast-project-new');
        if (hiddenName) hiddenName.value = '';
        const label = $('forecast-fiche-name');
        if (label) label.textContent = '—';
        const syncBadge = $('forecast-fiche-sync');
        if (syncBadge) syncBadge.hidden = true;
        await renderHomeProjects();
        refreshProjectSelect();
    }

    function showDashboard() {
        homeScreen.classList.add('hidden');
        dashboard.classList.add('active');
    }

    async function openProject(slug) {
        if (dbEnabled) {
            try { await syncWithSupabase(); } catch (e) { console.warn(e); }
        }

        let index = getProjectsIndex();
        let entry = index.find((p) => p.slug === slug);
        let stored = loadProjectFromStorage(slug);

        if (entry?.projectId && dbEnabled && (!stored?.rows?.length)) {
            try {
                const remote = await fetchWorkbookFromSupabase(entry.projectId);
                if (remote?.rows?.length) {
                    saveProjectToStorage(slug, {
                        ...entry,
                        fileName: remote.fileName,
                        importedAt: remote.importedAt,
                        forecastYear: remote.forecastYear,
                        extraYears: remote.extraYears,
                        projectStart: remote.projectStart,
                        projectEnd: remote.projectEnd,
                    }, remote.rows);
                    stored = loadProjectFromStorage(slug);
                    entry = getProjectsIndex().find((p) => p.slug === slug) || entry;
                }
            } catch (e) { console.warn(e); }
        }

        if (!entry || !stored?.rows?.length) {
            alert(entry
                ? 'Données Eurécia introuvables pour ce projet. Réimportez l’Excel ou vérifiez la synchro Supabase.'
                : 'Projet introuvable.');
            return;
        }

        entry = ensureProjectExtraYears(entry);
        index = getProjectsIndex();
        entry = index.find((p) => p.slug === slug) || entry;

        resetProjectState();
        forecastsLoaded = false;
        isTotalYearView = false;
        setSaveStatus('', false);

        activeSlug = slug;
        migrateForecastStorageToSlug(entry);
        fullRawData = stored.rows;
        pendingFileName = stored.fileName;
        rebuildFromFile();

        if (stored.projectStart) {
            projectStartDate = new Date(stored.projectStart);
            projectEndDate = new Date(stored.projectEnd);
            $('project-start').value = projectStartDate.toISOString().split('T')[0];
            $('project-end').value = projectEndDate.toISOString().split('T')[0];
        }

        const linkedId = await resolveLinkedProjectId(entry);
        currentProject = { id: linkedId, name: entry.name };
        $('project-name').textContent = entry.name;
        $('file-label').textContent = stored.fileName || '';
        syncForecastToolbarToEntry({ ...entry, projectId: linkedId });
        forecastYear = defaultForecastYear(fullRawData, entry.forecastYear);
        $('forecast-year').value = forecastYear;

        await loadForecastsForOpen({ ...entry, projectId: linkedId });
        showDashboard();
        updateAll();
    }

    async function loadForecastsForOpen(entry) {
        const key = getProjectStorageKey(entry);
        forecastYear = entry.forecastYear || forecastYear;
        migrateForecastStorageToSlug(entry);

        if (entry.projectId && dbEnabled) {
            try {
                projectForecasts = filterProjectForecastsToScope(
                    await fetchForecastsForProject(entry.projectId),
                );
            } catch {
                projectForecasts = [];
            }
        } else {
            projectForecasts = filterProjectForecastsToScope(loadAllLocalForecasts(key));
        }

        applyForecastsToState();
        forecastsLoaded = hasForecastForYear(forecastYear);
        $('progress-block').classList.toggle('inactive', !forecastsLoaded);
    }

    function parseExcelArrayBuffer(buffer) {
        const data = new Uint8Array(buffer);
        const workbook = XLSX.read(data, { type: 'array', cellDates: true });
        let allData = [];
        for (const sheetName of workbook.SheetNames) {
            const sheet = workbook.Sheets[sheetName];
            const json = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
            if (!json.length) continue;
            const colMapping = detectColumnMapping(Object.keys(json[0]));
            if (colMapping.nom || colMapping.prenom) {
                allData = allData.concat(json.map((row, idx) => transformRow(row, idx, colMapping)).filter(Boolean));
            }
        }
        if (!allData.length) throw new Error('Fichier vide ou colonnes non reconnues');
        return allData;
    }

    // ========== FILE (Eurécia) ==========
    function processFile(file, options = {}) {
        const mode = options.mode || 'new';
        pendingFileName = file.name;

        const reader = new FileReader();
        reader.onload = async function (e) {
            try {
                const allData = parseExcelArrayBuffer(e.target.result);
                const pname = mode === 'replace' && activeSlug
                    ? getProjectsIndex().find((p) => p.slug === activeSlug)?.name
                    : guessProjectName(file.name);
                const slug = mode === 'replace' && activeSlug ? activeSlug : uniqueSlugForNew(pname);

                fullRawData = allData;
                rebuildFromFile();
                forecastYear = defaultForecastYear(fullRawData, null);

                const indexEntry = getProjectsIndex().find((p) => p.slug === slug);
                const entry = {
                    slug,
                    name: pname,
                    projectId: indexEntry?.projectId ?? null,
                    fileName: file.name,
                    importedAt: new Date().toISOString(),
                    forecastYear,
                    projectStart: projectStartDate?.toISOString() || null,
                    projectEnd: projectEndDate?.toISOString() || null,
                };

                saveProjectToStorage(slug, entry, fullRawData);
                activeSlug = slug;

                if (mode === 'new') {
                    resetProjectState();
                    forecastsLoaded = false;
                    $('progress-block').classList.add('inactive');
                    setSaveStatus('', false);
                }

                await openProject(slug);
            } catch (err) {
                console.error(err);
                alert('Erreur : ' + err.message);
            }
        };
        reader.readAsArrayBuffer(file);
    }

    function rebuildFromFile() {
        missions = [...new Set(fullRawData.map((r) => r.mission).filter(Boolean))].sort();
        collaborators = [...new Set(fullRawData.map((r) => r.person).filter(Boolean))].sort();
        missionLabelPrefix = computeMissionLabelPrefix(missions);
        detectedYears = getYearsInData(fullRawData);
        objectives = {};
        fullRawData.forEach((r) => {
            if (r.mission && r.objective > 0 && !objectives[r.mission]) objectives[r.mission] = r.objective;
        });
        extractDates();
    }

    function updateHeader() {
        const kpi = $('header-kpi');
        if (!kpi) return;
        const total = getTotalRealizedAll().toFixed(1);
        let line = `${total} j cumulés`;
        if (projectStartDate && projectEndDate) {
            line += ` · ${projectStartDate.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })} – ${projectEndDate.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' })}`;
        }
        kpi.textContent = line;
        updateKpiStrip();
    }

    function updateKpiStrip() {
        const strip = $('kpi-strip');
        if (!strip) return;

        const scopeEl = $('kpi-scope');
        const scopeHint = $('kpi-scope-hint');
        const realizedEl = $('kpi-realized');
        const plannedEl = $('kpi-planned');
        const pctEl = $('kpi-pct');
        const carryHint = $('kpi-carry-hint');

        const yearLabel = isTotalYearView ? 'Toutes années' : String(forecastYear);
        if (scopeEl) scopeEl.textContent = yearLabel;
        if (scopeHint) {
            scopeHint.textContent = forecastsLoaded ? 'Prévisions chargées' : 'Prévisions non renseignées';
            scopeHint.classList.toggle('is-muted', !forecastsLoaded);
            scopeHint.classList.toggle('is-ok', forecastsLoaded);
        }

        const realized = getTotalRealizedComparison();
        if (realizedEl) realizedEl.textContent = realized.toFixed(1);

        const objective = forecastsLoaded ? getTotalObjective() : 0;
        if (plannedEl) plannedEl.textContent = forecastsLoaded ? objective.toFixed(1) : '—';

        let pct = null;
        if (forecastsLoaded && objective > 0) pct = (realized / objective) * 100;
        if (pctEl) {
            pctEl.textContent = pct != null ? `${pct.toFixed(0)} %` : '—';
            pctEl.classList.toggle('is-over', pct != null && pct > 100);
            pctEl.classList.toggle('is-ok', pct != null && pct <= 100);
        }

        if (carryHint) {
            if (!isTotalYearView && forecastsLoaded && carryOverDays > 0) {
                carryHint.textContent = `+${carryOverDays.toFixed(1)} j reportés`;
                carryHint.hidden = false;
            } else {
                carryHint.textContent = '';
                carryHint.hidden = true;
            }
        }

        strip.classList.toggle('kpi-strip--inactive', !forecastsLoaded && !isTotalYearView);
    }

    function defaultForecastYear(data, entryYear) {
        if (entryYear) return entryYear;
        const years = getYearsInData(data);
        if (years.includes(COLLAB_DISPLAY_YEAR)) return COLLAB_DISPLAY_YEAR;
        return years.length ? years[years.length - 1] : COLLAB_DISPLAY_YEAR;
    }

    function collectMissionsForYear(year) {
        const set = new Set();
        fullRawData.forEach((r) => {
            if (!r.mission) return;
            if (!r.date || r.date.getFullYear() === year) set.add(r.mission);
        });
        const yearRow = projectForecasts.find((f) => f.year === year);
        if (yearRow) {
            (yearRow.missions || []).forEach((m) => {
                if (!missionBelongsToCurrentProject(m.mission_name)) return;
                set.add(findMissionKey(m.mission_name) || m.mission_name);
            });
        }
        return set;
    }

    function getMissionsForForecastYear(year) {
        const set = collectMissionsForYear(year);
        if (!isTotalYearView && year === forecastYear) {
            Object.keys(manualMissionObjectives).forEach((k) => {
                if (missionBelongsToCurrentProject(k)) set.add(k);
            });
            const earliest = getEarliestYear(projectForecasts, fullRawData);
            if (earliest != null && year > earliest) {
                collectMissionsForYear(year - 1).forEach((m) => {
                    if (!missionBelongsToCurrentProject(m)) return;
                    if (Math.abs(getMissionCarryIntoYear(m, year)) >= 0.001) set.add(m);
                });
            }
        }
        return [...set].sort();
    }

    function getMissionsForTotalView() {
        const set = new Set();
        fullRawData.forEach((r) => { if (r.mission) set.add(r.mission); });
        projectForecasts.forEach((f) => {
            (f.missions || []).forEach((m) => {
                if (!missionBelongsToCurrentProject(m.mission_name)) return;
                set.add(findMissionKey(m.mission_name) || m.mission_name);
            });
        });
        return [...set].sort();
    }

    function getMissionsForView() {
        return isTotalYearView ? getMissionsForTotalView() : getMissionsForForecastYear(forecastYear);
    }

    function getMissionPlannedTotal(mission) {
        const norm = missionNormKey(mission);
        let sum = 0;
        projectForecasts.forEach((f) => {
            (f.missions || []).forEach((m) => {
                if (!missionBelongsToCurrentProject(m.mission_name)) return;
                if (missionNormKey(findMissionKey(m.mission_name) || m.mission_name) === norm) {
                    sum += parseFloat(m.days_planned) || 0;
                }
            });
        });
        return sum;
    }

    function getMissionRealizedTotal(mission) {
        const years = getYearsInData(fullRawData);
        let sum = 0;
        years.forEach((y) => { sum += getRealizedForMissionInYear(mission, y); });
        if (!years.length) sum = getRealizedForMissionInYear(mission, forecastYear);
        return sum;
    }

    function getPlannedForMissionView(mission) {
        if (isTotalYearView) return getMissionPlannedTotal(mission);
        if (manualMissionObjectives[mission] !== undefined) return manualMissionObjectives[mission];
        return 0;
    }

    /** Prévu affiché (saisi + jours reportés depuis N−1 pour le même libellé) */
    function getEffectivePlannedForMission(mission) {
        const base = getPlannedForMissionView(mission);
        if (isTotalYearView || !forecastsLoaded) return base;
        return base + getMissionUnspentFromPrev(mission);
    }

    function getRealizedForMissionView(mission) {
        if (isTotalYearView) return getMissionRealizedTotal(mission);
        return getRealizedForMissionInYear(mission, forecastYear);
    }

    function sumPlannedForMissionList(missionList) {
        return missionList.reduce((s, m) => s + (getEffectivePlannedForMission(m) || 0), 0);
    }

    function sumRealizedForMissionList(missionList) {
        return missionList.reduce((s, m) => s + getRealizedForMissionView(m), 0);
    }

    function getTotalObjectiveAllYears() {
        if (!projectForecasts.length) return 0;
        return projectForecasts.reduce((sum, f) => {
            const planned = getMissionPlannedSumForYear(f.year, projectForecasts, fullRawData, null, null);
            const carry = computeAutoCarryOver(f.year, projectForecasts, fullRawData, null, null);
            return sum + planned + carry;
        }, 0);
    }

    function getCollaboratorsForTotalView() {
        const set = new Set();
        fullRawData.forEach((r) => { if (r.person) set.add(r.person); });
        projectForecasts.forEach((f) => {
            (f.collaborators || []).forEach((c) => {
                if (collaboratorBelongsToCurrentProject(c.collaborator_name)) set.add(c.collaborator_name);
            });
        });
        return [...set].sort();
    }

    function getCollabPlannedTotal(name) {
        let sum = 0;
        projectForecasts.forEach((f) => {
            const c = (f.collaborators || []).find((x) => x.collaborator_name === name);
            if (c) sum += parseFloat(c.days_planned) || 0;
        });
        return sum;
    }

    function getCollabRealizedTotal(name) {
        return fullRawData.filter((r) => r.person === name).reduce((s, r) => s + r.days, 0);
    }

    function getCollaboratorsForDisplayYear() {
        const year = COLLAB_DISPLAY_YEAR;
        const set = new Set();
        fullRawData.forEach((r) => {
            if (!r.person) return;
            if (!r.date || r.date.getFullYear() === year) set.add(r.person);
        });
        const yearRow = projectForecasts.find((f) => f.year === year);
        if (yearRow) {
            (yearRow.collaborators || []).forEach((c) => set.add(c.collaborator_name));
        }
        if (forecastYear === year) {
            Object.keys(manualCollaboratorObjectives).forEach((p) => set.add(p));
        }
        return [...set].sort();
    }

    function updateYearContextUI() {
        if (!isTotalYearView) refreshComputedCarry();
        renderYearTabs();
        const ctx = $('forecast-year-context');
        if (ctx) {
            const saved = [...new Set(projectForecasts.map((f) => f.year))].sort((a, b) => a - b);
            const chips = [];
            if (isTotalYearView) {
                chips.push('<span class="prev-chip">Cumul toutes années</span>');
                chips.push(`<span class="prev-chip">Réalisé ${getTotalRealizedAll().toFixed(1)} j</span>`);
                if (forecastsLoaded) {
                    chips.push(`<span class="prev-chip">Prévu (toutes années) ${getTotalObjectiveAllYears().toFixed(1)} j</span>`);
                }
            } else {
                const prev = forecastYear - 1;
                chips.push(`<span class="prev-chip">Réalisé Eurécia · ${forecastYear}</span>`);
                if (carryOverDays > 0) {
                    const prevObj = getMissionPlannedSumForYear(prev, projectForecasts, fullRawData, forecastYear, manualMissionObjectives)
                        + computeAutoCarryOver(prev, projectForecasts, fullRawData, forecastYear, manualMissionObjectives);
                    const prevReal = getRealizedSumForYear(prev, fullRawData);
                    chips.push(`<span class="prev-chip prev-chip-carry" title="Prévu ${prevObj.toFixed(1)} j − réalisé ${prevReal.toFixed(1)} j en ${prev}">+${carryOverDays.toFixed(1)} j reportés (${prev})</span>`);
                }
            }
            if (saved.length) {
                chips.push(`<span class="prev-chip prev-chip-muted">Sauvé · ${saved.map((y) => escapeHtml(String(y))).join(', ')}</span>`);
            }
            ctx.innerHTML = `<div class="prev-meta-chips">${chips.join('')}</div>`;
        }
        const actionsTitle = $('actions-col-title');
        if (actionsTitle) {
            actionsTitle.textContent = isTotalYearView ? 'Actions (total)' : `Actions (${forecastYear})`;
        }
        const chartActions = $('chart-actions-title');
        if (chartActions) {
            chartActions.textContent = isTotalYearView
                ? 'Actions — avancement (total)'
                : `Actions — avancement (${forecastYear})`;
        }
        const chartCollab = $('chart-collab-title');
        if (chartCollab) {
            chartCollab.textContent = isTotalYearView
                ? 'Salariés — cumul toutes années'
                : `Salariés — réalisé / prévu (${COLLAB_DISPLAY_YEAR})`;
        }
        const collabTitle = $('collab-col-title');
        if (collabTitle) {
            collabTitle.textContent = isTotalYearView ? 'Salariés (total)' : `Salariés (${COLLAB_DISPLAY_YEAR})`;
        }
        const collabNote = $('collab-year-note');
        const collabCol = $('collab-col');
        const isCollabYear = !isTotalYearView && forecastYear === COLLAB_DISPLAY_YEAR;
        if (collabCol) collabCol.classList.toggle('collab-disabled', !isTotalYearView && !isCollabYear);
        if (collabNote) {
            if (isTotalYearView) {
                collabNote.textContent = 'Cumul des jours prévus et réalisés sur toutes les années enregistrées.';
            } else {
                collabNote.textContent = isCollabYear
                    ? 'Réalisé et prévu salariés pour l\'année en cours.'
                    : `Changez l'année sur ${COLLAB_DISPLAY_YEAR} pour saisir les prévisions salariés.`;
            }
        }
        const addBlock = $('prev-add-action');
        if (addBlock) addBlock.classList.toggle('hidden', isTotalYearView);
    }

    function detectDominantYear(data, fileName) {
        const m = fileName.match(/\b(20\d{2})\b/);
        if (m) return parseInt(m[1], 10);
        const years = data.map((r) => r.date).filter((d) => d instanceof Date && !isNaN(d)).map((d) => d.getFullYear());
        if (!years.length) return new Date().getFullYear();
        const c = {};
        years.forEach((y) => { c[y] = (c[y] || 0) + 1; });
        return parseInt(Object.entries(c).sort((a, b) => b[1] - a[1])[0][0], 10);
    }

    function guessProjectName(fileName) {
        return fileName.replace(/\.(xlsx|xls)$/i, '').replace(/^Copie de\s*/i, '').replace(/\s*\d{4}\s*$/, '').trim();
    }

    function resetAll() {
        fullRawData = [];
        missions = [];
        collaborators = [];
        forecastsLoaded = false;
        activeSlug = null;
        resetProjectState();
    }

    function resetProjectState() {
        manualTotalObjective = null;
        manualMissionObjectives = {};
        manualCollaboratorObjectives = {};
        carryOverDays = 0;
        currentProject = null;
        projectForecasts = [];
    }

    // ========== PARSING ==========
    function detectColumnMapping(keys) {
        const mapping = { nom: null, prenom: null, mission: null, days: null, date: null, objective: null };
        for (const key of keys) {
            const kl = key.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (kl === 'nom' || (kl.includes('nom') && !kl.includes('prenom'))) mapping.nom = key;
            if (kl === 'prenom' || kl.includes('prenom')) mapping.prenom = key;
            if (!mapping.mission && (kl.match(/^axe\s*\d/) || kl === 'axe' || kl.includes('mission'))) mapping.mission = key;
            if (!mapping.days && kl.includes('nb') && kl.includes('jour') && !kl.includes('charge')) mapping.days = key;
            if (!mapping.objective && (kl.includes('charge') || kl.includes('previs'))) mapping.objective = key;
            if (!mapping.date && (kl.includes('date') || kl.includes('journee'))) mapping.date = key;
        }
        return mapping;
    }

    function transformRow(row, rowIndex, colMapping) {
        const nom = String(row[colMapping.nom] || '').trim();
        const prenom = String(row[colMapping.prenom] || '').trim();
        const person = prenom && nom ? `${prenom} ${nom}` : (nom || prenom);
        const mission = String(row[colMapping.mission] || '').trim();
        const days = parseDays(row[colMapping.days]);
        const objective = parseDays(row[colMapping.objective]);
        const date = parseDate(row[colMapping.date]);
        if (!person || !mission) return null;
        if (person.toLowerCase().includes('total')) return null;
        return { person, mission, days, objective, date };
    }

    function parseDate(val) {
        if (!val) return null;
        if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
        const str = String(val).trim();
        const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (iso) {
            const d = new Date(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10));
            return isNaN(d.getTime()) ? null : d;
        }
        const parts = str.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
        if (parts) {
            let a = parseInt(parts[1], 10);
            let b = parseInt(parts[2], 10);
            let year = parseInt(parts[3], 10);
            if (year < 100) year += 2000;
            let day = a;
            let month = b - 1;
            if (a <= 12 && b > 12) {
                month = a - 1;
                day = b;
            }
            const d = new Date(year, month, day);
            return isNaN(d.getTime()) ? null : d;
        }
        return null;
    }

    function parseDays(val) {
        if (!val) return 0;
        if (typeof val === 'number') return Math.abs(val);
        const num = parseFloat(String(val).replace(',', '.'));
        return isNaN(num) ? 0 : Math.abs(num);
    }

    function extractDates() {
        const dates = fullRawData.map((r) => r.date).filter((d) => d instanceof Date && !isNaN(d));
        if (dates.length) {
            dates.sort((a, b) => a - b);
            projectStartDate = dates[0];
            projectEndDate = dates[dates.length - 1];
            $('project-start').value = projectStartDate.toISOString().split('T')[0];
            $('project-end').value = projectEndDate.toISOString().split('T')[0];
        }
    }

    // ========== CALCULS ==========
    /** Données Eurécia filtrées sur l'année des prévisions en cours d'édition */
    function getComparisonData() {
        if (isTotalYearView) return fullRawData;
        if (!forecastsLoaded) return fullRawData.filter((r) => !r.date || r.date.getFullYear() === forecastYear);
        return fullRawData.filter((r) => !r.date || r.date.getFullYear() === forecastYear);
    }

    /** Salariés : toujours l'année calendaire en cours */
    function getCollabComparisonData() {
        return fullRawData.filter((r) => !r.date || r.date.getFullYear() === COLLAB_DISPLAY_YEAR);
    }

    function getTotalRealizedAll() {
        return fullRawData.reduce((s, r) => s + r.days, 0);
    }

    function getTotalRealizedComparison() {
        return getComparisonData().reduce((s, r) => s + r.days, 0);
    }

    function getCarryOverForObjective() {
        if (isTotalYearView) return 0;
        refreshComputedCarry();
        return carryOverDays || 0;
    }

    function getTotalObjective() {
        if (!forecastsLoaded) return 0;
        if (isTotalYearView) return getTotalObjectiveAllYears();
        refreshComputedCarry();
        const yearMissions = getMissionsForForecastYear(forecastYear);
        const missionEffective = yearMissions.reduce((s, m) => s + getEffectivePlannedForMission(m), 0);
        const perMissionCarryPos = yearMissions.reduce(
            (s, m) => s + Math.max(0, getMissionCarryIntoYear(m, forecastYear)),
            0,
        );
        const globalCarry = getCarryOverForObjective();
        const orphanCarry = Math.max(0, +(globalCarry - perMissionCarryPos).toFixed(2));
        return missionEffective + orphanCarry;
    }

    function getRealizedForMission(mission) {
        return getRealizedForMissionView(mission);
    }

    function getObjectiveForMission(mission) {
        if (!forecastsLoaded) return 0;
        return getEffectivePlannedForMission(mission);
    }

    function getRealizedForCollaborator(person) {
        return getCollabComparisonData().filter((r) => r.person === person).reduce((s, r) => s + r.days, 0);
    }

    function computeMissionLabelPrefix(list) {
        if (!list.length) return '';
        let prefix = list[0];
        for (let i = 1; i < list.length; i++) {
            while (prefix && !list[i].startsWith(prefix)) prefix = prefix.slice(0, -1);
            if (!prefix) break;
        }
        return prefix.length >= 8 ? prefix.trim() : '';
    }

    function getMissionDisplayName(mission) {
        if (!missionLabelPrefix || !mission.startsWith(missionLabelPrefix)) return mission;
        return mission.slice(missionLabelPrefix.length).replace(/^[\s\-:|]+/, '').trim() || mission;
    }

    function getRealizedByCollaborator() {
        const by = {};
        fullRawData.forEach((r) => {
            if (!r.person) return;
            by[r.person] = (by[r.person] || 0) + r.days;
        });
        return Object.entries(by).map(([name, days]) => ({ name, days })).sort((a, b) => b.days - a.days);
    }

    function escapeHtml(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    }

    // ========== UI ==========
    function updateAll() {
        updateYearContextUI();
        updateHeader();
        updateStats();
        updateProgress();
        updateManualPlanningUI();
        updateCharts();
    }

    function updateStats() {
        const sd = $('stat-days');
        if (sd) sd.textContent = getTotalRealizedAll().toFixed(1);
    }

    function updateProgress() {
        const block = $('progress-block');
        const label = $('progress-label');
        if (!block || !label) return;

        if (!forecastsLoaded) {
            block.classList.add('inactive');
            return;
        }

        block.classList.remove('inactive');
        refreshComputedCarry();
        const totalRealized = getTotalRealizedComparison();
        const totalObjective = getTotalObjective();
        const percent = totalObjective > 0 ? (totalRealized / totalObjective) * 100 : 0;
        const bar = $('global-bar');
        if (bar) {
            bar.style.width = Math.min(percent, 100) + '%';
            bar.classList.toggle('over', percent > 100);
        }
        const carryHint = carryOverDays > 0 ? ` · +${carryOverDays.toFixed(1)} j reportés` : '';
        label.textContent = `${totalRealized.toFixed(1)} / ${totalObjective.toFixed(1)} j${carryHint} · ${percent.toFixed(0)} %`;
        label.classList.toggle('is-over', percent > 100);
        updateKpiStrip();
    }

    function renderMissionTotalRow(label, plannedSum, realizedSum) {
        return `<div class="prev-row prev-row-total">
            <span class="prev-label"><strong>${escapeHtml(label)}</strong></span>
            <span class="prev-total-planned mono">${plannedSum.toFixed(1)}</span>
            <span></span>
            <span class="prev-row-tag">Réalisé : ${realizedSum.toFixed(1)} j</span>
        </div>`;
    }

    function updateManualPlanningUI() {
        const yearMissions = getMissionsForView();
        const missionList = $('manual-missions-list');
        const readOnly = isTotalYearView;

        const rowsHtml = yearMissions.map((mission) => {
            const planned = getPlannedForMissionView(mission);
            const realized = getRealizedForMissionView(mission);
            const unspentPrev = getMissionUnspentFromPrev(mission);
            const isForecastOnly = !isTotalYearView && !missionHasExcelInYear(mission, forecastYear);
            const tagParts = [];
            if (!isTotalYearView && isForecastOnly && (planned > 0 || realized === 0)) {
                tagParts.push(`Fleché · ${realized.toFixed(1)} j réalisé en ${forecastYear}`);
            }
            const carryTag = formatMissionCarryTag(unspentPrev, forecastYear - 1);
            if (!isTotalYearView && carryTag) tagParts.push(carryTag);
            if (isTotalYearView) {
                tagParts.push('Σ toutes années');
            }
            const tag = tagParts.length ? `<span class="prev-row-tag">${tagParts.join(' · ')}</span>` : '';
            const removeBtn = isForecastOnly
                ? `<button type="button" class="prev-remove" data-mission-key="${encodeURIComponent(mission)}" title="Retirer cette action">×</button>`
                : '<span></span>';
            const inputVal = planned > 0 ? Number(planned).toFixed(1) : '';
            const inputCell = readOnly
                ? `<span class="prev-readonly-val mono">${inputVal || '—'}</span>`
                : `<input type="number" min="0" step="0.1" class="prev-input" value="${inputVal}" data-mission-key="${encodeURIComponent(mission)}" placeholder="0.0">`;
            return `<div class="prev-row${readOnly ? ' prev-row-readonly' : ''}">
                <span class="prev-label" title="${escapeHtml(mission)}">${escapeHtml(getMissionDisplayName(mission))}</span>
                ${inputCell}
                ${removeBtn}
                ${tag}
            </div>`;
        }).join('');

        const plannedSum = sumPlannedForMissionList(yearMissions);
        const realizedSum = sumRealizedForMissionList(yearMissions);
        const totalLabel = isTotalYearView ? 'Total toutes années' : `Total ${forecastYear}`;
        missionList.innerHTML = rowsHtml + renderMissionTotalRow(totalLabel, plannedSum, realizedSum);

        const collabNames = isTotalYearView ? getCollaboratorsForTotalView() : getCollaboratorsForDisplayYear();
        const collabList = $('manual-collaborators-list');
        const collabEditable = !isTotalYearView && forecastYear === COLLAB_DISPLAY_YEAR;
        const collabRows = collabNames.map((person) => {
            const planned = isTotalYearView
                ? getCollabPlannedTotal(person)
                : (manualCollaboratorObjectives[person] ?? 0);
            const inputVal = planned > 0 ? Number(planned).toFixed(1) : '';
            const inputCell = isTotalYearView
                ? `<span class="prev-readonly-val mono">${inputVal || '—'}</span>`
                : `<input type="number" min="0" step="0.1" class="prev-input" value="${planned !== undefined && planned !== '' ? Number(planned).toFixed(1) : ''}" data-collab-key="${encodeURIComponent(person)}" placeholder="0.0"${collabEditable ? '' : ' disabled'}>`;
            return `<div class="prev-row${isTotalYearView ? ' prev-row-readonly' : ''}">
                <span class="prev-label">${escapeHtml(person)}</span>
                ${inputCell}
                <span></span>
            </div>`;
        }).join('');
        const collabPlannedSum = collabNames.reduce((s, p) => s + (isTotalYearView ? getCollabPlannedTotal(p) : (manualCollaboratorObjectives[p] || 0)), 0);
        const collabRealizedSum = collabNames.reduce((s, p) => s + (isTotalYearView ? getCollabRealizedTotal(p) : getRealizedForCollaborator(p)), 0);
        const collabTotalLabel = isTotalYearView ? 'Total toutes années' : `Total ${forecastYear}`;
        collabList.innerHTML = collabRows + (collabNames.length ? renderMissionTotalRow(collabTotalLabel, collabPlannedSum, collabRealizedSum) : '');

        missionList.querySelectorAll('input[data-mission-key]').forEach((input) => {
            input.addEventListener('change', (e) => {
                const key = decodeURIComponent(e.target.dataset.missionKey);
                const value = parseDays(e.target.value);
                if (value > 0) manualMissionObjectives[key] = value;
                else delete manualMissionObjectives[key];
                refreshComputedCarry();
                if (forecastsLoaded) updateHeader();
                updateProgress();
                updateMissionTotalsInList();
                updateYearContextUI();
                updateCharts();
            });
        });
        missionList.querySelectorAll('.prev-remove').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = decodeURIComponent(btn.dataset.missionKey);
                if (!confirm(`Retirer l'action « ${getMissionDisplayName(key)} » pour ${forecastYear} ?`)) return;
                removeCustomMission(key);
            });
        });

        collabList.querySelectorAll('input[data-collab-key]').forEach((input) => {
            input.addEventListener('change', (e) => {
                const key = decodeURIComponent(e.target.dataset.collabKey);
                const value = parseDays(e.target.value);
                if (value > 0) manualCollaboratorObjectives[key] = value;
                else delete manualCollaboratorObjectives[key];
            });
        });
    }

    function getChartBase() {
        return {
            chart: {
                background: 'transparent',
                fontFamily: 'IBM Plex Sans, sans-serif',
                foreColor: '#8b9cb3',
                toolbar: { show: false },
                animations: { enabled: true, easing: 'easeinout', speed: 650 },
            },
            grid: {
                borderColor: '#243044',
                strokeDashArray: 4,
                padding: { left: 4, right: 20, top: 0, bottom: 0 },
            },
            tooltip: { theme: 'dark' },
            legend: {
                position: 'top',
                horizontalAlign: 'right',
                labels: { colors: '#cbd5e1' },
                fontSize: '13px',
                fontWeight: 500,
                markers: { width: 10, height: 10, radius: 3 },
            },
        };
    }

    function truncateLabel(s, max = 40) {
        const t = String(s);
        return t.length > max ? `${t.slice(0, max)}…` : t;
    }

    function updateMissionTotalsInList() {
        const list = $('manual-missions-list');
        if (!list) return;
        const missions = getMissionsForView();
        const totalRow = list.querySelector('.prev-row-total');
        if (!totalRow) return;
        const label = isTotalYearView ? 'Total toutes années' : `Total ${forecastYear}`;
        totalRow.querySelector('.prev-label strong').textContent = label;
        totalRow.querySelector('.prev-total-planned').textContent = sumPlannedForMissionList(missions).toFixed(1);
        const tag = totalRow.querySelector('.prev-row-tag');
        if (tag) tag.textContent = `Réalisé : ${sumRealizedForMissionList(missions).toFixed(1)} j`;
    }

    function buildMissionDaysRows() {
        return getMissionsForView()
            .map((m) => ({
                mission: m,
                label: getMissionDisplayName(m),
                realized: forecastsLoaded ? getRealizedForMission(m) : getRealizedForMissionView(m),
                planned: forecastsLoaded ? getObjectiveForMission(m) : 0,
            }))
            .filter((d) => d.realized > 0 || d.planned > 0)
            .sort((a, b) => Math.max(b.planned, b.realized) - Math.max(a.planned, a.realized));
    }

    function buildCollabDaysRows() {
        const names = isTotalYearView ? getCollaboratorsForTotalView() : getCollaboratorsForDisplayYear();
        const yearRow = projectForecasts.find((f) => f.year === COLLAB_DISPLAY_YEAR);
        return names
            .map((name) => ({
                name,
                realized: isTotalYearView ? getCollabRealizedTotal(name) : getRealizedForCollaborator(name),
                planned: (() => {
                    if (!forecastsLoaded) return 0;
                    if (isTotalYearView) return getCollabPlannedTotal(name);
                    if (manualCollaboratorObjectives[name] !== undefined) {
                        return manualCollaboratorObjectives[name];
                    }
                    const c = (yearRow?.collaborators || []).find((x) => x.collaborator_name === name);
                    return c ? parseFloat(c.days_planned) || 0 : 0;
                })(),
            }))
            .filter((d) => d.realized > 0 || d.planned > 0)
            .sort((a, b) => Math.max(b.planned, b.realized) - Math.max(a.planned, a.realized))
            .slice(0, 12);
    }

    function daysTooltipHtml(rows) {
        return function ({ dataPointIndex }) {
            const d = rows[dataPointIndex];
            if (!d) return '';
            const label = escapeHtml(d.label || d.name || '');
            const realized = d.realized != null ? d.realized : 0;
            const planned = d.planned != null ? d.planned : 0;
            const unspentPrev =
                d.mission && forecastsLoaded && !isTotalYearView ? getMissionUnspentFromPrev(d.mission) : 0;
            const plannedBase = planned - unspentPrev;
            const pct = planned > 0 ? ((realized / planned) * 100).toFixed(0) : '—';
            const carryDetail =
                Math.abs(unspentPrev) >= 0.001
                    ? `<div class="chart-tip-row chart-tip-sub"><span class="dot planned"></span> dont <b>${unspentPrev > 0 ? '+' : ''}${unspentPrev.toFixed(1)} j</b> reportés depuis ${forecastYear - 1}</div>`
                    : '';
            const saisiLine =
                Math.abs(unspentPrev) >= 0.001
                    ? `<div class="chart-tip-row chart-tip-sub"><span class="dot planned"></span> Prévu saisi <b>${plannedBase.toFixed(1)} j</b></div>`
                    : '';
            return `<div class="chart-tip">
                <div class="chart-tip-title">${label}</div>
                <div class="chart-tip-row"><span class="dot realized"></span> Réalisé <b>${realized.toFixed(1)} j</b></div>
                <div class="chart-tip-row"><span class="dot planned"></span> Prévu <b>${planned.toFixed(1)} j</b></div>
                ${saisiLine}
                ${carryDetail}
                ${planned > 0 ? `<div class="chart-tip-pct">${pct} %</div>` : ''}
            </div>`;
        };
    }

    /** Barres horizontales % (comme avant) + infobulle jours réalisé / prévu */
    function renderProgressBarsChart(el, rows, chartKey) {
        if (!el) return;
        el.innerHTML = '';
        if (!rows.length) {
            el.innerHTML = '<p class="chart-empty">—</p>';
            return;
        }

        const base = getChartBase();
        const labelKey = rows[0].label !== undefined ? 'label' : 'name';

        let data = rows.map((d) => {
            const realized = d.realized || 0;
            const planned = d.planned || 0;
            const percent = planned > 0 ? (realized / planned) * 100 : (realized > 0 ? 100 : 0);
            const percentRounded = +percent.toFixed(1);
            return {
                label: d[labelKey],
                realized,
                planned,
                percent: percentRounded,
                percentBar: Math.max(0, Math.min(percentRounded, 100)),
                isOver: percentRounded > 100,
            };
        });

        const usePercent = forecastsLoaded && data.some((d) => d.planned > 0);

        if (!usePercent) {
            data = data
                .filter((d) => d.realized > 0)
                .sort((a, b) => b.realized - a.realized);
            const maxR = Math.max(...data.map((d) => d.realized), 1);
            charts[chartKey] = new ApexCharts(el, {
                ...base,
                series: [{ name: 'Réalisé', data: data.map((d) => +d.realized.toFixed(1)) }],
                colors: ['#22d3ee'],
                chart: { ...base.chart, type: 'bar', height: Math.max(360, data.length * 40) },
                plotOptions: { bar: { horizontal: true, borderRadius: 6, barHeight: '72%' } },
                dataLabels: {
                    enabled: true,
                    formatter: (v) => `${Number(v).toFixed(1)} j`,
                    style: { colors: ['#fff'], fontSize: '11px', fontWeight: 600 },
                },
                xaxis: {
                    categories: data.map((d) => d.label),
                    max: Math.ceil(maxR * 1.12),
                    labels: { style: { colors: '#e8edf4', fontSize: '11px' } },
                },
                yaxis: { labels: { style: { colors: '#8b9cb3', fontSize: '11px' } } },
                tooltip: { custom: daysTooltipHtml(data) },
                legend: { show: false },
            });
            charts[chartKey].render();
            return;
        }

        data = data
            .filter((d) => d.realized > 0 || d.planned > 0)
            .sort((a, b) => b.percent - a.percent);

        const tipData = data;

        charts[chartKey] = new ApexCharts(el, {
            ...base,
            series: [{ name: 'Avancement', data: data.map((d) => d.percentBar) }],
            colors: data.map((d) => (d.isOver ? '#f87171' : '#22d3ee')),
            chart: { ...base.chart, type: 'bar', height: Math.max(400, data.length * 42) },
            plotOptions: {
                bar: {
                    horizontal: true,
                    borderRadius: 6,
                    barHeight: '72%',
                    distributed: true,
                    dataLabels: {
                        position: 'right',
                        hideOverflowingLabels: false,
                    },
                },
            },
            dataLabels: {
                enabled: true,
                formatter(_val, opts) {
                    const row = data[opts.dataPointIndex];
                    return row ? `${Math.round(row.percent)} %` : '';
                },
                style: { colors: ['#fff'], fontSize: '11px', fontWeight: 600 },
            },
            xaxis: {
                categories: data.map((d) => d.label),
                min: 0,
                max: 100,
                tickAmount: 5,
                labels: {
                    formatter: (v) => `${Math.round(Number(v))} %`,
                    style: { colors: '#8b9cb3', fontSize: '11px' },
                },
                axisBorder: { show: true, color: '#243044' },
                axisTicks: { show: false },
            },
            yaxis: {
                labels: {
                    maxWidth: 220,
                    style: { colors: '#e8edf4', fontSize: '11px' },
                },
            },
            grid: {
                ...base.grid,
                xaxis: { lines: { show: true } },
                padding: { left: 8, right: 48, top: 0, bottom: 0 },
            },
            tooltip: { custom: daysTooltipHtml(tipData) },
            legend: { show: false },
        });
        charts[chartKey].render();
    }

    function renderTimelineInto(el, key) {
        if (!el || !projectStartDate || !projectEndDate) return;
        const byDate = {};
        fullRawData.forEach((r) => {
            if (r.date) {
                const k = r.date.toISOString().split('T')[0];
                byDate[k] = (byDate[k] || 0) + r.days;
            }
        });
        const dateData = Object.entries(byDate).sort((a, b) => a[0].localeCompare(b[0]));
        if (!dateData.length) return;

        let cum = 0;
        const cumData = dateData.map((d) => {
            cum += d[1];
            return { x: new Date(d[0]).getTime(), y: +cum.toFixed(1) };
        });
        if (cumData[0]?.x > projectStartDate.getTime()) {
            cumData.unshift({ x: projectStartDate.getTime(), y: 0 });
        }

        charts[key] = new ApexCharts(el, {
            ...getChartBase(),
            series: [{ name: 'Cumul', data: cumData }],
            colors: ['#22d3ee'],
            chart: { ...getChartBase().chart, type: 'area', height: 300, sparkline: { enabled: false } },
            stroke: { curve: 'smooth', width: 2.5, colors: ['#22d3ee'] },
            fill: {
                type: 'gradient',
                gradient: {
                    shade: 'dark',
                    type: 'vertical',
                    shadeIntensity: 0.4,
                    opacityFrom: 0.45,
                    opacityTo: 0.02,
                    stops: [0, 90, 100],
                },
            },
            xaxis: {
                type: 'datetime',
                min: projectStartDate.getTime(),
                max: projectEndDate.getTime(),
                labels: { style: { colors: '#8b9cb3' } },
            },
            yaxis: {
                labels: { formatter: (v) => `${v.toFixed(0)} j`, style: { colors: '#8b9cb3' } },
            },
            legend: { show: false },
        });
        charts[key].render();
    }

    function updateCharts() {
        Object.keys(charts).forEach((k) => { if (charts[k]?.destroy) charts[k].destroy(); });
        charts = {};

        const base = getChartBase();
        const missionRows = buildMissionDaysRows();
        const collabRows = buildCollabDaysRows();

        const completionEl = $('chart-completion');
        if (completionEl) {
            completionEl.innerHTML = '';
            if (missionRows.length) {
                renderProgressBarsChart(completionEl, missionRows, 'completion');
            } else {
                completionEl.innerHTML = '<p class="chart-empty">Aucune donnée mission</p>';
            }
        }

        const pieData = getMissionsForView()
            .map((m) => ({
                label: getMissionDisplayName(m),
                value: getRealizedForMissionView(m),
            }))
            .filter((d) => d.value > 0)
            .sort((a, b) => b.value - a.value)
            .slice(0, 8);

        const pieEl = $('chart-missions-pie');
        if (pieEl && pieData.length) {
            pieEl.innerHTML = '';
            charts.missionsPie = new ApexCharts(pieEl, {
                ...base,
                series: pieData.map((d) => +d.value.toFixed(1)),
                labels: pieData.map((d) => d.label),
                colors: ['#22d3ee', '#38bdf8', '#818cf8', '#a78bfa', '#34d399', '#fbbf24', '#fb923c', '#f472b6'],
                chart: { ...base.chart, type: 'donut', height: 340 },
                plotOptions: {
                    pie: {
                        donut: {
                            size: '62%',
                            labels: {
                                show: true,
                                name: { color: '#8b9cb3' },
                                value: { color: '#e8edf4', fontSize: '22px', fontWeight: 600, formatter: (v) => `${v} j` },
                                total: {
                                    show: true,
                                    label: 'Total',
                                    color: '#8b9cb3',
                                    formatter: (w) => `${w.globals.seriesTotals.reduce((a, b) => a + b, 0).toFixed(1)} j`,
                                },
                            },
                        },
                    },
                },
                dataLabels: { enabled: false },
                legend: { position: 'bottom', fontSize: '11px', labels: { colors: '#94a3b8' } },
                stroke: { width: 2, colors: ['#121a28'] },
            });
            charts.missionsPie.render();
        }

        const collabEl = $('chart-collaborators');
        if (collabEl && collabRows.length) {
            renderProgressBarsChart(collabEl, collabRows, 'collaborators');
        } else if (collabEl) {
            collabEl.innerHTML = '<p class="chart-empty">—</p>';
        }

        renderTimelineInto($('chart-timeline-inline'), 'timelineInline');
    }
})();
