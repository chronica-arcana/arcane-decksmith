import type { GrayImage } from "./cardGeometry";

/** Zwei Texterkenner, damit Titel und Sammelzeile gleichzeitig gelesen werden. */
export type CardReader = { read: (title: GrayImage, collector: GrayImage) => Promise<{ title: string; collector: string }> };

type Recognizer = { recognize: (image: HTMLCanvasElement) => Promise<{ data: { text: string } }>; setParameters: (params: Record<string, string>) => Promise<unknown>; terminate: () => Promise<unknown> };

const KEEP_ALIVE_MS = 90_000;
let loading: Promise<{ reader: CardReader; stop: () => void }> | null = null;
let stopTimer: number | null = null;

function toCanvas({ data, width, height }: GrayImage): HTMLCanvasElement {
  // Weißer Rand: Die Texterkennung liest Zeichen direkt am Bildrand schlecht
  const pad = 10;
  const canvas = document.createElement("canvas");
  canvas.width = width + 2 * pad;
  canvas.height = height + 2 * pad;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const image = context.createImageData(width, height);
  for (let i = 0; i < data.length; i += 1) {
    image.data[4 * i] = image.data[4 * i + 1] = image.data[4 * i + 2] = data[i];
    image.data[4 * i + 3] = 255;
  }
  context.putImageData(image, pad, pad);
  return canvas;
}

/**
 * Lädt Tesseract erst beim Öffnen des Scanners. Das Worker-Script kommt vom
 * eigenen Origin; WASM-Kern und Sprachdaten lädt tesseract.js selbst und
 * behält die Sprachdaten im Browserspeicher.
 */
export function loadCardReader(): Promise<CardReader> {
  if (stopTimer !== null) window.clearTimeout(stopTimer);
  stopTimer = null;
  loading ??= (async () => {
    const [tesseract, workerUrl] = await Promise.all([import("tesseract.js"), import("tesseract.js/dist/worker.min.js?url")]);
    const create = async (languages: string[], parameters: Record<string, string>) => {
      const worker = (await tesseract.createWorker(languages, tesseract.OEM.LSTM_ONLY, { workerPath: workerUrl.default })) as unknown as Recognizer;
      await worker.setParameters(parameters);
      return worker;
    };
    // Nacheinander: Der zweite nutzt die schon gespeicherten Sprachdaten
    const titles = await create(["eng", "deu"], { tessedit_pageseg_mode: tesseract.PSM.SINGLE_LINE });
    const collectors = await create(["eng"], { tessedit_pageseg_mode: tesseract.PSM.SINGLE_BLOCK, tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/•- " });
    return {
      reader: {
        read: async (title: GrayImage, collector: GrayImage) => {
          const [a, b] = await Promise.all([titles.recognize(toCanvas(title)), collectors.recognize(toCanvas(collector))]);
          return { title: a.data.text, collector: b.data.text };
        }
      },
      stop: () => void Promise.allSettled([titles.terminate(), collectors.terminate()])
    };
  })().catch(error => {
    loading = null;
    throw error instanceof Error ? error : new Error("Texterkennung konnte nicht geladen werden.");
  });
  return loading.then(loaded => loaded.reader);
}

/** Gibt den Speicher etwas verzögert frei: Wer den Scanner gleich wieder öffnet, wartet nicht erneut. */
export function releaseCardReader(): void {
  if (stopTimer !== null) window.clearTimeout(stopTimer);
  stopTimer = window.setTimeout(() => {
    const pending = loading;
    loading = null;
    stopTimer = null;
    void pending?.then(loaded => loaded.stop()).catch(() => undefined);
  }, KEEP_ALIVE_MS);
}
