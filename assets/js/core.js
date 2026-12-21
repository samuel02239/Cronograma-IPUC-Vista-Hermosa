/* IPUC Vista Hermosa · núcleo compartido
   Firebase, acceso por roles, ventanas, avisos, tema y utilidades. */
(function () {
  'use strict';

  /* ---------- Firebase (misma base de datos de siempre) ---------- */
  const firebaseConfig = {
    apiKey: "AIzaSyDGcRefN4KZoiNs3wfXOjpQNuy49MSDU6c",
    authDomain: "base-asistencia-5c21a.firebaseapp.com",
    databaseURL: "https://base-asistencia-5c21a-default-rtdb.firebaseio.com",
    projectId: "base-asistencia-5c21a",
    storageBucket: "base-asistencia-5c21a.firebasestorage.app",
    messagingSenderId: "812369091478",
    appId: "1:812369091478:web:5ff2bed56fdf7554c29bb7",
    measurementId: "G-4DLLMWXWDL"
  };
  if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
  const db = firebase.database();

  /* ---------- Acceso por roles ----------
     Solo se guardan huellas PBKDF2-SHA256, nunca las contraseñas.
     full       → todo (cronograma + asistencia)
     asistencia → solo el panel de asistencia */
  const ACCESS = {
    salt: '8esKeiyKEeE+WmiRzoeR8A==',
    iterations: 210000,
    roles: [
      { role: 'full', hash: 'szc4Sx0URlOzJty2Uf5yqH4ktiEwycucgKIq/JiHnIA=' },
      { role: 'asistencia', hash: 'Y59qK0yYtmdklrROTsWsFummz3DBrxScM8bfXP0HEs4=' }
    ]
  };
  const PERMS = { full: ['cronograma', 'asistencia'], asistencia: ['asistencia'] };
  const ROLE_LABEL = { full: 'Administrador general', asistencia: 'Registro de asistencia' };

  function getRole() {
    const r = sessionStorage.getItem('vh_role');
    return PERMS[r] ? r : null;
  }
  function setRole(r) {
    if (r && PERMS[r]) sessionStorage.setItem('vh_role', r);
    else sessionStorage.removeItem('vh_role');
    sessionStorage.removeItem('vh_admin'); // clave de la versión anterior
  }
  function can(perm) { const r = getRole(); return !!(r && PERMS[r].includes(perm)); }

  function b64ToBytes(b64) { const bin = atob(b64); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function bytesToB64(buf) { let s = ''; new Uint8Array(buf).forEach((b) => { s += String.fromCharCode(b); }); return btoa(s); }

  async function verify(pw) {
    if (!window.crypto || !crypto.subtle) throw new Error('Tu navegador no permite la verificación segura. Abre la página desde https.');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64ToBytes(ACCESS.salt), iterations: ACCESS.iterations }, key, 256);
    const h = bytesToB64(bits);
    const hit = ACCESS.roles.find((r) => r.hash === h);
    return hit ? hit.role : null;
  }

  /* ---------- Utilidades ---------- */
  const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const $ = (id) => document.getElementById(id);
  function pad(n) { return String(n).padStart(2, '0'); }
  function toKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { const p = String(k).split('-').map(Number); return new Date(p[0], (p[1] || 1) - 1, p[2] || 1); }
  function todayKey() { return toKey(new Date()); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function norm(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function longDate(k) {
    return cap(parseKey(k).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  }
  function fmtTime(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    if (isNaN(h)) return t;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + pad(m || 0) + (h < 12 ? ' a. m.' : ' p. m.');
  }
  const nf = new Intl.NumberFormat('es-CO');
  function fmtNum(n) { return nf.format(Math.round(n || 0)); }

  /* ---------- Avisos ---------- */
  function toast(msg, kind) {
    kind = kind || 'ok';
    let box = $('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const icon = { ok: 'fa-circle-check', err: 'fa-circle-exclamation', info: 'fa-circle-info' }[kind];
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.innerHTML = '<i class="fa-solid ' + icon + '"></i><span>' + esc(msg) + '</span>';
    box.appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 3200);
  }

  /* ---------- Ventanas ---------- */
  const openStack = [];
  const closeHandlers = {};
  function openModal(id) {
    const m = $(id);
    m.hidden = false;
    requestAnimationFrame(() => m.classList.add('open'));
    if (!openStack.includes(id)) openStack.push(id);
    document.body.style.overflow = 'hidden';
  }
  function closeModal(id) {
    const m = $(id);
    if (!m) return;
    m.classList.remove('open');
    setTimeout(() => { m.hidden = true; }, 180);
    const i = openStack.indexOf(id);
    if (i > -1) openStack.splice(i, 1);
    if (!openStack.length) document.body.style.overflow = '';
  }
  function dismiss(id) { if (closeHandlers[id]) closeHandlers[id](); else closeModal(id); }
  function wireModal(m) {
    if (m.dataset.wired) return;
    m.dataset.wired = '1';
    m.addEventListener('mousedown', (e) => { if (e.target === m) dismiss(m.id); });
    m.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dismiss(m.id)));
  }
  function wireModals() { document.querySelectorAll('.modal').forEach(wireModal); }
  function modalOpen() { return openStack.length > 0; }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openStack.length) { e.preventDefault(); dismiss(openStack[openStack.length - 1]); }
  });

  function inject(html) {
    const t = document.createElement('div');
    t.innerHTML = html.trim();
    const el = t.firstChild;
    document.body.appendChild(el);
    wireModal(el);
    return el;
  }

  /* Confirmación */
  let confirmResolve = null;
  function ensureConfirm() {
    if ($('confirmModal')) return;
    inject(
      '<div class="modal" id="confirmModal" hidden><div class="modal-card sm" role="alertdialog" aria-modal="true" aria-labelledby="cTitle">' +
      '<div class="modal-head"><h2 id="cTitle">¿Confirmar?</h2></div>' +
      '<div class="modal-body"><p id="cMsg" style="color:var(--muted)"></p></div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" id="cNo">Cancelar</button><button class="btn btn-primary" id="cYes" style="background:var(--danger)">Eliminar</button></div>' +
      '</div></div>');
    const finish = (v) => { closeModal('confirmModal'); if (confirmResolve) { confirmResolve(v); confirmResolve = null; } };
    closeHandlers.confirmModal = () => finish(false);
    $('cYes').addEventListener('click', () => finish(true));
    $('cNo').addEventListener('click', () => finish(false));
  }
  function confirmBox(title, msg, yesLabel) {
    ensureConfirm();
    $('cTitle').textContent = title;
    $('cMsg').textContent = msg;
    $('cYes').textContent = yesLabel || 'Eliminar';
    openModal('confirmModal');
    setTimeout(() => $('cNo').focus(), 50);
    return new Promise((res) => { confirmResolve = res; });
  }

  /* ---------- Inicio de sesión ---------- */
  let loginOpts = {};
  function lockInfo() {
    try { return JSON.parse(localStorage.getItem('vh_lock') || '{"n":0,"until":0}'); } catch (e) { return { n: 0, until: 0 }; }
  }
  function ensureLogin() {
    if ($('loginModal')) return;
    inject(
      '<div class="modal" id="loginModal" hidden><form class="modal-card sm" id="loginForm" role="dialog" aria-modal="true" aria-labelledby="lTitle">' +
      '<div class="login-hero"><span class="brand-logo"><img src="assets/logo.png" alt=""></span><h2 id="lTitle">Acceso de administración</h2><p id="lSub">Ingresa tu contraseña.</p></div>' +
      '<div class="modal-body"><label class="sr-only" for="pw">Contraseña</label>' +
      '<div class="pw"><input class="input" id="pw" type="password" placeholder="Contraseña" autocomplete="current-password" required>' +
      '<button type="button" id="pwToggle" aria-label="Mostrar contraseña"><i class="fa-solid fa-eye"></i></button></div>' +
      '<div class="error-msg" id="pwErr" role="alert"></div></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancelar</button>' +
      '<button type="submit" class="btn btn-primary" id="pwBtn"><i class="fa-solid fa-unlock"></i> Entrar</button></div>' +
      '</form></div>');
    $('pwToggle').addEventListener('click', () => {
      const show = $('pw').type === 'password';
      $('pw').type = show ? 'text' : 'password';
      $('pwToggle').innerHTML = '<i class="fa-solid ' + (show ? 'fa-eye-slash' : 'fa-eye') + '"></i>';
      $('pw').focus();
    });
    $('loginForm').addEventListener('submit', onLoginSubmit);
  }

  async function onLoginSubmit(e) {
    e.preventDefault();
    const lock = lockInfo();
    if (lock.until > Date.now()) {
      $('pwErr').textContent = 'Demasiados intentos. Espera ' + Math.ceil((lock.until - Date.now()) / 1000) + ' s.';
      return;
    }
    const pw = $('pw').value;
    if (!pw) { $('pwErr').textContent = 'Escribe la contraseña.'; return; }
    const btn = $('pwBtn');
    btn.disabled = true;
    try {
      const role = await verify(pw);
      if (role) {
        localStorage.removeItem('vh_lock');
        setRole(role);
        closeModal('loginModal');
        if (loginOpts.onSuccess) loginOpts.onSuccess(role);
      } else {
        lock.n = (lock.n || 0) + 1;
        if (lock.n >= 5) { lock.until = Date.now() + 60000; lock.n = 0; }
        localStorage.setItem('vh_lock', JSON.stringify(lock));
        $('pwErr').textContent = lock.until > Date.now() ? 'Demasiados intentos. Espera 60 s.' : 'Contraseña incorrecta.';
        const card = $('loginForm');
        card.classList.add('shake');
        setTimeout(() => card.classList.remove('shake'), 400);
        $('pw').select();
      }
    } catch (err) {
      $('pwErr').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  }

  function askLogin(opts) {
    loginOpts = opts || {};
    ensureLogin();
    $('lTitle').textContent = loginOpts.title || 'Acceso de administración';
    $('lSub').textContent = loginOpts.subtitle || 'Ingresa tu contraseña.';
    $('pw').value = '';
    $('pwErr').textContent = '';
    $('pw').type = 'password';
    $('pwToggle').innerHTML = '<i class="fa-solid fa-eye"></i>';
    openModal('loginModal');
    setTimeout(() => $('pw').focus(), 60);
  }

  /* ---------- Confirmación con la contraseña del administrador general ----------
     Se pide en cada cambio sensible, sin importar con qué rol se abrió la sesión. */
  let adminResolve = null;
  function registerFail() {
    const lock = lockInfo();
    lock.n = (lock.n || 0) + 1;
    if (lock.n >= 5) { lock.until = Date.now() + 60000; lock.n = 0; }
    localStorage.setItem('vh_lock', JSON.stringify(lock));
    return lock.until > Date.now();
  }
  function ensureAdminConfirm() {
    if ($('adminConfirmModal')) return;
    inject(
      '<div class="modal" id="adminConfirmModal" hidden><form class="modal-card sm" id="acForm" role="dialog" aria-modal="true" aria-labelledby="acTitle">' +
      '<div class="login-hero"><span class="brand-logo"><img src="assets/logo.png" alt=""></span><h2 id="acTitle">Confirmar cambios</h2><p id="acSub"></p></div>' +
      '<div class="modal-body"><label class="sr-only" for="acPw">Contraseña del administrador general</label>' +
      '<div class="pw"><input class="input" id="acPw" type="password" placeholder="Contraseña del administrador general" autocomplete="off" required>' +
      '<button type="button" id="acToggle" aria-label="Mostrar contraseña"><i class="fa-solid fa-eye"></i></button></div>' +
      '<div class="error-msg" id="acErr" role="alert"></div></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-close>Cancelar</button>' +
      '<button type="submit" class="btn btn-primary" id="acBtn"><i class="fa-solid fa-shield-halved"></i> Confirmar</button></div>' +
      '</form></div>');
    const finish = (v) => { closeModal('adminConfirmModal'); if (adminResolve) { adminResolve(v); adminResolve = null; } };
    closeHandlers.adminConfirmModal = () => finish(false);
    $('acToggle').addEventListener('click', () => {
      const show = $('acPw').type === 'password';
      $('acPw').type = show ? 'text' : 'password';
      $('acToggle').innerHTML = '<i class="fa-solid ' + (show ? 'fa-eye-slash' : 'fa-eye') + '"></i>';
      $('acPw').focus();
    });
    $('acForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const lock = lockInfo();
      if (lock.until > Date.now()) { $('acErr').textContent = 'Demasiados intentos. Espera ' + Math.ceil((lock.until - Date.now()) / 1000) + ' s.'; return; }
      const pw = $('acPw').value;
      if (!pw) { $('acErr').textContent = 'Escribe la contraseña.'; return; }
      $('acBtn').disabled = true;
      try {
        const role = await verify(pw);
        if (role === 'full') { localStorage.removeItem('vh_lock'); finish(true); return; }
        let msg;
        if (role) msg = 'Esa contraseña no tiene permiso para este cambio. Se requiere la del administrador general.';
        else msg = registerFail() ? 'Demasiados intentos. Espera 60 s.' : 'Contraseña incorrecta.';
        $('acErr').textContent = msg;
        $('acForm').classList.add('shake');
        setTimeout(() => $('acForm').classList.remove('shake'), 400);
        $('acPw').select();
      } catch (err) {
        $('acErr').textContent = err.message;
      } finally {
        $('acBtn').disabled = false;
      }
    });
  }
  function confirmAdmin(opts) {
    opts = opts || {};
    ensureAdminConfirm();
    $('acTitle').textContent = opts.title || 'Confirmar cambios';
    $('acSub').textContent = opts.subtitle || 'Ingresa la contraseña del administrador general para continuar.';
    $('acPw').value = '';
    $('acPw').type = 'password';
    $('acErr').textContent = '';
    openModal('adminConfirmModal');
    setTimeout(() => $('acPw').focus(), 60);
    return new Promise((res) => { adminResolve = res; });
  }

  /* ---------- Pestañas de navegación ---------- */
  function renderNav(active) {
    const nav = $('navTabs');
    if (!nav) return;
    const tabs = [{ id: 'cronograma', href: 'index.html', icon: 'fa-calendar-days', label: 'Cronograma', show: true },
                  { id: 'asistencia', href: 'asistencia.html', icon: 'fa-chart-column', label: 'Asistencia', show: can('asistencia') }];
    const visible = tabs.filter((t) => t.show);
    nav.hidden = visible.length < 2;
    nav.innerHTML = visible.map((t) =>
      '<a href="' + t.href + '" class="' + (t.id === active ? 'active' : '') + '"' + (t.id === active ? ' aria-current="page"' : '') + '><i class="fa-solid ' + t.icon + '"></i><span>' + t.label + '</span></a>'
    ).join('');
  }

  /* ---------- Tema ---------- */
  const themeListeners = [];
  function isDark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function bindTheme(btn) {
    const sync = () => { btn.innerHTML = '<i class="fa-solid ' + (isDark() ? 'fa-sun' : 'fa-moon') + '"></i>'; };
    btn.addEventListener('click', () => {
      const next = isDark() ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('vh_theme', next);
      sync();
      themeListeners.forEach((fn) => fn(next));
    });
    sync();
  }
  function onTheme(fn) { themeListeners.push(fn); }

  /* ---------- Conexión ---------- */
  function bindConn(el) {
    if (!el) return;
    db.ref('.info/connected').on('value', (snap) => {
      const on = snap.val() === true;
      el.className = 'conn ' + (on ? 'online' : 'offline');
      el.querySelector('span').textContent = on ? 'En línea' : 'Sin conexión';
    });
  }

  window.VH = {
    db, MONTHS, WEEKDAYS, ROLE_LABEL,
    $, pad, toKey, parseKey, todayKey, esc, norm, cap, longDate, fmtTime, fmtNum,
    toast, openModal, closeModal, wireModals, modalOpen, confirmBox, closeHandlers,
    getRole, setRole, can, askLogin, confirmAdmin, renderNav,
    bindTheme, onTheme, isDark, bindConn
  };
})();
