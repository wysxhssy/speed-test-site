const TEST_FILE_URL = "https://speed.cloudflare.com/__down?bytes=25000000";
const HISTORY_KEY = "speed-test-history-v1";

const els = {
  start: document.querySelector("#startTest"),
  speed: document.querySelector("#downloadSpeed"),
  speedAlt: document.querySelector("#downloadSpeedAlt"),
  latency: document.querySelector("#latency"),
  location: document.querySelector("#locationText"),
  network: document.querySelector("#networkText"),
  device: document.querySelector("#deviceText"),
  status: document.querySelector("#statusText"),
  progress: document.querySelector("#progressText"),
  bar: document.querySelector("#progressBar"),
  history: document.querySelector("#historyBody"),
  empty: document.querySelector("#emptyState"),
  clear: document.querySelector("#clearHistory"),
  export: document.querySelector("#exportHistory"),
};

function getHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
}

function saveHistory(records) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(records.slice(0, 50)));
}

function setProgress(value, text) {
  const rounded = Math.max(0, Math.min(100, Math.round(value)));
  els.progress.textContent = `${rounded}%`;
  els.bar.style.width = `${rounded}%`;
  if (text) els.status.textContent = text;
}

function formatLocation(coords) {
  if (!coords) return "未授权";
  return `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}`;
}

function mbpsToMegaBytes(mbps) {
  return Number((mbps / 8).toFixed(2));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function describeNetwork() {
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!connection) {
    return {
      summary: "浏览器未提供",
      detail: "浏览器未提供网络质量信息，网页无法读取 Wi-Fi 名称",
      type: "",
      effectiveType: "",
      downlink: "",
      rtt: "",
      saveData: "",
    };
  }

  const type = connection.type || "";
  const effectiveType = connection.effectiveType || "";
  const typeText = type ? `连接类型: ${type}` : "";
  const qualityText = effectiveType ? `网络质量: ${effectiveType.toUpperCase()} 级` : "";
  const parts = [
    typeText,
    qualityText,
    typeof connection.downlink === "number" && `估算: ${connection.downlink}Mbps`,
    typeof connection.rtt === "number" && `RTT: ${connection.rtt}ms`,
    connection.saveData && "省流量",
  ].filter(Boolean);

  return {
    summary: [typeText, qualityText].filter(Boolean).join(" · ") || "未知网络",
    detail: `${parts.join(" · ") || "浏览器未返回网络质量细节"} · 不代表实际 Wi-Fi/蜂窝名称`,
    type,
    effectiveType,
    downlink: connection.downlink ?? "",
    rtt: connection.rtt ?? "",
    saveData: Boolean(connection.saveData),
  };
}

async function describeDevice() {
  const uaData = navigator.userAgentData;
  if (uaData?.getHighEntropyValues) {
    try {
      const details = await uaData.getHighEntropyValues([
        "architecture",
        "bitness",
        "model",
        "platform",
        "platformVersion",
        "uaFullVersion",
      ]);
      const brand = uaData.brands?.map((item) => item.brand).join(" / ") || "浏览器";
      const model = details.model || details.platform || navigator.platform || "未知机型";
      return {
        summary: model,
        detail: `${model} · ${brand}`,
        model: details.model || "",
        platform: details.platform || navigator.platform || "",
        platformVersion: details.platformVersion || "",
        browser: brand,
        userAgent: navigator.userAgent,
      };
    } catch {
      // Fall through to the generic browser-provided device information.
    }
  }

  return {
    summary: navigator.platform || "未知设备",
    detail: navigator.userAgent,
    model: "",
    platform: navigator.platform || "",
    platformVersion: "",
    browser: "",
    userAgent: navigator.userAgent,
  };
}

function requestLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: Math.round(pos.coords.accuracy),
      }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  });
}

async function measureLatency() {
  const samples = [];
  for (let i = 0; i < 3; i += 1) {
    const start = performance.now();
    await fetch(`https://speed.cloudflare.com/cdn-cgi/trace?cacheBust=${Date.now()}-${i}`, {
      cache: "no-store",
    });
    samples.push(performance.now() - start);
  }
  return Math.round(samples.reduce((sum, item) => sum + item, 0) / samples.length);
}

