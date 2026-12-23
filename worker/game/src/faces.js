/**
 * Mehrseitige Karten. Jede Seite hat eine eigene Definition; `card.face` sagt, welche gilt:
 * fehlt = Vorderseite, "a" = linke Hälfte eines Split-Zaubers, "b" = Rück- bzw. rechte Seite, "ab" = Fuse (beide Hälften).
 * Räume merken sich im Spiel stattdessen ihre offenen Türen in `card.doors`.
 */
import { parseCardText } from "./cardText.js";
import { gapsOf } from "./automationGaps.js";

const has = (line, word) => new RegExp(`\\b${word}\\b`, "i").test(line ?? "");
const isSpell = line => has(line, "Instant") || has(line, "Sorcery");

/** Wie werden die beiden Seiten gespielt? Scryfalls `layout`, sonst aus Typzeilen und Text geschätzt. */
export function faceLayout(layout, [front, back]) {
  if (!back) return null;
  if (has(back.typeLine, "Room")) return "room";
  if (/^Aftermath\b/m.test(back.oracleText ?? "")) return "aftermath";
  if (has(back.typeLine, "Adventure") || has(back.typeLine, "Omen")) return "adventure";
  if (["transform", "modal_dfc", "flip", "prepare", "split"].includes(layout)) return layout;
  if (layout && layout !== "adventure") return null;
  if (/enters prepared|becomes prepared/i.test(front.oracleText ?? "")) return "prepare";
  if (has(back.typeLine, "Land") && !has(front.typeLine, "Land") && !/transform/i.test(front.oracleText ?? "")) return "modal_dfc";
  return isSpell(front.typeLine) && isSpell(back.typeLine) ? "split" : "transform";
}

/** Zeilen, die nur das Zusammenspiel der Seiten regeln, werden zu Angaben; der Rest ist gewöhnlicher Kartentext. */
export function faceText(oracleText) {
  const flags = {};
  const lines = String(oracleText ?? "").replace(/^(Aftermath)(?: \([^)]*\))?[ \n]+/i, "$1\n").split("\n").filter(line => {
    const text = line.replace(/ ?\([^()]*\)/g, "").trim();
    let m;
    if (/^(?:Fuse|Aftermath|Daybound|Nightbound|Living metal)$/i.test(text)) flags[text.toLowerCase().replace(" metal", "Metal")] = true;
    else if ((m = text.match(/^Disturb ((?:\{[^}]+\})+)$/i))) flags.disturb = m[1];
    else if ((m = text.match(/^More Than Meets the Eye ((?:\{[^}]+\})+)$/i))) flags.disguised = m[1];
    else return true;
    return false;
  });
  return { flags, text: lines.join("\n").replace(/\bthis (?:siege|room)\b/gi, "~").replace(/\bconvert (?=it\b|this\b|~)/gi, "transform ").replace(/\bConvert (?=it\b|this\b)/g, "Transform ") };
}

/** Manawert aus den Manakosten (X zählt 0, Hybrid mit Zahl die Zahl). */
const valueOf = cost => (String(cost ?? "").match(/\{[^}]+\}/g) ?? []).reduce((sum, symbol) => {
  const inner = symbol.slice(1, -1);
  return sum + (/^X$/i.test(inner) ? 0 : /^\d+/.test(inner) ? Number.parseInt(inner, 10) : 1);
}, 0);

function parseFace(def, flags) {
  const { oracleText, ...rest } = def;
  return { ...rest, identityText: `${def.manaCost} ${oracleText}`, rules: { ...parseCardText({ name: def.name, typeLine: def.typeLine, oracleText }), ...flags } };
}

/** Seiten aus dem Deck-Schnappschuss, wenn Scryfall nicht antwortet (dann ohne Stärke und Widerstandskraft der Rückseite). */
function splitRecord(card) {
  const cut = (value, sign) => String(value ?? "").split(sign).map(part => part.trim());
  const names = cut(card.name, " // ");
  const types = cut(card.typeLine, " // ");
  if (names.length !== 2 || types.length !== 2) return null;
  const texts = cut(card.oracleText, /\n?\/\/\n?/);
  const costs = cut(card.manaCost, " // ");
  return names.map((name, i) => ({ name, typeLine: types[i], oracleText: texts[i] ?? "", manaCost: costs[i] ?? "" }));
}

