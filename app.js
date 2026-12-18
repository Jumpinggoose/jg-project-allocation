'use strict';

const STORAGE_KEY = 'jg-project-allocation-v1';
const CONFLICT_STORAGE_KEY = 'jg-project-allocation-conflict-v1';
const PROJECT_TYPES = ['Retainer', 'One-Time', 'Pitch', 'Internal'];
const FINANCIAL_CLASSES = ['Revenue Generating', 'Non-Revenue External', 'Internal'];
const STATUSES = ['Not Started', 'Active', 'In Progress', 'Ending Soon', 'Ending Urgent', 'On Hold', 'Paused', 'Completed'];
const MEMBER_TYPES = ['Employee', 'Intern', 'Freelancer'];
const GROUPS = ['POND 1', 'POND 2', 'POOL'];
const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
const SUPPORT_KEYS = ['support1', 'support2', 'support3', 'support4'];
const MENTOR_KEYS = ['mentor1', 'mentor2'];
const ROLE_KEYS = ['leadSpoc', 'primary1', 'primary2', ...SUPPORT_KEYS, ...MENTOR_KEYS];
const LIVE_CAPACITY_STATUSES = ['Not Started', 'Active', 'In Progress', 'Ending Soon', 'Ending Urgent'];
const DEFAULT_WEEKLY_CAPACITY = 45;
const AGENCY_SUGGESTIONS = ['SS', 'SSS', 'TT', 'BW', 'FU', 'BD', 'Internal', 'SS + SSS', 'FU + SS', 'BD + FU + TT', 'FU + TT', 'BD + FU', 'FU + SS + TT', 'BW + FU', 'SS + TT', 'SSS + TT', 'BW + SS'];

const DEFAULT_DATA = {
  version: 2,
  revision: 0,
  meta: {
    agency: 'JUMPINGGOOSE',
    period: '2026-27',
    currentFY: '2026-27',
    financialYears: ['2026-27'],
    lastUpdated: null
  },
  settings: {
    projectLimits: { Retainer: 20, 'One-Time': 40, Pitch: 40, Internal: 20 },
    roleWeights: {
      leadSpoc: 0.05,
      primary1: 0.6,
      primary2: 0.4,
      support1: 0.1,
      support2: 0.1,
      support3: 0.1,
      support4: 0.1,
      mentor1: 0,
      mentor2: 0
    },
    loadBands: { balancedMax: 1, highMax: 1.5 },
    capacityBands: { availableMax: 0.5, balancedMax: 0.85, highMax: 1 }
  },
  members: [
    { id: 'piyush', name: 'Piyush', group: 'POND 1', type: 'Employee', active: true },
    { id: 'theo', name: 'Theo', group: 'POND 1', type: 'Employee', active: true },
    { id: 'apeksha', name: 'Apeksha', group: 'POND 1', type: 'Employee', active: true },
    { id: 'siraj', name: 'Siraj', group: 'POND 1', type: 'Employee', active: true },
    { id: 'nandini', name: 'Nandini', group: 'POND 1', type: 'Employee', active: true },
    { id: 'tuhin', name: 'Tuhin', group: 'POND 2', type: 'Employee', active: true },
    { id: 'supriya', name: 'Supriya', group: 'POND 2', type: 'Employee', active: true },
    { id: 'manvith', name: 'Manvith', group: 'POND 2', type: 'Employee', active: true },
    { id: 'adil', name: 'Adil', group: 'POND 2', type: 'Employee', active: true },
    { id: 'pranjal', name: 'Pranjal', group: 'POND 2', type: 'Employee', active: true },
    { id: 'midhun', name: 'Midhun', group: 'POOL', type: 'Employee', active: true },
    { id: 'vedant', name: 'Vedant', group: 'POOL', type: 'Employee', active: true },
    { id: 'anas', name: 'Anas', group: 'POOL', type: 'Employee', active: true },
    { id: 'sukanya', name: 'Sukanya', group: 'POOL', type: 'Employee', active: true },
    { id: 'bhagya', name: 'Bhagya', group: 'POOL', type: 'Employee', active: true }
  ],
  projects: []
};

let state = deepClone(DEFAULT_DATA);
let storageMode = 'local';
let saveTimer = null;
let welcomePendingMemberId = null;
let remotePollTimer = null;
let remotePending = null;
let modalCommitted = false;
let isSaving = false;
let sessionUser = null;

const supabaseConfig = window.JG_SUPABASE;
if (!supabaseConfig?.url || !supabaseConfig?.publishableKey || !window.supabase) {
  throw new Error('Supabase configuration is missing.');
}
const supabaseClient = window.supabase.createClient(
  supabaseConfig.url,
  supabaseConfig.publishableKey
);

const ui = {
  view: 'dashboard',
  search: '',
  financialYear: '2026-27',
  pondFilters: {
    'POND 1': { status: 'Open', type: 'All' },
    'POND 2': { status: 'Open', type: 'All' }
  },
  teamGroup: 'All',
  teamType: 'All',
  teamStatus: 'All',
  teamSort: 'utilization-desc'
};

const els = {};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  cacheElements();
  bindStaticEvents();
  updateSyncUI('loading');
  const authenticated = await loadSession();
  if (!authenticated) return;
  state = normalizeState(await loadState());
  if (userIsAdmin() && storageMode === 'server') await hydrateMemberAccess();
  ui.financialYear = state.meta.currentFY || state.meta.period || '2026-27';
  const initialView = new URLSearchParams(window.location.search).get('view');
  if (initialView && ['dashboard','pond1','pond2','team','setup'].includes(initialView)) ui.view = initialView;
  if (sessionUser?.role === 'employee' && !['dashboard','pond1','pond2'].includes(ui.view)) ui.view = 'dashboard';
  renderCurrentView();
  const initialUrl = new URL(window.location.href);
  initialUrl.searchParams.set('view', ui.view);
  window.history.replaceState({ view: ui.view }, '', initialUrl);

  if (storageMode === 'server') {
    remotePollTimer = window.setInterval(pollServer, 30000);
  }
}

function cacheElements() {
  els.sidebar = document.getElementById('sidebar');
  els.mobileMenu = document.getElementById('mobileMenu');
  els.mobileBackdrop = document.getElementById('mobileBackdrop');
  els.pageTitle = document.getElementById('pageTitle');
  els.pageSubtitle = document.getElementById('pageSubtitle');
  els.viewContainer = document.getElementById('viewContainer');
  els.globalSearch = document.getElementById('globalSearch');
  els.globalSearchWrap = document.getElementById('globalSearchWrap');
  els.dataButton = document.getElementById('dataButton');
  els.primaryAction = document.getElementById('primaryAction');
  els.currentUserLabel = document.getElementById('currentUserLabel');
  els.financialYearSelect = document.getElementById('financialYearSelect');
  els.appEyebrow = document.getElementById('appEyebrow');
  els.logoutButton = document.getElementById('logoutButton');
  els.historyBack = document.getElementById('historyBack');
  els.historyForward = document.getElementById('historyForward');
  els.syncDot = document.getElementById('syncDot');
  els.syncLabel = document.getElementById('syncLabel');
  els.syncDetail = document.getElementById('syncDetail');
  els.modal = document.getElementById('appModal');
  els.modalShell = document.getElementById('modalFormShell');
  els.modalEyebrow = document.getElementById('modalEyebrow');
  els.modalTitle = document.getElementById('modalTitle');
  els.modalDescription = document.getElementById('modalDescription');
  els.modalBody = document.getElementById('modalBody');
  els.modalFooter = document.getElementById('modalFooter');
  els.toastRegion = document.getElementById('toastRegion');
}

function bindStaticEvents() {
  document.querySelectorAll('button.nav-item[data-view]').forEach((button) => {
    button.addEventListener('click', () => setView(button.dataset.view, true));
  });
  const pondToggle = document.getElementById('jgPondToggle');
  const pondLinks = document.getElementById('jgPondLinks');
  if (pondToggle && pondLinks) {
    pondToggle.addEventListener('click', () => {
      const isOpen = pondToggle.getAttribute('aria-expanded') !== 'true';
      pondToggle.setAttribute('aria-expanded', String(isOpen));
      pondLinks.hidden = !isOpen;
    });
  }

  els.mobileMenu.addEventListener('click', openMobileNav);
  els.mobileBackdrop.addEventListener('click', closeMobileNav);

  els.globalSearch.addEventListener('input', (event) => {
    ui.search = event.target.value.trim().toLowerCase();
    renderCurrentView();
  });

  els.financialYearSelect.addEventListener('change', (event) => {
    ui.financialYear = event.target.value;
    renderCurrentView();
  });

  els.dataButton.addEventListener('click', openDataModal);
  els.primaryAction.addEventListener('click', handlePrimaryAction);
  els.logoutButton.addEventListener('click', logout);
  if (els.historyBack) els.historyBack.addEventListener('click', () => window.history.back());
  if (els.historyForward) els.historyForward.addEventListener('click', () => window.history.forward());
  window.addEventListener('popstate', () => {
    const params = new URLSearchParams(window.location.search);
    const requestedView = params.get('view');
    if (requestedView && ['dashboard','pond1','pond2','team','setup'].includes(requestedView)) {
      ui.view = requestedView;
      renderCurrentView();
      document.querySelectorAll('.nav-item').forEach((button) => button.classList.toggle('is-active', button.dataset.view === ui.view));
    }
  });
  els.viewContainer.addEventListener('click', handleViewClick);
  els.viewContainer.addEventListener('change', handleViewChange);
  els.viewContainer.addEventListener('input', handleViewInput);

  els.modal.addEventListener('close', () => {
    if (remotePending && !modalCommitted) {
      state = normalizeState(remotePending);
      localBackup();
      renderCurrentView();
      showToast('The latest shared data has been loaded.');
    }
    remotePending = null;
    modalCommitted = false;
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      els.globalSearch.focus();
    }
  });
}

async function loadSession() {
  try {
    const { data, error } = await supabaseClient.auth.getUser();
    if (error || !data.user) {
      redirectToLogin();
      return false;
    }

    const email = String(data.user.email || '').toLowerCase();

    const accessMemberAlias = email === 'saurabh@jumpinggoose.com' ? 'sourabh' : (email === 'accounts@jumpinggoose.com' ? 'bhagya' : (email === 'sirajul@jumpinggoose.com' ? 'siraj' : ''));
    let accessQuery = supabaseClient
      .from('user_access')
      .select('member_id,display_name,access_level,title,active,employment_status,last_working_date');
    accessQuery = accessMemberAlias ? accessQuery.eq('member_id', accessMemberAlias) : accessQuery.eq('email', email);
    const { data: access, error: accessError } = await accessQuery.maybeSingle();

    if (accessError) throw accessError;
    if (!access || !access.active || access.employment_status === 'Exited') {
      await supabaseClient.auth.signOut();
      showToast('This account no longer has access to the JG workspace.', 'error');
      redirectToLogin();
      return false;
    }

    // Interns use the four self-service modules, never the project dashboard.
    if (/\bintern\b/i.test(String(access.title||''))) {
      window.location.replace('/worklog.html');
      return false;
    }
    const role = email === 'accounts@jumpinggoose.com'
      ? 'admin'
      : access.access_level === 'management'
        ? 'admin'
        : access.access_level === 'project_manager'
          ? 'editor'
          : 'employee';

    sessionUser = {
      id: data.user.id,
      email,
      name: access.display_name || data.user.user_metadata?.name || data.user.email || 'JG user',
      role,
      employmentStatus: access.employment_status || 'Active',
      lastWorkingDate: access.last_working_date || ''
    };

    window.JGNav?.setAccess({level:access.access_level,memberId:access.member_id,email,title:access.title});
    const roleLabel = sessionUser.role === 'admin' ? 'Management' : (sessionUser.role === 'editor' ? 'Project Manager' : 'Employee · View Only');
    const lifecycleLabel = sessionUser.employmentStatus === 'Notice Period'
      ? ` · Notice Period${sessionUser.lastWorkingDate ? ` · LWD ${formatDate(sessionUser.lastWorkingDate)}` : ''}`
      : '';
    els.currentUserLabel.textContent = `${sessionUser.name} · ${roleLabel}${lifecycleLabel}`;
    return true;
  } catch (error) {
    console.error(error);
    redirectToLogin();
    return false;
  }
}

function userCanEdit() {
  return Boolean(sessionUser && (sessionUser.role === 'admin' || sessionUser.role === 'editor'));
}

function userIsAdmin() {
  return Boolean(sessionUser && sessionUser.role === 'admin');
}

function redirectToLogin() {
  window.location.replace('/login.html');
}

async function logout() {
  els.logoutButton.disabled = true;
  try {
    await supabaseClient.auth.signOut();
  } catch (error) {
    console.info('Logout could not be confirmed.', error);
  } finally {
    window.location.replace('/login.html');
  }
}

async function hydrateMemberAccess() {
  const { data, error } = await supabaseClient
    .from('user_access')
    .select('email,member_id,access_level');
  if (error) {
    console.info('Could not load member access directory.', error);
    return;
  }
  const byMember = new Map((data || []).map((row) => [row.member_id, row]));
  state.members.forEach((member) => {
    const row = byMember.get(member.id);
    if (!row) return;
    member.email = row.email || member.email || '';
    member.accessLevel = row.access_level || member.accessLevel || 'employee';
  });
}

async function loadState() {
  const localData = readLocalBackup();

  try {
    const { data: row, error } = await supabaseClient
      .from('app_state')
      .select('data, revision, updated_at')
      .eq('id', 1)
      .single();

    if (error) throw error;

    const serverData = row?.data || deepClone(DEFAULT_DATA);
    serverData.revision = Number(row?.revision || 0);
    serverData.meta = serverData.meta || {};
    serverData.meta.lastUpdated = row?.updated_at || serverData.meta.lastUpdated || null;

    storageMode = 'server';
    updateSyncUI('saved', 'Supabase shared database');
    return serverData;
  } catch (error) {
    console.error('Supabase storage unavailable.', error);
    storageMode = 'offline';
    updateSyncUI('error', 'Read-only browser backup');
    return localData || deepClone(DEFAULT_DATA);
  }
}

function readLocalBackup() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Unable to read local backup.', error);
    return null;
  }
}

function localBackup() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch (error) {
    console.warn('Unable to save local backup.', error);
    return false;
  }
}

function scheduleSave(options = {}) {
  if (!userCanEdit()) {
    showToast('Sign in to edit this workspace.', 'warning');
    return;
  }
  if (storageMode !== 'server') {
    showToast('Cloud storage is unavailable. This view is read-only until the connection returns.', 'error');
    return;
  }

  state.meta.lastUpdated = new Date().toISOString();
  localBackup();
  updateSyncUI('saving');
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => persistState(options), 350);
}

async function persistState(options = {}) {
  if (isSaving || storageMode !== 'server') return;
  isSaving = true;

  const expectedRevision = Number(state.revision || 0);
  const nextRevision = expectedRevision + 1;
  const attemptedState = deepClone(state);
  attemptedState.revision = nextRevision;
  attemptedState.meta = attemptedState.meta || {};
  attemptedState.meta.lastUpdated = new Date().toISOString();
  attemptedState.meta.lastUpdatedBy = sessionUser?.email || sessionUser?.id || null;

  try {
    const { data: rows, error } = await supabaseClient
      .from('app_state')
      .update({
        data: attemptedState,
        revision: nextRevision,
        updated_at: attemptedState.meta.lastUpdated,
        updated_by: sessionUser?.id || null
      })
      .eq('id', 1)
      .eq('revision', expectedRevision)
      .select('data, revision, updated_at');

    if (error) throw error;

    if (!rows || rows.length === 0) {
      try { localStorage.setItem(CONFLICT_STORAGE_KEY, JSON.stringify(attemptedState)); } catch (_error) {}

      const { data: latest, error: latestError } = await supabaseClient
        .from('app_state')
        .select('data, revision, updated_at')
        .eq('id', 1)
        .single();

      if (latestError) throw latestError;
      const latestState = normalizeState(latest.data || DEFAULT_DATA);
      latestState.revision = Number(latest.revision || 0);
      latestState.meta = latestState.meta || {};
      latestState.meta.lastUpdated = latest.updated_at || latestState.meta.lastUpdated || null;
      state = latestState;
      localBackup();
      renderCurrentView();
      updateSyncUI('error', 'Another person saved first');
      showToast('Another person saved first. The latest shared version is loaded; your attempted version is available in Data.', 'warning');
      return;
    }

    const saved = rows[0];
    state = normalizeState(saved.data || attemptedState);
    state.revision = Number(saved.revision || nextRevision);
    state.meta = state.meta || {};
    state.meta.lastUpdated = saved.updated_at || attemptedState.meta.lastUpdated;
    localBackup();
    updateSyncUI('saved', 'Supabase shared database');

    // Send only when the new member is present in the successfully persisted state.
    if (welcomePendingMemberId) {
      const newId = welcomePendingMemberId;
      const persisted = (saved.data?.members || []).some(m => m.id === newId && m.active !== false);
      if (persisted) {
        welcomePendingMemberId = null;
        try {
          const { data: welcome, error: welcomeError } = await supabaseClient.functions.invoke('jg-welcome-email', {
            body: { member_id: newId }
          });
          if (welcomeError || welcome?.error) {
            console.warn('Welcome email could not be sent', welcomeError || welcome);
            showToast('Member saved, but the welcome email could not be sent. Check the email log.', 'warning');
          } else if (welcome?.status === 'sent') {
            showToast('Welcome email sent to the new member and reporting manager.');
          }
        } catch (welcomeError) {
          console.warn('Welcome email error', welcomeError);
          showToast('Member saved, but the welcome email could not be sent.', 'warning');
        }
      }
    }
    if (!options.silent) showToast('Changes saved.');
  } catch (error) {
    console.error(error);
    updateSyncUI('error', 'Browser backup retained');
    showToast('Cloud save failed. Your browser backup is still available.', 'error');
  } finally {
    isSaving = false;
  }
}

let isPollingServer = false;
async function pollServer() {
  if (storageMode !== 'server' || document.hidden || isSaving || isPollingServer || remotePending) return;
  isPollingServer = true;
  try {
    // Check a small revision record before downloading the full shared project data.
    const { data: version, error: versionError } = await supabaseClient
      .from('app_state').select('revision').eq('id', 1).single();
    if (versionError) throw versionError;
    if (Number(version?.revision || 0) <= Number(state.revision || 0)) return;

    const { data: row, error } = await supabaseClient
      .from('app_state').select('data, revision, updated_at').eq('id', 1).single();
    if (error) throw error;
    if (Number(row?.revision || 0) <= Number(state.revision || 0)) return;
    const remoteData = normalizeState(row.data || DEFAULT_DATA);
    remoteData.revision = Number(row.revision || 0);
    remoteData.meta = remoteData.meta || {};
    remoteData.meta.lastUpdated = row.updated_at || remoteData.meta.lastUpdated || null;
    if (els.modal.open) {
      remotePending = remoteData;
      showToast('New shared changes are ready and will load after this form closes.', 'warning');
    } else {
      state = remoteData;
      localBackup();
      renderCurrentView();
      updateSyncUI('saved', 'Updated from Supabase');
    }
  } catch (error) {
    console.error('Supabase poll failed.', error);
    updateSyncUI('error', 'Unable to check for cloud updates');
  } finally {
    isPollingServer = false;
  }
}

