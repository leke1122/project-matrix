const $ = (sel) => document.querySelector(sel);

const state = {
  projectRoot: localStorage.getItem("pm_projectRoot") || "E:\\WPS",
  sellingPoints: [],
  campaigns: [],
  selectedCampaignId: null,
  config: null,
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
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
  for (const sp of state.sellingPoints) {
    const li = document.createElement("li");
    li.className = "sp-item";
    li.innerHTML = `
      <input type="checkbox" data-id="${sp.id}" checked />
      <div>
        <strong>${sp.title}</strong>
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

async function loadConfig() {
  state.config = await api("/api/config");
  if (state.config?.projectRoots?.["wps-quotation"] && !localStorage.getItem("pm_projectRoot")) {
    state.projectRoot = state.config.projectRoots["wps-quotation"];
    $("#projectRoot").value = state.projectRoot;
  }
}

async function scan() {
  const projectRoot = $("#projectRoot").value.trim();
  localStorage.setItem("pm_projectRoot", projectRoot);
  state.projectRoot = projectRoot;
  const data = await api("/api/scan", {
    method: "POST",
    body: JSON.stringify({ projectRoot }),
  });
  state.sellingPoints = data.sellingPoints || [];
  renderSellingPoints();
  toast(`扫描完成：${state.sellingPoints.length} 个卖点`);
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

$("#projectRoot").value = state.projectRoot;
$("#btnScan").addEventListener("click", () => scan().catch((e) => toast(e.message, true)));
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
  .then(() => scan().catch(() => {}))
  .catch(() => {});
