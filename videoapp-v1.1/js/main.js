// VideoApp Editor V1.1 — módulo principal.
// Une reproductor, timeline, Transcripción IA (01) y Cortes IA (02).

import * as S from "./state.js";
import { decodeFile, detectSilences } from "./audio.js";
import { transcribe, detectFillers, toSrt } from "./transcribe.js";
import { getSettings, saveSettings } from "./settings.js";
import { initTimeline, render as renderTimeline, setPlayhead, zoom } from "./timeline.js";

const $ = (id) => document.getElementById(id);
const video = $("video");
const els = {
  status: $("status"),
  timecode: $("timecode"),
  panel: $("side-panel"),
  overlay: $("subtitle-overlay"),
  dropHint: $("drop-hint"),
  playerWrap: document.querySelector(".player-wrap"),
};

let objectUrl = null;
let rafId = null;

function setStatus(msg, cls = "") {
  els.status.innerHTML = cls ? `<span class="${cls}">${msg}</span>` : msg;
}

/* ── Carga de vídeo ────────────────────────────────────── */

async function openFile(file) {
  if (!file) return;
  setStatus(`Cargando «${file.name}»…`);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(file);
  video.src = objectUrl;

  await new Promise((res, rej) => {
    video.onloadedmetadata = res;
    video.onerror = () => rej(new Error("El navegador no puede reproducir este formato"));
  });

  els.dropHint.classList.add("hidden");
  S.initProject(file.name, video.duration);

  setStatus("Analizando audio…");
  try {
    await decodeFile(file);
    setStatus(`«${file.name}» listo · ${video.duration.toFixed(1)} s`, "ok");
  } catch {
    setStatus("Vídeo cargado, pero no se pudo decodificar el audio (sin forma de onda ni Cortes IA).", "err");
  }

  for (const id of ["btn-transcribe", "btn-cuts", "btn-save-project", "btn-play",
    "btn-split", "btn-delete", "btn-zoom-in", "btn-zoom-out"]) {
    $(id).disabled = false;
  }
  renderTimeline();
}

/* ── Reproducción respetando los cortes ────────────────── */

function currentTl() {
  return S.srcToTl(video.currentTime);
}

function seekTl(tlTime) {
  const t = Math.max(0, Math.min(tlTime, S.timelineDuration() - 0.01));
  video.currentTime = S.tlToSrc(t);
  setPlayhead(t);
  updateTimecode();
}

function tick() {
  if (!S.state.clips.length) {
    rafId = requestAnimationFrame(tick);
    return;
  }
  const t = video.currentTime;
  // Si el cursor cae en zona eliminada, saltar al siguiente clip conservado
  if (S.srcToTl(t) === null) {
    const next = S.state.clips.find((c) => c.start > t - 0.03);
    if (next) {
      video.currentTime = next.start + 0.001;
    } else {
      video.pause();
      video.currentTime = S.state.clips[S.state.clips.length - 1].end - 0.01;
    }
  } else {
    const clip = S.state.clips[S.clipAtSrc(t)];
    if (clip && t >= clip.end - 0.03) {
      const i = S.state.clips.indexOf(clip);
      const next = S.state.clips[i + 1];
      if (next) video.currentTime = next.start + 0.001;
      else if (!video.paused) video.pause();
    }
  }
  const tl = currentTl();
  if (tl !== null) setPlayhead(tl, !video.paused);
  updateTimecode();
  updateSubtitleOverlay();
  rafId = requestAnimationFrame(tick);
}

