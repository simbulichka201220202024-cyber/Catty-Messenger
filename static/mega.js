// Catty Messenger Mega Update — Studio, Folders, Reply/Edit/Forward/Pin, Polls, VideoNotes, Media Drawer, PIN Lock

let currentMsgsCache = [];
let currentPins = [];
let replyTarget = null;
let editingMsg = null;
let chatTtlSeconds = 0;
let activeFolder = 'all';
let sidebarQuery = '';
let sidebarCtxTarget = null;
let forwardSourceMsg = null;
let chatSearchMatches = [];
let chatSearchIdx = -1;
let mediaDrawerOpen = false;
let mediaDrawerTab = 'media';
let studioTab = 'themes';
let idleLockTimer = null;
let isAppLocked = false;

// Circular VideoNote recorder state
let vnStream = null;
let vnRecorder = null;
let vnChunks = [];
let vnTimerInterval = null;
let vnSeconds = 0;
let vnTargetChat = null;
let vnTargetGroup = null;
let vnDiscard = false;

const DEFAULT_SAVE_POLICY = {
  saveAll: true,
  appearance: true,
  calls: true,
  notifications: true,
  chats: true,
};

const DEFAULT_HOTKEY_ACTIONS = {
  lock: { enabled: true, code: 'KeyL', ctrl: true, shift: false, alt: false, meta: false },
  search: { enabled: true, code: 'KeyF', ctrl: true, shift: false, alt: false, meta: false },
  chats: { enabled: true, code: 'KeyK', ctrl: true, shift: false, alt: false, meta: false },
  close: { enabled: true, code: 'Escape', ctrl: false, shift: false, alt: false, meta: false },
  fmtBold: { enabled: true, code: 'KeyB', ctrl: true, shift: false, alt: false, meta: false },
  fmtItalic: { enabled: true, code: 'KeyI', ctrl: true, shift: false, alt: false, meta: false },
  fmtUnderline: { enabled: true, code: 'KeyU', ctrl: true, shift: false, alt: false, meta: false },
  fmtStrike: { enabled: true, code: 'KeyX', ctrl: true, shift: true, alt: false, meta: false },
  fmtCode: { enabled: true, code: 'KeyM', ctrl: true, shift: true, alt: false, meta: false },
};

const HOTKEY_ACTION_LABELS = {
  lock: 'Быстрая блокировка (ПИН-код)',
  search: 'Поиск по сообщениям',
  chats: 'Поиск по чатам и группам',
  close: 'Закрыть / Назад',
  fmtBold: 'Жирный (**текст**)',
  fmtItalic: 'Курсив (*текст*)',
  fmtUnderline: 'Подчёркнутый (__текст__)',
  fmtStrike: 'Зачёркнутый (~~текст~~)',
  fmtCode: 'Моноширинный (`код`)',
};

function _cloneDefaultHotkeyActions() {
  const out = {};
  for (const [k, v] of Object.entries(DEFAULT_HOTKEY_ACTIONS)) {
    out[k] = { ...v };
  }
  return out;
}

const DEFAULT_HOTKEYS = {
  sendOnCtrlEnter: false,
  formatting: true,
  actions: _cloneDefaultHotkeyActions(),
};

let userPrefs = {
  archived: new Set(),
  muted: new Set(),
  mutedUntil: {},
  pinned: new Set(),
  hiddenContacts: new Set(),
  blockedUsers: new Set(),
  msgSound: true,
  desktopNotify: false,
  notifyDm: true,
  notifyGroups: true,
  callTimeoutSec: 30,
  dndDuringCall: false,
  globalDnd: false,
  hideNotifyText: false,
  separateCallWindow: true,
  releaseDevicesOnEndCall: true,
  msgSoundPreset: 'classic',
  callRingtonePreset: 'classic',
  msgCustomName: '',
  callCustomName: '',
  msgVolume: 100,
  callVolume: 100,
  autoUpdate: false,
  autoMinimizeHost: false,
  keyRotateHours: 4,
  autoAcceptPeerKeys: false,
  updatedAt: 0,
  savePolicy: { ...DEFAULT_SAVE_POLICY },
  hotkeys: {
    sendOnCtrlEnter: false,
    formatting: true,
    actions: _cloneDefaultHotkeyActions(),
  },
  autoDownload: {
    photo: true,
    video: false,
    audio: false,
    files: false,
    exe: false,
    maxMb: 25,
  },
};

function _normalizeSavePolicy(sp) {
  const src = sp && typeof sp === 'object' ? sp : {};
  return {
    saveAll: src.saveAll !== false,
    appearance: src.appearance !== false,
    calls: src.calls !== false,
    notifications: src.notifications !== false,
    chats: src.chats !== false,
  };
}

function _normalizeCombo(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fb = fallback || { enabled: true, code: 'KeyL', ctrl: true, shift: false, alt: false, meta: false };
  const code = typeof src.code === 'string' && src.code ? src.code : fb.code;
  return {
    enabled: src.enabled !== false,
    code,
    ctrl: typeof src.ctrl === 'boolean' ? src.ctrl : Boolean(fb.ctrl),
    shift: typeof src.shift === 'boolean' ? src.shift : Boolean(fb.shift),
    alt: typeof src.alt === 'boolean' ? src.alt : Boolean(fb.alt),
    meta: typeof src.meta === 'boolean' ? src.meta : Boolean(fb.meta),
  };
}

function _normalizeHotkeys(hk) {
  const src = hk && typeof hk === 'object' ? hk : {};
  const srcActions = src.actions && typeof src.actions === 'object' ? src.actions : {};
  const actions = {};
  const legacyEnabledMap = {
    lock: src.lockCtrlL !== false,
    search: src.searchCtrlF !== false,
    chats: src.chatsCtrlK !== false,
    close: src.escClose !== false,
  };
  for (const [k, def] of Object.entries(DEFAULT_HOTKEY_ACTIONS)) {
    const rawItem = srcActions[k];
    const norm = _normalizeCombo(rawItem, def);
    if (!rawItem && legacyEnabledMap[k] !== undefined) {
      norm.enabled = legacyEnabledMap[k];
    }
    actions[k] = norm;
  }
  return {
    sendOnCtrlEnter: Boolean(src.sendOnCtrlEnter),
    formatting: src.formatting !== false,
    actions,
  };
}

function _formatKeyCodeLabel(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  const map = {
    Escape: 'Esc',
    Space: 'Space',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backquote: '`',
    Delete: 'Del',
    Insert: 'Ins',
  };
  return map[code] || code;
}

function formatHotkeyCombo(combo) {
  if (!combo || !combo.code) return '—';
  const parts = [];
  if (combo.ctrl || combo.meta) parts.push('Ctrl');
  if (combo.alt) parts.push('Alt');
  if (combo.shift) parts.push('Shift');
  parts.push(_formatKeyCodeLabel(combo.code));
  return parts.join(' + ');
}

function matchesHotkeyCombo(e, combo) {
  if (!e || !combo || combo.enabled === false || !combo.code) return false;
  const needCtrl = Boolean(combo.ctrl || combo.meta);
  const hasCtrl = Boolean(e.ctrlKey || e.metaKey);
  return (
    e.code === combo.code &&
    hasCtrl === needCtrl &&
    Boolean(e.shiftKey) === Boolean(combo.shift) &&
    Boolean(e.altKey) === Boolean(combo.alt)
  );
}

window.formatHotkeyCombo = formatHotkeyCombo;
window.matchesHotkeyCombo = matchesHotkeyCombo;

window.shouldSaveSettingsCategory = function (category) {
  const sp = userPrefs && userPrefs.savePolicy;
  if (!sp) return true;
  if (sp.saveAll) return true;
  if (!category) return true;
  return sp[category] !== false;
};

function _prefsKey(username) {
  const u = username || (typeof me === 'string' && me) || localStorage.getItem('catty_me') || 'default';
  return `catty_prefs_${u}`;
}

function cattyScopedKey(base, username) {
  const u = username || (typeof me === 'string' && me) || localStorage.getItem('catty_me') || '';
  return u ? `${base}_${u}` : base;
}

function cattyGetScopedItem(base, fallbackToLegacy = true) {
  try {
    const sk = cattyScopedKey(base);
    const val = localStorage.getItem(sk);
    if (val !== null) return val;
    if (fallbackToLegacy && sk !== base) return localStorage.getItem(base);
  } catch (e) {}
  return null;
}

function cattySetScopedItem(base, val, category = null) {
  if (category && typeof window.shouldSaveSettingsCategory === 'function' && !window.shouldSaveSettingsCategory(category)) {
    return false;
  }
  try {
    localStorage.setItem(cattyScopedKey(base), String(val));
    return true;
  } catch (e) {
    return false;
  }
}

window.cattyScopedKey = cattyScopedKey;
window.cattyGetScopedItem = cattyGetScopedItem;
window.cattySetScopedItem = cattySetScopedItem;

function _normalizeMutedUntil(mu, legacyMutedSet) {
  const out = {};
  const nowSec = Math.floor(Date.now() / 1000);
  if (mu && typeof mu === 'object' && !Array.isArray(mu)) {
    for (const [k, v] of Object.entries(mu)) {
      const n = Number(v);
      if (n === -1 || (Number.isFinite(n) && n > nowSec)) {
        out[k] = n;
      }
    }
  }
  if (legacyMutedSet && typeof legacyMutedSet[Symbol.iterator] === 'function') {
    for (const k of legacyMutedSet) {
      if (out[k] === undefined && (!mu || mu[k] === undefined)) {
        out[k] = -1;
      }
    }
  }
  return out;
}

function loadUserPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(_prefsKey()) || '{}');
    userPrefs.archived = new Set(Array.isArray(raw.archived) ? raw.archived : []);
    const legacyMuted = new Set(Array.isArray(raw.muted) ? raw.muted : []);
    userPrefs.mutedUntil = _normalizeMutedUntil(raw.mutedUntil, legacyMuted);
    userPrefs.muted = new Set(Object.keys(userPrefs.mutedUntil));
    userPrefs.pinned = new Set(Array.isArray(raw.pinned) ? raw.pinned : []);
    userPrefs.hiddenContacts = new Set(Array.isArray(raw.hiddenContacts) ? raw.hiddenContacts : []);
    userPrefs.blockedUsers = new Set(Array.isArray(raw.blockedUsers) ? raw.blockedUsers : []);
    userPrefs.msgSound = raw.msgSound !== false;
    userPrefs.desktopNotify = Boolean(raw.desktopNotify);
    userPrefs.notifyDm = raw.notifyDm !== false;
    userPrefs.notifyGroups = raw.notifyGroups !== false;
    const ct = raw.callTimeoutSec !== undefined ? Number(raw.callTimeoutSec) : 30;
    userPrefs.callTimeoutSec = [0, 15, 30, 60, 120].includes(ct) ? ct : 30;
    userPrefs.dndDuringCall = Boolean(raw.dndDuringCall);
    userPrefs.globalDnd = Boolean(raw.globalDnd);
    userPrefs.hideNotifyText = Boolean(raw.hideNotifyText);
    userPrefs.separateCallWindow = raw.separateCallWindow !== false;
    userPrefs.releaseDevicesOnEndCall = raw.releaseDevicesOnEndCall !== false;
    userPrefs.msgSoundPreset = typeof raw.msgSoundPreset === 'string' ? raw.msgSoundPreset : 'classic';
    userPrefs.callRingtonePreset = typeof raw.callRingtonePreset === 'string' ? raw.callRingtonePreset : 'classic';
    userPrefs.msgCustomName = typeof raw.msgCustomName === 'string' ? raw.msgCustomName : '';
    userPrefs.callCustomName = typeof raw.callCustomName === 'string' ? raw.callCustomName : '';
    const mv = raw.msgVolume !== undefined ? Number(raw.msgVolume) : Number(cattyGetScopedItem('catty_msg_volume') || 100);
    const cv = raw.callVolume !== undefined ? Number(raw.callVolume) : Number(cattyGetScopedItem('catty_call_volume') || 100);
    userPrefs.msgVolume = Number.isFinite(mv) ? Math.max(0, Math.min(250, Math.round(mv))) : 100;
    userPrefs.callVolume = Number.isFinite(cv) ? Math.max(0, Math.min(250, Math.round(cv))) : 100;
    userPrefs.autoUpdate = Boolean(raw.autoUpdate);
    userPrefs.autoMinimizeHost = false;
    const krh = raw.keyRotateHours !== undefined ? Number(raw.keyRotateHours) : (typeof getKeyRotateHours === 'function' ? getKeyRotateHours() : 4);
    userPrefs.keyRotateHours = [1, 2, 4, 12].includes(krh) ? krh : 4;
    if (typeof setKeyRotateHours === 'function') setKeyRotateHours(userPrefs.keyRotateHours);
    userPrefs.autoAcceptPeerKeys = Boolean(raw.autoAcceptPeerKeys);
    userPrefs.updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0;
    userPrefs.savePolicy = _normalizeSavePolicy(raw.savePolicy);
    userPrefs.hotkeys = _normalizeHotkeys(raw.hotkeys);
    const ad = raw.autoDownload && typeof raw.autoDownload === 'object' ? raw.autoDownload : {};
    userPrefs.autoDownload = {
      photo: ad.photo !== false,
      video: Boolean(ad.video),
      audio: Boolean(ad.audio),
      files: Boolean(ad.files),
      exe: Boolean(ad.exe),
      maxMb: typeof ad.maxMb === 'number' ? ad.maxMb : 25,
    };
  } catch (e) {}
}

function _serializeUserPrefs() {
  userPrefs.mutedUntil = _normalizeMutedUntil(userPrefs.mutedUntil, null);
  userPrefs.muted = new Set(Object.keys(userPrefs.mutedUntil));
  return {
    archived: [...userPrefs.archived],
    muted: [...userPrefs.muted],
    mutedUntil: { ...userPrefs.mutedUntil },
    pinned: [...userPrefs.pinned],
    hiddenContacts: [...userPrefs.hiddenContacts],
    blockedUsers: [...userPrefs.blockedUsers],
    msgSound: userPrefs.msgSound,
    desktopNotify: userPrefs.desktopNotify,
    notifyDm: userPrefs.notifyDm !== false,
    notifyGroups: userPrefs.notifyGroups !== false,
    callTimeoutSec: typeof userPrefs.callTimeoutSec === 'number' ? userPrefs.callTimeoutSec : 30,
    dndDuringCall: Boolean(userPrefs.dndDuringCall),
    globalDnd: Boolean(userPrefs.globalDnd),
    hideNotifyText: Boolean(userPrefs.hideNotifyText),
    separateCallWindow: userPrefs.separateCallWindow !== false,
    releaseDevicesOnEndCall: userPrefs.releaseDevicesOnEndCall !== false,
    msgSoundPreset: userPrefs.msgSoundPreset || 'classic',
    callRingtonePreset: userPrefs.callRingtonePreset || 'classic',
    msgCustomName: userPrefs.msgCustomName || '',
    callCustomName: userPrefs.callCustomName || '',
    msgVolume: typeof userPrefs.msgVolume === 'number' ? Math.max(0, Math.min(250, userPrefs.msgVolume)) : 100,
    callVolume: typeof userPrefs.callVolume === 'number' ? Math.max(0, Math.min(250, userPrefs.callVolume)) : 100,
    autoUpdate: Boolean(userPrefs.autoUpdate),
    autoMinimizeHost: false,
    keyRotateHours: [1, 2, 4, 12].includes(Number(userPrefs.keyRotateHours)) ? Number(userPrefs.keyRotateHours) : 4,
    autoAcceptPeerKeys: Boolean(userPrefs.autoAcceptPeerKeys),
    updatedAt: userPrefs.updatedAt || Date.now(),
    savePolicy: _normalizeSavePolicy(userPrefs.savePolicy),
    hotkeys: _normalizeHotkeys(userPrefs.hotkeys),
    autoDownload: userPrefs.autoDownload,
  };
}

function saveUserPrefs(options = {}) {
  try {
    if (!options.preserveTimestamp) {
      userPrefs.updatedAt = Date.now();
    }
    const key = _prefsKey();
    let prev = {};
    try { prev = JSON.parse(localStorage.getItem(key) || '{}'); } catch (e) {}
    const next = _serializeUserPrefs();

    if (!options.forceSave) {
      if (!window.shouldSaveSettingsCategory('chats')) {
        next.archived = Array.isArray(prev.archived) ? prev.archived : [];
        next.muted = Array.isArray(prev.muted) ? prev.muted : [];
        next.mutedUntil = prev.mutedUntil && typeof prev.mutedUntil === 'object' ? prev.mutedUntil : {};
        next.pinned = Array.isArray(prev.pinned) ? prev.pinned : [];
        next.hiddenContacts = Array.isArray(prev.hiddenContacts) ? prev.hiddenContacts : [];
        next.blockedUsers = Array.isArray(prev.blockedUsers) ? prev.blockedUsers : [];
      }
      if (!window.shouldSaveSettingsCategory('calls')) {
        if (prev.releaseDevicesOnEndCall !== undefined) next.releaseDevicesOnEndCall = prev.releaseDevicesOnEndCall;
      }
      if (!window.shouldSaveSettingsCategory('notifications')) {
        if (prev.msgSound !== undefined) next.msgSound = prev.msgSound;
        if (prev.desktopNotify !== undefined) next.desktopNotify = prev.desktopNotify;
        if (prev.notifyDm !== undefined) next.notifyDm = prev.notifyDm;
        if (prev.notifyGroups !== undefined) next.notifyGroups = prev.notifyGroups;
        if (prev.callTimeoutSec !== undefined) next.callTimeoutSec = prev.callTimeoutSec;
        if (prev.dndDuringCall !== undefined) next.dndDuringCall = prev.dndDuringCall;
        if (prev.globalDnd !== undefined) next.globalDnd = prev.globalDnd;
        if (prev.hideNotifyText !== undefined) next.hideNotifyText = prev.hideNotifyText;
        if (prev.separateCallWindow !== undefined) next.separateCallWindow = prev.separateCallWindow;
        if (prev.msgSoundPreset !== undefined) next.msgSoundPreset = prev.msgSoundPreset;
        if (prev.callRingtonePreset !== undefined) next.callRingtonePreset = prev.callRingtonePreset;
        if (prev.msgVolume !== undefined) next.msgVolume = prev.msgVolume;
        if (prev.callVolume !== undefined) next.callVolume = prev.callVolume;
      }
    }

    const serialized = JSON.stringify(next);
    localStorage.setItem(key, serialized);
    if (typeof cattyVaultSet === 'function') {
      cattyVaultSet(key, serialized);
    }
    if (!options.skipSync) {
      scheduleSettingsSync();
    }
  } catch (e) {}
}

let _settingsSyncTimer = null;
let _settingsSyncDirty = false;
let _isApplyingServerSettings = false;

function _readCallAudioSettings() {
  const saveCalls = typeof window.shouldSaveSettingsCategory !== 'function' || window.shouldSaveSettingsCategory('calls');
  const getVal = (elId, key, defVal) => {
    if (saveCalls && $(elId)) return $(elId).value;
    const saved = cattyGetScopedItem(key);
    return saved !== null && saved !== '' ? saved : defVal;
  };
  const getInt = (elId, key, defNum) => {
    const raw = saveCalls && $(elId) ? $(elId).value : cattyGetScopedItem(key);
    const n = parseInt(raw || String(defNum), 10);
    return Number.isFinite(n) ? n : defNum;
  };
  const screenAudioMode = getVal(
    'screen-audio-mode-select',
    'catty_screen_audio_mode',
    cattyGetScopedItem('catty_screen_audio_aec') === '0' ? 'browser_pure' : 'wasapi_pure'
  );
  return {
    noiseMode: getVal('noise-suppression-select', 'catty_noise_mode', 'rnnoise'),
    manualNoiseAggr: getInt('manual-noise-level', 'catty_manual_noise_aggr', 100),
    inputGain: getInt('input-gain', 'catty_input_gain', 100),
    outputVolume: getInt('output-volume', 'catty_output_volume', 100),
    videoQuality: getVal('video-quality-select', 'catty_video_quality', 'auto_balance'),
    screenQuality: getVal('screen-quality-select', 'catty_screen_quality', 'auto_balance'),
    audioQuality: getVal('audio-quality-select', 'catty_audio_quality', 'auto'),
    screenAudioMode,
    screenAudioAec: screenAudioMode === 'browser_aec',
    callDuckingEnabled: saveCalls && $('call-ducking-toggle')
      ? Boolean($('call-ducking-toggle').checked)
      : (cattyGetScopedItem('catty_call_ducking_enabled') === '1'),
    callDuckingLevel: Math.max(0, Math.min(100, getInt('call-ducking-level', 'catty_call_ducking_level', 50))),
    speakerId: saveCalls ? ((typeof selectedSpeakerId !== 'undefined' && selectedSpeakerId) || cattyGetScopedItem('catty_speaker_id') || '') : (cattyGetScopedItem('catty_speaker_id') || ''),
    micId: saveCalls ? ((typeof currentMicId !== 'undefined' && currentMicId) || cattyGetScopedItem('catty_mic_id') || '') : (cattyGetScopedItem('catty_mic_id') || ''),
    camId: saveCalls ? ((typeof currentCamId !== 'undefined' && currentCamId) || cattyGetScopedItem('catty_cam_id') || '') : (cattyGetScopedItem('catty_cam_id') || ''),
  };
}

function collectAllUserSettings() {
  const appearance = typeof getAppearanceConfig === 'function' ? getAppearanceConfig() : {};
  const prefs = _serializeUserPrefs();
  let prev = {};
  try { prev = JSON.parse(localStorage.getItem(_prefsKey()) || '{}'); } catch (e) {}
  if (typeof window.shouldSaveSettingsCategory === 'function') {
    if (!window.shouldSaveSettingsCategory('chats')) {
      prefs.archived = Array.isArray(prev.archived) ? prev.archived : [];
      prefs.muted = Array.isArray(prev.muted) ? prev.muted : [];
      prefs.mutedUntil = prev.mutedUntil && typeof prev.mutedUntil === 'object' ? prev.mutedUntil : {};
      prefs.pinned = Array.isArray(prev.pinned) ? prev.pinned : [];
      prefs.hiddenContacts = Array.isArray(prev.hiddenContacts) ? prev.hiddenContacts : [];
      prefs.blockedUsers = Array.isArray(prev.blockedUsers) ? prev.blockedUsers : [];
    }
    if (!window.shouldSaveSettingsCategory('calls')) {
      if (prev.releaseDevicesOnEndCall !== undefined) prefs.releaseDevicesOnEndCall = prev.releaseDevicesOnEndCall;
    }
    if (!window.shouldSaveSettingsCategory('notifications')) {
      if (prev.msgSound !== undefined) prefs.msgSound = prev.msgSound;
      if (prev.desktopNotify !== undefined) prefs.desktopNotify = prev.desktopNotify;
      if (prev.notifyDm !== undefined) prefs.notifyDm = prev.notifyDm;
      if (prev.notifyGroups !== undefined) prefs.notifyGroups = prev.notifyGroups;
      if (prev.callTimeoutSec !== undefined) prefs.callTimeoutSec = prev.callTimeoutSec;
      if (prev.dndDuringCall !== undefined) prefs.dndDuringCall = prev.dndDuringCall;
      if (prev.globalDnd !== undefined) prefs.globalDnd = prev.globalDnd;
      if (prev.hideNotifyText !== undefined) prefs.hideNotifyText = prev.hideNotifyText;
      if (prev.separateCallWindow !== undefined) prefs.separateCallWindow = prev.separateCallWindow;
      if (prev.msgSoundPreset !== undefined) prefs.msgSoundPreset = prev.msgSoundPreset;
      if (prev.callRingtonePreset !== undefined) prefs.callRingtonePreset = prev.callRingtonePreset;
      if (prev.msgVolume !== undefined) prefs.msgVolume = prev.msgVolume;
      if (prev.callVolume !== undefined) prefs.callVolume = prev.callVolume;
    }
  }
  const audioCall = _readCallAudioSettings();
  const pinCfg = typeof cattyPin !== 'undefined' ? cattyPin.getConfig() : null;
  const audioUpdated = Number(localStorage.getItem(`catty_audio_updated_${me || 'default'}`) || 0);
  const updatedAt = Math.max(
    Number(appearance.updatedAt || 0),
    Number(prefs.updatedAt || 0),
    audioUpdated,
    Date.now()
  );
  return { appearance, prefs, audioCall, pinCfg, updatedAt };
}

