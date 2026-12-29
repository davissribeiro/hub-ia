/* ==========================================================================
   Hub IA — Aplicação Web + Integração Android WebView + GitHub Releases Sync
   ========================================================================== */

(() => {
  const REMOTE_CATALOG_URL =
    "https://raw.githubusercontent.com/davissribeiro/hub-ia/main/www/apps.json";
  const REMOTE_ASSETS_BASE =
    "https://raw.githubusercontent.com/davissribeiro/hub-ia/main/www/";
  const CACHE_KEY_CATALOG = "hub_ia_catalog_cache_v1";
  const CACHE_KEY_RELEASES = "hub_ia_releases_cache_v1";
  const CACHE_KEY_THEME = "hub_ia_theme_v1";
  const RELEASE_TTL_MS = 30 * 60 * 1000; // 30 minutos

  const state = {
    catalog: null,
    apps: [],
    releases: loadJsonStorage(CACHE_KEY_RELEASES, {}),
    activeCategory: "Todos",
    searchQuery: "",
    activeAppId: null,
    sourceLabel: "Catálogo local",
    isOffline: false,
    syncing: false,
    installs: {},
  };

  // DOM References
  const el = {
    topbar: document.getElementById("topbar"),
    btnBack: document.getElementById("btnBack"),
    brandLink: document.getElementById("brandLink"),
    brandName: document.getElementById("brandName"),
    topbarDetailTitle: document.getElementById("topbarDetailTitle"),
    searchWrap: document.getElementById("searchWrap"),
    mobileSearchRow: document.getElementById("mobileSearchRow"),
    searchInput: document.getElementById("searchInput"),
    mobileSearchInput: document.getElementById("mobileSearchInput"),
    btnClearSearch: document.getElementById("btnClearSearch"),
    btnClearMobileSearch: document.getElementById("btnClearMobileSearch"),
    btnSync: document.getElementById("btnSync"),
    btnShareTop: document.getElementById("btnShareTop"),
    btnTheme: document.getElementById("btnTheme"),
    homeView: document.getElementById("homeView"),
    detailView: document.getElementById("detailView"),
    hubTitle: document.getElementById("hubTitle"),
    hubSubtitle: document.getElementById("hubSubtitle"),
    syncStatus: document.getElementById("syncStatus"),
    syncStatusText: document.getElementById("syncStatusText"),
    btnDownloadHubApk: document.getElementById("btnDownloadHubApk"),
    btnDownloadHubApkLabel: document.getElementById("btnDownloadHubApkLabel"),
    demoNotice: document.getElementById("demoNotice"),
    categoryChips: document.getElementById("categoryChips"),
    appsGrid: document.getElementById("appsGrid"),
    emptyState: document.getElementById("emptyState"),
    btnResetFilters: document.getElementById("btnResetFilters"),
    footerCount: document.getElementById("footerCount"),
    footerRepoLink: document.getElementById("footerRepoLink"),
    metaThemeColor: document.getElementById("metaThemeColor"),
    toast: document.getElementById("toast"),
  };

  let toastTimer = null;

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */

  function loadJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJsonStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    if (!url || typeof url !== "string") return "";
    try {
      const parsed = new URL(url, window.location.href);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.href;
      }
      return "";
    } catch {
      return "";
    }
  }

  function formatDatePt(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
      if (Number.isNaN(d.getTime())) return iso;
      return new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }).format(d);
    } catch {
      return iso;
    }
  }

  function formatDateCompactPt(iso) {
    if (!iso) return "—";
    try {
      const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
      if (Number.isNaN(d.getTime())) return iso;
      const day = String(d.getDate()).padStart(2, "0");
      const mon = new Intl.DateTimeFormat("pt-BR", { month: "short" })
        .format(d)
        .replace(".", "");
      return `${day} ${mon}`;
    } catch {
      return iso;
    }
  }

  function formatVersionLabel(ver) {
    const clean = String(ver || "").trim().replace(/^app-/i, "");
    if (!clean) return "—";
    if (/^v\d/i.test(clean)) return `v${clean.slice(1)}`;
    return /^\d/.test(clean) ? `v${clean}` : clean;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "";
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(1).replace(".", ",")} MB`;
    const kb = Math.max(1, Math.round(bytes / 1024));
    return `${kb} KB`;
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || "#01875F").replace("#", "");
    if (clean.length !== 6) return `rgba(1, 135, 95, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function showToast(message) {
    el.toast.textContent = message;
    el.toast.classList.add("visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove("visible");
    }, 2900);
  }

  function isAndroidApp() {
    return typeof window.AndroidBridge !== "undefined" && window.AndroidBridge !== null;
  }

  function getSelfPackageName() {
    if (isAndroidApp() && typeof window.AndroidBridge.getSelfPackageName === "function") {
      try {
        return String(window.AndroidBridge.getSelfPackageName() || "").trim();
      } catch {
        return "";
      }
    }
    return "";
  }

  function parseVersionParts(ver) {
    if (!ver) return null;
    const cleaned = String(ver).trim().replace(/^app-/i, "").replace(/^v/i, "");
    const match = cleaned.match(/(\d+(?:\.\d+)*)/);
    if (!match) return null;
    return match[1].split(".").map((n) => parseInt(n, 10) || 0);
  }

  // Retorna -1 se a < b, 0 se igual, 1 se a > b, ou null se não comparável
  function compareVersions(a, b) {
    const pa = parseVersionParts(a);
    const pb = parseVersionParts(b);
    if (!pa || !pb) return null;
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const av = pa[i] ?? 0;
      const bv = pb[i] ?? 0;
      if (av < bv) return -1;
      if (av > bv) return 1;
    }
    return 0;
  }

  function getAppInstallState(app) {
    const pkg = (app && app.packageName ? String(app.packageName) : "").trim();
    if (!pkg || !isAndroidApp() || typeof window.AndroidBridge.getInstalledAppInfo !== "function") {
      return { checked: false, installed: false, outdated: false, versionName: "", isSelf: false };
    }
    try {
      const raw = window.AndroidBridge.getInstalledAppInfo(pkg);
      const info = raw ? JSON.parse(raw) : null;
      if (!info || !info.installed) {
        return { checked: true, installed: false, outdated: false, versionName: "", isSelf: false };
      }
      const installedVer = String(info.versionName || "").trim();
      const hasApk = Boolean(safeUrl(app.apkUrl));
      const cmp = compareVersions(installedVer, app.version);
      const outdated = hasApk && cmp === -1;
      const isSelf = pkg === getSelfPackageName();
      return {
        checked: true,
        installed: true,
        outdated,
        versionName: installedVer,
        versionCode: info.versionCode || 0,
        isSelf,
      };
    } catch {
      return { checked: false, installed: false, outdated: false, versionName: "", isSelf: false };
    }
  }

  function openInstalledApp(packageName) {
    if (!packageName || !isAndroidApp() || typeof window.AndroidBridge.openApp !== "function") {
      return;
    }
    const ok = window.AndroidBridge.openApp(String(packageName).trim());
    if (!ok) {
      showToast("Não foi possível abrir o aplicativo");
    }
  }

  function openExternalLink(url) {
    const valid = safeUrl(url);
    if (!valid) return;
    if (isAndroidApp() && typeof window.AndroidBridge.openExternal === "function") {
      window.AndroidBridge.openExternal(valid);
    } else {
      window.open(valid, "_blank", "noopener,noreferrer");
    }
  }

  function isInstallActive(appId) {
    const info = state.installs[appId];
    return Boolean(
      info &&
        (info.status === "downloading" ||
          info.status === "preparing" ||
          info.status === "confirming")
    );
  }

  function formatInstallStatusText(info) {
    if (!info) return { label: "Baixando...", meta: "", pct: 0, indeterminate: true };
    if (info.status === "preparing") {
      return {
        label: info.message || "Preparando instalação...",
        meta: "",
        pct: 100,
        indeterminate: true,
      };
    }
    if (info.status === "confirming") {
      return {
        label: info.message || "Confirme na tela do Android...",
        meta: "",
        pct: 100,
        indeterminate: false,
      };
    }
    const hasTotal = info.totalBytes > 0;
    const pct = hasTotal ? Math.min(100, Math.max(0, info.progress || 0)) : 0;
    let meta = "";
    if (hasTotal) {
      meta = `${pct}% · ${formatBytes(info.downloadedBytes)} / ${formatBytes(info.totalBytes)}`;
    } else if (info.downloadedBytes > 0) {
      meta = formatBytes(info.downloadedBytes);
    }
    return {
      label: info.message || "Baixando...",
      meta,
      pct,
      indeterminate: !hasTotal,
    };
  }

  function renderInstallProgressHtml(appId) {
    const info = state.installs[appId];
    if (!isInstallActive(appId)) return "";
    const { label, meta, pct, indeterminate } = formatInstallStatusText(info);
    return `
      <div class="install-progress-card" id="installProgressCard" data-app-id="${escapeHtml(appId)}">
        <div class="install-progress-top">
          <span class="install-progress-label" id="installProgressLabel">${escapeHtml(label)}</span>
          <span class="install-progress-meta" id="installProgressMeta">${escapeHtml(meta)}</span>
        </div>
        <div class="install-progress-track">
          <div
            class="install-progress-fill ${indeterminate ? "indeterminate" : ""}"
            id="installProgressFill"
            style="width: ${indeterminate ? 42 : pct}%;"
          ></div>
        </div>
        ${
          info.status === "downloading"
            ? `<button type="button" class="install-cancel-btn" id="btnCancelApkInstall">Cancelar</button>`
            : ""
        }
      </div>
    `;
  }

  function updateInstallProgressDom(appId) {
    if (state.activeAppId !== appId) return;
    const card = document.getElementById("installProgressCard");
    if (!card || card.dataset.appId !== appId) {
      renderDetailView(appId, true);
      return;
    }
    const info = state.installs[appId];
    if (!isInstallActive(appId)) {
      renderDetailView(appId, true);
      return;
    }
    const { label, meta, pct, indeterminate } = formatInstallStatusText(info);
    const labelEl = document.getElementById("installProgressLabel");
    const metaEl = document.getElementById("installProgressMeta");
    const fillEl = document.getElementById("installProgressFill");
    const cancelBtn = document.getElementById("btnCancelApkInstall");
    if (labelEl) labelEl.textContent = label;
    if (metaEl) metaEl.textContent = meta;
    if (fillEl) {
      fillEl.classList.toggle("indeterminate", indeterminate);
      fillEl.style.width = `${indeterminate ? 42 : pct}%`;
    }
    if (cancelBtn && info.status !== "downloading") {
      cancelBtn.remove();
    }
  }

  function downloadApkFile(url, appName, version, appId) {
    const valid = safeUrl(url);
    if (!valid) return;
    const cleanName = (appName || "app")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const cleanVer = (version || "latest").replace(/[^a-zA-Z0-9._-]/g, "");
    const filename = `${cleanName}-${cleanVer}.apk`;

    if (isAndroidApp() && typeof window.AndroidBridge.installApk === "function") {
      window.AndroidBridge.installApk(valid, filename, appId || cleanName, appName || "app");
      return;
    }

    if (isAndroidApp() && typeof window.AndroidBridge.downloadApk === "function") {
      window.AndroidBridge.downloadApk(valid, filename);
      showToast("Iniciando download do APK...");
    } else {
      showToast("Iniciando download do APK...");
      // Navegação direta evita aba/overlay em branco no Brave Android
      window.location.assign(valid);
    }
  }

  async function shareCurrentApp(app) {
    const shareUrl = app.websiteUrl || app.releasesUrl || app.apkUrl || window.location.href;
    const text = `${app.name} — ${app.summary}`;
    if (isAndroidApp() && typeof window.AndroidBridge.share === "function") {
      window.AndroidBridge.share(app.name, text, shareUrl);
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: app.name, text, url: shareUrl });
        return;
      } catch {
        // User cancelled or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(`${app.name}: ${shareUrl}`);
      showToast("Link copiado para a área de transferência");
    } catch {
      showToast("Não foi possível copiar o link");
    }
  }

  function renderMarkdownLite(md) {
    if (!md) return "";
    const lines = String(md).split(/\r?\n/);
    const parts = [];
    let inList = false;

    const inlineFormat = (text) =>
      escapeHtml(text)
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (inList) {
          parts.push("</ul>");
          inList = false;
        }
        continue;
      }
      if (/^#{1,4}\s+/.test(line)) {
        if (inList) {
          parts.push("</ul>");
          inList = false;
        }
        parts.push(`<h4>${inlineFormat(line.replace(/^#{1,4}\s+/, ""))}</h4>`);
      } else if (/^[-*•]\s+/.test(line)) {
        if (!inList) {
          parts.push("<ul>");
          inList = true;
        }
        parts.push(`<li>${inlineFormat(line.replace(/^[-*•]\s+/, ""))}</li>`);
      } else {
        if (inList) {
          parts.push("</ul>");
          inList = false;
        }
        parts.push(`<p>${inlineFormat(line)}</p>`);
      }
    }
    if (inList) parts.push("</ul>");
    return parts.join("");
  }

  /* ------------------------------------------------------------------------
     Theme Management
     ------------------------------------------------------------------------ */

  function getPreferredTheme() {
    const saved = localStorage.getItem(CACHE_KEY_THEME);
    if (saved === "dark" || saved === "light") return saved;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }

  function applyTheme(theme) {
    const isDark = theme === "dark";
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    localStorage.setItem(CACHE_KEY_THEME, isDark ? "dark" : "light");
    if (el.metaThemeColor) {
      el.metaThemeColor.setAttribute("content", isDark ? "#131416" : "#FFFFFF");
    }
    if (isAndroidApp() && typeof window.AndroidBridge.setTheme === "function") {
      try {
        window.AndroidBridge.setTheme(isDark);
      } catch {
        // Ignore bridge mismatch
      }
    }
  }

  /* ------------------------------------------------------------------------
     Catalog Loading & GitHub Releases Sync
     ------------------------------------------------------------------------ */

  async function fetchJsonWithTimeout(url, timeoutMs = 6000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadLocalCatalog() {
    try {
      return await fetchJsonWithTimeout("./apps.json", 4000);
    } catch {
      return loadJsonStorage(CACHE_KEY_CATALOG, null);
    }
  }

  async function loadCatalog(forceRemote = false) {
    // 1. Carrega local imediatamente para abertura instantânea no WebView
    if (!state.catalog) {
      const local = await loadLocalCatalog();
      if (local) {
        applyCatalog(local, "Catálogo local");
      }
    }

    // 2. Tenta atualizar remotamente direto do GitHub para refletir novos apps sem reinstalar o APK
    const isHttpLocalhost =
      location.hostname === "localhost" || location.hostname === "127.0.0.1";
    const shouldTryRemote = forceRemote || !isHttpLocalhost;

    if (shouldTryRemote) {
      setSyncStatus("Sincronizando...", false, true);
      try {
        const remote = await fetchJsonWithTimeout(
          forceRemote ? `${REMOTE_CATALOG_URL}?t=${Date.now()}` : REMOTE_CATALOG_URL,
          6500
        );
        if (remote && Array.isArray(remote.apps)) {
          saveJsonStorage(CACHE_KEY_CATALOG, remote);
          applyCatalog(remote, "Sincronizado com GitHub");
          state.isOffline = false;
        }
      } catch {
        if (state.catalog) {
          state.isOffline = true;
          updateSyncLabel();
        }
      }
    }

    // 3. Sincroniza releases para apps que tenham "githubRepo" configurado
    await syncGitHubReleases(forceRemote);
  }

  function applyCatalog(catalog, sourceLabel) {
    state.catalog = catalog;
    state.sourceLabel = sourceLabel;
    state.apps = (catalog.apps || []).map((app) => mergeWithRelease(app));

    const hub = catalog.hub || {};
    if (hub.name) {
      el.brandName.textContent = hub.name;
      document.title = `${hub.name} — Meus Aplicativos`;
    }
    if (hub.subtitle) {
      el.hubSubtitle.textContent = hub.subtitle;
    }
    if (hub.repository) {
      el.footerRepoLink.href = `https://github.com/${hub.repository}`;
    }

    const hasExamples = state.apps.some((a) => a.isExample);
    el.demoNotice.classList.toggle("hidden", !hasExamples);
    el.footerCount.textContent = `${hub.name || "HubIA"} · ${state.apps.length} ${
      state.apps.length === 1 ? "app" : "apps"
    }`;

    renderCategoryChips();
    renderCurrentRoute();
    updateSyncLabel();
  }

  function mergeWithRelease(app) {
    const merged = { ...app, syncedRelease: false };
    const repo = (app.githubRepo || "").trim();
    if (!repo) return merged;

    const cached = state.releases[repo];
    if (!cached || !cached.data) return merged;

    const rel = cached.data;
    merged.syncedRelease = true;
    const cleanTag = String(rel.tag_name || "")
      .trim()
      .replace(/^app-/i, "")
      .replace(/^v/i, "");
    merged.version = cleanTag || merged.version;
    merged.releasesUrl = rel.html_url || `https://github.com/${repo}/releases`;
    if (rel.published_at) merged.updatedAt = rel.published_at;
    if (rel.body && rel.body.trim()) merged.releaseNotesMarkdown = rel.body;

    // Encontra o primeiro asset .apk na release
    if (Array.isArray(rel.assets)) {
      const apkAsset = rel.assets.find(
        (asset) =>
          typeof asset.name === "string" && asset.name.toLowerCase().endsWith(".apk")
      );
      if (apkAsset && apkAsset.browser_download_url) {
        merged.apkUrl = apkAsset.browser_download_url;
        merged.apkName = apkAsset.name;
        if (apkAsset.size) merged.size = formatBytes(apkAsset.size);
      }
    }

    return merged;
  }

  async function syncGitHubReleases(force = false) {
    const repos = [
      ...new Set(
        (state.catalog?.apps || [])
          .map((a) => (a.githubRepo || "").trim())
          .filter((r) => /^[^/\s]+\/[^/\s]+$/.test(r))
      ),
    ];

    if (repos.length === 0) {
      setSyncStatus(
        `${state.apps.length} ${state.apps.length === 1 ? "app" : "apps"} · ${state.sourceLabel}`,
        state.isOffline,
        false
      );
      return;
    }

    state.syncing = true;
    el.btnSync.classList.add("spinning");
    setSyncStatus("Verificando releases...", false, true);

    const now = Date.now();
    let updatedCount = 0;

    await Promise.all(
      repos.map(async (repo) => {
        const cached = state.releases[repo];
        if (!force && cached && now - cached.fetchedAt < RELEASE_TTL_MS) {
          return;
        }
        try {
          const data = await fetchJsonWithTimeout(
            `https://api.github.com/repos/${repo}/releases/latest`,
            6500
          );
          state.releases[repo] = { fetchedAt: now, data };
          updatedCount++;
        } catch {
          // Mantém cache ou dados estáticos do apps.json sem quebrar a interface
        }
      })
    );

    saveJsonStorage(CACHE_KEY_RELEASES, state.releases);
    state.apps = (state.catalog?.apps || []).map((app) => mergeWithRelease(app));
    state.syncing = false;
    el.btnSync.classList.remove("spinning");
    updateSyncLabel();
    renderCurrentRoute();

    if (force && updatedCount > 0) {
      showToast(`${updatedCount} ${updatedCount === 1 ? "release atualizada" : "releases atualizadas"}`);
    }
  }

  function setSyncStatus(text, isOffline, isSyncing) {
    el.syncStatusText.textContent = text;
    el.syncStatus.classList.toggle("offline", Boolean(isOffline));
    el.syncStatus.classList.toggle("syncing", Boolean(isSyncing));
  }

  function updateSyncLabel() {
    const syncedCount = state.apps.filter((a) => a.syncedRelease).length;
    const baseCount = `${state.apps.length} ${state.apps.length === 1 ? "app" : "apps"}`;
    if (syncedCount > 0) {
      setSyncStatus(`${baseCount} · ${syncedCount} sync GitHub`, state.isOffline, false);
    } else if (state.isOffline) {
      setSyncStatus(`${baseCount} · Modo local`, true, false);
    } else {
      setSyncStatus(`${baseCount} · ${state.sourceLabel}`, false, false);
    }
  }

  /* ------------------------------------------------------------------------
     Rendering: Home View
     ------------------------------------------------------------------------ */

  function getCategories() {
    if (state.catalog && Array.isArray(state.catalog.categories) && state.catalog.categories.length) {
      return state.catalog.categories;
    }
    const unique = new Set(state.apps.map((a) => a.category).filter(Boolean));
    return ["Todos", ...unique];
  }

  function renderCategoryChips() {
    const cats = getCategories();
    el.categoryChips.innerHTML = cats
      .map(
        (cat) => `
          <button
            type="button"
            class="chip ${cat === state.activeCategory ? "active" : ""}"
            data-category="${escapeHtml(cat)}"
          >${escapeHtml(cat)}</button>
        `
      )
      .join("");
  }

  function getFilteredApps() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.apps.filter((app) => {
      const catOk =
        state.activeCategory === "Todos" || app.category === state.activeCategory;
      if (!catOk) return false;
      if (!q) return true;
      const hay = `${app.name} ${app.shortTag || ""} ${app.category || ""} ${app.summary || ""}`
        .toLowerCase();
      return hay.includes(q);
    });
  }

  function renderAppsGrid() {
    const apps = getFilteredApps();
    if (apps.length === 0) {
      el.appsGrid.innerHTML = "";
      el.emptyState.classList.remove("hidden");
      return;
    }

    el.emptyState.classList.add("hidden");
    el.appsGrid.innerHTML = apps
      .map((app) => {
        const hasApk = Boolean(safeUrl(app.apkUrl));
        const installState = getAppInstallState(app);
        const versionBadge = app.version ? escapeHtml(formatVersionLabel(app.version)) : escapeHtml(app.category || "");
        const meta = app.shortTag || versionBadge;
        let badgeHtml = "";
        if (installState.installed && installState.outdated) {
          badgeHtml = `<span class="tile-badge-dot tile-badge-update" title="Atualização disponível">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 19V5"></path>
                <path d="m5 12 7-7 7 7"></path>
              </svg>
            </span>`;
        } else if (installState.installed) {
          badgeHtml = `<span class="tile-badge-dot tile-badge-installed" title="Instalado">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
            </span>`;
        } else if (hasApk) {
          badgeHtml = `<span class="tile-badge-dot" title="APK disponível">
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 5v14"></path>
                <path d="m19 12-7 7-7-7"></path>
              </svg>
            </span>`;
        }
        return `
          <a
            href="#/app/${encodeURIComponent(app.id)}"
            class="app-tile"
            role="listitem"
            data-app-id="${escapeHtml(app.id)}"
            aria-label="Abrir detalhes de ${escapeHtml(app.name)}"
          >
            <div class="app-tile-icon-wrap">
              <img
                src="${escapeHtml(app.icon)}"
                alt="${escapeHtml(app.name)}"
                class="app-tile-icon"
                loading="lazy"
                data-remote-icon="${escapeHtml(app.icon.startsWith("http") ? "" : REMOTE_ASSETS_BASE + app.icon)}"
                onerror="if(this.dataset.remoteIcon){this.onerror=null;this.src=this.dataset.remoteIcon;}"
              />
              ${badgeHtml}
            </div>
            <span class="app-tile-name">${escapeHtml(app.name)}</span>
            <span class="app-tile-meta">${escapeHtml(meta)}</span>
          </a>
        `;
      })
      .join("");
  }

  /* ------------------------------------------------------------------------
     Rendering: Detail View
     ------------------------------------------------------------------------ */

  function renderDetailView(appId, preserveScroll = false) {
    const app = state.apps.find((a) => a.id === appId);
    if (!app) {
      location.hash = "#/";
      return;
    }

    state.activeAppId = app.id;
    el.homeView.classList.add("hidden");
    el.detailView.classList.remove("hidden");

    // Topbar adapts to detail view
    el.btnBack.classList.remove("hidden");
    el.brandLink.classList.add("hidden");
    el.btnDownloadHubApk?.classList.add("hidden");
    el.topbarDetailTitle.textContent = app.name;
    el.topbarDetailTitle.classList.remove("hidden");
    el.searchWrap.classList.add("hidden");
    el.mobileSearchRow.classList.add("hidden");
    el.btnShareTop.style.display = "inline-flex";
    el.btnSync.style.display = "none";

    const apkUrl = safeUrl(app.apkUrl);
    const websiteUrl = safeUrl(app.websiteUrl);
    const releasesUrl =
      safeUrl(app.releasesUrl) ||
      (app.githubRepo ? `https://github.com/${app.githubRepo}/releases` : "");

    const accent = app.accentColor || "#0B6BD6";
    const tint = hexToRgba(accent, 0.14);

    const platformsLabel = Array.isArray(app.platforms) && app.platforms.length
      ? app.platforms.join(" · ")
      : "Web";

    const author = app.author || app.developer || "Davi Ribeiro";
    const statusText = app.status || "";
    const statusClass =
      statusText === "Estável"
        ? "pill-status-stable"
        : statusText === "Em testes"
        ? "pill-status-beta"
        : statusText === "Em desenvolvimento"
        ? "pill-status-dev"
        : "";

    const highlights = Array.isArray(app.highlights) ? app.highlights : [];
    const features = Array.isArray(app.features) ? app.features : [];
    const changelogHtml = app.releaseNotesMarkdown
      ? renderMarkdownLite(app.releaseNotesMarkdown)
      : Array.isArray(app.changelog) && app.changelog.length
      ? `<ul>${app.changelog.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
      : `<p>Sem notas de versão registradas.</p>`;

    const otherApps = state.apps.filter((a) => a.id !== app.id).slice(0, 6);
    const installState = getAppInstallState(app);
    const installActive = isInstallActive(app.id);
    const canOpenInstalled = installState.installed && !installState.isSelf;
    const showUpdateApk = Boolean(apkUrl && installState.installed && installState.outdated);
    const showDownloadApk = Boolean(apkUrl && !installState.installed);
    const repoOnlyUrl =
      !apkUrl && !websiteUrl && !releasesUrl ? safeUrl(app.repoUrl) : "";
    const hasAnyAction = Boolean(
      installActive || showDownloadApk || showUpdateApk || canOpenInstalled || websiteUrl || releasesUrl || repoOnlyUrl
    );

    let primarySlot = "";
    if (showUpdateApk) primarySlot = "update";
    else if (canOpenInstalled) primarySlot = "open";
    else if (showDownloadApk) primarySlot = "download";
    else if (websiteUrl) primarySlot = "site";
    else if (releasesUrl) primarySlot = "releases";
    else if (repoOnlyUrl) primarySlot = "repo";

    el.detailView.innerHTML = `
      <div class="detail-wrap">
        <div class="detail-hero">
          <img
            src="${escapeHtml(app.icon)}"
            alt="${escapeHtml(app.name)}"
            class="detail-icon"
            data-remote-icon="${escapeHtml(app.icon.startsWith("http") ? "" : REMOTE_ASSETS_BASE + app.icon)}"
            onerror="if(this.dataset.remoteIcon){this.onerror=null;this.src=this.dataset.remoteIcon;}"
          />
          <div class="detail-hero-info">
            <h1 class="detail-title">${escapeHtml(app.name)}</h1>
            <div class="detail-dev">${escapeHtml(author)}</div>
            <div class="detail-tags">
              <span class="pill">${escapeHtml(app.category || "IA")}</span>
              ${
                statusText
                  ? `<span class="pill ${statusClass}">${escapeHtml(statusText)}</span>`
                  : ""
              }
              ${
                installState.installed && installState.outdated
                  ? `<span class="pill pill-status-beta">Atualização disponível</span>`
                  : installState.installed
                  ? `<span class="pill pill-status-stable">Instalado</span>`
                  : ""
              }
              ${
                app.syncedRelease
                  ? `<span class="pill pill-sync">GitHub Sync</span>`
                  : ""
              }
              ${
                app.isExample
                  ? `<span class="pill pill-example">Exemplo</span>`
                  : ""
              }
            </div>
          </div>
        </div>

        <div class="metrics-strip">
          <div class="metric-item">
            <div class="metric-value">${escapeHtml(formatVersionLabel(app.version))}</div>
            <div class="metric-label">Versão</div>
          </div>
          <div class="metric-item">
            <div class="metric-value">${escapeHtml(app.size || "Web")}</div>
            <div class="metric-label">Tamanho</div>
          </div>
          <div class="metric-item">
            <div class="metric-value">${escapeHtml(platformsLabel)}</div>
            <div class="metric-label">Plataforma</div>
          </div>
          <div class="metric-item">
            <div class="metric-value">${escapeHtml(formatDateCompactPt(app.updatedAt))}</div>
            <div class="metric-label">Atualizado</div>
          </div>
        </div>

        ${
          hasAnyAction
            ? `<div class="detail-actions">
                ${
                  installActive
                    ? renderInstallProgressHtml(app.id)
                    : showUpdateApk
                    ? `<button type="button" class="btn btn-primary" id="btnDownloadApk">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                          <polyline points="17 8 12 3 7 8"></polyline>
                          <line x1="12" y1="3" x2="12" y2="15"></line>
                        </svg>
                        Atualizar
                      </button>`
                    : ""
                }

                ${
                  canOpenInstalled
                    ? `<button type="button" class="btn ${primarySlot === "open" ? "btn-primary" : "btn-secondary"}" id="btnOpenApp">
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                          <polyline points="15 3 21 3 21 9"></polyline>
                          <line x1="10" y1="14" x2="21" y2="3"></line>
                        </svg>
                        Abrir app
                      </button>`
                    : ""
                }

                ${
                  !installActive && showDownloadApk
                    ? `<button type="button" class="btn ${primarySlot === "download" ? "btn-primary" : "btn-secondary"}" id="btnDownloadApk">
                        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                          <polyline points="7 10 12 15 17 10"></polyline>
                          <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                        Baixar APK
                      </button>`
                    : ""
                }

                ${
                  websiteUrl
                    ? `<button type="button" class="btn ${primarySlot === "site" ? "btn-primary" : showUpdateApk && canOpenInstalled ? "btn-ghost" : "btn-secondary"}" id="btnOpenWebsite">
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <circle cx="12" cy="12" r="10"></circle>
                          <line x1="2" y1="12" x2="22" y2="12"></line>
                          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
                        </svg>
                        Abrir site
                      </button>`
                    : ""
                }

                ${
                  releasesUrl
                    ? `<button type="button" class="btn ${primarySlot === "releases" ? "btn-primary" : "btn-ghost"}" id="btnOpenReleases">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
                          <line x1="7" y1="7" x2="7.01" y2="7"></line>
                        </svg>
                        Releases
                      </button>`
                    : ""
                }

                ${
                  repoOnlyUrl
                    ? `<button type="button" class="btn btn-primary" id="btnOpenRepoOnly">
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"></path>
                        </svg>
                        Abrir repositório
                      </button>`
                    : ""
                }
              </div>
              ${
                app.note
                  ? `<div class="dev-only-note">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <path d="M12 16v-4M12 8h.01"></path>
                      </svg>
                      <span>${escapeHtml(app.note)}</span>
                    </div>`
                  : `<div style="height: 10px;"></div>`
              }`
            : `<div class="dev-only-note">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <path d="M12 16v-4M12 8h.01"></path>
                </svg>
                <span>${escapeHtml(app.note || "Projeto em fase de estudo local (sem repositório ou APK público ainda).")}</span>
              </div>`
        }

        ${
          highlights.length
            ? `<div class="preview-carousel" aria-label="Destaques do aplicativo">
                ${highlights
                  .map(
                    (h) => `
                      <div class="preview-card" style="--card-tint: ${tint}; --card-accent: ${escapeHtml(accent)};">
                        <h3>${escapeHtml(h.title)}</h3>
                        <p>${escapeHtml(h.subtitle)}</p>
                      </div>
                    `
                  )
                  .join("")}
              </div>`
            : ""
        }

        <div class="detail-section">
          <h2 class="section-title">Sobre este app</h2>
          <p class="detail-description">${escapeHtml(app.description || app.summary || "")}</p>
          ${
            features.length
              ? `<ul class="feature-list">
                  ${features
                    .map(
                      (feat) => `
                        <li>
                          <span class="feature-check">
                            <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                              <polyline points="20 6 9 17 4 12"></polyline>
                            </svg>
                          </span>
                          <span>${escapeHtml(feat)}</span>
                        </li>
                      `
                    )
                    .join("")}
                </ul>`
              : ""
          }
        </div>

        <div class="detail-section">
          <h2 class="section-title">
            <span>Novidades</span>
            <span class="pill">${escapeHtml(formatVersionLabel(app.version))}</span>
          </h2>
          <div class="release-notes">${changelogHtml}</div>
        </div>

        <div class="detail-section">
          <h2 class="section-title">Informações</h2>
          <div class="info-grid">
            <div class="info-row">
              <span class="info-label">Autor</span>
              <span class="info-value">${escapeHtml(author)}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Estado do projeto</span>
              <span class="info-value">${escapeHtml(statusText || "—")}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Versão</span>
              <span class="info-value">${escapeHtml(app.version || "—")}</span>
            </div>
            ${
              installState.installed
                ? `<div class="info-row">
                    <span class="info-label">Versão instalada</span>
                    <span class="info-value">${
                      installState.outdated
                        ? `${escapeHtml(formatVersionLabel(installState.versionName))} → ${escapeHtml(formatVersionLabel(app.version))}`
                        : escapeHtml(formatVersionLabel(installState.versionName))
                    }</span>
                  </div>`
                : ""
            }
            <div class="info-row">
              <span class="info-label">Categoria</span>
              <span class="info-value">${escapeHtml(app.category || "—")}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Atualizado em</span>
              <span class="info-value">${escapeHtml(formatDatePt(app.updatedAt))}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Repositório</span>
              <span class="info-value">${
                app.githubRepo
                  ? escapeHtml(app.githubRepo)
                  : app.repoUrl
                  ? escapeHtml(String(app.repoUrl).replace(/^https?:\/\/github\.com\//i, "").replace(/\/$/, ""))
                  : "Local / privado"
              }</span>
            </div>
            ${
              apkUrl
                ? `<div class="info-row" style="grid-column: 1 / -1;">
                    <span class="info-label">Link direto APK</span>
                    <span class="info-value">
                      <button type="button" class="copy-mini" id="btnCopyApkUrl">Copiar link</button>
                    </span>
                  </div>`
                : ""
            }
          </div>
        </div>

        ${
          otherApps.length
            ? `<div class="detail-section">
                <h2 class="section-title">Mais no HubIA</h2>
                <div class="more-apps-row">
                  ${otherApps
                    .map(
                      (item) => `
                        <a href="#/app/${encodeURIComponent(item.id)}" class="more-app-card">
                          <img
                            src="${escapeHtml(item.icon)}"
                            alt="${escapeHtml(item.name)}"
                            loading="lazy"
                            data-remote-icon="${escapeHtml(item.icon.startsWith("http") ? "" : REMOTE_ASSETS_BASE + item.icon)}"
                            onerror="if(this.dataset.remoteIcon){this.onerror=null;this.src=this.dataset.remoteIcon;}"
                          />
                          <span>${escapeHtml(item.name)}</span>
                        </a>
                      `
                    )
                    .join("")}
                </div>
              </div>`
            : ""
        }
      </div>
    `;

    // Attach detail button handlers
    document.getElementById("btnOpenApp")?.addEventListener("click", () => {
      if (app.packageName) openInstalledApp(app.packageName);
    });

    document.getElementById("btnDownloadApk")?.addEventListener("click", () => {
      if (!apkUrl) return;
      downloadApkFile(apkUrl, app.name, app.version, app.id);
    });

    document.getElementById("btnCancelApkInstall")?.addEventListener("click", () => {
      if (isAndroidApp() && typeof window.AndroidBridge.cancelApkInstall === "function") {
        window.AndroidBridge.cancelApkInstall(app.id);
      }
    });

    document.getElementById("btnOpenWebsite")?.addEventListener("click", () => {
      if (!websiteUrl) return;
      openExternalLink(websiteUrl);
    });

    document.getElementById("btnOpenReleases")?.addEventListener("click", () => {
      if (!releasesUrl) return;
      openExternalLink(releasesUrl);
    });

    document.getElementById("btnOpenRepoOnly")?.addEventListener("click", () => {
      if (repoOnlyUrl) openExternalLink(repoOnlyUrl);
    });

    document.getElementById("btnCopyApkUrl")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(apkUrl);
        showToast("Link direto do APK copiado");
      } catch {
        showToast("Não foi possível copiar o link");
      }
    });

    if (!preserveScroll) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function renderHomeView() {
    state.activeAppId = null;
    el.detailView.classList.add("hidden");
    el.homeView.classList.remove("hidden");

    el.btnBack.classList.add("hidden");
    el.brandLink.classList.remove("hidden");
    if (!isAndroidApp()) {
      el.btnDownloadHubApk?.classList.remove("hidden");
    }
    el.topbarDetailTitle.classList.add("hidden");
    el.searchWrap.style.display = "";
    el.searchWrap.classList.remove("hidden");
    el.mobileSearchRow.classList.remove("hidden");
    el.btnShareTop.style.display = "none";
    el.btnSync.style.display = "inline-flex";

    renderAppsGrid();
  }

  /* ------------------------------------------------------------------------
     Routing
     ------------------------------------------------------------------------ */

  function renderCurrentRoute() {
    const hash = location.hash || "#/";
    const match = hash.match(/^#\/app\/(.+)$/);
    if (match) {
      const appId = decodeURIComponent(match[1]);
      renderDetailView(appId);
    } else {
      renderHomeView();
    }
  }

  /* ------------------------------------------------------------------------
     Events & Init
     ------------------------------------------------------------------------ */

  function syncSearchInputs(value) {
    state.searchQuery = value;
    if (el.searchInput.value !== value) el.searchInput.value = value;
    if (el.mobileSearchInput.value !== value) el.mobileSearchInput.value = value;
    const hasVal = value.length > 0;
    el.btnClearSearch.classList.toggle("hidden", !hasVal);
    el.btnClearMobileSearch.classList.toggle("hidden", !hasVal);
    renderAppsGrid();
  }

  function bindEvents() {
    window.addEventListener("hashchange", renderCurrentRoute);
    window.addEventListener("scroll", () => {
      el.topbar.classList.toggle("scrolled", window.scrollY > 4);
    });

    el.btnBack.addEventListener("click", () => {
      if (window.history.length > 1) {
        window.history.back();
      } else {
        location.hash = "#/";
      }
    });

    el.btnTheme.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "light";
      applyTheme(current === "dark" ? "light" : "dark");
    });

    el.btnSync.addEventListener("click", () => {
      if (!state.syncing) loadCatalog(true);
    });

    el.btnShareTop.addEventListener("click", () => {
      const app = state.apps.find((a) => a.id === state.activeAppId);
      if (app) shareCurrentApp(app);
    });

    el.categoryChips.addEventListener("click", (ev) => {
      const chip = ev.target.closest(".chip");
      if (!chip) return;
      state.activeCategory = chip.dataset.category || "Todos";
      renderCategoryChips();
      renderAppsGrid();
    });

    el.searchInput.addEventListener("input", (ev) => syncSearchInputs(ev.target.value));
    el.mobileSearchInput.addEventListener("input", (ev) => syncSearchInputs(ev.target.value));

    el.btnClearSearch.addEventListener("click", () => {
      syncSearchInputs("");
      el.searchInput.focus();
    });
    el.btnClearMobileSearch.addEventListener("click", () => {
      syncSearchInputs("");
      el.mobileSearchInput.focus();
    });

    el.btnResetFilters.addEventListener("click", () => {
      state.activeCategory = "Todos";
      syncSearchInputs("");
      renderCategoryChips();
      renderAppsGrid();
    });
  }

  // Expose tiny helpers for Android lifecycle/back button
  window.hubGoBack = () => {
    if (state.activeAppId) {
      location.hash = "#/";
      return true;
    }
    return false;
  };

  window.hubOnResume = () => {
    renderCurrentRoute();
  };

  window.hubInstallEvent = (payload) => {
    if (!payload || !payload.appId) return;
    const appId = String(payload.appId);
    const status = String(payload.status || "");
    const message = String(payload.message || "");

    const isTerminal =
      status === "installed" ||
      status === "cancelled" ||
      status === "error" ||
      status === "permission_required";

    if (isTerminal) {
      delete state.installs[appId];
      if (message) showToast(message);
      if (state.activeAppId === appId) {
        renderDetailView(appId, true);
      } else if (status === "installed") {
        renderAppsGrid();
      }
      return;
    }

    state.installs[appId] = {
      status,
      progress: Number(payload.progress) || 0,
      downloadedBytes: Number(payload.downloadedBytes) || 0,
      totalBytes: Number(payload.totalBytes) || 0,
      message,
    };

    if (state.activeAppId === appId) {
      updateInstallProgressDom(appId);
    }
  };

  async function setupHubApkButton() {
    if (!el.btnDownloadHubApk) return;
    // Já está dentro do APK instalado — esconde o botão de download do próprio Hub
    if (isAndroidApp()) {
      el.btnDownloadHubApk.classList.add("hidden");
      return;
    }

    el.btnDownloadHubApk.addEventListener("click", () => {
      showToast("Iniciando download do HubIA APK...");
    });

    try {
      const repo = state.catalog?.hub?.repository || "davissribeiro/hub-ia";
      const rel = await fetchJsonWithTimeout(
        `https://api.github.com/repos/${repo}/releases/latest`,
        5000
      );
      if (rel && Array.isArray(rel.assets)) {
        const apkAsset = rel.assets.find(
          (a) => typeof a.name === "string" && a.name.toLowerCase().endsWith(".apk")
        );
        if (apkAsset && apkAsset.browser_download_url) {
          el.btnDownloadHubApk.href = apkAsset.browser_download_url;
        }
      }
      if (rel && rel.tag_name) {
        const cleanTag = rel.tag_name.startsWith("v") ? rel.tag_name : `v${rel.tag_name}`;
        el.btnDownloadHubApk.title = `Baixar aplicativo HubIA (${cleanTag})`;
      }
    } catch {
      // Mantém link direto padrão .../releases/latest/download/Hub-IA.apk
    }
  }

  function init() {
    applyTheme(getPreferredTheme());
    bindEvents();
    setupHubApkButton();
    loadCatalog(false);
  }

  init();
})();
