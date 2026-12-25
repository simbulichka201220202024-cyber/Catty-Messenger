// Catty Messenger v2.7.0 — Новые темы (вкл. Тёплый камин, Золото и серебро, Красно-зелёная ёлка),
// Конструктор своей темы, Локальные пиксельные шрифты с кириллицей и Настройки обоев

(function () {
  "use strict";

  const V27_EXTRA_THEMES = {
    cyberpunk: {
      name: "Cyberpunk Neon",
      isLight: false,
      festive: false,
      vars: {
        "--bg-canvas": "#090414",
        "--bg-sidebar": "#130824",
        "--bg-header": "rgba(19, 8, 36, 0.9)",
        "--bg-surface": "#1c0d33",
        "--bg-elevated": "#271447",
        "--bg-input": "#0d061a",
        "--bg-hover": "rgba(236, 72, 153, 0.12)",
        "--border-hairline": "rgba(236, 72, 153, 0.24)",
        "--text-primary": "#fdf2f8",
        "--text-secondary": "#e9d5ff",
        "--text-muted": "#a78bfa",
        "--bubble-me": "#db2777",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "#1d1035",
        "--bubble-peer-text": "#f5f3ff",
        "--accent": "#ec4899",
        "--accent-hover": "#db2777",
        "--accent-soft": "rgba(236, 72, 153, 0.18)",
      },
    },
    emerald_craft: {
      name: "Emerald Craft",
      isLight: false,
      festive: false,
      vars: {
        "--bg-canvas": "#0d1410",
        "--bg-sidebar": "#152019",
        "--bg-header": "rgba(21, 32, 25, 0.92)",
        "--bg-surface": "#1c2b21",
        "--bg-elevated": "#24382b",
        "--bg-input": "#0f1712",
        "--bg-hover": "rgba(74, 222, 128, 0.1)",
        "--border-hairline": "rgba(74, 222, 128, 0.2)",
        "--text-primary": "#ecfdf5",
        "--text-secondary": "#d1fae5",
        "--text-muted": "#86efac",
        "--bubble-me": "#16a34a",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "#1f2f24",
        "--bubble-peer-text": "#f0fdf4",
        "--accent": "#22c55e",
        "--accent-hover": "#16a34a",
        "--accent-soft": "rgba(34, 197, 94, 0.18)",
      },
    },
    lavender_sunset: {
      name: "Lavender Sunset",
      isLight: false,
      festive: false,
      vars: {
        "--bg-canvas": "#141022",
        "--bg-sidebar": "#1e1730",
        "--bg-header": "rgba(30, 23, 48, 0.9)",
        "--bg-surface": "#282040",
        "--bg-elevated": "#332852",
        "--bg-input": "#161126",
        "--bg-hover": "rgba(196, 181, 253, 0.1)",
        "--border-hairline": "rgba(196, 181, 253, 0.18)",
        "--text-primary": "#f5f3ff",
        "--text-secondary": "#ddd6fe",
        "--text-muted": "#a5b4fc",
        "--bubble-me": "#8b5cf6",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "#271f3e",
        "--bubble-peer-text": "#f5f3ff",
        "--accent": "#a78bfa",
        "--accent-hover": "#8b5cf6",
        "--accent-soft": "rgba(167, 139, 250, 0.18)",
      },
    },
    pure_amoled: {
      name: "Pure AMOLED",
      isLight: false,
      festive: false,
      vars: {
        "--bg-canvas": "#000000",
        "--bg-sidebar": "#070709",
        "--bg-header": "rgba(7, 7, 9, 0.94)",
        "--bg-surface": "#101014",
        "--bg-elevated": "#18181f",
        "--bg-input": "#040406",
        "--bg-hover": "rgba(255, 255, 255, 0.08)",
        "--border-hairline": "rgba(255, 255, 255, 0.12)",
        "--text-primary": "#ffffff",
        "--text-secondary": "#d4d4d8",
        "--text-muted": "#8b8b96",
        "--bubble-me": "#2563eb",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "#14141a",
        "--bubble-peer-text": "#f4f4f5",
        "--accent": "#60a5fa",
        "--accent-hover": "#3b82f6",
        "--accent-soft": "rgba(96, 165, 250, 0.16)",
      },
    },
    new_year_frost: {
      name: "❄️ New Year Frost",
      isLight: false,
      festive: true,
      vars: {
        "--bg-canvas": "#081421",
        "--bg-sidebar": "rgba(11, 27, 44, 0.9)",
        "--bg-header": "rgba(13, 33, 54, 0.85)",
        "--bg-surface": "#122c46",
        "--bg-elevated": "#193a5a",
        "--bg-input": "rgba(8, 20, 33, 0.85)",
        "--bg-hover": "rgba(186, 230, 253, 0.11)",
        "--border-hairline": "rgba(186, 230, 253, 0.22)",
        "--text-primary": "#f0f9ff",
        "--text-secondary": "#bae6fd",
        "--text-muted": "#7dd3fc",
        "--bubble-me": "#0284c7",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "rgba(18, 44, 70, 0.9)",
        "--bubble-peer-text": "#f0f9ff",
        "--accent": "#38bdf8",
        "--accent-hover": "#0ea5e9",
        "--accent-soft": "rgba(56, 189, 248, 0.18)",
      },
    },
    cozy_fireplace: {
      name: "🔥 Тёплый камин",
      isLight: false,
      festive: true,
      vars: {
        "--bg-canvas": "#160a06",
        "--bg-sidebar": "rgba(28, 13, 8, 0.72)",
        "--bg-header": "rgba(32, 15, 9, 0.68)",
        "--bg-surface": "rgba(44, 21, 12, 0.72)",
        "--bg-elevated": "rgba(58, 28, 16, 0.78)",
        "--bg-input": "rgba(24, 11, 6, 0.76)",
        "--bg-hover": "rgba(251, 146, 60, 0.12)",
        "--border-hairline": "rgba(251, 191, 36, 0.18)",
        "--text-primary": "#fff7ed",
        "--text-secondary": "#fed7aa",
        "--text-muted": "#fdba74",
        "--bubble-me": "rgba(234, 88, 12, 0.88)",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "rgba(44, 22, 14, 0.68)",
        "--bubble-peer-text": "#ffedd5",
        "--accent": "#f97316",
        "--accent-hover": "#ea580c",
        "--accent-soft": "rgba(249, 115, 22, 0.2)",
      },
    },
    gold_silver: {
      name: "✨ Золото и серебро",
      isLight: false,
      festive: true,
      vars: {
        "--bg-canvas": "#111216",
        "--bg-sidebar": "#191b22",
        "--bg-header": "rgba(25, 27, 34, 0.92)",
        "--bg-surface": "#22252f",
        "--bg-elevated": "#2c303d",
        "--bg-input": "#12141a",
        "--bg-hover": "rgba(234, 179, 8, 0.1)",
        "--border-hairline": "rgba(203, 213, 225, 0.22)",
        "--text-primary": "#f8fafc",
        "--text-secondary": "#e2e8f0",
        "--text-muted": "#cbd5e1",
        "--bubble-me": "#ca8a04",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "#272b36",
        "--bubble-peer-text": "#f1f5f9",
        "--accent": "#eab308",
        "--accent-hover": "#ca8a04",
        "--accent-soft": "rgba(234, 179, 8, 0.18)",
      },
    },
    red_green_tree: {
      name: "🎄 Красно-зелёная ёлка",
      isLight: false,
      festive: true,
      vars: {
        "--bg-canvas": "#071610",
        "--bg-sidebar": "#0e241b",
        "--bg-header": "rgba(14, 36, 27, 0.92)",
        "--bg-surface": "#153226",
        "--bg-elevated": "#1c4031",
        "--bg-input": "#091b13",
        "--bg-hover": "rgba(220, 38, 38, 0.12)",
        "--border-hairline": "rgba(74, 222, 128, 0.18)",
        "--text-primary": "#f0fdf4",
        "--text-secondary": "#dcfce7",
        "--text-muted": "#86efac",
        "--bubble-me": "#b91c1c",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "#153528",
        "--bubble-peer-text": "#f0fdf4",
        "--accent": "#ef4444",
        "--accent-hover": "#dc2626",
        "--accent-soft": "rgba(239, 68, 68, 0.18)",
      },
    },
    garland_rgb: {
      name: "💡 Подсветка (Гирлянда)",
      isLight: false,
      festive: true,
      animated: true,
      vars: {
        "--bg-canvas": "#090b12",
        "--bg-sidebar": "rgba(14, 17, 26, 0.78)",
        "--bg-header": "rgba(16, 20, 30, 0.7)",
        "--bg-surface": "rgba(22, 27, 40, 0.78)",
        "--bg-elevated": "rgba(31, 38, 56, 0.84)",
        "--bg-input": "rgba(12, 15, 23, 0.76)",
        "--bg-hover": "rgba(255, 255, 255, 0.08)",
        "--border-hairline": "rgba(255, 255, 255, 0.14)",
        "--text-primary": "#f8fafc",
        "--text-secondary": "#e2e8f0",
        "--text-muted": "#94a3b8",
        "--bubble-me": "rgba(99, 102, 241, 0.88)",
        "--bubble-me-text": "#ffffff",
        "--bubble-peer": "rgba(26, 32, 48, 0.72)",
        "--bubble-peer-text": "#f1f5f9",
        "--accent": "#818cf8",
        "--accent-hover": "#6366f1",
        "--accent-soft": "rgba(129, 140, 248, 0.2)",
      },
    },
  };

  const V27_LIVE_THEME_NAMES = [
    "New Year Frost",
    "Тёплый камин",
    "Золото и серебро",
    "Подсветка (Гирлянда)",
  ];

  const V27_EXTRA_ACCENTS = ["#eab308", "#cbd5e1", "#dc2626", "#16a34a"];

  const V27_FONTS = [
    {
      id: "default",
      name: "Обычный",
      desc: "Системный чёткий шрифт Windows",
      sample: "Привет, Catty! Как дела? 2.7.0",
      previewFamily: "'Segoe UI', system-ui, sans-serif",
    },
    {
      id: "pixel_soft",
      name: "Minecraft Soft",
      desc: "Чёткий Minecraft-шрифт Monocraft (все буквы, цифры 0–9 и кириллица)",
      sample: "Привет, Catty! ВЕБ ЦЗПХК USM · 1234567890 · 2.7.0",
      previewFamily: "'CattyPixelSoft', 'Segoe UI', monospace",
    },
    {
      id: "mono",
      name: "Mono",
      desc: "Строгий моноширинный JetBrains Mono",
      sample: "Привет, Catty! 500 МБ · 2.7.0",
      previewFamily: "'CattyMono', Consolas, monospace",
    },
  ];

  // Добавляем темы и праздничные акценты в общие реестры Catty
  if (typeof CATTY_THEMES !== "undefined") {
    Object.assign(CATTY_THEMES, V27_EXTRA_THEMES);
  }
  if (typeof ACCENT_PRESETS !== "undefined" && Array.isArray(ACCENT_PRESETS)) {
    V27_EXTRA_ACCENTS.forEach((col) => {
      if (!ACCENT_PRESETS.includes(col)) ACCENT_PRESETS.push(col);
    });
  }

  function _v27UserKey(suffix) {
    const u = typeof _appearanceUser === "function" ? _appearanceUser() : "";
    return u ? `catty_v27_${suffix}_${u}` : `catty_v27_${suffix}`;
  }

  function _defaultCustomState() {
    return {
      enabled: false,
      bgType: "linear",
      bgColor1: "#0f172a",
      bgColor2: "#1e1b4b",
      bgColor3: "#0c4a6e",
      bgAngle: 135,
      bubbleMe1: "#2563eb",
      bubbleMe2: "#7c3aed",
      bubblePeer: "#1e293b",
      bubbleOpacity: 96,
      bubbleRadius: 18,
      sidebarBg: "#131c2e",
      headerBg: "#131c2e",
      textColor: "#f1f5f9",
      accentColor: "#3b82f6",
      glowEnabled: true,
      wallpaperBlur: 0,
      wallpaperScale: 100,
      fontFamily: "default",
      fontScope: "all",
    };
  }

  function _safeHex(v, fallback) {
    return /^#[0-9a-fA-F]{6}$/.test(String(v || "").trim()) ? String(v).trim() : fallback;
  }

  function _clamp(n, min, max, fallback) {
    const x = Number(n);
    if (!Number.isFinite(x)) return fallback;
    return Math.max(min, Math.min(max, x));
  }

  function getV27Style() {
    const def = _defaultCustomState();
    try {
      const raw = localStorage.getItem(_v27UserKey("style"));
      if (!raw) return def;
      const s = JSON.parse(raw);
      return {
        enabled: Boolean(s.enabled),
        bgType: ["solid", "linear", "radial"].includes(s.bgType) ? s.bgType : def.bgType,
        bgColor1: _safeHex(s.bgColor1, def.bgColor1),
        bgColor2: _safeHex(s.bgColor2, def.bgColor2),
        bgColor3: _safeHex(s.bgColor3, def.bgColor3),
        bgAngle: _clamp(s.bgAngle, 0, 360, def.bgAngle),
        bubbleMe1: _safeHex(s.bubbleMe1, def.bubbleMe1),
        bubbleMe2: _safeHex(s.bubbleMe2, def.bubbleMe2),
        bubblePeer: _safeHex(s.bubblePeer, def.bubblePeer),
        bubbleOpacity: _clamp(s.bubbleOpacity, 45, 100, def.bubbleOpacity),
        bubbleRadius: _clamp(s.bubbleRadius, 4, 28, def.bubbleRadius),
        sidebarBg: _safeHex(s.sidebarBg, def.sidebarBg),
        headerBg: _safeHex(s.headerBg, def.headerBg),
        textColor: _safeHex(s.textColor, def.textColor),
        accentColor: _safeHex(s.accentColor, def.accentColor),
        glowEnabled: s.glowEnabled !== false,
        wallpaperBlur: _clamp(s.wallpaperBlur, 0, 20, def.wallpaperBlur),
        wallpaperScale: _clamp(s.wallpaperScale, 100, 150, def.wallpaperScale),
        fontFamily:
          s.fontFamily === "pixel_classic"
            ? "pixel_soft"
            : V27_FONTS.some((f) => f.id === s.fontFamily)
            ? s.fontFamily
            : "default",
        fontScope: s.fontScope === "headers" ? "headers" : "all",
      };
    } catch (e) {
      return def;
    }
  }

  function saveV27Style(next) {
    try {
      localStorage.setItem(_v27UserKey("style"), JSON.stringify(next));
    } catch (e) {}
  }

  function getSavedCustomThemes() {
    try {
      const raw = localStorage.getItem(_v27UserKey("saved_themes"));
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.slice(0, 12) : [];
    } catch (e) {
      return [];
    }
  }

  function saveSavedCustomThemes(list) {
    try {
      localStorage.setItem(_v27UserKey("saved_themes"), JSON.stringify(list.slice(0, 12)));
    } catch (e) {}
  }

  function _hexToRgba(hex, alpha) {
    const h = _safeHex(hex, "#1e293b").slice(1);
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function _buildBgCss(st) {
    if (st.bgType === "solid") return st.bgColor1;
    if (st.bgType === "radial") {
      return `radial-gradient(circle at 22% 20%, ${st.bgColor2}, ${st.bgColor1} 58%, ${st.bgColor3})`;
    }
    return `linear-gradient(${st.bgAngle}deg, ${st.bgColor1}, ${st.bgColor2}, ${st.bgColor3})`;
  }

  function applyV27Visuals() {
    const st = getV27Style();
    const root = document.documentElement;

    // Шрифт
    root.dataset.font = st.fontFamily;
    root.dataset.fontScope = st.fontScope;

    // Обои: блюр и масштаб
    root.style.setProperty("--catty-wp-blur", `${st.wallpaperBlur}px`);
    root.style.setProperty("--catty-wp-scale", String(st.wallpaperScale / 100));

    // Конструктор своей темы
    if (st.enabled) {
      const bgCss = _buildBgCss(st);
      root.classList.add("catty-has-custom-bg");
      root.style.setProperty("--catty-custom-bg", bgCss);
      root.style.setProperty("--bg-canvas", st.bgColor1);
      root.style.setProperty("--bg-sidebar", st.sidebarBg);
      root.style.setProperty("--bg-header", _hexToRgba(st.headerBg, 0.88));
      root.style.setProperty("--text-primary", st.textColor);
      root.style.setProperty("--accent", st.accentColor);
      root.style.setProperty("--accent-hover", st.accentColor);
      root.style.setProperty("--accent-soft", _hexToRgba(st.accentColor, 0.18));
      root.style.setProperty(
        "--catty-bubble-me-bg",
        `linear-gradient(135deg, ${st.bubbleMe1}, ${st.bubbleMe2})`
      );
      root.style.setProperty("--catty-bubble-peer-bg", st.bubblePeer);
      root.style.setProperty("--catty-bubble-opacity", String(st.bubbleOpacity / 100));
      root.style.setProperty("--catty-bubble-radius", `${st.bubbleRadius}px`);
      root.style.setProperty(
        "--catty-glow-shadow",
        st.glowEnabled ? `0 4px 16px ${_hexToRgba(st.accentColor, 0.34)}` : "none"
      );
    } else {
      root.classList.remove("catty-has-custom-bg");
      root.style.setProperty("--catty-custom-bg", "none");
      root.style.removeProperty("--catty-bubble-me-bg");
      root.style.removeProperty("--catty-bubble-peer-bg");
      root.style.setProperty("--catty-bubble-opacity", "1");
      root.style.setProperty("--catty-bubble-radius", "18px");
      root.style.setProperty("--catty-glow-shadow", "none");
    }

    if (typeof window.v27SyncFireplaceState === "function") {
      window.v27SyncFireplaceState();
    }
    if (typeof window.v27StartSnowIfEnabled === "function") {
      window.v27StartSnowIfEnabled();
    }
    if (typeof window.syncHostThemeToServer === "function") {
      window.syncHostThemeToServer();
    }
  }

  // Перехват applyAppearance без поломки существующей логики
  const _origApplyAppearance = typeof applyAppearance === "function" ? applyAppearance : null;
  if (_origApplyAppearance) {
    window.applyAppearance = function (cfgInput, opts) {
      const res = _origApplyAppearance.call(this, cfgInput, opts);
      applyV27Visuals();
      return res;
    };
  }

  // Расширяем switchStudioTab на 5 вкладок
  window.switchStudioTab = function (tab) {
    const allowed = ["themes", "wallpapers", "fonts", "holidays", "interface"];
    const next = allowed.includes(tab) ? tab : "themes";
    if (typeof studioTab !== "undefined") studioTab = next;
    document.querySelectorAll(".studio-tab-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === next);
    });
    allowed.forEach((t) => {
      const p = document.getElementById(`studio-panel-${t}`);
      if (p) p.style.display = t === next ? "flex" : "none";
    });
    if (next === "themes") {
      if (typeof renderStudioThemes === "function") renderStudioThemes();
      renderCustomThemeBuilder();
    }
    if (next === "wallpapers") {
      if (typeof renderStudioWallpapers === "function") renderStudioWallpapers();
      syncWallpaperExtraControls();
    }
    if (next === "fonts") renderStudioFonts();
    if (next === "holidays" && typeof window.renderStudioHolidays === "function") {
      window.renderStudioHolidays();
    }
    if (next === "interface" && typeof syncStudioScaleControls === "function") {
      syncStudioScaleControls();
    }
  };

  window.openStudioModal = function (tab = "themes") {
    const m = document.getElementById("studio-modal");
    if (!m) return;
    m.style.display = "flex";
    window.switchStudioTab(tab);
  };

  function syncWallpaperExtraControls() {
    const st = getV27Style();
    const blurEl = document.getElementById("studio-wp-blur");
    const blurVal = document.getElementById("studio-wp-blur-val");
    const scaleEl = document.getElementById("studio-wp-scale");
    const scaleVal = document.getElementById("studio-wp-scale-val");
    if (blurEl) blurEl.value = String(st.wallpaperBlur);
    if (blurVal) blurVal.textContent = `${st.wallpaperBlur} px`;
    if (scaleEl) scaleEl.value = String(st.wallpaperScale);
    if (scaleVal) scaleVal.textContent = `${st.wallpaperScale}%`;
  }

  window.updateWallpaperBlur = function (val) {
    const st = getV27Style();
    st.wallpaperBlur = _clamp(val, 0, 20, 0);
    saveV27Style(st);
    applyV27Visuals();
    syncWallpaperExtraControls();
  };

  window.updateWallpaperScale = function (val) {
    const st = getV27Style();
    st.wallpaperScale = _clamp(val, 100, 150, 100);
    saveV27Style(st);
    applyV27Visuals();
    syncWallpaperExtraControls();
  };

  let _builderExpanded = false;

  const V27_QUICK_PRESETS = [
    {
      name: "Закат",
      bgType: "linear",
      bgColor1: "#1f1024",
      bgColor2: "#4c1d4b",
      bgColor3: "#7c2d12",
      bubbleMe1: "#f97316",
      bubbleMe2: "#ec4899",
      bubblePeer: "#2e1a36",
      sidebarBg: "#1b0f22",
      headerBg: "#24122b",
      textColor: "#fff7ed",
      accentColor: "#fb923c",
    },
    {
      name: "Океан",
      bgType: "radial",
      bgColor1: "#071426",
      bgColor2: "#0e3a5f",
      bgColor3: "#042f2e",
      bubbleMe1: "#0284c7",
      bubbleMe2: "#06b6d4",
      bubblePeer: "#102842",
      sidebarBg: "#08172b",
      headerBg: "#0a1e36",
      textColor: "#f0f9ff",
      accentColor: "#38bdf8",
    },
    {
      name: "Изумруд",
      bgType: "linear",
      bgColor1: "#061611",
      bgColor2: "#0d2b20",
      bgColor3: "#052e16",
      bubbleMe1: "#059669",
      bubbleMe2: "#22c55e",
      bubblePeer: "#112b21",
      sidebarBg: "#071a13",
      headerBg: "#0b241b",
      textColor: "#ecfdf5",
      accentColor: "#34d399",
    },
    {
      name: "Аметист",
      bgType: "linear",
      bgColor1: "#120c24",
      bgColor2: "#25144a",
      bgColor3: "#1e1b4b",
      bubbleMe1: "#7c3aed",
      bubbleMe2: "#a855f7",
      bubblePeer: "#231a3e",
      sidebarBg: "#150e29",
      headerBg: "#1c1236",
      textColor: "#f5f3ff",
      accentColor: "#a78bfa",
    },
    {
      name: "Графит",
      bgType: "solid",
      bgColor1: "#111318",
      bgColor2: "#181b22",
      bgColor3: "#0d0f14",
      bubbleMe1: "#2563eb",
      bubbleMe2: "#3b82f6",
      bubblePeer: "#1c2028",
      sidebarBg: "#14171e",
      headerBg: "#171a22",
      textColor: "#f8fafc",
      accentColor: "#60a5fa",
    },
  ];

  function _hexToRgbLabel(hex) {
    const h = _safeHex(hex, "#1e293b").slice(1);
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `RGB: ${r}, ${g}, ${b}`;
  }

  function _updatePreviewBox(st, boxEl) {
    const box = boxEl || document.getElementById("v27-custom-preview");
    if (!box) return;
    box.style.background = _buildBgCss(st);
    box.style.color = st.textColor;
    const peer = box.querySelector(".v27-preview-bubble.peer");
    const mine = box.querySelector(".v27-preview-bubble.me");
    const activeFont = V27_FONTS.find((f) => f.id === st.fontFamily);
    box.style.fontFamily = activeFont ? activeFont.previewFamily : "";
    if (peer) {
      peer.style.background = st.bubblePeer;
      peer.style.color = st.textColor;
      peer.style.borderRadius = `${st.bubbleRadius}px`;
      peer.style.opacity = String(st.bubbleOpacity / 100);
      peer.style.border = "1px solid rgba(255,255,255,0.12)";
      peer.style.fontFamily = activeFont ? activeFont.previewFamily : "";
    }
    if (mine) {
      mine.style.background = `linear-gradient(135deg, ${st.bubbleMe1}, ${st.bubbleMe2})`;
      mine.style.color = "#ffffff";
      mine.style.borderRadius = `${st.bubbleRadius}px`;
      mine.style.opacity = String(st.bubbleOpacity / 100);
      mine.style.boxShadow = st.glowEnabled ? `0 4px 14px ${_hexToRgba(st.accentColor, 0.4)}` : "none";
      mine.style.fontFamily = activeFont ? activeFont.previewFamily : "";
    }
  }

  function renderCustomThemeBuilder() {
    const host = document.getElementById("v27-custom-theme-builder");
    if (!host) return;
    const st = getV27Style();
    host.innerHTML = "";

    const card = document.createElement("div");
    card.className = "v27-section-card";

    const hdr = document.createElement("div");
    hdr.className = "v27-section-hdr";
    hdr.style.cursor = "pointer";
    const titleWrap = document.createElement("div");
    const title = document.createElement("div");
    title.className = "v27-section-title";
    title.textContent = "🛠️ Конструктор своей темы";
    const stChip = document.createElement("span");
    stChip.className = "v27-builder-status" + (st.enabled ? " on" : "");
    stChip.textContent = st.enabled ? "Включена" : "Выключена";
    title.appendChild(stChip);
    const sub = document.createElement("div");
    sub.className = "v27-section-sub";
    sub.textContent = "Градиенты, быстрые палитры, точный HEX/RGB, свечение, превью и код темы для друзей.";
    titleWrap.append(title, sub);

    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "v27-builder-toggle-btn";
    expandBtn.textContent = _builderExpanded ? "▴ Свернуть" : "▾ Развернуть";
    const toggleExpand = (ev) => {
      if (ev) ev.stopPropagation();
      _builderExpanded = !_builderExpanded;
      renderCustomThemeBuilder();
    };
    expandBtn.onclick = toggleExpand;
    hdr.onclick = toggleExpand;
    hdr.append(titleWrap, expandBtn);
    card.appendChild(hdr);

    // По умолчанию конструктор аккуратно свёрнут
    if (!_builderExpanded) {
      host.appendChild(card);
      return;
    }

    const body = document.createElement("div");
    body.className = "v27-builder-body";

    const toggleLbl = document.createElement("label");
    toggleLbl.className = "settings-toggle-row";
    toggleLbl.style.gap = "8px";
    const toggleTxt = document.createElement("span");
    toggleTxt.textContent = "Включить свою тему вместо готовой палитры";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.checked = st.enabled;
    toggle.style.accentColor = "var(--accent)";
    toggle.onchange = () => {
      const cur = getV27Style();
      cur.enabled = toggle.checked;
      saveV27Style(cur);
      stChip.className = "v27-builder-status" + (cur.enabled ? " on" : "");
      stChip.textContent = cur.enabled ? "Включена" : "Выключена";
      if (typeof applyAppearance === "function") applyAppearance();
      else applyV27Visuals();
      _updatePreviewBox(cur, prev);
    };
    toggleLbl.append(toggleTxt, toggle);
    body.appendChild(toggleLbl);

    // Живое превью (передаём элемент напрямую, чтобы фон и пузыри отображались СРАЗУ!)
    const prev = document.createElement("div");
    prev.id = "v27-custom-preview";
    prev.className = "v27-preview-chat";
    const b1 = document.createElement("div");
    b1.className = "v27-preview-bubble peer";
    b1.textContent = "Ого, крутая тема в Catty! ✨";
    const b2 = document.createElement("div");
    b2.className = "v27-preview-bubble me";
    b2.textContent = "Сам собрал за минуту 🔥";
    prev.append(b1, b2);
    _updatePreviewBox(st, prev);
    body.appendChild(prev);

    // Быстрые готовые заготовки
    const presetRow = document.createElement("div");
    presetRow.className = "v27-preset-row";
    V27_QUICK_PRESETS.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v27-preset-chip";
      const dot = document.createElement("span");
      dot.className = "v27-preset-dot";
      dot.style.background = `linear-gradient(135deg, ${p.bubbleMe1}, ${p.bubbleMe2})`;
      const nm = document.createElement("span");
      nm.textContent = p.name;
      btn.append(dot, nm);
      btn.onclick = () => {
        const cur = getV27Style();
        const next = { ...cur, ...p, enabled: true };
        saveV27Style(next);
        applyV27Visuals();
        renderCustomThemeBuilder();
      };
      presetRow.appendChild(btn);
    });
    body.appendChild(presetRow);

    // Тип фона
    const typeRow = document.createElement("div");
    typeRow.className = "v27-pill-group";
    [
      ["solid", "Сплошной"],
      ["linear", "Линейный градиент"],
      ["radial", "Радиальный градиент"],
    ].forEach(([val, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v27-pill-btn" + (st.bgType === val ? " active" : "");
      btn.textContent = label;
      btn.onclick = () => {
        const cur = getV27Style();
        cur.bgType = val;
        cur.enabled = true;
        saveV27Style(cur);
        applyV27Visuals();
        renderCustomThemeBuilder();
      };
      typeRow.appendChild(btn);
    });
    body.appendChild(typeRow);

    // Цветовые поля с живым HEX + RGB (без путаницы со всплывающим окном)
    const grid = document.createElement("div");
    grid.className = "v27-builder-grid";
    const colorFields = [
      ["bgColor1", "Фон 1"],
      ["bgColor2", "Фон 2"],
      ["bgColor3", "Фон 3"],
      ["bubbleMe1", "Мой пузырь 1"],
      ["bubbleMe2", "Мой пузырь 2"],
      ["bubblePeer", "Чужой пузырь"],
      ["sidebarBg", "Список чатов"],
      ["headerBg", "Шапка чата"],
      ["textColor", "Текст"],
      ["accentColor", "Акцент"],
    ];
    colorFields.forEach(([key, label]) => {
      const wrap = document.createElement("div");
      wrap.className = "v27-color-field";

      const top = document.createElement("div");
      top.className = "v27-color-field-top";
      const sp = document.createElement("span");
      sp.textContent = label;

      const ctrls = document.createElement("div");
      ctrls.className = "v27-color-field-controls";

      const hexInp = document.createElement("input");
      hexInp.type = "text";
      hexInp.className = "v27-hex-input";
      hexInp.maxLength = 7;
      hexInp.value = st[key].toUpperCase();

      const inp = document.createElement("input");
      inp.type = "color";
      inp.value = st[key];

      const rgbMeta = document.createElement("div");
      rgbMeta.className = "v27-rgb-meta";
      rgbMeta.textContent = _hexToRgbLabel(st[key]);

      const commitColor = (val) => {
        const clean = val.startsWith("#") ? val : "#" + val;
        if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return;
        const cur = getV27Style();
        cur[key] = clean.toLowerCase();
        cur.enabled = true;
        saveV27Style(cur);
        inp.value = clean.toLowerCase();
        hexInp.value = clean.toUpperCase();
        rgbMeta.textContent = _hexToRgbLabel(clean);
        applyV27Visuals();
        _updatePreviewBox(cur, prev);
        if (!toggle.checked) {
          toggle.checked = true;
          stChip.className = "v27-builder-status on";
          stChip.textContent = "Включена";
        }
      };

      inp.oninput = () => commitColor(inp.value);
      hexInp.onchange = () => commitColor(hexInp.value.trim());
      hexInp.oninput = () => {
        if (/^#?[0-9a-fA-F]{6}$/.test(hexInp.value.trim())) {
          commitColor(hexInp.value.trim());
        }
      };

      ctrls.append(hexInp, inp);
      top.append(sp, ctrls);
      wrap.append(top, rgbMeta);
      grid.appendChild(wrap);
    });
    body.appendChild(grid);

    // Ползунки (угол, скругление, прозрачность)
    const mkSlider = (label, min, max, step, val, unit, onVal) => {
      const row = document.createElement("div");
      row.className = "studio-slider-row";
      const h = document.createElement("div");
      h.className = "studio-slider-hdr";
      const l = document.createElement("span");
      l.textContent = label;
      const b = document.createElement("b");
      b.textContent = `${val}${unit}`;
      h.append(l, b);
      const r = document.createElement("input");
      r.type = "range";
      r.min = String(min);
      r.max = String(max);
      r.step = String(step);
      r.value = String(val);
      r.oninput = () => {
        const n = Number(r.value);
        b.textContent = `${n}${unit}`;
        onVal(n);
      };
      row.append(h, r);
      return row;
    };

    body.appendChild(
      mkSlider("Угол градиента", 0, 360, 5, st.bgAngle, "°", (n) => {
        const cur = getV27Style();
        cur.bgAngle = n;
        cur.enabled = true;
        saveV27Style(cur);
        applyV27Visuals();
        _updatePreviewBox(cur, prev);
        toggle.checked = true;
      })
    );
    body.appendChild(
      mkSlider("Скругление пузырей", 4, 28, 1, st.bubbleRadius, " px", (n) => {
        const cur = getV27Style();
        cur.bubbleRadius = n;
        cur.enabled = true;
        saveV27Style(cur);
        applyV27Visuals();
        _updatePreviewBox(cur, prev);
        toggle.checked = true;
      })
    );
    body.appendChild(
      mkSlider("Непрозрачность пузырей", 45, 100, 1, st.bubbleOpacity, "%", (n) => {
        const cur = getV27Style();
        cur.bubbleOpacity = n;
        cur.enabled = true;
        saveV27Style(cur);
        applyV27Visuals();
        _updatePreviewBox(cur, prev);
        toggle.checked = true;
      })
    );

    const glowLbl = document.createElement("label");
    glowLbl.className = "settings-toggle-row";
    const glowTxt = document.createElement("span");
    glowTxt.textContent = "✨ Мягкое свечение моих сообщений";
    const glowChk = document.createElement("input");
    glowChk.type = "checkbox";
    glowChk.checked = st.glowEnabled;
    glowChk.onchange = () => {
      const cur = getV27Style();
      cur.glowEnabled = glowChk.checked;
      cur.enabled = true;
      saveV27Style(cur);
      applyV27Visuals();
      _updatePreviewBox(cur, prev);
      toggle.checked = true;
    };
    glowLbl.append(glowTxt, glowChk);
    body.appendChild(glowLbl);

    // Сохранение / Экспорт / Импорт / Сброс
    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.flexWrap = "wrap";
    actions.style.gap = "8px";

    const nameInp = document.createElement("input");
    nameInp.type = "text";
    nameInp.className = "studio-input";
    nameInp.placeholder = "Название темы...";
    nameInp.maxLength = 28;
    nameInp.style.flex = "1";
    nameInp.style.minWidth = "140px";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "create-group-btn";
    saveBtn.textContent = "💾 Сохранить";
    saveBtn.onclick = () => {
      const nm = (nameInp.value || "").trim() || "Моя тема";
      const cur = getV27Style();
      cur.enabled = true;
      const list = getSavedCustomThemes();
      list.unshift({ id: Date.now().toString(36), name: nm, style: cur });
      saveSavedCustomThemes(list);
      saveV27Style(cur);
      applyV27Visuals();
      renderCustomThemeBuilder();
    };

    const expBtn = document.createElement("button");
    expBtn.type = "button";
    expBtn.className = "create-group-btn";
    expBtn.textContent = "📋 Копировать код";
    expBtn.onclick = () => {
      const code = "CATTY_THEME:" + btoa(unescape(encodeURIComponent(JSON.stringify(getV27Style()))));
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(() => {
          expBtn.textContent = "✅ Скопировано!";
          setTimeout(() => { expBtn.textContent = "📋 Копировать код"; }, 1800);
        }).catch(() => {});
      }
    };

    const impBtn = document.createElement("button");
    impBtn.type = "button";
    impBtn.className = "create-group-btn";
    impBtn.textContent = "📥 Вставить код";
    impBtn.onclick = () => {
      const box = document.getElementById("v27-import-theme-row");
      if (box) box.style.display = box.style.display === "none" ? "flex" : "none";
    };

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "create-group-btn";
    resetBtn.style.color = "#f87171";
    resetBtn.textContent = "↺ Сбросить цвета";
    resetBtn.onclick = () => {
      const cur = getV27Style();
      const def = _defaultCustomState();
      def.fontFamily = cur.fontFamily;
      def.fontScope = cur.fontScope;
      def.wallpaperBlur = cur.wallpaperBlur;
      def.wallpaperScale = cur.wallpaperScale;
      def.enabled = false;
      saveV27Style(def);
      if (typeof applyAppearance === "function") applyAppearance();
      else applyV27Visuals();
      renderCustomThemeBuilder();
    };

    actions.append(nameInp, saveBtn, expBtn, impBtn, resetBtn);
    body.appendChild(actions);

    // Поле импорта кода темы (без prompt/alert)
    const impRow = document.createElement("div");
    impRow.id = "v27-import-theme-row";
    impRow.style.display = "none";
    impRow.style.gap = "8px";
    const impInp = document.createElement("input");
    impInp.type = "text";
    impInp.className = "studio-input";
    impInp.placeholder = "Вставьте код CATTY_THEME:...";
    impInp.style.flex = "1";
    const impStatus = document.createElement("div");
    impStatus.style.fontSize = "12px";
    impStatus.style.color = "var(--text-muted)";
    const impApply = document.createElement("button");
    impApply.type = "button";
    impApply.className = "create-group-btn";
    impApply.textContent = "Применить";
    impApply.onclick = () => {
      try {
        const raw = (impInp.value || "").trim().replace(/^CATTY_THEME:/, "");
        const parsed = JSON.parse(decodeURIComponent(escape(atob(raw))));
        if (!parsed || typeof parsed !== "object") throw new Error("bad");
        const cur = getV27Style();
        const merged = {
          ...cur,
          ...parsed,
          enabled: true,
        };
        saveV27Style(merged);
        const clean = getV27Style();
        saveV27Style(clean);
        applyV27Visuals();
        renderCustomThemeBuilder();
      } catch (e) {
        impStatus.textContent = "❌ Неверный код темы";
      }
    };
    impRow.append(impInp, impApply);
    body.append(impRow, impStatus);

    // Сохранённые свои темы
    const saved = getSavedCustomThemes();
    if (saved.length > 0) {
      const savedLbl = document.createElement("div");
      savedLbl.style.fontSize = "11px";
      savedLbl.style.fontWeight = "700";
      savedLbl.style.color = "var(--text-muted)";
      savedLbl.textContent = "МОИ СОХРАНЁННЫЕ ТЕМЫ";
      const row = document.createElement("div");
      row.className = "v27-saved-themes-row";
      saved.forEach((item) => {
        const chip = document.createElement("div");
        chip.className = "v27-saved-chip";
        const nm = document.createElement("span");
        nm.textContent = "🎨 " + item.name;
        nm.onclick = () => {
          const cur = getV27Style();
          saveV27Style({ ...cur, ...item.style, enabled: true });
          const clean = getV27Style();
          saveV27Style(clean);
          applyV27Visuals();
          renderCustomThemeBuilder();
        };
        const del = document.createElement("span");
        del.className = "v27-saved-chip-del";
        del.textContent = "×";
        del.title = "Удалить тему";
        del.onclick = (ev) => {
          ev.stopPropagation();
          saveSavedCustomThemes(getSavedCustomThemes().filter((x) => x.id !== item.id));
          renderCustomThemeBuilder();
        };
        chip.append(nm, del);
        row.appendChild(chip);
      });
      body.append(savedLbl, row);
    }

    card.appendChild(body);
    host.appendChild(card);
  }

  function renderStudioFonts() {
    const host = document.getElementById("studio-panel-fonts");
    if (!host) return;
    const st = getV27Style();
    host.innerHTML = "";

    const scopeCard = document.createElement("div");
    scopeCard.className = "v27-section-card";
    const sTitle = document.createElement("div");
    sTitle.className = "v27-section-title";
    sTitle.textContent = "Где применять выбранный шрифт";
    const sRow = document.createElement("div");
    sRow.className = "v27-pill-group";
    [
      ["all", "Везде (меню + сообщения)"],
      ["headers", "Только заголовки и ники"],
    ].forEach(([val, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "v27-pill-btn" + (st.fontScope === val ? " active" : "");
      b.textContent = label;
      b.onclick = () => {
        const cur = getV27Style();
        cur.fontScope = val;
        saveV27Style(cur);
        applyV27Visuals();
        renderStudioFonts();
      };
      sRow.appendChild(b);
    });
    const note = document.createElement("div");
    note.className = "v27-section-sub";
    note.textContent = "Все шрифты встроены локально в Catty с поддержкой кириллицы и работают без интернета.";
    scopeCard.append(sTitle, sRow, note);
    host.appendChild(scopeCard);

    const grid = document.createElement("div");
    grid.className = "v27-font-grid";
    V27_FONTS.forEach((f) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "v27-font-card" + (st.fontFamily === f.id ? " active" : "");
      card.onclick = () => {
        const cur = getV27Style();
        cur.fontFamily = f.id;
        saveV27Style(cur);
        applyV27Visuals();
        renderStudioFonts();
      };
      const nm = document.createElement("div");
      nm.className = "v27-font-name";
      nm.textContent = (st.fontFamily === f.id ? "✓ " : "") + f.name;
      const sample = document.createElement("div");
      sample.className = "v27-font-sample";
      sample.style.fontFamily = f.previewFamily;
      sample.textContent = f.sample;
      const desc = document.createElement("div");
      desc.className = "v27-font-desc";
      desc.textContent = f.desc;
      card.append(nm, sample, desc);
      grid.appendChild(card);
    });
    host.appendChild(grid);
  }

  // При выборе готовой палитры отключаем режим «своя тема», чтобы клик работал мгновенно
  const _origRenderStudioThemes = typeof renderStudioThemes === "function" ? renderStudioThemes : null;
  if (_origRenderStudioThemes) {
    window.renderStudioThemes = function () {
      _origRenderStudioThemes();
      const grid = document.getElementById("studio-themes-grid");
      if (grid) {
        grid.querySelectorAll(".theme-card").forEach((card) => {
          const origClick = card.onclick;
          const labelTxt = card.textContent || "";
          if (
            V27_LIVE_THEME_NAMES.some((nm) => labelTxt.includes(nm)) &&
            !card.querySelector(".catty-theme-live-badge")
          ) {
            const nmEl = card.querySelector(".theme-name") || card.lastElementChild;
            if (nmEl) {
              const badge = document.createElement("span");
              badge.className = "catty-theme-live-badge";
              badge.textContent = "LIVE";
              nmEl.appendChild(badge);
            }
          }
          card.onclick = function (ev) {
            const cur = getV27Style();
            if (cur.enabled) {
              cur.enabled = false;
              saveV27Style(cur);
            }
            if (origClick) origClick.call(this, ev);
            applyV27Visuals();
            renderCustomThemeBuilder();
          };
        });
      }
      renderCustomThemeBuilder();
    };
  }

  window.v27ApplyVisuals = applyV27Visuals;
  window.v27RenderCustomThemeBuilder = renderCustomThemeBuilder;
  window.v27RenderStudioFonts = renderStudioFonts;
  window.v27GetStyle = getV27Style;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", applyV27Visuals);
  } else {
    applyV27Visuals();
  }
})();