function applyCollectedUserSettings(bundle) {
  if (!bundle || typeof bundle !== 'object') return;
  _isApplyingServerSettings = true;
  try {
    if (bundle.prefs && typeof bundle.prefs === 'object' && bundle.prefs.savePolicy) {
      userPrefs.savePolicy = _normalizeSavePolicy(bundle.prefs.savePolicy);
    }

    if (bundle.appearance && typeof saveAppearanceConfig === 'function') {
      if (window.shouldSaveSettingsCategory('appearance')) {
        saveAppearanceConfig(bundle.appearance, { skipSync: true, preserveTimestamp: true });
        if (typeof applyAppearance === 'function') applyAppearance(bundle.appearance, { smooth: true });
        syncStudioScaleControls(bundle.appearance);
      } else if (typeof applyAppearance === 'function') {
        applyAppearance(undefined, { smooth: true });
      }
    }

    if (bundle.prefs && typeof bundle.prefs === 'object') {
      const p = bundle.prefs;
      if (window.shouldSaveSettingsCategory('chats')) {
        userPrefs.archived = new Set(Array.isArray(p.archived) ? p.archived : []);
        const legacyMuted = new Set(Array.isArray(p.muted) ? p.muted : []);
        userPrefs.mutedUntil = _normalizeMutedUntil(p.mutedUntil, legacyMuted);
        userPrefs.muted = new Set(Object.keys(userPrefs.mutedUntil));
        userPrefs.pinned = new Set(Array.isArray(p.pinned) ? p.pinned : []);
        userPrefs.hiddenContacts = new Set(Array.isArray(p.hiddenContacts) ? p.hiddenContacts : []);
        userPrefs.blockedUsers = new Set(Array.isArray(p.blockedUsers) ? p.blockedUsers : []);
      }
      if (window.shouldSaveSettingsCategory('notifications')) {
        userPrefs.msgSound = p.msgSound !== false;
        userPrefs.desktopNotify = Boolean(p.desktopNotify);
        userPrefs.notifyDm = p.notifyDm !== false;
        userPrefs.notifyGroups = p.notifyGroups !== false;
        const ct = p.callTimeoutSec !== undefined ? Number(p.callTimeoutSec) : 30;
        userPrefs.callTimeoutSec = [0, 15, 30, 60, 120].includes(ct) ? ct : 30;
        userPrefs.dndDuringCall = Boolean(p.dndDuringCall);
        userPrefs.globalDnd = Boolean(p.globalDnd);
        userPrefs.hideNotifyText = Boolean(p.hideNotifyText);
        userPrefs.separateCallWindow = p.separateCallWindow !== false;
        userPrefs.msgSoundPreset = typeof p.msgSoundPreset === 'string' ? p.msgSoundPreset : 'classic';
        userPrefs.callRingtonePreset = typeof p.callRingtonePreset === 'string' ? p.callRingtonePreset : 'classic';
        userPrefs.msgCustomName = typeof p.msgCustomName === 'string' ? p.msgCustomName : '';
        userPrefs.callCustomName = typeof p.callCustomName === 'string' ? p.callCustomName : '';
        const mv = p.msgVolume !== undefined ? Number(p.msgVolume) : 100;
        const cv = p.callVolume !== undefined ? Number(p.callVolume) : 100;
        userPrefs.msgVolume = Number.isFinite(mv) ? Math.max(0, Math.min(250, Math.round(mv))) : 100;
        userPrefs.callVolume = Number.isFinite(cv) ? Math.max(0, Math.min(250, Math.round(cv))) : 100;
        cattySetScopedItem('catty_msg_volume', String(userPrefs.msgVolume), 'notifications');
        cattySetScopedItem('catty_call_volume', String(userPrefs.callVolume), 'notifications');
      }
      if (window.shouldSaveSettingsCategory('calls')) {
        userPrefs.releaseDevicesOnEndCall = p.releaseDevicesOnEndCall !== false;
      }
      userPrefs.autoUpdate = Boolean(p.autoUpdate);
      userPrefs.autoMinimizeHost = false;
      if (p.keyRotateHours !== undefined) {
        const krh = Number(p.keyRotateHours);
        userPrefs.keyRotateHours = [1, 2, 4, 12].includes(krh) ? krh : 4;
        if (typeof setKeyRotateHours === 'function') setKeyRotateHours(userPrefs.keyRotateHours);
      }
      if (p.autoAcceptPeerKeys !== undefined) {
        userPrefs.autoAcceptPeerKeys = Boolean(p.autoAcceptPeerKeys);
      }
      userPrefs.updatedAt = typeof p.updatedAt === 'number' ? p.updatedAt : Number(bundle.updatedAt || 0);
      userPrefs.savePolicy = _normalizeSavePolicy(p.savePolicy);
      userPrefs.hotkeys = _normalizeHotkeys(p.hotkeys);
      const ad = p.autoDownload && typeof p.autoDownload === 'object' ? p.autoDownload : {};
      userPrefs.autoDownload = {
        photo: ad.photo !== false,
        video: Boolean(ad.video),
        audio: Boolean(ad.audio),
        files: Boolean(ad.files),
        exe: Boolean(ad.exe),
        maxMb: typeof ad.maxMb === 'number' ? ad.maxMb : 25,
      };
      saveUserPrefs({ skipSync: true, preserveTimestamp: true, forceSave: false });
    }
    if (bundle.audioCall && typeof bundle.audioCall === 'object' && window.shouldSaveSettingsCategory('calls')) {
      const ac = bundle.audioCall;
      try {
        if (ac.noiseMode) {
          const normNoise = ac.noiseMode === 'gtcrn' ? 'rnnoise_max' : ac.noiseMode;
          cattySetScopedItem('catty_noise_mode', normNoise, 'calls');
          if ($('noise-suppression-select') && Array.from($('noise-suppression-select').options).some((o) => o.value === normNoise)) {
            $('noise-suppression-select').value = normNoise;
          }
        }
        if (typeof ac.manualNoiseAggr === 'number') {
          cattySetScopedItem('catty_manual_noise_aggr', String(ac.manualNoiseAggr), 'calls');
          if ($('manual-noise-level')) $('manual-noise-level').value = String(ac.manualNoiseAggr);
          if ($('manual-noise-val')) $('manual-noise-val').textContent = String(ac.manualNoiseAggr);
        }
        if (typeof ac.inputGain === 'number' && !isNaN(ac.inputGain)) {
          cattySetScopedItem('catty_input_gain', String(ac.inputGain), 'calls');
          if ($('input-gain')) $('input-gain').value = String(ac.inputGain);
          if ($('gain-val')) $('gain-val').textContent = String(ac.inputGain);
        }
        if (typeof ac.outputVolume === 'number' && !isNaN(ac.outputVolume)) {
          cattySetScopedItem('catty_output_volume', String(ac.outputVolume), 'calls');
          if ($('output-volume')) $('output-volume').value = String(ac.outputVolume);
          if ($('vol-val')) $('vol-val').textContent = String(ac.outputVolume);
        }
        if (ac.videoQuality) {
          cattySetScopedItem('catty_video_quality', ac.videoQuality, 'calls');
          if ($('video-quality-select')) $('video-quality-select').value = ac.videoQuality;
        }
        if (ac.screenQuality) {
          cattySetScopedItem('catty_screen_quality', ac.screenQuality, 'calls');
          if ($('screen-quality-select')) $('screen-quality-select').value = ac.screenQuality;
        }
        if (ac.audioQuality) {
          cattySetScopedItem('catty_audio_quality', ac.audioQuality, 'calls');
          if ($('audio-quality-select')) $('audio-quality-select').value = ac.audioQuality;
        }
        if (ac.screenAudioMode) {
          const validModes = ['wasapi_pure', 'wasapi_force', 'browser_pure', 'browser_aec'];
          const modeVal = validModes.includes(ac.screenAudioMode) ? ac.screenAudioMode : 'wasapi_pure';
          cattySetScopedItem('catty_screen_audio_mode', modeVal, 'calls');
          cattySetScopedItem('catty_screen_audio_aec', modeVal === 'browser_aec' ? '1' : '0', 'calls');
          if ($('screen-audio-mode-select')) $('screen-audio-mode-select').value = modeVal;
        } else if (ac.screenAudioAec !== undefined) {
          const on = ac.screenAudioAec === true || ac.screenAudioAec === '1';
          const modeVal = on ? 'browser_aec' : 'wasapi_pure';
          cattySetScopedItem('catty_screen_audio_mode', modeVal, 'calls');
          cattySetScopedItem('catty_screen_audio_aec', on ? '1' : '0', 'calls');
          if ($('screen-audio-mode-select')) $('screen-audio-mode-select').value = modeVal;
        }
        if (ac.callDuckingEnabled !== undefined) {
          const dOn = Boolean(ac.callDuckingEnabled);
          cattySetScopedItem('catty_call_ducking_enabled', dOn ? '1' : '0', 'calls');
          if ($('call-ducking-toggle')) $('call-ducking-toggle').checked = dOn;
        }
        if (typeof ac.callDuckingLevel === 'number' && !isNaN(ac.callDuckingLevel)) {
          const dLvl = Math.max(0, Math.min(100, Math.round(ac.callDuckingLevel)));
          cattySetScopedItem('catty_call_ducking_level', String(dLvl), 'calls');
          if ($('call-ducking-level')) $('call-ducking-level').value = String(dLvl);
          if ($('call-ducking-val')) $('call-ducking-val').textContent = String(dLvl);
        }
        const pendingDevices = {};
        if (typeof ac.speakerId === 'string') {
          if (!ac.speakerId) {
            cattySetScopedItem('catty_speaker_id', '', 'calls');
            if (typeof selectedSpeakerId !== 'undefined') selectedSpeakerId = null;
          } else {
            pendingDevices.audiooutput = ac.speakerId;
          }
        }
        if (typeof ac.micId === 'string') {
          if (!ac.micId) {
            cattySetScopedItem('catty_mic_id', '', 'calls');
            if (typeof currentMicId !== 'undefined') currentMicId = null;
          } else {
            pendingDevices.audioinput = ac.micId;
          }
        }
        if (typeof ac.camId === 'string') {
          if (!ac.camId) {
            cattySetScopedItem('catty_cam_id', '', 'calls');
            if (typeof currentCamId !== 'undefined') currentCamId = null;
          } else {
            pendingDevices.videoinput = ac.camId;
          }
        }
        if (Object.keys(pendingDevices).length && navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
          navigator.mediaDevices.enumerateDevices().then((devs) => {
            if (!Array.isArray(devs) || !devs.length) return;
            if (pendingDevices.audiooutput && devs.some((d) => d.kind === 'audiooutput' && d.deviceId === pendingDevices.audiooutput)) {
              cattySetScopedItem('catty_speaker_id', pendingDevices.audiooutput, 'calls');
              if (typeof selectedSpeakerId !== 'undefined') selectedSpeakerId = pendingDevices.audiooutput;
            }
            if (pendingDevices.audioinput && devs.some((d) => d.kind === 'audioinput' && d.deviceId === pendingDevices.audioinput)) {
              cattySetScopedItem('catty_mic_id', pendingDevices.audioinput, 'calls');
              if (typeof currentMicId !== 'undefined') currentMicId = pendingDevices.audioinput;
            }
            if (pendingDevices.videoinput && devs.some((d) => d.kind === 'videoinput' && d.deviceId === pendingDevices.videoinput)) {
              cattySetScopedItem('catty_cam_id', pendingDevices.videoinput, 'calls');
              if (typeof currentCamId !== 'undefined') currentCamId = pendingDevices.videoinput;
            }
          }).catch(() => {});
        }
        if (typeof updateManualNoiseSliderVisibility === 'function') updateManualNoiseSliderVisibility();
        if (typeof updateCallDuckingSliderVisibility === 'function') updateCallDuckingSliderVisibility();
        if (typeof syncCallAudioDuckingState === 'function') syncCallAudioDuckingState();
      } catch (e) {}
    }
    if (bundle.pinCfg && typeof cattyPin !== 'undefined' && bundle.pinCfg.hash && bundle.pinCfg.salt) {
      try {
        localStorage.setItem(cattyPin._key(), JSON.stringify(bundle.pinCfg));
        updatePinHeaderBtn();
      } catch (e) {}
    }
    if ($('profile-auto-update-cb')) $('profile-auto-update-cb').checked = Boolean(userPrefs.autoUpdate);
    if (typeof syncHotkeyDynamicLabels === 'function') syncHotkeyDynamicLabels();
    if ($('settings-modal') && $('settings-modal').style.display === 'flex') renderSettingsView();
    if (typeof updateGlobalDndUI === 'function') updateGlobalDndUI();
    if (typeof renderUsers === 'function') renderUsers();
  } finally {
    _isApplyingServerSettings = false;
  }
}

function scheduleSettingsSync() {
  if (_isApplyingServerSettings || typeof me !== 'string' || !me) return;
  _settingsSyncDirty = true;
  try {
    localStorage.setItem(`catty_audio_updated_${me}`, String(Date.now()));
  } catch (e) {}
  if (_settingsSyncTimer) clearTimeout(_settingsSyncTimer);
  _settingsSyncTimer = setTimeout(() => {
    _settingsSyncTimer = null;
    flushSettingsSync(false);
  }, 450);
}

async function flushSettingsSync(keepalive = false) {
  if (!_settingsSyncDirty || typeof me !== 'string' || !me || typeof authHeaders !== 'function') return;
  _settingsSyncDirty = false;
  try {
    const payload = collectAllUserSettings();
    let wireSettings = null;
    if (typeof encryptDirectMessage === 'function' && typeof getActivePubKeyStr === 'function') {
      const myPub = await getActivePubKeyStr(me).catch(() => null);
      if (myPub) {
        const encStr = await encryptDirectMessage(myPub, JSON.stringify(payload), `catty_settings:${me}`, me);
        wireSettings = { __e2ee: 1, d: encStr, updatedAt: payload.updatedAt };
      }
    }
    if (!wireSettings) {
      _settingsSyncDirty = true;
      return;
    }
    const res = await fetch('/me/settings', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ settings: wireSettings, updated_at: payload.updatedAt / 1000 }),
      keepalive: Boolean(keepalive),
    });
    if (!res.ok) _settingsSyncDirty = true;
  } catch (e) {
    _settingsSyncDirty = true;
  }
}

async function loadAndSyncUserSettings() {
  if (typeof me !== 'string' || !me) return;
  // Сначала подстраховываемся IndexedDB если localStorage пуст
  try {
    const appKey = typeof _appearanceStorageKey === 'function' ? _appearanceStorageKey(me) : `catty_appearance_${me}`;
    if (!localStorage.getItem(appKey) && typeof cattyVaultGet === 'function') {
      const idbApp = await cattyVaultGet(appKey);
      if (idbApp) localStorage.setItem(appKey, idbApp);
    }
    const pk = _prefsKey(me);
    if (!localStorage.getItem(pk) && typeof cattyVaultGet === 'function') {
      const idbPrefs = await cattyVaultGet(pk);
      if (idbPrefs) {
        localStorage.setItem(pk, idbPrefs);
        loadUserPrefs();
      }
    }
  } catch (e) {}

  try {
    const res = await fetch('/me/settings', { headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    let srvSettings = data && data.settings;
    if (srvSettings && srvSettings.__e2ee === 1 && typeof srvSettings.d === 'string') {
      if (typeof decryptPayloadText !== 'function') return;
      try {
        const plain = await decryptPayloadText(me, srvSettings.d, `catty_settings:${me}`);
        srvSettings = JSON.parse(plain);
      } catch (e) {
        return;
      }
    }
    const srvTsMs = srvSettings && typeof srvSettings.updatedAt === 'number'
      ? srvSettings.updatedAt
      : Number((data && data.updated_at ? data.updated_at * 1000 : 0) || 0);

    const localApp = typeof getAppearanceConfig === 'function' ? getAppearanceConfig() : { updatedAt: 0 };
    const localAudioTs = Number(localStorage.getItem(`catty_audio_updated_${me}`) || 0);
    const localTsMs = Math.max(Number(localApp.updatedAt || 0), Number(userPrefs.updatedAt || 0), localAudioTs);

    if (srvSettings && srvTsMs >= localTsMs) {
      applyCollectedUserSettings(srvSettings);
    } else if (localTsMs > srvTsMs) {
      _settingsSyncDirty = true;
      await flushSettingsSync(false);
    }
  } catch (e) {}
}

window.scheduleSettingsSync = scheduleSettingsSync;
window.addEventListener('pagehide', () => {
  if (_settingsSyncDirty) flushSettingsSync(true);
});
window.addEventListener('beforeunload', () => {
  if (_settingsSyncDirty) flushSettingsSync(true);
});

function chatPrefKey(kind, id) {
  return kind === 'group' ? `grp:${id}` : `dm:${id}`;
}

function isChatMuted(key) {
  if (!key || !userPrefs) return false;
  const val = userPrefs.mutedUntil && userPrefs.mutedUntil[key];
  if (val === -1) return true;
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof val === 'number' && val > nowSec) return true;
  if (val !== undefined) {
    delete userPrefs.mutedUntil[key];
    userPrefs.muted.delete(key);
    saveUserPrefs();
  }
  return userPrefs.muted && userPrefs.muted.has(key);
}

function setChatMuteDuration(key, mode) {
  if (!key) return;
  if (!userPrefs.mutedUntil) userPrefs.mutedUntil = {};
  if (mode === 'off') {
    delete userPrefs.mutedUntil[key];
    userPrefs.muted.delete(key);
  } else if (mode === 'forever') {
    userPrefs.mutedUntil[key] = -1;
    userPrefs.muted.add(key);
  } else {
    const hours = Number(mode) || 1;
    userPrefs.mutedUntil[key] = Math.floor(Date.now() / 1000) + Math.round(hours * 3600);
    userPrefs.muted.add(key);
  }
  saveUserPrefs();
  if (typeof renderUsers === 'function') renderUsers();
}

function formatMuteRemaining(key) {
  if (!isChatMuted(key)) return 'Вкл.';
  const val = userPrefs.mutedUntil && userPrefs.mutedUntil[key];
  if (val === -1 || val === undefined) return 'Без звука';
  const left = Math.max(0, val - Math.floor(Date.now() / 1000));
  if (left >= 3600) return `Ещё ${Math.ceil(left / 3600)}ч`;
  return `Ещё ${Math.max(1, Math.ceil(left / 60))}м`;
}

function formatTtlLabel(sec) {
  if (!sec || sec <= 0) return 'Выкл.';
  if (sec >= 86400) return `${Math.round(sec / 86400)}д`;
  if (sec < 60) return `${sec}с`;
  if (sec < 3600) return `${Math.round(sec / 60)}м`;
  return `${Math.round(sec / 3600)}ч`;
}

function formatRemainingTtl(expiresAt) {
  if (!expiresAt) return '';
  const left = Math.max(0, Math.ceil(expiresAt - Date.now() / 1000));
  if (left <= 0) return '⏳ 0с';
  if (left >= 86400) return `⏳ ${Math.ceil(left / 86400)}д`;
  if (left < 60) return `⏳ ${left}с`;
  if (left < 3600) return `⏳ ${Math.ceil(left / 60)}м`;
  return `⏳ ${Math.ceil(left / 3600)}ч`;
}

function isUserBlocked(username) {
  return Boolean(username && userPrefs && userPrefs.blockedUsers && userPrefs.blockedUsers.has(username));
}

function toggleBlockUser(username, forceBlock = null) {
  if (!username || username === me) return;
  const currently = userPrefs.blockedUsers.has(username);
  const next = forceBlock === null ? !currently : Boolean(forceBlock);
  if (next) userPrefs.blockedUsers.add(username);
  else userPrefs.blockedUsers.delete(username);
  saveUserPrefs();

  if (typeof renderUsers === 'function') renderUsers();
  if ($('profile-modal') && $('profile-modal').style.display === 'flex' && $('profile-modal-name')?.textContent === username) {
    const pb = $('profile-block-btn');
    if (pb) {
      pb.classList.toggle('unblock', next);
      pb.textContent = next ? '✅ Разблокировать пользователя' : '🚫 Заблокировать пользователя';
    }
  }
  if ($('settings-modal') && $('settings-modal').style.display === 'flex' && settingsTab === 'security') {
    renderSettingsBlacklist();
  }
}

function _isHostLocalClient() {
  const h = (window.location && window.location.hostname) || '';
  return h === '127.0.0.1' || h === 'localhost';
}

function _getToastStack() {
  let stack = $('catty-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'catty-toast-stack';
    stack.className = 'catty-toast-stack';
    document.body.appendChild(stack);
  }
  return stack;
}

function _resolvePopupAvatar(kind, targetId, senderName) {
  if (kind === 'group') {
    const g = typeof groupsList !== 'undefined' && groupsList.find((x) => Number(x.id) === Number(targetId));
    if (g && g.avatar) return g.avatar;
  }
  const u = kind === 'dm' ? (targetId || senderName) : senderName;
  if (u && typeof userAvatars !== 'undefined' && userAvatars[u]) return userAvatars[u];
  return '';
}

function _firstGlyph(str, fallback = 'C') {
  const arr = Array.from(String(str || '').trim());
  return arr.length ? arr[0] : fallback;
}

function showFloatingMsgToast({ title, body, avatar, icon, tag, kind, targetId }) {
  if (window.IS_CALL_WINDOW) return;
  if (typeof isAppLocked !== 'undefined' && isAppLocked) return;
  const stack = _getToastStack();
  if (tag) {
    stack.querySelectorAll(`[data-toast-tag="${tag}"]`).forEach((el) => el.remove());
  }
  while (stack.querySelectorAll('.catty-float-toast:not(.call-toast)').length >= 3) {
    const old = stack.querySelector('.catty-float-toast:not(.call-toast)');
    if (old) old.remove();
  }
  const card = document.createElement('div');
  card.className = 'catty-float-toast';
  if (tag) card.dataset.toastTag = tag;

  const av = document.createElement('div');
  av.className = 'catty-toast-av';
  if (avatar && typeof mediaUrl === 'function') {
    const img = document.createElement('img');
    img.src = mediaUrl(avatar);
    img.onerror = () => { av.textContent = icon || _firstGlyph(title, 'C').toUpperCase(); };
    av.appendChild(img);
  } else if (icon) {
    av.textContent = icon;
    av.style.fontSize = '18px';
  } else {
    av.textContent = _firstGlyph(title, 'C').toUpperCase();
  }

  const info = document.createElement('div');
  info.className = 'catty-toast-info';
  const tt = document.createElement('div');
  tt.className = 'catty-toast-title';
  tt.textContent = title || 'Catty';
  const bd = document.createElement('div');
  bd.className = 'catty-toast-body';
  bd.textContent = body || '';
  info.append(tt, bd);

  const act = document.createElement('div');
  act.className = 'catty-toast-actions';
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'catty-toast-btn close';
  x.textContent = '✖';
  const dismiss = () => {
    card.classList.add('fade-out');
    setTimeout(() => card.remove(), 280);
  };
  x.onclick = (e) => { e.stopPropagation(); dismiss(); };
  act.appendChild(x);

  card.onclick = () => {
    dismiss();
    if (kind === 'group' && targetId && typeof openGroup === 'function') openGroup(Number(targetId));
    else if (kind === 'dm' && targetId && typeof openChat === 'function') openChat(targetId);
  };

  card.append(av, info, act);
  stack.appendChild(card);
  setTimeout(dismiss, 4500);
}

function showFloatingCallPopup(caller, callType = 'audio', opts = {}) {
  if (window.IS_CALL_WINDOW) return;
  if (typeof isAppLocked !== 'undefined' && isAppLocked) return;
  const isGroupCall = opts && opts.kind === 'group_call' && opts.groupId;
  const peerKey = (opts && opts.peerUsername) || caller;
  if (!isGroupCall && (!peerKey || (typeof me === 'string' && peerKey === me))) return;
  if (typeof isOutgoingCallOrActive === 'function' && isOutgoingCallOrActive()) return;
  if ((typeof pc !== 'undefined' && pc) || (typeof groupCallId !== 'undefined' && groupCallId !== null)) return;
  hideFloatingCallPopup(false);
  const avUrl = isGroupCall
    ? _resolvePopupAvatar('group', opts.groupId, peerKey)
    : _resolvePopupAvatar('dm', peerKey, peerKey);
  const titleText = isGroupCall ? (opts.groupName || caller || 'Групповой звонок') : (caller || 'Звонок');
  const typeLabel = callType === 'video' ? 'Входящий видеозвонок...' : 'Входящий аудиозвонок...';
  const sub = isGroupCall && caller ? `${caller}: ${typeLabel}` : typeLabel;

  const stack = _getToastStack();
  const card = document.createElement('div');
  card.id = 'catty-call-toast';
  card.className = 'catty-float-toast call-toast call-shake';

  const av = document.createElement('div');
  av.className = 'catty-toast-av';
  if (avUrl && typeof mediaUrl === 'function') {
    const img = document.createElement('img');
    img.src = mediaUrl(avUrl);
    img.onerror = () => { av.textContent = _firstGlyph(titleText, 'C').toUpperCase(); };
    av.appendChild(img);
  } else {
    av.textContent = _firstGlyph(titleText, 'C').toUpperCase();
  }

  const info = document.createElement('div');
  info.className = 'catty-toast-info';
  const tt = document.createElement('div');
  tt.className = 'catty-toast-title';
  tt.textContent = titleText;
  const bd = document.createElement('div');
  bd.className = 'catty-toast-body';
  bd.textContent = sub;
  info.append(tt, bd);

  const act = document.createElement('div');
  act.className = 'catty-toast-actions';
  const rejBtn = document.createElement('button');
  rejBtn.type = 'button';
  rejBtn.className = 'catty-toast-btn rej';
  rejBtn.textContent = '✖';
  rejBtn.title = 'Отклонить';
  rejBtn.onclick = (e) => {
    e.stopPropagation();
    if (isGroupCall) {
      if (typeof dismissGroupIncomingCall === 'function') dismissGroupIncomingCall();
    } else if (typeof rejectCall === 'function') {
      rejectCall();
    }
  };
  const accBtn = document.createElement('button');
  accBtn.type = 'button';
  accBtn.className = 'catty-toast-btn acc';
  accBtn.textContent = '📞';
  accBtn.title = 'Принять';
  accBtn.onclick = (e) => {
    e.stopPropagation();
    if (isGroupCall) {
      if (typeof acceptGroupIncomingCall === 'function') acceptGroupIncomingCall();
    } else if (typeof acceptCall === 'function') {
      acceptCall();
    }
  };
  act.append(rejBtn, accBtn);

  card.append(av, info, act);
  stack.appendChild(card);

  if (document.hidden || !document.hasFocus()) {
    const osPayload = {
      kind: isGroupCall ? 'group_call' : 'call',
      title: String(titleText || 'Входящий звонок'),
      body: sub,
      avatar: avUrl || '',
      peer: isGroupCall ? '' : String(caller || ''),
      group_id: isGroupCall ? Number(opts.groupId) : null,
      call_type: callType || 'audio',
    };
    if (_isHostLocalClient() && typeof authHeaders === 'function') {
      fetch('/host/popup/show', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(osPayload),
      }).catch(() => {});
    } else if (window.CattyRemote?.localAgent?.available && window.CattyRemote.localAgent.role === 'client') {
      window.CattyRemote.localAgent.showPopup(osPayload).then((shown) => {
        if (!shown && userPrefs.desktopNotify && 'Notification' in window && Notification.permission === 'granted') {
          try { new Notification(osPayload.title, { body: osPayload.body, icon: '/favicon.ico' }); } catch (e) {}
        }
      });
    } else if (userPrefs.desktopNotify && 'Notification' in window && Notification.permission === 'granted' && !_isHostLocalClient()) {
      try { new Notification(osPayload.title, { body: osPayload.body, icon: '/favicon.ico' }); } catch (e) {}
    }
  }
}

function hideFloatingCallPopup(hideHostWin = true) {
  const existing = $('catty-call-toast');
  if (existing) existing.remove();
  if (hideHostWin) {
    if (_isHostLocalClient()) {
      const hdr = (window.CATTY_LOCAL_AGENT && window.CATTY_LOCAL_AGENT.token)
        ? { 'X-Catty-Agent-Token': window.CATTY_LOCAL_AGENT.token }
        : {};
      fetch('/host/popup/hide?force=1', { method: 'POST', headers: hdr }).catch(() => {});
    } else if (window.CattyRemote?.localAgent?.available && window.CattyRemote.localAgent.role === 'client') {
      window.CattyRemote.localAgent.hidePopup(true);
    }
  }
}

window.addEventListener('focus', () => {
  if (_isHostLocalClient()) {
    const hdr = (window.CATTY_LOCAL_AGENT && window.CATTY_LOCAL_AGENT.token)
      ? { 'X-Catty-Agent-Token': window.CATTY_LOCAL_AGENT.token }
      : {};
    fetch('/host/popup/hide', { method: 'POST', headers: hdr }).catch(() => {});
  } else if (window.CattyRemote?.localAgent?.available && window.CattyRemote.localAgent.role === 'client') {
    window.CattyRemote.localAgent.hidePopup();
  }
});

function notifyIncomingMessage(title, body, prefKey, senderName = '', kind = 'dm', targetId = '') {
  if (window.IS_CALL_WINDOW) return;
  if (userPrefs.globalDnd) return;
  if (senderName && isUserBlocked(senderName)) return;
  if (isChatMuted(prefKey)) return;
  const resolvedKind = kind || (String(prefKey || '').startsWith('grp:') ? 'group' : 'dm');
  const resolvedTarget = targetId || (resolvedKind === 'group' ? String(prefKey || '').replace(/^grp:/, '') : senderName);
  if (resolvedKind === 'group' && userPrefs.notifyGroups === false) return;
  if (resolvedKind === 'dm' && userPrefs.notifyDm === false) return;

  const inActiveCall = (typeof pc !== 'undefined' && Boolean(pc)) || (typeof groupCallId !== 'undefined' && groupCallId !== null) || Boolean(window._cattyExternalCallActive);
  if (userPrefs.dndDuringCall && inActiveCall) return;
  if (userPrefs.msgSound && typeof playMessageSound === 'function') {
    playMessageSound();
  }
  if (typeof isAppLocked !== 'undefined' && isAppLocked) return;

  const displayBody = userPrefs.hideNotifyText ? 'Новое сообщение' : String(body || '').slice(0, 120);
  const avUrl = _resolvePopupAvatar(resolvedKind, resolvedTarget, senderName);
  const unfocused = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus());

  showFloatingMsgToast({
    title,
    body: displayBody,
    avatar: avUrl,
    kind: resolvedKind,
    targetId: resolvedTarget,
  });

  if (unfocused) {
    const showWebNotify = () => {
      if (userPrefs.desktopNotify && 'Notification' in window && Notification.permission === 'granted' && !_isHostLocalClient()) {
        try {
          new Notification(title, { body: displayBody, icon: '/favicon.ico' });
        } catch (e) {}
      }
    };
    const osPayload = {
      kind: 'message',
      title: String(title || 'Catty'),
      body: displayBody,
      avatar: avUrl || '',
      peer: resolvedKind === 'dm' ? String(resolvedTarget || '') : '',
      group_id: resolvedKind === 'group' && resolvedTarget ? Number(resolvedTarget) : null,
    };
    if (_isHostLocalClient() && typeof authHeaders === 'function') {
      fetch('/host/popup/show', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(osPayload),
      }).catch(() => {});
    } else if (window.CattyRemote?.localAgent?.available && window.CattyRemote.localAgent.role === 'client') {
      window.CattyRemote.localAgent.showPopup(osPayload).then((shown) => {
        if (!shown) showWebNotify();
      });
    } else {
      showWebNotify();
    }
  }
}

