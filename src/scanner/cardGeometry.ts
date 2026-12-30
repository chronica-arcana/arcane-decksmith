/** Karte im Kamerabild finden und schmale Textstreifen perspektivisch entzerrt ausschneiden. */

export type Point = { x: number; y: number };
export type Rect = { x: number; y: number; width: number; height: number };
/** Ecken im Uhrzeigersinn: oben links, oben rechts, unten rechts, unten links. */
export type Quad = [Point, Point, Point, Point];
export type GrayImage = { data: Uint8Array | Uint8ClampedArray; width: number; height: number };

export const CARD_RATIO = 63 / 88;
/** So weit darf der Kartenrand vom eingeblendeten Rahmen abweichen (Anteil der Kartenbreite). */
export const SEARCH_MARGIN = 0.14;

export function rectToQuad(rect: Rect): Quad {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  return [{ x: rect.x, y: rect.y }, { x: right, y: rect.y }, { x: right, y: bottom }, { x: rect.x, y: bottom }];
}

/** Vergrößert ein Viereck um seinen Mittelpunkt. */
export function scaleQuad(quad: Quad, factorX: number, factorY = factorX): Quad {
  const cx = quad.reduce((sum, point) => sum + point.x, 0) / 4;
  const cy = quad.reduce((sum, point) => sum + point.y, 0) / 4;
  return quad.map(point => ({ x: cx + (point.x - cx) * factorX, y: cy + (point.y - cy) * factorY })) as Quad;
}

/** Eine fast senkrechte (x = at + slope·(y − mid)) oder fast waagrechte Kante (sinngemäß vertauscht). */
type Line = { at: number; slope: number; score: number };

const MAX_SLOPE = 0.1;
const SLOPE_STEP = 0.01;
const LINES_PER_SIDE = 6;

function strongestLines(image: GrayImage, vertical: boolean, at: number, from: number, to: number, margin: number): Line[] {
  const along = vertical ? image.height : image.width;
  const across = vertical ? image.width : image.height;
  const step = Math.max(1, Math.floor((to - from) / 70));
  const mid = (from + to) / 2;
  const low = Math.max(2, Math.floor(at - margin));
  const high = Math.min(across - 3, Math.ceil(at + margin));
  if (high <= low) return [];
  const offset = vertical ? 1 : image.width;
  const index = (a: number, c: number) => (vertical ? a * image.width + c : c * image.width + a);

  const lines: Line[] = [];
  for (let slope = -MAX_SLOPE; slope <= MAX_SLOPE + 1e-9; slope += SLOPE_STEP) {
    for (let position = low; position <= high; position += 1) {
      let sum = 0;
      let count = 0;
      for (let a = Math.max(0, Math.floor(from)); a < Math.min(along, to); a += step) {
        const c = Math.round(position + slope * (a - mid));
        if (c < 2 || c > across - 3) continue;
        const i = index(a, c);
        // Gedeckelt: eine durchgehende Kante zählt mehr als einzelne sehr helle Stellen
        sum += Math.min(48, Math.abs(image.data[i + offset] - image.data[i - offset]));
        count += 1;
      }
      if (count > 10) lines.push({ at: position, slope, score: sum / count });
    }
  }
  lines.sort((a, b) => b.score - a.score);
  const best: Line[] = [];
  for (const line of lines) {
    if (best.length >= LINES_PER_SIDE) break;
    if (best.every(other => Math.abs(other.at - line.at) > 2)) best.push(line);
  }
  return best;
}

/** `framed`: Innen heller als außen, das Viereck kann also nur der farbige Rahmen innerhalb eines dunklen Rands sein. */
export type FoundCard = { quad: Quad; framed: boolean };

/**
 * Sucht die vier Kartenkanten in der Nähe des Rahmens. Liefert `null`, wenn
 * keine Kombination deutlich genug ist und zum Seitenverhältnis einer Karte passt.
 */
