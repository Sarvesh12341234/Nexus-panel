const state = {
  user: null,
  permissions: {},
  needsSetup: false,
  servers: [],
  users: [],
  plugins: [],
  softwareCatalog: [],
  templates: [],
  templateGameFilter: '',
  settings: null,
  loginEvents: [],
  health: null,
  metricHistory: {},
  activeView: localStorage.getItem('nexusActiveView') || 'dashboard',
  activeServerId: null,
  refreshTimer: null,
  consoleFastTimer: null,
  statusRefreshAt: 0,
  statusRefreshInFlight: false,
  uploadRefreshAt: 0,
  uploadRefreshInFlight: false,
  sectionRefreshAt: 0,
  sectionRefreshInFlight: false,
  lastUserScrollAt: 0,
  consolePollAt: {},
  consoleInFlight: {},
  consoleMetricsAt: {},
  consoleStream: null,
  consoleStreamServerId: null,
  consoleStreamReady: false,
  consoleLineCache: {},
  consolePendingLines: [],
  consoleRenderFrame: 0,
  presenceAt: 0,
  serverStatusSignature: '',
  playitTerminalTimer: null,
  pluginSearchSignature: '',
  pluginMarketplaceRequestId: 0,
  pendingSoftwareSelection: null,
  viewScroll: {},
  shellScroll: { sidebarTop: 0, navTop: 0 },
};

const elements = {
  accountBox: document.querySelector('#accountBox'),
  themeSelect: document.querySelector('#themeSelect'),
  layoutSelect: document.querySelector('#layoutSelect'),
  authView: document.querySelector('#authView'),
  dashboardView: document.querySelector('#dashboardView'),
  loginForm: document.querySelector('#loginForm'),
  loginError: document.querySelector('#loginError'),
  setupNotice: document.querySelector('#setupNotice'),
  serverForm: document.querySelector('#serverForm'),
  softwareSelect: document.querySelector('#softwareSelect'),
  softwareVersionSelect: document.querySelector('#softwareVersionSelect'),
  ownerAssignLabel: document.querySelector('#ownerAssignLabel'),
  ownerUserSelect: document.querySelector('#ownerUserSelect'),
  serverGrid: document.querySelector('#serverGrid'),
  serverRowsGrid: document.querySelector('#serverRowsGrid'),
  templateGrid: document.querySelector('#templateGrid'),
  templateGameSelect: document.querySelector('#templateGameSelect'),
  nexuImportInput: document.querySelector('#nexuImportInput'),
  serverList: document.querySelector('#serverList'),
  activeServerSelect: document.querySelector('#activeServerSelect'),
  softwareGrid: document.querySelector('#softwareGrid'),
  propertyForm: document.querySelector('#propertyForm'),
  whitelistForm: document.querySelector('#whitelistForm'),
  whitelistList: document.querySelector('#whitelistList'),
  pluginForm: document.querySelector('#pluginForm'),
  pluginServerSelect: document.querySelector('#pluginServerSelect'),
  pluginAccessNote: document.querySelector('#pluginAccessNote'),
  pluginList: document.querySelector('#pluginList'),
  modrinthForm: document.querySelector('#modrinthForm'),
  modrinthGrid: document.querySelector('#modrinthGrid'),
  adminPanel: document.querySelector('#adminPanel'),
  adminForm: document.querySelector('#adminForm'),
  adminAccessPreview: document.querySelector('#adminAccessPreview'),
  userList: document.querySelector('#userList'),
  toast: document.querySelector('#toast'),
  accessOutput: document.querySelector('#accessOutput'),
  serverCount: document.querySelector('#serverCount'),
  onlineCount: document.querySelector('#onlineCount'),
  softwareCount: document.querySelector('#softwareCount'),
  accessLabel: document.querySelector('#accessLabel'),
  healthPanel: document.querySelector('#healthPanel'),
  auditPanel: document.querySelector('#auditPanel'),
  fixedPanel: document.querySelector('#fixedPanel'),
  consoleBox: document.querySelector('#consoleBox'),
  consoleMetrics: document.querySelector('#consoleMetrics'),
  presencePanel: document.querySelector('#presencePanel'),
  commandForm: document.querySelector('#commandForm'),
  serverConfigForm: document.querySelector('#serverConfigForm'),
  adminServerAssign: document.querySelector('#adminServerAssign'),
  fileList: document.querySelector('#fileList'),
  filePreview: document.querySelector('#filePreview'),
  fileLayoutButton: document.querySelector('#fileLayoutButton'),
  filePathLabel: document.querySelector('#filePathLabel'),
  fileSearch: document.querySelector('#fileSearch'),
  fileSearchMode: document.querySelector('#fileSearchMode'),
  fileSearchScope: document.querySelector('#fileSearchScope'),
  fileSearchStatus: document.querySelector('#fileSearchStatus'),
  fileEditor: document.querySelector('#fileEditor'),
  fileUploadInput: document.querySelector('#fileUploadInput'),
  uploadPanel: document.querySelector('#uploadPanel'),
  uploadLabel: document.querySelector('#uploadLabel'),
  uploadProgress: document.querySelector('#uploadProgress'),
  uploadSessionList: document.querySelector('#uploadSessionList'),
  settingsPanel: document.querySelector('#settingsPanel'),
  networkPanel: document.querySelector('#networkPanel'),
  allocationsPanel: document.querySelector('#allocationsPanel'),
  databasesPanel: document.querySelector('#databasesPanel'),
  tebexPanel: document.querySelector('#tebexPanel'),
  backupPanel: document.querySelector('#backupPanel'),
  viewEyebrow: document.querySelector('#viewEyebrow'),
  viewTitle: document.querySelector('#viewTitle'),
};

let filePath = '';
let fileSearchQuery = '';
let fileSearchMode = 'name';
let fileSearchScope = 'server';
let fileSearchTimer = 0;
let fileSearchController = null;
let fileSearchRequestId = 0;
let fileListLocation = '';
let pendingEditorFind = null;
let fileContextPath = '';
let fileContextType = '';
let fileRenderToken = 0;
let openFileSignature = '';
const fileLayoutModes = ['default', 'windows', 'linux', 'advanced'];
let fileLayoutMode = fileLayoutModes.includes(localStorage.getItem('nexusFileLayout')) ? localStorage.getItem('nexusFileLayout') : 'default';
let fileClipboard = { mode: '', paths: [], serverId: null };
// Tracked from pointer events so the refresh loop never needs a ":hover" query.
let filePointerInside = false;
const fileSortModes = ['name-asc', 'name-desc', 'date-desc', 'date-asc', 'size-desc', 'size-asc', 'type-asc'];
let fileSortMode = fileSortModes.includes(localStorage.getItem('nexusFileSort'))
  ? localStorage.getItem('nexusFileSort')
  : 'name-asc';
window.__fileSortMode = () => fileSortMode;
// Last rendered folder/search payload, reused when only the sort order changes.
let fileEntriesCache = [];
let currentUpload = { path: '', size: 0, paused: false, canceled: false };
let uploadProgressBroadcast = { timer: 0, pending: null, lastSentAt: 0 };
let consoleStickToBottom = true;
let consolePause = false;
function consoleQuery() { return (document.querySelector('#consoleFilter')?.value || '').trim().toLowerCase(); }
function consoleConnection(text) { const node = document.querySelector('#consoleConnection'); if (node) node.textContent = text; }
function consoleLogLevel(line) {
  const text = String(line);
  if (/\b(?:ERROR|FATAL|SEVERE)\b/.test(text)) return 'error';
  if (/\bWARN(?:ING)?\b/.test(text)) return 'warn';
  if (/\bINFO\b/.test(text)) return 'info';
  return 'plain';
}

let consoleRenderToken = 0;
const versionCache = new Map();
const dateFormatterCache = new Map();
const publicBackupLinks = new Map();
const UI_PREFERENCES_KEY = 'nexusUiPreferences';
const uiHistory = [];
const uiRedo = [];
let uiPreferences = loadUiPreferences();
let alphaDraft = structuredClone(uiPreferences);
const layoutEditor = {
  active: false,
  mode: 'boxes',
  precision: true,
  snap: 1,
  dragging: null,
  pointerId: null,
  selectedKey: '',
  selectedType: '',
  selection: [],
  undo: [],
  redo: [],
  controlSnapshot: null,
};
let lastCreateSoftwareKey = '';
let createSoftwareVersionRequest = 0;
const UPLOAD_CHUNK_SIZE = 2 * 1024 * 1024;
const UPLOAD_PARALLELISM = 3;
const timeZones = [...new Set([
  ...(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC']),
  'UTC',
  'Asia/Kolkata',
  'Asia/Calcutta',
])].sort();
const CAPABILITIES = Object.freeze({
  SERVER_START: 'server.start',
  SERVER_STOP: 'server.stop',
  SERVER_RESTART: 'server.restart',
  SERVER_KILL: 'server.kill',
  CONSOLE_VIEW: 'console.view',
  CONSOLE_COMMAND: 'console.command',
  SERVER_MANAGE: 'server.manage',
  SOFTWARE_MANAGE: 'software.manage',
  PROPERTIES_MANAGE: 'properties.manage',
  WHITELIST_MANAGE: 'whitelist.manage',
  PLUGINS_MANAGE: 'plugins.manage',
  FILES_MANAGE: 'files.manage',
  BACKUPS_MANAGE: 'backups.manage',
  NETWORK_MANAGE: 'network.manage',
  ADMINS_MANAGE: 'admins.manage',
  SECURITY_VIEW: 'security.view',
  SETTINGS_MANAGE: 'settings.manage',
  TIMEZONE_MANAGE: 'timezone.manage',
});
const ADMIN_PERMISSION_PRESETS = {
  0: [],
  5: [CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART],
  20: [CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART, CAPABILITIES.CONSOLE_VIEW],
  40: [CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART, CAPABILITIES.CONSOLE_VIEW, CAPABILITIES.CONSOLE_COMMAND],
  60: [
    CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART, CAPABILITIES.SERVER_KILL,
    CAPABILITIES.CONSOLE_VIEW, CAPABILITIES.CONSOLE_COMMAND, CAPABILITIES.SERVER_MANAGE,
    CAPABILITIES.SOFTWARE_MANAGE, CAPABILITIES.PROPERTIES_MANAGE, CAPABILITIES.WHITELIST_MANAGE,
    CAPABILITIES.NETWORK_MANAGE,
  ],
  80: Object.values(CAPABILITIES).filter((key) => ![CAPABILITIES.ADMINS_MANAGE, CAPABILITIES.SECURITY_VIEW, CAPABILITIES.SETTINGS_MANAGE].includes(key)),
  100: Object.values(CAPABILITIES),
};
const ADMIN_PERMISSION_LABELS = {
  [CAPABILITIES.SERVER_START]: 'Start',
  [CAPABILITIES.SERVER_STOP]: 'Stop',
  [CAPABILITIES.SERVER_RESTART]: 'Restart',
  [CAPABILITIES.SERVER_KILL]: 'Force kill',
  [CAPABILITIES.CONSOLE_VIEW]: 'Console view',
  [CAPABILITIES.CONSOLE_COMMAND]: 'Console commands',
  [CAPABILITIES.SERVER_MANAGE]: 'Servers',
  [CAPABILITIES.SOFTWARE_MANAGE]: 'Software',
  [CAPABILITIES.PROPERTIES_MANAGE]: 'Properties',
  [CAPABILITIES.WHITELIST_MANAGE]: 'Whitelist',
  [CAPABILITIES.PLUGINS_MANAGE]: 'Plugins',
  [CAPABILITIES.FILES_MANAGE]: 'Files',
  [CAPABILITIES.BACKUPS_MANAGE]: 'Backups',
  [CAPABILITIES.NETWORK_MANAGE]: 'Network',
  [CAPABILITIES.ADMINS_MANAGE]: 'Admins',
  [CAPABILITIES.SECURITY_VIEW]: 'Security',
  [CAPABILITIES.SETTINGS_MANAGE]: 'Settings',
  [CAPABILITIES.TIMEZONE_MANAGE]: 'Timezone',
};
const themes = [
  { key: 'nexus', name: 'Plain · Nexus Mint', mode: 'plain' },
  { key: 'ember', name: 'Plain · Ember Arena', mode: 'plain' },
  { key: 'ocean', name: 'Plain · Ocean Neon', mode: 'plain' },
  { key: 'violet', name: 'Plain · Violet Pulse', mode: 'plain' },
  { key: 'gold', name: 'Plain · Gold Rush', mode: 'plain' },
  { key: 'cyber', name: 'Plain · Cyber Grid', mode: 'plain' },
  { key: 'crimson', name: 'Plain · Crimson Night', mode: 'plain' },
  { key: 'forest', name: 'Plain · Emerald Forest', mode: 'plain' },
  { key: 'ice', name: 'Plain · Ice Prism', mode: 'plain' },
  { key: 'candy', name: 'Plain · Candy Pop', mode: 'plain' },
  { key: 'volt', name: 'Plain - Neon Volt', mode: 'plain' },
  { key: 'aurora', name: 'Plain - Aurora Glass', mode: 'plain' },
  { key: 'lava', name: 'Plain - Lava Core', mode: 'plain' },
  { key: 'berry', name: 'Plain - Berry Blast', mode: 'plain' },
  { key: 'matrix', name: 'Plain - Matrix Lime', mode: 'plain' },
  { key: 'black', name: 'Plain - Blackhole Glow', mode: 'plain' },
  { key: 'forge-ui', name: 'Plain - Forge Geometry', mode: 'plain' },
  { key: 'quantum-city', name: 'Advanced - Quantum City', mode: 'advanced' },
  { key: 'holo-forge', name: 'Advanced - Holographic Forge', mode: 'advanced' },
  { key: 'void-architect', name: 'Advanced - Void Architect', mode: 'advanced' },
  { key: 'solar-command', name: 'Advanced - Solar Command', mode: 'advanced' },
  { key: 'blackhole-pic', name: 'blackhole', mode: 'picture' },
  { key: 'whitehole-pic', name: 'whitehole', mode: 'picture' },
  { key: 'moon-pic', name: 'moon', mode: 'picture' },
  { key: 'earth-pic', name: 'earth', mode: 'picture' },
  { key: 'nether-pic', name: 'nether', mode: 'picture' },
  { key: 'end-pic', name: 'end', mode: 'picture' },
  { key: 'minecraft-pic', name: 'minecraft', mode: 'picture' },
  { key: 'saturn-pic', name: 'saturn', mode: 'picture' },
  { key: 'starfall-pic', name: 'starfall', mode: 'picture' },
  { key: 'cyberpunk-pic', name: 'cyberpunk', mode: 'picture' },
];

const viewTitles = {
  dashboard: ['Dashboard', 'Servers'],
  servers: ['Servers', 'Specific Servers'],
  console: ['Server', 'Console'],
  files: ['Server', 'File Manager'],
  templates: ['Templates', 'One-click Setup'],
  software: ['Server', 'Software Installer'],
  properties: ['Server', 'Server Properties'],
  whitelist: ['Server', 'Whitelist'],
  plugins: ['Server', 'Plugins and Packs'],
  backups: ['Safety', 'Backups'],
  network: ['Host', 'Network'],
  allocations: ['Host', 'Port Allocations'],
  databases: ['Host', 'Databases'],
  tebex: ['Store', 'Tebex Ranks'],
  admins: ['Owner', 'Admin Access'],
  security: ['Security', 'Health, Audit and Repairs'],
  ai: ['Server', 'AI Chat'],
  settings: ['Panel', 'Settings'],
};
const viewAccess = {
  dashboard: { keys: [], level: 'VIEW_ONLY' },
  servers: { keys: [CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART, CAPABILITIES.SERVER_KILL, CAPABILITIES.SERVER_MANAGE], level: 'POWER_SERVERS' },
  console: { keys: [CAPABILITIES.CONSOLE_VIEW, CAPABILITIES.CONSOLE_COMMAND], level: 'VIEW_CONSOLE' },
  files: { keys: [CAPABILITIES.FILES_MANAGE], level: 'MANAGE_FILES' },
  templates: { keys: [CAPABILITIES.SERVER_MANAGE], level: 'MANAGE_SERVERS' },
  software: { keys: [CAPABILITIES.SOFTWARE_MANAGE], level: 'MANAGE_SERVERS' },
  properties: { keys: [CAPABILITIES.PROPERTIES_MANAGE], level: 'MANAGE_SERVERS' },
  whitelist: { keys: [CAPABILITIES.WHITELIST_MANAGE], level: 'MANAGE_SERVERS' },
  plugins: { keys: [CAPABILITIES.PLUGINS_MANAGE], level: 'MANAGE_FILES' },
  backups: { keys: [CAPABILITIES.BACKUPS_MANAGE], level: 'MANAGE_FILES' },
  network: { keys: [CAPABILITIES.NETWORK_MANAGE], level: 'MANAGE_SERVERS' },
  allocations: { keys: [CAPABILITIES.NETWORK_MANAGE], level: 'MANAGE_SERVERS' },
  databases: { keys: [CAPABILITIES.SERVER_MANAGE], level: 'MANAGE_SERVERS' },
  tebex: { keys: [CAPABILITIES.SERVER_MANAGE], level: 'MANAGE_SERVERS' },
  admins: { keys: [CAPABILITIES.ADMINS_MANAGE], level: 'MANAGE_ADMINS' },
  security: { keys: [CAPABILITIES.SECURITY_VIEW], level: 'MANAGE_ADMINS' },
  ai: { keys: [], level: 'VIEW_ONLY' },
  settings: { keys: [CAPABILITIES.SETTINGS_MANAGE, CAPABILITIES.TIMEZONE_MANAGE], level: 'MANAGE_ADMINS' },
};
const defaultNavOrder = Object.keys(viewTitles);

function loadUiPreferences() {
  const defaults = {
    navOrder: [],
    actionPriority: ['start-server', 'stop-server', 'restart-server', 'open-console', 'file-upload', 'manual-backup', 'fix-server', 'kill-server', 'delete-server'],
    buttonLayout: {},
    buttonWidths: {},
    buttonPositions: {},
    componentLayout: {},
    componentWidths: {},
    componentPositions: {},
    compact: false,
    reducedMotion: false,
    liveRefresh: true,
    buttonShape: 'soft',
    buttonSize: 'medium',
    sidebarWidth: 270,
    fontScale: 100,
    accentHue: 155,
    surfaceOpacity: 86,
    contentWidth: 1600,
    rowGap: 12,
    borderWidth: 1,
    shadowStrength: 35,
    navFontSize: 14,
    buttonGap: 8,
    cardRadius: 8,
    inputRadius: 7,
    sidebarOpacity: 98,
    backdropBlur: 18,
    lineHeight: 150,
    consoleFontSize: 13,
    animationSpeed: 100,
    toolbarScale: 100,
    stickyTopbar: true,
    showQuickStats: true,
    showEyebrows: true,
    uppercaseButtons: false,
    highContrast: false,
    focusBoost: true,
    denseForms: false,
  };
  try {
    const saved = safeJsonParse(localStorage.getItem(UI_PREFERENCES_KEY), null);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaults;
    // Only accept values with the expected type; a corrupted key falls back to
    // the default instead of poisoning the layout pipeline later.
    const objectField = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
    const numberField = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
    const boolField = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
    return {
      ...defaults,
      ...Object.fromEntries(Object.entries(saved).filter(([, value]) => value !== undefined && value !== null)),
      navOrder: Array.isArray(saved.navOrder) ? saved.navOrder.map(String) : [],
      actionPriority: Array.isArray(saved.actionPriority) ? saved.actionPriority.map(String) : defaults.actionPriority,
      buttonLayout: objectField(saved.buttonLayout),
      buttonWidths: objectField(saved.buttonWidths),
      buttonPositions: objectField(saved.buttonPositions),
      componentLayout: objectField(saved.componentLayout),
      componentWidths: objectField(saved.componentWidths),
      componentPositions: objectField(saved.componentPositions),
      compact: boolField(saved.compact, defaults.compact),
      reducedMotion: boolField(saved.reducedMotion, defaults.reducedMotion),
      liveRefresh: boolField(saved.liveRefresh, defaults.liveRefresh),
      stickyTopbar: boolField(saved.stickyTopbar, defaults.stickyTopbar),
      showQuickStats: boolField(saved.showQuickStats, defaults.showQuickStats),
      showEyebrows: boolField(saved.showEyebrows, defaults.showEyebrows),
      uppercaseButtons: boolField(saved.uppercaseButtons, defaults.uppercaseButtons),
      highContrast: boolField(saved.highContrast, defaults.highContrast),
      focusBoost: boolField(saved.focusBoost, defaults.focusBoost),
      denseForms: boolField(saved.denseForms, defaults.denseForms),
      sidebarWidth: numberField(saved.sidebarWidth, defaults.sidebarWidth),
      fontScale: numberField(saved.fontScale, defaults.fontScale),
      accentHue: numberField(saved.accentHue, defaults.accentHue),
      surfaceOpacity: numberField(saved.surfaceOpacity, defaults.surfaceOpacity),
      contentWidth: numberField(saved.contentWidth, defaults.contentWidth),
      rowGap: numberField(saved.rowGap, defaults.rowGap),
      borderWidth: numberField(saved.borderWidth, defaults.borderWidth),
      shadowStrength: numberField(saved.shadowStrength, defaults.shadowStrength),
      navFontSize: numberField(saved.navFontSize, defaults.navFontSize),
      buttonGap: numberField(saved.buttonGap, defaults.buttonGap),
      cardRadius: numberField(saved.cardRadius, defaults.cardRadius),
      inputRadius: numberField(saved.inputRadius, defaults.inputRadius),
      sidebarOpacity: numberField(saved.sidebarOpacity, defaults.sidebarOpacity),
      backdropBlur: numberField(saved.backdropBlur, defaults.backdropBlur),
      lineHeight: numberField(saved.lineHeight, defaults.lineHeight),
      consoleFontSize: numberField(saved.consoleFontSize, defaults.consoleFontSize),
      animationSpeed: numberField(saved.animationSpeed, defaults.animationSpeed),
      toolbarScale: numberField(saved.toolbarScale, defaults.toolbarScale),
      buttonShape: ['soft', 'round', 'square'].includes(saved.buttonShape) ? saved.buttonShape : defaults.buttonShape,
      buttonSize: ['small', 'medium', 'large'].includes(saved.buttonSize) ? saved.buttonSize : defaults.buttonSize,
    };
  } catch {
    return defaults;
  }
}

function applyUiPreferences(preferences = uiPreferences) {
  const shellScroll = currentShellScroll();
  document.body.dataset.density = preferences.compact ? 'compact' : 'comfortable';
  document.body.dataset.reducedMotion = preferences.reducedMotion ? 'true' : 'false';
  document.body.dataset.buttonShape = preferences.buttonShape;
  document.body.dataset.buttonSize = preferences.buttonSize;
  document.body.dataset.highContrast = preferences.highContrast ? 'true' : 'false';
  document.body.dataset.uppercaseButtons = preferences.uppercaseButtons ? 'true' : 'false';
  document.body.dataset.denseForms = preferences.denseForms ? 'true' : 'false';
  document.body.dataset.hideQuickStats = preferences.showQuickStats ? 'false' : 'true';
  document.body.dataset.hideEyebrows = preferences.showEyebrows ? 'false' : 'true';
  document.body.dataset.stickyTopbar = preferences.stickyTopbar ? 'true' : 'false';
  document.body.dataset.focusBoost = preferences.focusBoost ? 'true' : 'false';
  document.documentElement.style.setProperty('--alpha-sidebar-width', `${Number(preferences.sidebarWidth)}px`);
  document.documentElement.style.setProperty('--alpha-font-scale', `${Number(preferences.fontScale) / 100}`);
  document.documentElement.style.setProperty('--alpha-accent-hue', Number(preferences.accentHue));
  document.documentElement.style.setProperty('--alpha-surface-opacity', `${Number(preferences.surfaceOpacity)}%`);
  document.documentElement.style.setProperty('--alpha-content-width', `${Number(preferences.contentWidth)}px`);
  document.documentElement.style.setProperty('--alpha-row-gap', `${Number(preferences.rowGap)}px`);
  document.documentElement.style.setProperty('--alpha-border-width', `${Number(preferences.borderWidth)}px`);
  document.documentElement.style.setProperty('--alpha-shadow-strength', Number(preferences.shadowStrength) / 100);
  document.documentElement.style.setProperty('--alpha-nav-font-size', `${Number(preferences.navFontSize)}px`);
  document.documentElement.style.setProperty('--alpha-button-gap', `${Number(preferences.buttonGap)}px`);
  document.documentElement.style.setProperty('--alpha-card-radius', `${Number(preferences.cardRadius)}px`);
  document.documentElement.style.setProperty('--alpha-input-radius', `${Number(preferences.inputRadius)}px`);
  document.documentElement.style.setProperty('--alpha-sidebar-opacity', `${Number(preferences.sidebarOpacity)}%`);
  document.documentElement.style.setProperty('--alpha-backdrop-blur', `${Number(preferences.backdropBlur)}px`);
  document.documentElement.style.setProperty('--alpha-line-height', Number(preferences.lineHeight) / 100);
  document.documentElement.style.setProperty('--alpha-console-font-size', `${Number(preferences.consoleFontSize)}px`);
  document.documentElement.style.setProperty('--alpha-animation-speed', `${Number(preferences.animationSpeed)}ms`);
  document.documentElement.style.setProperty('--alpha-toolbar-scale', Number(preferences.toolbarScale) / 100);
  const nav = document.querySelector('.nav-list');
  if (!nav) return;
  const buttons = new Map([...nav.querySelectorAll('[data-view]')].map((button) => [button.dataset.view, button]));
  const order = [...preferences.navOrder, ...defaultNavOrder].filter((key, index, list) => buttons.has(key) && list.indexOf(key) === index);
  const currentOrder = [...nav.querySelectorAll('[data-view]')].map((button) => button.dataset.view).join('|');
  if (currentOrder !== order.join('|')) {
    for (const key of order) nav.appendChild(buttons.get(key));
  }
  const priority = new Map((preferences.actionPriority || []).map((action, index) => [action, index]));
  document.querySelectorAll('.server-actions [data-action], .file-toolbar [data-action], .row-actions [data-action]').forEach((button) => {
    button.style.order = String(priority.has(button.dataset.action) ? priority.get(button.dataset.action) : priority.size + 100);
  });
  applyButtonLayout(preferences);
  applyComponentLayout(preferences);
  restoreLayoutSelection();
  restoreShellScrollSoon(shellScroll);
}

function reapplyDynamicLayout() {
  const preferences = layoutEditor.active ? alphaDraft : uiPreferences;
  const customized = layoutEditor.active
    || Object.keys(preferences.buttonLayout || {}).length
    || Object.keys(preferences.buttonPositions || {}).length
    || Object.keys(preferences.componentLayout || {}).length
    || Object.keys(preferences.componentPositions || {}).length;
  if (!customized) return;
  applyButtonLayout(preferences);
  applyComponentLayout(preferences);
  restoreLayoutSelection();
}

function layoutRegionElements() {
  const parents = new Set();
  for (const button of document.querySelectorAll('button, .button-link')) {
    if (
      button.closest('.alpha-lab')
      || button.closest('#layoutEditorBar')
      || button.closest('#powerPalette')
      || button.closest('[hidden]')
    ) continue;
    if (button.parentElement) parents.add(button.parentElement);
  }
  return [...parents];
}

function stableClassName(element) {
  return [...element.classList]
    .filter((name) => !name.startsWith('is-') && !name.startsWith('has-'))
    .slice(0, 2)
    .join('.');
}

function regionBaseName(region) {
  if (region.classList.contains('nav-list')) return 'navigation';
  if (region.id) return `${state.activeView}:id:${region.id}`;
  const identity = `${region.tagName.toLowerCase()}.${stableClassName(region) || 'plain'}`;
  const peers = layoutRegionElements().filter((item) => (
    !item.id
    && `${item.tagName.toLowerCase()}.${stableClassName(item) || 'plain'}` === identity
  ));
  return `${state.activeView}:${identity}:${Math.max(0, peers.indexOf(region))}`;
}

function buttonBaseKey(button) {
  if (button.dataset.view) return `view:${button.dataset.view}`;
  if (button.dataset.action) {
    const qualifier = button.dataset.softwareKey
      || button.dataset.templateKey
      || button.dataset.filePath
      || button.dataset.serverId
      || '';
    return `action:${button.dataset.action}:${qualifier}`;
  }
  if (button.id) return `id:${button.id}`;
  return `label:${String(button.textContent || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

function prepareLayoutRegions() {
  for (const region of layoutRegionElements()) {
    const regionKey = regionBaseName(region);
    region.dataset.uiRegion = regionKey;
    const seen = new Map();
    for (const button of region.querySelectorAll(':scope > button, :scope > .button-link')) {
      const base = buttonBaseKey(button);
      const occurrence = seen.get(base) || 0;
      seen.set(base, occurrence + 1);
      button.dataset.uiButtonKey = `${base}#${occurrence}`;
    }
  }
}

function reorderInExistingSlots(parent, currentElements, desiredElements) {
  if (currentElements.length < 2 || desiredElements.length !== currentElements.length) return;
  const markers = currentElements.map((element) => {
    const marker = document.createComment('nexus-layout-slot');
    parent.insertBefore(marker, element);
    return marker;
  });
  desiredElements.forEach((element, index) => parent.insertBefore(element, markers[index]));
  markers.forEach((marker) => marker.remove());
}

function applyButtonLayout(preferences = uiPreferences) {
  prepareLayoutRegions();
  for (const region of layoutRegionElements()) {
    const savedOrder = preferences.buttonLayout?.[region.dataset.uiRegion];
    const buttons = [...region.querySelectorAll(':scope > button, :scope > .button-link')];
    const byKey = new Map(buttons.map((button) => [button.dataset.uiButtonKey, button]));
    if (Array.isArray(savedOrder)) {
      const desired = [
        ...savedOrder.map((key) => byKey.get(key)).filter(Boolean),
        ...buttons.filter((button) => !savedOrder.includes(button.dataset.uiButtonKey)),
      ];
      reorderInExistingSlots(region, buttons, desired);
    }
    for (const button of buttons) {
      const fullKey = `${region.dataset.uiRegion}/${button.dataset.uiButtonKey}`;
      const width = preferences.buttonWidths?.[fullKey] || 'auto';
      button.dataset.uiWidth = width;
      if (preferences.buttonLayout?.[region.dataset.uiRegion]) button.style.order = '';
      button.draggable = layoutEditor.active;
      applyStoredPosition(button, preferences.buttonPositions?.[fullKey]);
    }
  }
}

function captureButtonLayout() {
  prepareLayoutRegions();
  const buttonLayout = { ...(alphaDraft.buttonLayout || {}) };
  for (const region of layoutRegionElements()) {
    buttonLayout[region.dataset.uiRegion] = [...region.querySelectorAll(':scope > button, :scope > .button-link')]
      .map((button) => button.dataset.uiButtonKey);
  }
  alphaDraft = { ...alphaDraft, buttonLayout };
}

const COMPONENT_SELECTOR = [
  '.surface',
  '.tool-surface',
  'form',
  'article',
  '[class*="-card"]',
  'form > label',
  'form > input',
  'form > select',
  'form > textarea',
  '.section-head',
  '.settings-group',
  '.upload-panel',
  '.public-help-grid',
  '.nexu-details',
  '.server-card',
  '.server-row-card',
  '.software-card',
  '.template-card',
  '.plugin-row',
  '.user-row',
  '.file-row',
  '.upload-session-row',
  '.backup-settings',
  '.console-metrics',
  '.server-actions',
  '.file-toolbar',
  '.console-box',
  '.command-row',
  '.field-grid',
  '.option-grid',
  '.plugin-list',
  '.server-grid',
  '.server-rows-list',
  '.software-grid',
  '.template-grid',
  '.modrinth-grid',
  '.audit-row',
  '.stat-row',
  '.status-row',
  '.quick-stats > article',
  '.promise-strip > article',
  '.settings-form > label',
  '.settings-form > .settings-group',
  '.server-config-form > label',
  '.admin-form > input',
  '.admin-form > select',
  '.admin-form > label',
].join(',');

function componentElements() {
  return [...document.querySelectorAll(COMPONENT_SELECTOR)].filter((component) => (
    (!component.closest('.alpha-lab') || component.classList.contains('alpha-lab'))
    && !component.closest('#layoutEditorBar')
    && !component.closest('#powerPalette')
    && !component.closest('[hidden]')
    && component !== document.querySelector('.panel-shell')
    && component !== document.querySelector('.workspace')
    && component !== document.querySelector('.sidebar')
  ));
}

function componentZoneElements() {
  return [...new Set(componentElements().map((component) => component.parentElement).filter(Boolean))];
}

function componentZoneKey(zone) {
  if (zone.id) return `${state.activeView}:id:${zone.id}`;
  if (zone.classList.contains('quick-stats')) return 'global:quick-stats';
  const identity = `${zone.tagName.toLowerCase()}.${stableClassName(zone) || 'plain'}`;
  const peers = componentZoneElements().filter((item) => (
    !item.id
    && `${item.tagName.toLowerCase()}.${stableClassName(item) || 'plain'}` === identity
  ));
  return `${state.activeView}:${identity}:${Math.max(0, peers.indexOf(zone))}`;
}

function componentBaseKey(component) {
  if (component.id) return `id:${component.id}`;
  if (component.dataset.layoutKey) return `layout:${component.dataset.layoutKey}`;
  for (const key of ['serverId', 'softwareKey', 'templateKey', 'pluginId', 'userId', 'requestId', 'uploadPath']) {
    if (component.dataset[key]) return `${key}:${component.dataset[key]}`;
  }
  const field = component.matches('input, select, label')
    ? (component.name || component.querySelector?.('input,select,textarea')?.name || '')
    : '';
  if (field) return `field:${field}`;
  const label = component.getAttribute('aria-label')
    || component.querySelector?.('.property-name,h1,h2,h3')?.textContent
    || '';
  const cleanLabel = String(label).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const className = stableClassName(component) || component.tagName.toLowerCase();
  return `${className}:${cleanLabel}`;
}

function prepareComponentLayout() {
  for (const zone of componentZoneElements()) {
    zone.dataset.uiComponentZone = componentZoneKey(zone);
    const seen = new Map();
    const directComponents = componentElements().filter((component) => component.parentElement === zone);
    for (const component of directComponents) {
      const base = componentBaseKey(component);
      const occurrence = seen.get(base) || 0;
      seen.set(base, occurrence + 1);
      component.dataset.uiComponentKey = `${base}#${occurrence}`;
    }
  }
}

function applyComponentLayout(preferences = uiPreferences) {
  prepareComponentLayout();
  for (const zone of componentZoneElements()) {
    const zoneKey = zone.dataset.uiComponentZone;
    const components = componentElements().filter((component) => component.parentElement === zone);
    const byKey = new Map(components.map((component) => [component.dataset.uiComponentKey, component]));
    const savedOrder = preferences.componentLayout?.[zoneKey];
    if (Array.isArray(savedOrder)) {
      const desired = [
        ...savedOrder.map((key) => byKey.get(key)).filter(Boolean),
        ...components.filter((component) => !savedOrder.includes(component.dataset.uiComponentKey)),
      ];
      reorderInExistingSlots(zone, components, desired);
    }
    for (const component of components) {
      const fullKey = `${zoneKey}/${component.dataset.uiComponentKey}`;
      component.dataset.uiComponentWidth = preferences.componentWidths?.[fullKey] || 'auto';
      applyStoredPosition(component, preferences.componentPositions?.[fullKey]);
    }
  }
}

function captureComponentLayout() {
  prepareComponentLayout();
  const componentLayout = { ...(alphaDraft.componentLayout || {}) };
  for (const zone of componentZoneElements()) {
    componentLayout[zone.dataset.uiComponentZone] = componentElements()
      .filter((component) => component.parentElement === zone)
      .map((component) => component.dataset.uiComponentKey);
  }
  alphaDraft = { ...alphaDraft, componentLayout };
}

function positionBreakpoint() {
  return window.innerWidth <= 760 ? 'mobile' : 'desktop';
}

function cleanPosition(position) {
  return {
    x: Number.isFinite(Number(position?.x)) ? Math.round(Number(position.x)) : 0,
    y: Number.isFinite(Number(position?.y)) ? Math.round(Number(position.y)) : 0,
    z: Number.isFinite(Number(position?.z)) ? Math.max(0, Math.min(50, Math.round(Number(position.z)))) : 0,
  };
}

function applyStoredPosition(element, positions) {
  const position = cleanPosition(positions?.[positionBreakpoint()]);
  element.style.setProperty('--ui-position-x', `${position.x}px`);
  element.style.setProperty('--ui-position-y', `${position.y}px`);
  element.style.setProperty('--ui-position-z', String(position.z));
  element.dataset.uiPositioned = position.x || position.y || position.z ? 'true' : 'false';
}

function selectedPosition() {
  if (!layoutEditor.selectedKey || !layoutEditor.selectedType) return cleanPosition();
  const positions = layoutEditor.selectedType === 'component'
    ? alphaDraft.componentPositions
    : alphaDraft.buttonPositions;
  return cleanPosition(positions?.[layoutEditor.selectedKey]?.[positionBreakpoint()]);
}

function selectedLayoutItem() {
  if (!layoutEditor.selectedKey || !layoutEditor.selectedType) return null;
  return layoutItemByKey(layoutEditor.selectedType, layoutEditor.selectedKey);
}

function layoutItemByKey(type, key) {
  if (type === 'component') {
    return [...document.querySelectorAll('[data-ui-component-key]')].find((component) => {
      const zone = component.parentElement?.closest('[data-ui-component-zone]');
      return zone && `${zone.dataset.uiComponentZone}/${component.dataset.uiComponentKey}` === key;
    }) || null;
  }
  return [...document.querySelectorAll('[data-ui-region] [data-ui-button-key]')].find((button) => (
    `${button.closest('[data-ui-region]').dataset.uiRegion}/${button.dataset.uiButtonKey}` === key
  )) || null;
}

function layoutZoneFor(type, item) {
  if (!item) return null;
  return type === 'component'
    ? item.parentElement?.closest('[data-ui-component-zone]')
    : item.closest('[data-ui-region]');
}

function selectedLayoutZone(item = selectedLayoutItem()) {
  return layoutZoneFor(layoutEditor.selectedType, item);
}

function layoutItemKey(type, item, zone = layoutZoneFor(type, item)) {
  if (!item || !zone) return '';
  return type === 'component'
    ? `${zone.dataset.uiComponentZone}/${item.dataset.uiComponentKey}`
    : `${zone.dataset.uiRegion}/${item.dataset.uiButtonKey}`;
}

function restoreLayoutSelection() {
  if (!layoutEditor.active) return;
  document.querySelectorAll('.is-layout-selected').forEach((item) => item.classList.remove('is-layout-selected'));
  for (const entry of layoutEditor.selection) {
    layoutItemByKey(entry.type, entry.key)?.classList.add('is-layout-selected');
  }
}

function selectLayoutItem(type, key, { additive = false } = {}) {
  const exists = layoutEditor.selection.some((entry) => entry.type === type && entry.key === key);
  if (additive) {
    layoutEditor.selection = exists
      ? layoutEditor.selection.filter((entry) => entry.type !== type || entry.key !== key)
      : [...layoutEditor.selection, { type, key }];
  } else if (!exists || layoutEditor.selection.length <= 1) {
    layoutEditor.selection = [{ type, key }];
  }
  const primary = layoutEditor.selection.find((entry) => entry.type === type && entry.key === key)
    || layoutEditor.selection.at(-1);
  layoutEditor.selectedType = primary?.type || '';
  layoutEditor.selectedKey = primary?.key || '';
  restoreLayoutSelection();
  renderLayoutEditorBar();
  return exists && additive ? null : layoutItemByKey(type, key);
}

function selectedLayoutEntries({ sameZone = false } = {}) {
  const entries = layoutEditor.selection.map((entry) => {
    const item = layoutItemByKey(entry.type, entry.key);
    return item ? { ...entry, item, zone: layoutZoneFor(entry.type, item) } : null;
  }).filter((entry) => entry?.zone);
  if (!sameZone || entries.length < 2) return entries;
  const primary = entries.find((entry) => (
    entry.type === layoutEditor.selectedType && entry.key === layoutEditor.selectedKey
  )) || entries.at(-1);
  return entries.filter((entry) => entry.type === primary.type && entry.zone === primary.zone);
}

function layoutPositionFor(entry) {
  const store = entry.type === 'component' ? alphaDraft.componentPositions : alphaDraft.buttonPositions;
  return cleanPosition(store?.[entry.key]?.[positionBreakpoint()]);
}

function constrainPosition(item, zone, desired, current = selectedPosition()) {
  if (!item || !zone) return cleanPosition(desired);
  const rect = item.getBoundingClientRect();
  const zoneRect = zone.getBoundingClientRect();
  const origin = {
    left: rect.left - current.x,
    right: rect.right - current.x,
    top: rect.top - current.y,
    bottom: rect.bottom - current.y,
  };
  let minX = Math.ceil(zoneRect.left - origin.left);
  let maxX = Math.floor(zoneRect.right - origin.right);
  let minY = Math.ceil(zoneRect.top - origin.top);
  let maxY = Math.floor(zoneRect.bottom - origin.bottom);
  if (minX > maxX) minX = maxX = 0;
  if (minY > maxY) minY = maxY = 0;
  return {
    x: Math.max(minX, Math.min(maxX, Math.round(Number(desired.x) || 0))),
    y: Math.max(minY, Math.min(maxY, Math.round(Number(desired.y) || 0))),
    z: Math.max(0, Math.min(50, Math.round(Number(desired.z) || 0))),
  };
}

function updateSelectedPosition(nextPosition, { constrain = true } = {}) {
  const item = selectedLayoutItem();
  const zone = selectedLayoutZone(item);
  if (!item || !zone) return null;
  return updateLayoutItemPosition({
    type: layoutEditor.selectedType,
    key: layoutEditor.selectedKey,
    item,
    zone,
  }, nextPosition, { constrain });
}

function updateLayoutItemPosition(entry, nextPosition, { constrain = true } = {}) {
  const { type, key, item, zone } = entry;
  if (!item || !zone) return null;
  const current = layoutPositionFor(entry);
  const next = constrain ? constrainPosition(item, zone, nextPosition, current) : cleanPosition(nextPosition);
  const storeKey = type === 'component' ? 'componentPositions' : 'buttonPositions';
  const store = alphaDraft[storeKey] || {};
  alphaDraft = {
    ...alphaDraft,
    [storeKey]: {
      ...store,
      [key]: {
        ...(store[key] || {}),
        [positionBreakpoint()]: next,
      },
    },
  };
  applyStoredPosition(item, alphaDraft[storeKey][key]);
  if (key === layoutEditor.selectedKey && type === layoutEditor.selectedType) updatePrecisionControls(next);
  return next;
}

function updatePrecisionControls(position = selectedPosition()) {
  const bar = document.querySelector('#layoutEditorBar');
  if (!bar) return;
  const x = bar.querySelector('[data-layout-coordinate="x"]');
  const y = bar.querySelector('[data-layout-coordinate="y"]');
  if (x) x.value = position.x;
  if (y) y.value = position.y;
  const count = bar.querySelector('[data-layout-selection-count]');
  if (count) count.textContent = `${layoutEditor.selection.length} selected`;
}

function alignSelectedItems(alignment) {
  const entries = selectedLayoutEntries({ sameZone: true });
  if (!entries.length) return 0;
  if (entries.length === 1) {
    const [{ item, zone }] = entries;
    const current = selectedPosition();
    const rect = item.getBoundingClientRect();
    const zoneRect = zone.getBoundingClientRect();
    const origin = {
      left: rect.left - current.x,
      top: rect.top - current.y,
      width: rect.width,
      height: rect.height,
    };
    const next = { ...current };
    if (alignment === 'left') next.x = Math.round(zoneRect.left - origin.left);
    if (alignment === 'center') next.x = Math.round(zoneRect.left + (zoneRect.width - origin.width) / 2 - origin.left);
    if (alignment === 'right') next.x = Math.round(zoneRect.right - (origin.left + origin.width));
    if (alignment === 'top') next.y = Math.round(zoneRect.top - origin.top);
    if (alignment === 'middle') next.y = Math.round(zoneRect.top + (zoneRect.height - origin.height) / 2 - origin.top);
    if (alignment === 'bottom') next.y = Math.round(zoneRect.bottom - (origin.top + origin.height));
    updateSelectedPosition(next);
    return 1;
  }

  const measured = entries.map((entry) => ({
    ...entry,
    position: layoutPositionFor(entry),
    rect: entry.item.getBoundingClientRect(),
  }));
  const bounds = {
    left: Math.min(...measured.map((entry) => entry.rect.left)),
    right: Math.max(...measured.map((entry) => entry.rect.right)),
    top: Math.min(...measured.map((entry) => entry.rect.top)),
    bottom: Math.max(...measured.map((entry) => entry.rect.bottom)),
  };
  if (alignment === 'distribute-horizontal' && measured.length >= 3) {
    const ordered = [...measured].sort((a, b) => a.rect.left - b.rect.left);
    const width = ordered.reduce((sum, entry) => sum + entry.rect.width, 0);
    const gap = (bounds.right - bounds.left - width) / (ordered.length - 1);
    let cursor = bounds.left;
    for (const entry of ordered) {
      updateLayoutItemPosition(entry, { ...entry.position, x: entry.position.x + cursor - entry.rect.left });
      cursor += entry.rect.width + gap;
    }
    return measured.length;
  }
  if (alignment === 'distribute-vertical' && measured.length >= 3) {
    const ordered = [...measured].sort((a, b) => a.rect.top - b.rect.top);
    const height = ordered.reduce((sum, entry) => sum + entry.rect.height, 0);
    const gap = (bounds.bottom - bounds.top - height) / (ordered.length - 1);
    let cursor = bounds.top;
    for (const entry of ordered) {
      updateLayoutItemPosition(entry, { ...entry.position, y: entry.position.y + cursor - entry.rect.top });
      cursor += entry.rect.height + gap;
    }
    return measured.length;
  }
  for (const entry of measured) {
    const next = { ...entry.position };
    if (alignment === 'left') next.x += bounds.left - entry.rect.left;
    if (alignment === 'center') next.x += ((bounds.left + bounds.right) / 2) - (entry.rect.left + entry.rect.width / 2);
    if (alignment === 'right') next.x += bounds.right - entry.rect.right;
    if (alignment === 'top') next.y += bounds.top - entry.rect.top;
    if (alignment === 'middle') next.y += ((bounds.top + bounds.bottom) / 2) - (entry.rect.top + entry.rect.height / 2);
    if (alignment === 'bottom') next.y += bounds.bottom - entry.rect.bottom;
    updateLayoutItemPosition(entry, next);
  }
  return measured.length;
}

function rememberLayoutMutation(before) {
  if (!before || JSON.stringify(before) === JSON.stringify(alphaDraft)) return false;
  layoutEditor.undo.push(before);
  if (layoutEditor.undo.length > 100) layoutEditor.undo.shift();
  layoutEditor.redo.length = 0;
  renderLayoutEditorBar();
  restoreLayoutSelection();
  return true;
}

function restoreLayoutDraft(next) {
  alphaDraft = structuredClone(next);
  applyUiPreferences(alphaDraft);
  restoreLayoutSelection();
  renderLayoutEditorBar();
}

function undoLayoutMutation() {
  if (!layoutEditor.undo.length) return false;
  layoutEditor.redo.push(structuredClone(alphaDraft));
  restoreLayoutDraft(layoutEditor.undo.pop());
  return true;
}

function redoLayoutMutation() {
  if (!layoutEditor.redo.length) return false;
  layoutEditor.undo.push(structuredClone(alphaDraft));
  restoreLayoutDraft(layoutEditor.redo.pop());
  return true;
}

function decodeBase64Utf8(value) {
  const compact = value.replace(/\s+/g, '').replaceAll('-', '+').replaceAll('_', '/');
  if (!compact || compact.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    throw new Error('Layout code is not valid Base64.');
  }
  const binary = atob(compact.padEnd(Math.ceil(compact.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function parseLayoutPayload(value) {
  let payload;
  try {
    payload = JSON.parse(value);
  } catch {
    throw new Error('Unsupported layout code.');
  }
  if (!payload || ![1, 2].includes(payload.version) || !payload.preferences || typeof payload.preferences !== 'object' || Array.isArray(payload.preferences)) {
    throw new Error('Unsupported layout code.');
  }
  return payload.preferences;
}

function encodeLayoutCode(preferences = uiPreferences) {
  const payload = JSON.stringify({ version: 2, preferences });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return `NXUI2.${btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
}

function decodeLayoutCode(code) {
  let normalized = String(code || '').trim();
  normalized = normalized.replace(/^["'`]|["'`]$/g, '');
  if (normalized.startsWith('{')) return parseLayoutPayload(normalized);
  const compactInput = normalized.replace(/\s+/g, '');
  if (/^(?:NXUI[12][.:])?[A-Za-z0-9_+/-]{20,}={0,2}$/i.test(compactInput)) {
    normalized = compactInput.replace(/^NXUI[12][.:]/i, '');
  } else {
    const prefixed = normalized.match(/NXUI[12][.:]\s*([A-Za-z0-9_+/-]{20,}={0,2})/i);
    if (prefixed) {
      normalized = prefixed[1];
    } else {
      const candidates = [...normalized.matchAll(/[A-Za-z0-9_+/-]{20,}={0,2}/g)];
      if (candidates.length) normalized = candidates.at(-1)[0];
    }
  }
  try {
    return parseLayoutPayload(decodeBase64Utf8(normalized));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('Layout code contains invalid data.');
    throw error;
  }
}

function renderLayoutEditorBar() {
  document.querySelector('#layoutEditorBar')?.remove();
  if (!layoutEditor.active) return;
  const bar = document.createElement('aside');
  bar.id = 'layoutEditorBar';
  bar.className = 'layout-editor-bar';
  bar.setAttribute('aria-label', 'UI layout editor');
  const position = selectedPosition();
  bar.innerHTML = `
    <strong>UI Editor</strong>
    <span>${layoutEditor.precision ? 'Free move: drag precisely. Shift-click or Ctrl-click to select multiple items.' : 'Flow move: drag to swap item order.'} <b data-layout-selection-count>${layoutEditor.selection.length} selected</b></span>
    <button type="button" data-layout-command="mode-boxes" class="${layoutEditor.mode === 'boxes' ? '' : 'secondary'}" title="Move cards and panels">Boxes</button>
    <button type="button" data-layout-command="mode-buttons" class="${layoutEditor.mode === 'buttons' ? '' : 'secondary'}" title="Move command buttons">Buttons</button>
    <button type="button" data-layout-command="move-free" class="${layoutEditor.precision ? '' : 'secondary'}" title="Place items at exact coordinates">Free</button>
    <button type="button" data-layout-command="move-flow" class="${layoutEditor.precision ? 'secondary' : ''}" title="Reorder items in responsive flow">Flow</button>
    <label class="precision-coordinate" title="Horizontal offset">X <input type="number" step="1" value="${position.x}" data-layout-coordinate="x"></label>
    <label class="precision-coordinate" title="Vertical offset">Y <input type="number" step="1" value="${position.y}" data-layout-coordinate="y"></label>
    <label class="precision-snap" title="Mouse movement snap">Snap
      <select data-layout-snap>
        ${[1, 2, 4, 8, 16].map((value) => `<option value="${value}" ${layoutEditor.snap === value ? 'selected' : ''}>${value}px</option>`).join('')}
      </select>
    </label>
    <label class="precision-snap" title="Align inside the current UI container">Align
      <select data-layout-align>
        <option value="">Choose</option>
        <option value="left">Left</option>
        <option value="center">Center</option>
        <option value="right">Right</option>
        <option value="top">Top</option>
        <option value="middle">Middle</option>
        <option value="bottom">Bottom</option>
        <option value="distribute-horizontal">Distribute H</option>
        <option value="distribute-vertical">Distribute V</option>
      </select>
    </label>
    <button type="button" data-layout-command="front" title="Bring selected item above nearby items">Front</button>
    <button type="button" data-layout-command="reset-position" class="secondary" title="Reset selected item coordinates">Reset Pos</button>
    <button type="button" data-layout-command="width" title="Cycle selected box or button width">Width</button>
    <button type="button" data-layout-command="undo" title="Undo one editor action" ${layoutEditor.undo.length ? '' : 'disabled'}>Undo</button>
    <button type="button" data-layout-command="redo" title="Redo one editor action" ${layoutEditor.redo.length ? '' : 'disabled'}>Redo</button>
    <button type="button" data-layout-command="copy" title="Copy permanent UI code">Copy UI Code</button>
    <button type="button" data-layout-command="cancel" class="secondary">Cancel</button>
    <button type="button" data-layout-command="save">Save</button>
  `;
  document.body.appendChild(bar);
}

function setLayoutEditor(active) {
  layoutEditor.active = Boolean(active);
  layoutEditor.dragging = null;
  layoutEditor.pointerId = null;
  layoutEditor.selectedKey = '';
  layoutEditor.selectedType = '';
  layoutEditor.selection = [];
  layoutEditor.controlSnapshot = null;
  if (layoutEditor.active) {
    layoutEditor.undo = [];
    layoutEditor.redo = [];
  }
  document.body.dataset.uiEditing = layoutEditor.active ? 'true' : 'false';
  document.body.dataset.uiEditMode = layoutEditor.mode;
  document.body.dataset.uiMoveMode = layoutEditor.precision ? 'free' : 'flow';
  document.documentElement.style.setProperty('--ui-editor-grid', `${Math.max(8, layoutEditor.snap)}px`);
  applyUiPreferences(layoutEditor.active ? alphaDraft : uiPreferences);
  renderLayoutEditorBar();
  if (layoutEditor.active) showToast('UI Editor active. Drag highlighted boxes or switch to Buttons mode.');
}

function closePowerPalette() {
  document.querySelector('#powerPalette')?.remove();
}

function openPowerPalette() {
  closePowerPalette();
  const palette = document.createElement('div');
  palette.id = 'powerPalette';
  palette.className = 'power-palette-backdrop';
  palette.innerHTML = `
    <section class="power-palette" role="dialog" aria-modal="true" aria-label="Panel command palette">
      <input type="search" placeholder="Search views, servers, or actions" aria-label="Search panel commands" autofocus>
      <div class="power-palette-results"></div>
    </section>
  `;
  document.body.appendChild(palette);
  const input = palette.querySelector('input');
  const results = palette.querySelector('.power-palette-results');
  const render = () => {
    const query = input.value.trim().toLowerCase();
    const commands = [
      ...Object.entries(viewTitles)
        .filter(([key]) => canView(key))
        .map(([key, labels]) => ({ key: `view:${key}`, label: `Open ${labels[1]}`, type: 'View' })),
      ...state.servers.map((server) => ({ key: `server:${server.id}`, label: `Switch to ${server.name}`, type: server.status })),
      { key: 'utility:privacy', label: 'Toggle privacy shield', type: 'Utility' },
      { key: 'utility:snapshot', label: 'Copy live panel snapshot', type: 'Utility' },
    ].filter((item) => !query || `${item.label} ${item.type}`.toLowerCase().includes(query));
    results.innerHTML = commands.slice(0, 30).map((item, index) => `
      <button type="button" data-power-command="${escapeHtml(item.key)}" class="${index === 0 ? 'is-selected' : ''}">
        <span>${escapeHtml(item.label)}</span><small>${escapeHtml(item.type)}</small>
      </button>
    `).join('') || '<p class="empty-state">No matching command.</p>';
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    const buttons = [...results.querySelectorAll('button')];
    let index = buttons.findIndex((button) => button.classList.contains('is-selected'));
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      buttons[index]?.classList.remove('is-selected');
      index = (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[index]?.classList.add('is-selected');
      buttons[index]?.scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      buttons[Math.max(0, index)]?.click();
    }
  });
  render();
  input.focus();
}

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !elements.fileEditor?.hidden && state.activeView === 'files') {
    event.preventDefault();
    const find = document.querySelector('#fileEditorFind');
    find?.focus();
    find?.select();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    document.querySelector('#powerPalette') ? closePowerPalette() : openPowerPalette();
    return;
  }
  if (event.key === 'Escape') {
    closePowerPalette();
    closeFileContextMenu();
  }
  if (event.altKey && event.key.toLowerCase() === 's' && state.servers.length) {
    event.preventDefault();
    const index = state.servers.findIndex((server) => server.id === state.activeServerId);
    state.activeServerId = state.servers[(index + 1) % state.servers.length].id;
    renderServerSwitcher();
    renderActiveView();
  }
});

document.addEventListener('click', async (event) => {
  if (event.target.id === 'powerPalette') return closePowerPalette();
  const key = event.target.closest('[data-power-command]')?.dataset.powerCommand;
  if (!key) return;
  closePowerPalette();
  if (key.startsWith('view:')) return setView(key.slice(5));
  if (key.startsWith('server:')) {
    state.activeServerId = Number(key.slice(7));
    renderServerSwitcher();
    return renderActiveView();
  }
  if (key === 'utility:privacy') {
    document.body.dataset.privacyShield = document.body.dataset.privacyShield === 'true' ? 'false' : 'true';
    return showToast(document.body.dataset.privacyShield === 'true' ? 'Privacy shield enabled.' : 'Privacy shield disabled.');
  }
  if (key === 'utility:snapshot') {
    const snapshot = {
      generatedAt: new Date().toISOString(),
      activeView: state.activeView,
      servers: state.servers.map(({ id, name, status, type, port }) => ({ id, name, status, type, port })),
      health: state.health?.score ?? null,
    };
    await copyText(JSON.stringify(snapshot, null, 2));
    showToast('Live panel snapshot copied.');
  }
});

function commitUiPreferences(next) {
  uiHistory.push(structuredClone(uiPreferences));
  if (uiHistory.length > 30) uiHistory.shift();
  uiRedo.length = 0;
  uiPreferences = { ...uiPreferences, ...next };
  alphaDraft = structuredClone(uiPreferences);
  localStorage.setItem(UI_PREFERENCES_KEY, JSON.stringify(uiPreferences));
  applyUiPreferences();
  if (state.activeView === 'settings') renderSettings();
}

function alphaOption(value, current, label = value) {
  return `<option value="${escapeHtml(value)}" ${value === current ? 'selected' : ''}>${escapeHtml(label)}</option>`;
}

function showToast(message) {
  if (!elements.toast) return;
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, 3200);
}

ensureFileControls();

function initThemes() {
  if (elements.themeSelect) {
    const plain = themes.filter((theme) => theme.mode === 'plain');
    const picture = themes.filter((theme) => theme.mode === 'picture');
    const advanced = themes.filter((theme) => theme.mode === 'advanced');
    elements.themeSelect.innerHTML = `
      <optgroup label="Plain themes">${plain.map((theme) => `<option value="${theme.key}">${theme.name}</option>`).join('')}</optgroup>
      <optgroup label="Picture themes">${picture.map((theme) => `<option value="${theme.key}">${theme.name}</option>`).join('')}</optgroup>
      <optgroup label="Advanced themes">${advanced.map((theme) => `<option value="${theme.key}">${theme.name}</option>`).join('')}</optgroup>
    `;
    const savedTheme = localStorage.getItem('nexusTheme') || 'nexus';
    applyTheme(savedTheme);
    elements.themeSelect.value = themes.some((theme) => theme.key === savedTheme) ? savedTheme : 'nexus';
  }
  const savedLayout = localStorage.getItem('nexusLayout') === 'top' ? 'top' : 'sidebar';
  applyNavigationLayout(savedLayout);
  if (elements.layoutSelect) elements.layoutSelect.value = savedLayout;
}

function applyTheme(key) {
  const theme = themes.find((item) => item.key === key) || themes[0];
  document.body.dataset.theme = theme.key;
  document.body.dataset.themeMode = theme.mode;
}

function applyNavigationLayout(layout) {
  const selected = layout === 'top' ? 'top' : 'sidebar';
  document.body.dataset.navLayout = selected;
  if (elements.layoutSelect) elements.layoutSelect.value = selected;
}

const apiInFlight = new Map();
const apiCache = new Map();

function apiCacheKey(path, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  return ['GET', 'HEAD'].includes(method) ? `${method} ${path}` : '';
}

async function api(path, options = {}) {
  const { timeoutMs = 0, cacheTtlMs = 0, ...fetchOptions } = options;
  const method = String(fetchOptions.method || 'GET').toUpperCase();
  // Callers occasionally pass a plain object body; fetch would stringify that
  // to "[object Object]" and the JSON route would answer 400.
  if (fetchOptions.body && typeof fetchOptions.body === 'object'
    && typeof fetchOptions.body.pipe !== 'function'
    && !(fetchOptions.body instanceof Blob)
    && !(fetchOptions.body instanceof ArrayBuffer)
    && !(fetchOptions.body instanceof FormData)
    && !(fetchOptions.body instanceof URLSearchParams)) {
    fetchOptions.body = JSON.stringify(fetchOptions.body);
  }
  // Requests with a caller-owned signal must not share an in-flight fetch:
  // canceling an older search would also cancel a newer identical search.
  const key = fetchOptions.signal ? '' : apiCacheKey(path, options);
  if (key && cacheTtlMs > 0) {
    const cached = apiCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
  }
  if (key && apiInFlight.has(key)) return apiInFlight.get(key);

  const request = (async () => {
    let timeout = 0;
    let controller = null;
    let timedOut = false;
    let abortFromCaller = null;
    if (timeoutMs) {
      controller = new AbortController();
      if (fetchOptions.signal) {
        abortFromCaller = () => controller.abort();
        if (fetchOptions.signal.aborted) abortFromCaller();
        else fetchOptions.signal.addEventListener('abort', abortFromCaller, { once: true });
      }
      timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    }
    try {
      const headers = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? { 'X-NexusPanel-Request': '1' } : {}),
        ...(fetchOptions.headers || {}),
      };
      const response = await fetch(path, {
        cache: 'no-store',
        credentials: 'include',
        ...fetchOptions,
        headers,
        ...(controller ? { signal: controller.signal } : {}),
      });
      const raw = await response.text();
      let data = {};
      try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
      if (response.status === 401 && data.code === 'AUTH_REQUIRED') {
        closeConsoleStream();
        state.user = null;
        window.location.replace('/login.html?expired=1');
        const authError = new Error(data.error || 'Your session expired. Sign in again.');
        authError.code = 'AUTH_REQUIRED';
        throw authError;
      }
      if (!response.ok) {
        // Only server-provided, user-safe messages are surfaced. Raw response
        // bodies can contain stack traces or internal host details.
        const message = typeof data.error === 'string' && data.error.trim()
          ? data.error.trim().slice(0, 300)
          : `Request failed (${response.status}).`;
        const requestError = new Error(message);
        requestError.code = data.code || `HTTP_${response.status}`;
        requestError.status = response.status;
        throw requestError;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        for (const cacheKey of apiCache.keys()) {
          if (cacheKey.includes(path.split('/').slice(0, 4).join('/'))) apiCache.delete(cacheKey);
        }
      }
      if (key && cacheTtlMs > 0) apiCache.set(key, { data, expiresAt: Date.now() + Math.max(25, cacheTtlMs) });
      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        if (!timedOut && fetchOptions.signal) throw error;
        const timeoutError = new Error('Request timed out.');
        timeoutError.code = 'timeout';
        throw timeoutError;
      }
      throw error;
    } finally {
      if (timeout) window.clearTimeout(timeout);
      if (abortFromCaller) fetchOptions.signal.removeEventListener('abort', abortFromCaller);
    }
  })();
  if (key) apiInFlight.set(key, request);
  try { return await request; }
  finally { if (key && apiInFlight.get(key) === request) apiInFlight.delete(key); }
}

/** Drop cached GET responses, optionally only those whose key contains `prefix`. */
// eslint-disable-next-line no-unused-vars -- public helper for future callers
function invalidateApiCache(prefix = '') {
  for (const key of apiCache.keys()) if (!prefix || key.includes(prefix)) apiCache.delete(key);
}

/**
 * Consume a Server-Sent Events endpoint and dispatch named events to callbacks.
 * Used by the AI chat so reasoning, tool calls and text stream in live.
 */
async function apiText(path) {
  const response = await fetch(path, { cache: 'no-store', credentials: 'include', headers: { Accept: 'text/html' } });
  const body = await response.text();
  if (!response.ok) throw new Error(`Request failed (${response.status}).`);
  return body;
}

async function watchServerOperation(server, job, progressNode, onComplete = null, kind = 'files') {
  if (!job?.id) throw new Error('The operation did not return a tracking id.');
  const startedAt = Date.now();
  let completed = false;
  try {
  while (true) {
    const response = await api(`/api/servers/${server.id}/${kind === 'backup' ? 'backups/' : ''}operations/${encodeURIComponent(job.id)}`);
    const current = response.job;
    if (progressNode?.isConnected) {
      progressNode.hidden = false;
      const progress = progressNode.querySelector('progress');
      if (progress) progress.value = Number(current.progress || 0);
      const percent = progressNode.querySelector('[data-operation-percent]');
      if (percent) percent.textContent = `${Number(current.progress || 0)}%`;
      const message = progressNode.querySelector('[data-operation-message]');
      if (message) message.textContent = current.message || 'Working…';
    }
    if (current.status === 'failed') throw new Error(current.message || 'Operation failed.');
    if (current.status === 'complete') {
      completed = true;
      const progress = progressNode?.querySelector('progress');
      if (progress) progress.value = 100;
      const percent = progressNode?.querySelector('[data-operation-percent]');
      if (percent) percent.textContent = '100%';
      const message = progressNode?.querySelector('[data-operation-message]');
      if (message) message.textContent = 'Complete';
      await onComplete?.(current.result);
      return current.result;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 350));
  }
  } catch (error) {
    if (progressNode?.isConnected) {
      const message = progressNode.querySelector('[data-operation-message]');
      if (message) message.textContent = `Failed: ${error.message}`;
    }
    throw error;
  } finally {
    if (progressNode?.isConnected) {
      const minimumVisibleMs = kind === 'backup' ? 2200 : 0;
      const remainingVisibleMs = Math.max(completed ? 700 : 1200, minimumVisibleMs - (Date.now() - startedAt));
      if (remainingVisibleMs) await new Promise((resolve) => window.setTimeout(resolve, remainingVisibleMs));
      progressNode.hidden = true;
      const progress = progressNode.querySelector('progress');
      if (progress) progress.value = 0;
      const percent = progressNode.querySelector('[data-operation-percent]');
      if (percent) percent.textContent = '0%';
      const message = progressNode.querySelector('[data-operation-message]');
      if (message) message.textContent = 'Starting';
    }
  }
}

function operationProgressMarkup(id) {
  return `<div class="operation-progress" id="${id}" hidden><div><progress max="100" value="0"></progress><strong data-operation-percent>0%</strong></div><small data-operation-message>Starting…</small></div>`;
}

function enableDeveloperShortcutGuard() {
  // Developer tools are intentionally not blocked; this keeps browser debugging and support workflows functional.
}


function formData(form) {
  const data = Object.fromEntries(new FormData(form).entries());
  for (const checkbox of form.querySelectorAll('input[type="checkbox"]')) data[checkbox.name] = checkbox.checked;
  return data;
}

function can(capability, legacyLevel = 0) {
  if (!state.user) return false;
  if (state.user.role === 'owner') return true;
  if (Array.isArray(state.user.permissionKeys)) {
    const keys = Array.isArray(capability) ? capability : [capability];
    return keys.filter(Boolean).some((key) => state.user.permissionKeys.includes(key));
  }
  return state.user.accessLevel >= legacyLevel;
}

function canView(view) {
  if (!state.user || !Object.hasOwn(viewAccess, view)) return false;
  // Keep the owner-only AI entry discoverable while disabled. Hiding it made
  // the feature appear missing; the AI view itself now explains how to enable it.
  if (view === 'ai') return state.user.role === 'owner';
  if (view === 'templates' && state.settings?.edition !== 'host') return false;
  const access = viewAccess[view];
  if (!access.keys.length) return true;
  return can(access.keys, Number(state.permissions[access.level] || 0));
}

function firstAllowedView() {
  return defaultNavOrder.find((view) => canView(view)) || 'dashboard';
}

function activeServer() {
  return state.servers.find((server) => server.id === state.activeServerId) || state.servers[0] || null;
}

function fillServerConfigForm(server, force = false) {
  if (!elements.serverConfigForm || !server) return;
  const form = elements.serverConfigForm;
  const isEditing = form.contains(document.activeElement) || form.dataset.dirty === '1';
  if (!force && isEditing) return;
  form.name.value = server.name;
  form.maxMemoryMb.value = server.maxMemoryMb;
  form.maxMemoryMb.disabled = state.user?.role !== 'owner';
  form.maxMemoryMb.title = state.user?.role === 'owner' ? 'Owner can change RAM allocation.' : 'Only the owner can change RAM allocation.';
  form.cpuCores.value = server.cpuCores || 1;
  form.cpuCores.disabled = state.user?.role !== 'owner';
  form.cpuCores.title = state.user?.role === 'owner' ? 'Owner can change CPU allocation.' : 'Only the owner can change CPU allocation.';
  form.port.value = server.port;
  form.startupDelaySec.value = server.startupDelaySec || 0;
  form.autoRestart.checked = Boolean(server.autoRestart);
  form.autoStart.checked = Boolean(server.autoStart);
  form.crashBackup.checked = Boolean(server.crashBackup);
  form.wakeOnJoin.checked = Boolean(server.wakeOnJoin);
  const ownerLabel = form.querySelector('#serverOwnerConfigLabel');
  const ownerSelect = form.querySelector('select[name="ownerUserId"]');
  if (ownerLabel && ownerSelect) {
    const isOwner = state.user?.role === 'owner';
    ownerLabel.hidden = !isOwner;
    ownerSelect.disabled = !isOwner;
    ownerSelect.innerHTML = '<option value="__everyone__">Everyone</option><option value="">Owner only</option>' + (state.users || [])
      .filter((user) => user.role !== 'owner')
      .map((user) => `<option value="${user.id}">${escapeHtml(user.name)} - ${escapeHtml(user.email)}</option>`)
      .join('');
    ownerSelect.value = server.ownerUserId ? String(server.ownerUserId) : '__everyone__';
  }
  form.dataset.serverId = String(server.id);
  form.dataset.dirty = '0';
}

function ensureFileControls() {
  if (!elements.fileUploadInput) {
    const input = document.createElement('input');
    input.id = 'fileUploadInput';
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    elements.fileList?.before(input);
    elements.fileUploadInput = input;
  }
  if (!elements.uploadPanel) {
    const panel = document.createElement('div');
    panel.id = 'uploadPanel';
    panel.className = 'upload-panel';
    panel.hidden = true;
    panel.innerHTML = '<span id="uploadLabel">Ready</span><div class="install-track"><span id="uploadProgress" style="width:0%"></span></div><small>Uploads are chunked. If the page refreshes, reselect the same file and it resumes from the saved partial upload.</small><div class="upload-actions"><button class="secondary" type="button" data-action="upload-pause">Pause Current</button><button class="danger" type="button" data-action="upload-cancel-current">Cancel Current</button></div><div class="upload-session-list" id="uploadSessionList"></div>';
    elements.fileList?.before(panel);
    elements.uploadPanel = panel;
    elements.uploadLabel = panel.querySelector('#uploadLabel');
    elements.uploadProgress = panel.querySelector('#uploadProgress');
    elements.uploadSessionList = panel.querySelector('#uploadSessionList');
  }
}

async function renderUploadSessions() {
  ensureFileControls();
  const server = activeServer();
  if (!server || !elements.uploadSessionList) return;
  const data = await api(`/api/servers/${server.id}/files/uploads`).catch(() => ({ uploads: [] }));
  if (activeServer()?.id !== server.id) return;
  const uploads = data.uploads || [];
  elements.uploadPanel.hidden = !uploads.length && !currentUpload.path;
  const existing = new Map([...elements.uploadSessionList.querySelectorAll('[data-upload-path]')]
    .filter((element) => element.classList.contains('upload-session-row'))
    .map((element) => [element.dataset.uploadPath, element]));
  const sameSessions = existing.size === uploads.length
    && uploads.every((upload) => existing.has(upload.path));
  if (sameSessions) {
    for (const upload of uploads) {
      const row = existing.get(upload.path);
      const uploadedMb = Math.round((upload.uploadedBytes || 0) / 1024 / 1024);
      const totalMb = Math.round((upload.size || 0) / 1024 / 1024);
      const detail = row.querySelector('[data-live-upload-detail]');
      const fill = row.querySelector('[data-live-upload-track]');
      if (detail) detail.textContent = `${upload.status} · ${upload.progress}% · ${uploadedMb} / ${totalMb} MB`;
      if (fill) fill.style.width = `${upload.progress}%`;
    }
    return;
  }
  elements.uploadSessionList.innerHTML = uploads.map((upload) => `
    <div class="upload-session-row" data-upload-path="${escapeHtml(upload.path)}">
      <div>
        <strong>${escapeHtml(upload.name)}</strong>
        <div class="muted" data-live-upload-detail>${escapeHtml(upload.status)} · ${upload.progress}% · ${Math.round((upload.uploadedBytes || 0) / 1024 / 1024)} / ${Math.round((upload.size || 0) / 1024 / 1024)} MB</div>
        <div class="install-track"><span data-live-upload-track style="width:${upload.progress}%"></span></div>
      </div>
      <button class="danger" type="button" data-action="upload-cancel" data-upload-path="${escapeHtml(upload.path)}">Cancel</button>
    </div>
  `).join('');
  // The upload panel is not part of the customizable layout regions, so a
  // global layout rescan here would only cost main-thread time.
}

// Constructing an Intl.Collator costs ~1 ms; the file list sorts on every
// render, so build it once instead of per call.
const fileNameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function sortFileEntries(entries = []) {
  const collator = fileNameCollator;
  const [field, order] = String(fileSortMode).split('-');
  const factor = order === 'desc' ? -1 : 1;
  return [...entries].sort((left, right) => {
    // Folders always stay grouped above files so navigation stays predictable.
    if (left.type !== right.type) return left.type === 'directory' ? -1 : 1;
    if (field === 'size') return ((Number(left.size) || 0) - (Number(right.size) || 0)) * factor || collator.compare(left.name, right.name);
    if (field === 'date') return ((Number(left.modifiedAt) || 0) - (Number(right.modifiedAt) || 0)) * factor || collator.compare(left.name, right.name);
    if (field === 'type') return collator.compare(fileTypeLabel(left), fileTypeLabel(right)) || collator.compare(left.name, right.name);
    return collator.compare(left.name, right.name) * factor;
  });
}

function renderFilePathBreadcrumbs(folderPath = '') {
  const nav = elements.filePathLabel;
  if (!nav) return;
  const crumbs = [{ name: '/', path: '' }];
  let accumulated = '';
  for (const part of String(folderPath || '').split('/').filter(Boolean)) {
    accumulated = accumulated ? `${accumulated}/${part}` : part;
    crumbs.push({ name: part, path: accumulated });
  }
  nav.innerHTML = crumbs.map((crumb, index) => `${index ? '<span class="file-path-sep" aria-hidden="true">/</span>' : ''}<button type="button" data-action="file-open-crumb" data-file-path="${escapeHtml(crumb.path)}" title="${escapeHtml(`/${crumb.path}`)}"${index === crumbs.length - 1 ? ' aria-current="page"' : ''}>${escapeHtml(crumb.name)}</button>`).join('');
}

function updateFileStatusBar(entries = fileEntriesCache) {
  const bar = document.querySelector('#fileStatusBar');
  if (!bar) return;
  const selected = selectedFilePaths().length;
  if (!entries.length && !selected) {
    bar.hidden = true;
    bar.textContent = '';
    return;
  }
  const folders = entries.filter((entry) => entry?.type === 'directory').length;
  const files = entries.length - folders;
  const totalBytes = entries.reduce((sum, entry) => sum + (entry?.type === 'file' ? Number(entry.size) || 0 : 0), 0);
  const parts = [
    `<strong>${entries.length}</strong> item${entries.length === 1 ? '' : 's'}`,
    `${folders} folder${folders === 1 ? '' : 's'}`,
    `${files} file${files === 1 ? '' : 's'}`,
    formatBytes(totalBytes),
  ];
  if (selected) parts.push(`<strong>${selected}</strong> selected`);
  bar.innerHTML = parts.map((part) => `<span>${part}</span>`).join('');
  bar.hidden = false;
}

function selectedFilePaths() {
  return [...document.querySelectorAll('.file-pick:checked')].map((input) => input.value);
}

function showFileContextMenu(file, x, y) {
  if (!file) return;
  const row = file.closest('.file-row');
  const checkbox = row?.querySelector('.file-pick');
  if (checkbox && !checkbox.checked) {
    document.querySelectorAll('.file-pick').forEach((input) => { input.checked = false; });
    checkbox.checked = true;
    // Programmatic checks do not fire a change event, so the selection
    // counter in the file status bar would otherwise keep the old count.
    updateFileStatusBar();
  }
  fileContextPath = row?.querySelector('.file-pick')?.value || file.dataset.filePath || '';
  fileContextType = row?.querySelector('.file-pick')?.dataset.fileType || '';
  const menu = document.querySelector('#fileContextMenu');
  if (!menu) return;
  // Keep fixed viewport coordinates independent from transformed/scrolling file view containers.
  if (menu.parentElement !== document.body) document.body.append(menu);
  menu.dataset.layout = document.querySelector('#view-files')?.dataset.fileLayout || 'default';
  const openButton = menu.querySelector('[data-action="file-open-context"]');
  if (openButton) openButton.hidden = selectedFilePaths().length !== 1;
  const trigger = row?.querySelector('.file-context-trigger');
  if (trigger) trigger.setAttribute('aria-expanded', 'true');
  menu.hidden = false;
  const bounds = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`;
}

function closeFileContextMenu() {
  const menu = document.querySelector('#fileContextMenu');
  if (menu) menu.hidden = true;
  document.querySelectorAll('.file-context-trigger[aria-expanded="true"]').forEach((trigger) => trigger.setAttribute('aria-expanded', 'false'));
}

function editorMatchPositions(content, needle) {
  const positions = [];
  if (!needle) return positions;
  const haystack = content.toLocaleLowerCase();
  const normalizedNeedle = needle.toLocaleLowerCase();
  let cursor = haystack.indexOf(normalizedNeedle);
  while (cursor >= 0) {
    // Unicode case folding can expand a code point (for example, ß -> SS),
    // so convert the folded-string index back to the editor's UTF-16 offset.
    const candidate = content.slice(0, cursor).toLocaleLowerCase().length;
    let original = cursor;
    if (candidate !== cursor) {
      let low = 0;
      let high = content.length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (content.slice(0, mid).toLocaleLowerCase().length <= cursor) low = mid;
        else high = mid - 1;
      }
      original = low;
    }
    positions.push(original);
    cursor = haystack.indexOf(normalizedNeedle, cursor + Math.max(1, normalizedNeedle.length));
  }
  return positions;
}

function navigateEditorToMatch(target) {
  const editor = elements.fileEditor?.elements.content;
  const status = document.querySelector('#fileEditorFindStatus');
  if (!editor || !target) return;
  if (!target.text) {
    const lines = editor.value.split(/\r?\n/);
    const requestedLine = Math.max(1, Number(target.line) || 1);
    const lineIndex = Math.min(lines.length - 1, requestedLine - 1);
    const lineStart = lines.slice(0, lineIndex).reduce((total, line) => total + line.length + 1, 0);
      const index = Number.isFinite(Number(target.offset)) && Number(target.offset) >= 0
        ? Math.min(editor.value.length, Number(target.offset))
        : lineStart + Math.max(0, Math.min(lines[lineIndex]?.length || 0, (Number(target.column) || 1) - 1));
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(index, index);
    if (status) status.textContent = `Opened near line ${lineIndex + 1}, column ${index - lineStart + 1}.`;
    requestAnimationFrame(() => {
      const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 20;
      editor.scrollTop = Math.max(0, lineIndex * lineHeight - editor.clientHeight / 3);
    });
    return;
  }
  const positions = editorMatchPositions(editor.value, target.text);
  if (!positions.length) {
    if (status) status.textContent = 'The file changed and no longer contains that match.';
    return;
  }
  const requestedLine = Number(target.line) || 0;
  const requestedColumn = Number(target.column) || 0;
  let index = positions[0];
  if (Number.isFinite(Number(target.offset)) && Number(target.offset) >= 0) {
    const exactOffset = Number(target.offset);
    const exact = positions.find((position) => position === exactOffset);
    if (exact !== undefined) index = exact;
  }
  if (requestedLine > 0) {
    const lines = editor.value.split(/\r?\n/);
    const lineIndex = Math.min(lines.length - 1, Math.max(0, requestedLine - 1));
    const lineStart = lines.slice(0, lineIndex).reduce((total, line) => total + line.length + 1, 0);
    const lineEnd = lineStart + (lines[lineIndex]?.length || 0);
    const requestedOffset = lineStart + Math.max(0, requestedColumn - 1);
    const exact = Number.isFinite(Number(target.offset)) && positions.includes(Number(target.offset))
      ? Number(target.offset)
      : positions.find((position) => position >= lineStart && position <= lineEnd && position === requestedOffset);
    index = exact ?? positions.reduce((closest, position) => (
      Math.abs(position - lineStart) < Math.abs(closest - lineStart) ? position : closest
    ), positions[0]);
  }
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(index, index + target.text.length);
  const before = editor.value.slice(0, index);
  const line = before.split(/\r?\n/).length;
  const column = index - (before.lastIndexOf('\n') + 1) + 1;
  if (status) status.textContent = `Match ${positions.indexOf(index) + 1} of ${positions.length} · line ${line}, column ${column}.`;
  requestAnimationFrame(() => {
    const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 20;
    editor.scrollTop = Math.max(0, (line - 1) * lineHeight - editor.clientHeight / 3);
  });
}

function findEditorText(direction = 1) {
  const query = document.querySelector('#fileEditorFind')?.value || '';
  const editor = elements.fileEditor?.elements.content;
  const status = document.querySelector('#fileEditorFindStatus');
  if (!query || !editor) {
    if (status) status.textContent = query ? 'Open a text file first.' : 'Enter text to find.';
    return;
  }
  const positions = editorMatchPositions(editor.value, query);
  if (!positions.length) {
    if (status) status.textContent = 'No matches.';
    return;
  }
  const from = direction > 0 ? editor.selectionEnd : Math.max(0, editor.selectionStart - 1);
  let index = direction > 0
    ? positions.find((position) => position >= from)
    : [...positions].reverse().find((position) => position < from);
  if (index === undefined) index = direction > 0 ? positions[0] : positions[positions.length - 1];
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(index, index + query.length);
  const before = editor.value.slice(0, index);
  const line = before.split(/\r?\n/).length;
  const column = index - (before.lastIndexOf('\n') + 1) + 1;
  if (status) status.textContent = `Match ${positions.indexOf(index) + 1} of ${positions.length} · line ${line}, column ${column}.`;
  requestAnimationFrame(() => {
    const lineHeight = Number.parseFloat(window.getComputedStyle(editor).lineHeight) || 20;
    editor.scrollTop = Math.max(0, (line - 1) * lineHeight - editor.clientHeight / 3);
  });
}

function selectedFileEntries() {
  return [...document.querySelectorAll('.file-pick:checked')].map((input) => ({
    path: input.value,
    type: input.dataset.fileType || 'file',
  }));
}

function contextFilePaths() {
  const selected = selectedFilePaths();
  return selected.length ? selected : (fileContextPath ? [fileContextPath] : []);
}

function contextFileEntries() {
  const selected = selectedFileEntries();
  return selected.length ? selected : (fileContextPath ? [{ path: fileContextPath, type: fileContextType || 'file' }] : []);
}

function startFastDownload(url) {
  const link = document.createElement('a');
  link.href = url;
  link.rel = 'noopener';
  link.download = '';
  document.body.append(link);
  link.click();
  link.remove();
}

function childPath(name) {
  return [filePath, name].filter(Boolean).join('/');
}

async function digestHex(blob) {
  if (!window.crypto?.subtle) return '';
  const bytes = blob instanceof Blob ? await blob.arrayBuffer() : blob;
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((item) => item.toString(16).padStart(2, '0')).join('');
}

/**
 * Hash a blob without blocking the UI thread.
 *
 * crypto.subtle is already async, but reading a multi-hundred-megabyte file
 * into an ArrayBuffer and hashing it still competes with rendering. The
 * worker keeps the main thread responsive so scrolling and animations stay
 * smooth during large uploads.
 */
let hashWorker = null;
let hashWorkerRequestId = 0;
const hashWorkerPending = new Map();

function ensureHashWorker() {
  if (hashWorker || typeof Worker === 'undefined') return hashWorker;
  try {
    hashWorker = new Worker('/js/hash-worker.js?v=1.1.2');
    hashWorker.addEventListener('message', (event) => {
      const { id, hash, error } = event.data || {};
      const pending = hashWorkerPending.get(id);
      if (!pending) return;
      hashWorkerPending.delete(id);
      if (error) pending.reject(new Error(error));
      else pending.resolve(hash);
    });
    hashWorker.addEventListener('error', () => {
      for (const pending of hashWorkerPending.values()) pending.reject(new Error('Hash worker failed.'));
      hashWorkerPending.clear();
      hashWorker = null;
    });
  } catch {
    hashWorker = null;
  }
  return hashWorker;
}

async function digestHexOffThread(blob) {
  const worker = ensureHashWorker();
  if (!worker) return digestHex(blob);
  const id = ++hashWorkerRequestId;
  const buffer = blob instanceof Blob ? await blob.arrayBuffer() : blob;
  return new Promise((resolve, reject) => {
    hashWorkerPending.set(id, { resolve, reject });
    try {
      worker.postMessage({ id, buffer }, [buffer]);
    } catch (error) {
      hashWorkerPending.delete(id);
      reject(error);
    }
  }).catch(() => digestHex(blob));
}

function uploadChunk(server, chunk, destinationPath, offset, totalSize, fileSha256, chunkSha256, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const params = new URLSearchParams({
      path: destinationPath,
      offset: String(offset),
      size: String(totalSize),
      fileSha256,
      chunkSha256,
    });
    xhr.open('POST', `/api/servers/${server.id}/files/upload-chunk?${params}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-NexusPanel-Request', '1');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded);
    };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || '{}'); } catch (_error) {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `Upload failed with ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('Upload failed. Check network connection.'));
    xhr.send(chunk);
  });
}

function publishUploadProgress(server, destinationPath, size, uploadedBytes, status = 'active', immediate = false) {
  uploadProgressBroadcast.pending = {
    serverId: server.id,
    path: destinationPath,
    size,
    uploadedBytes,
    status,
  };
  const send = () => {
    const payload = uploadProgressBroadcast.pending;
    uploadProgressBroadcast.pending = null;
    uploadProgressBroadcast.timer = 0;
    uploadProgressBroadcast.lastSentAt = Date.now();
    if (!payload) return;
    fetch(`/api/servers/${payload.serverId}/files/upload-progress`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'include',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-NexusPanel-Request': '1',
      },
      body: JSON.stringify(payload),
    }).catch(() => {});
  };
  if (immediate || Date.now() - uploadProgressBroadcast.lastSentAt >= 1000) {
    clearTimeout(uploadProgressBroadcast.timer);
    send();
    return;
  }
  if (!uploadProgressBroadcast.timer) {
    uploadProgressBroadcast.timer = setTimeout(send, 1000);
  }
}

async function uploadFile(server, file, destinationPath, onProgress) {
  if (file.size === 0) {
    await api(`/api/servers/${server.id}/files/upload?path=${encodeURIComponent(destinationPath)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
    });
    onProgress(100, 'complete');
    return;
  }
  onProgress(0, 'hashing');
  const fileSha256 = file.size <= 512 * 1024 * 1024 ? await digestHexOffThread(file) : '';
  const status = await api(`/api/servers/${server.id}/files/upload-status?path=${encodeURIComponent(destinationPath)}&size=${file.size}&sha256=${fileSha256}`);
  if (status.complete) {
    onProgress(100, 'already uploaded');
    return;
  }
  const chunks = [];
  for (let offset = 0; offset < file.size; offset += UPLOAD_CHUNK_SIZE) {
    chunks.push({ offset, end: Math.min(offset + UPLOAD_CHUNK_SIZE, file.size), uploaded: false, loaded: 0 });
  }
  let uploadedRanges = Array.isArray(status.uploadedChunks) ? status.uploadedChunks : [];
  // Without a whole-file digest, matching size and name cannot prove that a
  // prior partial belongs to this file. Start over instead of mixing bytes.
  if (!fileSha256 && uploadedRanges.length) {
    await api(`/api/servers/${server.id}/files/upload-session?path=${encodeURIComponent(destinationPath)}`, { method: 'DELETE' });
    uploadedRanges = [];
  }
  for (const chunk of chunks) {
    const exact = uploadedRanges.some((range) => Number(range.start) <= chunk.offset && Number(range.end) >= chunk.end);
    if (exact) {
      chunk.uploaded = true;
      chunk.loaded = chunk.end - chunk.offset;
    }
  }
  const updateProgress = (phase = 'uploading') => {
    const loaded = chunks.reduce((sum, chunk) => sum + (chunk.uploaded ? chunk.end - chunk.offset : chunk.loaded), 0);
    onProgress(Math.min(100, Math.round((loaded / file.size) * 100)), phase);
    publishUploadProgress(server, destinationPath, file.size, loaded, 'active');
  };
  // Progress events fire far faster than the UI can paint. Coalescing them
  // into animation frames avoids layout thrash during large uploads.
  let pendingProgress = null;
  let progressFrame = 0;
  const paintProgress = (progress, phase) => {
    pendingProgress = { progress, phase };
    if (progressFrame) return;
    progressFrame = window.requestAnimationFrame(() => {
      progressFrame = 0;
      const next = pendingProgress;
      pendingProgress = null;
      if (!next) return;
      onProgress(next.progress, next.phase);
    });
  };
  if (chunks.some((chunk) => chunk.uploaded)) updateProgress('resuming');

  let cursor = 0;
  async function worker() {
    while (cursor < chunks.length) {
      if (currentUpload.canceled || currentUpload.paused) return;
      const index = cursor;
      cursor += 1;
      const meta = chunks[index];
      if (meta.uploaded) continue;
      const blob = file.slice(meta.offset, meta.end);
      const chunkSha256 = await digestHexOffThread(blob);
      let result;
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        if (currentUpload.canceled || currentUpload.paused) return;
        try {
          result = await uploadChunk(server, blob, destinationPath, meta.offset, file.size, fileSha256, chunkSha256, (loaded) => {
            meta.loaded = loaded;
            paintProgress(Math.min(100, Math.round(((chunks.reduce((sum, chunk) => sum + (chunk.uploaded ? chunk.end - chunk.offset : chunk.loaded), 0)) / file.size) * 100)), attempt > 1 ? `retry ${attempt}` : 'uploading');
          });
          break;
        } catch (error) {
          meta.loaded = 0;
          updateProgress(`retrying ${attempt}`);
          if (attempt === 4) throw error;
          await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
        }
      }
      meta.uploaded = true;
      meta.loaded = meta.end - meta.offset;
      if (result?.complete && result.sha256 && result.sha256 !== fileSha256) throw new Error('Final checksum mismatch after upload.');
      updateProgress(result?.complete ? 'verifying' : 'uploading');
    }
  }

  const results = await Promise.allSettled(Array.from({ length: Math.min(UPLOAD_PARALLELISM, chunks.length) }, () => worker()));
  if (currentUpload.canceled) {
    await api(`/api/servers/${server.id}/files/upload-session?path=${encodeURIComponent(destinationPath)}`, { method: 'DELETE' });
    throw new Error('Upload canceled.');
  }
  if (currentUpload.paused) {
    await api(`/api/servers/${server.id}/files/upload-pause`, { method: 'POST', body: JSON.stringify({ path: destinationPath, size: file.size }) });
    throw new Error('Upload paused. Reselect the same file to resume.');
  }
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
  updateProgress('verifying');
  const complete = await api(`/api/servers/${server.id}/files/upload-complete`, {
    method: 'POST',
    body: JSON.stringify({ path: destinationPath, size: file.size, sha256: fileSha256 }),
  });
  if (fileSha256 && complete.sha256 && complete.sha256 !== fileSha256) throw new Error('Final checksum mismatch after upload.');
  updateProgress('complete');
  publishUploadProgress(server, destinationPath, file.size, file.size, 'complete', true);
}

async function uploadFiles(files) {
  ensureFileControls();
  const server = activeServer();
  if (!server) return showToast('Create a server first.');
  const queue = [...files].filter((file) => file && file.name);
  if (!queue.length) return;
  if (!elements.uploadPanel || !elements.uploadLabel || !elements.uploadProgress) return;
  elements.uploadPanel.hidden = false;
  try {
  for (let index = 0; index < queue.length; index += 1) {
    const file = queue[index];
    const destination = childPath(file.name);
    currentUpload = { path: destination, size: file.size, paused: false, canceled: false };
    elements.uploadLabel.textContent = `Uploading ${file.name} (${index + 1}/${queue.length})`;
    elements.uploadProgress.style.width = '0%';
    await uploadFile(server, file, destination, (progress, phase = 'uploading') => {
      elements.uploadProgress.style.width = `${progress}%`;
      const label = phase === 'hashing' ? 'Hashing'
        : phase === 'resuming' ? 'Resuming'
          : phase === 'verifying' ? 'Verifying'
            : 'Uploading';
      elements.uploadLabel.textContent = `${label} ${file.name} ${progress}% (${index + 1}/${queue.length})`;
    });
  }
  elements.uploadLabel.textContent = `Uploaded ${queue.length} file(s).`;
  elements.uploadProgress.style.width = '100%';
  showToast('Upload complete.');
  await renderFiles();
  await renderUploadSessions();
  setTimeout(() => {
    if (!elements.uploadSessionList || !elements.uploadPanel || !elements.uploadProgress) return;
    if (!elements.uploadSessionList.innerHTML.trim()) elements.uploadPanel.hidden = true;
    elements.uploadProgress.style.width = '0%';
  }, 2600);
  } finally {
    currentUpload = { path: '', size: 0, paused: false, canceled: false };
    renderUploadSessions().catch(() => {});
  }
}

function renderAccount() {
  if (!elements.accountBox) return;
  if (!state.user) {
    elements.accountBox.textContent = 'Logged out';
    return;
  }
  elements.accountBox.innerHTML = `<span>${escapeHtml(state.user.name)} (${accessName(state.user.accessLevel)})</span><button class="secondary" type="button" data-action="logout">Logout</button>`;
}

function renderAuth() {
  if (elements.authView) elements.authView.hidden = Boolean(state.user);
  if (elements.dashboardView) elements.dashboardView.hidden = !state.user;
}

function renderStats() {
  if (elements.serverCount) elements.serverCount.textContent = state.servers.length;
  if (elements.onlineCount) elements.onlineCount.textContent = state.servers.filter((server) => server.status === 'online').length;
  if (elements.softwareCount) elements.softwareCount.textContent = state.servers.filter((server) => server.installStatus === 'installed').length;
  if (elements.accessLabel) elements.accessLabel.textContent = state.user ? accessName(state.user.accessLevel) : 'View';
  const maxMemory = state.settings?.maxAllocatableMemoryMb;
  if (maxMemory) {
    const createRam = elements.serverForm?.maxMemoryMb;
    const configRam = elements.serverConfigForm?.maxMemoryMb;
    if (createRam) createRam.max = String(maxMemory);
    if (configRam) configRam.max = String(maxMemory);
  }
  const maxCores = Math.max(1, Number(state.settings?.maxCpuCores || navigator.hardwareConcurrency || 1));
  if (elements.serverForm?.cpuCores) elements.serverForm.cpuCores.max = String(maxCores);
  if (elements.serverConfigForm?.cpuCores) elements.serverConfigForm.cpuCores.max = String(maxCores);
  if (elements.ownerAssignLabel && elements.ownerUserSelect) {
    const owner = state.user?.role === 'owner';
    elements.ownerAssignLabel.hidden = !owner;
    const select = elements.ownerUserSelect;
    const assignable = (state.users || []).filter((user) => user.role !== 'owner');
    // renderStats() runs on every live status change. Rewriting this <select>
    // while it is open closed the dropdown and discarded the user's choice.
    const signature = assignable.map((user) => `${user.id}:${user.name}:${user.email}`).join('|');
    if (select.dataset.assignSignature !== signature) {
      select.dataset.assignSignature = signature;
      const previous = select.value;
      select.innerHTML = '<option value="__everyone__">Everyone</option><option value="">Owner only</option>' + assignable
        .map((user) => `<option value="${user.id}">${escapeHtml(user.name)} · ${escapeHtml(user.email)}</option>`)
        .join('');
      select.value = [...select.options].some((option) => option.value === previous) ? previous : '__everyone__';
    }
  }
}

function renderView() {
  if (!canView(state.activeView)) state.activeView = firstAllowedView();
  localStorage.setItem('nexusActiveView', state.activeView);
  document.querySelectorAll('.view-section').forEach((section) => {
    section.hidden = section.id !== `view-${state.activeView}`;
  });
  let activeNavigationButton = null;
  document.querySelectorAll('.nav-item[data-view]').forEach((button) => {
    button.hidden = !canView(button.dataset.view);
    const active = button.dataset.view === state.activeView;
    button.classList.toggle('is-active', active);
    if (active) {
      button.setAttribute('aria-current', 'page');
      activeNavigationButton = button;
    } else {
      button.removeAttribute('aria-current');
    }
  });
  if (document.body.dataset.navLayout === 'top') {
    activeNavigationButton?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const [eyebrow, title] = viewTitles[state.activeView] || viewTitles.dashboard;
  if (elements.viewEyebrow) elements.viewEyebrow.textContent = eyebrow;
  if (elements.viewTitle) elements.viewTitle.textContent = title;
}

function renderServerSwitcher() {
  if (!elements.serverList || !elements.activeServerSelect) return;
  const visibleCount = Math.max(1, Math.min(20, Number(state.settings?.serverSwitcherVisibleCount || 3)));
  elements.serverList.style.setProperty('--server-switch-max-height', `${(visibleCount * 64) + (Math.max(0, visibleCount - 1) * 8)}px`);
  const options = state.servers.map((server) => `<option value="${server.id}" ${server.id === state.activeServerId ? 'selected' : ''}>${escapeHtml(server.name)}</option>`).join('');
  elements.activeServerSelect.innerHTML = options || '<option value="">No servers</option>';
  elements.serverList.innerHTML = state.servers.map((server) => `
    <button class="server-list-item ${server.id === state.activeServerId ? 'is-active' : ''}" type="button" data-action="activate-server" data-server-id="${server.id}" data-live-server-id="${server.id}">
      <span>${escapeHtml(server.name)}</span>
      <small data-live-summary="sidebar">${escapeHtml(server.type)} &middot; ${formatBytes(server.serverSizeBytes || 0)} &middot; ${escapeHtml(server.status)}</small>
    </button>
  `).join('') || '<p class="empty-state">No server yet. Create one.</p>';
}

function renderServerRows() {
  if (!elements.serverRowsGrid) return;
  if (!state.servers.length) {
    elements.serverRowsGrid.innerHTML = '<p class="empty-state">No servers yet. Create one from Dashboard or Templates.</p>';
    return;
  }
  const canOpenConsole = can(CAPABILITIES.CONSOLE_VIEW, state.permissions.VIEW_CONSOLE);
  const canOpenFiles = can(CAPABILITIES.FILES_MANAGE, state.permissions.MANAGE_FILES);
  const canManageServers = can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS);
  elements.serverRowsGrid.innerHTML = state.servers.map((server) => `
    <article class="server-row-card ${server.id === state.activeServerId ? 'is-selected' : ''}" data-server-id="${server.id}" data-live-server-id="${server.id}">
      <div>
        <strong>${escapeHtml(server.name)}</strong>
        <span class="muted" data-live-summary="row">${escapeHtml(server.softwareName)} &middot; ${escapeHtml(server.type)} &middot; ${formatBytes(server.serverSizeBytes || 0)} &middot; ${escapeHtml(server.status)}</span>
      </div>
      <code>${escapeHtml(server.serverPath || '')}</code>
      <div class="row-actions">
        <button type="button" data-action="open-files" ${canOpenFiles ? '' : 'hidden'}>Open</button>
        <button class="secondary" type="button" data-action="open-console" ${canOpenConsole ? '' : 'hidden'}>Console</button>
        <button class="danger" type="button" data-action="delete-server" ${canManageServers ? '' : 'hidden'} ${server.status === 'online' ? 'disabled' : ''}>Delete</button>
      </div>
    </article>
  `).join('');
}

function renderServers() {
  if (elements.serverForm) elements.serverForm.hidden = !can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS);
  if (!elements.serverGrid) return;
  if (!state.servers.length) {
    elements.serverGrid.innerHTML = '<p class="empty-state">No servers yet. Create one above, then install software from the Software tab.</p>';
    return;
  }

  const canStart = can(CAPABILITIES.SERVER_START, state.permissions.POWER_SERVERS);
  const canStop = can(CAPABILITIES.SERVER_STOP, state.permissions.POWER_SERVERS);
  const canRestart = can(CAPABILITIES.SERVER_RESTART, state.permissions.POWER_SERVERS);
  const canOpenConsole = can(CAPABILITIES.CONSOLE_VIEW, state.permissions.VIEW_CONSOLE);
  const canOpenFiles = can(CAPABILITIES.FILES_MANAGE, state.permissions.MANAGE_FILES);
  const canManageServers = can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS);
  elements.serverGrid.innerHTML = state.servers.map((server) => {
    const isOnline = server.status === 'online';
    const installed = server.installStatus === 'installed';
    return `
      <article class="server-card ${server.id === state.activeServerId ? 'is-selected' : ''}" data-server-id="${server.id}" data-live-server-id="${server.id}">
        <div class="status-row">
          <h3>${escapeHtml(server.name)}</h3>
          <span class="badge ${isOnline ? 'is-on' : ''}" data-live-status>${escapeHtml(server.status)}</span>
        </div>
        <div class="stat-row"><span class="muted">Software</span><strong>${escapeHtml(server.softwareName)}</strong></div>
        <div class="stat-row"><span class="muted">Type</span><strong>${escapeHtml(server.type)}</strong></div>
        <div class="stat-row"><span class="muted">Server size</span><strong data-live-server-size>${formatBytes(server.serverSizeBytes || 0)}</strong></div>
        <div class="install-track"><span data-live-install-track style="width:${server.installProgress}%"></span></div>
        <div class="stat-row"><span class="muted" data-live-install-message data-live-message-format="status">${escapeHtml(server.installStatus)}</span><strong data-live-install-progress>${server.installProgress}%</strong></div>
        <div class="stat-row"><span class="muted">Address</span><strong>${server.host}:${server.port}</strong></div>
        <div class="stat-row"><span class="muted">Path</span><code>${escapeHtml(server.serverPath || 'pending')}</code></div>
        <div class="server-actions">
          <button type="button" data-action="open-files" ${canOpenFiles ? '' : 'hidden'}>Open</button>
          <button class="secondary" type="button" data-action="open-console" ${canOpenConsole ? '' : 'hidden'}>Console</button>
          <button class="secondary" type="button" data-action="start-server" ${canStart ? '' : 'hidden'} ${isOnline || !installed ? 'disabled' : ''}>Start</button>
          <button class="secondary" type="button" data-action="stop-server" ${canStop ? '' : 'hidden'} ${isOnline ? '' : 'disabled'}>Stop</button>
          <button class="secondary" type="button" data-action="restart-server" ${canRestart ? '' : 'hidden'} ${isOnline ? '' : 'disabled'}>Restart</button>
          <button class="danger" type="button" data-action="delete-server" ${canManageServers ? '' : 'hidden'} ${isOnline ? 'disabled' : ''}>Delete</button>
        </div>
      </article>
    `;
  }).join('');
}

function templateGameGroup(template) {
  const family = template.nexu?.game?.family || '';
  const game = template.game || 'Other';
  if (family === 'minecraft' || game.toLowerCase().includes('minecraft')) return 'Minecraft';
  return game;
}

function renderTemplates() {
  if (!elements.templateGrid) return;
  const allTemplates = state.templates || [];
  const games = [...new Set(allTemplates.map(templateGameGroup))].sort((a, b) => a.localeCompare(b));
  const defaultGame = state.settings?.edition === 'host' && games.includes('Minecraft') ? 'Minecraft' : 'All';
  if (!state.templateGameFilter || (state.templateGameFilter !== 'All' && !games.includes(state.templateGameFilter))) {
    state.templateGameFilter = defaultGame;
  }
  if (elements.templateGameSelect) {
    const options = state.settings?.edition === 'host' ? games : ['All', ...games];
    elements.templateGameSelect.innerHTML = options.map((game) => `<option value="${escapeHtml(game)}" ${game === state.templateGameFilter ? 'selected' : ''}>${escapeHtml(game)}</option>`).join('');
  }
  const templates = state.templateGameFilter === 'All'
    ? allTemplates
    : allTemplates.filter((template) => templateGameGroup(template) === state.templateGameFilter);
  const maxCpuCores = Math.max(1, Number(state.settings?.maxCpuCores || 1));
  elements.templateGrid.innerHTML = templates.map((template) => `
    <article class="template-card">
      <div class="status-row">
        <div>
          <p class="eyebrow">${escapeHtml(template.game)}</p>
          <h3>${escapeHtml(template.name)}</h3>
        </div>
        <span class="badge ${template.edition === 'custom' ? '' : 'is-on'}">${escapeHtml(template.edition)}</span>
      </div>
      <p>${escapeHtml(template.description)}</p>
      <div class="nexu-orb">
        <span>RAM ${escapeHtml(template.memoryMb)} MB</span>
        <span>CPU ${escapeHtml(template.cpuCores || 1)} core(s)</span>
        <span>Disk ${escapeHtml(template.diskMb || 0)} MB</span>
      </div>
      <div class="template-tags">${(template.features || []).slice(0, 5).map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div>
      <details class="nexu-details">
        <summary>Template JSON structure</summary>
        <pre>${escapeHtml(JSON.stringify(template.nexu || {}, null, 2))}</pre>
      </details>
      <p class="muted">Requirements: ${(template.requirements || []).map((item) => escapeHtml(item.name || item.key || item)).join(', ') || 'none'} · Start args: ${(template.startArgs || []).map(escapeHtml).join(' ') || 'native'}</p>
      <div class="field-grid mini">
        <label>Name <input data-template-name="${escapeHtml(template.key)}" value="${escapeHtml(template.name)}"></label>
        <label>RAM MB <input data-template-ram="${escapeHtml(template.key)}" type="number" min="256" max="${state.settings?.maxAllocatableMemoryMb || 65536}" step="256" value="${template.memoryMb}"></label>
        <label>CPU cores <input data-template-cpu="${escapeHtml(template.key)}" type="number" min="1" max="${maxCpuCores}" step="1" value="${template.cpuCores || 1}"></label>
        <label>Port <input data-template-port="${escapeHtml(template.key)}" type="number" min="1" max="65535" value="${template.port}"></label>
      </div>
      <button type="button" data-action="create-template-server" data-template-key="${escapeHtml(template.key)}">${template.edition === 'custom' ? 'Create Template Server' : 'Create + Auto Setup'}</button>
    </article>
  `).join('') || '<p class="empty-state">No templates available.</p>';
}

function renderSoftware() {
  const server = activeServer();
  if (!elements.softwareGrid) return;
  if (!server) {
    elements.softwareGrid.innerHTML = '<p class="empty-state">Create a server before installing software.</p>';
    return;
  }

  if (!state.softwareCatalog || state.softwareCatalog.length === 0) {
    elements.softwareGrid.innerHTML = '<p class="empty-state">No software available.</p>';
    return;
  }

  elements.softwareGrid.innerHTML = `
    <article class="software-card software-update-card" data-layout-key="software-updates">
      <div class="status-row">
        <strong>Software Versions</strong>
        <span class="pill">Live</span>
      </div>
      <p>Checks Paper, Purpur, Java, Bedrock, and PocketMine sources for new versions.</p>
      <button type="button" data-action="check-software-updates">Check Updates</button>
    </article>
  ` + (server.templateKey && server.type === 'custom' ? `
    <article class="software-card is-selected" data-layout-key="template-runtime" data-live-server-id="${server.id}">
      <div class="status-row">
        <strong>${escapeHtml(server.softwareName || 'Nexu Template')}</strong>
        <span class="pill is-on">nexu</span>
      </div>
      <p>Installs from the template's own runtime commands, including SteamCMD app IDs where provided.</p>
      <div class="stat-row"><span class="muted">Executable</span><code>${escapeHtml(server.executablePath || 'resolved after install')}</code></div>
      <div class="install-track"><span data-live-install-track style="width:${server.installProgress || 0}%"></span></div>
      <div class="stat-row"><span class="muted" data-live-install-message data-live-message-format="message">${escapeHtml(server.installMessage || server.installStatus || 'Ready')}</span><strong data-live-install-progress>${server.installProgress || 0}%</strong></div>
      ${server.installStatus === 'installed' ? '<p class="muted">Reinstall replaces the template runtime files. Worlds, configs, plugins, and backups stay untouched.</p>' : ''}
      <button type="button" data-action="install-software" data-software-key="${escapeHtml(server.softwareKey || '')}">${server.installStatus === 'installed' ? 'Reinstall Template' : 'Install Template'}</button>
    </article>
  ` : '') + state.softwareCatalog.map((software) => {
    const compatible = software.edition === server.type;
    const selected = software.key === server.softwareKey;
    return `
      <article class="software-card ${selected ? 'is-selected' : ''}" data-software-key="${escapeHtml(software.key)}" ${selected ? `data-live-server-id="${server.id}"` : ''}>
        <div class="status-row">
          <strong>${escapeHtml(software.name)}</strong>
          <span class="pill ${compatible ? 'is-on' : ''}">${compatible ? software.edition : 'blocked'}</span>
        </div>
        <p>${escapeHtml(software.notes)}</p>
        <div class="stat-row"><span class="muted">Executable</span><code>${escapeHtml(selected ? server.executablePath : software.expectedPath)}</code></div>
        <label>Version <select data-software-version="${software.key}" data-current-version="${selected ? escapeHtml(server.softwareVersion || '') : ''}" ${compatible ? '' : 'disabled'}><option value="">Loading versions...</option></select></label>
        <div class="install-track"><span data-live-install-track style="width:${selected ? server.installProgress : 0}%"></span></div>
        <div class="stat-row"><span class="muted" data-live-install-message data-live-message-format="software">${selected ? `${escapeHtml(server.installMessage)} (${escapeHtml(server.softwareVersion || 'latest')})` : 'Not selected'}</span><strong data-live-install-progress>${selected ? `${server.installProgress}%` : ''}</strong></div>
        ${selected && server.installStatus === 'installed' ? '<p class="muted">Reinstall deletes and replaces only the selected server software runtime files/build. Worlds, configs, plugins, mods, packs, and backups stay.</p>' : ''}
        <button type="button" data-action="install-software" data-software-key="${software.key}" ${compatible ? '' : 'disabled'}>${selected && server.installStatus === 'installed' ? 'Reinstall' : 'Install'}</button>
      </article>
    `;
  }).join('');
  hydrateSoftwareVersionSelects().catch(() => {});
}

async function renderActiveView({ shellScroll = null } = {}) {
  if (!state.user) return;
  const view = state.activeView;
  const preservedShellScroll = shellScroll || currentShellScroll();
  try {
    if (view === 'dashboard') renderServers();
    if (view === 'servers') renderServerRows();
    if (view === 'templates') renderTemplates();
    if (view === 'software') renderSoftware();
    if (view === 'properties') await renderProperties();
    if (view === 'whitelist') await renderWhitelist();
    if (view === 'plugins') renderPlugins();
    if (view === 'console') {
      prepareConsoleShell(activeServer());
      openConsoleStream(activeServer());
      renderConsole({ force: true, timeoutMs: 900 }).catch(() => {});
    } else {
      closeConsoleStream();
    }
    if (view === 'files') {
      await renderFiles();
      await renderUploadSessions();
    }
    if (view === 'backups') renderBackups();
    if (view === 'network') await renderNetwork();
    if (view === 'allocations') await renderAllocations();
    if (view === 'databases') await renderDatabases();
    if (view === 'tebex') await renderTebex();
    if (view === 'admins') renderAdmins();
    if (view === 'security') await renderSecurity();
    if (view === 'ai') await renderAiChat();
    if (view === 'settings') renderSettings();
    reapplyDynamicLayout();
  } finally {
    if (state.activeView === view) {
      restoreShellScrollSoon(preservedShellScroll);
    }
  }
}

function animateCommandButton(button) {
  if (!button) return;
  button.classList.remove('is-commanding');
  void button.offsetWidth;
  button.classList.add('is-commanding');
  button.addEventListener('animationend', () => button.classList.remove('is-commanding'), { once: true });
}

/**
 * The version picker starts on a "Loading versions..." placeholder. Whenever a
 * load cannot happen (no server, unsupported software, failed request) the
 * select must leave that placeholder behind or the panel looks stuck forever.
 */
function resetGameVersionSelect(select, label) {
  if (!select) return;
  select.innerHTML = `<option value="">${escapeHtml(label)}</option>`;
  select.disabled = true;
  delete select.dataset.serverId;
}

function renderPlugins() {
  const canManagePlugins = can(CAPABILITIES.PLUGINS_MANAGE, state.permissions.MANAGE_FILES);
  if (elements.pluginForm) elements.pluginForm.hidden = true;
  if (elements.pluginAccessNote) elements.pluginAccessNote.hidden = canManagePlugins;
  const server = activeServer();
  if (elements.pluginServerSelect) {
    elements.pluginServerSelect.innerHTML = state.servers.map((item) => `<option value="${item.id}" ${item.id === server?.id ? 'selected' : ''}>${escapeHtml(item.name)} (${escapeHtml(item.softwareName)})</option>`).join('') || '<option value="">Create a server first</option>';
  }

  if (!canManagePlugins) {
    if (elements.pluginList) elements.pluginList.innerHTML = '<p class="empty-state">Plugin manager is locked until file access level 80.</p>';
    return;
  }

  if (!server) {
    if (elements.pluginList) elements.pluginList.innerHTML = '<p class="empty-state">Create a server to install plugins.</p>';
    resetGameVersionSelect(elements.modrinthForm?.querySelector('[name="gameVersion"]'), 'No server selected');
    return;
  }
  if (!elements.modrinthForm || !elements.modrinthGrid) return;
  const projectTypeSelect = elements.modrinthForm.querySelector('[name="projectType"]');
  const loaderSelect = elements.modrinthForm.querySelector('[name="loader"]');
  const queryInput = elements.modrinthForm.querySelector('input[name="query"]');
  const gameVersionSelect = elements.modrinthForm.querySelector('[name="gameVersion"]');
  if (gameVersionSelect && ['paper', 'purpur', 'fabric', 'forge'].includes(server.softwareKey)) {
    const previousServerId = gameVersionSelect.dataset.serverId;
    const selectedVersion = previousServerId === String(server.id)
      ? gameVersionSelect.value
      : server.softwareVersion;
    gameVersionSelect.dataset.serverId = String(server.id);
    getSoftwareVersions(server.softwareKey).then((versions) => {
      if (activeServer()?.id !== server.id || !gameVersionSelect.isConnected) return;
      const options = [...new Set([selectedVersion, ...versions].filter(Boolean))];
      gameVersionSelect.innerHTML = options.map((version) => `<option value="${escapeHtml(version)}">${escapeHtml(version)}</option>`).join('');
      gameVersionSelect.disabled = false;
      gameVersionSelect.value = options.includes(selectedVersion) ? selectedVersion : (versions[0] || 'latest');
    }).catch((error) => {
      if (activeServer()?.id !== server.id || !gameVersionSelect.isConnected) return;
      resetGameVersionSelect(gameVersionSelect, selectedVersion || 'Any version');
      showToast(`Could not load Minecraft versions: ${error.message}`);
    });
  } else if (gameVersionSelect) {
    // Loaders like Spigot, Vanilla or Bedrock have no Modrinth game-version
    // filter; leaving the placeholder made the form look permanently busy.
    resetGameVersionSelect(gameVersionSelect, server.softwareVersion ? `Any ${server.softwareVersion} build` : 'Any version');
  }

  if (server.softwareKey === 'bedrock-vanilla') {
    if (queryInput) queryInput.placeholder = 'Bedrock packs: upload .mcpack or .mcaddon';
    if (projectTypeSelect) { projectTypeSelect.innerHTML = '<option value="">Behavior / resource pack</option>'; projectTypeSelect.disabled = true; }
    if (loaderSelect) { loaderSelect.innerHTML = '<option value="">Bedrock</option>'; loaderSelect.disabled = true; }
    elements.modrinthGrid.innerHTML = '<p class="empty-state">Bedrock Dedicated Server supports resource and behavior packs, but automatic marketplace install needs manifest registration. Upload .mcpack or .mcaddon in File Manager for now.</p>';
  } else if (server.softwareKey === 'pocketmine') {
    if (queryInput) queryInput.placeholder = 'Search Poggit: PurePerms, ScoreHud, Worlds';
    if (projectTypeSelect) { projectTypeSelect.innerHTML = '<option value="plugin">Plugin</option>'; projectTypeSelect.disabled = true; }
    if (loaderSelect) { loaderSelect.innerHTML = '<option value="pocketmine">PocketMine / Poggit</option>'; loaderSelect.disabled = true; }
    loadPluginMarketplace({ featured: true }).catch(() => {});
  } else if (['fabric', 'forge'].includes(server.softwareKey)) {
    const loaderName = server.softwareKey === 'fabric' ? 'Fabric' : 'Forge';
    if (projectTypeSelect) { projectTypeSelect.innerHTML = '<option value="mod">Mod</option>'; projectTypeSelect.disabled = true; }
    if (loaderSelect) { loaderSelect.innerHTML = `<option value="${server.softwareKey}">${loaderName}</option>`; loaderSelect.value = server.softwareKey; loaderSelect.disabled = true; }
    if (queryInput) queryInput.placeholder = 'Search Modrinth mods: Lithium, FerriteCore, Create';
    loadPluginMarketplace({ featured: true }).catch(() => {});
  } else if (['paper', 'purpur'].includes(server.softwareKey)) {
    if (projectTypeSelect) { projectTypeSelect.innerHTML = '<option value="plugin">Plugin</option>'; projectTypeSelect.disabled = true; }
    if (loaderSelect) {
      const loaderOptions = [['paper', 'Paper'], ['purpur', 'Purpur'], ['spigot', 'Spigot'], ['bukkit', 'Bukkit']];
      const selectedLoader = loaderOptions.some(([value]) => value === loaderSelect.value) ? loaderSelect.value : 'paper';
      loaderSelect.innerHTML = loaderOptions.map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
      loaderSelect.value = selectedLoader;
      loaderSelect.disabled = false;
    }
    if (queryInput) queryInput.placeholder = 'Search Modrinth plugins: Geyser, LuckPerms, ViaVersion';
    loadPluginMarketplace({ featured: true }).catch(() => {});
  } else {
    if (projectTypeSelect) { projectTypeSelect.innerHTML = '<option value="">Unavailable</option>'; projectTypeSelect.disabled = true; }
    if (loaderSelect) { loaderSelect.innerHTML = '<option value="">No compatible loader</option>'; loaderSelect.disabled = true; }
    elements.modrinthGrid.innerHTML = '<p class="empty-state">Select Paper/Purpur for plugins or Fabric/Forge for mods.</p>';
  }

  const plugins = state.plugins.filter((plugin) => plugin.serverId === server.id);
  const marketStats = document.querySelector('#pluginMarketStats');
  if (marketStats) {
    const enabled = plugins.filter((plugin) => plugin.enabled).length;
    const kindCounts = plugins.reduce((acc, plugin) => { acc[plugin.kind] = (acc[plugin.kind] || 0) + 1; return acc; }, {});
    marketStats.innerHTML = `
      <span class="market-stat"><strong>${plugins.length}</strong><small>Installed</small></span>
      <span class="market-stat"><strong>${enabled}</strong><small>Enabled</small></span>
      <span class="market-stat"><strong>${escapeHtml(server.softwareName || server.softwareKey || 'Server')}</strong><small>Target</small></span>
      <span class="market-stat"><strong>${escapeHtml(Object.entries(kindCounts).map(([k,v]) => `${k}: ${v}`).join(' · ') || 'Ready')}</strong><small>Extensions</small></span>`;
  }
  if (!plugins.length) {
    elements.pluginList.innerHTML = '<p class="empty-state">No plugins installed for this server yet. Search Modrinth above.</p>';
    return;
  }

  elements.pluginList.innerHTML = plugins.map((plugin) => {
    return `
      <div class="plugin-row" data-plugin-id="${plugin.id}">
        ${plugin.iconUrl ? `<img class="plugin-icon" src="${escapeHtml(plugin.iconUrl)}" alt="">` : ''}
        <div class="plugin-info"><strong>${escapeHtml(plugin.name)}</strong><div class="muted">${escapeHtml(plugin.kind)} | ${escapeHtml(plugin.relativePath)}</div></div>
        <div class="user-actions"><button class="secondary" type="button" data-action="toggle-plugin">${plugin.enabled ? 'Disable' : 'Enable'}</button><button class="danger" type="button" data-action="delete-plugin">Delete</button></div>
      </div>
    `;
  }).join('');
}

function prepareConsoleShell(server) {
  if (!elements.consoleBox) return;
  if (!server) {
    elements.consoleBox.innerHTML = '<div>[NexusPanel] Create a server to use console.</div>';
    if (elements.consoleMetrics) elements.consoleMetrics.innerHTML = '';
    return;
  }
  fillServerConfigForm(server);
  if (elements.serverConfigForm) elements.serverConfigForm.hidden = !can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS);
  if (elements.commandForm) elements.commandForm.hidden = !can(CAPABILITIES.CONSOLE_COMMAND, state.permissions.SEND_COMMANDS);
  syncConsoleActionButtons(server, server.status);
  const cached = state.consoleLineCache[server.id];
  if (cached?.length && elements.consoleBox.dataset.serverId !== String(server.id)) {
    renderConsoleLines(cached, server);
    return;
  }
  if (elements.consoleBox.dataset.serverId !== String(server.id) || (!elements.consoleBox.dataset.rendered && !elements.consoleBox.textContent.trim())) {
    elements.consoleBox.dataset.serverId = String(server.id);
    elements.consoleBox.innerHTML = `<div>[NexusPanel] Opening live console for ${escapeHtml(server.name)}...</div>`;
  }
}

let consoleWindow = { serverId: '', lines: [], start: -1, end: -1, signature: '' };
const CONSOLE_ROW_HEIGHT = 24;
function consoleVisibleRange(length, scrollTop, viewport, rowHeight = CONSOLE_ROW_HEIGHT) {
  const start = Math.max(0, Math.min(length, Math.floor(scrollTop / rowHeight) - 8));
  const end = Math.min(length, Math.max(start, Math.ceil((scrollTop + viewport) / rowHeight) + 8));
  return { start, end };
}
function drawConsoleWindow() {
  const box = elements.consoleBox;
  if (!box || box.dataset.serverId !== consoleWindow.serverId || !box.querySelector('.console-virtual-list')) return;
  const { start, end } = consoleVisibleRange(consoleWindow.lines.length, box.scrollTop, box.clientHeight);
  if (start === consoleWindow.start && end === consoleWindow.end) return;
  consoleWindow.start = start; consoleWindow.end = end;
  const list = box.querySelector('.console-virtual-list');
  const fragment = document.createDocumentFragment();
  const top = document.createElement('div'); top.style.height = `${start * CONSOLE_ROW_HEIGHT}px`; top.setAttribute('aria-hidden','true'); fragment.append(top);
  for (let i = start; i < end; i++) {
    const line = consoleWindow.lines[i], row = document.createElement('div');
    row.className = 'console-log-row'; row.dataset.level = consoleLogLevel(line);
    row.textContent = formatConsoleLine(line); row.title = row.textContent;
    row.setAttribute('aria-posinset', String(i + 1)); row.setAttribute('aria-setsize', String(consoleWindow.lines.length)); row.setAttribute('role','listitem');
    fragment.append(row);
  }
  const bottom = document.createElement('div'); bottom.style.height = `${(consoleWindow.lines.length-end)*CONSOLE_ROW_HEIGHT}px`; bottom.setAttribute('aria-hidden','true'); fragment.append(bottom);
  list.replaceChildren(fragment);
}
function renderConsoleLines(lines, server) {
  const box = elements.consoleBox; if (!box) return;
  const query = consoleQuery(), id = String(server?.id || '');
  const filtered = lines.filter(line => !query || String(line).toLowerCase().includes(query));
  const signature = `${id}:${query}:${filtered.length}:${filtered[0] || ''}:${filtered.at(-1) || ''}`;
  if (consoleWindow.signature === signature && box.dataset.rendered === signature && box.querySelector('.console-virtual-list')) return;
  const previousTop = box.scrollTop;
  const same = consoleWindow.serverId === id;
  const oldAnchor = same ? consoleWindow.lines[Math.floor(previousTop/CONSOLE_ROW_HEIGHT)] : undefined;
  consoleWindow = { serverId:id, lines:filtered, start:-1, end:-1, signature };
  box.dataset.rendered = signature; box.dataset.serverId = id;
  const list = document.createElement('div'); list.className = 'console-virtual-list'; list.setAttribute('role','list');
  box.replaceChildren(list); list.style.minHeight = `${filtered.length*CONSOLE_ROW_HEIGHT}px`;
  const anchorIndex = oldAnchor === undefined ? -1 : filtered.indexOf(oldAnchor);
  box.scrollTop = consoleStickToBottom && !consolePause ? box.scrollHeight : same ? (anchorIndex >= 0 ? anchorIndex * CONSOLE_ROW_HEIGHT + previousTop % CONSOLE_ROW_HEIGHT : previousTop) : 0;
  drawConsoleWindow();
}

function closeConsoleStream() {
  if (state.consoleStream) {
    try { state.consoleStream.close(); } catch {}
  }
  state.consoleStream = null;
  state.consoleStreamServerId = null;
  state.consoleStreamReady = false;
  consoleConnection('Disconnected');
}

function showConsoleSwitchImmediately() {
  const server = activeServer();
  if (!elements.consoleBox || state.activeView !== 'console' || !server) return;
  elements.consoleBox.dataset.rendered = '';
  elements.consoleBox.dataset.serverId = '';
  const cached = state.consoleLineCache[server.id];
  if (cached?.length) renderConsoleLines(cached, server);
  else elements.consoleBox.innerHTML = `<div>[NexusPanel] Opening live console for ${escapeHtml(server.name)}...</div>`;
}

function openConsoleStream(server) {
  if (!server || typeof EventSource !== 'function') return false;
  if (state.consoleStream && state.consoleStreamServerId === server.id) return true;
  closeConsoleStream();
  state.consoleStreamServerId = server.id;
  state.consoleStreamReady = false;
  const stream = new EventSource(`/api/servers/${encodeURIComponent(server.id)}/console/stream`);
  state.consoleStream = stream;
  consoleConnection('Connecting…');
  stream.onopen = () => { if (state.consoleStream === stream) consoleConnection('Live'); };
  stream.addEventListener('snapshot', (event) => {
    if (state.activeView !== 'console' || state.activeServerId !== server.id) return;
    state.consoleStreamReady = true;
    state.consolePendingLines = state.consolePendingLines.filter((item) => item.serverId !== Number(server.id));
    const payload = safeJsonParse(event.data);
    const lines = Array.isArray(payload.lines) ? payload.lines : [];
    state.consoleLineCache[server.id] = lines;
    if (payload.status && server.status !== payload.status) {
      server.status = payload.status;
      renderStats();
      updateLiveServerDom();
    }
    renderConsoleLines(lines, server);
    syncConsoleActionButtons(server, payload.status || server.status);
  });
  const receiveLines = (event) => {
    if (state.activeView !== 'console' || state.activeServerId !== server.id) return;
    state.consoleStreamReady = true;
    const payload = safeJsonParse(event.data);
    const incoming = Array.isArray(payload.lines) ? payload.lines : payload.line ? [payload.line] : [];
    if (!incoming.length) return;
    const lines = state.consoleLineCache[server.id] || [];
    lines.push(...incoming);
    if (lines.length > 600) lines.splice(0, lines.length - 600);
    state.consoleLineCache[server.id] = lines;
    appendConsoleImmediate(incoming.at(-1), server.id);
    elements.consoleBox.dataset.serverId = String(server.id);
  };
  stream.addEventListener('line', receiveLines);
  stream.addEventListener('lines', receiveLines);
  stream.addEventListener('ping', (event) => {
    if (state.activeView !== 'console' || state.activeServerId !== server.id) return;
    const payload = safeJsonParse(event.data);
    if (payload.status) syncConsoleActionButtons(server, payload.status);
  });
  stream.addEventListener('metrics', (event) => {
    if (state.activeView !== 'console' || state.activeServerId !== server.id) return;
    state.consoleStreamReady = true;
    const payload = safeJsonParse(event.data);
    if (payload.server?.status && server.status !== payload.server.status) {
      server.status = payload.server.status;
      renderStats();
      updateLiveServerDom();
    }
    renderConsoleMetrics(server, payload.server);
    syncConsoleActionButtons(server, payload.server?.status || server.status);
  });
  stream.onerror = () => {
    if (state.consoleStream !== stream) return;
    state.consoleStreamReady = false; consoleConnection('Reconnecting…');
  };
  return true;
}

async function renderConsole({ force = false, timeoutMs = 1200 } = {}) {
  const server = activeServer();
  if (!elements.consoleBox) return;
  if (!server) {
    elements.consoleBox.innerHTML = '<div>[NexusPanel] Create a server to use console.</div>';
    if (elements.consoleMetrics) elements.consoleMetrics.innerHTML = '';
    return;
  }
  prepareConsoleShell(server);
  openConsoleStream(server);
  const serverId = server.id;
  const now = Date.now();
  if (!force && now - Number(state.consolePollAt[serverId] || 0) < 45) return;
  state.consolePollAt[serverId] = now;
  if (state.consoleInFlight[serverId]) return;
  const renderToken = ++consoleRenderToken;
  state.consoleInFlight[serverId] = true;
  try {
    const needsMetrics = now - Number(state.consoleMetricsAt[serverId] || 0) >= 1000;
    const data = await api(`/api/servers/${server.id}/console`, { timeoutMs }).catch((error) => {
      if (error.code === 'timeout') return { lines: state.consoleLineCache[serverId] || [], timedOut: true };
      return { lines: [], error: error.message };
    });
    if (renderToken !== consoleRenderToken || state.activeServerId !== serverId) return;
    if (elements.serverConfigForm?.dataset.dirty !== '1') fillServerConfigForm(server);
    if (elements.serverConfigForm) elements.serverConfigForm.hidden = !can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS);
    if (elements.commandForm) elements.commandForm.hidden = !can(CAPABILITIES.CONSOLE_COMMAND, state.permissions.SEND_COMMANDS);
    if (data.status && server.status !== data.status) {
      server.status = data.status;
      renderStats();
      updateLiveServerDom();
    }
    syncConsoleActionButtons(server, data.status || server.status);
    if (data.timedOut && (state.consoleLineCache[serverId] || []).length) return;
    const lines = data.lines.length
      ? data.lines
      : data.error
        ? [`[NexusPanel] Console unavailable: ${data.error}`]
        : server.installStatus !== 'installed'
          ? [`[NexusPanel] ${server.name} is ${data.status || server.status}.`, '[NexusPanel] Install server software before starting.']
          : [`[NexusPanel] ${server.name} is ${data.status || server.status}.`, '[NexusPanel] No panel logs have been recorded yet. Press Start to begin.'];
    if (!state.consoleStreamReady || state.consoleStreamServerId !== serverId) {
      state.consoleLineCache[serverId] = lines;
      renderConsoleLines(lines, server);
    }
    if (needsMetrics) renderConsoleMetricsSoon(server, serverId, renderToken);
    renderPresence(server).catch(() => {});
  } finally {
    state.consoleInFlight[serverId] = false;
  }
}

async function renderConsoleMetricsSoon(server, serverId, renderToken) {
  state.consoleMetricsAt[serverId] = Date.now();
  const serverMetrics = await api(`/api/servers/${server.id}/metrics`, { timeoutMs: 1200 }).catch(() => null);
  if (renderToken !== consoleRenderToken || state.activeView !== 'console' || state.activeServerId !== serverId) return;
  renderConsoleMetrics(server, serverMetrics);
}

async function loadPluginMarketplace({ featured = false } = {}) {
  const server = activeServer();
  if (!server || !elements.modrinthGrid) return;
  if (server.softwareKey === 'bedrock-vanilla') {
    elements.modrinthGrid.innerHTML = '<p class="empty-state">Bedrock Dedicated Server packs need behavior/resource pack registration. Use File Manager for now; PocketMine plugins are available after switching software.</p>';
    return;
  }
  const payload = formData(elements.modrinthForm);
  const source = server.softwareKey === 'pocketmine' ? 'poggit' : 'modrinth';
  const query = featured ? '' : String(payload.query || '');
  const loader = source === 'modrinth' ? String(payload.loader || '') : '';
  const selectedGameVersion = source === 'modrinth' ? String(payload.gameVersion || '') : '';
  const gameVersion = selectedGameVersion === 'Loading versions...' ? String(server.softwareVersion || '') : selectedGameVersion;
  const projectType = source === 'modrinth' ? String(payload.projectType || 'plugin') : '';
  const signature = `${source}:${server.id}:${query}:${loader}:${gameVersion}:${projectType}`;
  if (featured && state.pluginSearchSignature === signature && elements.modrinthGrid.children.length) return;
  state.pluginSearchSignature = signature;
  const requestId = ++state.pluginMarketplaceRequestId;
  elements.modrinthGrid.innerHTML = '<p class="empty-state">Loading marketplace cards...</p>';
  const params = new URLSearchParams({ serverId: server.id, query });
  if (loader) params.set('loader', loader);
  if (gameVersion) params.set('version', gameVersion);
  if (projectType) params.set('projectType', projectType);
  try {
    const data = await api(`/api/${source}/search?${params}`, { timeoutMs: 18000 });
    if (requestId !== state.pluginMarketplaceRequestId || activeServer()?.id !== server.id) return;
    elements.modrinthGrid.innerHTML = (data.hits || []).map((project) => `
    <article class="modrinth-card">
      <div class="status-row">
        <strong>${escapeHtml(project.title)}</strong>
        <span class="pill">${Number(project.downloads || 0).toLocaleString()} downloads</span>
      </div>
      <p>${escapeHtml(project.description || '')}</p>
      ${project.iconUrl ? `<img class="plugin-icon" src="${escapeHtml(project.iconUrl)}" alt="">` : ''}
      <div class="template-tags">${(project.categories || []).slice(0, 5).map((item) => `<span>${escapeHtml(item)}</span>`).join('')}</div>
      <div class="install-track" hidden><span style="width:0%"></span></div>
      ${source === 'modrinth' ? '<button class="secondary" type="button" data-action="load-modrinth-versions">Choose release</button><label class="release-picker" hidden>Release <select data-release-id></select></label>' : ''}
      <button type="button"
        data-action="${source === 'poggit' ? 'install-poggit' : 'install-modrinth'}"
        data-project-id="${escapeHtml(project.projectId || '')}"
        data-project-name="${escapeHtml(project.title)}"
        data-download-url="${escapeHtml(project.downloadUrl || '')}"
        data-file-name="${escapeHtml(project.fileName || '')}" ${source === 'modrinth' ? 'disabled' : ''}>Install</button>
    </article>
    `).join('') || `<p class="empty-state">${escapeHtml(data.message || `No ${source} items found. Try a broader search.`)}</p>`;
  } catch (error) {
    if (requestId !== state.pluginMarketplaceRequestId || activeServer()?.id !== server.id) return;
    elements.modrinthGrid.innerHTML = `
    <p class="empty-state">Marketplace unavailable: ${escapeHtml(error.message)}</p>
    <button class="secondary" type="button" data-action="retry-plugin-marketplace">Try again</button>
    `;
    console.error(`${source} marketplace request failed:`, error);
  }
}

function appendConsoleImmediate(line, serverId = state.activeServerId) {
  if (!elements.consoleBox || !line || Number(serverId) !== Number(state.activeServerId)) return;
  if (state.consoleRenderFrame) return;
  const schedule = window.requestAnimationFrame || (callback => window.setTimeout(callback, 16));
  state.consoleRenderFrame = schedule(() => {
    state.consoleRenderFrame = 0;
    if (state.activeView !== 'console' || Number(state.activeServerId) !== Number(serverId)) return;
    renderConsoleLines(state.consoleLineCache[serverId] || [], activeServer());
  });
}

async function renderPresence(server) {
  if (!elements.presencePanel || !server) return;
  const now = Date.now();
  // Throttle per server: a global timestamp kept showing the previous
  // server's collaborators for up to three seconds after switching servers.
  const presenceKey = Number(server.id);
  if (now - Number(state.presenceAtByServer?.get(presenceKey) || 0) < 3000) return;
  if (!state.presenceAtByServer) state.presenceAtByServer = new Map();
  state.presenceAtByServer.set(presenceKey, now);
  api('/api/presence', {
    method: 'POST',
    body: JSON.stringify({ serverId: server.id, view: state.activeView, label: server.name }),
  }).catch(() => {});
  const data = await api(`/api/presence?serverId=${encodeURIComponent(server.id)}`).catch(() => ({ users: [] }));
  const users = (data.users || []).filter((user) => !user.self).slice(0, 5);
  elements.presencePanel.innerHTML = users.length
    ? users.map((user) => `<div class="plugin-row"><div><strong>${escapeHtml(user.name || user.email)}</strong><div class="muted">Viewing ${escapeHtml(user.view || 'panel')} now</div></div><span class="badge is-on">Live</span></div>`).join('')
    : '<div class="plugin-row"><div><strong>Live collaborators</strong><div class="muted">No other owner/admin is viewing this server right now.</div></div><span class="badge">Solo</span></div>';
}

function syncConsoleActionButtons(server, status) {
  const surface = elements.consoleBox?.closest('.tool-surface');
  if (!surface) return;
  const isOnline = status === 'online';
  const installed = server.installStatus === 'installed';
  const set = (action, disabled) => {
    const button = surface.querySelector(`[data-action="${action}"]`);
    if (button) button.disabled = disabled;
  };
  const show = (action, visible) => {
    const button = surface.querySelector(`[data-action="${action}"]`);
    if (button) button.hidden = !visible;
  };
  show('start-server', can(CAPABILITIES.SERVER_START, state.permissions.POWER_SERVERS));
  show('stop-server', can(CAPABILITIES.SERVER_STOP, state.permissions.POWER_SERVERS));
  show('restart-server', can(CAPABILITIES.SERVER_RESTART, state.permissions.POWER_SERVERS));
  show('kill-server', can(CAPABILITIES.SERVER_KILL, state.permissions.POWER_SERVERS));
  show('fix-server', can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS));
  set('start-server', isOnline || !installed);
  set('stop-server', !isOnline);
  set('restart-server', !isOnline);
  set('kill-server', !isOnline);
}

function formatUptime(startedAt) {
  if (!startedAt) return 'Offline';
  const seconds = Math.max(0, Math.floor((Date.now() - Number(startedAt)) / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds % 60}s`;
}

function renderConsoleMetrics(server, serverMetrics) {
  if (!elements.consoleMetrics || !serverMetrics) {
    if (elements.consoleMetrics) elements.consoleMetrics.innerHTML = '';
    return;
  }
  if (!server) return;
  const serverUsedBytes = Number(serverMetrics?.rssBytes ?? Number(serverMetrics?.rssMb || 0) * 1024 * 1024);
  const serverLimitBytes = Number(serverMetrics?.maxMemoryMb || 0) * 1024 * 1024;
  const serverRamPercent = serverLimitBytes ? Math.min(100, Math.round((serverUsedBytes / serverLimitBytes) * 100)) : 0;
  const serverCpuLabel = serverMetrics?.status === 'online' && serverMetrics?.metricSource !== 'unavailable'
    ? `${Number(serverMetrics.cpuPercent || 0).toFixed(1).replace(/\.0$/, '')}%`
    : serverMetrics?.status === 'online' ? 'Sampling...' : 'Offline';
  const history = state.metricHistory[server.id] || [];
  history.push({
    serverCpu: Number(serverMetrics?.cpuPercent || 0),
    serverRam: serverRamPercent,
    players: Number(serverMetrics?.playerCount || 0),
    uptime: serverMetrics?.status === 'online' ? 100 : 0,
  });
  while (history.length > 36) history.shift();
  state.metricHistory[server.id] = history;

  const cards = [
    { key: 'serverCpu', label: 'Server CPU', value: serverCpuLabel, percent: serverMetrics?.cpuPercent || 0 },
    { key: 'serverRam', label: 'Server RAM', value: serverMetrics?.status === 'online' ? `${formatBytes(serverUsedBytes)} / ${formatBytes(serverLimitBytes)}` : 'Offline', percent: serverRamPercent },
    { key: 'players', label: 'Players', value: `${serverMetrics ? serverMetrics.playerCount : 0}`, percent: Math.min(100, (serverMetrics?.playerCount || 0) * 8) },
    { key: 'uptime', label: 'Uptime', value: formatUptime(serverMetrics.startedAt), percent: serverMetrics.status === 'online' ? 100 : 0 },
  ];
  const metricsBox = elements.consoleMetrics;
  // Replace the whole block only when the card set changes. Re-creating the
  // four cards and 144 sparkline bars every second restarted their CSS
  // transitions (visible flicker) and burned main-thread time while the
  // console scrolled.
  if (metricsBox.dataset.metricsServer !== String(server.id) || metricsBox.children.length !== cards.length) {
    metricsBox.dataset.metricsServer = String(server.id);
    metricsBox.innerHTML = cards.map((card) => metricCard(card.label, card.value, card.percent, history, card.key)).join('');
    return;
  }
  cards.forEach((card, index) => {
    const node = metricsBox.children[index];
    if (!node) return;
    const valueNode = node.querySelector('.metric-head strong');
    if (valueNode && valueNode.textContent !== card.value) valueNode.textContent = card.value;
    const bar = node.querySelector('.metric-bar i');
    if (bar) bar.style.width = `${Math.max(0, Math.min(100, Math.round(Number(card.percent) || 0)))}%`;
    const sparkBars = node.querySelectorAll('.metric-spark i');
    for (let i = 0; i < sparkBars.length && i < history.length; i += 1) {
      sparkBars[i].style.height = `${Math.max(8, Math.min(100, Number(history[i][card.key]) || 0))}%`;
    }
  });
}

function metricCard(label, value, percent, history, key) {
  const safePercent = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  return `
    <article class="metric-card">
      <div class="metric-head"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>
      <div class="metric-bar"><i style="width:${safePercent}%"></i></div>
      <div class="metric-spark">${history.map((item) => `<i style="height:${Math.max(8, Math.min(100, Number(item[key]) || 0))}%"></i>`).join('')}</div>
    </article>
  `;
}

async function renderProperties() {
  const server = activeServer();
  if (!elements.propertyForm) return;
  if (!server) {
    elements.propertyForm.innerHTML = '<p class="empty-state">Create a server to edit properties.</p>';
    return;
  }
  const data = await api(`/api/servers/${server.id}/properties`);
  elements.propertyForm.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Properties</p><h2>${escapeHtml(server.name)}</h2></div><button type="submit">Save properties</button></div>
    <div class="property-grid">
      ${data.schema.map((item) => propertyControl(item, data.values[item.key])).join('')}
    </div>
  `;
}

function propertyControl(item, value = '') {
  if (item.type === 'boolean') {
    const checked = String(value) === 'true' ? 'checked' : '';
    return `<label class="property-card property-toggle"><span class="property-name">${escapeHtml(item.label)}</span><span class="switch"><input name="${escapeHtml(item.key)}" type="checkbox" ${checked}><span></span></span></label>`;
  }
  if (item.type === 'select') {
    return `<label class="property-card"><span class="property-name">${escapeHtml(item.label)}</span><select name="${escapeHtml(item.key)}">${item.options.map((option) => `<option value="${escapeHtml(option)}" ${String(value) === option ? 'selected' : ''}>${escapeHtml(option)}</option>`).join('')}</select></label>`;
  }
  return `<label class="property-card"><span class="property-name">${escapeHtml(item.label)}</span><input name="${escapeHtml(item.key)}" type="${item.type === 'number' ? 'number' : item.type === 'password' ? 'password' : 'text'}" value="${escapeHtml(value)}"></label>`;
}

async function renderWhitelist() {
  const server = activeServer();
  if (!elements.whitelistList) return;
  if (!server) {
    elements.whitelistList.innerHTML = '<p class="empty-state">Create a server to manage whitelist.</p>';
    return;
  }
  const data = await api(`/api/servers/${server.id}/whitelist?ts=${Date.now()}`);
  const clearButton = data.players.length ? '<button class="danger" type="button" data-action="clear-whitelist">Remove All</button>' : '';
  elements.whitelistList.innerHTML = data.players.map((player) => `
    <div class="plugin-row">
      <div><strong>${escapeHtml(player.name || 'Unknown')}</strong><div class="muted">${escapeHtml(player.uuid || player.xuid || 'Bedrock allowlist')}</div></div>
      <button class="danger" type="button" data-action="delete-whitelist" data-player-name="${escapeHtml(player.name || '')}">Remove</button>
    </div>
  `).join('') + clearButton || '<p class="empty-state">No whitelisted players yet.</p>';
}

async function renderFiles() {
  const server = activeServer();
  const renderToken = ++fileRenderToken;
  const requestId = ++fileSearchRequestId;
  if (!elements.fileList) return;
  const editor = elements.fileEditor;
  if (editor && !editor.hidden && editor.dataset.dirty === '1') {
    const editedPath = editor.elements.path.value;
    const sameFile = server
      && editor.dataset.serverId === String(server.id)
      && !fileSearchQuery.trim()
      && filePath === editedPath;
    if (sameFile) return;
    if (!confirm(`Discard unsaved changes to ${editedPath || 'this file'}?`)) {
      filePath = editedPath;
      fileSearchQuery = '';
      const search = document.querySelector('#fileSearch');
      if (search) search.value = '';
      return;
    }
    editor.dataset.dirty = '0';
  }
  if (!server) {
    elements.fileList.innerHTML = '<p class="empty-state">Create a server to browse files.</p>';
    return;
  }
  const query = fileSearchQuery.trim();
  if (fileSearchController) fileSearchController.abort();
  fileSearchController = null;
  const editorWasOpen = Boolean(editor && !editor.hidden);
  if (query) {
    if (elements.fileEditor) elements.fileEditor.hidden = true;
    if (elements.filePreview) elements.filePreview.hidden = true;
  }
  if (query && query.length < 2) {
    clearFileSkeleton();
    updateFileStatusBar([]);
    elements.fileList.innerHTML = '<p class="empty-state">Enter at least two characters to search this server.</p>';
    if (elements.fileSearchStatus) {
      elements.fileSearchStatus.hidden = false;
      elements.fileSearchStatus.textContent = 'Type at least two characters to start searching.';
    }
    return;
  }
  fileSearchController = new AbortController();
  const currentFolderPath = editorWasOpen
    ? filePath.split('/').slice(0, -1).join('/')
    : filePath;
  const searchScopePath = fileSearchScope === 'folder'
    ? currentFolderPath
    : '';
  const endpoint = query
    ? `/api/servers/${server.id}/files/search?q=${encodeURIComponent(query)}&mode=${encodeURIComponent(fileSearchMode)}&path=${encodeURIComponent(searchScopePath)}`
    : `/api/servers/${server.id}/files?path=${encodeURIComponent(filePath)}`;
  const skeletonDelay = setTimeout(() => { if (renderToken === fileRenderToken) showFileSkeleton(); }, 180);
  const data = await api(endpoint, { signal: fileSearchController?.signal, timeoutMs: query ? 120000 : 30000 }).catch((error) => {
    if (error.name !== 'AbortError' && renderToken === fileRenderToken) showToast(error.message);
    return null;
  }).finally(() => clearTimeout(skeletonDelay));
  if (renderToken !== fileRenderToken || requestId !== fileSearchRequestId || activeServer()?.id !== server.id) return;
  if (!data) {
    clearFileSkeleton();
    return;
  }
  const serverRunning = server.status === 'online';
  const liveNotice = document.querySelector('#fileLiveNotice');
  if (liveNotice) liveNotice.hidden = !serverRunning;
  if (elements.filePathLabel) {
    // Keep the breadcrumb trail alive during a search: replacing it with the
    // raw query text removed every way back into the folder tree.
    renderFilePathBreadcrumbs(data.path || searchScopePath || '');
    if (query) {
      const chip = document.createElement('span');
      chip.className = 'file-path-query';
      chip.textContent = `Search: ${query}`;
      elements.filePathLabel.append(chip);
    }
  }
  if (data.results) {
    if (elements.fileEditor) elements.fileEditor.hidden = true;
    if (elements.filePreview) elements.filePreview.hidden = true;
    const location = `${server.id}:search:${searchScopePath}:${query}:${fileSearchMode}`;
    if (fileListLocation !== location) elements.fileList.scrollTop = 0;
    fileListLocation = location;
    renderFileEntries(data.results, query ? 'No files match this search.' : 'Folder is empty.');
    if (elements.fileSearchStatus) {
      elements.fileSearchStatus.hidden = !query;
      const modeLabel = data.mode === 'content' ? 'text content' : 'names and paths';
      const scopeLabel = data.scope ? ` in /${data.scope}` : '';
      const skippedLabel = data.skippedFiles ? ` ${data.skippedFiles} oversized file(s) skipped.` : '';
      const limitLabel = data.truncated ? ` · scan reached its safety limit.${skippedLabel} Refine the search.` : '';
      elements.fileSearchStatus.textContent = query
        ? `${data.results.length} match${data.results.length === 1 ? '' : 'es'} in ${modeLabel}${scopeLabel}${limitLabel}.`
        : '';
    }
    return;
  }
  if (elements.fileSearchStatus) {
    elements.fileSearchStatus.hidden = true;
    elements.fileSearchStatus.textContent = '';
  }
  if (data.type === 'file') {
    elements.fileList.innerHTML = '';
    const emptyStatus = document.querySelector('#fileStatusBar');
    if (emptyStatus) {
      emptyStatus.hidden = true;
      emptyStatus.textContent = '';
    }
    if (data.editable) {
      if (elements.filePreview) elements.filePreview.hidden = true;
      if (elements.fileEditor) {
        const signature = `${server.id}:${data.path}:${data.size}:${Number(data.modifiedAt) || 0}`;
        const editorDirty = elements.fileEditor.dataset.dirty === '1';
        const sameFile = elements.fileEditor.dataset.serverId === String(server.id)
          && elements.fileEditor.path.value === data.path;
        const changedOnDisk = sameFile && signature !== openFileSignature;
        // Avoid replacing editor content (and losing the caret) when the file
        // has not changed since the last render. Unsaved local edits are never
        // silently overwritten by a background refresh.
        elements.fileEditor.hidden = false;
        if (!sameFile || (!editorDirty && changedOnDisk)) {
          elements.fileEditor.path.value = data.path;
          elements.fileEditor.content.value = data.content;
          elements.fileEditor.dataset.dirty = '0';
          elements.fileEditor.dataset.serverId = String(server.id);
          openFileSignature = signature;
          const editorStatus = document.querySelector('#fileEditorStatus');
          if (editorStatus) {
            editorStatus.textContent = 'Saved';
            editorStatus.classList.remove('is-unsaved');
          }
          const saveButton = elements.fileEditor.querySelector('[type="submit"]');
          const deleteButton = elements.fileEditor.querySelector('[data-action="file-delete"]');
          if (saveButton) saveButton.disabled = false;
          if (deleteButton) deleteButton.disabled = false;
        } else if (changedOnDisk && editorDirty) {
          const editorStatus = document.querySelector('#fileEditorStatus');
          if (editorStatus) {
            editorStatus.textContent = 'Unsaved changes · file changed on disk';
            editorStatus.classList.add('is-unsaved');
          }
        }
        if (pendingEditorFind) {
          const findInput = document.querySelector('#fileEditorFind');
          if (findInput) findInput.value = pendingEditorFind.text || '';
          const target = pendingEditorFind;
          pendingEditorFind = null;
          navigateEditorToMatch(target);
        }
      }
    } else {
      if (elements.fileEditor) elements.fileEditor.hidden = true;
      openFileSignature = '';
      renderFilePreview(data, server);
    }
    return;
  }
  if (elements.fileEditor) elements.fileEditor.hidden = true;
  if (elements.filePreview) elements.filePreview.hidden = true;
  const location = `${server.id}:folder:${data.path || ''}`;
  if (fileListLocation !== location) elements.fileList.scrollTop = 0;
  fileListLocation = location;
  renderFileEntries(data.entries);
}

function fileEntryMarkup(entry, selectedPaths) {
  const matches = Array.isArray(entry.matches) ? entry.matches : [];
  // Search returns paths relative to the server root so actions can use them
  // directly. Show the path relative to the current folder, like normal browse
  // mode, and never expose the internal server directory identifier in UI.
  const displayPath = fileSearchQuery.trim()
    ? String(entry.path || '').split('/').filter(Boolean).slice(-2).join('/')
    : String(entry.path || '');
  const matchCount = Number(entry.matchCount || matches.length);
  const matchSummary = matches.length
    ? `<span class="file-match-summary">${matchCount} match${matchCount === 1 ? '' : 'es'} · line ${matches[0].line}</span>`
    : '';
  const firstMatch = matches.length ? matches[0] : null;
  const matchList = matches.length
    ? `<div class="file-match-list">${matches.slice(0, 8).map((match) => `
        <button class="file-match" type="button" data-action="file-open-match" data-file-path="${escapeHtml(entry.path)}" data-find-text="${escapeHtml(fileSearchQuery)}" data-find-line="${Number(match.line) || 1}" data-find-column="${Number(match.column) || 1}" data-find-offset="${Number(match.offset) || 0}" title="Open line ${Number(match.line) || 1}, column ${Number(match.column) || 1}">
          <span>Ln ${Number(match.line) || 1}, Col ${Number(match.column) || 1}</span>
          <code>${escapeHtml(String(match.text || '').trim().slice(0, 160))}</code>
        </button>`).join('')}${matches.length > 8 ? `<small class="muted">${matches.length - 8} more match${matches.length - 8 === 1 ? '' : 'es'} in this file</small>` : ''}</div>`
    : '';
  return `
  <div class="file-row" data-file-row="${escapeHtml(entry.path)}">
    <label class="file-check"><input type="checkbox" class="file-pick" value="${escapeHtml(entry.path)}" data-file-type="${escapeHtml(entry.type)}" ${selectedPaths.has(entry.path) ? 'checked' : ''}><span></span></label>
    <button class="file-open" type="button" data-action="file-open" data-file-path="${escapeHtml(entry.path)}" ${firstMatch ? `data-find-text="${escapeHtml(fileSearchQuery)}" data-find-line="${Number(firstMatch.line) || 1}" data-find-column="${Number(firstMatch.column) || 1}" data-find-offset="${Number(firstMatch.offset) || 0}"` : ''}>
      <span class="file-icon">${fileTypeIcon(entry)}</span>
      <span class="file-main"><strong>${escapeHtml(entry.name)}</strong><small>${entry.type === 'directory' ? 'Folder' : `${escapeHtml(fileTypeLabel(entry))} · ${formatBytes(entry.size)}`}</small>${matchSummary}</span>
    </button>
    <div class="file-meta"><code title="${escapeHtml(displayPath)}">${escapeHtml(displayPath)}</code><time>${entry.modifiedAt ? escapeHtml(formatPanelDate(entry.modifiedAt)) : ''}</time>${matchList}</div>
    <button class="file-context-trigger" type="button" data-action="file-show-context" data-file-path="${escapeHtml(entry.path)}" aria-label="More actions for ${escapeHtml(entry.name)}" aria-haspopup="menu" aria-expanded="false">...</button>
  </div>`;
}

function clearFileSkeleton() {
  if (!elements.fileList) return;
  elements.fileList.querySelectorAll(':scope > .skeleton-row').forEach((row) => row.remove());
}

/**
 * Placeholder rows shown only for the first paint of a folder, so the panel
 * never flashes an empty box while the listing is in flight.
 */
function showFileSkeleton(count = 6) {
  const list = elements.fileList;
  if (!list || list.querySelector('[data-file-row]')) return;
  clearFileSkeleton();
  const holder = document.createElement('div');
  holder.innerHTML = Array.from({ length: count }, () => `
    <div class="file-row skeleton-row" aria-hidden="true">
      <span class="skeleton-dot"></span>
      <span class="skeleton-line w-60"></span>
      <span class="skeleton-line w-35"></span>
      <span class="skeleton-line w-20"></span>
    </div>`).join('');
  list.append(...holder.children);
}

/**
 * Render the file list without destroying the DOM on every refresh.
 * Rows are reused in place via signature diffing, so scroll position stays
 * put. Only rows that actually changed are re-rendered; rows that disappeared
 * are removed; new rows are inserted, then the list is ordered with the
 * minimum number of DOM moves.
 */
function renderFileEntries(entries = [], emptyText = 'Folder is empty. Create a file or paste config here.') {
  const list = elements.fileList;
  if (!list) return;
  clearFileSkeleton();
  fileEntriesCache = Array.isArray(entries) ? entries : [];
  entries = sortFileEntries(fileEntriesCache);
  updateFileStatusBar(entries);
  const scrollTop = list.scrollTop;
  const selectedPaths = new Set(selectedFilePaths());
  const active = document.activeElement;
  const focusedRowPath = active?.closest?.('[data-file-row]')?.dataset.fileRow || '';
  const focusedAction = active?.dataset?.action || '';
  const focusedSelectionStart = typeof active?.selectionStart === 'number' ? active.selectionStart : null;
  const focusedSelectionEnd = typeof active?.selectionEnd === 'number' ? active.selectionEnd : null;
  const focusedScrollTop = active?.scrollTop || 0;
  const existingRows = new Map([...list.querySelectorAll('[data-file-row]')].map((row) => [row.dataset.fileRow, row]));
  const seen = new Set();
  // Reuse the DOM only when both the metadata AND the order are unchanged;
  // otherwise a re-sort/rename would keep the stale visual order.
  const existingOrder = [...existingRows.keys()].join('\n');
  const wantedOrder = entries.map((entry) => String(entry?.path || '')).join('\n');
  const signatureMatches = entries.length === existingRows.size
    && existingOrder === wantedOrder
    && entries.every((entry) => {
      const current = existingRows.get(String(entry?.path || ''));
      return current && current.dataset.entrySignature === fileEntrySignature(entry);
    });

  if (entries.length && signatureMatches) {
    for (const entry of entries) {
      const row = existingRows.get(String(entry.path));
      const checkbox = row.querySelector('.file-pick');
      if (checkbox) checkbox.checked = selectedPaths.has(String(entry.path));
    }
    return;
  }

  if (entries.length === 0 && existingRows.size === 0) {
    let empty = list.querySelector(':scope > .empty-state');
    if (!empty) {
      empty = document.createElement('p');
      empty.className = 'empty-state';
      list.append(empty);
    }
    if (empty.textContent !== emptyText) empty.textContent = emptyText;
    return;
  }

  // On first render, parse the complete directory in one detached fragment.
  // Subsequent refreshes retain the incremental reconciliation below.
  if (entries.length && existingRows.size === 0) {
    const valid = entries.filter(entry => String(entry?.path || ''));
    const template = document.createElement('template');
    template.innerHTML = valid.map(entry => fileEntryMarkup(entry, selectedPaths)).join('');
    const rows = template.content.querySelectorAll('[data-file-row]');
    rows.forEach((row, index) => { row.dataset.entrySignature = fileEntrySignature(valid[index]); });
    list.replaceChildren(template.content);
    applyFileManagerLayout();
    list.scrollTop = scrollTop;
    return;
  }

  // Update rows in place. Rows whose metadata did not change are never
  // detached: a blanket innerHTML = '' used to reset focus, hover state and
  // scroll anchoring at the top of large folders. Changed rows are replaced
  // individually and missing rows are inserted, then the list is ordered with
  // the minimum number of moves.
  list.querySelector(':scope > .empty-state')?.remove();
  const ordered = [];
  for (const entry of entries) {
    const path = String(entry?.path || '');
    if (!path) continue;
    seen.add(path);
    const signature = fileEntrySignature(entry);
    let row = existingRows.get(path);
    if (row && row.dataset.entrySignature !== signature) {
      const holder = document.createElement('div');
      holder.innerHTML = fileEntryMarkup(entry, selectedPaths);
      const replacement = holder.firstElementChild;
      if (replacement) {
        replacement.dataset.entrySignature = signature;
        row.replaceWith(replacement);
        row = replacement;
      }
    } else if (!row) {
      const holder = document.createElement('div');
      holder.innerHTML = fileEntryMarkup(entry, selectedPaths);
      row = holder.firstElementChild;
      if (row) row.dataset.entrySignature = signature;
    }
    if (!row) continue;
    row.style.display = '';
    const checkbox = row.querySelector('.file-pick');
    if (checkbox) checkbox.checked = selectedPaths.has(path);
    ordered.push(row);
  }

  // Remove rows no longer in data
  for (const row of existingRows.values()) {
    if (!seen.has(row.dataset.fileRow)) row.remove();
  }

  let previous = null;
  for (const row of ordered) {
    const expected = previous ? previous.nextElementSibling : list.firstElementChild;
    if (expected !== row) list.insertBefore(row, expected);
    previous = row;
  }

  if (!entries.length) {
    let empty = list.querySelector(':scope > .empty-state');
    if (!empty) {
      empty = document.createElement('p');
      empty.className = 'empty-state';
      list.append(empty);
    }
    empty.textContent = emptyText;
  } else {
    list.querySelector(':scope > .empty-state')?.remove();
  }
  applyFileManagerLayout();
  if (list.scrollTop !== scrollTop) list.scrollTop = scrollTop;
  if (focusedRowPath && focusedAction) {
    const nextFocus = list.querySelector(`[data-file-row="${CSS.escape(focusedRowPath)}"]`)
      ?.querySelector(`[data-action="${CSS.escape(focusedAction)}"]`);
    if (nextFocus) {
      nextFocus.focus({ preventScroll: true });
      if (focusedSelectionStart !== null && typeof nextFocus.setSelectionRange === 'function') {
        try { nextFocus.setSelectionRange(focusedSelectionStart, focusedSelectionEnd); } catch {}
      }
      nextFocus.scrollTop = focusedScrollTop;
    }
  }

}

function fileEntrySignature(entry) {
  const matches = Array.isArray(entry.matches) ? entry.matches : [];
  return [
    entry?.type || '',
    entry?.size || 0,
    entry?.modifiedAt || 0,
    entry?.matchCount || matches.length,
    matches[0]?.line || 0,
    matches[0]?.column || 0,
  ].join('|');
}

async function refreshPluginRows() {
  const server = activeServer();
  if (!server || !can(CAPABILITIES.PLUGINS_MANAGE, state.permissions.MANAGE_FILES)) return;
  const data = await api(`/api/servers/${server.id}/plugins`);
  state.plugins = state.plugins.filter((plugin) => plugin.serverId !== server.id).concat(data.plugins || []);
  if (state.activeView === 'plugins' && activeServer()?.id === server.id) renderPlugins();
}

function fileTypeIcon(entry) {
  if (entry.type === 'directory') return '📁';
  return { pdf: 'PDF', document: 'DOC', spreadsheet: 'XLS', presentation: 'PPT', image: 'IMG', audio: 'AUD', video: 'VID', archive: 'ZIP', text: 'TXT' }[entry.kind] || 'FILE';
}

function fileTypeLabel(entry) {
  return { pdf: 'PDF document', document: 'Word document', spreadsheet: 'Spreadsheet', presentation: 'Presentation', image: 'Image', audio: 'Audio', video: 'Video', archive: 'Archive', text: 'Text file' }[entry.kind]
    || (entry.extension ? `${entry.extension.toUpperCase()} file` : 'Binary file');
}

function getToolIcon(toolName) {
  const icons = {
    'server_info': '📊',
    'restart_server': '🔄',
    'stop_server': '⏹️',
    'start_server': '▶️',
    'create_admin': '👤',
    'manage_plugin': '🔌',
    'plugin_inventory': '📦',
    'list_files': '📁',
    'read_file': '📄',
    'write_file': '✏️',
    'console_logs': '📋',
    'console_command': '⌨️',
    'terminal': '💻',
    'panel_events': '📜',
    'full_terminal': '🖥️',
    'apply_file_edit': '✏️', 'preview_file_edit': '🔎', 'compare_files': '📑', 'read_multiple_files': '📚', 'workspace_tree': '📁', 'glob_files': '🔍', 'create_text_file': '📄', 'copy_text_file': '📋', 'validate_config_file': '✓', 'find_code_symbols': '⌘',
  };
  return icons[toolName] || '🔧';
}

function renderFilePreview(file, server) {
  if (!elements.filePreview) return;
  const previewUrl = `/api/servers/${server.id}/files/preview?path=${encodeURIComponent(file.path)}`;
  const downloadUrl = `/api/servers/${server.id}/files/download?path=${encodeURIComponent(file.path)}`;
  let preview = '<p class="empty-state">Safe inline preview is not available for this format. Download it to open with its native application.</p>';
  if (file.kind === 'image') preview = `<img class="document-preview-media" src="${previewUrl}" alt="${escapeHtml(file.path)}">`;
  if (file.kind === 'pdf') preview = `<iframe class="document-preview-frame" src="${previewUrl}" title="PDF preview" sandbox="allow-same-origin"></iframe>`;
  if (file.kind === 'audio') preview = `<audio class="document-preview-media" src="${previewUrl}" controls></audio>`;
  if (file.kind === 'video') preview = `<video class="document-preview-media" src="${previewUrl}" controls></video>`;
  elements.filePreview.hidden = false;
  elements.filePreview.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">${escapeHtml(fileTypeLabel(file))}</p><h2>${escapeHtml(file.path.split('/').at(-1))}</h2></div><a class="button-link" href="${downloadUrl}">Download</a></div>
    <div class="quick-stats"><article><span>Format</span><strong>${escapeHtml((file.extension || 'binary').toUpperCase())}</strong></article><article><span>Size</span><strong>${formatBytes(file.size)}</strong></article><article><span>Mode</span><strong>${file.previewable ? 'Safe preview' : 'Download only'}</strong></article></div>
    ${preview}
  `;
}

function applyFileManagerLayout() {
  const view = document.querySelector('#view-files');
  // Only write the attribute when it actually changed: mutating it on every
  // refresh invalidates style resolution and causes visible reflow.
  if (view && view.dataset.fileLayout !== fileLayoutMode) view.dataset.fileLayout = fileLayoutMode;
  if (elements.fileLayoutButton) {
    const label = `Layout: ${fileLayoutMode[0].toUpperCase()}${fileLayoutMode.slice(1)}`;
    if (elements.fileLayoutButton.textContent !== label) elements.fileLayoutButton.textContent = label;
  }
}

let aiRenderSerial = 0;
let aiExpiryTimer = 0;
let aiMobileMinimized = false;
let aiRetryDraft = null;
const aiThreadSelection = new Map();
function selectedAiThread(server) { return aiThreadSelection.get(String(server?.id)) || ''; }
function aiHistoryUrl(server) { const params=new URLSearchParams({serverId:String(server.id)});const thread=selectedAiThread(server);if(thread)params.set('threadId',thread);return `/api/ai/history?${params}`; }
function aiThreadMarkup(threads,selected) {
  return `<div class="ai-thread-toolbar"><label>Conversation <select id="aiThreadSelect"><option value="" ${!selected?'selected':''}>Default conversation</option>${threads.map(thread=>`<option value="${escapeHtml(thread.id)}" ${thread.id===selected?'selected':''}>${escapeHtml(thread.title)}</option>`).join('')}</select></label><button type="button" class="secondary" data-action="ai-thread-new">New</button><button type="button" class="secondary" data-action="ai-thread-rename" ${!selected?'disabled':''}>Rename</button><button type="button" class="secondary" data-action="ai-thread-delete" ${!selected?'disabled':''}>Delete</button></div>`;
}

function updateAiViewport() {
  const shell = document.querySelector('.ai-expanded');
  if (!shell || !window.visualViewport) return;
  shell.style.setProperty('--ai-viewport-height', `${Math.floor(window.visualViewport.height)}px`);
  shell.style.setProperty('--ai-viewport-top', `${Math.max(0, Math.floor(window.visualViewport.offsetTop))}px`);
}
window.visualViewport?.addEventListener('resize', updateAiViewport);
window.visualViewport?.addEventListener('scroll', updateAiViewport);

// Render only escaped plain text and fenced code; provider output cannot create HTML.
function aiWorkspaceDiffMarkup(result) {
  let data;try{data=typeof result==='string'?JSON.parse(result):result;}catch{return '';}
  if(data?.format!=='changed-region'||typeof data.diff!=='string')return '';
  const lines=data.diff.slice(0,10000).split('\n').filter(Boolean);
  return `<div class="ai-workspace-diff"><div class="ai-workspace-diff-label">${data.verified===true?'Verified edit':'Change preview'} · ${escapeHtml(String(data.path||''))} · +${Number(data.addedLines)||0} / −${Number(data.removedLines)||0}${data.truncated?' · excerpt':''}</div><pre>${lines.map(line=>`<span class="${line.startsWith('+')?'diff-added':line.startsWith('-')?'diff-removed':''}">${escapeHtml(line)}</span>`).join('')}</pre></div>`;
}
function aiReplyMarkup(value) {
  const input=String(value??'');
  const sections=input.split(/^```([^\n`]{0,32})\r?\n([\s\S]*?)^```[ \t]*(?:\r?\n|$)/gm);
  return sections.map((part,i)=>i%3===0?escapeHtml(part):i%3===1?'':`<div class="ai-code-card"><div class="ai-code-header"><span>${escapeHtml(sections[i-1].trim()||'Code')}</span><button type="button" class="secondary" data-ai-copy="code">Copy</button></div><pre><code>${escapeHtml(part)}</code></pre></div>`).join('');
}
document.addEventListener('click',async(event)=>{
  const button=event.target.closest('[data-ai-copy],[data-ai-jump],[data-ai-resume-checkpoint]');if(!button)return;
  const shell=button.closest('.ai-chat-shell');if(!shell)return;
  if(button.hasAttribute('data-ai-resume-checkpoint')){const form=shell.querySelector('#aiChatForm'),input=form?.elements.message;if(!input||form.dataset.aiPending==='1')return;input.value='Continue from the last saved checkpoint. Verify actual server state and previous actions before resuming. Do not repeat successful changes.';input.dispatchEvent(new Event('input'));input.focus();return;}
  if(button.hasAttribute('data-ai-jump')){const box=shell.querySelector('#aiMessages');if(box)box.scrollTop=box.scrollHeight;return;}
  const target=button.dataset.aiCopy==='code'?button.closest('.ai-code-card')?.querySelector('code'):button.closest('.ai-tool-call')?.querySelector('.ai-tool-call-result');
  if(!target)return;
  try{await navigator.clipboard.writeText(target.textContent);button.textContent='Copied';setTimeout(()=>{button.textContent='Copy';},1200);}catch{showToast('Copy unavailable. Select the text manually.');}
});
function aiTaskPlanMarkup(tasks) {
  const items = Array.isArray(tasks) ? tasks.slice(0, 20) : [];
  const labels = { pending: 'Pending', in_progress: 'In progress', completed: 'Completed', blocked: 'Blocked' };
  return items.length ? `<details class="ai-task-plan" open><summary>Task plan · ${items.filter(item => item.status === 'completed').length}/${items.length}</summary><ul>${items.map(item => `<li><span>${escapeHtml(item.title)}</span><small>${escapeHtml(labels[item.status] || 'Pending')}</small></li>`).join('')}</ul></details>` : '';
}


function updateAiAttachment(textarea) {
  const form = textarea?.form;
  if (!form) return;
  form.querySelector('.ai-attachment-status')?.remove();
  if (!textarea.dataset.attachedImage) { textarea.required = true; return; }
  textarea.required = false;
  const status = document.createElement('div');
  status.className = 'ai-attachment-status';
  status.textContent = `Attached: ${textarea.dataset.attachedImageName || 'image'} `;
  const remove = document.createElement('button');
  remove.type = 'button'; remove.className = 'secondary'; remove.textContent = 'Remove';
  remove.addEventListener('click', () => { delete textarea.dataset.attachedImage; delete textarea.dataset.attachedImageName; updateAiAttachment(textarea); });
  status.appendChild(remove); form.querySelector('.ai-compose-toolbar').after(status);
}

async function renderAiChat({ force = false } = {}) {
  const panel = document.querySelector('#aiChatPanel');
  const server = activeServer();
  if (!panel) return;
  const wasExpanded = Boolean(panel.querySelector('.ai-expanded'));
  const oldMessages = panel.querySelector('#aiMessages');
  const previousScroll = panel.dataset.aiServer === String(server?.id) && oldMessages ? oldMessages.scrollTop : null;
  const wasNearBottom = !oldMessages || oldMessages.scrollHeight - oldMessages.scrollTop - oldMessages.clientHeight < 120;

  const previous = panel.querySelector('#aiChatForm textarea');
  if (!force && previous && panel.dataset.aiServer === String(server?.id) && (previous.form.dataset.aiPending === '1' || (Number(panel.dataset.aiExpiresAt) > Date.now() && (document.activeElement === previous || wasExpanded)))) return;
  const draft = previous && panel.dataset.aiServer === String(server?.id) ? { text: previous.value, image: previous.dataset.attachedImage, name: previous.dataset.attachedImageName } : null;
  const serial = ++aiRenderSerial;
  panel.setAttribute('aria-busy', 'true');
  if (!previous) panel.innerHTML = '<p class="muted" role="status">Loading AI chat…</p>';
  let config;
  try {
    config = await api('/api/ai/settings');
  } catch (error) {
    if (serial !== aiRenderSerial || state.activeView !== 'ai') return;
    panel.innerHTML = `<div class="empty-state" role="alert"><strong>AI chat could not load.</strong><p>${escapeHtml(error.message)}</p><button class="secondary" type="button" data-view="ai">Try again</button></div>`;
    panel.removeAttribute('aria-busy');
    return;
  }
  if (serial !== aiRenderSerial || state.activeView !== 'ai') return;
  state.aiConfig = config;
  if (!config.enabled) {
    panel.innerHTML = '<div class="ai-chat-shell"><div class="ai-chat-header"><div><p class="eyebrow">Owner feature</p><h2>AI chat is disabled</h2></div></div><div class="ai-chat-body"><p class="muted">Enable AI chat and configure a provider in Settings. Your provider API key is stored encrypted by the panel.</p><button class="secondary" type="button" data-view="settings">Open Settings</button></div></div>';
    panel.removeAttribute('aria-busy');
    return;
  }
  if (!config.keyConfigured || !config.model) {
    panel.innerHTML = '<div class="ai-chat-shell"><div class="ai-chat-header"><div><p class="eyebrow">Configuration required</p><h2>Finish AI chat setup</h2></div></div><div class="ai-chat-body"><p class="muted">Choose a model and save a provider API key in Settings before unlocking AI chat.</p><button class="secondary" type="button" data-view="settings">Open Settings</button></div></div>';
    panel.removeAttribute('aria-busy');
    return;
  }
  if (!config.expiresAt || config.expiresAt <= Date.now()) {
    panel.innerHTML = `<div class="ai-chat-shell"><div class="ai-chat-header"><div><p class="eyebrow">Private session</p><h2>Unlock AI chat</h2></div></div><div class="ai-chat-body"><p class="muted">${config.passwordConfigured ? 'Enter your AI password.' : 'Choose an AI password for future sessions.'} Standard sessions expire after 10 minutes of inactivity; full-access sessions stay unlocked until stopped or your panel login expires.</p><form id="aiUnlockForm" class="ai-unlock-form"><label>AI password <input name="password" type="password" minlength="12" maxlength="200" autocomplete="current-password" required placeholder="AI password"></label><button type="submit">${config.passwordConfigured ? 'Unlock' : 'Set password and unlock'}</button></form></div></div>`;
    panel.removeAttribute('aria-busy');
    return;
  }
  if (!server) {
    panel.innerHTML = '<div class="ai-chat-shell"><p class="empty-state">Create or select a server to use AI chat.</p><button class="secondary" type="button" data-view="servers">Open Servers</button></div>';
    panel.removeAttribute('aria-busy');
    return;
  }
  let history, threads = [];
  try {
    if (config.saveHistory) {
      const data=await api(`/api/ai/threads?serverId=${encodeURIComponent(server.id)}`);
      threads=Array.isArray(data.threads)?data.threads:[];
      if(selectedAiThread(server)&&!threads.some(thread=>thread.id===selectedAiThread(server)))aiThreadSelection.delete(String(server.id));
    } else aiThreadSelection.delete(String(server.id));
    history = await api(aiHistoryUrl(server));
  } catch (error) {
    if (serial !== aiRenderSerial || state.activeView !== 'ai') return;
    if (error.status === 401) {
      panel.dataset.aiExpiresAt = '0';
      return renderAiChat({ force: true });
    }
    panel.innerHTML = `<div class="empty-state" role="alert"><strong>AI conversation could not load.</strong><p>${escapeHtml(error.message)}</p><button class="secondary" type="button" data-view="ai">Try again</button></div>`;
    panel.removeAttribute('aria-busy');
    return;
  }
  if (serial !== aiRenderSerial || state.activeView !== 'ai' || activeServer()?.id !== server.id) return;
  const bubbles = history.messages.length ? history.messages.map((entry) => {
    const isUser = entry.role === 'user';
    let content = entry.content;
    let thinkingHtml = '';
    if (!isUser && entry.thinking) {
      thinkingHtml = `<details class="ai-thinking" open><summary>💭 Thinking…</summary><div class="ai-thinking-content">${escapeHtml(entry.thinking)}</div></details>`;
    }
    const usefulPluginSummary = entry.steps?.find((step) => step.tool === 'plugin_inventory');
    let pluginSummary = '';
    if (usefulPluginSummary) {
      try {
        const inventory = JSON.parse(usefulPluginSummary.result);
        pluginSummary = `<p class="ai-plugin-summary">Plugins: <strong>${Number(inventory.count) || 0}</strong>${inventory.pluginFiles?.length ? ` · ${Number(inventory.pluginFiles.length)} plugin files found` : ''}</p>`;
      } catch {}
    }
    const steps = entry.steps?.length ? `<div class="ai-tool-calls">${entry.steps.map((step) => {
      let result = step.result;
      let isError = false;
      try { const parsed = JSON.parse(result); result = JSON.stringify(parsed, null, 2); isError = parsed.error !== undefined; } catch {}
      return `<details class="ai-tool-call"><summary class="ai-tool-call-header"><span class="ai-tool-call-icon">${getToolIcon(step.tool)}</span><span class="ai-tool-call-name">${escapeHtml(step.tool.replaceAll('_', ' '))}</span><span class="ai-tool-call-status ${isError ? 'failed' : 'completed'}">${isError ? 'Failed' : 'Completed'}</span></summary>${step.args ? `<div class="ai-tool-call-args">${escapeHtml(JSON.stringify(step.args, null, 2))}</div>` : ''}<div class="ai-tool-copy-row"><button type="button" class="secondary" data-ai-copy="tool">Copy</button></div><div class="ai-tool-call-result ${isError ? 'error' : ''}">${escapeHtml(result)}</div>${aiWorkspaceDiffMarkup(step.result)}</details>`;
    }).join('')}</div>` : '';
    const images = entry.images?.length ? `<div class="ai-images">${entry.images.filter((img) => /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(img)).map((img) => `<img src="${escapeHtml(img)}" alt="Attached image" loading="lazy">`).join('')}</div>` : '';
    return `<div class="ai-row ${isUser ? 'is-user' : 'is-assistant'}"><span class="ai-avatar">${isUser ? 'You' : 'AI'}</span><div class="ai-bubble">${thinkingHtml}<div class="ai-bubble-text">${isUser ? escapeHtml(content) : aiReplyMarkup(content)}</div>${!isUser && /^(Interrupted task recovered from saved checkpoint|Interrupted\.|In-progress checkpoint\.)/.test(String(content||'')) ? '<button type="button" class="secondary" data-ai-resume-checkpoint>Resume checkpoint</button>' : ''}${pluginSummary}${images}${steps}</div></div>`;
  }).join('') : '<div class="ai-empty"><p class="empty-state">Ask about this server or request a repair.</p></div>';
  panel.innerHTML = `<div class="ai-chat-shell"><div class="ai-chat-header"><div><p class="eyebrow">${escapeHtml(config.provider)} · ${escapeHtml(config.model)}</p><h2>AI chat</h2><p class="muted">${escapeHtml(server.name)} · ${config.fullAccess ? 'Full access · until stopped or signed out' : 'expires ' + escapeHtml(new Date(history.expiresAt).toLocaleTimeString())}</p></div><div class="ai-header-actions"><button type="button" class="secondary" data-action="ai-fullscreen" aria-label="Toggle fullscreen" aria-pressed="false">⛶</button><button type="button" class="secondary" data-action="ai-lock">Stop session</button><button type="button" class="secondary" data-action="ai-clear-history">Clear chat</button></div></div><p class="ai-notice muted">${config.fullAccess ? "Full access is enabled: the assistant can run shell commands with panel service privileges across the host." : "The assistant can read server files and logs, edit text files while stopped, send server console commands, and run limited diagnostics."} Content used in the chat is sent to your provider.</p>${config.saveHistory ? aiThreadMarkup(threads,selectedAiThread(server)) : ''}${config.workspaceMemory ? '<div class="ai-memory-toolbar"><span id="aiMemoryStatus" aria-live="polite">Workspace memory enabled</span><button type="button" class="secondary" data-action="ai-memory-status">Memory</button><button type="button" class="secondary" data-action="ai-memory-clear">Clear memory</button></div>' : ''}<div id="aiTaskPlan">${aiTaskPlanMarkup(history.tasks)}</div><div class="ai-messages" id="aiMessages">${bubbles}</div><div class="ai-jump-row"><button type="button" class="secondary" data-ai-jump>↓ Latest</button></div><form id="aiChatForm" class="ai-composer"><div class="ai-compose-toolbar"><button type="button" class="ai-attach" data-action="ai-attach-image" aria-label="Attach image">📷</button><span class="ai-model-badge">${escapeHtml(config.provider)} · ${escapeHtml(config.model)}</span>${config.fullAccess ? '<label class="ai-background-choice"><input type="checkbox" name="background" checked> Background (30 min)</label>' : ''}</div><textarea name="message" rows="1" maxlength="12000" required placeholder="Message AI… (Enter to send, Shift+Enter for a new line)"></textarea><div class="ai-send-actions"><button type="button" class="secondary" data-action="ai-stop-stream" hidden>Stop</button><button type="submit" aria-label="Send message">Send</button></div></form></div>`;
  panel.removeAttribute('aria-busy');
  const messages = panel.querySelector('#aiMessages'); if (messages) messages.scrollTop = wasNearBottom || previousScroll === null ? messages.scrollHeight : previousScroll;
  panel.dataset.aiServer = String(server.id);
  panel.dataset.aiExpiresAt = String(history.expiresAt);
  if (wasExpanded || (!aiMobileMinimized && matchMedia('(max-width: 700px)').matches)) panel.querySelector('[data-action="ai-fullscreen"]')?.click();
  const activeQuery=new URLSearchParams({serverId:String(server.id),threadId:selectedAiThread(server)});
  api('/api/ai/chat/active?'+activeQuery).then(job=>{
    if(!job.active||serial!==aiRenderSerial||!panel.isConnected||panel.dataset.aiServer!==String(server.id)||panel.querySelector('#aiChatForm')?.dataset.aiPending==='1')return;
    const form=panel.querySelector('#aiChatForm'),input=form?.elements.message,send=form?.querySelector('[type="submit"]');if(!form||!input)return;
    form.dataset.aiPending='1';form.dataset.aiTurn=job.id;input.readOnly=!job.canSteer;if(send){send.disabled=!job.canSteer;send.textContent=job.canSteer?(job.steerMode==='queue'?'Queue':'Steer'):'Working…';}
    const bar=document.createElement('div');bar.className='ai-recovered-task';
    const heading=document.createElement('strong'),preview=document.createElement('div'),activity=document.createElement('details'),summary=document.createElement('summary'),details=document.createElement('div');
    preview.className='ai-recovered-preview';summary.textContent='Recent activity';activity.append(summary,details);
    const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent='Stop task';cancel.onclick=async()=>{cancel.disabled=true;try{await api('/api/ai/chat/stream/'+job.id+'/cancel',{method:'POST',body:'{}'});heading.textContent='Stop requested…';}catch(error){showToast(error.message);cancel.disabled=false;}};
    bar.append(heading,preview,activity,cancel);panel.querySelector('#aiMessages')?.append(bar);
    const paint=data=>{heading.textContent=data.status||'Background task running…';preview.textContent=data.reply||data.reasoning||'Working on your request…';details.textContent=(data.tools||[]).map(t=>t.tool+' · '+t.state).join('\n');if(data.tasks?.length){const plan=panel.querySelector('#aiTaskPlan');if(plan)plan.innerHTML=aiTaskPlanMarkup(data.tasks);}};
    paint(job);
    async function poll(){if(serial!==aiRenderSerial||!bar.isConnected||state.activeView!=='ai')return;try{const next=await api('/api/ai/chat/active?'+activeQuery,{timeoutMs:10000});if(!next.active||next.id!==job.id){delete form.dataset.aiPending;delete form.dataset.aiTurn;await renderAiChat({force:true});return;}paint(next);}catch(error){heading.textContent='Connection interrupted; checking task status…';if(error.status===401){delete form.dataset.aiPending;await renderAiChat({force:true});return;}}if(bar.isConnected)setTimeout(poll,1800);}
    setTimeout(poll,1800);
  }).catch(()=>{});
  const composer = panel.querySelector('#aiChatForm textarea');
  if (composer) {
    if (draft) { composer.value = draft.text; if (draft.image) { composer.dataset.attachedImage = draft.image; composer.dataset.attachedImageName = draft.name || 'image'; composer.required = false; } }
    updateAiAttachment(composer);
    const grow = () => { composer.style.height = 'auto'; composer.style.height = `${Math.min(96, composer.scrollHeight)}px`; };
    composer.addEventListener('input', grow);
    composer.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && window.matchMedia('(hover: hover) and (pointer: fine)').matches) { event.preventDefault(); composer.form.requestSubmit(); }
    });
    grow();
  }
  clearTimeout(aiExpiryTimer);
  if (!config.fullAccess) aiExpiryTimer = setTimeout(() => { if (state.activeView === 'ai') renderAiChat({ force: true }).catch((error) => showToast(error.message)); }, Math.max(0, history.expiresAt - Date.now()) + 50);
}

function renderSettings() {
  if (!elements.settingsPanel) return;
  const settings = state.settings || {};
  const update = settings.updateStatus || {};
  const isHost = settings.edition === 'host';
  const server = activeServer();
  const canManageServer = Boolean(server) && can(CAPABILITIES.SERVER_MANAGE, state.permissions.MANAGE_SERVERS);
  const canManageSettings = can(CAPABILITIES.SETTINGS_MANAGE, state.permissions.MANAGE_ADMINS);
  const selectedZone = settings.timeZone || 'UTC';
  if (state.user?.role === 'owner' && !state.aiConfig && !state.aiConfigLoading) {
    state.aiConfigLoading = true;
    api('/api/ai/settings').then((config) => { state.aiConfig = config; if (state.activeView === 'settings') renderSettings(); }).catch((error) => showToast(error.message)).finally(() => { state.aiConfigLoading = false; });
  }
  const zoneOptions = timeZones.map((zone) => `<option value="${escapeHtml(zone)}" ${zone === selectedZone ? 'selected' : ''}>${escapeHtml(zone)}</option>`).join('');
  const visibleNavOrder = [...document.querySelectorAll('.nav-list [data-view]')].map((button) => ({
    key: button.dataset.view,
    label: button.textContent.trim(),
  }));

  elements.settingsPanel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Settings</p><h2>${canManageSettings ? 'Panel engine' : 'Account preferences'}</h2></div>${canManageSettings ? '<button type="button" data-action="run-panel-update">Update from GitHub</button>' : ''}</div>
    <form class="settings-form" id="settingsForm">
      ${canManageSettings ? `
      <label class="switch"><input name="asfEnabled" type="checkbox" ${settings.asfEnabled ? 'checked' : ''}><span></span>ASF kernel isolation controls</label>
      <div class="settings-group">
        <strong>ASF — Advanced Sandbox Fabric (native kernel runtime)</strong>
        <p class="muted" id="asfDoctorStatus">${settings.asfNative?.available
          ? `Active: ${escapeHtml(settings.asfNative.detail || 'native Landlock and seccomp runtime ready')}. Each server also receives cgroup CPU, RAM, swap, and task limits, a dedicated locked system identity, and a seccomp policy that blocks namespace creation.`
          : `Native runtime unavailable: ${escapeHtml(settings.asfNative?.reason || 'unsupported host')}. Server starts require verified Linux per-server identity and ASF preflight; unisolated fallback is disabled.`}</p>
        <div class="row-actions"><button class="secondary" type="button" data-action="asf-doctor">Run Kernel Doctor</button></div>
      </div>
      <label class="switch"><input name="repairAgentTerminalEnabled" type="checkbox" ${settings.repairAgentTerminalEnabled ? 'checked' : ''}><span></span>Terminal diagnostics</label>
      <label class="switch"><input type="checkbox" data-nexus-neural-graph-toggle ${localStorage.getItem('nexusNeuralGraph') === '1' ? 'checked' : ''}><span></span>Show live neural graph in Security</label>
        <label>Panel version <input readonly value="${escapeHtml(settings.version || '1.1.2')}"></label>
      <label>Visible servers before scrolling <input name="serverSwitcherVisibleCount" type="number" min="1" max="20" value="${Number(settings.serverSwitcherVisibleCount || 3)}"></label>
      <label>Maximum backup file size (GB) <input name="maxBackupSizeGb" type="number" min="1" max="100" value="${Number(settings.maxBackupSizeGb || 20)}"><small>Applies to manual and automatic archives. The limit is enforced while writing, and incomplete oversized files are removed.</small></label>
      <label>Update source <input readonly value="${escapeHtml(settings.updateRepo || '')}"></label>
        <label>Update tag <input name="updateTargetTag" value="${escapeHtml(settings.updateTag || '')}" placeholder="v1.1.2"></label>
      <label>Public panel URL <input name="publicBaseUrl" type="url" value="${escapeHtml(settings.publicBaseUrl || '')}" placeholder="https://panel.example.com"></label>
      <div class="settings-group">
        <strong>World converter</strong>
        <p class="muted" id="worldConverterStatus">Converts the selected server world into a new opposite-edition server. It never deletes or overwrites the source server.</p>
        <div class="row-actions">
          <button class="secondary" type="button" data-action="world-converter-status">Converter Status</button>
          <button class="secondary" type="button" data-action="world-converter-install">Install Chunker Converter</button>
          <button class="secondary" type="button" data-action="convert-world-java">Convert selected to Java</button>
          <button class="secondary" type="button" data-action="convert-world-bedrock">Convert selected to Bedrock</button>
        </div>
      </div>
      <label>Max allocatable RAM <input readonly value="${settings.maxAllocatableMemoryMb || 0} MB"></label>
      <label>Max CPU cores <input readonly value="${settings.maxCpuCores || 1}"></label>
      <label>Edition <input readonly value="${escapeHtml(settings.edition || 'normal')} (${escapeHtml(settings.updateTag || '')})"></label>
      ${isHost ? `<label class="switch"><input name="hostMaintenanceMode" type="checkbox" ${settings.hostMaintenanceMode ? 'checked' : ''}><span></span>Host maintenance mode</label>
      <label>Servers per hosted account <input name="hostServerQuota" type="number" min="1" max="500" value="${Number(settings.hostServerQuota || 10)}"></label>` : `
      <div class="settings-group tunnel-settings">
        <strong>Normal public tunnel setup</strong>
        <label>ngrok auth token <input name="ngrokAuthToken" type="password" placeholder="${settings.ngrokConfigured ? `Saved (${escapeHtml(settings.ngrokAuthtokenPreview || 'configured')})` : 'Paste ngrok token'}"></label>
        <label>Tunnel packet type <select id="normalTunnelProtocol"><option value="auto">Auto from server type</option><option value="tcp">TCP (Java)</option><option value="udp">UDP (Bedrock)</option><option value="http">HTTP panel website</option><option value="https">HTTPS panel website</option></select></label>
        <label class="switch"><input name="playitEnabled" type="checkbox" ${settings.playitEnabled ? 'checked' : ''}><span></span>Enable playit.gg helper</label>
        <div class="row-actions">
          <button class="secondary" type="button" data-action="show-normal-tunnel-plan">Status</button>
          <button class="secondary" type="button" data-action="install-ngrok-agent">Install ngrok</button>
          <button class="secondary" type="button" data-action="start-ngrok-tunnel">Start ngrok</button>
          <button class="danger" type="button" data-action="stop-ngrok-tunnel">Stop ngrok</button>
          <button class="secondary" type="button" data-action="install-playit-agent">Install Playit</button>
          <button class="secondary" type="button" data-action="run-playit-terminal">Run Playit terminal</button>
          <button class="secondary" type="button" data-action="start-playit-agent">Start Playit</button>
          <button class="danger" type="button" data-action="stop-playit-agent">Stop Playit</button>
          <a id="playitSetupLink" class="button-like secondary" href="${escapeHtml(settings.playitSetupUrl || 'https://playit.gg/account/agents')}" target="_blank" rel="noreferrer">Playit setup</a>
        </div>
        <div class="tunnel-output" id="normalTunnelOutput">Select a server, choose TCP or UDP, then click Show tunnel status.</div>
      </div>`}` : ''}
      <div class="settings-group">
        <div class="setting-inline">
          <label>Timezone <select name="timeZone" id="userTimezoneSelect">${zoneOptions}</select></label>
          <button type="button" class="secondary" data-action="save-timezone">Save Timezone</button>
          <span id="timezoneStatus"></span>
        </div>
      </div>
      ${canManageSettings ? '<button class="save-wide" type="submit">Save Panel Settings</button>' : ''}
    </form>
    ${state.user?.role === 'owner' ? `
    <form class="settings-group ai-settings" id="aiSettingsForm">
      <div><strong>AI chat</strong><p class="muted">Optional owner-only chat. Messages, selected server files and logs used by the assistant are sent to your chosen provider. Standard sessions expire after 10 minutes of inactivity. Full access stays unlocked until stopped or panel login expiry.</p></div>
      <label class="switch"><input name="enabled" type="checkbox" ${state.aiConfig?.enabled ? 'checked' : ''}><span></span>Enable AI chat</label>
      <label class="switch"><input name="saveHistory" type="checkbox" ${state.aiConfig?.saveHistory ? 'checked' : ''}><span></span>Save conversation text securely across sessions</label><p class="muted">Saved text may contain private information. Clear chat removes the saved copy for the selected server. Attachments and tool activity are not saved.</p>
      <label class="switch"><input name="workspaceMemory" type="checkbox" ${state.aiConfig?.workspaceMemory ? 'checked' : ''}><span></span>Persistent workspace intelligence</label><p class="muted">Opt in to encrypted source excerpts, file hashes, edit history and project notes across conversations on the selected server. Recalled source may be sent to your selected API provider. Secret filtering is best effort; do not enable for code containing credentials. Disabling erases the owner's stored workspace memory, not saved chats. Native API agent only.</p>
      <label class="switch"><input name="localCrashRepair" type="checkbox" ${state.aiConfig?.localCrashRepair !== false ? 'checked' : ''}><span></span>Local AI-assisted crash repair</label><p class="muted">During existing automatic recovery, allow the built-in Needle repair model to suggest validated repair actions. Turning this off retains deterministic crash recovery. This does not send crash logs to the chat API provider.</p>
      <label class="switch"><input name="externalCrashAdvice" type="checkbox" ${state.aiConfig?.externalCrashAdvice ? 'checked' : ''}><span></span>External AI crash advice</label><p class="muted">With local AI-assisted crash repair and server auto-restart enabled, send only diagnostic identifiers and validated candidate IDs to the selected API model. The model can prioritize candidates; local checks and restart limits still control recovery. OpenCode is not supported for unattended advice.</p>
      <label>Provider <select name="provider" id="aiProvider"><option value="openai" ${state.aiConfig?.provider === 'openai' ? 'selected' : ''}>OpenAI</option><option value="nvidia" ${state.aiConfig?.provider === 'nvidia' ? 'selected' : ''}>NVIDIA</option><option value="anthropic" ${state.aiConfig?.provider === 'anthropic' ? 'selected' : ''}>Claude / Anthropic</option><option value="custom" ${state.aiConfig?.provider === 'custom' ? 'selected' : ''}>Custom OpenAI-compatible API</option><option value="opencode" ${state.aiConfig?.provider === 'opencode' ? 'selected' : ''}>OpenCode CLI (free models)</option></select></label>
      <label>Custom API base URL <input name="baseUrl" type="url" placeholder="https://provider.example/v1" value="${escapeHtml(state.aiConfig?.baseUrl || '')}"></label>
      <label>Model <input name="model" id="aiModelSelect" list="aiModelOptions" required value="${escapeHtml(state.aiConfig?.model || '')}" placeholder="Type a model ID or load models"><datalist id="aiModelOptions"></datalist></label>
      <label>API key <input name="apiKey" id="aiProviderKey" type="password" autocomplete="new-password" placeholder="${state.aiConfig?.keyConfigured ? 'Saved — leave blank to keep' : 'Paste provider API key'}"></label>
      <div class="ai-cli-management"><strong>OpenCode CLI</strong><p class="muted">Install the compatible, integrity-verified Linux CLI in the panel data directory. Unlock AI chat before installing. Existing global installations are not changed.</p><div class="row-actions"><button type="button" class="secondary" data-action="ai-cli-status">Check installation</button><button type="button" class="secondary" data-action="ai-cli-install">Install compatible CLI</button></div><span class="muted" id="aiCliStatus" aria-live="polite"></span></div>
      <button type="button" class="secondary" data-action="ai-load-models">Load available models</button>
      <span class="muted" id="aiModelsStatus" aria-live="polite"></span>
      <button type="submit">Save AI settings</button>
    </form>` : ''}
    ${state.user?.role === 'owner' ? `
    <form class="settings-group ai-settings" id="aiPasswordForm">
      <div><strong>Reset AI chat password</strong><p class="muted">Enter your current AI password and a new one. Resetting closes all active AI sessions.</p></div>
      <label>Current AI password <input name="currentPassword" type="password" autocomplete="current-password" required></label>
      <label>New AI password <input name="newPassword" type="password" minlength="12" maxlength="200" autocomplete="new-password" required></label>
      <button type="submit" class="secondary">Reset AI password</button>
    </form>` : ''}
    ${state.user?.role === 'owner' ? `
    <form class="settings-group ai-settings" id="aiFullAccessForm">
      <div><strong>AI full access: ${state.aiConfig?.fullAccess ? 'Enabled' : 'Disabled'}</strong><p class="muted">Full access lets the AI run shell commands with the panel service account’s privileges. On a typical Linux installation this is root, so it can read, change or delete files and settings across the VPS. Commands and results may be sent to your AI provider. Enable this only when you trust the provider and understand this access.</p></div>
      ${state.aiConfig?.fullAccess ? '<button type="submit" class="secondary">Disable full access</button>' : '<label>AI chat password <input name="password" type="password" autocomplete="current-password" required></label><button type="submit">Enable full access</button>'}
    </form>` : ''}
    ${server?.type === 'java' && canManageServer ? `
    <form class="settings-group startup-settings" id="javaStartupFlagsForm" data-server-id="${Number(server.id)}">
      <div><strong>Java startup options</strong><p class="muted">Server: ${escapeHtml(server.name)}. Add one JVM flag per line. NexusPanel controls the memory limit and Java runtime paths. Changes apply after the next restart.</p></div>
      <label>Startup flags <textarea name="startupFlags" rows="4" placeholder="-Xms512M&#10;-XX:+UseG1GC">${escapeHtml(server.startupFlags || '')}</textarea></label>
      <button type="submit">Save startup options</button>
    </form>` : ''}
    ${canManageSettings ? `
    <div class="upload-panel">
      <span id="panelUpdateMessage">${escapeHtml(update.message || 'Updater idle')}</span>
      <div class="install-track"><span id="panelUpdateProgress" style="width:${Number(update.progress || 0)}%"></span></div>
      <small id="panelUpdateDetail">${update.running ? `Update is running: ${Number(update.progress || 0)}%` : `Last exit: ${update.exitCode ?? 'none'}`}</small>
    </div>
    ${isHost && state.user?.role === 'owner' ? `<div class="server-actions"><button class="secondary" type="button" data-action="show-host-token">Show Host API Token</button><button class="danger" type="button" data-action="regen-host-token">Regenerate Host Token</button><code>${escapeHtml(settings.hostApiTokenPreview || '')}</code></div>` : ''}
    <div class="public-help-grid">
      <article><strong>Nexus-Mark</strong><span>Original lightweight control profile: safe paths, RAM caps, CPU plan metadata, and future cgroup/systemd slicing on Linux.</span></article>
      <article><strong>Template Imports</strong><span>JSON game blueprints. Custom game servers stay isolated per server.</span></article>
      <article><strong>Updater</strong><span>Pulls panel code while protecting server data and the external backup store.</span></article>
    </div>
    ${isHost ? `<details class="nexu-details">
      <summary>Example Template JSON</summary>
      <pre>${escapeHtml(JSON.stringify(settings.nexuExample || {}, null, 2))}</pre>
    </details>` : ''}` : ''}
    <details class="nexu-details alpha-lab">
      <summary>Alpha UI studio</summary>
      <p class="help-text">Boxes and Buttons choose what to edit. Free mode gives bounded X/Y placement, 1px arrow-key nudging, snap control, and independent desktop/mobile coordinates; Flow mode reorders the responsive layout.</p>
      <form id="alphaUiForm">
        <div class="alpha-control-grid">
          <label>Button shape <select data-alpha-key="buttonShape">${[
            ['soft','Soft'],['angular','Angular'],['pill','Pill'],['tech','Tech cut'],['square','Square'],['bevel','Bevel'],['notch','Notch'],['hex','Hex'],['slant','Slant'],['tab','Tab'],['leaf','Leaf'],['bracket','Bracket'],['arc','Arc'],['shield','Shield'],['ticket','Ticket'],['step','Step'],['edge','Diamond edge'],['outline','Outline'],['compact','Compact'],['glass','Glass'],
          ].map(([value,label]) => alphaOption(value, alphaDraft.buttonShape, label)).join('')}</select></label>
          <label>Button size <select data-alpha-key="buttonSize">${alphaOption('small', alphaDraft.buttonSize, 'Small')}${alphaOption('medium', alphaDraft.buttonSize, 'Medium')}${alphaOption('large', alphaDraft.buttonSize, 'Large')}</select></label>
          <label>Sidebar width <input data-alpha-key="sidebarWidth" type="range" min="220" max="380" value="${alphaDraft.sidebarWidth}"></label>
          <label>Font scale <input data-alpha-key="fontScale" type="range" min="85" max="120" value="${alphaDraft.fontScale}"></label>
          <label>Accent hue <input data-alpha-key="accentHue" type="range" min="0" max="360" value="${alphaDraft.accentHue}"></label>
          <label>Surface opacity <input data-alpha-key="surfaceOpacity" type="range" min="55" max="100" value="${alphaDraft.surfaceOpacity}"></label>
          <label>Content width <input data-alpha-key="contentWidth" type="range" min="1100" max="2200" step="50" value="${alphaDraft.contentWidth}"></label>
          <label>Row gap <input data-alpha-key="rowGap" type="range" min="4" max="24" value="${alphaDraft.rowGap}"></label>
          <label>Border width <input data-alpha-key="borderWidth" type="range" min="0" max="3" value="${alphaDraft.borderWidth}"></label>
          <label>Shadow strength <input data-alpha-key="shadowStrength" type="range" min="0" max="100" value="${alphaDraft.shadowStrength}"></label>
          <label>Navigation text <input data-alpha-key="navFontSize" type="range" min="11" max="20" value="${alphaDraft.navFontSize}"></label>
          <label>Button spacing <input data-alpha-key="buttonGap" type="range" min="2" max="20" value="${alphaDraft.buttonGap}"></label>
          <label>Card corners <input data-alpha-key="cardRadius" type="range" min="0" max="24" value="${alphaDraft.cardRadius}"></label>
          <label>Input corners <input data-alpha-key="inputRadius" type="range" min="0" max="20" value="${alphaDraft.inputRadius}"></label>
          <label>Sidebar opacity <input data-alpha-key="sidebarOpacity" type="range" min="55" max="100" value="${alphaDraft.sidebarOpacity}"></label>
          <label>Backdrop blur <input data-alpha-key="backdropBlur" type="range" min="0" max="30" value="${alphaDraft.backdropBlur}"></label>
          <label>Line height <input data-alpha-key="lineHeight" type="range" min="110" max="190" value="${alphaDraft.lineHeight}"></label>
          <label>Console text <input data-alpha-key="consoleFontSize" type="range" min="10" max="20" value="${alphaDraft.consoleFontSize}"></label>
          <label>Animation speed <input data-alpha-key="animationSpeed" type="range" min="0" max="400" step="20" value="${alphaDraft.animationSpeed}"></label>
          <label>Toolbar scale <input data-alpha-key="toolbarScale" type="range" min="80" max="125" value="${alphaDraft.toolbarScale}"></label>
          ${[
            ['compact', 'Compact density'],
            ['reducedMotion', 'Reduced motion'],
            ['liveRefresh', 'Live refresh'],
            ['stickyTopbar', 'Sticky top bar'],
            ['showQuickStats', 'Show quick stats'],
            ['showEyebrows', 'Show section labels'],
            ['uppercaseButtons', 'Uppercase commands'],
            ['highContrast', 'High contrast'],
            ['focusBoost', 'Strong keyboard focus'],
            ['denseForms', 'Dense forms'],
          ].map(([key, label]) => `<label class="switch"><input type="checkbox" data-alpha-key="${key}" ${alphaDraft[key] ? 'checked' : ''}><span></span>${label}</label>`).join('')}
        </div>
        <div class="backup-settings">
          <button type="submit">Save Alpha layout</button>
          <button type="button" data-action="alpha-open-editor">Open full layout editor</button>
          <button class="secondary" type="button" data-action="alpha-cancel">Cancel preview</button>
          <button class="secondary" type="button" data-action="alpha-undo" ${uiHistory.length ? '' : 'disabled'}>Undo saved</button>
          <button class="secondary" type="button" data-action="alpha-redo" ${uiRedo.length ? '' : 'disabled'}>Redo saved</button>
          <button class="secondary" type="button" data-action="alpha-export">Export layout code</button>
          <button class="secondary" type="button" data-action="alpha-import">Import layout code</button>
          <button class="danger" type="button" data-action="alpha-reset">Reset draft</button>
        </div>
      </form>
      <h3>Navigation order</h3>
      <div class="plugin-list">
        ${visibleNavOrder.map((item, index) => `<div class="plugin-row"><strong>${escapeHtml(item.label)}</strong><div class="row-actions"><button class="secondary" type="button" data-action="alpha-nav-move" data-nav-key="${escapeHtml(item.key)}" data-direction="-1" ${index === 0 ? 'disabled' : ''}>Move up</button><button class="secondary" type="button" data-action="alpha-nav-move" data-nav-key="${escapeHtml(item.key)}" data-direction="1" ${index === visibleNavOrder.length - 1 ? 'disabled' : ''}>Move down</button></div></div>`).join('')}
      </div>
      <h3>Section command order</h3>
      <div class="plugin-list">
        ${(alphaDraft.actionPriority || []).map((key, index, list) => `<div class="plugin-row"><strong>${escapeHtml(key.replaceAll('-', ' '))}</strong><div class="row-actions"><button class="secondary" type="button" data-action="alpha-action-move" data-command-key="${escapeHtml(key)}" data-direction="-1" ${index === 0 ? 'disabled' : ''}>Move up</button><button class="secondary" type="button" data-action="alpha-action-move" data-command-key="${escapeHtml(key)}" data-direction="1" ${index === list.length - 1 ? 'disabled' : ''}>Move down</button></div></div>`).join('')}
      </div>
    </details>
  `;
}

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!['aiSettingsForm', 'aiFullAccessForm', 'aiPasswordForm', 'aiUnlockForm', 'aiChatForm'].includes(form.id)) return;
  event.preventDefault();
  if (form.id === 'aiChatForm' && form.dataset.aiPending === '1') {
    const input=form.elements.message, message=input.value.trim(), turn=form.dataset.aiTurn;
    if(!message||!turn||form.dataset.aiSteering==='1')return;
    form.dataset.aiSteering='1';
    try{await api('/api/ai/chat/stream/'+turn+'/steer',{method:'POST',body:JSON.stringify({message})});if(input.value.trim()===message){input.value='';input.dispatchEvent(new Event('input'));}showToast('Instruction queued for the next model step.');}
    catch(error){showToast(error.message);}finally{delete form.dataset.aiSteering;}
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    if (form.id === 'aiSettingsForm') {
      state.aiConfig = await api('/api/ai/settings', { method: 'PUT', body: JSON.stringify(formData(form)) });
      showToast('AI settings saved.');
      await refresh();
    } else if (form.id === 'aiFullAccessForm') {
      const enabled = !state.aiConfig?.fullAccess;
      state.aiConfig = await api('/api/ai/full-access', { method: 'PUT', body: JSON.stringify({ enabled, password: enabled ? form.elements.password.value : '' }) });
      showToast(`AI full access ${enabled ? 'enabled' : 'disabled'}. Unlock AI chat again.`);
      renderSettings();
    } else if (form.id === 'aiPasswordForm') {
      await api('/api/ai/reset-password', { method: 'POST', body: JSON.stringify({ currentPassword: form.elements.currentPassword.value, newPassword: form.elements.newPassword.value }) });
      showToast('AI password reset. Unlock AI chat again.');
      renderSettings();
    } else if (form.id === 'aiUnlockForm') {
      await api('/api/ai/unlock', { method: 'POST', body: JSON.stringify({ password: form.elements.password.value }) });
      await renderAiChat();
    } else {
      // Block duplicate submissions while a request is in flight. Without this,
      // pressing Enter repeatedly stacks "Thinking…" rows and the backend 409s.
      if (form.dataset.aiPending === '1') return;
      const server = activeServer();
      if (!server) throw new Error('Select a server first.');
      const textarea = form.elements.message;
      const message = textarea.value;
      const attachedImage = textarea.dataset.attachedImage || null;
      const attachedImageName = textarea.dataset.attachedImageName || null;
      aiRetryDraft = {serverId:server.id,threadId:selectedAiThread(server),message,attachedImage,attachedImageName};
      textarea.value = '';
      delete textarea.dataset.attachedImage; delete textarea.dataset.attachedImageName;
      updateAiAttachment(textarea); textarea.dispatchEvent(new Event('input'));
      
      // Immediately add user message to chat UI
      const messagesContainer = document.querySelector('#aiMessages');
      if (messagesContainer) {
        const emptyState = messagesContainer.querySelector('.ai-empty');
        if (emptyState) emptyState.remove();
        
        const userRow = document.createElement('div');
        userRow.className = 'ai-row is-user';
        userRow.innerHTML = `
          <span class="ai-avatar">You</span>
          <div class="ai-bubble">
            <div class="ai-bubble-text">${escapeHtml(message)}</div>
            ${attachedImage ? `<div class="ai-images"><img src="data:image/png;base64,${attachedImage}" alt="Attached image" loading="lazy"></div>` : ''}
          </div>
        `;
        messagesContainer.appendChild(userRow);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      }
      
      // Build the live assistant row: reasoning block + tool call list + streaming text
      const assistantRow = document.createElement('div');
      assistantRow.className = 'ai-row is-assistant';
      assistantRow.id = 'aiLiveRow';
      assistantRow.innerHTML = `
        <span class="ai-avatar">AI</span>
        <div class="ai-bubble">
          <div class="ai-live-status" id="aiLiveStatus">
            <div class="ai-thinking-indicator">
              <div class="ai-thinking-dots"><span></span><span></span><span></span></div>
              <span class="ai-thinking-text">Thinking…</span>
            </div>
          </div>
          <details class="ai-thinking" id="aiLiveThinking" hidden><summary>💭 Reasoning</summary><div class="ai-thinking-content" id="aiLiveThinkingContent"></div></details>
          <div class="ai-tool-calls" id="aiLiveToolCalls"></div>
          <div class="ai-bubble-text" id="aiLiveText"></div>
        </div>
      `;
      if (messagesContainer) {
        messagesContainer.appendChild(assistantRow);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      }
      
      if (button) button.textContent = 'Thinking…';
      form.dataset.aiPending = '1';
      textarea.readOnly = false;
      const attachButton = form.querySelector('[data-action="ai-attach-image"]');
      if (attachButton) attachButton.disabled = true;
      
      const liveStatus = assistantRow.querySelector('#aiLiveStatus');
      const liveThinking = assistantRow.querySelector('#aiLiveThinking');
      const liveThinkingContent = assistantRow.querySelector('#aiLiveThinkingContent');
      const liveToolCalls = assistantRow.querySelector('#aiLiveToolCalls');
      const liveText = assistantRow.querySelector('#aiLiveText');
      const toolCallNodes = new Map();
      // Only follow the stream while the reader is already at the bottom. Forcing
      // scrollTop on every delta made the chat unusable: scrolling up to read
      // earlier messages snapped straight back down on the next token.
      const nearBottom = () => {
        const box = messagesContainer;
        if (!box) return false;
        return box.scrollHeight - box.scrollTop - box.clientHeight < 120;
      };
      let scrollFrame = 0;
      const scrollToBottom = (force = false) => {
        if (!messagesContainer) return;
        if (!force && !nearBottom()) return;
        if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; messagesContainer.scrollTop = messagesContainer.scrollHeight; });
      };
      const hideStatus = () => { if (liveStatus) liveStatus.hidden = true; };
      let streamedText = '', streamedThinking = '', paintFrame = 0, followStream = false;
      function paintStream() {
        if (paintFrame) cancelAnimationFrame(paintFrame);
        paintFrame = 0;
        if (liveThinkingContent) liveThinkingContent.textContent = streamedThinking;
        if (liveText) liveText.textContent = streamedText;
        if (followStream) scrollToBottom(true);
        followStream = false;
      }
      function scheduleStreamPaint() {
        followStream = followStream || nearBottom();
        if (!paintFrame) paintFrame = requestAnimationFrame(paintStream);
      }
      const appendThinking = (chunk) => {
        streamedThinking += chunk;
        if (liveThinking && liveThinking.hidden) { liveThinking.open = true; liveThinking.hidden = false; }
        scheduleStreamPaint();
      };
      const appendText = (chunk) => { streamedText += chunk; scheduleStreamPaint(); };
      const upsertToolCall = (data, running) => {
        const follow = nearBottom();
        let node = toolCallNodes.get(data.id);
        if (!node) {
          node = document.createElement('details');
          node.className = 'ai-tool-call';
          node.open = running;
          if (running) node.dataset.startedAt = String(performance.now());
          node.innerHTML = `
            <summary class="ai-tool-call-header">
              <span class="ai-tool-call-icon">${getToolIcon(data.tool)}</span>
              <span class="ai-tool-call-name">${escapeHtml(String(data.tool || '').replaceAll('_', ' '))}</span>
              <span class="ai-tool-call-status ${running ? 'running' : 'completed'}">${running ? 'Running' : 'Completed'}</span>
            </summary>
            <div class="ai-tool-call-args"></div>
            <div class="ai-tool-copy-row"><button type="button" class="secondary" data-ai-copy="tool">Copy</button></div><div class="ai-tool-call-result" hidden></div>
          `;
          toolCallNodes.set(data.id, node);
          if (liveToolCalls) liveToolCalls.appendChild(node);
        }
        const status = node.querySelector('.ai-tool-call-status');
        if (status) {
          const elapsed = node.dataset.startedAt === undefined ? NaN : Number(node.dataset.startedAt);
          status.textContent = running ? 'Running' : (data.error ? 'Failed' : 'Completed') + (Number.isFinite(data.durationMs) || Number.isFinite(elapsed) ? ' · ' + ((Number.isFinite(data.durationMs) ? data.durationMs : performance.now() - elapsed) / 1000).toFixed(1) + 's' : '');
          status.className = `ai-tool-call-status ${running ? 'running' : (data.error ? 'failed' : 'completed')}`;
        }
        const argsNode = node.querySelector('.ai-tool-call-args');
        if (argsNode && data.args) argsNode.textContent = JSON.stringify(data.args, null, 2);
        const resultNode = node.querySelector('.ai-tool-call-result');
        if (resultNode && !running) {
          let result = data.result;
          try { result = JSON.stringify(JSON.parse(result), null, 2); } catch {}
          resultNode.hidden = false;
          resultNode.textContent = result;
          resultNode.classList.toggle('error', Boolean(data.error));
          node.querySelector('.ai-workspace-diff')?.remove();
          const diffMarkup=aiWorkspaceDiffMarkup(data.result);if(diffMarkup)resultNode.insertAdjacentHTML('afterend',diffMarkup);
        }
        if (follow) scrollToBottom(true);
      };
      
      try {
        const controller = new AbortController();
        const resumeId = Array.from(crypto.getRandomValues(new Uint8Array(18)), n => n.toString(16).padStart(2,'0')).join('');
        const resumeUrl = '/api/ai/chat/stream/' + resumeId;
        form.dataset.aiTurn=resumeId;
        if(button && !textarea.readOnly){button.disabled=false;button.textContent=state.aiConfig?.provider==='opencode'?'Queue':'Steer';textarea.placeholder=state.aiConfig?.provider==='opencode'?'Queue instructions for the next CLI step…':'Add instructions while working…';}
        let cursor = 0;
        const stop = form.querySelector('[data-action="ai-stop-stream"]');
        if (stop) { stop.hidden = false; stop.onclick = async () => {
          stop.disabled=true;
          try { await api(resumeUrl+'/cancel',{method:'POST',body:'{}'}); }
          catch { showToast('Could not confirm cancellation. Reconnect window is bounded; verify the server state.'); }
          finally { controller.abort();stop.disabled=false; }
        }; }

        const timer = state.aiConfig?.fullAccess ? null : setTimeout(() => controller.abort(), 600000);
        let finished = false;
        try {
          const headers = { Accept:'text/event-stream','Content-Type':'application/json','X-NexusPanel-Request':'1' };
          const body = JSON.stringify({serverId:server.id,threadId:selectedAiThread(server)||undefined,message,attachedImage,attachedImageName,resumeId,background:form.elements.background?.checked===true});
          const handle = (frame) => {
            let event = '', lines = [], eventId = 0;
            for (const line of frame.split(/\r?\n/)) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              if (line.startsWith('id:')) eventId = Number(line.slice(3).trim());
              if (line.startsWith('data:')) lines.push(line.slice(5).trimStart());
            }
            if (!lines.length) return;
            if (eventId && eventId <= cursor) return;
            const data = JSON.parse(lines.join('\n'));
            if (eventId) cursor=eventId;
            if (event === 'start') liveStatus.querySelector('.ai-thinking-text').textContent = 'Working…';
            if (event === 'status') { liveStatus.hidden = false; liveStatus.querySelector('.ai-thinking-text').textContent = data.text; }
            if (event === 'thinking') { hideStatus(); appendThinking(data.text || ''); }
            if (event === 'text') { hideStatus(); appendText(data.text || ''); }
            if (event === 'tool_start') { hideStatus(); upsertToolCall(data, true); }
            if (event === 'tool_output') {
              const node = toolCallNodes.get(data.id);
              if (node) {
                const result = node.querySelector('.ai-tool-call-result');
                result.hidden = false;
                result.textContent = (result.textContent + (data.stream === 'stderr' ? '[stderr] ' : '') + String(data.text || '')).slice(-16000);
              }
            }
            if (event === 'tool_end') upsertToolCall(data, false);
            if (event === 'task_plan') { const plan = document.querySelector('#aiTaskPlan'); if (plan) plan.innerHTML = aiTaskPlanMarkup(data.tasks); }
            if (event === 'done') {
              finished = true; hideStatus();
              if (data.reply && !streamedText) appendText(data.reply);
              paintStream();
              if (liveText) liveText.innerHTML=aiReplyMarkup(streamedText || data.reply || '');
              const currentPanel = document.querySelector('#aiChatPanel');
              if (data.expiresAt && currentPanel && currentPanel.dataset.aiServer === String(server.id)) currentPanel.dataset.aiExpiresAt = String(data.expiresAt);
            }
            if (event === 'error') {const error=new Error(data.error || 'AI request failed.');error.terminal=true;throw error;}
          };
          let started = false, reposted = false;
          for (let attempt=0;!finished;attempt++) {
            let reader;
            try {
              let response;
              if (!started) {
                // A POST is only retried when no turn exists yet. Once a POST has
                // been dispatched, reconnect with GET so the server can replay missed events.
                started = true;
                response=await fetch('/api/ai/chat/stream',{method:'POST',credentials:'include',cache:'no-store',headers,body,signal:controller.signal});
              } else {
                response=await fetch(resumeUrl+'?after='+cursor,{method:'GET',credentials:'include',cache:'no-store',headers,signal:controller.signal});
                if(response.status===404&&!reposted){
                  // The first POST never created a turn (network failure, proxy 5xx, etc.).
                  // Re-send it once with the same resumeId and a fresh event cursor.
                  reposted=true;cursor=0;
                  response=await fetch('/api/ai/chat/stream',{method:'POST',credentials:'include',cache:'no-store',headers,body,signal:controller.signal});
                }
              }
              if(!response.ok){const data=await response.json().catch(()=>({}));const error=new Error(data.error||'AI request failed ('+response.status+')');error.status=response.status;error.terminal=response.status<500;throw error;}
              if(!response.body||!response.headers.get('content-type')?.includes('text/event-stream')){const error=new Error('AI streaming unavailable. Check reverse proxy.');error.terminal=true;throw error;}
              reader=response.body.getReader();const decoder=new TextDecoder();let buffer='';
              while(!finished){const {value,done}=await reader.read();buffer+=decoder.decode(value,{stream:!done});let boundary;while((boundary=/\r?\n\r?\n/.exec(buffer))){const frame=buffer.slice(0,boundary.index);buffer=buffer.slice(boundary.index+boundary[0].length);handle(frame);}if(done)break;}
              if(!finished)throw new Error('Stream disconnected before completion.');
            }catch(error){
              if(finished||controller.signal.aborted||error.terminal||attempt>=5)throw error;
              liveStatus.hidden=false;liveStatus.querySelector('.ai-thinking-text').textContent='Reconnecting to the same task… ('+(attempt+1)+'/5)';
              await new Promise(resolve=>setTimeout(resolve,Math.min(8000,1000*2**attempt)));
            }finally{if(reader)await reader.cancel().catch(()=>{});}
          }
        } finally { clearTimeout(timer); if (stop) { stop.hidden = true; stop.onclick = null; } }
        
        aiRetryDraft = null;
      } catch (error) {
        paintStream();
        hideStatus();
        const failure = document.createElement('div'); failure.className='ai-interruption'; failure.setAttribute('role','alert');
        failure.textContent = error.name === 'AbortError' ? 'Request interrupted. Check any completed tool actions before continuing.' : 'Interrupted: ' + (error.message || 'AI request failed.');
        const retry=document.createElement('button');retry.type='button';retry.className='secondary';retry.textContent='Resume / retry';
        retry.onclick=()=>{const draft=aiRetryDraft;if(!draft||draft.serverId!==activeServer()?.id||draft.threadId!==selectedAiThread(activeServer()))return;textarea.value='Continue the previous task. First verify completed actions and current state; do not repeat successful changes. Original request: '+draft.message;textarea.value=textarea.value.slice(0,12000);textarea.dispatchEvent(new Event('input'));textarea.focus();};
        failure.append(document.createElement('br'),retry);assistantRow.querySelector('.ai-bubble')?.append(failure);
        if (error.status === 401) renderAiChat({ force: true }).catch(() => {});
        throw error;
      }
    }
  } catch (error) {
    showToast(error.message);
    if (error.status === 401 && form.id === 'aiChatForm') renderAiChat({ force: true }).catch(() => {});
  } finally {
    if (button) { button.disabled = false; if (form.id === 'aiChatForm') button.textContent = 'Send'; }
    if (form.id === 'aiChatForm' && form.elements.message) {
      delete form.dataset.aiPending; delete form.dataset.aiTurn; form.elements.message.readOnly = false; form.elements.message.placeholder='Message AI…';
      const attachButton = form.querySelector('[data-action="ai-attach-image"]'); if (attachButton) attachButton.disabled = false;
    }
  }
});

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action="ai-fullscreen"]');
  if (!button) return;
  const shell = button.closest('.ai-chat-shell');
  const expanded = shell.classList.toggle('ai-expanded');
  aiMobileMinimized = !expanded;
  if (typeof shell.showPopover === 'function') {
    if (expanded) {
      try { shell.setAttribute('popover', 'manual'); shell.showPopover(); }
      catch { shell.removeAttribute('popover'); }
    } else {
      try { shell.hidePopover(); } catch {}
      shell.removeAttribute('popover');
    }
  }
  updateAiViewport();
  button.setAttribute('aria-pressed', String(expanded));
  button.textContent = expanded ? '↙' : '⛶';
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') document.querySelector('.ai-expanded [data-action="ai-fullscreen"]')?.click();
});
document.addEventListener('change', (event) => {
  if (event.target?.id !== 'aiProvider') return;
  const select = document.querySelector('#aiModelSelect');
  if (select) select.value = ''; document.querySelector('#aiModelOptions')?.replaceChildren();
});

document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action="ai-cli-status"],[data-action="ai-cli-install"]');if(!button)return;
  const form=button.closest('#aiSettingsForm'),status=form?.querySelector('#aiCliStatus');if(!status)return;
  const install=button.dataset.action==='ai-cli-install';
  if(install&&!window.confirm('Install the pinned OpenCode CLI for NexusPanel? This downloads approximately 80 MB and stores the executable in the panel data directory.'))return;
  button.disabled=true;status.textContent=install?'Preparing verified installation…':'Checking OpenCode…';let timer;
  const describe=data=>data.installing?data.progress||'Installing…':data.installed?`OpenCode ${data.version} · ${data.compatible?'compatible':'incompatible CLI'}`:data.supported?'Not installed. Compatible Linux installer available.':'Managed installation unavailable on this host.';
  try{
    if(install){timer=setInterval(async()=>{try{const data=await api('/api/ai/opencode/status',{timeoutMs:35000});if(data.installing&&status.isConnected)status.textContent=data.progress;}catch{}},5000);await api('/api/ai/opencode/install',{method:'POST',body:JSON.stringify({confirm:true}),timeoutMs:220000});}
    const data=await api('/api/ai/opencode/status',{timeoutMs:35000});status.textContent=describe(data);
    if(install&&data.compatible&&form.elements.provider.value==='opencode')form.querySelector('[data-action="ai-load-models"]')?.click();
  }catch(error){status.textContent=error.message;}finally{clearInterval(timer);button.disabled=false;}
});
document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action="ai-load-models"]');
  if (!button) return;
  const form = button.closest('#aiSettingsForm');
  const provider = form?.elements.provider.value;
  const apiKey = form?.elements.apiKey.value.trim();
  const status = form?.querySelector('#aiModelsStatus');
  const select = form?.querySelector('#aiModelSelect');
  if (!form || !select || !status) return;
  status.textContent = 'Loading available models…'; button.disabled = true;
  try {
    const data = await api('/api/ai/models', { method: 'POST', body: JSON.stringify({ provider, apiKey, baseUrl: form.elements.baseUrl.value }), timeoutMs: 30000 });
    const options = form.querySelector('#aiModelOptions');
    options.replaceChildren(...data.models.map((model) => {
      const option = document.createElement('option'); option.value = model.id; option.label = model.name; return option;
    }));
    if (!select.value && data.models.length) select.value = data.models[0].id;
    status.textContent = data.models.length ? `Loaded ${data.models.length} models.` : 'No models were returned for this API key.';
  } catch (error) { status.textContent = error.message; }
  finally { button.disabled = false; }
});

document.addEventListener('change', async event=>{
  if(event.target.id!=='aiThreadSelect')return;
  const server=activeServer();if(!server)return;
  if(document.querySelector('#aiChatForm')?.dataset.aiPending==='1'){event.target.value=selectedAiThread(server);return showToast('Stop the current request first.');}
  aiThreadSelection.set(String(server.id),event.target.value);const textarea=document.querySelector('#aiChatForm textarea');if(textarea){textarea.value='';delete textarea.dataset.attachedImage;delete textarea.dataset.attachedImageName;}
  await renderAiChat({force:true}).catch(error=>showToast(error.message));
});
document.addEventListener('click',async event=>{
  const btn=event.target.closest('[data-action^="ai-thread-"]');if(!btn)return;
  const server=activeServer();if(!server)return;
  if(document.querySelector('#aiChatForm')?.dataset.aiPending==='1')return showToast('Stop the current request first.');
  const action=btn.dataset.action,id=selectedAiThread(server);
  try{
    if(action==='ai-thread-new'){
      const title=prompt('Conversation title','New conversation');if(!title?.trim())return;
      const result=await api('/api/ai/threads',{method:'POST',body:JSON.stringify({serverId:server.id,title:title.trim()})});aiThreadSelection.set(String(server.id),result.id);
    }else if(action==='ai-thread-rename'&&id){
      const title=prompt('Rename conversation',document.querySelector('#aiThreadSelect')?.selectedOptions[0]?.textContent||'');if(!title?.trim())return;
      await api(`/api/ai/threads/${encodeURIComponent(id)}`,{method:'PUT',body:JSON.stringify({serverId:server.id,title:title.trim()})});
    }else if(action==='ai-thread-delete'&&id){
      if(!confirm('Delete this saved conversation?'))return;
      await api(`/api/ai/threads/${encodeURIComponent(id)}?serverId=${encodeURIComponent(server.id)}`,{method:'DELETE'});aiThreadSelection.delete(String(server.id));
    }
    await renderAiChat({force:true});
  }catch(error){showToast(error.message);}
});
document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action="ai-memory-status"],[data-action="ai-memory-clear"]');if(!button)return;
  const server=activeServer(),status=document.querySelector('#aiMemoryStatus');if(!server||!status)return;
  const clear=button.dataset.action==='ai-memory-clear';if(clear&&!confirm('Clear stored source excerpts, edit records and project notes for this server? Saved chats will remain.'))return;
  button.disabled=true;
  try{const url='/api/ai/workspace-memory?serverId='+encodeURIComponent(server.id);if(clear)await api(url,{method:'DELETE'});const data=await api(url);status.textContent=`Memory · ${data.files} files · ${data.edits} edits · ${data.notes} notes`;if(clear)showToast('Workspace memory cleared.');}catch(error){showToast(error.message);}finally{button.disabled=false;}
});
document.addEventListener('click', async event => {
  if (!event.target.closest('[data-action="ai-clear-history"]')) return;
  const server=activeServer(); if (!server || !confirm('Delete this server’s saved and current chat?')) return;
  try { await api(aiHistoryUrl(server), {method:'DELETE'}); await renderAiChat({force:true}); }
  catch (error) { showToast(error.message); }
});
document.addEventListener('click', async (event) => {
  if (!event.target.closest('[data-action="ai-lock"]')) return;
  try { await api('/api/ai/lock', { method: 'POST', body: '{}' }); await renderAiChat({ force: true }); }
  catch (error) { showToast(error.message); }
});

document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-action="ai-attach-image"]');
  if (!btn) return;
  const form = btn.closest('#aiChatForm');
  if (!form) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/gif,image/webp';
  input.style.display = 'none';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    input.remove();
    if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) { showToast('Select a PNG, JPEG, GIF, or WebP image.'); return; }
    if (file.size > 5 * 1024 * 1024) { showToast('Image must be under 5 MB.'); return; }
    const base64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const textarea = form.querySelector('textarea[name="message"]');
    textarea.dataset.attachedImage = base64;
    textarea.dataset.attachedImageName = file.name;
    updateAiAttachment(textarea);
    textarea.dispatchEvent(new Event('input'));
  });
  document.body.appendChild(input);
  input.click();
  input.addEventListener('cancel', () => input.remove(), { once: true });
});

document.addEventListener('paste', async (event) => {
  if (state.activeView !== 'ai') return;
  const form = document.querySelector('#aiChatForm');
  if (!form) return;
  const textarea = form.querySelector('textarea[name="message"]');
  if (!textarea || document.activeElement !== textarea) return;
  const items = event.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      event.preventDefault();
      const file = item.getAsFile();
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { showToast('Pasted image must be under 5 MB.'); return; }
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      if (!['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) { showToast('Paste a PNG, JPEG, GIF, or WebP image.'); return; }
      textarea.dataset.attachedImage = base64;
      textarea.dataset.attachedImageName = file.name || 'pasted-image.png';
      updateAiAttachment(textarea);
      textarea.dispatchEvent(new Event('input'));
      break;
    }
  }
});
function updateSettingsLiveStatus() {
  if (state.activeView !== 'settings') return;
  const update = state.settings?.updateStatus || {};
  const message = document.getElementById('panelUpdateMessage');
  const progress = document.getElementById('panelUpdateProgress');
  const detail = document.getElementById('panelUpdateDetail');
  if (message) message.textContent = update.message || 'Updater idle';
  if (progress) progress.style.width = `${Number(update.progress || 0)}%`;
  if (detail) detail.textContent = update.running
    ? `Update is running: ${Number(update.progress || 0)}%`
    : `Last exit: ${update.exitCode ?? 'none'}`;
}

function tunnelStatusText(plan) {
  return [
    `Server: ${plan.server ? `${plan.server.name} (${plan.server.type}:${plan.server.port})` : 'No server selected'}`,
    `ngrok: ${plan.ngrok?.running ? 'running' : 'stopped'} | ${plan.ngrok?.installed ? 'installed' : 'not installed'} | ${plan.ngrok?.protocol || 'auto'}`,
    `ngrok binary: ${plan.ngrok?.binary || 'not found in service PATH'}`,
    `ngrok address: ${plan.ngrok?.remoteHost || plan.ngrok?.publicUrl || 'not assigned yet'}`,
    `ngrok command: ${plan.ngrok?.command || ''}`,
    `ngrok note: ${plan.ngrok?.note || ''}`,
    `Playit: ${plan.playit?.running ? 'running' : 'stopped'} | ${plan.playit?.installed ? 'installed' : 'not installed'}`,
    `Playit binary: ${plan.playit?.binary || 'not found in service PATH'}`,
    `Playit setup: ${plan.playit?.setupUrl || 'not reported yet'}`,
    `Playit note: ${plan.playit?.note || ''}`,
  ].join('\n');
}

function linkifyTunnelOutput(message) {
  const escaped = escapeHtml(message);
  return escaped.replace(/https?:\/\/[^\s<]+/g, (url) => {
    const clean = url.replace(/[),.;]+$/, '');
    const suffix = url.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noreferrer">${clean}</a>${suffix}`;
  });
}

function setTunnelOutput(message, mode = 'info') {
  const output = document.querySelector('#normalTunnelOutput');
  if (!output) return;
  output.dataset.mode = mode;
  output.innerHTML = linkifyTunnelOutput(message);
}

async function fetchTunnelPlan() {
  const server = activeServer();
  const protocol = document.querySelector('#normalTunnelProtocol')?.value || 'auto';
  const params = new URLSearchParams({ protocol });
  if (server && !['http', 'https'].includes(protocol)) params.set('serverId', server.id);
  return api(`/api/tunnels/normal-plan?${params}`, { timeoutMs: 4500 });
}

async function refreshTunnelOutput(prefix = '') {
  const plan = await fetchTunnelPlan();
  const playitLink = document.querySelector('#playitSetupLink');
  if (playitLink && plan.playit?.setupUrl) {
    playitLink.href = plan.playit.setupUrl;
    playitLink.textContent = /claim|setup|agent/i.test(plan.playit.setupUrl) ? 'Open Playit setup' : 'Playit dashboard';
  }
  setTunnelOutput(`${prefix ? `${prefix}\n\n` : ''}${tunnelStatusText(plan)}`);
  return plan;
}

function stopPlayitTerminalPolling() {
  if (state.playitTerminalTimer) clearInterval(state.playitTerminalTimer);
  state.playitTerminalTimer = null;
}

async function refreshPlayitTerminalOutput() {
  const data = await api('/api/tunnels/playit/claim-terminal/status');
  const terminal = data.terminal || {};
  const output = terminal.output || terminal.message || 'Playit terminal has not produced output yet.';
  setTunnelOutput(output);
  const playitLink = document.querySelector('#playitSetupLink');
  if (playitLink && terminal.setupUrl) {
    playitLink.href = terminal.setupUrl;
    playitLink.textContent = 'Open Playit claim';
  }
  if (!terminal.running) stopPlayitTerminalPolling();
  return terminal;
}

function startPlayitTerminalPolling() {
  stopPlayitTerminalPolling();
  state.playitTerminalTimer = setInterval(() => {
    refreshPlayitTerminalOutput().catch((error) => {
      stopPlayitTerminalPolling();
      setTunnelOutput(error.message, 'error');
    });
  }, 2000);
}


function renderBackups() {
  const server = activeServer();
  if (!elements.backupPanel) return;
  if (!server) {
    elements.backupPanel.innerHTML = '<p class="empty-state">Create a server to manage backups.</p>';
    return;
  }
  const backupMinutes = Number(server.backupIntervalMinutes || (server.backupIntervalHours || 24) * 60);
  const backupUnit = backupMinutes % 60 === 0 ? 'hours' : 'minutes';
  const backupValue = backupUnit === 'hours' ? Math.max(1, Math.round(backupMinutes / 60)) : Math.max(1, backupMinutes);

  api(`/api/servers/${server.id}/backups`).then((data) => {
    const requests = data.shareRequests || [];
    const shared = data.sharedBackups || [];

    function formatBackupDisplayName(filename) {
      if (!filename) return 'Unknown';
      const name = filename.replace(/\.zip$/, '');
      const parts = name.split('--');
      if (parts.length === 2) {
        const [datePart, timePart] = parts;
        const dateSegments = datePart.split('-');
        const timeSegments = timePart.split('-');
        const day = dateSegments[dateSegments.length - 3] || '';
        const month = dateSegments[dateSegments.length - 2] || '';
        const year = dateSegments[dateSegments.length - 1] || '';
        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const monthName = monthNames[parseInt(month) - 1] || month;
        const hour = timeSegments[0] || '';
        const minute = timeSegments[1] || '';
        const ampm = timeSegments[2] || '';
        return `${monthName} ${parseInt(day)}, ${year} | ${parseInt(hour)}:${minute} ${ampm}`;
      }
      return name;
    }

    function formatBackupDate(timestamp) {
      const date = new Date(timestamp);
      if (Number.isNaN(date.getTime())) return 'Invalid Date';
      const timezone = state.settings?.timeZone || 'UTC';
      try {
        return date.toLocaleString('en-US', {
          timeZone: timezone,
          year: 'numeric',
          month: 'short',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }).replace(',', ' |');
      } catch {
        return date.toLocaleString();
      }
    }

    const renderBackupGroup = (title, backups, emptyText) => `
      <h3>${escapeHtml(title)}</h3>
      <div class="plugin-list">
        ${(backups || []).map((backup) => {
          const displayName = formatBackupDisplayName(backup.name);
          const formattedDate = formatBackupDate(backup.createdAt);
          return `
            <div class="plugin-row">
              <div>
                <strong>${escapeHtml(displayName)}</strong>
                <div class="muted">${Math.round(backup.size / 1024)} KB | ${escapeHtml(formattedDate)}</div>
              </div>
              <div class="row-actions">
                <button class="secondary" type="button" data-action="restore-backup" data-backup-path="${escapeHtml(backup.path)}">Restore</button>
                <a class="button-link" href="/api/servers/${server.id}/backups/download?name=${encodeURIComponent(backup.name)}">Download</a>
                <button class="danger" type="button" data-action="delete-backup" data-backup-path="${escapeHtml(backup.path)}">Delete</button>
              </div>
            </div>
          `;
        }).join('') || `<p class="empty-state">${escapeHtml(emptyText)}</p>`}
      </div>
    `;
    const groups = data.backupGroups || {
      manual: data.backups || [],
      automatic: [],
      offline: [],
      crash: [],
      other: [],
    };

    elements.backupPanel.innerHTML = `
      <div class="section-head"><div><p class="eyebrow">Backups</p><h2>${escapeHtml(server.name)}</h2></div><button type="button" data-action="manual-backup">Manual backup</button></div>
      ${operationProgressMarkup('backupOperationProgress')}
      <form class="backup-settings" id="backupSettingsForm">
        <label class="switch"><input name="scheduledBackups" type="checkbox" ${server.scheduledBackups ? 'checked' : ''}><span></span>Auto backup</label>
        <label>Every <input name="backupIntervalValue" type="number" min="1" max="5256000" value="${backupValue}"></label>
        <label>Unit <select name="backupIntervalUnit"><option value="hours" ${backupUnit === 'hours' ? 'selected' : ''}>Hours</option><option value="minutes" ${backupUnit === 'minutes' ? 'selected' : ''}>Minutes</option></select></label>
        <label>Keep latest <input name="backupRetention" type="number" min="1" max="50" value="${server.backupRetention || 4}"></label>
        <button type="submit">Save backup settings</button>
      </form>
      <p class="muted">Stored outside the panel install by default: <code>/var/lib/nexuspanel/backups/${server.id}/</code> on Linux. Server-folder <code>backups/</code>, <code>archives/</code>, and top-level ZIPs are skipped to prevent recursive giant backups.</p>
      ${data.canManageShare ? `<div class="backup-settings">
        <button class="secondary" type="button" data-action="backup-code-show">${data.shareCode ? 'Refresh Backup Code' : 'Create Backup Code'}</button>
        ${data.shareCode ? `<code>${escapeHtml(data.shareCode.code)}</code><span class="muted">expires ${escapeHtml(formatBackupDate(data.shareCode.expires_at))}</span><button class="danger" type="button" data-action="backup-code-hide">Hide Code</button>` : '<span class="muted">Create a 6-digit code so another server can request access.</span>'}
      </div>` : ''}
      ${data.canManageShare ? `<div class="backup-settings">
        <button class="secondary" type="button" data-action="public-backup-link">Create public links</button>
        <button class="danger" type="button" data-action="revoke-public-backup-link">Revoke public links</button>
        <span class="muted">Links are revocable, expire within 24 hours, and work between NexusPanel installations.</span>
      </div>
      <div class="plugin-list">${(publicBackupLinks.get(server.id)?.archives || []).map((backup) => `
        <div class="plugin-row"><div><strong>${escapeHtml(backup.name)}</strong><div class="muted">Public until ${escapeHtml(formatBackupDate(publicBackupLinks.get(server.id).expiresAt))}</div></div><div class="row-actions"><button class="secondary" type="button" data-action="copy-public-backup-link" data-public-url="${escapeHtml(backup.url)}">Copy link</button></div></div>
      `).join('')}</div>` : ''}
      <form class="backup-settings" id="backupCodeForm">
        <label>Add code <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="123456"></label>
        <button type="submit">Request shared backup</button>
      </form>
      <div class="quick-stats">
        <article><span>Filename timezone</span><strong>${escapeHtml(data.schedule?.fileNameTimeZone || 'UTC')}</strong></article>
        <article><span>Next online automatic backup</span><strong>${data.schedule?.nextBackupAt ? escapeHtml(formatBackupDate(data.schedule.nextBackupAt)) : 'Disabled'}</strong></article>
        <article><span>Next offline safety backup</span><strong>${data.schedule?.nextOfflineBackupAt ? escapeHtml(formatBackupDate(data.schedule.nextOfflineBackupAt)) : 'Disabled'}</strong></article>
        <article><span>Scheduler accuracy</span><strong>within ${Number(data.schedule?.schedulerResolutionSeconds || 30)} sec</strong></article>
      </div>
      <form class="backup-settings" id="publicBackupImportForm">
        <label>NexusPanel transfer URL <input name="url" type="url" placeholder="https://panel.example/api/public/backups/..." required></label>
        <button type="submit">Import backup</button>
      </form>
      ${data.canManageShare ? `<div class="plugin-list">
        ${requests.map((request) => `<div class="plugin-row"><div><strong>${escapeHtml(request.target_name || 'Server')}</strong><div class="muted">${escapeHtml(request.requester_email || '')} | ${escapeHtml(request.status)}${request.expires_at ? ` | until ${escapeHtml(formatBackupDate(request.expires_at))}` : ''}</div></div><div class="row-actions">${request.status === 'pending' ? '<input type="number" min="1" max="24" value="1" data-share-hours>' : ''}<button class="secondary" type="button" data-action="backup-request-approve" data-request-id="${request.id}" ${request.status === 'pending' ? '' : 'disabled'}>Accept</button><button class="danger" type="button" data-action="backup-request-remove" data-request-id="${request.id}">Remove</button></div></div>`).join('') || '<p class="empty-state">No backup access requests.</p>'}
      </div>` : ''}
      ${renderBackupGroup('Manual backups', groups.manual, 'No manual backups yet.')}
      ${renderBackupGroup('Automatic backups', groups.automatic, 'No online automatic backups yet.')}
      ${renderBackupGroup('Offline backups', groups.offline, 'No offline safety backups yet.')}
      ${renderBackupGroup('Crash backups', groups.crash, 'No crash backups yet.')}
      ${groups.other?.length ? renderBackupGroup('Other backups', groups.other, 'No other backups.') : ''}

      <h3>Shared backups</h3>
      <div class="plugin-list">${shared.map((group) => `
        <div class="plugin-row"><div><strong>${escapeHtml(group.sourceName)}</strong><div class="muted">Access until ${escapeHtml(formatBackupDate(group.expiresAt))}</div></div></div>
        ${(group.backups || []).map((backup) => {
          const displayName = formatBackupDisplayName(backup.name);
          const formattedDate = formatBackupDate(backup.createdAt);
          return `
            <div class="plugin-row">
              <div><strong>${escapeHtml(displayName)}</strong><div class="muted">${Math.round(backup.size / 1024)} KB | shared-backup | ${escapeHtml(formattedDate)}</div></div>
              <div class="row-actions">
                <button class="secondary" type="button" data-action="restore-backup" data-backup-path="${escapeHtml(backup.path)}" data-source-server-id="${group.sourceServerId}">Restore here</button>
              </div>
            </div>
          `;
        }).join('')}
      `).join('') || '<p class="empty-state">No shared backups approved for this server.</p>'}</div>
    `;
  }).catch((error) => showToast(error.message));
}

async function renderNetwork(speed = null) {
  if (!elements.networkPanel) return;
  const data = await api('/api/network/metrics').catch(() => ({ network: { inboundBytes: 0, outboundBytes: 0, interfaces: [] } }));
  const network = data.network || {};
  elements.networkPanel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Network</p><h2>VPS traffic monitor</h2></div><div class="row-actions"><button class="secondary" type="button" data-action="show-nginx-config">Nginx Config</button><button type="button" data-action="network-speed-test">Check Network Speed</button></div></div>
    <div class="quick-stats">
      <article><span>Inbound Used</span><strong>${formatBytes(network.inboundBytes || 0)}</strong></article>
      <article><span>Outbound Used</span><strong>${formatBytes(network.outboundBytes || 0)}</strong></article>
      <article><span>Download Speed</span><strong>${speed ? `${formatBytes(speed.downloadBytesPerSec)}/s` : 'Click check'}</strong></article>
      <article><span>Upload Speed</span><strong>${speed ? `${formatBytes(speed.uploadBytesPerSec)}/s` : 'Click check'}</strong></article>
    </div>
    <div class="public-help-grid">
      <article><strong>Fast Downloads</strong><span>Range downloads stay resumable; optional Nginx X-Accel can offload huge files.</span></article>
      <article><strong>Speed Test</strong><span>Measures your browser to this panel, so VPS/LAN speed is visible directly.</span></article>
    </div>
    <div class="plugin-list">
      ${(network.interfaces || []).map((item) => `<div class="plugin-row"><strong>${escapeHtml(item.name)}</strong><div class="row-actions"><span>${formatBytes(item.rxBytes)} in</span><span>${formatBytes(item.txBytes)} out</span></div></div>`).join('') || '<p class="empty-state">No network counters available on this OS.</p>'}
    </div>
  `;
}

/* ------------------------------------------------------------------ */
/* Port allocations (Pterodactyl-style)                               */
/* ------------------------------------------------------------------ */

async function renderAllocations() {
  if (!elements.allocationsPanel) return;
  const server = activeServer();
  const data = await api(`/api/network/allocations${server ? `?serverId=${server.id}` : ''}`).catch(() => ({ allocations: [] }));
  const allocations = data.allocations || [];
  elements.allocationsPanel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Allocations</p><h2>Port & IP assignments</h2></div></div>
    <p class="muted">An allocation records an address and port; it does not open the firewall or start a listener. Minecraft uses one game port per server. Use “Make game port” to apply an assigned allocation, then restart the server and allow the port through your VPS firewall.</p>
    <form class="settings-form" id="allocationForm">
      <label>IP <input name="ip" value="127.0.0.1" required></label>
      <label>Port <input name="port" type="number" min="1024" max="65535" required></label>
      <label>Protocol <select name="protocol"><option value="tcp">TCP</option><option value="udp">UDP</option><option value="both">Both</option></select></label>
      <label>Label <input name="label" placeholder="Voice, plugin port..." maxlength="60"></label>
      <button type="submit">Create allocation</button>
    </form>
    <div class="plugin-list">
      ${allocations.map((allocation) => `
        <div class="plugin-row" data-allocation-id="${allocation.id}">
          <div>
            <strong>${escapeHtml(allocation.ip)}:${allocation.port}</strong>
            <div class="muted">${escapeHtml(allocation.protocol.toUpperCase())}${allocation.label ? ` · ${escapeHtml(allocation.label)}` : ''}${allocation.serverId ? ` · server #${allocation.serverId}` : ' · unassigned'}${server && Number(allocation.serverId) === Number(server.id) && Number(allocation.port) === Number(server.port) ? ' · current game port' : ''}</div>
          </div>
          <div class="row-actions">
            ${server && Number(allocation.serverId) === Number(server.id) && Number(allocation.port) !== Number(server.port) ? `<button class="secondary" type="button" data-action="make-game-port" data-allocation-id="${allocation.id}" ${server.status !== 'offline' ? 'disabled' : ''}>Make game port</button>` : ''}
            <button class="secondary" type="button" data-action="probe-allocation" data-allocation-id="${allocation.id}">Probe</button>
            <button class="danger" type="button" data-action="delete-allocation" data-allocation-id="${allocation.id}">Delete</button>
          </div>
        </div>
      `).join('') || '<p class="empty-state">No allocations yet. Create one above.</p>'}
    </div>
  `;
}

/* ------------------------------------------------------------------ */
/* Database connections (Pterodactyl-style)                            */
/* ------------------------------------------------------------------ */

async function renderDatabases() {
  if (!elements.databasesPanel) return;
  const server = activeServer();
  const panel = elements.databasesPanel;
  const renderServerId = server?.id ?? null;
  const manualDetailsWasOpen = Boolean(panel.querySelector('.database-manual-connect')?.open);
  const savedFormValues = Object.fromEntries(
    [...(panel.querySelector('#databaseForm')?.elements || [])]
      .filter((field) => field.name && field.type !== 'password')
      .map((field) => [field.name, field.value]),
  );
  const [data, hostData] = await Promise.all([
    api(`/api/databases${server ? `?serverId=${server.id}` : ''}`).catch(() => ({ connections: [] })),
    api('/api/databases/host').catch((error) => ({ host: { configured: false }, error: error.message })),
  ]);
  if (state.activeView !== 'databases' || (activeServer()?.id ?? null) !== renderServerId) return;
  const connections = data.connections || [];
  const host = hostData.host || {};
  panel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Databases</p><h2>Server databases</h2></div></div>
    <div class="public-help-grid">
      <article>
        <strong>${host.configured ? 'Database host configured' : 'Database host not configured'}</strong>
        <span>${host.configured
          ? `${escapeHtml(host.publicHost || host.host)}:${Number(host.port)} · new database users can connect from ${escapeHtml(host.allowedHost || '%')}`
          : escapeHtml(hostData.error || 'Set the panel database-host environment variables and restart the service to enable per-server database provisioning.')}</span>
      </article>
    </div>
    ${host.configured && server ? `
      <form class="settings-form" id="databaseProvisionForm">
        <label>Database name <input name="name" placeholder="luckperms" required minlength="2" maxlength="80"></label>
        <button type="submit">Create database</button>
      </form>
      <p class="muted">NexusPanel creates a separate database and random user for ${escapeHtml(server.name)}. Credentials are encrypted at rest. Allowed database-user host: <code>${escapeHtml(host.allowedHost || '%')}</code>.</p>
    ` : !server
      ? '<p class="muted">Select a server to create a database for it.</p>'
      : ''}
    <details class="database-manual-connect">
      <summary>Connect an existing database manually</summary>
      <form class="settings-form" id="databaseForm">
        <label>Name <input name="name" placeholder="Main MySQL" required minlength="2" maxlength="80"></label>
        <label>Driver <select name="driver"><option value="mysql">MySQL / MariaDB</option><option value="postgres">PostgreSQL</option></select></label>
        <label>Host <input name="host" placeholder="127.0.0.1" required maxlength="200"></label>
        <label>Port <input name="port" type="number" min="1" max="65535" value="3306" required></label>
        <label>Username <input name="username" required maxlength="80"></label>
        <label>Password <input name="password" type="password" autocomplete="new-password" maxlength="200"></label>
        <label>Database <input name="database" placeholder="minecraft_main" required maxlength="80"></label>
        <button type="submit">Save existing connection</button>
      </form>
      <p class="muted">Passwords are encrypted at rest (AES-256-GCM).</p>
    </details>
    <div class="plugin-list">
      ${connections.map((connection) => `
        <div class="plugin-row" data-connection-id="${connection.id}">
          <div>
            <strong>${escapeHtml(connection.name)}</strong>
            <div class="muted">${escapeHtml(connection.driver)} · ${escapeHtml(connection.host)}:${connection.port} / ${escapeHtml(connection.database)} · user ${escapeHtml(connection.username)}</div>
            <div class="muted">${connection.provisioned ? `Provisioned · connections from ${escapeHtml(connection.userHost || '%')}` : 'Existing connection'}</div>
          </div>
          <div class="row-actions">
            <button class="secondary" type="button" data-action="test-connection" data-connection-id="${connection.id}">Test</button>
            <button class="secondary" type="button" data-action="database-details" data-connection-id="${connection.id}">Details</button>
            ${connection.provisioned ? `<button class="secondary" type="button" data-action="rotate-database-password" data-connection-id="${connection.id}">Rotate password</button>` : ''}
            <button class="danger" type="button" data-action="delete-connection" data-connection-id="${connection.id}" data-provisioned="${connection.provisioned}" data-database="${escapeHtml(connection.database)}">Delete</button>
          </div>
        </div>
      `).join('') || '<p class="empty-state">No database connections yet.</p>'}
    </div>
  `;
  const manualDetails = panel.querySelector('.database-manual-connect');
  if (manualDetails) manualDetails.open = manualDetailsWasOpen;
  for (const [name, value] of Object.entries(savedFormValues)) {
    const field = panel.querySelector(`#databaseForm [name="${CSS.escape(name)}"]`);
    if (field) field.value = value;
  }
}

function showDatabaseDetails(connection) {
  const previous = document.querySelector('[data-database-dialog]');
  if (previous?.open) previous.close();
  previous?.remove();
  const dialog = document.createElement('dialog');
  dialog.className = 'database-details-dialog';
  dialog.dataset.databaseDialog = '1';
  dialog.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Database connection details</p><h2>${escapeHtml(connection.name)}</h2></div></div>
    <div class="database-details-grid">
      <label>Endpoint<input readonly value="${escapeHtml(`${connection.host}:${connection.port}`)}"></label>
      <label>Connections from<input readonly value="${escapeHtml(connection.userHost || '%')}"></label>
      <label>Database<input readonly value="${escapeHtml(connection.database)}"></label>
      <label>Username<input readonly value="${escapeHtml(connection.username)}"></label>
      <label>Password<input readonly value="${escapeHtml(connection.password)}"></label>
      <label>JDBC connection string<input readonly value="${escapeHtml(connection.jdbcUrl)}"></label>
    </div>
    <div class="row-actions">
      ${connection.provisioned ? `<button class="secondary" type="button" data-action="rotate-database-password" data-connection-id="${connection.id}">Rotate password</button>` : ''}
      <button class="secondary" type="button" data-action="close-database-details">Close</button>
    </div>
  `;
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

/* ------------------------------------------------------------------ */
/* Tebex rank giving + live payment console                            */
/* ------------------------------------------------------------------ */

let tebexPaymentStream = null;
let tebexRenderRequestId = 0;

function closeTebexStream() {
  if (tebexPaymentStream) {
    tebexPaymentStream.close();
    tebexPaymentStream = null;
  }
}

function appendTebexPayment(payment) {
  const feed = document.querySelector('#tebexPaymentFeed');
  if (!feed) return;
  const row = document.createElement('div');
  row.className = 'plugin-row tebex-payment-row';
  if (payment.transaction_id || payment.transactionId) row.dataset.transactionId = String(payment.transaction_id || payment.transactionId);
  const empty = feed.querySelector('.empty-state');
  if (empty) empty.remove();
  const amount = (Number(payment.priceCents || 0) / 100).toFixed(2);
  row.innerHTML = `
    <div>
      <strong>${escapeHtml(payment.username || 'Unknown player')}</strong>
      <div class="muted">${escapeHtml(payment.packageName || 'Package')} · ${escapeHtml(payment.rank ? `rank ${payment.rank}` : 'no rank')}${payment.uuid ? ` · ${escapeHtml(payment.uuid)}` : ''}</div>
    </div>
    <div class="row-actions">
      <span class="badge is-on">${escapeHtml(amount)} ${escapeHtml(payment.currency || 'USD')}</span>
      <span class="muted">${escapeHtml(formatPanelDate(payment.at || payment.created_at || Date.now()))}</span>
    </div>
  `;
  feed.prepend(row);
  while (feed.children.length > 100) feed.lastChild.remove();
}

async function renderTebex() {
  if (!elements.tebexPanel) return;
  const requestId = ++tebexRenderRequestId;
  const server = activeServer();
  if (!server) {
    elements.tebexPanel.innerHTML = '<p class="empty-state">Create a server to configure Tebex rank giving.</p>';
    return;
  }
  const data = await api(`/api/servers/${server.id}/tebex`).catch((error) => ({ tebex: null, error: error.message }));
  if (requestId !== tebexRenderRequestId || state.activeView !== 'tebex' || activeServer()?.id !== server.id) return;
  const tebex = data.tebex;
  if (!tebex) {
    elements.tebexPanel.innerHTML = `<p class="empty-state">${escapeHtml(data.error || 'Could not load Tebex status.')}</p>`;
    return;
  }
  closeTebexStream();
  elements.tebexPanel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Tebex</p><h2>Rank giving via payments</h2></div>${tebex.configured ? '<button class="danger" type="button" data-action="tebex-remove">Remove integration</button>' : ''}</div>
    ${tebex.configured ? `
      <div class="quick-stats">
        <article><span>Webstore</span><strong>${escapeHtml(tebex.webstoreId || '—')}</strong></article>
        <article><span>Packages</span><strong>${tebex.packages.length}</strong></article>
        <article><span>Payments</span><strong>${tebex.payments.length}</strong></article>
        <article><span>Last check</span><strong>${tebex.lastCheckOk ? 'OK' : 'Failed'}</strong></article>
      </div>
      <p class="muted">Webhook URL — paste this into your Tebex webstore → Developer → Webhooks:</p>
      <p><code class="tebex-webhook-url">${escapeHtml(tebex.webhookUrl || `${location.origin}/api/tebex/webhook/${server.id}`)}</code></p>
      <p class="muted">Using a separate store website (own domain, Tebex hosted store, or another server)? Any of them can deliver to this webhook URL — the panel only verifies the signature, not the source. Copy the URL above into that store's webhook settings.</p>
    ` : `
      <form class="settings-form" id="tebexSetupForm">
        <label>Game server secret <input name="webstoreSecret" type="password" autocomplete="off" placeholder="Tebex → Game Servers" required minlength="8" maxlength="128"></label>
        <label>Webstore Public Token <input name="webstoreToken" type="password" autocomplete="off" placeholder="Tebex → Integrations → API Keys" required minlength="8" maxlength="256"></label>
        <label>Webhook signing secret <input name="webhookSecret" type="password" autocomplete="off" placeholder="Tebex → Developers → Webhooks → endpoint" required minlength="8" maxlength="256"></label>
        <button type="submit">Auto-configure Tebex</button>
      </form>
      <p class="muted">Use the Game Server secret from Tebex → Game Servers, the Webstore Public Token from Integrations → API Keys, and the webhook signing secret from your endpoint. This connects the panel to Tebex; it does not install or configure the official game plugin.</p>
    `}
    ${tebex.configured ? `
      <h3>Live payment console</h3>
      <p class="muted">Read-only stream of payments as Tebex confirms them. Player name, package, rank, and amount appear the moment a purchase lands.</p>
      <div class="console-box tebex-console" id="tebexPaymentFeed"></div>
    ` : ''}
    ${tebex.configured && !tebex.webhookConfigured ? `
      <form class="settings-form" id="tebexWebhookSecretForm">
        <label>Webhook signing secret <input name="webhookSecret" type="password" autocomplete="off" placeholder="Tebex → Developers → Webhooks → endpoint" required minlength="8" maxlength="256"></label>
        <button type="submit">Save webhook signing secret</button>
      </form>
      <p class="muted">The existing integration is missing the separate webhook signing secret. Tebex uses this secret to authenticate payment notifications.</p>
    ` : ''}
    ${tebex.configured && tebex.webhookConfigured ? '<p class="muted">Tebex webhook signing secret is configured.</p>' : ''}
    ${tebex.configured && tebex.packages.length ? `
      <h3>Packages & ranks</h3>
      <div class="plugin-list">
        ${tebex.packages.map((pkg) => {
          const command = tebex.commands.find((item) => item.package_id === pkg.id);
          return `
          <div class="plugin-row" data-package-id="${pkg.id}">
            <div>
              <strong>${escapeHtml(pkg.name)}</strong>
              <div class="muted">${(pkg.price_cents / 100).toFixed(2)} ${escapeHtml(pkg.currency)} · rank <code>${escapeHtml(pkg.rank)}</code></div>
            </div>
            <div class="row-actions">
              <input type="text" data-rank-input value="${escapeHtml(pkg.rank)}" maxlength="32" placeholder="rank">
              <button class="secondary" type="button" data-action="tebex-set-rank" data-package-id="${pkg.id}">Set rank</button>
            </div>
          </div>
          <div class="plugin-row" data-package-id="${pkg.id}">
            <div class="muted">Command: <code>{username}</code> and <code>{rank}</code> placeholders are supported.</div>
            <div class="row-actions">
              <input type="text" data-command-input value="${escapeHtml(command?.command || '')}" maxlength="300" placeholder="lp user {username} parent set {rank}">
              <button class="secondary" type="button" data-action="tebex-set-command" data-package-id="${pkg.id}">Save command</button>
            </div>
          </div>`;
        }).join('')}
      </div>
    ` : ''}
  `;
  if (tebex.configured) {
    // Seed the feed with recent history, then open the live stream.
    const feed = document.querySelector('#tebexPaymentFeed');
    if (feed) {
      for (const payment of [...tebex.payments].reverse()) {
        const matchedPackage = tebex.packages.find((pkg) => pkg.id === payment.package_id || pkg.tebex_package_id === payment.package_id);
        appendTebexPayment({
          ...payment,
          packageName: payment.package_name || matchedPackage?.name || 'Unknown package',
          rank: payment.rank || matchedPackage?.rank || (payment.package_name ? payment.package_name.toLowerCase().replace(/rank|package|tier|upgrade/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 32) : ''),
          transactionId: payment.transaction_id || payment.transactionId,
          at: payment.created_at,
        });
      }
      if (!tebex.payments.length) feed.innerHTML = '<p class="empty-state">No payments yet. Purchases appear here live.</p>';
    }
    if (typeof EventSource === 'function') {
      tebexPaymentStream = new EventSource(`/api/servers/${server.id}/tebex/payments/stream`);
      tebexPaymentStream.addEventListener('snapshot', (event) => {
        const payload = safeJsonParse(event.data);
        if (Array.isArray(payload.payments)) {
          const feedNode = document.querySelector('#tebexPaymentFeed');
          if (feedNode) feedNode.replaceChildren();
          for (const payment of [...payload.payments].reverse()) {
            const matchedPackage = tebex.packages.find((pkg) => pkg.id === payment.package_id || pkg.tebex_package_id === payment.package_id);
            appendTebexPayment({
              ...payment,
              packageName: payment.package_name || matchedPackage?.name || 'Unknown package',
              rank: payment.rank || matchedPackage?.rank || (payment.package_name ? payment.package_name.toLowerCase().replace(/rank|package|tier|upgrade/g, '').replace(/[^a-z0-9]+/g, '').slice(0, 32) : ''),
              transactionId: payment.transaction_id || payment.transactionId,
              at: payment.created_at,
            });
          }
          if (feedNode && !payload.payments.length) feedNode.innerHTML = '<p class="empty-state">No payments yet. Purchases appear here live.</p>';
        }
      });
      tebexPaymentStream.addEventListener('payment', (event) => {
        const payload = safeJsonParse(event.data);
        const feedNode = document.querySelector('#tebexPaymentFeed');
        if (feedNode && payload.transactionId && feedNode.querySelector(`[data-transaction-id="${CSS.escape(String(payload.transactionId))}"]`)) return;
        appendTebexPayment(payload);
        showToast(`${payload.username || 'A player'} purchased ${payload.packageName || 'a package'}.`);
      });
      tebexPaymentStream.onerror = () => {};
    }
  }
}

function renderAdmins() {
  if (elements.adminServerAssign) {
    const selected = elements.adminServerAssign.value;
    elements.adminServerAssign.innerHTML = '<option value="">No server assignment</option><option value="all">Assign all current servers</option>' + state.servers
      .map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`)
      .join('');
    if ([...elements.adminServerAssign.options].some((option) => option.value === selected)) {
      elements.adminServerAssign.value = selected;
    }
  }
  if (elements.adminPanel) elements.adminPanel.hidden = !can(CAPABILITIES.ADMINS_MANAGE, state.permissions.MANAGE_ADMINS);
  if (!can(CAPABILITIES.ADMINS_MANAGE, state.permissions.MANAGE_ADMINS)) return;
  if (!elements.userList) return;

  if (!state.users || state.users.length === 0) {
    elements.userList.innerHTML = '<p class="empty-state">No admin users yet.</p>';
    return;
  }

  elements.userList.innerHTML = '<p class="muted access-help">Each checked permission is independent. Existing legacy accounts keep their numeric access until exact permissions are saved.</p>' + state.users.map((user) => {
    const selected = user.role === 'owner'
      ? Object.values(CAPABILITIES)
      : (Array.isArray(user.permissionKeys) ? user.permissionKeys : (ADMIN_PERMISSION_PRESETS[user.accessLevel] || []));
    const permissionEditor = Object.entries(ADMIN_PERMISSION_LABELS).map(([key, label]) => `
      <label><input type="checkbox" data-user-permission value="${escapeHtml(key)}" ${selected.includes(key) ? 'checked' : ''} ${user.role === 'owner' ? 'disabled' : ''}> ${escapeHtml(label)}</label>
    `).join('');
    return `
    <div class="user-row" data-user-id="${user.id}">
      <div><strong>${escapeHtml(user.name)}</strong><div class="muted">${escapeHtml(user.email)} | ${user.role} | ${Array.isArray(user.permissionKeys) ? `${user.permissionKeys.length} exact permissions` : accessName(user.accessLevel)} | ${user.expiresAt ? `expires ${escapeHtml(formatPanelDate(user.expiresAt))}` : 'permanent'}</div></div>
      <details class="user-permission-editor"><summary>Edit exact permissions</summary><div class="permission-grid">${permissionEditor}</div></details>
      <div class="user-actions"><input type="number" data-user-access-level min="0" max="100" step="5" value="${user.accessLevel}" ${user.role === 'owner' ? 'disabled' : ''}><button class="secondary" type="button" data-action="update-user" ${user.role === 'owner' ? 'disabled' : ''}>Save</button><button class="danger" type="button" data-action="delete-user" ${user.role === 'owner' ? 'disabled' : ''}>Delete</button></div>
    </div>
  `;
  }).join('');
}

async function renderFixed() {
  if (!elements.fixedPanel) return;
  elements.fixedPanel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Fixed</p><h2>Repair and action history</h2></div><button class="secondary" type="button" data-action="refresh-fixed">Refresh</button></div>
    <p class="empty-state">Loading fixed history...</p>
  `;
  if (!can(CAPABILITIES.SECURITY_VIEW, state.permissions.MANAGE_ADMINS)) {
    elements.fixedPanel.innerHTML = `
      <div class="section-head"><div><p class="eyebrow">Fixed</p><h2>Repair and action history</h2></div><button class="secondary" type="button" data-action="refresh-fixed">Refresh</button></div>
      <p class="empty-state">Fixed history needs security access.</p>
    `;
    return;
  }
  const [data] = await Promise.all([
    api('/api/fixed/logs').catch((error) => ({
      error: error.message,
      logs: [],
      retentionDays: 1,
      consoleLogPolicy: {},
    })),
  ]);
  const policy = data.consoleLogPolicy || {};
  elements.fixedPanel.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">Fixed</p><h2>Repair and action history</h2></div><button class="secondary" type="button" data-action="refresh-fixed">Refresh</button></div>
    <div class="quick-stats">
      <article><span>Retention</span><strong>${Number(data.retentionDays || 1)} day${Number(data.retentionDays || 1) === 1 ? '' : 's'}</strong></article>
      <article><span>Console memory cap</span><strong>${Number(policy.memoryLinesPerServer || 600)} lines</strong></article>
      <article><span>Disk log rotation</span><strong>${formatBytes(Number(policy.diskRotateBytes || 4 * 1024 * 1024))}</strong></article>
      <article><span>Lag risk</span><strong>${escapeHtml(policy.lagRisk || 'low')}</strong></article>
    </div>
    <h3>Last 24 hours</h3>
    <div class="plugin-list">
      ${(data.logs || []).map((item) => `
        <div class="plugin-row">
          <div>
            <strong>${escapeHtml(item.title || 'Fixed event')}</strong>
            <div class="muted">${escapeHtml(item.actorName || 'System')} · ${escapeHtml(item.serverName || 'Panel')} · ${escapeHtml(item.category || 'panel')} · ${escapeHtml(formatPanelDate(item.createdAt))}</div>
            ${item.detail ? `<div class="muted">${escapeHtml(item.detail).replaceAll('\n', '<br>')}</div>` : ''}
          </div>
          <span class="badge is-on">fixed</span>
        </div>
      `).join('') || `<p class="empty-state">${escapeHtml(data.error || 'No fixed events recorded in the last 24 hours.')}</p>`}
    </div>
  `;
}

async function renderSecurity(forceHealth = false) {
  if (!can(CAPABILITIES.SECURITY_VIEW, state.permissions.MANAGE_ADMINS)) {
    const message = '<p class="empty-state">Security audit needs owner/admin access.</p>';
    if (elements.healthPanel) elements.healthPanel.innerHTML = message;
    if (elements.auditPanel) elements.auditPanel.innerHTML = message;
    return;
  }
  try {
    const rendered = await apiText(`/api/security/render${forceHealth ? '?force=1' : ''}`);
    if (elements.healthPanel) elements.healthPanel.innerHTML = rendered;
    if (elements.auditPanel) elements.auditPanel.hidden = true;
    await renderFixed();
    return;
  } catch {
    if (elements.auditPanel) elements.auditPanel.hidden = false;
  }
  if (elements.healthPanel) {
    elements.healthPanel.innerHTML = `
      <div class="section-head">
        <div><p class="eyebrow">Security</p><h2>Loading checks...</h2></div>
        <div class="row-actions">
          <button class="secondary" type="button" data-action="database-snapshot">Snapshot DB</button>
          <button type="button" data-action="run-health-check">Run check now</button>
        </div>
      </div>
      <p class="empty-state">Loading security status...</p>
    `;
  }

  const [audit, health] = await Promise.all([
    api('/api/audit/logins').catch(() => ({ events: state.loginEvents || [] })),
    api(`/api/health${forceHealth ? '?force=1' : ''}`).catch(() => ({ health: state.health })),
  ]);
  state.loginEvents = audit.events || [];
  state.health = health.health || null;
  const advanced = await api('/api/advanced/overview').catch(() => null);

  if (elements.healthPanel) {
    const checks = state.health?.checks || [];
    elements.healthPanel.innerHTML = `
      <div class="section-head">
        <div><p class="eyebrow">Security</p><h2>${escapeHtml(state.health?.summary || 'No check yet')}</h2></div>
        <div class="row-actions">
          <button class="secondary" type="button" data-action="database-snapshot">Snapshot DB</button>
          <button type="button" data-action="run-health-check">Run check now</button>
        </div>
      </div>
      <p class="muted">Last checked: ${escapeHtml(state.health?.checkedAtText ? formatPanelDate(state.health.checkedAtText) : 'never')}</p>
      <div class="health-grid">
        ${checks.map((check) => `<article class="${check.ok ? 'is-ok' : 'is-bad'}"><strong>${escapeHtml(check.name)}</strong><span>${escapeHtml(check.message)}</span></article>`).join('') || '<p class="empty-state">Run a health check to verify panel folders, database, software, and Java.</p>'}
      </div>
      <div class="settings-group advanced-ops-card">
        <div class="section-head"><div><p class="eyebrow">Server Health</p><h3>Live operational picture</h3></div><span class="pill">${escapeHtml(String(advanced?.health?.length || 0))} servers</span></div>
        <div class="health-grid">
          ${(advanced?.health || []).map((item) => `<article class="${item.health.score >= 85 ? 'is-ok' : 'is-bad'}"><strong>${escapeHtml(item.server.name)}</strong><span>Health ${item.health.score}/100 · ${escapeHtml(item.health.risk)} risk · ${Math.round(item.health.confidence * 100)}% confidence</span></article>`).join('') || '<p class="empty-state">No server telemetry available yet.</p>'}
        </div>
        <p class="muted">Health is computed locally from live CPU, memory, and error signals.</p>
      </div>
    `;
  }

  if (elements.auditPanel) {
    elements.auditPanel.innerHTML = `
      <div class="section-head"><div><p class="eyebrow">Audit</p><h2>Recent logins</h2></div></div>
      <div class="audit-list">
        ${state.loginEvents.map((event) => `
          <article class="audit-row">
            <div><strong>${escapeHtml(event.email)}</strong><span>${escapeHtml(event.browser)} - ${escapeHtml(event.device)}</span></div>
            <code>${escapeHtml(event.ip || 'unknown IP')}</code>
            <time>${escapeHtml(formatPanelDate(event.createdAt))}</time>
          </article>
        `).join('') || '<p class="empty-state">No login events recorded yet.</p>'}
      </div>
    `;
  }
  await renderFixed();
}
function renderSoftwareChoices() {
  const type = elements.serverForm.type.value;
  const compatible = state.softwareCatalog.filter((software) => software.edition === type);
  const selected = elements.softwareSelect.value;
  const markup = compatible.map((software) => `<option value="${software.key}" ${software.key === selected ? 'selected' : ''}>${escapeHtml(software.name)}</option>`).join('');
  if (elements.softwareSelect.innerHTML !== markup) elements.softwareSelect.innerHTML = markup;
  hydrateCreateVersionSelect();
}

async function hydrateCreateVersionSelect() {
  const key = elements.softwareSelect.value;
  if (!key || key === lastCreateSoftwareKey) return;
  const request = ++createSoftwareVersionRequest;
  lastCreateSoftwareKey = key;
  const versions = await getSoftwareVersions(key);
  if (request !== createSoftwareVersionRequest || elements.softwareSelect.value !== key) return;
  elements.softwareVersionSelect.innerHTML = versions.length
    ? versions.map((version) => `<option value="${escapeHtml(version)}">${escapeHtml(version)}</option>`).join('')
    : '<option value="latest">Latest compatible</option>';
}

async function getSoftwareVersions(key, force = false) {
  if (!force && versionCache.has(key)) return versionCache.get(key);
  let versions = [];
  try {
    const data = await api(`/api/software/${encodeURIComponent(key)}/versions`, { timeoutMs: 6500 });
    versions = Array.isArray(data.versions) ? data.versions.filter(Boolean) : [];
  } catch {
    const selected = state.servers.find((server) => server.softwareKey === key)?.softwareVersion;
    versions = versionCache.get(key) || [selected || 'latest'];
  }
  if (!versions.length) versions = ['manual'];
  versionCache.set(key, versions);
  return versions;
}

async function hydrateSoftwareVersionSelects() {
  const selects = [...document.querySelectorAll('[data-software-version]')];
  await Promise.all(selects.map(async (select) => {
    const key = select.dataset.softwareVersion;
    const selected = state.pendingSoftwareSelection?.softwareKey === key
      ? state.pendingSoftwareSelection.softwareVersion
      : (select.dataset.currentVersion || select.value);
    // A failed catalog fetch must not leave the select on its "Loading
    // versions..." placeholder (and must not surface as an unhandled rejection).
    const versions = await getSoftwareVersions(key).catch(() => []);
    if (!select.isConnected) return;
    const availableVersions = selected && !versions.includes(selected)
      ? [selected, ...versions]
      : versions;
    select.innerHTML = availableVersions.length
      ? availableVersions.map((version) => `<option value="${escapeHtml(version)}">${escapeHtml(version)}</option>`).join('')
      : '<option value="latest">Latest compatible</option>';
    select.value = availableVersions.includes(selected) ? selected : (availableVersions[0] || 'manual');
  }));
  state.pendingSoftwareSelection = null;
}

function updateLiveServerDom() {
  const servers = new Map(state.servers.map((server) => [String(server.id), server]));
  document.querySelectorAll('[data-live-server-id]').forEach((root) => {
    const server = servers.get(String(root.dataset.liveServerId));
    if (!server) return;
    const online = server.status === 'online';
    const installed = server.installStatus === 'installed';
    const status = root.querySelector('[data-live-status]');
    if (status) {
      status.textContent = server.status;
      status.classList.toggle('is-on', online);
    }
    root.querySelectorAll('[data-live-summary="sidebar"]').forEach((element) => {
      element.textContent = `${server.type} · ${formatBytes(server.serverSizeBytes || 0)} · ${server.status}`;
    });
    root.querySelectorAll('[data-live-summary="row"]').forEach((element) => {
      element.textContent = `${server.softwareName} · ${server.type} · ${formatBytes(server.serverSizeBytes || 0)} · ${server.status}`;
    });
    root.querySelectorAll('[data-live-server-size]').forEach((element) => {
      element.textContent = formatBytes(server.serverSizeBytes || 0);
    });
    root.querySelectorAll('[data-live-install-track]').forEach((element) => {
      element.style.width = `${Number(server.installProgress || 0)}%`;
    });
    root.querySelectorAll('[data-live-install-progress]').forEach((element) => {
      element.textContent = `${Number(server.installProgress || 0)}%`;
    });
    root.querySelectorAll('[data-live-install-message]').forEach((element) => {
      if (element.dataset.liveMessageFormat === 'software') {
        element.textContent = `${server.installMessage || server.installStatus} (${server.softwareVersion || 'latest'})`;
      } else if (element.dataset.liveMessageFormat === 'message') {
        element.textContent = server.installMessage || server.installStatus || 'Ready';
      } else {
        element.textContent = server.installStatus;
      }
    });
    const start = root.querySelector('[data-action="start-server"]');
    const stop = root.querySelector('[data-action="stop-server"]');
    const restart = root.querySelector('[data-action="restart-server"]');
    const remove = root.querySelector('[data-action="delete-server"]');
    if (start) start.disabled = online || !installed;
    if (stop) stop.disabled = !online;
    if (restart) restart.disabled = !online;
    if (remove) remove.disabled = online;
  });
}

async function refresh({ keepView = true } = {}) {
  try {
    const overview = await api('/api/overview');
    state.needsSetup = overview.needsSetup;
    state.permissions = overview.permissions;
    state.user = overview.user;
    state.servers = overview.servers || [];
    state.users = overview.users || [];
    state.plugins = overview.plugins || [];
    state.softwareCatalog = overview.softwareCatalog || [];
    state.templates = overview.templates || [];
    state.settings = overview.settings || null;
    state.loginEvents = overview.loginEvents || [];
    state.health = overview.health || null;

    if (state.activeServerId && !state.servers.some((server) => server.id === state.activeServerId)) {
      state.activeServerId = null;
    }
    if (!state.activeServerId && state.servers.length) {
      state.activeServerId = state.servers[0].id;
    }

    renderAuth();
    if (!state.user) {
      return;
    }

    renderAccount();
    renderView();
    renderStats();
    renderServerSwitcher();
    if (state.activeView === 'dashboard') renderSoftwareChoices();
    await renderActiveView();

    if (!keepView) setView('dashboard');
  } catch (error) {
    showToast('Failed to load data: ' + error.message);
    console.error('Refresh error:', error);
  }
}

async function refreshServerStatusOnly() {
  const live = await api('/api/live');
  const liveServers = live.servers || [];
  const currentIds = state.servers.map((server) => Number(server.id)).sort((a, b) => a - b).join(',');
  const liveIds = liveServers.map((server) => Number(server.id)).sort((a, b) => a - b).join(',');
  if (currentIds !== liveIds) {
    await refresh();
    return;
  }
  const previous = new Map(state.servers.map((server) => [server.id, server]));
  const installFinished = liveServers.some((server) => (
    previous.get(server.id)?.installStatus === 'installing'
    && server.installStatus !== 'installing'
  ));
  const signature = JSON.stringify(liveServers.map((server) => [
    server.id, server.status, server.installStatus, server.installProgress, server.installMessage, server.serverSizeBytes,
  ]));
  const changed = signature !== state.serverStatusSignature;
  state.serverStatusSignature = signature;
  const updates = new Map(liveServers.map((server) => [server.id, server]));
  state.servers = state.servers
    .filter((server) => updates.has(server.id))
    .map((server) => ({ ...server, ...updates.get(server.id) }));
  if (state.settings) state.settings = { ...state.settings, updateStatus: live.updateStatus || state.settings.updateStatus };
  if (state.activeServerId && !state.servers.some((server) => server.id === state.activeServerId)) {
    state.activeServerId = state.servers[0]?.id || null;
  }
  if (!state.activeServerId && state.servers.length) state.activeServerId = state.servers[0].id;
  if (installFinished) {
    await refresh();
    return;
  }
  if (changed) {
    renderStats();
    updateLiveServerDom();
    // Never re-render the file manager from the status poller: a full
    // renderFiles() rebuilds the list and resets the user's scroll position.
    // The files view is refreshed only on explicit user actions.
    if (state.activeView === 'files') {
      const server = activeServer();
      const liveNotice = document.querySelector('#fileLiveNotice');
      if (liveNotice && server) liveNotice.hidden = server.status !== 'online';
    }
  }
  updateSettingsLiveStatus();
}

function setView(view) {
  if (!canView(view)) {
    showToast('That section is not included in this account access role.');
    return;
  }
  saveActiveViewScroll();
  const shellScroll = currentShellScroll();
  state.shellScroll = shellScroll;
  state.activeView = view;
  if (view !== 'files' && fileSearchController) {
    fileRenderToken += 1;
    fileSearchController.abort();
    fileSearchController = null;
    clearFileSkeleton();
  }
  if (view !== 'tebex') {
    tebexRenderRequestId += 1;
    closeTebexStream();
  }
  localStorage.setItem('nexusActiveView', view);
  if (view === 'console') {
    consoleStickToBottom = true;
    const server = activeServer();
    if (server) state.consolePollAt[server.id] = 0;
  }
  renderView();
  renderActiveView({ shellScroll }).catch((error) => showToast(error.message));
  window.requestAnimationFrame(() => {
    restoreActiveViewScroll();
    restoreShellScrollSoon(shellScroll);
  });
}

function workspaceScroller() {
  return document.querySelector('.workspace') || document.scrollingElement || document.documentElement;
}

function saveActiveViewScroll() {
  const scroller = workspaceScroller();
  state.viewScroll[state.activeView] = {
    windowTop: window.scrollY || document.documentElement.scrollTop || 0,
    workspaceTop: scroller?.scrollTop || 0,
  };
}

function restoreActiveViewScroll() {
  const saved = state.viewScroll[state.activeView] || { windowTop: 0, workspaceTop: 0 };
  window.scrollTo({ top: saved.windowTop || 0, left: 0, behavior: 'auto' });
  const scroller = workspaceScroller();
  if (scroller) scroller.scrollTo?.({ top: saved.workspaceTop || 0, left: 0, behavior: 'auto' });
}

function shellScrollTargets() {
  return {
    sidebar: document.querySelector('.sidebar'),
    nav: document.querySelector('.sidebar > .nav-list'),
  };
}

function currentShellScroll() {
  const { sidebar, nav } = shellScrollTargets();
  return {
    sidebarTop: sidebar?.scrollTop || 0,
    navTop: nav?.scrollTop || 0,
  };
}

function restoreShellScroll(position = state.shellScroll) {
  const { sidebar, nav } = shellScrollTargets();
  if (sidebar) sidebar.scrollTop = position?.sidebarTop || 0;
  if (nav) nav.scrollTop = position?.navTop || 0;
}

function restoreShellScrollSoon(position = state.shellScroll) {
  restoreShellScroll(position);
  window.requestAnimationFrame(() => restoreShellScroll(position));
}

function accessName(level) {
  if (level >= 100) return 'Owner';
  if (level >= 80) return 'Files';
  if (level >= 60) return 'Servers';
  if (level >= 40) return 'Console';
  if (level >= 20) return 'Logs';
  if (level >= 5) return 'Power';
  return 'View';
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

/**
 * Parse JSON without ever throwing. Used for SSE payloads and any untrusted
 * string so a single malformed frame cannot break a live stream or renderer.
 */
function safeJsonParse(value, fallback = {}) {
  try {
    const parsed = JSON.parse(value || '');
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function copyText(value) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {}
  }
  const input = document.createElement('textarea');
  input.value = value;
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  document.execCommand('copy');
  input.remove();
}

function formatBytes(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 ? size.toFixed(0) : size.toFixed(1)} ${units[unit]}`;
}

function parsePanelTimestamp(timestamp) {
  if (typeof timestamp === 'number') return new Date(timestamp);
  let value = String(timestamp || '').trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)) {
    value = `${value.replace(' ', 'T')}Z`;
  }
  return new Date(value);
}

function formatPanelDate(timestamp, options = {}) {
  const date = parsePanelTimestamp(timestamp);
  if (Number.isNaN(date.getTime())) return 'Invalid Date';
  const timeZone = state.settings?.timeZone || 'UTC';
  const showSeconds = options.seconds !== false;
  const cacheKey = `${timeZone}:${showSeconds ? 'seconds' : 'minutes'}`;
  if (!dateFormatterCache.has(cacheKey)) {
    dateFormatterCache.set(cacheKey, new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: showSeconds ? '2-digit' : undefined,
      hour12: true,
    }));
  }
  return dateFormatterCache.get(cacheKey).format(date);
}

function formatConsoleLine(line) {
  return String(line).replace(/^\[([0-9]{4}-\d{2}-\d{2}T[^\]]+Z)\]\s*/, (_match, timestamp) => (
    `[${formatPanelDate(timestamp)}] `
  ));
}

function startRefreshLoop() {
  window.clearInterval(state.refreshTimer);
  window.clearInterval(state.consoleFastTimer);
  state.consoleFastTimer = window.setInterval(() => {
    if (!state.user || !uiPreferences.liveRefresh || state.activeView !== 'console' || document.hidden) return;
    if (state.consoleStream && state.consoleStreamReady) return;
    renderConsole({ force: true }).catch(() => {});
  }, 750);
  state.refreshTimer = window.setInterval(() => {
    // A hidden tab should never keep hammering the panel API: browsers throttle
    // timers in background tabs, and the queued responses only cause jank on
    // return. Work resumes on the visibilitychange handler below.
    if (!state.user || !uiPreferences.liveRefresh || document.hidden) return;
    const liveBusy = state.servers.some((server) => server.installStatus === 'installing') || state.settings?.updateStatus?.running;
    const now = Date.now();
    const dueStatus = now - state.statusRefreshAt > (liveBusy ? 500 : 1500);
    if (dueStatus && !state.statusRefreshInFlight) {
      state.statusRefreshAt = Date.now();
      state.statusRefreshInFlight = true;
      refreshServerStatusOnly().catch(() => {}).finally(() => {
        state.statusRefreshInFlight = false;
      });
    }
    if (state.activeView === 'files' && now - state.uploadRefreshAt >= 1000 && !state.uploadRefreshInFlight) {
      const fileInteraction = document.activeElement?.closest?.('#view-files');
      const fileScrollActive = now - state.lastUserScrollAt < 1500;
      if (!fileInteraction && !fileScrollActive) {
      state.uploadRefreshAt = now;
      state.uploadRefreshInFlight = true;
      renderUploadSessions().catch(() => {}).finally(() => {
        state.uploadRefreshInFlight = false;
      });
      }
    }
    const userEditingOrInteracting = document.activeElement?.matches?.('input, textarea, select, button, summary, [contenteditable="true"]');
    const activelyScrolling = now - state.lastUserScrollAt < 1800;
    const fileSearchActive = state.activeView === 'files' && Boolean(fileSearchQuery.trim());
    const fileListHovered = filePointerInside;
    const fileListFocused = document.activeElement?.closest?.('.file-list, .file-row, .file-editor, .file-preview');
    const isFilesView = state.activeView === 'files';
    if (state.activeView === 'tebex') return;
    const sectionInterval = 5000;
    const suppressSectionRefresh = ['files', 'properties', 'whitelist', 'plugins', 'databases', 'allocations', 'admins', 'settings'].includes(state.activeView);
    // NEVER auto-refresh files view - it causes scroll reset and is not needed
    // Files are refreshed ONLY on user action (navigation, search, upload, delete, etc.)
    if (!isFilesView && now - state.sectionRefreshAt >= sectionInterval && !state.sectionRefreshInFlight && !userEditingOrInteracting && !activelyScrolling && !fileSearchActive && !fileListHovered && !fileListFocused && !suppressSectionRefresh) {
      state.sectionRefreshAt = now;
      state.sectionRefreshInFlight = true;
      const view = state.activeView;
      const serverId = activeServer()?.id;
      Promise.resolve().then(async () => {
        if (view === 'files') await renderFiles();
        else if (view === 'plugins') await refreshPluginRows();
        else if (view === 'backups') renderBackups();
        else if (view === 'properties') await renderProperties();
        else if (view === 'whitelist') await renderWhitelist();
        else if (view === 'databases') await renderDatabases();
        else if (view === 'allocations') await renderAllocations();
        else if (view === 'admins') renderAdmins();
        if (view !== state.activeView || serverId !== activeServer()?.id) return;
      }).catch(() => {}).finally(() => { state.sectionRefreshInFlight = false; });
    }
  }, 500);
}

document.addEventListener('scroll', (event) => {
  const target = event.target;
  if (event.isTrusted && (target === document || target === document.documentElement || target === document.body
    || target?.matches?.('.workspace, .file-list, .nav-list, .sidebar, .console-box, .tebex-console'))) {
    state.lastUserScrollAt = Date.now();
  }
}, { passive: true, capture: true });

// Returning to the tab should not wait for the next poll tick.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !state.user) return;
  state.statusRefreshAt = 0;
  state.sectionRefreshAt = 0;
  state.uploadRefreshAt = 0;
  if (state.activeView === 'console') renderConsole({ force: true }).catch(() => {});
});

elements.loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitButton = elements.loginForm.querySelector('button[type="submit"]');
  if (elements.loginError) {
    elements.loginError.textContent = '';
    elements.loginError.hidden = true;
  }
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = 'Logging in...';
  }
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify(formData(elements.loginForm)) });
    showToast('Logged in.');
    await refresh({ keepView: false });
    startRefreshLoop();
  } catch (error) {
    if (elements.loginError) {
      elements.loginError.textContent = error.message || 'Login failed. Please try again.';
      elements.loginError.hidden = false;
    }
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = 'Login';
    }
  }
});

elements.loginForm.addEventListener('input', () => {
  if (!elements.loginError || elements.loginError.hidden) return;
  elements.loginError.textContent = '';
  elements.loginError.hidden = true;
});

elements.serverForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = formData(elements.serverForm);
  payload.port = Number(payload.port);
  payload.maxMemoryMb = Number(payload.maxMemoryMb);
  payload.cpuCores = Number(payload.cpuCores || 1);
  const requestedSoftware = {
    softwareKey: payload.softwareKey,
    softwareVersion: payload.softwareVersion || 'latest',
  };
  try {
    const result = await api('/api/servers', { method: 'POST', body: JSON.stringify(payload) });
    state.activeServerId = result.server.id;
    state.pendingSoftwareSelection = requestedSoftware;
    elements.serverForm.reset();
    elements.serverForm.autoRestart.checked = true;
    elements.serverForm.crashBackup.checked = true;
    elements.serverForm.port.value = '19132';
    elements.serverForm.maxMemoryMb.value = '1024';
    elements.serverForm.cpuCores.value = '1';
    showToast(`Server created. ${requestedSoftware.softwareVersion} is selected in Software; click Install or change it.`);
    await refresh();
    setView('software');
  } catch (error) {
    showToast(error.message);
  }
});

elements.serverForm.type.addEventListener('change', () => {
  elements.serverForm.port.value = elements.serverForm.type.value === 'java' ? '25565' : '19132';
  renderSoftwareChoices();
});

elements.softwareSelect.addEventListener('change', () => {
  hydrateCreateVersionSelect();
});

if (elements.templateGameSelect) {
  elements.templateGameSelect.addEventListener('change', () => {
    state.templateGameFilter = elements.templateGameSelect.value;
    renderTemplates();
  });
}

elements.activeServerSelect.addEventListener('change', () => {
  state.activeServerId = Number(elements.activeServerSelect.value);
  tebexRenderRequestId += 1;
  closeTebexStream();
  filePath = '';
  fileSearchQuery = '';
  openFileSignature = '';
  const search = document.querySelector('#fileSearch');
  if (search) search.value = '';
  consoleRenderToken += 1;
  consoleStickToBottom = true;
  closeConsoleStream();
  if (elements.serverConfigForm) elements.serverConfigForm.dataset.dirty = '0';
  showConsoleSwitchImmediately();
  renderServerSwitcher();
  renderActiveView().catch((error) => showToast(error.message));
});

if (elements.pluginForm) {
  elements.pluginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
  });
}

if (elements.pluginServerSelect) {
  elements.pluginServerSelect.addEventListener('change', () => {
    state.activeServerId = Number(elements.pluginServerSelect.value) || null;
    state.pluginSearchSignature = '';
    renderServerSwitcher();
    renderPlugins();
  });
}

elements.fileUploadInput.addEventListener('change', async () => {
  try {
    await uploadFiles(elements.fileUploadInput.files);
  } catch (error) {
    showToast(error.message);
  } finally {
    elements.fileUploadInput.value = '';
  }
});

// Sorting is a view-only preference: re-rendering cached rows keeps the API
// round trip out of the loop and preserves the current selection.
const fileSortSelect = document.querySelector('#fileSort');
if (fileSortSelect) {
  fileSortSelect.value = fileSortMode;
  fileSortSelect.addEventListener('change', () => {
    fileSortMode = fileSortModes.includes(fileSortSelect.value) ? fileSortSelect.value : 'name-asc';
    localStorage.setItem('nexusFileSort', fileSortMode);
    if (fileEntriesCache.length) renderFileEntries(fileEntriesCache);
    else renderFiles().catch(() => {});
  });
}

if (elements.fileList) {
  elements.fileList.addEventListener('change', (event) => {
    if (event.target?.classList?.contains('file-pick')) updateFileStatusBar();
  });
  elements.fileList.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Delete') {
      if (!selectedFilePaths().length) return;
      event.preventDefault();
      document.querySelector('#fileContextMenu [data-action="file-delete-selected"]')?.click();
      return;
    }
    if (event.key === 'Backspace') {
      // Backspace walks up a folder, matching explorer-style file managers.
      if (!filePath) return;
      event.preventDefault();
      document.querySelector('[data-action="file-up"]')?.click();
      return;
    }
    if (event.key === 'Escape') {
      closeFileContextMenu();
      document.querySelectorAll('.file-pick').forEach((input) => { input.checked = false; });
      updateFileStatusBar();
    }
  });
}

if (elements.nexuImportInput) {
  elements.nexuImportInput.addEventListener('change', async () => {
    const file = elements.nexuImportInput.files?.[0];
    elements.nexuImportInput.value = '';
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      const result = await api('/api/templates/import', { method: 'POST', body: JSON.stringify(payload) });
      showToast(`Imported template: ${result.template.name}`);
      await refresh();
      setView('templates');
    } catch (error) {
      showToast(`Template import failed: ${error.message}`);
    }
  });
}

// Hovering a 1000-row file list with ":hover" in querySelector forced a full
// style recalculation every 500ms tick; event tracking costs nothing.
const filesSection = document.querySelector('#view-files');
if (filesSection) {
  filesSection.addEventListener('pointerenter', () => { filePointerInside = true; });
  filesSection.addEventListener('pointerleave', () => { filePointerInside = false; });
}

elements.fileList.addEventListener('dragover', (event) => {
  event.preventDefault();
  elements.fileList.classList.add('is-dropping');
});

elements.fileList.addEventListener('contextmenu', (event) => {
  const row = event.target.closest('.file-row');
  if (!row) return;
  event.preventDefault();
  showFileContextMenu(row, event.clientX, event.clientY);
});

elements.fileList.addEventListener('click', (event) => {
  const row = event.target.closest('.file-row');
  if (!row || event.target.closest('button, input, label, a, .file-open')) return;
  showFileContextMenu(row, event.clientX, event.clientY);
});

elements.fileList.addEventListener('click', (event) => {
  const trigger = event.target.closest('.file-context-trigger');
  if (!trigger) return;
  event.preventDefault();
  event.stopPropagation();
  showFileContextMenu(trigger, event.clientX, event.clientY);
});

document.querySelector('#fileSearch')?.addEventListener('input', (event) => {
  fileSearchQuery = event.target.value;
  window.clearTimeout(fileSearchTimer);
  fileSearchTimer = window.setTimeout(() => { void renderFiles(); }, 350);
});

document.querySelector('#fileSearchMode')?.addEventListener('change', (event) => {
  fileSearchMode = event.target.value === 'content' ? 'content' : 'name';
  window.clearTimeout(fileSearchTimer);
  fileSearchTimer = window.setTimeout(() => { void renderFiles(); }, 0);
});

document.querySelector('#fileSearchScope')?.addEventListener('change', (event) => {
  fileSearchScope = event.target.value === 'folder' ? 'folder' : 'server';
  window.clearTimeout(fileSearchTimer);
  fileSearchTimer = window.setTimeout(() => { void renderFiles(); }, 0);
});

document.querySelector('#fileEditorFind')?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    findEditorText(event.shiftKey ? -1 : 1);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    elements.fileEditor?.elements.content?.focus();
  }
});

document.addEventListener('pointerdown', (event) => {
  if (!event.target.closest('#fileContextMenu, .file-context-trigger')) {
    closeFileContextMenu();
    fileContextPath = '';
    fileContextType = '';
  }
});

elements.fileList.addEventListener('dragleave', () => {
  elements.fileList.classList.remove('is-dropping');
});

elements.fileList.addEventListener('drop', async (event) => {
  event.preventDefault();
  elements.fileList.classList.remove('is-dropping');
  try {
    await uploadFiles(event.dataTransfer.files);
  } catch (error) {
    showToast(error.message);
  }
});

elements.modrinthForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const server = activeServer();
  if (!server) return showToast('Create a server first.');
  try {
    await loadPluginMarketplace();
  } catch (error) {
    showToast(error.message);
  }
});

elements.commandForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const server = activeServer();
  if (!server) return showToast('Create a server first.');
  const payload = formData(elements.commandForm);
  try {
    await api(`/api/servers/${server.id}/command`, { method: 'POST', body: JSON.stringify(payload) });
    elements.commandForm.reset();
    state.consolePollAt[server.id] = 0;
    await renderConsole({ force: true });
  } catch (error) {
    showToast(error.message);
  }
});

document.querySelector('#consoleFilter')?.addEventListener('input', () => {
  elements.consoleBox.dataset.rendered = '';
  renderConsoleLines(state.consoleLineCache[state.activeServerId] || [], activeServer());
});
document.querySelector('#consolePause')?.addEventListener('click', event => {
  consolePause = !consolePause;
  event.currentTarget.setAttribute('aria-pressed', String(consolePause));
  event.currentTarget.textContent = consolePause ? 'Resume scroll' : 'Pause scroll';
  if (!consolePause) { consoleStickToBottom = true; elements.consoleBox.scrollTop = elements.consoleBox.scrollHeight; drawConsoleWindow(); }
});
document.querySelector('#consoleCopy')?.addEventListener('click', async () => {
  try {
    const query = consoleQuery();
    const lines = (state.consoleLineCache[state.activeServerId] || []).filter(line => !query || String(line).toLowerCase().includes(query));
    await navigator.clipboard.writeText(lines.join('\n'));
    showToast('Copied recent console logs.');
  } catch { showToast('Clipboard unavailable. Select and copy the logs manually.'); }
});
elements.consoleBox.addEventListener('scroll', () => {
  consoleStickToBottom = elements.consoleBox.scrollTop + elements.consoleBox.clientHeight >= elements.consoleBox.scrollHeight - 24;
  drawConsoleWindow();
});

if (elements.themeSelect) {
  elements.themeSelect.addEventListener('change', () => {
    applyTheme(elements.themeSelect.value);
    localStorage.setItem('nexusTheme', elements.themeSelect.value);
  });
}

if (elements.layoutSelect) {
  elements.layoutSelect.addEventListener('change', () => {
    applyNavigationLayout(elements.layoutSelect.value);
    localStorage.setItem('nexusLayout', elements.layoutSelect.value === 'top' ? 'top' : 'sidebar');
  });
}

if (elements.serverConfigForm) {
  elements.serverConfigForm.addEventListener('input', () => {
    elements.serverConfigForm.dataset.dirty = '1';
  });

  elements.serverConfigForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const server = activeServer();
    if (!server) return;
    const payload = {
      ...server,
      ...formData(elements.serverConfigForm),
      port: Number(elements.serverConfigForm.port.value),
      cpuCores: Number(elements.serverConfigForm.cpuCores.value),
      startupDelaySec: Number(elements.serverConfigForm.startupDelaySec.value),
      type: server.type,
      softwareKey: server.softwareKey,
      softwareVersion: server.softwareVersion,
    };
    if (state.user?.role === 'owner') {
      payload.maxMemoryMb = Number(elements.serverConfigForm.maxMemoryMb.value);
      payload.cpuCores = Number(elements.serverConfigForm.cpuCores.value);
    }
    try {
      await api(`/api/servers/${server.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      showToast('Server settings saved. Restart to apply RAM, CPU, or Java startup flag changes.');
      elements.serverConfigForm.dataset.dirty = '0';
      await refresh();
      fillServerConfigForm(activeServer(), true);
      await renderConsole({ force: true });
    } catch (error) {
      showToast(error.message);
    }
  });
}

elements.fileEditor.content.addEventListener('input', () => {
  elements.fileEditor.dataset.dirty = '1';
  const status = document.querySelector('#fileEditorStatus');
  if (status) {
    status.textContent = 'Unsaved changes';
    status.classList.add('is-unsaved');
  }
});

window.addEventListener('beforeunload', (event) => {
  if (elements.fileEditor && !elements.fileEditor.hidden && elements.fileEditor.dataset.dirty === '1') {
    event.preventDefault();
    event.returnValue = '';
  }
});

elements.fileEditor.addEventListener('submit', async (event) => {
  event.preventDefault();
  const server = activeServer();
  if (!server) return;
  const payload = formData(elements.fileEditor);
  try {
    await api(`/api/servers/${server.id}/files`, { method: 'PUT', body: JSON.stringify(payload) });
    const saved = elements.fileEditor.content.value === payload.content;
    if (saved) elements.fileEditor.dataset.dirty = '0';
    const status = document.querySelector('#fileEditorStatus');
    if (status) {
      status.textContent = saved ? 'Saved' : 'New edits are still unsaved';
      status.classList.toggle('is-unsaved', !saved);
    }
    showToast(server.status === 'online' ? 'File saved. Reload the affected plugin or restart the server if needed.' : 'File saved.');
  } catch (error) {
    showToast(error.message);
  }
});

elements.propertyForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const server = activeServer();
  if (!server) return;
  const values = formData(elements.propertyForm);
  for (const checkbox of elements.propertyForm.querySelectorAll('input[type="checkbox"]')) {
    values[checkbox.name] = checkbox.checked ? 'true' : 'false';
  }
  try {
    await api(`/api/servers/${server.id}/properties`, { method: 'PUT', body: JSON.stringify({ values }) });
    showToast('Properties saved. Restart may be required.');
    await renderProperties();
  } catch (error) {
    showToast(error.message);
  }
});

elements.whitelistForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const server = activeServer();
  if (!server) return;
  try {
    await api(`/api/servers/${server.id}/whitelist`, { method: 'POST', body: JSON.stringify(formData(elements.whitelistForm)) });
    elements.whitelistForm.reset();
    showToast('Player whitelisted.');
    await renderWhitelist();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id === 'javaStartupFlagsForm') {
    event.preventDefault();
    const server = activeServer();
    if (!server || String(server.id) !== event.target.dataset.serverId) return;
    try {
      await api(`/api/servers/${server.id}`, { method: 'PATCH', body: JSON.stringify({ startupFlags: event.target.elements.startupFlags.value }) });
      showToast('Java startup options saved. Restart the server to apply them.');
      await refresh();
    } catch (error) {
      showToast(error.message);
    }
    return;
  }
  if (event.target.id !== 'settingsForm') return;
  event.preventDefault();
  try {
    await api('/api/settings', { method: 'PUT', body: JSON.stringify(formData(event.target)) });
    showToast('Settings saved.');
    await refresh();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('input', (event) => {
  const control = event.target.closest('[data-alpha-key]');
  if (!control) return;
  const key = control.dataset.alphaKey;
  const value = control.type === 'checkbox'
    ? control.checked
    : control.type === 'range'
      ? Number(control.value)
      : control.value;
  alphaDraft = { ...alphaDraft, [key]: value };
  applyUiPreferences(alphaDraft);
});

document.addEventListener('submit', (event) => {
  if (event.target.id !== 'alphaUiForm') return;
  event.preventDefault();
  commitUiPreferences(alphaDraft);
  showToast('Alpha layout saved.');
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'backupSettingsForm') return;
  event.preventDefault();
  const server = activeServer();
  if (!server) return;
  const payload = formData(event.target);
  payload.backupIntervalValue = Number(payload.backupIntervalValue);
  payload.backupRetention = Number(payload.backupRetention);
  try {
    await api(`/api/servers/${server.id}/backups/settings`, { method: 'PUT', body: JSON.stringify(payload) });
    showToast('Backup settings saved.');
    await refresh();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'allocationForm') return;
  event.preventDefault();
  const server = activeServer();
  const payload = formData(event.target);
  payload.port = Number(payload.port);
  if (server) payload.serverId = server.id;
  try {
    await api('/api/network/allocations', { method: 'POST', body: JSON.stringify(payload) });
    showToast('Allocation created.');
    await renderAllocations();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'databaseForm') return;
  event.preventDefault();
  const server = activeServer();
  const payload = formData(event.target);
  payload.port = Number(payload.port);
  if (server) payload.serverId = server.id;
  try {
    await api('/api/databases', { method: 'POST', body: JSON.stringify(payload) });
    showToast('Database connection created.');
    await renderDatabases();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'databaseProvisionForm') return;
  event.preventDefault();
  const server = activeServer();
  if (!server) return showToast('Select a server first.');
  const payload = formData(event.target);
  payload.serverId = server.id;
  const button = event.target.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    const result = await api('/api/databases/provision', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 15000 });
    showToast('Database and user created.');
    await renderDatabases();
    showDatabaseDetails(result.connection);
  } catch (error) {
    showToast(error.message);
    if (button) button.disabled = false;
  }
});

document.addEventListener('submit', async (event) => {
  if (!['tebexSetupForm', 'tebexWebhookSecretForm'].includes(event.target.id)) return;
  event.preventDefault();
  const server = activeServer();
  if (!server) return showToast('Create a server first.');
  const payload = formData(event.target);
  const button = event.target.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    if (event.target.id === 'tebexWebhookSecretForm') {
      await api(`/api/servers/${server.id}/tebex/webhook-secret`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Tebex webhook signing secret saved.');
      await renderTebex();
      return;
    }
    const result = await api(`/api/servers/${server.id}/tebex/auto-config`, {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 30000,
    });
    showToast(`Tebex configured: ${result.autoConfig.packages} package(s) synced.`);
    await renderTebex();
  } catch (error) {
    showToast(error.message);
    if (button) button.disabled = false;
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'backupCodeForm') return;
  event.preventDefault();
  const server = activeServer();
  if (!server) return;
  const payload = formData(event.target);
  try {
    await api(`/api/servers/${server.id}/backups/share-request`, { method: 'POST', body: JSON.stringify(payload) });
    showToast('Backup access request sent.');
    event.target.reset();
    renderBackups();
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target.id !== 'publicBackupImportForm') return;
  event.preventDefault();
  const server = activeServer();
  if (!server) return;
  const submitButton = event.target.querySelector('[type="submit"]');
  submitButton.disabled = true;
  showToast('Importing remote backup...');
  try {
    await api(`/api/servers/${server.id}/backups/import-url`, {
      method: 'POST',
      body: JSON.stringify(formData(event.target)),
    });
    event.target.reset();
    showToast('Remote backup imported.');
    renderBackups();
  } catch (error) {
    showToast(error.message);
  } finally {
    submitButton.disabled = false;
  }
});

document.addEventListener('dragstart', (event) => {
  if (layoutEditor.active && event.target.closest('[data-ui-button-key], [data-ui-component-key]')) event.preventDefault();
});

document.addEventListener('pointerdown', (event) => {
  if (!layoutEditor.active || event.button !== 0) return;
  const type = layoutEditor.mode === 'boxes' ? 'component' : 'button';
  const item = type === 'component'
    ? event.target.closest('[data-ui-component-key]')
    : event.target.closest('[data-ui-button-key]');
  if (!item || item.closest('#layoutEditorBar')) return;
  const zone = type === 'component'
    ? item.parentElement?.closest('[data-ui-component-zone]')
    : item.closest('[data-ui-region]');
  if (!zone) return;
  const key = layoutItemKey(type, item, zone);
  const selected = selectLayoutItem(type, key, { additive: event.shiftKey || event.ctrlKey || event.metaKey });
  if (!selected) return;
  layoutEditor.dragging = {
    item,
    zone,
    type,
    startX: event.clientX,
    startY: event.clientY,
    moved: false,
    beforeDraft: structuredClone(alphaDraft),
  };
  layoutEditor.pointerId = event.pointerId;
  layoutEditor.selectedType = type;
  layoutEditor.selectedKey = key;
  layoutEditor.dragging.basePosition = selectedPosition();
  updatePrecisionControls(layoutEditor.dragging.basePosition);
  item.setPointerCapture?.(event.pointerId);
}, true);

document.addEventListener('pointermove', (event) => {
  const drag = layoutEditor.dragging;
  if (!layoutEditor.active || !drag || event.pointerId !== layoutEditor.pointerId) return;
  if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
  drag.moved = true;
  drag.item.classList.add('is-layout-dragging');
  if (layoutEditor.precision) {
    const snap = Math.max(1, Number(layoutEditor.snap) || 1);
    const next = {
      x: drag.basePosition.x + Math.round((event.clientX - drag.startX) / snap) * snap,
      y: drag.basePosition.y + Math.round((event.clientY - drag.startY) / snap) * snap,
      z: drag.basePosition.z,
    };
    updateSelectedPosition(next);
    event.preventDefault();
    return;
  }
  const selector = drag.type === 'component' ? '[data-ui-component-key]' : '[data-ui-button-key]';
  let target = document.elementFromPoint(event.clientX, event.clientY);
  while (target && target !== document.body) {
    if (target.matches?.(selector)) {
      const targetZone = drag.type === 'component'
        ? target.parentElement?.closest('[data-ui-component-zone]')
        : target.closest('[data-ui-region]');
      if (targetZone === drag.zone) break;
    }
    target = target.parentElement;
  }
  if (!target || target === document.body || target === drag.item) return;
  const rect = target.getBoundingClientRect();
  const before = event.clientY < rect.top + rect.height / 2
    || (Math.abs(event.clientY - (rect.top + rect.height / 2)) < rect.height / 3 && event.clientX < rect.left + rect.width / 2);
  drag.zone.insertBefore(drag.item, before ? target : target.nextSibling);
  event.preventDefault();
}, { passive: false, capture: true });

document.addEventListener('pointerup', (event) => {
  const drag = layoutEditor.dragging;
  if (!drag || event.pointerId !== layoutEditor.pointerId) return;
  drag.item.classList.remove('is-layout-dragging');
  if (drag.moved) {
    if (layoutEditor.precision) {
      const position = selectedPosition();
      showToast(`${drag.type === 'component' ? 'Box' : 'Button'} positioned at X ${position.x}, Y ${position.y}.`);
    } else {
      if (drag.type === 'component') captureComponentLayout();
      else captureButtonLayout();
      showToast(`${drag.type === 'component' ? 'Box' : 'Button'} order updated in the layout draft.`);
    }
    rememberLayoutMutation(drag.beforeDraft);
  }
  restoreLayoutSelection();
  updatePrecisionControls();
  layoutEditor.dragging = null;
  layoutEditor.pointerId = null;
}, true);

document.addEventListener('pointercancel', (event) => {
  const drag = layoutEditor.dragging;
  if (!drag || event.pointerId !== layoutEditor.pointerId) return;
  drag.item.classList.remove('is-layout-dragging');
  restoreLayoutDraft(drag.beforeDraft);
  layoutEditor.dragging = null;
  layoutEditor.pointerId = null;
}, true);

document.addEventListener('click', (event) => {
  if (!layoutEditor.active || event.target.closest('#layoutEditorBar')) return;
  const target = layoutEditor.mode === 'boxes'
    ? event.target.closest('[data-ui-component-key]')
    : event.target.closest('[data-ui-button-key]');
  if (!target) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}, true);

document.addEventListener('click', async (event) => {
  const command = event.target.closest('[data-layout-command]')?.dataset.layoutCommand;
  if (!command) return;
  if (command === 'mode-boxes' || command === 'mode-buttons') {
    layoutEditor.mode = command === 'mode-boxes' ? 'boxes' : 'buttons';
    layoutEditor.selectedKey = '';
    layoutEditor.selectedType = '';
    layoutEditor.selection = [];
    document.body.dataset.uiEditMode = layoutEditor.mode;
    document.querySelectorAll('.is-layout-selected').forEach((item) => item.classList.remove('is-layout-selected'));
    renderLayoutEditorBar();
    showToast(`${layoutEditor.mode === 'boxes' ? 'Box' : 'Button'} placement mode active.`);
    return;
  }
  if (command === 'move-free' || command === 'move-flow') {
    layoutEditor.precision = command === 'move-free';
    document.body.dataset.uiMoveMode = layoutEditor.precision ? 'free' : 'flow';
    renderLayoutEditorBar();
    showToast(layoutEditor.precision ? 'Free move active. Drag or use X/Y and arrow keys.' : 'Flow move active. Drag to reorder items.');
    return;
  }
  if (command === 'reset-position') {
    const before = structuredClone(alphaDraft);
    const position = updateSelectedPosition({ x: 0, y: 0, z: 0 }, { constrain: false });
    if (!position) return showToast('Select a box or button first.');
    rememberLayoutMutation(before);
    showToast('Position reset.');
    return;
  }
  if (command === 'front') {
    const before = structuredClone(alphaDraft);
    const current = selectedPosition();
    const position = updateSelectedPosition({ ...current, z: Math.min(50, current.z + 1) });
    if (!position) return showToast('Select a box or button first.');
    rememberLayoutMutation(before);
    showToast(`Layer ${position.z}.`);
    return;
  }
  if (command === 'save') {
    captureButtonLayout();
    captureComponentLayout();
    commitUiPreferences(alphaDraft);
    setLayoutEditor(false);
    showToast('Custom UI saved. Its layout code does not expire.');
    return;
  }
  if (command === 'cancel') {
    alphaDraft = structuredClone(uiPreferences);
    setLayoutEditor(false);
    return;
  }
  if (command === 'copy') {
    captureButtonLayout();
    captureComponentLayout();
    const code = encodeLayoutCode(alphaDraft);
    await copyText(code);
    showToast('Permanent UI code copied.');
    return;
  }
  if (command === 'undo') {
    if (!undoLayoutMutation()) showToast('Nothing left to undo in this edit session.');
    else showToast('Undid one layout action.');
    return;
  }
  if (command === 'redo') {
    if (!redoLayoutMutation()) showToast('Nothing left to redo in this edit session.');
    else showToast('Redid one layout action.');
    return;
  }
  if (command === 'width') {
    const before = structuredClone(alphaDraft);
    const isComponent = layoutEditor.selectedType === 'component';
    const selected = isComponent
      ? [...document.querySelectorAll('[data-ui-component-key]')].find((component) => {
        const zone = component.parentElement?.closest('[data-ui-component-zone]');
        return zone && `${zone.dataset.uiComponentZone}/${component.dataset.uiComponentKey}` === layoutEditor.selectedKey;
      })
      : [...document.querySelectorAll('[data-ui-region] [data-ui-button-key]')].find((button) => (
        `${button.closest('[data-ui-region]').dataset.uiRegion}/${button.dataset.uiButtonKey}` === layoutEditor.selectedKey
      ));
    if (!selected) return showToast(`Select a ${layoutEditor.mode === 'boxes' ? 'box' : 'button'} first.`);
    const widths = isComponent ? alphaDraft.componentWidths : alphaDraft.buttonWidths;
    const current = widths?.[layoutEditor.selectedKey] || 'auto';
    const next = current === 'auto' ? 'half' : current === 'half' ? 'full' : 'auto';
    if (isComponent) {
      alphaDraft = {
        ...alphaDraft,
        componentWidths: { ...(alphaDraft.componentWidths || {}), [layoutEditor.selectedKey]: next },
      };
      applyComponentLayout(alphaDraft);
    } else {
      alphaDraft = {
        ...alphaDraft,
        buttonWidths: { ...(alphaDraft.buttonWidths || {}), [layoutEditor.selectedKey]: next },
      };
      applyButtonLayout(alphaDraft);
    }
    selected.classList.add('is-layout-selected');
    rememberLayoutMutation(before);
    showToast(`${isComponent ? 'Box' : 'Button'} width: ${next}.`);
  }
});

document.addEventListener('input', (event) => {
  const coordinate = event.target.closest('[data-layout-coordinate]')?.dataset.layoutCoordinate;
  if (!coordinate || !layoutEditor.active) return;
  const current = selectedPosition();
  const next = { ...current, [coordinate]: Number(event.target.value) || 0 };
  if (!updateSelectedPosition(next)) showToast('Select a box or button first.');
});

document.addEventListener('focusin', (event) => {
  if (!layoutEditor.active || !event.target.matches('[data-layout-coordinate]')) return;
  layoutEditor.controlSnapshot = structuredClone(alphaDraft);
});

document.addEventListener('change', (event) => {
  if (event.target.matches('[data-layout-coordinate]')) {
    rememberLayoutMutation(layoutEditor.controlSnapshot);
    layoutEditor.controlSnapshot = null;
  }
  if (event.target.matches('[data-layout-snap]')) {
    layoutEditor.snap = Math.max(1, Number(event.target.value) || 1);
    document.documentElement.style.setProperty('--ui-editor-grid', `${Math.max(8, layoutEditor.snap)}px`);
    showToast(`Mouse snap set to ${layoutEditor.snap}px.`);
  }
  if (event.target.matches('[data-layout-align]') && event.target.value) {
    const before = structuredClone(alphaDraft);
    const count = alignSelectedItems(event.target.value);
    if (!count) showToast('Select a box or button first.');
    else {
      rememberLayoutMutation(before);
      showToast(`${event.target.value.startsWith('distribute') ? 'Distributed' : 'Aligned'} ${count} item${count === 1 ? '' : 's'}.`);
    }
    event.target.value = '';
  }
});

document.addEventListener('keydown', (event) => {
  if (
    !layoutEditor.active
    || !layoutEditor.precision
    || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
    || event.target.matches('input, select, textarea')
  ) return;
  if (!selectedLayoutItem()) return;
  event.preventDefault();
  const before = structuredClone(alphaDraft);
  const step = event.shiftKey ? 10 : 1;
  const current = selectedPosition();
  const next = { ...current };
  if (event.key === 'ArrowLeft') next.x -= step;
  if (event.key === 'ArrowRight') next.x += step;
  if (event.key === 'ArrowUp') next.y -= step;
  if (event.key === 'ArrowDown') next.y += step;
  updateSelectedPosition(next);
  rememberLayoutMutation(before);
});

let layoutResizeFrame = 0;
window.addEventListener('resize', () => {
  window.cancelAnimationFrame(layoutResizeFrame);
  layoutResizeFrame = window.requestAnimationFrame(() => {
    const preferences = layoutEditor.active ? alphaDraft : uiPreferences;
    applyButtonLayout(preferences);
    applyComponentLayout(preferences);
    updatePrecisionControls();
  });
});

function applyAdminPermissionPreset(level = elements.adminForm.accessLevel?.value || 5) {
  const selected = new Set(ADMIN_PERMISSION_PRESETS[Number(level)] || []);
  elements.adminForm.querySelectorAll('[name="permissionKey"]').forEach((checkbox) => {
    checkbox.checked = selected.has(checkbox.value);
  });
  syncAdminAccessPreview();
}

if (elements.adminForm.accessLevel?.tagName === 'SELECT') {
  elements.adminForm.accessLevel.addEventListener('change', () => applyAdminPermissionPreset());
}

function accessLevelForPermissionKeys(keys) {
  const selected = new Set(keys || []);
  if (selected.size === 0) return 0;
  if ([CAPABILITIES.ADMINS_MANAGE, CAPABILITIES.SECURITY_VIEW, CAPABILITIES.SETTINGS_MANAGE].some((key) => selected.has(key))) return 100;
  if ([CAPABILITIES.FILES_MANAGE, CAPABILITIES.BACKUPS_MANAGE, CAPABILITIES.PLUGINS_MANAGE].some((key) => selected.has(key))) return 80;
  if ([CAPABILITIES.SERVER_MANAGE, CAPABILITIES.SOFTWARE_MANAGE, CAPABILITIES.PROPERTIES_MANAGE, CAPABILITIES.WHITELIST_MANAGE, CAPABILITIES.NETWORK_MANAGE].some((key) => selected.has(key))) return 60;
  if (selected.has(CAPABILITIES.CONSOLE_COMMAND)) return 40;
  if (selected.has(CAPABILITIES.CONSOLE_VIEW)) return 20;
  return 5;
}

function syncAdminAccessPreview() {
  if (!elements.adminForm) return 0;
  const keys = [...elements.adminForm.querySelectorAll('[name="permissionKey"]:checked')]
    .map((checkbox) => checkbox.value);
  const level = accessLevelForPermissionKeys(keys);
  if (elements.adminForm.accessLevel) elements.adminForm.accessLevel.value = String(level);
  if (elements.adminAccessPreview) elements.adminAccessPreview.textContent = `${accessName(level)} (${level})`;
  return level;
}

elements.adminForm.querySelectorAll('[name="permissionKey"]').forEach((checkbox) => {
  checkbox.addEventListener('change', syncAdminAccessPreview);
});

elements.adminForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = formData(elements.adminForm);
  payload.permissionKeys = [...elements.adminForm.querySelectorAll('[name="permissionKey"]:checked')]
    .map((checkbox) => checkbox.value);
  payload.accessLevel = syncAdminAccessPreview();
  try {
    await api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
    elements.adminForm.reset();
    applyAdminPermissionPreset(5);
    showToast('Admin created.');
    await refresh();
  } catch (error) {
    showToast(error.message);
  }
});

// Duration fields only apply to Temporary accounts; hide them for Permanent.
if (elements.adminForm?.adminDurationMode) {
  const durationField = elements.adminForm.querySelector('.admin-field-duration');
  const syncDurationVisibility = () => {
    if (durationField) durationField.hidden = elements.adminForm.adminDurationMode.value !== 'temporary';
  };
  elements.adminForm.adminDurationMode.addEventListener('change', syncDurationVisibility);
  syncDurationVisibility();
}

document.addEventListener('click', async (event) => {
  const actionTarget = event.target.closest('[data-action]');
  const viewTarget = event.target.closest('[data-view]');
  const action = actionTarget?.dataset.action;
  const view = viewTarget?.dataset.view;
  if (view) return setView(view);
  if (!action) return;
  if (actionTarget.closest('#fileContextMenu')) closeFileContextMenu();

  try {
    const serverCard = event.target.closest('[data-server-id]');
    if (serverCard) state.activeServerId = Number(serverCard.dataset.serverId);

    if (action === 'save-timezone') {
      const select = document.getElementById('userTimezoneSelect');
      const status = document.getElementById('timezoneStatus');
      if (!select || !select.value) {
        showToast('Please select a timezone');
        return;
      }
      try {
        await api('/api/user/timezone', {
          method: 'POST',
          body: JSON.stringify({ timezone: select.value })
        });
        showToast(`✅ Timezone set to ${select.value}`);
        if (status) {
          status.textContent = `✅ Set to ${select.value}`;
          status.style.color = '#4CAF50';
          setTimeout(() => { status.textContent = ''; }, 5000);
        }
        if (state.settings) state.settings.timeZone = select.value;
      } catch (error) {
        showToast(`❌ Error: ${error.message}`);
        if (status) {
          status.textContent = `❌ ${error.message}`;
          status.style.color = '#f44336';
          setTimeout(() => { status.textContent = ''; }, 5000);
        }
      }
      return;
    }

    if (action === 'logout') {
      closeConsoleStream();
      await api('/api/logout', { method: 'POST' });
      state.user = null;
      window.clearInterval(state.refreshTimer);
      await refresh();
      return;
    }
    if (action && action.startsWith('admin-perms-')) {
      const boxes = [...elements.adminForm.querySelectorAll('[name="permissionKey"]')];
      const setChecked = (keys) => {
        const selected = new Set(keys);
        boxes.forEach((box) => { box.checked = selected.has(box.value); });
      };
      if (action === 'admin-perms-all') boxes.forEach((box) => { box.checked = true; });
      if (action === 'admin-perms-clear') boxes.forEach((box) => { box.checked = false; });
      if (action === 'admin-perms-power') setChecked([CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART]);
      if (action === 'admin-perms-ops') setChecked([
        CAPABILITIES.SERVER_START, CAPABILITIES.SERVER_STOP, CAPABILITIES.SERVER_RESTART,
        CAPABILITIES.CONSOLE_VIEW, CAPABILITIES.CONSOLE_COMMAND,
        CAPABILITIES.PROPERTIES_MANAGE, CAPABILITIES.WHITELIST_MANAGE,
      ]);
      return;
    }
    if (action === 'alpha-nav-move') {
      const current = [...document.querySelectorAll('.nav-list [data-view]')].map((button) => button.dataset.view);
      const index = current.indexOf(actionTarget.dataset.navKey);
      const targetIndex = index + Number(actionTarget.dataset.direction || 0);
      if (index < 0 || targetIndex < 0 || targetIndex >= current.length) return;
      [current[index], current[targetIndex]] = [current[targetIndex], current[index]];
      alphaDraft = { ...alphaDraft, navOrder: current };
      applyUiPreferences(alphaDraft);
      renderSettings();
      return;
    }
    if (action === 'alpha-action-move') {
      const current = [...(alphaDraft.actionPriority || [])];
      const index = current.indexOf(actionTarget.dataset.commandKey);
      const targetIndex = index + Number(actionTarget.dataset.direction || 0);
      if (index < 0 || targetIndex < 0 || targetIndex >= current.length) return;
      [current[index], current[targetIndex]] = [current[targetIndex], current[index]];
      alphaDraft = { ...alphaDraft, actionPriority: current };
      applyUiPreferences(alphaDraft);
      renderSettings();
      return;
    }
    if (action === 'alpha-cancel') {
      alphaDraft = structuredClone(uiPreferences);
      applyUiPreferences();
      renderSettings();
      return;
    }
    if (action === 'alpha-open-editor') {
      alphaDraft = structuredClone(uiPreferences);
      setLayoutEditor(true);
      return;
    }
    if (action === 'alpha-undo' && uiHistory.length) {
      uiRedo.push(structuredClone(uiPreferences));
      uiPreferences = uiHistory.pop();
      alphaDraft = structuredClone(uiPreferences);
      localStorage.setItem(UI_PREFERENCES_KEY, JSON.stringify(uiPreferences));
      applyUiPreferences();
      renderSettings();
      return;
    }
    if (action === 'alpha-redo' && uiRedo.length) {
      uiHistory.push(structuredClone(uiPreferences));
      uiPreferences = uiRedo.pop();
      alphaDraft = structuredClone(uiPreferences);
      localStorage.setItem(UI_PREFERENCES_KEY, JSON.stringify(uiPreferences));
      applyUiPreferences();
      renderSettings();
      return;
    }
    if (action === 'alpha-reset') {
      const saved = localStorage.getItem(UI_PREFERENCES_KEY);
      localStorage.removeItem(UI_PREFERENCES_KEY);
      alphaDraft = loadUiPreferences();
      if (saved !== null) localStorage.setItem(UI_PREFERENCES_KEY, saved);
      applyUiPreferences(alphaDraft);
      renderSettings();
      return;
    }
    if (action === 'alpha-export') {
      const code = encodeLayoutCode(uiPreferences);
      await copyText(code);
      prompt('Alpha layout code copied:', code);
      return;
    }
    if (action === 'alpha-import') {
      const code = prompt('Paste an Alpha layout code:');
      if (!code) return;
      try {
        alphaDraft = { ...loadUiPreferences(), ...decodeLayoutCode(code) };
        applyUiPreferences(alphaDraft);
        renderSettings();
        showToast('Layout code loaded as a preview. Save to keep it.');
      } catch (error) {
        showToast(`Layout import failed: ${error.message}`);
      }
      return;
    }
    if (action === 'asf-doctor') {
      const statusNode = document.querySelector('#asfDoctorStatus');
      try {
        if (statusNode) statusNode.textContent = 'Testing native runtime, cgroup controllers, and compatible systemd policies...';
        const data = await api('/api/settings/asf/doctor', { method: 'POST', timeoutMs: 60000 });
        const asf = data.asf || {};
        const native = asf.native || {};
        const systemdSummary = asf.systemdActive
          ? (asf.systemdVersion ? `active v${asf.systemdVersion}` : 'active, runner restricted')
          : 'not active';
        const summary = `Tier ${asf.tier || 'unknown'} | native ${native.available ? `ready, ABI ${native.landlockAbi || '?'}` : native.reason || 'unavailable'} | cgroup v2 ${asf.cgroupV2 ? 'active' : 'fallback'} | systemd ${systemdSummary} | preflight ${asf.preflightPassed ? 'passed' : 'blocked (native runtime required)'}`;
        if (statusNode) statusNode.textContent = summary;
        showToast('ASF kernel doctor completed.');
      } catch (error) {
        if (statusNode) statusNode.textContent = error.message;
        showToast(error.message);
      }
      return;
    }
    // OpenRouter / advanced-AI actions were removed in 1.0.0.
    if (action === 'world-converter-status' || action === 'world-converter-install' || action === 'convert-world-java' || action === 'convert-world-bedrock') {
      const status = document.querySelector('#worldConverterStatus');
      try {
        if (status) status.textContent = action === 'world-converter-install' ? 'Installing Chunker converter...' : 'Checking converter...';
        if (action === 'world-converter-install') {
          const data = await api('/api/world-converter/install', { method: 'POST', timeoutMs: 0 });
          if (status) status.textContent = `Installed ${data.converter?.provider || 'converter'} at ${data.converter?.jarPath || 'data/tools/chunker-cli.jar'}`;
          showToast('World converter installed.');
          return;
        }
        if (action === 'world-converter-status') {
          const data = await api('/api/world-converter/status');
          if (status) status.textContent = `${data.converter?.provider || 'Converter'}: ${data.converter?.installed ? 'installed' : 'not installed'} ${data.converter?.jarPath || ''}`;
          return;
        }
        const server = activeServer();
        if (!server) return showToast('Select a source server first.');
        const targetType = action === 'convert-world-java' ? 'java' : 'bedrock';
        if (server.type === targetType) return showToast('Pick the opposite edition. This server is already that type.');
        if (!confirm(`Convert "${server.name}" into a NEW ${targetType} server? Source server files will not be deleted or overwritten. Player inventories/entities may not fully convert across editions.`)) return;
        const data = await api(`/api/servers/${server.id}/world-convert`, {
          method: 'POST',
          body: JSON.stringify({ targetType }),
          timeoutMs: 0,
        });
        if (status) status.textContent = `Created ${data.target?.name || 'converted server'} using ${data.format || 'Chunker'}.`;
        showToast(`Created converted server: ${data.target?.name || 'done'}`);
        await refresh();
      } catch (error) {
        if (status) status.textContent = error.message;
        showToast(error.message);
      }
      return;
    }
    if (action === 'refresh-fixed') {
      await renderFixed();
      showToast('Fixed history refreshed.');
      return;
    }
    if (action === 'security-revoke-session') {
      const sessionId = actionTarget.dataset.sessionId;
      if (!sessionId || !confirm('Revoke this browser session? That device will need to sign in again.')) return;
      try {
        const result = await api(`/api/security/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
        if (result.current) {
          await api('/api/me').catch(() => {});
          return;
        }
        showToast('Session revoked.');
        await renderSecurity();
      } catch (error) {
        showToast(error.message);
      }
      return;
    }
    if (action === 'probe-allocation') {
      const id = actionTarget.dataset.allocationId;
      try {
        const data = await api(`/api/network/allocations/${encodeURIComponent(id)}/probe`, { method: 'POST', timeoutMs: 10000 });
        const probe = data.probe || {};
        showToast(probe.note || (probe.listening ? 'Port is in use (a service is listening).' : `Port check: ${probe.detail || 'free'}`));
      } catch (error) { showToast(error.message); }
      return;
    }
    if (action === 'make-game-port') {
      const id = actionTarget.dataset.allocationId;
      actionTarget.disabled = true;
      try {
        const result = await api(`/api/network/allocations/${encodeURIComponent(id)}/make-game-port`, { method: 'POST' });
        showToast(`Game port changed to ${result.server.port}. Restart the server and check the VPS firewall.`);
        await refresh();
      } catch (error) {
        showToast(error.message);
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'retry-plugin-marketplace') {
      state.pluginSearchSignature = '';
      await loadPluginMarketplace();
      return;
    }
    if (action === 'delete-allocation') {
      const id = actionTarget.dataset.allocationId;
      if (!confirm('Delete this port allocation?')) return;
      try {
        await api(`/api/network/allocations/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Allocation deleted.');
        await renderAllocations();
      } catch (error) { showToast(error.message); }
      return;
    }
    if (action === 'test-connection') {
      const id = actionTarget.dataset.connectionId;
      actionTarget.disabled = true;
      try {
        const data = await api(`/api/databases/${encodeURIComponent(id)}/test`, { method: 'POST', timeoutMs: 10000 });
        const test = data.test || {};
        showToast(test.ok ? `Connected in ${test.latencyMs} ms.` : `Connection failed: ${test.detail}`);
      } catch (error) { showToast(error.message); }
      actionTarget.disabled = false;
      return;
    }
    if (action === 'database-details') {
      try {
        const data = await api(`/api/databases/${encodeURIComponent(actionTarget.dataset.connectionId)}/details`);
        showDatabaseDetails(data.connection);
      } catch (error) { showToast(error.message); }
      return;
    }
    if (action === 'rotate-database-password') {
      const id = actionTarget.dataset.connectionId;
      if (!confirm('Rotate this database password? Any game-server configuration using the current password must be updated.')) return;
      actionTarget.disabled = true;
      try {
        const data = await api(`/api/databases/${encodeURIComponent(id)}/rotate-password`, { method: 'POST' });
        showToast('Database password rotated. Update the server configuration with the new password.');
        showDatabaseDetails(data.connection);
        await renderDatabases();
      } catch (error) { showToast(error.message); }
      finally { actionTarget.disabled = false; }
      return;
    }
    if (action === 'close-database-details') {
      actionTarget.closest('dialog')?.close();
      return;
    }
    if (action === 'delete-connection') {
      const id = actionTarget.dataset.connectionId;
      const message = actionTarget.dataset.provisioned === 'true'
        ? `Delete database ${actionTarget.dataset.database}, its database user, and the saved connection? This permanently removes its data.`
        : 'Delete this saved database connection?';
      if (!confirm(message)) return;
      try {
        await api(`/api/databases/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Connection deleted.');
        await renderDatabases();
      } catch (error) { showToast(error.message); }
      return;
    }
    if (action === 'tebex-set-rank') {
      const server = activeServer();
      const packageId = actionTarget.dataset.packageId;
      const input = actionTarget.closest('[data-package-id]').querySelector('[data-rank-input]');
      if (!server || !packageId || !input) return;
      try {
        await api(`/api/servers/${server.id}/tebex/packages/${encodeURIComponent(packageId)}/rank`, {
          method: 'PUT',
          body: JSON.stringify({ rank: input.value }),
        });
        showToast('Rank updated.');
        await renderTebex();
      } catch (error) { showToast(error.message); }
      return;
    }
    if (action === 'tebex-set-command') {
      const server = activeServer();
      const packageId = actionTarget.dataset.packageId;
      const input = actionTarget.closest('[data-package-id]').querySelector('[data-command-input]');
      if (!server || !packageId || !input) return;
      try {
        await api(`/api/servers/${server.id}/tebex/packages/${encodeURIComponent(packageId)}/command`, {
          method: 'PUT',
          body: JSON.stringify({ command: input.value }),
        });
        showToast('Command saved.');
        await renderTebex();
      } catch (error) { showToast(error.message); }
      return;
    }
    if (action === 'tebex-remove') {
      const server = activeServer();
      if (!server) return;
      if (!confirm('Remove the Tebex integration for this server? Packages, commands, and payment history will be deleted.')) return;
      try {
        await api(`/api/servers/${server.id}/tebex`, { method: 'DELETE' });
        closeTebexStream();
        showToast('Tebex integration removed.');
        await renderTebex();
      } catch (error) { showToast(error.message); }
      return;
    }
    // AI agent actions (full-access, live, command queue) were removed in 1.0.0.
    if (action === 'manage-server') {
      state.activeServerId = Number(actionTarget.closest('[data-server-id]').dataset.serverId);
      filePath = '';
      consoleRenderToken += 1;
      consoleStickToBottom = true;
      closeConsoleStream();
      renderServerSwitcher();
      return setView('console');
    }
    if (action === 'activate-server') {
      state.activeServerId = Number(actionTarget.closest('[data-server-id]').dataset.serverId);
      filePath = '';
      consoleRenderToken += 1;
      consoleStickToBottom = true;
      closeConsoleStream();
      if (elements.serverConfigForm) elements.serverConfigForm.dataset.dirty = '0';
      showConsoleSwitchImmediately();
      renderServerSwitcher();
      await renderActiveView();
      return;
    }
    if (action === 'select-server') return setView('software');
    if (action === 'open-console') return setView('console');
    if (action === 'open-files') {
      filePath = '';
      return setView('files');
    }
    if (action === 'create-template-server') {
      const key = actionTarget.dataset.templateKey;
      const name = document.querySelector(`[data-template-name="${CSS.escape(key)}"]`)?.value || '';
      const maxMemoryMb = Number(document.querySelector(`[data-template-ram="${CSS.escape(key)}"]`)?.value || 0);
      const cpuCores = Number(document.querySelector(`[data-template-cpu="${CSS.escape(key)}"]`)?.value || 1);
      const port = Number(document.querySelector(`[data-template-port="${CSS.escape(key)}"]`)?.value || 0);
      actionTarget.disabled = true;
      const result = await api(`/api/templates/${encodeURIComponent(key)}/create`, {
        method: 'POST',
        body: JSON.stringify({ name, maxMemoryMb, cpuCores, port }),
      });
      state.activeServerId = result.server.id;
      showToast(result.server.installStatus === 'template' ? 'Template server created.' : 'Template server created. Install software next.');
      await refresh();
      setView(result.server.installStatus === 'template' ? 'console' : 'software');
      return;
    }
    if (action === 'import-nexu') {
      elements.nexuImportInput?.click();
      return;
    }
    if (action === 'run-panel-update') {
      if (!confirm('Update NexusPanel from GitHub now? Server files, data, software cache, and external backups stay protected.')) return;
      const tag = document.querySelector('#settingsForm [name="updateTargetTag"]')?.value || state.settings?.updateTag || '';
      const result = await api('/api/settings/update', { method: 'POST', body: JSON.stringify({ updateTargetTag: tag }) });
      showToast(result.message || 'Update started.');
      await refreshServerStatusOnly();
      return;
    }
    if (action === 'show-host-token') {
      const data = await api('/api/host/token');
      await navigator.clipboard?.writeText(data.token).catch(() => {});
      prompt('Host API token copied if browser allowed it:', data.token);
      return;
    }
    if (action === 'regen-host-token') {
      if (!confirm('Regenerate host API token? Old automation using the token will stop working.')) return;
      const data = await api('/api/host/token/regenerate', { method: 'POST' });
      await navigator.clipboard?.writeText(data.token).catch(() => {});
      prompt('New host API token copied if browser allowed it:', data.token);
      await refresh();
      return;
    }
    if (action === 'install-software') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const versionSelect = document.querySelector(`[data-software-version="${CSS.escape(actionTarget.dataset.softwareKey)}"]`);
      const reinstalling = server.softwareKey === actionTarget.dataset.softwareKey && server.installStatus === 'installed';
      if (reinstalling && !confirm('Reinstall replaces the selected software runtime/build files. Worlds, configs, plugins, mods, packs, and backups stay untouched. Continue?')) return;
      actionTarget.disabled = true;
      const card = actionTarget.closest('.software-card');
      const fill = card?.querySelector('.install-track span');
      const message = card?.querySelector('.stat-row .muted');
      if (fill) fill.style.width = '12%';
      if (message) message.textContent = 'Install queued...';
      try {
        await api(`/api/servers/${server.id}/software/install`, {
          method: 'POST',
          body: JSON.stringify({ softwareKey: actionTarget.dataset.softwareKey, softwareVersion: versionSelect ? versionSelect.value : 'latest' }),
        });
      } catch (error) {
        actionTarget.disabled = false;
        throw error;
      }
      showToast('Software install started.');
      await refresh();
      startRefreshLoop();
      return;
    }
    if (action === 'check-software-updates') {
      showToast('Checking software sources...');
      const data = await api('/api/software/check-updates', { method: 'POST' });
      versionCache.clear();
      for (const [key, versions] of Object.entries(data.versions || {})) {
        versionCache.set(key, versions);
      }
      lastCreateSoftwareKey = '';
      showToast('Software versions refreshed.');
      renderSoftwareChoices();
      renderSoftware();
      reapplyDynamicLayout();
      return;
    }
    if (action === 'start-server' || action === 'stop-server' || action === 'kill-server' || action === 'restart-server') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      animateCommandButton(actionTarget);
      const op = action.replace('-server', '');
      const previousStatus = server.status;
      if (op === 'start' || op === 'restart') {
        server.status = 'online';
        syncConsoleActionButtons(server, server.status);
        renderStats();
        updateLiveServerDom();
      }
      showToast(`${op} requested.`);
      try {
        const response = await api(`/api/servers/${server.id}/${op}`, { method: 'POST' });
        if (op === 'stop' || op === 'kill') showToast(response.message || `${op} signal sent.`);
      } catch (error) {
        if (error.message.includes('EULA') && confirm('Minecraft Java requires accepting the EULA before starting. Agree and continue?')) {
          await api(`/api/servers/${server.id}/eula`, { method: 'POST' });
          await api(`/api/servers/${server.id}/${op}`, { method: 'POST' });
        } else {
          server.status = previousStatus;
          syncConsoleActionButtons(server, server.status);
          renderStats();
          updateLiveServerDom();
          throw error;
        }
      }
      refreshServerStatusOnly().catch(() => {});
      if (state.activeView === 'console') renderConsole({ force: true, timeoutMs: 500 }).catch(() => {});
      return;
    }
    if (action === 'agree-eula') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      await api(`/api/servers/${server.id}/eula`, { method: 'POST' });
      showToast('EULA agreed for this server.');
      await refresh();
      return;
    }
    if (action === 'network-speed-test') {
      actionTarget.disabled = true;
      let timeout = null;
      try {
        showToast('Running quick panel speed test...');
        const downloadSize = 8 * 1024 * 1024;
        const controller = new AbortController();
        timeout = window.setTimeout(() => controller.abort(), 30000);
        const downloadRates = [];
        const uploadRates = [];
        const uploadBuffer = new Uint8Array(4 * 1024 * 1024);
        for (let offset = 0; offset < uploadBuffer.length; offset += 65536) crypto.getRandomValues(uploadBuffer.subarray(offset, Math.min(offset + 65536, uploadBuffer.length)));
        for (let sample = 0; sample < 3; sample += 1) {
          const downloadStart = performance.now();
          const downloadResponse = await fetch(`/api/network/download-test?size=${downloadSize}&t=${Date.now()}-${sample}`, { credentials: 'same-origin', cache: 'no-store', signal: controller.signal });
          if (!downloadResponse.ok) throw new Error('Download speed test failed.');
          const downloadBuffer = await downloadResponse.arrayBuffer();
          downloadRates.push(downloadBuffer.byteLength / Math.max(0.001, (performance.now() - downloadStart) / 1000));
          const uploadStart = performance.now();
          const uploadResult = await fetch(`/api/network/upload-test?t=${Date.now()}-${sample}`, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/octet-stream', 'X-NexusPanel-Request': '1' },
            body: uploadBuffer,
            signal: controller.signal,
          });
          const uploadData = await uploadResult.json().catch(() => ({}));
          if (!uploadResult.ok || uploadData.bytes !== uploadBuffer.byteLength) throw new Error('Upload speed test failed.');
          uploadRates.push(uploadBuffer.byteLength / Math.max(0.001, (performance.now() - uploadStart) / 1000));
        }
        window.clearTimeout(timeout);
        const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
        await renderNetwork({
          downloadBytesPerSec: median(downloadRates),
          uploadBytesPerSec: median(uploadRates),
        });
        showToast('Network speed updated.');
      } finally {
        window.clearTimeout(timeout);
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'show-normal-tunnel-plan') {
      try {
        const plan = await refreshTunnelOutput();
        const copyText = plan.ngrok?.remoteHost || tunnelStatusText(plan);
        await navigator.clipboard?.writeText(copyText).catch(() => {});
        showToast('Tunnel status refreshed.');
      } catch (error) {
        setTunnelOutput(error.message, 'error');
      }
      return;
    }
    if (action === 'install-ngrok-agent' || action === 'start-ngrok-tunnel' || action === 'stop-ngrok-tunnel') {
      const server = activeServer();
      const protocol = document.querySelector('#normalTunnelProtocol')?.value || 'auto';
      if (!server && action !== 'install-ngrok-agent' && !['http', 'https'].includes(protocol)) return showToast('Create or select a server first.');
      const endpoint = action === 'install-ngrok-agent'
        ? '/api/tunnels/ngrok/install'
        : action === 'start-ngrok-tunnel'
          ? '/api/tunnels/ngrok/start'
          : '/api/tunnels/ngrok/stop';
      actionTarget.disabled = true;
      setTunnelOutput(`${actionTarget.textContent.trim()} running...`);
      try {
        const data = await api(endpoint, {
          method: 'POST',
          body: JSON.stringify({ serverId: ['http', 'https'].includes(protocol) ? 0 : server?.id || 0, protocol }),
        });
        const remote = data.ngrok?.remoteHost || data.ngrok?.message || 'ngrok status updated.';
        if (data.ngrok?.remoteHost) await navigator.clipboard?.writeText(data.ngrok.remoteHost).catch(() => {});
        await refreshTunnelOutput(remote);
        showToast(action === 'start-ngrok-tunnel' ? `ngrok: ${remote}` : remote);
      } catch (error) {
        setTunnelOutput(error.message, 'error');
      } finally {
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'run-playit-terminal') {
      actionTarget.disabled = true;
      setTunnelOutput('Starting Playit foreground terminal...');
      try {
        const data = await api('/api/tunnels/playit/claim-terminal/start', { method: 'POST' });
        const terminal = data.terminal || {};
        setTunnelOutput(terminal.output || terminal.message || 'Playit terminal started.');
        if (terminal.running) startPlayitTerminalPolling();
        showToast('Playit terminal is running. Keep it open until the claim page connects.');
      } catch (error) {
        setTunnelOutput(error.message, 'error');
      } finally {
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'install-playit-agent' || action === 'start-playit-agent' || action === 'stop-playit-agent') {
      const endpoint = action === 'install-playit-agent'
        ? '/api/tunnels/playit/install'
        : action === 'start-playit-agent'
          ? '/api/tunnels/playit/start'
          : '/api/tunnels/playit/stop';
      actionTarget.disabled = true;
      setTunnelOutput(`${actionTarget.textContent.trim()} running...`);
      try {
        const data = await api(endpoint, { method: 'POST' });
        if (action === 'stop-playit-agent') stopPlayitTerminalPolling();
        await refreshTunnelOutput(data.playit?.message || 'Playit status updated.');
        showToast(data.playit?.message || 'Playit status updated.');
      } catch (error) {
        setTunnelOutput(error.message, 'error');
      } finally {
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'show-nginx-config') {
      const response = await fetch('/api/nginx/accel-config', { credentials: 'same-origin' });
      const text = await response.text();
      if (!response.ok) throw new Error(text || 'Could not load Nginx config.');
      await navigator.clipboard?.writeText(text).catch(() => {});
      prompt('Nginx X-Accel config copied if browser allowed it:', text);
      return;
    }
    if (action === 'repair-preview') {
      const server = activeServer();
      if (!server) return showToast('Select a server first.');
      const result = await api(`/api/servers/${server.id}/repair-preview`, { method: 'POST', body: '{}' });
      const diagnoses = (result.agent?.diagnoses || result.diagnostics || []).slice(0, 6)
        .map((item) => `${String(item.severity || 'info').toUpperCase()} ${Math.round(Number(item.confidence || 0) * 100)}%: ${item.summary}`)
        .join('\n');
      const actions = (result.agent?.actions || []).slice(0, 6).map((item) => `- ${item.description}`).join('\n');
      const optimizations = (result.agent?.optimizations || []).slice(0, 4)
        .map((item) => `- ${item.key}: ${item.current} -> ${item.suggested} (${item.reason})`)
        .join('\n');
      const research = (result.agent?.webResearch?.results || []).slice(0, 5)
        .map((item) => `- ${item.source}: ${item.title}${item.codeSnippets?.length ? ` (${item.codeSnippets.length} redacted code snippet(s))` : ''}\n  ${item.url}`)
        .join('\n');
      const advanced = result.agent?.advancedReasoning || '';
      const suggestion = result.agent?.modelSuggestion;
      const advisory = suggestion
        ? `${suggestion.source === 'documented-exact-match' ? 'Documented match' : 'Needle suggestion'} (unverified): ${suggestion.issueId}\nCause: ${suggestion.cause || 'Unknown'}\nSuggested check: ${suggestion.fix || 'Inspect the server log.'}`
        : '';
      const modelError = result.agent?.model?.runtimeError || result.agent?.model?.repairModelError || '';
      const advancedSuggestions = (result.agent?.advancedSuggestions || []).slice(0, 6)
        .map((item) => {
          const command = item.command ? `${item.command} ${(item.args || []).join(' ')}`.trim() : `${item.tool}${item.path ? ` ${item.path}` : ''}`;
          return `- ${command}: ${item.reason || 'Audited next check'}`;
        })
        .join('\n');
      const summary = [
        diagnoses || `No known cause matched ${result.knowledge?.diagnosticSignals || 0} signals.`,
        advisory ? `\n\n${advisory}` : '',
        modelError ? `\n\nNeedle unavailable: ${modelError}` : '',
        actions ? `\nSafe plan:\n${actions}` : '',
        advanced ? `\nAdvanced AI:\n${advanced}` : '',
        advancedSuggestions ? `\nSuggested audited commands/tools:\n${advancedSuggestions}` : '',
        optimizations ? `\nOptimization plan:\n${optimizations}` : '',
        research ? `\nUntrusted web references (never auto-executed):\n${research}` : '',
      ].join('');
      prompt(`Repair preview ${result.signature} (no changes applied):`, summary);
      return;
    }
    if (action === 'copy-repair-bundle') {
      const bundle = await api('/api/repair/bundle');
      await copyText(JSON.stringify(bundle, null, 2));
      showToast('Redacted repair bundle copied.');
      return;
    }
    if (action === 'database-snapshot') {
      const result = await api('/api/database/snapshot', { method: 'POST', body: '{}' });
      showToast(`Verified database snapshot created: ${result.file}`);
      await refresh();
      return;
    }
    if (action === 'run-health-check') {
      showToast('Running panel health check...');
      await renderSecurity(true);
      showToast('Health check complete.');
      return;
    }
    if (action === 'delete-server') {
      const server = activeServer();
      if (!server) return;
      if (!confirm(`Delete server "${server.name}" and all its files? This cannot be undone.`)) return;
      const result = await api(`/api/servers/${server.id}`, { method: 'DELETE' });
      showToast(result.cleanupPending ? 'Server deleted. Locked leftovers will be removed on next boot.' : 'Server deleted.');
      state.activeServerId = null;
      await refresh({ keepView: false });
      return;
    }
    if (action === 'manual-backup') {
      const server = activeServer();
      if (!server) return;
      actionTarget.disabled = true;
      try {
        const { job } = await api(`/api/servers/${server.id}/backups`, { method: 'POST' });
        showToast('Creating backup…');
        await watchServerOperation(server, job, document.querySelector('#backupOperationProgress'), async () => {
          showToast('Backup created.');
          renderBackups();
        }, 'backup');
      } finally {
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'backup-code-show') {
      const server = activeServer();
      if (!server) return;
      const hours = Number(prompt('How many hours should this code stay active? 1-24', '1') || 1);
      await api(`/api/servers/${server.id}/backups/share-code`, {
        method: 'POST',
        body: JSON.stringify({ durationValue: Math.max(1, Math.min(24, hours)), durationUnit: 'hours' }),
      });
      showToast('Backup code ready.');
      renderBackups();
      return;
    }
    if (action === 'backup-code-hide') {
      const server = activeServer();
      if (!server) return;
      await api(`/api/servers/${server.id}/backups/share-code`, { method: 'DELETE' });
      showToast('Backup code hidden.');
      renderBackups();
      return;
    }
    if (action === 'public-backup-link') {
      const server = activeServer();
      if (!server) return;
      const hours = Number(prompt('How many hours should these links stay active? 1-24', '1') || 1);
      const share = await api(`/api/servers/${server.id}/backups/public-link`, {
        method: 'POST',
        body: JSON.stringify({ durationValue: Math.max(1, Math.min(24, hours)), durationUnit: 'hours' }),
      });
      publicBackupLinks.set(server.id, share);
      showToast('Public backup links created.');
      renderBackups();
      return;
    }
    if (action === 'revoke-public-backup-link') {
      const server = activeServer();
      if (!server || !confirm('Revoke every active public backup link for this server?')) return;
      await api(`/api/servers/${server.id}/backups/public-link`, { method: 'DELETE' });
      publicBackupLinks.delete(server.id);
      showToast('Public backup links revoked.');
      renderBackups();
      return;
    }
    if (action === 'copy-public-backup-link') {
      await copyText(actionTarget.dataset.publicUrl || '');
      showToast('Public backup link copied.');
      return;
    }
    if (action === 'backup-request-approve') {
      const server = activeServer();
      if (!server) return;
      const row = actionTarget.closest('.plugin-row');
      const hours = Number(row?.querySelector('[data-share-hours]')?.value || 1);
      await api(`/api/servers/${server.id}/backups/share-requests/${actionTarget.dataset.requestId}/approve`, {
        method: 'POST',
        body: JSON.stringify({ durationValue: Math.max(1, Math.min(24, hours)), durationUnit: 'hours' }),
      });
      showToast('Backup access approved.');
      renderBackups();
      return;
    }
    if (action === 'backup-request-remove') {
      const server = activeServer();
      if (!server) return;
      if (!confirm('Remove this backup access/request?')) return;
      await api(`/api/servers/${server.id}/backups/share-requests/${actionTarget.dataset.requestId}`, { method: 'DELETE' });
      showToast('Backup access removed.');
      renderBackups();
      return;
    }
    if (action === 'delete-backup') {
      const server = activeServer();
      if (!server) return;
      const backupPath = actionTarget.dataset.backupPath;
      if (!backupPath || !confirm(`Delete backup ${backupPath.split('/').pop()}?`)) return;
      await api(`/api/servers/${server.id}/backups?path=${encodeURIComponent(backupPath)}`, { method: 'DELETE' });
      showToast('Backup deleted.');
      renderBackups();
      return;
    }
    if (action === 'restore-backup') {
      const server = activeServer();
      if (!server) return;
      const backupPath = actionTarget.dataset.backupPath;
      const sourceServerId = actionTarget.dataset.sourceServerId || '';
      if (server.status === 'online') return showToast('Stop the server before restoring a backup.');
      if (!backupPath || !confirm(`Restore ${backupPath.split('/').pop()}? This deletes current server files except software/runtime, then unzips the backup.`)) return;
      showToast('Restoring backup...');
      await api(`/api/servers/${server.id}/backups/restore`, {
        method: 'POST',
        body: JSON.stringify({ name: backupPath, sourceServerId }),
      });
      filePath = '';
      showToast('Backup restored.');
      renderBackups();
      if (state.activeView === 'files') await renderFiles();
      return;
    }
    if (action === 'install-modrinth') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const card = actionTarget.closest('.modrinth-card');
      const bar = card?.querySelector('.install-track');
      const fill = bar?.querySelector('span');
      if (bar) bar.hidden = false;
      if (fill) fill.style.width = '35%';
      await api(`/api/servers/${server.id}/modrinth/install`, {
        method: 'POST',
        body: JSON.stringify({
          projectId: actionTarget.dataset.projectId,
          name: actionTarget.dataset.projectName,
          versionId: card?.querySelector('[data-release-id]')?.value,
          loader: elements.modrinthForm.querySelector('[name="loader"]')?.value,
          gameVersion: elements.modrinthForm.querySelector('[name="gameVersion"]')?.value,
        }),
      });
      if (fill) fill.style.width = '100%';
      showToast(`Modrinth ${['fabric', 'forge'].includes(server.softwareKey) ? 'mod' : 'plugin'} installed. Restart server to load it.`);
      await refresh();
      return;
    }
    if (action === 'load-modrinth-versions') {
      const server = activeServer();
      const card = actionTarget.closest('.modrinth-card');
      const releasePicker = card?.querySelector('.release-picker');
      const releaseSelect = card?.querySelector('[data-release-id]');
      const installButton = card?.querySelector('[data-action="install-modrinth"]');
      if (!server || !card || !releasePicker || !releaseSelect || !installButton) return;
      actionTarget.disabled = true;
      actionTarget.textContent = 'Loading releases...';
      const query = new URLSearchParams({
        serverId: String(server.id),
        projectId: actionTarget.parentElement?.querySelector('[data-project-id]')?.dataset.projectId || '',
        loader: elements.modrinthForm.querySelector('[name="loader"]')?.value || '',
        gameVersion: elements.modrinthForm.querySelector('[name="gameVersion"]')?.value || '',
      });
      try {
        const data = await api(`/api/modrinth/versions?${query}`);
        if (!data.versions?.length) throw new Error('No releases match this loader and Minecraft version.');
        releaseSelect.innerHTML = data.versions.map((version) => {
          const games = (version.gameVersions || []).join(', ');
          const label = `${version.versionNumber}${games ? ` - ${games}` : ''}`;
          return `<option value="${escapeHtml(version.id)}">${escapeHtml(label)}</option>`;
        }).join('');
        releasePicker.hidden = false;
        installButton.disabled = false;
        actionTarget.hidden = true;
      } catch (error) {
        actionTarget.disabled = false;
        actionTarget.textContent = 'Choose release';
        throw error;
      }
      return;
    }
    if (action === 'install-poggit') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const card = actionTarget.closest('.modrinth-card');
      const bar = card?.querySelector('.install-track');
      const fill = bar?.querySelector('span');
      if (bar) bar.hidden = false;
      if (fill) fill.style.width = '35%';
      await api(`/api/servers/${server.id}/poggit/install`, {
        method: 'POST',
        body: JSON.stringify({
          downloadUrl: actionTarget.dataset.downloadUrl,
          fileName: actionTarget.dataset.fileName,
          name: actionTarget.dataset.projectName,
        }),
      });
      if (fill) fill.style.width = '100%';
      showToast('Poggit plugin installed. Restart server to load it.');
      await refresh();
      return;
    }
    if (action === 'delete-whitelist') {
      const server = activeServer();
      if (!server) return;
      if (!confirm(`Remove ${actionTarget.dataset.playerName} from whitelist?`)) return;
      await api(`/api/servers/${server.id}/whitelist/${encodeURIComponent(actionTarget.dataset.playerName)}`, { method: 'DELETE' });
      showToast('Whitelist entry removed.');
      await renderWhitelist();
      return;
    }
    if (action === 'clear-whitelist') {
      const server = activeServer();
      if (!server) return;
      if (!confirm('Remove ALL players from this whitelist?')) return;
      await api(`/api/servers/${server.id}/whitelist`, { method: 'DELETE' });
      showToast('Whitelist cleared.');
      await renderWhitelist();
      return;
    }
    if (action === 'file-open' || action === 'file-open-match') {
      filePath = actionTarget.dataset.filePath;
      const findText = actionTarget.dataset.findText || '';
      const findLine = Number(actionTarget.dataset.findLine) || 0;
      const findColumn = Number(actionTarget.dataset.findColumn) || 0;
      const findOffset = Number(actionTarget.dataset.findOffset);
      pendingEditorFind = findText || findLine
        ? { text: findText, line: findLine, column: findColumn, offset: Number.isFinite(findOffset) ? findOffset : null }
        : null;
      fileSearchQuery = '';
      const search = document.querySelector('#fileSearch');
      if (search) search.value = '';
      await renderFiles();
      return;
    }
    if (action === 'file-show-context') {
      showFileContextMenu(actionTarget, event.clientX, event.clientY);
      return;
    }
    if (action === 'file-open-context') {
      if (!fileContextPath) return;
      filePath = fileContextPath;
      fileSearchQuery = '';
      const search = document.querySelector('#fileSearch');
      if (search) search.value = '';
      await renderFiles();
      return;
    }
    if (action === 'file-find-next' || action === 'file-find-prev') {
      findEditorText(action === 'file-find-next' ? 1 : -1);
      return;
    }
    if (action === 'file-upload') {
      elements.fileUploadInput.click();
      return;
    }
    if (action === 'upload-pause') {
      if (!currentUpload.path) return showToast('No active upload in this tab.');
      currentUpload.paused = true;
      showToast('Pausing after current chunk...');
      return;
    }
    if (action === 'upload-cancel-current') {
      const server = activeServer();
      if (!server || !currentUpload.path) return showToast('No active upload in this tab.');
      currentUpload.canceled = true;
      showToast('Canceling after current chunks...');
      return;
    }
    if (action === 'upload-cancel') {
      const server = activeServer();
      if (!server) return;
      if (currentUpload.path === actionTarget.dataset.uploadPath) {
        currentUpload.canceled = true;
        showToast('Canceling after current chunks...');
        return;
      }
      await api(`/api/servers/${server.id}/files/upload-session?path=${encodeURIComponent(actionTarget.dataset.uploadPath)}`, { method: 'DELETE' });
      showToast('Upload removed.');
      await renderUploadSessions();
      return;
    }
    if (action === 'file-select-all') {
      document.querySelectorAll('.file-pick').forEach((input) => { input.checked = true; });
      updateFileStatusBar();
      return;
    }
    if (action === 'file-clear-selection') {
      document.querySelectorAll('.file-pick').forEach((input) => { input.checked = false; });
      updateFileStatusBar();
      return;
    }
    if (action === 'file-copy-selected' || action === 'file-cut-selected') {
      const selected = contextFilePaths();
      if (!selected.length) return showToast('Select files or folders first.');
      const server = activeServer();
      fileClipboard = { mode: action === 'file-copy-selected' ? 'copy' : 'move', paths: selected, serverId: server?.id || null };
      showToast(`${fileClipboard.mode === 'copy' ? 'Copied' : 'Cut'} ${selected.length} item(s).`);
      return;
    }
    if (action === 'file-layout-cycle') {
      fileLayoutMode = fileLayoutModes[(fileLayoutModes.indexOf(fileLayoutMode) + 1) % fileLayoutModes.length];
      localStorage.setItem('nexusFileLayout', fileLayoutMode);
      applyFileManagerLayout();
      showToast(`File Manager layout: ${fileLayoutMode}.`);
      return;
    }
    if (action === 'fix-server') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      if (server.status === 'online') return showToast('Stop the server before running Repair & Diagnose.');
      if (!confirm(`Run the repair agent for "${server.name}"? It will inspect VPS pressure, validate the runtime, clean stale transfers, check world storage and disk space, rebuild isolation metadata, and apply only bounded offline Minecraft distance optimizations after saving a recovery copy.`)) return;
      const originalLabel = actionTarget.textContent;
      actionTarget.disabled = true;
      actionTarget.textContent = 'Repair queued...';
      try {
        const queued = await api(`/api/servers/${server.id}/fix`, { method: 'POST' });
        showToast(queued.job?.message || 'Repair started in the background.');
        for (let attempt = 0; attempt < 800; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 750));
          const job = await api(`/api/servers/${server.id}/fix/status`, { timeoutMs: 2000 });
          if (job.status === 'queued' || job.status === 'running') {
            actionTarget.textContent = job.status === 'queued' ? 'Repair queued...' : 'Repair running...';
            continue;
          }
          if (job.status === 'failed') throw new Error(job.error || job.message || 'Repair failed.');
          if (job.status === 'completed') {
            const learned = job.result?.learned ? ` Learned playbook ${job.result.learned.signature}.` : '';
            showToast(`${job.result?.summary || job.message || 'Repair & Diagnose completed.'}${learned}`);
            await refresh();
            return;
          }
        }
        throw new Error('Repair is still running. Its progress remains available in the console.');
      } finally {
        actionTarget.disabled = false;
        actionTarget.textContent = originalLabel;
      }
    }
    if (action === 'file-paste') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      if (!fileClipboard.paths.length) return showToast('Nothing copied or cut.');
      if (fileClipboard.serverId !== server.id) {
        fileClipboard = { mode: '', paths: [], serverId: null };
        return showToast('Paste canceled: clipboard belongs to another server.');
      }
      await api(`/api/servers/${server.id}/files/${fileClipboard.mode === 'move' ? 'move' : 'copy'}`, {
        method: 'POST',
        body: JSON.stringify({ paths: fileClipboard.paths, destination: filePath }),
      });
      showToast(`${fileClipboard.mode === 'move' ? 'Moved' : 'Copied'} ${fileClipboard.paths.length} item(s).`);
      if (fileClipboard.mode === 'move') fileClipboard = { mode: '', paths: [], serverId: null };
      await renderFiles();
      return;
    }
    if (action === 'file-scroll-top') {
      elements.fileList.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (action === 'file-scroll-bottom') {
      elements.fileList.scrollTo({ top: elements.fileList.scrollHeight, behavior: 'auto' });
      return;
    }
    if (action === 'file-open-crumb') {
      filePath = actionTarget.dataset.filePath || '';
      fileSearchQuery = '';
      openFileSignature = '';
      const crumbSearch = document.querySelector('#fileSearch');
      if (crumbSearch) crumbSearch.value = '';
      await renderFiles();
      return;
    }
    if (action === 'file-up') {
      filePath = filePath.split('/').slice(0, -1).join('/');
      fileSearchQuery = '';
      openFileSignature = '';
      const search = document.querySelector('#fileSearch');
      if (search) search.value = '';
      await renderFiles();
      return;
    }
    if (action === 'file-refresh') {
      // Manual refresh: user explicitly asked, so resetting scroll is expected.
      await renderFiles();
      return;
    }
    if (action === 'file-new') {
      const name = prompt('New file path inside this folder:');
      if (!name) return;
      const server = activeServer();
      const nextPath = [filePath, name].filter(Boolean).join('/');
      await api(`/api/servers/${server.id}/files`, { method: 'PUT', body: JSON.stringify({ path: nextPath, content: '' }) });
      filePath = nextPath;
      await renderFiles();
      return;
    }
    if (action === 'folder-new') {
      const name = prompt('New folder path inside this folder:');
      if (!name) return;
      const server = activeServer();
      await api(`/api/servers/${server.id}/files/mkdir`, { method: 'POST', body: JSON.stringify({ path: [filePath, name].filter(Boolean).join('/') }) });
      await renderFiles();
      return;
    }
    if (action === 'file-delete') {
      const server = activeServer();
      const target = elements.fileEditor.path.value;
      if (!target || !confirm(`Delete ${target}?`)) return;
      actionTarget.disabled = true;
      showToast('Deleting...');
      try {
        await api(`/api/servers/${server.id}/files?path=${encodeURIComponent(target)}`, { method: 'DELETE' });
        filePath = target.split('/').slice(0, -1).join('/');
        showToast('Deleted.');
        await renderFiles();
      } finally {
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'file-delete-selected') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const selected = contextFilePaths();
      if (!selected.length) return showToast('Select files or folders first.');
      if (!confirm(`Delete ${selected.length} selected item(s)?`)) return;
      actionTarget.disabled = true;
      showToast('Deleting...');
      try {
        const result = await api(`/api/servers/${server.id}/files/delete-batch`, {
          method: 'POST',
          body: JSON.stringify({ paths: selected }),
        });
        const deleted = Array.isArray(result.deleted) ? result.deleted.length : 0;
        const failed = Array.isArray(result.failed) ? result.failed.length : 0;
        showToast(failed
          ? `Deleted ${deleted} item(s); ${failed} could not be removed.`
          : `Deleted ${deleted} item(s).`);
        await renderFiles();
      } finally {
        actionTarget.disabled = false;
      }
      return;
    }
    if (action === 'file-download-selected') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const selected = contextFileEntries();
      const editorPath = !selected.length && elements.fileEditor && !elements.fileEditor.hidden
        ? elements.fileEditor.path.value
        : '';

      if (selected.length === 1 && selected[0].type === 'file') {
        showToast('Fast ranged download starting.');
        startFastDownload(`/api/servers/${server.id}/files/download?path=${encodeURIComponent(selected[0].path)}`);
        return;
      }

      if (!selected.length && editorPath) {
        showToast('Fast ranged download starting.');
        startFastDownload(`/api/servers/${server.id}/files/download?path=${encodeURIComponent(editorPath)}`);
        return;
      }

      if (!selected.length) return showToast('Select one file/folder first.');
      showToast('Packing selected items for download...');
      const result = await api(`/api/servers/${server.id}/files/archive`, {
        method: 'POST',
        body: JSON.stringify({ paths: selected.map((item) => item.path), destination: filePath }),
      });
      showToast('Archive ready. Download starting.');
      startFastDownload(result.downloadUrl);
      await renderFiles();
      return;
    }
    if (action === 'file-archive') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const paths = contextFilePaths();
      const editorPath = !paths.length && elements.fileEditor && !elements.fileEditor.hidden
        ? elements.fileEditor.path.value
        : '';
      const destination = editorPath ? editorPath.split('/').slice(0, -1).join('/') : filePath;
      const result = await api(`/api/servers/${server.id}/files/archive`, {
        method: 'POST',
        body: JSON.stringify({ paths: editorPath ? [editorPath] : paths, destination }),
      });
      showToast(`Archive created: ${result.archive}`);
      filePath = destination;
      fileSearchQuery = '';
      const search = document.querySelector('#fileSearch');
      if (search) search.value = '';
      await renderFiles();
      return;
    }
    if (action === 'file-unzip') {
      const server = activeServer();
      if (!server) return showToast('Create a server first.');
      const selected = contextFilePaths();
      const archiveExtensions = /\.(?:zip|7z|rar|tar|tgz|tbz2?|txz|tzst|tar\.(?:gz|bz2?|xz|zst|zstd)|gz|bz2?|xz|zst|zstd)$/i;
      const archives = selected.filter((item) => archiveExtensions.test(item));
      if (!archives.length) return showToast('Select one or more supported archives first (ZIP, TAR, GZ, BZ2, XZ, ZST, 7Z, or RAR).');
      showToast(`Extracting ${archives.length} archive(s)...`);
      const payload = { paths: archives, destination: filePath, mode: 'fail' };
      try {
        const { job } = await api(`/api/servers/${server.id}/files/extract`, { method: 'POST', body: JSON.stringify(payload) });
        await watchServerOperation(server, job, document.querySelector('#fileOperationProgress'), async () => {
          showToast('Archive extraction complete.');
          await renderFiles();
        });
      } catch (error) {
        if (!/replace/i.test(error.message)) throw error;
        const replace = confirm(`${error.message}\n\nOK = Replace all duplicates\nCancel = Skip existing duplicates`);
        payload.mode = replace ? 'replace' : 'skip';
        const { job } = await api(`/api/servers/${server.id}/files/extract`, { method: 'POST', body: JSON.stringify(payload) });
        await watchServerOperation(server, job, document.querySelector('#fileOperationProgress'), async () => {
          showToast('Archive extraction complete.');
          await renderFiles();
        });
      }
      return;
    }

    const pluginRow = event.target.closest('[data-plugin-id]');
    if (pluginRow && action === 'toggle-plugin') {
      const plugin = state.plugins.find((item) => String(item.id) === pluginRow.dataset.pluginId);
      await api(`/api/plugins/${pluginRow.dataset.pluginId}`, { method: 'PATCH', body: JSON.stringify({ enabled: !plugin.enabled }) });
      showToast('Plugin state updated.');
      await refresh();
      return;
    }
    if (pluginRow && action === 'delete-plugin') {
      await api(`/api/plugins/${pluginRow.dataset.pluginId}`, { method: 'DELETE' });
      showToast('Plugin removed.');
      await refresh();
      return;
    }

    const row = event.target.closest('[data-user-id]');
    if (row && action === 'update-user') {
      const permissionKeys = [...row.querySelectorAll('[data-user-permission]:checked')].map((input) => input.value);
      const accessLevel = accessLevelForPermissionKeys(permissionKeys);
      const accessInput = row.querySelector('[data-user-access-level]');
      if (accessInput && !accessInput.disabled) accessInput.value = String(accessLevel);
      await api(`/api/users/${row.dataset.userId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          accessLevel,
          permissionKeys,
        }),
      });
      showToast('Admin access updated.');
      await refresh();
      return;
    }
    if (row && action === 'delete-user') {
      await api(`/api/users/${row.dataset.userId}`, { method: 'DELETE' });
      showToast('Admin deleted.');
      await refresh();
    }
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener('change', (event) => {
  if (!event.target.matches('[data-user-permission]')) return;
  const row = event.target.closest('[data-user-id]');
  const input = row?.querySelector('[data-user-access-level]');
  if (!row || !input || input.disabled) return;
  const permissionKeys = [...row.querySelectorAll('[data-user-permission]:checked')].map((item) => item.value);
  input.value = String(accessLevelForPermissionKeys(permissionKeys));
});

initThemes();
applyUiPreferences();
applyAdminPermissionPreset(5);
applyFileManagerLayout();
enableDeveloperShortcutGuard();
refresh().then(startRefreshLoop).catch((error) => {
  showToast(error.message);
  console.error('Initial load error:', error);
});