// --- PIN LOCK SCREEN ---
function updatePinHeaderBtn() {
  const has = typeof cattyPin !== 'undefined' && cattyPin.hasPin();
  const lockNowBtn = $('settings-lock-now-btn');
  if (lockNowBtn) lockNowBtn.style.display = has ? 'inline-flex' : 'none';
}

function checkInitialPinLock() {
  updatePinHeaderBtn();
  if (typeof cattyPin !== 'undefined' && cattyPin.hasPin()) {
    lockAppNow(true);
  }
  startIdleLockWatcher();
}

function lockAppNow(forceShow = false) {
  if (typeof cattyPin === 'undefined' || !cattyPin.hasPin()) {
    if (!forceShow) openSettingsModal('security', 'lock');
    return;
  }
  isAppLocked = true;
  if (typeof hideFloatingCallPopup === 'function') hideFloatingCallPopup(true);
  try {
    document.querySelectorAll('#catty-toast-stack .catty-float-toast').forEach((el) => el.remove());
  } catch (e) {}
  const scr = $('pin-lock-screen');
  if (!scr) return;
  $('pin-lock-user').textContent = me ? `Аккаунт: ${me}` : 'Catty Messenger';
  $('pin-unlock-input').value = '';
  $('pin-lock-err').textContent = '';
  scr.style.display = 'flex';
  setTimeout(() => $('pin-unlock-input').focus(), 40);
}

async function unlockWithPin() {
  const val = ($('pin-unlock-input').value || '').trim();
  if (!val) {
    $('pin-lock-err').textContent = 'Введите ПИН-код';
    return;
  }
  const ok = await cattyPin.verifyPin(val);
  if (ok) {
    isAppLocked = false;
    $('pin-lock-screen').style.display = 'none';
    $('pin-unlock-input').value = '';
    $('pin-lock-err').textContent = '';
    resetIdleLockTimer();
  } else {
    $('pin-lock-err').textContent = 'Неверный ПИН-код';
    $('pin-unlock-input').value = '';
    $('pin-unlock-input').focus();
  }
}

function resetIdleLockTimer() {
  if (idleLockTimer) {
    clearTimeout(idleLockTimer);
    idleLockTimer = null;
  }
  if (isAppLocked || typeof cattyPin === 'undefined' || !cattyPin.hasPin()) return;
  const mins = cattyPin.getAutoLockMinutes();
  if (mins > 0) {
    idleLockTimer = setTimeout(() => lockAppNow(true), mins * 60 * 1000);
  }
}

function startIdleLockWatcher() {
  ['mousemove', 'keydown', 'click'].forEach((ev) => {
    document.addEventListener(ev, resetIdleLockTimer, { passive: true });
  });
  resetIdleLockTimer();
}

// --- STUDIO MODAL (Темы и Обои) ---
const ACCENT_PRESETS = ['', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#ef4444'];

function openStudioModal(tab = 'themes') {
  $('studio-modal').style.display = 'flex';
  switchStudioTab(tab === 'wallpapers' ? 'wallpapers' : 'themes');
}

function closeStudioModal() {
  $('studio-modal').style.display = 'none';
}

function switchStudioTab(tab) {
  studioTab = tab === 'wallpapers' ? 'wallpapers' : 'themes';
  document.querySelectorAll('.studio-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === studioTab);
  });
  ['themes', 'wallpapers'].forEach((t) => {
    const p = $(`studio-panel-${t}`);
    if (p) p.style.display = t === studioTab ? 'flex' : 'none';
  });
  if (studioTab === 'themes') renderStudioThemes();
  if (studioTab === 'wallpapers') renderStudioWallpapers();
}

function renderStudioThemes() {
  const cfg = getAppearanceConfig();
  const grid = $('studio-themes-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const [key, theme] of Object.entries(CATTY_THEMES)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card' + (cfg.theme === key ? ' active' : '');
    card.onclick = () => {
      const c = getAppearanceConfig();
      c.theme = key;
      saveAppearanceConfig(c);
      applyAppearance(c);
      renderStudioThemes();
    };
    const sw = document.createElement('div');
    sw.className = 'theme-swatches';
    [theme.vars['--bg-canvas'], theme.vars['--bg-sidebar'], theme.vars['--accent'], theme.vars['--bubble-peer']].forEach((col) => {
      const d = document.createElement('div');
      d.className = 'theme-swatch';
      d.style.background = col;
      sw.appendChild(d);
    });
    const title = document.createElement('div');
    title.style.fontWeight = '700';
    title.style.fontSize = '13px';
    title.style.color = 'var(--text-primary)';
    title.textContent = theme.name;
    card.append(sw, title);
    grid.appendChild(card);
  }

  const accRow = $('studio-accents-row');
  if (!accRow) return;
  accRow.innerHTML = '';
  ACCENT_PRESETS.forEach((col) => {
    const dot = document.createElement('div');
    dot.className = 'accent-dot' + (cfg.accent === col ? ' active' : '');
    dot.style.background = col || 'linear-gradient(135deg,#3b82f6,#10b981)';
    dot.title = col ? col : 'Акцент темы по умолчанию';
    dot.onclick = () => {
      const c = getAppearanceConfig();
      c.accent = col;
      saveAppearanceConfig(c);
      applyAppearance(c);
      renderStudioThemes();
    };
    accRow.appendChild(dot);
  });

  syncStudioScaleControls(cfg);
}

function syncStudioScaleControls(cfgInput) {
  const cfg = cfgInput || getAppearanceConfig();
  if ($('studio-font-scale')) {
    $('studio-font-scale').value = String(cfg.fontScale);
    $('studio-font-scale-val').textContent = `${cfg.fontScale}%`;
  }
  if ($('studio-chat-font')) {
    $('studio-chat-font').value = String(cfg.chatFontSize);
    $('studio-chat-font-val').textContent = `${cfg.chatFontSize} px`;
  }
  if ($('studio-sidebar-width')) {
    $('studio-sidebar-width').value = String(cfg.sidebarWidth);
    $('studio-sidebar-width-val').textContent = `${cfg.sidebarWidth} px`;
  }
  document.querySelectorAll('.scale-preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.scale) === cfg.fontScale);
  });
}

function updateStudioFontScale(val) {
  const num = Math.max(85, Math.min(160, parseInt(val, 10) || 100));
  const c = getAppearanceConfig();
  c.fontScale = num;
  saveAppearanceConfig(c);
  applyAppearance(c);
  syncStudioScaleControls(c);
}

function applyScalePreset(pct) {
  const num = Math.max(85, Math.min(160, parseInt(pct, 10) || 100));
  const c = getAppearanceConfig();
  c.fontScale = num;
  c.chatFontSize = Math.max(13, Math.min(24, Math.round(15 * (num / 100))));
  c.sidebarWidth = Math.max(280, Math.min(460, Math.round(320 * (1 + (num - 100) * 0.0045))));
  saveAppearanceConfig(c);
  applyAppearance(c);
  syncStudioScaleControls(c);
}

function updateStudioChatFont(val) {
  const num = Math.max(13, Math.min(24, parseInt(val, 10) || 15));
  const c = getAppearanceConfig();
  c.chatFontSize = num;
  saveAppearanceConfig(c);
  applyAppearance(c);
  syncStudioScaleControls(c);
}

function updateStudioSidebarWidth(val) {
  const num = Math.max(270, Math.min(480, parseInt(val, 10) || 320));
  const c = getAppearanceConfig();
  c.sidebarWidth = num;
  saveAppearanceConfig(c);
  applyAppearance(c);
  syncStudioScaleControls(c);
}

function renderStudioWallpapers() {
  const cfg = getAppearanceConfig();
  const grid = $('studio-wallpapers-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const [key, wp] of Object.entries(CATTY_WALLPAPERS)) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card' + (cfg.wallpaper === key ? ' active' : '');
    card.onclick = () => {
      const c = getAppearanceConfig();
      c.wallpaper = key;
      saveAppearanceConfig(c);
      applyAppearance(c);
      renderStudioWallpapers();
    };
    const prev = document.createElement('div');
    prev.style.height = '44px';
    prev.style.borderRadius = '8px';
    prev.style.border = '1px solid var(--border-hairline)';
    prev.style.backgroundColor = 'var(--bg-canvas)';
    if (wp.css !== 'none') {
      prev.style.backgroundImage = wp.css;
      prev.style.backgroundSize = wp.size || 'auto';
    }
    const lbl = document.createElement('div');
    lbl.style.fontWeight = '600';
    lbl.style.fontSize = '12px';
    lbl.style.color = 'var(--text-primary)';
    lbl.textContent = wp.name;
    card.append(prev, lbl);
    grid.appendChild(card);
  }

  if (cfg.customWallpaper) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'theme-card' + (cfg.wallpaper === 'custom' ? ' active' : '');
    card.onclick = () => {
      const c = getAppearanceConfig();
      c.wallpaper = 'custom';
      saveAppearanceConfig(c);
      applyAppearance(c);
      renderStudioWallpapers();
    };
    const prev = document.createElement('div');
    prev.style.height = '44px';
    prev.style.borderRadius = '8px';
    prev.style.backgroundImage = `url("${cfg.customWallpaper}")`;
    prev.style.backgroundSize = 'cover';
    prev.style.backgroundPosition = 'center';
    const lbl = document.createElement('div');
    lbl.style.fontWeight = '600';
    lbl.style.fontSize = '12px';
    lbl.style.color = 'var(--text-primary)';
    lbl.textContent = 'Своё фото';
    card.append(prev, lbl);
    grid.appendChild(card);
  }

  const dim = $('studio-wp-dim');
  if (dim) {
    dim.value = cfg.wallpaperDim;
    $('studio-wp-dim-val').textContent = `${cfg.wallpaperDim}%`;
  }
}

function updateWallpaperDim(val) {
  const num = parseInt(val, 10) || 0;
  $('studio-wp-dim-val').textContent = `${num}%`;
  const c = getAppearanceConfig();
  c.wallpaperDim = num;
  saveAppearanceConfig(c);
  applyAppearance(c);
}

function handleWallpaperUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  input.value = '';
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1440;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        const scale = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      const c = getAppearanceConfig();
      c.customWallpaper = dataUrl;
      c.wallpaper = 'custom';
      saveAppearanceConfig(c);
      applyAppearance(c);
      renderStudioWallpapers();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// --- SETTINGS MODAL (5 вкладок + подвкладки) ---
let settingsTab = 'account';
const settingsSubtabs = {
  account: 'profile',
  notifications: 'general',
  data: 'autodownload',
  keys: 'send',
  security: 'lock',
};

let settingsMicTestStream = null;
let settingsMicTestCtx = null;
let settingsMicTestAnalyser = null;
let settingsMicTestTimer = null;

function stopSettingsMicTest() {
  if (settingsMicTestTimer) {
    clearInterval(settingsMicTestTimer);
    settingsMicTestTimer = null;
  }
  if (settingsMicTestStream) {
    settingsMicTestStream.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    settingsMicTestStream = null;
  }
  if (settingsMicTestCtx) {
    try { settingsMicTestCtx.close(); } catch (e) {}
    settingsMicTestCtx = null;
  }
  settingsMicTestAnalyser = null;
  if ($('settings-mic-vu-fill')) $('settings-mic-vu-fill').style.width = '0%';
  if ($('settings-mic-test-btn')) $('settings-mic-test-btn').textContent = '🎙️ Проверить мик.';
}

async function toggleSettingsMicTest() {
  if (settingsMicTestStream) {
    stopSettingsMicTest();
    return;
  }
  const btn = $('settings-mic-test-btn');
  try {
    settingsMicTestStream = await acquirePreferredAudioStream();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    settingsMicTestCtx = new Ctx();
    const src = settingsMicTestCtx.createMediaStreamSource(settingsMicTestStream);
    settingsMicTestAnalyser = settingsMicTestCtx.createAnalyser();
    settingsMicTestAnalyser.fftSize = 256;
    src.connect(settingsMicTestAnalyser);
    const data = new Uint8Array(settingsMicTestAnalyser.frequencyBinCount);
    if (btn) btn.textContent = '⏹ Остановить';
    settingsMicTestTimer = setInterval(() => {
      if (!settingsMicTestAnalyser) return;
      settingsMicTestAnalyser.getByteTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) {
        const v = Math.abs(data[i] - 128) / 128;
        if (v > peak) peak = v;
      }
      const pct = Math.min(100, Math.round(peak * 220));
      if ($('settings-mic-vu-fill')) $('settings-mic-vu-fill').style.width = `${pct}%`;
    }, 60);
  } catch (e) {
    stopSettingsMicTest();
    showCustomAlert('Микрофон', 'Не удалось получить доступ к микрофону. Проверьте выбранное устройство.');
  }
}

function openSettingsModal(tab = 'account', subtab = null) {
  const modal = $('settings-modal');
  if (!modal) return;
  modal.style.display = 'flex';
  switchSettingsTab(tab, subtab);
}

function closeSettingsModal() {
  stopHotkeyCapture();
  stopSettingsMicTest();
  if (typeof stopCattyTone === 'function') stopCattyTone();
  const modal = $('settings-modal');
  if (modal) modal.style.display = 'none';
}

function switchSettingsTab(tab, subtab = null) {
  stopHotkeyCapture();
  if (!settingsSubtabs[tab]) tab = 'account';
  settingsTab = tab;
  if (subtab) settingsSubtabs[tab] = subtab;
  if (tab !== 'data' || settingsSubtabs.data !== 'devices') stopSettingsMicTest();

  document.querySelectorAll('.settings-top-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  ['account', 'notifications', 'data', 'keys', 'security'].forEach((t) => {
    const p = $(`settings-panel-${t}`);
    if (p) p.style.display = t === tab ? 'flex' : 'none';
  });
  switchSettingsSubtab(tab, settingsSubtabs[tab]);
}

function switchSettingsSubtab(tab, subtab) {
  stopHotkeyCapture();
  settingsSubtabs[tab] = subtab;
  if (tab !== 'data' || subtab !== 'devices') stopSettingsMicTest();
  const panel = $(`settings-panel-${tab}`);
  if (!panel) return;
  panel.querySelectorAll('.settings-subtab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.subtab === subtab);
  });
  panel.querySelectorAll('.settings-subpanel').forEach((sp) => {
    sp.style.display = sp.dataset.subpanel === subtab ? 'flex' : 'none';
  });
  renderSettingsView();
}

function renderSettingsView() {
  // Общие уведомления
  if ($('pref-global-dnd')) $('pref-global-dnd').checked = Boolean(userPrefs.globalDnd);
  updateGlobalDndUI();
  if ($('pref-msg-sound')) $('pref-msg-sound').checked = userPrefs.msgSound;
  if ($('pref-desktop-notify')) $('pref-desktop-notify').checked = userPrefs.desktopNotify;
  if ($('pref-notify-dm')) $('pref-notify-dm').checked = userPrefs.notifyDm !== false;
  if ($('pref-notify-groups')) $('pref-notify-groups').checked = userPrefs.notifyGroups !== false;
  if ($('pref-call-timeout')) $('pref-call-timeout').value = String(typeof userPrefs.callTimeoutSec === 'number' ? userPrefs.callTimeoutSec : 30);
  if ($('pref-dnd-call')) $('pref-dnd-call').checked = Boolean(userPrefs.dndDuringCall);
  if ($('pref-hide-notify-text')) $('pref-hide-notify-text').checked = Boolean(userPrefs.hideNotifyText);
  if ($('pref-separate-call-win')) $('pref-separate-call-win').checked = userPrefs.separateCallWindow !== false;
  if ($('pref-release-devices-hangup')) $('pref-release-devices-hangup').checked = userPrefs.releaseDevicesOnEndCall !== false;

  // Автозагрузка
  const ad = userPrefs.autoDownload || {};
  if ($('pref-ad-photo')) $('pref-ad-photo').checked = ad.photo !== false;
  if ($('pref-ad-video')) $('pref-ad-video').checked = Boolean(ad.video);
  if ($('pref-ad-audio')) $('pref-ad-audio').checked = Boolean(ad.audio);
  if ($('pref-ad-files')) $('pref-ad-files').checked = Boolean(ad.files);
  if ($('pref-ad-exe')) {
    $('pref-ad-exe').checked = Boolean(ad.exe);
    $('pref-ad-exe').disabled = !Boolean(ad.files);
  }
  if ($('pref-ad-maxmb')) $('pref-ad-maxmb').value = String(typeof ad.maxMb === 'number' ? ad.maxMb : 25);

  // Политика сохранения
  const sp = userPrefs.savePolicy || DEFAULT_SAVE_POLICY;
  if ($('pref-save-all')) $('pref-save-all').checked = sp.saveAll !== false;
  if ($('pref-save-appearance')) {
    $('pref-save-appearance').checked = sp.appearance !== false;
    $('pref-save-appearance').disabled = Boolean(sp.saveAll);
  }
  if ($('pref-save-calls')) {
    $('pref-save-calls').checked = sp.calls !== false;
    $('pref-save-calls').disabled = Boolean(sp.saveAll);
  }
  if ($('pref-save-notifications')) {
    $('pref-save-notifications').checked = sp.notifications !== false;
    $('pref-save-notifications').disabled = Boolean(sp.saveAll);
  }
  if ($('pref-save-chats')) {
    $('pref-save-chats').checked = sp.chats !== false;
    $('pref-save-chats').disabled = Boolean(sp.saveAll);
  }

  // Клавиши
  userPrefs.hotkeys = _normalizeHotkeys(userPrefs.hotkeys);
  renderHotkeyControls();
  syncHotkeyDynamicLabels();

  // ПИН-код и скрытые контакты
  const hasPin = typeof cattyPin !== 'undefined' && cattyPin.hasPin();
  if ($('settings-pin-status')) $('settings-pin-status').textContent = hasPin ? '🔒 ПИН-код активен' : '🔓 ПИН-код не задан';
  if ($('settings-pin-disable-btn')) $('settings-pin-disable-btn').style.display = hasPin ? 'inline-block' : 'none';
  if ($('settings-lock-now-btn')) $('settings-lock-now-btn').style.display = hasPin ? 'inline-flex' : 'none';
  if ($('settings-autolock-select')) $('settings-autolock-select').value = String(hasPin ? cattyPin.getAutoLockMinutes() : 0);
  if ($('settings-pin-input')) $('settings-pin-input').value = '';
  if ($('settings-key-rotate-hours')) $('settings-key-rotate-hours').value = String([1, 2, 4, 12].includes(Number(userPrefs.keyRotateHours)) ? Number(userPrefs.keyRotateHours) : 4);
  if ($('pref-auto-accept-peer-keys')) $('pref-auto-accept-peer-keys').checked = Boolean(userPrefs.autoAcceptPeerKeys);

  const hiddenWrap = $('settings-hidden-contacts-wrap');
  if (hiddenWrap) {
    if (userPrefs.hiddenContacts.size > 0) {
      hiddenWrap.style.display = 'flex';
      if ($('settings-hidden-count')) $('settings-hidden-count').textContent = String(userPrefs.hiddenContacts.size);
    } else {
      hiddenWrap.style.display = 'none';
    }
  }

  if (settingsTab === 'notifications' && settingsSubtabs.notifications === 'ringtones') {
    renderSettingsRingtones();
  }
  if (settingsTab === 'data' && settingsSubtabs.data === 'devices') {
    renderSettingsDevices();
  }
  if (settingsTab === 'data' && settingsSubtabs.data === 'storage') {
    refreshSettingsStorageStats();
  }
  if (settingsTab === 'security' && settingsSubtabs.security === 'keys') {
    refreshSettingsKeyStatus();
  }
  if (settingsTab === 'security' && settingsSubtabs.security === 'blacklist') {
    renderSettingsBlacklist();
  }
  if (settingsTab === 'account') {
    renderAccountSettingsTab();
    loadAccountInactivityPolicy();
    if (typeof updateDeleteAccountPromptUI === 'function') updateDeleteAccountPromptUI();
  }
}

function _syncRingtonePlayButtons(activeInfo) {
  document.querySelectorAll('.ringtone-play-btn[data-tone-kind][data-tone-key]').forEach((btn) => {
    const isPlaying = Boolean(
      activeInfo &&
      activeInfo.kind === btn.dataset.toneKind &&
      activeInfo.preset === btn.dataset.toneKey
    );
    btn.classList.toggle('playing', isPlaying);
    btn.textContent = isPlaying ? '⏹' : '▶';
    btn.title = isPlaying ? 'Остановить' : 'Прослушать';
  });
}
window.onCattyToneStateChange = _syncRingtonePlayButtons;

let _ringtoneCategory = 'classic';
function switchRingtoneCategory(cat) {
  _ringtoneCategory = cat === 'holiday' ? 'holiday' : 'classic';
  document.querySelectorAll('.v27-tone-cat-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.cat === _ringtoneCategory);
  });
  renderSettingsRingtones();
}
window.switchRingtoneCategory = switchRingtoneCategory;

async function renderSettingsRingtones() {
  const renderKind = async (kind, gridId, bank, rawPreset, customNameId) => {
    const grid = $(gridId);
    if (!grid) return;
    const currentPreset = (rawPreset === 'custom' || bank[rawPreset]) ? rawPreset : 'classic';
    grid.innerHTML = '';
    for (const [key, item] of Object.entries(bank)) {
      const itemCat = item.category === 'holiday' ? 'holiday' : 'classic';
      if (itemCat !== _ringtoneCategory) continue;
      const card = document.createElement('div');
      card.className = 'ringtone-card' + (currentPreset === key ? ' active' : '');
      card.onclick = () => selectRingtonePreset(kind, key);

      const info = document.createElement('div');
      info.className = 'ringtone-card-info';
      const nm = document.createElement('div');
      nm.className = 'ringtone-card-name';
      nm.textContent = (currentPreset === key ? '✓ ' : '') + item.name;
      const ds = document.createElement('div');
      ds.className = 'ringtone-card-desc';
      ds.textContent = item.desc;
      info.append(nm, ds);

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'ringtone-play-btn';
      playBtn.dataset.toneKind = kind;
      playBtn.dataset.toneKey = key;
      playBtn.title = 'Прослушать';
      playBtn.textContent = '▶';
      playBtn.onclick = (ev) => {
        ev.stopPropagation();
        if (typeof toggleCattyTone === 'function') toggleCattyTone(kind, key);
        else if (typeof playCattyTone === 'function') playCattyTone(kind, key);
      };

      card.append(info, playBtn);
      grid.appendChild(card);
    }

    const customRec = typeof cattyRingtoneDB !== 'undefined' ? await cattyRingtoneDB.getTone(kind) : null;
    if ($(customNameId)) {
      $(customNameId).textContent = customRec
        ? `Загружен: ${customRec.name} (${(customRec.size / (1024 * 1024)).toFixed(2)} МБ)`
        : 'Свой файл не загружен (MP3, WAV, OGG, WebM до 25 МБ)';
    }
    const delBtn = $(kind === 'call' ? 'settings-call-tone-del' : 'settings-msg-tone-del');
    if (delBtn) delBtn.style.display = customRec ? 'inline-flex' : 'none';

    if (customRec) {
      const card = document.createElement('div');
      card.className = 'ringtone-card' + (currentPreset === 'custom' ? ' active' : '');
      card.onclick = () => selectRingtonePreset(kind, 'custom');

      const info = document.createElement('div');
      info.className = 'ringtone-card-info';
      const nm = document.createElement('div');
      nm.className = 'ringtone-card-name';
      nm.textContent = (currentPreset === 'custom' ? '✓ ' : '') + 'Свой звук';
      const ds = document.createElement('div');
      ds.className = 'ringtone-card-desc';
      ds.textContent = customRec.name;
      info.append(nm, ds);

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'ringtone-play-btn';
      playBtn.dataset.toneKind = kind;
      playBtn.dataset.toneKey = 'custom';
      playBtn.title = 'Прослушать свой звук';
      playBtn.textContent = '▶';
      playBtn.onclick = (ev) => {
        ev.stopPropagation();
        if (typeof toggleCattyTone === 'function') toggleCattyTone(kind, 'custom');
        else if (typeof playCattyTone === 'function') playCattyTone(kind, 'custom');
      };

      card.append(info, playBtn);
      grid.appendChild(card);
    }
  };

  const msgVol = typeof userPrefs.msgVolume === 'number' ? userPrefs.msgVolume : 100;
  const callVol = typeof userPrefs.callVolume === 'number' ? userPrefs.callVolume : 100;
  if ($('pref-msg-volume')) $('pref-msg-volume').value = String(msgVol);
  if ($('pref-msg-volume-val')) $('pref-msg-volume-val').textContent = `${msgVol}%`;
  if ($('pref-call-volume')) $('pref-call-volume').value = String(callVol);
  if ($('pref-call-volume-val')) $('pref-call-volume-val').textContent = `${callVol}%`;

  if (typeof CATTY_MSG_TONES !== 'undefined') {
    await renderKind('msg', 'settings-msg-ringtones', CATTY_MSG_TONES, userPrefs.msgSoundPreset, 'settings-msg-custom-info');
  }
  if (typeof CATTY_CALL_TONES !== 'undefined') {
    await renderKind('call', 'settings-call-ringtones', CATTY_CALL_TONES, userPrefs.callRingtonePreset, 'settings-call-custom-info');
  }
  _syncRingtonePlayButtons(typeof getActiveCattyTone === 'function' ? getActiveCattyTone() : null);
}

function onToneVolumeChange(kind, val, playTest = false) {
  const num = Math.max(0, Math.min(250, Math.round(Number(val) || 0)));
  if (kind === 'call') {
    userPrefs.callVolume = num;
    cattySetScopedItem('catty_call_volume', String(num), 'notifications');
    if ($('pref-call-volume-val')) $('pref-call-volume-val').textContent = `${num}%`;
  } else {
    userPrefs.msgVolume = num;
    cattySetScopedItem('catty_msg_volume', String(num), 'notifications');
    if ($('pref-msg-volume-val')) $('pref-msg-volume-val').textContent = `${num}%`;
  }
  if (typeof setActiveCattyToneVolume === 'function') setActiveCattyToneVolume(kind, num);
  saveUserPrefs();
  if (playTest && num > 0 && typeof playCattyTone === 'function') {
    playCattyTone(kind);
  }
}

