// Ajustes (adelanto del punto 08): claves API y preferencias, en localStorage.

const KEY = "videoapp.v11.settings";

const defaults = {
  openaiKey: "",
  language: "es",
  silenceDb: -40,
  silenceMinDur: 0.6,
};

export function getSettings() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { ...defaults };
  }
}

export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
