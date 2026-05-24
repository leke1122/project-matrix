const $ = (sel) => document.querySelector(sel);

const RECENT_KEY = "pm_recentProjects";
const XHS_MCP_KEY = "pm_useXhsMcp";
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
};

function switchView(view) {
  state.currentView = view;
  $("#viewWorkspace")?.classList.toggle("hidden", view !== "workspace");
  $("#viewSettings")?.classList.toggle("hidden", view !== "settings");
  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });
  if (view === "settings") {
    location.hash = "settings";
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

function initAppNavigation() {
  document.querySelectorAll(".nav-link").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view || "workspace"));
  });
  $("#llmStatusBadge")?.addEventListener("click", () => switchView("settings"));

  if (location.hash === "#settings") {
    switchView("settings");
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
      throw new Error("请求超时（超过 5 分钟），请检查 AI 接口或网络后重试");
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
  const sorted = [...state.sellingPoints].sort((a, b) => {
    if (a.kind === "overview") return -1;
    if (b.kind === "overview") return 1;
    return 0;
  });
  for (const sp of sorted) {
    const li = document.createElement("li");
    const isOverview = sp.kind === "overview" || sp.id === "sp-overview";
    li.className = "sp-item" + (isOverview ? " overview" : "");
    li.innerHTML = `
      <input type="checkbox" data-id="${sp.id}" checked />
      <div>
        <strong>${sp.title}${isOverview ? ' <em class="sp-badge">全功能</em>' : ""}</strong>
        <span>${sp.summary}</span>
      </div>`;
    ul.appendChild(li);
  }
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
      <div>
        <strong>${c.sellingPointTitle || c.sellingPointId}</strong>
        <span>${c.status} · ${c.platforms?.join(", ") || ""}</span>
      </div>`;
    li.addEventListener("click", () => selectCampaign(c.campaignId));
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
  } catch {
    $("#tabPreview").innerHTML =
      "<p class='muted'>尚未生成草稿，点击「生成草稿」</p>";
    $("#tabXhs").innerHTML = "";
    $("#tabWechat").innerHTML = "";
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
  let banner = "";
  if (data.fromCache) {
    const when = data.generatedAt?.slice(0, 16).replace("T", " ") || "未知时间";
    banner = `<p class="report-cache-banner">这是 <strong>${when}</strong> 的历史报告。若刚勾选 MCP，请重新点「AI 爆款调研」生成新报告。</p>`;
  }
  if (data.xhsMcpRequested && !data.xhsMcpEnabled && !data.fromCache) {
    banner += `<p class="report-cache-banner warn">已勾选调研小号，但 MCP 未连接或未登录，本次无小红书样本。请启动 MCP、扫码后重新调研。</p>`;
  }
  $("#tabResearch").innerHTML =
    banner +
    (md
      ? mdToHtml(md)
      : "<p class='muted'>报告为空，请查看项目目录下 .project-matrix/research/</p>");
  const pathHint = data.markdownPath || data.reportPath || "";
  $("#researchFileHint").textContent = pathHint ? `已保存到：${pathHint}` : "";
  const root = data.projectRoot || "";
  const name = data.projectName || "";
  $("#researchMeta").textContent = root
    ? `项目：${name || root} · ${root}`
    : "关键词 · 样本笔记 · 标题/结构 playbook";
}

function showResearchError(message) {
  hideResearchLoading();
  $("#emptyState")?.classList.add("hidden");
  $("#researchView")?.classList.remove("hidden");
  $("#tabResearch").innerHTML = `<p class="muted"><strong>调研失败</strong><br>${escapeHtml(message)}</p>`;
  $("#researchFileHint").textContent = "";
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

function getUseXhsMcp() {
  return $("#useXhsMcp")?.checked === true;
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
    return null;
  }

  setXhsLoginBoxVisible(true);
  hint.textContent = "正在检测小号 MCP…";
  if (msgEl) msgEl.textContent = "";

  try {
    const data = await api("/api/xhs-mcp/status");
    state.xhsMcpStatus = data;
    const url = data.mcpUrl || "http://127.0.0.1:18060";

    if (!data.online) {
      hint.textContent = `MCP 未连接（${url}）`;
      if (msgEl) {
        msgEl.textContent =
          data.hint ||
          "请先启动 xiaohongshu-mcp，再点「刷新状态」或「获取登录二维码」扫码。";
      }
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
        msgEl.textContent = "登录正常。调研将限频搜样本，结束后自动退出登录。";
      }
      $("#xhsQrcodeImg")?.classList.add("hidden");
    }
    return data;
  } catch (e) {
    hint.textContent = "MCP 状态检测失败（请 npm run build 后重启控制台）";
    if (msgEl) msgEl.textContent = e?.message || String(e);
    state.xhsMcpStatus = null;
    return null;
  }
}

async function loadXhsQrcode() {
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

    if (data.imageDataUrl && img) {
      img.src = data.imageDataUrl;
      img.classList.remove("hidden");
      if (msgEl) {
        msgEl.textContent =
          data.message || "请用小红书 App 扫码，完成后点「刷新状态」。";
      }
      toast("二维码已显示，请扫码登录");
    } else {
      toast(data.message || "未能获取二维码", true);
      if (msgEl) msgEl.textContent = data.message || "未能获取二维码";
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prev;
    }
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
  $("#btnXhsRefresh")?.addEventListener("click", () =>
    refreshXhsMcpStatus().catch((e) => toast(e.message, true))
  );
  $("#btnXhsQrcode")?.addEventListener("click", () =>
    loadXhsQrcode().catch((e) => toast(e.message, true))
  );
  updateXhsMcpHint();
}

async function runViralResearch() {
  const projectRoot = $("#projectRoot").value.trim();
  if (!projectRoot) {
    toast("请先选择项目路径", true);
    return;
  }
  if (!state.config?.llmReady) {
    toast("请先在「API 设置」中配置并保存 API", true);
    switchView("settings");
    return;
  }

  const useXhsMcp = getUseXhsMcp();
  if (useXhsMcp) {
    const st = state.xhsMcpStatus || (await refreshXhsMcpStatus());
    if (st && !st.online) {
      const go = confirm(
        `小号 MCP 未连接（${st.mcpUrl}）。\n\n继续则只有 AI 分析，无小红书样本。\n\n建议：先启动 xiaohongshu-mcp，点「获取登录二维码」扫码后再调研。\n\n仍要继续吗？`
      );
      if (!go) return;
    } else if (st && st.online && !st.loggedIn) {
      const go = confirm(
        `MCP 已启动但尚未登录。\n\n请先点「获取登录二维码」扫码，再点「刷新状态」确认已登录。\n\n仍继续则只有 AI 分析、无样本。\n\n仍要继续吗？`
      );
      if (!go) return;
    }
  }

  $("#btnResearch").disabled = true;
  showResearchLoading(
    useXhsMcp
      ? "正在调研：AI 分析 + xiaohongshu-mcp 搜样本（约 2～4 分钟）…"
      : "正在调研：深度扫描 → 产品理解 → 关键词扩展（约 1～3 分钟，纯 AI）…"
  );
  toast(useXhsMcp ? "调研中（含小红书 MCP）" : "调研中（纯 AI）");

  try {
    const data = await api(
      "/api/research/viral",
      {
        method: "POST",
        body: JSON.stringify({ projectRoot, useXhsMcp }),
      },
      300_000
    );
    showResearchResult(data);
    toast("调研完成");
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
    }
    toast(data.ok ? "API 自检通过" : "API 自检未通过", !data.ok);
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
  updateHeaderLlmBadge();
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
    title.textContent = `已扫描 ${count} 个卖点（见左侧列表）`;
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
  const overview = state.sellingPoints.filter(
    (p) => p.kind === "overview" || p.id === "sp-overview"
  ).length;
  const features = state.sellingPoints.length - overview;
  updateEmptyStateAfterScan(state.sellingPoints.length);
  if (!silent) {
    toast(
      overview
        ? `卖点已更新（左侧）。请点「AI 爆款调研」生成右侧报告`
        : `卖点已更新 ${state.sellingPoints.length} 条。请点「AI 爆款调研」`
    );
  }
  await refreshCampaigns();
}

async function plan() {
  const ids = selectedSellingPointIds();
  const data = await api("/api/plan", {
    method: "POST",
    body: JSON.stringify({
      projectRoot: state.projectRoot,
      sellingPointIds: ids.length ? ids : undefined,
    }),
  });
  toast(`已规划 ${data.count} 条活动`);
  await refreshCampaigns();
}

async function refreshCampaigns() {
  const projectRoot = $("#projectRoot").value.trim() || state.projectRoot;
  state.campaigns = await api(
    `/api/campaigns?projectRoot=${encodeURIComponent(projectRoot)}`
  );
  renderCampaigns();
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
initXhsMcpOption();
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