function selectRingtonePreset(kind, preset) {
  const alreadySelected = (kind === 'call' ? userPrefs.callRingtonePreset : userPrefs.msgSoundPreset) === preset;
  if (alreadySelected && typeof isCattyTonePlaying === 'function' && isCattyTonePlaying(kind, preset)) {
    if (typeof stopCattyTone === 'function') stopCattyTone();
    return;
  }
  if (kind === 'call') userPrefs.callRingtonePreset = preset;
  else userPrefs.msgSoundPreset = preset;
  saveUserPrefs();
  renderSettingsRingtones();
  if (typeof playCattyTone === 'function') playCattyTone(kind, preset);
}

async function handleCustomRingtoneUpload(kind, input) {
  const file = input && input.files && input.files[0];
  if (input) input.value = '';
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) {
    return showCustomAlert('Слишком большой файл', 'Максимальный размер рингтона — 25 МБ.');
  }
  if (file.type && !file.type.startsWith('audio/') && !file.type.startsWith('video/webm')) {
    return showCustomAlert('Формат', 'Выберите аудиофайл (MP3, WAV, OGG, M4A, WebM).');
  }
  try {
    const rec = await cattyRingtoneDB.saveTone(kind, file);
    if (kind === 'call') {
      userPrefs.callCustomName = rec.name;
      userPrefs.callRingtonePreset = 'custom';
    } else {
      userPrefs.msgCustomName = rec.name;
      userPrefs.msgSoundPreset = 'custom';
    }
    saveUserPrefs();
    await renderSettingsRingtones();
    if (typeof playCattyTone === 'function') playCattyTone(kind, 'custom');
  } catch (e) {
    showCustomAlert('Ошибка', e.message || 'Не удалось сохранить рингтон');
  }
}

async function deleteCustomRingtone(kind) {
  if (typeof stopCattyTone === 'function') stopCattyTone();
  if (typeof cattyRingtoneDB !== 'undefined') await cattyRingtoneDB.deleteTone(kind);
  if (kind === 'call') {
    userPrefs.callCustomName = '';
    if (userPrefs.callRingtonePreset === 'custom') userPrefs.callRingtonePreset = 'classic';
  } else {
    userPrefs.msgCustomName = '';
    if (userPrefs.msgSoundPreset === 'custom') userPrefs.msgSoundPreset = 'classic';
  }
  saveUserPrefs();
  renderSettingsRingtones();
}

async function renderSettingsDevices() {
  const micSel = $('settings-mic-select');
  const camSel = $('settings-cam-select');
  const spkSel = $('settings-speaker-select');
  if (!micSel || !camSel || !spkSel || !navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const curMic = (typeof currentMicId !== 'undefined' && currentMicId) || cattyGetScopedItem('catty_mic_id') || '';
    const curCam = (typeof currentCamId !== 'undefined' && currentCamId) || cattyGetScopedItem('catty_cam_id') || '';
    const curSpk = (typeof selectedSpeakerId !== 'undefined' && selectedSpeakerId) || cattyGetScopedItem('catty_speaker_id') || '';

    micSel.innerHTML = "<option value=''>По умолчанию (Системный)</option>";
    devs.filter((d) => d.kind === 'audioinput').forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `Микрофон ${i + 1}`;
      if (curMic && d.deviceId === curMic) o.selected = true;
      micSel.appendChild(o);
    });

    camSel.innerHTML = "<option value=''>По умолчанию (Системная)</option>";
    devs.filter((d) => d.kind === 'videoinput').forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `Камера ${i + 1}`;
      if (curCam && d.deviceId === curCam) o.selected = true;
      camSel.appendChild(o);
    });

    spkSel.innerHTML = "<option value=''>По умолчанию (Системные динамики)</option>";
    devs.filter((d) => d.kind === 'audiooutput').forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || `Динамик ${i + 1}`;
      if (curSpk && d.deviceId === curSpk) o.selected = true;
      spkSel.appendChild(o);
    });
  } catch (e) {}
}

async function requestDevicePermissionsForSettings() {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }).catch(async () => navigator.mediaDevices.getUserMedia({ audio: true }));
    if (s) s.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
  } catch (e) {}
  await renderSettingsDevices();
}

async function onSettingsDevicePinChange(kind, deviceId) {
  const val = deviceId || '';
  if (kind === 'audio') {
    if (typeof currentMicId !== 'undefined') currentMicId = val || null;
    cattySetScopedItem('catty_mic_id', val, 'calls');
    if (typeof switchDevice === 'function' && ((typeof pc !== 'undefined' && pc) || (typeof groupCallId !== 'undefined' && groupCallId !== null))) {
      await switchDevice('audio', val).catch(() => {});
    }
  } else if (kind === 'video') {
    if (typeof currentCamId !== 'undefined') currentCamId = val || null;
    cattySetScopedItem('catty_cam_id', val, 'calls');
    if (typeof switchDevice === 'function' && ((typeof pc !== 'undefined' && pc) || (typeof groupCallId !== 'undefined' && groupCallId !== null))) {
      await switchDevice('video', val).catch(() => {});
    }
  } else if (kind === 'speaker') {
    if (typeof selectedSpeakerId !== 'undefined') selectedSpeakerId = val || null;
    cattySetScopedItem('catty_speaker_id', val, 'calls');
    if ($('speaker-select')) {
      $('speaker-select').value = val;
      $('speaker-select').dispatchEvent(new Event('change'));
    }
  }
  if (window.shouldSaveSettingsCategory('calls') && typeof scheduleSettingsSync === 'function') {
    scheduleSettingsSync();
  }
}

function saveSavePolicyPrefs(fromAllToggle = false) {
  const sp = userPrefs.savePolicy || { ...DEFAULT_SAVE_POLICY };
  if (fromAllToggle && $('pref-save-all')) {
    sp.saveAll = $('pref-save-all').checked;
  } else {
    sp.saveAll = $('pref-save-all') ? $('pref-save-all').checked : true;
    sp.appearance = $('pref-save-appearance') ? $('pref-save-appearance').checked : true;
    sp.calls = $('pref-save-calls') ? $('pref-save-calls').checked : true;
    sp.notifications = $('pref-save-notifications') ? $('pref-save-notifications').checked : true;
    sp.chats = $('pref-save-chats') ? $('pref-save-chats').checked : true;
  }
  userPrefs.savePolicy = sp;
  saveUserPrefs({ forceSave: true });
  renderSettingsView();
}

async function refreshSettingsStorageStats() {
  const el = $('settings-storage-stats');
  if (el) {
    let lsBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || '';
        lsBytes += (k.length + v.length) * 2;
      }
    } catch (e) {}
    let toneBytes = 0;
    if (typeof cattyRingtoneDB !== 'undefined') {
      toneBytes = await cattyRingtoneDB.getTotalBytes().catch(() => 0);
    }
    const totalBytes = lsBytes + toneBytes;
    const fmt = (b) => b >= 1024 * 1024 ? `${(b / (1024 * 1024)).toFixed(2)} МБ` : `${Math.max(1, Math.round(b / 1024))} КБ`;
    el.textContent = `Настройки и кэш: ${fmt(lsBytes)} · Свои рингтоны: ${fmt(toneBytes)} · Всего: ${fmt(totalBytes)}`;
  }
  const pathBox = $('settings-local-data-path');
  const openBtn = $('settings-open-folder-btn');
  if (pathBox && typeof authHeaders === 'function') {
    try {
      const res = await fetch('/system/storage_info', { headers: authHeaders() });
      if (res.ok) {
        const info = await res.json();
        pathBox.textContent = info.app_data || 'Local Data';
        if (openBtn) openBtn.style.display = (info.is_host_pc && _isHostLocalClient()) ? 'inline-flex' : 'none';
      } else {
        pathBox.textContent = 'Не удалось определить (сервер Хоста не отвечает)';
        if (openBtn) openBtn.style.display = 'none';
      }
    } catch (e) {
      pathBox.textContent = 'Сервер Хоста не в сети — путь появится после подключения';
      if (openBtn) openBtn.style.display = 'none';
    }
  }
}

async function copyLocalDataPath() {
  const pathBox = $('settings-local-data-path');
  const txt = pathBox ? (pathBox.textContent || '').trim() : '';
  if (!txt) return;
  try {
    await navigator.clipboard.writeText(txt);
    showCustomAlert('Скопировано', `Путь скопирован:\n${txt}`);
  } catch (e) {}
}

async function openLocalDataFolder() {
  try {
    const res = await fetch('/host/open_data_dir', { method: 'POST', headers: authHeaders() });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showCustomAlert('Ошибка', err.detail || 'Доступно только Хосту на этом ПК');
    }
  } catch (e) {}
}

function clearLocalClientCache() {
  try {
    localStorage.removeItem(cattyScopedKey('catty_avatars'));
    localStorage.removeItem('catty_avatars');
    if (typeof userAvatars !== 'undefined') userAvatars = {};
    if (typeof updateAvatarUI === 'function') updateAvatarUI();
    if (typeof renderUsers === 'function') renderUsers();
    refreshSettingsStorageStats();
    showCustomAlert('Готово', 'Локальный кэш аватаров и превью очищен.');
  } catch (e) {}
}

function resetAllLocalPrefsNow() {
  showCustomConfirm('Сброс настроек', 'Сбросить локальные настройки оформления, горячих клавиш, звонков и уведомлений?', () => {
    try {
      const keepMe = localStorage.getItem('catty_me');
      const keepTok = localStorage.getItem('catty_token');
      const pkToClear = _prefsKey();
      const appKeyToClear = typeof _appearanceStorageKey === 'function' ? _appearanceStorageKey() : 'catty_appearance';
      localStorage.removeItem(pkToClear);
      localStorage.removeItem(appKeyToClear);
      localStorage.removeItem('catty_appearance');
      if (typeof cattyVaultRemove === 'function') {
        cattyVaultRemove(pkToClear);
        cattyVaultRemove(appKeyToClear);
      }
      const scopedOrLegacy = [
        'catty_recent_emojis',
        'catty_noise_mode',
        'catty_manual_noise_aggr',
        'catty_input_gain',
        'catty_output_volume',
        'catty_video_quality',
        'catty_screen_quality',
        'catty_audio_quality',
        'catty_screen_audio_aec',
        'catty_speaker_id',
        'catty_mic_id',
        'catty_cam_id',
        'catty_msg_volume',
        'catty_call_volume',
        'catty_audio_updated',
      ];
      scopedOrLegacy.forEach((base) => {
        localStorage.removeItem(cattyScopedKey(base));
        localStorage.removeItem(base);
      });
      if (typeof window.resetCattyCamFxPrefs === 'function') window.resetCattyCamFxPrefs();
      if (keepMe) localStorage.setItem('catty_me', keepMe);
      if (keepTok) localStorage.setItem('catty_token', keepTok);

      userPrefs = {
        archived: new Set(),
        muted: new Set(),
        mutedUntil: {},
        pinned: new Set(),
        hiddenContacts: new Set(),
        blockedUsers: new Set(),
        msgSound: true,
        desktopNotify: false,
        notifyDm: true,
        notifyGroups: true,
        callTimeoutSec: 30,
        dndDuringCall: false,
        globalDnd: false,
        hideNotifyText: false,
        separateCallWindow: true,
        releaseDevicesOnEndCall: true,
        msgSoundPreset: 'classic',
        callRingtonePreset: 'classic',
        msgCustomName: '',
        callCustomName: '',
        msgVolume: 100,
        callVolume: 100,
        autoUpdate: false,
        autoMinimizeHost: false,
        keyRotateHours: 4,
        autoAcceptPeerKeys: false,
        updatedAt: Date.now(),
        savePolicy: { ...DEFAULT_SAVE_POLICY },
        hotkeys: {
          sendOnCtrlEnter: false,
          formatting: true,
          actions: _cloneDefaultHotkeyActions(),
        },
        autoDownload: { photo: true, video: false, audio: false, files: false, exe: false, maxMb: 25 },
      };
      if (typeof selectedSpeakerId !== 'undefined') selectedSpeakerId = null;
      if (typeof currentMicId !== 'undefined') currentMicId = null;
      if (typeof currentCamId !== 'undefined') currentCamId = null;
      if ($('noise-suppression-select')) $('noise-suppression-select').value = 'rnnoise';
      if ($('manual-noise-level')) $('manual-noise-level').value = '100';
      if ($('manual-noise-val')) $('manual-noise-val').textContent = '100';
      if ($('input-gain')) $('input-gain').value = '100';
      if ($('gain-val')) $('gain-val').textContent = '100';
      if ($('output-volume')) $('output-volume').value = '100';
      if ($('vol-val')) $('vol-val').textContent = '100';
      if ($('video-quality-select')) $('video-quality-select').value = 'auto_balance';
      if ($('screen-quality-select')) $('screen-quality-select').value = 'auto_balance';
      if ($('audio-quality-select')) $('audio-quality-select').value = 'auto';
      if (typeof updateManualNoiseSliderVisibility === 'function') updateManualNoiseSliderVisibility();

      loadUserPrefs();
      if (typeof updateGlobalDndUI === 'function') updateGlobalDndUI();
      if (typeof applyAppearance === 'function') applyAppearance();
      saveUserPrefs({ forceSave: true });
      renderSettingsView();
      if (typeof renderUsers === 'function') renderUsers();
      showCustomAlert('Сброшено', 'Настройки возвращены к значениям по умолчанию.');
    } catch (e) {}
  });
}

let _recordingHotkeyAction = null;
let _recordingHotkeyHandler = null;

window.isCattyHotkeyRecording = function () {
  return Boolean(_recordingHotkeyAction);
};

function _showHotkeyConflict(msg) {
  const note = $('hk-conflict-note');
  if (!note) return;
  if (msg) {
    note.textContent = msg;
    note.style.display = 'block';
  } else {
    note.textContent = '';
    note.style.display = 'none';
  }
}

function stopHotkeyCapture() {
  if (_recordingHotkeyHandler) {
    document.removeEventListener('keydown', _recordingHotkeyHandler, true);
    _recordingHotkeyHandler = null;
  }
  _recordingHotkeyAction = null;
  renderHotkeyControls();
}

function _isHotkeyActionDefault(actionKey, combo) {
  const def = DEFAULT_HOTKEY_ACTIONS[actionKey];
  if (!def || !combo) return true;
  return (
    (combo.enabled !== false) === (def.enabled !== false) &&
    combo.code === def.code &&
    Boolean(combo.ctrl || combo.meta) === Boolean(def.ctrl) &&
    Boolean(combo.shift) === Boolean(def.shift) &&
    Boolean(combo.alt) === Boolean(def.alt)
  );
}

function renderHotkeyControls() {
  const hk = _normalizeHotkeys(userPrefs.hotkeys);
  userPrefs.hotkeys = hk;
  if ($('hk-send-enter')) $('hk-send-enter').checked = !hk.sendOnCtrlEnter;
  if ($('hk-send-ctrl-enter')) $('hk-send-ctrl-enter').checked = Boolean(hk.sendOnCtrlEnter);
  if ($('hk-formatting')) $('hk-formatting').checked = hk.formatting !== false;

  for (const key of Object.keys(DEFAULT_HOTKEY_ACTIONS)) {
    const combo = hk.actions[key];
    const cb = $(`hk-enable-${key}`);
    if (cb) {
      cb.checked = combo.enabled !== false;
    }
    const btn = $(`hk-btn-${key}`);
    if (btn) {
      const isRec = _recordingHotkeyAction === key;
      btn.classList.toggle('recording', isRec);
      const isFmt = key.startsWith('fmt') && hk.formatting === false;
      btn.classList.toggle('disabled', !isRec && (combo.enabled === false || isFmt));
      btn.textContent = isRec ? 'Нажмите клавиши…' : formatHotkeyCombo(combo);
      btn.title = isRec ? 'Нажмите желаемую комбинацию (Esc — отмена)' : 'Нажмите, чтобы назначить свою комбинацию';
    }
    const resetBtn = $(`hk-reset-${key}`);
    if (resetBtn) {
      const isDef = _isHotkeyActionDefault(key, combo);
      resetBtn.disabled = isDef;
      resetBtn.classList.toggle('is-default', isDef);
      resetBtn.title = isDef
        ? `Уже стоит стандарт (${formatHotkeyCombo(DEFAULT_HOTKEY_ACTIONS[key])})`
        : `Сбросить к стандарту (${formatHotkeyCombo(DEFAULT_HOTKEY_ACTIONS[key])})`;
    }
  }
}

function syncHotkeyDynamicLabels() {
  const hk = _normalizeHotkeys(userPrefs.hotkeys);
  const lockStr = formatHotkeyCombo(hk.actions.lock);
  const manualOpt = document.querySelector('#settings-autolock-select option[value="0"]');
  if (manualOpt) {
    manualOpt.textContent = hk.actions.lock.enabled !== false ? `Только вручную (${lockStr})` : 'Только вручную';
  }
  const lockNowBtn = $('settings-lock-now-btn');
  if (lockNowBtn) {
    lockNowBtn.textContent = hk.actions.lock.enabled !== false ? `🔒 Заблокировать сейчас (${lockStr})` : '🔒 Заблокировать сейчас';
  }
  const fmtMap = [
    ["wrapSelection('**','**')", 'Жирный', 'fmtBold'],
    ["wrapSelection('*','*')", 'Курсив', 'fmtItalic'],
    ["wrapSelection('__','__')", 'Подчёркнутый', 'fmtUnderline'],
    ["wrapSelection('~~','~~')", 'Зачёркнутый', 'fmtStrike'],
    ["wrapSelection('`','`')", 'Код', 'fmtCode'],
  ];
  for (const [needle, label, key] of fmtMap) {
    const btn = document.querySelector(`.fmt-btn[onclick*="${needle}"]`);
    if (btn) {
      const c = hk.actions[key];
      btn.title = (hk.formatting !== false && c.enabled !== false) ? `${label} (${formatHotkeyCombo(c)})` : label;
    }
  }
}

function startHotkeyCapture(actionKey) {
  if (!DEFAULT_HOTKEY_ACTIONS[actionKey]) return;
  if (_recordingHotkeyAction === actionKey) {
    stopHotkeyCapture();
    _showHotkeyConflict('');
    return;
  }
  stopHotkeyCapture();
  _showHotkeyConflict('');
  _recordingHotkeyAction = actionKey;
  renderHotkeyControls();

  _recordingHotkeyHandler = (e) => {
    const modCodes = new Set([
      'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight',
      'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight',
    ]);
    if (modCodes.has(e.code)) return;

    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();

    const ctrl = Boolean(e.ctrlKey || e.metaKey);
    const shift = Boolean(e.shiftKey);
    const alt = Boolean(e.altKey);

    if (e.code === 'Escape' && !ctrl && !shift && !alt && actionKey !== 'close') {
      stopHotkeyCapture();
      _showHotkeyConflict('');
      return;
    }

    const isFnOrSpecial = /^F([1-9]|1[0-2])$/.test(e.code) || ['Escape', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.code);
    if (!ctrl && !alt && !isFnOrSpecial) {
      _showHotkeyConflict('Для обычных клавиш используйте сочетание с Ctrl или Alt (или выберите F1–F12 / Esc).');
      return;
    }

    const candidate = {
      enabled: true,
      code: e.code,
      ctrl,
      shift,
      alt,
      meta: false,
    };

    const hk = _normalizeHotkeys(userPrefs.hotkeys);
    for (const [otherKey, otherCombo] of Object.entries(hk.actions)) {
      if (otherKey === actionKey) continue;
      if (
        otherCombo.code === candidate.code &&
        Boolean(otherCombo.ctrl || otherCombo.meta) === candidate.ctrl &&
        Boolean(otherCombo.shift) === candidate.shift &&
        Boolean(otherCombo.alt) === candidate.alt
      ) {
        const otherLabel = HOTKEY_ACTION_LABELS[otherKey] || otherKey;
        _showHotkeyConflict(`Комбинация «${formatHotkeyCombo(candidate)}» уже занята действием «${otherLabel}».`);
        return;
      }
    }

    hk.actions[actionKey] = {
      ...candidate,
      enabled: hk.actions[actionKey] ? hk.actions[actionKey].enabled !== false : true,
    };
    userPrefs.hotkeys = hk;
    _showHotkeyConflict('');
    stopHotkeyCapture();
    saveUserPrefs();
    renderHotkeyControls();
    syncHotkeyDynamicLabels();
  };

  document.addEventListener('keydown', _recordingHotkeyHandler, true);
}

function resetSingleHotkey(actionKey) {
  const def = DEFAULT_HOTKEY_ACTIONS[actionKey];
  if (!def) return;
  if (_recordingHotkeyAction === actionKey) {
    stopHotkeyCapture();
  }
  _showHotkeyConflict('');
  const hk = _normalizeHotkeys(userPrefs.hotkeys);
  for (const [otherKey, otherCombo] of Object.entries(hk.actions)) {
    if (otherKey === actionKey) continue;
    if (
      otherCombo.code === def.code &&
      Boolean(otherCombo.ctrl || otherCombo.meta) === Boolean(def.ctrl) &&
      Boolean(otherCombo.shift) === Boolean(def.shift) &&
      Boolean(otherCombo.alt) === Boolean(def.alt)
    ) {
      const otherLabel = HOTKEY_ACTION_LABELS[otherKey] || otherKey;
      _showHotkeyConflict(`Нельзя сбросить: комбинация «${formatHotkeyCombo(def)}» сейчас занята действием «${otherLabel}».`);
      return;
    }
  }
  hk.actions[actionKey] = { ...def };
  userPrefs.hotkeys = hk;
  saveUserPrefs();
  renderHotkeyControls();
  syncHotkeyDynamicLabels();
}

function resetHotkeysToDefault() {
  stopHotkeyCapture();
  _showHotkeyConflict('');
  userPrefs.hotkeys = _normalizeHotkeys({
    sendOnCtrlEnter: false,
    formatting: true,
    actions: _cloneDefaultHotkeyActions(),
  });
  saveUserPrefs();
  renderHotkeyControls();
  syncHotkeyDynamicLabels();
}

function saveHotkeyPrefs() {
  const hk = _normalizeHotkeys(userPrefs.hotkeys);
  hk.sendOnCtrlEnter = Boolean($('hk-send-ctrl-enter') && $('hk-send-ctrl-enter').checked);
  if ($('hk-formatting')) hk.formatting = $('hk-formatting').checked;
  for (const key of Object.keys(DEFAULT_HOTKEY_ACTIONS)) {
    const cb = $(`hk-enable-${key}`);
    if (cb && hk.actions[key]) {
      hk.actions[key].enabled = Boolean(cb.checked);
    }
  }
  userPrefs.hotkeys = hk;
  saveUserPrefs();
  renderHotkeyControls();
  syncHotkeyDynamicLabels();
}

window.startHotkeyCapture = startHotkeyCapture;
window.stopHotkeyCapture = stopHotkeyCapture;
window.resetSingleHotkey = resetSingleHotkey;
window.resetHotkeysToDefault = resetHotkeysToDefault;
window.syncHotkeyDynamicLabels = syncHotkeyDynamicLabels;

function renderSettingsBlacklist() {
  const list = $('settings-blacklist-list');
  if (!list) return;
  list.innerHTML = '';
  const blocked = Array.from(userPrefs.blockedUsers || []).sort();
  if ($('settings-blacklist-count')) {
    $('settings-blacklist-count').textContent = `${blocked.length} чел.`;
  }
  if (!blocked.length) {
    list.innerHTML = "<div style='color:var(--text-muted);font-size:12.5px;padding:8px 2px'>Чёрный список пуст. Вы можете добавить человека сюда или прямо из меню чата и профиля.</div>";
    return;
  }
  blocked.forEach((u) => {
    const row = document.createElement('div');
    row.className = 'blacklist-row';
    const name = document.createElement('span');
    name.style.fontWeight = '700';
    name.style.fontSize = '13.5px';
    name.textContent = `🚫 ${u}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'create-group-btn';
    btn.textContent = 'Разблокировать';
    btn.onclick = () => toggleBlockUser(u, false);
    row.append(name, btn);
    list.appendChild(row);
  });
}

function addBlacklistFromSettings() {
  const inp = $('settings-block-user-input');
  if (!inp) return;
  const u = (inp.value || '').trim();
  if (!u) return;
  if (u === me) return showCustomAlert('Чёрный список', 'Нельзя заблокировать самого себя.');
  toggleBlockUser(u, true);
  inp.value = '';
}

async function refreshSettingsKeyStatus() {
  const el = $('settings-key-status');
  if (!el || typeof loadKeyring !== 'function') return;
  try {
    const ring = await loadKeyring(me);
    if (!ring || !ring.keys || ring.keys.length === 0) {
      el.textContent = 'Ключи ещё не созданы';
      return;
    }
    const active = ring.keys.find((k) => k.kid === ring.activeKid) || ring.keys[0];
    const dt = active && active.createdAt ? new Date(active.createdAt).toLocaleDateString('ru-RU') : '—';
    const dirty = typeof me === 'string' && me && localStorage.getItem(`catty_backup_dirty_${me}`) === '1';
    el.textContent = `Активный ключ #${active.kid} (от ${dt}) · В связке: ${ring.keys.length} шт.` + (dirty ? ' · ⚠️ Сделайте экспорт бэкапа или перезайдите по паролю' : '');
  } catch (e) {
    el.textContent = 'Связка ключей активна';
  }
}

async function rotateMyKeyNow() {
  if (typeof rotateKeyring !== 'function') return;
  try {
    const res = await rotateKeyring(me, true);
    const pubStr = JSON.stringify(res.entry.pub);
    await fetch('/keys/upload', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ public_key: pubStr, kid: res.entry.kid }),
    });
    let backedUp = false;
    if (typeof syncEncryptedKeyBackupWithCachedPass === 'function') {
      backedUp = await syncEncryptedKeyBackupWithCachedPass(pubStr).catch(() => false);
    }
    try {
      if (me) {
        if (backedUp) localStorage.removeItem(`catty_backup_dirty_${me}`);
        else localStorage.setItem(`catty_backup_dirty_${me}`, '1');
      }
    } catch (e) {}
    await refreshSettingsKeyStatus();
    if (typeof showCustomAlert === 'function') {
      const warn = backedUp ? '' : '\n\n⚠️ Авто-бэкап на сервер недоступен (вы вошли по сохранённой сессии) — экспортируйте резервную копию ключей вручную.';
      showCustomAlert('Ключ обновлён', `Создан новый активный ключ #${res.entry.kid}. Все старые ключи сохранены в связке — прошлая переписка по-прежнему доступна!${warn}`);
    }
  } catch (e) {
    if (typeof showCustomAlert === 'function') showCustomAlert('Ошибка', e.message || 'Не удалось обновить ключ');
  }
}

function onKeyRotateHoursChange(val) {
  const h = [1, 2, 4, 12].includes(Number(val)) ? Number(val) : 4;
  userPrefs.keyRotateHours = h;
  if (typeof setKeyRotateHours === 'function') setKeyRotateHours(h);
  saveUserPrefs();
  if (typeof ensureAndUploadKeys === 'function' && typeof me === 'string' && me) {
    ensureAndUploadKeys().catch(() => {});
  }
}

function onAutoAcceptPeerKeysChange(checked) {
  userPrefs.autoAcceptPeerKeys = Boolean(checked);
  saveUserPrefs();
}

function saveAutoDownloadPrefs() {
  const filesOn = $('pref-ad-files') ? $('pref-ad-files').checked : false;
  if ($('pref-ad-exe')) {
    $('pref-ad-exe').disabled = !filesOn;
    if (!filesOn) $('pref-ad-exe').checked = false;
  }
  userPrefs.autoDownload = {
    photo: $('pref-ad-photo') ? $('pref-ad-photo').checked : true,
    video: $('pref-ad-video') ? $('pref-ad-video').checked : false,
    audio: $('pref-ad-audio') ? $('pref-ad-audio').checked : false,
    files: filesOn,
    exe: filesOn && $('pref-ad-exe') ? $('pref-ad-exe').checked : false,
    maxMb: $('pref-ad-maxmb') ? (parseInt($('pref-ad-maxmb').value, 10) || 0) : 25,
  };
  saveUserPrefs();
}

