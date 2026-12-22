/**
 * Weitere Mengenangaben („for each Aura attached to it“, „2 plus the number of …“) neben den Grundformen in quantity.js.
 * `broadQuantity` übersetzt den Satzteil, `evalAmount` rechnet ihn aus; Unbekanntes ergibt `null`.
 */
const COUNT = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : COUNT[word] ?? null);
const amount = (name, extra = {}) => ({ kind: "amount", amount: name, ...extra });
const GEAR = { aura: "aura", auras: "aura", equipment: "equipment" };
const SPELL_TYPES = ["instant", "sorcery", "creature", "noncreature", "artifact", "enchantment"];

/** Kartenfilter für Friedhof und Exil: Typen und Untertypen, mit „and/or“ verbunden. */
function cardWords(text) {
  const words = text.replace(/ and\/or | and | or /g, "|").split("|").map(word => word.trim().replace(/s$/, ""));
  return words.every(word => /^[a-z-]+$/.test(word) && !["other", "nonland", "different", "face-down", "exiled", "historic", "colorle", "multicolored", "white", "blue", "black", "red", "green"].includes(word)) ? words : null;
}

export function broadQuantity(text, { parseQuantity, parseSpec, singular }) {
  const t = text.trim().toLowerCase();
  let m;
  // Summen: „2 plus X“, „the number of A plus the number of B“, „X and each Y“
  if ((m = t.match(/^(\w+) plus (.+)$/)) && numberOf(m[1])) {
    const q = parseQuantity(m[2], parseSpec);
    return q ? amount("sum", { parts: [q], plus: numberOf(m[1]) }) : null;
  }
  if ((m = t.match(/^(.+?) plus (\w+)$/)) && numberOf(m[2])) {
    const q = parseQuantity(m[1], parseSpec);
    return q ? amount("sum", { parts: [q], plus: numberOf(m[2]) }) : null;
  }
  if ((m = t.match(/^(the number of .+?|.+?'s (?:power|toughness|mana value)|its (?:power|toughness|mana value)) plus (.+)$/))) {
    const parts = [m[1], m[2]].map(part => parseQuantity(part, parseSpec));
    return parts.every(Boolean) ? amount("sum", { parts }) : null;
  }
  if ((m = t.match(/^three times (.+)$/))) {
    const q = parseQuantity(m[1], parseSpec);
    return q ? amount("sum", { parts: [q, q, q] }) : null;
  }
  if ((m = t.match(/^the total (mana value|power|toughness) of (other )?(.+?) you control$/))) {
    const spec = parseSpec(`target ${singular(m[3])}`);
    return spec && !spec.ctrl ? amount("total", { stat: m[1] === "mana value" ? "mv" : m[1], spec: { ...spec, ...(m[2] ? { another: true } : {}) } }) : null;
  }
  if ((m = t.match(/^the (?:greatest|highest) (mana value|power|toughness) among (other )?(.+?) (you control|on the battlefield|your opponents control)$/))) {
    const spec = parseSpec(`target ${singular(m[3])}`);
    return spec && !spec.ctrl ? amount("total", { max: true, who: { "you control": "you", "on the battlefield": "all", "your opponents control": "opp" }[m[4]], stat: m[1] === "mana value" ? "mv" : m[1], spec: { ...spec, ...(m[2] ? { another: true } : {}) } }) : null;
  }
  const n = t.match(/^the (?:total )?number of (.+)$/);
  if (!n) {
    if (/^(?:the amount of )?life you(?:'ve)? lost this turn$/.test(t)) return amount("lifeLostTurn", { who: "you" });
    if (/^the (?:total )?(?:amount of )?life (?:your opponents have )?lost (?:by your opponents )?this turn$/.test(t)) return amount("lifeLostTurn", { who: "opp" });
    return null;
  }
  const what = n[1];
  if (/^1 life your opponents have lost this turn$/.test(what)) return amount("lifeLostTurn", { who: "opp" });
  if (/^1 life you(?:'ve)? lost this turn$/.test(what)) return amount("lifeLostTurn", { who: "you" });
  if (/^1 life you gained this turn$/.test(what)) return { kind: "lifeGained" };
  if ((m = what.match(/^(auras?|equipment)(?: (?:and|or|and\/or) (auras?|equipment))? attached to (it|~|equipped creature|enchanted creature)$/))) {
    return amount("attachedTo", { types: [GEAR[m[1]], GEAR[m[2]]].filter(Boolean), ref: m[3] === "~" ? "self" : m[3] === "it" ? "it" : "host" });
  }
  if ((m = what.match(/^(?:(.+?) )?cards? in (your graveyard|all graveyards|(?:your opponents'|each opponent's) graveyards?|each graveyard)$/))) {
    const words = m[1] ? cardWords(m[1]) : [];
    return words ? amount("gyCards", { words, who: m[2] === "your graveyard" ? "you" : /opponent/.test(m[2]) ? "opp" : "all" }) : null;
  }
  if ((m = what.match(/^cards? in (that player's|their|target player's|target opponent's|its controller's) hand$/))) return amount("subjectHand");
  if (/^creatures? that died under your control this turn$/.test(what)) return amount("turnLog", { key: "creatureDied" });
  if (/^creatures? that died this turn$/.test(what)) return { kind: "diedThisTurn" };
  if ((m = what.match(/^(artifact|creature|land|enchantment|permanent|nonland permanent)s? that entered(?: the battlefield)? under your control this turn$/))) return amount("turnLog", { key: `entered:${m[1]}` });
  if (/^cards? you(?:'ve)? discarded this turn$/.test(what)) return amount("turnLog", { key: "discarded" });
  if (/^permanents? you(?:'ve)? sacrificed this turn$/.test(what)) return amount("turnLog", { key: "sacrificed" });
  if (/^cards? you(?:'ve)? drawn this turn$/.test(what)) return { kind: "drawnThisTurn" };
  if ((m = what.match(/^(other )?(?:([a-z ]+?) )?spells? you(?:'ve)? cast (?:before it )?this turn$/))) {
    const kinds = m[2] ? m[2].split(/ and\/or | and | or /) : [];
    return kinds.every(kind => SPELL_TYPES.includes(kind)) ? amount("casts", { kinds, other: Boolean(m[1]) }) : null;
  }
  if ((m = what.match(/^(experience|poison|energy|rad) counters? you have$/)) || (m = what.match(/^(experience|poison|energy|rad) counters? (?:your opponents have)$/))) return amount("playerCounters", { counter: m[1], who: /opponents/.test(what) ? "opp" : "you" });
  if ((m = what.match(/^([+-]\d+\/[+-]\d+|[a-z]+) counters? (?:on|among) (other )?(.+?) (you control|your opponents control|on the battlefield)$/))) {
    const spec = parseSpec(`target ${singular(m[3])}`);
    return spec && !spec.ctrl ? amount("countersOn", { counter: m[1], spec: { ...spec, ...(m[2] ? { another: true } : {}) }, who: { "you control": "you", "your opponents control": "opp", "on the battlefield": "all" }[m[4]] }) : null;
  }
  if ((m = what.match(/^colors? among (.+?) you control$/))) {
    const spec = parseSpec(`target ${singular(m[1])}`);
    return spec && !spec.ctrl ? amount("colorsOf", { spec }) : null;
  }
  if ((m = what.match(/^(?:differently named|different names? among) (.+?) you control$/))) {
    const spec = parseSpec(`target ${singular(m[1])}`);
    return spec && !spec.ctrl ? amount("namesOf", { spec }) : null;
  }
  if (/^its colors?$/.test(what) || /^colors? of (?:that|the) (?:creature|spell|permanent|card)$/.test(what)) return null;
  // „each land you control and each land card in your graveyard“, „the number of Elves you control plus …“
  if ((m = what.match(/^(.+? you control) and (?:each )?(.+? (?:cards? in your graveyard|you control))$/))) {
    const parts = [m[1], m[2]].map(part => parseQuantity(`the number of ${part}`, parseSpec));
    return parts.every(Boolean) ? amount("sum", { parts }) : null;
  }
  if ((m = what.match(/^(.+?) you control (with (?:power|toughness|mana value) .+)$/))) {
    const spec = parseSpec(`target ${singular(m[1])} ${m[2]}`);
    return spec && !spec.ctrl ? { kind: "count", spec, who: "you" } : null;
  }
  return null;
}

/** Rechnet eine Menge aus `broadQuantity` aus. `k` liefert die Werkzeuge der Engine. */
export function evalAmount(game, ctx, q, k) {
  const me = game.players[ctx.controller];
  const seats = who => (who === "opp" ? k.alive(game).filter(id => id !== ctx.controller) : who === "all" ? k.alive(game) : [ctx.controller]);
  const source = ctx.source ? game.cards[ctx.source] : null;
  const it = () => (ctx.targets ?? []).map(id => game.cards[id]).find(Boolean) ?? game.cards[ctx.subjectCard] ?? source;
  const matching = (who, spec) => seats(who).flatMap(id => game.players[id].battlefield).filter(id => k.fitsSpec(game, id, { ...spec, ctrl: undefined }, ctx.controller, source ?? { id: ctx.source, owner: ctx.controller })).map(id => game.cards[id]);
  const log = game.turnLog?.turn === game.turn.number ? game.turnLog[ctx.controller] ?? {} : {};
  const statOf = (card, stat) => (stat === "mv" ? k.defOf(game, card).manaValue ?? 0 : stat === "power" ? k.powerOf(game, card) : k.toughnessOf(game, card));
  switch (q.amount) {
    case "sum": return q.parts.reduce((sum, part) => sum + k.evalQuantity(game, ctx, part), q.plus ?? 0);
    case "total": {
      const values = matching(q.who ?? "you", q.spec).map(card => statOf(card, q.stat));
      return q.max ? Math.max(0, ...values) : values.reduce((sum, value) => sum + value, 0);
    }
    case "lifeLostTurn": return seats(q.who).reduce((sum, id) => sum + k.lifeLost(game, id), 0);
    case "attachedTo": {
      const host = q.ref === "self" ? source : q.ref === "host" ? game.cards[source?.attachedTo] : source && k.hasSubtype(k.defOf(game, source), "aura") && source.attachedTo ? game.cards[source.attachedTo] : it();
      return host ? Object.values(game.cards).filter(card => card.attachedTo === host.id && k.onBattlefield(game, card.id) && q.types.some(type => k.hasSubtype(k.defOf(game, card), type))).length : 0;
    }
    case "gyCards": return seats(q.who).flatMap(id => game.players[id].graveyard).map(id => k.defOf(game, game.cards[id])).filter(def => q.words.length === 0 || q.words.some(word => (word === "permanent" ? !def.types.instant && !def.types.sorcery : def.types[word] ?? k.hasSubtype(def, word)))).length;
    case "subjectHand": {
      const id = [ctx.subject, ...(ctx.targets ?? [])].find(other => game.players[other]) ?? it()?.owner;
      return game.players[id]?.hand.length ?? 0;
    }
    case "turnLog": return log[q.key] ?? 0;
    case "casts": {
      if (me.castDefs?.turn !== game.turn.number) return 0;
      return me.castDefs.ids.filter(id => game.cards[id] && !(q.other && (id === ctx.source || id === ctx.subjectCard))).map(id => k.defOf(game, game.cards[id])).filter(def => q.kinds.length === 0 || q.kinds.some(kind => (kind === "noncreature" ? !def.types.creature : def.types[kind]))).length;
    }
    case "playerCounters": return seats(q.who).reduce((sum, id) => sum + (game.players[id][q.counter] ?? 0), 0);
    case "countersOn": return matching(q.who, q.spec).reduce((sum, card) => sum + (card.counters[q.counter] ?? 0), 0);
    case "colorsOf": return new Set(matching("you", q.spec).flatMap(card => k.colorsOfCard(game, card))).size;
    case "namesOf": return new Set(matching("you", q.spec).map(card => k.defOf(game, card).name)).size;
    default: return 0;
  }
}
