// Catty Messenger v2.7.0 — Приветствие бета-тестера и вкладка «🐞 Ошибки» в Настройках

(function () {
  "use strict";

  const CATTY_SUPPORT_LINKS = {
    githubIssues: "https://github.com/simbulichka201220202024-cyber/Catty-Messenger/issues/new",
  };

  function _betaSeenKey() {
    return "catty_v27_beta_welcome_seen";
  }

  function _buildSafeReportTemplate() {
    const ver = window.CATTY_APP_VERSION || "2.7.0";
    const ua = (navigator.platform || navigator.userAgent || "unknown").slice(0, 60);
    const hostInfo = window.CATTY_HOST_INFO || {};
    const mode = hostInfo.role === "host" ? "Хост" : "Клиент";
    return [
      `Catty Messenger v${ver} (Beta) — Отчёт об ошибке`,
      `ОС/платформа: ${ua}`,
      `Режим: ${mode} (сеть: Radmin / VPS — подчеркнуть)`,
      ``,
      `Что произошло:`,
      `1. `,
      `2. `,
      ``,
      `Ожидаемое поведение:`,
      ``,
      `(Личные переписки, IP, токены и пароли НЕ прикладывайте!)`,
    ].join("\n");
  }

  function renderSupportTab() {
    const host = document.getElementById("settings-support-body");
    if (!host) return;
    host.innerHTML = "";

    const infoCard = document.createElement("div");
    infoCard.className = "settings-card";
    const t = document.createElement("div");
    t.className = "settings-card-title";
    const sp = document.createElement("span");
    sp.textContent = "🐞 Сообщить об ошибке (Beta)";
    const ver = document.createElement("span");
    ver.style.fontSize = "12px";
    ver.style.color = "var(--accent)";
    ver.textContent = `v${window.CATTY_APP_VERSION || "2.7.0"} Pre-release`;
    t.append(sp, ver);

    const sub = document.createElement("div");
    sub.className = "settings-card-sub";
    sub.textContent =
      "Выберите удобный способ ниже — и при желании приложите готовый шаблон отчёта.";

    const btnRow = document.createElement("div");
    btnRow.className = "v27-support-btn-row";

    // GitHub Issues (единственный безопасный публичный канал связи)
    const gh = document.createElement("a");
    gh.className = "v27-support-link";
    gh.href = CATTY_SUPPORT_LINKS.githubIssues;
    gh.target = "_blank";
    gh.rel = "noopener noreferrer";
    gh.textContent = "🐙 GitHub Issues — нажмите, чтобы перейти";
    btnRow.appendChild(gh);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "create-group-btn";
    copyBtn.textContent = "📋 Скопировать шаблон отчёта";
    const statusEl = document.createElement("div");
    statusEl.style.fontSize = "12px";
    statusEl.style.color = "var(--text-muted)";
    copyBtn.onclick = () => {
      const txt = _buildSafeReportTemplate();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(txt)
          .then(() => {
            statusEl.textContent = "✅ Шаблон скопирован (без паролей, токенов, IP и переписок).";
          })
          .catch(() => {
            statusEl.textContent = "Скопируйте текст из поля ниже.";
          });
      }
    };

    const preview = document.createElement("textarea");
    preview.readOnly = true;
    preview.rows = 6;
    preview.className = "studio-input";
    preview.style.fontFamily = "monospace";
    preview.style.fontSize = "11.5px";
    preview.value = _buildSafeReportTemplate();

    infoCard.append(t, sub, btnRow, copyBtn, statusEl, preview);
    host.appendChild(infoCard);

    const checkCard = document.createElement("div");
    checkCard.className = "settings-card";
    const ct = document.createElement("div");
    ct.className = "settings-card-title";
    ct.textContent = "🧪 Что особенно важно проверить в бете 2.7.0";
    const cs = document.createElement("div");
    cs.className = "settings-card-sub";
    cs.textContent =
      "1) Headless VPS-режим (--server) и раздел «Мои серверы», если у вас есть свой сервер. " +
      "2) Читаемость кириллицы в шрифтах (Minecraft Soft / Mono). " +
      "3) Плавность работы интерактивного снега с сугробами и живых тем («Тёплый камин», «Подсветка»).";
    checkCard.append(ct, cs);
    host.appendChild(checkCard);
  }

  function showBetaWelcomeModal(force) {
    if (!force) {
      try {
        if (localStorage.getItem(_betaSeenKey()) === "1") return;
      } catch (e) {}
    }
    if (document.getElementById("v27-beta-modal")) {
      document.getElementById("v27-beta-modal").style.display = "flex";
      return;
    }

    const modal = document.createElement("div");
    modal.id = "v27-beta-modal";
    modal.style.display = "flex";

    const card = document.createElement("div");
    card.className = "v27-beta-card";

    const h = document.createElement("h3");
    h.style.fontSize = "19px";
    h.style.fontWeight = "800";
    h.textContent = "🧪 Бета-тест Catty v2.7.0";

    const p = document.createElement("div");
    p.style.fontSize = "13.5px";
    p.style.lineHeight = "1.5";
    p.style.color = "var(--text-secondary)";
    p.textContent =
      "Привет! Ты участвуешь в бета-тесте новой версии 2.7.0. Будем рады, если ты поможешь нам в разработке!";

    const list = document.createElement("div");
    list.className = "v27-beta-list";
    [
      "• VPS-режим (--server) и раздел «Мои серверы», если есть свой сервер.",
      "• Пиксельные шрифты с кириллицей (🎨 Темы и обои → Шрифты).",
      "• Праздничный снег с сугробиками, «Тёплый камин» и новогодние рингтоны.",
    ].forEach((line) => {
      const d = document.createElement("div");
      d.textContent = line;
      list.appendChild(d);
    });

    const hint = document.createElement("div");
    hint.style.fontSize = "12px";
    hint.style.color = "var(--text-muted)";
    hint.textContent = "Если найдёшь баг — зайди в ⚙️ Настройки → 🐞 Ошибки.";

    const chkRow = document.createElement("label");
    chkRow.style.display = "flex";
    chkRow.style.alignItems = "center";
    chkRow.style.gap = "8px";
    chkRow.style.fontSize = "12.5px";
    chkRow.style.color = "var(--text-secondary)";
    chkRow.style.cursor = "pointer";
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = true;
    const chkTxt = document.createElement("span");
    chkTxt.textContent = "Больше не показывать это сообщение";
    chkRow.append(chk, chkTxt);

    const btns = document.createElement("div");
    btns.style.display = "flex";
    btns.style.gap = "8px";
    btns.style.justifyContent = "flex-end";
    btns.style.flexWrap = "wrap";

    const closeModal = () => {
      if (chk.checked) {
        try {
          localStorage.setItem(_betaSeenKey(), "1");
        } catch (e) {}
      }
      modal.style.display = "none";
    };

    const bugBtn = document.createElement("button");
    bugBtn.type = "button";
    bugBtn.className = "create-group-btn";
    bugBtn.textContent = "🐞 Ошибки и фидбек";
    bugBtn.onclick = () => {
      closeModal();
      if (typeof openSettingsModal === "function") openSettingsModal("support");
    };

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "v27-pill-btn active";
    okBtn.textContent = "Понял, поехали!";
    okBtn.onclick = closeModal;

    btns.append(bugBtn, okBtn);
    card.append(h, p, list, hint, chkRow, btns);
    modal.appendChild(card);
    modal.onclick = (ev) => {
      if (ev.target === modal) closeModal();
    };
    document.body.appendChild(modal);
  }

  // Добавляем поддержку 6-й вкладки `support` в switchSettingsTab
  const _origSwitchSettingsTab = typeof switchSettingsTab === "function" ? switchSettingsTab : null;
  if (_origSwitchSettingsTab) {
    window.switchSettingsTab = function (tab, subtab = null) {
      if (tab === "support") {
        if (typeof stopHotkeyCapture === "function") stopHotkeyCapture();
        if (typeof stopSettingsMicTest === "function") stopSettingsMicTest();
        if (typeof settingsTab !== "undefined") settingsTab = "support";
        document.querySelectorAll(".settings-top-tab").forEach((b) => {
          b.classList.toggle("active", b.dataset.tab === "support");
        });
        ["account", "notifications", "data", "keys", "security", "support"].forEach((t) => {
          const p = document.getElementById(`settings-panel-${t}`);
          if (p) p.style.display = t === "support" ? "flex" : "none";
        });
        renderSupportTab();
        return;
      }
      const sp = document.getElementById("settings-panel-support");
      if (sp) sp.style.display = "none";
      return _origSwitchSettingsTab.call(this, tab, subtab);
    };
  }

  window.v27ShowBetaWelcome = showBetaWelcomeModal;
  window.v27RenderSupportTab = renderSupportTab;
  window.CATTY_SUPPORT_LINKS = CATTY_SUPPORT_LINKS;

  // Не показываем бета-модалку в отдельном окне звонка
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      if (!window.IS_CALL_WINDOW) setTimeout(() => showBetaWelcomeModal(false), 900);
    });
  } else if (!window.IS_CALL_WINDOW) {
    setTimeout(() => showBetaWelcomeModal(false), 900);
  }
})();