const fmtTc = (t) => {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(2).padStart(5, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
};

function updateTimecode() {
  const tl = currentTl() ?? 0;
  els.timecode.textContent = `${fmtTc(tl)} / ${fmtTc(S.timelineDuration())}`;
}

function updateSubtitleOverlay() {
  const sub = S.subtitleAtSrc(video.currentTime);
  els.overlay.textContent = sub ? sub.text : "";
}

/* ── Paneles laterales ─────────────────────────────────── */

function openPanel(html) {
  els.panel.innerHTML = html;
  els.panel.classList.remove("hidden");
  els.panel.querySelector(".close-panel")?.addEventListener("click", closePanel);
}
function closePanel() {
  els.panel.classList.add("hidden");
  els.panel.innerHTML = "";
}

/* Panel Ajustes (claves API) */
function showSettings() {
  const s = getSettings();
  openPanel(`
    <h2>⚙ Ajustes <button class="close-panel">✕</button></h2>
    <div class="field">
      <label>Clave API de OpenAI (Transcripción IA)</label>
      <input type="password" id="set-key" value="${s.openaiKey}" placeholder="sk-…" />
      <p class="hint">Se guarda solo en este navegador (localStorage). Nunca se sube a ningún servidor propio.</p>
    </div>
    <div class="field">
      <label>Idioma del vídeo</label>
      <select id="set-lang">
        <option value="es" ${s.language === "es" ? "selected" : ""}>Español</option>
        <option value="en" ${s.language === "en" ? "selected" : ""}>Inglés</option>
        <option value="" ${s.language === "" ? "selected" : ""}>Autodetectar</option>
      </select>
    </div>
    <button id="set-save" class="btn btn-primary">Guardar</button>
  `);
  $("set-save").addEventListener("click", () => {
    saveSettings({ openaiKey: $("set-key").value.trim(), language: $("set-lang").value });
    setStatus("Ajustes guardados.", "ok");
    closePanel();
  });
}

/* Panel Cortes IA (punto 02) */
function showCutsPanel() {
  const s = getSettings();
  openPanel(`
    <h2>✂️ Cortes IA <button class="close-panel">✕</button></h2>
    <p class="hint">Detecta silencios en el audio (en local) y muletillas en la transcripción. Revisa la lista, desmarca lo que quieras conservar y aplica: la IA hace split + delete y siempre puedes deshacer con Ctrl+Z.</p>
    <div class="field">
      <label>Umbral de silencio (dB)</label>
      <input type="number" id="cut-db" value="${s.silenceDb}" step="5" min="-70" max="-20" />
    </div>
    <div class="field">
      <label>Duración mínima del silencio (s)</label>
      <input type="number" id="cut-dur" value="${s.silenceMinDur}" step="0.1" min="0.2" max="5" />
    </div>
    <button id="cut-analyze" class="btn btn-primary">Analizar</button>
    <div id="cut-results" class="cut-list"></div>
    <button id="cut-apply" class="btn btn-danger hidden">Aplicar cortes seleccionados</button>
  `);

  let proposals = [];

  $("cut-analyze").addEventListener("click", () => {
    const db = parseFloat($("cut-db").value);
    const dur = parseFloat($("cut-dur").value);
    saveSettings({ silenceDb: db, silenceMinDur: dur });

    setStatus("Analizando silencios…");
    const silences = detectSilences(db, dur).map((r) => ({ ...r, kind: "silencio", label: "silencio" }));
    const fillers = S.state.words.length
      ? detectFillers(S.state.words).map((r) => ({ ...r, kind: "muletilla" }))
      : [];

    // Solo proponer cortes dentro de zonas aún conservadas
    proposals = [...silences, ...fillers]
      .filter((r) => S.srcToTl(r.start) !== null || S.srcToTl(r.end) !== null)
      .sort((a, b) => a.start - b.start);

    const list = $("cut-results");
    if (!proposals.length) {
      list.innerHTML = `<p class="hint">Sin cortes propuestos con estos parámetros.${S.state.words.length ? "" : " (Ejecuta antes la Transcripción IA para detectar también muletillas.)"}</p>`;
      $("cut-apply").classList.add("hidden");
      setStatus("Análisis terminado: nada que cortar.", "ok");
      return;
    }
    list.innerHTML = proposals.map((p, i) => `
      <label class="cut-item">
        <input type="checkbox" data-i="${i}" checked />
        <span class="cut-kind kind-${p.kind}">${p.kind}</span>
        <span>${p.label}</span>
        <span class="cut-time">${p.start.toFixed(1)}–${p.end.toFixed(1)} s</span>
      </label>
    `).join("");
    $("cut-apply").classList.remove("hidden");
    const nSil = silences.length, nMul = fillers.length;
    setStatus(`Cortes IA: ${nSil} silencios y ${nMul} muletillas propuestos.`, "ok");
  });

  $("cut-apply").addEventListener("click", () => {
    const selected = [...els.panel.querySelectorAll("input[type=checkbox]:checked")]
      .map((cb) => proposals[parseInt(cb.dataset.i, 10)]);
    if (!selected.length) return;
    const before = S.timelineDuration();
    S.removeRanges(selected);
    const saved = before - S.timelineDuration();
    setStatus(`Aplicados ${selected.length} cortes · ${saved.toFixed(1)} s eliminados. Ctrl+Z para deshacer.`, "ok");
    closePanel();
  });
}

/* Panel de edición de subtítulo (punto 01: pista editable) */
function showSubEditor(sub) {
  openPanel(`
    <h2>💬 Subtítulo #${sub.id} <button class="close-panel">✕</button></h2>
    <p class="hint">${sub.start.toFixed(1)} s → ${sub.end.toFixed(1)} s</p>
    <div class="field"><textarea id="sub-text">${sub.text}</textarea></div>
    <button id="sub-save" class="btn btn-primary">Guardar texto</button>
  `);
  $("sub-save").addEventListener("click", () => {
    S.updateSubtitle(sub.id, $("sub-text").value.trim());
    setStatus(`Subtítulo #${sub.id} actualizado.`, "ok");
    closePanel();
  });
}

/* ── Transcripción IA (punto 01) ───────────────────────── */

async function runTranscription() {
  const btn = $("btn-transcribe");
  btn.disabled = true;
  try {
    const { segments, words } = await transcribe((msg) => setStatus(msg));
    S.setSubtitles(segments, words);
    $("btn-export-srt").disabled = false;
    setStatus(`Transcripción lista: ${segments.length} subtítulos en el timeline. Clic en uno para editarlo.`, "ok");
  } catch (err) {
    setStatus(err.message, "err");
  } finally {
    btn.disabled = false;
  }
}

/* ── Descargas ─────────────────────────────────────────── */

function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ── Arranque ──────────────────────────────────────────── */

initTimeline({ seekTl, selectSub: showSubEditor });
S.onChange(() => {
  $("btn-undo").disabled = !S.canUndo();
  $("btn-redo").disabled = !S.canRedo();
  $("btn-export-srt").disabled = S.state.subtitles.length === 0;
  updateTimecode();
});

$("btn-open").addEventListener("click", () => $("file-input").click());
$("file-input").addEventListener("change", (e) => openFile(e.target.files[0]));

els.playerWrap.addEventListener("dragover", (e) => { e.preventDefault(); els.dropHint.classList.add("dragover"); });
els.playerWrap.addEventListener("dragleave", () => els.dropHint.classList.remove("dragover"));
els.playerWrap.addEventListener("drop", (e) => {
  e.preventDefault();
  els.dropHint.classList.remove("dragover");
  openFile(e.dataTransfer.files[0]);
});

$("btn-play").addEventListener("click", () => {
  if (video.paused) { video.play(); $("btn-play").textContent = "⏸"; }
  else { video.pause(); $("btn-play").textContent = "▶"; }
});
video.addEventListener("play", () => { $("btn-play").textContent = "⏸"; });
video.addEventListener("pause", () => { $("btn-play").textContent = "▶"; });

$("btn-split").addEventListener("click", () => {
  if (S.splitAt(video.currentTime)) setStatus("Clip dividido en el cursor.", "ok");
});
$("btn-delete").addEventListener("click", () => {
  if (S.deleteClip(S.state.selectedClip)) setStatus("Clip eliminado. Ctrl+Z para deshacer.", "ok");
});
$("btn-undo").addEventListener("click", () => S.undo());
$("btn-redo").addEventListener("click", () => S.redo());
$("btn-zoom-in").addEventListener("click", () => zoom(1));
$("btn-zoom-out").addEventListener("click", () => zoom(-1));

$("btn-cuts").addEventListener("click", showCutsPanel);
$("btn-settings").addEventListener("click", showSettings);
$("btn-transcribe").addEventListener("click", runTranscription);

$("btn-export-srt").addEventListener("click", () => {
  const srt = toSrt(S.state.subtitles, S.srcToTl);
  download((S.state.fileName || "video").replace(/\.\w+$/, "") + ".srt", srt, "text/plain");
  setStatus("SRT exportado (con los cortes ya aplicados).", "ok");
});

$("btn-save-project").addEventListener("click", () => {
  download((S.state.fileName || "proyecto").replace(/\.\w+$/, "") + ".videoapp.json",
    S.serializeProject(), "application/json");
  setStatus("Proyecto guardado.", "ok");
});

document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "z") {
    e.preventDefault();
    e.shiftKey ? S.redo() : S.undo();
  } else if (e.key === " ") {
    e.preventDefault();
    $("btn-play").click();
  } else if (e.key.toLowerCase() === "s" && !mod && S.state.duration) {
    S.splitAt(video.currentTime);
  } else if ((e.key === "Delete" || e.key === "Backspace") && S.state.selectedClip >= 0) {
    e.preventDefault();
    S.deleteClip(S.state.selectedClip);
  }
});

rafId = requestAnimationFrame(tick);