function updateSyncUI(status, detail = '') {
  els.syncDot.className = 'sync-dot';
  if (status === 'saved') els.syncDot.classList.add('is-online');
  if (status === 'error') els.syncDot.classList.add('is-error');

  const labels = {
    loading: 'Loading data',
    saving: 'Saving changes',
    saved: storageMode === 'server' ? 'Cloud synced' : storageMode === 'offline' ? 'Read only' : 'Saved locally',
    error: 'Sync issue'
  };
  els.syncLabel.textContent = labels[status] || 'Ready';
  els.syncDetail.textContent = detail || (status === 'saving' ? 'Please wait' : formatTimestamp(state?.meta?.lastUpdated));
}

function setView(view, clearSearch = false) {
  if (sessionUser?.role === 'employee' && !['dashboard','pond1','pond2','worklog','hr'].includes(view)) {
    showToast('Your account has view-only access to JG projects.', 'warning');
    view = 'dashboard';
  }
  const hrRoutes = { hr: 'calendar', 'hr-leave': 'leave', 'hr-team': 'availability', 'hr-approvals': 'approvals' };
  if (Object.prototype.hasOwnProperty.call(hrRoutes, view)) {
    window.location.href = '/hr.html?tab=' + encodeURIComponent(hrRoutes[view]);
    return;
  }
  if (view === 'worklog') {
    window.location.href = '/worklog.html';
    return;
  }
  if (view === 'employee-logs') {
    window.location.href = '/employee-logs.html';
    return;
  }
  if (view === 'profitability') {
    window.location.href = '/profitability.html';
    return;
  }
  ui.view = view;
  const viewUrl = new URL(window.location.href);
  viewUrl.searchParams.set('view', view);
  window.history.pushState({ view }, '', viewUrl);
  if (clearSearch) {
    ui.search = '';
    els.globalSearch.value = '';
  }

  document.querySelectorAll('.nav-item').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.view === view);
  });
  closeMobileNav();
  renderCurrentView();
}

function renderCurrentView() {
  refreshFinancialYearControls();
  const viewMeta = {
    dashboard: {
      title: 'Consolidated Dashboard',
      subtitle: 'A live view of projects, Pond allocation and team capacity.',
      action: 'Add project'
    },
    pond1: {
      title: 'Pond 1 Project Tracker',
      subtitle: 'Retainers, one-time projects, pitches and internal work assigned to Pond 1.',
      action: 'Add Pond 1 project'
    },
    pond2: {
      title: 'Pond 2 Project Tracker',
      subtitle: 'Retainers, one-time projects, pitches and internal work assigned to Pond 2.',
      action: 'Add Pond 2 project'
    },
    team: {
      title: 'Team Capacity Overview',
      subtitle: 'Calculated allocation, role mix and workload across both Ponds and the Pool.',
      action: 'Add team member'
    },
    setup: {
      title: 'Admin Panel',
      subtitle: 'Manage employees, interns, freelancers, role weights and project limits. Management access only.',
      action: 'Add team member'
    }
  }[ui.view];

  els.pageTitle.textContent = viewMeta.title;
  els.pageSubtitle.textContent = viewMeta.subtitle;
  els.primaryAction.textContent = viewMeta.action;
  const globalSetupView = ui.view === 'team' || ui.view === 'setup';
  els.primaryAction.hidden = globalSetupView ? (!userIsAdmin() || storageMode !== 'server') : !canEditSelectedFY();
  const setupNav = document.querySelector('[data-view="setup"]');
  if (setupNav) setupNav.hidden = !userIsAdmin();
  const employeeLogsNav = document.querySelector('[data-view="employee-logs"]');
  if (employeeLogsNav) employeeLogsNav.hidden = sessionUser?.role === 'employee';
  const profitabilityNav = document.querySelector('[data-view="profitability"]');
  if (profitabilityNav) profitabilityNav.hidden = !userIsAdmin() || ![ 'piyush@jumpinggoose.com',
  'tuhin@jumpinggoose.com',
  'accounts@jumpinggoose.com',
  'theo@jumpinggoose.com'].includes(String(sessionUser?.email || '').toLowerCase());
  const teamNav = document.querySelector('[data-view="team"]');
  if (teamNav) teamNav.hidden = sessionUser?.role === 'employee';
  const teamAvailabilityNav = document.querySelector('[data-view="hr-team"]');
  if (teamAvailabilityNav) teamAvailabilityNav.hidden = sessionUser?.role === 'employee';
  const approvalsNav = document.querySelector('[data-view="hr-approvals"]');
  if (approvalsNav) approvalsNav.hidden = sessionUser?.role === 'employee' && !['bhagya','theo','supriya','midhun'].includes(sessionUser?.memberId);
  const managementHeading = document.querySelector('[data-management-section]');
  if (managementHeading) managementHeading.hidden = sessionUser?.role === 'employee';
  const folderToggle = document.getElementById('jgPondToggle');
  const folderLinks = document.getElementById('jgPondLinks');
  if(folderToggle && folderLinks && ['pond1','pond2'].includes(ui.view)) {
    folderToggle.setAttribute('aria-expanded','true');
    folderLinks.hidden=false;
  }
  if (els.dataButton) els.dataButton.hidden = sessionUser?.role === 'employee';
  els.globalSearch.placeholder = ui.view === 'team' || ui.view === 'setup'
    ? 'Search team members'
    : 'Search projects or people';

  if (ui.view === 'dashboard') els.viewContainer.innerHTML = renderDashboard();
  if (ui.view === 'pond1') els.viewContainer.innerHTML = renderPond('POND 1');
  if (ui.view === 'pond2') els.viewContainer.innerHTML = renderPond('POND 2');
  if (ui.view === 'team') {
    if (sessionUser?.role === 'employee') {
      ui.view = 'dashboard';
      els.viewContainer.innerHTML = renderDashboard();
      showToast('Your account has view-only access to JG projects.', 'warning');
    } else {
      els.viewContainer.innerHTML = renderTeamOverview();
    }
  }
  if (ui.view === 'setup') {
    if (!userIsAdmin()) {
      ui.view = 'dashboard';
      els.viewContainer.innerHTML = renderDashboard();
      showToast('Admin Panel access is limited to JG management.', 'warning');
    } else {
      els.viewContainer.innerHTML = renderTeamSetup();
    }
  }

  updateSyncUI(storageMode === 'server' ? 'saved' : 'error', storageMode === 'server' ? 'Shared cloud storage' : 'Read-only browser backup');
}

function renderDashboard() {
  const allProjects = getVisibleProjects(state.projects);
  const paidProjects = allProjects.filter(isPaidProject);
  const total = paidProjects.length;
  const active = paidProjects.filter(isActiveProject).length;
  const completed = paidProjects.filter((project) => project.status === 'Completed').length;
  const onHold = paidProjects.filter((project) => project.status === 'On Hold').length;
  const pond1 = paidProjects.filter((project) => project.pond === 'POND 1').length;
  const pond2 = paidProjects.filter((project) => project.pond === 'POND 2').length;

  const typeCounts = Object.fromEntries(PROJECT_TYPES.map((type) => [type, allProjects.filter((project) => project.type === type).length]));
  const typeStatusCounts = Object.fromEntries(PROJECT_TYPES.map((type) => {
    const projects = allProjects.filter((project) => project.type === type);
    return [type, {
      ongoing: projects.filter((project) => !['On Hold', 'Paused', 'Completed'].includes(project.status)).length,
      holdPaused: projects.filter((project) => ['On Hold', 'Paused'].includes(project.status)).length,
      completed: projects.filter((project) => project.status === 'Completed').length
    }];
  }));
  const activeMembers = state.members.filter((member) => member.active && matchesSearch(member.name, member.group, member.type));
  const capacityCounts = { Available: 0, Balanced: 0, High: 0, Overloaded: 0 };
  activeMembers.forEach((member) => { capacityCounts[computeMemberStats(member.id).loadStatus] += 1; });

  const upcoming = allProjects
    .filter((project) => isActiveProject(project) && project.endDate)
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
    .slice(0, 6);

  const maxType = Math.max(1, ...Object.values(typeCounts));
  const teamLoads = activeMembers
    .map((member) => ({ member, stats: computeMemberStats(member.id) }))
    .sort((a, b) => b.stats.loadScore - a.stats.loadScore || a.member.name.localeCompare(b.member.name))
    .slice(0, 8);
  const maxLoad = Math.max(state.settings.capacityBands.highMax, ...teamLoads.map((item) => item.stats.utilization), 1);

  return `
    <div class="stack-lg">
      <section class="kpi-grid" aria-label="Key project metrics">
        ${kpiCard('Paid projects', total, 'Retainers + One-Time only', 'is-accent')}
        ${kpiCard('Active projects', active, 'Paid projects excluding completed', 'is-dark')}
        ${kpiCard('Completed', completed, total ? `${Math.round((completed / total) * 100)}% of all projects` : 'No projects yet')}
        ${kpiCard('On hold', onHold, onHold ? 'Needs attention' : 'No blocked work')}
        ${kpiCard('Pond 1', pond1, `${countActiveByPond('POND 1')} active paid projects`)}
        ${kpiCard('Pond 2', pond2, `${countActiveByPond('POND 2')} active paid projects`)}
        ${kpiCard('Pitches', typeCounts.Pitch, 'Unpaid · tracked separately')}
        ${kpiCard('Internal', typeCounts.Internal, 'Internal work · tracked separately')}
      </section>

      <section class="grid-2">
        <article class="panel">
          <div class="panel-header">
            <div>
              <div class="section-eyebrow">Work mix · paid and unpaid</div>
              <h2 class="panel-title">Work by engagement type</h2>
            </div>
            <span class="pill-count">${allProjects.length} work items</span>
          </div>
          <div class="panel-body">
            <div class="donut-wrap">
              <div class="donut" style="background:${donutGradient(typeCounts)}">
                <div class="donut-center"><strong>${allProjects.length}</strong><span>Work items</span></div>
              </div>
              <div class="legend-list">
                ${PROJECT_TYPES.map((type, index) => `
                  <div class="legend-item">
                    <span class="legend-swatch" style="background:${['var(--forest)','var(--purple)','var(--teal)','var(--orange)'][index]}"></span>
                    <span>${escapeHtml(type)}</span>
                    <strong>${typeCounts[type]}</strong>
                  </div>`).join('')}
              </div>
            </div>
            <div class="metric-list" style="margin-top:22px">
              ${PROJECT_TYPES.map((type, index) => `
                <div class="metric-row">
                  <span class="metric-name">${escapeHtml(type)}</span>
                  <span class="progress-track"><span class="progress-fill ${['forest','','teal','yellow'][index]}" style="width:${(typeCounts[type] / maxType) * 100}%"></span></span>
                  <span class="metric-status-summary" aria-label="${typeCounts[type]} work items">
                    <strong class="metric-total">${typeCounts[type]}</strong>
                    <span><b>${typeStatusCounts[type].ongoing}</b> Ongoing</span>
                    <span><b>${typeStatusCounts[type].holdPaused}</b> Hold/Paused</span>
                    <span><b>${typeStatusCounts[type].completed}</b> Completed</span>
                  </span>
                </div>`).join('')}
            </div>
          </div>
        </article>

        <article class="panel">
          <div class="panel-header">
            <div>
              <div class="section-eyebrow">Team capacity</div>
              <h2 class="panel-title">Current allocation health</h2>
              <p class="panel-subtitle">Calculated from live project hours against each person's weekly capacity.</p>
            </div>
            <button class="link-button" type="button" data-action="go-view" data-view="team">View team</button>
          </div>
          <div class="panel-body">
            <div class="metric-list">
              ${capacityMetric('Available', capacityCounts.Available, activeMembers.length, 'forest')}
              ${capacityMetric('Balanced', capacityCounts.Balanced, activeMembers.length, 'teal')}
              ${capacityMetric('High', capacityCounts.High, activeMembers.length, 'yellow')}
              ${capacityMetric('Overloaded', capacityCounts.Overloaded, activeMembers.length, 'red')}
            </div>
            <div class="notice" style="margin-top:20px">
              Pool members can be assigned to either Pond. In each project form, names are ordered by their current load so available people surface first.
            </div>
          </div>
        </article>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <div class="section-eyebrow">Projects by Pond & type</div>
            <h2 class="panel-title">Consolidated breakdown</h2>
          </div>
        </div>
        <div class="panel-body flush">
          <div class="table-wrap">
            <table class="data-table data-table--summary">
              <thead>
                <tr><th>Pond</th><th>Retainer</th><th>One-Time</th><th>Pitch (separate)</th><th>Internal (separate)</th><th>Paid total</th><th>Active paid</th><th>Completed paid</th></tr>
              </thead>
              <tbody>
                ${['POND 1','POND 2'].map((pond) => renderPondBreakdownRow(pond, allProjects)).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section class="grid-2">
        <article class="panel">
          <div class="panel-header">
            <div>
              <div class="section-eyebrow">Upcoming deadlines</div>
              <h2 class="panel-title">What is ending next</h2>
            </div>
          </div>
          <div class="panel-body">
            ${upcoming.length ? `<div class="deadline-list">${upcoming.map(renderDeadlineItem).join('')}</div>` : renderMiniEmpty('No upcoming deadlines', 'Add project end dates to see the upcoming schedule here.')}
          </div>
        </article>

        <article class="panel">
          <div class="panel-header">
            <div>
              <div class="section-eyebrow">Allocation check</div>
              <h2 class="panel-title">Highest current loads</h2>
            </div>
          </div>
          <div class="panel-body">
            ${teamLoads.length ? `<div class="metric-list">${teamLoads.map(({member, stats}) => `
              <div class="metric-row">
                <span class="metric-name">${escapeHtml(member.name)} <small style="color:var(--muted);font-weight:500">${escapeHtml(shortGroup(member.group))}</small></span>
                <span class="progress-track"><span class="progress-fill ${loadColorClass(stats.loadStatus)}" style="width:${Math.min(100, (stats.utilization / maxLoad) * 100)}%"></span></span>
                <span class="metric-value">${formatPercent(stats.utilization)}</span>
              </div>`).join('')}</div>` : renderMiniEmpty('No active team members', 'Add or reactivate team members in Team Setup.')}
          </div>
        </article>
      </section>
    </div>`;
}

function renderPond(pond) {
  const filter = ui.pondFilters[pond];
  const allPondProjects = getProjectsForSelectedFY().filter((project) => project.pond === pond);
  const filtered = allPondProjects.filter((project) => {
    if (!matchesProjectSearch(project)) return false;
    if (filter.type !== 'All' && project.type !== filter.type) return false;
    if (filter.status === 'Open' && !isActiveProject(project)) return false;
    if (filter.status === 'Completed' && project.status !== 'Completed') return false;
    if (filter.status !== 'All' && filter.status !== 'Open' && filter.status !== 'Completed' && project.status !== filter.status) return false;
    return true;
  });

  const active = allPondProjects.filter(isActiveProject).length;
  const completed = allPondProjects.filter((project) => project.status === 'Completed').length;
  const poolAssignments = new Set();
  allPondProjects.filter(isLiveCapacityProject).forEach((project) => {
    ROLE_KEYS.forEach((key) => {
      const member = memberById(project[key]);
      if (member?.group === 'POOL') poolAssignments.add(member.id);
    });
  });

  return `
    <div class="stack-lg">
      <section class="grid-4">
        ${kpiCard('Total projects', allPondProjects.length, `All ${pond.toLowerCase()} work`, 'is-accent')}
        ${kpiCard('Active load', active, 'Non-completed projects', 'is-dark')}
        ${kpiCard('Completed', completed, completed ? 'Closed projects' : 'Nothing closed yet')}
        ${kpiCard('Pool support', poolAssignments.size, 'Distinct active Pool members')}
      </section>

      <section class="project-toolbar">
        <div class="toolbar-group">
          <div class="segmented" aria-label="Project status filter">
            ${['Open','All','Completed'].map((status) => `<button type="button" class="${filter.status === status ? 'is-active' : ''}" data-action="set-pond-status" data-pond="${pond}" data-status="${status}">${status}</button>`).join('')}
          </div>
          <select class="select-compact" data-control="pond-type-filter" data-pond="${pond}" aria-label="Filter project type">
            <option value="All" ${filter.type === 'All' ? 'selected' : ''}>All project types</option>
            ${PROJECT_TYPES.map((type) => `<option value="${escapeAttr(type)}" ${filter.type === type ? 'selected' : ''}>${escapeHtml(type)}</option>`).join('')}
          </select>
        </div>
        <div class="toolbar-group">
          <span class="capacity-pill">Showing ${filtered.length} of ${allPondProjects.length}</span>
          <button class="button button-primary" type="button" data-action="add-project" data-pond="${pond}">Add project</button>
        </div>
      </section>

      <section class="stack">
        ${PROJECT_TYPES.map((type) => renderProjectSection(pond, type, filtered.filter((project) => project.type === type), allPondProjects.filter((project) => project.type === type).length)).join('')}
      </section>
    </div>`;
}

function renderProjectSection(pond, type, projects, totalTypeCount) {
  const limit = Number(state.settings.projectLimits[type] || 0);
  const isFull = limit > 0 && totalTypeCount >= limit;
  const typeClass = slug(type);
  return `
    <details class="project-section" open>
      <summary>
        <div class="project-summary-left">
          <span class="project-type-mark ${typeClass}"></span>
          <div>
            <h3 class="project-summary-title">${escapeHtml(type)} projects</h3>
            <div class="project-summary-meta">${projectTypeDescription(type)}</div>
          </div>
        </div>
        <div class="project-summary-actions">
          <span class="capacity-pill ${isFull ? 'is-full' : ''}">${totalTypeCount} / ${limit || '∞'} slots</span>
          <button class="button button-quiet" type="button" data-action="add-project" data-pond="${pond}" data-type="${escapeAttr(type)}">Add ${escapeHtml(type)}</button>
        </div>
      </summary>
      <div class="project-section-content">
        ${projects.length ? renderProjectTable(projects) : renderEmptyProjectSection(pond, type, totalTypeCount)}
      </div>
    </details>`;
}

function renderProjectTable(projects) {
  return `
    <div class="table-wrap">
      <table class="data-table data-table--projects">
        <thead>
          <tr>
            <th>Brand / Engagement</th>
            <th>Dates</th>
            <th>Status</th>
            <th>Lead & Primary</th>
            <th>Support / Mentors</th>
            <th class="center">Actions</th>
          </tr>
        </thead>
        <tbody>${projects.map(renderProjectRow).join('')}</tbody>
      </table>
    </div>
    <div class="project-card-list">${projects.map(renderProjectCard).join('')}</div>`;
}

