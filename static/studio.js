// Catty Messenger Studio: Темы, Обои, Стикеры, Форматирование текста и PIN-блокировка

const CATTY_THEMES = {
  midnight: {
    name: "Midnight Slate",
    isLight: false,
    vars: {
      "--bg-canvas": "#0b1120",
      "--bg-sidebar": "#131c2e",
      "--bg-header": "rgba(19, 28, 46, 0.92)",
      "--bg-surface": "#1a253b",
      "--bg-elevated": "#23304c",
      "--bg-input": "#0d1526",
      "--bg-hover": "rgba(148, 163, 184, 0.1)",
      "--border-hairline": "rgba(148, 163, 184, 0.16)",
      "--text-primary": "#f1f5f9",
      "--text-secondary": "#cbd5e1",
      "--text-muted": "#94a3b8",
      "--bubble-me": "#2563eb",
      "--bubble-me-text": "#ffffff",
      "--bubble-peer": "#1e293b",
      "--bubble-peer-text": "#f1f5f9",
      "--accent": "#3b82f6",
      "--accent-hover": "#2563eb",
      "--accent-soft": "rgba(59, 130, 246, 0.16)",
    },
  },
  daylight: {
    name: "Daylight Porcelain",
    isLight: true,
    vars: {
      "--bg-canvas": "#eef2f6",
      "--bg-sidebar": "#ffffff",
      "--bg-header": "rgba(255, 255, 255, 0.94)",
      "--bg-surface": "#ffffff",
      "--bg-elevated": "#f8fafc",
      "--bg-input": "#f1f5f9",
      "--bg-hover": "rgba(15, 23, 42, 0.05)",
      "--border-hairline": "rgba(15, 23, 42, 0.1)",
      "--text-primary": "#0f172a",
      "--text-secondary": "#334155",
      "--text-muted": "#64748b",
      "--bubble-me": "#2563eb",
      "--bubble-me-text": "#ffffff",
      "--bubble-peer": "#ffffff",
      "--bubble-peer-text": "#0f172a",
      "--accent": "#2563eb",
      "--accent-hover": "#1d4ed8",
      "--accent-soft": "rgba(37, 99, 235, 0.12)",
    },
  },
  forest: {
    name: "Forest Obsidian",
    isLight: false,
    vars: {
      "--bg-canvas": "#081210",
      "--bg-sidebar": "#0f1e1a",
      "--bg-header": "rgba(15, 30, 26, 0.92)",
      "--bg-surface": "#152923",
      "--bg-elevated": "#1c362e",
      "--bg-input": "#0a1713",
      "--bg-hover": "rgba(167, 243, 208, 0.08)",
      "--border-hairline": "rgba(167, 243, 208, 0.14)",
      "--text-primary": "#ecfdf5",
      "--text-secondary": "#cbd5e1",
      "--text-muted": "#86a89b",
      "--bubble-me": "#059669",
      "--bubble-me-text": "#ffffff",
      "--bubble-peer": "#152923",
      "--bubble-peer-text": "#ecfdf5",
      "--accent": "#10b981",
      "--accent-hover": "#059669",
      "--accent-soft": "rgba(16, 185, 129, 0.16)",
    },
  },
  espresso: {
    name: "Warm Espresso",
    isLight: false,
    vars: {
      "--bg-canvas": "#14100e",
      "--bg-sidebar": "#1e1815",
      "--bg-header": "rgba(30, 24, 21, 0.92)",
      "--bg-surface": "#28201c",
      "--bg-elevated": "#332924",
      "--bg-input": "#171210",
      "--bg-hover": "rgba(253, 230, 138, 0.08)",
      "--border-hairline": "rgba(253, 230, 138, 0.14)",
      "--text-primary": "#faf5f0",
      "--text-secondary": "#e2d9d0",
      "--text-muted": "#a8988d",
      "--bubble-me": "#d97706",
      "--bubble-me-text": "#ffffff",
      "--bubble-peer": "#28201c",
      "--bubble-peer-text": "#faf5f0",
      "--accent": "#f59e0b",
      "--accent-hover": "#d97706",
      "--accent-soft": "rgba(245, 158, 11, 0.16)",
    },
  },
  nordic: {
    name: "Nordic Mist",
    isLight: false,
    vars: {
      "--bg-canvas": "#0e151f",
      "--bg-sidebar": "#16202e",
      "--bg-header": "rgba(22, 32, 46, 0.92)",
      "--bg-surface": "#1d293b",
      "--bg-elevated": "#26354a",
      "--bg-input": "#101824",
      "--bg-hover": "rgba(186, 230, 253, 0.08)",
      "--border-hairline": "rgba(186, 230, 253, 0.14)",
      "--text-primary": "#f0f9ff",
      "--text-secondary": "#cbd5e1",
      "--text-muted": "#8da4be",
      "--bubble-me": "#0284c7",
      "--bubble-me-text": "#ffffff",
      "--bubble-peer": "#1d293b",
      "--bubble-peer-text": "#f0f9ff",
      "--accent": "#0ea5e9",
      "--accent-hover": "#0284c7",
      "--accent-soft": "rgba(14, 165, 233, 0.16)",
    },
  },
};

const CATTY_WALLPAPERS = {
  none: { name: "Без обоев", css: "none" },
  dots: {
    name: "Сетка точек",
    css: "radial-gradient(rgba(148,163,184,0.22) 1px, transparent 1px)",
    size: "22px 22px",
  },
  topo: {
    name: "Геометрия",
    css: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64' viewBox='0 0 64 64'%3E%3Cpath d='M0 32 Q16 16 32 32 T64 32 M0 64 Q16 48 32 64 T64 64 M0 0 Q16 -16 32 0 T64 0' fill='none' stroke='rgba(148,163,184,0.12)' stroke-width='1.2'/%3E%3C/svg%3E")`,
    size: "64px 64px",
  },
  aurora: {
    name: "Северное сияние",
    css: "radial-gradient(circle at 15% 20%, rgba(59,130,246,0.18), transparent 45%), radial-gradient(circle at 85% 75%, rgba(16,185,129,0.16), transparent 45%)",
    size: "cover",
  },
  sunset: {
    name: "Тёплый закат",
    css: "radial-gradient(circle at 20% 25%, rgba(245,158,11,0.16), transparent 45%), radial-gradient(circle at 80% 80%, rgba(239,68,68,0.13), transparent 45%)",
    size: "cover",
  },
};

function _appearanceUser() {
  if (typeof me === "string" && me) return me;
  try {
    return localStorage.getItem("catty_me") || "";
  } catch (e) {
    return "";
  }
}

function _appearanceStorageKey(username) {
  const u = username !== undefined ? username : _appearanceUser();
  return u ? `catty_appearance_${u}` : "catty_appearance";
}

function _normalizeAppearance(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const fontScale = typeof s.fontScale === "number" ? Math.max(85, Math.min(160, s.fontScale)) : 100;
  const chatFontSize = typeof s.chatFontSize === "number" ? Math.max(13, Math.min(24, s.chatFontSize)) : 15;
  const sidebarWidth = typeof s.sidebarWidth === "number" ? Math.max(270, Math.min(480, s.sidebarWidth)) : 320;
  return {
    theme: CATTY_THEMES[s.theme] ? s.theme : "midnight",
    accent: s.accent || "",
    wallpaper: s.wallpaper || "none",
    customWallpaper: s.customWallpaper || "",
    wallpaperDim: typeof s.wallpaperDim === "number" ? s.wallpaperDim : 30,
    fontScale,
    chatFontSize,
    sidebarWidth,
    updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : 0,
  };
}

function getAppearanceConfig(username) {
  try {
    const u = username !== undefined ? username : _appearanceUser();
    const userKey = _appearanceStorageKey(u);
    const raw = localStorage.getItem(userKey);
    if (!raw) {
      return _normalizeAppearance({});
    }
    return _normalizeAppearance(JSON.parse(raw));
  } catch (e) {
    return _normalizeAppearance({});
  }
}

