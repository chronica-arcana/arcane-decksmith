/* global console, process */
/**
 * Prüfstand für den Synergie-Score: vergleicht offizielle Commander-Precons mit Zufallsdecks
 * (gleicher Kommandant, gleiche Farben, gleiche Anzahl je Kartenart, zufällige Karten).
 *
 *   node tools/synergy-benchmark.mjs <AtomicCards.json> <Ordner mit entpackten AllDeckFiles>
 *
 * Daten: https://mtgjson.com/api/v5/AtomicCards.json.gz und …/AllDeckFiles.tar.gz (nicht im Repo).
 * Jedes zweite Precon dient zur Eichung, die übrigen nur zur Prüfung. Zielwert dort: Trennwert ≥ 0,80.
 */
import { close, load, loadDecks, quantile } from "./precons.mjs";

const { buildSynergyGraph } = await load("graph.ts");
const { deckPlan, deckThemes, scoreGraph } = await load("score.ts");
const { randomFrom } = await load("goldfish.ts");

const kind = card => (/Land/.test(card.typeLine) ? "land" : /Creature/.test(card.typeLine) ? "creature" : /Instant|Sorcery/.test(card.typeLine) ? "spell" : "permanent");

function shuffled(decks, pool, seed) {
  const next = randomFrom(seed);
  return decks.map(deck => {
    const colors = new Set(deck.cards.filter(card => card.isCommander).flatMap(card => card.colorIdentity));
    const legal = pool.filter(card => card.colorIdentity.every(color => colors.has(color)));
    const byKind = Object.groupBy(legal, kind);
    const used = new Set();
    return {
      name: deck.name,
      cards: deck.cards.map(card => {
        if (card.isCommander || card.isBasicLand) return card;
        const free = (byKind[kind(card)] ?? []).filter(item => !used.has(item.id));
        const pick = free[Math.floor(next() * free.length)] ?? card;
        used.add(pick.id);
        return { ...pick, count: card.count };
      })
    };
  });
}

const auc = (real, mixed) => real.flatMap(a => mixed.map(b => (a > b ? 1 : a === b ? 0.5 : 0))).reduce((sum, value) => sum + value, 0) / (real.length * mixed.length);

const decks = loadDecks();
const pool = [...new Map(decks.flatMap(deck => deck.cards).filter(card => !card.isCommander && !card.isBasicLand).map(card => [card.id, card])).values()];
const evaluate = deck => {
  const graph = buildSynergyGraph(deck.cards);
  return { name: deck.name, graph, ...scoreGraph(graph) };
};
const training = decks.filter((_, index) => index % 2 === 0);
const testing = decks.filter((_, index) => index % 2 === 1);

// Grundrauschen je Thema: nur aus Zufallsdecks der Eichhälfte
const noise = {};
const mixedTraining = shuffled(training, pool, 11).map(evaluate);
for (const { graph } of mixedTraining) {
  const themes = deckThemes(graph, deckPlan(graph).counted);
  for (const theme of themes.filter(item => !item.id.startsWith("tribe:"))) noise[theme.id] = (noise[theme.id] ?? 0) + theme.share / mixedTraining.length;
  noise.tribe = (noise.tribe ?? 0) + Math.max(0, ...themes.filter(item => item.id.startsWith("tribe:")).map(item => item.share)) / mixedTraining.length;
}
console.log("RANDOM_SHARE:", Object.entries(noise).map(([id, value]) => `${id}: ${value.toFixed(2)}`).join(", "));

for (const [label, group, seed] of [["Eichung", training, 23], ["Prüfung", testing, 99]]) {
  const real = group.map(evaluate);
  const mixed = shuffled(group, pool, seed).map(evaluate);
  console.log(`\n${label}: ${group.length} Precons`);
  for (const key of ["score", "strength", "embedded", "interplay", "conflictPenalty"]) {
    const show = list => [0.1, 0.5, 0.9].map(p => quantile(list.map(item => item[key]), p).toFixed(key === "score" ? 0 : 2)).join(" / ");
    console.log(`  ${key.padEnd(16)} Precons ${show(real).padEnd(20)} Zufall ${show(mixed).padEnd(20)} Trennwert ${auc(real.map(item => item[key]), mixed.map(item => item[key])).toFixed(2)}`);
  }
  if (process.argv.includes("--decks")) for (const item of real) console.log(`  ${String(item.score).padStart(3)} ${item.name}: ${item.plan.map(theme => `${theme.label} ${theme.cards.length} (b ${theme.balance.toFixed(2)})`).join(", ")}`);
}
await close();