let _bootSettlingTimer = null;

function clearHeaderMiniFocus(settlingMs = 450) {
  try {
    const active = document.activeElement;
    if (active && active.closest && active.closest('.hdr-mini-btn')) {
      active.blur();
    }
    document.documentElement.classList.remove('catty-kbd-nav');
    if (settlingMs > 0) {
      document.documentElement.classList.add('catty-boot-settling');
      if (_bootSettlingTimer) clearTimeout(_bootSettlingTimer);
      _bootSettlingTimer = setTimeout(() => {
        document.documentElement.classList.remove('catty-boot-settling');
        _bootSettlingTimer = null;
      }, settlingMs);
    }
  } catch (e) {}
}

if (!window._cattyKbdNavBound) {
  window._cattyKbdNavBound = true;
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') document.documentElement.classList.add('catty-kbd-nav');
  }, true);
  window.addEventListener('pointerdown', () => {
    document.documentElement.classList.remove('catty-kbd-nav');
  }, true);
}

window.clearHeaderMiniFocus = clearHeaderMiniFocus;

function updateGlobalDndUI() {
  const on = Boolean(userPrefs && userPrefs.globalDnd);
  const btn = $('dnd-hdr-btn');
  if (btn) {
    btn.classList.toggle('active-dnd', on);
    btn.textContent = on ? '🔕' : '🔔';
    const tip = on
      ? 'Не беспокоить вкл. (нажмите, чтобы выкл.)'
      : 'Включить «Не беспокоить»';
    btn.removeAttribute('title');
    btn.dataset.tip = tip;
    btn.setAttribute('aria-label', tip);
  }
  if ($('pref-global-dnd')) $('pref-global-dnd').checked = on;
}

function toggleGlobalDnd() {
  const nextVal = !Boolean(userPrefs.globalDnd);
  userPrefs.globalDnd = nextVal;
  const btn = $('dnd-hdr-btn');
  if (btn) {
    btn.classList.add('tip-suppressed');
    btn.addEventListener('mouseleave', () => btn.classList.remove('tip-suppressed'), { once: true });
    try { btn.blur(); } catch (e) {}
  }
  document.documentElement.classList.remove('catty-kbd-nav');
  updateGlobalDndUI();
  queueMicrotask(() => {
    try { saveUserPrefs(); } catch (e) {}
    if (typeof showFloatingMsgToast === 'function') {
      showFloatingMsgToast({
        icon: nextVal ? '🔕' : '🔔',
        tag: 'dnd-toggle',
        title: nextVal ? 'Не беспокоить включён' : 'Уведомления включены',
        body: nextVal
          ? 'Звуки сообщений и звонков временно отключены'
          : 'Вы снова слышите звуки сообщений и звонков',
        kind: 'system',
      });
    }
  });
}

window.updateGlobalDndUI = updateGlobalDndUI;
window.toggleGlobalDnd = toggleGlobalDnd;

async function saveNotificationPrefs() {
  userPrefs.globalDnd = Boolean($('pref-global-dnd') && $('pref-global-dnd').checked);
  updateGlobalDndUI();
  userPrefs.msgSound = $('pref-msg-sound') ? $('pref-msg-sound').checked : true;
  userPrefs.notifyDm = $('pref-notify-dm') ? $('pref-notify-dm').checked : true;
  userPrefs.notifyGroups = $('pref-notify-groups') ? $('pref-notify-groups').checked : true;
  if ($('pref-call-timeout')) {
    const ct = Number($('pref-call-timeout').value);
    userPrefs.callTimeoutSec = [0, 15, 30, 60, 120].includes(ct) ? ct : 30;
  }
  userPrefs.dndDuringCall = Boolean($('pref-dnd-call') && $('pref-dnd-call').checked);
  userPrefs.hideNotifyText = Boolean($('pref-hide-notify-text') && $('pref-hide-notify-text').checked);
  userPrefs.separateCallWindow = $('pref-separate-call-win') ? Boolean($('pref-separate-call-win').checked) : true;
  const wantNotify = $('pref-desktop-notify') ? $('pref-desktop-notify').checked : false;
  if (wantNotify && 'Notification' in window && Notification.permission === 'default') {
    const perm = await Notification.requestPermission().catch(() => 'denied');
    userPrefs.desktopNotify = perm === 'granted';
    if ($('pref-desktop-notify')) $('pref-desktop-notify').checked = userPrefs.desktopNotify;
  } else {
    userPrefs.desktopNotify = wantNotify;
  }
  saveUserPrefs();
}

function saveDeviceReleasePref() {
  userPrefs.releaseDevicesOnEndCall = $('pref-release-devices-hangup') ? Boolean($('pref-release-devices-hangup').checked) : true;
  saveUserPrefs();
}

async function renderAccountSettingsTab() {
  const uEl = $('settings-acc-username');
  const nEl = $('settings-acc-nickname');
  const rEl = $('settings-acc-role');
  const emailInp = $('settings-acc-email-input');
  const oldWrap = $('settings-acc-old-pass-wrap');
  const stEmail = $('settings-acc-email-status');
  const stPass = $('settings-acc-pass-status');
  if (stEmail) stEmail.textContent = '';
  if (stPass) stPass.textContent = '';

  const curUser = (typeof me === 'string' && me) || '';
  if (uEl) uEl.textContent = curUser ? `@${curUser}` : '—';
  if (nEl) nEl.textContent = (typeof getDisplayName === 'function' ? getDisplayName(curUser) : curUser) || '—';
  if (rEl) rEl.textContent = (typeof myRole !== 'undefined' && myRole === 'host') ? 'Хост (Администратор)' : 'Участник';
  if (oldWrap) oldWrap.style.display = window._meHasPassword === false ? 'none' : 'block';

  try {
    const res = await fetch('/me', { headers: authHeaders() });
    if (res.ok) {
      const prof = await res.json();
      window._meHasPassword = prof.has_password !== false;
      if (oldWrap) oldWrap.style.display = window._meHasPassword ? 'block' : 'none';
      if (emailInp && document.activeElement !== emailInp) {
        emailInp.value = prof.email || '';
      }
      if (nEl) nEl.textContent = prof.nickname || prof.username || curUser || '—';
      if (typeof updateDeleteAccountPromptUI === 'function') updateDeleteAccountPromptUI();
    }
  } catch (e) {}
}

async function saveAccountEmail() {
  const inp = $('settings-acc-email-input');
  const st = $('settings-acc-email-status');
  if (!inp) return;
  const email = inp.value.trim();
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    if (st) { st.style.color = '#f87171'; st.textContent = 'Введите корректный адрес почты'; }
    return;
  }
  try {
    const res = await fetch('/account/email', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (st) { st.style.color = '#f87171'; st.textContent = d.detail || 'Не удалось сохранить почту'; }
      return;
    }
    if (typeof myEmail !== 'undefined') myEmail = d.email || '';
    if (st) {
      st.style.color = '#4ade80';
      st.textContent = d.email ? `Почта ${d.email} привязана для входа` : 'Почта отвязана от аккаунта';
    }
  } catch (e) {
    if (st) { st.style.color = '#f87171'; st.textContent = 'Ошибка сети'; }
  }
}

async function submitChangePassword() {
  const oldEl = $('settings-acc-old-pass');
  const newEl = $('settings-acc-new-pass');
  const repEl = $('settings-acc-new-pass2');
  const st = $('settings-acc-pass-status');
  const hasPw = window._meHasPassword !== false;
  const old_password = oldEl ? oldEl.value : '';
  const new_password = newEl ? newEl.value.trim() : '';
  const rep_password = repEl ? repEl.value.trim() : '';

  if (hasPw && !old_password) {
    if (st) { st.style.color = '#f87171'; st.textContent = 'Введите текущий пароль'; }
    return;
  }
  if (new_password.length < 4) {
    if (st) { st.style.color = '#f87171'; st.textContent = 'Новый пароль должен быть не короче 4 символов'; }
    return;
  }
  if (new_password !== rep_password) {
    if (st) { st.style.color = '#f87171'; st.textContent = 'Новые пароли не совпадают'; }
    return;
  }
  try {
    const res = await fetch('/account/change_password', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ old_password, new_password }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (st) { st.style.color = '#f87171'; st.textContent = d.detail || 'Не удалось сменить пароль'; }
      return;
    }
    window._meHasPassword = true;
    if (typeof window.setSessionKeyUnlockPass === 'function') {
      window.setSessionKeyUnlockPass(new_password);
    }
    let backupSynced = false;
    if (typeof syncEncryptedKeyBackupWithCachedPass === 'function') {
      backupSynced = await syncEncryptedKeyBackupWithCachedPass().catch(() => false);
    }
    if (oldEl) oldEl.value = '';
    if (newEl) newEl.value = '';
    if (repEl) repEl.value = '';
    if ($('settings-acc-old-pass-wrap')) $('settings-acc-old-pass-wrap').style.display = 'block';
    if (typeof updateDeleteAccountPromptUI === 'function') updateDeleteAccountPromptUI();
    if (st) {
      if (backupSynced) {
        st.style.color = '#4ade80';
        st.textContent = 'Пароль обновлён и резервный ключ синхронизирован';
      } else {
        st.style.color = '#fbbf24';
        st.textContent = 'Пароль обновлён, но резервную копию ключей пока не удалось перешифровать';
      }
    }
  } catch (e) {
    if (st) { st.style.color = '#f87171'; st.textContent = 'Ошибка сети'; }
  }
}

async function loadAccountInactivityPolicy() {
  const sel = $('settings-inactivity-select');
  if (!sel || typeof authHeaders !== 'function') return;
  try {
    const res = await fetch('/account/inactivity_policy', { headers: authHeaders() });
    if (res.ok) {
      const d = await res.json();
      sel.value = String(d.days || 0);
    }
  } catch (e) {}
}

async function saveAccountInactivityPolicy() {
  const sel = $('settings-inactivity-select');
  if (!sel) return;
  const days = Number(sel.value) || 0;
  try {
    const res = await fetch('/account/inactivity_policy', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ days }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return showCustomAlert('Ошибка', err.detail || 'Не удалось сохранить срок');
    }
    const st = $('settings-inactivity-status');
    if (st) {
      st.textContent = days > 0 ? `Сохранено: удаление после ${days} дн. неактивности` : 'Автоудаление отключено';
    }
  } catch (e) {
    showCustomAlert('Ошибка', 'Ошибка сети');
  }
}

function updateDeleteAccountPromptUI() {
  const hasPw = window._meHasPassword !== false;
  const descEl = $('settings-delete-account-desc');
  const pwdEl = $('settings-delete-account-pass');
  const usrEl = $('settings-delete-account-user');
  if (descEl) {
    descEl.textContent = hasPw
      ? 'Профиль, сессии, личные сообщения и файлы будут удалены безвозвратно. Введите текущий пароль от аккаунта для подтверждения.'
      : `У этого аккаунта не установлен пароль. Для подтверждения удаления введите ваш точный логин (${typeof me === 'string' && me ? me : 'логин'}).`;
  }
  if (pwdEl) pwdEl.style.display = hasPw ? 'block' : 'none';
  if (usrEl) {
    usrEl.style.display = hasPw ? 'none' : 'block';
    usrEl.placeholder = typeof me === 'string' && me ? `Введите логин: ${me}` : 'Введите ваш логин для подтверждения';
  }
}

function submitDeleteAccount() {
  const hasPw = window._meHasPassword !== false;
  const pwdEl = $('settings-delete-account-pass');
  const usrEl = $('settings-delete-account-user');
  const password = pwdEl ? pwdEl.value : '';
  const confirmUsername = usrEl ? usrEl.value.trim() : '';
  if (hasPw && !password) {
    return showCustomAlert('Удаление аккаунта', 'Введите пароль для подтверждения.');
  }
  if (!hasPw && (!confirmUsername || (typeof me === 'string' && me && confirmUsername !== me))) {
    return showCustomAlert('Удаление аккаунта', `Введите ваш точный логин (${typeof me === 'string' ? me : ''}) для подтверждения.`);
  }
  showCustomConfirm(
    'Удалить аккаунт навсегда?',
    'Ваш профиль, сессии, личные сообщения и файлы будут удалены без возможности восстановления. Продолжить?',
    async () => {
      try {
        const res = await fetch('/account/delete', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(hasPw ? { password } : { confirm_username: confirmUsername }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          return showCustomAlert('Ошибка', err.detail || (hasPw ? 'Неверный пароль' : 'Неверный логин подтверждения'));
        }
        if (typeof clearAuth === 'function') clearAuth();
        location.reload();
      } catch (e) {
        showCustomAlert('Ошибка', 'Не удалось удалить аккаунт');
      }
    }
  );
}

async function savePinFromSettings() {
  const pin = (($('settings-pin-input') && $('settings-pin-input').value) || '').trim();
  const mins = parseInt(($('settings-autolock-select') && $('settings-autolock-select').value) || '0', 10) || 0;
  if (pin) {
    if (pin.length < 4 || pin.length > 8) {
      return showCustomAlert('ПИН-код', 'ПИН-код должен содержать от 4 до 8 символов.');
    }
    await cattyPin.setPin(pin, mins);
    updatePinHeaderBtn();
    resetIdleLockTimer();
    renderSettingsView();
    showCustomAlert('Готово', 'ПИН-код сохранён.');
  } else if (cattyPin.hasPin()) {
    cattyPin.setAutoLockMinutes(mins);
    resetIdleLockTimer();
    showCustomAlert('Готово', 'Таймер автоблокировки обновлён.');
  }
}

function disablePinFromSettings() {
  cattyPin.clearPin();
  updatePinHeaderBtn();
  resetIdleLockTimer();
  renderSettingsView();
}

function restoreHiddenContacts() {
  const restored = Array.from(userPrefs.hiddenContacts);
  userPrefs.hiddenContacts.clear();
  restored.forEach((u) => {
    if (typeof addKnownUser === 'function') addKnownUser(u);
  });
  saveUserPrefs();
  renderSettingsView();
  if (typeof renderUsers === 'function') renderUsers();
}

async function switchLauncherMode() {
  if (typeof _isHostLocalClient === 'function' && _isHostLocalClient()) {
    try {
      if (typeof flushSettingsSync === 'function') await flushSettingsSync(false).catch(() => {});
      const res = await fetch('/host/window/switch_mode', { method: 'POST', headers: authHeaders() });
      if (res.ok) return;
    } catch (e) {}
  }
  showCustomAlert(
    'Смена режима запуска',
    'Если на этом ПК включён автозапуск Клиента: запустите ярлык «Выбор режима запуска» в папке Catty Messenger в меню «Пуск», либо зажмите Shift при открытии Catty.exe (если Хост не в сети, меню откроется само).'
  );
}

function toggleAutoUpdatePref(checked) {
  userPrefs.autoUpdate = Boolean(checked);
  saveUserPrefs();
}

// --- MEDIA STREAM ACQUISITION (Pinned Device + Fallback) ---
async function acquirePreferredAudioStream() {
  const micId = (typeof currentMicId !== 'undefined' && currentMicId) || cattyGetScopedItem('catty_mic_id') || '';
  const attempts = [];
  if (micId) {
    attempts.push({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId: { exact: micId } },
      video: false,
    });
  }
  attempts.push({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  });
  attempts.push({ audio: true, video: false });

  let lastErr = null;
  for (const constraints of attempts) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(constraints);
      const tracks = s.getAudioTracks();
      if (tracks.length > 0 && tracks.some((t) => t.readyState === 'live')) {
        tracks.forEach((t) => {
          t.enabled = true;
          if (typeof window.registerCattyMediaTrack === 'function') window.registerCattyMediaTrack(t, 'audio');
        });
        return s;
      }
      s.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Микрофон недоступен');
}

async function acquirePreferredMediaStream(idealW = 640, idealH = 640) {
  const micId = (typeof currentMicId !== 'undefined' && currentMicId) || cattyGetScopedItem('catty_mic_id') || '';
  const camId = (typeof currentCamId !== 'undefined' && currentCamId) || cattyGetScopedItem('catty_cam_id') || '';

  const buildVideo = (useExactCam) => ({
    width: { ideal: idealW },
    height: { ideal: idealH },
    ...(useExactCam && camId ? { deviceId: { exact: camId } } : { facingMode: 'user' }),
  });
  const buildAudio = (useExactMic) => ({
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    ...(useExactMic && micId ? { deviceId: { exact: micId } } : {}),
  });

  const combos = [
    { video: buildVideo(Boolean(camId)), audio: buildAudio(Boolean(micId)) },
    { video: buildVideo(Boolean(camId)), audio: buildAudio(false) },
    { video: buildVideo(false), audio: buildAudio(Boolean(micId)) },
    { video: buildVideo(false), audio: buildAudio(false) },
    { video: true, audio: true },
  ];

  let lastErr = null;
  for (const c of combos) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(c);
      const vLive = s.getVideoTracks().some((t) => t.readyState === 'live');
      const aLive = s.getAudioTracks().some((t) => t.readyState === 'live');
      if (vLive) {
        s.getTracks().forEach((t) => {
          t.enabled = true;
          if (typeof window.registerCattyMediaTrack === 'function') window.registerCattyMediaTrack(t, t.kind);
        });
        if (!aLive) {
          try {
            const aOnly = await acquirePreferredAudioStream();
            aOnly.getAudioTracks().forEach((at) => s.addTrack(at));
          } catch (ae) {}
        }
        return s;
      }
      s.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Камера и микрофон недоступны');
}

// --- SIDEBAR FOLDERS, SEARCH, CONTEXT MENU ---
function setFolderTab(tab) {
  activeFolder = tab;
  document.querySelectorAll('.folder-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.folder === tab);
  });
  if (typeof renderUsers === 'function') renderUsers();
}

function onSidebarSearch(val) {
  sidebarQuery = (val || '').trim().toLowerCase();
  const clr = $('sidebar-search-clear');
  if (clr) clr.style.display = sidebarQuery ? 'block' : 'none';
  if (typeof renderUsers === 'function') renderUsers();
}

function clearSidebarSearch() {
  const inp = $('sidebar-search-input');
  if (inp) inp.value = '';
  onSidebarSearch('');
}

function openSidebarContextMenu(e, kind, id) {
  e.preventDefault();
  e.stopPropagation();
  sidebarCtxTarget = { kind, id };
  const key = chatPrefKey(kind, id);
  const menu = $('sidebar-ctx-menu');
  menu.innerHTML = '';

  const addItem = (label, fn, isDanger = false) => {
    const div = document.createElement('div');
    div.className = 'action-btn' + (isDanger ? ' danger' : '');
    div.textContent = label;
    div.onclick = () => {
      menu.style.display = 'none';
      fn();
    };
    menu.appendChild(div);
  };

  const isPinned = userPrefs.pinned.has(key);
  addItem(isPinned ? '📌 Открепить чат' : '📌 Закрепить чат', () => {
    if (isPinned) userPrefs.pinned.delete(key);
    else userPrefs.pinned.add(key);
    saveUserPrefs();
    renderUsers();
  });

  const isArch = userPrefs.archived.has(key);
  addItem(isArch ? '📤 Достать из архива' : '📦 В архив', () => {
    if (isArch) userPrefs.archived.delete(key);
    else userPrefs.archived.add(key);
    saveUserPrefs();
    renderUsers();
  });

  const isMutedNow = isChatMuted(key);
  if (isMutedNow) {
    addItem(`🔔 Включить звук (${formatMuteRemaining(key)})`, () => {
      setChatMuteDuration(key, 'off');
    });
  } else {
    addItem('🔕 Без звука на 1 час', () => setChatMuteDuration(key, 1));
    addItem('🔕 Без звука на 4 часа', () => setChatMuteDuration(key, 4));
    addItem('🔕 Без звука на 24 часа', () => setChatMuteDuration(key, 24));
    addItem('🔕 Без звука навсегда', () => setChatMuteDuration(key, 'forever'));
  }

  if (kind === 'dm') {
    if (id !== me) {
      const blockedNow = isUserBlocked(id);
      addItem(
        blockedNow ? '✅ Разблокировать' : '🚫 Заблокировать',
        () => toggleBlockUser(id, !blockedNow),
        !blockedNow
      );
    }

    addItem(
      '🧹 Очистить историю',
      () => {
        showCustomConfirm('Очистка', `Удалить всю переписку с ${id === me ? 'Избранным' : id}?`, async () => {
          const res = await fetch(`/chat/${encodeURIComponent(me)}/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: authHeaders(),
          });
          if (res.ok) {
            if (currentChat === id && currentGroupId === null) {
              $('msgs').innerHTML = '';
              currentMsgsCache = [];
              currentPins = [];
              renderPinnedBar();
            }
            delete lastMessages[id];
            renderUsers();
          }
        });
      },
      true
    );

    if (id !== me) {
      addItem(
        '🗑️ Удалить контакт',
        () => {
          showCustomConfirm('Удалить контакт', `Скрыть контакт ${id} и удалить переписку?`, async () => {
            await fetch(`/chat/${encodeURIComponent(me)}/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              headers: authHeaders(),
            }).catch(() => {});
            userPrefs.hiddenContacts.add(id);
            userPrefs.pinned.delete(key);
            userPrefs.archived.delete(key);
            saveUserPrefs();
            knownUsers = knownUsers.filter((u) => u !== id);
            try {
              localStorage.setItem(cattyScopedKey('catty_users'), JSON.stringify(knownUsers));
            } catch (e) {}
            delete lastMessages[id];
            if (currentChat === id && currentGroupId === null) {
              currentChat = null;
              currentMsgsCache = [];
              currentPins = [];
              $('msgs').innerHTML = '';
              $('input-row').style.display = 'none';
              $('chat-header').innerHTML = '<span>Выбери контакт или группу</span>';
              renderPinnedBar();
              if (mediaDrawerOpen) toggleMediaDrawer(false);
            }
            renderUsers();
          });
        },
        true
      );
    }
  } else if (kind === 'group') {
    addItem('⚙️ Настройки группы', () => openGroupInfo(id));
  }

  menu.style.display = 'block';
  menu.style.left = Math.min(e.clientX, window.innerWidth - 210) + 'px';
  menu.style.top = Math.min(e.clientY, window.innerHeight - 230) + 'px';
}

// --- REPLY, EDIT, TTL, COMPOSER CONTEXT ---
function getMsgPreviewText(m) {
  if (!m) return '';
  if (m.msg_type === 'text') return m.text || '';
  if (m.msg_type === 'sticker') return `😺 Стикер (${(CATTY_STICKERS[m.text] && CATTY_STICKERS[m.text].label) || ''})`;
  if (m.msg_type === 'call') {
    try {
      const c = JSON.parse(m.text);
      return c && c.call_type === 'video' ? '📹 Видеозвонок' : '📞 Аудиозвонок';
    } catch (e) {}
    return '📞 Звонок';
  }
  if (m.msg_type === 'videonote') return '🎥 Видеокружочек';
  if (m.msg_type === 'compat_unsupported') {
    const feat = (m._compatUnsupported && m._compatUnsupported.featureName) || '';
    return feat ? `🧩 Обновите мессенджер (${feat})` : '🧩 Обновите мессенджер, чтобы увидеть сообщение';
  }
  if (m.msg_type === 'poll') return `📊 Опрос: ${(m.poll && m.poll.question) || ''}`;
  if (m.msg_type === 'image') return '📷 Фотография';
  if (m.msg_type === 'album') return '🖼️ Альбом';
  if (m.msg_type === 'video') return '🎬 Видео';
  if (m.msg_type === 'audio') return '🎤 Голосовое сообщение';
  if (m.msg_type === 'file') {
    try {
      const p = JSON.parse(m.text);
      return `📎 ${p.name || 'Файл'}`;
    } catch (e) {}
    return '📎 Файл';
  }
  return 'Сообщение';
}

function setReplyTarget(msgId) {
  const m = currentMsgsCache.find((x) => Number(x.id) === Number(msgId));
  if (!m) return;
  editingMsg = null;
  replyTarget = {
    id: Number(m.id),
    sender: m.sender || m.from,
    preview: getMsgPreviewText(m),
  };
  updateComposerContextUI();
  $('msg-input').focus();
}

function startEditMsg(msgId) {
  const m = currentMsgsCache.find((x) => Number(x.id) === Number(msgId));
  if (!m || m.msg_type !== 'text' || (m.sender || m.from) !== me) return;
  replyTarget = null;
  editingMsg = {
    id: Number(m.id),
    isGroup: currentGroupId !== null,
    originalText: m.text,
  };
  setMsgInputText(m.text || '', true);
  updateComposerContextUI();
}

function clearComposerContext() {
  replyTarget = null;
  editingMsg = null;
  $('send-btn').textContent = '➤';
  $('composer-context-bar').style.display = 'none';
}

function updateComposerContextUI() {
  const bar = $('composer-context-bar');
  if (!bar) return;
  if (editingMsg) {
    $('ctx-bar-title').textContent = '✏️ Редактирование сообщения';
    const txtEl = $('ctx-bar-text');
    txtEl.textContent = editingMsg.originalText;
    if (typeof replaceEmojisInElement === 'function') replaceEmojisInElement(txtEl, 15);
    $('send-btn').textContent = '✓';
    bar.style.display = 'flex';
  } else if (replyTarget) {
    const senderDisp = typeof getDisplayName === 'function' ? getDisplayName(replyTarget.sender) : replyTarget.sender;
    $('ctx-bar-title').textContent = `↩ Ответ для ${senderDisp}`;
    const txtEl = $('ctx-bar-text');
    txtEl.textContent = replyTarget.preview;
    if (typeof replaceEmojisInElement === 'function') replaceEmojisInElement(txtEl, 15);
    $('send-btn').textContent = '➤';
    bar.style.display = 'flex';
  } else {
    $('send-btn').textContent = '➤';
    bar.style.display = 'none';
  }
}

let _lastMsgInputSelOffsets = null;
let _msgInputTrackerBound = false;

