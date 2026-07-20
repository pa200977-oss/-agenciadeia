// Transcripción IA (punto 01) y detección de muletillas sobre el transcript
// (parte del punto 02 · Cortes IA). Usa la API de OpenAI (whisper-1) con la
// clave guardada en Ajustes; el audio se envía como WAV 16 kHz mono ligero.

import { encodeWav16kMono } from "./audio.js";
import { getSettings } from "./settings.js";

export async function transcribe(onProgress = () => {}) {
  const { openaiKey, language } = getSettings();
  if (!openaiKey) throw new Error("Configura tu clave de OpenAI en Ajustes (⚙) para usar la Transcripción IA.");

  onProgress("Preparando audio (WAV 16 kHz mono)…");
  const wav = await encodeWav16kMono();
  if (wav.size > 25 * 1024 * 1024) {
    throw new Error(`El audio pesa ${(wav.size / 1048576).toFixed(1)} MB y la API admite 25 MB. Usa un vídeo más corto (≈ hasta 20 min).`);
  }

  onProgress("Enviando a la IA de transcripción…");
  const form = new FormData();
  form.append("file", wav, "audio.wav");
  form.append("model", "whisper-1");
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  form.append("timestamp_granularities[]", "word");
  if (language) form.append("language", language);

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${openaiKey}` },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`La API respondió ${res.status}. ${body.slice(0, 300)}`);
  }
  const data = await res.json();

  const segments = (data.segments || []).map((s) => ({ start: s.start, end: s.end, text: s.text }));
  const words = (data.words || []).map((w) => ({ start: w.start, end: w.end, word: w.word }));
  return { segments, words };
}

/* ── Muletillas ────────────────────────────────────────── */

const FILLER_SINGLE = new Set([
  "eh", "ehh", "ehm", "em", "mm", "mmm", "um", "uh", "este", "esteee",
  "osea", "vale", "bueno", "pues", "digamos", "like",
]);
const FILLER_BIGRAM = [["o", "sea"], ["en", "plan"], ["you", "know"]];

const norm = (w) => w.toLowerCase().replace(/[.,;:!?¿¡…]/g, "").trim();

/**
 * Devuelve rangos [{start, end, label}] con muletillas detectadas
 * a partir de las palabras con timestamps de la transcripción.
 */
export function detectFillers(words, pad = 0.04) {
  const hits = [];
  for (let i = 0; i < words.length; i++) {
    const w = norm(words[i].word);
    const next = i + 1 < words.length ? norm(words[i + 1].word) : null;
    const bigram = FILLER_BIGRAM.find(([a, b]) => w === a && next === b);
    if (bigram) {
      hits.push({ start: words[i].start, end: words[i + 1].end, label: `${bigram[0]} ${bigram[1]}` });
      i++;
      continue;
    }
    if (FILLER_SINGLE.has(w)) {
      hits.push({ start: words[i].start, end: words[i].end, label: w });
    }
  }
  return hits
    .map((h) => ({ ...h, start: Math.max(0, h.start - pad), end: h.end + pad }))
    .filter((h) => h.end - h.start > 0.05);
}

/* ── Exportar SRT ──────────────────────────────────────── */

function srtTime(t) {
  const ms = Math.round((t % 1) * 1000);
  const s = Math.floor(t) % 60;
  const m = Math.floor(t / 60) % 60;
  const h = Math.floor(t / 3600);
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`;
}

/** Genera el SRT en tiempos de TIMELINE (tras los cortes), no del fuente. */
export function toSrt(subtitles, srcToTl) {
  const lines = [];
  let n = 1;
  for (const sub of subtitles) {
    const a = srcToTl(sub.start);
    const b = srcToTl(sub.end);
    if (a === null && b === null) continue; // subtítulo dentro de una zona eliminada
    const start = a ?? srcToTl(sub.start + 0.01) ?? b;
    const end = b ?? srcToTl(sub.end - 0.01) ?? a;
    if (start === null || end === null || end - start < 0.05) continue;
    lines.push(String(n++), `${srtTime(start)} --> ${srtTime(end)}`, sub.text, "");
  }
  return lines.join("\n");
}
