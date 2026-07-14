import {
  APP_VERSION,
  SHORT_EXAMPLE,
  SHARE_EXAMPLE,
  clamp,
  timeText,
  readingChars,
  estimateSeconds,
  adaptiveCardLimit,
  parseScript,
  chooseRecordingMime,
  extensionForMime,
  recordingTimeState,
  normalizeImportedText,
  textExportFilename,
} from "./core.mjs";

const STORAGE_PREFIX = "voice-follow-teleprompter:v1:";
const $ = (id) => document.getElementById(id);
const dom = Object.fromEntries(
  [
    "serverChip", "serverLabel", "micChip", "micLabel", "volumeBar",
    "recordChip", "recordStatus", "timer", "progressBar", "promptShell",
    "cardView", "cueRow", "cardText", "nextPeek", "cardCount", "scrollView",
    "scrollContent", "resizeHandle", "lensMarker", "connector", "cameraPanel",
    "cameraPreview", "hidePreviewBtn", "closeCameraBtn", "cameraRec", "previousBtn",
    "playBtn", "nextBtn", "voiceBtn", "recordBtn", "editBtn", "moreBtn",
    "settingsPanel", "closeSettingsBtn", "modeSelect", "fontRange", "fontValue",
    "widthRange", "widthValue", "heightRange", "heightValue", "silenceRange",
    "silenceValue", "speedRange", "speedValue", "pinBtn", "previewBtn",
    "setupOverlay", "closeSetupBtn", "shortPresetBtn", "sharePresetBtn",
    "clearScriptBtn", "scriptEditor", "fileInput", "importBtn", "exportBtn",
    "editorStats", "targetMinutes", "recordingName", "estimateLabel", "formatLabel",
    "setupCameraBtn", "applyScriptBtn", "countdown", "countdownNumber",
    "cancelCountdownBtn", "resultOverlay", "resultIcon", "resultTitle",
    "resultMessage", "primaryDownload", "sourceDownload", "closeResultBtn",
    "toast", "fileWarning",
  ].map((id) => [id, $(id)]),
);

const stored = (name, fallback) => {
  try {
    const value = localStorage.getItem(STORAGE_PREFIX + name);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
};
const persist = (name, value) => {
  try { localStorage.setItem(STORAGE_PREFIX + name, JSON.stringify(value)); } catch { /* private mode */ }
};

const state = {
  script: stored("script", SHORT_EXAMPLE),
  targetMinutes: stored("target-minutes", 5),
  recordingName: stored("recording-name", "随声录制"),
  mode: stored("mode", "cards"),
  fontSize: stored("font-size", 36),
  promptWidth: stored("prompt-width", 560),
  promptHeight: stored("prompt-height", 220),
  silenceDelay: stored("silence-delay", 1500),
  scrollSpeed: stored("scroll-speed", 30),
  topPinned: stored("top-pinned", true),
  lensX: stored("lens-x", Math.round(innerWidth / 2)),
  lensY: stored("lens-y", 74),
  cards: [],
  cardIndex: 0,
  running: false,
  voiceFollow: false,
  mediaStream: null,
  audioStream: null,
  audioContext: null,
  analyser: null,
  voiceFrame: 0,
  scrollFrame: 0,
  speechStartedAt: 0,
  lastSpeechAt: 0,
  cardSpeechMs: 0,
  recorder: null,
  chunks: [],
  recording: false,
  saving: false,
  recordStartedAt: 0,
  recordTimer: 0,
  countdownCancelled: false,
  objectUrls: [],
  serverStatus: null,
};

function showToast(message) {
  dom.toast.textContent = message;
  dom.toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => dom.toast.classList.remove("show"), 2600);
}

function setPressed(element, active) {
  element.classList.toggle("active", Boolean(active));
  element.setAttribute("aria-pressed", String(Boolean(active)));
}

function updateEditorStats() {
  const text = dom.scriptEditor.value;
  const cards = parseScript(text, adaptiveCardLimit(state));
  dom.editorStats.textContent = `${readingChars(text)} 字 · ${cards.length} 张卡片`;
  dom.estimateLabel.textContent = `预计 ${timeText(estimateSeconds(text))}`;
}

function cueMarkup(cues) {
  return cues.map((cue) => `<span>${escapeHtml(cue)}</span>`).join("");
}

function escapeHtml(value) {
  const node = document.createElement("span");
  node.textContent = value;
  return node.innerHTML;
}