function renderProjectRow(project) {
  const leadPrimary = [project.leadSpoc, project.primary1, project.primary2].filter(Boolean);
  const support = [...SUPPORT_KEYS, ...MENTOR_KEYS].map((key) => project[key]).filter(Boolean);
  return `
    <tr>
      <td>
        <div class="cell-title">${escapeHtml(project.brand)}</div>
        <div class="cell-subtitle">${escapeHtml([project.agencies, project.engagement].filter(Boolean).join(' · ') || 'No engagement details')}</div>
      </td>
      <td>
        <div>${formatDate(project.startDate)} → ${formatDate(project.endDate)}</div>
        <div class="cell-subtitle">${deadlineLabel(project)}</div>
      </td>
      <td>
        <span class="status-pill ${slug(project.status)}">${escapeHtml(project.status)}</span>
        <div style="margin-top:6px"><span class="priority-pill ${slug(project.priority || 'Normal')}">${escapeHtml(project.priority || 'Normal')}</span></div>
      </td>
      <td><div class="chip-row">${leadPrimary.length ? leadPrimary.map(memberChip).join('') : '<span class="cell-subtitle">Unassigned</span>'}</div></td>
      <td><div class="chip-row">${support.length ? support.map(memberChip).join('') : '<span class="cell-subtitle">No support</span>'}</div></td>
      <td class="center">
        <button class="icon-button" type="button" title="Edit project" data-action="edit-project" data-id="${escapeAttr(project.id)}">✎</button>
        <button class="icon-button" type="button" title="Delete project" data-action="delete-project" data-id="${escapeAttr(project.id)}">×</button>
      </td>
    </tr>`;
}

function renderProjectCard(project) {
  const assigned = ROLE_KEYS.map((key) => project[key]).filter(Boolean);
  return `
    <article class="project-card">
      <div class="project-card-head">
        <div>
          <h4>${escapeHtml(project.brand)}</h4>
          <p>${escapeHtml([project.agencies, project.engagement].filter(Boolean).join(' · ') || 'No engagement details')}</p>
        </div>
        <span class="status-pill ${slug(project.status)}">${escapeHtml(project.status)}</span>
      </div>
      <div class="project-card-grid">
        <div><div class="mini-label">Dates</div><div class="mini-value">${formatDate(project.startDate)} → ${formatDate(project.endDate)}</div></div>
        <div><div class="mini-label">Priority</div><div class="mini-value">${escapeHtml(project.priority || 'Normal')}</div></div>
      </div>
      <div style="margin-top:12px"><div class="mini-label">Assigned team</div><div class="chip-row" style="margin-top:6px">${assigned.length ? assigned.map(memberChip).join('') : '<span class="cell-subtitle">Unassigned</span>'}</div></div>
      <div class="project-card-actions">
        <button class="button button-secondary" type="button" data-action="edit-project" data-id="${escapeAttr(project.id)}">Edit</button>
        <button class="button button-danger-soft" type="button" data-action="delete-project" data-id="${escapeAttr(project.id)}">Delete</button>
      </div>
    </article>`;
}

function renderEmptyProjectSection(pond, type, totalTypeCount = 0) {
  const hasSearch = totalTypeCount > 0 || Boolean(ui.search || ui.pondFilters[pond].type !== 'All');
  return `
    <div class="empty-state">
      <div class="empty-icon">＋</div>
      <h3>${hasSearch ? 'No matching projects' : `No ${escapeHtml(type.toLowerCase())} projects yet`}</h3>
      <p>${hasSearch ? 'Change the search or filter to see more projects.' : 'Add a project and assign Pond or Pool team members.'}</p>
      ${hasSearch ? '' : `<button class="button button-primary" style="margin-top:15px" type="button" data-action="add-project" data-pond="${pond}" data-type="${escapeAttr(type)}">Add project</button>`}
    </div>`;
}

function renderTeamOverview() {
  const activeMembers = state.members.filter((member) => member.active);
  const teamRows = activeMembers
    .map((member) => ({ member, stats: computeMemberStats(member.id) }))
    .filter(({ member, stats }) => {
      if (!matchesSearch(member.name, member.group, member.type)) return false;
      if (ui.teamGroup !== 'All' && member.group !== ui.teamGroup) return false;
      if (ui.teamType !== 'All' && member.type !== ui.teamType) return false;
      if (ui.teamStatus !== 'All' && stats.loadStatus !== ui.teamStatus) return false;
      return true;
    });

  const sorters = {
    'utilization-desc': (a, b) => b.stats.utilization - a.stats.utilization || a.member.name.localeCompare(b.member.name),
    'available-desc': (a, b) => b.stats.availableHours - a.stats.availableHours || a.member.name.localeCompare(b.member.name),
    'projects-desc': (a, b) => b.stats.activeLoad - a.stats.activeLoad || a.member.name.localeCompare(b.member.name),
    'name-asc': (a, b) => a.member.name.localeCompare(b.member.name)
  };
  teamRows.sort(sorters[ui.teamSort] || sorters['utilization-desc']);

  const allStats = activeMembers.map((member) => computeMemberStats(member.id));
  const totalCapacity = roundNumber(allStats.reduce((sum, stats) => sum + stats.weeklyCapacity, 0), 1);
  const totalAllocated = roundNumber(allStats.reduce((sum, stats) => sum + stats.allocatedHours, 0), 1);
  const totalAvailable = roundNumber(allStats.reduce((sum, stats) => sum + stats.availableHours, 0), 1);
  const avgUtilization = totalCapacity ? totalAllocated / totalCapacity : 0;
  const overloaded = allStats.filter((stats) => stats.loadStatus === 'Overloaded').length;

  return `
    <div class="stack-lg">
      <section class="kpi-grid">
        ${kpiCard('Active team', activeMembers.length, 'Employees, interns & freelancers','is-accent')}
        ${kpiCard('Weekly capacity', formatHours(totalCapacity), 'Combined available work week','is-dark')}
        ${kpiCard('Allocated', formatHours(totalAllocated), `${formatPercent(avgUtilization)} team utilisation`)}
        ${kpiCard('Available', formatHours(totalAvailable), 'Unallocated live capacity')}
        ${kpiCard('Avg utilisation', formatPercent(avgUtilization), 'Live projects only')}
        ${kpiCard('Overloaded', overloaded, overloaded ? 'Above individual weekly capacity' : 'No one above capacity')}
      </section>

      <section class="project-toolbar team-capacity-toolbar">
        <div class="toolbar-group">
          <span class="field-label">Filters</span>
          <select class="select-compact" data-control="team-group-filter">
            <option value="All" ${ui.teamGroup === 'All' ? 'selected' : ''}>All groups</option>
            ${GROUPS.map((group) => `<option value="${group}" ${ui.teamGroup === group ? 'selected' : ''}>${group}</option>`).join('')}
          </select>
          <select class="select-compact" data-control="team-type-filter">
            <option value="All" ${ui.teamType === 'All' ? 'selected' : ''}>All member types</option>
            ${MEMBER_TYPES.map((type) => `<option value="${type}" ${ui.teamType === type ? 'selected' : ''}>${type}</option>`).join('')}
          </select>
          <select class="select-compact" data-control="team-status-filter">
            <option value="All" ${ui.teamStatus === 'All' ? 'selected' : ''}>All capacity states</option>
            ${['Available','Balanced','High','Overloaded'].map((status) => `<option value="${status}" ${ui.teamStatus === status ? 'selected' : ''}>${status}</option>`).join('')}
          </select>
        </div>
        <div class="toolbar-group">
          <span class="field-label">Sort</span>
          <select class="select-compact" data-control="team-sort">
            <option value="utilization-desc" ${ui.teamSort === 'utilization-desc' ? 'selected' : ''}>Most utilised</option>
            <option value="available-desc" ${ui.teamSort === 'available-desc' ? 'selected' : ''}>Most available</option>
            <option value="projects-desc" ${ui.teamSort === 'projects-desc' ? 'selected' : ''}>Most live projects</option>
            <option value="name-asc" ${ui.teamSort === 'name-asc' ? 'selected' : ''}>Name A-Z</option>
          </select>
          <span class="capacity-pill">${teamRows.length} people shown</span>
        </div>
      </section>

      ${teamRows.length ? `<section class="team-grid capacity-team-grid">${teamRows.map(({member,stats}) => renderTeamCard(member,stats)).join('')}</section>` : renderMiniEmpty('No team members found', 'Try a different search or capacity filter.')}

      <section class="panel">
        <div class="panel-header">
          <div>
            <div class="section-eyebrow">Detailed capacity</div>
            <h2 class="panel-title">Weekly allocation by person</h2>
            <p class="panel-subtitle">On Hold, Paused and Completed projects are excluded from current capacity.</p>
          </div>
        </div>
        <div class="panel-body flush">
          <div class="table-wrap">
            <table class="data-table data-table--capacity">
              <thead><tr><th>Team member</th><th>Capacity</th><th>Allocated</th><th>Available</th><th>Utilisation</th><th>Live Projects</th><th>Lead SPOC</th><th>Primary</th><th>Support</th><th>Mentor</th><th>Status</th></tr></thead>
              <tbody>${teamRows.map(({member,stats}) => renderTeamTableRow(member,stats)).join('')}</tbody>
            </table>
          </div>
        </div>
      </section>
    </div>`;
}

function renderTeamCard(member, stats) {
  const meterWidth = Math.min(100, stats.utilization * 100);
  return `
    <article class="team-card capacity-person-card ${member.active ? '' : 'is-inactive'}" data-action="view-member-profile" data-id="${escapeAttr(member.id)}" tabindex="0" role="button">
      <div class="team-card-head">
        <div style="display:flex;gap:10px;align-items:center">
          <div class="avatar ${slug(member.group)} ${member.active ? '' : 'inactive'}">${escapeHtml(initials(member.name))}</div>
          <div>
            <h3 class="person-name">${escapeHtml(member.name)}</h3>
            <div class="person-meta">${escapeHtml(member.group)} · ${escapeHtml(member.type)} · ${formatHours(stats.weeklyCapacity)}/week${member.employmentStatus === 'Notice Period' ? ` · Notice Period${member.lastWorkingDate ? ` · LWD ${formatDate(member.lastWorkingDate)}` : ''}` : ''}</div>
          </div>
        </div>
        <div class="load-score">
          <strong>${formatPercent(stats.utilization)}</strong>
          <span style="color:${loadStatusColor(stats.loadStatus)}">${stats.loadStatus}</span>
        </div>
      </div>
      <div class="capacity-hours-line">
        <strong>${formatHours(stats.allocatedHours)} / ${formatHours(stats.weeklyCapacity)}</strong>
        <span>${formatHours(stats.availableHours)} available</span>
      </div>
      <div class="load-meter"><span class="${slug(stats.loadStatus)}" style="width:${meterWidth}%"></span></div>
      <div class="role-hour-grid">
        <div><strong>${formatHours(stats.roleHours.leadSpoc)}</strong><span>Lead SPOC</span></div>
        <div><strong>${formatHours(stats.roleHours.primary)}</strong><span>Primary</span></div>
        <div><strong>${formatHours(stats.roleHours.support)}</strong><span>Support</span></div>
        <div><strong>${formatHours(stats.roleHours.mentor)}</strong><span>Mentor</span></div>
      </div>
      <div class="team-card-footer">
        <span>${stats.activeLoad} live project${stats.activeLoad === 1 ? '' : 's'}</span>
        <span>View profile -></span>
      </div>
    </article>`;
}

function renderTeamTableRow(member, stats) {
  return `
    <tr>
      <td><button class="link-button" type="button" data-action="view-member-profile" data-id="${escapeAttr(member.id)}">${escapeHtml(member.name)}</button><div class="cell-subtitle">${escapeHtml(member.group)} · ${escapeHtml(member.type)}${member.employmentStatus === 'Notice Period' ? ` · Notice Period${member.lastWorkingDate ? ` · LWD ${formatDate(member.lastWorkingDate)}` : ''}` : ''}</div></td>
      <td class="num">${formatHours(stats.weeklyCapacity)}</td>
      <td class="num"><strong>${formatHours(stats.allocatedHours)}</strong></td>
      <td class="num">${formatHours(stats.availableHours)}</td>
      <td class="num"><strong>${formatPercent(stats.utilization)}</strong></td>
      <td class="num">${stats.activeLoad}</td>
      <td class="num">${formatHours(stats.roleHours.leadSpoc)}</td>
      <td class="num">${formatHours(stats.roleHours.primary)}</td>
      <td class="num">${formatHours(stats.roleHours.support)}</td>
      <td class="num">${formatHours(stats.roleHours.mentor)}</td>
      <td><span class="status-pill ${slug(stats.loadStatus)}">${stats.loadStatus}</span></td>
    </tr>`;
}

function renderTeamSetup() {
  return `
    <div class="stack-lg">
      <section class="section-header">
        <div>
          <div class="section-eyebrow">Ponds & shared talent</div>
          <h2>People setup</h2>
          <p>Add team members, manage Notice Period / Exit status, and keep historical employee records intact.</p>
        </div>
        <button class="button button-primary" type="button" data-action="add-member">Add team member</button>
      </section>

      <section class="grid-3">
        ${GROUPS.map(renderSetupGroup).join('')}
      </section>

      <section class="section-header">
        <div>
          <div class="section-eyebrow">Calculation controls</div>
          <h2>Allocation settings</h2>
          <p>These settings drive the team load scores and capacity warnings across the app.</p>
        </div>
      </section>

      <section class="settings-grid">
        <article class="settings-card">
          <h3>Default role allocation</h3>
          <p>These percentages prefill new project assignments. Each project can override them independently.</p>
          ${[
            ['leadSpoc','Lead SPOC'],['primary1','Primary 1'],['primary2','Primary 2'],['support1','Support 1'],['support2','Support 2'],['support3','Support 3'],['support4','Support 4'],['mentor1','Mentors']
          ].map(([key,label]) => settingRow(label, roundNumber((state.settings.roleWeights[key] || 0) * 100, 1), 'roleWeightPercent', key, 1, '%')).join('')}
        </article>

        <article class="settings-card">
          <h3>Capacity bands</h3>
          <p>Capacity status is based on live allocated hours divided by each person's weekly capacity.</p>
          ${settingRow('Available maximum', roundNumber(state.settings.capacityBands.availableMax * 100, 0), 'capacityBandPercent', 'availableMax', 1, '%')}
          ${settingRow('Balanced maximum', roundNumber(state.settings.capacityBands.balancedMax * 100, 0), 'capacityBandPercent', 'balancedMax', 1, '%')}
          ${settingRow('High maximum', roundNumber(state.settings.capacityBands.highMax * 100, 0), 'capacityBandPercent', 'highMax', 1, '%')}
          <div class="notice" style="margin-top:12px">Default: under 50% = Available, 50-85% = Balanced, above 85-100% = High, above 100% = Overloaded.</div>
        </article>

        <article class="settings-card">
          <h3>Project limits per Pond</h3>
          <p>These reflect the original sheet structure and trigger a visual warning when reached.</p>
          ${PROJECT_TYPES.map((type) => settingRow(type, state.settings.projectLimits[type], 'projectLimit', type, 1)).join('')}
        </article>
      </section>

      <section class="section-header">
        <div>
          <div class="section-eyebrow">Financial year management</div>
          <h2>Year rollover & archive</h2>
          <p>Current FY: <strong>FY ${escapeHtml(state.meta.currentFY)}</strong>. Older financial years remain available from the top selector as read-only history.</p>
        </div>
        <button class="button button-primary" type="button" data-action="start-new-fy">Start new financial year</button>
      </section>

      <section class="settings-grid">
        <article class="settings-card">
          <h3>Available years</h3>
          <p>Switch between years from the top bar. Historical years do not affect current capacity.</p>
          <div class="fy-year-list">${getFinancialYears().map((fy) => `<div class="fy-year-row"><span>FY ${escapeHtml(fy)}</span><strong>${state.projects.filter((project) => project.financialYear === fy).length} projects</strong>${fy === state.meta.currentFY ? '<em>Current</em>' : '<em>Archived</em>'}</div>`).join('')}</div>
        </article>
        <article class="settings-card">
          <h3>Year-end review</h3>
          <p>Use Data → Export FY Review to download an Excel workbook that can be opened directly in Google Sheets.</p>
          <div class="notice">The workbook includes project registers, Pond tabs, project types, status summary and team review for the selected FY.</div>
        </article>
        <article class="settings-card">
          <h3>Rollover rule</h3>
          <p>Starting a new FY creates fresh allocation records. The previous year's staffing and status history stays unchanged.</p>
          <div class="notice">Recommended: carry forward active retainers and any ongoing projects that continue beyond 31 March.</div>
        </article>
      </section>
    </div>`;
}

function renderSetupGroup(group) {
  const members = state.members.filter((member) => member.group === group && matchesSearch(member.name, member.type, member.group));
  return `
    <article class="setup-group">
      <div class="setup-group-header ${slug(group)}">
        <div><h3>${escapeHtml(group)}</h3><span>${members.length} member${members.length === 1 ? '' : 's'}</span></div>
        <button class="button button-quiet" style="color:#fff;border-color:rgba(255,255,255,.25)" type="button" data-action="add-member" data-group="${group}">Add</button>
      </div>
      <div class="member-list">
        ${members.length ? members.map(renderMemberSetupRow).join('') : `<div class="empty-state" style="min-height:130px"><p>No matching members in this group.</p></div>`}
      </div>
    </article>`;
}

function renderMemberSetupRow(member) {
  const lifecycle = member.employmentStatus || (member.active ? 'Active' : 'Exited');
  return `
    <div class="member-row ${member.active ? '' : 'is-inactive'}">
      <div>
        <div class="cell-title">${escapeHtml(member.name)}</div>
        <div class="cell-subtitle">${escapeHtml(member.type)} · ${member.email ? escapeHtml(member.email) + ' · ' : ''}${assignedProjectCount(member.id)} assigned project${assignedProjectCount(member.id) === 1 ? '' : 's'}${member.lastWorkingDate ? ` · LWD ${formatDate(member.lastWorkingDate)}` : ''}</div>
      </div>
      <span class="status-pill ${slug(lifecycle)}">${escapeHtml(lifecycle)}</span>
      <div class="member-actions">
        <button class="icon-button" type="button" title="Edit employee lifecycle" data-action="edit-member" data-id="${escapeAttr(member.id)}">✎</button>
        <button class="icon-button" type="button" title="Delete" data-action="delete-member" data-id="${escapeAttr(member.id)}">×</button>
      </div>
    </div>`;
}