function _ensureMsgInputSelectionTracker(inp) {
  if (_msgInputTrackerBound || !inp || inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') return;
  _msgInputTrackerBound = true;
  const saveSel = () => {
    const el = $('msg-input');
    if (!el || document.activeElement !== el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const r = sel.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return;
    const s = _measureMsgInputDomOffset(el, r.startContainer, r.startOffset);
    const e = _measureMsgInputDomOffset(el, r.endContainer, r.endOffset);
    if (s !== null) {
      const endV = e === null ? s : e;
      _lastMsgInputSelOffsets = s <= endV ? { start: s, end: endV } : { start: endV, end: s };
    }
  };
  inp.addEventListener('keyup', saveSel);
  inp.addEventListener('mouseup', saveSel);
  inp.addEventListener('input', saveSel);
  inp.addEventListener('focus', saveSel);
}

function _snapMsgInputOffsetToBoundary(text, offset, biasRight = false) {
  const str = String(text || '');
  let pos = Math.max(0, Math.min(str.length, Number(offset) || 0));
  if (pos === 0 || pos === str.length) return pos;
  if (typeof _splitGraphemes === 'function') {
    let acc = 0;
    for (const g of _splitGraphemes(str)) {
      const next = acc + g.length;
      if (pos === acc) return acc;
      if (pos < next) return biasRight ? next : acc;
      acc = next;
    }
    return str.length;
  }
  const code = str.charCodeAt(pos);
  if (code >= 0xDC00 && code <= 0xDFFF) {
    return biasRight ? Math.min(str.length, pos + 1) : pos - 1;
  }
  return pos;
}

function _serializeMsgInputNode(node) {
  if (!node) return '';
  if (node.nodeType === 3) return node.nodeValue || '';
  if (node.nodeType !== 1) return '';
  if (node.classList && node.classList.contains('catty-apple-emoji')) {
    return node.dataset.emoji || node.textContent || '';
  }
  if (node.tagName === 'BR') {
    return node.dataset.cattySentinel ? '' : '\n';
  }
  let out = '';
  const isBlock = node.tagName === 'DIV' || node.tagName === 'P';
  if (isBlock && node.previousSibling) out += '\n';
  const children = Array.from(node.childNodes);
  for (let i = 0; i < children.length; i++) {
    const ch = children[i];
    if (isBlock && ch.nodeType === 1 && ch.tagName === 'BR' && i === children.length - 1 && children.length === 1) {
      continue;
    }
    out += _serializeMsgInputNode(ch);
  }
  return out;
}

function getMsgInputText(inpEl = null) {
  const inp = inpEl || $('msg-input');
  if (!inp) return '';
  if (inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') return inp.value || '';
  return _serializeMsgInputNode(inp).replace(/\u00A0/g, ' ');
}

function _createMsgInputEmojiSpan(emojiStr) {
  const node = createAppleEmojiNode(emojiStr, 19, true);
  if (node && node.nodeType === 1) {
    node.contentEditable = 'false';
    node.setAttribute('spellcheck', 'false');
  }
  return node;
}

function _buildMsgInputFragment(text, skipSentinel = false) {
  const frag = document.createDocumentFragment();
  const str = String(text || '');
  if (!str) return frag;
  const map = typeof _getAppleEmojiMap === 'function' ? _getAppleEmojiMap() : null;
  const canApple = Boolean(map && map.size > 0 && typeof createAppleEmojiNode === 'function' && !(typeof _appleSheetFailed !== 'undefined' && _appleSheetFailed));
  if (canApple && typeof _splitGraphemes === 'function') {
    const segs = _splitGraphemes(str);
    let buf = '';
    for (const seg of segs) {
      const clean = seg.replace(/\uFE0F/g, '');
      if (map.has(seg) || map.has(clean)) {
        if (buf) {
          frag.appendChild(document.createTextNode(buf));
          buf = '';
        }
        frag.appendChild(_createMsgInputEmojiSpan(seg));
      } else {
        buf += seg;
      }
    }
    if (buf) frag.appendChild(document.createTextNode(buf));
  } else {
    frag.appendChild(document.createTextNode(str));
  }
  if (!skipSentinel && str.endsWith('\n')) {
    const sentinel = document.createElement('br');
    sentinel.dataset.cattySentinel = '1';
    frag.appendChild(sentinel);
  }
  return frag;
}

function _measureMsgInputDomOffset(root, targetNode, targetOffset) {
  let acc = 0;
  let found = false;
  function walk(node) {
    if (found) return;
    if (node === targetNode) {
      if (node.nodeType === 3) {
        const parentEl = node.parentNode;
        if (parentEl && parentEl.nodeType === 1 && parentEl.classList && parentEl.classList.contains('catty-apple-emoji')) {
          const len = (parentEl.dataset.emoji || parentEl.textContent || '').length;
          acc += targetOffset > 0 ? len : 0;
          found = true;
          return;
        }
        acc += Math.min(targetOffset, (node.nodeValue || '').length);
        found = true;
        return;
      }
      if (node.nodeType === 1) {
        if (node.classList && node.classList.contains('catty-apple-emoji')) {
          const len = (node.dataset.emoji || node.textContent || '').length;
          acc += targetOffset > 0 ? len : 0;
          found = true;
          return;
        }
        const kids = Array.from(node.childNodes);
        const lim = Math.min(targetOffset, kids.length);
        for (let i = 0; i < lim; i++) {
          acc += _serializeMsgInputNode(kids[i]).length;
        }
        found = true;
        return;
      }
    }
    if (node.nodeType === 3) {
      acc += (node.nodeValue || '').length;
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.classList && node.classList.contains('catty-apple-emoji')) {
      if (node.contains(targetNode)) {
        const len = (node.dataset.emoji || node.textContent || '').length;
        acc += targetOffset > 0 ? len : 0;
        found = true;
        return;
      }
      acc += (node.dataset.emoji || node.textContent || '').length;
      return;
    }
    if (node.tagName === 'BR') {
      if (!node.dataset.cattySentinel) acc += 1;
      return;
    }
    const isBlock = node !== root && (node.tagName === 'DIV' || node.tagName === 'P');
    if (isBlock && node.previousSibling) acc += 1;
    const kids = Array.from(node.childNodes);
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      if (isBlock && ch.nodeType === 1 && ch.tagName === 'BR' && i === kids.length - 1 && kids.length === 1) {
        if (ch === targetNode) { found = true; return; }
        continue;
      }
      walk(ch);
      if (found) return;
    }
  }
  walk(root);
  return found ? acc : null;
}

function _getMsgInputSelectionOffsets(inpEl = null) {
  const inp = inpEl || $('msg-input');
  const text = getMsgInputText(inp);
  const fullLen = text.length;
  if (!inp) return { start: 0, end: 0 };
  _ensureMsgInputSelectionTracker(inp);
  if (inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') {
    return { start: inp.selectionStart ?? fullLen, end: inp.selectionEnd ?? fullLen };
  }
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) {
    if (_lastMsgInputSelOffsets) {
      return {
        start: _snapMsgInputOffsetToBoundary(text, Math.min(fullLen, _lastMsgInputSelOffsets.start)),
        end: _snapMsgInputOffsetToBoundary(text, Math.min(fullLen, _lastMsgInputSelOffsets.end), true),
      };
    }
    return { start: fullLen, end: fullLen };
  }
  const range = sel.getRangeAt(0);
  if (!inp.contains(range.startContainer) || !inp.contains(range.endContainer)) {
    if (_lastMsgInputSelOffsets) {
      return {
        start: _snapMsgInputOffsetToBoundary(text, Math.min(fullLen, _lastMsgInputSelOffsets.start)),
        end: _snapMsgInputOffsetToBoundary(text, Math.min(fullLen, _lastMsgInputSelOffsets.end), true),
      };
    }
    return { start: fullLen, end: fullLen };
  }
  const s = _measureMsgInputDomOffset(inp, range.startContainer, range.startOffset);
  const e = _measureMsgInputDomOffset(inp, range.endContainer, range.endOffset);
  const start = _snapMsgInputOffsetToBoundary(text, s === null ? fullLen : s);
  const end = _snapMsgInputOffsetToBoundary(text, e === null ? start : e, true);
  const res = start <= end ? { start, end } : { start: end, end: start };
  _lastMsgInputSelOffsets = res;
  return res;
}

function _resolveMsgInputDomPoint(root, charOffset) {
  let rem = Math.max(0, Number(charOffset) || 0);
  const children = Array.from(root.childNodes);
  for (let i = 0; i < children.length; i++) {
    const ch = children[i];
    if (ch.nodeType === 3) {
      const len = (ch.nodeValue || '').length;
      if (rem <= len) return { node: ch, offset: rem };
      rem -= len;
    } else if (ch.nodeType === 1 && ch.classList && ch.classList.contains('catty-apple-emoji')) {
      const len = (ch.dataset.emoji || ch.textContent || '').length;
      if (rem === 0) return { node: root, offset: i };
      if (rem <= len) return { node: root, offset: i + 1 };
      rem -= len;
    } else if (ch.nodeType === 1 && ch.tagName === 'BR') {
      if (ch.dataset.cattySentinel) {
        return { node: root, offset: i };
      }
      if (rem === 0) return { node: root, offset: i };
      rem -= 1;
    }
  }
  const last = root.lastChild;
  if (last && last.nodeType === 1 && last.tagName === 'BR' && last.dataset.cattySentinel) {
    return { node: root, offset: children.length - 1 };
  }
  return { node: root, offset: children.length };
}

function _scrollMsgInputCaretIntoView(inp, range) {
  if (!inp || !range) return;
  try {
    if (inp.scrollHeight <= inp.clientHeight + 2) return;
    let rect = null;
    const rects = range.getClientRects ? range.getClientRects() : null;
    if (rects && rects.length > 0) rect = rects[rects.length - 1];
    else if (range.startContainer && range.startContainer.nodeType === 1) {
      rect = range.startContainer.getBoundingClientRect();
    } else {
      const pNode = range.startContainer && range.startContainer.childNodes
        ? range.startContainer.childNodes[Math.max(0, range.startOffset - 1)]
        : null;
      if (pNode && pNode.getBoundingClientRect) rect = pNode.getBoundingClientRect();
    }
    if (!rect || (!rect.height && !rect.top && !rect.bottom)) return;
    const boxRect = inp.getBoundingClientRect();
    const pad = 6;
    if (rect.bottom > boxRect.bottom - pad) {
      inp.scrollTop += (rect.bottom - boxRect.bottom + pad);
    } else if (rect.top < boxRect.top + pad) {
      inp.scrollTop -= (boxRect.top + pad - rect.top);
    }
  } catch (_e) {}
}

function _setMsgInputSelectionOffsets(inpEl, startOffset, endOffset = startOffset) {
  const inp = inpEl || $('msg-input');
  if (!inp) return;
  if (inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') {
    inp.focus({ preventScroll: true });
    inp.setSelectionRange(startOffset, endOffset);
    return;
  }
  const text = getMsgInputText(inp);
  const s = _snapMsgInputOffsetToBoundary(text, startOffset);
  const e = _snapMsgInputOffsetToBoundary(text, endOffset, true);
  inp.focus({ preventScroll: true });
  const sel = window.getSelection();
  if (!sel) return;
  const p1 = _resolveMsgInputDomPoint(inp, s);
  const p2 = _resolveMsgInputDomPoint(inp, e);
  const range = document.createRange();
  try {
    range.setStart(p1.node, p1.offset);
    range.setEnd(p2.node, p2.offset);
    sel.removeAllRanges();
    sel.addRange(range);
    _lastMsgInputSelOffsets = s <= e ? { start: s, end: e } : { start: e, end: s };
    _scrollMsgInputCaretIntoView(inp, range);
  } catch (_e) {}
}

function _syncMsgInputSentinel(inp) {
  if (!inp) return;
  const text = getMsgInputText(inp);
  const wantsSentinel = text.endsWith('\n');
  const sentinels = Array.from(inp.querySelectorAll('br[data-catty-sentinel="1"]'));
  for (let i = 0; i < sentinels.length; i++) {
    const isValidLast = wantsSentinel && i === sentinels.length - 1 && sentinels[i] === inp.lastChild;
    if (!isValidLast) sentinels[i].remove();
  }
  if (wantsSentinel) {
    const last = inp.lastChild;
    if (!last || last.nodeType !== 1 || last.tagName !== 'BR' || !last.dataset.cattySentinel) {
      const sentinel = document.createElement('br');
      sentinel.dataset.cattySentinel = '1';
      inp.appendChild(sentinel);
    }
  }
}

function _textHasSupportedAppleEmoji(str) {
  if (!str || typeof _UNICODE_EMOJI_RE === 'undefined' || !_UNICODE_EMOJI_RE.test(str)) return false;
  const map = typeof _getAppleEmojiMap === 'function' ? _getAppleEmojiMap() : null;
  if (!map || map.size === 0 || typeof _splitGraphemes !== 'function') return false;
  for (const g of _splitGraphemes(str)) {
    if (map.has(g) || map.has(g.replace(/\uFE0F/g, ''))) return true;
  }
  return false;
}

function syncMsgInputRichContent() {
  const inp = $('msg-input');
  if (!inp || inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') return;
  _ensureMsgInputSelectionTracker(inp);
  const text = getMsgInputText(inp);
  if (!text) {
    if (inp.childNodes.length > 0) inp.innerHTML = '';
    _lastMsgInputSelOffsets = { start: 0, end: 0 };
    return;
  }

  let hasForeignElement = false;
  const textNodesToConvert = [];
  const children = Array.from(inp.childNodes);
  for (let i = 0; i < children.length; i++) {
    const ch = children[i];
    if (ch.nodeType === 3) {
      if (_textHasSupportedAppleEmoji(ch.nodeValue || '')) {
        textNodesToConvert.push(ch);
      }
    } else if (ch.nodeType === 1) {
      if (ch.classList && ch.classList.contains('catty-apple-emoji')) {
        if (ch.firstChild) {
          const em = ch.dataset.emoji || ch.textContent || '';
          ch.dataset.emoji = em;
          ch.textContent = '';
          ch.contentEditable = 'false';
        }
        continue;
      }
      if (ch.tagName === 'BR' && (!ch.dataset.cattySentinel || i === children.length - 1)) {
        continue;
      }
      hasForeignElement = true;
      break;
    } else {
      hasForeignElement = true;
      break;
    }
  }

  if (!hasForeignElement && textNodesToConvert.length === 0) {
    _syncMsgInputSentinel(inp);
    return;
  }

  const hadFocus = document.activeElement === inp;
  const prevScrollTop = inp.scrollTop;
  const offsets = hadFocus ? _getMsgInputSelectionOffsets(inp) : null;

  if (hasForeignElement) {
    const frag = _buildMsgInputFragment(text, false);
    inp.innerHTML = '';
    inp.appendChild(frag);
  } else {
    for (const tn of textNodesToConvert) {
      if (!tn.parentNode) continue;
      const frag = _buildMsgInputFragment(tn.nodeValue || '', true);
      tn.parentNode.replaceChild(frag, tn);
    }
    _syncMsgInputSentinel(inp);
  }

  inp.scrollTop = prevScrollTop;
  if (hadFocus && offsets) {
    _setMsgInputSelectionOffsets(inp, offsets.start, offsets.end);
  }
}

function setMsgInputText(str, focusAtEnd = false) {
  const inp = $('msg-input');
  if (!inp) return;
  _ensureMsgInputSelectionTracker(inp);
  const text = String(str || '');
  if (inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') {
    inp.value = text;
    autoResizeMsgInput();
    if (focusAtEnd) {
      inp.focus();
      inp.setSelectionRange(text.length, text.length);
    }
    return;
  }
  inp.innerHTML = '';
  if (text) inp.appendChild(_buildMsgInputFragment(text, false));
  _lastMsgInputSelOffsets = { start: text.length, end: text.length };
  autoResizeMsgInput();
  if (focusAtEnd) {
    _setMsgInputSelectionOffsets(inp, text.length, text.length);
  }
}

function autoResizeMsgInput() {
  const inp = $('msg-input');
  if (!inp) return;
  const prevScroll = inp.scrollTop;
  const curH = inp.style.height ? parseFloat(inp.style.height) : inp.clientHeight;
  inp.style.height = '36px';
  const targetH = Math.min(120, Math.max(36, inp.scrollHeight));
  inp.style.height = targetH + 'px';
  if (prevScroll > 0 && targetH >= 120) {
    inp.scrollTop = prevScroll;
  } else if (curH !== targetH && prevScroll > 0) {
    inp.scrollTop = prevScroll;
  }
}

function toggleTtlMenu(e) {
  e.stopPropagation();
  const m = $('ttl-menu');
  const open = m.style.display !== 'flex';
  closePopovers();
  if (open) {
    m.querySelectorAll('.ttl-opt').forEach((el) => {
      el.classList.toggle('active', Number(el.dataset.ttl) === chatTtlSeconds);
    });
    m.style.display = 'flex';
  }
}

function setChatTtl(sec) {
  chatTtlSeconds = Number(sec) || 0;
  $('ttl-menu').style.display = 'none';
  const btn = $('hdr-ttl-btn');
  if (btn) {
    btn.classList.toggle('active-toggle', chatTtlSeconds > 0);
    btn.textContent = chatTtlSeconds > 0 ? `⏱️ ${formatTtlLabel(chatTtlSeconds)}` : '⏱️';
  }
}

function closePopovers() {
  const p1 = $('emoji-sticker-popover');
  const p2 = $('ttl-menu');
  if (p1) p1.style.display = 'none';
  if (p2) p2.style.display = 'none';
}

// --- EMOJI / STICKERS / FORMATTING POPOVER ---
function toggleEmojiPopover(e) {
  e.stopPropagation();
  const pop = $('emoji-sticker-popover');
  const open = pop.style.display !== 'flex';
  closePopovers();
  if (open) {
    renderPopoverContent();
    pop.style.display = 'flex';
  }
}

let activePopoverTab = 'stickers';
let activeEmojiCat = 0; // -1 = recent, 0..8 = Apple catalog categories
let emojiSearchQuery = '';

function _getRecentEmojis() {
  try {
    const arr = JSON.parse(localStorage.getItem(cattyScopedKey('catty_recent_emojis')) || '[]');
    return Array.isArray(arr) ? arr.slice(0, 32) : [];
  } catch (e) {
    return [];
  }
}

function _recordRecentEmoji(em) {
  try {
    const arr = _getRecentEmojis().filter((x) => x !== em);
    arr.unshift(em);
    localStorage.setItem(cattyScopedKey('catty_recent_emojis'), JSON.stringify(arr.slice(0, 32)));
  } catch (e) {}
}

function switchPopoverTab(tab) {
  activePopoverTab = tab;
  document.querySelectorAll('.popover-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  renderPopoverContent();
}

function _renderEmojiGridItems(gridBox) {
  gridBox.innerHTML = '';
  const pack = window.CATTY_APPLE_EMOJI;
  const items = pack && Array.isArray(pack.items) ? pack.items : [];
  const q = emojiSearchQuery.trim().toLowerCase();

  let list = [];
  if (q) {
    list = items.filter((row) => (row[1] && row[1].toLowerCase().includes(q)) || row[0].includes(q)).slice(0, 160).map((row) => row[0]);
  } else if (activeEmojiCat === -1) {
    list = _getRecentEmojis();
    if (!list.length && typeof CATTY_EMOJIS !== 'undefined') list = CATTY_EMOJIS.slice(0, 24);
  } else if (items.length) {
    list = items.filter((row) => row[2] === activeEmojiCat).map((row) => row[0]);
  } else if (typeof CATTY_EMOJIS !== 'undefined') {
    list = CATTY_EMOJIS;
  }

  if (!list.length) {
    const empty = document.createElement('div');
    empty.style.cssText = 'grid-column:1 / -1;text-align:center;padding:28px 8px;color:var(--text-muted);font-size:13px;';
    empty.textContent = q ? 'Эмодзи по запросу не найдены' : 'Список пока пуст';
    gridBox.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  for (const em of list) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'emoji-cell';
    if (typeof createAppleEmojiNode === 'function') {
      btn.appendChild(createAppleEmojiNode(em, 24, true));
    } else {
      btn.textContent = em;
    }
    btn.onmousedown = (ev) => {
      ev.preventDefault();
    };
    btn.onclick = () => {
      _recordRecentEmoji(em);
      insertIntoInput(em);
    };
    frag.appendChild(btn);
  }
  gridBox.appendChild(frag);
}

function renderPopoverContent() {
  const box = $('popover-grid-container');
  if (!box) return;
  box.innerHTML = '';
  if (activePopoverTab === 'stickers') {
    box.className = 'stickers-grid';
    for (const [sid, st] of Object.entries(CATTY_STICKERS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sticker-cell';
      btn.innerHTML = st.svg;
      const lbl = document.createElement('span');
      lbl.textContent = st.label;
      btn.appendChild(lbl);
      btn.onclick = () => sendStickerMsg(sid);
      box.appendChild(btn);
    }
  } else {
    box.className = 'emoji-picker-controls';
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'emoji-search-input';
    search.placeholder = 'Поиск эмодзи (смайл, огонь, сердце...)';
    search.value = emojiSearchQuery;
    search.onclick = (ev) => ev.stopPropagation();

    const catBar = document.createElement('div');
    catBar.className = 'emoji-cat-bar';

    const gridBox = document.createElement('div');
    gridBox.className = 'emoji-grid';

    const pack = window.CATTY_APPLE_EMOJI;
    const cats = [{ id: -1, icon: '🕒', name: 'Недавние' }].concat(
      pack && Array.isArray(pack.categories) ? pack.categories : [{ id: 0, icon: '😀', name: 'Все' }]
    );

    const renderCats = () => {
      catBar.innerHTML = '';
      cats.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'emoji-cat-btn' + (!emojiSearchQuery && activeEmojiCat === c.id ? ' active' : '');
        b.title = c.name;
        if (typeof createAppleEmojiNode === 'function' && c.id >= 0) {
          b.appendChild(createAppleEmojiNode(c.icon, 18, true));
        } else {
          b.textContent = c.icon;
          b.style.fontSize = '15px';
        }
        b.onmousedown = (ev) => {
          ev.preventDefault();
        };
        b.onclick = (ev) => {
          ev.stopPropagation();
          emojiSearchQuery = '';
          search.value = '';
          activeEmojiCat = c.id;
          renderCats();
          _renderEmojiGridItems(gridBox);
        };
        catBar.appendChild(b);
      });
    };

    search.oninput = () => {
      emojiSearchQuery = search.value;
      renderCats();
      _renderEmojiGridItems(gridBox);
    };

    renderCats();
    _renderEmojiGridItems(gridBox);
    box.append(search, catBar, gridBox);
  }
}

function insertIntoInput(str) {
  const inp = $('msg-input');
  if (!inp) return;
  _ensureMsgInputSelectionTracker(inp);
  const rawStr = String(str || '');
  if (!rawStr) return;
  if (inp.tagName === 'TEXTAREA' || inp.tagName === 'INPUT') {
    const start = inp.selectionStart ?? inp.value.length;
    const end = inp.selectionEnd ?? inp.value.length;
    const next = inp.value.slice(0, start) + rawStr + inp.value.slice(end);
    inp.value = next;
    autoResizeMsgInput();
    inp.focus();
    const pos = start + rawStr.length;
    inp.setSelectionRange(pos, pos);
    return;
  }

  const textBefore = getMsgInputText(inp);
  const { start, end } = _getMsgInputSelectionOffsets(inp);
  const safeStart = _snapMsgInputOffsetToBoundary(textBefore, start);
  const safeEnd = _snapMsgInputOffsetToBoundary(textBefore, end, true);
  const nextPos = safeStart + rawStr.length;

  const sel = window.getSelection();
  let useDomIncremental = Boolean(
    sel &&
    sel.rangeCount > 0 &&
    inp.contains(sel.getRangeAt(0).startContainer) &&
    inp.contains(sel.getRangeAt(0).endContainer)
  );

  if (useDomIncremental) {
    try {
      const range = sel.getRangeAt(0);
      // Avoid inserting inside a non-editable emoji span
      const startSpan = range.startContainer.nodeType === 1
        ? range.startContainer.closest('.catty-apple-emoji')
        : (range.startContainer.parentElement ? range.startContainer.parentElement.closest('.catty-apple-emoji') : null);
      if (startSpan && inp.contains(startSpan)) {
        const p = _resolveMsgInputDomPoint(inp, safeStart);
        range.setStart(p.node, p.offset);
        const p2 = _resolveMsgInputDomPoint(inp, safeEnd);
        range.setEnd(p2.node, p2.offset);
      }
      if (!range.collapsed) range.deleteContents();

      const frag = document.createDocumentFragment();
      const parts = rawStr.split('\n');
      for (let pi = 0; pi < parts.length; pi++) {
        if (parts[pi]) frag.appendChild(_buildMsgInputFragment(parts[pi], true));
        if (pi < parts.length - 1) frag.appendChild(document.createElement('br'));
      }
      const lastInserted = frag.lastChild;
      if (lastInserted) {
        range.insertNode(frag);
        range.setStartAfter(lastInserted);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      _syncMsgInputSentinel(inp);
      _lastMsgInputSelOffsets = { start: nextPos, end: nextPos };
      autoResizeMsgInput();
      _scrollMsgInputCaretIntoView(inp, range);
      return;
    } catch (_err) {
      useDomIncremental = false;
    }
  }

  const next = textBefore.slice(0, safeStart) + rawStr + textBefore.slice(safeEnd);
  setMsgInputText(next, false);
  _setMsgInputSelectionOffsets(inp, nextPos, nextPos);
}

function wrapSelection(prefix, suffix) {
  const inp = $('msg-input');
  if (!inp) return;
  const text = getMsgInputText(inp);
  const { start, end } = _getMsgInputSelectionOffsets(inp);
  const safeStart = _snapMsgInputOffsetToBoundary(text, start);
  const safeEnd = _snapMsgInputOffsetToBoundary(text, end, true);
  const sel = text.slice(safeStart, safeEnd) || 'текст';
  const replaced = prefix + sel + suffix;
  const next = text.slice(0, safeStart) + replaced + text.slice(safeEnd);
  setMsgInputText(next, false);
  _setMsgInputSelectionOffsets(inp, safeStart + prefix.length, safeStart + prefix.length + sel.length);
}

async function sendStickerMsg(stickerId) {
  if (!ws || ws.readyState !== 1) return;
  closePopovers();
  const replyId = replyTarget ? replyTarget.id : null;
  const ttl = chatTtlSeconds > 0 ? chatTtlSeconds : null;
  try {
    await sendE2eeEnvelopeMessage({
      targetDm: currentGroupId === null ? currentChat : null,
      targetGroupId: currentGroupId,
      realType: 'sticker',
      bodyObj: { id: stickerId },
      replyToId: replyId,
      ttlSec: ttl,
    });
    clearComposerContext();
  } catch (e) {
    showCustomAlert('Ошибка шифрования', (e && e.message) || 'Не удалось зашифровать стикер');
  }
}

// --- FORWARD MESSAGE ---
function openForwardModal(msgId) {
  const m = currentMsgsCache.find((x) => Number(x.id) === Number(msgId));
  if (!m) return;
  forwardSourceMsg = m;
  const list = $('forward-targets-list');
  list.innerHTML = '';

  const addTarget = (icon, title, subtitle, onPick) => {
    const row = document.createElement('div');
    row.className = 'group-check-row';
    row.style.justifyContent = 'space-between';
    row.onclick = onPick;
    const left = document.createElement('div');
    left.style.fontWeight = '600';
    left.textContent = `${icon} ${title}`;
    const right = document.createElement('span');
    right.style.fontSize = '11px';
    right.style.color = 'var(--text-muted)';
    right.textContent = subtitle;
    row.append(left, right);
    list.appendChild(row);
  };

  addTarget('⭐', 'Избранное', 'Личные заметки', () => executeForward('dm', me));
  groupsList.forEach((g) => {
    addTarget('👥', g.name, `${(g.members || []).length} уч.`, () => executeForward('group', g.id));
  });
  const peers = new Set([...onlineUsers, ...knownUsers, ...Object.keys(lastMessages)]);
  peers.delete(me);
  Array.from(peers).sort().forEach((u) => {
    if (userPrefs.hiddenContacts.has(u)) return;
    addTarget('👤', u, onlineUsers.has(u) ? 'В сети' : 'Не в сети', () => executeForward('dm', u));
  });

  $('forward-modal').style.display = 'flex';
}

async function executeForward(kind, targetId) {
  if (!forwardSourceMsg || !ws || ws.readyState !== 1) return;
  const src = forwardSourceMsg;
  const fwdAuthor = src.forwarded_from || src.sender || src.from || me;
  $('forward-modal').style.display = 'none';
  forwardSourceMsg = null;

  const targetDm = kind === 'dm' ? targetId : null;
  const targetGroupId = kind === 'dm' ? null : targetId;
  const openTarget = () => {
    if (kind === 'dm') openChat(targetId);
    else openGroup(targetId);
  };

  let fwdType = src.msg_type;
  let fwdPlain = src.text;
  if (fwdType === 'poll' && src.poll) {
    fwdType = 'text';
    fwdPlain = `📊 Опрос: ${src.poll.question}\n` + (src.poll.options || []).map((o) => `• ${o}`).join('\n');
  }

  try {
    if (fwdType === 'sticker') {
      await sendE2eeEnvelopeMessage({
        targetDm,
        targetGroupId,
        realType: 'sticker',
        bodyObj: { id: fwdPlain || 'cat_hi' },
        forwardedFrom: fwdAuthor,
      });
      openTarget();
      return;
    }

    if (fwdType === 'call') {
      let callObj = {};
      try { callObj = JSON.parse(fwdPlain); } catch (e) {}
      await sendE2eeEnvelopeMessage({
        targetDm,
        targetGroupId,
        realType: 'call',
        bodyObj: { call: callObj },
        forwardedFrom: fwdAuthor,
      });
      openTarget();
      return;
    }

    if (fwdType === 'album' && Array.isArray(src._e2eeAlbum) && src._e2eeAlbum.length > 0) {
      await sendE2eeEnvelopeMessage({
        targetDm,
        targetGroupId,
        realType: 'album',
        bodyObj: { items: src._e2eeAlbum },
        rawUrls: src._e2eeAlbum.map((it) => it.u),
        forwardedFrom: fwdAuthor,
      });
      openTarget();
      return;
    }

    if (['image', 'video', 'audio', 'videonote', 'file'].includes(fwdType)) {
      const desc = src._e2eeMedia || (typeof getE2eeDescriptor === 'function' ? getE2eeDescriptor(src.text) : null);
      if (desc && desc.u && desc.k && desc.n) {
        await sendE2eeEnvelopeMessage({
          targetDm,
          targetGroupId,
          realType: fwdType,
          bodyObj: desc,
          rawUrls: [desc.u],
          forwardedFrom: fwdAuthor,
        });
        openTarget();
        return;
      }
    }

    if (kind === 'dm') {
      let payloadText = fwdPlain;
      if (fwdType === 'text') {
        const peerKey = await fetchPeerPubKey(targetId);
        payloadText = await encryptDirectMessage(peerKey, fwdPlain, getE2eeContext(me, targetId), me);
      }
      ws.send(JSON.stringify({ type: 'message', to: targetId, text: payloadText, msg_type: fwdType, forwarded_from: fwdAuthor }));
      openChat(targetId);
    } else {
      let payloadText = fwdPlain;
      if (fwdType === 'text') {
        let grp = groupsList.find((g) => g.id === targetId);
        if (!grp) {
          const r = await fetch(`/groups/${targetId}`, { headers: authHeaders() });
          if (r.ok) grp = await r.json();
        }
        const keysMap = await fetchPeerPubKeysBatch((grp && grp.members) || []);
        payloadText = await encryptGroupMessage(keysMap, fwdPlain, targetId, me);
      }
      ws.send(JSON.stringify({ type: 'group_message', group_id: targetId, text: payloadText, msg_type: fwdType, forwarded_from: fwdAuthor }));
      openGroup(targetId);
    }
  } catch (e) {
    showCustomAlert('Ошибка пересылки', e.message || 'Не удалось переслать сообщение');
  }
}

// --- PINS ---
async function loadChatPins() {
  currentPins = [];
  if (currentGroupId === null && !currentChat) {
    renderPinnedBar();
    return;
  }
  try {
    const url = currentGroupId !== null ? `/pins/group/${currentGroupId}` : `/pins/dm/${encodeURIComponent(currentChat)}`;
    const res = await fetch(url, { headers: authHeaders() });
    if (res.ok) {
      const data = await res.json();
      currentPins = await decryptPinsList(data.pins || []);
    }
  } catch (e) {}
  renderPinnedBar();
  if (mediaDrawerOpen && mediaDrawerTab === 'pins') renderMediaDrawer();
}

async function decryptPinsList(pins) {
  const out = [];
  const isGrp = currentGroupId !== null;
  const ctxTarget = isGrp ? currentGroupId : currentChat;
  for (const p of pins) {
    const item = Object.assign({}, p);
    const cached = currentMsgsCache.find((m) => Number(m.id) === Number(p.msg_id));
    if (cached) {
      item.preview = getMsgPreviewText(cached);
    } else if (typeof decryptAndUnpackMessage === 'function') {
      const clone = { msg_type: item.msg_type, text: item.text, sender: item.sender, from: item.sender };
      try {
        await decryptAndUnpackMessage(clone, ctxTarget, isGrp);
        item.preview = getMsgPreviewText(clone);
      } catch (e) {
        item.preview = '🔒 Зашифрованное сообщение';
      }
    } else {
      item.preview = getMsgPreviewText({ msg_type: item.msg_type, text: item.text });
    }
    out.push(item);
  }
  return out;
}

function renderPinnedBar() {
  const bar = $('pinned-bar');
  if (!bar) return;
  if (!currentPins.length) {
    bar.style.display = 'none';
    return;
  }
  const top = currentPins[0];
  $('pinned-bar-title').textContent = currentPins.length > 1 ? `📌 Закреплено (${currentPins.length}) · ${top.sender}` : `📌 Закреплено · ${top.sender}`;
  $('pinned-bar-preview').textContent = top.preview || 'Сообщение';
  bar.onclick = () => jumpToMessage(top.msg_id);
  bar.style.display = 'flex';
}

function togglePinMessage(msgId) {
  if (!ws || ws.readyState !== 1) return;
  const isPinned = currentPins.some((p) => Number(p.msg_id) === Number(msgId));
  const action = isPinned ? 'unpin_message' : 'pin_message';
  if (currentGroupId !== null) {
    ws.send(JSON.stringify({ type: action, scope: 'group', target: currentGroupId, id: Number(msgId) }));
  } else if (currentChat) {
    ws.send(JSON.stringify({ type: action, scope: 'dm', target: currentChat, id: Number(msgId) }));
  }
}

async function jumpToMessage(msgId) {
  let el = document.querySelector(`.msg-wrapper[data-msgid="${msgId}"]`);
  if (!el && typeof loadOlderMessagesUntil === 'function') {
    await loadOlderMessagesUntil(msgId);
    el = document.querySelector(`.msg-wrapper[data-msgid="${msgId}"]`);
  }
  if (!el) return showCustomAlert('Поиск', 'Сообщение не найдено в текущем окне.');
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const bubble = el.querySelector('.msg');
  if (bubble) {
    bubble.classList.remove('msg-highlight');
    void bubble.offsetWidth;
    bubble.classList.add('msg-highlight');
  }
}

// --- IN-CHAT SEARCH ---
function toggleChatSearch(forceState) {
  const bar = $('chat-search-bar');
  if (!bar) return;
  const open = forceState !== undefined ? forceState : bar.style.display !== 'flex';
  bar.style.display = open ? 'flex' : 'none';
  if (open) {
    $('chat-search-input').focus();
    runChatSearch();
  } else {
    $('chat-search-input').value = '';
    chatSearchMatches = [];
    chatSearchIdx = -1;
    $('chat-search-count').textContent = '0/0';
  }
}

function runChatSearch() {
  const q = ($('chat-search-input').value || '').trim().toLowerCase();
  if (!q) {
    chatSearchMatches = [];
    chatSearchIdx = -1;
    $('chat-search-count').textContent = '0/0';
    return;
  }
  chatSearchMatches = currentMsgsCache
    .filter((m) => getMsgPreviewText(m).toLowerCase().includes(q) || (m.sender || m.from || '').toLowerCase().includes(q))
    .map((m) => m.id);
  if (chatSearchMatches.length > 0) {
    chatSearchIdx = chatSearchMatches.length - 1;
    $('chat-search-count').textContent = `${chatSearchIdx + 1}/${chatSearchMatches.length}`;
    jumpToMessage(chatSearchMatches[chatSearchIdx]);
  } else {
    chatSearchIdx = -1;
    $('chat-search-count').textContent = '0/0';
  }
}

function stepChatSearch(dir) {
  if (!chatSearchMatches.length) return;
  chatSearchIdx = (chatSearchIdx + dir + chatSearchMatches.length) % chatSearchMatches.length;
  $('chat-search-count').textContent = `${chatSearchIdx + 1}/${chatSearchMatches.length}`;
  jumpToMessage(chatSearchMatches[chatSearchIdx]);
}

// --- SHARED MEDIA DRAWER ---
function toggleMediaDrawer(forceState) {
  mediaDrawerOpen = forceState !== undefined ? forceState : !mediaDrawerOpen;
  const drawer = $('media-drawer');
  if (drawer) drawer.classList.toggle('open', mediaDrawerOpen);
  const btn = $('hdr-drawer-btn');
  if (btn) btn.classList.toggle('active-toggle', mediaDrawerOpen);
  if (mediaDrawerOpen) renderMediaDrawer();
}

function switchDrawerTab(tab) {
  mediaDrawerTab = tab;
  document.querySelectorAll('.drawer-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  renderMediaDrawer();
}

function renderMediaDrawer() {
  const body = $('media-drawer-body');
  if (!body) return;
  body.innerHTML = '';

  if (mediaDrawerTab === 'media') {
    const items = [];
    currentMsgsCache.forEach((m) => {
      if (m.msg_type === 'image') items.push({ type: 'image', url: m._e2eeMedia || m.text, id: m.id });
      else if (m.msg_type === 'video') items.push({ type: 'video', url: m._e2eeMedia || m.text, id: m.id });
      else if (m.msg_type === 'album') {
        if (Array.isArray(m._e2eeAlbum) && m._e2eeAlbum.length) {
          m._e2eeAlbum.forEach((it) => items.push({ type: 'image', url: it, id: m.id }));
        } else {
          try {
            JSON.parse(m.text).forEach((u) => items.push({ type: 'image', url: u, id: m.id }));
          } catch (e) {}
        }
      }
    });
    if (!items.length) {
      body.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px;font-size:13px'>Нет фото или видео</div>";
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'drawer-media-grid';
    items.slice().reverse().forEach((it) => {
      if (it.type === 'image') {
        const img = document.createElement('img');
        img.className = 'drawer-media-thumb';
        const desc = typeof getE2eeDescriptor === 'function' ? getE2eeDescriptor(it.url) : null;
        if (desc && typeof resolveE2eeMediaUrl === 'function') {
          resolveE2eeMediaUrl(desc).then((u) => { img.src = u; }).catch(() => {});
        } else {
          img.src = mediaUrl(it.url);
        }
        img.onclick = () => openLightbox(it.url);
        grid.appendChild(img);
      } else {
        const box = document.createElement('div');
        box.className = 'drawer-media-thumb';
        box.style.display = 'flex';
        box.style.alignItems = 'center';
        box.style.justifyContent = 'center';
        box.style.background = 'var(--bg-surface)';
        box.textContent = '🎬 Видео';
        box.style.fontSize = '11px';
        box.onclick = () => jumpToMessage(it.id);
        grid.appendChild(box);
      }
    });
    body.appendChild(grid);
  } else if (mediaDrawerTab === 'files') {
    const files = currentMsgsCache.filter((m) => m.msg_type === 'file').slice().reverse();
    if (!files.length) {
      body.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px;font-size:13px'>Нет файлов</div>";
      return;
    }
    files.forEach((m) => {
      let meta = { url: m.text, name: 'Файл', size: 0 };
      try {
        const p = JSON.parse(m.text);
        if (p && p.url) meta = p;
      } catch (e) {}
      const row = document.createElement('div');
      row.className = 'drawer-item-row';
      row.onclick = () => downloadFile(m._e2eeMedia || meta.url, meta.name || 'file', { interactive: true });

      const nameEl = document.createElement('div');
      nameEl.style.fontWeight = '700';
      nameEl.style.fontSize = '13px';
      nameEl.style.wordBreak = 'break-all';
      nameEl.textContent = `📎 ${meta.name || 'Файл'}`;

      const infoEl = document.createElement('div');
      infoEl.style.fontSize = '11px';
      infoEl.style.color = 'var(--text-muted)';
      infoEl.textContent = `${meta.size ? formatBytes(meta.size) : ''} · ${(m.created_at || '').slice(11, 16)}`;

      row.append(nameEl, infoEl);
      body.appendChild(row);
    });
  } else if (mediaDrawerTab === 'voice') {
    const voices = currentMsgsCache.filter((m) => m.msg_type === 'audio' || m.msg_type === 'videonote').slice().reverse();
    if (!voices.length) {
      body.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px;font-size:13px'>Нет голосовых или кружков</div>";
      return;
    }
    voices.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'drawer-item-row';
      row.onclick = () => jumpToMessage(m.id);
      const icon = m.msg_type === 'videonote' ? '🎥 Видеокружочек' : '🎤 Голосовое';
      const title = document.createElement('div');
      title.style.fontWeight = '700';
      title.style.fontSize = '13px';
      title.textContent = `${icon} · ${m.sender || m.from}`;
      const sub = document.createElement('div');
      sub.style.fontSize = '11px';
      sub.style.color = 'var(--text-muted)';
      sub.textContent = (m.created_at || '').slice(0, 16).replace('T', ' ');
      row.append(title, sub);
      body.appendChild(row);
    });
  } else if (mediaDrawerTab === 'pins') {
    if (!currentPins.length) {
      body.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px;font-size:13px'>Нет закреплённых сообщений</div>";
      return;
    }
    currentPins.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'drawer-item-row';
      const top = document.createElement('div');
      top.style.display = 'flex';
      top.style.justifyContent = 'space-between';
      top.style.alignItems = 'center';
      const who = document.createElement('span');
      who.style.fontSize = '11px';
      who.style.fontWeight = '700';
      who.style.color = 'var(--accent)';
      who.textContent = `📌 ${p.sender}`;
      const unpinBtn = document.createElement('button');
      unpinBtn.className = 'folder-tab';
      unpinBtn.textContent = 'Открепить';
      unpinBtn.onclick = (ev) => {
        ev.stopPropagation();
        togglePinMessage(p.msg_id);
      };
      top.append(who, unpinBtn);
      const txt = document.createElement('div');
      txt.style.fontSize = '13px';
      txt.textContent = p.preview || '';
      row.append(top, txt);
      row.onclick = () => jumpToMessage(p.msg_id);
      body.appendChild(row);
    });
  }
}

// --- GROUP POLLS ---
function openPollModal() {
  if (currentGroupId === null) return;
  $('poll-question-input').value = '';
  $('poll-multi-check').checked = false;
  $('poll-anon-check').checked = false;
  const wrap = $('poll-options-inputs');
  wrap.innerHTML = '';
  addPollOptionInput();
  addPollOptionInput();
  $('poll-modal').style.display = 'flex';
  setTimeout(() => $('poll-question-input').focus(), 40);
}

function addPollOptionInput() {
  const wrap = $('poll-options-inputs');
  if (wrap.children.length >= 8) return;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'studio-input';
  inp.placeholder = `Вариант ${wrap.children.length + 1}`;
  inp.maxLength = 120;
  wrap.appendChild(inp);
}

async function submitPoll() {
  if (currentGroupId === null || !ws || ws.readyState !== 1) return;
  const question = ($('poll-question-input').value || '').trim();
  const opts = Array.from($('poll-options-inputs').querySelectorAll('input'))
    .map((i) => i.value.trim())
    .filter(Boolean);
  if (!question) return showCustomAlert('Опрос', 'Введите вопрос опроса');
  if (opts.length < 2) return showCustomAlert('Опрос', 'Укажите минимум 2 варианта ответа');
  try {
    let grp = groupsList.find((g) => g.id === currentGroupId);
    if (!grp) {
      const r = await fetch(`/groups/${currentGroupId}`, { headers: authHeaders() });
      if (r.ok) grp = await r.json();
    }
    const keysMap = await fetchPeerPubKeysBatch((grp && grp.members) || []);
    const encQuestion = await encryptGroupMessage(keysMap, JSON.stringify({ q: question, opts }), currentGroupId, me);
    ws.send(
      JSON.stringify({
        type: 'group_create_poll',
        group_id: currentGroupId,
        question: encQuestion,
        options: opts.map((_, i) => String(i)),
        multi_choice: $('poll-multi-check').checked,
        is_anonymous: $('poll-anon-check').checked,
      })
    );
    $('poll-modal').style.display = 'none';
  } catch (e) {
    showCustomAlert('Ошибка шифрования', (e && e.message) || 'Не удалось зашифровать опрос');
  }
}

function renderPollCard(container, poll) {
  container.innerHTML = '';
  container.className = 'poll-card';
  container.dataset.pollId = String(poll.id);

  const q = document.createElement('div');
  q.className = 'poll-question';
  q.textContent = '📊 ' + poll.question;

  const meta = document.createElement('div');
  meta.className = 'poll-meta';
  const tags = [poll.is_anonymous ? 'Анонимный' : 'Открытый'];
  if (poll.multi_choice) tags.push('Несколько вариантов');
  tags.push(`Голосов: ${poll.total_voters || 0}`);
  meta.textContent = tags.join(' · ');

  container.append(q, meta);

  const totalVotes = (poll.counts || []).reduce((a, b) => a + b, 0);
  const myVotes = new Set(poll.my_votes || []);
  (poll.options || []).forEach((optText, idx) => {
    const cnt = (poll.counts && poll.counts[idx]) || 0;
    const pct = totalVotes > 0 ? Math.round((cnt / totalVotes) * 100) : 0;
    const isVoted = myVotes.has(idx);

    const opt = document.createElement('div');
    opt.className = 'poll-opt' + (isVoted ? ' voted' : '');
    if (!poll.is_anonymous && poll.voters_by_opt && poll.voters_by_opt[idx]?.length) {
      opt.title = 'Проголосовали: ' + poll.voters_by_opt[idx].join(', ');
    }
    opt.onclick = () => {
      if (ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'poll_vote', poll_id: poll.id, option_idx: idx }));
      }
    };

    const fill = document.createElement('div');
    fill.className = 'poll-fill';
    fill.style.width = `${pct}%`;

    const lbl = document.createElement('span');
    lbl.className = 'poll-opt-text';
    lbl.textContent = (isVoted ? '✓ ' : '') + optText;

    const pLbl = document.createElement('span');
    pLbl.className = 'poll-pct';
    pLbl.textContent = `${pct}% (${cnt})`;

    opt.append(fill, lbl, pLbl);
    container.appendChild(opt);
  });
}