/** Definition einer mehrseitigen Karte (Vorderseite mit `back`, bei Split zusätzlich `half`) oder `null`, wenn es keine ist. */
export function buildFaces(card, facts, buildDef) {
  const faces = facts?.faces?.length >= 2 ? facts.faces.slice(0, 2) : splitRecord(card);
  const layout = faces && faceLayout(facts?.layout, faces);
  if (!layout) return null;
  const parts = faces.map((face, i) => {
    const { flags, text } = faceText(face.oracleText);
    const def = buildDef(
      { name: face.name, typeLine: face.typeLine, oracleText: text, manaCost: face.manaCost ?? "", manaValue: valueOf(face.manaCost), imageUri: face.imageUri ?? card.imageUri ?? null },
      { ...facts, manaCost: "", typeLine: "", oracleText: "", power: face.power ?? (i === 0 ? facts?.power : undefined), toughness: face.toughness ?? (i === 0 ? facts?.toughness : undefined), loyalty: face.loyalty ?? (i === 0 ? facts?.loyalty : undefined),
        keywords: (facts?.keywords ?? []).filter(word => new RegExp(`\\b${word}\\b`, "i").test(face.oracleText ?? "")), produced_mana: /\bLand\b/.test(face.typeLine) ? facts?.produced_mana : [] }
    );
    if (Number.isFinite(Number.parseInt(face.defense, 10))) def.defense = Number.parseInt(face.defense, 10);
    // Rückseiten ohne Manakosten haben ihre Farben als Farbindikator
    if (!face.manaCost && face.colors?.length > 0) def.paint = face.colors;
    return parseFace(def, flags);
  });
  const [front, back] = parts;
  if (i18nImage(card, faces)) front.imageUri = card.imageUri;
  if (layout === "transform" || layout === "flip") back.manaValue = front.manaValue;
  if (layout === "aftermath") back.rules.gyCast = { mana: back.manaCost, exileAfter: true };
  if (front.rules.disturb) back.rules.gyCast = { mana: front.rules.disturb };
  if (front.rules.disguised) back.facePrice = front.rules.disguised;
  if (layout === "split" || layout === "aftermath" || layout === "room") {
    const colors = [...new Set(`${front.manaCost}${back.manaCost}`.match(/[WUBRG]/g) ?? [])];
    return {
      ...front, name: `${front.name} // ${back.name}`, manaValue: front.manaValue + back.manaValue, paint: colors, layout, back, half: front,
      types: Object.fromEntries(Object.keys(front.types).map(type => [type, front.types[type] || back.types[type]]))
    };
  }
  return { ...front, layout, back };
}
/** Das Bild aus dem Deck (gewählte Ausgabe) zeigt die Vorderseite; nur ohne Seitenbilder gilt es für beide. */
const i18nImage = (card, faces) => Boolean(card.imageUri && faces[1].imageUri);

/** Alle Regeln aller Seiten einer Definition (für „kommt das in dieser Partie überhaupt vor?“). */
export const allRules = def => [def.rules ?? {}, ...(def.back ? [def.back.rules ?? {}] : [])];

