import { describe, expect, it } from "vitest";
import { CARD_RATIO, cardFromTop, cutStrip, difference, findCard, flatten, rectToQuad, shrink, type GrayImage, type Quad } from "./cardGeometry";

/** Karte als helles Viereck mit dunklem Rand auf grauem Tisch. */
function table(quad: Quad, width = 220, height = 300): GrayImage {
  const data = new Uint8Array(width * height);
  const inside = (x: number, y: number) => quad.every((a, i) => {
    const b = quad[(i + 1) % 4];
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
  });
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data[y * width + x] = inside(x, y) ? 40 : 190;
  return { data, width, height };
}
const turned = (degrees: number, width = 150): Quad => {
  const angle = (degrees * Math.PI) / 180;
  const height = width / CARD_RATIO;
  return rectToQuad({ x: -width / 2, y: -height / 2, width, height }).map(({ x, y }) => ({
    x: 110 + x * Math.cos(angle) - y * Math.sin(angle),
    y: 150 + x * Math.sin(angle) + y * Math.cos(angle)
  })) as Quad;
};
const guide = { x: 32, y: 41, width: 156, height: 156 / CARD_RATIO };

describe("Kartensuche im Kamerabild", () => {
  it.each([0, 3, -4])("findet eine um %i° gedrehte Karte", degrees => {
    const quad = turned(degrees);
    const found = findCard(table(quad), guide);
    expect(found).not.toBeNull();
    found!.quad.forEach((point, i) => {
      expect(Math.hypot(point.x - quad[i].x, point.y - quad[i].y)).toBeLessThan(4);
    });
  });

  it("findet auf einer leeren Fläche nichts", () => {
    expect(findCard({ data: new Uint8Array(220 * 300).fill(120), width: 220, height: 300 }, guide)).toBeNull();
  });

  it("ergänzt die Karte aus ihrer Oberkante im richtigen Seitenverhältnis", () => {
    const quad = turned(5);
    cardFromTop(quad).forEach((point, i) => {
      expect(point.x).toBeCloseTo(quad[i].x, 3);
      expect(point.y).toBeCloseTo(quad[i].y, 3);
    });
  });
});

describe("Ausschnitte", () => {
  it("schneidet einen Streifen gerade aus und kehrt ihn auf Wunsch um", () => {
    // Der Streifen beginnt links neben der Karte (hell) und endet auf ihr (dunkel)
    const area = { x: -0.1, y: 0.4, width: 0.4, height: 0.1 };
    const strip = cutStrip(table(turned(4)), turned(4), area, 30, false);
    const inverted = cutStrip(table(turned(4)), turned(4), area, 30, true);
    expect(strip.height).toBe(30);
    expect(strip.data).toHaveLength(strip.width * strip.height);
    const middle = 15 * strip.width;
    expect(strip.data[middle + 2]).toBeGreaterThan(200);
    expect(strip.data[middle + strip.width - 3]).toBeLessThan(55);
    expect(inverted.data[middle + 2]).toBeLessThan(55);
    expect(inverted.data[middle + strip.width - 3]).toBeGreaterThan(200);
  });

  it("entfernt einen Helligkeitsverlauf, behält aber dunkle Schrift", () => {
    const width = 120;
    const height = 40;
    const data = new Uint8Array(width * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data[y * width + x] = 110 + x - (x >= 58 && x < 62 && y > 8 && y < 32 ? 70 : 0);
    const flat = flatten({ data, width, height });
    expect(flat.data[20 * width + 60]).toBeLessThan(80);
    expect(flat.data[20 * width + 20]).toBe(255);
    expect(flat.data[20 * width + 100]).toBe(255);
  });

  it("bemerkt einen Bildwechsel an der Verkleinerung", () => {
    const small = shrink(table(turned(0)), 28, 38);
    expect(small.data).toHaveLength(28 * 38);
    expect(difference(small, small)).toBe(0);
    const empty = shrink({ data: new Uint8Array(220 * 300).fill(190), width: 220, height: 300 }, 28, 38);
    expect(difference(small, empty)).toBeGreaterThan(13);
  });
});
