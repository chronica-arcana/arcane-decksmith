/* global console, performance */
/**
 * Prüfstand für „Läuft rund“: Vergleichswerte der Precons (`PRECONS` in goldfishReport.ts) und
 * Gegenprobe, ob bekannte Änderungen am Deck in die erwartete Richtung wirken.
 *
 *   node tools/goldfish-benchmark.mjs <AtomicCards.json> <Ordner mit entpackten AllDeckFiles>
 */
import { close, load, loadDecks, quantile } from "./precons.mjs";

const { buildSynergyGraph } = await load("graph.ts");
const { scoreGraph } = await load("score.ts");
const { goldfish } = await load("goldfish.ts");

const METRICS = ["smooth", "keep", "lands", "commander", "colorTrouble", "flood", "plan", "mana"];
const decks = loadDecks().map(deck => ({ ...deck, plan: scoreGraph(buildSynergyGraph(deck.cards)).plan[0]?.cards ?? [] }));

const start = performance.now();
const results = decks.map(deck => goldfish({ cards: deck.cards, plan: deck.plan, games: 1000 }));
console.log(`${decks.length} Precons, ${Math.round((performance.now() - start) / decks.length)} ms je 1.000 Spiele\n`);
for (const id of METRICS) {
  const values = results.map(result => result[id]).filter(value => value !== null);
  console.log(`  ${id.padEnd(13)} ${[0.1, 0.5, 0.9].map(p => quantile(values, p).toFixed(id === "mana" ? 1 : 2)).join(" / ")}   kleinster ${Math.min(...values).toFixed(2)}, größter ${Math.max(...values).toFixed(2)}`);
}

const isLand = card => /Land/.test(card.typeLine);
const total = cards => cards.filter(card => card.count > 0);
/** Tauscht Länder gegen wirkungslose Karten für 3 Mana oder umgekehrt. */
function changeLands(cards, change) {
  const list = cards.map(card => ({ ...card }));
  const basic = list.find(card => card.isBasicLand) ?? list.find(isLand);
  const blank = { ...basic, id: "leer", name: "Leer", typeLine: "Sorcery", oracleText: "Destroy.", manaCost: "{3}", cmc: 3, isBasicLand: false, count: 0 };
  for (let left = Math.abs(change); left > 0; left -= 1) {
    if (change < 0) {
      list.filter(isLand).sort((a, b) => b.count - a.count)[0].count -= 1;
      blank.count += 1;
    } else {
      const spell = list.find(card => !isLand(card) && !card.isCommander && card.count > 0 && !/[Aa]dd |library for/.test(card.oracleText));
      if (!spell) break;
      spell.count -= 1;
      basic.count += 1;
    }
  }
  return total([...list, blank]);
}
const without = pattern => cards => cards.map(card => (isLand(card) || card.isCommander || !pattern.test(card.oracleText) ? card : { ...card, oracleText: "Destroy." }));
const CHANGES = {
  "6 Länder weniger": cards => changeLands(cards, -6),
  "3 Länder weniger": cards => changeLands(cards, -3),
  "3 Länder mehr": cards => changeLands(cards, 3),
  "6 Länder mehr": cards => changeLands(cards, 6),
  "Kein Ramp": without(/[Aa]dd (?:\{|one|two|three)|library for .*(?:land|Forest|Plains)/),
  "Kein Ziehen": without(/draws? (?:a|two|three|four|X|cards)/i),
  "Farblose Nichtstandardländer": cards => cards.map(card => (isLand(card) && !card.isBasicLand ? { ...card, typeLine: "Land", oracleText: "{T}: Add {C}." } : card))
};
console.log("\nÄnderung gegenüber dem Original (Mittel über jedes fünfte Precon, Prozentpunkte; Mana absolut)");
const sample = decks.filter((_, index) => index % 5 === 0);
const originals = sample.map(deck => goldfish({ cards: deck.cards, plan: deck.plan, games: 500 }));
for (const [label, change] of Object.entries(CHANGES)) {
  const changed = sample.map(deck => goldfish({ cards: change(deck.cards), reference: deck.cards, plan: deck.plan, games: 500 }));
  const show = METRICS.map(id => {
    const gaps = changed.flatMap((result, index) => (result[id] === null || originals[index][id] === null ? [] : [result[id] - originals[index][id]]));
    return `${id} ${((gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length) * (id === "mana" ? 1 : 100)).toFixed(1)}`;
  });
  console.log(`  ${label.padEnd(29)} ${show.join("  ")}`);
}
await close();