function buildCards(reset = false) {
  state.cards = parseScript(state.script, adaptiveCardLimit(state));
  if (reset) state.cardIndex = 0;
  state.cardIndex = clamp(state.cardIndex, 0, state.cards.length - 1);
  renderPrompt();
}

function fitCardText() {
  let size = state.fontSize;
  dom.cardText.style.fontSize = `${size}px`;
  const wrap = dom.cardText.parentElement;
  while (size > 20 && dom.cardText.scrollHeight > wrap.clientHeight) {
    size -= 1;
    dom.cardText.style.fontSize = `${size}px`;
  }
}

function renderPrompt() {
  const card = state.cards[state.cardIndex] || parseScript("")[0];
  dom.cueRow.innerHTML = cueMarkup(card.cues);
  dom.cardText.textContent = card.text;
  dom.nextPeek.textContent = state.cards[state.cardIndex + 1]?.text || "已经是最后一张";
  dom.cardCount.textContent = `${String(state.cardIndex + 1).padStart(2, "0")} / ${String(state.cards.length).padStart(2, "0")}`;
  dom.progressBar.style.width = `${((state.cardIndex + 1) / state.cards.length) * 100}%`;
  dom.scrollContent.innerHTML = state.cards.map((item, index) => (
    `<section class="scroll-card${index === state.cardIndex ? " active" : ""}"><div>${cueMarkup(item.cues)}</div><p>${escapeHtml(item.text)}</p></section>`
  )).join("");
  dom.cardView.classList.toggle("is-hidden", state.mode !== "cards");
  dom.scrollView.classList.toggle("is-hidden", state.mode !== "scroll");
  requestAnimationFrame(fitCardText);
  state.cardSpeechMs = 0;
  state.speechStartedAt = 0;
}

