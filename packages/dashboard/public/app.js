const $ = (sel) => document.querySelector(sel);

const RECENT_KEY = "pm_recentProjects";
const XHS_MCP_KEY = "pm_useXhsMcp";
const MP_DATA_KEY = "pm_useMpDataConsole";
const WEB_SEARCH_KEY = "pm_useWebSearch";
const TOOL_KB_KEY = "pm_useToolKnowledgeBase";
const FAST_RESEARCH_KEY = "pm_fastResearch";
const MANUAL_URLS_KEY = "pm_manualSampleUrls";
const WORK_MODE_KEY = "pm_workMode";
const SCENARIO_TOPIC_KEY = "pm_scenarioTopic";
const XHS_QRCODE_COOLDOWN_KEY = "pm_xhsQrcodeCooldownUntil";
const XHS_QRCODE_COOLDOWN_MS = 30 * 60_000;
const PREFLIGHT_CACHE_MS = 5 * 60_000;
let lastPreflightOkAt = 0;
const MAX_RECENT = 12;

const state = {
  projectRoot: localStorage.getItem("pm_projectRoot") || "E:\\WPS",
  sellingPoints: [],
  campaigns: [],
  selectedCampaignId: null,
  config: null,
  llmProviders: [],
  llmUiInited: false,
  currentView: "workspace",
  xhsMcpStatus: null,
  mpDataConsoleStatus: null,
  xhsResearchLimits: { maxSearchesPerRun: 3, delayBetweenSearchesMs: 12000 },
  /** 调研报告原始 Markdown，供一键复制 */
  researchMarkdown: "",
};

function getWorkMode() {
  return $("#modeExpert")?.checked ? "expert" : "project";
}

function applyWorkModeUi() {
  const expert = getWorkMode() === "expert";
  $("#scenarioTopicLabel")?.classList.toggle("hidden", !expert);
  $("#scenarioTopic")?.classList.toggle("hidden", !expert);
  $("#scenarioTopicHint")?.classList.toggle("hidden", !expert);
  $("#projectRootLabel")?.classList.toggle("hidden", expert);
  $("#projectPathRow")?.classList.toggle("hidden", expert);
  $("#btnPickFolder")?.classList.toggle("hidden", expert);
  $("#recentProjects")?.closest(".recent-row")?.classList.toggle("hidden", expert);
  $("#btnScan")?.classList.toggle("hidden", expert);
  document.querySelector(".sp-hint")?.classList.toggle("hidden", expert);
  const spSection = $("#sellingPoints")?.closest("section");
  spSection?.classList.toggle("hidden", expert);
  const step1 = document.querySelector(".workflow-step");
  if (step1?.textContent?.includes("步骤 1")) {
    step1.classList.toggle("hidden", expert);
  }
  localStorage.setItem(WORK_MODE_KEY, expert ? "expert" : "project");
}

function initWorkMode() {
  const saved = localStorage.getItem(WORK_MODE_KEY);
  if (saved === "expert") {
    const el = $("#modeExpert");
    if (el) el.checked = true;
  }
  const topic = localStorage.getItem(SCENARIO_TOPIC_KEY);
  if (topic && $("#scenarioTopic")) $("#scenarioTopic").value = topic;
  applyWorkModeUi();
  $("#modeProject")?.addEventListener("change", applyWorkModeUi);
  $("#modeExpert")?.addEventListener("change", applyWorkModeUi);
  $("#scenarioTopic")?.addEventListener("change", () => {
    const v = $("#scenarioTopic")?.value?.trim();
    if (v) localStorage.setItem(SCENARIO_TOPIC_KEY, v);
  });
}

function switchView(view) {
  state.currentView = view;
  $("#viewWorkspace")?.classList.toggle("hidden", view !== "workspace");
  $("#viewWechatConsole")?.classList.toggle("hidden", view !== "wechatConsole");
  $("#viewSettings")?.classList.toggle("hidden", view !== "settings");
  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  if (view === "settings") {
    location.hash = "settings";
  } else if (view === "wechatConsole") {
    location.hash = "wechat-console";
    refreshWechatConsoleView();
  } else {
    history.replaceState(null, "", location.pathname + location.search);
  }
}

function getLlmProviderLabel(providerId) {
  const preset = state.llmProviders?.find((p) => p.id === providerId);
  return preset?.name || providerId || "自定义";
}

function updateHeaderLlmBadge() {
  const badge = $("#llmStatusBadge");
  if (!badge) return;

  badge.classList.remove("ready", "missing");

  if (state.config?.llmReady) {
    const providerId = state.config.llm?.provider || "custom";
    const name = getLlmProviderLabel(providerId);
    const model = state.config.llm?.model || "";
    badge.classList.add("ready");
    badge.textContent = model
      ? `API 可用 · ${name} · ${model}`
      : `API 可用 · ${name}`;
    badge.title = `${name} / ${model}，点击查看或修改配置`;
  } else {
    badge.classList.add("missing");
    badge.textContent = "API 未配置";
    badge.title = "点击前往 API 设置";
  }
}

/** 顶栏：调研小号 MCP — 绿=已登录，灰=未连接/未勾选，红=在线但登录失败或安全拦截 */
function updateHeaderXhsMcpBadge() {
  const badge = $("#xhsMcpStatusBadge");
  if (!badge) return;

  badge.classList.remove("ready", "idle", "error");

  if (!getUseXhsMcp()) {
    badge.classList.add("idle");
    badge.textContent = "小红书 MCP · 未启用";
    badge.title = "未勾选调研小号；勾选后将检测登录状态";
    return;
  }

  const st = state.xhsMcpStatus;
  if (!st) {
    badge.classList.add("idle");
    badge.textContent = "小红书 MCP · 检测中";
    badge.title = "正在检测 MCP…";
    return;
  }

  if (st.defenderBlocked) {
    badge.classList.add("error");
    badge.textContent = "小红书 MCP · 登录受阻";
    badge.title = st.message || "Windows 安全中心可能拦截了登录组件";
    return;
  }

  if (!st.online) {
    badge.classList.add("idle");
    badge.textContent = "小红书 MCP · 未连接";
    badge.title = st.hint || `请先启动调研小号 MCP（${st.mcpUrl || ""}）`;
    return;
  }

  if (st.loggedIn) {
    badge.classList.add("ready");
    badge.textContent = "小红书 MCP · 已扫码登录";
    badge.title = `调研小号已就绪（${st.mcpUrl || ""}）`;
    return;
  }

  if (st.rateLimited || isXhsQrcodeCooldownActive()) {
    badge.classList.add("error");
    badge.textContent = "小红书 MCP · 风控冷却";
    badge.title =
      st.message || "登录请求过于频繁，请等待后再试";
    return;
  }

  badge.classList.add("error");
  badge.textContent = "小红书 MCP · 待扫码登录";
  badge.title = st.message || "MCP 在线但未登录，请扫码后点「刷新状态」";
}

function initAppNavigation() {
  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view || "workspace"));
  });
  $("#llmStatusBadge")?.addEventListener("click", () => switchView("settings"));

  if (location.hash === "#settings") {
    switchView("settings");
  } else if (location.hash === "#wechat-console") {
    switchView("wechatConsole");
  }
}

function getRecentProjects() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
  } catch {
    return [];
  }
}

function addRecentProject(dir) {
  if (!dir?.trim()) return;
  const list = getRecentProjects().filter((p) => p !== dir);
  list.unshift(dir);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  renderRecentProjects();
}

function setProjectRoot(dir, saveRecent = true) {
  state.projectRoot = dir;
  $("#projectRoot").value = dir;
  localStorage.setItem("pm_projectRoot", dir);
  if (saveRecent) addRecentProject(dir);
}

function renderRecentProjects(extra = []) {
  const sel = $("#recentProjects");
  const seen = new Set();
  const items = [];
  for (const p of [...extra, ...getRecentProjects()]) {
    if (!p || seen.has(p)) continue;
    seen.add(p);
    items.push(p);
  }
  sel.innerHTML = '<option value="">最近项目…</option>';
  for (const p of items) {
    const opt = document.createElement("option");
    opt.value = p;
    opt.textContent = p.length > 42 ? "…" + p.slice(-40) : p;
    opt.title = p;
    sel.appendChild(opt);
  }
}

async function pickProjectFolder() {
  const btn = $("#btnPickFolder");
  const prevText = btn.textContent;
  btn.disabled = true;
  btn.textContent = "等待选文件夹…";
  toast("将弹出文件夹窗口，请看任务栏（可能被其他窗口挡住）");
  try {
    const data = await api("/api/pick-folder", {
      method: "POST",
      body: JSON.stringify({
        initialDir: $("#projectRoot").value.trim() || state.projectRoot,
      }),
    });
    if (data.canceled) {
      toast(data.hint || "已取消选择");
      return;
    }
    setProjectRoot(data.path);
    toast("已选择: " + data.path);
  } finally {
    btn.disabled = false;
    btn.textContent = prevText;
  }
}

