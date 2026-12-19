(function () {
  'use strict';

  const CHUNK_SIZE = 32 * 1024;
  const MAX_BUFFERED = 512 * 1024;
  const MOUSE_THROTTLE_MS = 16;

  function parseAgentConfig() {
    if (window.CATTY_LOCAL_AGENT && typeof window.CATTY_LOCAL_AGENT === 'object' && window.CATTY_LOCAL_AGENT.token) {
      const cfg = window.CATTY_LOCAL_AGENT;
      const isLocalHostPage = (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
      const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      return {
        httpBase: isLocalHostPage ? '' : `http://127.0.0.1:${cfg.port}`,
        wsBase: isLocalHostPage ? `${wsProto}//${location.host}` : `ws://127.0.0.1:${cfg.port}`,
        prefix: cfg.prefix || '/host/remote',
        wsPath: cfg.ws_path || '/ws/host_remote',
        token: cfg.token,
        role: cfg.role || 'host'
      };
    }

    let rawParam = '';
    try {
      try { localStorage.removeItem('catty_client_agent'); } catch (_e) {}
      const hash = String(window.location.hash || '');
      const m = hash.match(/catty_agent=([^&]+)/);
      if (m && m[1]) {
        rawParam = decodeURIComponent(m[1]);
        try {
          sessionStorage.setItem('catty_client_agent', rawParam);
          const cleanHash = hash.replace(/([#&])catty_agent=[^&]+&?/, '$1').replace(/[#&]$/, '');
          history.replaceState(null, '', window.location.pathname + window.location.search + cleanHash);
        } catch (_e) {}
      } else {
        rawParam = sessionStorage.getItem('catty_client_agent') || '';
      }
    } catch (_e) {}

    if (rawParam && rawParam.includes(':')) {
      const idx = rawParam.indexOf(':');
      const port = parseInt(rawParam.slice(0, idx), 10);
      const token = rawParam.slice(idx + 1);
      if (port > 0 && token) {
        return {
          httpBase: `http://127.0.0.1:${port}`,
          wsBase: `ws://127.0.0.1:${port}`,
          prefix: '/agent/remote',
          wsPath: '/ws/agent_remote',
          token,
          role: 'client'
        };
      }
    }
    return null;
  }

  const agentCfg = parseAgentConfig();

  const localAgent = {
    ws: null,
    wsReady: false,
    reconnectTimer: null,
    pingTimer: null,
    available: Boolean(agentCfg),
    role: agentCfg ? agentCfg.role : 'browser',

    connect() {
      if (!agentCfg) return;
      if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
      try {
        const url = `${agentCfg.wsBase}${agentCfg.wsPath}?token=${encodeURIComponent(agentCfg.token)}`;
        const sock = new WebSocket(url);
        this.ws = sock;
        sock.onopen = () => {
          this.wsReady = true;
          clearInterval(this.pingTimer);
          this.pingTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === 1) {
              try { this.ws.send(JSON.stringify({ t: 'ping' })); } catch (_e) {}
            }
          }, 10000);
          try {
            this.sendWs({ t: 'rc_guard', active: Boolean(isLocalSharing() && state.sharerAllowInput) });
          } catch (_e) {}
        };
        sock.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (!msg || typeof msg !== 'object') return;
            if (msg.t === 'owner_busy') {
              const busy = Boolean(msg.busy);
              state.sharerOwnerBusy = busy;
              if (isLocalSharing() && state.sharerAllowInput) {
                sendPeerSignal({
                  t: 'rc_owner_busy',
                  busy,
                  duration_ms: Number(msg.duration_ms || 0)
                });
              }
            } else if (msg.t === 'popup_action') {
              try { window.focus(); } catch (_e) {}
              if (window.isAppLocked) return;
              if (msg.act === 'accept_call' && typeof window.acceptCall === 'function') {
                window.acceptCall();
              } else if (msg.act === 'reject_call' && typeof window.rejectCall === 'function') {
                window.rejectCall();
              } else if (msg.act === 'accept_group_call' && typeof window.acceptGroupIncomingCall === 'function') {
                window.acceptGroupIncomingCall();
              } else if (msg.act === 'reject_group_call' && typeof window.dismissGroupIncomingCall === 'function') {
                window.dismissGroupIncomingCall();
              } else if (msg.act === 'open_group' && msg.group_id && typeof window.openGroup === 'function') {
                window.openGroup(Number(msg.group_id));
              } else if (msg.act === 'open_chat' && msg.peer && typeof window.openChat === 'function') {
                window.openChat(String(msg.peer));
              }
            }
          } catch (_e) {}
        };
        sock.onclose = () => {
          this.wsReady = false;
          clearInterval(this.pingTimer);
          this.pingTimer = null;
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.connect(), 2500);
        };
        sock.onerror = () => {};
      } catch (_e) {}
    },

    sendWs(obj) {
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(JSON.stringify(obj));
          return true;
        } catch (_e) {}
      }
      return false;
    },

    async req(path, opts = {}) {
      if (!agentCfg) throw new Error('Локальный агент недоступен (откройте через Catty.exe)');
      const headers = Object.assign({ 'X-Catty-Agent-Token': agentCfg.token }, opts.headers || {});
      const res = await fetch(`${agentCfg.httpBase}${agentCfg.prefix}${path}`, Object.assign({}, opts, { headers }));
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const j = await res.json();
          if (j && j.detail) msg = j.detail;
        } catch (_e) {}
        throw new Error(msg);
      }
      return res;
    },

    async readClipboard() {
      if (agentCfg) {
        const res = await this.req('/clipboard/read');
        return await res.json();
      }
      if (navigator.clipboard && navigator.clipboard.readText) {
        const txt = await navigator.clipboard.readText();
        return txt ? { kind: 'text', text: txt } : { kind: 'empty' };
      }
      return { kind: 'empty' };
    },

    async readClipboardFileBytes(fileToken) {
      const res = await this.req(`/clipboard/file/${encodeURIComponent(fileToken)}`);
      return await res.arrayBuffer();
    },

    async writeClipboardText(text, autoPaste = false) {
      if (agentCfg) {
        await this.req('/clipboard/write_text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: String(text || ''), auto_paste: Boolean(autoPaste) })
        });
        return true;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text || ''));
        return true;
      }
      return false;
    },

    async writeClipboardImage(dataB64, autoPaste = false) {
      if (!agentCfg) return false;
      await this.req('/clipboard/write_image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data_b64: dataB64, auto_paste: Boolean(autoPaste) })
      });
      return true;
    },

    async uploadClipboardFile(batchId, filename, buffer) {
      const res = await this.req(
        `/clipboard/upload_file?batch_id=${encodeURIComponent(batchId)}&filename=${encodeURIComponent(filename)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: buffer
        }
      );
      return await res.json();
    },

    async commitClipboardFiles(batchId, paths, autoPaste = false) {
      const res = await this.req('/clipboard/commit_files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batch_id: batchId, paths, auto_paste: Boolean(autoPaste) })
      });
      return await res.json();
    },

    async showPopup(payload) {
      if (!agentCfg || agentCfg.role !== 'client') return false;
      try {
        await this.req('/popup/show', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload || {})
        });
        return true;
      } catch (_e) {
        return false;
      }
    },

    async hidePopup(force = false) {
      if (!agentCfg || agentCfg.role !== 'client') return false;
      try {
        await this.req(`/popup/hide?force=${force ? '1' : '0'}`, { method: 'POST' });
        return true;
      } catch (_e) {
        return false;
      }
    },

    async pickSavePath(suggestedName, totalSize = 0) {
      if (!agentCfg) return null;
      const res = await this.req('/save/pick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          suggested_name: String(suggestedName || 'file.bin'),
          total_size: Number(totalSize || 0)
        })
      });
      return await res.json();
    },

    async writeSaveChunk(saveId, offset, uint8OrBuffer) {
      if (!agentCfg) throw new Error('Локальный агент недоступен');
      const res = await this.req(
        `/save/chunk?save_id=${encodeURIComponent(saveId)}&offset=${Number(offset || 0)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: uint8OrBuffer
        }
      );
      return await res.json();
    },

    async finishSave(saveId) {
      if (!agentCfg) throw new Error('Локальный агент недоступен');
      const res = await this.req(`/save/finish?save_id=${encodeURIComponent(saveId)}`, { method: 'POST' });
      return await res.json();
    },

    async abortSave(saveId) {
      if (!agentCfg || !saveId) return;
      try {
        await this.req(`/save/abort?save_id=${encodeURIComponent(saveId)}`, { method: 'POST' });
      } catch (_e) {}
    },

    async getAudioCapabilities() {
      if (!agentCfg) return { is_windows: false, wasapi_available: false, process_loopback_available: false, ducking_available: false };
      try {
        const res = await this.req('/audio/capabilities');
        return await res.json();
      } catch (_e) {
        return { is_windows: false, wasapi_available: false, process_loopback_available: false, ducking_available: false };
      }
    },

    async setAudioDucking(enabled, targetPct = 50, keepalive = false) {
      if (!agentCfg) return { ok: false, supported: false };
      try {
        const res = await this.req('/audio/ducking', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            enabled: Boolean(enabled),
            target_pct: Math.max(0, Math.min(100, parseInt(targetPct, 10) || 0))
          }),
          keepalive: Boolean(keepalive)
        });
        return await res.json();
      } catch (_e) {
        return { ok: false };
      }
    }
  };

  if (agentCfg) {
    localAgent.connect();
  }

  // Runtime state for 1-on-1 screen share & remote control
  const state = {
    ctrlDc: null,
    mouseDc: null,

    // Sharer permissions (what WE allow the peer to do while WE share screen)
    sharerAudio: false,
    sharerAllowInput: false,
    sharerAllowClipboard: false,
    sharerOwnerBusy: false,
    pendingReqPeer: null,
    hostHudCollapsed: false,
    viewerHudCollapsed: false,

    // Viewer permissions (what PEER allows us while THEY share screen)
    peerSharingScreen: false,
    peerAllowInput: false,
    peerAllowClipboard: false,
    peerOwnerBusy: false,
    peerOwnerBusyTimer: null,
    viewerCapturingInput: false,

    lastMouseSentAt: 0,
    pendingMoveEv: null,
    moveRaf: null,
    lastClipboardTextFromPeer: null,
    lastClipboardSignature: '',

    // Incoming file batch assembly
    incomingBatch: null,
    isSendingFiles: false,

    // System audio nodes
    sysAudioSource: null,
    sysAudioGain: null,
    sysAudioTrack: null,
    sysAudioSourceKind: '',
    sysAudioMuted: false,
    wasapiSession: null
  };

  const $id = (id) => document.getElementById(id);
  const isLocalSharing = () => Boolean(window.CattyCallBridge ? window.CattyCallBridge.isScreenSharing() : window.isScreenSharing);
  const getLiveWs = () => (window.CattyCallBridge ? window.CattyCallBridge.getWs() : window.ws);
  const getCallPeer = () => (window.CattyCallBridge ? window.CattyCallBridge.getCallPeer() : window.currentCallWith);

  function showToast(msg, ms = 3200) {
    if (typeof window.showCallCompatToast === 'function') {
      window.showCallCompatToast(msg, false, ms);
    }
  }

  function sendPeerSignal(payload) {
    if (state.ctrlDc && state.ctrlDc.readyState === 'open') {
      try {
        state.ctrlDc.send(JSON.stringify(payload));
        return true;
      } catch (_e) {}
    }
    const peer = getCallPeer();
    if (!peer) return false;
    const pkt = {
      type: 'call_remote_signal',
      to: peer,
      payload
    };
    if (window.CattyCallBridge && typeof window.CattyCallBridge.sendWs === 'function') {
      return Boolean(window.CattyCallBridge.sendWs(pkt));
    }
    const sock = getLiveWs();
    if (sock && sock.readyState === 1) {
      try {
        sock.send(JSON.stringify(pkt));
        return true;
      } catch (_e) {}
    }
    return false;
  }

  function sendMouseDc(payload) {
    const dc = (state.mouseDc && state.mouseDc.readyState === 'open')
      ? state.mouseDc
      : (state.ctrlDc && state.ctrlDc.readyState === 'open' ? state.ctrlDc : null);
    if (!dc) return false;
    try {
      dc.send(JSON.stringify(payload));
      return true;
    } catch (_e) {
      return false;
    }
  }

  async function waitForBufferSpace(dc) {
    if (!dc || dc.readyState !== 'open') throw new Error('Канал связи закрыт');
    if (dc.bufferedAmount <= MAX_BUFFERED) return;
    await new Promise((resolve, reject) => {
      const timer = setInterval(() => {
        if (!dc || dc.readyState !== 'open') {
          clearInterval(timer);
          reject(new Error('Канал связи закрыт'));
        } else if (dc.bufferedAmount <= MAX_BUFFERED / 2) {
          clearInterval(timer);
          resolve();
        }
      }, 15);
    });
  }

  function setStatusHudProgress(text) {
    const el = $id('rc-transfer-status');
    if (!el) return;
    if (!text) {
      el.style.display = 'none';
      el.textContent = '';
    } else {
      el.style.display = 'block';
      el.textContent = text;
    }
  }

  function syncOwnerGuard() {
    localAgent.sendWs({ t: 'rc_guard', active: Boolean(isLocalSharing() && state.sharerAllowInput) });
  }

  function setPeerOwnerBusy(busy, durationMs = 1100) {
    clearTimeout(state.peerOwnerBusyTimer);
    state.peerOwnerBusyTimer = null;
    state.peerOwnerBusy = Boolean(busy);
    if (state.peerOwnerBusy) {
      const waitMs = Math.max(600, Math.min(5000, Number(durationMs || 1100) + 350));
      state.peerOwnerBusyTimer = setTimeout(() => {
        state.peerOwnerBusy = false;
        state.peerOwnerBusyTimer = null;
        updateHuds();
      }, waitMs);
    }
    updateHuds();
  }

  function broadcastShareState() {
    const active = isLocalSharing();
    syncOwnerGuard();
    sendPeerSignal({
      t: 'rc_share_state',
      sharing: active,
      allowInput: active && state.sharerAllowInput,
      allowClipboard: active && state.sharerAllowClipboard,
      ownerBusy: Boolean(active && state.sharerAllowInput && state.sharerOwnerBusy),
      hasAgent: localAgent.available
    });
    updateHuds();
  }

  function updateHuds() {
    const isSharing = isLocalSharing();
    const shareHud = $id('share-host-hud');
    if (shareHud) {
      shareHud.style.display = isSharing ? 'flex' : 'none';
      shareHud.classList.toggle('collapsed', Boolean(state.hostHudCollapsed));
      const colBtn = $id('sh-hud-collapse-btn');
      if (colBtn) {
        colBtn.textContent = state.hostHudCollapsed ? '🎛️' : '▾';
        colBtn.title = state.hostHudCollapsed ? 'Развернуть панель управления показом' : 'Свернуть в мини-кнопку';
      }
      const inBtn = $id('sh-toggle-input');
      if (inBtn) {
        inBtn.classList.toggle('active', state.sharerAllowInput);
        inBtn.textContent = state.sharerAllowInput ? '🖱️ Мышь/Клава: Вкл' : '🖱️ Мышь/Клава: Выкл';
      }
      const cbBtn = $id('sh-toggle-clip');
      if (cbBtn) {
        cbBtn.classList.toggle('active', state.sharerAllowClipboard);
        cbBtn.textContent = state.sharerAllowClipboard ? '📋 Буфер/Файлы: Вкл' : '📋 Буфер/Файлы: Выкл';
      }
      const auBtn = $id('sh-toggle-audio');
      if (auBtn) {
        if (state.sysAudioTrack) {
          auBtn.style.display = 'inline-flex';
          auBtn.classList.toggle('active', !state.sysAudioMuted);
          auBtn.textContent = state.sysAudioMuted ? '🔇 Звук ПК: Выкл' : '🔊 Звук ПК: Вкл';
        } else {
          auBtn.style.display = 'none';
        }
      }
      const revokeBtn = $id('sh-revoke-all');
      if (revokeBtn) {
        revokeBtn.style.display = (state.sharerAllowInput || state.sharerAllowClipboard) ? 'inline-flex' : 'none';
      }
    }

    const viewerHud = $id('rc-viewer-hud');
    const modal = $id('call-modal');
    const rv = $id('remote-video');
    const hasRemoteVideo = rv && rv.style.display !== 'none' && rv.srcObject;
    const showViewerHud = Boolean(!isSharing && state.peerSharingScreen && hasRemoteVideo);

    if (viewerHud) {
      viewerHud.style.display = showViewerHud ? 'flex' : 'none';
      viewerHud.classList.toggle('collapsed', Boolean(state.viewerHudCollapsed));
      const colVBtn = $id('rc-hud-collapse-btn');
      if (colVBtn) {
        colVBtn.textContent = state.viewerHudCollapsed ? '🎛️' : '▾';
        colVBtn.title = state.viewerHudCollapsed ? 'Развернуть панель экрана' : 'Свернуть в мини-кнопку';
      }
      const reqBtn = $id('rc-req-btn');
      const ctrlBtn = $id('rc-toggle-ctrl-btn');
      const pasteBtn = $id('rc-paste-to-peer-btn');
      const pullBtn = $id('rc-pull-from-peer-btn');

      if (reqBtn) {
        reqBtn.style.display = (!state.peerAllowInput && !state.peerAllowClipboard) ? 'inline-flex' : 'none';
      }
      if (ctrlBtn) {
        ctrlBtn.style.display = state.peerAllowInput ? 'inline-flex' : 'none';
        ctrlBtn.classList.toggle('active', state.viewerCapturingInput && !state.peerOwnerBusy);
        ctrlBtn.textContent = state.peerOwnerBusy
          ? '✋ Владелец за ПК'
          : (state.viewerCapturingInput ? '🖱️ Управление: Вкл' : '🖱️ Управлять экраном');
      }
      if (pasteBtn) {
        pasteBtn.style.display = state.peerAllowClipboard ? 'inline-flex' : 'none';
      }
      if (pullBtn) {
        pullBtn.style.display = state.peerAllowClipboard ? 'inline-flex' : 'none';
      }
    }

    if (!state.peerAllowInput || !showViewerHud) {
      state.viewerCapturingInput = false;
      state.peerOwnerBusy = false;
      clearTimeout(state.peerOwnerBusyTimer);
      state.peerOwnerBusyTimer = null;
    }
    const ownerBusyVisible = Boolean(showViewerHud && state.peerAllowInput && state.peerOwnerBusy);
    const busyOverlay = $id('rc-owner-busy-overlay');
    if (busyOverlay) {
      busyOverlay.style.display = ownerBusyVisible ? 'flex' : 'none';
    }
    if (modal) {
      modal.classList.toggle('rc-controlling', Boolean(showViewerHud && state.viewerCapturingInput));
      modal.classList.toggle('rc-owner-busy', ownerBusyVisible);
    }
    if (rv) {
      rv.classList.toggle('rc-interactive', Boolean(showViewerHud && state.viewerCapturingInput && !ownerBusyVisible));
      rv.classList.toggle('rc-owner-busy', ownerBusyVisible);
    }
    if (typeof window.updateCallFullscreenButtonVisibility === 'function') {
      window.updateCallFullscreenButtonVisibility();
    }
  }

  function mapVideoCoords(clientX, clientY) {
    const rv = $id('remote-video');
    if (!rv) return null;
    const rect = rv.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const vw = rv.videoWidth || 16;
    const vh = rv.videoHeight || 9;
    const videoRatio = vw / vh;
    const boxRatio = rect.width / rect.height;
    let rw, rh, ox, oy;
    if (boxRatio > videoRatio) {
      rh = rect.height;
      rw = rh * videoRatio;
      ox = (rect.width - rw) / 2;
      oy = 0;
    } else {
      rw = rect.width;
      rh = rw / videoRatio;
      ox = 0;
      oy = (rect.height - rh) / 2;
    }
    const nx = (clientX - rect.left - ox) / rw;
    const ny = (clientY - rect.top - oy) / rh;
    return {
      x: Math.max(0, Math.min(1, nx)),
      y: Math.max(0, Math.min(1, ny)),
      inside: nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1
    };
  }

  async function sendLocalClipboardToPeer(autoPaste = true) {
    if (!state.peerAllowClipboard) {
      showToast('Собеседник не разрешил доступ к буферу обмена и файлам');
      return false;
    }
    if (!state.ctrlDc || state.ctrlDc.readyState !== 'open') {
      showToast('P2P-канал ещё подключается...');
      return false;
    }
    if (state.isSendingFiles) {
      showToast('Дождитесь завершения текущей передачи файлов');
      return false;
    }

    try {
      const clip = await localAgent.readClipboard();
      if (!clip || clip.kind === 'empty') {
        if (clip && clip.note) showToast(clip.note);
        else if (!autoPaste) showToast('Ваш буфер обмена пуст');
        return false;
      }

      if (clip.kind === 'text') {
        if (autoPaste && clip.text === state.lastClipboardTextFromPeer) {
          return false; // Let remote paste its own clipboard
        }
        sendPeerSignal({ t: 'rc_clip_text', text: clip.text, autoPaste: Boolean(autoPaste) });
        showToast(autoPaste ? '📋 Текст вставлен на экран друга' : '📋 Текст отправлен в буфер друга', 2000);
        return true;
      }

      if (clip.kind === 'image' && clip.data_b64) {
        sendPeerSignal({ t: 'rc_clip_image', data_b64: clip.data_b64, autoPaste: Boolean(autoPaste) });
        showToast(autoPaste ? '🖼️ Картинка вставлена на экран друга' : '🖼️ Картинка отправлена в буфер друга', 2200);
        return true;
      }

      if (clip.kind === 'files' && Array.isArray(clip.files) && clip.files.length > 0) {
        state.isSendingFiles = true;
        const batchId = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        sendPeerSignal({
          t: 'rc_file_batch_start',
          batchId,
          totalFiles: clip.files.length,
          autoPaste: Boolean(autoPaste)
        });
        for (let fi = 0; fi < clip.files.length; fi++) {
          const f = clip.files[fi];
          const buf = await localAgent.readClipboardFileBytes(f.token);
          const totalChunks = Math.max(1, Math.ceil(buf.byteLength / CHUNK_SIZE));
          await waitForBufferSpace(state.ctrlDc);
          state.ctrlDc.send(JSON.stringify({
            t: 'rc_file_start',
            batchId,
            fileIdx: fi,
            name: f.name,
            size: buf.byteLength,
            totalChunks
          }));
          for (let offset = 0, ci = 0; offset < buf.byteLength || (buf.byteLength === 0 && ci === 0); offset += CHUNK_SIZE, ci++) {
            await waitForBufferSpace(state.ctrlDc);
            const slice = buf.slice(offset, offset + CHUNK_SIZE);
            state.ctrlDc.send(slice);
            if (ci % 8 === 0 || offset + CHUNK_SIZE >= buf.byteLength) {
              const pct = buf.byteLength > 0 ? Math.min(100, Math.round(((offset + slice.byteLength) / buf.byteLength) * 100)) : 100;
              setStatusHudProgress(`📤 ${f.name} (${fi + 1}/${clip.files.length}): ${pct}%`);
            }
          }
          await waitForBufferSpace(state.ctrlDc);
          state.ctrlDc.send(JSON.stringify({ t: 'rc_file_end', batchId, fileIdx: fi }));
        }
        await waitForBufferSpace(state.ctrlDc);
        state.ctrlDc.send(JSON.stringify({ t: 'rc_file_batch_commit', batchId, autoPaste: Boolean(autoPaste) }));
        setStatusHudProgress('');
        showToast(autoPaste ? `📁 Вставлено файлов: ${clip.files.length}` : `📁 Отправлено в буфер друга: ${clip.files.length} файл(ов)`);
        return true;
      }
    } catch (e) {
      setStatusHudProgress('');
      showToast(`Ошибка буфера: ${e.message || e}`);
    } finally {
      state.isSendingFiles = false;
    }
    return false;
  }

  async function sendFileListToPeer(fileList, autoPaste = true) {
    if (!state.peerAllowClipboard) {
      showToast('Собеседник не разрешил приём файлов');
      return;
    }
    if (!state.ctrlDc || state.ctrlDc.readyState !== 'open') {
      showToast('P2P-канал ещё не готов');
      return;
    }
    const files = Array.from(fileList || []).filter(f => f && f.size <= 100 * 1024 * 1024);
    if (!files.length) {
      showToast('Выберите файлы размером до 100 МБ');
      return;
    }
    if (state.isSendingFiles) return;
    state.isSendingFiles = true;
    try {
      const batchId = `drop_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      sendPeerSignal({ t: 'rc_file_batch_start', batchId, totalFiles: files.length, autoPaste: Boolean(autoPaste) });
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi];
        const buf = await f.arrayBuffer();
        const totalChunks = Math.max(1, Math.ceil(buf.byteLength / CHUNK_SIZE));
        await waitForBufferSpace(state.ctrlDc);
        state.ctrlDc.send(JSON.stringify({ t: 'rc_file_start', batchId, fileIdx: fi, name: f.name, size: buf.byteLength, totalChunks }));
        for (let offset = 0, ci = 0; offset < buf.byteLength || (buf.byteLength === 0 && ci === 0); offset += CHUNK_SIZE, ci++) {
          await waitForBufferSpace(state.ctrlDc);
          const slice = buf.slice(offset, offset + CHUNK_SIZE);
          state.ctrlDc.send(slice);
          if (ci % 8 === 0 || offset + CHUNK_SIZE >= buf.byteLength) {
            const pct = buf.byteLength > 0 ? Math.min(100, Math.round(((offset + slice.byteLength) / buf.byteLength) * 100)) : 100;
            setStatusHudProgress(`📤 ${f.name}: ${pct}%`);
          }
        }
        await waitForBufferSpace(state.ctrlDc);
        state.ctrlDc.send(JSON.stringify({ t: 'rc_file_end', batchId, fileIdx: fi }));
      }
      await waitForBufferSpace(state.ctrlDc);
      state.ctrlDc.send(JSON.stringify({ t: 'rc_file_batch_commit', batchId, autoPaste: Boolean(autoPaste) }));
      setStatusHudProgress('');
      showToast(`📁 Передано файлов: ${files.length}`);
    } catch (e) {
      setStatusHudProgress('');
      showToast(`Ошибка передачи файла: ${e.message || e}`);
    } finally {
      state.isSendingFiles = false;
    }
  }

  async function handleIncomingClipboardPacket(msg) {
    if (!isLocalSharing() || !state.sharerAllowClipboard) return;
    try {
      if (msg.t === 'rc_clip_text') {
        await localAgent.writeClipboardText(msg.text || '', Boolean(msg.autoPaste));
        showToast('📋 Собеседник вставил текст из буфера', 1800);
      } else if (msg.t === 'rc_clip_image' && msg.data_b64) {
        await localAgent.writeClipboardImage(msg.data_b64, Boolean(msg.autoPaste));
        showToast('🖼️ Собеседник вставил изображение из буфера', 2000);
      }
    } catch (e) {
      showToast(`Ошибка записи в буфер: ${e.message || e}`);
    }
  }

  async function handleIncomingFileControl(msg) {
    // Allowed only if we are sharing with clipboard permission OR we explicitly pulled from peer
    const sharingNow = isLocalSharing();
    const allowedAsSharer = Boolean(sharingNow && state.sharerAllowClipboard);
    const allowedAsViewer = Boolean(state.peerAllowClipboard && !sharingNow);
    if (!allowedAsSharer && !allowedAsViewer) return;

    if (msg.t === 'rc_file_batch_start') {
      state.incomingBatch = {
        batchId: msg.batchId,
        totalFiles: msg.totalFiles || 1,
        autoPaste: Boolean(msg.autoPaste),
        savedPaths: [],
        currentFile: null
      };
      setStatusHudProgress('📥 Приём файлов в буфер...');
    } else if (msg.t === 'rc_file_start' && state.incomingBatch && state.incomingBatch.batchId === msg.batchId) {
      state.incomingBatch.currentFile = {
        name: msg.name || 'file.bin',
        size: Number(msg.size || 0),
        received: 0,
        chunks: []
      };
    } else if (msg.t === 'rc_file_end' && state.incomingBatch && state.incomingBatch.currentFile) {
      const cf = state.incomingBatch.currentFile;
      state.incomingBatch.currentFile = null;
      const blob = new Blob(cf.chunks);
      const buf = await blob.arrayBuffer();
      const up = await localAgent.uploadClipboardFile(state.incomingBatch.batchId, cf.name, buf);
      if (up && up.path) {
        state.incomingBatch.savedPaths.push(up.path);
      }
    } else if (msg.t === 'rc_file_batch_commit' && state.incomingBatch && state.incomingBatch.batchId === msg.batchId) {
      const batch = state.incomingBatch;
      state.incomingBatch = null;
      setStatusHudProgress('');
      if (batch.savedPaths.length > 0) {
        await localAgent.commitClipboardFiles(batch.batchId, batch.savedPaths, allowedAsSharer && batch.autoPaste);
        showToast(`📁 В буфер обмена добавлено файлов: ${batch.savedPaths.length}`);
      }
    }
  }

  function handleIncomingBinary(buf) {
    const sharingNow = isLocalSharing();
    const allowedAsSharer = Boolean(sharingNow && state.sharerAllowClipboard);
    const allowedAsViewer = Boolean(state.peerAllowClipboard && !sharingNow);
    if ((!allowedAsSharer && !allowedAsViewer) || !state.incomingBatch || !state.incomingBatch.currentFile) return;
    const cf = state.incomingBatch.currentFile;
    const nextSize = cf.received + (buf.byteLength || 0);
    if (nextSize > 100 * 1024 * 1024) {
      state.incomingBatch = null;
      setStatusHudProgress('');
      showToast('Входящий файл превышает лимит 100 МБ и отменён', 3000);
      return;
    }
    cf.chunks.push(buf);
    cf.received = nextSize;
    const pct = cf.size > 0 ? Math.min(100, Math.round((cf.received / cf.size) * 100)) : 100;
    setStatusHudProgress(`📥 ${cf.name}: ${pct}%`);
  }

  async function handlePeerPulledClipboard(textOnly = false) {
    if (!isLocalSharing() || !state.sharerAllowClipboard) return;
    try {
      const clip = await localAgent.readClipboard();
      if (!clip || clip.kind === 'empty') {
        if (!textOnly) sendPeerSignal({ t: 'rc_pull_empty' });
        return;
      }
      if (clip.kind === 'text') {
        sendPeerSignal({ t: 'rc_pull_text', text: clip.text, quiet: Boolean(textOnly) });
      } else if (textOnly) {
        return;
      } else if (clip.kind === 'image' && clip.data_b64) {
        sendPeerSignal({ t: 'rc_pull_image', data_b64: clip.data_b64 });
      } else if (clip.kind === 'files' && Array.isArray(clip.files) && clip.files.length) {
        if (!state.ctrlDc || state.ctrlDc.readyState !== 'open') return;
        const batchId = `pull_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        sendPeerSignal({ t: 'rc_file_batch_start', batchId, totalFiles: clip.files.length, autoPaste: false });
        for (let fi = 0; fi < clip.files.length; fi++) {
          const f = clip.files[fi];
          const buf = await localAgent.readClipboardFileBytes(f.token);
          await waitForBufferSpace(state.ctrlDc);
          state.ctrlDc.send(JSON.stringify({ t: 'rc_file_start', batchId, fileIdx: fi, name: f.name, size: buf.byteLength }));
          for (let offset = 0; offset < buf.byteLength || (buf.byteLength === 0 && offset === 0); offset += CHUNK_SIZE) {
            await waitForBufferSpace(state.ctrlDc);
            state.ctrlDc.send(buf.slice(offset, offset + CHUNK_SIZE));
            if (buf.byteLength === 0) break;
          }
          await waitForBufferSpace(state.ctrlDc);
          state.ctrlDc.send(JSON.stringify({ t: 'rc_file_end', batchId, fileIdx: fi }));
        }
        await waitForBufferSpace(state.ctrlDc);
        state.ctrlDc.send(JSON.stringify({ t: 'rc_file_batch_commit', batchId, autoPaste: false }));
      }
    } catch (e) {
      if (!textOnly) showToast(`Ошибка чтения буфера: ${e.message || e}`);
    }
  }

  function handleRemoteMessage(raw) {
    if (raw instanceof ArrayBuffer || raw instanceof Blob) {
      if (raw instanceof Blob) {
        raw.arrayBuffer().then(handleIncomingBinary).catch(() => {});
      } else {
        handleIncomingBinary(raw);
      }
      return;
    }
    let msg;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_e) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    switch (msg.t) {
      case 'm':
      case 'k':
        if (isLocalSharing() && state.sharerAllowInput && !state.sharerOwnerBusy) {
          localAgent.sendWs(msg);
        }
        break;
      case 'paste':
        if (isLocalSharing() && state.sharerAllowInput && !state.sharerOwnerBusy) {
          localAgent.sendWs({ t: 'paste' });
        }
        break;
      case 'rel':
        if (isLocalSharing()) localAgent.sendWs({ t: 'rel' });
        break;
      case 'rc_owner_busy':
        if (state.peerSharingScreen && state.peerAllowInput) {
          setPeerOwnerBusy(Boolean(msg.busy), Number(msg.duration_ms || 2800));
        }
        break;
      case 'rc_share_state': {
        const prevInput = state.peerAllowInput;
        state.peerSharingScreen = Boolean(msg.sharing);
        state.peerAllowInput = Boolean(msg.sharing && msg.allowInput);
        state.peerAllowClipboard = Boolean(msg.sharing && msg.allowClipboard);
        if (!state.peerAllowInput) {
          state.viewerCapturingInput = false;
          setPeerOwnerBusy(false, 0);
        } else {
          if (typeof msg.ownerBusy === 'boolean') {
            setPeerOwnerBusy(msg.ownerBusy, 2800);
          }
          if (!prevInput && state.peerAllowInput) {
            state.viewerCapturingInput = true;
            const rv = $id('remote-video');
            if (rv) try { rv.focus({ preventScroll: true }); } catch (_e) {}
            showToast('🖱️ Собеседник разрешил управление — мышь и клавиатура активны', 2500);
          }
        }
        updateHuds();
        break;
      }
      case 'rc_req_control':
        if (isLocalSharing()) {
          showConsentPrompt(getCallPeer());
        }
        break;
      case 'rc_clip_text':
      case 'rc_clip_image':
        handleIncomingClipboardPacket(msg);
        break;
      case 'rc_file_batch_start':
      case 'rc_file_start':
      case 'rc_file_end':
      case 'rc_file_batch_commit':
        handleIncomingFileControl(msg).catch((err) => {
          setStatusHudProgress('');
          showToast(`Ошибка файла: ${err.message || err}`);
        });
        break;
      case 'rc_pull_request':
        handlePeerPulledClipboard(Boolean(msg.textOnly));
        break;
      case 'rc_pull_text':
        if (state.lastClipboardTextFromPeer !== msg.text || !msg.quiet) {
          state.lastClipboardTextFromPeer = msg.text || '';
          localAgent.writeClipboardText(msg.text || '', false).then(() => {
            if (!msg.quiet) showToast('📋 Текст из буфера друга скопирован к вам', 2200);
          }).catch(() => {});
        }
        break;
      case 'rc_pull_image':
        if (msg.data_b64) {
          localAgent.writeClipboardImage(msg.data_b64, false).then(() => {
            showToast('🖼️ Картинка из буфера друга скопирована к вам', 2200);
          }).catch(() => {});
        }
        break;
      case 'rc_pull_empty':
        showToast('Буфер обмена у друга пуст', 2000);
        break;
    }
  }

  function showConsentPrompt(peerName) {
    const modal = $id('rc-consent-modal');
    if (!modal) return;
    const disp = typeof window.getDisplayName === 'function' ? window.getDisplayName(peerName) : (peerName || 'Собеседник');
    const lbl = $id('rc-consent-desc');
    if (lbl) lbl.textContent = `${disp} запрашивает управление вашим ПК во время демонстрации экрана:`;
    const cIn = $id('rc-consent-input');
    const cCb = $id('rc-consent-clip');
    if (cIn) cIn.checked = true;
    if (cCb) cCb.checked = true;
    modal.style.display = 'flex';
  }

  function resolveConsentPrompt(allow) {
    const modal = $id('rc-consent-modal');
    if (modal) modal.style.display = 'none';
    if (!isLocalSharing()) return;
    if (allow) {
      const cIn = $id('rc-consent-input');
      const cCb = $id('rc-consent-clip');
      state.sharerAllowInput = Boolean(cIn && cIn.checked);
      state.sharerAllowClipboard = Boolean(cCb && cCb.checked);
      if (!localAgent.available && (state.sharerAllowInput || state.sharerAllowClipboard)) {
        showToast('Для управления ПК откройте Catty через программу Catty.exe', 4000);
      }
    }
    broadcastShareState();
  }

  function attachDataChannel(dc) {
    if (!dc) return;
    if (dc.label === 'catty_mouse') {
      state.mouseDc = dc;
    } else {
      state.ctrlDc = dc;
      dc.binaryType = 'arraybuffer';
    }
    dc.onopen = () => {
      if (isLocalSharing()) broadcastShareState();
    };
    dc.onmessage = (ev) => handleRemoteMessage(ev.data);
    dc.onclose = () => {
      if (dc === state.ctrlDc) state.ctrlDc = null;
      if (dc === state.mouseDc) state.mouseDc = null;
      if (isLocalSharing()) localAgent.sendWs({ t: 'rel' });
    };
  }

  function setupPeerChannels(pc) {
    if (!pc || typeof pc.createDataChannel !== 'function') return;
    try {
      const ctrl = pc.createDataChannel('catty_ctrl', { ordered: true });
      attachDataChannel(ctrl);
      const mouse = pc.createDataChannel('catty_mouse', { ordered: false, maxRetransmits: 0 });
      attachDataChannel(mouse);
    } catch (_e) {}
  }

  // Event listeners on #remote-video and window for capturing viewer mouse & keyboard
  function bindViewerInputEvents() {
    const rv = $id('remote-video');
    if (!rv || rv._cattyRcBound) return;
    rv._cattyRcBound = true;
    rv.tabIndex = 0;

    rv.addEventListener('dblclick', (e) => {
      if (!state.viewerCapturingInput && typeof window.toggleCallFullscreen === 'function') {
        e.stopPropagation();
        window.toggleCallFullscreen();
      }
    });

    rv.addEventListener('mousemove', (e) => {
      if (!state.viewerCapturingInput || !state.peerAllowInput || state.peerOwnerBusy) return;
      const coords = mapVideoCoords(e.clientX, e.clientY);
      if (!coords) return;
      const now = performance.now();
      if (now - state.lastMouseSentAt >= MOUSE_THROTTLE_MS) {
        state.lastMouseSentAt = now;
        sendMouseDc({ t: 'm', action: 'move', x: coords.x, y: coords.y });
      } else {
        state.pendingMoveEv = coords;
        if (!state.moveRaf) {
          state.moveRaf = requestAnimationFrame(() => {
            state.moveRaf = null;
            if (state.pendingMoveEv && state.viewerCapturingInput && !state.peerOwnerBusy) {
              state.lastMouseSentAt = performance.now();
              sendMouseDc({ t: 'm', action: 'move', x: state.pendingMoveEv.x, y: state.pendingMoveEv.y });
              state.pendingMoveEv = null;
            }
          });
        }
      }
    });

    rv.addEventListener('mousedown', (e) => {
      if (!state.viewerCapturingInput || !state.peerAllowInput || state.peerOwnerBusy) return;
      const coords = mapVideoCoords(e.clientX, e.clientY);
      if (!coords || !coords.inside) return;
      e.preventDefault();
      e.stopPropagation();
      try { rv.focus({ preventScroll: true }); } catch (_e) {}
      sendMouseDc({ t: 'm', action: 'down', button: e.button, x: coords.x, y: coords.y });
    });

    rv.addEventListener('mouseup', (e) => {
      if (!state.viewerCapturingInput || !state.peerAllowInput || state.peerOwnerBusy) return;
      const coords = mapVideoCoords(e.clientX, e.clientY);
      if (!coords) return;
      e.preventDefault();
      e.stopPropagation();
      sendMouseDc({ t: 'm', action: 'up', button: e.button, x: coords.x, y: coords.y });
    });

    rv.addEventListener('contextmenu', (e) => {
      if (state.viewerCapturingInput && state.peerAllowInput) {
        e.preventDefault();
        e.stopPropagation();
      }
    });

    rv.addEventListener('wheel', (e) => {
      if (!state.viewerCapturingInput || !state.peerAllowInput || state.peerOwnerBusy) return;
      const coords = mapVideoCoords(e.clientX, e.clientY);
      if (!coords || !coords.inside) return;
      e.preventDefault();
      e.stopPropagation();
      sendMouseDc({ t: 'm', action: 'wheel', dx: e.deltaX, dy: e.deltaY, x: coords.x, y: coords.y });
    }, { passive: false });

    rv.addEventListener('dragover', (e) => {
      if (state.peerSharingScreen && state.peerAllowClipboard) {
        e.preventDefault();
      }
    });

    rv.addEventListener('drop', (e) => {
      if (state.peerSharingScreen && state.peerAllowClipboard && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        e.preventDefault();
        e.stopPropagation();
        sendFileListToPeer(e.dataTransfer.files, true);
      }
    });

    window.addEventListener('keydown', (e) => {
      if (!state.viewerCapturingInput || !state.peerAllowInput) return;
      const activeEl = document.activeElement;
      const activeTag = (activeEl && activeEl.tagName || '').toUpperCase();
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT' || (activeEl && activeEl.isContentEditable)) return;

      // Emergency release hotkey: Ctrl + Alt + Shift
      if (e.ctrlKey && e.altKey && e.shiftKey) {
        e.preventDefault();
        state.viewerCapturingInput = false;
        sendPeerSignal({ t: 'rel' });
        updateHuds();
        showToast('Управление экраном приостановлено', 1800);
        return;
      }

      if (state.peerOwnerBusy) return;

      e.preventDefault();
      e.stopPropagation();

      // Intercept Ctrl+V / Shift+Insert when clipboard sync is enabled
      const isPaste = ((e.ctrlKey && !e.altKey && e.code === 'KeyV') || (e.shiftKey && e.code === 'Insert'));
      if (isPaste && state.peerAllowClipboard && !e.repeat) {
        sendLocalClipboardToPeer(true).then((sent) => {
          if (!sent && state.peerAllowInput && !state.peerOwnerBusy) {
            sendPeerSignal({ t: 'paste' });
          }
        });
        return;
      }

      if (e.repeat && (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta')) return;
      sendPeerSignal({
        t: 'k',
        action: 'down',
        code: e.code || '',
        key: e.key || '',
        ctrl: Boolean(e.ctrlKey),
        alt: Boolean(e.altKey),
        meta: Boolean(e.metaKey),
        shift: Boolean(e.shiftKey)
      });

      // Pull small text shortly after Ctrl+C if clipboard sync is enabled
      if (e.ctrlKey && !e.altKey && e.code === 'KeyC' && !e.repeat && state.peerAllowClipboard) {
        setTimeout(() => {
          if (state.viewerCapturingInput && state.peerAllowClipboard) {
            sendPeerSignal({ t: 'rc_pull_request', textOnly: true });
          }
        }, 280);
      }
    }, true);

    window.addEventListener('keyup', (e) => {
      if (!state.viewerCapturingInput || !state.peerAllowInput || state.peerOwnerBusy) return;
      const activeTag = (document.activeElement && document.activeElement.tagName || '').toUpperCase();
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
      e.preventDefault();
      e.stopPropagation();
      sendPeerSignal({
        t: 'k',
        action: 'up',
        code: e.code || '',
        key: e.key || '',
        ctrl: Boolean(e.ctrlKey),
        alt: Boolean(e.altKey),
        meta: Boolean(e.metaKey),
        shift: Boolean(e.shiftKey)
      });
    }, true);

    window.addEventListener('blur', () => {
      if (state.viewerCapturingInput) {
        sendPeerSignal({ t: 'rel' });
      }
    });
  }

  function stopWasapiScreenAudio() {
    const sess = state.wasapiSession;
    state.wasapiSession = null;
    if (!sess) return;
    try {
      if (sess.ws && sess.ws.readyState === 1) {
        try { sess.ws.send('stop'); } catch (_e) {}
      }
      if (sess.ws) sess.ws.close();
    } catch (_e) {}
    try { if (sess.workletNode) sess.workletNode.disconnect(); } catch (_e) {}
    try { if (sess.destNode) sess.destNode.disconnect(); } catch (_e) {}
    try { if (sess.track) sess.track.stop(); } catch (_e) {}
    try { if (sess.ctx && sess.ctx.state !== 'closed') sess.ctx.close(); } catch (_e) {}
  }

  async function startWasapiScreenAudio(mode = 'auto') {
    if (!agentCfg) return null;
    stopWasapiScreenAudio();

    const ver = encodeURIComponent(window.CATTY_ASSET_VERSION || window.CATTY_APP_VERSION || '2.6.3');
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error('AudioContext недоступен');

    let ctx;
    try {
      ctx = new Ctx({ sampleRate: 48000, latencyHint: 'interactive' });
    } catch (_e) {
      ctx = new Ctx({ latencyHint: 'interactive' });
    }
    let workletNode = null;
    let track = null;
    let destNode = null;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (!ctx.audioWorklet) {
        throw new Error('AudioWorklet недоступен');
      }
      await ctx.audioWorklet.addModule(`/static/wasapi-worklet.js?v=${ver}`);

      workletNode = new AudioWorkletNode(ctx, 'catty-wasapi-source', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2]
      });
      destNode = ctx.createMediaStreamDestination();
      try {
        destNode.channelCount = 2;
        destNode.channelCountMode = 'explicit';
        destNode.channelInterpretation = 'speakers';
      } catch (_e) {}
      workletNode.connect(destNode);

      track = destNode.stream.getAudioTracks()[0] || null;
      if (!track) {
        throw new Error('Не удалось создать аудиодорожку WASAPI');
      }
      try { track.contentHint = 'music'; } catch (_e) {}
    } catch (initErr) {
      try { if (workletNode) workletNode.disconnect(); } catch (_e) {}
      try { if (track) track.stop(); } catch (_e) {}
      try { if (ctx && ctx.state !== 'closed') ctx.close(); } catch (_e) {}
      throw initErr;
    }

    const wsUrl = `${agentCfg.wsBase}${agentCfg.prefix}/audio_stream?token=${encodeURIComponent(agentCfg.token)}&mode=${encodeURIComponent(mode || 'auto')}`;
    const sock = new WebSocket(wsUrl);
    sock.binaryType = 'arraybuffer';

    const sess = {
      ws: sock,
      ctx,
      workletNode,
      destNode,
      track,
      stream: destNode.stream,
      captureMode: ''
    };
    state.wasapiSession = sess;

    try {
      const startInfo = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Таймаут запуска WASAPI-захвата')), 5000);
        sock.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            try {
              const j = JSON.parse(ev.data);
              if (j.t === 'started') {
                clearTimeout(timer);
                resolve(j);
              } else if (j.t === 'error') {
                clearTimeout(timer);
                reject(new Error(j.error || 'WASAPI error'));
              }
            } catch (_e) {}
          } else if (ev.data instanceof ArrayBuffer) {
            try { workletNode.port.postMessage(ev.data, [ev.data]); } catch (_e) {}
          }
        };
        sock.onerror = () => {
          clearTimeout(timer);
          reject(new Error('Ошибка подключения к аудио-агенту WASAPI'));
        };
        sock.onclose = (ev) => {
          clearTimeout(timer);
          if (!sess.captureMode) {
            reject(new Error(`Аудио-агент закрыл соединение (${ev.code || 0})`));
          }
        };
      });

      sess.captureMode = startInfo.mode || 'loopback';
      sock.onmessage = (ev) => {
        if (ev.data instanceof ArrayBuffer) {
          try {
            workletNode.port.postMessage(ev.data, [ev.data]);
          } catch (_e) {}
        }
      };
      sock.onclose = () => {
        if (state.wasapiSession === sess) {
          stopWasapiScreenAudio();
        }
      };
      return {
        track,
        stream: destNode.stream,
        captureMode: sess.captureMode,
        stop: () => {
          if (state.wasapiSession === sess) stopWasapiScreenAudio();
        }
      };
    } catch (err) {
      if (state.wasapiSession === sess) stopWasapiScreenAudio();
      else {
        try { sock.close(); } catch (_e) {}
        try { workletNode.disconnect(); } catch (_e) {}
        try { track.stop(); } catch (_e) {}
        try { ctx.close(); } catch (_e) {}
      }
      throw err;
    }
  }

  function attachSystemAudioToMix(track, opts = {}) {
    const keepWasapi = Boolean(opts && opts.keepWasapi);
    detachSystemAudioFromMix({ keepWasapi });
    if (!track) return false;
    try {
      try { track.contentHint = 'music'; } catch (_e) {}
      const sourceKind = (opts && opts.sourceKind) || (state.wasapiSession && state.wasapiSession.track === track ? 'wasapi' : 'browser_pure');
      state.sysAudioSourceKind = sourceKind;
      if (sourceKind !== 'wasapi' && typeof track.applyConstraints === 'function') {
        const aecOn = opts && typeof opts.aecOn === 'boolean'
          ? opts.aecOn
          : (typeof window.getScreenAudioEchoCancelPref === 'function' ? window.getScreenAudioEchoCancelPref() : false);
        track.applyConstraints({
          echoCancellation: Boolean(aecOn),
          noiseSuppression: false,
          autoGainControl: false
        }).catch(() => {});
      }
      state.sysAudioMuted = false;
      track.enabled = true;
      state.sysAudioTrack = track;
      state.sharerAudio = true;
      track.onended = () => detachSystemAudioFromMix();
      updateHuds();
      return true;
    } catch (_e) {
      return false;
    }
  }

  function detachSystemAudioFromMix(opts = {}) {
    if (!(opts && opts.keepWasapi)) {
      stopWasapiScreenAudio();
    }
    if (state.sysAudioSource) {
      try { state.sysAudioSource.disconnect(); } catch (_e) {}
      state.sysAudioSource = null;
    }
    if (state.sysAudioGain) {
      try { state.sysAudioGain.disconnect(); } catch (_e) {}
      state.sysAudioGain = null;
    }
    if (state.sysAudioTrack) {
      try { state.sysAudioTrack.onended = null; state.sysAudioTrack.stop(); } catch (_e) {}
      state.sysAudioTrack = null;
    }
    state.sysAudioSourceKind = '';
    state.sharerAudio = false;
    state.sysAudioMuted = false;
    if (typeof window.clearDedicatedSystemAudioSenders === 'function') {
      try { window.clearDedicatedSystemAudioSenders(); } catch (_e) {}
    }
    updateHuds();
  }

  function toggleSystemAudioMute() {
    if (!state.sysAudioTrack) return;
    state.sysAudioMuted = !state.sysAudioMuted;
    state.sysAudioTrack.enabled = !state.sysAudioMuted;
    updateHuds();
  }

  function resetAllState() {
    detachSystemAudioFromMix();
    state.sharerAudio = false;
    state.sharerAllowInput = false;
    state.sharerAllowClipboard = false;
    state.sharerOwnerBusy = false;
    state.hostHudCollapsed = false;
    state.viewerHudCollapsed = false;
    state.peerSharingScreen = false;
    state.peerAllowInput = false;
    state.peerAllowClipboard = false;
    state.peerOwnerBusy = false;
    clearTimeout(state.peerOwnerBusyTimer);
    state.peerOwnerBusyTimer = null;
    state.viewerCapturingInput = false;
    state.incomingBatch = null;
    state.isSendingFiles = false;
    state.lastClipboardTextFromPeer = null;
    setStatusHudProgress('');
    localAgent.sendWs({ t: 'rc_guard', active: false });
    localAgent.sendWs({ t: 'rel' });
    const cm = $id('rc-consent-modal');
    if (cm) cm.style.display = 'none';
    updateHuds();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindViewerInputEvents);
  } else {
    bindViewerInputEvents();
  }

  window.CattyRemote = {
    state,
    localAgent,
    setupPeerChannels,
    attachDataChannel,
    hasDataChannels: () => Boolean(
      (state.ctrlDc && state.ctrlDc.readyState !== 'closed') ||
      (state.mouseDc && state.mouseDc.readyState !== 'closed')
    ),
    handleWsRemoteSignal: (payload) => handleRemoteMessage(payload),
    broadcastShareState,
    startWasapiScreenAudio,
    stopWasapiScreenAudio,
    attachSystemAudioToMix,
    detachSystemAudioFromMix,
    toggleSystemAudioMute,
    toggleHudCollapsed: (which) => {
      if (which === 'host') state.hostHudCollapsed = !state.hostHudCollapsed;
      else state.viewerHudCollapsed = !state.viewerHudCollapsed;
      updateHuds();
    },
    setHudsCollapsedForFullscreen: (collapsed) => {
      state.hostHudCollapsed = Boolean(collapsed);
      state.viewerHudCollapsed = Boolean(collapsed);
      updateHuds();
    },
    toggleSharerInput: () => {
      if (!isLocalSharing()) return;
      state.sharerAllowInput = !state.sharerAllowInput;
      if (!state.sharerAllowInput) {
        state.sharerOwnerBusy = false;
        localAgent.sendWs({ t: 'rel' });
      }
      broadcastShareState();
    },
    toggleSharerClipboard: () => {
      if (!isLocalSharing()) return;
      state.sharerAllowClipboard = !state.sharerAllowClipboard;
      broadcastShareState();
    },
    revokeAllSharerPerms: () => {
      state.sharerAllowInput = false;
      state.sharerAllowClipboard = false;
      state.sharerOwnerBusy = false;
      localAgent.sendWs({ t: 'rel' });
      broadcastShareState();
      showToast('Удалённое управление и буфер отключены', 2000);
    },
    requestRemoteControl: () => {
      if (!state.peerSharingScreen) return;
      sendPeerSignal({ t: 'rc_req_control' });
      showToast('Запрос на управление отправлен...', 2200);
    },
    toggleViewerCapture: () => {
      if (!state.peerSharingScreen || !state.peerAllowInput) return;
      state.viewerCapturingInput = !state.viewerCapturingInput;
      if (!state.viewerCapturingInput) sendPeerSignal({ t: 'rel' });
      else {
        const rv = $id('remote-video');
        if (rv) try { rv.focus({ preventScroll: true }); } catch (_e) {}
      }
      updateHuds();
    },
    pasteLocalClipboardToPeer: () => sendLocalClipboardToPeer(true),
    pullPeerClipboard: () => {
      if (!state.peerAllowClipboard) return;
      sendPeerSignal({ t: 'rc_pull_request' });
    },
    resolveConsentPrompt,
    onRemoteScreenState: (isScreen) => {
      state.peerSharingScreen = Boolean(isScreen);
      if (!isScreen) {
        state.peerAllowInput = false;
        state.peerAllowClipboard = false;
        state.peerOwnerBusy = false;
        clearTimeout(state.peerOwnerBusyTimer);
        state.peerOwnerBusyTimer = null;
        state.viewerCapturingInput = false;
        state.viewerHudCollapsed = false;
      }
      updateHuds();
    },
    onLocalScreenShareStopped: () => {
      detachSystemAudioFromMix();
      state.sharerAllowInput = false;
      state.sharerAllowClipboard = false;
      state.sharerOwnerBusy = false;
      state.hostHudCollapsed = false;
      localAgent.sendWs({ t: 'rc_guard', active: false });
      localAgent.sendWs({ t: 'rel' });
      broadcastShareState();
    },
    resetAllState,
    updateHuds
  };
})();
