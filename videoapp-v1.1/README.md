# VideoApp Editor · V1.1

**Toda la IA de la V1.0, dentro del editor profesional.**
La V1.1 vive en su propia carpeta; la V1.0 permanece intacta como versión estable.

## Cómo usarlo

Es una app 100 % navegador, sin dependencias ni build:

```bash
# opción 1: abrir directamente
open index.html

# opción 2: servir en local (recomendado)
npx serve videoapp-v1.1
```

1. Abre (o arrastra) un vídeo. El archivo **no sale de tu equipo** salvo que uses la Transcripción IA.
2. **Transcripción IA** necesita una clave de OpenAI: ponla en **⚙ Ajustes** (se guarda solo en tu navegador). El audio se comprime a WAV 16 kHz mono antes de enviarse (límite API: 25 MB ≈ 20 min).
3. **Cortes IA** analiza silencios en local (sin red) y, si ya hay transcripción, también muletillas. Revisa la lista, desmarca lo que quieras conservar y aplica.
4. Edición manual: `S` divide en el cursor, `Supr` elimina el clip seleccionado, `Ctrl+Z` / `Ctrl+Shift+Z` deshace/rehace, `Espacio` reproduce.
5. Exporta el **SRT** (con los tiempos ya recalculados tras los cortes) o guarda el **proyecto** como JSON.

## Ruta V1.1

| # | Hito | Estado |
|---|------|--------|
| 01 | **Transcripción IA** — pista de subtítulos editable en el timeline | ✅ Hecho |
| 02 | **Cortes IA** — silencios y muletillas · split + delete · Ctrl+Z | 🟡 En curso (funcional) |
| 03 | B-roll IA — Pexels / Pixabay · clips en pista superior | ⚪ Pendiente |
| 04 | Nombres y errores — corrección directa sobre los subtítulos | ⚪ Pendiente |
| 05 | Música de fondo — pista de audio nativa del editor | ⚪ Pendiente |
| 06 | Portadas IA — gpt-image-2 · coste visible antes de generar | ⚪ Pendiente |
| 07 | HyperFrames — tarjetas animadas como clips | ⚪ Pendiente |
| 08 | Ajustes y reportes — claves API · informe de errores por correo | 🟡 Parcial (claves API) |
| 09 | App instalable — un icono · motor incluido · sin ventanas negras | ⚪ Pendiente |
| 10 | Shorts IA — la IA marca los mejores clips del vídeo | ⚪ Después |

**Render final** — la IA prepara el timeline; el export nativo del editor lo compone todo.

## Arquitectura

```
videoapp-v1.1/
├── index.html          # UI del editor (preview, transporte, timeline de 3 pistas)
├── css/editor.css
└── js/
    ├── main.js         # orquestación: reproductor con saltos de corte, paneles, atajos
    ├── state.js        # clips + subtítulos + deshacer/rehacer (fuente de verdad)
    ├── timeline.js     # render del timeline: regla, clips, subtítulos, playhead, zoom
    ├── audio.js        # decodificación, forma de onda, detección de silencios, WAV 16k
    ├── transcribe.js   # Whisper API, muletillas por timestamps de palabra, export SRT
    └── settings.js     # ajustes en localStorage (claves API, idioma, umbrales)
```

Decisiones clave:

- **Edición no destructiva**: el vídeo fuente nunca se toca; el timeline es una lista de
  rangos conservados `{start, end}` en tiempo fuente. Deshacer = restaurar snapshot.
- **Silencios en local**: RMS por ventanas de 20 ms sobre el audio decodificado
  (Web Audio API). No consume API ni sube nada.
- **Muletillas por IA**: usa los timestamps por palabra de la transcripción
  (`o sea`, `eh`, `vale`, `en plan`, …) y propone el corte exacto.
- **SRT consciente de cortes**: los tiempos exportados son de timeline (post-corte),
  listos para el vídeo final.