const rooms = new WeakMap();
/** Raum im Spiel: Es gelten nur die Hälften mit offener Tür; geschlossene Türen lassen sich für ihre Manakosten öffnen. */
function roomDef(base, doors) {
  const key = `${doors.a ? "a" : ""}${doors.b ? "b" : ""}`;
  if (!rooms.has(base)) rooms.set(base, {});
  const known = rooms.get(base);
  if (known[key]) return known[key];
  const open = [doors.a && base.half, doors.b && base.back].filter(Boolean);
  const rules = {};
  for (const half of open) for (const [name, value] of Object.entries(half.rules)) rules[name] = Array.isArray(value) && Array.isArray(rules[name]) ? [...rules[name], ...value] : rules[name] || value;
  const activated = [...(rules.activated ?? [])];
  for (const [door, half] of [["a", base.half], ["b", base.back]]) {
    if (doors[door]) continue;
    activated.push({ text: `Tür öffnen: ${half.name}`, special: true, sorcery: true, specs: [], unparsed: [], cost: { mana: half.manaCost, tap: false, sacrifice: false }, effects: [{ type: "unlock", door }], summary: `Tür öffnen: ${half.name}` });
  }
  return (known[key] = {
    ...base, name: open.length === 1 ? open[0].name : base.name, manaValue: open.reduce((sum, half) => sum + half.manaValue, 0), manaCost: open.map(half => half.manaCost).join(""),
    keywords: open.flatMap(half => half.keywords ?? []), types: base.half.types,
    rules: { spell: null, triggers: [], notes: [], statics: [], ...rules, activated: activated.map((ability, index) => ({ ...ability, index })) }
  });
}
const fusions = new WeakMap();
function fusedDef(base, combineModes) {
  if (!fusions.has(base)) {
    const { half, back } = base;
    const extra = [...(half.rules.additionalCost ?? []), ...(back.rules.additionalCost ?? [])];
    fusions.set(base, { ...base, manaCost: `${half.manaCost}${back.manaCost}`, rules: { ...half.rules, ...(extra.length > 0 ? { additionalCost: extra } : {}), spell: { ...combineModes([half.rules.spell, back.rules.spell], [0, 1]), summary: `${half.rules.spell.summary} ${back.rules.spell.summary}` } } });
  }
  return fusions.get(base);
}
export const canFuse = base => Boolean(base?.half?.rules.fuse && base.back.rules.fuse && ![base.half, base.back].some(half => half.rules.spell?.modes || /\{X\}/.test(half.manaCost)));

/** Die gerade geltende Seite. */
export function faceDef(base, card, combineModes) {
  if (!base.back) return base;
  if (card.doors) return roomDef(base, card.doors);
  if (card.face === "ab" && canFuse(base)) return fusedDef(base, combineModes);
  return card.face === "b" ? base.back : card.face === "a" ? base.half ?? base : base;
}

/** Welche weiteren Seiten darf der Besitzer aus dieser Zone spielen? */
export function otherFaces(base, card, zone) {
  if (!base?.back || card.face || card.mask || zone === "battlefield" || zone === "library" && !card) return [];
  const siege = Boolean(card.freeCast?.back);
  if (siege) return zone === "exile" ? ["b"] : [];
  switch (base.layout) {
    case "modal_dfc": return ["b"];
    case "adventure": return card.onAdventure ? [] : ["b"];
    case "room": return ["b"];
    case "split": return ["b", ...(zone === "hand" && canFuse(base) ? ["ab"] : [])];
    case "aftermath": return zone === "graveyard" ? ["b"] : [];
    case "transform": return (base.rules.disturb && zone === "graveyard") || (base.rules.disguised && zone !== "graveyard" && zone !== "exile") ? ["b"] : [];
    default: return [];
  }
}

// ---------- Im Spiel ----------
const baseOf = (game, card) => game.xdefs[card.def] ?? game.defs[card.def];
const flips = base => Boolean(base?.back) && ["transform", "flip"].includes(base.layout) && !isSpell(base.back.typeLine);

/** Karte im Spiel umdrehen. Marker, Schaden und Anlegungen bleiben. */
export function transformCard(game, card, k) {
  const base = baseOf(game, card);
  if (!card || !k.onBattlefield(game, card.id) || !flips(base) || card.mask || (base.layout === "flip" && card.face === "b")) return false;
  const before = k.nameOf(game, card.id);
  if (card.face === "b") delete card.face;
  else card.face = "b";
  k.refreshShapes(game);
  k.addLog(game, `${before} verwandelt sich in ${k.nameOf(game, card.id)}.`);
  k.fireTriggers(game, card, "becameFace");
  k.emit(game, "w:transform", { card, player: card.owner });
  return true;
}

