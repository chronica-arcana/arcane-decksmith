/**
 * Formulierungen der meistgespielten Karten (Kartenpaket 3): alternative und verringerte Kosten, Verdoppler, Sperren,
 * Schutz des Spielers, Mana-Zusätze und die dazugehörigen Sätze. Ergänzt cardText.js und bekommt dessen Parser als `h` (helpers).
 * Alle Funktionen liefern `null`/`false`, wenn sie etwas nicht vollständig verstehen: Dann bleibt die Stelle als offen markiert.
 */
import { KEYWORDS } from "./cardFacts.js";
import { addAlt as pushAlt } from "./keywordText.js";
import { attachQuantity, parseCondition, parseForEach, parseQuantity, unboundX } from "./quantity.js";

const NUMBERS = { a: 1, an: 1, another: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, thirteen: 13 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[String(word).toLowerCase()] ?? null);
const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const COLOR = "white|blue|black|red|green";
const COST = "(?:\\{[^}]+\\})+";
const YOU = { owner: "you", another: false };
const TYPES = ["artifact", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"];

const keywordList = text => {
  const words = String(text ?? "").toLowerCase().split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim()).filter(Boolean);
  return words.every(word => KEYWORDS.includes(word)) ? words : null;
};
const trimmed = line => line.trim().replace(/\.$/, "");
/** Kleinschreibung, aber Manasymbole bleiben groß. */
const lowered = line => trimmed(line).toLowerCase().replace(/\{([wubrgcxs/0-9p]+)\}/g, whole => whole.toUpperCase());
const conditionOf = (text, h) => parseCondition(text, phrase => h.parseTargetSpec(phrase));

