/* IPUC Vista Hermosa · Cronograma */
(function () {
  'use strict';

  const { db, MONTHS, WEEKDAYS, $, pad, toKey, parseKey, todayKey, esc, norm, cap, longDate, fmtTime,
          toast, openModal, closeModal, confirmBox } = VH;
  const activitiesRef = db.ref('activities');

  /* ---------- Tipos de actividad ---------- */
  const TYPES = {
    reunion:      { name: 'Reunión',      color: '#1C64D1', icon: 'fa-users' },
    evento:       { name: 'Evento',       color: '#7C3AED', icon: 'fa-star' },
    servicio:     { name: 'Servicio',     color: '#047857', icon: 'fa-hands-praying' },
    capacitacion: { name: 'Capacitación', color: '#B45309', icon: 'fa-book-open' },
    social:       { name: 'Social',       color: '#DB2777', icon: 'fa-champagne-glasses' },
    deportivo:    { name: 'Deportivo',    color: '#0E7490', icon: 'fa-person-running' }
  };
  const PRIORITY = { low: 'Baja', medium: 'Media', high: 'Alta' };
  const ORD = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto'];

  /* ---------- Estado ---------- */
  let activities = [];
  let loaded = false;
  let isAdmin = VH.can('cronograma');
  const state = {
    view: localStorage.getItem('vh_view') || 'month',
    cursor: new Date(),
    selected: toKey(new Date()),
    q: '', type: '', resp: '', past: false
  };
  state.cursor.setDate(1);
  let editingId = null;


  /* ---------- Utilidades ---------- */
  function typeOf(a) {
    return TYPES[a.type] || { name: a.typeName || 'Actividad', color: a.color || '#64748B', icon: 'fa-calendar' };
  }
  function daysBetween(fromKey, toK) { return Math.round((parseKey(toK) - parseKey(fromKey)) / 86400000); }
  function sortActs(list) {
    return list.sort((a, b) => (a.date + (a.time || '99')).localeCompare(b.date + (b.time || '99')) || String(a.title).localeCompare(String(b.title)));
  }

  function filtered() {
    const q = norm(state.q);
    return activities.filter((a) => {
      if (state.type && a.type !== state.type) return false;
      if (state.resp && norm(a.responsible) !== norm(state.resp)) return false;
      if (q) {
        const hay = norm([a.title, a.description, a.location, a.responsible, typeOf(a).name].join(' '));
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }
  function groupByDate(list) {
    const map = {};
    list.forEach((a) => { (map[a.date] = map[a.date] || []).push(a); });
    return map;
  }

  VH.wireModals();
  VH.bindTheme($('themeBtn'));
  VH.bindConn($('conn'));

  /* =========================================================
     Render
     ========================================================= */
  function renderAll() {
    if (!loaded) return;
    $('loading').hidden = true;
    renderStats();
    renderNext();
    renderFilterOptions();
    renderLegend();
    renderView();
  }

  function renderStats() {
    const list = filtered();
    const y = state.cursor.getFullYear();
    const tk = todayKey();
    const monthPrefix = tk.slice(0, 7);
    $('sYear').textContent = list.filter((a) => a.date && a.date.startsWith(y + '-')).length;
    $('sYearLabel').textContent = 'Actividades ' + y;
    $('sNext').textContent = list.filter((a) => a.date >= tk).length;
    $('sMonth').textContent = list.filter((a) => a.date && a.date.startsWith(monthPrefix)).length;
    $('sResp').textContent = new Set(list.map((a) => norm(a.responsible)).filter(Boolean)).size;
  }

  function renderNext() {
    const card = $('nextCard');
    const tk = todayKey();
    const next = sortActs(activities.filter((a) => a.date >= tk))[0];
    if (!next) {
      card.style.removeProperty('--accent');
      card.innerHTML = '<div class="next-label"><span>Próxima actividad</span></div><div class="next-empty"><i class="fa-regular fa-calendar-check" style="font-size:1.6rem;opacity:.5"></i><p style="margin-top:8px">No hay actividades próximas programadas.</p></div>';
      card.dataset.id = '';
      return;
    }
    const t = typeOf(next);
    const d = parseKey(next.date);
    const diff = daysBetween(tk, next.date);
    const when = diff === 0 ? '¡Hoy!' : diff === 1 ? 'Mañana' : 'En ' + diff + ' días';
    card.style.setProperty('--accent', t.color);
    card.dataset.id = next.id;
    card.innerHTML =
      '<div class="next-label"><span>Próxima actividad</span><span class="countdown">' + when + '</span></div>' +
      '<div class="next-body">' +
        '<div class="date-tile"><div class="m">' + MONTHS[d.getMonth()].slice(0, 3) + '</div><div class="d">' + d.getDate() + '</div><div class="w">' + WEEKDAYS[d.getDay()] + '</div></div>' +
        '<div style="min-width:0"><div class="next-title">' + esc(next.title) + '</div>' +
        '<div class="meta">' +
          (next.time ? '<span><i class="fa-regular fa-clock"></i>' + fmtTime(next.time) + '</span>' : '') +
          (next.location ? '<span><i class="fa-solid fa-location-dot"></i>' + esc(next.location) + '</span>' : '') +
          (next.responsible ? '<span><i class="fa-solid fa-user"></i>' + esc(next.responsible) + '</span>' : '') +
        '</div>' +
        '<div style="margin-top:10px"><span class="badge" style="--c:' + t.color + '"><i class="fa-solid ' + t.icon + '"></i>' + esc(t.name) + '</span></div>' +
        '</div>' +
      '</div>';
  }

  function fillSelect(sel, options, placeholder) {
    const cur = sel.value;
    sel.innerHTML = '<option value="">' + placeholder + '</option>' + options.map((o) => '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>').join('');
    if (options.some((o) => o.value === cur)) sel.value = cur;
  }

  function uniqueSorted(field) {
    const seen = new Map();
    activities.forEach((a) => {
      const v = String(a[field] || '').trim();
      if (v && !seen.has(norm(v))) seen.set(norm(v), v);
    });
    return [...seen.values()].sort((a, b) => a.localeCompare(b, 'es'));
  }

  function renderFilterOptions() {
    fillSelect($('fType'), Object.keys(TYPES).map((k) => ({ value: k, label: TYPES[k].name })), 'Todos los tipos');
    const resps = uniqueSorted('responsible');
    fillSelect($('fResp'), resps.map((r) => ({ value: r, label: r })), 'Todos los responsables');
    $('respList').innerHTML = resps.map((r) => '<option value="' + esc(r) + '">').join('');
    $('locList').innerHTML = uniqueSorted('location').map((r) => '<option value="' + esc(r) + '">').join('');
  }

  function renderLegend() {
    $('legend').innerHTML = Object.keys(TYPES).map((k) =>
      '<button data-type="' + k + '" class="' + (state.type === k ? 'on' : '') + '" title="Filtrar por ' + TYPES[k].name + '"><span class="dot" style="background:' + TYPES[k].color + '"></span>' + TYPES[k].name + '</button>'
    ).join('');
  }

  function renderView() {
    if (!loaded) return;
    document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
    $('monthView').hidden = state.view !== 'month';
    $('agendaView').hidden = state.view !== 'agenda';
    $('yearView').hidden = state.view !== 'year';
    $('pastWrap').hidden = state.view !== 'agenda';
    const y = state.cursor.getFullYear();
    $('heroYear').textContent = y;
    if (state.view === 'month') {
      $('navLabel').textContent = MONTHS[state.cursor.getMonth()] + ' ' + y;
      $('printSub').textContent = 'Cronograma · ' + MONTHS[state.cursor.getMonth()] + ' ' + y;
      renderMonth();
    } else if (state.view === 'agenda') {
      $('navLabel').textContent = 'Año ' + y;
      $('printSub').textContent = 'Agenda de actividades ' + y;
      renderAgenda();
    } else {
      $('navLabel').textContent = 'Año ' + y;
      $('printSub').textContent = 'Plan anual ' + y;
      renderYear();
    }
  }

  /* ----- Mes ----- */
  function renderMonth() {
    const y = state.cursor.getFullYear();
    const m = state.cursor.getMonth();
    const first = new Date(y, m, 1);
    const offset = (first.getDay() + 6) % 7;
    const dim = new Date(y, m + 1, 0).getDate();
    const weeks = Math.ceil((offset + dim) / 7);
    const map = groupByDate(filtered());
    const tk = todayKey();
    let html = '';
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(y, m, 1 - offset + i);
      const k = toKey(d);
      const evs = sortActs(map[k] || []);
      const cls = ['day'];
      if (d.getMonth() !== m) cls.push('out');
      if (k === tk) cls.push('today');
      if (k === state.selected) cls.push('selected');
      const label = longDate(k) + (evs.length ? ', ' + evs.length + ' actividad' + (evs.length > 1 ? 'es' : '') : '');
      html += '<div class="' + cls.join(' ') + '" data-day="' + k + '" role="button" tabindex="0" aria-label="' + esc(label) + '">';
      html += '<span class="num">' + d.getDate() + '</span>';
      evs.slice(0, 3).forEach((a) => {
        const t = typeOf(a);
        html += '<button class="chip" style="--c:' + t.color + '" data-id="' + esc(a.id) + '" title="' + esc(a.title + (a.time ? ' · ' + fmtTime(a.time) : '')) + '">' + (a.time ? '<b>' + esc(a.time) + '</b>' : '') + esc(a.title) + '</button>';
      });
      if (evs.length > 3) html += '<span class="more">+' + (evs.length - 3) + ' más</span>';
      if (evs.length) html += '<span class="dots">' + evs.slice(0, 4).map((a) => '<i style="--c:' + typeOf(a).color + '"></i>').join('') + '</span>';
      html += '</div>';
    }
    $('calGrid').innerHTML = html;
    renderDayPanel(map);
  }

  function renderDayPanel(map) {
    const k = state.selected;
    const evs = sortActs((map || groupByDate(filtered()))[k] || []);
    const d = parseKey(k);
    let html = '<h3>' + esc(cap(d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' }))) + '</h3>';
    html += '<div class="sub">' + (evs.length ? evs.length + ' actividad' + (evs.length > 1 ? 'es' : '') + ' programada' + (evs.length > 1 ? 's' : '') : 'Sin actividades programadas') + '</div>';
    if (evs.length) {
      html += '<div class="day-list">' + evs.map(miniItem).join('') + '</div>';
    } else {
      html += '<div class="empty"><i class="fa-regular fa-calendar"></i>Selecciona un día del calendario para ver sus actividades.</div>';
    }
    if (isAdmin) html += '<button class="btn btn-primary" style="width:100%;margin-top:14px" data-add="' + k + '"><i class="fa-solid fa-plus"></i> Agregar en este día</button>';
    $('dayPanel').innerHTML = html;
  }

  function miniItem(a) {
    const t = typeOf(a);
    return '<button class="mini-item" style="--c:' + t.color + '" data-id="' + esc(a.id) + '">' +
      '<span class="mini-time">' + (a.time ? fmtTime(a.time) : 'Todo el día') + '</span>' +
      '<span style="min-width:0"><span class="mini-title" style="display:block">' + esc(a.title) + '</span>' +
      '<span class="mini-meta" style="display:block">' + esc([a.location, a.responsible].filter(Boolean).join(' · ')) + '</span></span>' +
      '</button>';
  }

  /* ----- Agenda ----- */
  function renderAgenda() {
    const y = state.cursor.getFullYear();
    const tk = todayKey();
    let list = filtered().filter((a) => a.date && a.date.startsWith(y + '-'));
    if (!state.past && !state.q) list = list.filter((a) => a.date >= tk);
    list = sortActs(list);
    if (!list.length) {
      $('agendaView').innerHTML = '<div class="empty"><i class="fa-regular fa-calendar-xmark"></i>' +
        (state.past || state.q ? 'No hay actividades que coincidan.' : 'No hay actividades próximas en ' + y + '. Activa “Ver pasadas” para ver el historial.') + '</div>';
      return;
    }
    const groups = {};
    list.forEach((a) => { const mk = a.date.slice(0, 7); (groups[mk] = groups[mk] || []).push(a); });
    $('agendaView').innerHTML = Object.keys(groups).map((mk) => {
      const items = groups[mk];
      const m = Number(mk.slice(5, 7)) - 1;
      return '<div class="agenda-month"><h3>' + MONTHS[m] + ' ' + mk.slice(0, 4) + ' <small>' + items.length + ' actividad' + (items.length > 1 ? 'es' : '') + '</small></h3><div class="agenda-list">' +
        items.map((a) => {
          const t = typeOf(a);
          const d = parseKey(a.date);
          return '<button class="row' + (a.date < tk ? ' past' : '') + '" style="--c:' + t.color + '" data-id="' + esc(a.id) + '">' +
            '<div class="date-tile"><div class="m">' + MONTHS[d.getMonth()].slice(0, 3) + '</div><div class="d">' + d.getDate() + '</div><div class="w">' + WEEKDAYS[d.getDay()].slice(0, 3) + '</div></div>' +
            '<div style="min-width:0"><div class="row-title">' + esc(a.title) + '</div><div class="meta">' +
              (a.time ? '<span><i class="fa-regular fa-clock"></i>' + fmtTime(a.time) + '</span>' : '') +
              (a.location ? '<span><i class="fa-solid fa-location-dot"></i>' + esc(a.location) + '</span>' : '') +
              (a.responsible ? '<span><i class="fa-solid fa-user"></i>' + esc(a.responsible) + '</span>' : '') +
            '</div></div>' +
            '<span class="badge"><i class="fa-solid ' + t.icon + '"></i>' + esc(t.name) + '</span>' +
          '</button>';
        }).join('') + '</div></div>';
    }).join('');
  }

  /* ----- Año ----- */
  function renderYear() {
    const y = state.cursor.getFullYear();
    const map = groupByDate(filtered());
    const tk = todayKey();
    let html = '<div class="year-grid">';
    for (let m = 0; m < 12; m++) {
      const offset = (new Date(y, m, 1).getDay() + 6) % 7;
      const dim = new Date(y, m + 1, 0).getDate();
      let count = 0;
      let cells = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((h) => '<div class="h">' + h + '</div>').join('');
      for (let i = 0; i < offset; i++) cells += '<div class="e"></div>';
      for (let d = 1; d <= dim; d++) {
        const k = y + '-' + pad(m + 1) + '-' + pad(d);
        const evs = map[k] || [];
        count += evs.length;
        const cls = (evs.length ? 'has' : '') + (k === tk ? ' today' : '');
        const style = evs.length ? ' style="--c:' + typeOf(sortActs(evs.slice())[0]).color + '"' : '';
        const title = evs.length ? evs.map((a) => a.title).join(' • ') : '';
        cells += '<button class="' + cls + '"' + style + ' data-goto="' + k + '" title="' + esc(title) + '">' + d + '</button>';
      }
      html += '<div class="mini-month"><header><button data-month="' + m + '">' + MONTHS[m] + '</button><span>' + count + '</span></header><div class="mini-grid">' + cells + '</div></div>';
    }
    $('yearView').innerHTML = html + '</div>';
  }

  /* =========================================================
     Detalle
     ========================================================= */
  function findAct(id) { return activities.find((a) => a.id === id); }

  function showDetail(id) {
    const a = findAct(id);
    if (!a) return;
    const t = typeOf(a);
    const card = $('detailModal').querySelector('.modal-card');
    card.style.setProperty('--c', t.color);
    $('dType').innerHTML = '<i class="fa-solid ' + t.icon + '"></i>' + esc(t.name);
    $('dTitle').textContent = a.title;
    const rows = [
      ['fa-regular fa-calendar', 'Fecha', esc(longDate(a.date))],
      ['fa-regular fa-clock', 'Hora', a.time ? fmtTime(a.time) : 'Por confirmar'],
      ['fa-solid fa-location-dot', 'Lugar', esc(a.location || 'Por definir')],
      ['fa-solid fa-user', 'Responsable', esc(a.responsible || '—')],
      ['fa-solid fa-flag', 'Prioridad', PRIORITY[a.priority] || 'Media']
    ];
    if (a.description) rows.push(['fa-solid fa-align-left', 'Descripción', '<span class="detail-desc">' + esc(a.description) + '</span>']);
    $('dRows').innerHTML = rows.map((r) => '<div class="detail-row"><i class="' + r[0] + '"></i><div><small>' + r[1] + '</small><div>' + r[2] + '</div></div></div>').join('');
    $('dGcal').href = gcalUrl(a);
    $('dWa').href = 'https://wa.me/?text=' + encodeURIComponent(shareText(a));
    $('dFoot').innerHTML = isAdmin
      ? '<button class="btn btn-danger" data-act="del"><i class="fa-solid fa-trash"></i> Eliminar</button><span class="spacer"></span>' +
        '<button class="btn btn-ghost" data-act="dup"><i class="fa-regular fa-copy"></i> Duplicar</button>' +
        '<button class="btn btn-primary" data-act="edit"><i class="fa-solid fa-pen"></i> Editar</button>'
      : '<button class="btn btn-primary" data-close-detail>Cerrar</button>';
    $('dFoot').dataset.id = a.id;
    openModal('detailModal');
  }

  $('dFoot').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = $('dFoot').dataset.id;
    if (b.hasAttribute('data-close-detail')) return closeModal('detailModal');
    if (!isAdmin) return;
    const act = b.dataset.act;
    if (act === 'edit') { closeModal('detailModal'); openForm(id); }
    if (act === 'dup') { closeModal('detailModal'); openForm(null, null, findAct(id)); }
    if (act === 'del') {
      const a = findAct(id);
      if (await confirmBox('¿Eliminar actividad?', '“' + (a ? a.title : '') + '” se eliminará del cronograma para todos. Esta acción no se puede deshacer.')) {
        await removeActivity(id);
        closeModal('detailModal');
      }
    }
  });

  function gcalUrl(a) {
    const p = a.date.split('-').map(Number);
    let dates;
    const stamp = (d) => d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00';
    if (a.time) {
      const [h, mi] = a.time.split(':').map(Number);
      const s = new Date(p[0], p[1] - 1, p[2], h, mi || 0);
      const e = new Date(s.getTime() + 2 * 3600000);
      dates = stamp(s) + '/' + stamp(e);
    } else {
      const e = new Date(p[0], p[1] - 1, p[2] + 1);
      dates = a.date.replace(/-/g, '') + '/' + toKey(e).replace(/-/g, '');
    }
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: a.title + ' · IPUC Vista Hermosa',
      dates: dates,
      details: [a.description, a.responsible ? 'Responsable: ' + a.responsible : ''].filter(Boolean).join('\n'),
      location: a.location || '',
      ctz: 'America/Bogota'
    });
    return 'https://calendar.google.com/calendar/render?' + params.toString();
  }

  function shareText(a) {
    const url = location.href.split('#')[0].split('?')[0];
    return '*' + a.title + '*\n' +
      '📅 ' + longDate(a.date) + (a.time ? ' · ' + fmtTime(a.time) : '') + '\n' +
      (a.location ? '📍 ' + a.location + '\n' : '') +
      (a.responsible ? '👥 ' + a.responsible + '\n' : '') +
      (a.description ? '\n' + a.description + '\n' : '') +
      '\nIPUC Vista Hermosa · ' + url;
  }

  /* =========================================================
     Formulario (solo administración)
     ========================================================= */
  $('typePicker').innerHTML = Object.keys(TYPES).map((k, i) =>
    '<label style="--c:' + TYPES[k].color + '"><input type="radio" name="iType" value="' + k + '"' + (i === 0 ? ' checked' : '') + '><span><i class="fa-solid ' + TYPES[k].icon + '"></i>' + TYPES[k].name + '</span></label>'
  ).join('');

  function repeatOptions(dateKey) {
    const d = parseKey(dateKey || todayKey());
    const day = d.getDate();
    const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const isLast = day + 7 > dim;
    const nth = Math.ceil(day / 7);
    const wd = WEEKDAYS[d.getDay()];
    const cur = $('iRepeat').value || 'none';
    $('iRepeat').innerHTML =
      '<option value="none">No se repite</option>' +
      '<option value="weekly">Cada semana (' + wd + ')</option>' +
      '<option value="biweekly">Cada 2 semanas (' + wd + ')</option>' +
      '<option value="monthlyDay">Cada mes, el día ' + day + '</option>' +
      '<option value="monthlyNth">Cada mes, el ' + (isLast ? 'último' : ORD[nth - 1]) + ' ' + wd + '</option>';
    $('iRepeat').value = cur;
  }

  function buildDates(startKey, freq, untilKey) {
    const out = [startKey];
    if (!freq || freq === 'none' || !untilKey || untilKey <= startKey) return out;
    const s = parseKey(startKey);
    const end = parseKey(untilKey);
    const day = s.getDate();
    const wd = s.getDay();
    const dimStart = new Date(s.getFullYear(), s.getMonth() + 1, 0).getDate();
    const isLast = day + 7 > dimStart;
    const nth = Math.ceil(day / 7);
    for (let i = 1; i < 400 && out.length < 60; i++) {
      let n = null;
      if (freq === 'weekly') n = new Date(s.getFullYear(), s.getMonth(), day + 7 * i);
      else if (freq === 'biweekly') n = new Date(s.getFullYear(), s.getMonth(), day + 14 * i);
      else if (freq === 'monthlyDay') {
        n = new Date(s.getFullYear(), s.getMonth() + i, day);
        if (n.getDate() !== day) { if (new Date(s.getFullYear(), s.getMonth() + i, 1) > end) break; continue; }
      } else if (freq === 'monthlyNth') {
        const y = s.getFullYear(), m = s.getMonth() + i;
        if (isLast) {
          const last = new Date(y, m + 1, 0);
          n = new Date(y, m, last.getDate() - ((last.getDay() - wd + 7) % 7));
        } else {
          const firstWd = (wd - new Date(y, m, 1).getDay() + 7) % 7 + 1;
          n = new Date(y, m, firstWd + 7 * (nth - 1));
          if (n.getMonth() !== ((m % 12) + 12) % 12) { if (new Date(y, m, 1) > end) break; continue; }
        }
      }
      if (!n || n > end) break;
      out.push(toKey(n));
    }
    return out;
  }

  function updateRepeatHint() {
    const freq = $('iRepeat').value;
    $('iUntil').disabled = freq === 'none';
    if (freq === 'none') { $('repeatHint').textContent = 'Crea la misma actividad en varias fechas de una sola vez.'; return; }
    if (!$('iUntil').value) { $('repeatHint').textContent = 'Elige hasta qué fecha se repite.'; return; }
    const n = buildDates($('iDate').value, freq, $('iUntil').value).length;
    $('repeatHint').textContent = 'Se crearán ' + n + ' actividad' + (n > 1 ? 'es' : '') + (n >= 60 ? ' (máximo 60 por vez)' : '') + '.';
  }
  $('iRepeat').addEventListener('change', () => {
    if ($('iRepeat').value !== 'none' && !$('iUntil').value && $('iDate').value) {
      $('iUntil').value = $('iDate').value.slice(0, 4) + '-12-31';
    }
    updateRepeatHint();
  });
  $('iUntil').addEventListener('change', updateRepeatHint);
  $('iDate').addEventListener('change', () => { repeatOptions($('iDate').value); updateRepeatHint(); });

  function openForm(id, dateKey, template) {
    if (!isAdmin) return askLogin();
    editingId = id || null;
    const a = id ? findAct(id) : template || null;
    $('fTitle').textContent = id ? 'Editar actividad' : template ? 'Duplicar actividad' : 'Nueva actividad';
    $('iTitle').value = a ? a.title || '' : '';
    $('iDate').value = a && id ? a.date : (dateKey || (template ? template.date : state.selected) || todayKey());
    $('iTime').value = a ? a.time || '' : '';
    $('iLoc').value = a ? a.location || '' : '';
    $('iResp').value = a ? a.responsible || '' : '';
    $('iPrio').value = a && a.priority ? a.priority : 'medium';
    $('iDesc').value = a ? a.description || '' : '';
    const type = a && TYPES[a.type] ? a.type : 'reunion';
    document.querySelector('input[name="iType"][value="' + type + '"]').checked = true;
    $('iRepeat').value = 'none';
    $('iUntil').value = '';
    repeatOptions($('iDate').value);
    $('iRepeat').value = 'none';
    updateRepeatHint();
    $('repeatBox').hidden = !!id;
    $('fDelete').hidden = !id;
    openModal('formModal');
    setTimeout(() => $('iTitle').focus(), 60);
  }

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isAdmin) return askLogin();
    const title = $('iTitle').value.trim();
    const date = $('iDate').value;
    const responsible = $('iResp').value.trim();
    const missing = [[title, 'iTitle'], [date, 'iDate'], [responsible, 'iResp']].filter((x) => !x[0]);
    if (missing.length) {
      const el = $(missing[0][1]);
      el.focus();
      el.classList.add('shake');
      setTimeout(() => el.classList.remove('shake'), 400);
      toast('Completa los campos obligatorios (*)', 'err');
      return;
    }
    const type = document.querySelector('input[name="iType"]:checked').value;
    const base = {
      title: title,
      date: date,
      time: $('iTime').value,
      location: $('iLoc').value.trim(),
      responsible: responsible,
      description: $('iDesc').value.trim(),
      type: type,
      typeName: TYPES[type].name,
      color: TYPES[type].color,
      priority: $('iPrio').value
    };
    const btn = $('fSave');
    btn.disabled = true;
    try {
      if (editingId) {
        const prev = findAct(editingId) || {};
        await activitiesRef.child(editingId).set(Object.assign({}, prev, base, { id: editingId, updatedAt: new Date().toISOString() }));
        toast('Actividad actualizada');
      } else {
        const dates = buildDates(date, $('iRepeat').value, $('iUntil').value);
        const updates = {};
        const now = new Date().toISOString();
        dates.forEach((d) => {
          const key = activitiesRef.push().key;
          updates[key] = Object.assign({}, base, { id: key, date: d, createdAt: now });
        });
        await activitiesRef.update(updates);
        toast(dates.length > 1 ? dates.length + ' actividades creadas' : 'Actividad creada');
        state.selected = date;
        const d0 = parseKey(date);
        state.cursor = new Date(d0.getFullYear(), d0.getMonth(), 1);
      }
      closeModal('formModal');
      renderAll();
    } catch (err) {
      console.error(err);
      toast('No se pudo guardar: ' + (err && err.message ? err.message : 'error de conexión'), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('fDelete').addEventListener('click', async () => {
    if (!editingId) return;
    const a = findAct(editingId);
    if (await confirmBox('¿Eliminar actividad?', '“' + (a ? a.title : '') + '” se eliminará del cronograma para todos. Esta acción no se puede deshacer.')) {
      await removeActivity(editingId);
      closeModal('formModal');
    }
  });

  async function removeActivity(id) {
    try {
      await activitiesRef.child(id).remove();
      toast('Actividad eliminada');
    } catch (err) {
      console.error(err);
      toast('No se pudo eliminar: ' + (err && err.message ? err.message : 'error de conexión'), 'err');
    }
  }

  /* =========================================================
     Acceso (roles definidos en core.js)
     ========================================================= */
  function askLogin() {
    VH.askLogin({
      title: 'Acceso de administración',
      subtitle: 'Ingresa tu contraseña para editar el cronograma o registrar la asistencia.',
      onSuccess: (role) => {
        if (role === 'asistencia') {
          toast('Acceso al panel de asistencia', 'info');
          setTimeout(() => { location.href = 'asistencia.html'; }, 400);
          return;
        }
        syncAccess();
        toast('Modo edición activado', 'info');
      }
    });
  }

  function syncAccess() {
    const role = VH.getRole();
    isAdmin = VH.can('cronograma');
    $('adminBar').hidden = !isAdmin;
    $('newBtn').hidden = !isAdmin;
    $('adminBtn').innerHTML = role
      ? '<i class="fa-solid fa-right-from-bracket"></i><span class="btn-label">Salir</span>'
      : '<i class="fa-solid fa-lock"></i><span class="btn-label">Administrar</span>';
    $('adminBtn').title = role ? 'Cerrar sesión (' + VH.ROLE_LABEL[role] + ')' : 'Acceso para editar';
    VH.renderNav('cronograma');
    renderAll();
  }

  $('adminBtn').addEventListener('click', () => {
    if (VH.getRole()) { VH.setRole(null); syncAccess(); toast('Sesión cerrada', 'info'); }
    else askLogin();
  });
  $('newBtn').addEventListener('click', () => openForm(null, state.selected));

  /* =========================================================
     Navegación y filtros
     ========================================================= */
  function move(dir) {
    if (state.view === 'month') state.cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth() + dir, 1);
    else state.cursor = new Date(state.cursor.getFullYear() + dir, state.cursor.getMonth(), 1);
    if (state.view === 'month') {
      const sel = parseKey(state.selected);
      if (sel.getMonth() !== state.cursor.getMonth() || sel.getFullYear() !== state.cursor.getFullYear()) {
        const t = new Date();
        state.selected = (t.getMonth() === state.cursor.getMonth() && t.getFullYear() === state.cursor.getFullYear()) ? toKey(t) : toKey(state.cursor);
      }
    }
    renderStats();
    renderView();
  }
  $('prevBtn').addEventListener('click', () => move(-1));
  $('nextBtn').addEventListener('click', () => move(1));
  $('todayBtn').addEventListener('click', () => {
    const t = new Date();
    state.cursor = new Date(t.getFullYear(), t.getMonth(), 1);
    state.selected = toKey(t);
    renderStats();
    renderView();
  });

  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    state.view = b.dataset.view;
    localStorage.setItem('vh_view', state.view);
    renderView();
  }));

  let qTimer;
  $('q').addEventListener('input', () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => { state.q = $('q').value; renderStats(); renderView(); }, 150);
  });
  $('fType').addEventListener('change', () => { state.type = $('fType').value; renderStats(); renderLegend(); renderView(); });
  $('fResp').addEventListener('change', () => { state.resp = $('fResp').value; renderStats(); renderView(); });
  $('fPast').addEventListener('change', () => { state.past = $('fPast').checked; renderView(); });
  $('legend').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (!b) return;
    state.type = state.type === b.dataset.type ? '' : b.dataset.type;
    $('fType').value = state.type;
    renderStats(); renderLegend(); renderView();
  });
  $('printBtn').addEventListener('click', () => window.print());

  // Clicks dentro de las vistas
  document.querySelector('.view').addEventListener('click', (e) => {
    const act = e.target.closest('[data-id]');
    if (act) { e.stopPropagation(); showDetail(act.dataset.id); return; }
    const add = e.target.closest('[data-add]');
    if (add) { openForm(null, add.dataset.add); return; }
    const goto = e.target.closest('[data-goto]');
    if (goto) {
      const d = parseKey(goto.dataset.goto);
      state.cursor = new Date(d.getFullYear(), d.getMonth(), 1);
      state.selected = goto.dataset.goto;
      state.view = 'month';
      localStorage.setItem('vh_view', 'month');
      renderView();
      setTimeout(() => $('dayPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
      return;
    }
    const mon = e.target.closest('[data-month]');
    if (mon) {
      state.cursor = new Date(state.cursor.getFullYear(), Number(mon.dataset.month), 1);
      state.selected = toKey(state.cursor);
      state.view = 'month';
      localStorage.setItem('vh_view', 'month');
      renderView();
      return;
    }
    const day = e.target.closest('[data-day]');
    if (day) selectDay(day.dataset.day);
  });

  function selectDay(k) {
    const d = parseKey(k);
    if (d.getMonth() !== state.cursor.getMonth() || d.getFullYear() !== state.cursor.getFullYear()) {
      state.cursor = new Date(d.getFullYear(), d.getMonth(), 1);
      state.selected = k;
      renderStats();
      renderView();
    } else {
      state.selected = k;
      document.querySelectorAll('.day.selected').forEach((el) => el.classList.remove('selected'));
      const cell = document.querySelector('.day[data-day="' + k + '"]');
      if (cell) cell.classList.add('selected');
      renderDayPanel();
    }
    if (window.innerWidth <= 1100) setTimeout(() => $('dayPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  }

  $('nextCard').addEventListener('click', () => { if ($('nextCard').dataset.id) showDetail($('nextCard').dataset.id); });
  $('nextCard').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && $('nextCard').dataset.id) { e.preventDefault(); showDetail($('nextCard').dataset.id); } });

  document.addEventListener('keydown', (e) => {
    if (VH.modalOpen()) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'ArrowLeft') move(-1);
    if (e.key === 'ArrowRight') move(1);
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.day[data-day]')) { e.preventDefault(); selectDay(e.target.dataset.day); }
  });

  /* =========================================================
     Datos en tiempo real
     ========================================================= */
  activitiesRef.on('value', (snap) => {
    const data = snap.val() || {};
    activities = Object.keys(data)
      .map((key) => Object.assign({}, data[key], { id: key }))
      .filter((a) => a && typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date));
    loaded = true;
    renderAll();
  }, (err) => {
    console.error(err);
    $('loading').innerHTML = '<i class="fa-solid fa-triangle-exclamation" style="font-size:1.6rem;color:var(--danger)"></i>No se pudo cargar el cronograma. Revisa tu conexión e intenta de nuevo.';
  });

  // Estado inicial
  $('footYear').textContent = new Date().getFullYear();
  $('heroYear').textContent = new Date().getFullYear();
  syncAccess();
})();
