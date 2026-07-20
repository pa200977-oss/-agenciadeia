// Audio: decodificación del vídeo, forma de onda, detección de silencios
// (motor local de Cortes IA — no necesita red) y codificación WAV 16 kHz mono
// para enviar audio ligero a la API de transcripción.

let audioBuffer = null; // AudioBuffer del fichero cargado

export function getAudioBuffer() { return audioBuffer; }

export async function decodeFile(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const buf = await file.arrayBuffer();
  audioBuffer = await ctx.decodeAudioData(buf);
  ctx.close();
  return audioBuffer;
}

/* ── Forma de onda ─────────────────────────────────────── */

/**
 * Dibuja la forma de onda de las partes conservadas del timeline.
 * `clips` en tiempo fuente; el canvas cubre la duración del timeline.
 */
export function drawWaveform(canvas, clips, pxPerSec) {
  if (!audioBuffer) return;
  const tlDur = clips.reduce((a, c) => a + (c.end - c.start), 0);
  const width = Math.max(1, Math.min(Math.round(tlDur * pxPerSec), 30000));
  const height = canvas.parentElement.clientHeight || 60;
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = width + "px";

  const g = canvas.getContext("2d");
  g.clearRect(0, 0, width, height);
  g.fillStyle = "#2dd4a766";

  const data = audioBuffer.getChannelData(0);
  const sr = audioBuffer.sampleRate;
  const mid = height / 2;

  let xStart = 0;
  for (const c of clips) {
    const clipPx = (c.end - c.start) * pxPerSec;
    const sampPerPx = ((c.end - c.start) * sr) / clipPx;
    for (let x = 0; x < clipPx; x++) {
      const s0 = Math.floor(c.start * sr + x * sampPerPx);
      const s1 = Math.min(Math.floor(s0 + sampPerPx), data.length);
      let peak = 0;
      const step = Math.max(1, Math.floor((s1 - s0) / 24));
      for (let i = s0; i < s1; i += step) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
      const h = Math.max(1, peak * (height * 0.92));
      g.fillRect(xStart + x, mid - h / 2, 1, h);
    }
    xStart += clipPx;
  }
}

/* ── Detección de silencios (Cortes IA) ────────────────── */

/**
 * Devuelve regiones de silencio [{start, end}] en tiempo fuente.
 * @param {number} thresholdDb  nivel por debajo del cual se considera silencio (p. ej. -40)
 * @param {number} minDur       duración mínima del silencio en segundos (p. ej. 0.6)
 * @param {number} padding      margen que se conserva a cada lado del corte (p. ej. 0.15)
 */
export function detectSilences(thresholdDb = -40, minDur = 0.6, padding = 0.15) {
  if (!audioBuffer) return [];
  const data = audioBuffer.getChannelData(0);
  const sr = audioBuffer.sampleRate;
  const win = Math.floor(sr * 0.02); // ventanas de 20 ms
  const threshold = Math.pow(10, thresholdDb / 20);

  const silences = [];
  let silStart = null;

  for (let i = 0; i < data.length; i += win) {
    let sum = 0;
    const end = Math.min(i + win, data.length);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    const rms = Math.sqrt(sum / (end - i));
    const t = i / sr;

    if (rms < threshold) {
      if (silStart === null) silStart = t;
    } else if (silStart !== null) {
      if (t - silStart >= minDur) silences.push({ start: silStart, end: t });
      silStart = null;
    }
  }
  if (silStart !== null && data.length / sr - silStart >= minDur) {
    silences.push({ start: silStart, end: data.length / sr });
  }

  // Conservar un pequeño margen para que el corte respire
  return silences
    .map((s) => ({ start: s.start + padding, end: s.end - padding }))
    .filter((s) => s.end - s.start >= Math.max(0.1, minDur - 2 * padding));
}

/* ── WAV 16 kHz mono para la API de transcripción ──────── */

export async function encodeWav16kMono() {
  if (!audioBuffer) throw new Error("No hay audio decodificado");
  const targetRate = 16000;
  const offline = new OfflineAudioContext(1, Math.ceil(audioBuffer.duration * targetRate), targetRate);
  const src = offline.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  const samples = rendered.getChannelData(0);

  const buf = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);          // PCM
  view.setUint16(22, 1, true);          // mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let off = 44;
  for (let i = 0; i < samples.length; i++, off += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: "audio/wav" });
}
