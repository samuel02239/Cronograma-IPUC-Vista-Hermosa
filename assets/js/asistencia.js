/* IPUC Vista Hermosa · Panel de asistencia
   Poblaciones y conceptos configurables (attendanceConfig) y registros por culto (attendance). */
(function () {
  'use strict';

  const { db, MONTHS, WEEKDAYS, $, toKey, parseKey, todayKey, esc, norm, cap, fmtNum,
          toast, openModal, closeModal, confirmBox } = VH;
  const ref = db.ref('attendance');
  const cfgRef = db.ref('attendanceConfig');

  /* ---------- Valores iniciales ---------- */
  const MAX_GROUPS = 8; // un color validado de la paleta por población
  const LEGACY_KEYS = ['caballeros', 'damas', 'adolescentes', 'ninos', 'visitas'];
  const DEFAULT_GROUPS = [
    { id: 'caballeros', name: 'Caballeros' },
    { id: 'damas', name: 'Damas' },
    { id: 'adolescentes', name: 'Adolescentes' },
    { id: 'ninos', name: 'Niños' },
    { id: 'visitas', name: 'Visitas' }
  ];
  const DEFAULT_CONCEPTS = ['Culto de oración', 'Damas Dorcas', 'Culto de caballeros', 'Culto de jóvenes', 'Escuela dominical', 'Escuela dominical familiar', 'Escuela dominical misionera', 'Culto evangelístico'];
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const PERIODS = ['month', '3m', 'year', 'all', 'custom'];

  function defaultConfig() {
    const groups = {};
    DEFAULT_GROUPS.forEach((g, i) => { groups[g.id] = { id: g.id, name: g.name, slot: i + 1, active: true, order: i }; });
    const concepts = {};
    DEFAULT_CONCEPTS.forEach((n, i) => { const id = 'c' + (i + 1); concepts[id] = { id: id, name: n, order: i }; });
    return { groups: groups, concepts: concepts };
  }
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const newId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- Estado ---------- */
  let records = [];
  let loaded = false;
  let cfgLoaded = false;
  let listening = false;
  let config = defaultConfig();
  let configSaved = false;
  let draft = clone(config);
  let dirty = false;
  let view = location.hash === '#configuracion' ? 'config' : 'panel';
  let editingId = null;
  let formCols = [];
  const charts = {};
  const state = { period: localStorage.getItem('vh_att_period') || 'month', from: '', to: '', service: '' };
  if (!PERIODS.includes(state.period) || state.period === 'custom') state.period = 'month';

  /* ---------- Utilidades ---------- */
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const num = (v) => { const n = parseInt(v, 10); return isNaN(n) || n < 0 ? 0 : n; };
  const avgOf = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  const byOrder = (a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name), 'es');
  function fmtShort(k) { const d = parseKey(k); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3).toLowerCase(); }
  function fmtMed(k) { const d = parseKey(k); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3).toLowerCase() + ' ' + d.getFullYear(); }
  function weekday(k) { return WEEKDAYS[parseKey(k).getDay()]; }
  function fmtAvg(n) { return n >= 100 ? fmtNum(n) : (Math.round(n * 10) / 10).toLocaleString('es-CO'); }
  function pctTxt(n) { return (Math.round(n * 10) / 10).toLocaleString('es-CO') + '%'; }
  function sortAsc(list) { return list.slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.service).localeCompare(String(b.service))); }
  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  /* ---------- Poblaciones y conceptos ---------- */
  function groupList(cfg, withDeleted) {
    return Object.values((cfg || config).groups || {}).filter((g) => withDeleted || !g.deleted).sort(byOrder);
  }
  function activeGroups() { return groupList(config).filter((g) => g.active); }
  function conceptList(cfg) { return Object.values((cfg || config).concepts || {}).sort(byOrder); }
  function colorVar(g) { return g.deleted || !g.slot ? '--s-other' : '--s' + g.slot; }
  function colorOf(g) { return cssVar(colorVar(g)); }
  function freeSlot(cfg) {
    const used = new Set(groupList(cfg).map((g) => g.slot));
    for (let i = 1; i <= MAX_GROUPS; i++) if (!used.has(i)) return i;
    return null;
  }
  const countOf = (r, gid) => num(r.counts && r.counts[gid]);
  const totalOf = (r) => Object.keys(r.counts || {}).reduce((s, k) => s + num(r.counts[k]), 0);

  function normalizeRecord(r) {
    if (!r.counts || typeof r.counts !== 'object') {
      r.counts = {};
      LEGACY_KEYS.forEach((k) => { if (r[k] != null) r.counts[k] = num(r[k]); });
    }
    r.total = totalOf(r);
    return r;
  }

  /* Poblaciones que se muestran en el análisis: las activas + cualquiera con datos en el periodo */
  function colsFor(list) {
    const withData = new Set();
    list.forEach((r) => Object.keys(r.counts).forEach((k) => { if (num(r.counts[k])) withData.add(k); }));
    const cols = groupList(config, true).filter((g) => (!g.deleted && g.active) || withData.has(g.id));
    withData.forEach((k) => {
      if (config.groups[k]) return;
      const named = list.find((r) => r.groupNames && r.groupNames[k]);
      cols.push({ id: k, name: named ? named.groupNames[k] : k, deleted: true, order: 999 });
    });
    return cols;
  }

  /* ---------- Periodos ---------- */
  function rangeFor(p) {
    const t = new Date();
    const y = t.getFullYear(), m = t.getMonth();
    if (p === 'month') return { from: toKey(new Date(y, m, 1)), to: toKey(new Date(y, m + 1, 0)) };
    if (p === '3m') return { from: toKey(new Date(y, m - 2, 1)), to: toKey(new Date(y, m + 1, 0)) };
    if (p === 'year') return { from: y + '-01-01', to: y + '-12-31' };
    if (p === 'custom') return { from: state.from || '0000-01-01', to: state.to || '9999-12-31' };
    return { from: '0000-01-01', to: '9999-12-31' };
  }
  function prevRange(p) {
    const t = new Date();
    const y = t.getFullYear(), m = t.getMonth();
    if (p === 'month') return { from: toKey(new Date(y, m - 1, 1)), to: toKey(new Date(y, m, 0)), label: 'el mes anterior' };
    if (p === '3m') return { from: toKey(new Date(y, m - 5, 1)), to: toKey(new Date(y, m - 2, 0)), label: 'los 3 meses anteriores' };
    if (p === 'year') return { from: (y - 1) + '-01-01', to: (y - 1) + '-12-31', label: 'el año anterior' };
    if (p === 'custom' && state.from && state.to && state.from <= state.to) {
      const f = parseKey(state.from);
      const len = Math.round((parseKey(state.to) - f) / 86400000) + 1;
      return { from: toKey(new Date(f.getFullYear(), f.getMonth(), f.getDate() - len)), to: toKey(new Date(f.getFullYear(), f.getMonth(), f.getDate() - 1)), label: 'el periodo anterior' };
    }
    return null;
  }
  function matchService(x) { return !state.service || norm(x.service) === norm(state.service); }
  function inRange(r) { return records.filter((x) => x.date >= r.from && x.date <= r.to && matchService(x)); }

  /* =========================================================
     Acceso
     ========================================================= */
  function askLogin() {
    VH.askLogin({
      title: 'Panel de asistencia',
      subtitle: 'Ingresa la contraseña de asistencia o la de administración general.',
      onSuccess: (role) => { toast('Bienvenido · ' + VH.ROLE_LABEL[role], 'info'); syncAccess(); }
    });
  }

  function syncAccess() {
    const ok = VH.can('asistencia');
    $('gate').hidden = ok;
    $('app').hidden = !ok;
    $('logoutBtn').hidden = !ok;
    VH.renderNav('asistencia');
    if (ok) {
      $('roleNote').textContent = 'Sesión activa: ' + VH.ROLE_LABEL[VH.getRole()];
      startData();
      renderAll();
    } else {
      stopData();
      askLogin();
    }
  }

  $('gateLogin').addEventListener('click', askLogin);
  $('logoutBtn').addEventListener('click', async () => {
    if (dirty && !(await confirmBox('Cambios sin guardar', 'Tienes cambios de configuración sin guardar. Si sales se perderán.', 'Salir sin guardar'))) return;
    dirty = false;
    VH.setRole(null);
    toast('Sesión cerrada', 'info');
    syncAccess();
  });

  function startData() {
    if (listening) return;
    listening = true;
    cfgRef.on('value', (snap) => {
      const v = snap.val();
      configSaved = !!(v && v.groups && v.concepts);
      config = configSaved ? { groups: v.groups || {}, concepts: v.concepts || {} } : defaultConfig();
      cfgLoaded = true;
      if (!dirty) draft = clone(config);
      renderAll();
    }, (err) => { console.error(err); toast('No se pudo cargar la configuración', 'err'); });
    ref.on('value', (snap) => {
      const data = snap.val() || {};
      records = Object.keys(data)
        .map((k) => normalizeRecord(Object.assign({}, data[k], { id: k })))
        .filter((r) => typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
      loaded = true;
      renderAll();
    }, (err) => {
      console.error(err);
      $('loadingA').innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="font-size:1.6rem;color:var(--danger)"></i>No se pudieron cargar los registros. Revisa tu conexión.';
    });
  }
  function stopData() {
    if (listening) { ref.off(); cfgRef.off(); }
    listening = false;
    loaded = cfgLoaded = false;
    records = [];
    destroyCharts();
  }
  function destroyCharts() { Object.keys(charts).forEach((k) => { charts[k].destroy(); delete charts[k]; }); }

  /* =========================================================
     Apartados (Análisis / Configuración)
     ========================================================= */
  function renderAll() {
    if (!VH.can('asistencia')) return;
    document.querySelectorAll('.subtabs button').forEach((b) => {
      const on = b.dataset.view === view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('viewPanel').hidden = view !== 'panel';
    $('viewConfig').hidden = view !== 'config';
    $('saveBar').hidden = !(dirty && view === 'config');
    if (view === 'config') renderConfig(); else render();
  }

  async function setView(v) {
    if (v === view) return;
    if (view === 'config' && dirty) {
      const ok = await confirmBox('Cambios sin guardar', 'Tienes cambios de configuración sin guardar. ¿Deseas descartarlos?', 'Descartar');
      if (!ok) return;
      dirty = false;
      draft = clone(config);
    }
    view = v;
    history.replaceState(null, '', v === 'config' ? '#configuracion' : location.pathname + location.search);
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.querySelectorAll('.subtabs button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-goto-config]')) {
      if (!$('attModal').hidden) closeModal('attModal');
      setView('config');
    }
  });

  /* =========================================================
     Análisis
     ========================================================= */
  function render() {
    if (!loaded || !cfgLoaded) return;
    $('loadingA').hidden = true;
    renderServiceOptions();
    document.querySelectorAll('#periodSeg button').forEach((b) => b.classList.toggle('active', b.dataset.period === state.period));
    $('customRange').hidden = state.period !== 'custom';
    $('setupBanner').hidden = configSaved;

    if (!records.length) {
      $('emptyAll').hidden = false;
      $('dash').hidden = true;
      $('rangeLabel').textContent = '';
      destroyCharts();
      return;
    }
    $('emptyAll').hidden = true;
    $('dash').hidden = false;

    const r = rangeFor(state.period);
    const list = sortAsc(inRange(r));
    const fromTxt = r.from > '0001' ? fmtMed(r.from) : (list[0] ? fmtMed(list[0].date) : '…');
    const toTxt = r.to < '9000' ? fmtMed(r.to) : 'hoy';
    $('rangeLabel').innerHTML = '<i class="fa-regular fa-calendar"></i> ' +
      esc(state.period === 'all' ? 'Todo el historial' : fromTxt + ' – ' + toTxt) +
      ' · ' + list.length + ' culto' + (list.length === 1 ? '' : 's');

    const cols = colsFor(list);
    renderKpis(list, cols);
    const has = list.length > 0;
    $('emptyRange').hidden = has;
    $('charts').hidden = !has;
    document.querySelector('.table-card').hidden = !has;
    if (!has) { destroyCharts(); return; }

    Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
    Chart.defaults.color = cssVar('--muted');
    renderFlow(list, cols);
    renderWeek(list);
    renderMix(list, cols);
    renderMonthly(list);
    renderServices(list);
    renderTable(list, cols);
  }

  function renderServiceOptions() {
    const seen = new Map();
    conceptList().forEach((c) => seen.set(norm(c.name), c.name));
    records.forEach((r) => { const v = String(r.service || '').trim(); if (v && !seen.has(norm(v))) seen.set(norm(v), v); });
    const names = [...seen.values()];
    const sel = $('fService');
    sel.innerHTML = '<option value="">Todos los conceptos</option>' + names.map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join('');
    const hit = names.find((s) => norm(s) === norm(state.service));
    if (hit) sel.value = hit; else { sel.value = ''; state.service = ''; }
  }

  /* ---------- KPIs ---------- */
  function renderKpis(list, cols) {
    const n = list.length;
    const tot = list.reduce((s, r) => s + r.total, 0);
    const avg = n ? tot / n : 0;
    $('kAvg').textContent = n ? fmtAvg(avg) : '–';
    $('kCount').textContent = fmtNum(n);
    $('kCountSub').textContent = n ? 'Último: ' + cap(weekday(list[n - 1].date)) + ' ' + fmtShort(list[n - 1].date) : 'Sin cultos en el periodo';
    $('kTotal').textContent = fmtNum(tot);

    const max = list.reduce((b, r) => (!b || r.total > b.total ? r : b), null);
    $('kMax').textContent = max ? fmtNum(max.total) : '–';
    $('kMaxSub').textContent = max ? cap(weekday(max.date)) + ' ' + fmtShort(max.date) + ' · ' + (max.service || '') : '';

    // Visitas si existe esa población; si no, la población más numerosa
    const vis = cols.find((g) => g.id === 'visitas' && !g.deleted);
    if (vis) {
      const v = list.reduce((s, r) => s + countOf(r, 'visitas'), 0);
      $('kVisLabel').textContent = vis.name;
      $('kVis').textContent = fmtNum(v);
      $('kVisSub').textContent = tot ? pctTxt(v / tot * 100) + ' del total · ' + fmtAvg(v / n) + ' por culto' : '';
    } else {
      const sums = cols.map((g) => ({ g: g, s: list.reduce((a, r) => a + countOf(r, g.id), 0) })).sort((a, b) => b.s - a.s);
      $('kVisLabel').textContent = 'Población más numerosa';
      $('kVis').textContent = sums[0] && sums[0].s ? sums[0].g.name : '–';
      $('kVisSub').textContent = sums[0] && tot ? pctTxt(sums[0].s / tot * 100) + ' del total' : '';
    }

    const pr = prevRange(state.period);
    const el = $('kAvgDelta');
    if (!n) { el.textContent = 'Sin cultos registrados en el periodo'; return; }
    if (!pr) { el.textContent = 'personas por culto'; return; }
    const prev = records.filter((x) => x.date >= pr.from && x.date <= pr.to && matchService(x));
    if (!prev.length) { el.textContent = 'personas por culto · sin datos de ' + pr.label + ' para comparar'; return; }
    const pavg = avgOf(prev.map((x) => x.total));
    const pct = pavg ? (avg - pavg) / pavg * 100 : 0;
    const dir = Math.abs(pct) < 0.5 ? 'flat' : pct > 0 ? 'up' : 'down';
    const icon = dir === 'up' ? 'fa-arrow-trend-up' : dir === 'down' ? 'fa-arrow-trend-down' : 'fa-minus';
    const word = dir === 'up' ? 'Sube' : dir === 'down' ? 'Baja' : 'Igual';
    el.innerHTML = '<span class="delta ' + dir + '"><i class="fa-solid ' + icon + '"></i>' + word + ' ' + (dir === 'flat' ? '' : pctTxt(Math.abs(pct))) + '</span> vs ' + esc(pr.label) + ' (' + fmtAvg(pavg) + ')';
  }

  /* ---------- Gráficas ---------- */
  function tooltip(extra) {
    return Object.assign({
      backgroundColor: '#0F1B33', titleColor: '#fff', bodyColor: '#E7EDF8', footerColor: '#fff',
      borderColor: 'rgba(255,255,255,.12)', borderWidth: 1,
      padding: 12, cornerRadius: 10, boxPadding: 6, boxWidth: 10, boxHeight: 10, usePointStyle: true,
      titleFont: { weight: '700' }, footerFont: { weight: '800' }
    }, extra || {});
  }
  function axes(stacked, horizontal) {
    const grid = cssVar('--border');
    const valueAxis = { stacked: stacked, beginAtZero: true, grid: { color: grid, drawTicks: false }, border: { display: false }, ticks: { precision: 0, padding: 8 } };
    const catAxis = { stacked: stacked, grid: { display: false }, border: { color: grid }, ticks: { autoSkip: true, maxRotation: 0, padding: 6 } };
    return horizontal ? { x: valueAxis, y: catAxis } : { x: catAxis, y: valueAxis };
  }
  const valueLabels = {
    id: 'valueLabels',
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || !opts.enabled) return;
      const ctx = chart.ctx;
      const horiz = chart.options.indexAxis === 'y';
      ctx.save();
      ctx.fillStyle = opts.color;
      ctx.font = "700 12px 'Plus Jakarta Sans', system-ui, sans-serif";
      chart.getDatasetMeta(0).data.forEach((bar, i) => {
        const v = chart.data.datasets[0].data[i];
        if (v == null) return;
        const txt = fmtAvg(v);
        if (horiz) { ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bar.x + 8, bar.y); }
        else { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(txt, bar.x, bar.y - 6); }
      });
      ctx.restore();
    }
  };
  function draw(id, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($(id), cfg);
  }
  function legendHtml(cols) {
    return cols.map((g) => '<span><i style="--c:var(' + colorVar(g) + ')"></i>' + esc(g.name) + '</span>').join('');
  }

  function renderFlow(list, cols) {
    $('legendFlow').innerHTML = legendHtml(cols);
    const surface = cssVar('--surface');
    draw('chFlow', {
      type: 'bar',
      data: {
        labels: list.map((r) => fmtShort(r.date)),
        datasets: cols.map((g) => ({
          label: g.name,
          data: list.map((r) => countOf(r, g.id)),
          backgroundColor: colorOf(g),
          hoverBackgroundColor: colorOf(g),
          borderColor: surface,
          borderWidth: { top: 2, right: 0, bottom: 0, left: 0 },
          borderRadius: 4,
          borderSkipped: 'start',
          maxBarThickness: 24,
          categoryPercentage: 0.7,
          barPercentage: 0.9
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: tooltip({
            callbacks: {
              title: (items) => { const r = list[items[0].dataIndex]; return cap(weekday(r.date)) + ' ' + fmtMed(r.date) + ' · ' + (r.service || ''); },
              label: (c) => ' ' + c.dataset.label + ': ' + fmtNum(c.raw),
              footer: (items) => 'Total: ' + fmtNum(list[items[0].dataIndex].total) + ' personas'
            }
          })
        },
        scales: axes(true, false)
      }
    });
  }

  function renderWeek(list) {
    const by = {};
    list.forEach((r) => { const wd = parseKey(r.date).getDay(); (by[wd] = by[wd] || []).push(r.total); });
    const days = WEEK_ORDER.filter((d) => by[d]);
    const data = days.map((d) => avgOf(by[d]));
    draw('chWeek', {
      type: 'bar',
      data: {
        labels: days.map((d) => cap(WEEKDAYS[d])),
        datasets: [{ label: 'Promedio por culto', data: data, backgroundColor: cssVar('--s1'), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 24 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        layout: { padding: { top: 22 } },
        plugins: {
          legend: { display: false },
          valueLabels: { enabled: true, color: cssVar('--text') },
          tooltip: tooltip({
            displayColors: false,
            callbacks: {
              label: (c) => 'Promedio: ' + fmtAvg(c.raw) + ' personas',
              afterLabel: (c) => { const n = by[days[c.dataIndex]].length; return n + ' culto' + (n === 1 ? '' : 's') + ' registrado' + (n === 1 ? '' : 's'); }
            }
          })
        },
        scales: axes(false, false)
      },
      plugins: [valueLabels]
    });
    const ins = $('weekInsight');
    if (!days.length) { ins.innerHTML = ''; return; }
    let bi = 0;
    data.forEach((v, i) => { if (v > data[bi]) bi = i; });
    let txt = '<i class="fa-solid fa-lightbulb"></i>El día con más asistencia es el <strong>' + WEEKDAYS[days[bi]] + '</strong>, con ' + fmtAvg(data[bi]) + ' personas por culto en promedio';
    if (days.length > 1) {
      let wi = 0;
      data.forEach((v, i) => { if (v < data[wi]) wi = i; });
      txt += '. El de menor asistencia es el <strong>' + WEEKDAYS[days[wi]] + '</strong> (' + fmtAvg(data[wi]) + ')';
    }
    ins.innerHTML = txt + '.';
  }

  function renderMix(list, cols) {
    const n = list.length;
    const totals = cols.map((g) => list.reduce((s, r) => s + countOf(r, g.id), 0));
    const sum = totals.reduce((a, b) => a + b, 0) || 1;
    const lightMode = !VH.isDark();
    const bar = $('segBar');
    bar.setAttribute('aria-label', 'Composición: ' + cols.map((g, i) => g.name + ' ' + Math.round(totals[i] / sum * 100) + '%').join(', '));
    bar.innerHTML = cols.map((g, i) => {
      if (!totals[i]) return '';
      const pct = totals[i] / sum * 100;
      const label = pct >= 9 ? Math.round(pct) + '%' : '';
      const ink = g.slot === 4 && !g.deleted && lightMode ? 'dark-ink' : '';
      return '<div class="' + ink + '" style="--c:var(' + colorVar(g) + ');flex:' + totals[i] + ' 1 0" title="' + esc(g.name + ': ' + fmtNum(totals[i]) + ' (' + Math.round(pct) + '%)') + '">' + label + '</div>';
    }).join('');
    $('legendMix').innerHTML = legendHtml(cols);
    $('mixTable').querySelector('tbody').innerHTML = cols.map((g, i) =>
      '<tr><td><span class="key" style="--c:var(' + colorVar(g) + ')"></span>' + esc(g.name) + (g.deleted ? ' <small style="color:var(--muted)">(eliminada)</small>' : '') + '</td><td>' + fmtNum(totals[i]) + '</td><td>' + fmtAvg(n ? totals[i] / n : 0) + '</td><td>' + pctTxt(totals[i] / sum * 100) + '</td></tr>'
    ).join('');
  }

  function renderMonthly(list) {
    const by = {};
    list.forEach((r) => { const k = r.date.slice(0, 7); (by[k] = by[k] || []).push(r.total); });
    const keys = Object.keys(by).sort();
    const enough = keys.length >= 2;
    $('monthNote').hidden = enough;
    $('chMonth').parentElement.hidden = !enough;
    if (!enough) { if (charts.chMonth) { charts.chMonth.destroy(); delete charts.chMonth; } return; }
    const multiYear = keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4);
    const s1 = cssVar('--s1');
    draw('chMonth', {
      type: 'line',
      data: {
        labels: keys.map((k) => MONTHS[Number(k.slice(5, 7)) - 1].slice(0, 3) + (multiYear ? ' ' + k.slice(2, 4) : '')),
        datasets: [{
          label: 'Promedio por culto', data: keys.map((k) => avgOf(by[k])),
          borderColor: s1, borderWidth: 2, tension: 0.3, fill: true, backgroundColor: hexA(s1, 0.1),
          pointRadius: 4, pointHoverRadius: 6, pointBackgroundColor: s1, pointBorderColor: cssVar('--surface'), pointBorderWidth: 2,
          pointHitRadius: 14, borderCapStyle: 'round', borderJoinStyle: 'round'
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: tooltip({
            displayColors: false,
            callbacks: {
              title: (items) => { const k = keys[items[0].dataIndex]; return MONTHS[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4); },
              label: (c) => 'Promedio: ' + fmtAvg(c.raw) + ' personas',
              afterLabel: (c) => { const n = by[keys[c.dataIndex]].length; return n + ' culto' + (n === 1 ? '' : 's'); }
            }
          })
        },
        scales: axes(false, false)
      }
    });
  }

  function renderServices(list) {
    const by = {};
    const names = {};
    list.forEach((r) => { const k = norm(r.service) || 'sin concepto'; names[k] = names[k] || r.service || 'Sin concepto'; (by[k] = by[k] || []).push(r.total); });
    const keys = Object.keys(by).sort((a, b) => avgOf(by[b]) - avgOf(by[a]));
    $('chService').parentElement.style.height = Math.max(200, keys.length * 46 + 40) + 'px';
    draw('chService', {
      type: 'bar',
      data: {
        labels: keys.map((k) => names[k]),
        datasets: [{ label: 'Promedio por culto', data: keys.map((k) => avgOf(by[k])), backgroundColor: cssVar('--s1'), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 24 }]
      },
      options: {
        indexAxis: 'y',
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        layout: { padding: { right: 44 } },
        plugins: {
          legend: { display: false },
          valueLabels: { enabled: true, color: cssVar('--text') },
          tooltip: tooltip({
            displayColors: false,
            callbacks: {
              label: (c) => 'Promedio: ' + fmtAvg(c.raw) + ' personas',
              afterLabel: (c) => { const n = by[keys[c.dataIndex]].length; return n + ' culto' + (n === 1 ? '' : 's'); }
            }
          })
        },
        scales: axes(false, true)
      },
      plugins: [valueLabels]
    });
  }

  /* ---------- Tabla ---------- */
  function renderTable(list, cols) {
    const rows = list.slice().reverse();
    const n = list.length;
    $('tableSub').textContent = n + ' culto' + (n === 1 ? '' : 's') + ' en el periodo · del más reciente al más antiguo';
    const t = $('recTable');
    t.querySelector('thead').innerHTML = '<tr><th>Fecha</th><th>Concepto</th>' +
      cols.map((g) => '<th class="numc"><span class="key" style="--c:var(' + colorVar(g) + ')"></span>' + esc(g.name) + '</th>').join('') +
      '<th class="numc">Total</th><th><span class="sr-only">Acciones</span></th></tr>';
    t.querySelector('tbody').innerHTML = rows.map((r) =>
      '<tr>' +
        '<td><div class="date-main">' + esc(fmtMed(r.date)) + '</div><div class="date-sub">' + esc(weekday(r.date)) + '</div></td>' +
        '<td>' + esc(r.service || '—') + (r.notes ? '<i class="fa-regular fa-comment-dots note-ico" title="' + esc(r.notes) + '"></i>' : '') + '</td>' +
        cols.map((g) => '<td class="numc">' + fmtNum(countOf(r, g.id)) + '</td>').join('') +
        '<td class="numc total">' + fmtNum(r.total) + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="icon-btn" data-edit="' + esc(r.id) + '" title="Editar" aria-label="Editar registro"><i class="fa-solid fa-pen"></i></button>' +
          '<button class="icon-btn del" data-del="' + esc(r.id) + '" title="Eliminar" aria-label="Eliminar registro"><i class="fa-solid fa-trash"></i></button>' +
        '</div></td>' +
      '</tr>'
    ).join('');
    const sums = cols.map((g) => list.reduce((s, r) => s + countOf(r, g.id), 0));
    const tot = list.reduce((s, r) => s + r.total, 0);
    t.querySelector('tfoot').innerHTML =
      '<tr><td colspan="2">Promedio por culto</td>' + sums.map((s) => '<td class="numc">' + fmtAvg(s / n) + '</td>').join('') + '<td class="numc">' + fmtAvg(tot / n) + '</td><td></td></tr>' +
      '<tr><td colspan="2">Total del periodo</td>' + sums.map((s) => '<td class="numc">' + fmtNum(s) + '</td>').join('') + '<td class="numc">' + fmtNum(tot) + '</td><td></td></tr>';
  }

  $('recTable').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) return openForm(ed.dataset.edit);
    const del = e.target.closest('[data-del]');
    if (del) removeRecord(del.dataset.del);
  });

  async function removeRecord(id) {
    const r = records.find((x) => x.id === id);
    if (!r) return false;
    const ok = await confirmBox('¿Eliminar registro?', 'Se eliminará la asistencia de "' + (r.service || 'culto') + '" del ' + weekday(r.date) + ' ' + fmtMed(r.date) + ' (' + fmtNum(r.total) + ' personas). Esta acción no se puede deshacer.');
    if (!ok) return false;
    try {
      await ref.child(id).remove();
      toast('Registro eliminado');
      return true;
    } catch (err) {
      console.error(err);
      toast('No se pudo eliminar: ' + (err && err.message ? err.message : 'error de conexión'), 'err');
      return false;
    }
  }

  /* =========================================================
     Formulario de asistencia
     ========================================================= */
  function formTotal() {
    const t = formCols.reduce((s, g) => s + num($('c_' + g.id).value), 0);
    $('aTotal').textContent = fmtNum(t);
    return t;
  }
  $('counters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const inp = $('c_' + b.dataset.k);
    inp.value = Math.max(0, num(inp.value) + Number(b.dataset.step));
    formTotal();
  });
  $('counters').addEventListener('input', formTotal);
  $('counters').addEventListener('focusin', (e) => { if (e.target.matches('input')) e.target.select(); });

  function buildCounters(r) {
    const act = activeGroups();
    formCols = act.slice();
    if (r) {
      groupList(config, true).forEach((g) => { if (!formCols.includes(g) && countOf(r, g.id)) formCols.push(g); });
      Object.keys(r.counts).forEach((k) => {
        if (!config.groups[k] && num(r.counts[k])) formCols.push({ id: k, name: (r.groupNames && r.groupNames[k]) || k, deleted: true });
      });
    }
    $('counters').innerHTML = formCols.map((g) =>
      '<div class="counter">' +
        '<label for="c_' + esc(g.id) + '"><i class="sw" style="--c:var(' + colorVar(g) + ')"></i>' + esc(g.name) + (g.deleted || !g.active ? ' <small style="color:var(--muted);font-weight:600">(inactiva)</small>' : '') + '</label>' +
        '<div class="counter-ctl">' +
          '<button type="button" data-step="-1" data-k="' + esc(g.id) + '" aria-label="Restar ' + esc(g.name) + '"><i class="fa-solid fa-minus"></i></button>' +
          '<input class="input" id="c_' + esc(g.id) + '" type="number" min="0" max="9999" inputmode="numeric" value="' + (r ? countOf(r, g.id) : 0) + '">' +
          '<button type="button" data-step="1" data-k="' + esc(g.id) + '" aria-label="Sumar ' + esc(g.name) + '"><i class="fa-solid fa-plus"></i></button>' +
        '</div>' +
      '</div>'
    ).join('');
  }

  function buildConceptOptions(r) {
    const list = conceptList();
    let html = '<option value="">Elige el concepto…</option>' + list.map((c) => '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>').join('');
    if (r && r.service && !list.some((c) => norm(c.name) === norm(r.service))) {
      html += '<option value="__legacy">' + esc(r.service) + ' (concepto eliminado)</option>';
    }
    $('aService').innerHTML = html;
    if (r) {
      const hit = list.find((c) => c.id === r.conceptId) || list.find((c) => norm(c.name) === norm(r.service));
      $('aService').value = hit ? hit.id : (r.service ? '__legacy' : '');
    }
  }

  function suggestConcept(dateKey) {
    const wd = parseKey(dateKey).getDay();
    const counts = {};
    records.forEach((r) => { if (parseKey(r.date).getDay() === wd && r.service) { const k = norm(r.service); counts[k] = (counts[k] || 0) + 1; } });
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).find((k) => conceptList().some((c) => norm(c.name) === k));
    const c = best && conceptList().find((x) => norm(x.name) === best);
    return c ? c.id : '';
  }
  let autoConcept = true;
  function syncDay() {
    const v = $('aDate').value;
    $('aDay').textContent = v ? cap(weekday(v)) : '';
    if (v && autoConcept && !editingId) $('aService').value = suggestConcept(v);
  }
  $('aDate').addEventListener('change', syncDay);
  $('aService').addEventListener('change', () => { autoConcept = false; });

  function openForm(id) {
    if (!VH.can('asistencia')) return askLogin();
    if (!configSaved && !id) {
      toast('Primero guarda la configuración de poblaciones y conceptos', 'info');
      setView('config');
      return;
    }
    if (!activeGroups().length || !conceptList().length) {
      toast('Configura al menos una población activa y un concepto', 'err');
      setView('config');
      return;
    }
    editingId = id || null;
    autoConcept = !id;
    const r = id ? records.find((x) => x.id === id) : null;
    $('aTitle').textContent = r ? 'Editar asistencia' : 'Registrar asistencia';
    $('aDate').value = r ? r.date : todayKey();
    buildConceptOptions(r);
    buildCounters(r);
    $('aNotes').value = r ? r.notes || '' : '';
    $('aDelete').hidden = !r;
    syncDay();
    formTotal();
    openModal('attModal');
    setTimeout(() => ($('aService').value ? $('c_' + formCols[0].id) : $('aService')).focus(), 60);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-add]')) openForm(null); });
  $('addBtn').addEventListener('click', () => openForm(null));

  $('attForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!VH.can('asistencia')) return askLogin();
    const date = $('aDate').value;
    const cid = $('aService').value;
    const prevRec = editingId ? records.find((x) => x.id === editingId) : null;
    const concept = config.concepts[cid];
    const service = concept ? concept.name : (cid === '__legacy' && prevRec ? prevRec.service : '');
    if (!date) { $('aDate').focus(); return toast('Elige el día del culto', 'err'); }
    if (!service) { $('aService').focus(); return toast('Elige el concepto del culto', 'err'); }
    const total = formTotal();
    if (!total) { $('c_' + formCols[0].id).focus(); return toast('Ingresa al menos un asistente', 'err'); }

    let id = editingId;
    if (!id) {
      const dup = records.find((x) => x.date === date && norm(x.service) === norm(service));
      if (dup) {
        const ok = await confirmBox('Ya existe este registro', 'Ya hay asistencia de "' + dup.service + '" para el ' + weekday(date) + ' ' + fmtMed(date) + ' (' + fmtNum(dup.total) + ' personas). ¿Deseas reemplazarla con estos datos?', 'Reemplazar');
        if (!ok) return;
        id = dup.id;
      }
    }
    const base = id ? records.find((x) => x.id === id) : null;
    const counts = Object.assign({}, base ? base.counts : {});
    const groupNames = Object.assign({}, base && base.groupNames ? base.groupNames : {});
    formCols.forEach((g) => { counts[g.id] = num($('c_' + g.id).value); groupNames[g.id] = g.name; });
    const now = new Date().toISOString();
    const data = {
      date: date, service: service, conceptId: concept ? concept.id : (base && base.conceptId) || null,
      counts: counts, groupNames: groupNames,
      total: Object.keys(counts).reduce((s, k) => s + num(counts[k]), 0),
      notes: $('aNotes').value.trim(), updatedAt: now
    };

    const btn = $('aSave');
    btn.disabled = true;
    try {
      if (id) {
        const out = Object.assign({}, base || {}, data, { id: id });
        LEGACY_KEYS.forEach((k) => { delete out[k]; });
        await ref.child(id).set(out);
        toast('Asistencia actualizada');
      } else {
        id = ref.push().key;
        await ref.child(id).set(Object.assign({ id: id, createdAt: now, createdBy: VH.getRole() }, data));
        toast('Asistencia registrada: ' + fmtNum(data.total) + ' personas');
      }
      closeModal('attModal');
      const r = rangeFor(state.period);
      if (date < r.from || date > r.to) toast('El registro quedó fuera del periodo que estás viendo', 'info');
    } catch (err) {
      console.error(err);
      toast('No se pudo guardar: ' + (err && err.message ? err.message : 'error de conexión'), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('aDelete').addEventListener('click', async () => {
    if (editingId && await removeRecord(editingId)) closeModal('attModal');
  });

  /* =========================================================
     Configuración (poblaciones y conceptos)
     ========================================================= */
  function usageByGroup() {
    const u = {};
    records.forEach((r) => Object.keys(r.counts).forEach((k) => { if (num(r.counts[k])) u[k] = (u[k] || 0) + 1; }));
    return u;
  }
  function usageByConcept() {
    const u = {};
    records.forEach((r) => { const k = norm(r.service); if (k) u[k] = (u[k] || 0) + 1; });
    return u;
  }
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  function renderConfig() {
    if (!cfgLoaded) return;
    const gu = usageByGroup();
    const cu = usageByConcept();
    const gs = groupList(draft);
    const active = gs.filter((g) => g.active).length;
    $('cfgPending').hidden = configSaved;
    $('cfgGroupsCount').textContent = active + ' activa' + (active === 1 ? '' : 's') + ' · ' + gs.length + ' de ' + MAX_GROUPS;
    $('cfgGroups').innerHTML = gs.length ? gs.map((g) =>
      '<div class="cfg-row' + (g.active ? '' : ' off') + '">' +
        '<label class="cfg-check"><input type="checkbox" data-gtoggle="' + esc(g.id) + '"' + (g.active ? ' checked' : '') + '>' +
          '<span class="box"><i class="fa-solid fa-check"></i></span>' +
          '<i class="sw" style="--c:var(' + colorVar(g) + ')"></i>' +
          '<span class="cfg-name">' + esc(g.name) + '</span></label>' +
        (gu[g.id] ? '<span class="cfg-meta">' + plural(gu[g.id], 'registro') + '</span>' : '') +
        '<button type="button" class="icon-btn" data-gdel="' + esc(g.id) + '" title="Eliminar población" aria-label="Eliminar ' + esc(g.name) + '"><i class="fa-solid fa-trash"></i></button>' +
      '</div>'
    ).join('') : '<div class="cfg-empty">No hay poblaciones. Agrega al menos una.</div>';
    $('newGroup').disabled = gs.length >= MAX_GROUPS;
    $('newGroup').placeholder = gs.length >= MAX_GROUPS ? 'Límite de 8 poblaciones alcanzado' : 'Nueva población (ej: Jóvenes, Bebés, Servidores)';

    const cs = conceptList(draft);
    $('cfgConceptsCount').textContent = plural(cs.length, 'concepto');
    $('cfgConcepts').innerHTML = cs.length ? cs.map((c) =>
      '<div class="cfg-row">' +
        '<span class="cfg-ico"><i class="fa-solid fa-church"></i></span>' +
        '<span class="cfg-name">' + esc(c.name) + '</span>' +
        (cu[norm(c.name)] ? '<span class="cfg-meta">' + plural(cu[norm(c.name)], 'registro') + '</span>' : '') +
        '<button type="button" class="icon-btn" data-cdel="' + esc(c.id) + '" title="Eliminar concepto" aria-label="Eliminar ' + esc(c.name) + '"><i class="fa-solid fa-trash"></i></button>' +
      '</div>'
    ).join('') : '<div class="cfg-empty">No hay conceptos. Agrega al menos uno.</div>';
    $('saveBar').hidden = !dirty;
  }

  function markDirty() { dirty = true; renderConfig(); }

  $('cfgGroups').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-gtoggle]');
    if (!cb) return;
    const g = draft.groups[cb.dataset.gtoggle];
    if (!cb.checked && groupList(draft).filter((x) => x.active).length <= 1) {
      cb.checked = true;
      return toast('Debe quedar al menos una población marcada', 'err');
    }
    g.active = cb.checked;
    markDirty();
  });

  $('cfgGroups').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-gdel]');
    if (!b) return;
    const g = draft.groups[b.dataset.gdel];
    const others = groupList(draft).filter((x) => x.id !== g.id && x.active);
    if (!others.length) return toast('Debe quedar al menos una población marcada', 'err');
    const used = usageByGroup()[g.id] || 0;
    const msg = used
      ? '"' + g.name + '" tiene datos en ' + plural(used, 'registro') + '. Se quitará de la lista, pero los números anteriores se conservarán en el historial.'
      : 'Se quitará "' + g.name + '" de la lista de poblaciones.';
    if (!(await confirmBox('¿Eliminar población?', msg, 'Eliminar'))) return;
    if (used) Object.assign(g, { deleted: true, active: false, slot: null });
    else delete draft.groups[g.id];
    markDirty();
  });

  $('addGroupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('newGroup').value.trim().replace(/\s+/g, ' ');
    if (!name) return $('newGroup').focus();
    const all = groupList(draft, true);
    const same = all.find((g) => norm(g.name) === norm(name));
    if (same && !same.deleted) return toast('"' + same.name + '" ya existe', 'err');
    if (groupList(draft).length >= MAX_GROUPS) return toast('Máximo ' + MAX_GROUPS + ' poblaciones (una por color)', 'err');
    const order = all.reduce((m, g) => Math.max(m, g.order || 0), 0) + 1;
    if (same) Object.assign(same, { deleted: false, active: true, slot: freeSlot(draft), order: order });
    else { const id = newId('g_'); draft.groups[id] = { id: id, name: name, slot: freeSlot(draft), active: true, order: order }; }
    $('newGroup').value = '';
    markDirty();
    $('newGroup').focus();
  });

  $('cfgConcepts').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cdel]');
    if (!b) return;
    const c = draft.concepts[b.dataset.cdel];
    if (conceptList(draft).length <= 1) return toast('Debe quedar al menos un concepto', 'err');
    const used = usageByConcept()[norm(c.name)] || 0;
    const msg = used
      ? '"' + c.name + '" se usa en ' + plural(used, 'registro') + '. Se quitará de la lista, pero esos registros conservarán su nombre.'
      : 'Se quitará "' + c.name + '" de la lista de conceptos.';
    if (!(await confirmBox('¿Eliminar concepto?', msg, 'Eliminar'))) return;
    delete draft.concepts[c.id];
    markDirty();
  });

  $('addConceptForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('newConcept').value.trim().replace(/\s+/g, ' ');
    if (!name) return $('newConcept').focus();
    const same = conceptList(draft).find((c) => norm(c.name) === norm(name));
    if (same) return toast('"' + same.name + '" ya existe', 'err');
    const order = conceptList(draft).reduce((m, c) => Math.max(m, c.order || 0), 0) + 1;
    const id = newId('c_');
    draft.concepts[id] = { id: id, name: name, order: order };
    $('newConcept').value = '';
    markDirty();
    $('newConcept').focus();
  });

  $('cfgDiscard').addEventListener('click', () => {
    draft = clone(config);
    dirty = false;
    renderConfig();
    toast('Cambios descartados', 'info');
  });

  $('cfgSave').addEventListener('click', async () => {
    if (!groupList(draft).some((g) => g.active)) return toast('Marca al menos una población', 'err');
    if (!conceptList(draft).length) return toast('Agrega al menos un concepto', 'err');
    const ok = await VH.confirmAdmin({
      title: 'Confirmar configuración',
      subtitle: 'Para guardar los cambios de poblaciones y conceptos ingresa la contraseña del administrador general.'
    });
    if (!ok) return;
    const btn = $('cfgSave');
    btn.disabled = true;
    try {
      await cfgRef.set({ groups: draft.groups, concepts: draft.concepts, updatedAt: new Date().toISOString(), updatedBy: VH.getRole() });
      dirty = false;
      toast('Configuración guardada');
      renderAll();
    } catch (err) {
      console.error(err);
      toast('No se pudo guardar: ' + (err && err.message ? err.message : 'error de conexión'), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* =========================================================
     Filtros y exportación
     ========================================================= */
  document.querySelectorAll('#periodSeg button').forEach((b) => b.addEventListener('click', () => {
    state.period = b.dataset.period;
    if (state.period === 'custom') {
      if (!state.from) { const t = new Date(); state.from = toKey(new Date(t.getFullYear(), t.getMonth() - 2, 1)); $('fFrom').value = state.from; }
      if (!state.to) { state.to = todayKey(); $('fTo').value = state.to; }
    } else {
      localStorage.setItem('vh_att_period', state.period);
    }
    render();
  }));
  $('fFrom').addEventListener('change', () => { state.from = $('fFrom').value; render(); });
  $('fTo').addEventListener('change', () => { state.to = $('fTo').value; render(); });
  $('fService').addEventListener('change', () => { state.service = $('fService').value; render(); });

  $('csvBtn').addEventListener('click', () => {
    const list = sortAsc(inRange(rangeFor(state.period))).reverse();
    if (!list.length) return toast('No hay registros para exportar', 'err');
    const cols = colsFor(list);
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['Fecha', 'Día', 'Concepto'].concat(cols.map((g) => g.name), ['Total', 'Observaciones']);
    const lines = [head.map(q).join(';')].concat(list.map((r) =>
      [r.date, cap(weekday(r.date)), r.service].concat(cols.map((g) => countOf(r, g.id)), [r.total, r.notes || '']).map(q).join(';')
    ));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'asistencia_' + todayKey() + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Archivo descargado');
  });

  /* ---------- Inicio ---------- */
  VH.wireModals();
  VH.bindTheme($('themeBtn'));
  VH.bindConn($('conn'));
  VH.onTheme(() => renderAll());
  let resizeT;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      if (loaded && view === 'panel' && !$('dash').hidden) { const l = sortAsc(inRange(rangeFor(state.period))); renderMix(l, colsFor(l)); }
    }, 200);
  });
  syncAccess();
})();