function handlePollUpdate(d) {
  if (!d || !d.poll) return;
  currentMsgsCache.forEach((m) => {
    if (m.msg_type === 'poll' && m.poll && Number(m.poll.id) === Number(d.poll_id)) {
      m.poll = d.poll;
    }
  });
  const card = document.querySelector(`.poll-card[data-poll-id="${d.poll_id}"]`);
  if (card) renderPollCard(card, d.poll);
}

// --- CIRCULAR VIDEO NOTE RECORDER & DETAILED PLAYER ---
let vnRecordedMime = 'video/webm';

function pickSupportedVideoNoteMime() {
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
    'video/mp4',
  ];
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

async function openVideoNoteModal() {
  if (!currentChat && currentGroupId === null) return;
  vnTargetChat = currentChat;
  vnTargetGroup = currentGroupId;
  vnDiscard = false;
  vnSeconds = 0;
  $('vn-timer').textContent = '0:00 / 1:00';
  $('vn-start-btn').style.display = 'inline-block';
  $('vn-stop-btn').style.display = 'none';
  $('videonote-modal').style.display = 'flex';
  try {
    vnStream = await acquirePreferredMediaStream(640, 640);
    const audioTracks = vnStream.getAudioTracks();
    if (!audioTracks || audioTracks.length === 0 || !audioTracks.some((t) => t.readyState === 'live')) {
      showCustomAlert('Микрофон', 'Аудиодорожка не обнаружена — кружок запишется без звука.');
    } else {
      audioTracks.forEach((t) => { t.enabled = true; });
    }
    const vid = $('vn-preview-video');
    vid.srcObject = vnStream;
    vid.muted = true;
    await vid.play().catch(() => {});
  } catch (e) {
    closeVideoNoteModal();
    showCustomAlert('Камера / Микрофон', 'Не удалось получить доступ к камере и микрофону для записи кружочка.');
  }
}

function startVideoNoteRec() {
  if (!vnStream) return;
  vnChunks = [];
  vnDiscard = false;
  vnStream.getAudioTracks().forEach((t) => { t.enabled = true; });
  const chosenMime = pickSupportedVideoNoteMime();
  vnRecordedMime = chosenMime || 'video/webm';
  const recOpts = { videoBitsPerSecond: 1500000, audioBitsPerSecond: 128000 };
  if (chosenMime) recOpts.mimeType = chosenMime;

  try {
    vnRecorder = new MediaRecorder(vnStream, recOpts);
  } catch (err) {
    vnRecorder = new MediaRecorder(vnStream);
    vnRecordedMime = vnRecorder.mimeType || 'video/webm';
  }

  vnRecorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) vnChunks.push(ev.data);
  };
  vnRecorder.onstop = async () => {
    clearInterval(vnTimerInterval);
    vnTimerInterval = null;
    const chunks = vnChunks.slice();
    const shouldSend = !vnDiscard && chunks.length > 0;
    const tc = vnTargetChat;
    const tg = vnTargetGroup;
    const mimeOut = (vnRecordedMime || 'video/webm').split(';')[0];
    const ext = mimeOut.includes('mp4') ? 'mp4' : 'webm';
    closeVideoNoteModal(false);
    if (!shouldSend) return;
    const blob = new Blob(chunks, { type: mimeOut });
    const file = new File([blob], `videonote_${Date.now()}.${ext}`, { type: mimeOut });
    await uploadAndSendFile(file, file.name, false, tc, tg, 'videonote');
  };
  vnRecorder.start(200);
  $('vn-start-btn').style.display = 'none';
  $('vn-stop-btn').style.display = 'inline-block';
  vnSeconds = 0;
  const started = Date.now();
  vnTimerInterval = setInterval(() => {
    vnSeconds = Math.floor((Date.now() - started) / 1000);
    const m = Math.floor(vnSeconds / 60);
    const s = vnSeconds % 60;
    $('vn-timer').textContent = `${m}:${s < 10 ? '0' : ''}${s} / 1:00`;
    if (vnSeconds >= 60) stopVideoNoteRec();
  }, 250);
}

function stopVideoNoteRec() {
  if (vnRecorder && vnRecorder.state !== 'inactive') {
    vnRecorder.stop();
  }
}

function closeVideoNoteModal(discard = true) {
  if (discard) {
    vnDiscard = true;
    if (vnRecorder && vnRecorder.state !== 'inactive') {
      try {
        vnRecorder.stop();
      } catch (e) {}
    }
  }
  clearInterval(vnTimerInterval);
  vnTimerInterval = null;
  if (vnStream) {
    vnStream.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch (e) {}
    });
    vnStream = null;
  }
  const vid = $('vn-preview-video');
  if (vid) vid.srcObject = null;
  $('videonote-modal').style.display = 'none';
}

let vnViewerCurrentRawUrl = '';
let vnViewerSourceVideo = null;

function muteAllInlineVideoNotes(exceptVideo = null) {
  try {
    document.querySelectorAll('.videonote-wrap').forEach((wrap) => {
      const vid = wrap.querySelector('video');
      const btn = wrap.querySelector('.videonote-mute-btn');
      if (vid && vid !== exceptVideo) {
        vid.muted = true;
        if (btn) btn.textContent = '🔇';
      }
    });
  } catch (e) {}
}
window.muteAllInlineVideoNotes = muteAllInlineVideoNotes;

function openVideoNoteViewer(rawUrl, sourceVideoEl = null) {
  if (typeof stopActiveVoice === 'function') stopActiveVoice();
  muteAllInlineVideoNotes(null);
  if (sourceVideoEl && !sourceVideoEl.muted) {
    sourceVideoEl.muted = true;
  }
  vnViewerSourceVideo = sourceVideoEl;
  vnViewerCurrentRawUrl = rawUrl;

  const modal = $('videonote-player-modal');
  const v = $('vn-viewer-video');
  const stage = $('vn-viewer-stage');
  const seek = $('vn-viewer-seek');
  const vol = $('vn-viewer-vol');
  const timeLbl = $('vn-viewer-time');
  const playBtn = $('vn-viewer-play');
  if (!modal || !v) return;

  stage.classList.remove('rect');
  const shapeBtn = $('vn-viewer-shape');
  if (shapeBtn) shapeBtn.textContent = '▢ Полный кадр';

  v.muted = false;
  v.volume = Math.max(0, Math.min(1, Number(vol ? vol.value : 100) / 100));
  v.playbackRate = 1;
  document.querySelectorAll('.vn-speed-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.speed === '1');
  });
  seek.value = '0';
  timeLbl.textContent = '0:00 / 0:00';
  playBtn.textContent = '⏸';

  v.onloadedmetadata = () => {
    const dur = isFinite(v.duration) ? v.duration : 0;
    timeLbl.textContent = `${formatDuration(v.currentTime)} / ${formatDuration(dur)}`;
  };
  v.ontimeupdate = () => {
    const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (dur > 0) {
      seek.value = String(Math.round((v.currentTime / dur) * 1000));
    }
    timeLbl.textContent = `${formatDuration(v.currentTime)} / ${formatDuration(dur)}`;
  };
  v.onended = () => {
    playBtn.textContent = '▶';
  };

  modal.style.display = 'flex';
  const desc = typeof getE2eeDescriptor === 'function' ? getE2eeDescriptor(rawUrl) : null;
  if (desc && typeof resolveE2eeMediaUrl === 'function') {
    v.removeAttribute('src');
    timeLbl.textContent = '⏳ Расшифровка...';
    resolveE2eeMediaUrl(desc).then((u) => {
      if (vnViewerCurrentRawUrl !== rawUrl) return;
      v.src = u;
      v.play().catch(() => { playBtn.textContent = '▶'; });
    }).catch(() => {
      timeLbl.textContent = 'Ошибка';
      playBtn.textContent = '▶';
    });
  } else {
    v.src = mediaUrl(rawUrl);
    v.play().catch(() => {
      playBtn.textContent = '▶';
    });
  }
}

function closeVideoNoteViewer() {
  const modal = $('videonote-player-modal');
  const v = $('vn-viewer-video');
  if (v) {
    v.pause();
    v.removeAttribute('src');
    v.load();
  }
  if (modal) modal.style.display = 'none';
  vnViewerSourceVideo = null;
}

function toggleVnViewerPlay() {
  const v = $('vn-viewer-video');
  const playBtn = $('vn-viewer-play');
  if (!v) return;
  if (v.paused) {
    v.muted = false;
    v.play().catch(() => {});
    if (playBtn) playBtn.textContent = '⏸';
  } else {
    v.pause();
    if (playBtn) playBtn.textContent = '▶';
  }
}

function seekVnViewer(val) {
  const v = $('vn-viewer-video');
  if (!v || !isFinite(v.duration) || v.duration <= 0) return;
  v.currentTime = (Number(val) / 1000) * v.duration;
}

function setVnViewerVolume(val) {
  const v = $('vn-viewer-video');
  if (!v) return;
  const vol = Math.max(0, Math.min(1, Number(val) / 100));
  v.volume = vol;
  v.muted = vol === 0;
}

function setVnViewerSpeed(speed) {
  const v = $('vn-viewer-video');
  if (!v) return;
  const rate = Number(speed) || 1;
  v.playbackRate = rate;
  document.querySelectorAll('.vn-speed-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.speed) === rate);
  });
}