async function api(path, options = {}, timeoutMs = 0) {
  const ctrl = new AbortController();
  let timer;
  if (timeoutMs > 0) {
    timer = setTimeout(() => ctrl.abort(), timeoutMs);
  }
  try {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        data.error ||
        (Array.isArray(data.errors) ? data.errors.join("; ") : null) ||
        res.statusText;
      throw new Error(msg);
    }
    return data;
  } catch (e) {
    if (e?.name === "AbortError") {
      const min = timeoutMs > 0 ? Math.round(timeoutMs / 60_000) : 5;
      throw new Error(
        `请求超时（超过 ${min} 分钟）。勾选调研小号时建议预留 25～45 分钟；可取消「调研小号」做纯 AI（约 10 分钟），或在 config 里减小 maxTotalKeywordSearches`
      );
    }
    const msg = e?.message || String(e);
    if (/fetch failed|failed to fetch|networkerror/i.test(msg)) {
      throw new Error(
        "网络请求失败：安装过程可能仍在后台进行（需 5～15 分钟）。若反复失败，请在终端运行 npm run setup:wechat-console 查看详细日志。"
      );
    }
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function toast(msg, isError = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.toggle("error", isError);
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 4000);
}

function mdToHtml(md) {
  if (!md) return "<p class='muted'>暂无内容</p>";
  if (typeof md !== "string") md = String(md);
  return md
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/^### (.+)$/gm, "<h3>$1</h3>")
    .replace(/^## (.+)$/gm, "<h2>$1</h2>")
    .replace(/^# (.+)$/gm, "<h1>$1</h1>")
    .replace(/^> (.+)$/gm, "<blockquote>$1</blockquote>")
    .replace(/^- (.+)$/gm, "<li>$1</li>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n\n/g, "</p><p>")
    .replace(/^(?!<[hbl])/gm, (line) =>
      line.trim() && !line.startsWith("<") ? `<p>${line}</p>` : line
    );
}

function renderSellingPoints() {
  const ul = $("#sellingPoints");
  ul.innerHTML = "";
  if (!state.sellingPoints.length) {
    ul.innerHTML = "<li class='muted' style='padding:0.5rem'>请先扫描项目</li>";
    return;
  }
  const sp =
    state.sellingPoints.find(
      (p) => p.kind === "overview" || p.id === "sp-overview"
    ) ?? state.sellingPoints[0];
  const li = document.createElement("li");
  li.className = "sp-item overview";
  li.innerHTML = `
      <input type="checkbox" data-id="${sp.id}" checked hidden />
      <div>
        <strong>${sp.title} <em class="sp-badge">全功能</em></strong>
        <span>${sp.summary}</span>
      </div>`;
  ul.appendChild(li);
}

function renderCampaigns() {
  const ul = $("#campaignList");
  ul.innerHTML = "";
  if (!state.campaigns.length) {
    ul.innerHTML = "<li class='muted' style='padding:0.5rem'>暂无活动，先扫描并批量规划</li>";
    return;
  }
  for (const c of state.campaigns) {
    const li = document.createElement("li");
    li.className =
      "campaign-item" + (c.campaignId === state.selectedCampaignId ? " active" : "");
    li.dataset.id = c.campaignId;
    li.innerHTML = `
      <div class="campaign-item-body">
        <strong>${escapeHtml(c.sellingPointTitle || c.sellingPointId)}</strong>
        <span>${escapeHtml(c.status)} · ${escapeHtml(c.platforms?.join(", ") || "")}</span>
      </div>
      <button type="button" class="btn ghost sm campaign-delete" title="删除活动">删除</button>`;
    li.querySelector(".campaign-item-body")?.addEventListener("click", () =>
      selectCampaign(c.campaignId)
    );
    li.querySelector(".campaign-delete")?.addEventListener("click", (ev) => {
      ev.stopPropagation();
      removeCampaign(c.campaignId).catch((e) => toast(e.message, true));
    });
    ul.appendChild(li);
  }
}

async function loadScreenArc() {
  try {
    const status = await api("/api/screenarc/status");
    $("#screenarcDir").textContent = `目录: ${status.recordingsDir}（${status.recordingsCount} 条原始录屏）`;
    const list = await api("/api/screenarc/recordings");
    const ul = $("#screenarcList");
    ul.innerHTML = "";
    if (!list.length) {
      ul.innerHTML = "<li class='muted' style='padding:0.5rem'>暂无录屏，请用 ScreenArc 录制</li>";
      return;
    }
    for (const r of list.slice(0, 8)) {
      const li = document.createElement("li");
      li.className = "campaign-item";
      const mb = (r.sizeBytes / 1024 / 1024).toFixed(1);
      li.innerHTML = `<div><strong>${r.baseName.slice(-12)}</strong><span>${mb} MB · ${r.createdAt.slice(0, 16).replace("T", " ")}</span><button type="button" class="btn ghost sm attach-btn">挂到当前活动</button></div>`;
      li.querySelector(".attach-btn")?.addEventListener("click", (ev) => {
        ev.stopPropagation();
        attachRecording(r.screenVideoPath);
      });
      ul.appendChild(li);
    }
  } catch {
    $("#screenarcDir").textContent = "ScreenArc 状态不可用";
  }
}

async function attachRecording(videoPath) {
  if (!state.selectedCampaignId) {
    toast("请先选择一条活动", true);
    return;
  }
  const data = await api("/api/screenarc/attach", {
    method: "POST",
    body: JSON.stringify({
      projectRoot: state.projectRoot,
      campaignId: state.selectedCampaignId,
      videoPath,
    }),
  });
  toast(`已挂载视频`);
  loadCampaignVideos(data.relativeUrl);
}

async function loadCampaignVideos(highlightUrl) {
  const box = $("#campaignVideos");
  if (!state.selectedCampaignId) {
    box.innerHTML = "";
    return;
  }
  const url = highlightUrl || `/api/output/${state.selectedCampaignId}/video/demo.mp4`;
  box.innerHTML = `<p class="muted">campaign: ${state.selectedCampaignId}</p><video controls src="${url}"></video>`;
}

async function selectCampaign(id) {
  state.selectedCampaignId = id;
  $("#btnRecordingScript").disabled = false;
  renderCampaigns();
  const c = state.campaigns.find((x) => x.campaignId === id);
  if (!c) return;

  $("#emptyState").classList.add("hidden");
  $("#researchView")?.classList.add("hidden");
  $("#detail").classList.remove("hidden");
  $("#detailTitle").textContent = c.sellingPointTitle || c.sellingPointId;
  $("#detailMeta").textContent = `${c.campaignId} · ${c.createdAt?.slice(0, 10) || ""}`;
  const badge = $("#badgeStatus");
  badge.textContent = c.status;
  badge.className = "badge " + c.status;

  try {
    const data = await api(
      `/api/preview?campaignId=${encodeURIComponent(id)}`
    );
    $("#tabPreview").innerHTML = mdToHtml(data.preview);
    $("#tabXhs").innerHTML = mdToHtml(data.xhs);
    $("#tabWechat").innerHTML = mdToHtml(data.wechat);
    $("#tabToutiao").innerHTML = mdToHtml(data.toutiao);
    $("#tabX").innerHTML = mdToHtml(data.x);
    $("#tabLinkedin").innerHTML = mdToHtml(data.linkedin);
    $("#tabScreenshots").innerHTML = mdToHtml(data.screenshots);
  } catch {
    $("#tabPreview").innerHTML =
      "<p class='muted'>尚未生成草稿，点击「生成草稿」</p>";
    $("#tabXhs").innerHTML = "";
    $("#tabWechat").innerHTML = "";
    $("#tabToutiao").innerHTML = "";
    $("#tabX").innerHTML = "";
    $("#tabLinkedin").innerHTML = "";
    $("#tabScreenshots").innerHTML = "";
  }
  loadCampaignVideos();
  loadScreenArc();
}

function selectedSellingPointIds() {
  return [...document.querySelectorAll("#sellingPoints input:checked")].map(
    (el) => el.dataset.id
  );
}

async function loadHealth() {
  try {
    await api("/api/health");
    $("#statusDot").classList.add("ok");
    $("#statusText").textContent = "服务正常";
  } catch {
    $("#statusText").textContent = "服务未启动";
  }
}

function showResearchLoading(message) {
  $("#emptyState")?.classList.add("hidden");
  $("#detail")?.classList.add("hidden");
  $("#researchView")?.classList.remove("hidden");
  $("#researchLoading")?.classList.remove("hidden");
  $("#tabResearch")?.classList.add("hidden");
  $("#researchLoadingText").textContent = message;
  $("#researchFileHint").textContent = "";
  state.researchMarkdown = "";
  const copyBtn = $("#btnCopyResearch");
  if (copyBtn) copyBtn.disabled = true;
}

function hideResearchLoading() {
  $("#researchLoading")?.classList.add("hidden");
  $("#tabResearch")?.classList.remove("hidden");
}

function showResearchResult(data) {
  hideResearchLoading();
  $("#emptyState")?.classList.add("hidden");
  $("#detail")?.classList.add("hidden");
  $("#researchView")?.classList.remove("hidden");
  const md = data.markdown || "";
  state.researchMarkdown = md;
  const copyBtn = $("#btnCopyResearch");
  if (copyBtn) copyBtn.disabled = !md.trim();
  let banner = "";
  if (data.fromCache) {
    const when = data.generatedAt?.slice(0, 16).replace("T", " ") || "未知时间";
    banner = `<p class="report-cache-banner">这是 <strong>${when}</strong> 的历史报告。若刚勾选 MCP，请重新点「AI 爆款调研」生成新报告。</p>`;
  }
  if (data.xhsMcpRequested && !data.xhsMcpEnabled && !data.fromCache) {
    banner += `<p class="report-cache-banner warn">已勾选调研小号，但 MCP 未连接或未登录，本次无小红书样本。请启动 MCP、扫码后重新调研。</p>`;
  }
  if (data.mpDataConsoleRequested && !data.mpDataConsoleEnabled && !data.fromCache) {
    banner += `<p class="report-cache-banner warn">已勾选 mp-data-console，但本地库未连接或为空。请先运行 mp-data-console 并抓取对标公众号。</p>`;
  }
  if (data.sampleSourceSummary && !data.fromCache) {
    const warn = data.sampleSourceSummary.includes("无平台样本");
    banner += `<p class="report-cache-banner${warn ? " warn" : ""}">${escapeHtml(data.sampleSourceSummary)}</p>`;
  }
  if (data.researchMode === "expert" && !data.fromCache) {
    banner += `<p class="report-cache-banner">行业深度研究 · 场景：<strong>${escapeHtml(data.scenarioTopic || "")}</strong> · 含可售卖行业报告、媒体包（配图+视频脚本）</p>`;
  }
  if (data.industryReportPath && !data.fromCache) {
    banner += `<p class="report-cache-banner">📄 行业报告（可售卖）：<code>${escapeHtml(data.industryReportPath)}</code></p>`;
  }
  if (data.mediaPackPath && !data.fromCache) {
    banner += `<p class="report-cache-banner">🎬 媒体包（配图+视频）：<code>${escapeHtml(data.mediaPackPath)}</code></p>`;
  }
  if (data.industryReport?.executiveSummary && !data.fromCache) {
    banner += `<p class="report-cache-banner"><strong>执行摘要</strong>：${escapeHtml(data.industryReport.executiveSummary.slice(0, 280))}…</p>`;
  }
  if (data.projectRoot) {
    setProjectRoot(data.projectRoot);
    $("#projectRoot").value = data.projectRoot;
  }
  if (data.researchMode === "expert") {
    state.sellingPoints = [
      {
        id: "sp-expert-scenario",
        kind: "overview",
        title: data.scenarioTopic || data.projectName || "专家场景",
        summary:
          data.expertSolution?.summary?.slice(0, 300) ||
          "专家引流场景 · 见调研报告一体化方案",
        evidence: (data.expertSolution?.contentHooks || []).slice(0, 5),
        source: "overview-synthetic",
      },
    ];
    renderSellingPoints();
    updateEmptyStateAfterScan(1);
  }
  $("#tabResearch").innerHTML =
    banner +
    (md
      ? mdToHtml(md)
      : "<p class='muted'>报告为空，请查看项目目录下 .project-matrix/research/</p>");
  const paths = [
    data.markdownPath,
    data.industryReportPath,
    data.mediaPackPath,
  ].filter(Boolean);
  $("#researchFileHint").textContent = paths.length
    ? `已保存：${paths.join(" · ")}`
    : "";
  const root = data.projectRoot || "";
  const name = data.projectName || "";
  $("#researchMeta").textContent =
    data.researchMode === "expert"
      ? `行业深度研究 · ${data.scenarioTopic || name} · ${root}`
      : root
        ? `项目：${name || root} · ${root}`
        : "关键词 · 样本笔记 · 标题/结构 playbook";
}

function showResearchError(message) {
  hideResearchLoading();
  $("#emptyState")?.classList.add("hidden");
  $("#researchView")?.classList.remove("hidden");
  $("#tabResearch").innerHTML = `<p class="muted"><strong>调研失败</strong><br>${escapeHtml(message)}</p>`;
  $("#researchFileHint").textContent = "";
  state.researchMarkdown = "";
  const copyBtn = $("#btnCopyResearch");
  if (copyBtn) copyBtn.disabled = true;
}

async function copyResearchReport() {
  const text = state.researchMarkdown?.trim() || "";
  if (!text) {
    toast("暂无可复制的报告内容", true);
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast(`已复制报告（约 ${text.length} 字）`);
  } catch {
    toast("复制失败，请检查浏览器剪贴板权限", true);
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function hideResearchView() {
  $("#researchView")?.classList.add("hidden");
  if (!state.selectedCampaignId) {
    $("#emptyState")?.classList.remove("hidden");
  } else {
    $("#detail")?.classList.remove("hidden");
  }
}

function getUseMpDataConsole() {
  return $("#useMpDataConsole")?.checked !== false;
}

function getUseXhsMcp() {
  return $("#useXhsMcp")?.checked === true;
}

function getUseWebSearch() {
  return $("#useWebSearch")?.checked === true;
}

function getUseToolKnowledgeBase() {
  return $("#useToolKnowledgeBase")?.checked !== false;
}

function getResearchSourcesPayload() {
  return {
    xiaohongshu: getUseXhsMcp(),
    wechatMp: getUseMpDataConsole(),
    web: getUseWebSearch(),
    toolKnowledgeBase: getUseToolKnowledgeBase(),
  };
}

function parseManualSampleUrls(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((u) => /^https?:\/\//i.test(u));
}

function getManualSampleUrlsFromUi() {
  const el = $("#manualSampleUrls");
  const text = el?.value?.trim() || localStorage.getItem(MANUAL_URLS_KEY) || "";
  return parseManualSampleUrls(text);
}

async function refreshWechatConsoleView() {
  const statusEl = $("#wechatConsoleStatus");
  const meta = $("#wechatConsoleMeta");
  const frame = $("#mpConsoleFrame");
  const ext = $("#btnMpOpenExternal");
  try {
    const data = await api("/api/mp-data-console/status");
    state.mpDataConsoleStatus = data;
    if (meta) {
      meta.textContent = data.bundled
        ? `融合模式 · 安装目录 ${data.installDir || ""}`
        : data.installDir || "mp-data-console";
    }
    if (ext && data.uiBaseUrl) ext.href = data.uiBaseUrl;
    if (statusEl) {
      const parts = [data.message || ""];
      if (!data.installed) parts.push("尚未安装，请点「一键安装」");
      else if (!data.venvReady) parts.push("缺少 Python 虚拟环境，请点「一键安装」");
      else if (!data.online) parts.push("已安装，请点「启动服务」");
      statusEl.textContent = parts.filter(Boolean).join(" · ");
    }
    if (frame && data.uiBaseUrl && data.online) {
      if (frame.src === "about:blank" || !frame.src.includes("5173")) {
        frame.src = data.uiBaseUrl;
      }
    }
    const setupBtn = $("#btnMpSetup");
    if (setupBtn) {
      setupBtn.disabled = !!(data.installed && data.venvReady);
      setupBtn.textContent =
        data.installed && data.venvReady ? "已安装" : "一键安装";
    }
  } catch (e) {
    if (statusEl) statusEl.textContent = e?.message || String(e);
  }
}

async function setupMpDataConsole() {
  try {
    const st = await api("/api/mp-data-console/status");
    if (st.installed && st.venvReady) {
      toast("公众号库已安装，请点「启动服务」或「刷新」");
      await refreshWechatConsoleView();
      return;
    }
  } catch {
    /* 继续安装流程 */
  }
  if (
    !confirm(
      "将 clone mp-data-console 到 vendor/mp-data-console 并安装 Python/Node 依赖，可能需要 5～15 分钟。继续？"
    )
  ) {
    return;
  }
  toast("正在安装公众号库组件…（请勿关闭页面，约 5～15 分钟）");
  const data = await api("/api/mp-data-console/setup", { method: "POST" }, 900_000);
  if (!data.ok && Array.isArray(data.log) && data.log.length) {
    console.error("[mp-data-console setup]", data.log.join("\n"));
    const tail = String(data.log.at(-1) ?? "").slice(-800);
    if (tail) toast(`${data.message}\n${tail}`, true);
    else toast(data.message, true);
  } else {
    toast(data.message, !data.ok);
  }
  await refreshWechatConsoleView();
}

async function startMpDataConsole() {
  toast("正在启动公众号库…");
  const data = await api("/api/mp-data-console/start", { method: "POST" }, 120_000);
  const backendMsg = data.backend?.message || "";
  const frontendMsg = data.frontend?.message || "";
  const ok = data.backend?.ok || data.ok;
  toast(
    [backendMsg, frontendMsg].filter(Boolean).join(" · ") ||
      data.message ||
      "已请求启动",
    !ok
  );
  setTimeout(() => refreshWechatConsoleView(), 2000);
  setTimeout(() => refreshWechatConsoleView(), 8000);
}

function initWechatConsolePage() {
  $("#btnMpSetup")?.addEventListener("click", () =>
    setupMpDataConsole().catch((e) => toast(e.message, true))
  );
  $("#btnMpStart")?.addEventListener("click", () =>
    startMpDataConsole().catch((e) => toast(e.message, true))
  );
  $("#btnMpRefresh")?.addEventListener("click", () =>
    refreshWechatConsoleView().catch((e) => toast(e.message, true))
  );
}

async function refreshMpDataConsoleHint() {
  const hint = $("#mpDataConsoleHint");
  if (!hint) return null;
  if (!getUseMpDataConsole()) {
    hint.textContent = "未勾选：跳过公众号本地库检索";
    state.mpDataConsoleStatus = null;
    return null;
  }
  hint.textContent = "正在检测 mp-data-console…";
  try {
    const data = await api("/api/mp-data-console/status");
    state.mpDataConsoleStatus = data;
    if (!data.online) {
      hint.textContent = data.message || "mp-data-console 未连接";
      return data;
    }
    hint.textContent = data.message + (data.hint ? ` · ${data.hint}` : "");
    return data;
  } catch (e) {
    hint.textContent = `检测失败：${e?.message || e}`;
    state.mpDataConsoleStatus = null;
    return null;
  }
}

function initMpDataConsoleOption() {
  const el = $("#useMpDataConsole");
  if (!el) return;
  const saved = localStorage.getItem(MP_DATA_KEY);
  el.checked = saved !== "0";
  el.addEventListener("change", () => {
    localStorage.setItem(MP_DATA_KEY, el.checked ? "1" : "0");
    refreshMpDataConsoleHint();
  });
  refreshMpDataConsoleHint();
}

async function refreshWebSearchHint() {
  const hint = $("#webSearchHint");
  if (!hint) return;
  if (!getUseWebSearch()) {
    hint.textContent = "未勾选：不检索互联网公开内容";
    return;
  }
  hint.textContent = "正在检测互联网检索…";
  try {
    const data = await api("/api/research/web-search/status");
    const serper = data.hasSerperKey ? "Serper" : "Jina（免 Key）";
    hint.textContent = data.available
      ? `可用 · ${data.message} · 当前倾向 ${serper}`
      : `异常：${data.message || "未知"}`;
  } catch (e) {
    hint.textContent = `检测失败：${e?.message || e}`;
  }
}

function initWebSearchOption() {
  const el = $("#useWebSearch");
  if (!el) return;
  const saved = localStorage.getItem(WEB_SEARCH_KEY);
  el.checked = saved === null ? true : saved !== "0";
  el.addEventListener("change", () => {
    localStorage.setItem(WEB_SEARCH_KEY, el.checked ? "1" : "0");
    refreshWebSearchHint();
  });
  refreshWebSearchHint();
}

async function refreshToolKbHint() {
  const hint = $("#toolKbHint");
  if (!hint) return;
  if (!getUseToolKnowledgeBase()) {
    hint.textContent = "未勾选：不使用工具知识库选型";
    return;
  }
  const cfg = state.config?.research?.toolKnowledgeBase;
  const repo = cfg?.githubRepo?.trim();
  const local = cfg?.localPath || "expert-ip/tool-knowledge";
  hint.textContent = repo
    ? `已启用 · GitHub: ${repo} · 本地: ${local}`
    : `已启用 · 本地知识库: ${local}`;
}

function initToolKnowledgeBaseOption() {
  const el = $("#useToolKnowledgeBase");
  if (!el) return;
  const saved = localStorage.getItem(TOOL_KB_KEY);
  el.checked = saved === null ? true : saved !== "0";
  el.addEventListener("change", () => {
    localStorage.setItem(TOOL_KB_KEY, el.checked ? "1" : "0");
    refreshToolKbHint();
  });
  refreshToolKbHint();
}

async function ensureXhsMcpChecked() {
  const el = $("#useXhsMcp");
  if (el && !el.checked) {
    el.checked = true;
    localStorage.setItem(XHS_MCP_KEY, "1");
  }
  setXhsLoginBoxVisible(true);
}

function applyQrcodeToUi(qrcode) {
  if (!qrcode) return;
  const msgEl = $("#xhsMcpLoginMsg");
  const img = $("#xhsQrcodeImg");
  if (qrcode.alreadyLoggedIn) {
    if (msgEl) msgEl.textContent = qrcode.message || "已登录";
    img?.classList.add("hidden");
    return;
  }
  if (qrcode.imageDataUrl && img) {
    img.src = qrcode.imageDataUrl;
    img.classList.remove("hidden");
    if (msgEl) {
      msgEl.textContent =
        qrcode.message || "请用小红书 App 扫码，完成后点「刷新状态」。";
    }
  } else if (msgEl && qrcode.message) {
    msgEl.textContent = qrcode.message;
  }
}

function formatResearchLimits(limits) {
  if (!limits) return "每批 3 词 · 间隔约 12 秒 · 批间约 45 秒";
  const sec = Math.round((limits.delayBetweenSearchesMs || 12000) / 1000);
  const batchPause = Math.round((limits.batchPauseMs || 45000) / 1000);
  const batch = limits.maxSearchesPerRun ?? 3;
  const maxTotal = limits.maxTotalKeywordSearches ?? 12;
  return `每批 ${batch} 词 · 词间 ${sec}s · 批间 ${batchPause}s · 单次最多 ${maxTotal} 词`;
}

/** 前端等待调研完成的最长时间（含 MCP 分批搜词 + 多轮 LLM，留足余量） */
function getFastResearch() {
  return $("#fastResearch")?.checked !== false;
}

function computeResearchTimeoutMs(useXhsMcp) {
  const fast = getFastResearch();
  if (!useXhsMcp) return fast ? 10 * 60_000 : 15 * 60_000;

  const lim = state.xhsResearchLimits || {};
  const maxKw = fast
    ? Math.min(lim.maxTotalKeywordSearches ?? 12, 4)
    : lim.maxTotalKeywordSearches ?? 12;
  const batchSize = lim.maxSearchesPerRun ?? 3;
  const delay = fast
    ? Math.min(lim.delayBetweenSearchesMs ?? 12_000, 10_000)
    : lim.delayBetweenSearchesMs ?? 12_000;
  const batchPause = fast
    ? Math.min(lim.batchPauseMs ?? 45_000, 20_000)
    : lim.batchPauseMs ?? 45_000;
  const batches = Math.max(1, Math.ceil(maxKw / batchSize));
  const searchMs = maxKw * delay + (batches - 1) * batchPause;
  const enrichMs = fast ? 0 : (lim.maxNoteDetailFetches ?? 4) * 35_000;
  const llmMs = fast ? 8 * 60_000 : 18 * 60_000;
  const buffer = fast ? 4 * 60_000 : 8 * 60_000;
  const total = searchMs + enrichMs + llmMs + buffer;
  const cap = fast ? 25 * 60_000 : 60 * 60_000;
  const floor = fast ? 12 * 60_000 : 28 * 60_000;
  return Math.min(Math.max(total, floor), cap);
}

function showXhsDefenderHint(msgEl, message) {
  if (!msgEl) return;
  msgEl.innerHTML = `<span class="xhs-defender-warn">${escapeHtml(message || "Windows 安全中心可能拦截了 MCP 浏览器组件。")}</span><br><span class="muted">请右键「以管理员身份运行」E:\\tools\\xiaohongshu-mcp\\fix-defender.ps1，或手动添加排除项后点「打开登录窗口」。</span>`;
}

function isXhsQrcodeCooldownActive() {
  const until = Number(localStorage.getItem(XHS_QRCODE_COOLDOWN_KEY) || 0);
  return until > Date.now();
}

function setXhsQrcodeCooldown() {
  localStorage.setItem(
    XHS_QRCODE_COOLDOWN_KEY,
    String(Date.now() + XHS_QRCODE_COOLDOWN_MS)
  );
}

function formatXhsCooldownRemain() {
  const until = Number(localStorage.getItem(XHS_QRCODE_COOLDOWN_KEY) || 0);
  const min = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return `约 ${min} 分钟`;
}

function showXhsRateLimitHint(msgEl, message) {
  if (!msgEl) return;
  const remain = isXhsQrcodeCooldownActive() ? formatXhsCooldownRemain() : "20～40 分钟";
  msgEl.innerHTML = `<span class="xhs-defender-warn">${escapeHtml(
    message ||
      "小红书风控：登录请求过于频繁（Requests too frequent / Security Verification）。"
  )}</span><br><span class="muted">请<strong>停止</strong>反复点「获取二维码」「启动 MCP」「打开登录窗口」。冷却 ${remain} 后只试一次「打开登录窗口」；可先点「清除登录缓存」。</span>`;
}

function applyXhsLoginButtonState() {
  const cooling = isXhsQrcodeCooldownActive();
  for (const id of ["btnXhsQrcode", "btnXhsStart", "btnXhsLoginWindow"]) {
    const el = $(id);
    if (el) el.disabled = cooling;
  }
}

async function openXhsLoginWindow() {
  if (isXhsQrcodeCooldownActive()) {
    showXhsRateLimitHint($("#xhsMcpLoginMsg"));
    toast(`风控冷却中，请 ${formatXhsCooldownRemain()} 后再打开登录窗口`, true);
    return;
  }
  const btn = $("#btnXhsLoginWindow");
  const prev = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "打开中…";
  }
  try {
    const data = await api("/api/xhs-mcp/login-window", { method: "POST" });
    const msgEl = $("#xhsMcpLoginMsg");
    if (data.ok) {
      if (msgEl) msgEl.textContent = data.message;
      toast("登录窗口已打开，请扫码后点「刷新状态」");
    } else {
      if (msgEl) msgEl.textContent = data.message;
      toast(data.message || "打开失败", true);
    }
  } finally {
    if (btn) {
      btn.disabled = isXhsQrcodeCooldownActive();
      btn.textContent = prev;
    }
    applyXhsLoginButtonState();
  }
}

async function startXhsMcpAndLogin() {
  await ensureXhsMcpChecked();
  const btn = $("#btnXhsStart");
  const prev = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "启动中…";
  }
  const hint = $("#xhsMcpHint");
  const msgEl = $("#xhsMcpLoginMsg");
  if (hint) hint.textContent = "正在启动调研小号 MCP…";

  try {
    const data = await api("/api/xhs-mcp/start", { method: "POST" }, 120_000);
    if (data.researchLimits) state.xhsResearchLimits = data.researchLimits;
    state.xhsMcpStatus = data.status || null;

    if (!data.ok) {
      if (hint) hint.textContent = data.message || "启动失败";
      toast(data.message || "启动失败", true);
      return;
    }

    const limits = formatResearchLimits(data.researchLimits);
    const url = data.status?.mcpUrl || "http://127.0.0.1:18060";

    if (data.status?.loggedIn) {
      if (hint) hint.textContent = `小号 MCP 已登录 · ${url}`;
      if (msgEl) msgEl.textContent = `登录正常。调研：${limits}`;
      $("#xhsQrcodeImg")?.classList.add("hidden");
      updateHeaderXhsMcpBadge();
      toast("小号 MCP 已登录，可以开始调研");
      return;
    }

    if (hint) hint.textContent = `MCP 在线 · 请登录 · ${url}`;

    const qr = data.qrcode;
    if (qr?.rateLimited || data.status?.rateLimited) {
      setXhsQrcodeCooldown();
      showXhsRateLimitHint(msgEl, qr?.message || data.status?.message);
      $("#xhsQrcodeImg")?.classList.add("hidden");
      toast("MCP 已启动。小红书风控冷却中，请勿重复点登录", true);
      applyXhsLoginButtonState();
      return;
    }

    if (qr?.defenderBlocked || data.status?.defenderBlocked) {
      showXhsDefenderHint(msgEl, qr?.message || data.status?.message);
      $("#xhsQrcodeImg")?.classList.add("hidden");
      toast("MCP 已启动。Windows 安全中心拦截了二维码，请点「打开登录窗口」", true);
      return;
    }

    if (qr?.imageDataUrl) {
      applyQrcodeToUi(qr);
      if (msgEl) {
        msgEl.textContent = qr.message || "请用小红书 App 扫码，完成后点「刷新状态」。";
      }
      toast("MCP 已就绪，请扫码登录");
      return;
    }

    if (msgEl) {
      msgEl.textContent =
        qr?.message ||
        "MCP 已启动。请点「获取登录二维码」或「打开登录窗口」扫码（启动时不再自动拉二维码，避免触发风控）。";
    }
    toast("MCP 已启动，请登录后再调研");
  } finally {
    if (btn) {
      btn.disabled = isXhsQrcodeCooldownActive();
      btn.textContent = prev;
    }
    applyXhsLoginButtonState();
  }
}

async function clearXhsMcpCookies() {
  if (
    !confirm(
      "清除 MCP 本地登录缓存？\n清除后请等待 15～30 分钟再尝试登录，避免继续触发「请求过于频繁」。"
    )
  ) {
    return;
  }
  const msgEl = $("#xhsMcpLoginMsg");
  try {
    const data = await api("/api/xhs-mcp/clear-cookies", { method: "POST" });
    if (msgEl) msgEl.textContent = data.message;
    if (data.ok) {
      setXhsQrcodeCooldown();
      applyXhsLoginButtonState();
    }
    toast(data.message, !data.ok);
    await refreshXhsMcpStatus();
  } catch (e) {
    toast(e?.message || String(e), true);
  }
}

async function ensureXhsMcpReadyForResearch() {
  if (!getUseXhsMcp()) return true;
  await ensureXhsMcpChecked();
  const st = state.xhsMcpStatus || (await refreshXhsMcpStatus());
  if (st?.online && st?.loggedIn) return true;

  if (st?.rateLimited || isXhsQrcodeCooldownActive()) {
    const go = confirm(
      "调研小号处于风控冷却（请求过于频繁）。\n\n建议等待 20～40 分钟后再登录，或取消勾选「调研小号」做纯 AI 调研。\n\n仍继续（无小红书样本）？"
    );
    return go;
  }

  if (!st?.online) {
    const go = confirm(
      "调研小号 MCP 未连接。\n\n请手动点「启动调研小号 MCP」并登录一次；不要反复点获取二维码。\n\n仍继续则仅 AI 分析（无样本）。"
    );
    return go;
  }

  if (!st?.loggedIn) {
    const go = confirm(
      "调研小号未登录。\n\n请点「打开登录窗口」扫码一次，成功后点「刷新状态」。不要连续点「获取二维码」。\n\n仍继续则仅 AI 分析（无样本）？"
    );
    return go;
  }
  return true;
}

function setXhsLoginBoxVisible(show) {
  $("#xhsMcpLoginBox")?.classList.toggle("hidden", !show);
}

async function refreshXhsMcpStatus() {
  const hint = $("#xhsMcpHint");
  const msgEl = $("#xhsMcpLoginMsg");
  if (!hint) return null;

  if (!getUseXhsMcp()) {
    setXhsLoginBoxVisible(false);
    hint.textContent = "未勾选：纯 AI 分析。勾选：小号 MCP 仅搜样本，不发布";
    state.xhsMcpStatus = null;
    updateHeaderXhsMcpBadge();
    return null;
  }

  setXhsLoginBoxVisible(true);
  hint.textContent = "正在检测小号 MCP…";
  if (msgEl) msgEl.textContent = "";

  try {
    const data = await api("/api/xhs-mcp/status");
    state.xhsMcpStatus = data;
    if (data.researchLimits) state.xhsResearchLimits = data.researchLimits;
    const url = data.mcpUrl || "http://127.0.0.1:18060";

    if (!data.online) {
      hint.textContent = `MCP 未连接（${url}）`;
      if (msgEl) {
        msgEl.textContent =
          data.hint ||
          "请点「启动调研小号 MCP」，或手动运行 E:\\tools\\xiaohongshu-mcp 下的程序。";
      }
    } else if (data.defenderBlocked) {
      hint.textContent = `MCP 在线 · 安全软件拦截（${url}）`;
      showXhsDefenderHint(msgEl, data.message);
    } else if (data.rateLimited) {
      setXhsQrcodeCooldown();
      hint.textContent = `MCP 在线 · 登录风控冷却（${url}）`;
      showXhsRateLimitHint(msgEl, data.message);
    } else if (!data.loggedIn) {
      hint.textContent = `MCP 在线 · 未登录（${url}）`;
      if (msgEl) {
        msgEl.textContent =
          data.message ||
          "请点「获取登录二维码」，用小红书 App 扫码后再开始调研。";
      }
    } else {
      hint.textContent = `小号 MCP 已登录 · ${url}`;
      if (msgEl) {
        msgEl.textContent = `登录正常。调研：${formatResearchLimits(state.xhsResearchLimits)}`;
      }
      $("#xhsQrcodeImg")?.classList.add("hidden");
    }
    return data;
  } catch (e) {
    hint.textContent = "MCP 状态检测失败（请 npm run build 后重启控制台）";
    if (msgEl) msgEl.textContent = e?.message || String(e);
    state.xhsMcpStatus = null;
    updateHeaderXhsMcpBadge();
    return null;
  } finally {
    updateHeaderXhsMcpBadge();
    applyXhsLoginButtonState();
  }
}

async function loadXhsQrcode() {
  if (isXhsQrcodeCooldownActive()) {
    const msgEl = $("#xhsMcpLoginMsg");
    showXhsRateLimitHint(msgEl);
    toast(`风控冷却中，请 ${formatXhsCooldownRemain()} 后再试`, true);
    return;
  }
  const btn = $("#btnXhsQrcode");
  const prev = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "获取中…";
  }
  try {
    const data = await api("/api/xhs-mcp/qrcode", { method: "POST" });
    const msgEl = $("#xhsMcpLoginMsg");
    const img = $("#xhsQrcodeImg");

    if (data.alreadyLoggedIn) {
      toast("已登录，无需扫码");
      if (msgEl) msgEl.textContent = data.message || "当前已登录";
      img?.classList.add("hidden");
      await refreshXhsMcpStatus();
      return;
    }

    if (data.defenderBlocked) {
      showXhsDefenderHint(msgEl, data.message);
      img?.classList.add("hidden");
      toast("二维码被安全软件拦截，请点「打开登录窗口」", true);
      return;
    }

    if (data.rateLimited) {
      setXhsQrcodeCooldown();
      showXhsRateLimitHint(msgEl, data.message);
      img?.classList.add("hidden");
      applyXhsLoginButtonState();
      toast("小红书风控：请求过于频繁，请稍后再试", true);
      return;
    }

    if (data.imageDataUrl && img) {
      img.src = data.imageDataUrl;
      img.classList.remove("hidden");
      if (msgEl) {
        msgEl.textContent =
          data.message || "请用小红书 App 扫码，完成后点「刷新状态」。";
      }
      toast("二维码已显示，请扫码登录");
    } else {
      if (msgEl) msgEl.textContent = data.message || "未能获取二维码";
      toast("未能获取二维码，请点「打开登录窗口」", true);
    }
  } finally {
    if (btn) {
      btn.disabled = isXhsQrcodeCooldownActive();
      btn.textContent = prev;
    }
    applyXhsLoginButtonState();
  }
}

async function updateXhsMcpHint() {
  await refreshXhsMcpStatus();
}

function initXhsMcpOption() {
  const el = $("#useXhsMcp");
  if (!el) return;
  el.checked = localStorage.getItem(XHS_MCP_KEY) === "1";
  el.addEventListener("change", () => {
    localStorage.setItem(XHS_MCP_KEY, el.checked ? "1" : "0");
    updateXhsMcpHint();
  });
  const fastEl = $("#fastResearch");
  if (fastEl) {
    const saved = localStorage.getItem(FAST_RESEARCH_KEY);
    fastEl.checked = saved !== "0";
    fastEl.addEventListener("change", () => {
      localStorage.setItem(FAST_RESEARCH_KEY, fastEl.checked ? "1" : "0");
    });
  }
  $("#btnXhsLoginWindow")?.addEventListener("click", () =>
    openXhsLoginWindow().catch((e) => toast(e.message, true))
  );
  $("#btnXhsStart")?.addEventListener("click", () =>
    startXhsMcpAndLogin().catch((e) => toast(e.message, true))
  );
  $("#btnXhsRefresh")?.addEventListener("click", () =>
    refreshXhsMcpStatus().catch((e) => toast(e.message, true))
  );
  $("#btnXhsQrcode")?.addEventListener("click", () =>
    loadXhsQrcode().catch((e) => toast(e.message, true))
  );
  $("#btnXhsClearCookies")?.addEventListener("click", () =>
    clearXhsMcpCookies().catch((e) => toast(e.message, true))
  );
  updateXhsMcpHint();
  applyXhsLoginButtonState();
  const manualEl = $("#manualSampleUrls");
  if (manualEl) {
    const saved = localStorage.getItem(MANUAL_URLS_KEY);
    if (saved) manualEl.value = saved;
    manualEl.addEventListener("change", () => {
      localStorage.setItem(MANUAL_URLS_KEY, manualEl.value.trim());
    });
  }
}

async function preflightLlmBeforeResearch() {
  if (
    lastPreflightOkAt > 0 &&
    Date.now() - lastPreflightOkAt < PREFLIGHT_CACHE_MS &&
    state.config?.llmReady
  ) {
    return { summary: "API 最近已检测", latency: "" };
  }

  await loadConfig();

  const cfg = state.config?.llm || {};
  const provider = cfg.provider || $("#llmProvider")?.value || "custom";
  const model = cfg.model || getSelectedLlmModel();
  const baseUrl = provider === "custom" ? cfg.baseUrl || $("#llmBaseUrl")?.value?.trim() : undefined;

  let data;
  try {
    data = await api(
      "/api/settings/llm/test",
      {
        method: "POST",
        body: JSON.stringify({
          provider,
          model,
          ...(baseUrl ? { baseUrl } : {}),
        }),
      },
      90_000
    );
  } catch (e) {
    const msg = e?.message || String(e);
    if (/404|Not Found/i.test(msg)) {
      data = await api("/api/llm/preflight", { method: "POST" }, 90_000);
    } else if (/请先填写 API Key|未保存|保存配置/.test(msg)) {
      throw new Error(
        `${msg}\n\n说明：设置页「API 自检」可能用的是输入框里的 Key；调研必须使用已保存的配置。请点「保存 API 配置」后再调研。`
      );
    } else {
      throw e;
    }
  }

  if (!data?.ok) {
    const msg =
      data.summary ||
      data.connection?.error ||
      data.connection?.hint ||
      "大模型 API 不可用";
    throw new Error(msg);
  }

  if (state.config) {
    state.config.llmReady = true;
    updateHeaderLlmBadge();
  }
  const ms = data.connection?.latencyMs;
  const latency = ms != null ? ` · ${ms}ms` : "";
  lastPreflightOkAt = Date.now();
  return { summary: data.summary, latency };
}

async function runViralResearch() {
  const workMode = getWorkMode();
  const scenarioTopic = $("#scenarioTopic")?.value?.trim() || "";
  const projectRoot = $("#projectRoot").value.trim();
  if (workMode === "expert") {
    if (!scenarioTopic) {
      toast("专家模式请填写行业/场景，如：中小型模具企业生产管理", true);
      return;
    }
    localStorage.setItem(SCENARIO_TOPIC_KEY, scenarioTopic);
  } else if (!projectRoot) {
    toast("请先选择项目路径", true);
    return;
  }

  $("#btnResearch").disabled = true;
  showResearchLoading("正在检测大模型 API（连接与可用性）…");

  try {
    const pf = await preflightLlmBeforeResearch();
    toast(`API 可用${pf.latency}，开始调研…`);
  } catch (e) {
    const msg = e?.message || String(e);
    showResearchError(msg);
    toast(msg.split("\n")[0], true);
    $("#btnResearch").disabled = false;
    if (/Key|未配置|未提供|保存 API|保存配置/.test(msg)) {
      switchView("settings");
    }
    return;
  }

  const useXhsMcp = getUseXhsMcp();
  const timeoutMs = computeResearchTimeoutMs(useXhsMcp);
  const timeoutMin = Math.round(timeoutMs / 60_000);

  if (useXhsMcp) {
    const ready = await ensureXhsMcpReadyForResearch();
    if (!ready) {
      $("#btnResearch").disabled = false;
      return;
    }
  }

  const useWeb = getUseWebSearch();
  const expert = workMode === "expert";
  showResearchLoading(
    expert
      ? useXhsMcp
        ? `专家引流调研：行业分析 + 热帖采样 + 一体化方案（约 10～20 分钟）…`
        : useWeb
          ? `专家引流调研：行业分析 + 互联网采样 + 方案 + 配图建议（约 10～15 分钟）…`
          : `专家引流调研：行业分析 + 方案生成（约 8～12 分钟）…`
      : useXhsMcp
        ? getFastResearch()
          ? `快速调研：AI + 小红书（约 4 个关键词，预计 8～15 分钟）…`
          : `完整调研：AI + 小红书（${formatResearchLimits(state.xhsResearchLimits)}，约 ${timeoutMin} 分钟）…`
        : getFastResearch()
          ? "快速调研：纯 AI（约 5～8 分钟）…"
          : "正在调研：深度扫描 → 产品理解 → 关键词（约 10 分钟，纯 AI）…"
  );
  toast(
    useXhsMcp
      ? `调研中，预计最长约 ${timeoutMin} 分钟`
      : "调研中（纯 AI）"
  );

  try {
    const manualSampleUrls = getManualSampleUrlsFromUi();
    if ($("#manualSampleUrls")?.value?.trim()) {
      localStorage.setItem(MANUAL_URLS_KEY, $("#manualSampleUrls").value.trim());
    }
    const data = await api(
      "/api/research/viral",
      {
        method: "POST",
        body: JSON.stringify({
          projectRoot: expert ? "" : projectRoot,
          mode: workMode,
          scenarioTopic: expert ? scenarioTopic : undefined,
          useXhsMcp,
          useMpDataConsole: getUseMpDataConsole(),
          useWebSearch: useWeb,
          researchSources: getResearchSourcesPayload(),
          fastMode: getFastResearch(),
          manualSampleUrls,
        }),
      },
      timeoutMs
    );
    showResearchResult(data);
    const tv = data.topicValidation;
    if (tv?.items?.length) {
      const ok = tv.items.filter((i) => i.ok && i.topics?.length).length;
      toast(`调研完成 · redbook 已校验 ${ok}/${tv.items.length} 个话题词`);
    } else if (tv?.skippedReason) {
      toast("调研完成 · 未做 redbook 话题校验");
    } else {
      toast("调研完成");
    }
  } catch (e) {
    const msg = e?.message || String(e);
    showResearchError(msg);
    toast(msg, true);
  } finally {
    $("#btnResearch").disabled = false;
  }
}

function getSelectedLlmModel() {
  const providerSel = $("#llmProvider")?.value;
  const preset = state.llmProviders?.find((p) => p.id === providerSel);
  const modelSel = $("#llmModelSelect");
  if (preset?.models?.length && modelSel && !modelSel.classList.contains("hidden")) {
    return modelSel.value.trim();
  }
  return $("#llmModel")?.value.trim() || "";
}

function renderLlmModelField(preset, currentModel) {
  const modelSelect = $("#llmModelSelect");
  const modelInput = $("#llmModel");
  if (!preset || preset.id === "custom" || !preset.models?.length) {
    modelSelect.classList.add("hidden");
    modelInput.classList.remove("hidden");
    modelInput.value = currentModel || "";
    return;
  }
  modelSelect.classList.remove("hidden");
  modelInput.classList.add("hidden");
  modelSelect.innerHTML = "";
  for (const m of preset.models) {
    const opt = document.createElement("option");
    opt.value = m.id;
    opt.textContent = m.label;
    modelSelect.appendChild(opt);
  }
  const match = preset.models.find((m) => m.id === currentModel);
  modelSelect.value = match ? match.id : preset.defaultModel;
  modelInput.value = modelSelect.value;
}

function applyLlmProviderToForm(providerId, { keepModel = false } = {}) {
  const preset = state.llmProviders?.find((p) => p.id === providerId);
  const baseInput = $("#llmBaseUrl");
  if (!preset) return;

  if (preset.id === "custom") {
    baseInput.removeAttribute("readonly");
    if (!keepModel) {
      renderLlmModelField(preset, $("#llmModel").value);
    }
    return;
  }

  baseInput.value = preset.baseUrl;
  baseInput.setAttribute("readonly", "readonly");
  const model = keepModel ? getSelectedLlmModel() || preset.defaultModel : preset.defaultModel;
  renderLlmModelField(preset, model);
  if (preset.keyPlaceholder) {
    $("#llmApiKey").placeholder = preset.keyPlaceholder;
  }
}

function initLlmProviderUi() {
  if (state.llmUiInited) return;
  state.llmUiInited = true;

  const providerSel = $("#llmProvider");
  for (const p of state.llmProviders || []) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.name;
    providerSel.appendChild(opt);
  }

  providerSel.addEventListener("change", () => {
    applyLlmProviderToForm(providerSel.value);
  });

  $("#llmModelSelect").addEventListener("change", (e) => {
    $("#llmModel").value = e.target.value;
  });
}

function renderLlmTestResult(data) {
  const box = $("#llmTestResult");
  if (!box) return;
  box.classList.remove("hidden", "ok", "warn", "fail");

  if (data.ok && data.balance?.status === "ok") {
    box.classList.add("ok");
  } else if (data.ok) {
    box.classList.add("warn");
  } else {
    box.classList.add("fail");
  }

  const conn = data.connection || {};
  const bal = data.balance || {};
  const lines = [];

  if (conn.ok) {
    lines.push(
      `连接：通过（${conn.latencyMs}ms）${conn.reply ? `，模型回复：${conn.reply}` : ""}`
    );
    if (data.usage?.totalTokens) {
      lines.push(`Token：本次测试约 ${data.usage.totalTokens} tokens`);
    }
  } else {
    lines.push(`连接：失败 — ${conn.error || "未知错误"}`);
    if (conn.hint) lines.push(`提示：${conn.hint}`);
  }

  if (bal.message) {
    const balLabel =
      bal.status === "ok"
        ? "余额"
        : bal.status === "error"
          ? "余额/额度"
          : "余额查询";
    lines.push(`${balLabel}：${bal.message}`);
  }

  box.innerHTML = `<strong>${data.summary || (data.ok ? "自检完成" : "自检失败")}</strong><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`;
}

async function testLlmApi() {
  const btn = $("#btnTestLlm");
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = "自检中…";
  $("#llmTestResult")?.classList.add("hidden");

  try {
    const apiKey = $("#llmApiKey").value.trim();
    const provider = $("#llmProvider").value;
    const baseUrl = $("#llmBaseUrl").value.trim();
    const model = getSelectedLlmModel();

    if (!apiKey && !state.config?.llmReady) {
      toast("请先填写 API Key", true);
      return;
    }

    const data = await api("/api/settings/llm/test", {
      method: "POST",
      body: JSON.stringify({
        apiKey: apiKey || undefined,
        provider,
        baseUrl: provider === "custom" ? baseUrl : undefined,
        model,
      }),
    });

    renderLlmTestResult(data);
    if (data.ok && state.config) {
      state.config.llmReady = true;
      updateHeaderLlmBadge();
      updateHeaderXhsMcpBadge();
    }
    if (data.ok) {
      toast(
        apiKey
          ? "API 自检通过。若要用于调研，请点「保存 API 配置」"
          : "API 自检通过（已用已保存的配置）"
      );
    } else {
      toast("API 自检未通过", true);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
}

async function saveLlmSettings() {
  const apiKey = $("#llmApiKey").value.trim();
  const provider = $("#llmProvider").value;
  const baseUrl = $("#llmBaseUrl").value.trim();
  const model = getSelectedLlmModel();
  if (!apiKey && !state.config?.llmReady) {
    toast("请填写 API Key", true);
    return;
  }
  await api("/api/settings/llm", {
    method: "POST",
    body: JSON.stringify({
      apiKey: apiKey || undefined,
      provider: provider || undefined,
      baseUrl: provider === "custom" ? baseUrl || undefined : undefined,
      model: model || undefined,
    }),
  });
  $("#llmApiKey").value = "";
  toast("API 配置已保存到 project-matrix.config.json");
  await loadConfig();
}

async function loadConfig() {
  state.config = await api("/api/config");
  state.llmProviders = state.config.llmProviders || [];
  const providerId =
    state.config.llm?.provider ||
    state.llmProviders.find((p) => p.baseUrl === state.config.llm?.baseUrl)?.id ||
    "deepseek";

  initLlmProviderUi();
  $("#llmProvider").value = providerId;
  applyLlmProviderToForm(providerId, {
    keepModel: true,
  });
  if (state.config.llm) {
    if (providerId === "custom") {
      $("#llmBaseUrl").value = state.config.llm.baseUrl || "";
    }
    renderLlmModelField(
      state.llmProviders.find((p) => p.id === providerId),
      state.config.llm.model || ""
    );
  }
  const llmEl = $("#llmStatus");
  if (state.config.llmReady) {
    llmEl.textContent = "已保存，可使用爆款调研；右上角会显示当前模型";
  } else {
    llmEl.textContent = "请填写 API Key，自检通过后保存配置";
  }
  const rm = state.config?.platforms?.xiaohongshu?.researchMode;
  if (rm) {
    state.xhsResearchLimits = {
      maxSearchesPerRun: rm.maxSearchesPerRun ?? 3,
      delayBetweenSearchesMs: rm.delayBetweenSearchesMs ?? 12000,
      batchPauseMs: rm.batchPauseMs ?? 45000,
      maxTotalKeywordSearches: rm.maxTotalKeywordSearches ?? 12,
      maxNoteDetailFetches: rm.maxNoteDetailFetches ?? 6,
    };
  }
  updateHeaderLlmBadge();
  updateHeaderXhsMcpBadge();
  const presets = [];
  try {
    const { presets: p } = await api("/api/project-presets");
    presets.push(...(p || []).map((x) => x.path));
  } catch {
    /* ignore */
  }
  if (state.config?.projectRoots) {
    presets.push(...Object.values(state.config.projectRoots));
  }
  renderRecentProjects(presets);
  if (state.config?.projectRoots?.["wps-quotation"] && !localStorage.getItem("pm_projectRoot")) {
    setProjectRoot(state.config.projectRoots["wps-quotation"], false);
  }
}

function updateEmptyStateAfterScan(count) {
  const title = $("#emptyStateTitle");
  const hint = $("#emptyStateHint");
  if (title) {
    title.textContent =
      count > 0 ? "已生成全功能概览卖点" : "未识别到项目材料，请检查 README";
  }
  if (hint) {
    hint.textContent = "下一步：点击左侧蓝色「AI 爆款调研」，报告将显示在这里";
  }
}

async function tryLoadLatestResearch(projectRoot, { toastOnLoad = false } = {}) {
  try {
    const data = await api(
      `/api/research/latest?projectRoot=${encodeURIComponent(projectRoot)}`
    );
    if (data.found && data.markdown) {
      showResearchResult(data);
      if (toastOnLoad) {
        toast("已加载该项目最近一次调研报告");
      }
      return true;
    }
  } catch {
    /* no prior report */
  }
  return false;
}

async function scan({ silent = false } = {}) {
  const projectRoot = $("#projectRoot").value.trim();
  if (!projectRoot) {
    if (!silent) toast("请先选择或填写项目路径", true);
    return;
  }
  setProjectRoot(projectRoot);
  const data = await api("/api/scan", {
    method: "POST",
    body: JSON.stringify({ projectRoot }),
  });
  state.sellingPoints = data.sellingPoints || [];
  renderSellingPoints();
  updateEmptyStateAfterScan(state.sellingPoints.length);
  if (!silent) {
    toast("已生成「全功能概览」卖点，请点「AI 爆款调研」");
  }
  await refreshCampaigns();
}

async function plan() {
  const projectRoot = $("#projectRoot").value.trim() || state.projectRoot;
  if (!projectRoot) {
    toast("请先选择或填写项目路径", true);
    return;
  }
  setProjectRoot(projectRoot);
  if (!state.sellingPoints?.length) {
    toast("请先点击「扫描卖点」，再批量规划", true);
    return;
  }

  const btn = $("#btnPlanAll");
  const prev = btn?.textContent;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "规划中…";
  }

  try {
    const ids = selectedSellingPointIds();
    const includeEnglish = $("#chkIncludeEnglish")?.checked === true;
    const data = await api("/api/plan", {
      method: "POST",
      body: JSON.stringify({
        projectRoot,
        sellingPointIds: ids.length ? ids : undefined,
        includeEnglish,
      }),
    });
    const n = data.count ?? 0;
    await refreshCampaigns();
    if (n === 0) {
      toast("未生成活动：请确认已扫描卖点", true);
      return;
    }
    const first = data.campaigns?.[0]?.campaignId;
    if (first) {
      await selectCampaign(first);
    }
    const platformHint = includeEnglish
      ? "全功能概览 × 小红书+公众号+头条+X+LinkedIn+Facebook"
      : "全功能概览 × 小红书+公众号+头条";
    toast(
      `批量规划完成：已创建 ${n} 条活动（${platformHint}）。请在「活动队列」选择后点「生成草稿」`
    );
  } catch (e) {
    toast(e?.message || String(e), true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prev || "批量规划";
    }
  }
}

async function refreshCampaigns() {
  const projectRoot = $("#projectRoot").value.trim() || state.projectRoot;
  state.campaigns = await api(
    `/api/campaigns?projectRoot=${encodeURIComponent(projectRoot)}`
  );
  renderCampaigns();
}

async function removeCampaign(campaignId) {
  const projectRoot = $("#projectRoot").value.trim() || state.projectRoot;
  if (!projectRoot) {
    toast("请先选择项目路径", true);
    return;
  }
  if (
    !confirm(
      "确定删除这条活动？\n将同时删除队列记录及已生成的草稿文件（若有）。"
    )
  ) {
    return;
  }
  await api("/api/campaigns/delete", {
    method: "POST",
    body: JSON.stringify({ projectRoot, campaignId }),
  });
  if (state.selectedCampaignId === campaignId) {
    state.selectedCampaignId = null;
    $("#btnRecordingScript").disabled = true;
    $("#detail")?.classList.add("hidden");
    $("#emptyState")?.classList.remove("hidden");
  }
  await refreshCampaigns();
  toast("活动已删除");
}

async function generate() {
  if (!state.selectedCampaignId) {
    toast("请先选择一条活动", true);
    return;
  }
  toast("正在生成…");
  const data = await api("/api/generate", {
    method: "POST",
    body: JSON.stringify({
      projectRoot: state.projectRoot,
      campaignId: state.selectedCampaignId,
    }),
  });
  $("#tabPreview").innerHTML = mdToHtml(data.preview);
  toast("草稿已生成，请审阅后发布");
  await refreshCampaigns();
  await selectCampaign(state.selectedCampaignId);
}

async function publish() {
  if (!state.selectedCampaignId) return;
  if (
    !confirm(
      "确认已将内容审阅完毕？\n将尝试发布到小红书（需 MCP）和公众号草稿箱。"
    )
  ) {
    return;
  }
  const data = await api("/api/publish", {
    method: "POST",
    body: JSON.stringify({
      projectRoot: state.projectRoot,
      campaignId: state.selectedCampaignId,
      confirmed: true,
    }),
  });
  $("#publishLog").textContent = JSON.stringify(data.logs, null, 2);
  document.querySelector('.tab[data-tab="log"]').click();
  toast("发布请求已完成，见发布日志");
  await refreshCampaigns();
}

const TAB_PANELS = {
  preview: "#tabPreview",
  xhs: "#tabXhs",
  wechat: "#tabWechat",
  toutiao: "#tabToutiao",
  x: "#tabX",
  linkedin: "#tabLinkedin",
  screenshots: "#tabScreenshots",
  log: "#tabLog",
  video: "#tabVideo",
};

function setupTabs() {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
      tab.classList.add("active");
      const name = tab.dataset.tab;
      for (const [key, sel] of Object.entries(TAB_PANELS)) {
        $(sel).classList.toggle("hidden", key !== name);
      }
    });
  });
}

