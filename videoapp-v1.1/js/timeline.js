// Timeline profesional: regla, pista de vídeo (clips), pista de subtítulos IA
// y forma de onda. Renderizado DOM + canvas, con zoom y selección.

import * as S from "./state.js";
import { drawWaveform } from "./audio.js";

export let pxPerSec = 60;
const ZOOM_LEVELS = [15, 30, 60, 120, 240];

const el = {
  content: document.getElementById("timeline-content"),
  ruler: document.getElementById("ruler"),
  trackVideo: document.getElementById("track-video"),
  trackSubs: document.getElementById("track-subs"),
  waveform: document.getElementById("waveform"),
  playhead: document.getElementById("playhead"),
  scroll: document.getElementById("timeline-scroll"),
};

let onSeekTl = () => {};
let onSelectSub = () => {};

export function initTimeline({ seekTl, selectSub }) {
  onSeekTl = seekTl;
  onSelectSub = selectSub;
  el.ruler.addEventListener("click", (e) => {
    const rect = el.content.getBoundingClientRect();
    onSeekTl((e.clientX - rect.left) / pxPerSec);
  });
  S.onChange(render);
}

export function zoom(dir) {
  const i = ZOOM_LEVELS.indexOf(pxPerSec) + dir;
  if (i < 0 || i >= ZOOM_LEVELS.length) return;
  pxPerSec = ZOOM_LEVELS[i];
  render();
}

const fmt = (t) => {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

export function render() {
  const tlDur = S.timelineDuration();
  const width = Math.max(tlDur * pxPerSec, el.scroll.clientWidth);
  el.content.style.width = width + "px";

  // Regla
  el.ruler.innerHTML = "";
  const step = pxPerSec >= 120 ? 1 : pxPerSec >= 60 ? 2 : pxPerSec >= 30 ? 5 : 10;
  for (let t = 0; t <= tlDur + step; t += step) {
    const tick = document.createElement("div");
    tick.className = "tick";
    tick.style.left = t * pxPerSec + "px";
    tick.textContent = fmt(t);
    el.ruler.appendChild(tick);
  }

  // Pista de vídeo: un bloque por clip conservado
  el.trackVideo.innerHTML = "";
  let acc = 0;
  S.state.clips.forEach((c, i) => {
    const len = c.end - c.start;
    const div = document.createElement("div");
    div.className = "clip" + (i === S.state.selectedClip ? " selected" : "");
    div.style.left = acc * pxPerSec + "px";
    div.style.width = Math.max(len * pxPerSec - 2, 3) + "px";
    div.textContent = `${fmt(c.start)}–${fmt(c.end)}`;
    div.title = "Clic para seleccionar · Supr para eliminar";
    div.addEventListener("click", (e) => {
      e.stopPropagation();
      S.state.selectedClip = i;
      S.state.selectedSub = -1;
      render();
    });
    el.trackVideo.appendChild(div);
    acc += len;
  });

  // Pista de subtítulos (tiempos fuente → timeline; ocultos si caen en zona eliminada)
  el.trackSubs.innerHTML = "";
  for (const sub of S.state.subtitles) {
    const a = S.srcToTl(sub.start) ?? S.srcToTl(sub.start + 0.01);
    const b = S.srcToTl(sub.end) ?? S.srcToTl(sub.end - 0.01);
    if (a === null || b === null || b - a < 0.05) continue;
    const div = document.createElement("div");
    div.className = "subclip" + (sub.id === S.state.selectedSub ? " selected" : "");
    div.style.left = a * pxPerSec + "px";
    div.style.width = Math.max((b - a) * pxPerSec - 2, 3) + "px";
    div.textContent = sub.text;
    div.title = sub.text + " · Clic para editar";
    div.addEventListener("click", (e) => {
      e.stopPropagation();
      S.state.selectedSub = sub.id;
      S.state.selectedClip = -1;
      render();
      onSelectSub(sub);
    });
    el.trackSubs.appendChild(div);
  }

  // Forma de onda
  drawWaveform(el.waveform, S.state.clips, pxPerSec);
}

/** Mueve el playhead (tiempo de timeline en segundos). */
export function setPlayhead(tlTime, autoscroll = false) {
  const x = tlTime * pxPerSec;
  el.playhead.style.left = x + "px";
  if (autoscroll) {
    const view = el.scroll;
    if (x < view.scrollLeft + 40 || x > view.scrollLeft + view.clientWidth - 40) {
      view.scrollLeft = x - view.clientWidth / 3;
    }
  }
}