const bound = rules => Boolean(rules.daybound || rules.nightbound || rules.dayStart);
export function setDay(game, value, k) {
  if (game.dayNight === value) return;
  const before = game.dayNight;
  game.dayNight = value;
  k.addLog(game, value === "day" ? "Es wird Tag." : "Es wird Nacht.");
  if (before) k.emit(game, "w:dayNight", {});
}
/** Zustandsbasiert: Tag beginnt mit der ersten Karte, die ihn braucht; Daybound/Nightbound folgen der Tageszeit. */
export function syncDay(game, k) {
  for (const userId of game.seats) {
    for (const id of [...game.players[userId].battlefield]) {
      const card = game.cards[id];
      const rules = card && k.defOf(game, card).rules;
      if (!rules || !bound(rules)) continue;
      if (!game.dayNight) setDay(game, "day", k);
      if ((rules.daybound && game.dayNight === "night") || (rules.nightbound && game.dayNight === "day")) transformCard(game, card, k);
    }
  }
}
/** Enttappsegment: Ohne Zauber im letzten Zug wird es Nacht, nach zwei Zaubern des damals aktiven Spielers wieder Tag. */
export function turnDay(game, k) {
  const { by, casts } = game.lastTurn ?? {};
  if (!game.dayNight || !by) return;
  if (game.dayNight === "day" && (casts[by] ?? 0) === 0) setDay(game, "night", k);
  else if (game.dayNight === "night" && (casts[by] ?? 0) >= 2) setDay(game, "day", k);
}

/** Prepare: Solange die Kreatur vorbereitet ist, liegt eine wirkbare Kopie ihres Zaubers im Exil. */
export function prepareCard(game, card, k) {
  const base = baseOf(game, card);
  if (!card || card.prepared || !k.onBattlefield(game, card.id) || base?.layout !== "prepare" || card.mask) return;
  const id = k.newId(game);
  card.prepared = id;
  game.cards[id] = { id, owner: card.owner, def: card.def, tapped: false, faceDown: false, counters: {}, revealed: false, token: true, damage: 0, deathtouched: false, sinceSeq: 0, tp: 0, tt: 0, origOwner: card.owner, face: "b", preparedBy: card.id };
  game.players[card.owner].exile.push(id);
  k.addLog(game, `${k.nameOf(game, card.id)} ist vorbereitet: ${base.back.name} kann gewirkt werden.`);
  k.emit(game, "w:prepared", { card, player: card.owner });
}
export function unprepare(game, card) {
  const copy = card?.prepared;
  if (!copy) return;
  delete card.prepared;
  const zone = game.cards[copy] && game.players[game.cards[copy].owner].exile;
  if (!zone?.includes(copy)) return; // wird gerade gewirkt
  zone.splice(zone.indexOf(copy), 1);
  delete game.cards[copy];
}

/** Betritt das Schlachtfeld: Räume öffnen die gewirkte Tür, Daybound-Karten kommen nachts mit der Rückseite, Sieges bekommen einen Beschützer. */
export function enterFace(game, card, k) {
  const base = baseOf(game, card);
  if (!base?.back || card.mask) return;
  if (base.layout === "room") {
    card.doors = card.face ? { [card.face]: true } : {};
    delete card.face;
  } else if (base.rules.daybound && game.dayNight === "night") card.face = "b";
  if (card.face === "a" || (card.face === "b" && isSpell(base.back.typeLine))) delete card.face;
}
export function enteredFace(game, card, k) {
  const base = baseOf(game, card);
  const def = k.defOf(game, card);
  if (card.doors) for (const door of Object.keys(card.doors)) fireDoor(game, card, base, door);
  if (def.types.battle) {
    if (def.defense) card.counters.defense = def.defense;
    const foes = k.opponents(game, card.owner);
    card.protector = foes[0];
    if (foes.length > 1) game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: def.name, trigger: { event: "etb", text: "Beschützer", specs: [], unparsed: [], effects: [{ type: "protector" }], summary: "Wähle den Gegner, der diese Schlacht beschützt." } });
  }
  if (def.rules?.entersPrepared) prepareCard(game, card, k);
}
function fireDoor(game, card, base, door) {
  const half = door === "a" ? base.half : base.back;
  for (const trigger of half.rules.triggers ?? []) if (trigger.event === "unlocked") game.triggerQueue.push({ controller: card.owner, source: card.id, sourceName: half.name, trigger });
}