function toggleVnViewerShape() {
  const stage = $('vn-viewer-stage');
  const btn = $('vn-viewer-shape');
  if (!stage) return;
  const isRect = stage.classList.toggle('rect');
  if (btn) btn.textContent = isRect ? '◯ Круг' : '▢ Полный кадр';
}

function downloadVnViewer() {
  if (vnViewerCurrentRawUrl) {
    const desc = typeof getE2eeDescriptor === 'function' ? getE2eeDescriptor(vnViewerCurrentRawUrl) : null;
    if (desc) {
      downloadFile(desc, desc.name || 'videonote.webm', { interactive: true });
      return;
    }
    const rawPath = String(vnViewerCurrentRawUrl || '').split('?')[0];
    const ext = typeof getFileExt === 'function' ? (getFileExt(rawPath) || '.webm') : '.webm';
    downloadFile(vnViewerCurrentRawUrl, 'videonote' + ext, { interactive: true });
  }
}

function buildVideoNotePlayer(m) {
  const mediaSrc = m._e2eeMedia || m.text;
  const desc = typeof getE2eeDescriptor === 'function' ? getE2eeDescriptor(mediaSrc) : null;
  const wrap = document.createElement('div');
  wrap.className = 'videonote-wrap';
  wrap.title = 'Нажмите, чтобы открыть крупный плеер со звуком';
  const v = document.createElement('video');
  if (desc && typeof resolveE2eeMediaUrl === 'function') {
    resolveE2eeMediaUrl(desc).then((u) => { v.src = u; }).catch(() => {});
  } else {
    v.src = mediaUrl(m.text);
  }
  v.loop = true;
  v.muted = true;
  v.volume = 1.0;
  v.playsInline = true;
  v.autoplay = true;
  v.preload = 'metadata';

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'videonote-ring');
  svg.setAttribute('viewBox', '0 0 100 100');
  const circ = 2 * Math.PI * 48;
  const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  circle.setAttribute('cx', '50');
  circle.setAttribute('cy', '50');
  circle.setAttribute('r', '48');
  circle.setAttribute('fill', 'none');
  circle.setAttribute('stroke', 'var(--accent)');
  circle.setAttribute('stroke-width', '3');
  circle.setAttribute('stroke-dasharray', String(circ));
  circle.setAttribute('stroke-dashoffset', String(circ));
  svg.appendChild(circle);

  const expandHint = document.createElement('div');
  expandHint.className = 'videonote-expand-hint';
  expandHint.textContent = '⤢';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'videonote-mute-btn';
  muteBtn.textContent = '🔇';
  muteBtn.title = 'Включить / выключить звук';

  v.ontimeupdate = () => {
    if (v.duration && isFinite(v.duration)) {
      const pct = v.currentTime / v.duration;
      circle.setAttribute('stroke-dashoffset', String(circ * (1 - pct)));
    }
  };

  muteBtn.onclick = (ev) => {
    ev.stopPropagation();
    if (v.muted) {
      if (typeof stopActiveVoice === 'function') stopActiveVoice();
      muteAllInlineVideoNotes(v);
      v.muted = false;
      v.volume = 1.0;
      if (v.paused || (v.duration && v.currentTime >= v.duration - 0.1)) {
        v.currentTime = 0;
      }
      v.play().catch(() => {});
      muteBtn.textContent = '🔊';
    } else {
      v.muted = true;
      muteBtn.textContent = '🔇';
    }
  };

  wrap.onclick = () => {
    v.muted = true;
    muteBtn.textContent = '🔇';
    openVideoNoteViewer(mediaSrc, v);
  };

  wrap.append(v, svg, expandHint, muteBtn);
  return wrap;
}

// --- SPACIOUS MULTI-SCREEN GROUP INFO & SETTINGS HUB ---
let activeGroupInfoId = null;
let activeGroupInfoObj = null;
let activeGroupInfoView = 'overview'; // 'overview' | 'members' | 'admins' | 'edit'
let activeGroupMediaTab = 'media';
let activeGroupHistoryCache = [];
let groupMemberSearchQuery = '';
let _groupDirCandidates = [];

function _closeGroupInfoPopovers() {
  const sMenu = $('gi-sound-menu');
  const mMenu = $('gi-more-menu');
  if (sMenu) sMenu.style.display = 'none';
  if (mMenu) mMenu.style.display = 'none';
}

function closeGroupInfoModal() {
  _closeGroupInfoPopovers();
  const modal = $('group-info-modal');
  if (modal) modal.style.display = 'none';
}

function handleGroupInfoBack() {
  if (activeGroupInfoView !== 'overview') {
    switchGroupInfoView('overview');
  } else {
    closeGroupInfoModal();
  }
}

function switchGroupInfoView(view) {
  activeGroupInfoView = view || 'overview';
  _closeGroupInfoPopovers();
  ['overview', 'members', 'admins', 'edit'].forEach((v) => {
    const el = $(`gi-view-${v}`);
    if (el) el.style.display = activeGroupInfoView === v ? 'flex' : 'none';
  });
  const titleMap = {
    overview: 'Инфо о группе',
    members: 'Участники группы',
    admins: 'Администраторы',
    edit: 'Настройки группы',
  };
  if ($('gi-topbar-title')) $('gi-topbar-title').textContent = titleMap[activeGroupInfoView] || 'Группа';
  if ($('gi-back-btn')) {
    $('gi-back-btn').textContent = activeGroupInfoView === 'overview' ? '✖ Закрыть' : '❮ Назад';
  }
  const grp = activeGroupInfoObj;
  const myRole = grp ? ((grp.roles && grp.roles[me]) || (grp.owner === me ? 'owner' : 'member')) : 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';
  if ($('gi-edit-toggle-btn')) {
    $('gi-edit-toggle-btn').style.display = (activeGroupInfoView === 'overview' && canManage) ? 'inline-flex' : 'none';
  }
  const sc = document.querySelector('#group-info-modal .gi-scroll-body');
  if (sc) sc.scrollTop = 0;
}

function _buildGroupMemberRow(grp, u, canManage, isOwner) {
  const gid = grp.id;
  const r = (grp.roles && grp.roles[u]) || (u === grp.owner ? 'owner' : 'member');
  const row = document.createElement('div');
  row.className = 'gi-member-row';

  const left = document.createElement('div');
  left.className = 'gi-member-left';
  const av = document.createElement('img');
  av.className = 'gi-member-av';
  const uAv = typeof userAvatars !== 'undefined' ? userAvatars[u] : '';
  av.src = uAv ? mediaUrl(uAv) : (typeof DEF_AV !== 'undefined' ? DEF_AV : '');
  av.onerror = () => { if (typeof DEF_AV !== 'undefined') av.src = DEF_AV; };

  const meta = document.createElement('div');
  meta.style.minWidth = '0';
  const nm = document.createElement('div');
  nm.className = 'gi-member-name';
  nm.textContent = u + (u === me ? ' (Вы)' : '');
  const sub = document.createElement('div');
  sub.className = 'gi-member-sub';
  sub.textContent = (typeof onlineUsers !== 'undefined' && onlineUsers.has(u)) ? 'В сети' : 'Не в сети';
  meta.append(nm, sub);
  left.append(av, meta);

  if (r === 'owner' || r === 'admin') {
    const badge = document.createElement('span');
    badge.className = 'gi-role-badge';
    badge.textContent = r === 'owner' ? 'Создатель' : 'Админ';
    left.appendChild(badge);
  }

  const btns = document.createElement('div');
  btns.className = 'gi-member-btns';
  if (isOwner && u !== me) {
    const roleBtn = document.createElement('button');
    roleBtn.type = 'button';
    roleBtn.className = 'create-group-btn';
    roleBtn.textContent = r === 'admin' ? 'Снять адм.' : 'Сделать адм.';
    roleBtn.onclick = () => setGroupMemberRole(gid, u, r === 'admin' ? 'member' : 'admin');
    btns.appendChild(roleBtn);
  }
  if (canManage && u !== me && r !== 'owner') {
    if (isOwner || r !== 'admin') {
      const kickBtn = document.createElement('button');
      kickBtn.type = 'button';
      kickBtn.className = 'admin-btn-sm btn-del';
      kickBtn.textContent = 'Исключить';
      kickBtn.onclick = () => removeMemberFromGroup(gid, u);
      btns.appendChild(kickBtn);
    }
  }

  row.append(left, btns);
  return row;
}

function renderGroupMembersLists() {
  const grp = activeGroupInfoObj;
  if (!grp) return;
  const myGroupRole = (grp.roles && grp.roles[me]) || (grp.owner === me ? 'owner' : 'member');
  const canManage = myGroupRole === 'owner' || myGroupRole === 'admin';
  const isOwner = myGroupRole === 'owner';
  const q = groupMemberSearchQuery.trim().toLowerCase();

  const members = (grp.members || []).filter((u) => !q || u.toLowerCase().includes(q));
  const membersList = $('gi-members-full-list');
  if (membersList) {
    membersList.innerHTML = '';
    if (!members.length) {
      membersList.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:18px;font-size:13px'>Участники не найдены</div>";
    } else {
      members.forEach((u) => membersList.appendChild(_buildGroupMemberRow(grp, u, canManage, isOwner)));
    }
  }

  const addSec = $('gi-add-section');
  const addList = $('gi-add-candidates-list');
  if (addSec && addList) {
    const filteredCands = _groupDirCandidates.filter((u) => !q || u.toLowerCase().includes(q));
    if (canManage && _groupDirCandidates.length > 0) {
      addSec.style.display = 'flex';
      addList.innerHTML = '';
      if (!filteredCands.length) {
        addList.innerHTML = "<div style='color:var(--text-muted);padding:10px;font-size:13px'>Подходящих контактов нет</div>";
      } else {
        filteredCands.forEach((u) => {
          const row = document.createElement('div');
          row.className = 'gi-member-row';
          const left = document.createElement('div');
          left.className = 'gi-member-left';
          const av = document.createElement('img');
          av.className = 'gi-member-av';
          const uAv = typeof userAvatars !== 'undefined' ? userAvatars[u] : '';
          av.src = uAv ? mediaUrl(uAv) : (typeof DEF_AV !== 'undefined' ? DEF_AV : '');
          av.onerror = () => { if (typeof DEF_AV !== 'undefined') av.src = DEF_AV; };
          const nm = document.createElement('div');
          nm.className = 'gi-member-name';
          nm.textContent = u;
          left.append(av, nm);
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'create-group-btn';
          addBtn.textContent = '+ Добавить';
          addBtn.onclick = () => addMemberToGroup(grp.id, u);
          row.append(left, addBtn);
          addList.appendChild(row);
        });
      }
    } else {
      addSec.style.display = 'none';
    }
  }

  const admins = (grp.members || []).filter((u) => {
    const r = (grp.roles && grp.roles[u]) || (u === grp.owner ? 'owner' : 'member');
    return r === 'owner' || r === 'admin';
  });
  const adminsList = $('gi-admins-full-list');
  if (adminsList) {
    adminsList.innerHTML = '';
    admins.forEach((u) => adminsList.appendChild(_buildGroupMemberRow(grp, u, canManage, isOwner)));
  }
}

function filterGroupMembersView(val) {
  groupMemberSearchQuery = String(val || '');
  renderGroupMembersLists();
}

async function renderGroupInfoModal(groupId, preserveView = false) {
  const gid = Number(groupId || currentGroupId);
  if (!gid) return;
  const prevView = preserveView ? activeGroupInfoView : 'overview';
  activeGroupInfoId = gid;
  if (!preserveView) groupMemberSearchQuery = '';
  if ($('gi-member-search')) $('gi-member-search').value = groupMemberSearchQuery;
  _closeGroupInfoPopovers();

  try {
    const res = await fetch(`/groups/${gid}`, { headers: authHeaders() });
    if (!res.ok) return;
    const grp = await res.json();
    activeGroupInfoObj = grp;
    if (typeof groupsList !== 'undefined') {
      const idx = groupsList.findIndex((g) => Number(g.id) === Number(grp.id));
      if (idx >= 0) {
        groupsList[idx] = {
          ...groupsList[idx],
          ...grp,
          last: groupsList[idx].last,
          unread_count: groupsList[idx].unread_count,
        };
      } else {
        groupsList.unshift(grp);
      }
    }
    if (currentGroupId === grp.id) {
      const stEl = document.querySelector('.chat-header-status');
      if (stEl && !stEl.classList.contains('typing')) {
        stEl.textContent = `${(grp.members || []).length} участников`;
      }
      const nmEl = document.querySelector('.chat-header-name');
      if (nmEl) nmEl.textContent = grp.name;
      const hdrInfo = document.querySelector('.chat-header-info');
      const oldAv = hdrInfo && hdrInfo.querySelector('.chat-header-avatar');
      if (hdrInfo && oldAv) {
        let newAv;
        if (grp.avatar) {
          newAv = document.createElement('img');
          newAv.className = 'chat-header-avatar';
          newAv.src = mediaUrl(grp.avatar);
          newAv.onerror = () => { if (typeof DEF_AV !== 'undefined') newAv.src = DEF_AV; };
        } else {
          newAv = document.createElement('div');
          newAv.className = 'chat-header-avatar';
          newAv.style.display = 'flex';
          newAv.style.alignItems = 'center';
          newAv.style.justifyContent = 'center';
          newAv.style.background = 'var(--bg-elevated)';
          newAv.style.fontSize = '20px';
          newAv.textContent = '👥';
        }
        oldAv.replaceWith(newAv);
      }
    }

    if (typeof refreshUsersDirectory === 'function') {
      await refreshUsersDirectory(false).catch(() => {});
    }

    const myGroupRole = (grp.roles && grp.roles[me]) || (grp.owner === me ? 'owner' : 'member');
    const canManage = myGroupRole === 'owner' || myGroupRole === 'admin';
    const isOwner = myGroupRole === 'owner';

    const renderAvatarEl = (wrap) => {
      if (!wrap) return;
      wrap.innerHTML = '';
      if (grp.avatar) {
        const img = document.createElement('img');
        img.src = mediaUrl(grp.avatar);
        img.onerror = () => { wrap.textContent = _firstGlyph(grp.name, 'Г').toUpperCase(); };
        wrap.appendChild(img);
        wrap.onclick = () => { if (typeof openLightbox === 'function') openLightbox(grp.avatar); };
      } else {
        wrap.textContent = _firstGlyph(grp.name, 'Г').toUpperCase();
        wrap.onclick = null;
      }
    };
    renderAvatarEl($('gi-avatar-lg'));
    renderAvatarEl($('gi-edit-avatar-preview'));

    if ($('gi-name')) $('gi-name').textContent = grp.name;
    if ($('gi-meta')) $('gi-meta').textContent = `${(grp.members || []).length} участников`;
    if ($('gi-desc')) {
      $('gi-desc').textContent = grp.description || '';
      $('gi-desc').style.display = grp.description ? 'block' : 'none';
    }
    const keepEditInputs = preserveView && prevView === 'edit' && $('group-info-modal')?.style.display === 'flex';
    if (!keepEditInputs) {
      if ($('gi-edit-name-input')) $('gi-edit-name-input').value = grp.name || '';
      if ($('gi-edit-desc-input')) $('gi-edit-desc-input').value = grp.description || '';
    }
    if ($('gi-nav-edit')) $('gi-nav-edit').style.display = canManage ? 'flex' : 'none';

    const gKey = chatPrefKey('group', gid);
    const mutedNow = isChatMuted(gKey);
    const soundTile = $('gi-tile-sound');
    if (soundTile) soundTile.classList.toggle('muted-on', mutedNow);
    if ($('gi-sound-label')) $('gi-sound-label').textContent = mutedNow ? formatMuteRemaining(gKey) : 'Звук';
    if ($('gi-tile-call')) $('gi-tile-call').onclick = () => { closeGroupInfoModal(); if (typeof joinGroupCall === 'function') joinGroupCall(gid, 'audio'); };
    if ($('gi-tile-search')) $('gi-tile-search').onclick = () => {
      closeGroupInfoModal();
      if (currentGroupId !== gid && typeof openGroup === 'function') openGroup(gid).then(() => toggleChatSearch(true));
      else toggleChatSearch(true);
    };

    if ($('gi-more-delete')) $('gi-more-delete').style.display = isOwner ? 'flex' : 'none';
    if ($('gi-more-leave')) $('gi-more-leave').style.display = isOwner ? 'none' : 'flex';

    const admins = (grp.members || []).filter((u) => {
      const r = (grp.roles && grp.roles[u]) || (u === grp.owner ? 'owner' : 'member');
      return r === 'owner' || r === 'admin';
    });
    if ($('gi-admins-count')) $('gi-admins-count').textContent = `${admins.length} ›`;
    if ($('gi-members-count')) $('gi-members-count').textContent = `${(grp.members || []).length} ›`;

    _groupDirCandidates = [];
    if (canManage) {
      try {
        const dRes = await fetch('/users/directory', { headers: authHeaders() });
        const dData = dRes.ok ? await dRes.json() : { users: [] };
        _groupDirCandidates = (dData.users || []).map((x) => x.username).filter((u) => !(grp.members || []).includes(u));
      } catch (e) {}
    }

    renderGroupMembersLists();

    if (currentGroupId === gid && Array.isArray(currentMsgsCache) && currentMsgsCache.length > 0) {
      activeGroupHistoryCache = currentMsgsCache.slice();
    } else {
      activeGroupHistoryCache = [];
      try {
        const hRes = await fetch(`/groups/${gid}/history`, { headers: authHeaders() });
        if (hRes.ok) {
          const rawMsgs = await hRes.json();
          for (const m of rawMsgs) {
            const copy = Object.assign({}, m);
            if (typeof decryptAndUnpackMessage === 'function') {
              try { await decryptAndUnpackMessage(copy, gid, true); } catch (e) {}
            } else if (copy.text && copy.text.startsWith('GENC1:') && typeof decryptGroupPayloadText === 'function') {
              try { copy.text = await decryptGroupPayloadText(gid, copy.sender, copy.text); } catch (e) {}
            }
            activeGroupHistoryCache.push(copy);
          }
        }
      } catch (e) {}
    }

    renderGroupInfoMediaContent();
    switchGroupInfoView(preserveView ? prevView : 'overview');
    $('group-info-modal').style.display = 'flex';
  } catch (e) {}
}

function toggleGroupEditMode() {
  switchGroupInfoView(activeGroupInfoView === 'edit' ? 'overview' : 'edit');
}

async function saveGroupEditInfo() {
  const gid = activeGroupInfoId || currentGroupId;
  if (!gid) return;
  const name = ($('gi-edit-name-input')?.value || '').trim();
  const description = ($('gi-edit-desc-input')?.value || '').trim();
  if (!name) return showCustomAlert('Группа', 'Название группы не может быть пустым');
  try {
    const res = await fetch(`/groups/${gid}`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name, description }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return showCustomAlert('Ошибка', err.detail || 'Не удалось обновить группу');
    }
    await renderGroupInfoModal(gid, false);
    if (typeof renderUsers === 'function') renderUsers();
  } catch (e) {
    showCustomAlert('Ошибка', 'Ошибка сети');
  }
}

async function uploadGroupAvatar(input) {
  const file = input && input.files && input.files[0];
  if (input) input.value = '';
  const gid = activeGroupInfoId || currentGroupId;
  if (!file || !gid) return;
  const fd = new FormData();
  fd.append('file', file);
  try {
    const res = await fetch(`/groups/${gid}/avatar`, {
      method: 'POST',
      headers: authHeaders(),
      body: fd,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return showCustomAlert('Ошибка', err.detail || 'Не удалось загрузить фото группы');
    }
    await renderGroupInfoModal(gid, true);
    if (typeof renderUsers === 'function') renderUsers();
  } catch (e) {
    showCustomAlert('Ошибка', 'Ошибка загрузки');
  }
}

function toggleGroupSoundMenu(e) {
  if (e) e.stopPropagation();
  const menu = $('gi-sound-menu');
  const other = $('gi-more-menu');
  if (other) other.style.display = 'none';
  if (!menu) return;
  menu.style.display = menu.style.display === 'flex' ? 'none' : 'flex';
}

function setGroupMuteAndRefresh(mode) {
  const gid = activeGroupInfoId || currentGroupId;
  if (!gid) return;
  setChatMuteDuration(chatPrefKey('group', gid), mode);
  _closeGroupInfoPopovers();
  const gKey = chatPrefKey('group', gid);
  const mutedNow = isChatMuted(gKey);
  if ($('gi-tile-sound')) $('gi-tile-sound').classList.toggle('muted-on', mutedNow);
  if ($('gi-sound-label')) $('gi-sound-label').textContent = mutedNow ? formatMuteRemaining(gKey) : 'Звук';
}

function toggleGroupMoreMenu(e) {
  if (e) e.stopPropagation();
  const menu = $('gi-more-menu');
  const other = $('gi-sound-menu');
  if (other) other.style.display = 'none';
  if (!menu) return;
  menu.style.display = menu.style.display === 'flex' ? 'none' : 'flex';
}

async function setGroupMemberRole(gid, username, role) {
  try {
    const res = await fetch(`/groups/${gid}/role`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ username, role }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return showCustomAlert('Ошибка', err.detail || 'Не удалось изменить роль');
    }
    await renderGroupInfoModal(gid, true);
  } catch (e) {}
}

function switchGroupInfoMediaTab(tab) {
  activeGroupMediaTab = tab;
  document.querySelectorAll('.gi-media-tab').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
  });
  renderGroupInfoMediaContent();
}

function renderGroupInfoMediaContent() {
  const box = $('gi-media-content');
  if (!box) return;
  box.innerHTML = '';
  const list = activeGroupHistoryCache || [];

  if (activeGroupMediaTab === 'media') {
    const items = [];
    list.forEach((m) => {
      if (m.msg_type === 'image') items.push({ type: 'image', url: m._e2eeMedia || m.text, id: m.id });
      else if (m.msg_type === 'video') items.push({ type: 'video', url: m._e2eeMedia || m.text, id: m.id });
      else if (m.msg_type === 'album') {
        if (Array.isArray(m._e2eeAlbum) && m._e2eeAlbum.length) {
          m._e2eeAlbum.forEach((it) => items.push({ type: 'image', url: it, id: m.id }));
        } else {
          try { JSON.parse(m.text).forEach((u) => items.push({ type: 'image', url: u, id: m.id })); } catch (e) {}
        }
      }
    });
    if (!items.length) {
      box.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px 0;font-size:13px'>Пока нет медиа</div>";
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'gi-media-grid';
    items.slice().reverse().forEach((it) => {
      if (it.type === 'image') {
        const img = document.createElement('img');
        img.className = 'gi-media-thumb';
        const desc = typeof getE2eeDescriptor === 'function' ? getE2eeDescriptor(it.url) : null;
        if (desc && typeof resolveE2eeMediaUrl === 'function') {
          resolveE2eeMediaUrl(desc).then((u) => { img.src = u; }).catch(() => {});
        } else {
          img.src = mediaUrl(it.url);
        }
        img.onclick = () => { if (typeof openLightbox === 'function') openLightbox(it.url); };
        grid.appendChild(img);
      } else {
        const d = document.createElement('div');
        d.className = 'gi-media-thumb';
        d.style.cssText = 'display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--text-secondary)';
        d.textContent = '🎬 Видео';
        d.onclick = async () => {
          const targetGid = activeGroupInfoId;
          closeGroupInfoModal();
          if (targetGid && Number(currentGroupId) !== Number(targetGid) && typeof openGroup === 'function') {
            await openGroup(Number(targetGid));
          }
          jumpToMessage(it.id);
        };
        grid.appendChild(d);
      }
    });
    box.appendChild(grid);
  } else if (activeGroupMediaTab === 'files') {
    const files = list.filter((m) => m.msg_type === 'file').slice().reverse();
    if (!files.length) {
      box.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px 0;font-size:13px'>Пока нет файлов</div>";
      return;
    }
    files.forEach((m) => {
      let meta = { url: m.text, name: 'Файл', size: 0 };
      try { const p = JSON.parse(m.text); if (p && p.url) meta = p; } catch (e) {}
      const row = document.createElement('div');
      row.className = 'drawer-item-row';
      row.onclick = () => downloadFile(m._e2eeMedia || meta.url, meta.name || 'file', { interactive: true });
      row.innerHTML = `<div style="font-weight:700;font-size:13px;word-break:break-all"></div><div style="font-size:11px;color:var(--text-muted)"></div>`;
      row.firstChild.textContent = `📎 ${meta.name || 'Файл'}`;
      row.lastChild.textContent = `${meta.size ? formatBytes(meta.size) : ''} · ${(m.created_at || '').slice(11, 16)}`;
      box.appendChild(row);
    });
  } else if (activeGroupMediaTab === 'voice') {
    const voices = list.filter((m) => m.msg_type === 'audio' || m.msg_type === 'videonote').slice().reverse();
    if (!voices.length) {
      box.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px 0;font-size:13px'>Пока нет голосовых или кружков</div>";
      return;
    }
    voices.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'drawer-item-row';
      row.onclick = async () => {
        const targetGid = activeGroupInfoId;
        closeGroupInfoModal();
        if (targetGid && Number(currentGroupId) !== Number(targetGid) && typeof openGroup === 'function') {
          await openGroup(Number(targetGid));
        }
        jumpToMessage(m.id);
      };
      const icon = m.msg_type === 'videonote' ? '🎥 Видеокружочек' : '🎤 Голосовое';
      const t = document.createElement('div');
      t.style.cssText = 'font-weight:700;font-size:13px';
      const rawSender = m.sender || m.from || '';
      const dispSender = typeof getDisplayName === 'function' ? getDisplayName(rawSender) : rawSender;
      t.textContent = `${icon} · ${dispSender}`;
      const s = document.createElement('div');
      s.style.cssText = 'font-size:11px;color:var(--text-muted)';
      s.textContent = (m.created_at || '').slice(0, 16).replace('T', ' ');
      row.append(t, s);
      box.appendChild(row);
    });
  } else if (activeGroupMediaTab === 'links') {
    const urlRe = /https?:\/\/[^\s<>"']+/g;
    const links = [];
    list.slice().reverse().forEach((m) => {
      if (m.msg_type !== 'text' || !m.text) return;
      const matches = m.text.match(urlRe);
      if (matches) {
        matches.forEach((u) => links.push({ url: u, sender: m.sender || m.from, time: (m.created_at || '').slice(11, 16) }));
      }
    });
    if (!links.length) {
      box.innerHTML = "<div style='color:var(--text-muted);text-align:center;padding:24px 0;font-size:13px'>Пока нет ссылок</div>";
      return;
    }
    links.forEach((lk) => {
      const row = document.createElement('div');
      row.className = 'gi-link-row';
      const a = document.createElement('a');
      a.href = lk.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = lk.url;
      const meta = document.createElement('div');
      meta.style.cssText = 'font-size:11px;color:var(--text-muted)';
      const lkSender = lk.sender ? (typeof getDisplayName === 'function' ? getDisplayName(lk.sender) : lk.sender) : '';
      meta.textContent = `${lkSender} · ${lk.time || ''}`;
      row.append(a, meta);
      box.appendChild(row);
    });
  }
}

// Live TTL countdown refresh every 5s in DOM
setInterval(() => {
  const now = Date.now() / 1000;
  document.querySelectorAll('.msg-ttl-tag[data-expires]').forEach((el) => {
    const exp = Number(el.dataset.expires);
    if (!exp) return;
    if (exp <= now) {
      el.textContent = '⏳ 0с';
    } else {
      el.textContent = formatRemainingTtl(exp);
    }
  });
}, 5000);