/** Bezahlung einer alternativen Wirkweise: „pay 1 life and exile a blue card from your hand“ → { mana, life, extras }. */
function parsePayment(text, h) {
  const out = { mana: "", extras: [] };
  for (const part of text.split(/,? and (?=pay|exile|discard|sacrifice|return|tap|\d+ life)|, (?=pay|exile|discard|sacrifice|return|tap)/)) {
    let m;
    if ((m = part.match(new RegExp(`^(?:pay )?(${COST})$`)))) out.mana += m[1] === "{0}" ? "" : m[1];
    else if ((m = part.match(/^(?:pay )?(\d+) life$/))) out.extras.push({ kind: "life", n: Number(m[1]) });
    else if ((m = part.match(new RegExp(`^exile (a|an|one|two|three) (${COLOR})? ?cards? from your hand$`)))) out.extras.push({ kind: "exileHand", n: numberOf(m[1]), ...(m[2] ? { colors: [COLORS[m[2]]] } : {}) });
    else if ((m = part.match(/^discard (a|one|two|three) (land |creature )?cards?$/))) out.extras.push({ kind: "discard", n: numberOf(m[1]), ...(m[2] ? { what: m[2].trim() } : {}) });
    else if ((m = part.match(/^return (an?|one|two|three) (.+?) you control to (?:its|their) owner's hand$/))) {
      const spec = h.groupSpec(m[2]);
      if (!spec) return null;
      out.extras.push({ kind: "return", n: numberOf(m[1]), spec });
    } else if ((m = part.match(/^sacrifice (an?|one|two|three) (.+)$/))) {
      const spec = h.groupSpec(m[2]);
      if (!spec) return null;
      out.extras.push({ kind: "sacrifice", n: numberOf(m[1]), what: "permanent", spec });
    } else if ((m = part.match(/^tap (an|one|two|three|four) untapped (.+?) you control( with [a-z ]+)?$/))) {
      const spec = h.groupSpec(`${m[2]}${m[3] ?? ""}`);
      if (!spec) return null;
      out.extras.push({ kind: "tap", n: numberOf(m[1]), what: "permanent", spec });
    } else return null;
  }
  return out;
}

const addAlt = (result, alt) => {
  pushAlt(result, alt);
  return true;
};

/** Zeilen über Kosten, die es auf Zaubern wie auf bleibenden Karten gibt. */
export function stapleCost(line, result, h) {
  const s = lowered(line);
  let m;
  if ((m = s.match(/^(?:if (.+?), )?you may (.+?) rather than pay ~'s mana cost(?: if (.+))?$/))) {
    if (m[1] && /^pay \d+ life$/.test(m[2])) return false; // eigene Regel (`altLife`)
    const pay = parsePayment(m[2], h);
    const condText = m[1] ?? m[3];
    const cond = condText ? conditionOf(condText, h) : null;
    return pay && (!condText || cond) ? addAlt(result, { ...pay, ...(cond ? { cond } : {}), label: trimmed(line).replace(/^.*?you may /i, "").replace(/ rather than pay.*$/i, "") }) : false;
  }
  if ((m = s.match(/^if (.+?), you may cast ~ without paying its mana cost$/)) && !/^you control a commander$/.test(m[1])) {
    const cond = conditionOf(m[1], h);
    return cond ? addAlt(result, { mana: "", extras: [], cond, label: "ohne Manakosten" }) : false;
  }
  if ((m = s.match(new RegExp(`^(dash|blitz|spectacle|surge) (${COST})$`)))) {
    if (m[1] === "surge") return addAlt(result, { mana: m[2], extras: [], cond: { kind: "castCount", n: 1 }, label: `Surge ${m[2]}` });
    if (m[1] === "spectacle") return addAlt(result, { mana: m[2], extras: [], cond: { kind: "playerLostLife", who: "opp", n: 1 }, label: `Spectacle ${m[2]}` });
    return addAlt(result, { mana: m[2], extras: [], after: m[1], label: `${m[1] === "dash" ? "Dash" : "Blitz"} ${m[2]}` });
  }
  if ((m = s.match(/^evoke\s*—\s*(.+)$/))) {
    const pay = parsePayment(m[1], h);
    return pay ? addAlt(result, { ...pay, after: "evoke", label: `Evoke: ${trimmed(line).replace(/^evoke\s*—\s*/i, "")}` }) : false;
  }
  if ((m = s.match(/^~ costs \{X\} less to cast, where x is (.+)$/))) {
    const q = parseQuantity(m[1], phrase => h.parseTargetSpec(phrase));
    return q ? Boolean((result.costReductionQ = { amount: 1, q })) : false;
  }
  if (s === "improvise") return (result.improvise = true);
  if (s === "split second") return (result.splitSecond = true);
  if ((m = s.match(new RegExp(`^buyback (${COST})$`)))) {
    result.kicker = m[1];
    return (result.buyback = true);
  }
  if (s === "retrace") return Boolean((result.gyCast = { extras: [{ kind: "discard", n: 1, what: "land" }] }));
  if (s === "jump-start") return Boolean((result.gyCast = { extras: [{ kind: "discard", n: 1 }], exileAfter: true }));
  if ((m = s.match(new RegExp(`^escape\\s*—\\s*(${COST}), exile (\\w+) other cards from your graveyard$`))) && numberOf(m[2])) {
    return Boolean((result.gyCast = { mana: m[1], extras: [{ kind: "exileGrave", n: numberOf(m[2]) }], escaped: true }));
  }
  return false;
}

/** Schutz vor Typen, Untertypen, allem („Protection from Humans“, „from artifacts“, „from everything“); `null`, wenn unbekannt. */
export function protectionRule(text, h) {
  const word = text.replace(/men$/, "man").replace(/(?<!zomb|faer)ies$/, "y").replace(/ves$/, "f").replace(/s$/, "");
  if (text === "everything") return { all: true };
  if (text === "spells that are one or more colors") return { spells: true };
  const value = text.match(/^mana value (\d+) or (greater|less)$/);
  if (value) return { filter: value[2] === "greater" ? { mvMin: Number(value[1]) } : { mvMax: Number(value[1]) } };
  if (text === "legendary creatures") return { filter: { legendary: true, anyTypes: ["creature"] } };
  const kindred = text.match(/^([a-z]+) creatures$/);
  if (kindred && h.isSubtype(kindred[1])) return { filter: { subtypes: [kindred[1]], anyTypes: ["creature"] } };
  if (text === "multicolored" || text === "colorless") return { [text]: true };
  return TYPES.includes(word) || h.isSubtype(word) ? { type: word } : null;
}

/** Filter für „<…> spells“; `null`, wenn unbekannt. Leerer Text = alle Zauber. */
function spellFilter(words, h) {
  const text = words.trim();
  if (!text) return {};
  let m;
  if ((m = text.match(/^(.+?) spells and (.+)$/))) {
    const parts = [spellFilter(m[1], h), spellFilter(m[2], h)];
    return parts.every(Boolean) ? { anyOf: parts } : null;
  }
  return h.castFilter(`${text} spell`);
}

/** Dauereffekte. */
export function stapleLine(line, result, h) {
  if (stapleCost(line, result, h)) return true;
  const s = lowered(line).replace(/^[a-z][a-z' ]{2,30} — (?=[a-z~])/, "");
  let m;
  const push = (key, value) => {
    result[key] = [...(result[key] ?? []), value];
    return true;
  };

  if ((m = s.match(/^(other )?(creatures|permanents|artifacts) you control have "ward—pay (\d+) life\.?"$/))) return Boolean((result.wardLifeGrant = { other: Boolean(m[1]), spec: { kind: m[2].slice(0, -1) }, life: Number(m[3]) }));
  if ((m = s.match(/^spells your opponents cast that target ~ cost an additional (\d+) life to cast$/))) return Boolean((result.targetLife = Number(m[1])));

  // Verdoppler und Ersetzungen
  if (/^if (?:an effect would create one or more tokens under your control, it creates twice that many of those tokens instead|you would create one or more tokens, (?:instead create|you create) twice that many of those tokens(?: instead)?)$/.test(s)) return (result.tokenDouble = true);
  if (/^if an effect would put one or more counters on a permanent you control, it puts twice that many of those counters on that permanent instead$/.test(s)) return push("counterMods", { kind: "any", spec: { kind: "permanent" }, mult: 2 });
  if (/^if you would create a clue, food, or treasure token, instead create one of each$/.test(s)) return (result.tokenTrio = true);
  if (/^if one or more tokens would be created under your control, those tokens plus that many 1\/1 green squirrel creature tokens are created instead$/.test(s)) return Boolean((result.tokenPlus = { name: "Squirrel", power: 1, toughness: 1, color: "G" }));
  if ((m = s.match(/^if you would gain life, you gain that much life plus (\d+) instead$/))) return Boolean((result.lifePlus = Number(m[1])));
  if ((m = s.match(new RegExp(`^if (?:a|an) (${COLOR})? ?source you control would deal (noncombat )?damage to (an opponent or a permanent an opponent controls|a permanent or player), it deals (double that damage|triple that damage|that much damage plus (\\d+))(?: to that (?:permanent or player|player or permanent|opponent or permanent))? instead$`)))) {
    return push("damageMods", { mult: m[4].startsWith("double") ? 2 : m[4].startsWith("triple") ? 3 : 1, plus: m[5] ? Number(m[5]) : 0, ...(m[1] ? { color: COLORS[m[1]] } : {}), ...(m[2] ? { noncombat: true } : {}), ...(m[3].startsWith("an opponent") ? { opp: true } : {}) });
  }
  if (/^if you would draw a card while your library has no cards in it, you win the game instead$/.test(s)) return (result.emptyDrawWin = true);
  if ((m = s.match(/^(creatures|permanents|artifacts and creatures|nonland permanents) entering don't cause (?:abilities|abilities of permanents (your opponents control)) to trigger$/))) {
    return Boolean((result.enterSilence = { types: m[1] === "creatures" ? ["creature"] : m[1] === "artifacts and creatures" ? ["artifact", "creature"] : [], ...(m[1].startsWith("nonland") ? { nonland: true } : {}), ...(m[2] ? { opp: true } : {}) }));
  }

  // Sperren und Erlaubnisse
  if (/^during your turn, your opponents can't cast spells or activate abilities of artifacts, creatures, or enchantments$/.test(s)) {
    result.noOppCastOnMyTurn = true;
    return (result.noOppAbilitiesOnMyTurn = true);
  }
  if (/^your opponents can't cast spells from anywhere other than their hands$/.test(s)) return (result.oppHandOnly = true);
  if ((m = s.match(/^each (player|opponent) can't cast more than one spell each turn$/))) return Boolean((result.castLimit = m[1]));
  if ((m = s.match(/^each (player|opponent) can't draw more than one card each turn$/))) return Boolean((result.drawLimit = m[1]));
  if (/^(?:each opponent|your opponents) can cast spells only any time they could cast a sorcery$/.test(s)) return (result.oppSorcerySpeed = true);
  if (s === "you may cast spells as though they had flash") return Boolean((result.flashFor = { all: true, words: [] }));
  if (s === `the "legend rule" doesn't apply to permanents you control`) return (result.noLegendRule = true);
  if ((m = s.match(/^(permanents|(?:artifacts|creatures|lands|nonbasic lands|enchantments|planeswalkers)(?:, (?:artifacts|creatures|lands|nonbasic lands|enchantments))*(?:,? and (?:artifacts|creatures|lands|nonbasic lands|enchantments|planeswalkers))?) your opponents control enter tapped$/))) {
    return Boolean((result.oppEnterTapped = m[1] === "permanents" ? ["permanent"] : m[1].split(/,? and |, /).map(word => word.replace(/s$/, ""))));
  }
  if ((m = s.match(/^ward\s*—\s*pay (\d+) life$/))) return Boolean((result.wardLife = Number(m[1])));
  if (s === "umbra armor" || s === "totem armor") return (result.umbra = true);

  // Kampf
  if ((m = s.match(/^creatures with power less than ~'s power can't block (it|~|creatures you control)$/))) return Boolean((result.powerWall = m[1] === "creatures you control" ? "all" : "self"));
  if (s === "~ can't block and can't be blocked") return Boolean((result.selfGrants = [...(result.selfGrants ?? []), "cant-block", "unblockable"]));
  if (/^(?:enchanted|equipped) creature can't be blocked$/.test(s)) {
    const now = result.attach ?? { p: 0, th: 0, grants: [] };
    return Boolean((result.attach = { ...now, grants: [...now.grants, "unblockable"] }));
  }
  if ((m = s.match(/^(other )?creatures you control( with .+?)? can't be blocked$/))) {
    const spec = h.groupSpec(`creatures${(m[2] ?? "").replace(/with (\+1\/\+1 )?counters on them/, (all, kind) => `with a ${kind ?? ""}counter on it`)}`);
    if (!spec || spec.kind !== "creature") return false;
    const filter = { ...spec };
    delete filter.kind;
    return push("statics", { scope: m[1] ? "youOther" : "you", spec: filter, p: 0, th: 0, grants: ["unblockable"] });
  }
  if ((m = s.match(/^when you control no (.+?), sacrifice ~$/))) {
    const spec = h.groupSpec(m[1]);
    return spec ? Boolean((result.needsPermanent = spec)) : false;
  }
  if ((m = s.match(/^(other )?permanents you control have ([a-z, ]+)$/))) {
    const grants = keywordList(m[2]);
    return grants?.length ? push("statics", { scope: m[1] ? "youOther" : "you", permanents: true, p: 0, th: 0, grants }) : false;
  }
  if ((m = s.match(/^(~|other creatures you control|creatures you control|equipped creature|enchanted creature) gets? ([+-]\d+)\/([+-]\d+) for each (.+)$/))) {
    const q = / and\/or /.test(m[4]) ? parseForEach(m[4].replace(/ and\/or /g, " or "), phrase => h.parseTargetSpec(phrase)) : null;
    if (!q) return false;
    const perQ = { p: Number(m[2]), th: Number(m[3]), q };
    if (/^(?:equipped|enchanted)/.test(m[1])) {
      if (result.attach?.perQ) return false;
      return Boolean((result.attach = { ...(result.attach ?? { p: 0, th: 0, grants: [] }), perQ }));
    }
    return push("statics", { scope: m[1] === "~" ? "self" : m[1].startsWith("other") ? "youOther" : "you", p: 0, th: 0, grants: [], perQ });
  }
  if ((m = s.match(/^creatures you control of the chosen color get ([+-]\d+)\/([+-]\d+)$/))) return push("statics", { scope: "you", chosenColor: true, p: Number(m[1]), th: Number(m[2]), grants: [] });
  if (/^each other creature you control of the chosen type enters with an additional \+1\/\+1 counter on it$/.test(s)) return Boolean((result.etbBonus = { kind: "+1/+1", nontoken: false, chosen: true }));

  // Mana: „Whenever you tap a land for mana, add …“ / „If you tap a permanent for mana, it produces three times as much …“
  if ((m = s.match(/^whenever (you tap|a player taps) (?:a|an) (.+?) for mana, (?:that player )?adds? (?:an additional |one mana of any type that (?:land|creature|permanent) produced)((?:\{[WUBRGC]\})*)$/))) {
    const spec = h.groupSpec(m[2]);
    const units = [...m[3].matchAll(/\{([WUBRGC])\}/g)].map(match => match[1]);
    const same = /any type that/.test(s);
    if (!spec || same === units.length > 0) return false;
    return push("manaBonus", { spec, ...(same ? { same: true } : { units }), all: m[1] !== "you tap" });
  }
  if (/^whenever a land's ability causes you to add one or more mana of the chosen color, add an additional one mana of that color$/.test(s)) return push("manaBonus", { spec: { kind: "land" }, chosen: true, all: false });
  if (/^whenever you tap a permanent for \{C\}, add an additional \{C\}$/.test(s)) return push("manaBonus", { spec: { kind: "permanent" }, units: ["C"], onlyFor: "C", all: false });
  if ((m = s.match(/^if you tap a (permanent|land|creature) for mana, it produces (twice|three times) as much of that mana instead$/))) return push("manaBonus", { spec: { kind: m[1] }, mult: m[2] === "twice" ? 2 : 3, all: false });

  // Kosten anderer Zauber: „White creature spells you cast cost {1} less to cast“, „Noncreature spells cost {1} more to cast“
  if ((m = s.match(/^each spell you cast that's (.+?) costs \{(\d+)\} less to cast$/))) {
    const filter = spellFilter(m[1], h);
    return filter ? push("costMods", { amount: Number(m[2]), filter }) : false;
  }
  if ((m = s.match(/^(?:(.+?) )?spells( you cast| your opponents cast)?( of the chosen type)?( with (?:power|mana value) \d+ or (?:greater|less))?( you cast)? cost \{(\d+)\} (less|more) to cast$/))) {
    const limit = m[4]?.match(/(power|mana value) (\d+) or (greater|less)/);
    const base = spellFilter(m[1] ?? "", h);
    if (!base) return false;
    const filter = limit ? { ...base, [`${limit[1] === "power" ? "power" : "mv"}${limit[3] === "greater" ? "Min" : "Max"}`]: Number(limit[2]) } : base;
    const mine = m[2] === " you cast" || m[5];
    return push("costMods", { amount: (m[7] === "less" ? 1 : -1) * Number(m[6]), filter, ...(m[3] ? { chosen: true } : {}), ...(mine ? {} : { who: m[2] ? "opp" : "all" }) });
  }
  return false;
}

/** Auslösebedingungen. */
export function stapleEvent(condition, h) {
  let m;
  if (/^enchanted creature deals (combat )?damage to (?:an opponent|a player)$/.test(condition)) return { event: "hostDamagesPlayer", ...(condition.includes("combat") ? { combat: true } : {}), ...(condition.endsWith("opponent") ? { oppOnly: true } : {}) };
  if (condition === "an opponent plays a land") return { event: "landPlayed", scope: { owner: "opp", another: false } };
  if (condition === "an opponent draws a card except the first one they draw in each of their draw steps") return { event: "oppDrawExtra", scope: { owner: "opp", another: false } };
  if (condition === "~ enters untapped") return { event: "etb", untappedOnly: true };
  if (condition === "you play a land") return { event: "landPlayed", scope: YOU };
  if (condition === "a token you control leaves the battlefield") return { event: "permanentLeaves", scope: { ...YOU, spec: { kind: "permanent", token: true } } };
  if (condition === "one or more tokens you control enter") return { event: "permanentEnters", batch: true, scope: { ...YOU, spec: { kind: "permanent", token: true } } };
  if ((m = condition.match(/^you put one or more \+1\/\+1 counters on (~|a creature you control)$/))) return m[1] === "~" ? { event: "selfCounter" } : { event: "countersPut", counterKind: "+1/+1", scope: { ...YOU, creatureType: "creature" } };
  if ((m = condition.match(/^(another|a|an|~ or another) (.+?)( you control)? (?:dies|is put into a graveyard from the battlefield)$/))) {
    const spec = h.parseTargetSpec(`target ${m[2].replace(/ and\/or /g, " or ")}`);
    if (!spec || spec.ctrl || /[^a-z ,]/.test(m[2])) return null;
    return { event: "permanentDies", scope: { owner: m[3] ? "you" : "any", another: m[1] === "another", spec } };
  }
  if (condition === "~ attacks for the first time each turn") return { event: "attacks", firstAttack: true };
  return null;
}

/** Wer opfert/wirft ab? */
const WHO = { "each player": { k: "each" }, "each opponent": { k: "eachOpp" }, "each other player": { k: "eachOpp" }, "that player": { k: "subject" } };

/** Sätze. */
export function stapleSentence(raw, specs, h) {
  const s = lowered(raw).replace(/^then /, "");
  const last = specs.length - 1;
  let m;

  // Sperren und Schutz bis zum Zugende
  if ((m = s.match(/^your opponents can't cast (noncreature )?spells this turn$/))) return [{ type: "castLockTurn", ...(m[1] ? { filter: { nonTypes: ["creature"] } } : {}) }];
  if (s === "you may cast spells this turn as though they had flash") return [{ type: "flashTurn" }];
  if (s === "creatures your opponents control attack this turn if able") return [{ type: "pumpAll", scope: "opp", p: 0, th: 0, kws: ["must-attack"] }];
  if (/^(?:until your next turn, )?you gain protection from everything(?: until your next turn)?$/.test(s) && /until your next turn/.test(s)) return [{ type: "guardPlayer", until: "nextTurn", protect: true }];
  if (s === "until your next turn, your life total can't change and you gain protection from everything") return [{ type: "guardPlayer", until: "nextTurn", protect: true, lifeLock: true }];
  if (s === "until end of turn, your life total can't change, and permanents you control gain hexproof and indestructible") return [{ type: "guardPlayer", until: "eot", lifeLock: true }, { type: "grantAll", what: "permanent", kws: ["hexproof", "indestructible"] }];
  if ((m = s.match(new RegExp(`^you and permanents you control gain hexproof from (${COLOR}) and from (${COLOR}) until end of turn$`)))) return [{ type: "guardPlayer", until: "eot", hexColors: [COLORS[m[1]], COLORS[m[2]]] }];
  if ((m = s.match(new RegExp(`^draw a card if an opponent has cast a (${COLOR}) or (${COLOR}) spell this turn$`)))) return [{ type: "ifCond", cond: { kind: "oppCastColor", colors: [COLORS[m[1]], COLORS[m[2]]] }, effects: [{ type: "draw", who: { k: "you" }, n: 1 }] }];
  if ((m = s.match(/^(permanents|creatures) your opponents control lose ([a-z, ]+?) until end of turn$/)) || (m = s.match(/^until end of turn, (permanents|creatures) your opponents control lose ([a-z, ]+?)(?: and can't have [a-z ]+)?$/))) {
    const kws = keywordList(m[2]);
    return kws ? [{ type: "loseKwAll", what: m[1].replace(/s$/, ""), kws }] : null;
  }

  // Ziele ändern
  if ((m = s.match(/^change the target of (target (?:spell|spell or ability|activated or triggered ability|instant or sorcery spell)) with a single target$/))) {
    specs.push({ kind: /or ability$/.test(m[1]) && m[1].includes("spell") ? "spellOrAbility" : m[1] === "target activated or triggered ability" ? "ability" : m[1].includes("instant") ? "instantOrSorcerySpell" : "spell", singleTarget: true });
    return [{ type: "retarget", t: specs.length - 1 }];
  }

  // Hand ansehen
  if (/^look at (target (?:player|opponent))'s hand$/.test(s)) {
    const t = h.addTarget(specs, s.match(/target (?:player|opponent)/)[0]);
    return t === null ? null : [{ type: "revealHand", t }];
  }

  // Opfern
  if ((m = s.match(/^(each player|each opponent|each other player|that player) sacrifices (an?|one|two|three|four|five|six|ten|thirteen) (.+?) of their choice$/)) || (m = s.match(/^(each player|each opponent|each other player) sacrifices (an?|one|two|three) (.+)$/))) {
    const spec = h.groupSpec(m[3]);
    if (!spec || spec.ctrl || !numberOf(m[2])) return null;
    return [{ type: "sacrifice", who: WHO[m[1]], what: "permanent", spec, ...(numberOf(m[2]) > 1 ? { n: numberOf(m[2]) } : {}) }];
  }
  if ((m = s.match(/^sacrifice (two|three) (lands|creatures|artifacts|permanents)$/))) return [{ type: "sacrifice", who: { k: "you" }, what: m[2].replace(/s$/, ""), n: numberOf(m[1]) }];

  // Boni mit berechneter Größe
  if ((m = s.match(/^(?:until end of turn, )?(creatures you control|other creatures you control|each creature|all creatures|each other creature) (?:gains? ([a-z, ]+?) and )?gets? ([+-])x\/([+-])x(?: until end of turn)?(?:, where x is (.+))?$/)) && /until end of turn/.test(s)) {
    const kws = keywordList(m[2]);
    if (!kws) return null;
    const effect = { type: "pumpAll", scope: /you control/.test(m[1]) ? "you" : "all", p: m[3] === "-" ? "-X" : "X", th: m[4] === "-" ? "-X" : "X", kws, ...(/other/.test(m[1]) ? { spec: { another: true } } : {}) };
    if (!m[5]) return [effect];
    const q = parseQuantity(m[5], phrase => h.parseTargetSpec(phrase));
    return q ? attachQuantity([effect], q) : null;
  }
  if ((m = s.match(/^double the number of \+1\/\+1 counters on (~|each creature you control|target creature(?: you control)?|it)$/))) {
    if (m[1] === "~") return [{ type: "doubleCounters", self: true }];
    if (m[1].startsWith("each")) return [{ type: "doubleCounters", all: true }];
    if (m[1] === "it") return last >= 0 ? [{ type: "doubleCounters", t: last }] : null;
    const t = h.addTarget(specs, m[1]);
    return t === null ? null : [{ type: "doubleCounters", t }];
  }

  // „… unless that player pays {X}, where X is ~'s power“
  if ((m = s.match(/^(.+?) unless that player pays \{X\}, where x is (.+)$/))) {
    const inner = h.parseSentence(m[1], specs);
    const costQ = parseQuantity(m[2], phrase => h.parseTargetSpec(phrase));
    return inner && costQ && !unboundX(inner) ? [{ type: "payGateQ", costQ, payer: { k: "subject" }, effects: inner }] : null;
  }

  // Ländersuche des gegnerischen Kontrolleurs (Boseiju)
  if (/^(?:that player|its controller) may search their library for a land card with a basic land type, put it onto the battlefield, then shuffle$/.test(s) && last >= 0) return [{ type: "search", forWho: { k: "controllerOf", t: last }, what: "land", filter: { anyTypes: ["land"], subtypes: ["plains", "island", "swamp", "mountain", "forest"] }, label: "Land mit Grundlandtyp", to: "battlefield", tapped: false, count: 1, upTo: true }];

  // Friedhof: Wahl erst beim Auflösen („return a creature or planeswalker card from your graveyard to your hand“)
  if ((m = s.match(/^return (an?|two|up to two) ([a-z]+(?:(?:,? or |, )[a-z]+)*) cards? from your graveyard to your hand$/))) {
    const filter = m[2] === "permanent" ? { nonTypes: ["instant", "sorcery"] } : h.castFilter(`${m[2]} spell`);
    return filter ? [{ type: "gyPick", filter, n: /two/.test(m[1]) ? 2 : 1, ...(m[1].startsWith("up") ? { upTo: true } : {}) }] : null;
  }
  if (s === "choose two target creature cards in your graveyard") {
    specs.push({ kind: "gyCreature" }, { kind: "gyCreature" });
    return [{ type: "noop" }];
  }
  if (s === "if you do, return the chosen cards to the battlefield tapped" && last >= 1) return [{ type: "ifDid", effects: [last - 1, last].map(t => ({ type: "reanimate", t, to: "battlefield", counters: 0, tapped: true })) }];

  // Viel gespielte Einzeltexte
  if ((m = s.match(/^attach (?:it|~) to (target (?:[a-z]+ )?creature you control)$/))) {
    const t = h.addTarget(specs, m[1]);
    return t === null ? null : [{ type: "attach", t }];
  }
  if (s === "for each token you control, create a token that's a copy of that permanent") return [{ type: "copyEachToken" }];
  if (s === "target creature you control deals damage equal to its power to each other creature and each opponent") {
    const t = h.addTarget(specs, "target creature you control");
    return t === null ? null : [{ type: "igniteAll", t }];
  }
  if ((m = s.match(/^for each opponent, create an? (\d+)\/(\d+) ([a-z ]+?) creature token that's tapped and attacking that player(?: or a planeswalker they control)?$/))) {
    const made = h.parseSentence(`create a tapped and attacking ${m[1]}/${m[2]} ${m[3].replace(/ ([a-z]+)$/, (all, word) => ` ${word[0].toUpperCase()}${word.slice(1)}`)} creature token`, specs);
    return made?.length === 1 && made[0].type === "token" ? [{ ...made[0], eachOppAttack: true }] : null;
  }
  if ((m = s.match(/^each (creature you control with power \d+ or (?:greater|less)) gets \+(\d+)\/\+(\d+)(?: and gains ([a-z, ]+?))? until end of turn$/))) {
    const spec = h.groupSpec(m[1].replace(" you control", ""));
    const kws = keywordList(m[4]);
    return spec && kws ? [{ type: "pumpAll", scope: "you", p: Number(m[2]), th: Number(m[3]), kws, spec }] : null;
  }
  if (s === "the next spell you cast this turn can't be countered") return [{ type: "nextSure" }];

  // Kreaturentyp wählen
  if (s === "choose a creature type") return [{ type: "chooseTypeNow" }];
  if ((m = s.match(/^(destroy|exile|return) all creatures that aren't of the chosen type(?: to their owners' hands)?$/))) return [{ type: "groupAct", act: m[1] === "return" ? "bounce" : m[1], spec: { kind: "creature", notChosenType: true } }];
  if (/^draw a card for each permanent you control of that type$/.test(s)) return [{ type: "draw", who: { k: "you" }, n: "X", xRef: { kind: "count", spec: { kind: "permanent", chosenType: true }, who: "you" } }];

  if (s === "that player discards a card and you untap all lands you control") return [{ type: "discard", who: { k: "subject" }, n: 1 }, { type: "untapAllMine", what: "land" }];
  if (s === "untap all lands you control") return [{ type: "untapAllMine", what: "land" }];
  if ((m = s.match(/^untap (another )?(target (?:artifact|permanent|land))$/))) {
    const t = h.addTarget(specs, `${m[1] ?? ""}${m[2]}`);
    return t === null ? null : [{ type: "untap", t }];
  }
  if ((m = s.match(/^look at the top x cards of your library, where x is (.+?)$/))) {
    const q = parseQuantity(m[1], phrase => h.parseTargetSpec(phrase));
    return q ? [{ type: "lookTopX", xRef: q, n: "X" }] : null;
  }
  if (s === "put up to one of them on top of your library and the rest on the bottom of your library in a random order") return [{ type: "keepOneOnTop" }];
  if (s === "if x is greater than or equal to the number of cards in your library, you win the game") return [{ type: "winIfDeep" }];
  return null;
}

/** Zusätzliche Bestandteile von Aktivierungskosten; `null`, wenn unbekannt. */
export function stapleAbilityCost(part, h) {
  const s = part.toLowerCase();
  let m;
  if (s === "exile ~ from your hand") return { exileFromHand: true };
  if (s === "pay life equal to the number of colors in your commanders' color identity") return { extra: { kind: "life", n: "identity" } };
  if (s === "discard your hand") return { discardHand: true };
  if ((m = s.match(/^sacrifice (an?|another|two|three|four|five|ten) (other )?(.+)$/))) {
    const spec = h.groupSpec(m[3].replace(/ and\/or /g, " or ").split(" or ").map(word => (numberOf(m[1]) > 1 ? word.replace(/s$/, "") : word)).join(" or "));
    if (!spec || spec.ctrl) return null;
    return { extra: { kind: "sacrifice", what: "permanent", spec, n: numberOf(m[1]), other: m[1] === "another" || Boolean(m[2]) } };
  }
  if ((m = s.match(/^exile (an?|two|three|four) (creature |instant |sorcery |land |artifact )?cards? from your graveyard$/))) return { extra: { kind: "exileGrave", n: numberOf(m[1]), ...(m[2] ? { what: m[2].trim() } : {}) } };
  if ((m = s.match(/^return (an?|two) (.+?) you control to its owner's hand$/))) {
    const spec = h.groupSpec(m[2]);
    return spec ? { extra: { kind: "return", n: numberOf(m[1]), spec } } : null;
  }
  return null;
}

/** „This ability costs {1} less to activate for each legendary creature you control.“ → [restlicher Text, Regel] */
export function splitAbilityDiscount(text, h) {
  const m = text.match(/^(.*?)\s*~ ability costs \{(\d+)\} less to activate for each (.+?)\.?$/i) ?? text.match(/^(.*?)\s*this ability costs \{(\d+)\} less to activate for each (.+?)\.?$/i);
  if (!m) return null;
  const q = parseForEach(m[3], phrase => h.parseTargetSpec(phrase));
  return q ? { text: m[1], costLess: { amount: Number(m[2]), q } } : null;
}
