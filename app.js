const TM_MODEL_BASE_URL = "./tm-my-image-model/";
const FALLBACK_LABELS = ["Perro", "Gato", "León", "Cocodrilo", "Elefante"];
const EMOJI_MAP = {
  Perro: "🐶",
  Gato: "🐱",
  "León": "🦁",
  Leon: "🦁",
  Elefante: "🐘",
  Cocodrilo: "🐊",
};

const LOW_CONFIDENCE_THRESHOLD = 0.55;
const FRAME_INTERVAL_MS = 150;

const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const viewerCard = document.getElementById("viewerCard");
const liveBadge = document.getElementById("liveBadge");
const cameraVideo = document.getElementById("cameraVideo");
const previewImage = document.getElementById("previewImage");
const viewerPlaceholder = document.getElementById("viewerPlaceholder");

const toggleCameraBtn = document.getElementById("toggleCameraBtn");
const switchCameraBtn = document.getElementById("switchCameraBtn");
const fileInput = document.getElementById("fileInput");
const uploadBtn = document.getElementById("uploadBtn");
const errorBanner = document.getElementById("errorBanner");

const resultCard = document.getElementById("resultCard");
const resultEmoji = document.getElementById("resultEmoji");
const detectText = document.getElementById("detectText");
const topConfidencePill = document.getElementById("topConfidencePill");
const probsList = document.getElementById("probsList");

const barRows = new Map();
let tmModel = null;
let modelLoadPromise = null;
let classLabels = [...FALLBACK_LABELS];

let mediaStream = null;
let facingMode = "environment";
let videoDevices = [];
let activeDeviceIndex = 0;
let loopTimer = null;
let inFlight = false;
let previewObjectUrl = null;

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove("hidden");
}

function clearError() {
  errorBanner.textContent = "";
  errorBanner.classList.add("hidden");
}

function setStatus(mode, text) {
  statusBadge.classList.remove("is-live", "is-photo");
  if (mode === "live") statusBadge.classList.add("is-live");
  if (mode === "photo") statusBadge.classList.add("is-photo");
  statusText.textContent = text;
}

function getEmojiForLabel(label) {
  return EMOJI_MAP[label] || "🐾";
}

function initProbabilityBars(labels = classLabels) {
  probsList.innerHTML = "";
  barRows.clear();

  labels.forEach((label) => {
    const card = document.createElement("div");
    card.className = "prob-card";
    card.dataset.label = label;

    const head = document.createElement("div");
    head.className = "prob-card-head";

    const nameEl = document.createElement("span");
    nameEl.className = "prob-label";
    nameEl.textContent = `${getEmojiForLabel(label)} ${label}`;

    const pct = document.createElement("span");
    pct.className = "prob-pct";
    pct.textContent = "0.0%";

    const track = document.createElement("div");
    track.className = "prob-track";

    const fill = document.createElement("div");
    fill.className = "prob-fill";
    fill.style.width = "0%";

    head.append(nameEl, pct);
    track.appendChild(fill);
    card.append(head, track);
    probsList.appendChild(card);

    barRows.set(label, { card, fill, pct });
  });
}

async function ensureModelLoaded() {
  if (tmModel) return tmModel;
  if (modelLoadPromise) return modelLoadPromise;

  setStatus("idle", "Cargando modelo...");
  modelLoadPromise = (async () => {
    if (!window.tmImage) {
      throw new Error("No se cargó la librería de Teachable Machine en el navegador.");
    }
    const modelURL = `${TM_MODEL_BASE_URL}model.json`;
    const metadataURL = `${TM_MODEL_BASE_URL}metadata.json`;
    const loaded = await window.tmImage.load(modelURL, metadataURL);
    tmModel = loaded;

    const labels = loaded.getClassLabels ? loaded.getClassLabels() : [];
    if (Array.isArray(labels) && labels.length > 0) {
      classLabels = labels;
      initProbabilityBars(classLabels);
    }

    if (!mediaStream && previewImage.classList.contains("hidden")) {
      setStatus("idle", "Modelo listo");
    }
    return tmModel;
  })();

  try {
    return await modelLoadPromise;
  } catch (err) {
    modelLoadPromise = null;
    setStatus("idle", "Error al cargar");
    throw err;
  }
}

function updateUIWithTeachablePredictions(predictions) {
  if (!Array.isArray(predictions) || predictions.length === 0) return;

  let top = predictions[0];
  const probMap = new Map();
  predictions.forEach((p) => {
    probMap.set(p.className, p.probability);
    if (p.probability > top.probability) {
      top = p;
    }
  });

  const topPctText = `${(top.probability * 100).toFixed(1)}%`;
  const lowConfidence = top.probability < LOW_CONFIDENCE_THRESHOLD;

  resultCard.classList.remove("is-sure", "is-unsure");
  if (lowConfidence) {
    resultCard.classList.add("is-unsure");
    resultEmoji.textContent = "🔍";
    detectText.textContent = "No estoy seguro";
  } else {
    resultCard.classList.add("is-sure");
    resultEmoji.textContent = getEmojiForLabel(top.className);
    detectText.textContent = top.className;
  }
  topConfidencePill.textContent = topPctText;

  classLabels.forEach((label) => {
    const entry = barRows.get(label);
    if (!entry) return;
    const prob = probMap.get(label) || 0;
    const pctValue = prob * 100;
    const isTop = label === top.className;

    entry.card.classList.toggle("top", isTop);
    entry.fill.style.width = `${pctValue.toFixed(1)}%`;
    entry.pct.textContent = `${pctValue.toFixed(1)}%`;
  });
}

