import type { GoldfishResult } from "./goldfish";

type Metric = "keep" | "lands" | "commander" | "colorTrouble" | "flood" | "plan" | "mana";

/** Untere 10 %, Mitte und obere 10 % von 199 offiziellen Commander-Precons, gemessen mit `tools/goldfish-benchmark.mjs`. */
export const PRECONS: Record<Metric | "smooth", [low: number, middle: number, high: number]> = {
  smooth: [0.41, 0.6, 0.78],
  keep: [0.71, 0.76, 0.8],
  lands: [0.8, 0.84, 0.9],
  commander: [0.49, 0.71, 0.83],
  colorTrouble: [0.1, 0.32, 0.53],
  flood: [0.04, 0.07, 0.1],
  plan: [0.07, 0.49, 0.81],
  mana: [22.4, 24.3, 26.3]
};

const percent = (value: number | null) => `${Math.round((value ?? 0) * 100)} %`;

const ROWS: Array<{ id: Metric; label: string; lowerIsBetter?: boolean; hint: (result: GoldfishResult) => string }> = [
  { id: "keep", label: "Starthand ohne Mulligan spielbar", hint: result => `${percent(1 - result.keep)} der Starthände sind nicht spielbar. Oft fehlen Länder oder günstige Karten.` },
  { id: "lands", label: "Mindestens 4 Länder in Zug 4", hint: result => `In ${percent(1 - result.lands)} der Spiele fehlt in Zug 4 das vierte Land.` },
  { id: "commander", label: "Kommandant pünktlich", hint: result => `Dein Kommandant kommt nur in ${percent(result.commander)} der Spiele so früh, wie sein Manabetrag erlaubt.` },
  { id: "colorTrouble", label: "Karte scheitert an der Farbe", lowerIsBetter: true, hint: result => `In ${percent(result.colorTrouble)} der Spiele fehlt dir eine Farbe${result.missingColor ? `, am häufigsten ${result.missingColor}` : ""}.` },
  { id: "flood", label: "Zu viele Länder auf der Hand", lowerIsBetter: true, hint: result => `In ${percent(result.flood)} der Spiele hast du nach Zug 7 fast nur noch Länder auf der Hand.` },
  { id: "plan", label: "Deckplan steht bis Zug 5", hint: result => `Dein Deckplan steht nur in ${percent(result.plan)} der Spiele bis Zug 5. Günstigere Karten des Plans kämen früher ins Spiel.` },
  { id: "mana", label: "Ausgegebenes Mana bis Zug 7", hint: () => "Du gibst wenig Mana aus. Oft ist nichts Passendes zum Ausspielen da." }
];

const NUMBER = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const show = (id: Metric, value: number) => (id === "mana" ? NUMBER.format(value) : percent(value));
const range = (id: Metric, [low, , high]: [number, number, number]) => (id === "mana" ? `${Math.round(low)}–${Math.round(high)}` : `${Math.round(low * 100)}–${Math.round(high * 100)} %`);

export interface ReportRow { id: Metric; label: string; value: string; precons: string }

export function reportRows(result: GoldfishResult): ReportRow[] {
  return ROWS.flatMap(({ id, label }) => {
    const value = result[id];
    return value === null ? [] : [{ id, label, value: show(id, value), precons: range(id, PRECONS[id]) }];
  });
}

/** 0 = Mitte der Precons, 1 = Grenze zu den schwächsten 10 %. Ab hier gilt ein Wert als Schwäche. */
const WEAK_FROM = 0.75;

/** Größte Schwäche im Vergleich mit Precons; leer, wenn nichts auffällt. */
export function weakestPoint(result: GoldfishResult): string {
  let worst = WEAK_FROM;
  let hint = "";
  for (const row of ROWS) {
    const value = result[row.id];
    if (value === null) continue;
    const [low, middle, high] = PRECONS[row.id];
    const gap = row.lowerIsBetter ? (value - middle) / (high - middle) : (middle - value) / (middle - low);
    if (gap > worst) [worst, hint] = [gap, row.hint(result)];
  }
  return hint;
}

/** Unterschied in Prozentpunkten; 0, wenn er innerhalb der Messungenauigkeit liegt. */
export function smoothChange(before: GoldfishResult | null, after: GoldfishResult | null): number {
  if (!before || !after) return 0;
  const change = (after.smooth - before.smooth) * 100;
  return Math.abs(change) < 1 ? 0 : Math.round(change);
}