function goToCard(index) {
  const next = clamp(index, 0, state.cards.length - 1);
  if (next === state.cardIndex && index !== 0) return;
  state.cardIndex = next;
  renderPrompt();
  if (state.mode === "scroll") {
    dom.scrollContent.querySelector(".scroll-card.active")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

function applyLayout() {
  state.promptWidth = clamp(Number(state.promptWidth), 340, Math.min(920, innerWidth - 24));
  state.promptHeight = clamp(Number(state.promptHeight), 170, Math.min(420, innerHeight - 170));
  dom.promptShell.style.width = `${state.promptWidth}px`;
  dom.promptShell.style.height = `${state.promptHeight}px`;
  dom.fontRange.value = state.fontSize;
  dom.fontValue.textContent = `${state.fontSize} px`;
  dom.widthRange.value = state.promptWidth;
  dom.widthValue.textContent = `${state.promptWidth} px`;
  dom.heightRange.value = state.promptHeight;
  dom.heightValue.textContent = `${state.promptHeight} px`;
  dom.silenceRange.value = state.silenceDelay;
  dom.silenceValue.textContent = `${(state.silenceDelay / 1000).toFixed(1)} 秒`;
  dom.speedRange.value = state.scrollSpeed;
  dom.speedValue.textContent = state.scrollSpeed;
  dom.modeSelect.value = state.mode;
  dom.pinBtn.textContent = state.topPinned ? "取消固定在顶部" : "固定在顶部";
  positionPrompt();
  buildCards(false);
}

function positionPrompt() {
  const left = clamp(state.lensX - state.promptWidth / 2, 12, innerWidth - state.promptWidth - 12);
  const top = state.topPinned ? 82 : clamp(state.lensY + 42, 82, innerHeight - state.promptHeight - 94);
  dom.promptShell.style.left = `${left}px`;
  dom.promptShell.style.top = `${top}px`;
  state.lensX = clamp(state.lensX, 30, innerWidth - 30);
  state.lensY = clamp(state.lensY, 58, innerHeight - 110);
  dom.lensMarker.style.left = `${state.lensX}px`;
  dom.lensMarker.style.top = `${state.lensY}px`;
  dom.connector.style.left = `${state.lensX}px`;
  dom.connector.style.top = `${state.lensY + 22}px`;
  dom.connector.style.height = `${Math.max(0, top - state.lensY - 22)}px`;
}

function setRunning(active) {
  state.running = active;
  setPressed(dom.playBtn, active);
  dom.playBtn.querySelector("b").textContent = active ? "Ⅱ" : "▶";
  dom.playBtn.querySelector("span").textContent = active ? "暂停" : "开始";
  if (active && state.mode === "scroll") startScroll();
  else cancelAnimationFrame(state.scrollFrame);
}

function startScroll() {
  cancelAnimationFrame(state.scrollFrame);
  let previous = performance.now();
  const tick = (now) => {
    const elapsed = (now - previous) / 1000;
    previous = now;
    if (state.running && state.mode === "scroll") {
      dom.scrollView.scrollTop += (state.scrollSpeed / 10) * elapsed * 12;
      state.scrollFrame = requestAnimationFrame(tick);
    }
  };
  state.scrollFrame = requestAnimationFrame(tick);
}

async function ensureCamera() {
  if (state.mediaStream?.active) return state.mediaStream;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("当前浏览器无法使用摄像头");
  const cameraStream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: "user" },
    audio: state.audioStream?.active ? false : { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  if (!state.audioStream?.active) state.audioStream = cameraStream;
  state.mediaStream = new MediaStream([
    ...cameraStream.getVideoTracks(),
    ...state.audioStream.getAudioTracks(),
  ]);
  dom.cameraPreview.srcObject = state.mediaStream;
  dom.cameraPanel.classList.remove("is-hidden");
  dom.recordStatus.textContent = "镜头已就绪";
  dom.recordChip.classList.add("ready");
  setupAudioAnalysis(state.audioStream);
  return state.mediaStream;
}

async function ensureMicrophone() {
  if (!state.audioStream?.active) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("当前浏览器无法使用麦克风");
    state.audioStream = await navigator.mediaDevices.getUserMedia({
      video: false,
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  }
  setupAudioAnalysis(state.audioStream);
  return state.audioStream;
}

function setupAudioAnalysis(stream) {
  if (state.analyser || !stream) return;
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  state.audioContext = new Context();
  const source = state.audioContext.createMediaStreamSource(stream);
  state.analyser = state.audioContext.createAnalyser();
  state.analyser.fftSize = 1024;
  state.analyser.smoothingTimeConstant = 0.72;
  source.connect(state.analyser);
  watchVoice();
}

function watchVoice() {
  cancelAnimationFrame(state.voiceFrame);
  if (!state.analyser) return;
  const samples = new Uint8Array(state.analyser.fftSize);
  const tick = (now) => {
    state.analyser.getByteTimeDomainData(samples);
    let sum = 0;
    for (const value of samples) sum += ((value - 128) / 128) ** 2;
    const rms = Math.sqrt(sum / samples.length);
    const level = clamp(Math.round(rms * 630), 0, 100);
    dom.volumeBar.style.width = `${level}%`;
    const speaking = level >= 8;
    dom.micChip.classList.toggle("live", speaking);
    dom.micLabel.textContent = state.voiceFollow ? (speaking ? "正在听你说话" : "等待声音") : "麦克风已开启";
    if (state.voiceFollow && state.running && state.mode === "cards") {
      if (speaking) {
        if (!state.speechStartedAt) state.speechStartedAt = now;
        state.lastSpeechAt = now;
        state.cardSpeechMs = Math.max(state.cardSpeechMs, now - state.speechStartedAt);
      } else if (state.cardSpeechMs >= 720 && now - state.lastSpeechAt >= state.silenceDelay) {
        if (state.cardIndex < state.cards.length - 1) goToCard(state.cardIndex + 1);
        state.speechStartedAt = 0;
        state.cardSpeechMs = 0;
      }
    }
    state.voiceFrame = requestAnimationFrame(tick);
  };
  state.voiceFrame = requestAnimationFrame(tick);
}

async function toggleVoice() {
  try {
    await ensureMicrophone();
    await state.audioContext?.resume();
    state.voiceFollow = !state.voiceFollow;
    setPressed(dom.voiceBtn, state.voiceFollow);
    showToast(state.voiceFollow ? "语音跟随已开启：讲完停顿即可翻页" : "语音跟随已关闭");
  } catch (error) {
    showToast(`无法开启麦克风：${error.message}`);
  }
}

function closeCamera() {
  if (state.recording || state.saving) return showToast("请先停止并保存录像");
  state.mediaStream?.getTracks().forEach((track) => track.stop());
  state.audioStream?.getTracks().forEach((track) => track.stop());
  state.mediaStream = null;
  state.audioStream = null;
  state.analyser = null;
  state.audioContext?.close();
  state.audioContext = null;
  state.voiceFollow = false;
  setPressed(dom.voiceBtn, false);
  dom.cameraPreview.srcObject = null;
  dom.cameraPanel.classList.add("is-hidden");
  dom.recordStatus.textContent = "镜头未开启";
  dom.recordChip.className = "status-chip record-status";
  dom.micLabel.textContent = "麦克风未开启";
}

async function runCountdown() {
  state.countdownCancelled = false;
  dom.countdown.classList.remove("is-hidden");
  for (let value = 3; value > 0; value -= 1) {
    dom.countdownNumber.textContent = value;
    await new Promise((resolve) => setTimeout(resolve, 850));
    if (state.countdownCancelled) {
      dom.countdown.classList.add("is-hidden");
      return false;
    }
  }
  dom.countdown.classList.add("is-hidden");
  return true;
}

async function startRecording() {
  try {
    const stream = await ensureCamera();
    if (!(await runCountdown())) return;
    const mimeType = chooseRecordingMime((type) => MediaRecorder.isTypeSupported(type));
    const options = mimeType ? { mimeType, videoBitsPerSecond: 6_000_000, audioBitsPerSecond: 128_000 } : undefined;
    state.chunks = [];
    state.recorder = new MediaRecorder(stream, options);
    state.recorder.addEventListener("dataavailable", (event) => { if (event.data.size) state.chunks.push(event.data); });
    state.recorder.addEventListener("stop", saveRecording, { once: true });
    state.recorder.start(1000);
    state.recording = true;
    state.recordStartedAt = Date.now();
    dom.cameraRec.classList.add("show");
    dom.recordChip.classList.add("recording");
    dom.recordStatus.textContent = mimeType.includes("mp4") ? "正在录制 MP4" : "正在录制 WebM";
    dom.recordBtn.querySelector("span").textContent = "停止并保存";
    dom.recordBtn.querySelector("b").textContent = "■";
    setPressed(dom.recordBtn, true);
    clearInterval(state.recordTimer);
    state.recordTimer = setInterval(updateRecordTimer, 250);
    updateRecordTimer();
  } catch (error) {
    showToast(`无法开始录像：${error.message}`);
  }
}

function updateRecordTimer() {
  const elapsed = Math.floor((Date.now() - state.recordStartedAt) / 1000);
  dom.timer.textContent = timeText(elapsed);
  const timing = recordingTimeState(elapsed, state.targetMinutes);
  dom.timer.dataset.state = timing;
  if (timing === "warning") dom.recordStatus.textContent = "接近目标时长";
  if (timing === "over") dom.recordStatus.textContent = "已超过目标时长";
}

function stopRecording() {
  if (state.recorder?.state === "recording") state.recorder.stop();
  state.recording = false;
  state.saving = true;
  clearInterval(state.recordTimer);
  dom.cameraRec.classList.remove("show");
  dom.recordStatus.textContent = "正在保存录像";
  dom.recordBtn.querySelector("span").textContent = "保存中";
  dom.recordBtn.disabled = true;
}

async function saveRecording() {
  const mimeType = state.recorder?.mimeType || state.chunks[0]?.type || "video/webm";
  const blob = new Blob(state.chunks, { type: mimeType });
  const extension = extensionForMime(mimeType);
  const fallbackUrl = URL.createObjectURL(blob);
  state.objectUrls.push(fallbackUrl);
  try {
    const response = await fetch(`/api/save-recording?name=${encodeURIComponent(state.recordingName)}`, {
      method: "POST",
      headers: { "Content-Type": mimeType },
      body: blob,
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error(result.error || "本地服务保存失败");
    const primaryUrl = result.mp4_download_url || result.download_url;
    const primaryName = result.mp4_filename || result.filename;
    showResult({
      title: result.converted ? "录像已保存并转为 MP4" : `录像已保存为 ${extension.toUpperCase()}`,
      message: `已安全保存到本机 recordings 文件夹：${primaryName}`,
      primaryUrl,
      primaryName,
      sourceUrl: result.converted ? result.download_url : "",
      sourceName: result.converted ? result.filename : "",
    });
  } catch (error) {
    showResult({
      title: "请手动保存这段录像",
      message: `本地服务未能代存（${error.message}）。点击下载即可保留，不要关闭此页面。`,
      primaryUrl: fallbackUrl,
      primaryName: `${state.recordingName || "随声录制"}.${extension}`,
      warning: true,
    });
  } finally {
    state.saving = false;
    state.recording = false;
    state.recorder = null;
    state.chunks = [];
    dom.recordBtn.disabled = false;
    dom.recordBtn.querySelector("span").textContent = "电脑录像";
    dom.recordBtn.querySelector("b").textContent = "●";
    setPressed(dom.recordBtn, false);
    dom.recordChip.classList.remove("recording");
    dom.recordStatus.textContent = "镜头已就绪";
  }
}

function showResult({ title, message, primaryUrl, primaryName, sourceUrl = "", sourceName = "", warning = false }) {
  dom.resultIcon.textContent = warning ? "!" : "✓";
  dom.resultTitle.textContent = title;
  dom.resultMessage.textContent = message;
  dom.primaryDownload.href = primaryUrl;
  dom.primaryDownload.download = primaryName;
  dom.sourceDownload.classList.toggle("is-hidden", !sourceUrl);
  dom.sourceDownload.href = sourceUrl || "#";
  dom.sourceDownload.download = sourceName;
  dom.resultOverlay.classList.remove("is-hidden");
}

function toggleRecording() {
  if (state.saving) return;
  if (state.recording) stopRecording();
  else startRecording();
}

function loadPreset(text, activeButton) {
  dom.scriptEditor.value = text;
  [dom.shortPresetBtn, dom.sharePresetBtn].forEach((button) => button.classList.toggle("active", button === activeButton));
  updateEditorStats();
}

function applyScript() {
  state.script = dom.scriptEditor.value.trim() || SHORT_EXAMPLE;
  state.targetMinutes = clamp(Number(dom.targetMinutes.value) || 0, 0, 180);
  state.recordingName = dom.recordingName.value.trim() || "随声录制";
  persist("script", state.script);
  persist("target-minutes", state.targetMinutes);
  persist("recording-name", state.recordingName);
  buildCards(true);
  dom.setupOverlay.classList.add("is-hidden");
  showToast(`稿件已装入，共 ${state.cards.length} 张短卡`);
}

function exportScript() {
  const blob = new Blob([dom.scriptEditor.value], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = textExportFilename(dom.recordingName.value);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function checkServer() {
  if (location.protocol === "file:") {
    dom.fileWarning.classList.remove("is-hidden");
    dom.serverLabel.textContent = "请使用启动器打开";
    return;
  }
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error("服务不可用");
    state.serverStatus = result;
    dom.serverChip.classList.add("ready");
    dom.serverLabel.textContent = `本地服务 v${result.version || APP_VERSION}`;
    dom.formatLabel.textContent = result.ffmpeg_available
      ? "优先直接录制 MP4；WebM 可自动转换"
      : "优先直接录制 MP4；旧浏览器保留 WebM";
  } catch {
    dom.serverLabel.textContent = "本地保存服务未连接";
  }
}

function bindRange(input, key, suffix, callback) {
  input.addEventListener("input", () => {
    state[key] = Number(input.value);
    persist(key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), state[key]);
    if (suffix) dom[suffix].textContent = key === "silenceDelay" ? `${(state[key] / 1000).toFixed(1)} 秒` : `${state[key]}${key === "fontSize" || key === "promptWidth" || key === "promptHeight" ? " px" : ""}`;
    callback?.();
  });
}

function bindEvents() {
  dom.previousBtn.addEventListener("click", () => goToCard(state.cardIndex - 1));
  dom.nextBtn.addEventListener("click", () => goToCard(state.cardIndex + 1));
  dom.playBtn.addEventListener("click", () => setRunning(!state.running));
  dom.voiceBtn.addEventListener("click", toggleVoice);
  dom.recordBtn.addEventListener("click", toggleRecording);
  dom.editBtn.addEventListener("click", () => dom.setupOverlay.classList.remove("is-hidden"));
  dom.moreBtn.addEventListener("click", () => dom.settingsPanel.classList.toggle("is-hidden"));
  dom.closeSettingsBtn.addEventListener("click", () => dom.settingsPanel.classList.add("is-hidden"));
  dom.closeSetupBtn.addEventListener("click", () => dom.setupOverlay.classList.add("is-hidden"));
  dom.shortPresetBtn.addEventListener("click", () => loadPreset(SHORT_EXAMPLE, dom.shortPresetBtn));
  dom.sharePresetBtn.addEventListener("click", () => loadPreset(SHARE_EXAMPLE, dom.sharePresetBtn));
  dom.clearScriptBtn.addEventListener("click", () => loadPreset("", null));
  dom.scriptEditor.addEventListener("input", updateEditorStats);
  dom.applyScriptBtn.addEventListener("click", applyScript);
  dom.importBtn.addEventListener("click", () => dom.fileInput.click());
  dom.fileInput.addEventListener("change", async () => {
    const file = dom.fileInput.files[0];
    if (!file) return;
    dom.scriptEditor.value = normalizeImportedText(await file.text());
    updateEditorStats();
    showToast(`已导入 ${file.name}`);
  });
  dom.exportBtn.addEventListener("click", exportScript);
  dom.setupCameraBtn.addEventListener("click", async () => {
    try { await ensureCamera(); showToast("摄像头和麦克风已就绪"); } catch (error) { showToast(error.message); }
  });
  dom.hidePreviewBtn.addEventListener("click", () => dom.cameraPanel.classList.add("is-hidden"));
  dom.closeCameraBtn.addEventListener("click", closeCamera);
  dom.previewBtn.addEventListener("click", async () => {
    if (!state.mediaStream) {
      try { await ensureCamera(); } catch (error) { showToast(error.message); }
    } else dom.cameraPanel.classList.toggle("is-hidden");
  });
  dom.modeSelect.addEventListener("change", () => {
    state.mode = dom.modeSelect.value;
    persist("mode", state.mode);
    renderPrompt();
    setRunning(false);
  });
  bindRange(dom.fontRange, "fontSize", "fontValue", () => { buildCards(false); persist("font-size", state.fontSize); });
  bindRange(dom.widthRange, "promptWidth", "widthValue", () => { applyLayout(); persist("prompt-width", state.promptWidth); });
  bindRange(dom.heightRange, "promptHeight", "heightValue", () => { applyLayout(); persist("prompt-height", state.promptHeight); });
  bindRange(dom.silenceRange, "silenceDelay", "silenceValue");
  bindRange(dom.speedRange, "scrollSpeed", "speedValue");
  dom.pinBtn.addEventListener("click", () => {
    state.topPinned = !state.topPinned;
    persist("top-pinned", state.topPinned);
    applyLayout();
  });
  dom.cancelCountdownBtn.addEventListener("click", () => { state.countdownCancelled = true; });
  dom.closeResultBtn.addEventListener("click", () => dom.resultOverlay.classList.add("is-hidden"));
  window.addEventListener("resize", applyLayout);
  window.addEventListener("beforeunload", (event) => {
    if (state.recording || state.saving) { event.preventDefault(); event.returnValue = "录像仍在处理中。"; }
  });
  window.addEventListener("keydown", (event) => {
    const editing = ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName);
    if (editing || !dom.setupOverlay.classList.contains("is-hidden")) return;
    const keys = {
      ArrowLeft: () => goToCard(state.cardIndex - 1),
      ArrowRight: () => goToCard(state.cardIndex + 1),
      " ": () => setRunning(!state.running),
      e: () => dom.setupOverlay.classList.remove("is-hidden"),
      r: toggleRecording,
      v: toggleVoice,
      p: () => dom.pinBtn.click(),
      c: () => dom.previewBtn.click(),
    };
    const action = keys[event.key.toLowerCase?.() || event.key] || keys[event.key];
    if (action) { event.preventDefault(); action(); }
  });

  let lensDrag = null;
  dom.lensMarker.addEventListener("pointerdown", (event) => {
    lensDrag = { id: event.pointerId };
    dom.lensMarker.setPointerCapture(event.pointerId);
  });
  dom.lensMarker.addEventListener("pointermove", (event) => {
    if (!lensDrag || event.pointerId !== lensDrag.id) return;
    state.lensX = event.clientX;
    state.lensY = event.clientY;
    positionPrompt();
  });
  dom.lensMarker.addEventListener("pointerup", () => {
    lensDrag = null;
    persist("lens-x", state.lensX);
    persist("lens-y", state.lensY);
  });

  let resize = null;
  dom.resizeHandle.addEventListener("pointerdown", (event) => {
    resize = { id: event.pointerId, x: event.clientX, y: event.clientY, width: state.promptWidth, height: state.promptHeight };
    dom.resizeHandle.setPointerCapture(event.pointerId);
  });
  dom.resizeHandle.addEventListener("pointermove", (event) => {
    if (!resize || event.pointerId !== resize.id) return;
    state.promptWidth = resize.width + event.clientX - resize.x;
    state.promptHeight = resize.height + event.clientY - resize.y;
    applyLayout();
  });
  dom.resizeHandle.addEventListener("pointerup", () => {
    resize = null;
    persist("prompt-width", state.promptWidth);
    persist("prompt-height", state.promptHeight);
  });
}

function init() {
  document.documentElement.dataset.version = APP_VERSION;
  dom.scriptEditor.value = state.script;
  dom.targetMinutes.value = state.targetMinutes;
  dom.recordingName.value = state.recordingName;
  bindEvents();
  updateEditorStats();
  applyLayout();
  checkServer();
}

init();