function setWaitingState(text = "Analizando...") {
  resultCard.classList.remove("is-sure", "is-unsure");
  resultEmoji.textContent = "⏳";
  detectText.textContent = text;
  topConfidencePill.textContent = "--";
}

function stopCamera() {
  if (loopTimer) {
    clearTimeout(loopTimer);
    loopTimer = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }
  cameraVideo.srcObject = null;
  cameraVideo.classList.add("hidden");
  liveBadge.classList.add("hidden");

  toggleCameraBtn.textContent = "Iniciar cámara";
  toggleCameraBtn.classList.remove("is-active");

  if (previewImage.classList.contains("hidden")) {
    viewerPlaceholder.classList.remove("hidden");
    viewerCard.classList.remove("has-media");
    setStatus("idle", tmModel ? "Modelo listo" : "Cargando modelo...");
  }
}

async function refreshVideoDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    videoDevices = devices.filter((d) => d.kind === "videoinput");
  } catch {
    videoDevices = [];
  }
}

async function startCamera() {
  clearError();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError("Tu navegador no permite acceso a la cámara web.");
    return;
  }

  try {
    await ensureModelLoaded();
  } catch (err) {
    showError(err.message || "No se pudo cargar el modelo de Teachable Machine.");
    return;
  }

  if (mediaStream) {
    stopCamera();
  }

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
  previewImage.removeAttribute("src");
  previewImage.classList.add("hidden");

  const constraints = {
    audio: false,
    video:
      videoDevices.length > 1 && videoDevices[activeDeviceIndex]?.deviceId
        ? { deviceId: { exact: videoDevices[activeDeviceIndex].deviceId } }
        : { facingMode },
  };

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
    await refreshVideoDevices();
    cameraVideo.srcObject = mediaStream;
    cameraVideo.classList.remove("hidden");
    viewerPlaceholder.classList.add("hidden");
    viewerCard.classList.add("has-media");
    liveBadge.classList.remove("hidden");

    toggleCameraBtn.textContent = "Detener cámara";
    toggleCameraBtn.classList.add("is-active");
    setStatus("live", "Cámara en vivo");
    setWaitingState("Analizando...");
    scheduleNextFrame();
  } catch {
    showError("No se pudo acceder a la cámara. Revisa los permisos del navegador.");
    stopCamera();
  }
}

function scheduleNextFrame() {
  if (!mediaStream) return;
  loopTimer = setTimeout(predictCameraFrame, FRAME_INTERVAL_MS);
}

async function predictCameraFrame() {
  if (!mediaStream) return;

  if (
    inFlight ||
    !tmModel ||
    cameraVideo.readyState < 2 ||
    !cameraVideo.videoWidth ||
    !cameraVideo.videoHeight
  ) {
    scheduleNextFrame();
    return;
  }

  inFlight = true;
  try {
    const predictions = await tmModel.predict(cameraVideo);
    if (mediaStream) {
      updateUIWithTeachablePredictions(predictions);
    }
  } catch {
    // Reintentar en el siguiente cuadro
  } finally {
    inFlight = false;
    if (mediaStream) {
      scheduleNextFrame();
    }
  }
}

function waitForImageReady(imgEl) {
  if (imgEl.complete && imgEl.naturalWidth > 0) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    imgEl.onload = () => resolve();
    imgEl.onerror = () => reject(new Error("No se pudo cargar la imagen."));
  });
}

async function analyzeImageSource(displayUrl, isObjectUrl = false) {
  clearError();
  stopCamera();

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
  if (isObjectUrl) {
    previewObjectUrl = displayUrl;
  }

  previewImage.crossOrigin = "anonymous";
  previewImage.src = displayUrl;
  previewImage.classList.remove("hidden");
  viewerPlaceholder.classList.add("hidden");
  viewerCard.classList.add("has-media");
  setStatus("photo", "Foto analizada");
  setWaitingState("Analizando...");

  try {
    const model = await ensureModelLoaded();
    await waitForImageReady(previewImage);
    const predictions = await model.predict(previewImage);
    updateUIWithTeachablePredictions(predictions);
  } catch (err) {
    showError(err.message || "No se pudo analizar la imagen con Teachable Machine.");
    setWaitingState("Error");
  }
}

async function analyzeImageFile(file) {
  const objectUrl = URL.createObjectURL(file);
  await analyzeImageSource(objectUrl, true);
}

toggleCameraBtn.addEventListener("click", () => {
  if (mediaStream) {
    stopCamera();
  } else {
    startCamera();
  }
});

switchCameraBtn.addEventListener("click", async () => {
  await refreshVideoDevices();
  if (videoDevices.length > 1) {
    activeDeviceIndex = (activeDeviceIndex + 1) % videoDevices.length;
  } else {
    facingMode = facingMode === "environment" ? "user" : "environment";
  }
  if (mediaStream) {
    startCamera();
  }
});

uploadBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  const file = fileInput.files[0];
  if (file) {
    analyzeImageFile(file);
  }
});

viewerCard.addEventListener("dragover", (event) => {
  event.preventDefault();
  viewerCard.classList.add("drag-over");
});

viewerCard.addEventListener("dragleave", () => {
  viewerCard.classList.remove("drag-over");
});

viewerCard.addEventListener("drop", (event) => {
  event.preventDefault();
  viewerCard.classList.remove("drag-over");
  const file = event.dataTransfer.files[0];
  if (!file || !file.type.startsWith("image/")) {
    showError("Por favor suelta un archivo de imagen válido.");
    return;
  }
  analyzeImageFile(file);
});

initProbabilityBars(classLabels);
ensureModelLoaded().catch((err) => {
  showError(err.message || "Error al inicializar el modelo.");
});
