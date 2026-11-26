/* CampusPulse OS — Adaptive Multi-Device & Mobile-Ready SPA */

const nativeBridge = window.CampusNative || {
  isNative: () => false,
  getPlatform: () => 'web',
  getDefaultApiOrigin: () => window.location.origin,
  initNativeShell: async () => {},
  syncStatusBarTheme: async () => {},
  captureEvidencePhoto: async () => null,
  shareContent: async ({ title, text, url }) => {
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return true;
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${title}\n${text}`);
      return 'copied';
    }
    return false;
  },
};

function resolveInitialApiBase() {
  const saved = localStorage.getItem('cp_api_base');
  if (saved) return saved.replace(/\/+$/, '');
  return nativeBridge.getDefaultApiOrigin().replace(/\/+$/, '');
}

const state = {
  apiBase: resolveInitialApiBase(),
  token: localStorage.getItem('cp_token') || null,
  user: JSON.parse(localStorage.getItem('cp_user') || 'null'),
  demoUsers: [],
  demoPassword: '',
  tickets: [],
  metrics: null,
  healthMatrix: [],
  qrCatalog: [],
  activeZoneFilter: '',
  currentTicketId: null,
  charts: { category: null, priority: null, technician: null },
  selectedAssignTicket: null,
  capturedPhotoFile: null,
  isOnline: navigator.onLine !== false,
  viewMode: localStorage.getItem('cp_view_mode') || '3d',
  twinSkyDark: localStorage.getItem('cp_twin_sky') === 'night',
  twinState: null,
  twinInstance: null,
};

function apiUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  return `${state.apiBase}${path.startsWith('/') ? path : `/${path}`}`;
}

const ROLE_COLORS = {
  admin: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30',
  technician: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30',
  reporter: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
};

const STATUS_BADGES = {
  Open: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
  Assigned: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/30',
  'In Progress': 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30',
  Resolved: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
};

const PRIORITY_BADGES = {
  Critical: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30',
  High: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-orange-500/30',
  Medium: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30',
  Low: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border border-slate-500/30',
};

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const palette = {
    success: 'border-emerald-500/40 bg-emerald-950/95 text-emerald-100',
    error: 'border-rose-500/40 bg-rose-950/95 text-rose-100',
    warning: 'border-amber-500/40 bg-amber-950/95 text-amber-100',
    info: 'border-indigo-500/40 bg-slate-900/95 text-slate-100',
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-3 rounded-xl border shadow-xl text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${palette[type] || palette.info}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span><button type="button" onclick="this.parentElement.remove()" class="opacity-70 hover:opacity-100 px-1">✕</button>`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

function updateOfflineBanner(connected, reason = '') {
  state.isOnline = connected;
  const banner = document.getElementById('offline-banner');
  const text = document.getElementById('offline-banner-text');
  if (!banner) return;
  if (connected) {
    banner.classList.add('hidden');
  } else {
    text.textContent = reason || 'Offline — Waiting for network or CampusPulse server connection.';
    banner.classList.remove('hidden');
  }
}

function toggleTheme() {
  const root = document.documentElement;
  root.classList.toggle('dark');
  const isDark = root.classList.contains('dark');
  localStorage.setItem('cp_theme', isDark ? 'dark' : 'light');
  nativeBridge.syncStatusBarTheme(isDark);
  if (state.metrics && state.user?.role === 'admin') {
    renderAdminCharts();
  }
}

function initTheme() {
  const saved = localStorage.getItem('cp_theme');
  const isDark = saved !== 'light';
  document.documentElement.classList.toggle('dark', isDark);
  nativeBridge.syncStatusBarTheme(isDark);
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) {
    headers['Authorization'] = `Bearer ${state.token}`;
  }
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  let resp;
  try {
    resp = await fetch(apiUrl(path), { ...options, headers });
  } catch (networkErr) {
    updateOfflineBanner(false, `Cannot reach ${state.apiBase}. Check Wi-Fi or Server URL.`);
    const err = new Error(`Network error reaching ${state.apiBase}`);
    err.isNetwork = true;
    throw err;
  }

  updateOfflineBanner(true);
  let data = null;
  const ct = resp.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    data = await resp.json();
  }
  if (!resp.ok) {
    if (resp.status === 401 && path !== '/auth/login') {
      logout();
    }
    const detail = data?.detail;
    const msg = Array.isArray(detail)
      ? detail.map((d) => `${d.loc?.slice(-1)[0] || 'field'}: ${d.msg}`).join('; ')
      : detail || `HTTP ${resp.status}`;
    const err = new Error(msg);
    err.status = resp.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function loadDemoUsers() {
  try {
    const res = await apiFetch('/auth/demo-users');
    state.demoUsers = res.users || [];
    state.demoPassword = res.demo_password || '';
    renderDemoLoginCards();
    renderRoleSwitcherMenu();
    const lbl = document.getElementById('login-server-label');
    if (lbl) lbl.textContent = state.apiBase.replace(/^https?:\/\//, '');
  } catch (e) {
    const lbl = document.getElementById('login-server-label');
    if (lbl) lbl.textContent = 'Server Unreachable';
    console.error('Failed to load demo users', e);
  }
}

function renderDemoLoginCards() {
  const grid = document.getElementById('demo-users-grid');
  if (!grid) return;
  if (!state.demoUsers.length) {
    grid.innerHTML = `<div class="col-span-full p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs">Unable to load demo accounts from <code class="mono">${escapeHtml(state.apiBase)}</code>. Tap the Server icon to configure the backend URL.</div>`;
    return;
  }
  grid.innerHTML = state.demoUsers
    .map(
      (u) => `
    <button type="button" onclick="quickDemoLogin('${escapeHtml(u.email)}')"
      class="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-500/60 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 transition group">
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <span class="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${ROLE_COLORS[u.role] || ''}">${escapeHtml(u.role)}</span>
        <span class="text-[11px] text-indigo-600 dark:text-indigo-400 sm:opacity-0 sm:group-hover:opacity-100 font-semibold transition">Login →</span>
      </div>
      <div class="font-bold text-sm">${escapeHtml(u.name)}</div>
      <div class="text-xs text-slate-500 dark:text-slate-400">${escapeHtml(u.department)}</div>
      <div class="text-[11px] text-slate-400 mt-1 truncate">${escapeHtml(u.persona_label || u.email)}</div>
    </button>
  `
    )
    .join('');
}

function renderRoleSwitcherMenu() {
  const html = state.demoUsers
    .map(
      (u) => `
    <button type="button" onclick="quickDemoLogin('${escapeHtml(u.email)}'); toggleRoleSwitcher(false); closeAccountSheet();"
      class="w-full text-left px-2.5 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 ${
        state.user?.user_id === u.user_id ? 'bg-indigo-50 dark:bg-indigo-950/40' : ''
      }">
      <div class="min-w-0">
        <div class="text-xs font-semibold truncate">${escapeHtml(u.name)}</div>
        <div class="text-[11px] text-slate-500 dark:text-slate-400 truncate">${escapeHtml(u.department)}</div>
      </div>
      <span class="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${ROLE_COLORS[u.role] || ''}">${escapeHtml(u.role)}</span>
    </button>
  `
    )
    .join('');

  const list = document.getElementById('role-switcher-list');
  if (list) list.innerHTML = html;
  const sheetList = document.getElementById('account-sheet-personas');
  if (sheetList) sheetList.innerHTML = html;
}

function toggleRoleSwitcher(force) {
  const menu = document.getElementById('role-switcher-menu');
  if (!menu) return;
  if (typeof force === 'boolean') {
    menu.classList.toggle('hidden', !force);
  } else {
    menu.classList.toggle('hidden');
  }
}

function openAccountSheet() {
  const u = state.user;
  if (!u) return;
  document.getElementById('account-sheet-summary').innerHTML = `
    <div class="flex items-center justify-between">
      <span class="font-bold text-sm">${escapeHtml(u.name)}</span>
      <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase ${ROLE_COLORS[u.role] || ''}">${escapeHtml(u.role)}</span>
    </div>
    <div class="text-slate-500 dark:text-slate-400">${escapeHtml(u.email)} • ${escapeHtml(u.department)}</div>
    <div class="mono text-[11px] text-slate-400">Platform: ${escapeHtml(nativeBridge.getPlatform())} • API: ${escapeHtml(state.apiBase)}</div>
  `;
  renderRoleSwitcherMenu();
  document.getElementById('account-sheet').classList.remove('hidden');
  lucide.createIcons();
}

function closeAccountSheet() {
  document.getElementById('account-sheet').classList.add('hidden');
}

function navigateSection(section) {
  if (section === 'twin') {
    document.getElementById('twin-stage-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  if (section === 'health') {
    const adminSec = document.getElementById('admin-command-section');
    if (adminSec && !adminSec.classList.contains('hidden')) {
      adminSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      document.getElementById('kpi-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return;
  }
  document.getElementById('queue-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function performLogin(email, password) {
  try {
    const res = await apiFetch('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    state.token = res.access_token;
    state.user = res.user;
    localStorage.setItem('cp_token', state.token);
    localStorage.setItem('cp_user', JSON.stringify(state.user));
    showToast(`Signed in as ${res.user.name} (${res.user.role})`, 'success');
    await enterWorkspace();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function quickDemoLogin(email) {
  await performLogin(email, state.demoPassword || 'CampusPulse@2026');
}

function logout() {
  state.token = null;
  state.user = null;
  localStorage.removeItem('cp_token');
  localStorage.removeItem('cp_user');
  if (state.twinInstance) {
    state.twinInstance.setPaused(true);
  }
  closeTwinInspector();
  closeTicketDetail();
  closeNewTicketModal();
  closeQrDrawer();
  closeAssignModal();
  document.getElementById('app-view').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
}

async function enterWorkspace() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');

  const u = state.user;
  const roleBadge = document.getElementById('nav-role-badge');
  roleBadge.className = `px-1.5 py-0.5 rounded-md font-semibold uppercase text-[10px] ${ROLE_COLORS[u.role] || ''}`;
  roleBadge.textContent = u.role;
  document.getElementById('nav-user-name').textContent = u.name;

  const platformLabel = {
    android: 'Android App',
    ios: 'iOS App',
    web: 'Web Workspace',
  }[nativeBridge.getPlatform()] || 'Workspace';
  const pillEl = document.getElementById('header-platform-pill');
  if (pillEl) pillEl.textContent = `${platformLabel} • ${state.apiBase.replace(/^https?:\/\//, '')}`;

  const titles = {
    admin: ['Campus Operations Mission Control', `${u.name} • Full campus visibility, dispatch & SLA analytics`],
    technician: ['Technician Action Bench', `${u.name} (${u.department}) • Assigned repair & resolution queue`],
    reporter: ['Reporter Issue Desk', `${u.name} (${u.department}) • Report lab issues & track live SLAs`],
  };
  const [wt, ws] = titles[u.role] || ['Mission Control', ''];
  document.getElementById('workspace-title').textContent = wt;
  document.getElementById('workspace-subtitle').textContent = ws;
  document.getElementById('queue-title').textContent =
    u.role === 'admin' ? 'All Campus Tickets' : u.role === 'technician' ? 'My Assigned Queue' : 'My Submitted Tickets';

  const isAdmin = u.role === 'admin';
  document.getElementById('admin-command-section').classList.toggle('hidden', !isAdmin);
  const railHealthBtn = document.getElementById('rail-health-btn');
  if (railHealthBtn) railHealthBtn.classList.toggle('hidden', !isAdmin);

  renderRoleSwitcherMenu();
  applyViewModeUI();
  await refreshAll();
  lucide.createIcons();
}

async function refreshAll() {
  if (!state.token) return;
  await Promise.all([
    loadMetrics(),
    loadTickets(),
    loadTwinState(),
    state.user?.role === 'admin' ? loadHealthMatrix() : Promise.resolve(),
  ]);
}

async function loadMetrics() {
  try {
    state.metrics = await apiFetch('/dashboard/metrics');
    renderKpiCards();
    if (state.user?.role === 'admin') {
      renderAdminCharts();
    }
  } catch (err) {
    if (!err.isNetwork) showToast(`Metrics error: ${err.message}`, 'error');
  }
}

function renderKpiCards() {
  const m = state.metrics;
  const grid = document.getElementById('kpi-grid');
  if (!m || !grid) return;

  const myActive = state.tickets.filter((t) => t.status !== 'Resolved').length;
  const myResolved = state.tickets.filter((t) => t.status === 'Resolved').length;
  const isAdmin = state.user?.role === 'admin';

  const cards = isAdmin
    ? [
        { label: 'Active Open Queue', value: m.open_tickets, sub: `${m.unassigned_open_tickets} awaiting dispatch`, icon: 'inbox', accent: 'text-amber-500' },
        { label: 'Resolved Tickets', value: m.resolved_tickets, sub: `of ${m.total_tickets} total logged`, icon: 'check-circle-2', accent: 'text-emerald-500' },
        { label: 'Avg Resolution', value: `${m.avg_resolution_hours}h`, sub: `${m.avg_resolution_minutes} mins avg`, icon: 'timer', accent: 'text-cyan-500' },
        { label: 'SLA Compliance', value: `${m.sla_compliance_pct}%`, sub: `${m.resolved_sla_compliance_pct}% on resolved`, icon: 'shield-check', accent: 'text-indigo-500' },
        { label: 'SLA Breached', value: m.breached_count, sub: `${m.at_risk_count} at risk (<30m)`, icon: 'flame', accent: 'text-rose-500' },
      ]
    : [
        { label: 'My Active Tickets', value: myActive, sub: 'Open / Assigned / In Progress', icon: 'layers', accent: 'text-indigo-500' },
        { label: 'My Resolved', value: myResolved, sub: 'Completed issues', icon: 'check-circle-2', accent: 'text-emerald-500' },
        { label: 'Campus Open Load', value: m.open_tickets, sub: `${m.unassigned_open_tickets} unassigned`, icon: 'activity', accent: 'text-amber-500' },
        { label: 'Campus Avg Fix', value: `${m.avg_resolution_hours}h`, sub: `${m.avg_resolution_minutes} mins`, icon: 'timer', accent: 'text-cyan-500' },
        { label: 'Campus SLA Health', value: `${m.sla_compliance_pct}%`, sub: `${m.breached_count} breached campus-wide`, icon: 'shield-check', accent: 'text-emerald-500' },
      ];

  grid.innerHTML = cards
    .map(
      (c) => `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 shadow-sm min-w-0">
      <div class="flex items-center justify-between gap-1 mb-1.5">
        <span class="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">${escapeHtml(c.label)}</span>
        <i data-lucide="${c.icon}" class="w-4 h-4 ${c.accent} shrink-0"></i>
      </div>
      <div class="text-xl sm:text-2xl font-extrabold tracking-tight mono">${escapeHtml(c.value)}</div>
      <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">${escapeHtml(c.sub)}</div>
    </div>
  `
    )
    .join('');
  lucide.createIcons();
}

async function loadHealthMatrix() {
  try {
    const res = await apiFetch('/campus/health-matrix');
    state.healthMatrix = res.zones || [];
    renderHealthMatrix();
  } catch (err) {
    console.error(err);
  }
}

function renderHealthMatrix() {
  const grid = document.getElementById('health-matrix-grid');
  if (!grid) return;
  const styles = {
    Red: 'border-rose-500/40 bg-rose-500/5 hover:bg-rose-500/10',
    Amber: 'border-amber-500/40 bg-amber-500/5 hover:bg-amber-500/10',
    Green: 'border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/10',
  };
  const dot = {
    Red: 'bg-rose-500 animate-pulse',
    Amber: 'bg-amber-500',
    Green: 'bg-emerald-500',
  };
  const badge = {
    Red: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
    Amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    Green: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  };

  grid.innerHTML = state.healthMatrix
    .map(
      (z) => `
    <button type="button" onclick="filterByZone('${escapeHtml(z.zone)}')"
      class="text-left p-3.5 sm:p-4 rounded-xl border transition min-w-0 ${styles[z.health] || ''} ${
        state.activeZoneFilter === z.zone ? 'ring-2 ring-indigo-500' : ''
      }">
      <div class="flex items-center justify-between gap-2 mb-1.5">
        <span class="font-bold text-sm flex items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full shrink-0 ${dot[z.health] || ''}"></span>
          <span class="truncate">${escapeHtml(z.zone)}</span>
        </span>
        <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${badge[z.health] || ''}">${escapeHtml(z.health)}</span>
      </div>
      <div class="text-xs text-slate-500 dark:text-slate-400 truncate">${escapeHtml(z.building)}</div>
      <div class="mt-2.5 flex items-center justify-between gap-2 text-xs">
        <span class="font-medium truncate">${escapeHtml(z.status_label)}</span>
        <span class="mono text-slate-500 dark:text-slate-400 shrink-0">${z.active_tickets} active${z.breached_tickets ? ` • <span class="text-rose-500 font-bold">${z.breached_tickets} breached</span>` : ''}</span>
      </div>
    </button>
  `
    )
    .join('');
}

function filterByZone(zone) {
  state.activeZoneFilter = zone;
  document.getElementById('filter-search').value = zone;
  document.getElementById('clear-zone-btn').classList.remove('hidden');
  renderHealthMatrix();
  loadTickets();
  navigateSection('queue');
}

function clearZoneFilter() {
  state.activeZoneFilter = '';
  document.getElementById('filter-search').value = '';
  document.getElementById('clear-zone-btn').classList.add('hidden');
  renderHealthMatrix();
  loadTickets();
}

function renderAdminCharts() {
  const m = state.metrics;
  if (!m || typeof Chart === 'undefined') return;
  const isDark = document.documentElement.classList.contains('dark');
  const textColor = isDark ? '#cbd5e1' : '#334155';
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

  ['category', 'priority', 'technician'].forEach((k) => {
    if (state.charts[k]) {
      state.charts[k].destroy();
    }
  });

  state.charts.category = new Chart(document.getElementById('chart-category'), {
    type: 'doughnut',
    data: {
      labels: Object.keys(m.by_category),
      datasets: [
        {
          data: Object.values(m.by_category),
          backgroundColor: ['#6366f1', '#06b6d4', '#f59e0b', '#10b981'],
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color: textColor, boxWidth: 10, font: { size: 11 } } } },
    },
  });

  state.charts.priority = new Chart(document.getElementById('chart-priority'), {
    type: 'bar',
    data: {
      labels: Object.keys(m.by_priority),
      datasets: [
        {
          label: 'Tickets',
          data: Object.values(m.by_priority),
          backgroundColor: ['#f43f5e', '#f97316', '#0ea5e9', '#64748b'],
          borderRadius: 6,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: textColor, font: { size: 11 } }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { stepSize: 1, color: textColor }, grid: { color: gridColor } },
      },
    },
  });

  state.charts.technician = new Chart(document.getElementById('chart-technician'), {
    type: 'bar',
    data: {
      labels: m.by_technician.map((t) => t.name.split(' ')[0]),
      datasets: [
        { label: 'Active', data: m.by_technician.map((t) => t.assigned + t.in_progress), backgroundColor: '#6366f1', borderRadius: 4 },
        { label: 'Resolved', data: m.by_technician.map((t) => t.resolved), backgroundColor: '#10b981', borderRadius: 4 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color: textColor, boxWidth: 10, font: { size: 11 } } } },
      scales: {
        x: { stacked: true, ticks: { color: textColor, font: { size: 11 } }, grid: { display: false } },
        y: { stacked: true, beginAtZero: true, ticks: { stepSize: 1, color: textColor }, grid: { color: gridColor } },
      },
    },
  });
}

let searchDebounce = null;
function debouncedLoadTickets() {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(loadTickets, 220);
}

async function loadTickets() {
  const params = new URLSearchParams();
  const statusVal = document.getElementById('filter-status')?.value;
  const prioVal = document.getElementById('filter-priority')?.value;
  const catVal = document.getElementById('filter-category')?.value;
  const searchVal = document.getElementById('filter-search')?.value.trim();
  const overdueOnly = document.getElementById('filter-overdue')?.checked;

  if (statusVal) params.set('status', statusVal);
  if (prioVal) params.set('priority', prioVal);
  if (catVal) params.set('category', catVal);
  if (searchVal) params.set('search', searchVal);
  if (overdueOnly) params.set('overdue_only', 'true');

  try {
    const res = await apiFetch(`/tickets?${params.toString()}`);
    state.tickets = res.tickets || [];
    document.getElementById('ticket-count-badge').textContent = state.tickets.length;
    renderTicketsList();
    if (state.metrics) renderKpiCards();
  } catch (err) {
    if (!err.isNetwork) showToast(`Failed to load tickets: ${err.message}`, 'error');
  }
}

function formatCountdown(deadlineIso, status) {
  if (status === 'Resolved') {
    return { text: 'SLA Closed', cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' };
  }
  const diffSec = Math.floor((new Date(deadlineIso).getTime() - Date.now()) / 1000);
  if (diffSec <= 0) {
    const over = Math.abs(diffSec);
    const hrs = Math.floor(over / 3600);
    const mins = Math.floor((over % 3600) / 60);
    return {
      text: `BREACHED -${hrs}h ${mins}m`,
      cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/40 animate-pulse',
    };
  }
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (diffSec <= 1800) {
    return {
      text: `At Risk ${mins}m ${secs}s`,
      cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
    };
  }
  return {
    text: `On Track ${hrs}h ${mins}m`,
    cls: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/20',
  };
}

function renderTicketsList() {
  const list = document.getElementById('tickets-list');
  if (!list) return;
  if (state.tickets.length === 0) {
    list.innerHTML = `
      <div class="p-10 text-center text-slate-500 dark:text-slate-400">
        <i data-lucide="inbox" class="w-10 h-10 mx-auto mb-2 opacity-40"></i>
        <p class="text-sm font-semibold">No tickets match the current view.</p>
        <p class="text-xs mt-1">Adjust filters or tap "Report" to create a new ticket.</p>
      </div>`;
    lucide.createIcons();
    return;
  }

  const role = state.user?.role;
  list.innerHTML = state.tickets
    .map((t) => {
      const sla = formatCountdown(t.sla_deadline, t.status);
      const persistFlag = t.issue_persists_flag
        ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30">⚑ Issue Persists</span>`
        : '';
      const quickAction =
        role === 'admin' && t.status === 'Open'
          ? `<button type="button" onclick="event.stopPropagation(); openAssignModal('${escapeHtml(t.ticket_id)}')" class="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">Assign Tech</button>`
          : role === 'technician' && t.status === 'Assigned'
          ? `<button type="button" onclick="event.stopPropagation(); startWork('${escapeHtml(t.ticket_id)}', ${t.version})" class="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold">Start Work</button>`
          : role === 'technician' && t.status === 'In Progress'
          ? `<button type="button" onclick="event.stopPropagation(); openTicketDetail('${escapeHtml(t.ticket_id)}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">Resolve</button>`
          : '';

      return `
      <div role="button" tabindex="0" onclick="openTicketDetail('${escapeHtml(t.ticket_id)}')" onkeydown="if(event.key==='Enter')openTicketDetail('${escapeHtml(t.ticket_id)}')"
        class="p-4 sm:p-5 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0 space-y-1.5">
          <div class="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span class="mono text-xs font-bold text-indigo-600 dark:text-indigo-400">${escapeHtml(t.ticket_id)}</span>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_BADGES[t.status] || ''}">${escapeHtml(t.status)}</span>
            <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${PRIORITY_BADGES[t.priority] || ''}">${escapeHtml(t.priority)}</span>
            <span data-sla-deadline="${escapeHtml(t.sla_deadline)}" data-sla-status="${escapeHtml(t.status)}"
              class="sla-badge mono px-2 py-0.5 rounded-full text-[11px] font-semibold border ${sla.cls}">${escapeHtml(sla.text)}</span>
            ${persistFlag}
          </div>
          <h4 class="font-bold text-sm sm:text-base line-clamp-2 sm:truncate">${escapeHtml(t.title)}</h4>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span class="inline-flex items-center gap-1"><i data-lucide="map-pin" class="w-3.5 h-3.5 shrink-0"></i> ${escapeHtml(t.location)}</span>
            <span class="inline-flex items-center gap-1"><i data-lucide="building-2" class="w-3.5 h-3.5 shrink-0"></i> ${escapeHtml(t.department)}</span>
            <span class="inline-flex items-center gap-1"><i data-lucide="tag" class="w-3.5 h-3.5 shrink-0"></i> ${escapeHtml(t.category)}</span>
            <span class="inline-flex items-center gap-1"><i data-lucide="user-check" class="w-3.5 h-3.5 shrink-0"></i> ${t.technician_name ? escapeHtml(t.technician_name) : 'Unassigned'}</span>
          </div>
        </div>
        <div class="flex items-center justify-end gap-2 shrink-0">
          ${quickAction}
          <span class="p-1.5 rounded-lg text-slate-400 hidden sm:inline-flex"><i data-lucide="chevron-right" class="w-4 h-4"></i></span>
        </div>
      </div>
    `;
    })
    .join('');
  lucide.createIcons();
}

// Live SLA ticking every 1 second without re-fetching
setInterval(() => {
  const clockEl = document.getElementById('live-clock');
  if (clockEl) {
    clockEl.textContent = new Date().toLocaleTimeString();
  }
  document.querySelectorAll('.sla-badge').forEach((el) => {
    const deadline = el.getAttribute('data-sla-deadline');
    const st = el.getAttribute('data-sla-status');
    if (!deadline || !st) return;
    const sla = formatCountdown(deadline, st);
    el.textContent = sla.text;
    el.className = `sla-badge mono px-2 py-0.5 rounded-full text-[11px] font-semibold border ${sla.cls}`;
  });
}, 1000);

// NEW TICKET, NATIVE CAMERA CAPTURE & DUPLICATE CHECK
function openNewTicketModal(prefill = null) {
  document.getElementById('new-ticket-form').reset();
  clearSelectedPhoto();
  document.getElementById('duplicate-warning-banner').classList.add('hidden');

  const camBtn = document.getElementById('nt-native-camera-btn');
  if (camBtn) {
    camBtn.classList.toggle('hidden', !nativeBridge.isNative());
  }

  if (prefill) {
    if (prefill.location) document.getElementById('nt-location').value = prefill.location;
    if (prefill.department) document.getElementById('nt-department').value = prefill.department;
    if (prefill.category) document.getElementById('nt-category').value = prefill.category;
  }
  document.getElementById('new-ticket-modal').classList.remove('hidden');
  if (prefill?.location) {
    runDuplicateCheck();
  }
  lucide.createIcons();
}

function closeNewTicketModal() {
  document.getElementById('new-ticket-modal').classList.add('hidden');
}

function previewSelectedFile(input) {
  const file = input.files?.[0];
  if (!file) {
    clearSelectedPhoto();
    return;
  }
  state.capturedPhotoFile = file;
  showPhotoPreview(file);
}

function showPhotoPreview(file) {
  const box = document.getElementById('nt-file-preview');
  const thumb = document.getElementById('nt-file-thumb');
  const nameEl = document.getElementById('nt-file-name');
  if (!box || !thumb || !nameEl) return;
  nameEl.textContent = `${file.name} (${(file.size / 1024).toFixed(0)} KB)`;
  const reader = new FileReader();
  reader.onload = () => {
    thumb.src = reader.result;
    box.classList.remove('hidden');
    box.classList.add('flex');
  };
  reader.readAsDataURL(file);
}

function clearSelectedPhoto() {
  state.capturedPhotoFile = null;
  const input = document.getElementById('nt-file');
  if (input) input.value = '';
  const box = document.getElementById('nt-file-preview');
  if (box) {
    box.classList.add('hidden');
    box.classList.remove('flex');
  }
}

async function captureNewTicketPhoto() {
  try {
    const file = await nativeBridge.captureEvidencePhoto('prompt');
    if (file) {
      state.capturedPhotoFile = file;
      showPhotoPreview(file);
      showToast('Photo captured and ready to attach.', 'success');
    }
  } catch (err) {
    showToast(err.message || 'Camera capture cancelled', 'warning');
  }
}

let dupTimer = null;
function debouncedDuplicateCheck() {
  clearTimeout(dupTimer);
  dupTimer = setTimeout(runDuplicateCheck, 280);
}

async function runDuplicateCheck() {
  const loc = document.getElementById('nt-location').value.trim();
  const cat = document.getElementById('nt-category').value;
  const title = document.getElementById('nt-title').value.trim();
  const banner = document.getElementById('duplicate-warning-banner');
  const list = document.getElementById('duplicate-matches-list');

  if (loc.length < 3 && title.length < 4) {
    banner.classList.add('hidden');
    return;
  }
  try {
    const params = new URLSearchParams({ location: loc, category: cat, title });
    const res = await apiFetch(`/tickets/duplicate-check?${params.toString()}`);
    if (res.duplicate_warning && res.matches.length > 0) {
      list.innerHTML = res.matches
        .map(
          (m) => `
        <div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/60 dark:bg-slate-900/70 border border-amber-500/20">
          <div class="min-w-0">
            <div class="font-semibold truncate"><span class="mono">${escapeHtml(m.ticket_id)}</span> — ${escapeHtml(m.title)}</div>
            <div class="text-[11px] opacity-80 truncate">${escapeHtml(m.status)} • ${escapeHtml(m.location)} • ${escapeHtml(m.match_reason)}</div>
          </div>
          <button type="button" onclick="openTicketDetail('${escapeHtml(m.ticket_id)}')" class="shrink-0 px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px]">Inspect</button>
        </div>
      `
        )
        .join('');
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  } catch (e) {
    console.error(e);
  }
}

document.getElementById('new-ticket-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const formData = new FormData();
  formData.append('title', document.getElementById('nt-title').value.trim());
  formData.append('category', document.getElementById('nt-category').value);
  formData.append('priority', document.getElementById('nt-priority').value);
  formData.append('location', document.getElementById('nt-location').value.trim());
  formData.append('department', document.getElementById('nt-department').value);
  formData.append('description', document.getElementById('nt-description').value.trim());

  const fileInput = document.getElementById('nt-file');
  const fileToUpload = state.capturedPhotoFile || (fileInput.files && fileInput.files[0]) || null;
  if (fileToUpload) {
    formData.append('file', fileToUpload, fileToUpload.name || 'evidence.jpg');
  }

  try {
    const created = await apiFetch('/tickets', { method: 'POST', body: formData });
    closeNewTicketModal();
    showToast(`Ticket ${created.ticket_id} created (${created.priority} SLA)`, 'success');
    await refreshAll();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// TICKET DETAIL MODAL + IN-APP LIGHTBOX + NATIVE SHARE
async function openTicketDetail(ticketId) {
  try {
    const t = await apiFetch(`/tickets/${ticketId}`);
    state.currentTicketId = ticketId;
    renderTicketDetail(t);
    document.getElementById('ticket-detail-modal').classList.remove('hidden');
    lucide.createIcons();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function closeTicketDetail() {
  document.getElementById('ticket-detail-modal').classList.add('hidden');
  state.currentTicketId = null;
}

function openLightbox(url, caption) {
  document.getElementById('lightbox-img').src = url;
  document.getElementById('lightbox-caption').textContent = caption;
  document.getElementById('lightbox-modal').classList.remove('hidden');
  lucide.createIcons();
}

function closeLightbox() {
  document.getElementById('lightbox-modal').classList.add('hidden');
  document.getElementById('lightbox-img').src = '';
}

async function shareTicket(ticketId, title, status, location) {
  try {
    const res = await nativeBridge.shareContent({
      title: `CampusPulse ${ticketId}`,
      text: `[${status}] ${title} — ${location} (Rathinam Technical Campus)`,
      url: `campuspulse://ticket/${ticketId}`,
    });
    if (res === 'copied') {
      showToast('Ticket summary copied to clipboard.', 'success');
    }
  } catch (err) {
    console.warn('Share cancelled or unavailable', err);
  }
}

function renderTicketDetail(t) {
  const role = state.user?.role;
  const isAssignedTech = role === 'technician' && t.technician_id === state.user.user_id;
  const isReporterOwner = t.reporter_id === state.user?.user_id;
  const sla = formatCountdown(t.sla_deadline, t.status);

  let actionSection = '';
  if (role === 'admin' && t.status === 'Open') {
    actionSection += `
      <button type="button" onclick="openAssignModal('${escapeHtml(t.ticket_id)}')" class="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">
        Assign via Smart Load-Balancer
      </button>`;
  }
  if ((isAssignedTech || role === 'admin') && t.status === 'Assigned') {
    actionSection += `
      <button type="button" onclick="startWork('${escapeHtml(t.ticket_id)}', ${t.version})" class="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold">
        Start Work (In Progress)
      </button>`;
  }
  if (role === 'admin' && (t.status === 'Assigned' || t.status === 'In Progress')) {
    actionSection += `
      <div class="mt-3 p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2">
        <label class="block text-xs font-bold text-amber-600 dark:text-amber-300">Admin Return / Reassign to Open Queue</label>
        <div class="flex flex-col sm:flex-row gap-2">
          <input id="return-reason-input" type="text" placeholder="Mandatory reason for returning ticket..." class="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs" />
          <button type="button" onclick="returnToOpen('${escapeHtml(t.ticket_id)}', ${t.version})" class="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shrink-0">Return to Open</button>
        </div>
      </div>`;
  }
  if (isAssignedTech && t.status === 'In Progress') {
    actionSection += `
      <div class="mt-3 p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-2.5">
        <label class="block text-xs font-bold text-emerald-600 dark:text-emerald-300">Complete &amp; Resolve Ticket</label>
        <textarea id="resolve-note-input" rows="2" placeholder="Enter mandatory root-cause & resolution summary..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"></textarea>
        <button type="button" onclick="resolveTicket('${escapeHtml(t.ticket_id)}', ${t.version})" class="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold">Mark as Resolved</button>
      </div>`;
  }

  const attachmentsHtml = t.attachments?.length
    ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${t.attachments
        .map((a) => {
          const fullAttUrl = `${apiUrl(a.url)}?token=${encodeURIComponent(state.token)}`;
          return `
      <button type="button" onclick="openLightbox('${escapeHtml(fullAttUrl)}', '${escapeHtml(a.file_name)}')"
        class="text-left block rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:ring-2 hover:ring-indigo-500 transition">
        <img src="${escapeHtml(fullAttUrl)}" alt="${escapeHtml(a.file_name)}" class="w-full h-36 object-cover bg-slate-950" />
        <div class="px-2.5 py-1.5 text-[11px] truncate bg-slate-50 dark:bg-slate-800/60">${escapeHtml(a.file_name)}</div>
      </button>`;
        })
        .join('')}</div>`
    : `<p class="text-xs text-slate-500 dark:text-slate-400">No photos attached yet.</p>`;

  const resolutionHtml = t.resolution
    ? `<div class="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 space-y-1">
         <div class="text-xs font-bold text-emerald-600 dark:text-emerald-300 flex items-center gap-1.5">
           <i data-lucide="check-circle-2" class="w-4 h-4"></i> Resolution Note (${escapeHtml(t.resolution.technician_name)})
         </div>
         <p class="text-sm">${escapeHtml(t.resolution.resolution_note)}</p>
         <div class="text-[11px] text-slate-500 dark:text-slate-400">Resolved at ${new Date(t.resolution.resolved_at).toLocaleString()}</div>
       </div>`
    : '';

  let feedbackHtml = '';
  if (t.status === 'Resolved') {
    if (t.feedback) {
      feedbackHtml = `
        <div class="p-4 rounded-xl border ${t.feedback.issue_persists ? 'border-rose-500/40 bg-rose-500/10' : 'border-indigo-500/30 bg-indigo-500/5'} space-y-1">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-bold">Reporter Feedback: ${'★'.repeat(t.feedback.rating)}${'☆'.repeat(5 - t.feedback.rating)} (${t.feedback.rating}/5)</span>
            ${t.feedback.issue_persists ? '<span class="text-[11px] font-bold text-rose-500">⚑ FLAGGED: Issue Persists</span>' : ''}
          </div>
          ${t.feedback.comment ? `<p class="text-xs text-slate-600 dark:text-slate-300">${escapeHtml(t.feedback.comment)}</p>` : ''}
        </div>`;
    } else if (isReporterOwner || role === 'admin') {
      feedbackHtml = `
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2.5">
          <div class="text-xs font-bold">Rate Fix &amp; Verify Resolution</div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="text-xs">Rating:</label>
            <select id="fb-rating" class="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs">
              <option value="5">★★★★★ (5 - Excellent)</option>
              <option value="4">★★★★☆ (4 - Good)</option>
              <option value="3">★★★☆☆ (3 - Okay)</option>
              <option value="2">★★☆☆☆ (2 - Poor)</option>
              <option value="1">★☆☆☆☆ (1 - Unresolved)</option>
            </select>
            <label class="inline-flex items-center gap-1.5 text-xs text-rose-500 font-semibold sm:ml-auto cursor-pointer">
              <input id="fb-persists" type="checkbox" class="rounded text-rose-500" /> Issue still persists
            </label>
          </div>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="fb-comment" type="text" placeholder="Optional feedback comment..." class="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs" />
            <button type="button" onclick="submitFeedback('${escapeHtml(t.ticket_id)}')" class="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">Submit</button>
          </div>
        </div>`;
    }
  }

  const historyHtml = (t.history || [])
    .map(
      (h) => `
    <div class="relative pl-5 pb-4 border-l border-slate-200 dark:border-slate-800 last:pb-0">
      <span class="w-2.5 h-2.5 rounded-full bg-indigo-500 absolute -left-[5px] top-1"></span>
      <div class="flex flex-wrap items-center gap-1.5 text-xs">
        <span class="font-bold">${escapeHtml(h.changed_by_name)}</span>
        <span class="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">${escapeHtml(h.changed_by_role)}</span>
        <span class="mono text-[11px] text-slate-400">${h.old_status ? `${escapeHtml(h.old_status)} → ` : ''}${escapeHtml(h.new_status)}</span>
        <span class="text-[11px] text-slate-400 sm:ml-auto">${new Date(h.changed_at).toLocaleString()}</span>
      </div>
      <p class="text-xs text-slate-600 dark:text-slate-300 mt-1">${escapeHtml(h.note)}</p>
    </div>`
    )
    .join('');

  document.getElementById('ticket-detail-body').innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5 mb-1">
          <span class="mono text-sm font-bold text-indigo-600 dark:text-indigo-400">${escapeHtml(t.ticket_id)}</span>
          <span class="px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_BADGES[t.status] || ''}">${escapeHtml(t.status)}</span>
          <span class="px-2 py-0.5 rounded-full text-xs font-semibold ${PRIORITY_BADGES[t.priority] || ''}">${escapeHtml(t.priority)}</span>
          <span data-sla-deadline="${escapeHtml(t.sla_deadline)}" data-sla-status="${escapeHtml(t.status)}" class="sla-badge mono px-2 py-0.5 rounded-full text-xs font-semibold border ${sla.cls}">${escapeHtml(sla.text)}</span>
          <span class="mono text-[11px] text-slate-400">v${t.version}</span>
        </div>
        <h3 class="text-lg sm:text-xl font-bold">${escapeHtml(t.title)}</h3>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" onclick="shareTicket('${escapeHtml(t.ticket_id)}', '${escapeHtml(t.title)}', '${escapeHtml(t.status)}', '${escapeHtml(t.location)}')" class="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400" title="Share Ticket">
          <i data-lucide="share-2" class="w-4 h-4"></i>
        </button>
        <button type="button" onclick="closeTicketDetail()" class="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs">
      <div><span class="text-slate-400 block">Location</span><span class="font-semibold">${escapeHtml(t.location)}</span></div>
      <div><span class="text-slate-400 block">Department</span><span class="font-semibold">${escapeHtml(t.department)}</span></div>
      <div><span class="text-slate-400 block">Category</span><span class="font-semibold">${escapeHtml(t.category)}</span></div>
      <div><span class="text-slate-400 block">Reporter</span><span class="font-semibold">${escapeHtml(t.reporter_name)}</span></div>
      <div><span class="text-slate-400 block">Technician</span><span class="font-semibold">${t.technician_name ? escapeHtml(t.technician_name) : 'Unassigned'}</span></div>
      <div><span class="text-slate-400 block">SLA Deadline</span><span class="font-semibold">${new Date(t.sla_deadline).toLocaleString()}</span></div>
    </div>

    <div>
      <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">Issue Description</h4>
      <p class="text-sm leading-relaxed text-slate-700 dark:text-slate-200">${escapeHtml(t.description)}</p>
    </div>

    ${actionSection ? `<div class="pt-1">${actionSection}</div>` : ''}
    ${resolutionHtml}
    ${feedbackHtml}

    <div class="space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400">Evidence Attachments</h4>
        <div class="flex items-center gap-3">
          ${nativeBridge.isNative() ? `<button type="button" onclick="captureAndUploadToTicket('${escapeHtml(t.ticket_id)}')" class="text-xs font-semibold text-cyan-500 hover:underline">+ Camera</button>` : ''}
          <label class="text-xs font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer hover:underline">
            + Upload Photo
            <input type="file" class="hidden" accept=".jpg,.jpeg,.png,.webp" onchange="uploadAttachmentToTicket('${escapeHtml(t.ticket_id)}', this)" />
          </label>
        </div>
      </div>
      ${attachmentsHtml}
    </div>

    <div>
      <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Append-Only Audit Trail</h4>
      <div class="pl-1">${historyHtml}</div>
    </div>
  `;
}

// WORKFLOW ACTIONS
async function openAssignModal(ticketId) {
  const ticket = state.tickets.find((x) => x.ticket_id === ticketId) || (await apiFetch(`/tickets/${ticketId}`));
  state.selectedAssignTicket = ticket;
  document.getElementById('assign-modal-subtitle').textContent = `${ticket.ticket_id} • ${ticket.department} • ${ticket.title}`;
  document.getElementById('assign-note').value = '';

  const res = await apiFetch(`/technicians/workload?department=${encodeURIComponent(ticket.department)}`);
  const listEl = document.getElementById('assign-tech-list');
  listEl.innerHTML = res.technicians
    .map(
      (tech) => `
    <div class="p-3.5 rounded-xl border ${
      tech.recommended
        ? 'border-emerald-500/50 bg-emerald-500/10'
        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50'
    } flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="font-bold text-sm">${escapeHtml(tech.name)}</span>
          ${tech.recommended ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500 text-slate-950">Best Match / Lowest Load</span>' : ''}
          ${tech.department_match ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">Dept Match</span>' : ''}
        </div>
        <div class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">${escapeHtml(tech.department)} • ${escapeHtml(tech.persona_label)}</div>
        <div class="mono text-[11px] text-slate-500 dark:text-slate-400 mt-1">Active Load: <strong>${tech.active_load}</strong> (${tech.assigned_count} assigned, ${tech.in_progress_count} in progress) • ${tech.resolved_count} resolved</div>
      </div>
      <button type="button" onclick="confirmAssign('${escapeHtml(tech.user_id)}')" class="shrink-0 w-full sm:w-auto px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">Assign</button>
    </div>`
    )
    .join('');

  document.getElementById('assign-modal').classList.remove('hidden');
}

function closeAssignModal() {
  document.getElementById('assign-modal').classList.add('hidden');
  state.selectedAssignTicket = null;
}

async function confirmAssign(technicianId) {
  const t = state.selectedAssignTicket;
  if (!t) return;
  try {
    const note = document.getElementById('assign-note').value.trim();
    const updated = await apiFetch(`/tickets/${t.ticket_id}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ technician_id: technicianId, version: t.version, note: note || null }),
    });
    closeAssignModal();
    showToast(`${updated.ticket_id} assigned to ${updated.technician_name}`, 'success');
    await refreshAll();
    if (state.currentTicketId === updated.ticket_id) renderTicketDetail(updated);
    lucide.createIcons();
  } catch (err) {
    showToast(err.message, err.status === 409 ? 'warning' : 'error');
    if (err.status === 409) {
      closeAssignModal();
      await refreshAll();
    }
  }
}

async function startWork(ticketId, version) {
  try {
    const updated = await apiFetch(`/tickets/${ticketId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'In Progress', version }),
    });
    showToast(`${updated.ticket_id} is now In Progress`, 'success');
    await refreshAll();
    if (state.currentTicketId === ticketId) {
      renderTicketDetail(updated);
      lucide.createIcons();
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function resolveTicket(ticketId, version) {
  const note = document.getElementById('resolve-note-input')?.value.trim();
  if (!note) {
    showToast('Please enter a non-empty resolution note.', 'warning');
    return;
  }
  try {
    const updated = await apiFetch(`/tickets/${ticketId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'Resolved', resolution_note: note, version }),
    });
    showToast(`${updated.ticket_id} marked as Resolved`, 'success');
    await refreshAll();
    renderTicketDetail(updated);
    lucide.createIcons();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function returnToOpen(ticketId, version) {
  const reason = document.getElementById('return-reason-input')?.value.trim();
  if (!reason) {
    showToast('A mandatory reason is required to return a ticket to Open.', 'warning');
    return;
  }
  try {
    const updated = await apiFetch(`/tickets/${ticketId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'Open', reason, version }),
    });
    showToast(`${updated.ticket_id} returned to Open queue`, 'info');
    await refreshAll();
    renderTicketDetail(updated);
    lucide.createIcons();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function uploadAttachmentToTicket(ticketId, inputEl) {
  if (!inputEl.files || !inputEl.files[0]) return;
  const fd = new FormData();
  fd.append('file', inputEl.files[0]);
  try {
    await apiFetch(`/tickets/${ticketId}/attachments`, { method: 'POST', body: fd });
    showToast('Photo uploaded and verified.', 'success');
    await openTicketDetail(ticketId);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function captureAndUploadToTicket(ticketId) {
  try {
    const file = await nativeBridge.captureEvidencePhoto('prompt');
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file, file.name);
    await apiFetch(`/tickets/${ticketId}/attachments`, { method: 'POST', body: fd });
    showToast('Camera photo uploaded and verified.', 'success');
    await openTicketDetail(ticketId);
  } catch (err) {
    showToast(err.message || 'Camera upload failed', 'error');
  }
}

async function submitFeedback(ticketId) {
  const rating = parseInt(document.getElementById('fb-rating').value, 10);
  const issuePersists = document.getElementById('fb-persists').checked;
  const comment = document.getElementById('fb-comment').value.trim();
  try {
    const updated = await apiFetch(`/tickets/${ticketId}/feedback`, {
      method: 'POST',
      body: JSON.stringify({ rating, comment, issue_persists: issuePersists }),
    });
    showToast('Feedback recorded. Thank you!', 'success');
    await refreshAll();
    renderTicketDetail(updated);
    lucide.createIcons();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// QR WORKSTATION TAG GENERATOR & SCANNER
async function openQrDrawer() {
  document.getElementById('qr-drawer').classList.remove('hidden');
  switchQrTab('scan');
  try {
    const res = await apiFetch('/qr/catalog');
    state.qrCatalog = res.assets || [];
    document.getElementById('qr-catalog-list').innerHTML = state.qrCatalog
      .map(
        (a) => `
      <button type="button" onclick="simulateQrScan('${escapeHtml(a.qr_code)}')"
        class="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-cyan-500/50 hover:bg-cyan-500/5 transition">
        <div class="mono text-xs font-bold text-cyan-600 dark:text-cyan-400">${escapeHtml(a.qr_code)}</div>
        <div class="text-xs font-semibold mt-0.5 truncate">${escapeHtml(a.location)}</div>
        <div class="text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(a.department)} • ${escapeHtml(a.category)}</div>
      </button>`
      )
      .join('');
  } catch (e) {
    console.error(e);
  }
  renderQrTag();
  lucide.createIcons();
}

function closeQrDrawer() {
  document.getElementById('qr-drawer').classList.add('hidden');
}

function switchQrTab(tab) {
  const isScan = tab === 'scan';
  document.getElementById('qr-scan-panel').classList.toggle('hidden', !isScan);
  document.getElementById('qr-gen-panel').classList.toggle('hidden', isScan);
  document.getElementById('qr-tab-scan').className = `py-2 rounded-lg text-xs font-semibold ${
    isScan ? 'bg-white dark:bg-slate-900 shadow' : 'text-slate-500 dark:text-slate-400'
  }`;
  document.getElementById('qr-tab-gen').className = `py-2 rounded-lg text-xs font-semibold ${
    !isScan ? 'bg-white dark:bg-slate-900 shadow' : 'text-slate-500 dark:text-slate-400'
  }`;
  if (!isScan) renderQrTag();
}

async function simulateQrScan(overrideCode = null) {
  const input = document.getElementById('qr-code-input');
  const code = (overrideCode || input.value).trim();
  if (!code) {
    showToast('Enter or select a QR workstation tag code.', 'warning');
    return;
  }
  input.value = code;
  try {
    const asset = await apiFetch(`/qr/resolve/${encodeURIComponent(code)}`);
    const box = document.getElementById('qr-scan-result');
    box.innerHTML = `
      <div>
        <span class="mono text-xs font-bold text-cyan-600 dark:text-cyan-400">${escapeHtml(asset.qr_code)}</span>
        <h4 class="font-bold text-sm mt-0.5">${escapeHtml(asset.asset_name)}</h4>
        <p class="text-xs text-slate-600 dark:text-slate-300 mt-1">${escapeHtml(asset.location)} • ${escapeHtml(asset.department)} • ${escapeHtml(asset.category)}</p>
        <p class="text-[11px] text-slate-500 dark:text-slate-400">${escapeHtml(asset.building)}</p>
      </div>
      <button type="button" onclick='useQrForTicket(${JSON.stringify(asset)})'
        class="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold">
        Auto-Fill &amp; Report Issue for This Asset →
      </button>`;
    box.classList.remove('hidden');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function useQrForTicket(asset) {
  closeQrDrawer();
  openNewTicketModal({
    location: asset.location,
    department: asset.department,
    category: asset.category,
  });
}

function renderQrTag() {
  const code = (document.getElementById('qr-gen-code')?.value || 'QR-CSE-AI-15').trim().toUpperCase();
  const loc = document.getElementById('qr-gen-loc')?.value || 'CSE AI Lab - Rig 15';
  const dept = document.getElementById('qr-gen-dept')?.value || 'CSE (AI&ML)';

  document.getElementById('qr-preview-loc').textContent = loc;
  document.getElementById('qr-preview-dept').textContent = `${dept} • Rathinam Technical Campus`;
  document.getElementById('qr-preview-code').textContent = code;

  const box = document.getElementById('qr-canvas-box');
  if (!box) return;
  box.innerHTML = '';
  if (typeof QRCode !== 'undefined') {
    new QRCode(box, { text: code, width: 96, height: 96, colorDark: '#0f172a', colorLight: '#ffffff' });
  } else {
    box.innerHTML = `<div class="w-24 h-24 flex items-center justify-center mono text-[10px] border border-slate-300">${escapeHtml(code)}</div>`;
  }
}

async function shareGeneratedQr() {
  const code = (document.getElementById('qr-gen-code')?.value || 'QR-CSE-AI-15').trim().toUpperCase();
  const loc = document.getElementById('qr-gen-loc')?.value || 'CSE AI Lab - Rig 15';
  const dept = document.getElementById('qr-gen-dept')?.value || 'CSE (AI&ML)';
  try {
    const res = await nativeBridge.shareContent({
      title: `CampusPulse Asset Tag ${code}`,
      text: `${loc} (${dept}) — Scan code ${code} in CampusPulse OS`,
      url: `campuspulse://qr/${code}`,
    });
    if (res === 'copied') showToast('QR Asset Tag details copied.', 'success');
  } catch {}
}

// SERVER SETTINGS MODAL
function openServerModal() {
  document.getElementById('server-url-input').value = state.apiBase;
  document.getElementById('server-test-status').classList.add('hidden');
  document.getElementById('server-modal').classList.remove('hidden');
  lucide.createIcons();
}

function closeServerModal() {
  document.getElementById('server-modal').classList.add('hidden');
}

async function testServerConnection() {
  const url = document.getElementById('server-url-input').value.trim().replace(/\/+$/, '');
  const box = document.getElementById('server-test-status');
  box.classList.remove('hidden');
  box.className = 'text-xs p-2.5 rounded-xl border border-slate-300 dark:border-slate-700';
  box.textContent = 'Testing connection...';
  try {
    const res = await fetch(`${url}/health`);
    const data = await res.json();
    if (res.ok && data.status === 'ok') {
      box.className = 'text-xs p-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300';
      box.textContent = `Connected! Service: ${data.service} (${data.database})`;
      updateOfflineBanner(true);
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (err) {
    box.className = 'text-xs p-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300';
    box.textContent = `Failed to reach ${url}/health (${err.message})`;
  }
}

async function saveServerUrl() {
  const url = document.getElementById('server-url-input').value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    showToast('Server URL must start with http:// or https://', 'warning');
    return;
  }
  state.apiBase = url;
  localStorage.setItem('cp_api_base', url);
  closeServerModal();
  showToast(`Backend URL set to ${url}`, 'success');
  await loadDemoUsers();
  if (state.token) await refreshAll();
}

async function resetServerUrl() {
  localStorage.removeItem('cp_api_base');
  state.apiBase = nativeBridge.getDefaultApiOrigin().replace(/\/+$/, '');
  document.getElementById('server-url-input').value = state.apiBase;
  await loadDemoUsers();
  showToast(`Reset to default (${state.apiBase})`, 'info');
}

// HARDWARE BACK BUTTON & DEEP LINK HANDLERS
function handleNativeBackButton() {
  const closers = [
    ['lightbox-modal', closeLightbox],
    ['server-modal', closeServerModal],
    ['account-sheet', closeAccountSheet],
    ['assign-modal', closeAssignModal],
    ['new-ticket-modal', closeNewTicketModal],
    ['qr-drawer', closeQrDrawer],
    ['ticket-detail-modal', closeTicketDetail],
    ['twin-inspector-card', closeTwinInspector],
  ];
  for (const [id, fn] of closers) {
    const el = document.getElementById(id);
    if (el && !el.classList.contains('hidden')) {
      fn();
      return true;
    }
  }
  return false;
}

// ============================================================
// 3D DIGITAL TWIN CONTROLLER & SPATIAL HUD SYNCHRONIZATION
// ============================================================

function applyViewModeUI() {
  const is3D = state.viewMode !== '2d';
  const stage = document.getElementById('twin-stage-section');
  const btn3d = document.getElementById('mode-btn-3d');
  const btn2d = document.getElementById('mode-btn-2d');

  if (stage) stage.classList.toggle('hidden', !is3D);
  if (btn3d && btn2d) {
    btn3d.className = is3D
      ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 text-white transition'
      : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition';
    btn2d.className = !is3D
      ? 'px-2.5 py-1 rounded-lg text-[11px] font-bold bg-indigo-600 text-white transition'
      : 'px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition';
  }

  if (is3D) {
    ensureTwinMounted();
    state.twinInstance?.setPaused(false);
  } else {
    state.twinInstance?.setPaused(true);
  }
}

function setViewMode(mode) {
  state.viewMode = mode === '2d' ? '2d' : '3d';
  localStorage.setItem('cp_view_mode', state.viewMode);
  applyViewModeUI();
  if (state.viewMode === '3d' && state.twinState) {
    state.twinInstance?.syncState(state.twinState);
  }
}

function ensureTwinMounted() {
  const container = document.getElementById('campus-twin-canvas');
  if (!container || !window.CampusTwin) return;
  if (!state.twinInstance) {
    state.twinInstance = window.CampusTwin.mountCampusTwin(container, {
      onZoneSelected: (zoneId) => showTwinZoneInspector(zoneId),
      onAssetSelected: (qrCode, zoneId) => showTwinAssetInspector(qrCode, zoneId),
      onTourChange: (active) => updateTourButtonUI(active),
      onWebGLError: () => {
        document.getElementById('twin-webgl-fallback')?.classList.remove('hidden');
      },
    });
    state.twinInstance?.applyTheme(state.twinSkyDark);
    updateSkyButtonUI();
  }
}

function toggleTwinAtmosphere() {
  state.twinSkyDark = !state.twinSkyDark;
  localStorage.setItem('cp_twin_sky', state.twinSkyDark ? 'night' : 'day');
  state.twinInstance?.applyTheme(state.twinSkyDark);
  updateSkyButtonUI();
}

function updateSkyButtonUI() {
  const btn = document.getElementById('twin-sky-btn');
  if (!btn) return;
  btn.innerHTML = state.twinSkyDark
    ? `<i data-lucide="moon" class="w-3.5 h-3.5 text-indigo-400"></i><span>Night</span>`
    : `<i data-lucide="sun" class="w-3.5 h-3.5 text-amber-500"></i><span>Daylight</span>`;
  lucide.createIcons();
}

async function loadTwinState() {
  try {
    state.twinState = await apiFetch('/campus/twin-state');
    const syncBadge = document.getElementById('twin-sync-badge');
    if (syncBadge) {
      syncBadge.textContent = `Synced ${new Date(state.twinState.synced_at).toLocaleTimeString()}`;
    }
    renderTwinZonePills();
    if (state.viewMode !== '2d') {
      ensureTwinMounted();
      state.twinInstance?.syncState(state.twinState);
    }
  } catch (err) {
    console.warn('Twin state sync failed', err);
  }
}

function renderTwinZonePills() {
  const bar = document.getElementById('twin-zone-pills');
  if (!bar || !state.twinState?.zones) return;
  const dot = { Green: 'bg-emerald-500', Amber: 'bg-amber-500', Red: 'bg-rose-500 animate-pulse' };
  const overviewBtn = `<button type="button" onclick="resetTwinView()" class="shrink-0 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-500 text-xs font-semibold">Campus Overview</button>`;
  const zoneBtns = state.twinState.zones
    .map(
      (z, idx) => `
    <button type="button" onclick="focusTwinZone('${escapeHtml(z.zone_id)}')"
      class="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-cyan-500 text-xs font-semibold transition">
      <span class="w-2 h-2 rounded-full ${dot[z.health] || 'bg-emerald-500'}"></span>
      <span>${escapeHtml(z.zone)}</span>
      <span class="mono text-[10px] text-slate-400">[${idx + 1}]</span>
    </button>`
    )
    .join('');
  bar.innerHTML = overviewBtn + zoneBtns;
}

function focusTwinZone(zoneId) {
  if (state.viewMode === '2d') setViewMode('3d');
  state.twinInstance?.flyToZone(zoneId);
  showTwinZoneInspector(zoneId);
}

function resetTwinView() {
  closeTwinInspector();
  state.twinInstance?.resetView();
  updateTourButtonUI(false);
}

function toggleTwinTour() {
  if (!state.twinInstance) return;
  const active = state.twinInstance.toggleTour();
  updateTourButtonUI(active);
}

function updateTourButtonUI(active) {
  const btn = document.getElementById('twin-tour-btn');
  if (!btn) return;
  btn.innerHTML = active
    ? `<i data-lucide="pause" class="w-3.5 h-3.5 text-amber-400"></i><span>Pause Tour</span>`
    : `<i data-lucide="compass" class="w-3.5 h-3.5 text-cyan-500"></i><span>Guided Tour</span>`;
  lucide.createIcons();
}

function closeTwinInspector() {
  document.getElementById('twin-inspector-card')?.classList.add('hidden');
}

function showTwinZoneInspector(zoneId) {
  const z = state.twinState?.zones?.find((item) => item.zone_id === zoneId);
  const card = document.getElementById('twin-inspector-card');
  if (!z || !card) return;

  const badgeCls = {
    Green: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    Amber: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    Red: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  }[z.health] || '';

  const ticketRows = z.tickets?.length
    ? z.tickets
        .slice(0, 4)
        .map((t) =>
          t.can_open
            ? `<button type="button" onclick="openTicketDetail('${escapeHtml(t.ticket_id)}')" class="w-full text-left p-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-xs transition">
                <div class="flex items-center justify-between gap-2">
                  <span class="mono font-bold text-indigo-400">${escapeHtml(t.ticket_id)}</span>
                  <span class="text-[10px] font-semibold ${t.sla_status === 'BREACHED' ? 'text-rose-400' : 'text-cyan-300'}">${escapeHtml(t.sla_status)}</span>
                </div>
                <div class="truncate text-slate-200 mt-0.5">${escapeHtml(t.title)}</div>
              </button>`
            : `<div class="p-2 rounded-xl bg-slate-900/70 border border-slate-800 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <span class="mono font-bold text-slate-400">${escapeHtml(t.ticket_id)}</span>
                  <span class="text-[10px] text-slate-400">${escapeHtml(t.status)} • ${escapeHtml(t.priority)}</span>
                </div>
                <div class="truncate text-slate-300 mt-0.5">${escapeHtml(t.title)}</div>
              </div>`
        )
        .join('')
    : `<p class="text-xs text-slate-400">No active incidents in this zone.</p>`;

  const defaultCategory = z.zone_id.includes('network') ? 'Network' : z.zone_id.includes('server') || z.zone_id.includes('auditorium') ? 'Facility' : 'Hardware';

  card.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${badgeCls}">${escapeHtml(z.health)}</span>
          <span class="text-[11px] text-slate-400 truncate">${escapeHtml(z.department)}</span>
        </div>
        <h4 class="font-bold text-sm mt-1">${escapeHtml(z.zone)}</h4>
        <p class="text-[11px] text-slate-400">${escapeHtml(z.building)}</p>
      </div>
      <button type="button" onclick="closeTwinInspector()" class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400">✕</button>
    </div>
    <div class="grid grid-cols-2 gap-2 text-xs">
      <div class="p-2 rounded-xl bg-slate-900 border border-slate-800"><span class="text-slate-400 block text-[10px]">Active Issues</span><strong class="mono text-sm">${z.active_tickets}</strong></div>
      <div class="p-2 rounded-xl bg-slate-900 border border-slate-800"><span class="text-slate-400 block text-[10px]">Breached SLAs</span><strong class="mono text-sm ${z.breached_tickets ? 'text-rose-400' : 'text-emerald-400'}">${z.breached_tickets}</strong></div>
    </div>
    <div class="space-y-1.5">${ticketRows}</div>
    <div class="grid grid-cols-2 gap-2 pt-1">
      <button type="button" onclick="filterByZone('${escapeHtml(z.zone)}')" class="py-2 px-3 rounded-xl border border-slate-700 hover:bg-slate-800 text-xs font-semibold">Filter Queue</button>
      <button type="button" onclick="openNewTicketModal({ location: '${escapeHtml(z.zone)}', department: '${escapeHtml(z.department)}', category: '${defaultCategory}' })" class="py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold">+ Report Here</button>
    </div>
  `;
  card.classList.remove('hidden');
}

function showTwinAssetInspector(qrCode, zoneId) {
  const asset = state.twinState?.assets?.find((a) => a.qr_code === qrCode);
  const card = document.getElementById('twin-inspector-card');
  if (!asset || !card) {
    showTwinZoneInspector(zoneId);
    return;
  }
  const statusBadge = {
    nominal: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    fault: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    breached: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  }[asset.status] || '';

  card.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-2">
          <span class="mono text-[11px] font-bold text-cyan-400">${escapeHtml(asset.qr_code)}</span>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${statusBadge}">${escapeHtml(asset.status)}</span>
        </div>
        <h4 class="font-bold text-sm mt-1">${escapeHtml(asset.asset_name)}</h4>
        <p class="text-[11px] text-slate-400">${escapeHtml(asset.location)} • ${escapeHtml(asset.department)}</p>
      </div>
      <button type="button" onclick="closeTwinInspector()" class="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400">✕</button>
    </div>
    <p class="text-xs text-slate-300">Active matching tickets: <strong class="mono">${asset.active_count}</strong></p>
    <div class="grid grid-cols-2 gap-2 pt-1">
      <button type="button" onclick="showTwinZoneInspector('${escapeHtml(zoneId)}')" class="py-2 px-3 rounded-xl border border-slate-700 hover:bg-slate-800 text-xs font-semibold">View Zone</button>
      <button type="button" onclick="useQrForTicket(${JSON.stringify(asset)})" class="py-2 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold">Report Asset</button>
    </div>
  `;
  card.classList.remove('hidden');
}

// Accessible keyboard shortcuts for 3D Digital Twin (1-6 zones, R reset)
document.addEventListener('keydown', (e) => {
  if (!state.token || state.viewMode === '2d') return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.key === 'r' || e.key === 'R') {
    resetTwinView();
  } else if (/^[1-6]$/.test(e.key) && state.twinState?.zones) {
    const z = state.twinState.zones[parseInt(e.key, 10) - 1];
    if (z) focusTwinZone(z.zone_id);
  }
});

function handleDeepLink(url) {
  const ticketMatch = url.match(/ticket\/(TKT-\d+)/i);
  if (ticketMatch && state.token) {
    openTicketDetail(ticketMatch[1].toUpperCase());
    return;
  }
  const qrMatch = url.match(/qr\/([A-Z0-9-]+)/i);
  if (qrMatch && state.token) {
    openQrDrawer();
    simulateQrScan(qrMatch[1].toUpperCase());
  }
}

// LOGIN FORM HANDLER
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  await performLogin(email, password);
});

// Close dropdown on outside click
document.addEventListener('click', (e) => {
  const btn = document.getElementById('user-pill-btn');
  const menu = document.getElementById('role-switcher-menu');
  if (menu && btn && !btn.contains(e.target) && !menu.contains(e.target)) {
    menu.classList.add('hidden');
  }
});

// BOOTSTRAP
(async function init() {
  initTheme();
  await nativeBridge.initNativeShell({
    onBackButton: handleNativeBackButton,
    onNetworkChange: (connected) => {
      updateOfflineBanner(connected, connected ? '' : 'Device is offline. Connect to campus Wi-Fi or mobile data.');
      if (connected && state.token) refreshAll();
    },
    onDeepLink: handleDeepLink,
  });

  await loadDemoUsers();
  if (state.token && state.user) {
    try {
      const me = await apiFetch('/auth/me');
      state.user = me;
      localStorage.setItem('cp_user', JSON.stringify(me));
      await enterWorkspace();
    } catch (err) {
      if (!err.isNetwork) logout();
    }
  }
  lucide.createIcons();
})();
