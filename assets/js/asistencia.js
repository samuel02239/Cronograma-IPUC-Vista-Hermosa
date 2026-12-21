/* IPUC Vista Hermosa · Panel de asistencia */
(function () {
  'use strict';

  const { db, MONTHS, WEEKDAYS, $, toKey, parseKey, todayKey, esc, norm, cap, fmtNum,
          toast, openModal, closeModal, confirmBox } = VH;
  const ref = db.ref('attendance');

  /* Grupos en orden fijo: el color sigue al grupo, nunca a su posición */
  const GROUPS = [
    { key: 'caballeros',   label: 'Caballeros',   v: '--s1' },
    { key: 'damas',        label: 'Damas',        v: '--s2' },
    { key: 'adolescentes', label: 'Adolescentes', v: '--s3' },
    { key: 'ninos',        label: 'Niños',        v: '--s4' },
    { key: 'visitas',      label: 'Visitas',      v: '--s5' }
  ];
  const DEFAULT_SERVICES = ['Culto dominical', 'Escuela dominical', 'Culto de oración', 'Culto de enseñanza', 'Culto de jóvenes', 'Culto de damas', 'Culto de caballeros', 'Vigilia', 'Culto especial'];
  const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const PERIOD_TEXT = { month: 'Este mes', '3m': 'Últimos 3 meses', year: 'Este año', all: 'Todo el historial', custom: 'Periodo personalizado' };

  let records = [];
  let loaded = false;
  let listening = false;
  let editingId = null;
  let autoService = true;
  const charts = {};
  const state = { period: localStorage.getItem('vh_att_period') || 'month', from: '', to: '', service: '' };
  if (!PERIOD_TEXT[state.period] || state.period === 'custom') state.period = 'month';

  /* ---------- Utilidades ---------- */
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const num = (v) => { const n = parseInt(v, 10); return isNaN(n) || n < 0 ? 0 : n; };
  const totalOf = (r) => GROUPS.reduce((s, g) => s + num(r[g.key]), 0);
  const avgOf = (arr) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
  function fmtShort(k) { const d = parseKey(k); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3).toLowerCase(); }
  function fmtMed(k) { const d = parseKey(k); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3).toLowerCase() + ' ' + d.getFullYear(); }
  function weekday(k) { return WEEKDAYS[parseKey(k).getDay()]; }
  function fmtAvg(n) { return n >= 100 ? fmtNum(n) : (Math.round(n * 10) / 10).toLocaleString('es-CO'); }
  function sortAsc(list) { return list.slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.service).localeCompare(String(b.service))); }
  function hexA(hex, a) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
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
  function inRange(r) {
    const s = norm(state.service);
    return records.filter((x) => x.date >= r.from && x.date <= r.to && (!s || norm(x.service) === s));
  }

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
    } else {
      stopData();
      askLogin();
    }
  }

  $('gateLogin').addEventListener('click', askLogin);
  $('logoutBtn').addEventListener('click', () => { VH.setRole(null); toast('Sesión cerrada', 'info'); syncAccess(); });

  function startData() {
    if (listening) { render(); return; }
    listening = true;
    ref.on('value', (snap) => {
      const data = snap.val() || {};
      records = Object.keys(data)
        .map((k) => Object.assign({}, data[k], { id: k }))
        .filter((r) => typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
      records.forEach((r) => { r.total = totalOf(r); });
      loaded = true;
      render();
    }, (err) => {
      console.error(err);
      $('loadingA').innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="font-size:1.6rem;color:var(--danger)"></i>No se pudieron cargar los registros. Revisa tu conexión.';
    });
  }
  function stopData() {
    if (listening) ref.off();
    listening = false;
    loaded = false;
    records = [];
    Object.keys(charts).forEach((k) => { charts[k].destroy(); delete charts[k]; });
  }

  /* =========================================================
     Render
     ========================================================= */
  function render() {
    if (!loaded) return;
    $('loadingA').hidden = true;
    renderServiceOptions();
    document.querySelectorAll('#periodSeg button').forEach((b) => b.classList.toggle('active', b.dataset.period === state.period));
    $('customRange').hidden = state.period !== 'custom';

    if (!records.length) {
      $('emptyAll').hidden = false;
      $('dash').hidden = true;
      $('rangeLabel').textContent = '';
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

    renderKpis(list);
    const has = list.length > 0;
    $('emptyRange').hidden = has;
    $('charts').hidden = !has;
    document.querySelector('.table-card').hidden = !has;
    if (!has) { Object.keys(charts).forEach((k) => { charts[k].destroy(); delete charts[k]; }); return; }

    Chart.defaults.font.family = "'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
    Chart.defaults.color = cssVar('--muted');
    renderFlow(list);
    renderWeek(list);
    renderMix(list);
    renderMonthly(list);
    renderServices(list);
    renderTable(list);
  }

  function renderServiceOptions() {
    const seen = new Map();
    records.forEach((r) => { const v = String(r.service || '').trim(); if (v && !seen.has(norm(v))) seen.set(norm(v), v); });
    const used = [...seen.values()].sort((a, b) => a.localeCompare(b, 'es'));
    const sel = $('fService');
    const cur = state.service;
    sel.innerHTML = '<option value="">Todos los cultos</option>' + used.map((s) => '<option value="' + esc(s) + '">' + esc(s) + '</option>').join('');
    if (used.some((s) => norm(s) === norm(cur))) sel.value = used.find((s) => norm(s) === norm(cur)); else { sel.value = ''; state.service = ''; }
    const all = used.slice();
    DEFAULT_SERVICES.forEach((s) => { if (!seen.has(norm(s))) all.push(s); });
    $('serviceList').innerHTML = all.map((s) => '<option value="' + esc(s) + '">').join('');
  }

  /* ---------- KPIs ---------- */
  function renderKpis(list) {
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

    const vis = list.reduce((s, r) => s + num(r.visitas), 0);
    $('kVis').textContent = fmtNum(vis);
    $('kVisSub').textContent = tot ? (Math.round(vis / tot * 1000) / 10).toLocaleString('es-CO') + '% del total · ' + fmtAvg(vis / n) + ' por culto' : '';

    const pr = prevRange(state.period);
    const el = $('kAvgDelta');
    if (!n) { el.textContent = 'Sin cultos registrados en el periodo'; return; }
    if (!pr) { el.textContent = 'personas por culto'; return; }
    const prev = records.filter((x) => x.date >= pr.from && x.date <= pr.to && (!state.service || norm(x.service) === norm(state.service)));
    if (!prev.length) { el.textContent = 'personas por culto · sin datos de ' + pr.label + ' para comparar'; return; }
    const pavg = avgOf(prev.map((x) => x.total));
    const pct = pavg ? (avg - pavg) / pavg * 100 : 0;
    const dir = Math.abs(pct) < 0.5 ? 'flat' : pct > 0 ? 'up' : 'down';
    const icon = dir === 'up' ? 'fa-arrow-trend-up' : dir === 'down' ? 'fa-arrow-trend-down' : 'fa-minus';
    const word = dir === 'up' ? 'Sube' : dir === 'down' ? 'Baja' : 'Igual';
    el.innerHTML = '<span class="delta ' + dir + '"><i class="fa-solid ' + icon + '"></i>' + word + ' ' + (dir === 'flat' ? '' : Math.abs(Math.round(pct * 10) / 10).toLocaleString('es-CO') + '%') + '</span> vs ' + esc(pr.label) + ' (' + fmtAvg(pavg) + ')';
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
  function draw(id, config) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($(id), config);
  }

  function legendHtml() {
    return GROUPS.map((g) => '<span><i style="--c:var(' + g.v + ')"></i>' + g.label + '</span>').join('');
  }

  function renderFlow(list) {
    $('legendFlow').innerHTML = legendHtml();
    const surface = cssVar('--surface');
    draw('chFlow', {
      type: 'bar',
      data: {
        labels: list.map((r) => fmtShort(r.date)),
        datasets: GROUPS.map((g) => ({
          label: g.label,
          data: list.map((r) => num(r[g.key])),
          backgroundColor: cssVar(g.v),
          hoverBackgroundColor: cssVar(g.v),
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
              title: (items) => items[0].label,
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
    const bestDay = WEEKDAYS[days[bi]];
    let txt = '<i class="fa-solid fa-lightbulb"></i>El día con más asistencia es el <strong>' + bestDay + '</strong>, con ' + fmtAvg(data[bi]) + ' personas por culto en promedio';
    if (days.length > 1) {
      let wi = 0;
      data.forEach((v, i) => { if (v < data[wi]) wi = i; });
      txt += '. El de menor asistencia es el <strong>' + WEEKDAYS[days[wi]] + '</strong> (' + fmtAvg(data[wi]) + ')';
    }
    ins.innerHTML = txt + '.';
  }

  function renderMix(list) {
    const n = list.length;
    const totals = GROUPS.map((g) => list.reduce((s, r) => s + num(r[g.key]), 0));
    const sum = totals.reduce((a, b) => a + b, 0) || 1;
    const lightMode = !VH.isDark();
    const bar = $('segBar');
    bar.setAttribute('aria-label', 'Composición: ' + GROUPS.map((g, i) => g.label + ' ' + Math.round(totals[i] / sum * 100) + '%').join(', '));
    bar.innerHTML = GROUPS.map((g, i) => {
      if (!totals[i]) return '';
      const pct = totals[i] / sum * 100;
      const label = pct >= 9 ? Math.round(pct) + '%' : '';
      const ink = (g.key === 'ninos' && lightMode) ? ' dark-ink' : '';
      return '<div class="' + ink.trim() + '" style="--c:var(' + g.v + ');flex:' + totals[i] + ' 1 0" title="' + esc(g.label + ': ' + fmtNum(totals[i]) + ' (' + Math.round(pct) + '%)') + '">' + label + '</div>';
    }).join('');
    $('legendMix').innerHTML = legendHtml();
    $('mixTable').querySelector('tbody').innerHTML = GROUPS.map((g, i) =>
      '<tr><td><span class="key" style="--c:var(' + g.v + ')"></span>' + g.label + '</td><td>' + fmtNum(totals[i]) + '</td><td>' + fmtAvg(n ? totals[i] / n : 0) + '</td><td>' + (Math.round(totals[i] / sum * 1000) / 10).toLocaleString('es-CO') + '%</td></tr>'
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
    list.forEach((r) => { const k = norm(r.service) || 'sin tipo'; names[k] = names[k] || r.service || 'Sin tipo'; (by[k] = by[k] || []).push(r.total); });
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
  function renderTable(list) {
    const rows = list.slice().reverse();
    const n = list.length;
    $('tableSub').textContent = n + ' culto' + (n === 1 ? '' : 's') + ' en el periodo · del más reciente al más antiguo';
    $('recTable').querySelector('tbody').innerHTML = rows.map((r) =>
      '<tr>' +
        '<td><div class="date-main">' + esc(fmtMed(r.date)) + '</div><div class="date-sub">' + esc(weekday(r.date)) + '</div></td>' +
        '<td>' + esc(r.service || '—') + (r.notes ? '<i class="fa-regular fa-comment-dots note-ico" title="' + esc(r.notes) + '"></i>' : '') + '</td>' +
        GROUPS.map((g) => '<td class="numc">' + fmtNum(num(r[g.key])) + '</td>').join('') +
        '<td class="numc total">' + fmtNum(r.total) + '</td>' +
        '<td><div class="row-actions">' +
          '<button class="icon-btn" data-edit="' + esc(r.id) + '" title="Editar" aria-label="Editar registro"><i class="fa-solid fa-pen"></i></button>' +
          '<button class="icon-btn del" data-del="' + esc(r.id) + '" title="Eliminar" aria-label="Eliminar registro"><i class="fa-solid fa-trash"></i></button>' +
        '</div></td>' +
      '</tr>'
    ).join('');
    const sums = GROUPS.map((g) => list.reduce((s, r) => s + num(r[g.key]), 0));
    const tot = sums.reduce((a, b) => a + b, 0);
    $('recTable').querySelector('tfoot').innerHTML =
      '<tr><td colspan="2">Promedio por culto</td>' + sums.map((s) => '<td class="numc">' + fmtAvg(s / n) + '</td>').join('') + '<td class="numc">' + fmtAvg(tot / n) + '</td><td></td></tr>' +
      '<tr><td colspan="2">Total del periodo</td>' + sums.map((s) => '<td class="numc">' + fmtNum(s) + '</td>').join('') + '<td class="numc">' + fmtNum(tot) + '</td><td></td></tr>';
  }

  $('recTable').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) return openForm(ed.dataset.edit);
    const del = e.target.closest('[data-del]');
    if (del) return removeRecord(del.dataset.del);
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
     Formulario
     ========================================================= */
  $('counters').innerHTML = GROUPS.map((g) =>
    '<div class="counter">' +
      '<label for="c_' + g.key + '"><i class="sw" style="--c:var(' + g.v + ')"></i>' + g.label + '</label>' +
      '<div class="counter-ctl">' +
        '<button type="button" data-step="-1" data-k="' + g.key + '" aria-label="Restar ' + g.label + '"><i class="fa-solid fa-minus"></i></button>' +
        '<input class="input" id="c_' + g.key + '" type="number" min="0" max="9999" inputmode="numeric" value="0">' +
        '<button type="button" data-step="1" data-k="' + g.key + '" aria-label="Sumar ' + g.label + '"><i class="fa-solid fa-plus"></i></button>' +
      '</div>' +
    '</div>'
  ).join('');

  function formTotal() {
    const t = GROUPS.reduce((s, g) => s + num($('c_' + g.key).value), 0);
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

  function suggestService(dateKey) {
    const wd = parseKey(dateKey).getDay();
    const counts = {};
    records.forEach((r) => { if (parseKey(r.date).getDay() === wd && r.service) { const k = r.service.trim(); counts[k] = (counts[k] || 0) + 1; } });
    const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    return best || (wd === 0 ? 'Culto dominical' : '');
  }
  function syncDay() {
    const v = $('aDate').value;
    $('aDay').textContent = v ? cap(weekday(v)) : '';
    if (v && autoService && !editingId) $('aService').value = suggestService(v);
  }
  $('aDate').addEventListener('change', syncDay);
  $('aService').addEventListener('input', () => { autoService = false; });

  function openForm(id) {
    if (!VH.can('asistencia')) return askLogin();
    editingId = id || null;
    autoService = !id;
    const r = id ? records.find((x) => x.id === id) : null;
    $('aTitle').textContent = r ? 'Editar asistencia' : 'Registrar asistencia';
    $('aDate').value = r ? r.date : todayKey();
    $('aService').value = r ? r.service || '' : '';
    GROUPS.forEach((g) => { $('c_' + g.key).value = r ? num(r[g.key]) : 0; });
    $('aNotes').value = r ? r.notes || '' : '';
    $('aDelete').hidden = !r;
    syncDay();
    formTotal();
    openModal('attModal');
    setTimeout(() => (r ? $('c_caballeros') : $('aService').value ? $('c_caballeros') : $('aService')).focus(), 60);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-add]')) openForm(null); });
  $('addBtn').addEventListener('click', () => openForm(null));

  $('attForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!VH.can('asistencia')) return askLogin();
    const date = $('aDate').value;
    const service = $('aService').value.trim().replace(/\s+/g, ' ');
    if (!date) { $('aDate').focus(); return toast('Elige el día del culto', 'err'); }
    if (!service) { $('aService').focus(); return toast('Escribe el tipo de culto', 'err'); }
    const total = formTotal();
    if (!total) { $('c_caballeros').focus(); return toast('Ingresa al menos un asistente', 'err'); }

    let id = editingId;
    if (!id) {
      const dup = records.find((x) => x.date === date && norm(x.service) === norm(service));
      if (dup) {
        const ok = await confirmBox('Ya existe este registro', 'Ya hay asistencia de "' + dup.service + '" para el ' + weekday(date) + ' ' + fmtMed(date) + ' (' + fmtNum(dup.total) + ' personas). ¿Deseas reemplazarla con estos datos?', 'Reemplazar');
        if (!ok) return;
        id = dup.id;
      }
    }
    const now = new Date().toISOString();
    const data = { date: date, service: service, notes: $('aNotes').value.trim(), total: total, updatedAt: now };
    GROUPS.forEach((g) => { data[g.key] = num($('c_' + g.key).value); });

    const btn = $('aSave');
    btn.disabled = true;
    try {
      if (id) {
        const prev = records.find((x) => x.id === id) || {};
        await ref.child(id).set(Object.assign({}, prev, data, { id: id }));
        toast('Asistencia actualizada');
      } else {
        id = ref.push().key;
        await ref.child(id).set(Object.assign({ id: id, createdAt: now, createdBy: VH.getRole() }, data));
        toast('Asistencia registrada: ' + fmtNum(total) + ' personas');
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
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['Fecha', 'Día', 'Culto'].concat(GROUPS.map((g) => g.label), ['Total', 'Observaciones']);
    const lines = [head.map(q).join(';')].concat(list.map((r) =>
      [r.date, cap(weekday(r.date)), r.service].concat(GROUPS.map((g) => num(r[g.key])), [r.total, r.notes || '']).map(q).join(';')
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
  VH.onTheme(() => render());
  let resizeT;
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (loaded && !$('dash').hidden) renderMix(sortAsc(inRange(rangeFor(state.period)))); }, 200); });
  syncAccess();
})();