async function measureDownload() {
  const start = performance.now();
  const response = await fetch(`${TEST_FILE_URL}&cacheBust=${Date.now()}`, { cache: "no-store" });
  if (!response.ok || !response.body) throw new Error("测速文件下载失败");

  const reader = response.body.getReader();
  let received = 0;
  const expected = Number(response.headers.get("content-length")) || 25000000;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.length;
    setProgress(30 + (received / expected) * 65, "正在下载测试数据...");
  }

  const seconds = (performance.now() - start) / 1000;
  return Number(((received * 8) / seconds / 1_000_000).toFixed(2));
}

function renderHistory() {
  const records = getHistory();
  els.history.innerHTML = records.map((record) => `
    <tr>
      <td>${escapeHtml(record.time)}</td>
      <td>${escapeHtml(record.downloadMbps)} Mbps<br>${escapeHtml(record.downloadMBps ?? mbpsToMegaBytes(record.downloadMbps))} MB/s</td>
      <td>${escapeHtml(record.latencyMs)} ms</td>
      <td>${escapeHtml(record.locationText)}${record.accuracy ? ` · ±${escapeHtml(record.accuracy)}m` : ""}</td>
      <td>${escapeHtml(record.networkDetail || record.networkText || "未记录")}</td>
      <td>${escapeHtml(record.deviceDetail || record.deviceText || "未记录")}</td>
    </tr>
  `).join("");
  els.empty.hidden = records.length > 0;
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function exportHistory() {
  const records = getHistory();
  if (records.length === 0) {
    els.status.textContent = "没有可导出的测速记录";
    return;
  }

  const header = ["时间", "下载 Mbps", "下载 MB/s", "延迟 ms", "位置", "定位精度 m", "网络状态", "设备/机型", "User Agent"];
  const rows = records.map((record) => [
    record.time,
    record.downloadMbps,
    record.downloadMBps ?? mbpsToMegaBytes(record.downloadMbps),
    record.latencyMs,
    record.locationText,
    record.accuracy || "",
    record.networkDetail || record.networkText || "",
    record.deviceDetail || record.deviceText || "",
    record.userAgent || "",
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `speed-test-history-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  els.status.textContent = "测速记录已导出";
}

async function runTest() {
  els.start.disabled = true;
  els.speed.textContent = "--";
  els.speedAlt.textContent = "-- MB/s";
  els.latency.textContent = "--";
  els.location.textContent = "--";
  els.network.textContent = "--";
  els.device.textContent = "--";
  setProgress(8, "正在请求位置权限...");

  try {
    const locationPromise = requestLocation();
    const devicePromise = describeDevice();
    const network = describeNetwork();
    setProgress(18, "正在测量延迟...");
    const latencyMs = await measureLatency();
    els.latency.textContent = latencyMs;

    setProgress(30, "正在测量下载速度...");
    const [downloadMbps, coords, device] = await Promise.all([measureDownload(), locationPromise, devicePromise]);
    const downloadMBps = mbpsToMegaBytes(downloadMbps);
    const locationText = formatLocation(coords);

    els.speed.textContent = downloadMbps;
    els.speedAlt.textContent = `${downloadMBps} MB/s`;
    els.location.textContent = locationText;
    els.network.textContent = network.summary;
    els.device.textContent = device.summary;
    setProgress(100, "测速完成");

    const record = {
      time: new Date().toLocaleString("zh-CN", { hour12: false }),
      downloadMbps,
      downloadMBps,
      latencyMs,
      locationText,
      accuracy: coords?.accuracy || null,
      networkText: network.summary,
      networkDetail: network.detail,
      networkType: network.type,
      networkEffectiveType: network.effectiveType,
      networkDownlink: network.downlink,
      networkRtt: network.rtt,
      networkSaveData: network.saveData,
      deviceText: device.summary,
      deviceDetail: device.detail,
      deviceModel: device.model,
      devicePlatform: device.platform,
      devicePlatformVersion: device.platformVersion,
      browser: device.browser,
      userAgent: device.userAgent,
    };
    saveHistory([record, ...getHistory()]);
    renderHistory();
  } catch (error) {
    els.status.textContent = error.message || "测速失败，请稍后再试";
    setProgress(0);
  } finally {
    els.start.disabled = false;
  }
}

els.start.addEventListener("click", runTest);
els.export.addEventListener("click", exportHistory);
els.clear.addEventListener("click", () => {
  saveHistory([]);
  renderHistory();
});

renderHistory();
