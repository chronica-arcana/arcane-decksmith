/* global process */
/** Gemeinsames für die Prüfstände: Module laden, Kartendaten und offizielle Commander-Precons lesen. */
import fs from "node:fs";
import path from "node:path";
import { createServer } from "vite";

const [cardFile, deckDir] = process.argv.slice(2);
if (!cardFile || !deckDir) throw new Error("Aufruf: node tools/<prüfstand>.mjs <AtomicCards.json> <Deck-Ordner>");

const vite = await createServer({ root: path.resolve(import.meta.dirname, ".."), server: { middlewareMode: true, ws: false, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
export const load = file => vite.ssrLoadModule(`/src/synergy/${file}`);
export const close = () => vite.close();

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

export function loadDecks() {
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

export const quantile = (values, p) => [...values].sort((a, b) => a - b)[Math.floor(p * (values.length - 1))];