function handlePrimaryAction() {
  if (ui.view === 'team' || ui.view === 'setup') {
    if (!userIsAdmin() || storageMode !== 'server') return showToast('Team setup is limited to JG management.', 'warning');
    return openMemberModal();
  }
  if (!canEditSelectedFY()) {
    showToast('Select the current financial year to make allocation changes.', 'warning');
    return;
  }
  if (ui.view === 'pond1') return openProjectModal({ pond: 'POND 1' });
  if (ui.view === 'pond2') return openProjectModal({ pond: 'POND 2' });
  openProjectModal({ pond: null });
}

function handleViewClick(event) {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) return;
  const action = trigger.dataset.action;
  const projectEditActions = new Set(['add-project', 'edit-project', 'delete-project']);
  const memberEditActions = new Set(['add-member', 'edit-member', 'delete-member']);
  if (projectEditActions.has(action) && !canEditSelectedFY()) {
    showToast('Historical financial years are read-only. Select the current FY to edit.', 'warning');
    return;
  }
  if (memberEditActions.has(action) && (!userIsAdmin() || storageMode !== 'server')) {
    showToast('Editing is not available for this account or connection.', 'warning');
    return;
  }

  if (trigger.closest('summary')) {
    event.preventDefault();
    event.stopPropagation();
  }

  if (action === 'go-view') setView(trigger.dataset.view, true);
  if (action === 'add-project') openProjectModal({ pond: trigger.dataset.pond || null, type: trigger.dataset.type || null });
  if (action === 'edit-project') openProjectModal({ project: projectById(trigger.dataset.id) });
  if (action === 'delete-project') deleteProject(trigger.dataset.id);
  if (action === 'add-member') openMemberModal({ group: trigger.dataset.group || null });
  if (action === 'edit-member') openMemberModal({ member: memberById(trigger.dataset.id) });
  if (action === 'delete-member') deleteMember(trigger.dataset.id);
  if (action === 'view-member-profile') openMemberProfile(trigger.dataset.id);
  if (action === 'start-new-fy') {
    if (!userIsAdmin()) return showToast('Only the administrator can start a new financial year.', 'warning');
    openStartFinancialYearModal();
  }
  if (action === 'set-pond-status') {
    ui.pondFilters[trigger.dataset.pond].status = trigger.dataset.status;
    renderCurrentView();
  }
}

function handleViewChange(event) {
  const control = event.target.dataset.control;
  if (!control) return;

  if (control === 'pond-type-filter') {
    ui.pondFilters[event.target.dataset.pond].type = event.target.value;
    renderCurrentView();
  }

  if (control === 'team-group-filter') {
    ui.teamGroup = event.target.value;
    renderCurrentView();
  }

  if (control === 'team-type-filter') {
    ui.teamType = event.target.value;
    renderCurrentView();
  }

  if (control === 'team-status-filter') {
    ui.teamStatus = event.target.value;
    renderCurrentView();
  }

  if (control === 'team-sort') {
    ui.teamSort = event.target.value;
    renderCurrentView();
  }

  if (control === 'member-active') {
    if (!userIsAdmin() || storageMode !== 'server') {
      event.target.checked = !event.target.checked;
      showToast('Editing is not available for this account or connection.', 'warning');
      return;
    }
    const member = memberById(event.target.dataset.id);
    if (!member) return;
    member.active = event.target.checked;
    scheduleSave();
    renderCurrentView();
  }
}

function handleViewInput(event) {
  const setting = event.target.dataset.setting;
  if (setting && (!userIsAdmin() || storageMode !== 'server')) {
    showToast('Editing is not available for this account or connection.', 'warning');
    renderCurrentView();
    return;
  }
  if (!setting) return;
  const value = Number(event.target.value);
  if (!Number.isFinite(value) || value < 0) return;

  if (setting === 'roleWeightPercent') {
    const decimal = value / 100;
    state.settings.roleWeights[event.target.dataset.key] = decimal;
    if (event.target.dataset.key === 'mentor1') {
      MENTOR_KEYS.forEach((key) => { state.settings.roleWeights[key] = decimal; });
    }
  }
  if (setting === 'capacityBandPercent') state.settings.capacityBands[event.target.dataset.key] = value / 100;
  if (setting === 'projectLimit') state.settings.projectLimits[event.target.dataset.key] = Math.round(value);

  scheduleSave({ silent: true });
}

