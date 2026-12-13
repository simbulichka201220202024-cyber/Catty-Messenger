// Catty Messenger v2.5.1 — Offline Background Blur (MediaPipe Selfie Segmentation) & Camera Filters

(function () {
  const LEGACY_BLUR_KEY = 'catty_cam_blur_mode';
  const LEGACY_FILTER_KEY = 'catty_cam_filter';
  const LEGACY_WARN_KEY = 'catty_cam_blur_warn_dismissed';

  function _camFxUser() {
    if (typeof me === 'string' && me) return me;
    try { return localStorage.getItem('catty_me') || 'default'; } catch (e) { return 'default'; }
  }
  function _blurKey() { return `${LEGACY_BLUR_KEY}_${_camFxUser()}`; }
  function _filterKey() { return `${LEGACY_FILTER_KEY}_${_camFxUser()}`; }
  function _warnKey() { return `${LEGACY_WARN_KEY}_${_camFxUser()}`; }

  const FILTER_CSS = {
    none: 'none',
    warm: 'sepia(0.24) saturate(1.18) brightness(1.03)',
    cool: 'hue-rotate(188deg) saturate(0.88) brightness(1.02) contrast(1.04)',
    bw: 'grayscale(1) contrast(1.08)',
    vivid: 'contrast(1.12) saturate(1.32) brightness(1.02)',
  };

  let _segPromise = null;
  let _segInstance = null;
  let _segBusy = false;
  let _latestMask = null;
  let _fxGen = 0;
  const _trackedRawTracks = new Set();

  let _fxState = null; // { rawTrack, outTrack, video, outCanvas, outCtx, bgCanvas, bgCtx, maskCanvas, maskCtx, rafId, timerId, width, height, fps, destroyed }
  let _pendingBlurChoice = null;
  let _sessionBlurMode = null;
  let _sessionFilterMode = null;

  function _canSaveCalls() {
    return typeof window.shouldSaveSettingsCategory !== 'function' || window.shouldSaveSettingsCategory('calls');
  }

  function getCamBlurMode() {
    if (_sessionBlurMode !== null) return _sessionBlurMode;
    try {
      let v = localStorage.getItem(_blurKey());
      if (v === null) v = localStorage.getItem(LEGACY_BLUR_KEY);
      v = v || 'off';
      return v === 'light' || v === 'strong' ? v : 'off';
    } catch (e) {
      return 'off';
    }
  }

  function getCamFilterMode() {
    if (_sessionFilterMode !== null) return _sessionFilterMode;
    try {
      let v = localStorage.getItem(_filterKey());
      if (v === null) v = localStorage.getItem(LEGACY_FILTER_KEY);
      v = v || 'none';
      return Object.prototype.hasOwnProperty.call(FILTER_CSS, v) ? v : 'none';
    } catch (e) {
      return 'none';
    }
  }

  function _saveCamBlurMode(mode) {
    _sessionBlurMode = mode;
    if (!_canSaveCalls()) return;
    try {
      localStorage.setItem(_blurKey(), mode);
    } catch (e) {}
  }

  function _saveCamFilterMode(filter) {
    _sessionFilterMode = filter;
    if (!_canSaveCalls()) return;
    try {
      localStorage.setItem(_filterKey(), filter);
    } catch (e) {}
  }

  function syncCamFxControls() {
    const blurSel = document.getElementById('cam-blur-select');
    if (blurSel) blurSel.value = getCamBlurMode();
    const filterSel = document.getElementById('cam-filter-select');
    if (filterSel) filterSel.value = getCamFilterMode();
  }

  function resetCattyCamFxPrefs() {
    _sessionBlurMode = 'off';
    _sessionFilterMode = 'none';
    try {
      localStorage.removeItem(_blurKey());
      localStorage.removeItem(_filterKey());
      localStorage.removeItem(_warnKey());
      localStorage.removeItem(LEGACY_BLUR_KEY);
      localStorage.removeItem(LEGACY_FILTER_KEY);
      localStorage.removeItem(LEGACY_WARN_KEY);
    } catch (e) {}
    syncCamFxControls();
  }

  function _assetUrl(path) {
    if (typeof window.withAssetVersion === 'function') {
      return window.withAssetVersion(path);
    }
    return path;
  }

  function _loadScript(src) {
    return new Promise((resolve, reject) => {
      if (typeof window.SelfieSegmentation === 'function') {
        resolve();
        return;
      }
      const existing = document.querySelector(`script[data-catty-seg="1"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error('Не удалось загрузить модуль сегментации')), { once: true });
        return;
      }
      const s = document.createElement('script');
      s.src = _assetUrl(src);
      s.async = true;
      s.dataset.cattySeg = '1';
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Не удалось загрузить модуль сегментации'));
      document.head.appendChild(s);
    });
  }

  function _disposeMask(mask) {
    if (mask && typeof mask.close === 'function') {
      try { mask.close(); } catch (e) {}
    }
  }

  async function _ensureSegmenter() {
    if (_segInstance) return _segInstance;
    if (_segPromise) return _segPromise;

    _segPromise = (async () => {
      await _loadScript('/static/seg/selfie_segmentation.js');
      if (typeof window.SelfieSegmentation !== 'function') {
        throw new Error('Модуль размытия фона недоступен');
      }
      const seg = new window.SelfieSegmentation({
        locateFile: (file) => {
          const clean = String(file || '').split('/').pop();
          return _assetUrl(`/static/seg/${clean}`);
        },
      });
      seg.setOptions({
        modelSelection: 1,
        selfieMode: false,
      });
      seg.onResults((results) => {
        if (results && results.segmentationMask) {
          const prev = _latestMask;
          _latestMask = results.segmentationMask;
          if (prev && prev !== _latestMask) {
            _disposeMask(prev);
          }
        }
      });
      if (typeof seg.initialize === 'function') {
        await seg.initialize();
      }
      _segInstance = seg;
      return seg;
    })().catch((err) => {
      _segPromise = null;
      throw err;
    });

    return _segPromise;
  }

  function cleanupCattyCamFx(stopRaw = true) {
    _fxGen++;
    if (_fxState) {
      const st = _fxState;
      _fxState = null;
      st.destroyed = true;
      if (st.rafId) {
        try { cancelAnimationFrame(st.rafId); } catch (e) {}
        st.rafId = null;
      }
      if (st.timerId) {
        try { clearTimeout(st.timerId); } catch (e) {}
        st.timerId = null;
      }
      if (st.video) {
        try { st.video.pause(); } catch (e) {}
        try { st.video.srcObject = null; } catch (e) {}
        try { st.video.remove(); } catch (e) {}
      }
      if (st.outTrack) {
        try {
          if (st._origOutStop) st.outTrack.stop = st._origOutStop;
          st.outTrack.stop();
        } catch (e) {}
      }
      if (stopRaw && st.rawTrack) {
        try { st.rawTrack.stop(); } catch (e) {}
        _trackedRawTracks.delete(st.rawTrack);
      }
    }
    if (stopRaw) {
      for (const rt of Array.from(_trackedRawTracks)) {
        try { rt.stop(); } catch (e) {}
      }
      _trackedRawTracks.clear();
    }
    const oldMask = _latestMask;
    _latestMask = null;
    _disposeMask(oldMask);
    _segBusy = false;
  }

  function _composeFrame(st) {
    if (st.destroyed) return;
    const v = st.video;
    if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;

    const blurMode = getCamBlurMode();
    const filterKey = getCamFilterMode();
    const colorFilter = FILTER_CSS[filterKey] || 'none';

    const maxW = blurMode !== 'off' ? 1280 : 1920;
    const maxH = blurMode !== 'off' ? 720 : 1080;
    const scale = Math.min(1, maxW / v.videoWidth, maxH / v.videoHeight);
    const w = Math.max(2, Math.round((v.videoWidth * scale) / 2) * 2);
    const h = Math.max(2, Math.round((v.videoHeight * scale) / 2) * 2);

    if (st.outCanvas.width !== w || st.outCanvas.height !== h) {
      st.width = w;
      st.height = h;
      st.outCanvas.width = w;
      st.outCanvas.height = h;
      st.bgCanvas.width = w;
      st.bgCanvas.height = h;
      st.maskCanvas.width = w;
      st.maskCanvas.height = h;
    }

    const outCtx = st.outCtx;

    if (blurMode === 'off' || !_latestMask) {
      outCtx.save();
      outCtx.clearRect(0, 0, w, h);
      try { outCtx.filter = colorFilter; } catch (e) {}
      outCtx.drawImage(v, 0, 0, w, h);
      outCtx.restore();
      return;
    }

    const blurPx = blurMode === 'strong' ? 20 : 10;
    const bgCtx = st.bgCtx;
    const maskCtx = st.maskCtx;

    // 1. Размытый фон (+ цветовой фильтр, если выбран)
    bgCtx.save();
    bgCtx.clearRect(0, 0, w, h);
    const bgFilterParts = [`blur(${blurPx}px)`];
    if (colorFilter !== 'none') bgFilterParts.push(colorFilter);
    try { bgCtx.filter = bgFilterParts.join(' '); } catch (e) {}
    bgCtx.drawImage(v, -12, -12, w + 24, h + 24);
    bgCtx.restore();

    // 2. Передний план (человек по маске с мягким краем)
    maskCtx.save();
    maskCtx.clearRect(0, 0, w, h);
    maskCtx.globalCompositeOperation = 'source-over';
    try { maskCtx.filter = 'blur(2px)'; } catch (e) {}
    maskCtx.drawImage(_latestMask, 0, 0, w, h);
    maskCtx.filter = 'none';
    maskCtx.globalCompositeOperation = 'source-in';
    try { maskCtx.filter = colorFilter; } catch (e) {}
    maskCtx.drawImage(v, 0, 0, w, h);
    maskCtx.restore();

    // 3. Склейка в выходной canvas
    outCtx.save();
    outCtx.clearRect(0, 0, w, h);
    outCtx.drawImage(st.bgCanvas, 0, 0, w, h);
    outCtx.drawImage(st.maskCanvas, 0, 0, w, h);
    outCtx.restore();
  }

  function _kickSeg(st) {
    if (st.destroyed || _segBusy) return;
    if (!st.video || st.video.readyState < 2) return;
    _segBusy = true;
    (async () => {
      try {
        const seg = await _ensureSegmenter();
        if (!st.destroyed && st.video && st.video.readyState >= 2) {
          await seg.send({ image: st.video });
        }
      } catch (e) {
        // Если модель не смогла отработать кадр, не ломаем звонок — рисуем обычный кадр
      } finally {
        _segBusy = false;
      }
    })();
  }

  function _scheduleTick(st) {
    if (st.destroyed) return;
    const runStep = () => {
      if (st.destroyed) return;
      if (getCamBlurMode() !== 'off') {
        _kickSeg(st);
      }
      _composeFrame(st);
      _scheduleTick(st);
    };

    const fps = Math.max(12, Math.min(60, st.fps || 24));
    if (document.hidden) {
      st.timerId = setTimeout(runStep, Math.round(1000 / Math.min(30, fps)));
    } else {
      st.rafId = requestAnimationFrame(() => {
        st.rafId = null;
        runStep();
      });
    }
  }

  function _waitVideoReady(video, timeoutMs = 700) {
    if (video.readyState >= 2 && video.videoWidth > 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        video.removeEventListener('loadeddata', finish);
        video.removeEventListener('canplay', finish);
        resolve();
      };
      video.addEventListener('loadeddata', finish, { once: true });
      video.addEventListener('canplay', finish, { once: true });
      setTimeout(finish, timeoutMs);
    });
  }

  async function acquireProcessedVideoTrack(rawTrack, cfg) {
    if (!rawTrack) return null;
    _trackedRawTracks.add(rawTrack);
    if (typeof window.registerCattyMediaTrack === 'function') {
      window.registerCattyMediaTrack(rawTrack, 'video');
    }
    const blurMode = getCamBlurMode();
    const filterMode = getCamFilterMode();

    if (blurMode === 'off' && filterMode === 'none') {
      cleanupCattyCamFx(false);
      return rawTrack;
    }

    cleanupCattyCamFx(false);
    const myGen = ++_fxGen;

    if (blurMode !== 'off') {
      try {
        await _ensureSegmenter();
      } catch (err) {
        console.warn('SelfieSegmentation init error:', err);
        _saveCamBlurMode('off');
        syncCamFxControls();
        if (typeof showCustomAlert === 'function') {
          showCustomAlert('Размытие фона', 'Не удалось запустить модуль размытия фона (проверьте папку static/seg). Видео включено без размытия.');
        }
        if (myGen !== _fxGen || rawTrack.readyState === 'ended') {
          try { rawTrack.stop(); } catch (e) {}
          _trackedRawTracks.delete(rawTrack);
          return null;
        }
        if (filterMode === 'none') return rawTrack;
      }
    }

    if (myGen !== _fxGen || rawTrack.readyState === 'ended') {
      try { rawTrack.stop(); } catch (e) {}
      _trackedRawTracks.delete(rawTrack);
      return null;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0.001;pointer-events:none';
    video.srcObject = new MediaStream([rawTrack]);
    if (document.body) document.body.appendChild(video);

    await video.play().catch(() => {});
    await _waitVideoReady(video, 700);

    if (myGen !== _fxGen || rawTrack.readyState === 'ended') {
      try { video.pause(); } catch (e) {}
      try { video.srcObject = null; } catch (e) {}
      try { video.remove(); } catch (e) {}
      try { rawTrack.stop(); } catch (e) {}
      _trackedRawTracks.delete(rawTrack);
      return null;
    }

    const settings = typeof rawTrack.getSettings === 'function' ? rawTrack.getSettings() : {};
    const rawW = video.videoWidth || settings.width || (cfg && cfg.w) || 640;
    const rawH = video.videoHeight || settings.height || (cfg && cfg.h) || 480;
    const activeBlur = getCamBlurMode();
    const maxW = activeBlur !== 'off' ? 1280 : 1920;
    const maxH = activeBlur !== 'off' ? 720 : 1080;
    const scale = Math.min(1, maxW / rawW, maxH / rawH);
    const w = Math.max(2, Math.round((rawW * scale) / 2) * 2);
    const h = Math.max(2, Math.round((rawH * scale) / 2) * 2);
    const maxFps = activeBlur !== 'off' ? 30 : 60;
    const fps = Math.max(15, Math.min(maxFps, settings.frameRate || (cfg && cfg.fps) || 24));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext('2d', { alpha: false });

    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = w;
    bgCanvas.height = h;
    const bgCtx = bgCanvas.getContext('2d', { alpha: false });

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = w;
    maskCanvas.height = h;
    const maskCtx = maskCanvas.getContext('2d');

    if (typeof outCanvas.captureStream !== 'function') {
      try { video.pause(); video.srcObject = null; video.remove(); } catch (e) {}
      return rawTrack;
    }

    const outStream = outCanvas.captureStream(fps);
    const outTrack = outStream.getVideoTracks()[0];
    if (!outTrack) {
      try { video.pause(); video.srcObject = null; video.remove(); } catch (e) {}
      return rawTrack;
    }

    const origStop = outTrack.stop.bind(outTrack);
    const st = {
      rawTrack,
      outTrack,
      _origOutStop: origStop,
      video,
      outCanvas,
      outCtx,
      bgCanvas,
      bgCtx,
      maskCanvas,
      maskCtx,
      rafId: null,
      timerId: null,
      width: w,
      height: h,
      fps,
      destroyed: false,
    };
    _fxState = st;

    outTrack.stop = function () {
      if (_fxState === st) {
        cleanupCattyCamFx(true);
      } else {
        try { rawTrack.stop(); } catch (e) {}
        _trackedRawTracks.delete(rawTrack);
        try { origStop(); } catch (e) {}
      }
    };

    if (typeof window.registerCattyMediaTrack === 'function') {
      window.registerCattyMediaTrack(outTrack, 'video');
    }
    _composeFrame(st);
    _scheduleTick(st);
    return outTrack;
  }

  async function _applyFxToActiveCall() {
    if (typeof getActiveCallPeers !== 'function' || typeof getActiveLocalVideoStream !== 'function') return;
    const peers = getActiveCallPeers();
    const activeVideoStream = getActiveLocalVideoStream();
    if (!activeVideoStream) return;

    const flags = typeof getActiveCallVideoFlags === 'function'
      ? getActiveCallVideoFlags()
      : {
          isGroup: typeof groupCallId !== 'undefined' && groupCallId !== null,
          isSharing: (typeof groupCallId !== 'undefined' && groupCallId !== null)
            ? (typeof gcIsScreenSharing !== 'undefined' && Boolean(gcIsScreenSharing))
            : (typeof isScreenSharing !== 'undefined' && Boolean(isScreenSharing)),
          camOff: (typeof groupCallId !== 'undefined' && groupCallId !== null)
            ? (typeof gcIsCamOff !== 'undefined' && Boolean(gcIsCamOff))
            : ((typeof currentCallType !== 'undefined' && currentCallType !== 'video') || (typeof isCamOff !== 'undefined' && Boolean(isCamOff))),
        };
    if (flags.isSharing || flags.camOff) return;
    const isGroup = flags.isGroup;

    const blurMode = getCamBlurMode();
    const filterMode = getCamFilterMode();
    const needFx = blurMode !== 'off' || filterMode !== 'none';

    if (_fxState && needFx) {
      if (blurMode !== 'off') {
        try {
          await _ensureSegmenter();
        } catch (err) {
          console.warn('SelfieSegmentation init error:', err);
          _saveCamBlurMode('off');
          syncCamFxControls();
          if (typeof showCustomAlert === 'function') {
            showCustomAlert('Размытие фона', 'Не удалось запустить модуль размытия фона (проверьте папку static/seg).');
          }
        }
      }
      return;
    }

    // Нужно переключиться между сырым треком и canvas-треком прямо во время звонка
    try {
      let nextTrack = null;
      const cfg = (typeof videoConfigs !== 'undefined' && typeof document !== 'undefined')
        ? (videoConfigs[(document.getElementById('video-quality-select') || {}).value] || videoConfigs.auto_balance)
        : { w: 1280, h: 720, fps: 30 };

      if (_fxState && !needFx) {
        const raw = _fxState.rawTrack;
        cleanupCattyCamFx(false);
        if (raw && raw.readyState === 'live') {
          nextTrack = raw;
        }
      }

      if (!nextTrack) {
        const oldTracks = activeVideoStream.getVideoTracks();
        const liveOld = oldTracks.find((t) => t.readyState === 'live');
        if (needFx && liveOld) {
          nextTrack = await acquireProcessedVideoTrack(liveOld, cfg);
        } else if (typeof getVideoTrack === 'function') {
          nextTrack = await getVideoTrack();
        }
        if (nextTrack && liveOld && nextTrack !== liveOld && !_fxState) {
          try { liveOld.stop(); } catch (e) {}
        }
      }

      if (!nextTrack) return;

      for (const t of activeVideoStream.getVideoTracks()) {
        if (t !== nextTrack) {
          activeVideoStream.removeTrack(t);
          if (!_fxState || t !== _fxState.rawTrack) {
            try { t.stop(); } catch (e) {}
          }
        }
      }
      if (!activeVideoStream.getVideoTracks().includes(nextTrack)) {
        activeVideoStream.addTrack(nextTrack);
      }

      for (const p of peers) {
        const sender = typeof findVideoSender === 'function'
          ? findVideoSender(p)
          : p.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) {
          await sender.replaceTrack(nextTrack).catch(() => {});
        }
      }

      if (!isGroup) {
        const lv = document.getElementById('local-video');
        if (lv) {
          lv.srcObject = null;
          lv.srcObject = activeVideoStream;
          lv.play().catch(() => {});
        }
      } else if (typeof me === 'string') {
        const grid = document.getElementById('gc-grid');
        const tile = grid ? grid.querySelector(`.gc-tile[data-peer="${CSS.escape(me)}"]`) : null;
        const lv = tile ? tile.querySelector('video') : null;
        if (lv) {
          lv.srcObject = null;
          lv.srcObject = activeVideoStream;
          lv.play().catch(() => {});
        }
      }
      if (typeof window.notifyCattyCallFeatureUsed === 'function' && (getCamBlurMode() !== 'off' || getCamFilterMode() !== 'none')) {
        window.notifyCattyCallFeatureUsed('call_camera_fx', 'Эффекты и фон камеры', '2.5.0', {
          blur: getCamBlurMode(),
          filter: getCamFilterMode(),
        }, isGroup);
      }
    } catch (e) {
      console.warn('_applyFxToActiveCall error:', e);
    }
  }

  function onCamBlurSelectChange(val) {
    const prev = getCamBlurMode();
    const next = val === 'light' || val === 'strong' ? val : 'off';

    let dismissed = false;
    try {
      dismissed = localStorage.getItem(_warnKey()) === '1' || localStorage.getItem(LEGACY_WARN_KEY) === '1';
    } catch (e) {}

    if (next !== 'off' && prev === 'off' && !dismissed) {
      _pendingBlurChoice = next;
      const sel = document.getElementById('cam-blur-select');
      if (sel) sel.value = prev;
      const cb = document.getElementById('cam-blur-warn-dont-show');
      if (cb) cb.checked = false;
      const modal = document.getElementById('cam-blur-warn-modal');
      if (modal) {
        modal.style.display = 'flex';
        return;
      }
    }

    _saveCamBlurMode(next);
    syncCamFxControls();
    _applyFxToActiveCall();
  }

  function confirmCamBlurWarning(accepted) {
    const modal = document.getElementById('cam-blur-warn-modal');
    if (modal) modal.style.display = 'none';
    const cb = document.getElementById('cam-blur-warn-dont-show');
    if (accepted && cb && cb.checked) {
      try { localStorage.setItem(_warnKey(), '1'); } catch (e) {}
    }
    if (accepted && _pendingBlurChoice) {
      _saveCamBlurMode(_pendingBlurChoice);
      syncCamFxControls();
      _applyFxToActiveCall();
    } else {
      syncCamFxControls();
    }
    _pendingBlurChoice = null;
  }

  function onCamFilterSelectChange(val) {
    const next = Object.prototype.hasOwnProperty.call(FILTER_CSS, val) ? val : 'none';
    _saveCamFilterMode(next);
    syncCamFxControls();
    _applyFxToActiveCall();
  }

  window.getCamBlurMode = getCamBlurMode;
  window.getCamFilterMode = getCamFilterMode;
  window.syncCamFxControls = syncCamFxControls;
  window.resetCattyCamFxPrefs = resetCattyCamFxPrefs;
  window.acquireProcessedVideoTrack = acquireProcessedVideoTrack;
  window.cleanupCattyCamFx = cleanupCattyCamFx;
  window.onCamBlurSelectChange = onCamBlurSelectChange;
  window.confirmCamBlurWarning = confirmCamBlurWarning;
  window.onCamFilterSelectChange = onCamFilterSelectChange;
})();
