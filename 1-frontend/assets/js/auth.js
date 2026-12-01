/* =============================================================
 * auth.js — 登录态 / 会话 / 导航栏 / 通用 UI 工具
 * 全局暴露：window.CES_AUTH、window.CES_UI
 * 依赖：api.js（window.API）
 * ============================================================= */
(function () {
  'use strict';

  var STORAGE_KEY = 'ces_user';
  var LOGIN_AT_KEY = 'ces_login_at';
  var ACTIVE_KEY = 'ces_last_active';
  var IDLE_MINUTES = 30;   // v1.7：無操作超過 30 分鐘自動登出
  var TOUCH_GAP_MS = 15000; // 更新 last_active 的節流間隔

  function clearSession() {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LOGIN_AT_KEY);
    localStorage.removeItem(ACTIVE_KEY);
  }

  /* =========================================================
   * CES_AUTH —— 会话与权限
   * =======================================================*/
  var CES_AUTH = {
    IDLE_MINUTES: IDLE_MINUTES,

    getUser: function () {
      try {
        var raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },

    setUser: function (user) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
      var now = new Date().getTime();
      localStorage.setItem(LOGIN_AT_KEY, String(now));
      localStorage.setItem(ACTIVE_KEY, String(now));
    },

    /** 記錄一次「有活動」（節流寫入，避免每次點擊都寫 localStorage） */
    touch: function () {
      if (!this.getUser()) return;
      try {
        var last = parseInt(localStorage.getItem(ACTIVE_KEY) || '0', 10);
        var now = new Date().getTime();
        if (!last || now - last > TOUCH_GAP_MS) {
          localStorage.setItem(ACTIVE_KEY, String(now));
        }
      } catch (e) { /* ignore */ }
    },

    /** 距離上次操作是否已逾時（v1.7） */
    isIdleExpired: function () {
      try {
        var last = parseInt(localStorage.getItem(ACTIVE_KEY) || '0', 10);
        if (!last) return false;
        return (new Date().getTime() - last) > IDLE_MINUTES * 60 * 1000;
      } catch (e) {
        return false;
      }
    },

    isRole: function () {
      var user = this.getUser();
      if (!user) return false;
      var roles = Array.prototype.slice.call(arguments);
      if (!roles.length) return true;
      return roles.indexOf(user.role) !== -1;
    },

    /** 未登录 → 跳登录页；逾時 → 跳登录页并提示；角色不符 → 回首页。返回当前用户。 */
    requireLogin: function (roles) {
      var user = this.getUser();
      var here = location.pathname.split('/').pop() + location.search;
      if (user && this.isIdleExpired()) {
        clearSession();
        location.replace('login.html?expired=1&next=' + encodeURIComponent(here || 'dashboard.html'));
        return null;
      }
      if (!user) {
        location.replace('login.html?next=' + encodeURIComponent(here || 'dashboard.html'));
        return null;
      }
      if (roles && roles.length && roles.indexOf(user.role) === -1) {
        location.replace('dashboard.html');
        return null;
      }
      this.touch();
      return user;
    },

    /** 登入（v1.7：必須帶 agreePrivacy=true，後端也會再檢查一次） */
    login: function (userID, password, agreePrivacy) {
      return API.login(userID, password, agreePrivacy === true).then(function (data) {
        CES_AUTH.setUser(data.user);
        return data.user;
      });
    },

    logout: function () {
      clearSession();
      location.href = 'login.html';
    }
  };

  /* =========================================================
   * CES_UI —— 导航、提示、格式化
   * =======================================================*/
  var CES_UI = {
    /* 注入导航栏到 <div id="ces-nav"> */
    renderNav: function (activePage) {
      var host = document.getElementById('ces-nav');
      if (!host) return;
      var user = CES_AUTH.getUser();
      if (!user) { host.innerHTML = ''; return; }

      var isStaff = user.role === 'Teacher' || user.role === 'Admin';
      var isAdmin = user.role === 'Admin';
      var initial = (user.name || '?').slice(0, 1);

      function item(page, href, icon, label) {
        var isActive = page === activePage;
        /* v1.8：目前頁面除視覺樣式外，另給讀屏軟體 aria-current */
        var active = isActive ? ' active' : '';
        var current = isActive ? ' aria-current="page"' : '';
        return '<li class="nav-item">' +
          '<a class="nav-link' + active + '" href="' + href + '"' + current + '>' +
          '<i class="bi ' + icon + '"></i> ' + label + '</a></li>';
      }

      host.innerHTML =
        '<nav class="navbar navbar-expand-lg ces-navbar sticky-top" aria-label="主導覽">' +
        '<div class="container-xxl">' +
        '<a class="navbar-brand d-flex align-items-center gap-2" href="dashboard.html">' +
        '<img src="assets/img/logo.png" alt="校園活動管理系統標誌" class="ces-logo">' +
        '<span class="ces-brand-text">校園活動管理系統' +
        '<span class="ces-brand-sub">馬君霖 · ICT SBA 專題研習</span></span></a>' +
        '<button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#cesNavCollapse"' +
        ' aria-label="切換導覽選單" aria-controls="cesNavCollapse" aria-expanded="false">' +
        '<span class="navbar-toggler-icon"></span></button>' +
        '<div class="collapse navbar-collapse" id="cesNavCollapse">' +
        '<ul class="navbar-nav me-auto mb-2 mb-lg-0">' +
        item('dashboard', 'dashboard.html', 'bi-calendar3', '主頁') +
        item('events', 'events.html', 'bi-list-ul', '活動') +
        (isStaff ? item('admin', 'admin.html', 'bi-sliders', '活動管理') : '') +
        (isStaff ? item('stats', 'stats.html', 'bi-bar-chart-line', '數據報表') : '') +
        '</ul>' +
        '<div class="d-flex align-items-center gap-2 ces-user-chip">' +
        '<span class="role-badge role-' + String(user.role).toLowerCase() + '">' +
        CES_UI.roleLabel(user.role) + '</span>' +
        '<span class="ces-avatar">' + CES_UI.escapeHtml(initial) + '</span>' +
        '<span class="ces-username">' + CES_UI.escapeHtml(user.name) + '</span>' +
        '<button class="btn btn-sm btn-outline-secondary" id="cesLogoutBtn" type="button">' +
        '<i class="bi bi-box-arrow-right"></i> 登出</button>' +
        '</div></div></div></nav>';

      var btn = document.getElementById('cesLogoutBtn');
      if (btn) btn.addEventListener('click', function () { CES_AUTH.logout(); });

      if (isAdmin && !document.getElementById('cesAdminLink')) {
        // 预留：管理员可在 admin 页看到用户权限 Tab，无需额外导航项
      }
    },

    /* 右下角 toast 提示 */
    toast: function (message, type) {
      type = type || 'success';
      var wrap = document.getElementById('cesToastWrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'cesToastWrap';
        wrap.className = 'toast-container position-fixed top-0 end-0 p-3';
        wrap.style.zIndex = '2000';
        document.body.appendChild(wrap);
      }
      var el = document.createElement('div');
      el.className = 'toast align-items-center text-bg-' + type + ' border-0';
      el.setAttribute('role', 'alert');
      el.innerHTML = '<div class="d-flex"><div class="toast-body">' +
        CES_UI.escapeHtml(message) + '</div>' +
        '<button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>';
      wrap.appendChild(el);
      var t = new bootstrap.Toast(el, { delay: 3000 });
      t.show();
      el.addEventListener('hidden.bs.toast', function () { el.remove(); });
    },

    /* 頁面頂部橫幅（重要操作結果；固定在導覽列下方，預設 5.2 秒後自動收起） */
    banner: function (message, type, opts) {
      type = type || 'success';
      opts = opts || {};
      var icons = {
        success: 'bi-check-circle-fill',
        warning: 'bi-exclamation-triangle-fill',
        danger: 'bi-x-octagon-fill',
        info: 'bi-info-circle-fill'
      };
      var nav = document.getElementById('ces-nav');
      function navBottom() {
        if (!nav) return 0;
        var rect = nav.getBoundingClientRect();
        /* sticky 導覽列被捲走時，橫幅改貼齊視窗頂端 */
        return Math.max(0, Math.round(rect.bottom));
      }
      var top = navBottom();
      var duration = opts.duration || 5200;
      var host = document.getElementById('cesBannerHost');
      if (!host) {
        host = document.createElement('div');
        host.id = 'cesBannerHost';
        host.className = 'ces-banner-host';
        document.body.appendChild(host);
      }
      host.style.top = top + 'px';
      /* 首次載入時字型/導覽列高度可能還沒算好（Edge 尤其明顯），補算兩次 */
      var fixTop = function () { if (host) host.style.top = navBottom() + 'px'; };
      if (window.requestAnimationFrame) requestAnimationFrame(fixTop);
      setTimeout(fixTop, 120);
      if (!host.__cesResizeBound) {
        host.__cesResizeBound = true;
        window.addEventListener('resize', fixTop);
      }
      host.innerHTML = '';
      var el = document.createElement('div');
      el.className = 'ces-banner ces-banner-' + type;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.innerHTML =
        '<i class="bi ' + (icons[type] || icons.info) + ' ces-banner-icon" aria-hidden="true"></i>' +
        '<span class="ces-banner-text">' + CES_UI.escapeHtml(message) + '</span>' +
        (opts.link
          ? '<a class="ces-banner-link" href="' + CES_UI.escapeHtml(opts.link.href) + '">' +
            CES_UI.escapeHtml(opts.link.text || '查看') + ' <i class="bi bi-arrow-right" aria-hidden="true"></i></a>'
          : '') +
        '<button type="button" class="btn-close ces-banner-close" aria-label="關閉提示"></button>' +
        '<span class="ces-banner-bar" aria-hidden="true"></span>';
      host.appendChild(el);

      var closed = false;
      var timer = null;
      function close() {
        if (closed) return;
        closed = true;
        if (timer) { clearTimeout(timer); timer = null; }
        el.classList.add('is-leaving');
        setTimeout(function () { if (host && host.parentNode) host.innerHTML = ''; }, 260);
      }
      el.querySelector('.ces-banner-close').addEventListener('click', close);
      timer = setTimeout(close, duration);
      el.addEventListener('mouseenter', function () { if (timer) { clearTimeout(timer); timer = null; } });
      el.addEventListener('mouseleave', function () { if (!closed) timer = setTimeout(close, 2200); });
      return el;
    },

    /* 通用确认框，返回 Promise<boolean> */
    confirmDialog: function (opts) {
      opts = opts || {};
      return new Promise(function (resolve) {
        var id = 'cesConfirmModal';
        var old = document.getElementById(id);
        if (old) old.remove();
        var wrap = document.createElement('div');
        wrap.innerHTML =
          '<div class="modal fade" id="' + id + '" tabindex="-1">' +
          '<div class="modal-dialog modal-dialog-centered"><div class="modal-content">' +
          '<div class="modal-header"><h5 class="modal-title">' + CES_UI.escapeHtml(opts.title || '確認') + '</h5>' +
          '<button type="button" class="btn-close" data-bs-dismiss="modal"></button></div>' +
          '<div class="modal-body">' + (opts.body || '') + '</div>' +
          '<div class="modal-footer">' +
          '<button type="button" class="btn btn-outline-secondary" data-bs-dismiss="modal">' +
          CES_UI.escapeHtml(opts.cancelText || '取消') + '</button>' +
          '<button type="button" class="btn btn-primary" id="cesConfirmOk">' +
          CES_UI.escapeHtml(opts.okText || '確定') + '</button>' +
          '</div></div></div></div>';
        var modalEl = wrap.firstElementChild;
        document.body.appendChild(modalEl);
        var modal = new bootstrap.Modal(modalEl);
        var resolved = false;
        modalEl.addEventListener('hidden.bs.modal', function () {
          if (!resolved) resolve(false);
          modal.dispose();
          modalEl.remove();
        });
        modalEl.querySelector('#cesConfirmOk').addEventListener('click', function () {
          resolved = true;
          modal.hide();
          resolve(true);
        });
        modal.show();
      });
    },

    /* 日期格式化 */
    fmtDT: function (s) {
      if (!s) return '';
      return String(s).replace(/-/g, '/').replace('T', ' ');
    },
    fmtDate: function (s) {
      if (!s) return '';
      return String(s).slice(0, 10).replace(/-/g, '/');
    },
    fmtTime: function (s) {
      if (!s) return '';
      var m = String(s).match(/(\d{2}:\d{2})/);
      return m ? m[1] : '';
    },

    /* HTML 转义，所有用户数据插入 innerHTML 前必须调用 */
    escapeHtml: function (s) {
      return String(s === null || s === undefined ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },

    roleLabel: function (role) {
      return ({ Student: '學生', Teacher: '老師', Admin: '管理員' })[role] || role || '';
    },

    statusBadge: function (status) {
      var map = {
        Confirmed: ['is-confirmed', '已確認'],
        Waitlist: ['is-waitlist', '候補中'],
        Cancelled: ['is-cancelled', '已取消']
      };
      var it = map[status];
      if (!it) return '<span class="badge-status is-none">未報名</span>';
      return '<span class="badge-status ' + it[0] + '">' + it[1] + '</span>';
    },

    qs: function (name) {
      var m = new RegExp('[?&]' + encodeURIComponent(name) + '=([^&#]*)').exec(location.search);
      return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null;
    },

    loading: function (el, on) {
      if (!el) return;
      if (on) {
        el.classList.add('is-loading');
        el.setAttribute('aria-busy', 'true');
      } else {
        el.classList.remove('is-loading');
        el.removeAttribute('aria-busy');
      }
    }
  };

  window.CES_AUTH = CES_AUTH;
  window.CES_UI = CES_UI;
})();