function openProjectModal({ pond = null, type = null, project = null } = {}) {
  const isEdit = Boolean(project);
  const draft = project ? deepClone(project) : {
    id: '',
    financialYear: ui.financialYear === 'ALL' ? state.meta.currentFY : ui.financialYear,
    pond: pond || 'POND 1',
    type: type || 'Retainer',
    financialClass: defaultFinancialClass(type || 'Retainer'),
    brand: '',
    agencies: '',
    engagement: '',
    startDate: '',
    endDate: '',
    status: 'Not Started',
    priority: 'Normal',
    leadSpoc: '',
    primary1: '',
    primary2: '',
    support1: '',
    support2: '',
    support3: '',
    support4: '',
    mentor1: '',
    mentor2: '',
    allocations: defaultProjectAllocations(),
    allocationHours: {},
    notes: ''
  };
  const fixedPond = pond && !isEdit;
  const selectedPond = project?.pond || pond || draft.pond;
  const suggestions = suggestedMembers(selectedPond, project?.id);

  openModal({
    eyebrow: isEdit ? 'Update allocation' : 'New project entry',
    title: isEdit ? `Edit ${project.brand}` : 'Add project',
    description: 'Assign people to project roles and set the weekly hours this project is expected to use. Utilisation percentages are calculated automatically from each person\'s weekly capacity.',
    body: `
      <div class="form-grid">
        <div class="field">
          <label for="projectFinancialYear">Financial year</label>
          <select id="projectFinancialYear" ${isEdit ? 'disabled' : ''}>
            ${getFinancialYears().map((fy) => `<option value="${escapeAttr(fy)}" ${(draft.financialYear || state.meta.currentFY) === fy ? 'selected' : ''}>FY ${escapeHtml(fy)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="projectPond">Pond</label>
          <select id="projectPond" ${fixedPond ? 'disabled' : ''}>
            ${['POND 1','POND 2'].map((item) => `<option value="${item}" ${selectedPond === item ? 'selected' : ''}>${item}</option>`).join('')}
          </select>
          ${fixedPond ? `<input id="projectPondFixed" type="hidden" value="${selectedPond}">` : ''}
        </div>
        <div class="field">
          <label for="projectType">Project type</label>
          <select id="projectType">${PROJECT_TYPES.map((item) => `<option value="${escapeAttr(item)}" ${draft.type === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label for="projectFinancialClass">Financial classification</label>
          <select id="projectFinancialClass">${FINANCIAL_CLASSES.map((item) => `<option value="${escapeAttr(item)}" ${(draft.financialClass || defaultFinancialClass(draft.type)) === item ? 'selected' : ''}>${escapeHtml(financialClassLabel(item))}</option>`).join('')}</select>
          <span class="field-help">Commercial work earns revenue. Non-revenue external covers unpaid pitches/spec work. Internal covers JG initiatives.</span>
        </div>
        <div class="field span-2">
          <label for="projectBrand">Brand / Project name *</label>
          <input id="projectBrand" type="text" required maxlength="120" value="${escapeAttr(draft.brand)}" placeholder="e.g. BOLDFIT Retail Experience">
        </div>
        <div class="field">
          <label for="projectAgency">Agency / Team code</label>
          <input id="projectAgency" type="text" list="agencyOptions" maxlength="100" value="${escapeAttr(draft.agencies)}" placeholder="SS, TT, Internal…">
          <datalist id="agencyOptions">${AGENCY_SUGGESTIONS.map((item) => `<option value="${escapeAttr(item)}"></option>`).join('')}</datalist>
        </div>
        <div class="field">
          <label for="projectPriority">Priority</label>
          <select id="projectPriority">${PRIORITIES.map((item) => `<option value="${item}" ${(draft.priority || 'Normal') === item ? 'selected' : ''}>${item}</option>`).join('')}</select>
        </div>
        <div class="field span-2">
          <label for="projectEngagement">Engagement / Scope</label>
          <input id="projectEngagement" type="text" maxlength="180" value="${escapeAttr(draft.engagement)}" placeholder="Short description of the engagement">
        </div>
        <div class="field">
          <label for="projectStartDate">Start date</label>
          <input id="projectStartDate" type="date" value="${escapeAttr(draft.startDate)}">
        </div>
        <div class="field">
          <label for="projectEndDate">End date</label>
          <input id="projectEndDate" type="date" value="${escapeAttr(draft.endDate)}">
        </div>
        <div class="field span-2">
          <label for="projectStatus">Status</label>
          <select id="projectStatus">${STATUSES.map((item) => `<option value="${escapeAttr(item)}" ${draft.status === item ? 'selected' : ''}>${escapeHtml(item)}</option>`).join('')}</select>
        </div>
      </div>

      <div class="recommendation-box" style="margin:18px 0">
        <h4>Lowest-load suggestions for ${escapeHtml(selectedPond)}</h4>
        <div class="recommendation-list">${suggestions.length ? suggestions.map(({member,stats}) => `<span class="recommendation-chip">${escapeHtml(member.name)} · ${escapeHtml(member.group)} · ${formatHours(stats.availableHours)} free</span>`).join('') : '<span class="field-help">No active members available.</span>'}</div>
      </div>

      <div class="form-grid">
        ${assignmentField('projectLeadSpoc','Lead SPOC',draft.leadSpoc,selectedPond,draft.allocationHours?.leadSpoc,draft.allocations?.leadSpoc)}
        ${assignmentField('projectPrimary1','Primary 1',draft.primary1,selectedPond,draft.allocationHours?.primary1,draft.allocations?.primary1)}
        ${assignmentField('projectPrimary2','Primary 2',draft.primary2,selectedPond,draft.allocationHours?.primary2,draft.allocations?.primary2)}
        ${assignmentField('projectSupport1','Support talent 1',draft.support1,selectedPond,draft.allocationHours?.support1,draft.allocations?.support1)}
        ${assignmentField('projectSupport2','Support talent 2',draft.support2,selectedPond,draft.allocationHours?.support2,draft.allocations?.support2)}
        ${assignmentField('projectSupport3','Support talent 3',draft.support3,selectedPond,draft.allocationHours?.support3,draft.allocations?.support3)}
        ${assignmentField('projectSupport4','Support talent 4',draft.support4,selectedPond,draft.allocationHours?.support4,draft.allocations?.support4)}
        ${assignmentField('projectMentor1','Mentor / Escalation 1',draft.mentor1,selectedPond,draft.allocationHours?.mentor1,draft.allocations?.mentor1)}
        ${assignmentField('projectMentor2','Mentor / Escalation 2',draft.mentor2,selectedPond,draft.allocationHours?.mentor2,draft.allocations?.mentor2)}
        <div class="field span-2">
          <label for="projectNotes">Notes</label>
          <textarea id="projectNotes" maxlength="1000" placeholder="Dependencies, next steps or additional allocation notes">${escapeHtml(draft.notes)}</textarea>
        </div>
        <div class="field span-2"><p class="form-error" id="projectFormError" hidden></p></div>
      </div>`,
    footer: `
      <button class="button button-secondary" type="button" data-modal-action="cancel">Cancel</button>
      <button class="button button-primary" type="button" id="saveProjectButton">${isEdit ? 'Save changes' : 'Add project'}</button>`
  });

  const pondSelect = document.getElementById('projectPond');
  if (!fixedPond && pondSelect) {
    pondSelect.addEventListener('change', () => refreshAssignmentOptions(pondSelect.value));
  }
  const typeSelect = document.getElementById('projectType');
  const financialClassSelect = document.getElementById('projectFinancialClass');
  if (typeSelect && financialClassSelect && !isEdit) {
    let previousDefault = defaultFinancialClass(typeSelect.value);
    typeSelect.addEventListener('change', () => {
      if (financialClassSelect.value === previousDefault) {
        financialClassSelect.value = defaultFinancialClass(typeSelect.value);
      }
      previousDefault = defaultFinancialClass(typeSelect.value);
    });
  }
  bindAllocationFieldEvents();
  const saveProjectButton = document.getElementById('saveProjectButton');
  if (project?.id) saveProjectButton.dataset.projectId = project.id;
  saveProjectButton.addEventListener('click', () => saveProjectFromModal(project?.id || null, fixedPond ? selectedPond : null));
}

function refreshAssignmentOptions(pond) {
  const selectMap = [
    ['projectLeadSpoc','leadSpoc'],['projectPrimary1','primary1'],['projectPrimary2','primary2'],['projectSupport1','support1'],['projectSupport2','support2'],['projectSupport3','support3'],['projectSupport4','support4'],['projectMentor1','mentor1'],['projectMentor2','mentor2']
  ];
  selectMap.forEach(([id]) => {
    const select = document.getElementById(id);
    if (!select) return;
    const current = select.value;
    select.innerHTML = memberOptions(current, pond);
  });
}

function saveProjectFromModal(projectId, fixedPond) {
  const errorEl = document.getElementById('projectFormError');
  errorEl.hidden = true;
  const brand = document.getElementById('projectBrand').value.trim();
  const pond = fixedPond || document.getElementById('projectPond').value;
  const startDate = document.getElementById('projectStartDate').value;
  const endDate = document.getElementById('projectEndDate').value;

  if (!brand) return showModalError(errorEl, 'Brand / Project name is required.');
  if (startDate && endDate && endDate < startDate) return showModalError(errorEl, 'End date cannot be earlier than the start date.');

  const assignments = {
    leadSpoc: document.getElementById('projectLeadSpoc').value,
    primary1: document.getElementById('projectPrimary1').value,
    primary2: document.getElementById('projectPrimary2').value,
    support1: document.getElementById('projectSupport1').value,
    support2: document.getElementById('projectSupport2').value,
    support3: document.getElementById('projectSupport3').value,
    support4: document.getElementById('projectSupport4').value,
    mentor1: document.getElementById('projectMentor1').value,
    mentor2: document.getElementById('projectMentor2').value
  };
  const allocationHours = Object.fromEntries(ROLE_KEYS.map((key) => {
    const input = document.getElementById(`project${roleKeySuffix(key)}Hours`);
    const raw = Number(input?.value ?? 0);
    return [key, Math.max(0, Number.isFinite(raw) ? raw : 0)];
  }));
  const allocations = Object.fromEntries(ROLE_KEYS.map((key) => {
    const memberId = assignments[key];
    const capacity = Math.max(1, Number(memberById(memberId)?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
    const hours = memberId ? Number(allocationHours[key] || 0) : 0;
    return [key, roundNumber((hours / capacity) * 100, 2)];
  }));
  const now = new Date().toISOString();
  const existingIndex = projectId ? state.projects.findIndex((item) => item.id === projectId) : -1;
  const existing = existingIndex >= 0 ? state.projects[existingIndex] : null;
  const project = {
    id: existing?.id || uid('project'),
    financialYear: existing?.financialYear || document.getElementById('projectFinancialYear').value || state.meta.currentFY,
    pond,
    type: document.getElementById('projectType').value,
    financialClass: document.getElementById('projectFinancialClass').value,
    brand,
    agencies: document.getElementById('projectAgency').value.trim(),
    engagement: document.getElementById('projectEngagement').value.trim(),
    startDate,
    endDate,
    status: document.getElementById('projectStatus').value,
    priority: document.getElementById('projectPriority').value,
    ...assignments,
    allocations,
    allocationHours,
    notes: document.getElementById('projectNotes').value.trim(),
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };

  if (existingIndex >= 0) state.projects.splice(existingIndex, 1, project);
  else state.projects.push(project);

  scheduleSave();
  modalCommitted = true;
  els.modal.close();
  renderCurrentView();

  const typeCount = state.projects.filter((item) => item.financialYear === project.financialYear && item.pond === project.pond && item.type === project.type).length;
  const limit = Number(state.settings.projectLimits[project.type] || 0);
  if (limit && typeCount > limit) showToast(`${project.pond} now exceeds the ${project.type} project limit of ${limit}.`, 'warning');
}

function openStartFinancialYearModal() {
  const currentFY = state.meta.currentFY;
  const suggestedFY = nextFinancialYear(currentFY);
  const currentProjects = state.projects.filter((project) => project.financialYear === currentFY && project.status !== 'Completed');
  openModal({
    eyebrow: 'Financial year rollover',
    title: `Start FY ${suggestedFY}`,
    description: `Create the next allocation year without changing FY ${currentFY}. Carried projects become new allocation records.`,
    body: `
      <div class="form-grid">
        <div class="field">
          <label for="newFinancialYear">New financial year</label>
          <input id="newFinancialYear" type="text" value="${escapeAttr(suggestedFY)}" placeholder="2027-28">
        </div>
        <div class="field">
          <label for="fyCarryMode">Carry forward</label>
          <select id="fyCarryMode">
            <option value="ongoing">All ongoing projects</option>
            <option value="retainers">Active retainers only</option>
            <option value="selected">Select projects manually</option>
            <option value="empty">Start empty</option>
          </select>
        </div>
        <div class="field span-2">
          <div class="notice">FY ${escapeHtml(currentFY)} remains archived and read-only after rollover. Team members and allocation settings continue into the new FY.</div>
        </div>
      </div>
      <div id="fyCarryProjectList" class="fy-carry-list" style="margin-top:16px">
        ${currentProjects.length ? currentProjects.map((project) => `<label class="fy-carry-item"><input type="checkbox" value="${escapeAttr(project.id)}" checked><span><strong>${escapeHtml(project.brand)}</strong><small>${escapeHtml(project.type)} · ${escapeHtml(project.pond)} · ${escapeHtml(project.status)}</small></span></label>`).join('') : '<div class="notice">There are no ongoing projects in the current FY.</div>'}
      </div>
      <p class="form-error" id="fyRolloverError" hidden></p>`,
    footer: `
      <button class="button button-secondary" type="button" data-modal-action="cancel">Cancel</button>
      <button class="button button-primary" type="button" id="confirmFYRollover">Create FY ${escapeHtml(suggestedFY)}</button>`
  });

  const modeSelect = document.getElementById('fyCarryMode');
  const checkboxes = () => [...document.querySelectorAll('#fyCarryProjectList input[type="checkbox"]')];
  const syncMode = () => {
    const mode = modeSelect.value;
    document.getElementById('fyCarryProjectList').hidden = mode === 'empty';
    checkboxes().forEach((checkbox) => {
      const project = projectById(checkbox.value);
      if (mode === 'ongoing') checkbox.checked = Boolean(project && project.status !== 'Completed');
      if (mode === 'retainers') checkbox.checked = Boolean(project && project.type === 'Retainer' && project.status !== 'Completed');
      if (mode === 'empty') checkbox.checked = false;
    });
  };
  modeSelect.addEventListener('change', syncMode);
  syncMode();
  document.getElementById('confirmFYRollover').addEventListener('click', createFinancialYearFromModal);
}

function createFinancialYearFromModal() {
  const errorEl = document.getElementById('fyRolloverError');
  const newFY = document.getElementById('newFinancialYear').value.trim();
  if (!/^\d{4}-\d{2}$/.test(newFY)) return showModalError(errorEl, 'Use the format 2027-28.');
  if (getFinancialYears().includes(newFY)) return showModalError(errorEl, `FY ${newFY} already exists.`);

  const mode = document.getElementById('fyCarryMode').value;
  const selectedIds = mode === 'empty' ? [] : [...document.querySelectorAll('#fyCarryProjectList input[type="checkbox"]:checked')].map((input) => input.value);
  const sourceFY = state.meta.currentFY;
  const startDate = financialYearStartDate(newFY);
  const now = new Date().toISOString();
  const carried = selectedIds.map((id) => projectById(id)).filter(Boolean).map((source) => {
    const copy = deepClone(source);
    copy.id = uid('project');
    copy.financialYear = newFY;
    copy.previousProjectId = source.id;
    copy.startDate = (!source.startDate || source.startDate < startDate) ? startDate : source.startDate;
    if (copy.endDate && copy.endDate < startDate) copy.endDate = '';
    copy.createdAt = now;
    copy.updatedAt = now;
    const carryNote = `Carried forward from FY ${sourceFY}.`;
    copy.notes = [copy.notes, carryNote].filter(Boolean).join('\n');
    return copy;
  });

  state.projects.push(...carried);
  state.meta.currentFY = newFY;
  state.meta.period = newFY;
  state.meta.financialYears = [...new Set([...getFinancialYears(), newFY])].sort(compareFY);
  ui.financialYear = newFY;
  scheduleSave();
  modalCommitted = true;
  els.modal.close();
  renderCurrentView();
  showToast(`FY ${newFY} created with ${carried.length} carried project${carried.length === 1 ? '' : 's'}.`);
}

function openMemberProfile(memberId) {
  const member = memberById(memberId);
  if (!member) return;
  const stats = computeMemberStats(memberId);
  const liveAllocations = getMemberLiveAllocations(memberId);
  const projectCount = new Set(liveAllocations.map((item) => item.project.id)).size;

  openModal({
    eyebrow: `${member.group} · ${member.type}`,
    title: member.name,
    description: `${member.employmentStatus || (member.active ? 'Active' : 'Exited')}${member.lastWorkingDate ? ` · Last working date ${formatDate(member.lastWorkingDate)}` : ''}. FY ${ui.financialYear === 'ALL' ? state.meta.currentFY : ui.financialYear} live weekly allocation. On Hold, Paused and Completed projects are excluded from capacity.`,
    body: `
      <section class="profile-capacity-hero">
        <div><span>Weekly capacity</span><strong>${formatHours(stats.weeklyCapacity)}</strong></div>
        <div><span>Allocated</span><strong>${formatHours(stats.allocatedHours)}</strong></div>
        <div><span>Available</span><strong>${formatHours(stats.availableHours)}</strong></div>
        <div><span>Utilisation</span><strong>${formatPercent(stats.utilization)}</strong></div>
      </section>
      <div class="profile-load-line">
        <div class="load-meter"><span class="${slug(stats.loadStatus)}" style="width:${Math.min(100, stats.utilization * 100)}%"></span></div>
        <span class="status-pill ${slug(stats.loadStatus)}">${stats.loadStatus}</span>
      </div>
      <section class="role-hour-grid profile-role-grid">
        <div><strong>${formatHours(stats.roleHours.leadSpoc)}</strong><span>Lead SPOC</span></div>
        <div><strong>${formatHours(stats.roleHours.primary)}</strong><span>Primary</span></div>
        <div><strong>${formatHours(stats.roleHours.support)}</strong><span>Support</span></div>
        <div><strong>${formatHours(stats.roleHours.mentor)}</strong><span>Mentor</span></div>
      </section>
      <div class="section-header profile-section-header">
        <div>
          <div class="section-eyebrow">Live allocation</div>
          <h3>${projectCount} project${projectCount === 1 ? '' : 's'} · ${liveAllocations.length} role assignment${liveAllocations.length === 1 ? '' : 's'}</h3>
        </div>
      </div>
      ${liveAllocations.length ? `
        <div class="table-wrap">
          <table class="data-table profile-allocation-table">
            <thead><tr><th>Project</th><th>Role</th><th>Allocation</th><th>Hours / week</th><th>Status</th></tr></thead>
            <tbody>
              ${liveAllocations.map((item) => `
                <tr>
                  <td><div class="cell-title">${escapeHtml(item.project.brand)}</div><div class="cell-subtitle">${escapeHtml(item.project.pond)} · ${escapeHtml(item.project.type)}</div></td>
                  <td>${escapeHtml(roleLabel(item.role))}</td>
                  <td class="num">${formatPercent(item.percent / 100)}</td>
                  <td class="num"><strong>${formatHours(item.hours)}</strong></td>
                  <td><span class="status-pill ${slug(item.project.status)}">${escapeHtml(item.project.status)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : renderMiniEmpty('No live allocation', 'This person has no capacity-consuming projects in the selected financial year.')}
    `,
    footer: `<button class="button button-secondary" type="button" data-modal-action="cancel">Close</button>`
  });
}

function getMemberLiveAllocations(memberId) {
  const member = memberById(memberId);
  const capacity = Math.max(1, Number(member?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
  const rows = [];
  getProjectsForSelectedFY().filter(isLiveCapacityProject).forEach((project) => {
    ROLE_KEYS.forEach((role) => {
      if (project[role] !== memberId) return;
      const hours = projectAllocationHours(project, role);
      const percent = capacity ? roundNumber((hours / capacity) * 100, 2) : 0;
      rows.push({ project, role, percent, hours });
    });
  });
  return rows.sort((a, b) => b.hours - a.hours || a.project.brand.localeCompare(b.project.brand));
}

function localDate() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
}

async function openMemberModal({ member = null, group = null } = {}) {
  let currentManagerId = '';
  if (member && storageMode === 'server') {
    const result = await supabaseClient.from('hr_reporting')
      .select('manager_member_id').eq('member_id',member.id).maybeSingle();
    if (result.error) {
      showToast('Could not load this employee’s reporting manager. Please try again.','error');
      return;
    }
    currentManagerId = result.data?.manager_member_id || '';
  }
  const managerOptions = state.members
    .filter(person=>person.id !== member?.id && person.active && person.employmentStatus !== 'Exited')
    .sort((a,b)=>a.name.localeCompare(b.name))
    .map(person=>`<option value="${escapeAttr(person.id)}" ${currentManagerId===person.id?'selected':''}>${escapeHtml(person.name)} · ${escapeHtml(person.group)}</option>`).join('');
  const isEdit = Boolean(member);
  const draft = member ? deepClone(member) : {
    id: '',
    name: '',
    group: group || 'POND 1',
    type: 'Employee',
    active: true,
    weeklyCapacity: DEFAULT_WEEKLY_CAPACITY,
    employmentStatus: 'Active',
    lastWorkingDate: '',
    joiningDate: '',
    designation: '',
    email: '',
    accessLevel: 'employee'
  };
  const lifecycle = draft.employmentStatus || (draft.active ? 'Active' : 'Exited');

  openModal({
    eyebrow: isEdit ? 'Update employee lifecycle' : 'New team member',
    title: isEdit ? `Edit ${member.name}` : 'Add team member',
    description: 'Maintain official employee details, dates, reporting structure and access. Existing projects, time logs and historical costing are preserved.',
    body: `
      <div class="form-grid">
        <div class="field span-2">
          <label for="memberName">Name *</label>
          <input id="memberName" type="text" required maxlength="100" value="${escapeAttr(draft.name)}" placeholder="Full name">
        </div>
        <div class="field span-2">
          <label for="memberEmail">Google account email</label>
          <input id="memberEmail" type="email" maxlength="160" value="${escapeAttr(draft.email || '')}" placeholder="name@jumpinggoose.com or intern@gmail.com">
          <div class="field-help">Enter the team member’s Google account email to grant access. They can then open the Project Log and select “Continue with Google” to sign in. Leave blank if they should not have app access.</div>
        </div>
        <div class="field">
          <label for="memberDesignation">Designation / job title</label>
          <input id="memberDesignation" type="text" maxlength="100" value="${escapeAttr(draft.designation || '')}" placeholder="e.g. Visual Designer, Design Manager">
          <div class="field-help">Job title is separate from app permissions. If empty on an existing account, the current title is preserved until you enter one.</div>
        </div>
        <div class="field">
          <label for="memberJoiningDate">Date of joining${isEdit?'':' *'}</label>
          <input id="memberJoiningDate" type="date" ${isEdit?'':'required'} value="${escapeAttr(draft.joiningDate || '')}">
          <div class="field-help">Recorded as the official joining date, not the date the login was created.</div>
        </div>
        <div class="field">
          <label for="memberAccessLevel">App access</label>
          <select id="memberAccessLevel">
            <option value="employee" ${(draft.accessLevel || 'employee') === 'employee' ? 'selected' : ''}>Employee · Work Log</option>
            <option value="project_manager" ${draft.accessLevel === 'project_manager' ? 'selected' : ''}>Project Manager</option>
            <option value="management" ${draft.accessLevel === 'management' ? 'selected' : ''}>Management · Full Access</option>
          </select>
        </div>
        <div class="field">
          <label for="memberGroup">Group</label>
          <select id="memberGroup">${GROUPS.map((item) => `<option value="${item}" ${draft.group === item ? 'selected' : ''}>${item}</option>`).join('')}</select>
        </div>
        <div class="field span-2">
          <label for="memberReportingManager">Reporting manager${isEdit?'':' *'}</label>
          <select id="memberReportingManager" ${isEdit?'':'required'}>
            <option value="">${isEdit?'No reporting manager':'Select reporting manager'}</option>
            ${managerOptions}
          </select>
          <div class="field-help">Saved directly to the reporting hierarchy and used for weekly manager Work Log emails. ${isEdit?'Leave blank for a top-level employee.':'Select a manager before adding this employee.'}</div>
        </div>
        <div class="field">
          <label for="memberType">Member type</label>
          <select id="memberType">${MEMBER_TYPES.map((item) => `<option value="${item}" ${draft.type === item ? 'selected' : ''}>${item}</option>`).join('')}</select>
        </div>
        <div class="field" id="memberTypeEffectiveField" ${isEdit?'':'hidden'}>
          <label for="memberTypeEffectiveFrom">Type change effective from</label>
          <input id="memberTypeEffectiveFrom" type="date" value="${localDate()}">
          <div class="field-help">Used only when changing member type. Older work logs keep the previous type; do not mark the person Exited if they will continue freelancing.</div>
        </div>
        ${isEdit && userIsAdmin() ? `
          <div class="field span-2">
            <label style="display:flex;align-items:center;gap:10px"><input id="memberCorrectTypeHistory" type="checkbox" style="width:auto"> Correct previous member-type history</label>
            <div class="field-help">For a type change saved with the wrong date or direction. Replaces only the member-type history, not salaries, work logs or assignments.</div>
          </div>
          <div class="field" id="memberPreviousTypeField" hidden>
            <label for="memberPreviousType">Previous type</label>
            <select id="memberPreviousType">${MEMBER_TYPES.map(item=>`<option value="${item}" ${item==='Employee'?'selected':''}>${item}</option>`).join('')}</select>
          </div>
        ` : ''}
        <div class="field">
          <label for="memberWeeklyCapacity">Weekly capacity (hours)</label>
          <input id="memberWeeklyCapacity" type="number" min="1" max="168" step="0.5" value="${escapeAttr(String(draft.weeklyCapacity ?? DEFAULT_WEEKLY_CAPACITY))}">
          <div class="field-help">Default employee capacity is 45 hrs/week. Adjust for freelancers, interns or part-time availability.</div>
        </div>
        <div class="field">
          <label for="memberEmploymentStatus">Employment status</label>
          <select id="memberEmploymentStatus">
            ${['Active','Notice Period','Exited'].map((status) => `<option value="${status}" ${lifecycle === status ? 'selected' : ''}>${status}</option>`).join('')}
          </select>
          <div class="field-help">Notice Period keeps normal access until exit. Exited removes the person from future allocation and disables app access.</div>
        </div>
        <div class="field span-2" id="memberLastWorkingDateField">
          <label for="memberLastWorkingDate">Last working date</label>
          <input id="memberLastWorkingDate" type="date" value="${escapeAttr(draft.lastWorkingDate || '')}">
          <div class="field-help">Required for Notice Period and Exited. Historical time, project contribution and profitability remain unchanged.</div>
        </div>
        <div class="notice span-2" id="memberLifecycleNotice">
          Active employees are available for project allocation and Work Log access.
        </div>
        <div class="field span-2"><p class="form-error" id="memberFormError" hidden></p></div>
      </div>`,
    footer: `
      <button class="button button-secondary" type="button" data-modal-action="cancel">Cancel</button>
      ${isEdit && member?.email && userCanEdit() ? '<button class="button button-secondary" type="button" id="sendWelcomeEmailButton">Send welcome email</button>' : ''}
      <button class="button button-primary" type="button" id="saveMemberButton">${isEdit ? 'Save changes' : 'Add member'}</button>`
  });

  const statusSelect = document.getElementById('memberEmploymentStatus');
  const updateLifecycleNotice = () => {
    const status = statusSelect.value;
    const notice = document.getElementById('memberLifecycleNotice');
    if (status === 'Notice Period') notice.textContent = 'Notice Period: access continues through the last working date. The system automatically marks the employee Exited shortly after midnight IST on the following day.';
    else if (status === 'Exited') notice.textContent = 'Exited: future allocation and app access are disabled. Existing assignments, work logs, salary history and project-cost history are preserved.';
    else notice.textContent = 'Active employees are available for project allocation and Work Log access.';
  };
  statusSelect.addEventListener('change', updateLifecycleNotice);
  updateLifecycleNotice();
  const typeSelect=document.getElementById('memberType');
  const typeDateField=document.getElementById('memberTypeEffectiveField');
  const correction=document.getElementById('memberCorrectTypeHistory');
  const oldTypeField=document.getElementById('memberPreviousTypeField');
  if(typeDateField && isEdit){
    const updateTypeDate=()=>{
      const needsDate=typeSelect.value!==member.type || Boolean(correction?.checked);
      typeDateField.hidden=!needsDate;
      if(oldTypeField)oldTypeField.hidden=!correction?.checked;
    };
    typeSelect.addEventListener('change',updateTypeDate);
    correction?.addEventListener('change',updateTypeDate);
    updateTypeDate();
  }

  document.getElementById('saveMemberButton').addEventListener('click', () => saveMemberFromModal(member?.id || null));
  const welcomeButton = document.getElementById('sendWelcomeEmailButton');
  if (welcomeButton) welcomeButton.addEventListener('click', async () => {
    welcomeButton.disabled = true;
    welcomeButton.textContent = 'Sending…';
    try {
      const { data, error } = await supabaseClient.functions.invoke('jg-welcome-email', {
        body: { member_id: member.id }
      });
      if (error || data?.error) {
        const context = data?.detail || data?.error || error?.message || 'Unknown error';
        showToast('Welcome email could not be sent: ' + context, 'error');
      } else if (data?.status === 'sent') {
        welcomeButton.textContent = 'Welcome email sent';
        showToast('Welcome email accepted by Resend for the new member and reporting manager.');
      } else {
        welcomeButton.textContent = 'Already attempted';
        showToast('Welcome email already attempted for this member. Check email log.', 'warning');
      }
    } catch (error) {
      console.error('Welcome email request failed', error);
      showToast('Welcome email request failed. Check browser console.', 'error');
    } finally {
      welcomeButton.disabled = false;
      if (welcomeButton.textContent === 'Sending…') welcomeButton.textContent = 'Send welcome email';
    }
  });
}

async function saveMemberFromModal(memberId) {
  const errorEl = document.getElementById('memberFormError');
  const saveButton = document.getElementById('saveMemberButton');
  const name = document.getElementById('memberName').value.trim();
  if (!name) return showModalError(errorEl, 'Name is required.');

  const duplicate = state.members.find((item) => item.name.toLowerCase() === name.toLowerCase() && item.id !== memberId);
  if (duplicate) return showModalError(errorEl, 'A team member with this name already exists.');

  const email = document.getElementById('memberEmail').value.trim().toLowerCase();
  const accessLevel = document.getElementById('memberAccessLevel').value;
  const memberType = document.getElementById('memberType').value;
  const reportingManagerId = document.getElementById('memberReportingManager').value;
  if(!memberId && !reportingManagerId)
    return showModalError(errorEl,'Please select the employee’s reporting manager.');
  if(reportingManagerId && !state.members.some(person=>person.id===reportingManagerId && person.active && person.id!==memberId))
    return showModalError(errorEl,'Please choose a valid, active reporting manager.');
  const designation = document.getElementById('memberDesignation').value.trim();
  const joiningDate = document.getElementById('memberJoiningDate').value;
  if (joiningDate && (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate) || joiningDate > localDate())) {
    return showModalError(errorEl, 'Enter a valid joining date that is not in the future.');
  }
  if (!memberId && !joiningDate) return showModalError(errorEl, 'Date of joining is required for a new employee.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return showModalError(errorEl, 'Enter a valid Google account email address.');
  }
  if (email && !email.endsWith('@jumpinggoose.com')) {
    if (memberType !== 'Intern') return showModalError(errorEl, 'External email addresses are supported for interns only.');
    if (accessLevel !== 'employee') return showModalError(errorEl, 'Interns using external email addresses must have Employee · Work Log access.');
  }

  const employmentStatus = document.getElementById('memberEmploymentStatus').value;
  const lastWorkingDate = document.getElementById('memberLastWorkingDate').value || '';
  if (employmentStatus !== 'Active' && !lastWorkingDate) {
    return showModalError(errorEl, 'Last working date is required for Notice Period or Exited employees.');
  }

  const existingIndex = memberId ? state.members.findIndex((item) => item.id === memberId) : -1;
  const previous = existingIndex >= 0 ? state.members[existingIndex] : null;
  const typeChanged=Boolean(previous && previous.type !== memberType);
  const correctingHistory=Boolean(previous && userIsAdmin() && document.getElementById('memberCorrectTypeHistory')?.checked);
  const typeEffectiveFrom=document.getElementById('memberTypeEffectiveFrom')?.value || '';
  let typeHistory=Array.isArray(previous?.typeHistory) ? previous.typeHistory.map(p=>({...p})) : [];
  if(correctingHistory){
    const oldType=document.getElementById('memberPreviousType')?.value;
    if(!MEMBER_TYPES.includes(oldType) || oldType===memberType)
      return showModalError(errorEl,'Choose different previous and current member types.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(typeEffectiveFrom) || typeEffectiveFrom>localDate() || typeEffectiveFrom<'2000-01-01')
      return showModalError(errorEl,'Enter a valid correction date (no later than today).');
    if(!window.confirm('Replace the historical member-type timeline for '+name+'? Existing work logs, salary history and projects will not be edited.'))
      return;
    typeHistory=[{type:oldType,effectiveFrom:'1900-01-01'},{type:memberType,effectiveFrom:typeEffectiveFrom}];
  } else if(typeChanged){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(typeEffectiveFrom) || typeEffectiveFrom>localDate())
      return showModalError(errorEl,'Select a valid type-change date, no later than today.');
    if(!typeHistory.length)typeHistory=[{type:previous.type,effectiveFrom:'1900-01-01'}];
    const latest=typeHistory.slice().sort((a,b)=>b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
    if(typeEffectiveFrom<=latest.effectiveFrom)
      return showModalError(errorEl,'The new type must start after the previous type period. Existing history cannot be overwritten.');
    typeHistory.push({type:memberType,effectiveFrom:typeEffectiveFrom});
  }
  const member = {
    id: existingIndex >= 0 ? previous.id : uniqueMemberId(name),
    name,
    designation,
    joiningDate,
    group: document.getElementById('memberGroup').value,
    type: memberType,
    typeHistory,
    weeklyCapacity: Math.max(1, Number(document.getElementById('memberWeeklyCapacity').value) || DEFAULT_WEEKLY_CAPACITY),
    email,
    accessLevel,
    employmentStatus,
    lastWorkingDate: employmentStatus === 'Active' ? '' : lastWorkingDate,
    active: employmentStatus !== 'Exited'
  };

  saveButton.disabled = true;
  saveButton.textContent = 'Saving…';

  try {
    if (existingIndex >= 0) state.members.splice(existingIndex, 1, member);
    else state.members.push(member);

    if (storageMode === 'server') {
      await syncEmployeeAccess(member);
      await syncEmployeeReporting(member, reportingManagerId);
    }

    // Queue welcome only for a newly created active member with an email.
    // The send happens after the shared project state is saved successfully.
    if (existingIndex < 0 && member.active && member.email) welcomePendingMemberId = member.id;
    scheduleSave();
    modalCommitted = true;
    els.modal.close();
    renderCurrentView();

    if (employmentStatus === 'Exited') {
      showToast(`${member.name} marked Exited. App access and future allocation are disabled; historical records are preserved.`);
    } else if (employmentStatus === 'Notice Period') {
      showToast(`${member.name} is on Notice Period until ${formatDate(lastWorkingDate)}.`);
    } else {
      showToast(`${member.name} is Active.`);
    }
  } catch (error) {
    console.error(error);
    if (previous && existingIndex >= 0) state.members.splice(existingIndex, 1, previous);
    else if (existingIndex < 0) state.members = state.members.filter((item) => item.id !== member.id);
    showModalError(errorEl, error?.message || 'Could not update employee lifecycle.');
    saveButton.disabled = false;
    saveButton.textContent = existingIndex >= 0 ? 'Save changes' : 'Add member';
  }
}

async function syncEmployeeReporting(member,managerId) {
  // Preserve the existing top-level reporting records unless explicitly changed.
  const {data:existing,error:readError}=await supabaseClient.from('hr_reporting')
    .select('member_id,manager_member_id').eq('member_id',member.id).maybeSingle();
  if(readError)throw readError;
  if(!existing && !managerId)return;
  const {error}=await supabaseClient.from('hr_reporting').upsert({
    member_id:member.id,
    manager_member_id:managerId||null,
    team:member.group,
    effective_from:member.joiningDate||localDate(),
    updated_at:new Date().toISOString()
  },{onConflict:'member_id'});
  if(error)throw error;
}

async function syncEmployeeAccess(member) {
  const activeAccess = member.employmentStatus !== 'Exited';

  const { data: existingRows, error: lookupError } = await supabaseClient
    .from('user_access')
    .select('email,member_id,access_level,title,head_group,joining_date')
    .eq('member_id', member.id)
    .limit(1);
  if (lookupError) throw lookupError;

  const existing = existingRows?.[0] || null;

  if (member.email) {
    const payload = {
      email: member.email,
      member_id: member.id,
      display_name: member.name,
      access_level: member.accessLevel || existing?.access_level || 'employee',
      title: member.designation || existing?.title || member.type || 'Employee',
      joining_date: member.joiningDate || existing?.joining_date || null,
      head_group: member.accessLevel === 'management' ? (existing?.head_group || null) : null,
      active: activeAccess,
      employment_status: member.employmentStatus,
      last_working_date: member.lastWorkingDate || null,
      updated_at: new Date().toISOString()
    };

    let accessResult;
    if (existing) {
      accessResult = await supabaseClient
        .from('user_access')
        .update(payload)
        .eq('member_id', member.id)
        .select('email,member_id');
    } else {
      accessResult = await supabaseClient
        .from('user_access')
        .insert({ ...payload, created_at: new Date().toISOString() })
        .select('email,member_id');
    }
    if (accessResult.error) throw accessResult.error;
  } else if (existing) {
    const { error: disableError } = await supabaseClient
      .from('user_access')
      .update({
        display_name: member.name,
        title: member.designation || existing?.title || member.type || 'Employee',
        joining_date: member.joiningDate || existing?.joining_date || null,
        active: false,
        employment_status: member.employmentStatus === 'Exited' ? 'Exited' : 'Active',
        last_working_date: member.lastWorkingDate || null,
        updated_at: new Date().toISOString()
      })
      .eq('member_id', member.id);
    if (disableError) throw disableError;
  }

  if (member.employmentStatus === 'Exited' && member.lastWorkingDate) {
    const { error: compError } = await supabaseClient
      .from('compensation_history')
      .update({
        effective_to: member.lastWorkingDate,
        updated_at: new Date().toISOString()
      })
      .eq('employee_id', member.id)
      .is('effective_to', null)
      .lte('effective_from', member.lastWorkingDate);
    if (compError) throw compError;
  }
}

function deleteProject(id) {
  const project = projectById(id);
  if (!project) return;
  if (!window.confirm(`Delete “${project.brand}”? This cannot be undone.`)) return;
  state.projects = state.projects.filter((item) => item.id !== id);
  scheduleSave();
  renderCurrentView();
}

function deleteMember(id) {
  const member = memberById(id);
  if (!member) return;
  const assigned = assignedProjectCount(id);
  if (assigned > 0) {
    showToast(`${member.name} is assigned to ${assigned} project${assigned === 1 ? '' : 's'}. Mark them Exited instead of deleting so historical records remain intact.`, 'warning');
    return;
  }
  if (!window.confirm(`Delete ${member.name} from Team Setup?`)) return;
  state.members = state.members.filter((item) => item.id !== id);
  scheduleSave();
  renderCurrentView();
}

function canDownloadManagementExcel() {
  return userIsAdmin() && ['piyush@jumpinggoose.com','tuhin@jumpinggoose.com',
    'theo@jumpinggoose.com'].includes(String(sessionUser?.email || '').toLowerCase());
}

function openDataModal() {
  const canEdit = userIsAdmin() && storageMode === 'server';
  const conflictAvailable = Boolean(localStorage.getItem(CONFLICT_STORAGE_KEY));
  const storageText = storageMode === 'server'
    ? 'This copy is connected to shared cloud storage. A browser backup is also maintained.'
    : 'Shared cloud storage is unavailable. The current browser copy is read-only until the connection returns.';

  openModal({
    eyebrow: 'Backup, transfer & print',
    title: 'Data management',
    description: storageText,
    body: `
      <div class="data-actions-grid">
        <button class="data-action" type="button" data-data-action="export-json"><strong>Export complete backup</strong><span>Downloads all projects, people and settings as a restorable JSON file.</span></button>
        ${canEdit ? `<button class="data-action" type="button" data-data-action="import-json"><strong>Import backup</strong><span>Restores a previously exported JSON file and replaces the current data.</span></button>` : ''}
        ${conflictAvailable ? `<button class="data-action" type="button" data-data-action="export-conflict"><strong>Export unsaved conflict copy</strong><span>Downloads the version preserved when another person saved first.</span></button>` : ''}
        ${canDownloadManagementExcel() ? `<button class="data-action" type="button" data-data-action="export-management"><strong>Download Complete FY Excel (.xlsx) · 23 sheets</strong><span>Full FY export including Work Logs and tasks, project hours, profitability, financials, attendance, leave, directory and onboarding/exits. Confidential management only.</span></button>` : ''}
        <button class="data-action" type="button" data-data-action="export-fy-project-only"><strong>Download Project-Only FY Excel (.xlsx) · 10 sheets</strong><span>Projects, Pond allocations, status summaries and team capacity only. Does not include Work Logs, HR or financials.</span></button>
        <button class="data-action" type="button" data-data-action="export-projects"><strong>Export projects CSV</strong><span>Downloads the selected FY project register for both Ponds.</span></button>
        <button class="data-action" type="button" data-data-action="export-team"><strong>Export team CSV</strong><span>Downloads calculated team allocation for the selected FY.</span></button>
        <button class="data-action" type="button" data-data-action="print"><strong>Print current view</strong><span>Uses the browser print dialog for a PDF or paper copy.</span></button>
        ${canEdit ? `<button class="data-action" type="button" data-data-action="reset"><strong>Reset all data</strong><span>Returns the app to the original 15-member setup with no projects.</span></button>` : ''}
      </div>
      <div class="field" style="margin-top:16px">
        <label for="fyExportSelect">FY for review export</label>
        <select id="fyExportSelect">${getFinancialYears().map((fy) => `<option value="${escapeAttr(fy)}" ${(ui.financialYear === fy || (ui.financialYear === 'ALL' && state.meta.currentFY === fy)) ? 'selected' : ''}>FY ${escapeHtml(fy)}</option>`).join('')}</select>
      </div>
      <input id="importFileInput" type="file" accept="application/json,.json" hidden>
      <div class="notice" style="margin-top:16px">Last updated: ${escapeHtml(formatTimestamp(state.meta.lastUpdated))}${state.meta.lastUpdatedBy?.name ? ` by ${escapeHtml(state.meta.lastUpdatedBy.name)}` : ''}. Current revision: ${Number(state.revision || 0)}.</div>`,
    footer: `<button class="button button-secondary" type="button" data-modal-action="cancel">Close</button>`
  });

  els.modalBody.querySelectorAll('[data-data-action]').forEach((button) => {
    button.addEventListener('click', () => handleDataAction(button.dataset.dataAction));
  });
  document.getElementById('importFileInput').addEventListener('change', importBackupFile);
}

function handleDataAction(action) {
  if (action === 'export-json') {
    downloadFile(`JG_Project_Allocation_Backup_${dateStamp()}.json`, JSON.stringify(state, null, 2), 'application/json');
    showToast('Complete backup exported.');
  }
  if (action === 'import-json' && userCanEdit()) document.getElementById('importFileInput').click();
  if (action === 'export-conflict') {
    const raw = localStorage.getItem(CONFLICT_STORAGE_KEY);
    if (raw) {
      downloadFile(`JG_Unsaved_Conflict_Backup_${dateStamp()}.json`, raw, 'application/json');
      showToast('Unsaved conflict copy exported.');
    }
  }
  // Older open dialogs or cached links calling the previous FY action now get the
  // complete workbook when their management permissions allow it.
  if (action === 'export-fy-review') exportFYReviewWorkbook(document.getElementById('fyExportSelect')?.value || state.meta.currentFY,canDownloadManagementExcel());
  if (action === 'export-fy-project-only') exportFYReviewWorkbook(document.getElementById('fyExportSelect')?.value || state.meta.currentFY,false);
  if (action === 'export-management') { if (!canDownloadManagementExcel()) return showToast('Management access required for this report.', 'error'); exportFYReviewWorkbook(document.getElementById('fyExportSelect')?.value || state.meta.currentFY,true); }
  if (action === 'export-projects') exportProjectsCsv();
  if (action === 'export-team') exportTeamCsv();
  if (action === 'print') {
    els.modal.close();
    window.setTimeout(() => window.print(), 150);
  }
  if (action === 'reset' && userCanEdit()) resetAllData();
}

async function importBackupFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed || !Array.isArray(parsed.members) || !Array.isArray(parsed.projects)) throw new Error('Invalid backup format');
    if (!window.confirm('Importing this backup will replace the current projects, team setup and settings. Continue?')) return;
    const currentRevision = Number(state.revision || 0);
    state = normalizeState(parsed);
    state.revision = currentRevision;
    scheduleSave();
    modalCommitted = true;
    els.modal.close();
    renderCurrentView();
    showToast('Backup imported successfully.');
  } catch (error) {
    showToast('This file is not a valid JG allocation backup.', 'error');
  } finally {
    event.target.value = '';
  }
}

function resetAllData() {
  if (!window.confirm('Reset all projects and restore the original 15-member team setup? Export a backup first if needed.')) return;
  const currentRevision = Number(state.revision || 0);
  state = deepClone(DEFAULT_DATA);
  state.revision = currentRevision;
  state.meta.lastUpdated = new Date().toISOString();
  scheduleSave();
  modalCommitted = true;
  els.modal.close();
  renderCurrentView();
  showToast('The app has been reset.');
}

function exportProjectsCsv() {
  const headers = ['Financial Year','Pond','Project Type','Brand','Agency/Team','Engagement','Start Date','End Date','Status','Priority','Lead SPOC','Primary 1','Primary 2','Support 1','Support 2','Support 3','Support 4','Mentor 1','Mentor 2','Notes'];
  const rows = getProjectsForSelectedFY().map((project) => [
    project.financialYear, project.pond, project.type, project.brand, project.agencies, project.engagement, project.startDate, project.endDate, project.status, project.priority,
    memberName(project.leadSpoc), memberName(project.primary1), memberName(project.primary2), memberName(project.support1), memberName(project.support2),
    memberName(project.support3), memberName(project.support4), memberName(project.mentor1), memberName(project.mentor2), project.notes
  ]);
  const fyLabel = ui.financialYear === 'ALL' ? 'All_Years' : `FY_${ui.financialYear}`;
  downloadCsv(`JG_Consolidated_Projects_${fyLabel}_${dateStamp()}.csv`, headers, rows);
  showToast('Projects CSV exported.');
}

function exportTeamCsv() {
  const headers = ['Team Member','Group','Type','Weekly Capacity (hrs)','Live Projects','Allocated (hrs/wk)','Available (hrs/wk)','Utilisation','Lead SPOC (hrs)','Primary (hrs)','Support (hrs)','Mentor (hrs)','Capacity Status'];
  const rows = state.members.map((member) => {
    const stats = computeMemberStats(member.id);
    return [member.name,member.group,member.type,stats.weeklyCapacity,stats.activeLoad,stats.allocatedHours,stats.availableHours,formatPercent(stats.utilization),stats.roleHours.leadSpoc,stats.roleHours.primary,stats.roleHours.support,stats.roleHours.mentor,stats.loadStatus];
  });
  const fyLabel = ui.financialYear === 'ALL' ? 'All_Years' : `FY_${ui.financialYear}`;
  downloadCsv(`JG_Team_Capacity_${fyLabel}_${dateStamp()}.csv`, headers, rows);
  showToast('Team capacity CSV exported.');
}

let excelLibraryPromise = null;
function ensureExcelLibrary() {
  if (window.ExcelJS) return Promise.resolve();
  if (excelLibraryPromise) return excelLibraryPromise;
  excelLibraryPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
    script.onload = () => window.ExcelJS ? resolve() : reject(new Error('Excel library unavailable'));
    script.onerror = () => reject(new Error('Excel library download failed'));
    document.head.appendChild(script);
  }).catch(error => { excelLibraryPromise = null; throw error; });
  return excelLibraryPromise;
}
async function exportFYReviewWorkbook(fy,includeManagement=false) {
  try { await ensureExcelLibrary(); }
  catch (error) { showToast('Could not load Excel export. Please try again.', 'error'); return; }
  const projects = state.projects.filter((project) => project.financialYear === fy);
  const previousFY = ui.financialYear;
  ui.financialYear = fy;
  try {
    const workbook = new window.ExcelJS.Workbook();
    workbook.creator = 'JUMPINGGOOSE';
    workbook.created = new Date();
    workbook.company = 'JUMPINGGOOSE';
    const exportColors = {
      ink:'1B2432', navy:'152638', pink:'D42066', pale:'F5F7FA',
      white:'FFFFFF', muted:'607184', teal:'E5F4F0',
      amber:'FFF1D7', green:'0F766E'
    };
    let tableIndex = 0;
    const numberPattern = '#,##0.00;[Red](#,##0.00);"-"';
    const currencyPattern = '"₹" #,##0.00;[Red]("₹" #,##0.00);"-"';
    const percentPattern = '0.0%;[Red](0.0%);"-"';
    const dates = /(?:^date$|^start$|^end$|date$|from$|to$|^month$|^due date$|^completed on$|^joining date$|^last working date$|^effective from$|^effective to$)/i;
    const numericHeader = /(?:^minutes$|^hours$|hrs|^entries$|count|capacity|revenue|cost|profit|margin|utilisation|allocated|available|balance|credited|adjustment|used|entitlement|^days$|^monthly|^external|^total|^projects worked$|^live projects$)/i;
    const projectHeaders = ['Financial Year','Pond','Project Type','Brand','Agency/Team','Engagement','Start Date','End Date','Status','Priority','Lead SPOC','Primary 1','Primary 2','Support 1','Support 2','Support 3','Support 4','Mentor 1','Mentor 2','Notes'];
    const projectRow = (project) => [project.financialYear,project.pond,project.type,project.brand,project.agencies,project.engagement,project.startDate,project.endDate,project.status,project.priority,memberName(project.leadSpoc),memberName(project.primary1),memberName(project.primary2),memberName(project.support1),memberName(project.support2),memberName(project.support3),memberName(project.support4),memberName(project.mentor1),memberName(project.mentor2),project.notes];
    const addSheet = (name, headers, rows) => {
      const sheet = workbook.addWorksheet(name.slice(0,31), {
        views:[{state:'frozen',ySplit:4,showGridLines:false,zoomScale:90}],
        properties:{defaultRowHeight:21}
      });
      const width = Math.max(2,headers.length);
      const lastLetter = sheet.getCell(1,width).address.replace(/\d/g,'');
      sheet.mergeCells('A1:'+lastLetter+'1');
      sheet.mergeCells('A2:'+lastLetter+'2');
      sheet.getRow(1).height = 38;
      sheet.getRow(2).height = 25;
      sheet.getRow(3).height = 12;
      const heading = sheet.getCell('A1');
      heading.value = 'JUMPINGGOOSE  /  '+name.toUpperCase();
      heading.font = {name:'Aptos Display',size:17,bold:true,color:{argb:'FFFFFFFF'}};
      heading.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF'+exportColors.navy}};
      heading.alignment = {vertical:'middle',indent:1};
      const context=sheet.getCell('A2');
      context.value='FY '+fy+'   •   '+rows.length.toLocaleString('en-IN')+' records'+
        (includeManagement?'   •   CONFIDENTIAL MANAGEMENT REPORT':'   •   FINANCIAL YEAR REVIEW');
      context.font={name:'Aptos',size:10,bold:true,color:{argb:'FF'+exportColors.muted}};
      context.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+exportColors.pale}};
      context.alignment={vertical:'middle',indent:2};
      const prepared=rows.map(row=>headers.map((h,i)=>{
        const v=row[i];
        if(v==null||v==='')return null;
        if(v instanceof Date)return v;
        // Only explicit date columns are converted to Excel date cells.
        if(dates.test(h)&&typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)){
          const d=new Date(v+'T12:00:00Z');
          return Number.isNaN(d.getTime())?v:d;
        }
        // Never interpret user-entered values as formulas.
        if(typeof v==='string'&&/^[\s]*[=+@\t\r]/.test(v))return "'"+v;
        return v;
      }));
      const tableName='JGTable'+(++tableIndex);
      sheet.addTable({
        name:tableName,ref:'A4',headerRow:true,totalsRow:false,
        style:{theme:'TableStyleMedium2',showRowStripes:true},
        columns:headers.map(h=>({name:h,filterButton:true})),
        rows:prepared
      });
      sheet.getRow(4).height=31;
      const headerRow=sheet.getRow(4);
      headerRow.eachCell({includeEmpty:true},cell=>{
        cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+exportColors.navy}};
        cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FFFFFFFF'}};
        cell.alignment={vertical:'middle',wrapText:true,indent:1};
        cell.border={bottom:{style:'medium',color:{argb:'FF'+exportColors.pink}}};
      });
      headers.forEach((h,i)=>{
        const sample=prepared.slice(0,120).map(r=>String(r[i]??'').length);
        const longest=Math.max(h.length+3,...sample,12);
        const max=/(task|note|description)/i.test(h)?55:/(project|employee|brand)/i.test(h)?40:34;
        sheet.getColumn(i+1).width=Math.min(max,Math.max(15,longest+2));
        const isMoney=/(?:revenue|labour cost|external cost|total cost|profit|monthly cost|hourly override)/i.test(h);
        const isPct=/^(margin|utilisation)$/.test(h.toLowerCase());
        const isDate=dates.test(h);
        for(let idx=5;idx<=prepared.length+4;idx++){
          const cell=sheet.getCell(idx,i+1);
          cell.font={name:'Aptos',size:10,color:{argb:'FF'+exportColors.ink}};
          cell.alignment={vertical:'middle',wrapText:/(task|note|description)/i.test(h),
            horizontal:typeof prepared[idx-5][i]==='number'?'right':'left'};
          if(idx%2===0) cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+exportColors.pale}};
          if(isMoney)cell.numFmt=currencyPattern;
          else if(isPct && typeof prepared[idx-5][i]==='number')cell.numFmt=percentPattern;
          else if(isDate)cell.numFmt='dd mmm yyyy';
          else if(numericHeader.test(h) && typeof prepared[idx-5][i]==='number')cell.numFmt=numberPattern;
          const v=prepared[idx-5][i];
          if(typeof v==='string'&&/^(warning|not configured|missing cost|awaiting|indicative)/i.test(v)){
            cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FF9C5600'}};
            cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+exportColors.amber}};
          }
          if(typeof v==='string'&&/^(completed|approved|active)$/i.test(v)){
            cell.font={name:'Aptos',size:10,bold:true,color:{argb:'FF'+exportColors.green}};
            cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF'+exportColors.teal}};
          }
        }
      });
      sheet.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
      sheet.headerFooter.oddFooter='JUMPINGGOOSE  •  Internal  |  Page &P of &N';
    };

    const paidProjects = projects.filter(isPaidProject);
    const completed = paidProjects.filter((project) => project.status === 'Completed').length;
    const holdPaused = paidProjects.filter((project) => ['On Hold','Paused'].includes(project.status)).length;
    const ongoing = paidProjects.length - completed - holdPaused;
    const summaryRows = [
      ['Financial Year', `FY ${fy}`],
      ['Paid Projects (Retainers + One-Time)', paidProjects.length],
      ['Ongoing', ongoing],
      ['On Hold / Paused', holdPaused],
      ['Completed', completed],
      ['Pond 1 Paid Projects', paidProjects.filter((project) => project.pond === 'POND 1').length],
      ['Pond 2 Paid Projects', paidProjects.filter((project) => project.pond === 'POND 2').length],
      ['Retainers', projects.filter((project) => project.type === 'Retainer').length],
      ['One-Time', projects.filter((project) => project.type === 'One-Time').length],
      ['Pitches (Unpaid - Separate)', projects.filter((project) => project.type === 'Pitch').length],
      ['Internal (Separate)', projects.filter((project) => project.type === 'Internal').length]
    ];
    addSheet('FY Summary', ['Metric','Value'], summaryRows);
    addSheet('All Projects', projectHeaders, projects.map(projectRow));
    addSheet('Pond 1', projectHeaders, projects.filter((project) => project.pond === 'POND 1').map(projectRow));
    addSheet('Pond 2', projectHeaders, projects.filter((project) => project.pond === 'POND 2').map(projectRow));
    addSheet('Retainers', projectHeaders, projects.filter((project) => project.type === 'Retainer').map(projectRow));
    addSheet('One-Time', projectHeaders, projects.filter((project) => project.type === 'One-Time').map(projectRow));
    addSheet('Pitches', projectHeaders, projects.filter((project) => project.type === 'Pitch').map(projectRow));
    addSheet('Internal', projectHeaders, projects.filter((project) => project.type === 'Internal').map(projectRow));
    const statusRows = STATUSES.map((status) => [status, projects.filter((project) => project.status === status).length]);
    addSheet('Status Summary', ['Status','Project Count'], statusRows);
    const teamHeaders = ['Team Member','Group','Type','Weekly Capacity (hrs)','Projects Worked','Live Projects','Allocated (hrs/wk)','Available (hrs/wk)','Utilisation','Lead SPOC (hrs)','Primary (hrs)','Support (hrs)','Mentor (hrs)','Capacity Status'];
    const teamRows = state.members.map((member) => {
      const stats = computeMemberStats(member.id);
      const worked = projects.filter((project) => ROLE_KEYS.some((key) => project[key] === member.id)).length;
      return [member.name,member.group,member.type,stats.weeklyCapacity,worked,stats.activeLoad,stats.allocatedHours,stats.availableHours,formatPercent(stats.utilization),stats.roleHours.leadSpoc,stats.roleHours.primary,stats.roleHours.support,stats.roleHours.mentor,stats.loadStatus];
    });
    addSheet('Team Review', teamHeaders, teamRows);
    if(includeManagement){
      try{
        if(!canDownloadManagementExcel() || !window.JGManagementExport)throw new Error('Management export is not available for this account.');
        await window.JGManagementExport.append(supabaseClient,fy,addSheet,projects);
      }catch(error){
        console.error('Management export failed',error);
        showToast('Complete export stopped: '+String(error.message||error),'error');
        return;
      }
    }
    const expected = includeManagement ? 23 : 10;
    const actual = workbook.worksheets.length;
    const requiredSheets = ['Daily Work Logs','Actual Project Hours','Project Profitability',
      'Financial Entries','Employee Attendance','Leave History','Leave Balances',
      'Employee Directory','Onboarding Exits'];
    if(actual !== expected || (includeManagement && requiredSheets.some(name=>!workbook.getWorksheet(name)))) {
      showToast('Export validation failed: expected '+expected+' worksheets but found '+actual+'. No incomplete workbook was downloaded.', 'error');
      return;
    }
    const binary = await workbook.xlsx.writeBuffer();
    downloadFile(`JG_FY_${fy}_${includeManagement?'Complete_Management':'Review'}_${dateStamp()}.xlsx`,
      binary,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    showToast(`FY ${fy} ${includeManagement?'complete management':'review'} workbook exported.`);
  } finally {
    ui.financialYear = previousFY;
  }
}