export function findCard(image: GrayImage, guide: Rect): FoundCard | null {
  const margin = guide.width * SEARCH_MARGIN;
  const { x, y, width, height } = guide;
  const inset = 0.12;
  const rows: [number, number] = [y + height * inset, y + height * (1 - inset)];
  const columns: [number, number] = [x + width * inset, x + width * (1 - inset)];
  const midY = (rows[0] + rows[1]) / 2;
  const midX = (columns[0] + columns[1]) / 2;
  const left = strongestLines(image, true, x, ...rows, margin);
  const right = strongestLines(image, true, x + width, ...rows, margin);
  const top = strongestLines(image, false, y, ...columns, margin);
  const bottom = strongestLines(image, false, y + height, ...columns, margin);

  let best: { score: number; sides: [Line, Line, Line, Line] } | null = null;
  for (const l of left) for (const r of right) {
    if (Math.abs(l.slope - r.slope) > 0.05) continue;
    for (const t of top) for (const b of bottom) {
      if (Math.abs(t.slope - b.slope) > 0.05) continue;
      // Gedrehte Karte: senkrechte und waagrechte Kanten kippen gegenläufig
      const skew = Math.abs((l.slope + r.slope) / 2 + (t.slope + b.slope) / 2);
      if (skew > 0.06) continue;
      const ratio = (r.at - l.at) / (b.at - t.at);
      const off = Math.abs(ratio / CARD_RATIO - 1);
      if (off > 0.06) continue;
      // Größere Vierecke bevorzugen: Der innere Rahmen einer Karte ist oft ebenso deutlich wie ihr Rand
      const size = (r.at - l.at) / width;
      const score = Math.min(l.score, r.score, t.score, b.score) + (l.score + r.score + t.score + b.score) / 4 - off * 160 - skew * 80 + size * 30;
      if (!best || score > best.score) best = { score, sides: [l, r, t, b] };
    }
  }
  if (!best) return null;
  const [l, r, t, b] = best.sides;
  if (Math.min(l.score, r.score, t.score, b.score) < 7) return null;
  const cross = (v: Line, h: Line): Point => {
    // x = v.at + v.slope·(y − midY), y = h.at + h.slope·(x − midX)
    const cx = (v.at + v.slope * (h.at - h.slope * midX - midY)) / (1 - v.slope * h.slope);
    return { x: cx, y: h.at + h.slope * (cx - midX) };
  };
  const quad: Quad = [cross(l, t), cross(r, t), cross(r, b), cross(l, b)];
  return { quad, framed: insideMinusOutside(image, quad) > 12 };
}

/** Helligkeit knapp innerhalb minus knapp außerhalb der linken, rechten und oberen Kante. */
function insideMinusOutside(image: GrayImage, quad: Quad): number {
  const map = cardToImage(quad);
  const at = (u: number, v: number) => {
    const point = map(u, v);
    return bilinear(image, point.x, point.y);
  };
  let sum = 0;
  let count = 0;
  for (let step = 0.15; step <= 0.85; step += 0.05) {
    sum += at(0.025, step) - at(-0.025, step) + at(0.975, step) - at(1.025, step) + at(step, 0.018) - at(step, -0.018);
    count += 3;
  }
  return sum / count;
}

/**
 * Auf dunklem Untergrund ist der schwarze Kartenrand unsichtbar, gefunden wird
 * der farbige Rahmen darin. Rechnet ihn auf die ganze Karte hoch; seit 2014
 * endet er unten früher (Platz für die Sammelzeile), das zeigt sein Seitenverhältnis.
 */
export function cardFromFrame(quad: Quad): Quad {
  const [p0, p1, p2, p3] = quad;
  const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const ratio = (length(p0, p1) + length(p3, p2)) / (length(p0, p3) + length(p1, p2));
  const left = 0.045;
  const top = 0.033;
  const bottom = ratio > 0.711 ? 0.926 : 0.966;
  const map = cardToImage(quad);
  const at = (x: number, y: number) => map((x - left) / (1 - 2 * left), (y - top) / (bottom - top));
  return [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
}

/** Abbildung von Kartenkoordinaten (0…1) auf Bildpunkte. */
export function cardToImage(quad: Quad): (u: number, v: number) => Point {
  const [p0, p1, p2, p3] = quad;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const dy3 = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = det === 0 ? 0 : (dx3 * dy2 - dx2 * dy3) / det;
  const h = det === 0 ? 0 : (dx1 * dy3 - dx3 * dy1) / det;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
  };
}

/**
 * Schneidet einen Bereich der Karte entzerrt aus, spreizt den Kontrast und
 * dreht helle Schrift auf dunklem Grund um (`invert`).
 */
export function cutStrip(image: GrayImage, quad: Quad, area: Rect, outHeight: number, invert: boolean): GrayImage {
  const map = cardToImage(quad);
  const height = Math.max(8, Math.round(outHeight));
  const width = Math.max(8, Math.round((height * area.width * CARD_RATIO) / area.height));
  const data = new Uint8ClampedArray(width * height);
  const histogram = new Uint32Array(256);
  for (let row = 0; row < height; row += 1) {
    const v = area.y + (area.height * (row + 0.5)) / height;
    for (let column = 0; column < width; column += 1) {
      const point = map(area.x + (area.width * (column + 0.5)) / width, v);
      const value = bilinear(image, point.x - 0.5, point.y - 0.5);
      data[row * width + column] = value;
      histogram[data[row * width + column]] += 1;
    }
  }
  const cut = width * height * 0.01;
  let low = 0;
  let high = 255;
  for (let sum = histogram[0]; sum < cut && low < 254; sum += histogram[low]) low += 1;
  for (let sum = histogram[255]; sum < cut && high > low + 1; sum += histogram[high]) high -= 1;
  const gain = 255 / Math.max(24, high - low);
  for (let i = 0; i < data.length; i += 1) {
    const value = (data[i] - low) * gain;
    data[i] = invert ? 255 - Math.min(255, Math.max(0, value)) : value;
  }
  return { data, width, height };
}

/** Rechnet die Karte allein aus ihrer Oberkante hoch, falls unten eine falsche Kante gefunden wurde. */
export function cardFromTop([p0, p1]: Quad): Quad {
  const down = { x: -(p1.y - p0.y) / CARD_RATIO, y: (p1.x - p0.x) / CARD_RATIO };
  return [p0, p1, { x: p1.x + down.x, y: p1.y + down.y }, { x: p0.x + down.x, y: p0.y + down.y }];
}