/** Aufräumen nach jeder Aktion: Außerhalb von Spiel und Stapel gilt wieder die Vorderseite; Prepare-Kopien und besiegte Sieges. */
export function sweepFaces(game, k) {
  for (const card of Object.values(game.cards)) {
    if (card.preparedBy) {
      const host = game.cards[card.preparedBy];
      if (host?.prepared === card.id && k.onBattlefield(game, host.id) && host.owner === card.owner) continue;
      const { owner } = card;
      if (!game.players[owner].exile.includes(card.id)) continue;
      game.players[owner].exile.splice(game.players[owner].exile.indexOf(card.id), 1);
      delete game.cards[card.id];
      if (host?.prepared === card.id) {
        delete host.prepared;
        prepareCard(game, host, k); // neuer Kontrolleur
      }
      continue;
    }
    if (!card.face && !card.doors && !card.onAdventure && !card.freeCast?.back) continue;
    if (k.onBattlefield(game, card.id) || game.stack.some(item => item.cardId === card.id) || (game.players[card.owner].phased ?? []).includes(card.id)) continue;
    const home = game.players[card.owner];
    if (card.face === "b" && home.graveyard.includes(card.id) && baseOf(game, card)?.back?.rules.exileInstead) {
      home.graveyard.splice(home.graveyard.indexOf(card.id), 1);
      home.exile.push(card.id);
    }
    delete card.face;
    delete card.doors;
    if (!game.players[card.owner].exile.includes(card.id)) delete card.onAdventure;
  }
  for (const userId of game.seats) {
    for (const id of [...game.players[userId].battlefield]) {
      const card = game.cards[id];
      for (const cond of card ? k.defOf(game, card).rules?.turnsWhen ?? [] : []) {
        if (!k.holds(game, { controller: userId, source: id, targets: [] }, cond)) continue;
        transformCard(game, card, k);
        break;
      }
      if (card?.protector && game.players[card.protector].eliminated) card.protector = k.opponents(game, userId)[0];
      if (!card || !k.defOf(game, card).types.battle || (card.counters.defense ?? 0) > 0 || card.fallen) continue;
      card.fallen = true;
      game.triggerQueue.push({ controller: userId, source: id, sourceName: k.nameOf(game, id), trigger: { event: "defeated", text: "Besiegt", specs: [], unparsed: [], effects: [{ type: "defeated" }], summary: "Die Schlacht ist besiegt: ins Exil, dann die Rückseite kostenlos wirken." } });
    }
  }
}