function openModal({ eyebrow = '', title = '', description = '', body = '', footer = '' }) {
  modalCommitted = false;
  els.modalEyebrow.textContent = eyebrow;
  els.modalTitle.textContent = title;
  els.modalDescription.textContent = description;
  els.modalBody.innerHTML = body;
  els.modalFooter.innerHTML = footer;
  els.modalFooter.querySelectorAll('[data-modal-action="cancel"]').forEach((button) => button.addEventListener('click', () => els.modal.close()));
  if (!els.modal.open) els.modal.showModal();
}

function showModalError(element, message) {
  element.textContent = message;
  element.hidden = false;
  element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  return false;
}

function assignmentField(id, label, selected, pond, hours, legacyPercent) {
  const key = projectRoleKeyFromElementId(id);
  const selectedMember = memberById(selected);
  const capacity = Math.max(1, Number(selectedMember?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
  const fallbackHours = roundNumber(capacity * defaultAllocationPercent(key) / 100, 1);
  const legacyHours = Number.isFinite(Number(legacyPercent)) ? roundNumber(capacity * Number(legacyPercent) / 100, 1) : fallbackHours;
  const value = Number.isFinite(Number(hours)) ? Number(hours) : legacyHours;
  const pct = capacity ? value / capacity : 0;
  return `
    <div class="field allocation-field">
      <label for="${id}">${escapeHtml(label)}</label>
      <div class="allocation-control">
        <select id="${id}" data-role-key="${escapeAttr(key)}">${memberOptions(selected, pond)}</select>
        <label class="allocation-hours" title="Expected weekly hours for this role on this project">
          <input id="${id}Hours" type="number" min="0" max="168" step="0.5" inputmode="decimal" placeholder="0" aria-label="${escapeAttr(label)} weekly hours" value="${escapeAttr(String(roundNumber(value, 1)))}" data-role-hours="${escapeAttr(key)}">
          <span>HRS/WK</span>
        </label>
      </div>
      <div class="allocation-presets" data-presets-for="${escapeAttr(key)}">
        ${[2,4,8,12,18].map((preset) => `<button type="button" class="${Number(value) === preset ? 'is-active' : ''}" data-allocation-preset="${preset}" data-role-key="${escapeAttr(key)}" aria-pressed="${Number(value) === preset ? 'true' : 'false'}">${preset}h</button>`).join('')}
      </div>
      <div class="field-help" id="${id}AllocationHelp">${selectedMember ? `${formatPercent(pct)} of ${formatHours(capacity)} weekly capacity` : `Select a person, then set weekly hours. Default role suggestion: ${formatHours(fallbackHours)}.`}</div>
    </div>`;
}

function bindAllocationFieldEvents() {
  ROLE_KEYS.forEach((key) => {
    const suffix = roleKeySuffix(key);
    const select = document.getElementById(`project${suffix}`);
    const hoursInput = document.getElementById(`project${suffix}Hours`);
    if (!select || !hoursInput) return;
    select.addEventListener('change', () => {
      if (!hoursInput.dataset.touched) {
        const member = memberById(select.value);
        const capacity = Math.max(1, Number(member?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
        hoursInput.value = String(roundNumber(capacity * defaultAllocationPercent(key) / 100, 1));
      }
      updateAllocationHelp(key);
      syncAllocationPresetState(key);
    });
    hoursInput.addEventListener('input', () => {
      hoursInput.dataset.touched = 'true';
      updateAllocationHelp(key);
      syncAllocationPresetState(key);
    });
    hoursInput.addEventListener('change', () => syncAllocationPresetState(key));
  });

  els.modalBody.querySelectorAll('[data-allocation-preset]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.roleKey;
      const input = document.getElementById(`project${roleKeySuffix(key)}Hours`);
      if (!input) return;
      input.value = button.dataset.allocationPreset;
      input.dataset.touched = 'true';
      updateAllocationHelp(key);
      syncAllocationPresetState(key);
      input.focus();
    });
  });
}

function syncAllocationPresetState(key) {
  const suffix = roleKeySuffix(key);
  const input = document.getElementById(`project${suffix}Hours`);
  if (!input) return;
  const current = Number(input.value);
  els.modalBody.querySelectorAll(`[data-presets-for="${key}"] [data-allocation-preset]`).forEach((button) => {
    const active = Number(button.dataset.allocationPreset) === current;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  input.classList.toggle('is-custom-value', Number.isFinite(current) && ![2,4,8,12,18].includes(current));
}

function updateAllocationHelp(key) {
  const suffix = roleKeySuffix(key);
  const select = document.getElementById(`project${suffix}`);
  const input = document.getElementById(`project${suffix}Hours`);
  const help = document.getElementById(`project${suffix}AllocationHelp`);
  if (!select || !input || !help) return;
  const member = memberById(select.value);
  if (!member) {
    help.textContent = 'Select a person, then set weekly hours.';
    return;
  }
  const capacity = Math.max(1, Number(member.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
  const hours = Math.max(0, Number(input.value || 0));
  const utilization = capacity ? hours / capacity : 0;
  const currentStats = computeMemberStats(member.id);
  const currentWithoutThisProject = computeMemberStats(member.id, document.getElementById('saveProjectButton')?.dataset.projectId || null);
  const projectedHours = currentWithoutThisProject.allocatedHours + hours;
  const projectedUtilization = capacity ? projectedHours / capacity : 0;
  help.textContent = `${formatPercent(utilization)} of ${formatHours(capacity)} capacity · projected ${formatHours(projectedHours)} / ${formatHours(capacity)} (${formatPercent(projectedUtilization)})`;
}

function projectRoleKeyFromElementId(id) {
  return ({
    projectLeadSpoc: 'leadSpoc',
    projectPrimary1: 'primary1',
    projectPrimary2: 'primary2',
    projectSupport1: 'support1',
    projectSupport2: 'support2',
    projectSupport3: 'support3',
    projectSupport4: 'support4',
    projectMentor1: 'mentor1',
    projectMentor2: 'mentor2'
  })[id] || '';
}

function roleKeySuffix(key) {
  return ({
    leadSpoc: 'LeadSpoc',
    primary1: 'Primary1',
    primary2: 'Primary2',
    support1: 'Support1',
    support2: 'Support2',
    support3: 'Support3',
    support4: 'Support4',
    mentor1: 'Mentor1',
    mentor2: 'Mentor2'
  })[key] || '';
}

function roleLabel(key) {
  return ({
    leadSpoc: 'Lead SPOC',
    primary1: 'Primary 1',
    primary2: 'Primary 2',
    support1: 'Support 1',
    support2: 'Support 2',
    support3: 'Support 3',
    support4: 'Support 4',
    mentor1: 'Mentor 1',
    mentor2: 'Mentor 2'
  })[key] || key;
}

function defaultAllocationPercent(key) {
  return roundNumber(Number(state.settings.roleWeights[key] || 0) * 100, 1);
}

function defaultProjectAllocations() {
  return Object.fromEntries(ROLE_KEYS.map((key) => [key, defaultAllocationPercent(key)]));
}

function normalizeProjectAllocations(allocations) {
  const source = allocations && typeof allocations === 'object' ? allocations : {};
  return Object.fromEntries(ROLE_KEYS.map((key) => {
    const value = Number(source[key]);
    return [key, Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : defaultAllocationPercent(key)];
  }));
}

function normalizeProjectAllocationHours(project) {
  const source = project?.allocationHours && typeof project.allocationHours === 'object' ? project.allocationHours : {};
  return Object.fromEntries(ROLE_KEYS.map((key) => {
    const direct = Number(source[key]);
    if (Number.isFinite(direct)) return [key, Math.max(0, direct)];
    const member = memberById(project?.[key]);
    const capacity = Math.max(1, Number(member?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
    const percent = Number(project?.allocations?.[key]);
    const effectivePercent = Number.isFinite(percent) ? percent : defaultAllocationPercent(key);
    return [key, roundNumber(capacity * effectivePercent / 100, 2)];
  }));
}

function projectAllocationHours(project, key) {
  const direct = Number(project?.allocationHours?.[key]);
  if (Number.isFinite(direct)) return Math.max(0, direct);
  const member = memberById(project?.[key]);
  const capacity = Math.max(1, Number(member?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
  const percent = Number(project?.allocations?.[key]);
  const effectivePercent = Number.isFinite(percent) ? percent : defaultAllocationPercent(key);
  return roundNumber(capacity * effectivePercent / 100, 2);
}

function projectAllocationPercent(project, key) {
  const member = memberById(project?.[key]);
  const capacity = Math.max(1, Number(member?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
  return roundNumber((projectAllocationHours(project, key) / capacity) * 100, 2);
}

function memberOptions(selectedId, pond) {
  const otherPond = pond === 'POND 1' ? 'POND 2' : 'POND 1';
  const groupOrderList = [pond, 'POOL', otherPond];
  const options = ['<option value="">— Unassigned —</option>'];

  groupOrderList.forEach((group) => {
    const groupMembers = state.members
      .filter((member) => member.group === group && (member.active || member.id === selectedId))
      .map((member) => ({ member, stats: computeMemberStats(member.id) }))
      .sort((a, b) => a.stats.loadScore - b.stats.loadScore || a.member.name.localeCompare(b.member.name));
    if (!groupMembers.length) return;
    const groupLabel = group === pond ? `${group} · home team` : group === 'POOL' ? 'POOL · shared talent' : `${group} · cross-Pond`;
    options.push(`<optgroup label="${escapeAttr(groupLabel)}">`);
    groupMembers.forEach(({member,stats}) => {
      const inactive = member.active ? '' : ' · inactive';
      options.push(`<option value="${escapeAttr(member.id)}" ${selectedId === member.id ? 'selected' : ''}>${escapeHtml(member.name)} · ${escapeHtml(stats.loadStatus)} ${formatScore(stats.loadScore)}${inactive}</option>`);
    });
    options.push('</optgroup>');
  });

  return options.join('');
}

function suggestedMembers(pond, excludeProjectId = null) {
  return state.members
    .filter((member) => member.active && (member.group === pond || member.group === 'POOL'))
    .map((member) => ({ member, stats: computeMemberStats(member.id, excludeProjectId) }))
    .sort((a, b) => a.stats.loadScore - b.stats.loadScore || groupOrder(a.member.group) - groupOrder(b.member.group) || a.member.name.localeCompare(b.member.name))
    .slice(0, 5);
}

function computeMemberStats(memberId, excludeProjectId = null) {
  const member = memberById(memberId);
  const weeklyCapacity = Math.max(1, Number(member?.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY));
  const liveProjects = getProjectsForSelectedFY().filter((project) => project.id !== excludeProjectId && isLiveCapacityProject(project));
  const assignedProjects = liveProjects.filter((project) => ROLE_KEYS.some((key) => project[key] === memberId));
  const stats = {
    activeLoad: assignedProjects.length,
    Retainer: 0,
    'One-Time': 0,
    Pitch: 0,
    Internal: 0,
    asPrimary: 0,
    asSupport: 0,
    asSpoc: 0,
    weeklyCapacity,
    allocatedHours: 0,
    availableHours: weeklyCapacity,
    utilization: 0,
    roleHours: { leadSpoc: 0, primary1: 0, primary2: 0, primary: 0, support: 0, mentor: 0 },
    loadScore: 0,
    loadStatus: 'Available'
  };

  assignedProjects.forEach((project) => {
    if (Object.prototype.hasOwnProperty.call(stats, project.type)) stats[project.type] += 1;
    if (project.primary1 === memberId || project.primary2 === memberId) stats.asPrimary += 1;
    if (SUPPORT_KEYS.some((key) => project[key] === memberId)) stats.asSupport += 1;
    if (project.leadSpoc === memberId) stats.asSpoc += 1;

    ROLE_KEYS.forEach((key) => {
      if (project[key] !== memberId) return;
      const hours = projectAllocationHours(project, key);
      stats.allocatedHours += hours;
      if (key === 'leadSpoc') stats.roleHours.leadSpoc += hours;
      if (key === 'primary1') stats.roleHours.primary1 += hours;
      if (key === 'primary2') stats.roleHours.primary2 += hours;
      if (SUPPORT_KEYS.includes(key)) stats.roleHours.support += hours;
      if (MENTOR_KEYS.includes(key)) stats.roleHours.mentor += hours;
    });
  });

  stats.roleHours.primary = stats.roleHours.primary1 + stats.roleHours.primary2;
  stats.allocatedHours = roundNumber(stats.allocatedHours, 2);
  stats.availableHours = roundNumber(Math.max(0, weeklyCapacity - stats.allocatedHours), 2);
  stats.utilization = weeklyCapacity ? roundNumber(stats.allocatedHours / weeklyCapacity, 4) : 0;
  stats.loadScore = stats.utilization;
  stats.loadStatus = loadStatus(stats.utilization);
  return stats;
}

function loadStatus(utilization) {
  const bands = state.settings.capacityBands || DEFAULT_DATA.settings.capacityBands;
  if (utilization < Number(bands.availableMax ?? 0.5)) return 'Available';
  if (utilization <= Number(bands.balancedMax ?? 0.85)) return 'Balanced';
  if (utilization <= Number(bands.highMax ?? 1)) return 'High';
  return 'Overloaded';
}

function isLiveCapacityProject(project) {
  return LIVE_CAPACITY_STATUSES.includes(project.status);
}

function getVisibleProjects(projects) {
  return projects.filter(projectMatchesSelectedFY).filter(matchesProjectSearch);
}

function getProjectsForSelectedFY() {
  return state.projects.filter(projectMatchesSelectedFY);
}

function projectMatchesSelectedFY(project) {
  return ui.financialYear === 'ALL' || project.financialYear === ui.financialYear;
}

function getFinancialYears() {
  const years = new Set(Array.isArray(state.meta?.financialYears) ? state.meta.financialYears : []);
  if (state.meta?.currentFY) years.add(state.meta.currentFY);
  state.projects.forEach((project) => { if (project.financialYear) years.add(project.financialYear); });
  return [...years].filter(Boolean).sort(compareFY);
}

function compareFY(a, b) {
  return Number(String(a).slice(0, 4)) - Number(String(b).slice(0, 4));
}

function canEditSelectedFY() {
  return userCanEdit() && storageMode === 'server' && ui.financialYear === state.meta.currentFY;
}

function refreshFinancialYearControls() {
  if (!els.financialYearSelect) return;
  const years = getFinancialYears();
  const valid = ui.financialYear === 'ALL' || years.includes(ui.financialYear);
  if (!valid) ui.financialYear = state.meta.currentFY || years[years.length - 1] || '2026-27';
  els.financialYearSelect.innerHTML = [
    ...years.map((fy) => `<option value="${escapeAttr(fy)}" ${ui.financialYear === fy ? 'selected' : ''}>FY ${escapeHtml(fy)}${fy === state.meta.currentFY ? ' · Current' : ''}</option>`),
    `<option value="ALL" ${ui.financialYear === 'ALL' ? 'selected' : ''}>All Years</option>`
  ].join('');
  if (els.appEyebrow) {
    els.appEyebrow.textContent = `JUMPINGGOOSE · ${ui.financialYear === 'ALL' ? 'ALL FINANCIAL YEARS' : 'FY ' + ui.financialYear}`;
  }
}

function financialYearForDate(value) {
  if (!value) return state.meta?.currentFY || state.meta?.period || '2026-27';
  const date = parseLocalDate(value);
  if (!date) return state.meta?.currentFY || state.meta?.period || '2026-27';
  const year = date.getFullYear();
  const start = date.getMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function nextFinancialYear(fy) {
  const start = Number(String(fy || '').slice(0, 4)) || new Date().getFullYear();
  return `${start + 1}-${String((start + 2) % 100).padStart(2, '0')}`;
}

function financialYearStartDate(fy) {
  const start = Number(String(fy || '').slice(0, 4));
  return start ? `${start}-04-01` : '';
}

function matchesProjectSearch(project) {
  if (!ui.search) return true;
  const memberNames = ROLE_KEYS.map((key) => memberName(project[key])).join(' ');
  return matchesSearch(project.brand, project.agencies, project.engagement, project.status, project.type, project.pond, project.priority, project.notes, memberNames);
}

function matchesSearch(...values) {
  if (!ui.search) return true;
  return values.some((value) => String(value || '').toLowerCase().includes(ui.search));
}

function projectById(id) {
  return state.projects.find((project) => project.id === id) || null;
}

function memberById(id) {
  return state.members.find((member) => member.id === id) || null;
}

function memberName(id) {
  return memberById(id)?.name || '';
}

function assignedProjectCount(memberId) {
  return state.projects.filter((project) => ROLE_KEYS.some((key) => project[key] === memberId)).length;
}

function isPaidProject(project) {
  return project.type === 'Retainer' || project.type === 'One-Time';
}

function isActiveProject(project) {
  return project.status !== 'Completed';
}

function countActiveByPond(pond) {
  return getProjectsForSelectedFY().filter((project) => project.pond === pond && isPaidProject(project) && isActiveProject(project)).length;
}

function renderPondBreakdownRow(pond, projects) {
  const pondProjects = projects.filter((project) => project.pond === pond);
  const count = (type) => pondProjects.filter((project) => project.type === type).length;
  return `<tr>
    <td><span class="group-pill ${slug(pond)}">${pond}</span></td>
    <td class="num">${count('Retainer')}</td>
    <td class="num">${count('One-Time')}</td>
    <td class="num">${count('Pitch')}</td>
    <td class="num">${count('Internal')}</td>
    <td class="num"><strong>${pondProjects.filter(isPaidProject).length}</strong></td>
    <td class="num">${pondProjects.filter((project) => isPaidProject(project) && isActiveProject(project)).length}</td>
    <td class="num">${pondProjects.filter((project) => isPaidProject(project) && project.status === 'Completed').length}</td>
  </tr>`;
}

function renderDeadlineItem(project) {
  const date = parseLocalDate(project.endDate);
  const day = date ? String(date.getDate()).padStart(2, '0') : '--';
  const month = date ? date.toLocaleDateString('en-GB', { month: 'short' }) : '';
  const overdue = project.status !== 'Completed' && Boolean(project.endDate) && daysBetweenToday(project.endDate) < 0;
  return `<div class="deadline-item${overdue ? ' is-overdue' : ''}">
    <div class="deadline-date"><strong>${day}</strong><span>${escapeHtml(month)}</span></div>
    <div><h4>${escapeHtml(project.brand)}</h4><p>${escapeHtml(project.pond)} · ${escapeHtml(project.type)} · <span class="${overdue ? 'deadline-overdue-label' : ''}">${escapeHtml(deadlineLabel(project))}</span></p></div>
    <span class="status-pill ${slug(project.status)}">${escapeHtml(project.status)}</span>
  </div>`;
}

function deadlineLabel(project) {
  if (!project.endDate) return 'No end date';
  if (project.status === 'Completed') return 'Completed';
  const days = daysBetweenToday(project.endDate);
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} overdue`;
  if (days === 0) return 'Due today';
  return `${days} day${days === 1 ? '' : 's'} remaining`;
}

function kpiCard(label, value, meta, className = '') {
  return `<article class="kpi-card ${className}"><div class="kpi-label">${escapeHtml(label)}</div><div class="kpi-value">${escapeHtml(String(value))}</div><div class="kpi-meta">${escapeHtml(meta)}</div></article>`;
}

function capacityMetric(label, value, total, colorClass) {
  const width = total ? (value / total) * 100 : 0;
  return `<div class="metric-row"><span class="metric-name">${label}</span><span class="progress-track"><span class="progress-fill ${colorClass}" style="width:${width}%"></span></span><span class="metric-value">${value}</span></div>`;
}

function settingRow(label, value, setting, key, step, suffix = '') {
  return `<label class="setting-row"><span>${escapeHtml(label)}</span><span class="setting-input-wrap"><input type="number" min="0" step="${step}" value="${escapeAttr(String(value))}" data-setting="${setting}" data-key="${escapeAttr(key)}">${suffix ? `<small>${escapeHtml(suffix)}</small>` : ''}</span></label>`;
}

function memberChip(memberId) {
  const member = memberById(memberId);
  if (!member) return '<span class="chip">Unknown</span>';
  return `<span class="chip ${member.group === 'POOL' ? 'is-pool' : ''}" title="${escapeAttr(member.group)}">${escapeHtml(member.name)}</span>`;
}

function renderMiniEmpty(title, message) {
  return `<div class="empty-state" style="min-height:180px"><div class="empty-icon">·</div><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p></div>`;
}

function projectTypeDescription(type) {
  const descriptions = {
    Retainer: 'Ongoing client engagements · 20 planned slots per Pond',
    'One-Time': 'Finite assignments and campaigns · 40 planned slots per Pond',
    Pitch: 'New business and proposal work · 40 planned slots per Pond',
    Internal: 'JG initiatives and internal operations · 20 planned slots per Pond'
  };
  return descriptions[type] || '';
}

function donutGradient(counts) {
  const values = PROJECT_TYPES.map((type) => counts[type] || 0);
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!total) return '#ece8df';
  const colors = ['var(--forest)','var(--purple)','var(--teal)','var(--orange)'];
  let cursor = 0;
  const segments = values.map((value, index) => {
    const start = cursor;
    cursor += (value / total) * 360;
    return `${colors[index]} ${start}deg ${cursor}deg`;
  });
  return `conic-gradient(${segments.join(',')})`;
}

function loadColorClass(status) {
  if (status === 'Overloaded') return 'red';
  if (status === 'High') return 'yellow';
  if (status === 'Balanced') return 'teal';
  return 'forest';
}

function loadStatusColor(status) {
  return ({ Available: '#777d77', Balanced: '#2f7659', High: '#9a652a', Overloaded: '#a34842' })[status] || '#777d77';
}

function shortGroup(group) {
  return group === 'POOL' ? 'Pool' : group.replace('POND ', 'P');
}

function groupOrder(group) {
  return ({ 'POND 1': 1, 'POND 2': 2, POOL: 3 })[group] || 9;
}

function initials(name) {
  return String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function normalizeState(input) {
  const source = input && typeof input === 'object' ? deepClone(input) : deepClone(DEFAULT_DATA);
  source.version = 2;
  source.revision = Number(source.revision || 0);
  source.meta = { ...deepClone(DEFAULT_DATA.meta), ...(source.meta || {}) };
  source.meta.currentFY = source.meta.currentFY || source.meta.period || '2026-27';
  source.meta.period = source.meta.currentFY;
  source.settings = source.settings || {};
  source.settings.projectLimits = { ...deepClone(DEFAULT_DATA.settings.projectLimits), ...(source.settings.projectLimits || {}) };
  source.settings.roleWeights = { ...deepClone(DEFAULT_DATA.settings.roleWeights), ...(source.settings.roleWeights || {}) };
  delete source.settings.roleWeights.mentor3;
  source.settings.loadBands = { ...deepClone(DEFAULT_DATA.settings.loadBands), ...(source.settings.loadBands || {}) };
  source.settings.capacityBands = { ...deepClone(DEFAULT_DATA.settings.capacityBands), ...(source.settings.capacityBands || {}) };
  source.members = Array.isArray(source.members) ? source.members.map((member) => ({
    id: member.id || uniqueMemberId(member.name || 'member'),
    name: String(member.name || '').trim(),
    group: GROUPS.includes(member.group) ? member.group : 'POOL',
    type: MEMBER_TYPES.includes(member.type) ? member.type : 'Employee',
    typeHistory: Array.isArray(member.typeHistory) ? member.typeHistory.filter(p=>p && MEMBER_TYPES.includes(p.type) && /^\d{4}-\d{2}-\d{2}$/.test(p.effectiveFrom||'')).map(p=>({type:p.type,effectiveFrom:p.effectiveFrom})).sort((a,b)=>a.effectiveFrom.localeCompare(b.effectiveFrom)) : [],
    weeklyCapacity: Math.max(1, Number(member.weeklyCapacity || DEFAULT_WEEKLY_CAPACITY)),
    email: String(member.email || '').trim().toLowerCase(),
    accessLevel: ['employee','project_manager','management'].includes(member.accessLevel) ? member.accessLevel : 'employee',
    employmentStatus: ['Active','Notice Period','Exited'].includes(member.employmentStatus)
      ? member.employmentStatus
      : (member.active === false ? 'Exited' : 'Active'),
    lastWorkingDate: String(member.lastWorkingDate || ''),
    active: (['Active','Notice Period','Exited'].includes(member.employmentStatus)
      ? member.employmentStatus
      : (member.active === false ? 'Exited' : 'Active')) !== 'Exited'
  })).filter((member) => member.name) : deepClone(DEFAULT_DATA.members);
  source.projects = Array.isArray(source.projects) ? source.projects.map((project) => normalizeProject({
    ...project,
    financialYear: project.financialYear || source.meta.currentFY
  })).filter((project) => project.brand) : [];
  const fySet = new Set(Array.isArray(source.meta.financialYears) ? source.meta.financialYears : []);
  fySet.add(source.meta.currentFY);
  source.projects.forEach((project) => { if (project.financialYear) fySet.add(project.financialYear); });
  source.meta.financialYears = [...fySet].filter(Boolean).sort(compareFY);
  source.projects.forEach((project) => {
    if (!project.legacyMentor3) return;
    const legacyName = source.members.find((member) => member.id === project.legacyMentor3)?.name || project.legacyMentor3;
    const migrationNote = `Previous Mentor 3 assignment: ${legacyName}`;
    if (!project.notes.includes(migrationNote)) project.notes = [project.notes, migrationNote].filter(Boolean).join('\n');
    delete project.legacyMentor3;
  });
  return source;
}

function normalizeProject(project) {
  const normalized = {
    id: project.id || uid('project'),
    financialYear: String(project.financialYear || state.meta?.currentFY || state.meta?.period || financialYearForDate(project.startDate)),
    pond: project.pond === 'POND 2' ? 'POND 2' : 'POND 1',
    type: PROJECT_TYPES.includes(project.type) ? project.type : 'Retainer',
    financialClass: FINANCIAL_CLASSES.includes(project.financialClass) ? project.financialClass : defaultFinancialClass(project.type),
    brand: String(project.brand || '').trim(),
    agencies: String(project.agencies || ''),
    engagement: String(project.engagement || ''),
    startDate: String(project.startDate || ''),
    endDate: String(project.endDate || ''),
    status: STATUSES.includes(project.status) ? project.status : 'Not Started',
    priority: PRIORITIES.includes(project.priority) ? project.priority : 'Normal',
    allocations: normalizeProjectAllocations(project.allocations),
    allocationHours: normalizeProjectAllocationHours(project),
    notes: String(project.notes || ''),
    createdAt: project.createdAt || new Date().toISOString(),
    updatedAt: project.updatedAt || new Date().toISOString()
  };
  ROLE_KEYS.forEach((key) => { normalized[key] = String(project[key] || ''); });
  const legacyMentor3 = String(project.mentor3 || '');
  if (legacyMentor3 && !normalized.mentor2 && legacyMentor3 !== normalized.mentor1) {
    normalized.mentor2 = legacyMentor3;
  } else if (legacyMentor3 && legacyMentor3 !== normalized.mentor1 && legacyMentor3 !== normalized.mentor2) {
    normalized.legacyMentor3 = legacyMentor3;
  }
  return normalized;
}

function defaultFinancialClass(type) {
  if (type === 'Internal') return 'Internal';
  if (type === 'Pitch') return 'Non-Revenue External';
  return 'Revenue Generating';
}

function financialClassLabel(value) {
  if (value === 'Revenue Generating') return 'Commercial / Revenue Generating';
  if (value === 'Non-Revenue External') return 'Non-Revenue External / Unpaid Pitch';
  return 'Internal / JG Investment';
}

function openMobileNav() {
  els.sidebar.classList.add('is-open');
  els.mobileBackdrop.classList.add('is-open');
}

function closeMobileNav() {
  els.sidebar.classList.remove('is-open');
  els.mobileBackdrop.classList.remove('is-open');
}

function showToast(message, type = '') {
  const toast = document.createElement('div');
  toast.className = `toast ${type ? `is-${type}` : ''}`;
  toast.textContent = message;
  els.toastRegion.appendChild(toast);
  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    window.setTimeout(() => toast.remove(), 220);
  }, 3200);
}

function downloadCsv(filename, headers, rows) {
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  downloadFile(filename, `\ufeff${csv}`, 'text/csv;charset=utf-8');
}

function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

function dateStamp() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = parseLocalDate(value);
  return date ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}

function parseLocalDate(value) {
  if (!value) return null;
  const [year, month, day] = String(value).split('-').map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

function daysBetweenToday(value) {
  const target = parseLocalDate(value);
  if (!target) return 0;
  const today = new Date();
  const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((target - localToday) / 86400000);
}

function formatTimestamp(value) {
  if (!value) return 'Not yet updated';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not yet updated';
  return date.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatScore(value) {
  return Number(value || 0).toFixed(2).replace(/\.00$/, '.00');
}

function formatHours(value) {
  const number = roundNumber(Number(value || 0), 1);
  return `${Number.isInteger(number) ? number.toFixed(0) : number.toFixed(1)}h`;
}

function formatPercent(value) {
  return `${Math.round(Number(value || 0) * 100)}%`;
}

function roundNumber(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

function uid(prefix) {
  if (window.crypto?.randomUUID) return `${prefix}-${window.crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function uniqueMemberId(name) {
  const base = slug(name) || 'member';
  let candidate = base;
  let counter = 2;
  while (state.members.some((member) => member.id === candidate)) {
    candidate = `${base}-${counter}`;
    counter += 1;
  }
  return candidate;
}

function slug(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#096;');
}
