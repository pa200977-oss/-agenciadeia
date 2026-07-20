// Estado del proyecto: clips del timeline, subtítulos y pila de deshacer.
// Los tiempos de clips y subtítulos son SIEMPRE tiempo del vídeo fuente (segundos).
// El tiempo de timeline es la concatenación de los clips conservados.

const MAX_UNDO = 100;

export const state = {
  fileName: null,
  duration: 0,          // duración del fuente
  clips: [],            // [{ start, end }] ordenados, sin solaparse
  subtitles: [],        // [{ id, start, end, text }]
  words: [],            // [{ start, end, word }] palabra a palabra (para muletillas)
  selectedClip: -1,
  selectedSub: -1,
};

const undoStack = [];
const redoStack = [];
const listeners = new Set();

export function onChange(fn) { listeners.add(fn); }

export function emit() { listeners.forEach((fn) => fn(state)); }

function snapshot() {
  return JSON.stringify({ clips: state.clips, subtitles: state.subtitles });
}

function restore(snap) {
  const data = JSON.parse(snap);
  state.clips = data.clips;
  state.subtitles = data.subtitles;
  state.selectedClip = -1;
  state.selectedSub = -1;
}

/** Llamar ANTES de cada mutación que deba poder deshacerse. */
export function pushUndo() {
  undoStack.push(snapshot());
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack.length = 0;
}

export function undo() {
  if (!undoStack.length) return false;
  redoStack.push(snapshot());
  restore(undoStack.pop());
  emit();
  return true;
}

export function redo() {
  if (!redoStack.length) return false;
  undoStack.push(snapshot());
  restore(redoStack.pop());
  emit();
  return true;
}

export function canUndo() { return undoStack.length > 0; }
export function canRedo() { return redoStack.length > 0; }

export function initProject(fileName, duration) {
  state.fileName = fileName;
  state.duration = duration;
  state.clips = [{ start: 0, end: duration }];
  state.subtitles = [];
  state.words = [];
  state.selectedClip = -1;
  state.selectedSub = -1;
  undoStack.length = 0;
  redoStack.length = 0;
  emit();
}

/* ── Conversión de tiempos ─────────────────────────────── */

/** Duración total del timeline (solo partes conservadas). */
export function timelineDuration() {
  return state.clips.reduce((acc, c) => acc + (c.end - c.start), 0);
}

/** Tiempo fuente → tiempo timeline. Devuelve null si cae en zona eliminada. */
export function srcToTl(t) {
  let acc = 0;
  for (const c of state.clips) {
    if (t < c.start) return null;
    if (t <= c.end) return acc + (t - c.start);
    acc += c.end - c.start;
  }
  return null;
}

/** Tiempo timeline → tiempo fuente. */
export function tlToSrc(t) {
  let acc = 0;
  for (const c of state.clips) {
    const len = c.end - c.start;
    if (t <= acc + len) return c.start + (t - acc);
    acc += len;
  }
  const last = state.clips[state.clips.length - 1];
  return last ? last.end : 0;
}

/** Clip (índice) que contiene un tiempo fuente dado. */
export function clipAtSrc(t) {
  return state.clips.findIndex((c) => t >= c.start && t < c.end);
}

/* ── Operaciones de edición (punto 02 · Cortes IA) ─────── */

/** Divide el clip que contiene el tiempo fuente `t` en dos. */
export function splitAt(t) {
  const i = clipAtSrc(t);
  if (i === -1) return false;
  const c = state.clips[i];
  if (t - c.start < 0.05 || c.end - t < 0.05) return false; // corte demasiado al borde
  pushUndo();
  state.clips.splice(i, 1, { start: c.start, end: t }, { start: t, end: c.end });
  emit();
  return true;
}

/** Elimina el clip i del timeline. */
export function deleteClip(i) {
  if (i < 0 || i >= state.clips.length || state.clips.length === 1) return false;
  pushUndo();
  state.clips.splice(i, 1);
  state.selectedClip = -1;
  emit();
  return true;
}

/**
 * Resta un conjunto de rangos fuente [{start,end}] de los clips conservados.
 * Es la operación que aplican los Cortes IA (silencios y muletillas).
 */
export function removeRanges(ranges) {
  if (!ranges.length) return;
  pushUndo();
  let clips = state.clips;
  for (const r of ranges) {
    const next = [];
    for (const c of clips) {
      if (r.end <= c.start || r.start >= c.end) { next.push(c); continue; }
      if (r.start > c.start) next.push({ start: c.start, end: Math.max(c.start, r.start) });
      if (r.end < c.end) next.push({ start: Math.min(c.end, r.end), end: c.end });
    }
    clips = next.filter((c) => c.end - c.start > 0.04);
  }
  if (!clips.length) clips = [{ start: 0, end: state.duration }]; // nunca dejar el timeline vacío
  state.clips = clips;
  state.selectedClip = -1;
  emit();
}

/* ── Subtítulos (punto 01 · pista editable) ────────────── */

export function setSubtitles(segs, words = []) {
  pushUndo();
  state.subtitles = segs.map((s, i) => ({ id: i + 1, start: s.start, end: s.end, text: s.text.trim() }));
  state.words = words;
  emit();
}

export function updateSubtitle(id, text) {
  const sub = state.subtitles.find((s) => s.id === id);
  if (!sub || sub.text === text) return;
  pushUndo();
  sub.text = text;
  emit();
}

/** Subtítulo activo para un tiempo fuente dado. */
export function subtitleAtSrc(t) {
  return state.subtitles.find((s) => t >= s.start && t <= s.end) || null;
}

/* ── Guardar / cargar proyecto ─────────────────────────── */

export function serializeProject() {
  return JSON.stringify({
    app: "videoapp-editor",
    version: "1.1",
    fileName: state.fileName,
    duration: state.duration,
    clips: state.clips,
    subtitles: state.subtitles,
    words: state.words,
  }, null, 2);
}

export function loadProject(json) {
  const data = JSON.parse(json);
  if (data.app !== "videoapp-editor") throw new Error("No es un proyecto de VideoApp Editor");
  pushUndo();
  state.clips = data.clips;
  state.subtitles = data.subtitles || [];
  state.words = data.words || [];
  emit();
}