/** Wirkungen; `undefined`, wenn nicht zuständig (Aufruf aus mechanics.js). */
export function runFace(game, effect, ctx, rest, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const card = effect.t !== undefined && effect.type !== "returnTransformed" ? game.cards[ctx.targets?.[effect.t]] : effect.it ? game.cards[ctx.subjectCard] ?? source : source;
  switch (effect.type) {
    case "transform":
      ctx.didMay = transformCard(game, card, k) || ctx.didMay;
      return false;
    case "prepare":
      prepareCard(game, card, k);
      return false;
    case "unprepare":
      unprepare(game, card);
      return false;
    case "prepareEach":
      for (const id of [...game.players[ctx.controller].battlefield]) prepareCard(game, game.cards[id], k);
      return false;
    case "dayNight":
      setDay(game, effect.to, k);
      return false;
    case "unlock": {
      const base = source && baseOf(game, source);
      if (!source?.doors || source.doors[effect.door]) return false;
      source.doors = { ...source.doors, [effect.door]: true };
      k.refreshShapes(game);
      k.addLog(game, `Tür geöffnet: ${(effect.door === "a" ? base.half : base.back).name}.`);
      fireDoor(game, source, base, effect.door);
      if (source.doors.a && source.doors.b) k.emit(game, "w:roomDone", { card: source, player: source.owner });
      return false;
    }
    case "returnTransformed": {
      if (!source || source.token) return false;
      const base = baseOf(game, source);
      if (effect.exile) {
        if (!k.onBattlefield(game, source.id)) return false;
        k.leaveTo(game, source, "exile");
      }
      const home = game.players[source.owner];
      const zone = ["exile", "graveyard"].find(key => home[key].includes(source.id));
      if (!zone || !flips(base)) return false;
      const host = effect.t === undefined ? null : ctx.targets?.[effect.t];
      if (effect.t !== undefined && !host) return false;
      home[zone].splice(home[zone].indexOf(source.id), 1);
      if (effect.front) delete source.face;
      else source.face = "b";
      if (effect.tapped) source.tapped = true;
      if (host) source.attachedTo = host;
      k.enterFor(game, source, effect.owner ? source.owner : ctx.controller);
      if (host) source.attachedTo = host;
      if (effect.counter) k.putCounters(game, source, effect.counter.kind, effect.counter.n);
      k.addLog(game, `${base.name} kommt zurück: ${k.nameOf(game, source.id)}.`);
      return false;
    }
    case "protector": {
      const foes = k.opponents(game, ctx.controller);
      if (!source || foes.length < 2) return false;
      return k.openChoice(game, { userId: ctx.controller, kind: "yesno", prompt: `Wer beschützt ${ctx.sourceName}?`, options: foes, labels: Object.fromEntries(foes.map(id => [id, game.players[id].name])), min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "protector" } });
    }
    case "defeated": {
      if (!source || !k.onBattlefield(game, source.id)) return false;
      const { owner, token } = source;
      const base = baseOf(game, source);
      k.leaveTo(game, source, "exile");
      if (token || !base.back) return false;
      source.freeCast = { by: ctx.controller, turn: game.turn.number, group: k.newId(game, "f"), back: true };
      k.addLog(game, `${base.name} ist besiegt: ${game.players[owner].name} darf ${base.back.name} in diesem Zug kostenlos wirken (aus dem Exil).`);
      return false;
    }
    default: return undefined;
  }
}

/** Bedingungen; `undefined`, wenn nicht zuständig. */
export function faceHolds(game, ctx, cond) {
  const casts = Object.values(game.lastTurn?.casts ?? {});
  switch (cond.kind) {
    case "dayNight": return cond.is === null ? !game.dayNight : game.dayNight === cond.is;
    case "quietTurn": return casts.every(n => n === 0);
    case "busyTurn": return casts.some(n => n >= 2);
    case "prepared": return Boolean(game.cards[ctx.source]?.prepared);
    default: return undefined;
  }
}

/** Offene Sätze einer mehrseitigen Karte über alle Seiten (leer = vollständig automatisiert). */
export function gapsOfFaces(faces, layout) {
  const parts = faces.slice(0, 2).map(face => ({ ...face, typeLine: face.type, oracleText: face.text ?? "" }));
  const kind = faceLayout(layout, parts);
  if (!kind) return ["Mehrseitige Karte"];
  const read = parts.map(part => ({ part, ...faceText(part.oracleText) }));
  const gaps = read.flatMap(({ part, text }) => gapsOf({ name: part.name, type: part.type, text, manaCost: part.manaCost }));
  if (read[0].flags.fuse && read.some(({ part, text }) => parseCardText({ name: part.name, typeLine: part.type, oracleText: text }).spell?.modes || /\{X\}/.test(part.manaCost ?? ""))) gaps.push("Fuse");
  if (isSpell(parts[1].typeLine) && kind === "transform" && !has(parts[0].typeLine, "Battle")) gaps.push("Rückseite ist ein Zauber");
  return gaps;
}