/**
 * Findet die zwei Zeilen der Sammelzeile (helle Schrift auf schwarzem Rand) und
 * liefert ihren senkrechten Bereich. Damit schadet es nicht, wenn die untere
 * Kartenkante etwas falsch sitzt. `null`, wenn keine zwei passenden Zeilen da sind.
 */
export function findCollectorLines(image: GrayImage, quad: Quad, area: Rect): Rect | null {
  const map = cardToImage(quad);
  const rows = 90;
  const columns = 150;
  const ink = new Float32Array(rows);
  const values = new Uint8Array(columns);
  for (let row = 0; row < rows; row += 1) {
    const v = area.y + (area.height * (row + 0.5)) / rows;
    for (let column = 0; column < columns; column += 1) {
      const point = map(area.x + (area.width * (column + 0.5)) / columns, v);
      values[column] = bilinear(image, point.x - 0.5, point.y - 0.5);
    }
    // Nur Zeilen mit dunklem Grund kommen infrage; darin zählen die deutlich helleren Punkte
    const sorted = Uint8Array.from(values).sort();
    const ground = sorted[Math.floor(columns * 0.4)];
    const limit = ground + 38;
    ink[row] = ground > 120 ? 1 : values.reduce((count, value) => count + (value > limit ? 1 : 0), 0) / columns;
  }
  const bands: { from: number; to: number }[] = [];
  let from = -1;
  for (let row = 0; row <= rows; row += 1) {
    const text = row < rows && ink[row] > 0.025 && ink[row] < 0.62;
    if (text && from < 0) from = row;
    if (!text && from >= 0) {
      bands.push({ from, to: row });
      from = -1;
    }
  }
  const unit = area.height / rows;
  const fits = (band: { from: number; to: number }) => (band.to - band.from) * unit > 0.007 && (band.to - band.from) * unit < 0.02;
  for (let i = bands.length - 1; i > 0; i -= 1) {
    const [upper, lower] = [bands[i - 1], bands[i]];
    const distance = ((lower.from + lower.to - upper.from - upper.to) / 2) * unit;
    if (fits(upper) && fits(lower) && distance > 0.012 && distance < 0.026) {
      return { ...area, y: area.y + (upper.from * unit) - 0.007, height: (lower.to - upper.from) * unit + 0.014 };
    }
  }
  return null;
}

function bilinear(image: GrayImage, x: number, y: number): number {
  const cx = Math.min(image.width - 1.001, Math.max(0, x));
  const cy = Math.min(image.height - 1.001, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const i = y0 * image.width + x0;
  const { data, width } = image;
  return (data[i] * (1 - fx) + data[i + 1] * fx) * (1 - fy) + (data[i + width] * (1 - fx) + data[i + width + 1] * fx) * fy;
}

/** Nimmt gemusterten oder verlaufenden Untergrund weg: Nur was deutlich dunkler als seine Umgebung ist, bleibt stehen. */
export function flatten({ data, width, height }: GrayImage): GrayImage {
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += data[y * width + x];
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1] + row;
    }
  }
  const mean = (x: number, y: number, radius: number) => {
    const x0 = Math.max(0, x - radius);
    const x1 = Math.min(width, x + radius + 1);
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    return (sums[y1 * (width + 1) + x1] - sums[y0 * (width + 1) + x1] - sums[y1 * (width + 1) + x0] + sums[y0 * (width + 1) + x0]) / ((x1 - x0) * (y1 - y0));
  };
  const out = new Uint8ClampedArray(data.length);
  const around = Math.round(height * 0.32);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) out[y * width + x] = 255 + (mean(x, y, 1) - mean(x, y, around) + 14) * 4.5;
  }
  return { data: out, width, height };
}

/** Verkleinert durch Mittelung (für Kantensuche und Bewegungserkennung). */
export function shrink(image: GrayImage, width: number, height: number): GrayImage {
  const data = new Uint8Array(width * height);
  for (let row = 0; row < height; row += 1) {
    const y0 = Math.floor((row * image.height) / height);
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * image.height) / height));
    for (let column = 0; column < width; column += 1) {
      const x0 = Math.floor((column * image.width) / width);
      const x1 = Math.max(x0 + 1, Math.floor(((column + 1) * image.width) / width));
      let sum = 0;
      for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) sum += image.data[y * image.width + x];
      data[row * width + column] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return { data, width, height };
}

/** Mittlerer Helligkeitsunterschied zweier gleich großer Bilder (0…255). */
export function difference(a: GrayImage, b: GrayImage): number {
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < a.data.length; i += 1) {
    meanA += a.data[i];
    meanB += b.data[i];
  }
  // Belichtungsautomatik der Kamera herausrechnen
  const shift = (meanA - meanB) / a.data.length;
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 1) sum += Math.abs(a.data[i] - b.data[i] - shift);
  return sum / a.data.length;
}
