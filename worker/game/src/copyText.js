/**
 * Kartenpaket 7: Kopien. Spielstein-Kopien mit beliebigen Ausnahmen, Kopien von Zaubern und Fähigkeiten auf dem Stapel,
 * „becomes a copy of …“ für andere Karten.
 *
 * Effekte: { type: "tokenOf", from, n, mods, tapped, attacking } · { type: "copyEach", group, … } · { type: "copyStack", … } ·
 * { type: "turnInto", who, of, until, mods }.
 */
const COLOR_WORDS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const KEYWORDS = ["flying", "haste", "trample", "vigilance", "menace", "lifelink", "deathtouch", "reach", "first strike", "double strike", "hexproof", "indestructible", "defender", "myriad", "changeling", "infect", "wither", "shroud", "flash"];
const CARD_TYPES = ["creature", "artifact", "enchantment", "land", "planeswalker"];
const NUMBERS = { a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, x: "X" };

/**
 * Ausnahmen einer Kopie („except it isn't legendary, it's a 4/4 black Zombie in addition to its other colors and types, and it has "…"“).
 * @returns {object|null} Änderungen für `copyDef` oder `null`, wenn etwas unverstanden bleibt
 */
export function readExceptions(text, h) {
  const mods = { kws: [], addSubtypes: [] };
  if (!text) return mods;
  const quotes = [];
  const flat = text.trim().replace(/"([^"]+)"/g, (_, inner) => `⟪${quotes.push(inner.trim()) - 1}⟫`)
    .toLowerCase().replace(/[.,]$/, "").replace(/’/g, "'")
    .replace(/\b(?:the (?:token|copy)|those tokens|the tokens|the copies|she|he|they|that token)(?= |'s|'re)/g, "it").replace(/\bit're\b/g, "it's").replace(/\bit are\b/g, "it is").replace(/\bit have\b/g, "it has").replace(/\bit enter\b/g, "it enters").replace(/\bit aren't\b/g, "it isn't")
    .replace(/\b(?:his|her|their)\b/g, "its").replace(/\bit's not\b/g, "it isn't").replace(/\bit is\b/g, "it's").replace(/in addition to its other (?:colors and types|creature types|land types|artifact types|colors)/g, "in addition to its other types");
  const parts = flat.split(/,\s*(?:and\s+)?|\s+and\s+/).map(part => part.trim().replace(/^and /, "")).filter(Boolean);
  let verb = null;
  for (const raw of parts) {
    let part = raw;
    let m;
    if (/^(?:isn't|has|gains|enters|loses|is) /.test(part)) part = part.startsWith("is ") ? `it's ${part.slice(3)}` : `it ${part}`;
    else if (!/^(?:it|its) |^it's /.test(part)) {
      if (verb !== "has") return null;
      part = `it has ${part}`; // Aufzählung: „it has flying and haste“
    }
    verb = null;
    if (part === "it isn't legendary") mods.nonlegendary = true;
    else if (part === "its name is ~") mods.keepName = true;
    else if ((m = part.match(/^it (?:has|gains) (.+)$/))) {
      verb = "has";
      const quoted = m[1].match(/^⟪(\d+)⟫$/);
      if (quoted) {
        const lend = h.lendOf(quotes[Number(quoted[1])]);
        if (!lend || lend.ward || lend.wardLife || lend.toxic) return null;
        mods.kws.push(...lend.kws);
        const list = mods.lend ?? { triggers: [], activated: [] };
        mods.lend = { triggers: [...list.triggers, ...lend.triggers], activated: [...list.activated, ...lend.activated], ...(lend.manaAbilities || list.manaAbilities ? { manaAbilities: [...(list.manaAbilities ?? []), ...(lend.manaAbilities ?? [])] } : {}) };
      } else if (m[1] === "this ability") mods.keepAbility = true;
      else if (/^~'s other abilities$/.test(m[1])) mods.keepAll = true;
      else if (KEYWORDS.includes(m[1])) mods.kws.push(m[1]);
      else return null;
    } else if ((m = part.match(/^it's (\d+)\/(\d+)$/))) [mods.power, mods.toughness] = [Number(m[1]), Number(m[2])];
    else if ((m = part.match(/^it's (.+?)( in addition to its other types)?$/))) {
      if (!describe(m[1], Boolean(m[2]), mods, h)) return null;
    } else if ((m = part.match(/^it enters with (an?|two|three) (?:additional )?(\+1\/\+1|[a-z]+) counters? on it$/))) {
      if (m[2] === "+1/+1") mods.plusCounters = { a: "one", an: "one" }[m[1]] ?? m[1];
      else if (NUMBERS[m[1]] === 1) mods.enterCounter = m[2];
      else return null;
    } else return null;
  }
  return mods;
}

/** „a 4/4 black Zombie (creature)“, „an artifact“, „legendary“, „red“ – ohne „in addition“ ersetzt es Farben und Untertypen. */
function describe(phrase, added, mods, h) {
  const words = phrase.replace(/^an? /, "").split(/\s+/);
  const colors = [];
  const subtypes = [];
  const types = [];
  for (const word of words) {
    const name = word.replace(/s$/, "");
    if (/^\d+\/\d+$/.test(word)) [mods.power, mods.toughness] = word.split("/").map(Number);
    else if (COLOR_WORDS[word]) colors.push(COLOR_WORDS[word]);
    else if (word === "colorless") mods.paint = [];
    else if (word === "legendary") mods.legendary = true;
    else if (word === "snow") mods.snow = true;
    else if (CARD_TYPES.includes(name)) types.push(name);
    else if (h.isSubtype(word) || h.isSubtype(name)) subtypes.push(h.isSubtype(word) ? word : name);
    else if (/^[a-z]{3,}$/.test(word) && /\d\/\d|creature/.test(phrase) && !/^(?:and|the|with|other|that|token)$/.test(word)) subtypes.push(name); // seltener Untertyp (Balloon)
    else return false;
  }
  if (colors.length > 0) mods[added ? "addColors" : "paint"] = colors;
  mods.addSubtypes.push(...subtypes);
  if (types.length > 0) mods.addTypes = [...(mods.addTypes ?? []), ...types];
  if (!added && subtypes.length > 0) mods.onlySubtypes = true;
  return true;
}

/** Woher stammt die Vorlage? */
function sourceOf(phrase, specs, h) {
  if (phrase === "~") return { self: true };
  if (/^(?:equipped|enchanted) (?:creature|permanent|artifact|land)$/.test(phrase)) return { host: true };
  if (/^the sacrificed (?:creature|permanent|artifact|token)$/.test(phrase)) return { sacrificed: true };
  if (/^(?:the exiled card|the exiled creature card)$/.test(phrase)) return { exiled: true };
  if (/^(?:it|that (?:creature|card|permanent|token|artifact|enchantment|land))$/.test(phrase)) {
    if (specs.length > 0) return { t: specs.length - 1 };
    const it = h.pronoun()?.[phrase === "it" ? "it" : "that"];
    return it === "self" ? { self: true } : it === "subject" ? { it: true } : null;
  }
  if (/^(?:up to one (?:other |another )?|another |other )?target /.test(phrase)) {
    const t = h.addTarget(specs, phrase.replace(/^other target/, "another target"));
    return t !== null && !["player", "opponent", "spell", "any"].includes(specs[t].kind) ? { t } : null;
  }
  return null;
}

/** Quelle einer Fähigkeit: „from an artifact source“ */
function abilitySource(phrase, h) {
  if (!phrase) return {};
  const word = phrase.replace(/^an? /, "");
  if (word === "colorless") return { from: { kind: "permanent", colorless: true } };
  const spec = h.parseTargetSpec(`target ${word}${/artifact|creature|enchantment|land|permanent|planeswalker/.test(word) ? "" : " permanent"}`);
  return spec ? { from: spec } : null;
}

export function copySentence(raw, specs, h) {
  const s = raw.trim().replace(/\.$/, "").split(/("[^"]*")/).map((part, i) => (i % 2 ? part : part.toLowerCase())).join("");
  if (!/\bcop(?:y|ies)\b/.test(s)) return null;
  const mark = specs.length;
  const undo = () => ((specs.length = mark), null);
  let m;
  if ((m = s.match(/^for each (.+?), (?:you )?create (a|two) (tapped (?:and attacking )?)?tokens? that(?:'s a copy| are copies) of (?:it|that (?:token|creature|artifact|permanent))(?:, except (.+))?$/))) {
    // „each other … you control“ (ohne ~ selbst) und „each creature target player controls“
    const other = /^other /.test(m[1]);
    const owned = m[1].match(/^(.+?) target (player|opponent) controls$/);
    const group = h.groupSpec((owned ? owned[1] : m[1]).replace(/^other /, "").replace(/^((?:non-?[a-z]+ )*(?:(?:creature |artifact )?token|creature|artifact|permanent|enchantment))\b/, "$1s"));
    const mods = readExceptions(m[4], h);
    if (group && mods && owned) specs.push({ kind: owned[2] });
    return group && mods ? [{ type: "copyEach", group, ...(other ? { other } : {}), ...(owned ? { whose: specs.length - 1 } : {}), n: NUMBERS[m[2]], mods, ...(m[3] ? { tapped: true } : {}), ...(/attacking/.test(m[3] ?? "") ? { attacking: true } : {}) }] : null;
  }
  if ((m = s.match(/^(?:(that player|(?:its|that creature's) controller|each opponent|each player|target opponent|target player|you) )?creates? (an?|two|three|four|five|x) (tapped (?:and attacking )?)?tokens? (?:that's a copy|that are copies) of (.+?)(?:, except (.+))?$/))) {
    const mods = readExceptions(m[5], h);
    if (!mods) return null;
    let who = null;
    if (m[1] === "that player") who = { k: "subject" };
    else if (/^each /.test(m[1] ?? "")) who = { k: m[1] === "each opponent" ? "eachOpp" : "each" };
    else if (/^target /.test(m[1] ?? "")) {
      const t = h.addTarget(specs, m[1]);
      if (t === null) return undo();
      who = { k: "target", t };
    } else if (/controller$/.test(m[1] ?? "")) {
      if (specs.length === 0) return null;
      who = { k: "controllerOf", t: specs.length - 1 };
    }
    const from = sourceOf(m[4], specs, h);
    if (!from || (who?.k === "target" && from.t === who.t)) return undo();
    return [{ type: "tokenOf", from, n: NUMBERS[m[2]], mods, ...(who ? { who } : {}), ...(m[3] ? { tapped: true } : {}), ...(/attacking/.test(m[3] ?? "") ? { attacking: true } : {}) }];
  }
  // Werden zur Kopie: „each other creature you control becomes a copy of that creature until end of turn“, „target artifact you control becomes a copy of another target artifact …“
  if ((m = s.match(/^(until end of turn, |until your next turn, )?(each (?:other )?.+?|(?:another )?target .+?) becomes a copy of (.+?)( until end of turn| until your next turn)?(?:, except (.+))?$/))) {
    const mods = readExceptions(m[5], h);
    if (!mods || mods.keepName || mods.keepAbility || mods.keepAll) return null;
    const span = m[1] ?? m[4] ?? "";
    let of = null;
    let who = null;
    if (/^each /.test(m[2])) {
      of = sourceOf(m[3], specs, h);
      const group = h.groupSpec(m[2].replace(/^each (?:other )?/, "").replace(/^((?:non[a-z]+ )?)(creature|artifact|permanent|enchantment|land)\b/, "$1$2s"));
      if (group) who = { group };
    } else {
      const t = h.addTarget(specs, m[2]);
      if (t === null) return undo();
      who = { t };
      const other = /^(?:another|a second|other) target /.test(m[3]);
      of = sourceOf(m[3].replace(/^(?:another|a second|other) target /, "target "), specs, h);
      if (other && of?.t !== undefined) specs[of.t] = { ...specs[of.t], notSame: t };
    }
    if (!of || !who || of.t === who.t && who.t !== undefined) return undo();
    return [{ type: "turnInto", who, of, mods, until: /end of turn/.test(span) ? "eot" : /next turn/.test(span) ? "nextTurn" : "permanent" }];
  }
  // Fähigkeiten auf dem Stapel
  if ((m = s.match(/^copy target (triggered|activated|activated or triggered) ability( you control)?(?: from (an? .+?) source)?( twice)?$/))) {
    const from = abilitySource(m[3], h);
    if (!from) return null;
    specs.push({ kind: "ability", ...(m[2] ? { ctrl: "you" } : {}), ...(m[1].includes(" ") ? {} : { act: m[1] }), ...from });
    return [{ type: "copyStack", t: mark, n: m[4] ? 2 : 1 }];
  }
  if (s === "copy target instant spell, sorcery spell, activated ability, or triggered ability") {
    specs.push({ kind: "spellOrAbility", spellTypes: ["instant", "sorcery"] });
    return [{ type: "copyStack", t: mark, n: 1 }];
  }
  if ((m = s.match(/^copy target (.+?) spell(s? you control)?( twice| three times)?(?:, except (?:that )?(.+?)(?: if the spell is legendary)?)?(, then return it to its owner's hand)?$/))) {
    const filter = m[1] === "permanent" ? { nonTypes: ["instant", "sorcery"] } : h.castFilter(`${m[1]} spell`);
    const mods = m[4] ? readExceptions(m[4], h) : null;
    if (!filter || (m[4] && !mods)) return null;
    specs.push({ kind: "spell", filter, ...(m[2] ? { ctrl: "you" } : {}) });
    return [{ type: "copyStack", t: mark, n: m[3] ? (/three/.test(m[3]) ? 3 : 2) : 1, ...(mods ? { mods } : {}) }, ...(m[5] ? [{ type: "spellToHand", t: mark }] : [])];
  }
  // Die gerade aktivierte Fähigkeit („Whenever you activate an ability, … copy that ability“)
  if ((m = s.match(/^(you may )?copy that ability( twice)?$/))) {
    const effect = { type: "copyStack", ability: true, n: m[2] ? 2 : 1 };
    return m[1] ? [{ type: "may", effects: [effect] }] : [effect];
  }
  // Der gerade gewirkte Zauber (Auslöser) oder die Karte selbst
  if ((m = s.match(/^(you may )?copy (it|that spell|~)( twice| three times)?(?: for each (.+?))?(?:, except (.+?))?( and (?:you )?may choose (?:a )?new targets? for (?:the|that) cop(?:y|ies))?$/))) {
    const self = m[2] === "~" || (m[2] === "it" && h.pronoun()?.it === "self");
    if (!self && (specs.length > 0 || h.pronoun()?.it === "self")) return null;
    const mods = m[5] ? readExceptions(m[5], h) : null;
    const q = m[4] ? /commander from the command zone/.test(m[4]) ? { kind: "commanderCasts" } : h.parseQuantity(`the number of ${m[4]}`, phrase => h.parseTargetSpec(phrase)) : null;
    if ((m[5] && !mods) || (m[4] && !q)) return null;
    const effect = { type: "copyStack", ...(self ? { self: true } : { subject: true }), n: m[3] ? (/three/.test(m[3]) ? 3 : 2) : 1, ...(q ? { q } : {}), ...(mods ? { mods } : {}), ...(m[6] ? { retarget: true } : {}) };
    return m[1] ? [{ type: "may", effects: [effect] }] : [effect];
  }
  return null;
}

/**
 * „You may have ~ enter as a copy of …“ mit Formen, die der ältere Teil nicht liest: weitere Filter, eigene Fähigkeiten behalten,
 * Marker je nach Art der Kopie. Gibt `null` zurück, wenn der ältere Teil zuständig ist oder etwas unverstanden bleibt.
 */
export function cloneLine(line, h) {
  const m = line.match(/^you may have (?:~|[A-Z][\w'-]+) enter (tapped )?as a copy of (?:any|an?|another) (.+?)(?:, except (.+?))?\.?$/i);
  if (!m) return null;
  let what = m[2].toLowerCase().replace(/ on the battlefield\b/, "");
  let except = m[3] ?? "";
  const rule = { ...(m[1] ? { tapped: true } : {}) };
  if (/ with mana value less than or equal to the amount of mana spent to cast ~$/.test(what)) {
    rule.mvSpent = true;
    what = what.replace(/ with mana value .+$/, "");
  }
  const land = what.match(/^(land|artifact|creature) card in (a|your) graveyard$/);
  if (land) Object.assign(rule, { what: "permanent", zone: land[2] === "a" ? "anyGraveyard" : "graveyard", gyType: land[1] });
  else {
    const spec = h.parseTargetSpec(`target ${what}`);
    if (!spec || ["player", "opponent", "any", "spell"].includes(spec.kind)) return null;
    Object.assign(rule, { what: "permanent", clone: spec.kind === "myCreature" ? { ...spec, kind: "creature", ctrl: "you" } : spec });
  }
  // Marker, die von der Art der Kopie abhängen
  const plus = [];
  except = except
    .replace(/(?:and )?(?:it|she|he) enters with an additional (\+1\/\+1|loyalty) counter on it if it's a (creature|planeswalker)(?:, |$)/gi, (_, kind, type) => (plus.push({ kind, n: 1, type: type.toLowerCase() }), ""))
    .replace(/,? and,? if it's a creature, it enters with two additional \+1\/\+1 counters on it and has changeling$/i, () => (plus.push({ kind: "+1/+1", n: 2, type: "creature", kw: "changeling" }), ""))
    .replace(/^it enters with a (\w+) counter on it if you control that creature$/i, (_, kind) => (plus.push({ kind, n: 1, mine: true }), ""))
    .replace(/^and /i, "").replace(/,\s*$/, "").trim();
  if (plus.length > 0) rule.plus = plus;
  const mods = readExceptions(except, h);
  return mods ? { ...rule, mods } : null;
}

const SPAN = { eot: " bis zum Zugende", nextTurn: " bis zu deinem nächsten Zug" };
export function describeCopy(effect) {
  switch (effect.type) {
    case "tokenOf": return `${effect.who ? "Der betreffende Spieler erzeugt" : "Erzeugt"} ${effect.n === 1 ? "einen Spielstein" : `${effect.n} Spielsteine`} als Kopie${effect.attacking ? " (getappt und angreifend)" : effect.tapped ? " (getappt)" : ""}.`;
    case "copyEach": return "Erzeugt je passender Karte einen Spielstein als Kopie davon.";
    case "turnInto": return `${effect.who.group ? "Alle passenden Karten werden" : "Das Ziel wird"}${SPAN[effect.until] ?? ""} zur Kopie.`;
    case "copyStack": return `Kopiert ${effect.self ? "diesen Zauber" : effect.subject ? "den Zauber" : "das Ziel"}${effect.q ? " mehrfach" : effect.n > 1 ? ` ${effect.n}-mal` : ""}.`;
    case "spellToHand": return "Gibt den Zauber auf die Hand seines Besitzers zurück.";
    case "retargetCopies": return "Du darfst neue Ziele für die Kopien wählen.";
    default: return null;
  }
}
