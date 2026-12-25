// Catty Messenger v2.7.0 — Праздники, мягкий снег и объёмные сугробы в стиле Sota Connect,
// и живые анимированные фоны тем: Тёплый камин, New Year Frost, Золото и серебро, Подсветка (Гирлянда)

(function () {
  "use strict";

  const prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const LIVE_THEMES = new Set([
    "cozy_fireplace",
    "new_year_frost",
    "gold_silver",
    "garland_rgb",
  ]);

  function _evKey() {
    const u = typeof _appearanceUser === "function" ? _appearanceUser() : "";
    return u ? `catty_v27_events_${u}` : "catty_v27_events";
  }

  function _defaultEvents() {
    return {
      snowEnabled: false,
      snowCapsEnabled: true,
      snowDensity: 45,        // 15..100
      snowSpeed: 40,          // 20..120
      garlandPattern: "auto", // auto | rainbow | twinkle | wave | alternate
    };
  }

  const GARLAND_PATTERNS = ["rainbow", "twinkle", "wave", "alternate"];

  function getEventPrefs() {
    const def = _defaultEvents();
    try {
      const raw = localStorage.getItem(_evKey());
      if (!raw) return def;
      const s = JSON.parse(raw);
      return {
        snowEnabled: Boolean(s.snowEnabled),
        snowCapsEnabled: s.snowCapsEnabled !== false,
        snowDensity: Math.max(15, Math.min(100, Number(s.snowDensity) || def.snowDensity)),
        snowSpeed: Math.max(20, Math.min(120, Number(s.snowSpeed) || def.snowSpeed)),
        garlandPattern: ["auto", ...GARLAND_PATTERNS].includes(s.garlandPattern)
          ? s.garlandPattern
          : def.garlandPattern,
      };
    } catch (e) {
      return def;
    }
  }

  function saveEventPrefs(next) {
    try {
      localStorage.setItem(_evKey(), JSON.stringify(next));
    } catch (e) {}
  }

  function _getChatArea() {
    const hdr = document.getElementById("chat-header");
    return hdr ? hdr.parentElement : null;
  }

  // =========================================================================
  // 1. ПРЕДРАССЧИТАННЫЕ СПРАЙТЫ СНЕЖИНОК В СТИЛЕ SOTA CONNECT (без лагов)
  // =========================================================================
  let _spriteDust = null;
  let _spriteBokeh = null;
  let _spriteStar = null;

  function _buildSnowSprites() {
    if (_spriteDust && _spriteBokeh && _spriteStar) return;

    // 0. Мелкая мягкая дымка (дальний план)
    {
      const c = document.createElement("canvas");
      c.width = 14;
      c.height = 14;
      const g = c.getContext("2d");
      if (g) {
        const gr = g.createRadialGradient(7, 7, 0, 7, 7, 7);
        gr.addColorStop(0, "rgba(255,255,255,0.92)");
        gr.addColorStop(0.35, "rgba(226,238,255,0.45)");
        gr.addColorStop(1, "rgba(226,238,255,0)");
        g.fillStyle = gr;
        g.fillRect(0, 0, 14, 14);
      }
      _spriteDust = c;
    }

    // 1. Мягкая пушистая размытая снежинка (средний/ближний план)
    {
      const c = document.createElement("canvas");
      c.width = 28;
      c.height = 28;
      const g = c.getContext("2d");
      if (g) {
        const gr = g.createRadialGradient(14, 14, 0, 14, 14, 14);
        gr.addColorStop(0, "rgba(255,255,255,0.88)");
        gr.addColorStop(0.28, "rgba(241,247,255,0.52)");
        gr.addColorStop(0.62, "rgba(186,216,250,0.16)");
        gr.addColorStop(1, "rgba(186,216,250,0)");
        g.fillStyle = gr;
        g.fillRect(0, 0, 28, 28);
      }
      _spriteBokeh = c;
    }

    // 2. Изящная 6-лучевая кристаллическая снежинка (как в Sota Connect!)
    {
      const sz = 36;
      const c = document.createElement("canvas");
      c.width = sz;
      c.height = sz;
      const g = c.getContext("2d");
      if (g) {
        const cx = sz / 2;
        const cy = sz / 2;
        // Мягкое свечение вокруг снежинки
        const halo = g.createRadialGradient(cx, cy, 0, cx, cy, 16);
        halo.addColorStop(0, "rgba(255,255,255,0.45)");
        halo.addColorStop(0.55, "rgba(219,234,254,0.16)");
        halo.addColorStop(1, "rgba(219,234,254,0)");
        g.fillStyle = halo;
        g.fillRect(0, 0, sz, sz);

        g.save();
        g.translate(cx, cy);
        g.strokeStyle = "rgba(248,252,255,0.92)";
        g.lineWidth = 1.65;
        g.lineCap = "round";
        for (let i = 0; i < 6; i++) {
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(0, -11.5);
          // Небольшие аккуратные веточки
          g.moveTo(0, -6.5);
          g.lineTo(-3.2, -9.2);
          g.moveTo(0, -6.5);
          g.lineTo(3.2, -9.2);
          g.stroke();
          g.rotate(Math.PI / 3);
        }
        g.fillStyle = "#ffffff";
        g.beginPath();
        g.arc(0, 0, 1.8, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      _spriteStar = c;
    }
  }

  // =========================================================================
  // 2. ОБЪЁМНЫЕ СУГРОБЫ В СТИЛЕ SOTA CONNECT (реальная ширина w, без растяжения!)
  // =========================================================================
  function _hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  let _svgGradSeq = 0;
  function _buildPlushSnowSvg(kind, widthPx, heightPx, seed) {
    const w = Math.max(40, Math.round(widthPx));
    const h = Math.max(11, Math.round(heightPx));
    const NS = "http://www.w3.org/2000/svg";

    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("aria-hidden", "true");

    // 3D объёмный градиент снега (белый гребень → пушистое тело → холодная тень снизу)
    const gid = `catty-sota-g-${++_svgGradSeq}`;
    const defs = document.createElementNS(NS, "defs");
    const lg = document.createElementNS(NS, "linearGradient");
    lg.setAttribute("id", gid);
    lg.setAttribute("x1", "0");
    lg.setAttribute("y1", "0");
    lg.setAttribute("x2", "0");
    lg.setAttribute("y2", "1");

    const stops =
      kind === "bar"
        ? [
            ["0%", "#eaf2fb", "0.86"],
            ["48%", "#f8fbff", "0.94"],
            ["100%", "#bfd1e6", "0.78"],
          ]
        : [
            ["0%", "#ffffff", "0.98"],
            ["52%", "#eef5fc", "0.96"],
            ["84%", "#cfddec", "0.92"],
            ["100%", "#abc0d8", "0.88"],
          ];
    stops.forEach(([off, col, op]) => {
      const s = document.createElementNS(NS, "stop");
      s.setAttribute("offset", off);
      s.setAttribute("stop-color", col);
      s.setAttribute("stop-opacity", op);
      lg.appendChild(s);
    });
    defs.appendChild(lg);
    svg.appendChild(defs);

    let d = "";
    let highlightD = "";
    let shadowD = "";

    if (kind === "bar") {
      // Мягкая верхняя кайма снега на шапке чата (плавные подушечки, без зубцов)
      const bumps = Math.max(3, Math.round(w / 105));
      const seg = w / bumps;
      d = `M0,0 L${w},0 L${w},${(h * 0.48).toFixed(1)}`;
      for (let i = bumps - 1; i >= 0; i--) {
        const x1 = (i + 0.5) * seg;
        const x0 = i * seg;
        const dip = h * (0.58 + _hash(seed + i * 3.1) * 0.36);
        const mid = h * (0.38 + _hash(seed + i * 5.7) * 0.24);
        d += ` Q${x1.toFixed(1)},${dip.toFixed(1)} ${x0.toFixed(1)},${mid.toFixed(1)}`;
      }
      d += " Z";
      shadowD = d.replace("L" + w + ",0", "L" + w + ",0");
    } else if (kind === "composer" || kind === "bottom") {
      // Пышный цельный снежный валик во всю ширину панели (как карточка Словакия / низ окна в Sota Connect!)
      const bumps = Math.max(3, Math.round(w / 95));
      const seg = w / bumps;
      const base = h - 1;
      const pts = [];
      for (let i = 0; i <= bumps; i++) {
        const x = i * seg;
        const isEdge = i === 0 || i === bumps;
        const y = isEdge
          ? base - h * 0.22
          : h * (0.20 + _hash(seed + i * 2.3) * 0.28);
        pts.push({ x, y });
      }
      d = `M0,${base}`;
      d += ` Q2,${(pts[0].y + 1).toFixed(1)} ${Math.min(10, seg * 0.22).toFixed(1)},${pts[0].y.toFixed(1)}`;
      for (let i = 0; i < bumps; i++) {
        const xMid = (i + 0.5) * seg;
        const xEnd = (i + 1) * seg;
        const crest = h * (0.04 + _hash(seed + i * 4.7) * 0.28);
        const endY = i === bumps - 1 ? pts[i + 1].y : pts[i + 1].y;
        d += ` Q${xMid.toFixed(1)},${crest.toFixed(1)} ${xEnd.toFixed(1)},${endY.toFixed(1)}`;
        // Мягкие блики на самых пушистых гребнях
        if (i % 2 === 0 && seg > 45) {
          const hx1 = xMid - seg * 0.2;
          const hx2 = xMid + seg * 0.2;
          const hy = crest + h * 0.24;
          highlightD += `M${hx1.toFixed(1)},${(hy + 1.2).toFixed(1)} Q${xMid.toFixed(1)},${hy.toFixed(1)} ${hx2.toFixed(1)},${(hy + 1.2).toFixed(1)} `;
        }
      }
      // Мягкое закруглённое дно, которое не режет иконки
      d += ` L${w},${base} Q${(w * 0.5).toFixed(1)},${(base + 1.4).toFixed(1)} 0,${base} Z`;
      shadowD = `M4,${(base - 0.5).toFixed(1)} Q${(w * 0.5).toFixed(1)},${(base + 1.2).toFixed(1)} ${(w - 4).toFixed(1)},${(base - 0.5).toFixed(1)}`;
    } else {
      // Пушистая шапочка на пузырь сообщения — идеально пропорциональна его реальной ширине и скруглениям!
      const pad = Math.min(8, w * 0.08);
      const r = Math.min(18, h * 0.9);
      const crestH = Math.min(h * 0.72, 6 + w * 0.035);
      const base = h - 2;
      const bumps = w < 75 ? 1 : w < 150 ? 2 : 3;
      const innerW = w - pad * 2;
      const seg = innerW / bumps;

      // Слева мягкий наплыв на уголок пузыря
      d = `M${(pad - 2).toFixed(1)},${(base + 1.2).toFixed(1)} `;
      d += `C${(pad - 1).toFixed(1)},${(base - crestH * 0.85).toFixed(1)} ${(pad + r * 0.45).toFixed(1)},${(base - crestH * 1.1).toFixed(1)} ${(pad + seg * 0.16).toFixed(1)},${(base - crestH * 0.92).toFixed(1)} `;

      for (let i = 0; i < bumps; i++) {
        const xMid = pad + (i + 0.5) * seg;
        const xEnd = pad + (i + 1) * seg;
        const peak = base - crestH * (0.98 + _hash(seed + i * 3.7) * 0.28);
        const valley =
          i === bumps - 1
            ? base - crestH * 0.72
            : base - crestH * (0.58 + _hash(seed + i * 6.1) * 0.26);
        d += `Q${xMid.toFixed(1)},${peak.toFixed(1)} ${xEnd.toFixed(1)},${valley.toFixed(1)} `;
        if (seg > 26) {
          const hx1 = xMid - seg * 0.22;
          const hx2 = xMid + seg * 0.2;
          const hy = peak + crestH * 0.34;
          highlightD += `M${hx1.toFixed(1)},${(hy + 1.1).toFixed(1)} Q${xMid.toFixed(1)},${hy.toFixed(1)} ${hx2.toFixed(1)},${(hy + 1.1).toFixed(1)} `;
        }
      }
      // Правый закруглённый наплыв + плавная чуть волнистая нижняя кромка
      d += `C${(w - pad + 1).toFixed(1)},${(base - crestH * 0.55).toFixed(1)} ${(w - pad + 2.5).toFixed(1)},${(base + 0.5).toFixed(1)} ${(w - pad + 1).toFixed(1)},${(base + 1.4).toFixed(1)} `;
      const droop1 = base + 2.2 + _hash(seed + 11) * 1.2;
      const droop2 = base + 1.0 + _hash(seed + 17) * 1.0;
      d += `Q${(w * 0.68).toFixed(1)},${droop1.toFixed(1)} ${(w * 0.5).toFixed(1)},${droop2.toFixed(1)} `;
      d += `Q${(w * 0.28).toFixed(1)},${(base + 2.4).toFixed(1)} ${(pad - 2).toFixed(1)},${(base + 1.2).toFixed(1)} Z`;

      shadowD = `M${(pad + 1).toFixed(1)},${(base + 1.1).toFixed(1)} Q${(w * 0.3).toFixed(1)},${(base + 2.5).toFixed(1)} ${(w * 0.52).toFixed(1)},${(droop2 + 0.2).toFixed(1)} Q${(w * 0.72).toFixed(1)},${(droop1 + 0.1).toFixed(1)} ${(w - pad - 1).toFixed(1)},${(base + 1.1).toFixed(1)}`;
    }

    const body = document.createElementNS(NS, "path");
    body.setAttribute("d", d);
    body.setAttribute("fill", `url(#${gid})`);
    svg.appendChild(body);

    if (shadowD && kind !== "bar") {
      const sh = document.createElementNS(NS, "path");
      sh.setAttribute("d", shadowD);
      sh.setAttribute("fill", "none");
      sh.setAttribute("stroke", "rgba(130, 158, 192, 0.42)");
      sh.setAttribute("stroke-width", "1.1");
      sh.setAttribute("stroke-linecap", "round");
      svg.appendChild(sh);
    }

    if (highlightD) {
      const hi = document.createElementNS(NS, "path");
      hi.setAttribute("d", highlightD.trim());
      hi.setAttribute("fill", "none");
      hi.setAttribute("stroke", "rgba(255, 255, 255, 0.88)");
      hi.setAttribute("stroke-width", "1.5");
      hi.setAttribute("stroke-linecap", "round");
      svg.appendChild(hi);
    }

    return svg;
  }

  // =========================================================================
  // 3. ПАДАЮЩИЙ СНЕГ (мягкий + нежные 6-лучевые снежинки)
  // =========================================================================
  let _snowCanvas = null;
  let _snowCtx = null;
  let _snowRaf = 0;
  let _snowW = 1;
  let _snowH = 1;
  let _snowDpr = 1;
  let _snowRo = null;
  let _flakes = [];
  let _burstParticles = [];
  let _lastSnowUser = null;
  let _capTimer = 0;
  let _capObserver = null;
  let _capRefreshDebounce = 0;
  let _capResizeDebounce = 0;
  const _capLevels = new WeakMap();
  const _capMeta = new WeakMap();
  const _activeCaps = new Set();
  const MAX_BURST_PARTICLES = 160;

  function _ensureSnowCanvas() {
    const area = _getChatArea();
    if (!area) return null;
    if (_snowCanvas && _snowCanvas.parentElement === area) return _snowCanvas;
    const c = document.createElement("canvas");
    c.id = "catty-snow-canvas";
    c.setAttribute("aria-hidden", "true");
    area.appendChild(c);
    _snowCanvas = c;
    _snowCtx = c.getContext("2d");
    _resizeSnowCanvas();
    if (typeof ResizeObserver !== "undefined") {
      if (_snowRo) _snowRo.disconnect();
      _snowRo = new ResizeObserver(() => {
        _resizeSnowCanvas();
        _scheduleCapRebuildOnResize();
      });
      _snowRo.observe(area);
    }
    return c;
  }

  function _resizeSnowCanvas() {
    if (!_snowCanvas) return;
    const area = _snowCanvas.parentElement;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (_snowW === w && _snowH === h && _snowDpr === dpr) return;
    _snowW = w;
    _snowH = h;
    _snowDpr = dpr;
    _snowCanvas.width = Math.round(w * dpr);
    _snowCanvas.height = Math.round(h * dpr);
    if (_snowCtx) _snowCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function _spawnFlake(w, h, startRandomY) {
    // 0: мелкие далёкие огоньки (~42%), 1: мягкий боке-снег (~34%), 2: кристаллы-снежинки (~24%)
    const roll = Math.random();
    const kind = roll < 0.42 ? 0 : roll < 0.76 ? 1 : 2;
    const size =
      kind === 0
        ? 4.5 + Math.random() * 4.5
        : kind === 1
        ? 9 + Math.random() * 7
        : 11 + Math.random() * 9;
    const vy =
      kind === 0
        ? 0.25 + Math.random() * 0.25
        : kind === 1
        ? 0.40 + Math.random() * 0.38
        : 0.48 + Math.random() * 0.42;
    const alpha =
      kind === 0
        ? 0.34 + Math.random() * 0.30
        : kind === 1
        ? 0.32 + Math.random() * 0.26
        : 0.42 + Math.random() * 0.36;
    return {
      kind,
      x: Math.random() * w,
      y: startRandomY ? Math.random() * h : -size - Math.random() * 20,
      size,
      vy,
      vx: (Math.random() - 0.5) * 0.28,
      swayAmp: kind === 0 ? 0.14 : kind === 1 ? 0.28 : 0.38,
      wobble: Math.random() * Math.PI * 2,
      wobbleStep: 0.009 + Math.random() * 0.011,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.016,
      alpha,
    };
  }

  function _syncFlakeCount(prefs) {
    const target = Math.round(14 + (prefs.snowDensity / 100) * 48);
    while (_flakes.length < target) {
      _flakes.push(_spawnFlake(_snowW, _snowH, true));
    }
    if (_flakes.length > target) _flakes.length = target;
  }

  function _burstFromElement(el, isFullReset) {
    if (!_snowCanvas || !el || _burstParticles.length >= MAX_BURST_PARTICLES) return;
    const areaRect = _snowCanvas.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    if (rect.width < 12) return;
    const room = MAX_BURST_PARTICLES - _burstParticles.length;
    const clumpCount = Math.min(
      room,
      isFullReset
        ? Math.min(12, Math.max(4, Math.round(rect.width / 36)))
        : Math.min(6, Math.max(3, Math.round(rect.width / 56)))
    );
    const baseX = rect.left - areaRect.left;
    const baseY = rect.top - areaRect.top;
    const spanW = Math.max(12, rect.width - 14);

    // 1-я стадия: мягкие снежные «слои»/хлопья срываются и через 30–88px рассыпаются на снежинки!
    for (let i = 0; i < clumpCount; i++) {
      const segX = baseX + 7 + (spanW * (i + 0.2 + Math.random() * 0.6)) / clumpCount;
      _burstParticles.push({
        stage: "clump",
        kind: 1,
        x: segX,
        y: baseY + 2 + Math.random() * 4,
        vx: (Math.random() - 0.5) * 0.65,
        vy: 0.95 + Math.random() * 0.65,
        w: 18 + Math.random() * 20,
        h: 6.5 + Math.random() * 4,
        fallDist: 0,
        breakDist: 30 + Math.random() * 58,
        wobble: Math.random() * Math.PI * 2,
        wobbleStep: 0.03 + Math.random() * 0.02,
        rot: (Math.random() - 0.5) * 0.28,
        rotSpeed: (Math.random() - 0.5) * 0.025,
        alpha: 0.92,
      });
    }

    // Небольшая порция мелкой пудры сразу в момент отрыва
    const powderCount = Math.min(MAX_BURST_PARTICLES - _burstParticles.length, isFullReset ? 10 : 5);
    for (let i = 0; i < powderCount; i++) {
      _burstParticles.push({
        stage: "flake",
        kind: Math.random() < 0.42 ? 2 : 1,
        x: baseX + 6 + Math.random() * spanW,
        y: baseY + 2 + Math.random() * 5,
        vx: (Math.random() - 0.5) * 0.95,
        vy: 0.75 + Math.random() * 0.85,
        size: 6 + Math.random() * 8,
        wobble: Math.random() * Math.PI * 2,
        wobbleStep: 0.018 + Math.random() * 0.018,
        rot: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.03,
        alpha: 0.86 + Math.random() * 0.12,
      });
    }
  }

  function _applyCapVisual(cap, lvl) {
    const sy = Math.min(1, 0.32 + lvl * 0.70);
    const op = Math.min(0.98, lvl * 1.2);
    cap.style.setProperty("--snow-sy", sy.toFixed(3));
    cap.style.setProperty("--snow-op", op.toFixed(2));
  }

  function _shedCap(cap, fullReset) {
    if (!cap || !cap.isConnected) return false;
    const lvl = _capLevels.get(cap) || 0;
    if (lvl < 0.14) return false;
    _burstFromElement(cap, Boolean(fullReset));
    if (fullReset) {
      cap.classList.add("shedding");
      _capLevels.set(cap, 0);
      cap.style.setProperty("--snow-sy", "0");
      cap.style.setProperty("--snow-op", "0");
      setTimeout(() => {
        if (cap.isConnected) cap.classList.remove("shedding");
      }, 380);
    } else {
      const next = Math.max(0.42, lvl - 0.34);
      _capLevels.set(cap, next);
      _applyCapVisual(cap, next);
    }
    return true;
  }

  function _isInteractiveTarget(target, host) {
    if (!target || target === host) return false;
    if (
      target.closest &&
      target.closest(
        "button, a, input, textarea, select, audio, video, label, [contenteditable], #msg-input, .chat-header-info, .chat-actions, .input-actions, .msg-spoiler, .msg-link, .msg-reaction, .msg-reactions, .icon-btn"
      )
    ) {
      return true;
    }
    return false;
  }

  function _renderCapSvg(cap, host, kind, seed) {
    const rect = host.getBoundingClientRect();
    const w = Math.max(40, Math.round(rect.width + (kind === "bubble" ? 4 : 0)));
    const h = kind === "bar" ? 12 : kind === "composer" ? 13 : kind === "bottom" ? 12 : 15;
    const meta = _capMeta.get(cap);
    if (meta && Math.abs(meta.w - w) < 10) return;
    _capMeta.set(cap, { host, kind, seed, w, h });
    cap.innerHTML = "";
    cap.appendChild(_buildPlushSnowSvg(kind, w, h, seed));
  }

  function _attachSnowCap(el, kind) {
    if (!el || el.dataset.cattySnowBound === "1") return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 28) return;
    el.dataset.cattySnowBound = "1";
    el.classList.add("catty-snow-host", "has-snow");

    const cap = document.createElement("div");
    cap.className =
      "catty-snow-cap" +
      (kind === "bar"
        ? " cap-bar"
        : kind === "composer"
        ? " cap-composer"
        : kind === "bottom"
        ? " cap-bottom"
        : "");
    const seed = Math.random() * 1000;
    _renderCapSvg(cap, el, kind, seed);

    // На шапке и панели ввода снег стряхивается ТОЛЬКО при клике на сам сугроб,
    // а не когда пользователь кликает в поле ввода сообщения или на кнопки!
    if (kind === "bar" || kind === "composer") {
      cap.title = "Нажми на снег, чтобы стряхнуть";
      cap.addEventListener("click", (ev) => {
        ev.stopPropagation();
        _shedCap(cap, true);
      });
    } else if (kind === "bubble") {
      const onHostClick = (ev) => {
        if (_isInteractiveTarget(ev.target, el)) return;
        if (typeof window.getSelection === "function") {
          const sel = window.getSelection();
          if (sel && String(sel).trim().length > 0) return;
        }
        _shedCap(cap, true);
      };
      el.addEventListener("click", onHostClick);
      el._cattySnowClick = onHostClick;
    }

    const startLvl =
      kind === "bar" || kind === "bottom"
        ? 0.62 + Math.random() * 0.2
        : 0.48 + Math.random() * 0.28;
    _capLevels.set(cap, startLvl);
    _applyCapVisual(cap, startLvl);
    _activeCaps.add(cap);
    el.appendChild(cap);
  }

  function _refreshSnowCapTargets() {
    const prefs = getEventPrefs();
    if (!prefs.snowEnabled || !prefs.snowCapsEnabled) {
      _removeAllSnowCaps();
      return;
    }
    const hdr = document.getElementById("chat-header");
    if (hdr) _attachSnowCap(hdr, "bar");
    const inputBar = document.getElementById("input-container");
    if (inputBar) _attachSnowCap(inputBar, "composer");
    // Плюшевый нижний сугроб вдоль самого низа области чата (ровно во всю ширину, не прячется под input-container)
    const chatArea = _getChatArea();
    if (chatArea && !chatArea.querySelector(".catty-snow-cap.cap-bottom")) {
      const bot = document.createElement("div");
      bot.className = "catty-snow-cap cap-bottom";
      const seed = 777;
      _renderCapSvg(bot, chatArea, "bottom", seed);
      _capLevels.set(bot, 0.92);
      _applyCapVisual(bot, 0.92);
      _activeCaps.add(bot);
      chatArea.appendChild(bot);
    }

    // Ненавязчиво только на последних видимых сообщениях (чтобы длинный чат не тормозил)
    const allMsgs = document.querySelectorAll("#msgs .msg-wrapper .msg");
    const startIdx = Math.max(0, allMsgs.length - 24);
    for (let idx = startIdx; idx < allMsgs.length; idx++) {
      const msg = allMsgs[idx];
      if (msg.classList.contains("sticker-bubble") || msg.classList.contains("msg-jumbo-only")) continue;
      if (idx % 3 === 0 || idx === allMsgs.length - 1) {
        _attachSnowCap(msg, "bubble");
      }
    }
  }

  function _scheduleCapRefresh() {
    if (_capRefreshDebounce) return;
    _capRefreshDebounce = setTimeout(() => {
      _capRefreshDebounce = 0;
      _refreshSnowCapTargets();
    }, 180);
  }

  function _scheduleCapRebuildOnResize() {
    if (_capResizeDebounce) clearTimeout(_capResizeDebounce);
    _capResizeDebounce = setTimeout(() => {
      _capResizeDebounce = 0;
      for (const cap of Array.from(_activeCaps)) {
        if (!cap.isConnected) {
          _activeCaps.delete(cap);
          continue;
        }
        const meta = _capMeta.get(cap);
        if (meta && meta.host && meta.host.isConnected) {
          _renderCapSvg(cap, meta.host, meta.kind, meta.seed);
        }
      }
    }, 140);
  }

  function _removeAllSnowCaps() {
    _activeCaps.clear();
    document.querySelectorAll(".catty-snow-cap").forEach((c) => c.remove());
    document.querySelectorAll("[data-catty-snow-bound='1']").forEach((el) => {
      if (el._cattySnowClick) {
        el.removeEventListener("click", el._cattySnowClick);
        delete el._cattySnowClick;
      }
      delete el.dataset.cattySnowBound;
      el.classList.remove("catty-snow-host", "has-snow");
    });
  }

  function _tickCaps() {
    const prefs = getEventPrefs();
    if (!prefs.snowEnabled || !prefs.snowCapsEnabled || document.hidden) return;
    for (const cap of Array.from(_activeCaps)) {
      if (!cap.isConnected) {
        _activeCaps.delete(cap);
        continue;
      }
      const meta = _capMeta.get(cap);
      if (meta && (meta.kind === "bottom" || meta.kind === "bar")) continue;
      let lvl = _capLevels.get(cap) || 0;
      lvl = Math.min(1, lvl + 0.025 + (prefs.snowDensity / 100) * 0.025);
      // Естественное осыпание слоями, когда шапка переполнилась (рассыпается и летит до низа!)
      if (lvl >= 0.88 && Math.random() < 0.14) {
        _shedCap(cap, false);
        continue;
      }
      _capLevels.set(cap, lvl);
      _applyCapVisual(cap, lvl);
    }
  }

  function _snowFrame() {
    const prefs = getEventPrefs();
    if (!prefs.snowEnabled || prefersReducedMotion) {
      _stopSnow();
      return;
    }
    if (document.hidden) {
      _snowRaf = requestAnimationFrame(_snowFrame);
      return;
    }
    _ensureSnowCanvas();
    if (!_snowCanvas || !_snowCtx) {
      _snowRaf = requestAnimationFrame(_snowFrame);
      return;
    }
    if (_snowW <= 1 || _snowH <= 1) {
      _resizeSnowCanvas();
    }
    _buildSnowSprites();
    _syncFlakeCount(prefs);

    const w = _snowW;
    const h = _snowH;
    const ctx = _snowCtx;
    ctx.clearRect(0, 0, w, h);

    const speedMul = prefs.snowSpeed / 50;

    for (let i = 0; i < _flakes.length; i++) {
      const f = _flakes[i];
      f.wobble += f.wobbleStep * speedMul;
      f.x += f.vx * speedMul + Math.sin(f.wobble) * f.swayAmp;
      f.y += f.vy * speedMul;
      if (f.y > h + f.size) {
        _flakes[i] = _spawnFlake(w, h, false);
        continue;
      }
      if (f.x < -f.size) f.x = w + f.size * 0.5;
      if (f.x > w + f.size) f.x = -f.size * 0.5;

      ctx.globalAlpha = f.alpha;
      if (f.kind === 0 && _spriteDust) {
        ctx.drawImage(_spriteDust, f.x - f.size * 0.5, f.y - f.size * 0.5, f.size, f.size);
      } else if (f.kind === 1 && _spriteBokeh) {
        ctx.drawImage(_spriteBokeh, f.x - f.size * 0.5, f.y - f.size * 0.5, f.size, f.size);
      } else if (_spriteStar) {
        f.rot += f.rotSpeed * speedMul;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.drawImage(_spriteStar, -f.size * 0.5, -f.size * 0.5, f.size, f.size);
        ctx.restore();
      }
    }

    for (let i = _burstParticles.length - 1; i >= 0; i--) {
      const p = _burstParticles[i];
      if (p.stage === "clump") {
        p.wobble += p.wobbleStep;
        p.x += p.vx + Math.sin(p.wobble) * 0.25;
        p.y += p.vy;
        p.vy = Math.min(2.6, p.vy + 0.032);
        p.rot += p.rotSpeed;
        p.fallDist += p.vy;

        // Когда слой пролетел немного — он рассыпается на 2–3 снежинки, которые долетают до самого низа!
        if (p.fallDist >= p.breakDist || p.y >= h - 38) {
          _burstParticles.splice(i, 1);
          const shards = Math.min(MAX_BURST_PARTICLES - _burstParticles.length, 2 + (Math.random() < 0.6 ? 1 : 0));
          for (let j = 0; j < shards; j++) {
            _burstParticles.push({
              stage: "flake",
              kind: Math.random() < 0.45 ? 2 : 1,
              x: p.x + (Math.random() - 0.5) * p.w * 0.85,
              y: p.y + (Math.random() - 0.5) * 4,
              vx: (Math.random() - 0.5) * 0.9,
              vy: 0.72 + Math.random() * 0.85,
              size: 6.5 + Math.random() * 9.5,
              wobble: Math.random() * Math.PI * 2,
              wobbleStep: 0.015 + Math.random() * 0.018,
              rot: Math.random() * Math.PI * 2,
              rotSpeed: (Math.random() - 0.5) * 0.03,
              alpha: 0.88 + Math.random() * 0.1,
            });
          }
          continue;
        }

        ctx.globalAlpha = p.alpha;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (_spriteBokeh) {
          ctx.drawImage(_spriteBokeh, -p.w * 0.58, -p.h * 0.85, p.w * 1.16, p.h * 1.7);
        } else {
          ctx.fillStyle = "rgba(245, 250, 255, 0.9)";
          ctx.beginPath();
          ctx.ellipse(0, 0, p.w * 0.5, p.h * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else {
        // Снежинка падает до самого низа чата, не исчезая в воздухе!
        p.wobble += p.wobbleStep;
        p.x += p.vx + Math.sin(p.wobble) * 0.34;
        p.vx *= 0.992;
        p.y += p.vy;
        p.vy = Math.min(2.15, p.vy + 0.012);
        if (p.y >= h - 4) {
          _burstParticles.splice(i, 1);
          continue;
        }
        // Мягкое растворение только в самых последних 22px у нижнего сугроба
        const bottomFade = p.y > h - 26 ? Math.max(0, (h - 4 - p.y) / 22) : 1;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha * bottomFade));
        if (p.kind === 2 && _spriteStar) {
          p.rot += p.rotSpeed;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.drawImage(_spriteStar, -p.size * 0.5, -p.size * 0.5, p.size, p.size);
          ctx.restore();
        } else if (_spriteBokeh) {
          ctx.drawImage(_spriteBokeh, p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
        }
      }
    }
    ctx.globalAlpha = 1;

    _snowRaf = requestAnimationFrame(_snowFrame);
  }

  function _startSnow() {
    const curUser = typeof _appearanceUser === "function" ? _appearanceUser() : "";
    if (_lastSnowUser !== null && _lastSnowUser !== curUser) {
      _removeAllSnowCaps();
    }
    _lastSnowUser = curUser;

    const prefs = getEventPrefs();
    if (!prefs.snowEnabled) {
      _stopSnow();
      return;
    }
    _ensureSnowCanvas();
    _resizeSnowCanvas();
    _buildSnowSprites();
    if (prefs.snowCapsEnabled) {
      _refreshSnowCapTargets();
      if (!_capTimer) _capTimer = setInterval(_tickCaps, 2200);
      const msgs = document.getElementById("msgs");
      if (msgs && !_capObserver && typeof MutationObserver !== "undefined") {
        _capObserver = new MutationObserver(_scheduleCapRefresh);
        _capObserver.observe(msgs, { childList: true });
      }
    } else {
      _removeAllSnowCaps();
      if (_capTimer) {
        clearInterval(_capTimer);
        _capTimer = 0;
      }
      if (_capObserver) {
        _capObserver.disconnect();
        _capObserver = null;
      }
    }
    if (!prefersReducedMotion && !_snowRaf) {
      _snowRaf = requestAnimationFrame(_snowFrame);
    }
  }

  function _stopSnow() {
    if (_snowRaf) {
      cancelAnimationFrame(_snowRaf);
      _snowRaf = 0;
    }
    if (_capTimer) {
      clearInterval(_capTimer);
      _capTimer = 0;
    }
    if (_capRefreshDebounce) {
      clearTimeout(_capRefreshDebounce);
      _capRefreshDebounce = 0;
    }
    if (_capResizeDebounce) {
      clearTimeout(_capResizeDebounce);
      _capResizeDebounce = 0;
    }
    if (_capObserver) {
      _capObserver.disconnect();
      _capObserver = null;
    }
    if (_snowRo) {
      _snowRo.disconnect();
      _snowRo = null;
    }
    _flakes = [];
    _burstParticles = [];
    _removeAllSnowCaps();
    if (_snowCanvas) {
      _snowCanvas.remove();
      _snowCanvas = null;
      _snowCtx = null;
    }
  }

  // =========================================================================
  // 4. ЖИВЫЕ АНИМИРОВАННЫЕ ФОНЫ ТЕМ (один лёгкий движок на 4 темы!)
  //    - cozy_fireplace: тёплый огонь + искорки
  //    - new_year_frost: северное сияние / ледяная аврора
  //    - gold_silver: мягкие золотые и серебряные боке-блики + мерцание
  //    - garland_rgb: плавная RGB-подсветка + размытая гирлянда сверху
  // =========================================================================
  let _ambCanvas = null;
  let _ambCtx = null;
  let _garlandCanvas = null;
  let _garlandCtx = null;
  let _ambRaf = 0;
  let _sparks = [];
  let _bokehOrbs = [];
  let _ambT = 0;

  function _ensureAmbientCanvases() {
    const area = _getChatArea();
    if (!area) return false;
    if (!_ambCanvas || _ambCanvas.parentElement !== area) {
      const c = document.createElement("canvas");
      c.id = "catty-fireplace-canvas";
      c.setAttribute("aria-hidden", "true");
      area.insertBefore(c, area.firstChild);
      _ambCanvas = c;
      _ambCtx = c.getContext("2d");
    }
    if (!_garlandCanvas || _garlandCanvas.parentElement !== area) {
      const gc = document.createElement("canvas");
      gc.id = "catty-garland-canvas";
      gc.setAttribute("aria-hidden", "true");
      area.appendChild(gc);
      _garlandCanvas = gc;
      _garlandCtx = gc.getContext("2d");
    }
    return true;
  }

  function _ensureBokehOrbs() {
    if (_bokehOrbs.length > 0) return;
    for (let i = 0; i < 11; i++) {
      _bokehOrbs.push({
        x: Math.random() * 320,
        y: Math.random() * 240,
        vx: (Math.random() - 0.5) * 0.22,
        vy: -0.06 - Math.random() * 0.14,
        r: 22 + Math.random() * 42,
        isGold: i % 2 === 0,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function _drawRadial(ctx, w, h, cx, cy, r, innerCol, outerCol) {
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    g.addColorStop(0, innerCol);
    g.addColorStop(1, outerCol);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function _drawGarlandLights(t) {
    if (!_garlandCanvas || !_garlandCtx) return;
    const area = _garlandCanvas.parentElement;
    if (!area) return;
    const rect = area.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = 112;
    if (_garlandCanvas.width !== w || _garlandCanvas.height !== h) {
      _garlandCanvas.width = w;
      _garlandCanvas.height = h;
    }
    const ctx = _garlandCtx;
    ctx.clearRect(0, 0, w, h);

    // Плавный сдвиг палитры всей гирлянды (спокойная комнатная LED-подсветка)
    const count = Math.max(8, Math.min(18, Math.round(w / 62)));
    const sagBase = 62;
    const step = w / count;

    // Лёгкий провод гирлянды под шапкой
    ctx.strokeStyle = "rgba(148, 163, 184, 0.20)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 8) {
      const segPos = ((x % step) / step) * 2 - 1;
      const y = sagBase + (1 - segPos * segPos) * 16;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Определяем активный режим моргания гирлянды (auto меняет каждые ~10 сек)
    const prefs = getEventPrefs();
    let pat = prefs.garlandPattern || "auto";
    if (pat === "auto") {
      pat = GARLAND_PATTERNS[Math.floor(t / 11) % GARLAND_PATTERNS.length];
    }

    // Мягкие размытые лампочки с разными праздничными режимами свечения
    const festivePalette = [0, 38, 145, 198, 280, 330]; // красный, тёплый золотой, изумрудный, циан, фиолетовый, розовый
    for (let i = 0; i <= count; i++) {
      const x = i * step + step * 0.5;
      if (x > w - 12) continue;
      const y = sagBase + 16;

      let hue = (t * 42 + i * 38) % 360;
      let pulse = 0.72 + 0.28 * Math.sin(t * 2.2 + i * 0.85);

      if (pat === "twinkle") {
        // Искристое мерцание звёзд
        hue = festivePalette[i % festivePalette.length] + Math.sin(t * 0.8 + i) * 14;
        const raw = Math.sin(t * 4.2 + i * 2.37) * Math.sin(t * 2.7 + i * 1.13);
        pulse = 0.28 + Math.max(0, raw) * 0.72;
      } else if (pat === "wave") {
        // Бегущая волна света вдоль всей гирлянды
        hue = (t * 58 + i * 28) % 360;
        const wv = Math.sin(t * 4.6 - i * 0.9);
        pulse = 0.22 + (wv * 0.5 + 0.5) * 0.78;
      } else if (pat === "alternate") {
        // Праздничное переключение через одну лампочку (классическая ёлка)
        const group = i % 2;
        const phase = Math.floor(t * 1.45) % 2;
        hue = festivePalette[(i + Math.floor(t * 0.35)) % festivePalette.length];
        pulse = group === phase ? 0.96 : 0.22;
      }

      const rad = 24 + pulse * 8;
      const halo = ctx.createRadialGradient(x, y, 1, x, y, rad);
      halo.addColorStop(0, `hsla(${hue}, 96%, 74%, ${0.68 * pulse})`);
      halo.addColorStop(0.35, `hsla(${hue}, 92%, 62%, ${0.30 * pulse})`);
      halo.addColorStop(1, `hsla(${hue}, 90%, 55%, 0)`);
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `hsla(${hue}, 100%, 90%, ${0.94 * pulse})`;
      ctx.beginPath();
      ctx.arc(x, y, 3.0 + pulse * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function _ambientFrame() {
    const theme = document.documentElement.dataset.theme || "";
    if (!LIVE_THEMES.has(theme) || prefersReducedMotion) {
      if (_ambRaf) cancelAnimationFrame(_ambRaf);
      _ambRaf = 0;
      return;
    }
    if (document.hidden) {
      _ambRaf = requestAnimationFrame(_ambientFrame);
      return;
    }
    _ensureAmbientCanvases();
    if (!_ambCanvas || !_ambCtx) {
      _ambRaf = requestAnimationFrame(_ambientFrame);
      return;
    }

    const w = 320;
    const h = 240;
    if (_ambCanvas.width !== w || _ambCanvas.height !== h) {
      _ambCanvas.width = w;
      _ambCanvas.height = h;
    }
    const ctx = _ambCtx;
    _ambT += 0.02;

    if (theme === "cozy_fireplace") {
      ctx.fillStyle = "#160804";
      ctx.fillRect(0, 0, w, h);
      _drawRadial(ctx, w, h, w * (0.38 + Math.sin(_ambT * 1.1) * 0.06), h * 0.88, 125 + Math.sin(_ambT * 1.6) * 14, "rgba(234, 88, 12, 0.72)", "rgba(22, 8, 4, 0)");
      _drawRadial(ctx, w, h, w * (0.56 + Math.cos(_ambT * 0.9) * 0.07), h * 0.92, 132 + Math.cos(_ambT * 1.3) * 18, "rgba(220, 38, 38, 0.52)", "rgba(22, 8, 4, 0)");
      _drawRadial(ctx, w, h, w * (0.48 + Math.sin(_ambT * 1.9) * 0.04), h * 0.82, 80 + Math.sin(_ambT * 2.4) * 12, "rgba(251, 191, 36, 0.55)", "rgba(22, 8, 4, 0)");

      if (_sparks.length < 10 && Math.random() < 0.08) {
        _sparks.push({ x: w * (0.3 + Math.random() * 0.4), y: h * 0.85, vy: 0.45 + Math.random() * 0.65, vx: (Math.random() - 0.5) * 0.4, r: 2 + Math.random() * 3, life: 1 });
      }
      for (let i = _sparks.length - 1; i >= 0; i--) {
        const s = _sparks[i];
        s.x += s.vx + Math.sin(_ambT + i) * 0.2;
        s.y -= s.vy;
        s.life -= 0.008;
        if (s.life <= 0 || s.y < -10) {
          _sparks.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(253, 224, 71, ${s.life * 0.65})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (theme === "new_year_frost") {
      // Живое северное сияние / морозная аврора
      ctx.fillStyle = "#06111e";
      ctx.fillRect(0, 0, w, h);
      _drawRadial(ctx, w, h, w * (0.28 + Math.sin(_ambT * 0.55) * 0.16), h * (0.3 + Math.cos(_ambT * 0.4) * 0.08), 145, "rgba(56, 189, 248, 0.48)", "rgba(6, 17, 30, 0)");
      _drawRadial(ctx, w, h, w * (0.72 + Math.cos(_ambT * 0.45) * 0.14), h * (0.48 + Math.sin(_ambT * 0.5) * 0.1), 150, "rgba(45, 212, 191, 0.36)", "rgba(6, 17, 30, 0)");
      _drawRadial(ctx, w, h, w * (0.5 + Math.sin(_ambT * 0.65) * 0.12), h * 0.85, 130, "rgba(129, 140, 248, 0.30)", "rgba(6, 17, 30, 0)");
      _drawRadial(ctx, w, h, w * (0.52 + Math.cos(_ambT * 0.75) * 0.15), h * 0.18, 95, "rgba(224, 242, 254, 0.28)", "rgba(6, 17, 30, 0)");
    } else if (theme === "gold_silver") {
      // Благородный перелив золота и серебра
      ctx.fillStyle = "#0e0f14";
      ctx.fillRect(0, 0, w, h);
      _ensureBokehOrbs();
      _drawRadial(ctx, w, h, w * (0.25 + Math.sin(_ambT * 0.45) * 0.1), h * 0.78, 135, "rgba(234, 179, 8, 0.24)", "rgba(14, 15, 20, 0)");
      _drawRadial(ctx, w, h, w * (0.78 + Math.cos(_ambT * 0.38) * 0.08), h * 0.25, 130, "rgba(203, 213, 225, 0.22)", "rgba(14, 15, 20, 0)");
      _bokehOrbs.forEach((o) => {
        o.x += o.vx + Math.sin(_ambT * 0.6 + o.phase) * 0.15;
        o.y += o.vy;
        if (o.y < -o.r) {
          o.y = h + o.r;
          o.x = Math.random() * w;
        }
        if (o.x < -o.r) o.x = w + o.r;
        if (o.x > w + o.r) o.x = -o.r;
        const glow = 0.24 + 0.16 * Math.sin(_ambT * 1.3 + o.phase);
        const col = o.isGold
          ? `rgba(250, 204, 21, ${glow.toFixed(2)})`
          : `rgba(226, 232, 240, ${glow.toFixed(2)})`;
        _drawRadial(ctx, w, h, o.x, o.y, o.r, col, "rgba(14, 15, 20, 0)");
      });
    } else if (theme === "garland_rgb") {
      // Плавная меняющая цвет RGB-подсветка + живая гирлянда сверху
      const h1 = (_ambT * 22) % 360;
      const h2 = (h1 + 95) % 360;
      const h3 = (h1 + 210) % 360;
      ctx.fillStyle = "#080a10";
      ctx.fillRect(0, 0, w, h);
      _drawRadial(ctx, w, h, w * (0.24 + Math.sin(_ambT * 0.5) * 0.14), h * 0.18, 155, `hsla(${h1}, 85%, 56%, 0.44)`, "rgba(8, 10, 16, 0)");
      _drawRadial(ctx, w, h, w * (0.76 + Math.cos(_ambT * 0.45) * 0.14), h * 0.26, 150, `hsla(${h2}, 86%, 54%, 0.40)`, "rgba(8, 10, 16, 0)");
      _drawRadial(ctx, w, h, w * (0.5 + Math.sin(_ambT * 0.4) * 0.18), h * 0.9, 145, `hsla(${h3}, 80%, 52%, 0.34)`, "rgba(8, 10, 16, 0)");
      _drawGarlandLights(_ambT);
    }

    _ambRaf = requestAnimationFrame(_ambientFrame);
  }

  function syncAmbientState() {
    const theme = document.documentElement.dataset.theme || "";
    if (LIVE_THEMES.has(theme)) {
      _ensureAmbientCanvases();
      if (!prefersReducedMotion && !_ambRaf) {
        _ambRaf = requestAnimationFrame(_ambientFrame);
      }
    } else {
      if (_ambRaf) {
        cancelAnimationFrame(_ambRaf);
        _ambRaf = 0;
      }
      if (_garlandCtx && _garlandCanvas) {
        _garlandCtx.clearRect(0, 0, _garlandCanvas.width, _garlandCanvas.height);
      }
    }
  }

  // =========================================================================
  // 5. UI ВКЛАДКИ «ПРАЗДНИКИ» (чисто, без пиксельного Minecraft-снега)
  // =========================================================================
  function renderStudioHolidays() {
    const host = document.getElementById("studio-panel-holidays");
    if (!host) return;
    const prefs = getEventPrefs();
    host.innerHTML = "";

    const ny = document.createElement("div");
    ny.className = "v27-event-card" + (prefs.snowEnabled ? " active" : "");

    const hdr = document.createElement("div");
    hdr.className = "v27-section-hdr";
    const tw = document.createElement("div");
    const t = document.createElement("div");
    t.className = "v27-section-title";
    t.textContent = "❄️ Новый год — мягкий снег и пушистые сугробы";
    const sub = document.createElement("div");
    sub.className = "v27-section-sub";
    sub.textContent = "Плавный снегопад с 6-лучевыми снежинками и объёмными скруглёнными сугробами вдоль панелей и части сообщений. Кликни по заснеженному элементу — снег мягко стряхнётся!";
    tw.append(t, sub);

    const mainToggle = document.createElement("label");
    mainToggle.className = "settings-toggle-row";
    mainToggle.style.gap = "8px";
    const mtTxt = document.createElement("span");
    mtTxt.textContent = prefs.snowEnabled ? "Вкл." : "Выкл.";
    const mtChk = document.createElement("input");
    mtChk.type = "checkbox";
    mtChk.checked = prefs.snowEnabled;
    mtChk.onchange = () => {
      const cur = getEventPrefs();
      cur.snowEnabled = mtChk.checked;
      saveEventPrefs(cur);
      if (cur.snowEnabled) _startSnow();
      else _stopSnow();
      renderStudioHolidays();
    };
    mainToggle.append(mtTxt, mtChk);
    hdr.append(tw, mainToggle);
    ny.appendChild(hdr);

    const capRow = document.createElement("label");
    capRow.className = "settings-toggle-row";
    const capTxt = document.createElement("span");
    capTxt.textContent = "Пушистые сугробы на шапке, панелях и части сообщений";
    const capChk = document.createElement("input");
    capChk.type = "checkbox";
    capChk.checked = prefs.snowCapsEnabled;
    capChk.onchange = () => {
      const cur = getEventPrefs();
      cur.snowCapsEnabled = capChk.checked;
      saveEventPrefs(cur);
      _startSnow();
    };
    capRow.append(capTxt, capChk);
    ny.appendChild(capRow);

    const mkRange = (label, min, max, val, unit, key) => {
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
      r.value = String(val);
      r.oninput = () => {
        const n = Number(r.value);
        b.textContent = `${n}${unit}`;
        const cur = getEventPrefs();
        cur[key] = n;
        saveEventPrefs(cur);
      };
      row.append(h, r);
      return row;
    };
    ny.append(
      mkRange("Густота снегопада", 15, 100, prefs.snowDensity, "%", "snowDensity"),
      mkRange("Скорость падения", 20, 120, prefs.snowSpeed, "%", "snowSpeed")
    );

    const quickRow = document.createElement("div");
    quickRow.style.display = "flex";
    quickRow.style.flexWrap = "wrap";
    quickRow.style.gap = "8px";

    const mkThemeQuick = (themeId, label, withSnow) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "create-group-btn";
      btn.textContent = label;
      btn.onclick = () => {
        if (withSnow) {
          const cur = getEventPrefs();
          cur.snowEnabled = true;
          cur.snowCapsEnabled = true;
          saveEventPrefs(cur);
        }
        if (typeof window.v27GetStyle === "function") {
          const st = window.v27GetStyle();
          st.enabled = false;
          try {
            const u = typeof _appearanceUser === "function" ? _appearanceUser() : "";
            localStorage.setItem(u ? `catty_v27_style_${u}` : "catty_v27_style", JSON.stringify(st));
          } catch (e) {}
        }
        if (typeof getAppearanceConfig === "function" && typeof saveAppearanceConfig === "function") {
          const cfg = getAppearanceConfig();
          cfg.theme = themeId;
          saveAppearanceConfig(cfg);
          if (typeof applyAppearance === "function") applyAppearance(cfg, { smooth: true });
        }
        _startSnow();
        syncAmbientState();
        renderStudioHolidays();
      };
      return btn;
    };

    const garLbl = document.createElement("div");
    garLbl.className = "v27-section-sub";
    garLbl.textContent = "Режим свечения гирлянды (для темы «Подсветка»):";
    const garRow = document.createElement("div");
    garRow.className = "v27-pill-group";
    [
      ["auto", "🔄 Авто (все)"],
      ["rainbow", "🌈 Перелив"],
      ["twinkle", "✨ Мерцание"],
      ["wave", "🌊 Волна"],
      ["alternate", "🎄 Через одну"],
    ].forEach(([val, label]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "v27-pill-btn" + (prefs.garlandPattern === val ? " active" : "");
      b.textContent = label;
      b.onclick = () => {
        const cur = getEventPrefs();
        cur.garlandPattern = val;
        saveEventPrefs(cur);
        renderStudioHolidays();
      };
      garRow.appendChild(b);
    });
    ny.append(garLbl, garRow);

    quickRow.append(
      mkThemeQuick("new_year_frost", "❄️ New Year Frost + снег", true),
      mkThemeQuick("garland_rgb", "💡 Подсветка (Гирлянда)", false),
      mkThemeQuick("gold_silver", "✨ Золото и серебро", false)
    );
    ny.appendChild(quickRow);
    host.appendChild(ny);

    const soon = document.createElement("div");
    soon.className = "v27-event-card v27-event-soon";
    const sT = document.createElement("div");
    sT.className = "v27-section-title";
    sT.textContent = "🗓️ Скоро в новых версиях";
    const sSub = document.createElement("div");
    sSub.className = "v27-section-sub";
    sSub.textContent = "Сюда легко будут добавляться новые события: весенняя сакура, светлячки, осень и праздничные темы на том же лёгком движке.";
    soon.append(sT, sSub);
    host.appendChild(soon);
  }

  window.renderStudioHolidays = renderStudioHolidays;
  window.v27SyncFireplaceState = syncAmbientState;
  window.v27StartSnowIfEnabled = _startSnow;

  window.addEventListener("resize", () => {
    _resizeSnowCanvas();
    _scheduleCapRebuildOnResize();
  });
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      _startSnow();
      syncAmbientState();
    });
  } else {
    _startSnow();
    syncAmbientState();
  }
})();
