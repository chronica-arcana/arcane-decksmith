import { cardFromFrame, cardFromTop, CARD_RATIO, cutStrip, findCard, findCollectorLines, flatten, rectToQuad, scaleQuad, SEARCH_MARGIN, shrink, type GrayImage, type Quad, type Rect } from "./cardGeometry";

/**
 * Wo der Text steht (Anteile der Kartenfläche). Zuerst die Aufteilung seit
 * 2014 (helle Sammelzeile auf schwarzem Rand), dann ältere Karten (dunkle
 * Nummer hinter „Wizards of the Coast“), jeweils mit etwas Spielraum.
 */
type Layout = { title: Rect; collector: Rect; invert: boolean; edges: "card" | "top" | "other" | "guide" };
const NEW_COLLECTOR: Rect = { x: 0.035, y: 0.927, width: 0.43, height: 0.058 };
const OLD_COLLECTOR: Rect = { x: 0.28, y: 0.938, width: 0.44, height: 0.028 };
const title = (y: number): Rect => ({ x: 0.055, y, width: 0.8, height: 0.066 });
const LAYOUTS: Layout[] = [
  { title: title(0.041), collector: NEW_COLLECTOR, invert: true, edges: "card" },
  { title: title(0.05), collector: OLD_COLLECTOR, invert: false, edges: "card" },
  { title: title(0.041), collector: NEW_COLLECTOR, invert: true, edges: "top" },
  { title: title(0.041), collector: NEW_COLLECTOR, invert: true, edges: "other" },
  { title: title(0.034), collector: { ...NEW_COLLECTOR, y: 0.918 }, invert: true, edges: "card" },
  { title: title(0.041), collector: NEW_COLLECTOR, invert: true, edges: "guide" },
  { title: title(0.05), collector: { ...NEW_COLLECTOR, y: 0.936 }, invert: true, edges: "card" }
];

const SEARCH_WIDTH = 220;

/** Kartenrahmen, der mit Rand für die Kantensuche in `width`×`height` passt. */
export function guideFor(width: number, height: number, reservedTop: number, reservedBottom: number): Rect {
  const free = Math.max(120, height - reservedTop - reservedBottom);
  const cardWidth = Math.min(width * 0.84, free * CARD_RATIO, 460);
  const cardHeight = cardWidth / CARD_RATIO;
  return { x: (width - cardWidth) / 2, y: reservedTop + (free - cardHeight) / 2, width: cardWidth, height: cardHeight };
}

/** Liest den Bereich um den Rahmen als Graustufen in voller Kameraauflösung. */
export class FrameGrabber {
  private readonly canvas = document.createElement("canvas");
  private readonly context = this.canvas.getContext("2d", { willReadFrequently: true });

  grab(video: HTMLVideoElement, guide: Rect): { image: GrayImage; guide: Rect } | null {
    const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
    if (!videoWidth || !videoHeight || !clientWidth || !clientHeight || !this.context) return null;
    // Das Video füllt die Fläche (object-fit: cover); der Rahmen ist in Bildschirmpunkten angegeben
    const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
    const offsetX = (videoWidth - clientWidth / scale) / 2;
    const offsetY = (videoHeight - clientHeight / scale) / 2;
    const margin = guide.width * (SEARCH_MARGIN + 0.02);
    const x = Math.max(0, offsetX + (guide.x - margin) / scale);
    const y = Math.max(0, offsetY + (guide.y - margin) / scale);
    const width = Math.min(videoWidth - x, (guide.width + 2 * margin) / scale);
    const height = Math.min(videoHeight - y, (guide.height + 2 * margin) / scale);
    // Mehr als 1100 Punkte Breite verbessert das Lesen nicht mehr
    const zoom = Math.min(1, 1100 / width);
    this.canvas.width = Math.round(width * zoom);
    this.canvas.height = Math.round(height * zoom);
    this.context.drawImage(video, x, y, width, height, 0, 0, this.canvas.width, this.canvas.height);
    const pixels = this.context.getImageData(0, 0, this.canvas.width, this.canvas.height).data;
    const data = new Uint8Array(this.canvas.width * this.canvas.height);
    for (let i = 0; i < data.length; i += 1) data[i] = (77 * pixels[4 * i] + 150 * pixels[4 * i + 1] + 29 * pixels[4 * i + 2]) >> 8;
    return {
      image: { data, width: this.canvas.width, height: this.canvas.height },
      guide: { x: (offsetX + guide.x / scale - x) * zoom, y: (offsetY + guide.y / scale - y) * zoom, width: (guide.width / scale) * zoom, height: (guide.height / scale) * zoom }
    };
  }
}

/** Findet die Karte und schneidet Titel und Sammelzeile aus; `attempt` wechselt die Aufteilung. */
export function stripsFor(image: GrayImage, guide: Rect, attempt: number): { title: GrayImage; collector: GrayImage; quad: Quad | null } {
  const layout = LAYOUTS[attempt % LAYOUTS.length];
  let quad: Quad | null = null;
  if (layout.edges !== "guide") {
    const factor = SEARCH_WIDTH / image.width;
    const small = shrink(image, SEARCH_WIDTH, Math.round(image.height * factor));
    const found = findCard(small, { x: guide.x * factor, y: guide.y * factor, width: guide.width * factor, height: guide.height * factor });
    if (found) {
      const edges = found.quad.map(point => ({ x: point.x / factor, y: point.y / factor })) as Quad;
      // Rahmen im dunklen Rand oder randlose Karte? Das zeigt erst der Text, deshalb wird beides versucht
      quad = found.framed === (layout.edges !== "other") ? cardFromFrame(edges) : edges;
      if (layout.edges === "top") quad = cardFromTop(quad);
    }
  }
  // Ohne sichere Kanten gilt der eingeblendete Rahmen, abwechselnd etwas kleiner
  const base = quad ?? scaleQuad(rectToQuad(guide), attempt % 2 === 0 ? 1 : 0.96);
  const lines = layout.invert ? findCollectorLines(image, base, { ...NEW_COLLECTOR, y: 0.89, height: 0.12 }) : null;
  const collector = cutStrip(image, base, lines ?? layout.collector, layout.invert ? 76 : 44, layout.invert);
  return { title: cutStrip(image, base, layout.title, 56, false), collector: layout.invert ? collector : flatten(collector), quad };
}