initAppNavigation();
initWorkMode();
initXhsMcpOption();
initMpDataConsoleOption();
initWebSearchOption();
initToolKnowledgeBaseOption();
initWechatConsolePage();
$("#projectRoot").value = state.projectRoot;
renderRecentProjects();

$("#btnPickFolder").addEventListener("click", () =>
  pickProjectFolder().catch((e) => toast(e.message, true))
);
$("#recentProjects").addEventListener("change", (e) => {
  const v = e.target.value;
  if (v) {
    setProjectRoot(v, false);
    toast("已切换项目路径");
  }
});
$("#btnScan").addEventListener("click", () => scan().catch((e) => toast(e.message, true)));
$("#btnResearch").addEventListener("click", () =>
  runViralResearch().catch((e) => toast(e.message, true))
);
$("#btnCloseResearch")?.addEventListener("click", hideResearchView);
$("#btnCopyResearch")?.addEventListener("click", () =>
  copyResearchReport().catch((e) => toast(e.message, true))
);
$("#btnTestLlm").addEventListener("click", () =>
  testLlmApi().catch((e) => toast(e.message, true))
);
$("#btnSaveLlm").addEventListener("click", () =>
  saveLlmSettings().catch((e) => toast(e.message, true))
);
$("#btnPlanAll").addEventListener("click", () => plan().catch((e) => toast(e.message, true)));
$("#btnRefreshCampaigns").addEventListener("click", () =>
  refreshCampaigns().catch((e) => toast(e.message, true))
);
$("#btnGenerate").addEventListener("click", () =>
  generate().catch((e) => toast(e.message, true))
);
$("#btnPublish").addEventListener("click", () =>
  publish().catch((e) => toast(e.message, true))
);
$("#btnDeleteCampaign")?.addEventListener("click", () => {
  if (!state.selectedCampaignId) return;
  removeCampaign(state.selectedCampaignId).catch((e) => toast(e.message, true));
});
$("#btnLaunchScreenArc").addEventListener("click", () =>
  api("/api/screenarc/launch", { method: "POST" })
    .then((d) => toast(d.message || "已启动"))
    .catch((e) => toast(e.message, true))
);
$("#btnRecordingScript").addEventListener("click", async () => {
  if (!state.selectedCampaignId) return;
  const text = await fetch(
    `/api/screenarc/recording-script?projectRoot=${encodeURIComponent(state.projectRoot)}&campaignId=${encodeURIComponent(state.selectedCampaignId)}`
  ).then((r) => r.text());
  await navigator.clipboard.writeText(text);
  toast("录制脚本已复制到剪贴板");
});

setupTabs();
loadScreenArc();
loadHealth();
loadConfig()
  .then(() => scan({ silent: true }).catch(() => {}))
  .catch(() => {});
