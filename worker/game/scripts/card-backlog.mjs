#!/usr/bin/env node
/**
 * Bestand aller englischen Karten: Welche kann das Onlinespiel schon, und in welchen Paketen folgt der Rest?
 *
 * Aufruf: node worker/game/scripts/card-backlog.mjs <AtomicCards.json> [--md KARTEN_PAKETE.md] [--json Pakete.json]
 * Quelle: https://mtgjson.com/api/v5/AtomicCards.json.gz (jede Karte einmal, englischer Regeltext).
 *
 * Gezählt werden Karten, die in Commander, Vintage oder Standard zugelassen sind (ohne Spaß-, Digital- und Ebenen-Karten).
 * „Fertig“ wie in measure-automation.mjs: kein Satz bleibt unverstanden. Mehrseitige Karten sind fertig, wenn alle Seiten
 * verstanden werden und die Engine die Seitenart spielt (Meld und umkehrbare Karten nicht).
 */
import fs from "node:fs";
import { gapsOf } from "../src/automationGaps.js";
import { gapsOfFaces } from "../src/faces.js";

const SINGLE_FACED = new Set(["normal", "saga", "class", "case", "leveler", "mutate", "prototype"]);
/** Seitenarten, die das Spiel beherrscht (siehe faces.js). */
const TWO_FACED = new Set(["transform", "flip", "modal_dfc", "adventure", "split", "aftermath", "prepare"]);
const CHUNK = 100;
const THEMES = [
  ["Mehrseitige Karten: Verwandlung (Transform, Tag/Nacht)", card => ["transform", "meld", "flip"].includes(card.layout)],
  ["Mehrseitige Karten: modale Doppelseiten", card => ["modal_dfc", "reversible_card"].includes(card.layout)],
  ["Mehrseitige Karten: Abenteuer, Split, Aftermath, Prepare", card => !SINGLE_FACED.has(card.layout)],
  ["Morph, Disguise, Manifest (verdeckte Karten)", /\b(morph|megamorph|disguise|manifest|cloak|face[- ]down|turned face up)\b/],
  ["Alternative Kosten: Suspend, Plot, Foretell, Madness, Miracle", /\b(suspend|plot|foretell|madness|miracle|time counter)\b/],
  ["Alternative Kosten: Evoke, Dash, Blitz, Ninjutsu, Bestow, Mutate", /\b(evoke|dash|blitz|(commander )?ninjutsu|bestow|mutate|sneak|emerge|spectacle|surge|prowl|warp|impending)\b/],
  ["Zusatzkosten: Buyback, Replicate, Bargain, Casualty, Kicker-Varianten", /\b(buyback|replicate|bargain|casualty|multikicker|kicker|entwine|escalate|strive|offspring|squad|splice|conspire|kicked)\b/],
  ["Kosten senken: Improvise, Undaunted, Affinity, Delve, Assist", /\b(improvise|undaunted|affinity|delve|assist|convoke)\b|costs? .* less/],
  ["Friedhofszauber: Unearth, Embalm, Eternalize, Encore, Escape, Jump-start", /\b(unearth|embalm|eternalize|encore|escape|escaped|jump-start|retrace|disturb|scavenge|dredge|flashback|harmonize|mayhem)\b/],
  ["Versorgung: Echo, Cumulative Upkeep, Fading, Vanishing", /\b(echo|cumulative upkeep|fading|vanishing|age counter)\b/],
  ["Kampf: Exalted, Bushido, Flanking, Shadow, Horsemanship, Banding", /\b(exalted|bushido|flanking|shadow|horsemanship|banding|rampage|battle cry|dethrone|myriad|mentor|training|provoke|annihilator|afflict|frenzy|enlist|decayed|mobilize)\b/],
  ["Marker: Modular, Soulshift, Backup, Level, Graft, Renown, Outlast", /\b(modular|soulshift|backup|level|graft|renown|outlast|adapt|monstrosity|reinforce|bloodthirst|devour|tribute|sunburst|riot|evolve|undying|persist|unleash|amplify|exploit)\b/],
  ["Besatzung und Bindung: Saddle, Soulbond, Reconfigure, Fortify, Station", /\b(saddle|saddled|soulbond|paired|reconfigure|fortify|station|crew|crews|totem armor|umbra armor|living weapon|job select)\b/],
  ["Spielerzustände: Ring, Dungeon, Initiative, Speed, Energie, Gift", /\b(ring tempts|ring-bearer|dungeon|initiative|start your engines|max speed|speed|\{e\}|energy|city's blessing|ascend|gift|poison|toxic)\b/],
  ["Würfel, Münzen, Abstimmungen, Clash", /\b(roll|flip a coin|coin|vote|votes|clash)\b/],
  ["Storm, Cascade, Discover, Entdecken im Wirken", /\b(storm|cascade|discover|gravestorm|ripple|rebound|cipher|demonstrate)\b/],
  ["Schadensverhütung und -umleitung", /\b(prevent|prevented|redirect|dealt to you instead|would deal damage)\b/],
  ["Kontrollwechsel", /\b(gain control|gains control|you control enchanted|exchange control)\b/],
  ["Kopien", /\b(copy|copies)\b/],
  ["Enttappen und Tappen", /\buntaps?\b/],
  ["Einschränkungen im Kampf (kann nicht blocken/angreifen)", /can't (be blocked|block|attack)|can block|attacks? .* if able|blocks? .* if able|must be blocked/],
  ["Einschränkungen beim Aktivieren und Wirken", /^activate only|any player may activate|can't (cast|activate|be cast)|^cast (this|~)/],
  ["Ersatzeffekte (would … instead)", /\bwould\b.*\binstead\b|\binstead\b/]
].map(([name, test]) => ({ name, test: typeof test === "function" ? test : (_, gap) => test.test(gap), byLayout: typeof test === "function" }));

const args = process.argv.slice(2);
const option = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
if (!args[0]) {
  console.error("Aufruf: node card-backlog.mjs <AtomicCards.json> [--md datei] [--json datei]");
  process.exit(1);
}

const playable = card => ["commander", "vintage", "standard"].some(format => card.legalities?.[format]);
const cards = [];
for (const [name, faces] of Object.entries(JSON.parse(fs.readFileSync(args[0], "utf8")).data)) {
  if (!playable(faces[0])) continue;
  if (faces[0].layout === "reversible_card" && new Set(name.split(" // ")).size === 1) continue; // Sonderdruck mit derselben Karte auf beiden Seiten
  const layout = faces[0].layout;
  const sides = faces.map(face => ({ name: face.faceName ?? face.name, type: face.type, text: face.text ?? "", manaCost: face.manaCost }));
  const gaps = TWO_FACED.has(layout) && sides.length === 2 ? gapsOfFaces(sides, layout) : sides.flatMap(gapsOf);
  cards.push({ name, layout, rank: faces[0].edhrecRank ?? Infinity, type: faces.map(face => face.type).join(" // "), text: faces.map(face => face.text ?? "").join("\n//\n"), gaps, done: gaps.length === 0 && (SINGLE_FACED.has(layout) || (TWO_FACED.has(layout) && sides.length === 2)) });
}
const open = cards.filter(card => !card.done).sort((a, b) => a.rank - b.rank);

const themed = new Map(THEMES.map(theme => [theme.name, []]));
const rest = [];
for (const card of open) {
  const theme = THEMES.find(entry => (entry.byLayout ? entry.test(card) : card.gaps.some(gap => entry.test(card, gap.toLowerCase()))));
  if (theme) themed.get(theme.name).push(card);
  else rest.push(card);
}
// Gewicht: häufig gespielte Karten zählen mehr als solche, die kaum jemand im Deck hat
const weight = list => list.reduce((sum, card) => sum + 1 / Math.sqrt(Math.min(card.rank, 40000)), 0);
const packs = [...themed]
  .flatMap(([name, list]) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => ({ name, part: i + 1, parts: Math.ceil(list.length / CHUNK), cards: list.slice(i * CHUNK, (i + 1) * CHUNK) })))
  .concat(Array.from({ length: Math.ceil(rest.length / CHUNK) }, (_, i) => ({ name: "Einzeltexte nach Beliebtheit", part: i + 1, parts: Math.ceil(rest.length / CHUNK), cards: rest.slice(i * CHUNK, (i + 1) * CHUNK) })))
  .sort((a, b) => weight(b.cards) - weight(a.cards));

const top = n => cards.filter(card => card.rank <= n);
const share = list => `${list.filter(card => card.done).length}/${list.length} (${Math.round((list.filter(card => card.done).length / list.length) * 1000) / 10} %)`;
const lines = [["Alle Karten", cards], ["1.000 meistgespielte", top(1000)], ["5.000 meistgespielte", top(5000)], ["10.000 meistgespielte", top(10000)]].map(([label, list]) => [label, share(list)]);
for (const [label, value] of lines) console.log(`${label}: ${value}`);
console.log(`Offen: ${open.length} Karten in ${packs.length} Paketen (${rest.length} ohne gemeinsames Thema)`);
for (const [name, list] of themed) console.log(`  ${String(list.length).padStart(5)}  ${name}`);

const md = option("--md");
if (md) {
  const row = (pack, i) => `| ${i + 1} | ${pack.name}${pack.parts > 1 ? ` (${pack.part}/${pack.parts})` : ""} | ${pack.cards.length} | ${pack.cards.slice(0, 4).map(card => card.name.replace(/\|/g, "/")).join(" · ")} |`;
  fs.writeFileSync(md, `# Kartenpakete für das Onlinespiel

Erzeugt mit \`node worker/game/scripts/card-backlog.mjs <AtomicCards.json> --md KARTEN_PAKETE.md\` – nicht von Hand ändern.
Quelle: MTGJSON \`AtomicCards\` (jede Karte einmal, englischer Text), nur Karten, die in Commander, Vintage oder Standard vorkommen.
„Fertig“ heißt: kein Satz des Kartentexts bleibt unverstanden. Mehrseitige Karten sind fertig, wenn alle Seiten verstanden werden und das Spiel die Seitenart beherrscht.

| Bereich | Fertig |
|---|---|
${lines.map(([label, value]) => `| ${label} | ${value} |`).join("\n")}

Offen: **${open.length} Karten in ${packs.length} Paketen** zu höchstens ${CHUNK} Karten, sortiert nach Beliebtheit (EDHREC-Rang).
Die Nummern verschieben sich, sobald Karten fertig werden.

| # | Paket | Karten | Bekannteste offene Karten |
|---|---|---|---|
${packs.map(row).join("\n")}
`);
}
const json = option("--json");
if (json) fs.writeFileSync(json, JSON.stringify(packs));