function saveAppearanceConfig(cfg, options = {}) {
  try {
    const normalized = _normalizeAppearance(cfg);
    if (!options.preserveTimestamp) {
      normalized.updatedAt = Date.now();
    }
    if (!options.skipPolicyCheck && typeof window.shouldSaveSettingsCategory === "function" && !window.shouldSaveSettingsCategory("appearance")) {
      return;
    }
    const serialized = JSON.stringify(normalized);
    const userKey = _appearanceStorageKey();
    localStorage.setItem(userKey, serialized);
    if (userKey !== "catty_appearance") {
      // Копия только для экрана входа до авторизации, без чужой метки updatedAt
      localStorage.setItem("catty_appearance", JSON.stringify({ ...normalized, updatedAt: 0 }));
    }
    if (typeof cattyVaultSet === "function") {
      Promise.resolve(cattyVaultSet(userKey, serialized)).catch(() => {});
    }
    if (!options.skipSync && typeof window.scheduleSettingsSync === "function") {
      window.scheduleSettingsSync();
    }
  } catch (e) {}
}

window.syncHostThemeToServer = function (cfgOverride, force = false) {
  try {
    const h = location.hostname;
    if (h !== "127.0.0.1" && h !== "localhost") return;
    const cfg = cfgOverride || (typeof getAppearanceConfig === "function" ? getAppearanceConfig() : {});
    const themeKey = CATTY_THEMES[cfg.theme] ? cfg.theme : "midnight";
    const accentVal = /^#[0-9a-fA-F]{6}$/.test(cfg.accent || "") ? cfg.accent : "";
    let userVal = "";
    try {
      userVal = (typeof me === "string" && me) || localStorage.getItem("catty_me") || "";
    } catch (e) {}
    let customEnabled = false;
    let bgCanvas = "";
    let bgSurface = "";
    let textPrimary = "";
    let customAccent = "";
    let fontFamily = "default";
    let fontScope = "all";
    try {
      const stRaw = (userVal && localStorage.getItem(`catty_v27_style_${userVal}`)) || localStorage.getItem("catty_v27_style") || "";
      if (stRaw) {
        const st = JSON.parse(stRaw);
        if (st && typeof st === "object") {
          customEnabled = Boolean(st.enabled);
          if (customEnabled) {
            if (/^#[0-9a-fA-F]{6}$/.test(st.bgColor1 || "")) bgCanvas = st.bgColor1;
            if (/^#[0-9a-fA-F]{6}$/.test(st.sidebarBg || "")) bgSurface = st.sidebarBg;
            if (/^#[0-9a-fA-F]{6}$/.test(st.textColor || "")) textPrimary = st.textColor;
            if (/^#[0-9a-fA-F]{6}$/.test(st.accentColor || "")) customAccent = st.accentColor;
          }
          if (typeof st.fontFamily === "string" && st.fontFamily) {
            fontFamily = st.fontFamily === "pixel_classic" ? "pixel_soft" : st.fontFamily;
          }
          fontScope = st.fontScope === "headers" ? "headers" : "all";
        }
      }
    } catch (e) {}
    const payload = {
      theme: themeKey,
      accent: customAccent || accentVal,
      user: userVal,
      custom_enabled: customEnabled,
      bg_canvas: bgCanvas,
      bg_surface: bgSurface,
      text_primary: textPrimary,
      font_family: fontFamily,
      font_scope: fontScope,
    };
    const sig = JSON.stringify(payload);
    if (!force && window._lastSyncedHostTheme === sig) return;
    window._lastSyncedHostTheme = sig;
    const hdr = { "Content-Type": "application/json" };
    if (window.CATTY_LOCAL_AGENT && window.CATTY_LOCAL_AGENT.token) {
      hdr["X-Catty-Agent-Token"] = window.CATTY_LOCAL_AGENT.token;
    }
    fetch("/host/theme", {
      method: "POST",
      headers: hdr,
      body: sig,
      keepalive: true,
    }).catch(() => {});
  } catch (e) {}
};

let _themeTransitionTimer = null;
function applyAppearance(cfgInput, opts = {}) {
  const cfg = cfgInput || getAppearanceConfig();
  const theme = CATTY_THEMES[cfg.theme] || CATTY_THEMES.midnight;
  const root = document.documentElement;
  const prevTheme = root.dataset.theme || "";
  const prevAccent = root.style.getPropertyValue("--accent") || "";
  const nextAccent = cfg.accent || theme.vars["--accent"] || "";

  if (opts.smooth && (prevTheme !== cfg.theme || prevAccent !== nextAccent)) {
    root.classList.add("catty-theme-transitioning");
    if (_themeTransitionTimer) clearTimeout(_themeTransitionTimer);
    _themeTransitionTimer = setTimeout(() => {
      root.classList.remove("catty-theme-transitioning");
      _themeTransitionTimer = null;
    }, 540);
  }

  for (const [k, v] of Object.entries(theme.vars)) {
    root.style.setProperty(k, v);
  }
  if (cfg.accent) {
    root.style.setProperty("--accent", cfg.accent);
    root.style.setProperty("--bubble-me", cfg.accent);
    root.style.setProperty("--accent-hover", cfg.accent);
    root.style.setProperty("--accent-soft", cfg.accent + "26");
  }
  const fontScale = typeof cfg.fontScale === "number" ? Math.max(85, Math.min(160, cfg.fontScale)) : 100;
  const chatFontSize = typeof cfg.chatFontSize === "number" ? Math.max(13, Math.min(24, cfg.chatFontSize)) : 15;
  const sidebarWidth = typeof cfg.sidebarWidth === "number" ? Math.max(270, Math.min(480, cfg.sidebarWidth)) : 320;
  root.style.setProperty("--ui-font-scale", String(fontScale / 100));
  root.style.setProperty("--chat-font-size", `${chatFontSize}px`);
  root.style.setProperty("--sidebar-width", `${sidebarWidth}px`);

  root.dataset.theme = cfg.theme;
  root.classList.toggle("theme-light", Boolean(theme.isLight));

  try {
    if (typeof window.syncHostThemeToServer === "function") {
      window.syncHostThemeToServer(cfg);
    }
  } catch (e) {}

  const bgLayer = document.getElementById("msgs-bg-layer");
  if (bgLayer) {
    const customUrl = typeof cfg.customWallpaper === "string" ? cfg.customWallpaper.trim() : "";
    const isSafeWallpaper =
      /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(customUrl) ||
      /^https?:\/\/[^"'\\\s);]+$/i.test(customUrl);
    if (cfg.wallpaper === "custom" && customUrl && isSafeWallpaper) {
      bgLayer.style.backgroundImage = `url("${customUrl}")`;
      bgLayer.style.backgroundSize = "cover";
      bgLayer.style.backgroundPosition = "center";
      bgLayer.style.opacity = String(Math.max(0.15, (100 - cfg.wallpaperDim) / 100));
    } else {
      const wp = CATTY_WALLPAPERS[cfg.wallpaper] || CATTY_WALLPAPERS.none;
      bgLayer.style.backgroundImage = wp.css;
      bgLayer.style.backgroundSize = wp.size || "auto";
      bgLayer.style.backgroundPosition = "center";
      bgLayer.style.opacity = wp.css === "none" ? "0" : String(Math.max(0.2, (100 - cfg.wallpaperDim) / 100));
    }
  }
}

// Набор стикеров Catty (SVG — никогда не ломаются без интернета)
const CATTY_STICKERS = {
  cat_wave: {
    label: "Привет!",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="64" r="42" fill="#3b82f6" opacity="0.18"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#f8fafc" stroke="#1e293b" stroke-width="3"/><circle cx="46" cy="60" r="4.5" fill="#0f172a"/><circle cx="74" cy="60" r="4.5" fill="#0f172a"/><path d="M55 68 Q60 73 65 68" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/><ellipse cx="38" cy="69" rx="5" ry="3" fill="#fb7185" opacity="0.7"/><ellipse cx="82" cy="69" rx="5" ry="3" fill="#fb7185" opacity="0.7"/><path d="M92 78 Q106 64 102 50" fill="none" stroke="#f8fafc" stroke-width="9" stroke-linecap="round"/><path d="M92 78 Q106 64 102 50" fill="none" stroke="#1e293b" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
  cat_love: {
    label: "Люблю!",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#ec4899" opacity="0.16"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#fff1f2" stroke="#881337" stroke-width="3"/><path d="M40 58 C40 52 49 52 49 58 C49 63 44 67 44 67 C44 67 40 63 40 58Z" fill="#e11d48"/><path d="M71 58 C71 52 80 52 80 58 C80 63 75 67 75 67 C75 67 71 63 71 58Z" fill="#e11d48"/><path d="M54 73 Q60 79 66 73" fill="none" stroke="#881337" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
  cat_laugh: {
    label: "Ахаха!",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#f59e0b" opacity="0.16"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#fef3c7" stroke="#78350f" stroke-width="3"/><path d="M39 58 Q45 50 51 58" fill="none" stroke="#78350f" stroke-width="3.2" stroke-linecap="round"/><path d="M69 58 Q75 50 81 58" fill="none" stroke="#78350f" stroke-width="3.2" stroke-linecap="round"/><path d="M48 69 Q60 85 72 69 Z" fill="#ef4444" stroke="#78350f" stroke-width="2.5"/></svg>`,
  },
  cat_cool: {
    label: "Круто",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#0ea5e9" opacity="0.18"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#e2e8f0" stroke="#0f172a" stroke-width="3"/><rect x="34" y="51" width="22" height="13" rx="4" fill="#0f172a"/><rect x="64" y="51" width="22" height="13" rx="4" fill="#0f172a"/><line x1="56" y1="56" x2="64" y2="56" stroke="#0f172a" stroke-width="3"/><path d="M54 75 Q62 78 68 72" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
  cat_code: {
    label: "Код...",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#10b981" opacity="0.16"/><path d="M30 46 L24 20 L48 34 Q60 30 72 34 L96 20 L90 46 Q97 58 94 72 L26 72 Q23 58 30 46Z" fill="#f1f5f9" stroke="#1e293b" stroke-width="3"/><circle cx="47" cy="54" r="4" fill="#0f172a"/><circle cx="73" cy="54" r="4" fill="#0f172a"/><rect x="26" y="70" width="68" height="28" rx="6" fill="#1e293b"/><text x="60" y="88" font-family="monospace" font-size="13" font-weight="bold" fill="#34d399" text-anchor="middle">&lt;/&gt;</text></svg>`,
  },
  cat_sleep: {
    label: "Сплю",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#6366f1" opacity="0.16"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#cbd5e1" stroke="#334155" stroke-width="3"/><path d="M39 60 Q45 65 51 60" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/><path d="M69 60 Q75 65 81 60" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/><circle cx="60" cy="73" r="4" fill="#94a3b8"/><text x="86" y="32" font-family="sans-serif" font-size="13" font-weight="bold" fill="#818cf8">Zzz</text></svg>`,
  },
  cat_party: {
    label: "Праздник!",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#a855f7" opacity="0.16"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#faf5ff" stroke="#581c87" stroke-width="3"/><polygon points="60,8 48,32 72,32" fill="#f59e0b" stroke="#581c87" stroke-width="2"/><circle cx="46" cy="59" r="4.5" fill="#581c87"/><circle cx="74" cy="59" r="4.5" fill="#581c87"/><path d="M52 71 Q60 79 68 71" fill="none" stroke="#581c87" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
  cat_cry: {
    label: "Ой...",
    svg: `<svg viewBox="0 0 120 120" width="112" height="112" xmlns="http://www.w3.org/2000/svg"><circle cx="60" cy="62" r="44" fill="#38bdf8" opacity="0.16"/><path d="M30 48 L24 22 L48 36 Q60 32 72 36 L96 22 L90 48 Q98 62 94 78 Q88 96 60 96 Q32 96 26 78 Q22 62 30 48Z" fill="#f1f5f9" stroke="#334155" stroke-width="3"/><circle cx="46" cy="58" r="4.5" fill="#0f172a"/><circle cx="74" cy="58" r="4.5" fill="#0f172a"/><rect x="43" y="63" width="6" height="15" rx="3" fill="#38bdf8"/><rect x="71" y="63" width="6" height="15" rx="3" fill="#38bdf8"/><path d="M53 77 Q60 70 67 77" fill="none" stroke="#334155" stroke-width="3" stroke-linecap="round"/></svg>`,
  },
};

const CATTY_EMOJIS = [
  "👍", "❤️", "😂", "😮", "😢", "🔥", "🎉", "👏",
  "🙏", "🤔", "😎", "🥳", "😍", "🤯", "😡", "💩",
  "🐱", "🚀", "⚡", "✨", "💎", "🎵", "🎮", "💻",
  "🔒", "🔑", "📎", "📌", "✅", "❌", "⚠️", "👀",
];

let _emojiMapCache = null;
let _appleSheetChecked = false;
let _appleSheetFailed = false;
const _UNICODE_EMOJI_RE = /(?:[\uD83C-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]|[\u2300-\u23FF]|[\u25AA-\u25FF]|[\u2B00-\u2BFF]|[\u00A9\u00AE\u203C\u2049\u20E3\u2122\u2139\u2194-\u21AA\u3030\u303D\u3297\u3299]|\uFE0F|\u200D)/;

function _getAppleEmojiPack() {
  return typeof window !== "undefined" ? (window["CATTY_APPLE_EMOJI"] || null) : null;
}

function _getAppleSheetUrl(pack) {
  const base = (pack && pack.sheet) || "/static/emoji/sheet_apple_64.webp";
  const ver = typeof window !== "undefined" ? (window["CATTY_ASSET_VERSION"] || "") : "";
  if (!ver || base.includes("?")) return base;
  return `${base}?v=${encodeURIComponent(String(ver))}`;
}

function _ensureAppleSheetLoaded(pack) {
  if (_appleSheetChecked || typeof Image === "undefined" || typeof document === "undefined") return;
  _appleSheetChecked = true;
  const sheetUrl = _getAppleSheetUrl(pack);
  try {
    document.documentElement.style.setProperty("--catty-emoji-sheet", `url("${sheetUrl}")`);
  } catch (_e) {}
  const img = new Image();
  img.onload = () => {
    _appleSheetFailed = false;
    document.documentElement.classList.remove("catty-emoji-fallback");
    if (typeof img.decode === "function") {
      img.decode().catch(() => {});
    }
  };
  img.onerror = () => {
    _appleSheetFailed = true;
    document.documentElement.classList.add("catty-emoji-fallback");
  };
  img.src = sheetUrl;
}

if (typeof document !== "undefined") {
  try {
    const _initPack = _getAppleEmojiPack();
    if (_initPack) _ensureAppleSheetLoaded(_initPack);
  } catch (_e) {}
}

function _getAppleEmojiMap() {
  if (_emojiMapCache) return _emojiMapCache;
  const map = new Map();
  const pack = _getAppleEmojiPack();
  if (pack && Array.isArray(pack.items)) {
    for (const row of pack.items) {
      const ch = row[0];
      map.set(ch, row);
      const stripped = ch.replace(/\uFE0F/g, "");
      if (stripped && !map.has(stripped)) map.set(stripped, row);
    }
    _ensureAppleSheetLoaded(pack);
  }
  _emojiMapCache = map;
  return map;
}

function createAppleEmojiNode(emojiChar, sizePx = 20, omitInnerText = false) {
  const map = _getAppleEmojiMap();
  const pack = _getAppleEmojiPack();
  const row = map.get(emojiChar) || map.get(emojiChar.replace(/\uFE0F/g, ""));
  if (!row || !pack || _appleSheetFailed) {
    return document.createTextNode(emojiChar);
  }
  _ensureAppleSheetLoaded(pack);
  const cols = pack.cols || 62;
  const rows = pack.rows || 62;
  const xPct = cols > 1 ? (row[3] * 100) / (cols - 1) : 0;
  const yPct = rows > 1 ? (row[4] * 100) / (rows - 1) : 0;
  const span = document.createElement("span");
  span.className = "catty-apple-emoji";
  span.setAttribute("role", "img");
  span.setAttribute("aria-label", emojiChar);
  span.dataset.emoji = emojiChar;
  if (!omitInnerText) {
    span.textContent = emojiChar;
  }
  span.style.width = `${sizePx}px`;
  span.style.height = `${sizePx}px`;
  span.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;
  span.style.backgroundPosition = `${xPct.toFixed(4)}% ${yPct.toFixed(4)}%`;
  return span;
}

let _emojiSegmenter = null;
function _splitGraphemes(str) {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    if (!_emojiSegmenter) _emojiSegmenter = new Intl.Segmenter("ru", { granularity: "grapheme" });
    return Array.from(_emojiSegmenter.segment(str), (s) => s.segment);
  }
  return Array.from(str);
}

function countJumboEmojis(text) {
  const s = String(text || "").trim();
  if (!s) return 0;
  const map = _getAppleEmojiMap();
  const chars = _splitGraphemes(s).filter((g) => !/^\s+$/.test(g));
  if (chars.length === 0 || chars.length > 3) return 0;
  for (const g of chars) {
    const clean = g.replace(/\uFE0F/g, "");
    const inMap = map.has(g) || map.has(clean);
    const isUnicodeEmoji = _UNICODE_EMOJI_RE.test(g);
    if (!inMap && !isUnicodeEmoji) return 0;
  }
  return chars.length;
}

function replaceEmojisInElement(rootEl, sizePx = 20) {
  if (!rootEl || _appleSheetFailed) return;
  const map = _getAppleEmojiMap();
  if (!map.size) return;
  const textNodes = [];
  const walk = (node) => {
    for (let ch = node.firstChild; ch; ch = ch.nextSibling) {
      if (ch.nodeType === 3) {
        textNodes.push(ch);
      } else if (
        ch.nodeType === 1 &&
        !ch.classList.contains("catty-apple-emoji") &&
        ch.tagName !== "CODE" &&
        ch.tagName !== "PRE"
      ) {
        walk(ch);
      }
    }
  };
  walk(rootEl);

  for (const tn of textNodes) {
    const val = tn.nodeValue || "";
    if (!val || !_UNICODE_EMOJI_RE.test(val)) continue;
    const segments = _splitGraphemes(val);
    let hasMatch = false;
    const frag = document.createDocumentFragment();
    let buf = "";
    for (const seg of segments) {
      const clean = seg.replace(/\uFE0F/g, "");
      if (map.has(seg) || map.has(clean)) {
        hasMatch = true;
        if (buf) {
          frag.appendChild(document.createTextNode(buf));
          buf = "";
        }
        frag.appendChild(createAppleEmojiNode(seg, sizePx));
      } else {
        buf += seg;
      }
    }
    if (!hasMatch) continue;
    if (buf) frag.appendChild(document.createTextNode(buf));
    if (tn.parentNode) tn.parentNode.replaceChild(frag, tn);
  }
}

// Безопасный рекурсивный рендерер комбинированного форматирования текста без innerHTML XSS
function renderFormattedText(container, text, depth = 0, emojiSizePx = 20) {
  if (depth === 0) container.innerHTML = "";
  const str = String(text || "");
  if (!str) return;
  if (depth > 4) {
    container.appendChild(document.createTextNode(str));
    return;
  }
  const tokenRe = /(https?:\/\/[^\s<>"']+|\*\*\*[^\n]+?\*\*\*|\*\*[^\n]+?\*\*|__[^\n]+?__|~~[^\n]+?~~|~[^\s~\n][^~\n]*?~|\|\|[^\n]+?\|\||`[^`\n]+`|\*[^\s*\n][^*\n]*?\*)/g;
  let lastIdx = 0;
  let match;
  while ((match = tokenRe.exec(str)) !== null) {
    if (match.index > lastIdx) {
      container.appendChild(document.createTextNode(str.slice(lastIdx, match.index)));
    }
    const tok = match[0];
    if (/^https?:\/\//i.test(tok)) {
      let cleanUrl = tok;
      let trailing = "";
      while (cleanUrl.length > 0) {
        const lastCh = cleanUrl[cleanUrl.length - 1];
        if (lastCh === ")") {
          let openCnt = 0;
          let closeCnt = 0;
          for (let i = 0; i < cleanUrl.length; i++) {
            if (cleanUrl[i] === "(") openCnt++;
            else if (cleanUrl[i] === ")") closeCnt++;
          }
          if (closeCnt > openCnt) {
            trailing = lastCh + trailing;
            cleanUrl = cleanUrl.slice(0, -1);
            continue;
          }
          break;
        }
        if (".,!?:;]}".includes(lastCh)) {
          trailing = lastCh + trailing;
          cleanUrl = cleanUrl.slice(0, -1);
          continue;
        }
        break;
      }
      if (cleanUrl) {
        const a = document.createElement("a");
        a.href = cleanUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.className = "msg-link";
        a.textContent = cleanUrl;
        container.appendChild(a);
      }
      if (trailing) {
        container.appendChild(document.createTextNode(trailing));
      }
    } else if (tok.startsWith("***") && tok.endsWith("***") && tok.length > 6) {
      const strong = document.createElement("strong");
      const em = document.createElement("em");
      renderFormattedText(em, tok.slice(3, -3), depth + 1, emojiSizePx);
      strong.appendChild(em);
      container.appendChild(strong);
    } else if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      const el = document.createElement("strong");
      renderFormattedText(el, tok.slice(2, -2), depth + 1, emojiSizePx);
      container.appendChild(el);
    } else if (tok.startsWith("__") && tok.endsWith("__") && tok.length > 4) {
      const el = document.createElement("u");
      renderFormattedText(el, tok.slice(2, -2), depth + 1, emojiSizePx);
      container.appendChild(el);
    } else if (tok.startsWith("~~") && tok.endsWith("~~") && tok.length > 4) {
      const el = document.createElement("s");
      renderFormattedText(el, tok.slice(2, -2), depth + 1, emojiSizePx);
      container.appendChild(el);
    } else if (tok.startsWith("~") && tok.endsWith("~") && tok.length > 2) {
      const el = document.createElement("s");
      renderFormattedText(el, tok.slice(1, -1), depth + 1, emojiSizePx);
      container.appendChild(el);
    } else if (tok.startsWith("||") && tok.endsWith("||") && tok.length > 4) {
      const el = document.createElement("span");
      el.className = "msg-spoiler";
      el.title = "Нажмите, чтобы показать скрытый текст";
      renderFormattedText(el, tok.slice(2, -2), depth + 1, emojiSizePx);
      el.onclick = (e) => {
        e.stopPropagation();
        el.classList.toggle("revealed");
      };
      container.appendChild(el);
    } else if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      const el = document.createElement("code");
      el.className = "msg-code";
      el.textContent = tok.slice(1, -1);
      container.appendChild(el);
    } else if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      const el = document.createElement("em");
      renderFormattedText(el, tok.slice(1, -1), depth + 1, emojiSizePx);
      container.appendChild(el);
    } else {
      container.appendChild(document.createTextNode(tok));
    }
    lastIdx = match.index + tok.length;
  }
  if (lastIdx < str.length) {
    container.appendChild(document.createTextNode(str.slice(lastIdx)));
  }
  if (depth === 0) {
    replaceEmojisInElement(container, emojiSizePx);
  }
}

// PIN-защита (PBKDF2-SHA256 в localStorage + совместимость со старыми SHA-256 записями)
const cattyPin = {
  _key() {
    const user = (typeof me === "string" && me) ? me : (localStorage.getItem("catty_me") || "default");
    return `catty_pin_cfg_${user}`;
  },
  getConfig() {
    try {
      return JSON.parse(localStorage.getItem(this._key()) || "null");
    } catch (e) {
      return null;
    }
  },
  hasPin() {
    const c = this.getConfig();
    return Boolean(c && c.hash && c.salt);
  },
  getAutoLockMinutes() {
    const c = this.getConfig();
    return c && typeof c.autoLockMin === "number" ? c.autoLockMin : 0;
  },
  async _hashLegacy(pin, saltHex) {
    const data = new TextEncoder().encode(`${saltHex}:${pin}`);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  },
  async _hash(pin, saltHex, iterations = 100000) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(String(pin || "")), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: enc.encode(saltHex), iterations, hash: "SHA-256" },
      baseKey,
      256
    );
    const hex = Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return `pbkdf2$${iterations}$${hex}`;
  },
  async setPin(pin, autoLockMin = 0) {
    const saltBytes = crypto.getRandomValues(new Uint8Array(12));
    const salt = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    const hash = await this._hash(pin, salt);
    localStorage.setItem(this._key(), JSON.stringify({ salt, hash, autoLockMin }));
    if (typeof window.scheduleSettingsSync === "function") window.scheduleSettingsSync();
  },
  setAutoLockMinutes(min) {
    const c = this.getConfig();
    if (!c) return;
    c.autoLockMin = min;
    localStorage.setItem(this._key(), JSON.stringify(c));
    if (typeof window.scheduleSettingsSync === "function") window.scheduleSettingsSync();
  },
  async verifyPin(pin) {
    const c = this.getConfig();
    if (!c || !c.salt || !c.hash) return true;
    if (typeof c.hash === "string" && c.hash.startsWith("pbkdf2$")) {
      const parts = c.hash.split("$");
      const iters = Math.max(10000, parseInt(parts[1], 10) || 100000);
      const h = await this._hash(pin, c.salt, iters);
      return h === c.hash;
    }
    const leg = await this._hashLegacy(pin, c.salt);
    if (leg === c.hash) {
      try {
        c.hash = await this._hash(pin, c.salt);
        localStorage.setItem(this._key(), JSON.stringify(c));
        if (typeof window.scheduleSettingsSync === "function") window.scheduleSettingsSync();
      } catch (e) {}
      return true;
    }
    return false;
  },
  clearPin() {
    localStorage.removeItem(this._key());
    if (typeof window.scheduleSettingsSync === "function") window.scheduleSettingsSync();
  },
};

// --- Встроенные и пользовательские рингтоны (до 25 МБ в IndexedDB) ---
const CATTY_MAX_RINGTONE_BYTES = 25 * 1024 * 1024;

const CATTY_MSG_TONES = {
  classic: {
    name: "Классический (Catty)",
    desc: "Тот самый мягкий перелив Catty (600 → 900 Гц)",
    notes: [
      { f: 600, fEnd: 900, t: 0, d: 0.15, type: "sine", vol: 0.3, attack: 0.01 },
    ],
  },
  chime: {
    name: "Мягкий колокольчик",
    desc: "Нежный двойной тон C6 → E6",
    notes: [
      { f: 1046.5, t: 0, d: 0.16, type: "sine", vol: 0.24, attack: 0.012 },
      { f: 1318.5, t: 0.09, d: 0.24, type: "sine", vol: 0.26, attack: 0.012 },
    ],
  },
  pop: {
    name: "Тёплая капля",
    desc: "Лёгкий чистый импульс 440 → 780 Гц",
    notes: [
      { f: 440, fEnd: 780, t: 0, d: 0.13, type: "sine", vol: 0.3, attack: 0.008 },
    ],
  },
  crystal: {
    name: "Кристалл",
    desc: "Спокойный аккорд A5 → C#6 → E6",
    notes: [
      { f: 880, t: 0, d: 0.13, type: "sine", vol: 0.2, attack: 0.012 },
      { f: 1108.7, t: 0.075, d: 0.14, type: "sine", vol: 0.2, attack: 0.012 },
      { f: 1318.5, t: 0.15, d: 0.25, type: "sine", vol: 0.24, attack: 0.012 },
    ],
  },
  marimba: {
    name: "Маримба",
    desc: "Мягкое деревянное эхо G4 → B4 → D5",
    notes: [
      { f: 392, t: 0, d: 0.14, type: "triangle", vol: 0.26, attack: 0.01 },
      { f: 493.88, t: 0.08, d: 0.15, type: "triangle", vol: 0.26, attack: 0.01 },
      { f: 587.33, t: 0.16, d: 0.22, type: "sine", vol: 0.28, attack: 0.01 },
    ],
  },
  dew: {
    name: "Роса",
    desc: "Воздушный двойной отклик E5 → B5",
    notes: [
      { f: 659.25, t: 0, d: 0.14, type: "sine", vol: 0.22, attack: 0.012 },
      { f: 987.77, t: 0.085, d: 0.22, type: "sine", vol: 0.24, attack: 0.012 },
    ],
  },
  // --- От автора · Новогодние ---
  xmas_classic: {
    name: "Catty (Новогодний)",
    desc: "Классический перелив Catty + мягкий звон бубенца",
    category: "holiday",
    notes: [
      { f: 600, fEnd: 900, t: 0, d: 0.15, type: "sine", vol: 0.28, attack: 0.01 },
      { f: 1567.98, t: 0.1, d: 0.18, type: "sine", vol: 0.16, attack: 0.008 },
      { f: 2093.0, t: 0.17, d: 0.26, type: "sine", vol: 0.14, attack: 0.008 },
    ],
  },
  jingle_pop: {
    name: "Снежный бубенец",
    desc: "Короткий праздничный отрывок Jingle Bells",
    category: "holiday",
    notes: [
      { f: 659.25, t: 0, d: 0.11, type: "triangle", vol: 0.22, attack: 0.01 },
      { f: 659.25, t: 0.13, d: 0.11, type: "triangle", vol: 0.22, attack: 0.01 },
      { f: 659.25, t: 0.26, d: 0.22, type: "sine", vol: 0.25, attack: 0.01 },
      { f: 1318.5, t: 0.26, d: 0.22, type: "sine", vol: 0.1, attack: 0.012 },
    ],
  },
  frost_chime: {
    name: "Хрустальный иней",
    desc: "Нежный зимний колокольчик E6 → B5 → G6",
    category: "holiday",
    notes: [
      { f: 1318.5, t: 0, d: 0.16, type: "sine", vol: 0.18, attack: 0.01 },
      { f: 987.77, t: 0.09, d: 0.18, type: "sine", vol: 0.18, attack: 0.01 },
      { f: 1567.98, t: 0.18, d: 0.3, type: "sine", vol: 0.2, attack: 0.012 },
    ],
  },
};

const CATTY_CALL_TONES = {
  classic: {
    name: "Классический Catty",
    desc: "Фирменный мягкий мотив 440 → 554 → 659 Гц",
    notes: [
      { f: 440, t: 0, d: 0.26, type: "triangle", vol: 0.38, attack: 0.03 },
      { f: 554.37, t: 0.2, d: 0.26, type: "triangle", vol: 0.38, attack: 0.03 },
      { f: 659.25, t: 0.4, d: 0.46, type: "triangle", vol: 0.4, attack: 0.035 },
    ],
  },
  zen: {
    name: "Спокойный дзен",
    desc: "Мягкий гармоничный аккорд F4 → A4 → C5 → E5",
    notes: [
      { f: 349.23, t: 0, d: 0.28, type: "sine", vol: 0.36, attack: 0.03 },
      { f: 440, t: 0.18, d: 0.28, type: "triangle", vol: 0.34, attack: 0.03 },
      { f: 523.25, t: 0.36, d: 0.28, type: "sine", vol: 0.36, attack: 0.03 },
      { f: 659.25, t: 0.54, d: 0.48, type: "sine", vol: 0.38, attack: 0.04 },
    ],
  },
  melody: {
    name: "Вечерняя мелодия",
    desc: "Плавное трио в стиле классического Catty E4 → G#4 → B4",
    notes: [
      { f: 329.63, t: 0, d: 0.25, type: "triangle", vol: 0.36, attack: 0.03 },
      { f: 415.3, t: 0.19, d: 0.25, type: "triangle", vol: 0.36, attack: 0.03 },
      { f: 493.88, t: 0.38, d: 0.45, type: "sine", vol: 0.38, attack: 0.03 },
      { f: 659.25, t: 0.38, d: 0.45, type: "sine", vol: 0.18, attack: 0.04 },
    ],
  },
  softbell: {
    name: "Тёплый колокол",
    desc: "Приятный перезвон G4 → B4 → D5",
    notes: [
      { f: 392, t: 0, d: 0.26, type: "sine", vol: 0.36, attack: 0.025 },
      { f: 493.88, t: 0.19, d: 0.26, type: "sine", vol: 0.36, attack: 0.025 },
      { f: 587.33, t: 0.38, d: 0.48, type: "triangle", vol: 0.38, attack: 0.03 },
    ],
  },
  horizon: {
    name: "Горизонт",
    desc: "Чистое созвучие D4 → F#4 → A4",
    notes: [
      { f: 293.66, t: 0, d: 0.28, type: "triangle", vol: 0.36, attack: 0.03 },
      { f: 369.99, t: 0.2, d: 0.28, type: "triangle", vol: 0.36, attack: 0.03 },
      { f: 440, t: 0.4, d: 0.48, type: "sine", vol: 0.4, attack: 0.03 },
    ],
  },
  moonlight: {
    name: "Лунный свет",
    desc: "Уютный перебор A4 → C#5 → E5 → A5",
    notes: [
      { f: 440, t: 0, d: 0.22, type: "sine", vol: 0.32, attack: 0.025 },
      { f: 554.37, t: 0.16, d: 0.22, type: "sine", vol: 0.32, attack: 0.025 },
      { f: 659.25, t: 0.32, d: 0.24, type: "sine", vol: 0.34, attack: 0.025 },
      { f: 880, t: 0.48, d: 0.42, type: "sine", vol: 0.28, attack: 0.03 },
    ],
  },
  // --- От автора · Новогодние ---
  we_wish: {
    name: "We Wish You a Merry Christmas",
    desc: "Новогодняя классика на мягких колокольчиках Catty",
    category: "holiday",
    notes: [
      { f: 392.0, t: 0.0, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 523.25, t: 0.28, d: 0.26, type: "triangle", vol: 0.34, attack: 0.02 },
      { f: 523.25, t: 0.56, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 587.33, t: 0.70, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 523.25, t: 0.84, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 493.88, t: 0.98, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 440.0, t: 1.12, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 440.0, t: 1.40, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 440.0, t: 1.68, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 587.33, t: 1.96, d: 0.26, type: "triangle", vol: 0.34, attack: 0.02 },
      { f: 587.33, t: 2.24, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 659.25, t: 2.38, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 587.33, t: 2.52, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 523.25, t: 2.66, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 493.88, t: 2.80, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 392.0, t: 3.08, d: 0.26, type: "triangle", vol: 0.3, attack: 0.02 },
      { f: 392.0, t: 3.36, d: 0.26, type: "triangle", vol: 0.3, attack: 0.02 },
      { f: 659.25, t: 3.64, d: 0.26, type: "triangle", vol: 0.34, attack: 0.02 },
      { f: 659.25, t: 3.92, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 698.46, t: 4.06, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 659.25, t: 4.20, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 587.33, t: 4.34, d: 0.13, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 523.25, t: 4.48, d: 0.28, type: "triangle", vol: 0.34, attack: 0.02 },
      { f: 440.0, t: 4.78, d: 0.26, type: "triangle", vol: 0.3, attack: 0.02 },
      { f: 392.0, t: 5.06, d: 0.13, type: "sine", vol: 0.28, attack: 0.015 },
      { f: 392.0, t: 5.20, d: 0.13, type: "sine", vol: 0.28, attack: 0.015 },
      { f: 440.0, t: 5.34, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 587.33, t: 5.62, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 493.88, t: 5.90, d: 0.26, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 523.25, t: 6.18, d: 0.56, type: "sine", vol: 0.36, attack: 0.03 },
      { f: 1046.5, t: 6.18, d: 0.56, type: "sine", vol: 0.14, attack: 0.035 },
    ],
  },
  jingle_bells: {
    name: "Jingle Bells",
    desc: "Уютные зимние колокольчики в мягком тоне Catty",
    category: "holiday",
    notes: [
      // Jingle bells, jingle bells, jingle all the way!
      { f: 659.25, t: 0.0, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 0.22, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 0.44, d: 0.38, type: "sine", vol: 0.34, attack: 0.02 },
      { f: 659.25, t: 0.88, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 1.10, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 1.32, d: 0.38, type: "sine", vol: 0.34, attack: 0.02 },
      { f: 659.25, t: 1.76, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 783.99, t: 1.98, d: 0.18, type: "triangle", vol: 0.32, attack: 0.018 },
      { f: 523.25, t: 2.20, d: 0.27, type: "triangle", vol: 0.32, attack: 0.02 },
      { f: 587.33, t: 2.50, d: 0.11, type: "sine", vol: 0.3, attack: 0.015 },
      { f: 659.25, t: 2.64, d: 0.56, type: "sine", vol: 0.35, attack: 0.025 },
      // Oh what fun it is to ride in a one-horse open sleigh!
      { f: 698.46, t: 3.30, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 698.46, t: 3.52, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 698.46, t: 3.74, d: 0.27, type: "triangle", vol: 0.32, attack: 0.018 },
      { f: 698.46, t: 4.04, d: 0.11, type: "sine", vol: 0.28, attack: 0.015 },
      { f: 698.46, t: 4.18, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 4.40, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 4.62, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 659.25, t: 4.84, d: 0.10, type: "sine", vol: 0.26, attack: 0.014 },
      { f: 659.25, t: 4.96, d: 0.10, type: "sine", vol: 0.26, attack: 0.014 },
      { f: 783.99, t: 5.10, d: 0.18, type: "triangle", vol: 0.32, attack: 0.018 },
      { f: 783.99, t: 5.32, d: 0.18, type: "triangle", vol: 0.32, attack: 0.018 },
      { f: 698.46, t: 5.54, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 587.33, t: 5.76, d: 0.18, type: "triangle", vol: 0.3, attack: 0.018 },
      { f: 523.25, t: 5.98, d: 0.72, type: "sine", vol: 0.36, attack: 0.028 },
      { f: 1046.5, t: 5.98, d: 0.72, type: "sine", vol: 0.13, attack: 0.032 },
    ],
  },
  silent_night: {
    name: "Тихая ночь",
    desc: "Спокойная тёплая рождественская колыбельная",
    category: "holiday",
    notes: [
      { f: 392.0, t: 0.0, d: 0.42, type: "sine", vol: 0.32, attack: 0.03 },
      { f: 440.0, t: 0.44, d: 0.18, type: "sine", vol: 0.28, attack: 0.025 },
      { f: 392.0, t: 0.64, d: 0.34, type: "sine", vol: 0.3, attack: 0.03 },
      { f: 329.63, t: 1.0, d: 0.66, type: "triangle", vol: 0.32, attack: 0.035 },
      { f: 392.0, t: 1.72, d: 0.42, type: "sine", vol: 0.32, attack: 0.03 },
      { f: 440.0, t: 2.16, d: 0.18, type: "sine", vol: 0.28, attack: 0.025 },
      { f: 392.0, t: 2.36, d: 0.34, type: "sine", vol: 0.3, attack: 0.03 },
      { f: 329.63, t: 2.72, d: 0.66, type: "triangle", vol: 0.32, attack: 0.035 },
      { f: 587.33, t: 3.44, d: 0.48, type: "sine", vol: 0.32, attack: 0.03 },
      { f: 587.33, t: 3.96, d: 0.26, type: "sine", vol: 0.28, attack: 0.025 },
      { f: 493.88, t: 4.26, d: 0.68, type: "sine", vol: 0.32, attack: 0.035 },
      { f: 523.25, t: 5.0, d: 0.48, type: "sine", vol: 0.34, attack: 0.03 },
      { f: 523.25, t: 5.52, d: 0.26, type: "sine", vol: 0.28, attack: 0.025 },
      { f: 392.0, t: 5.82, d: 0.72, type: "triangle", vol: 0.34, attack: 0.04 },
    ],
  },
};

const cattyRingtoneDB = {
  _dbPromise: null,
  _open() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === "undefined") {
        this._dbPromise = null;
        reject(new Error("IndexedDB недоступен"));
        return;
      }
      const req = indexedDB.open("CattyRingtonesDB", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("tones")) {
          db.createObjectStore("tones", { keyPath: "kind" });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          this._dbPromise = null;
          try { db.close(); } catch (e) {}
        };
        db.onclose = () => {
          this._dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        this._dbPromise = null;
        reject(req.error || new Error("Ошибка IndexedDB"));
      };
    });
    return this._dbPromise;
  },
  _key(kind) {
    const u = _appearanceUser() || "default";
    return `${u}:${kind}`;
  },
  async saveTone(kind, file) {
    if (!file) throw new Error("Файл не выбран");
    if (file.size > CATTY_MAX_RINGTONE_BYTES) {
      throw new Error("Размер файла превышает 25 МБ");
    }
    const db = await this._open();
    const record = {
      kind: this._key(kind),
      baseKind: kind,
      name: file.name || `${kind}_ringtone`,
      type: file.type || "audio/mpeg",
      size: file.size || 0,
      blob: file,
      updatedAt: Date.now(),
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction("tones", "readwrite");
      tx.objectStore("tones").put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error || new Error("Не удалось сохранить рингтон"));
    });
    return record;
  },
  async getTone(kind) {
    try {
      const db = await this._open();
      return await new Promise((resolve) => {
        const tx = db.transaction("tones", "readonly");
        const req = tx.objectStore("tones").get(this._key(kind));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (e) {
      return null;
    }
  },
  async deleteTone(kind) {
    try {
      const db = await this._open();
      await new Promise((resolve) => {
        const tx = db.transaction("tones", "readwrite");
        tx.objectStore("tones").delete(this._key(kind));
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (e) {}
  },
  async getTotalBytes() {
    let total = 0;
    for (const k of ["msg", "call"]) {
      const rec = await this.getTone(k);
      if (rec && rec.size) total += Number(rec.size) || 0;
    }
    return total;
  },
};

let _cattyToneAudio = null;
let _cattyToneObjUrl = null;
let _activeSynthNodes = [];
let _activeSynthTimer = null;
let _activeToneInfo = null; // { kind, preset }
let _customToneMediaSrc = null;
let _customToneGain = null;
let _customToneComp = null;

function _getCattyToneGainMult(kind) {
  let pct = 100;
  try {
    if (typeof userPrefs === "object" && userPrefs) {
      const raw = kind === "call" ? userPrefs.callVolume : userPrefs.msgVolume;
      if (typeof raw === "number" && Number.isFinite(raw)) pct = raw;
    } else {
      const k = kind === "call" ? "catty_call_volume" : "catty_msg_volume";
      const s = typeof window.cattyGetScopedItem === "function" ? window.cattyGetScopedItem(k) : localStorage.getItem(k);
      if (s !== null && !isNaN(Number(s))) pct = Number(s);
    }
  } catch (e) {}
  pct = Math.max(0, Math.min(250, pct));
  return pct / 100;
}

function getActiveCattyTone() {
  return _activeToneInfo;
}

function isCattyTonePlaying(kind, preset) {
  return Boolean(_activeToneInfo && _activeToneInfo.kind === kind && _activeToneInfo.preset === preset);
}

function _emitCattyToneState() {
  try {
    if (typeof window !== "undefined" && typeof window.onCattyToneStateChange === "function") {
      window.onCattyToneStateChange(_activeToneInfo);
    }
  } catch (e) {}
}

let _tonePlaySeq = 0;

function stopCattyTone() {
  _tonePlaySeq++;
  if (_activeSynthTimer) {
    clearTimeout(_activeSynthTimer);
    _activeSynthTimer = null;
  }
  if (_customToneMediaSrc) {
    try { _customToneMediaSrc.disconnect(); } catch (e) {}
    _customToneMediaSrc = null;
  }
  if (_customToneGain) {
    try { _customToneGain.disconnect(); } catch (e) {}
    _customToneGain = null;
  }
  if (_customToneComp) {
    try { _customToneComp.disconnect(); } catch (e) {}
    _customToneComp = null;
  }
  if (_cattyToneAudio) {
    try {
      _cattyToneAudio.onended = null;
      _cattyToneAudio.loop = false;
      _cattyToneAudio.pause();
      _cattyToneAudio.currentTime = 0;
      _cattyToneAudio.src = "";
    } catch (e) {}
    _cattyToneAudio = null;
  }
  if (_cattyToneObjUrl) {
    try { URL.revokeObjectURL(_cattyToneObjUrl); } catch (e) {}
    _cattyToneObjUrl = null;
  }
  if (_activeSynthNodes.length) {
    _activeSynthNodes.forEach((osc) => {
      try { osc.stop(); } catch (e) {}
      try { osc.disconnect(); } catch (e) {}
    });
    _activeSynthNodes = [];
  }
  if (_activeToneInfo) {
    _activeToneInfo = null;
    _emitCattyToneState();
  }
}

function setActiveCattyToneVolume(kind, pct) {
  const mult = Math.max(0, Math.min(250, Number(pct) || 0)) / 100;
  if (_activeToneInfo && _activeToneInfo.kind === kind && _customToneGain) {
    try {
      _customToneGain.gain.value = (kind === "call" ? 1.0 : 0.9) * mult;
    } catch (e) {}
  } else if (_activeToneInfo && _activeToneInfo.kind === kind && _cattyToneAudio) {
    try {
      _cattyToneAudio.volume = Math.max(0, Math.min(1, (kind === "call" ? 1.0 : 0.9) * mult));
    } catch (e) {}
  }
}

async function _safeSetSinkId(target, sink) {
  if (!target || !sink || typeof target.setSinkId !== "function") return true;
  try {
    await target.setSinkId(sink);
    return true;
  } catch (err) {
    const name = (err && err.name) || "";
    if (name === "NotFoundError" || name === "AbortError" || name === "NotAllowedError") {
      try {
        if (typeof selectedSpeakerId !== "undefined" && selectedSpeakerId === sink) selectedSpeakerId = null;
        if (typeof window.cattySetScopedItem === "function") window.cattySetScopedItem("catty_speaker_id", "", "calls");
        else localStorage.removeItem("catty_speaker_id");
      } catch (_e) {}
      try { await target.setSinkId(""); } catch (_e) {}
    }
    return false;
  }
}

async function _resumeCtxFast(ctx, timeoutMs = 140) {
  if (!ctx || ctx.state === "running") return true;
  try {
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch (_e) {}
  return ctx.state === "running";
}

function _buildToneWavBlob(notes, baseGain) {
  if (!Array.isArray(notes) || !notes.length) return null;
  const sr = 22050;
  let maxEnd = 0.05;
  for (const n of notes) {
    const end = Number(n.t || 0) + Number(n.d || 0.15) + 0.03;
    if (end > maxEnd) maxEnd = end;
  }
  const numSamples = Math.max(1, Math.min(sr * 10, Math.ceil(maxEnd * sr)));
  const mix = new Float32Array(numSamples);

  for (const n of notes) {
    const t0 = Math.max(0, Number(n.t || 0));
    const dur = Math.max(0.02, Number(n.d || 0.12));
    const s0 = Math.floor(t0 * sr);
    const s1 = Math.min(numSamples, Math.ceil((t0 + dur) * sr));
    const f0 = Math.max(40, Number(n.f || 440));
    const f1 = n.fEnd ? Math.max(40, Number(n.fEnd)) : f0;
    const peak = Number(n.vol || 0.32) * baseGain;
    const attackS = Math.max(1, Math.floor((n.attack || 0.02) * sr));
    const wave = n.type || "sine";
    let phase = 0;

    for (let i = s0; i < s1; i++) {
      const k = i - s0;
      const frac = k / Math.max(1, s1 - s0);
      const freq = f1 !== f0 ? f0 * Math.pow(f1 / f0, Math.min(1, frac / 0.72)) : f0;
      phase += (2 * Math.PI * freq) / sr;
      let sample;
      if (wave === "triangle") {
        sample = (2 / Math.PI) * Math.asin(Math.sin(phase));
      } else if (wave === "square") {
        sample = Math.sin(phase) >= 0 ? 1 : -1;
      } else if (wave === "sawtooth") {
        const p = (phase / (2 * Math.PI)) % 1;
        sample = 2 * p - 1;
      } else {
        sample = Math.sin(phase);
      }
      let env;
      if (k < attackS) {
        env = k / attackS;
      } else {
        const tailFrac = (k - attackS) / Math.max(1, (s1 - s0) - attackS);
        env = Math.pow(0.004, tailFrac);
      }
      mix[i] += sample * peak * env;
    }
  }

  const dataLen = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataLen);
  const v = new DataView(buf);
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) v.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  v.setUint32(4, 36 + dataLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  writeStr(36, "data");
  v.setUint32(40, dataLen, true);

  let off = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, mix[i]));
    v.setInt16(off, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
    off += 2;
  }
  return new Blob([buf], { type: "audio/wav" });
}

async function _playToneViaWavFallback(kind, resolvedPreset, tone, volMult, sink, mySeq) {
  if (mySeq !== _tonePlaySeq) return false;
  const baseScale = kind === "call" ? 0.85 : 0.78;
  const blob = _buildToneWavBlob(tone.notes, baseScale);
  if (!blob) return false;
  const objUrl = URL.createObjectURL(blob);
  const audio = new Audio(objUrl);
  _cattyToneObjUrl = objUrl;
  _cattyToneAudio = audio;
  audio.volume = Math.max(0, Math.min(1, volMult));
  if (sink) {
    await _safeSetSinkId(audio, sink);
    if (mySeq !== _tonePlaySeq) { stopCattyTone(); return false; }
  }
  audio.onended = () => {
    if (_cattyToneAudio !== audio) return;
    stopCattyTone();
  };
  _activeToneInfo = { kind, preset: resolvedPreset };
  _emitCattyToneState();
  try {
    await audio.play();
    return mySeq === _tonePlaySeq;
  } catch (_e) {
    if (_cattyToneAudio === audio) stopCattyTone();
    return false;
  }
}

async function playCattyTone(kind = "msg", presetOverride = null, opts = {}) {
  const volMult = _getCattyToneGainMult(kind);
  if (volMult <= 0) {
    stopCattyTone();
    return false;
  }
  const bank = kind === "call" ? CATTY_CALL_TONES : CATTY_MSG_TONES;
  const savedPreset =
    typeof userPrefs === "object" && userPrefs
      ? (kind === "call" ? userPrefs.callRingtonePreset : userPrefs.msgSoundPreset)
      : "classic";
  const preset = presetOverride || savedPreset || "classic";
  const mySeq = ++_tonePlaySeq;

  const getSink = () =>
    (typeof selectedSpeakerId !== "undefined" && selectedSpeakerId) ||
    (typeof window.cattyGetScopedItem === "function" ? window.cattyGetScopedItem("catty_speaker_id") : localStorage.getItem("catty_speaker_id")) ||
    "";

  if (preset === "custom") {
    try {
      const rec = await cattyRingtoneDB.getTone(kind);
      if (mySeq !== _tonePlaySeq) return false;
      if (rec && rec.blob) {
        if (opts.loop && _cattyToneAudio && !_cattyToneAudio.paused && _activeToneInfo && _activeToneInfo.kind === kind && _activeToneInfo.preset === "custom") {
          return true;
        }
        stopCattyTone();
        _tonePlaySeq = mySeq;
        _cattyToneObjUrl = URL.createObjectURL(rec.blob);
        _cattyToneAudio = new Audio(_cattyToneObjUrl);
        _cattyToneAudio.loop = Boolean(opts.loop);
        const baseScale = kind === "call" ? 1.0 : 0.9;
        const sink = getSink();
        if (sink) {
          await _safeSetSinkId(_cattyToneAudio, sink);
          if (mySeq !== _tonePlaySeq) { stopCattyTone(); return false; }
        }
        try {
          let ctx = typeof getAudioCtx === "function"
            ? getAudioCtx()
            : window._cattyToneCtx;
          if (!ctx || ctx.state === "closed") {
            ctx = window._cattyToneCtx = new (window.AudioContext || window["webkitAudioContext"])();
          }
          const running = await _resumeCtxFast(ctx, 140);
          if (mySeq !== _tonePlaySeq) { stopCattyTone(); return false; }
          if (running) {
            if (sink) await _safeSetSinkId(ctx, sink);
            if (mySeq !== _tonePlaySeq) { stopCattyTone(); return false; }
            _cattyToneAudio.volume = 1.0;
            _customToneMediaSrc = ctx.createMediaElementSource(_cattyToneAudio);
            _customToneGain = ctx.createGain();
            _customToneGain.gain.value = baseScale * volMult;
            if (volMult > 1.0 && typeof ctx.createDynamicsCompressor === "function") {
              _customToneComp = ctx.createDynamicsCompressor();
              _customToneComp.threshold.value = -4;
              _customToneComp.knee.value = 6;
              _customToneComp.ratio.value = 12;
              _customToneMediaSrc.connect(_customToneGain);
              _customToneGain.connect(_customToneComp);
              _customToneComp.connect(ctx.destination);
            } else {
              _customToneMediaSrc.connect(_customToneGain);
              _customToneGain.connect(ctx.destination);
            }
          } else {
            _cattyToneAudio.volume = Math.max(0, Math.min(1, baseScale * volMult));
          }
        } catch (e) {
          if (_cattyToneAudio) {
            _cattyToneAudio.volume = Math.max(0, Math.min(1, baseScale * volMult));
          }
        }

        if (mySeq !== _tonePlaySeq || !_cattyToneAudio) { stopCattyTone(); return false; }
        const audioRef = _cattyToneAudio;
        audioRef.onended = () => {
          if (_cattyToneAudio !== audioRef) return;
          stopCattyTone();
        };
        _activeToneInfo = { kind, preset: "custom" };
        _emitCattyToneState();
        await audioRef.play().catch(() => {
          if (_cattyToneAudio === audioRef) stopCattyTone();
        });
        return mySeq === _tonePlaySeq;
      }
    } catch (e) {}
  }

  if (mySeq !== _tonePlaySeq) return false;
  const tone = bank[preset] || bank.classic;
  const resolvedPreset = bank[preset] ? preset : "classic";
  stopCattyTone();
  _tonePlaySeq = mySeq;
  const sink = getSink();

  try {
    let ctx = typeof getAudioCtx === "function"
      ? getAudioCtx()
      : window._cattyToneCtx;
    if (!ctx || ctx.state === "closed") {
      ctx = window._cattyToneCtx = new (window.AudioContext || window["webkitAudioContext"])();
    }
    const running = await _resumeCtxFast(ctx, 140);
    if (mySeq !== _tonePlaySeq) return false;
    if (!running) {
      return await _playToneViaWavFallback(kind, resolvedPreset, tone, volMult, sink, mySeq);
    }
    if (sink) {
      await _safeSetSinkId(ctx, sink);
      if (mySeq !== _tonePlaySeq) return false;
    }
    const now = ctx.currentTime;
    const oscillators = [];
    let maxEndSec = 0;

    const outMaster = ctx.createGain();
    outMaster.gain.value = volMult;
    if (volMult > 1.0 && typeof ctx.createDynamicsCompressor === "function") {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -4;
      comp.knee.value = 6;
      comp.ratio.value = 12;
      outMaster.connect(comp);
      comp.connect(ctx.destination);
    } else {
      outMaster.connect(ctx.destination);
    }

    const master = ctx.createGain();
    master.gain.value = kind === "call" ? 0.85 : 0.78;
    master.connect(outMaster);

    for (const n of tone.notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type || "sine";
      osc.frequency.setValueAtTime(n.f, now + n.t);
      if (n.fEnd) {
        osc.frequency.exponentialRampToValueAtTime(n.fEnd, now + n.t + n.d * 0.72);
      }
      const peak = n.vol || 0.32;
      const attack = n.attack || 0.02;
      const endTs = now + n.t + n.d;
      if (n.t + n.d > maxEndSec) maxEndSec = n.t + n.d;
      gain.gain.setValueAtTime(0.0001, now + n.t);
      gain.gain.linearRampToValueAtTime(peak, now + n.t + attack);
      gain.gain.exponentialRampToValueAtTime(0.001, endTs);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + n.t);
      osc.stop(endTs + 0.03);
      oscillators.push(osc);
    }

    _activeSynthNodes = oscillators;
    _activeToneInfo = { kind, preset: resolvedPreset };
    _emitCattyToneState();
    _activeSynthTimer = setTimeout(() => {
      if (mySeq !== _tonePlaySeq) return;
      _activeSynthNodes = [];
      _activeSynthTimer = null;
      _activeToneInfo = null;
      _emitCattyToneState();
    }, Math.ceil(maxEndSec * 1000) + 60);
    return true;
  } catch (e) {
    return await _playToneViaWavFallback(kind, resolvedPreset, tone, volMult, sink, mySeq);
  }
}

async function toggleCattyTone(kind = "msg", presetOverride = null, opts = {}) {
  const savedPreset =
    typeof userPrefs === "object" && userPrefs
      ? (kind === "call" ? userPrefs.callRingtonePreset : userPrefs.msgSoundPreset)
      : "classic";
  const preset = presetOverride || savedPreset || "classic";
  if (isCattyTonePlaying(kind, preset)) {
    stopCattyTone();
    return false;
  }
  await playCattyTone(kind, preset, opts);
  return true;
}

// Синхронное применение последней сохранённой темы до первой отрисовки body (без синей вспышки)
if (typeof document !== "undefined") {
  try {
    applyAppearance();
  } catch (e) {}
}
