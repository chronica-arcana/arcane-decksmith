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
import fs from "node:fs";
import path from "node:path";
import { createServer } from "vite";

const [cardFile, deckDir] = process.argv.slice(2);
if (!cardFile || !deckDir) throw new Error("Aufruf: node tools/synergy-benchmark.mjs <AtomicCards.json> <Deck-Ordner>");

const vite = await createServer({ root: path.resolve(import.meta.dirname, ".."), server: { middlewareMode: true }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
const { buildSynergyGraph } = await vite.ssrLoadModule("/src/synergy/graph.ts");
const { deckPlan, deckThemes, scoreGraph } = await vite.ssrLoadModule("/src/synergy/score.ts");

const atomic = JSON.parse(fs.readFileSync(cardFile, "utf8")).data;
const byFront = new Map(Object.keys(atomic).map(name => [name.split(" // ")[0], name]));
function toCard(name, extra = {}) {
  const faces = atomic[name] ?? atomic[byFront.get(name.split(" // ")[0])];
  if (!faces) return null;
  const [first] = faces;
  const power = Number.parseInt(first.power, 10);
  return {
    id: first.name.split(" // ")[0].toLowerCase(), name: first.name, count: 1, typeLine: faces.map(face => face.type).join(" // "),
    oracleText: faces.map(face => face.text ?? "").join("\n//\n"), manaCost: first.manaCost ?? "", cmc: first.manaValue, colorIdentity: first.colorIdentity,
    ...(Number.isNaN(power) ? {} : { power }), isCommander: false, isBasicLand: /^Basic/.test(first.type), isOwned: true, isSimulated: false, gameChanger: false, ...extra
  };
}

function loadDecks() {
  const files = fs.readdirSync(deckDir, { recursive: true }).filter(file => file.endsWith(".json")).sort();
  const decks = new Map();
  for (const file of files) {
    const { data } = JSON.parse(fs.readFileSync(path.join(deckDir, file), "utf8"));
    if (data?.type !== "Commander Deck" || decks.has(data.name)) continue;
    const cards = new Map();
    for (const [list, isCommander] of [[data.commander, true], [data.mainBoard, false]]) {
      for (const { name, count } of list ?? []) {
        const card = toCard(name, { isCommander });
        if (!card) continue;
        const known = cards.get(card.id);
        if (known) known.count += count;
        else cards.set(card.id, { ...card, count });
      }
    }
    const list = [...cards.values()];
    const size = list.reduce((sum, card) => sum + card.count, 0);
    if (size >= 98 && size <= 102 && list.some(card => card.isCommander)) decks.set(data.name, { name: data.name, cards: list });
  }
  return [...decks.values()];
}

/** Reproduzierbarer Zufall, damit zwei Läufe vergleichbar sind. */
function random(seed) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}
const kind = card => (/Land/.test(card.typeLine) ? "land" : /Creature/.test(card.typeLine) ? "creature" : /Instant|Sorcery/.test(card.typeLine) ? "spell" : "permanent");

function shuffled(decks, pool, seed) {
  const next = random(seed);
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

const quantile = (values, p) => [...values].sort((a, b) => a - b)[Math.floor(p * (values.length - 1))];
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
await vite.close();
