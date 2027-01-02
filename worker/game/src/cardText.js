import { waveCost, waveRewrite } from "./waveText.js";
import { familySpec, setFamilyHelpers } from "./familyText.js";
import { scriptText } from "./scripts.js";
import { rareLine } from "./rareText.js";
import { fanEarly, fanTrigger } from "./fanText.js";
import { gemJoin } from "./gemText.js";
import { describePopular, popularLine, popularSentence } from "./popularText.js";
import { tapLine, tapSentence } from "./tapText.js";
import { describeTap } from "./tapEffects.js";
import { costSentence, describeCost, discountLine, ownAbilityCost } from "./discountText.js";
import { describePrevent, joinShield, preventLine, preventSentence } from "./preventText.js";
import { describeLimit, limitLine, limitSentence, makesGroup, needsGroup, splitLimits, splitOtherwise } from "./limitText.js";
import { amendLast, describeReplace, replaceLine, replaceSentence } from "./replaceText.js";
import { controlSentence, describeControl } from "./controlText.js";
import { cloneLine, copySentence, describeCopy, readExceptions } from "./copyText.js";
import { foldTables, unfoldTables, mechLine, mechRewrite, mechSpellLine, mechSentence, setConditionHelpers } from "./mechText.js";
import { bindEach, turnWatch } from "./peakText.js";
import { backupCard, cardVersions, copyKeyword, curseCard, stagedCard } from "./keywordText.js";
import { laterCost, laterLine, laterSentence } from "./laterText.js";
import { searchSentence } from "./searchText.js";
import { costLine, emblemSentence } from "./costText.js";
/**
 * Kartentext → Spielregeln. Liest den englischen Oracle-Text einer Karte und übersetzt die häufigen Effekte in
 * ausführbare Bausteine (Karten ziehen, Schaden, Leben, Zerstören, Exil, Zurück auf die Hand, Marker, Spielsteine,
 * Neutralisieren, Wühlen, Suchen, Abwerfen, Mana …), samt Zielen, Auslösern („When ~ enters“, „dies“, „attacks“) und
 * aktivierten Fähigkeiten (Kosten {T} und Mana, Loyalitätsfähigkeiten).
 *
 * Alles, was nicht eindeutig verstanden wird (Bedingungen, „für jedes“, X, Modi, Dauereffekte …), landet in `unparsed`
 * bzw. `notes`. Der Spielkern öffnet dafür ein manuelles Fenster, statt etwas Falsches zu automatisieren.
 */
import { damageLine, damageSentence, describeDamage } from "./damageText.js";
import { broadLine, broadSentence, describeAlter } from "./broadText.js";
import { manaRider, parseManaLine } from "./manaText.js";
import { SUBTYPES } from "./subtypes.js";
import { KEYWORDS, parseManaCost, typesOf } from "./cardFacts.js";
import { commonEvent, commonLine, commonSentence, expandKeywords } from "./commonText.js";
import { watchEvent, watchStep } from "./watchEvents.js";
import { protectionRule, splitAbilityDiscount, stapleAbilityCost, stapleCost, stapleEvent, stapleLine, stapleSentence } from "./stapleText.js";
import { activationLimits, countsEvent, enchantSpec, moreLine, moreSentence } from "./moreText.js";
import { attachQuantity, bindX, parseCondition, parseCopyExceptions, parseForEach, parseQuantity, rewriteEqualTo, singular, unboundX, usesX } from "./quantity.js";

const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
const N = "(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|\\d+|x)";
const num = text => (/^\d+$/.test(text) ? Number(text) : String(text).toLowerCase() === "x" ? "X" : (WORDS[String(text).toLowerCase()] ?? null));

const WHO = "(you|target player|target opponent|each opponent who lost life this turn|each opponent|each player|they|that player)";

/** Entfernt Erinnerungstext und ersetzt den Kartennamen durch „~“. */
const NAME_TITLES = new Set(["the", "lord", "lady", "captain", "lieutenant", "commander", "general", "chief", "sir", "king", "queen", "prince", "princess", "ensign", "doctor", "admiral", "master", "maester", "summon:", "ultimate"]);

/** Kurzformen legendärer Namen, mit denen der Kartentext auf sich selbst verweist („Loran“ für „Loran of the Third Path“). */
function shortNames(name) {
  const base = String(name ?? "").split(",")[0].split(" of ")[0].trim();
  const words = base.split(/\s+/).filter(Boolean);
  const out = [];
  if (base && base !== String(name ?? "").split(",")[0].trim() && base.length >= 4) out.push(base);
  if (words.length >= 2) {
    out.push(`${words[0]} ${words[words.length - 1]}`);
    if (!NAME_TITLES.has(words[0].toLowerCase()) && words[0].length >= 4) out.push(words[0]);
    if (words[words.length - 1].length >= 4 && !NAME_TITLES.has(words[words.length - 1].toLowerCase())) out.push(words[words.length - 1]);
  }
  return out;
}

export function normalizeText(oracleText, name, legendary = false) {
  let text = String(oracleText ?? "").split("//")[0].replace(/\([^)]*\)/g, "").replace(/[\u2018\u2019]/g, "'");
  const names = [...new Set([name, String(name ?? "").split(",")[0]])].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const item of names) text = text.split(item).join("~");
  if (legendary) {
    for (const item of shortNames(name).sort((a, b) => b.length - a.length)) {
      text = text.replace(new RegExp(`\\b${item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b(?=('s|\\s+(?:enters|dies|attacks|blocks|deals|gets|gains|has|can't|becomes|is|was|explores|and|or)\\b|[.,]))`, "g"), "~");
    }
  }
  // „Zur the Enchanter“ → „Zur“, „Arcanis the Omnipotent“ → „Arcanis“, „Karlov of the Ghost Council“ → „Karlov“
  const given = legendary && String(name ?? "").match(/^([A-Z][\p{L}'-]{2,}) (?:the|of) /u)?.[1];
  if (given && !NAME_TITLES.has(given.toLowerCase()) && !SUBTYPES.has(given.toLowerCase())) text = text.replace(new RegExp(`\\b${given}\\b(?=\\s+(?:enters|dies|attacks|blocks|deals|gets|gains|has|can't|becomes|is|to|from|and|or|unless|on)\\b|'s|[.,:])`, "g"), "~");
  text = text.replace(/(choose a creature type\.)[ \t]+/gi, "$1\n");
  text = text.replace(/\bAs it enters\b/g, "As ~ enters").replace(/\. (?=As ~ enters)/g, ".\n");
  text = text.replace(/\bthis (creature|permanent|artifact|enchantment|land|planeswalker|spell|equipment|aura|vehicle|spacecraft|saga|planet|card|token)\b/gi, "~");
  text = text.replace(/ +([.,;])/g, "$1");
  return text
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
}

const isKeywordLine = line => {
  const parts = line.split(/[,;]/).map(part => part.trim().toLowerCase().replace(/ \{.*$/, "").replace(/ \d+$/, ""));
  return parts.length > 0 && parts.every(part => KEYWORDS.includes(part) || part === "ward");
};

// ---------------------------------------------------------------------------
// Ziele
// ---------------------------------------------------------------------------
const TARGET_KINDS = [
  [/^target creature or planeswalker$/, "creatureOrPlaneswalker"],
  [/^target artifact or enchantment$/, "artifactOrEnchantment"],
  [/^target nonland permanent$/, "nonland"],
  [/^target creature you control$/, "myCreature"],
  [/^target card (?:from|in) your graveyard$/, "gyAny"],
  [/^target card (?:from|in) a graveyard$/, "gyAnyPlayer"],
  [/^target creature card (?:from|in) a graveyard$/, "gyCreatureAny"],
  [/^target land card (?:from|in) a graveyard$/, "gyLandAny"],
  [/^target instant or sorcery card (?:from|in) a graveyard$/, "gyInstSorcAny"],
  [/^target creature card (?:from|in) your graveyard$/, "gyCreature"],
  [/^target instant or sorcery card (?:from|in) your graveyard$/, "gyInstSorc"],
  [/^target artifact card (?:from|in) your graveyard$/, "gyArtifact"],
  [/^target enchantment card (?:from|in) your graveyard$/, "gyEnchantment"],
  [/^target land card (?:from|in) your graveyard$/, "gyLand"],
  [/^target permanent card (?:from|in) your graveyard$/, "gyPermanent"],
  [/^target creature$/, "creature"],
  [/^target artifact$/, "artifact"],
  [/^target enchantment$/, "enchantment"],
  [/^target planeswalker$/, "planeswalker"],
  [/^target land$/, "land"],
  [/^target permanent$/, "permanent"],
  [/^(any target|target creature or player|target creature, planeswalker, or player)$/, "any"],
  [/^target player or planeswalker$/, "playerOrPlaneswalker"],
  [/^target opponent or planeswalker$/, "opponentOrPlaneswalker"],
  [/^target player$/, "player"],
  [/^target opponent$/, "opponent"],
  [/^target spell$/, "spell"],
  [/^target creature spell$/, "creatureSpell"],
  [/^target noncreature spell$/, "noncreatureSpell"],
  [/^target instant or sorcery spell$/, "instantOrSorcerySpell"]
];

/** Ziel-Angabe → Ziel-Art (oder `null`, wenn nicht unterstützt). */
function targetKind(phrase) {
  const text = phrase.trim().toLowerCase();
  for (const [pattern, kind] of TARGET_KINDS) if (pattern.test(text)) return kind;
  return null;
}

const BASE_NOUNS = {
  creature: "creature", permanent: "permanent", artifact: "artifact", enchantment: "enchantment", land: "land", planeswalker: "planeswalker",
  "creature or planeswalker": "creatureOrPlaneswalker", "artifact or enchantment": "artifactOrEnchantment"
};
const COLOR_LETTERS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const FILTER_KEYWORDS = "flying|reach|trample|haste|deathtouch|lifelink|vigilance|menace|first strike|defender";

/** Zielangaben mit Bedingungen: „another target nonland permanent an opponent controls“, „target tapped creature“ … */
function parseTargetSpec(phrase) {
  if (/^target nonbasic$/i.test(phrase.trim())) return { kind: "land", nonbasic: true };
  if (/\bnoncreature tokens?\b/i.test(phrase)) {
    const token = parseTargetSpec(phrase.replace(/\bnoncreature token/i, "token"));
    return token && { ...token, nonTypes: [...(token.nonTypes ?? []), "creature"] };
  }
  return plainTargetSpec(phrase) ?? familySpec(phrase, parseTargetSpec);
}

function plainTargetSpec(phrase) {
  const m = phrase.trim().toLowerCase().match(/^(another )?target (.+)$/);
  if (!m) return null;
  let rest = m[2];
  const spec = {};
  if (m[1]) spec.another = true;
  let c;
  if ((c = rest.match(/^(.+) attacking you$/))) {
    rest = c[1];
    spec.attacking = true;
    spec.attackingYou = true;
  }
  // „with mana value X or less“, „with power less than or equal to the number of …“
  if ((c = rest.match(/^(.+) with (mana value|power|toughness) (?:(x)( or less| or greater)?( an opponent controls| you control| you don't control)?|((?:less|greater) than or )?equal to (.+))$/))) {
    const q = c[3] ? "X" : /\b(?:it|its|that|those|this way|target|chosen)\b/.test(c[7]) ? null : parseQuantity(c[7], text => parseTargetSpec(text));
    if (!q) return null;
    rest = `${c[1]}${c[5] ?? ""}`;
    const word = c[4] ?? c[6] ?? "";
    spec.limit = { of: c[2] === "mana value" ? "mv" : c[2], op: /less/.test(word) ? "lte" : /greater/.test(word) ? "gte" : "eq", q };
  }
  // „creature you control with flying“ → „creature with flying you control“ (Kontrolleur steht dann hinten)
  if ((c = rest.match(/^(.+?) (you control|an opponent controls|you don't control) ((?:with|without) .+)$/))) rest = `${c[1]} ${c[3]} ${c[2]}`;
  if ((c = rest.match(/^(.+) defending player controls( with power less than ~'s power)?$/))) {
    rest = c[1];
    spec.ctrl = "opp";
    spec.defending = true;
    if (c[2]) spec.weakerThanSource = true;
  }
  if ((c = rest.match(/^(.+) of the chosen type$/)) || (c = rest.match(/^(.+) of the chosen type( you control)$/))) {
    rest = `${c[1]}${c[2] ?? ""}`;
    spec.chosenType = true;
  }
  if ((c = rest.match(/^(artifact|creature|enchantment|land|planeswalker), (artifact|creature|enchantment|land|planeswalker),? (?:and\/or|or) (artifact|creature|enchantment|land|planeswalker)( you control| an opponent controls| you don't control)?$/)))
    return { kind: "permanent", anyTypes: [c[1], c[2], c[3]], ...(c[4] ? { ctrl: c[4] === " you control" ? "you" : "opp" } : {}), ...spec };
  if ((c = rest.match(/^artifact, enchantment, or nonbasic land( an opponent controls)?$/))) return { kind: "permanent", anyTypes: ["artifact", "enchantment", "land"], landNonbasic: true, ...(c[1] ? { ctrl: "opp" } : {}), ...spec };
  if ((c = rest.match(/^modified (.+)$/))) {
    rest = c[1];
    spec.modified = true;
  }
  if ((c = rest.match(/^(.+?)(?: each)? with power greater than its base power$/))) {
    rest = c[1];
    spec.pumped = true;
  }
  if ((c = rest.match(/^basic (plains|island|swamp|mountain|forest)( you control| an opponent controls)?$/))) return { kind: "land", basic: true, subtypes: [c[1]], ...(c[2] ? { ctrl: c[2] === " you control" ? "you" : "opp" } : {}), ...spec };
  if (/^noncreature artifact or noncreature enchantment$/.test(rest)) return { kind: "artifactOrEnchantment", nonTypes: ["creature"], ...spec };
  if ((c = rest.match(/^artifact, enchantment, or tapped creature an opponent controls$/))) return { kind: "permanent", anyTypes: ["artifact", "enchantment", "creature"], creatureTapped: true, ctrl: "opp", ...spec };
  if ((c = rest.match(/^(.+) that entered (?:the battlefield )?this turn$/))) {
    rest = c[1];
    spec.enteredThisTurn = true;
  }
  if ((c = rest.match(/^(.+) (an opponent controls|your opponents control|you don't control|you control)$/))) {
    rest = c[1];
    spec.ctrl = c[2] === "you control" ? "you" : "opp";
  }
  if ((c = rest.match(/^(.+) with mana value (\d+) or (greater|less)$/))) {
    rest = c[1];
    spec.mv = { op: c[3] === "greater" ? "gte" : "lte", n: Number(c[2]) };
  }
  if ((c = rest.match(/^(.+) with (?:lesser power|power less than ~'s power)$/))) {
    rest = c[1];
    spec.weaker = true;
  }
  if ((c = rest.match(/^(.+) with total power and toughness (\d+) or less$/))) {
    rest = c[1];
    spec.sumMax = Number(c[2]);
  }
  if ((c = rest.match(/^(.+) with power or toughness (\d+) or (greater|less)$/))) {
    rest = c[1];
    spec.either = { op: c[3] === "greater" ? "gte" : "lte", n: Number(c[2]) };
  }
  if ((c = rest.match(/^(.+) with (power|toughness) (\d+) or (greater|less)$/))) {
    rest = c[1];
    spec.stat = { of: c[2], op: c[4] === "greater" ? "gte" : "lte", n: Number(c[3]) };
  }
  if ((c = rest.match(/^(.+) with (?:a|an|one or more) ([+-]1\/[+-]1 )?counters? on (?:it|them)$/)) || (c = rest.match(/^(.+) with ()counters on (?:it|them)$/))) {
    rest = c[1];
    spec.counter = c[2] ? c[2].trim() : "any";
  }
  if ((c = rest.match(new RegExp(`^(.+) without (${FILTER_KEYWORDS})$`)))) {
    rest = c[1];
    spec.noKeyword = c[2];
  }
  if ((c = rest.match(new RegExp(`^(.+) with (${FILTER_KEYWORDS})$`)))) {
    rest = c[1];
    spec.keyword = c[2];
  }
  if (/^tokens?(?= |$)/.test(rest)) {
    rest = rest.replace(/^tokens?/, "permanent");
    spec.token = true;
  }
  if ((c = rest.match(/^(.+) tokens?$/)) && !/^(?:a|the)$/.test(c[1])) {
    rest = c[1];
    spec.token = true;
  }
  rest = rest.replace(/,\s+(?=non[a-z]+)/g, " ");
  if ((c = rest.match(/^(creature|artifact|land|planeswalker) or (vehicle|spacecraft|food|clue|treasure|equipment|aura)$/))) return { kind: "permanent", anyTypes: [c[1]], orSubtype: c[2], ...spec };
  const union = rest.match(/^(?:((?:non[a-z]+ )+))?((?:artifact|creature|enchantment|land|planeswalker)(?:, (?:artifact|creature|enchantment|land|planeswalker))*,? or (?:artifact|creature|enchantment|land|planeswalker))$/);
  if (union) {
    const anyTypes = union[2].split(/,? or |, /).map(word => word.trim());
    const out = { kind: "permanent", anyTypes, ...spec };
    for (const word of (union[1] ?? "").trim().split(" ").filter(Boolean)) {
      const c2 = word.match(/^non(white|blue|black|red|green)$/);
      if (c2) out.nonColors = [...(out.nonColors ?? []), COLOR_LETTERS[c2[1]]];
      else out.nonTypes = [...(out.nonTypes ?? []), word.slice(3)];
    }
    return out;
  }
  if ((c = rest.match(/^(?:attacking or blocking|blocking or attacking) (.+)$/))) {
    rest = c[1];
    spec.inCombat = true;
  }
  if ((c = rest.match(/^(.+) that was dealt damage this turn$/))) {
    rest = c[1];
    spec.damaged = true;
  }
  let words = rest.split(" ");
  // Eigenschaftswörter vor einem Untertyp („nontoken Vampire“, „legendary Dragon“, „white Soldier“)
  const ADJ = { nontoken: ["token", false], token: ["token", true], legendary: ["legendary", true], nonlegendary: ["legendary", false], tapped: ["tapped", true], untapped: ["tapped", false], attacking: ["attacking", true], multicolored: ["tones", "many"], monocolored: ["tones", "one"], enchanted: ["enchanted", true] };
  while (words.length > 1 && (ADJ[words[0]] || COLOR_LETTERS[words[0]]) && !BASE_NOUNS[words.join(" ")] && !BASE_NOUNS[words[words.length - 1]] && /^[a-z]+$/.test(words[words.length - 1]) && !["card", "spell", "player", "opponent", "token", "ability"].includes(words[words.length - 1])) {
    const word = words.shift();
    if (COLOR_LETTERS[word]) spec.colors = [...(spec.colors ?? []), COLOR_LETTERS[word]];
    else spec[ADJ[word][0]] = ADJ[word][1];
  }
  rest = words.join(" ");
  // Untertypen als Ziel: „target Equipment you control“, „target Rebel you control“, „target Skeleton, Spirit, or Zombie“
  const last = words[words.length - 1];
  const subtypeList = rest.match(/^([a-z]+)(?:, ([a-z]+))*,? (?:or|and\/or) ([a-z]+)$/);
  if (!BASE_NOUNS[words.join(" ")] && !BASE_NOUNS[last] && /^[a-z]+$/.test(last) && !["card", "spell", "player", "opponent", "token", "ability"].includes(last)) {
    const names = subtypeList ? rest.split(/,? (?:or|and\/or) |, /).map(word => word.trim()) : [last];
    const kindOf = word =>
      ["equipment", "vehicle", "treasure", "food", "clue", "spacecraft", "blood", "map", "powerstone", "gold", "fortification", "contraption", "junk", "lander"].includes(word.replace(/s$/, ""))
        ? "artifact"
        : ["aura", "saga", "room", "shrine", "class", "case", "curse", "rune", "cartouche", "background"].includes(word.replace(/s$/, ""))
          ? "enchantment"
          : ["plains", "island", "swamp", "mountain", "forest", "desert", "gate", "cave", "town", "sphere"].includes(word.replace(/(?<=gate|cave|town)s$/, "").replace(/(?<!plain)s$/, word.endsWith("plains") ? "s" : ""))
            ? "land"
            : "creature";
    // Kartentypen in solchen Aufzählungen („artifacts and/or enchantments“, „creature, planeswalker, or battle“, „creatures of the chosen type“) sind keine Untertypen
    if (subtypeList || words.length === 1) {
      const typeOf = word => word.match(/^(artifact|creature|enchantment|land|planeswalker|battle)s?$/)?.[1];
      const anyTypes = names.map(typeOf).filter(Boolean);
      const others = names.filter(word => !typeOf(word));
      if (names.length === 2 && names[1] === "battle" && ["player", "opponent"].includes(names[0])) return { kind: `${names[0]}OrBattle`, ...spec };
      if (others.some(word => ["player", "opponent", "basic", "snow", "card", "spell", "ability"].includes(word))) return null;
      if (others.some(word => /^permanents?$/.test(word))) return names.length === 1 ? { kind: "permanent", ...spec } : null;
      if (anyTypes.length === 1 && others.length === 0 && anyTypes[0] !== "battle") return { kind: anyTypes[0], ...spec };
      if (anyTypes.length > 0) return { kind: "permanent", anyTypes, ...(others.length > 0 ? { orSubtype: others.length === 1 ? others[0].replace(/s$/, "") : others.map(word => word.replace(/s$/, "")) } : {}), ...spec };
      const kinds = [...new Set(names.map(kindOf))];
      return { kind: kinds.length === 1 ? kinds[0] : "permanent", subtypes: names.map(word => (word === "plains" ? word : word.replace(/s$/, ""))), ...spec };
    }
  }
  while (!BASE_NOUNS[words.join(" ")]) {
    const word = words.shift();
    if (!word || words.length === 0) return null;
    if (word === "tapped") spec.tapped = true;
    else if (word === "untapped") spec.tapped = false;
    else if (word === "attacking") spec.attacking = true;
    else if (word === "blocking") spec.blocking = true;
    else if (word === "legendary") spec.legendary = true;
    else if (word === "nontoken") spec.token = false;
    else if (word === "colorless") spec.colorless = true;
    else if (word === "nonbasic") spec.nonbasic = true;
    else if (word === "basic" && words.join(" ") === "land") spec.basic = true;
    else if (word === "snow") spec.snow = true;
    else if (word === "nonattacking") spec.notAttacking = true;
    else if (word === "equipped") spec.equipped = true;
    else if (word === "historic") spec.historic = true;
    else if (word === "multicolored") spec.tones = "many";
    else if (word === "monocolored") spec.tones = "one";
    else if (word === "enchanted") spec.enchanted = true;
    else if (word === "nonlegendary") spec.legendary = false;
    else if (COLOR_LETTERS[word]) spec.colors = [...(spec.colors ?? []), COLOR_LETTERS[word]];
    else if ((c = word.match(/^non(white|blue|black|red|green)$/))) spec.nonColors = [...(spec.nonColors ?? []), COLOR_LETTERS[c[1]]];
    else if ((c = word.match(/^non(artifact|land|creature|enchantment|planeswalker)$/))) spec.nonTypes = [...(spec.nonTypes ?? []), c[1]];
    else if (/^non-[a-z]+$/.test(word) && SUBTYPES.has(word.slice(4))) spec.nonSubtypes = [...(spec.nonSubtypes ?? []), word.slice(4)];
    else if (words.join(" ") === "creature" && SUBTYPES.has(word)) spec.subtypes = [word];
    else if (["artifact", "enchantment", "land"].includes(word)) spec.types = [...(spec.types ?? []), word];
    else return null;
  }
  return { kind: BASE_NOUNS[words.join(" ")], ...spec };
}

let variableTargets = 0;
const MAX_OPPONENT_TARGETS = 5; // höchstens sechs Spieler je Partie
const MAX_X_TARGETS = 5; // „up to X target …“: so viele optionale Ziele werden angeboten, gültig sind höchstens X

/** Verschiebt Zielindizes eines Effekts (für eingebettete Satzteile mit eigenen Zielen). */
function shiftEffectTargets(effect, base) {
  if (base === 0) return effect;
  const out = { ...effect };
  if (out.type === "withCard") return out; // eigene Zielliste
  if (typeof out.t === "number") out.t += base;
  if (typeof out.whose === "number") out.whose += base;
  if (out.to?.t !== undefined) out.to = { ...out.to, t: out.to.t + base };
  for (const key of ["a", "b", "who", "from", "of"]) if (["seize", "swapControl", "tokenOf", "turnInto"].includes(out.type) && out[key]?.t !== undefined) out[key] = { ...out[key], t: out[key].t + base };
  if (Array.isArray(out.effects)) out.effects = out.effects.map(item => shiftEffectTargets(item, base));
  return out;
}

/** Zielangabe aus einer Mehrzahl-Gruppe („lands you control“, „creatures your opponents control“, „nonland permanents“). */
function groupSpec(phrase) {
  const m = phrase.trim().match(/^(.+?)((?: that entered this turn| with .+| without .+)?(?: (?:you control|your opponents control|an opponent controls|you don't control))?(?: that entered this turn)?)$/);
  const head = m ? m[1] : phrase;
  return parseTargetSpec(`target ${singular(head)}${m ? m[2] : ""}`);
}

/**
 * Filter für Karten in Friedhof, Hand oder Bibliothek („non-Assassin historic“, „Aura and/or Equipment“, „creature … with mana value 3 or less“).
 * @returns {object|null}
 */
export function parseCardFilter(text) {
  let rest = text.trim().toLowerCase();
  const filter = {};
  let m;
  if ((m = rest.match(/^(.+?) with (mana value|power) (\d+|x) or (less|greater)$/))) {
    rest = m[1];
    filter[`${m[2] === "mana value" ? "mv" : "power"}${m[4] === "less" ? "Max" : "Min"}`] = m[3] === "x" ? "X" : Number(m[3]);
  }
  const words = rest.replace(/,? and\/or |,? or /g, " | ").replace(/,/g, " ").split(/\s+/).filter(Boolean);
  const TYPES = ["creature", "artifact", "enchantment", "land", "planeswalker", "instant", "sorcery", "battle"];
  for (const word of words) {
    if (word === "|") continue;
    if (TYPES.includes(word)) filter.anyTypes = [...(filter.anyTypes ?? []), word];
    else if (word === "permanent") filter.permanent = true;
    else if (word === "historic") filter.historic = true;
    else if (word === "multicolored" || word === "monocolored" || word === "colorless") filter[word] = true;
    else if (word === "outlaw") filter.subtypes = [...(filter.subtypes ?? []), "assassin", "mercenary", "pirate", "rogue", "warlock"];
    else if (word === "basic") filter.basic = true;
    else if (word === "nonbasic") filter.basic = false;
    else if (word === "snow") filter.snow = true;
    else if (word === "legendary") filter.legendary = true;
    else if (word === "nonlegendary") filter.legendary = false;
    else if (COLOR_LETTERS[word]) filter.colors = [...(filter.colors ?? []), COLOR_LETTERS[word]];
    else if ((m = word.match(/^non-?(creature|artifact|enchantment|land|planeswalker|instant|sorcery)$/))) filter.nonTypes = [...(filter.nonTypes ?? []), m[1]];
    else if ((m = word.match(/^non-([a-z]+)$/))) filter.nonSubtypes = [...(filter.nonSubtypes ?? []), m[1]];
    else if (/^[a-z]+$/.test(word) && !["card", "cards", "a", "an", "the"].includes(word)) filter.subtypes = [...(filter.subtypes ?? []), word.replace(/s$/, "")];
    else if (!["card", "cards"].includes(word)) return null;
  }
  // „artifact creature card“ ohne „or“/„and“: beides zugleich
  if (filter.anyTypes?.length > 1 && !words.some(word => word === "|" || word === "and")) {
    filter.allTypes = filter.anyTypes;
    delete filter.anyTypes;
  }
  return filter;
}

/** Nimmt ein Ziel in die Liste auf und gibt dessen Index zurück. */
function addTarget(specs, phrase) {
  const upTo = String(phrase).match(/^up to one (other |another )?(target .+)$/i);
  if (upTo) {
    const t = addTarget(specs, `${upTo[1] ? "another " : ""}${upTo[2]}`);
    if (t !== null) specs[t] = { ...specs[t], optional: true };
    return t;
  }
  const kind = targetKind(phrase);
  let spec = kind ? { kind } : parseTargetSpec(phrase);
  // „target <Filter> card from your/a graveyard“: Friedhofsziel mit beliebigem Filter
  const gy = !spec ? String(phrase).toLowerCase().match(/^target (.+?) cards?( with (?:mana value|power) (?:\d+|x) or (?:less|greater))? (?:from|in) (your|a|an opponent's) graveyard$/) : null;
  if (gy) {
    const filter = parseCardFilter(`${gy[1]}${gy[2] ?? ""}`);
    if (filter && !filter.subtypes?.some(word => !SUBTYPES.has(word))) spec = { kind: "gyFilter", zone: gy[3] === "your" ? "you" : gy[3] === "a" ? "any" : "opp", filter };
  }
  // „target blue spell“, „target enchantment, instant, or sorcery spell“, „target spell with mana value 1“, „target spell you don't control“
  const spell = !spec ? String(phrase).toLowerCase().match(/^target ((?:.+ )?spell(?: with .+?)?)( you control| you don't control| an opponent controls)?$/) : null;
  if (spell) {
    const plain = spell[1] === "spell";
    const filter = plain ? null : genericCastEvent(`you cast ${spell[1]}`)?.castFilter;
    if (filter || plain) spec = { kind: "spell", ...(filter ? { filter } : {}), ...(spell[2] ? { ctrl: spell[2] === " you control" ? "you" : "opp" } : {}) };
  }
  if (!spec) return null;
  specs.push(spec);
  return specs.length - 1;
}

function parseWho(text, specs) {
  const lower = String(text ?? "you").toLowerCase();
  if (lower === "you") return { k: "you" };
  if (lower === "each opponent") return { k: "eachOpp" };
  if (lower === "each opponent who lost life this turn") return { k: "eachOppLostLife" };
  if (lower === "they" || lower === "that player") return { k: "subject" };
  if (lower === "each player") return { k: "each" };
  if (lower === "target player" || lower === "target opponent") {
    const t = addTarget(specs, lower);
    return t === null ? null : { k: "target", t };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Sätze → Effekte
// ---------------------------------------------------------------------------
const TYPE_WORDS = "(creature|land|artifact|enchantment|planeswalker|instant|sorcery|basic land|card)";

/** Sätze rund um „aufgedeckt/exiliert/gemillt auf diese Weise“ und ähnliche feste Folgen (Paket L). */
function parseRevealSentence(s, lower, specs) {
  let m;
  const inner = (text, own = specs) => {
    const mark = own.length;
    const out = parseSentence(text, own);
    if (!out) own.length = mark;
    return out;
  };
  const quantity = text => parseQuantity(text, phrase => parseTargetSpec(phrase));
  if (lower === "then shuffle") return [{ type: "shuffleLib" }];
  if (lower === "each player reveals the top card of their library, then draws a card") return [{ type: "parley" }];
  if (lower === "for each nonland card revealed this way, put a +1/+1 counter on ~") return [{ type: "counters", n: 1, kind: "+1/+1", self: true, perQ: { kind: "revealed", nonland: true } }];
  if (lower === "~ deals x damage to a random opponent") return [{ type: "damage", n: "X", to: { k: "randomOpp" } }];
  if ((m = s.match(/^if an? (artifact|creature|land|enchantment) card is revealed this way, (.+)$/i))) {
    const effects = inner(m[2]);
    return effects ? [{ type: "ifCond", cond: { kind: "revealedType", type: m[1].toLowerCase() }, effects }] : null;
  }
  if ((m = s.match(/^if you don't draw a card this way, (.+)$/i))) {
    const effects = inner(m[1]);
    return effects ? [{ type: "ifCond", cond: { kind: "notDrewThisWay" }, effects }] : null;
  }
  if ((m = s.match(/^if that card is still on top of your library, (.+)$/i))) {
    const effects = inner(m[1]);
    return effects ? [{ type: "ifCond", cond: { kind: "revealedOnTop" }, effects }] : null;
  }
  if ((m = lower.match(/^you may cast that card without paying its mana cost if that spell's mana value is equal to or less than (.+)$/))) {
    const q = quantity(m[1]);
    return q ? [{ type: "castTop", q }] : null;
  }
  if ((m = lower.match(/^(target opponent) exiles cards from the top of their library until they exile an instant, sorcery, or creature card$/))) {
    const t = addTarget(specs, m[1]);
    return [{ type: "digEach", who: { k: "target", t }, what: "instant|sorcery|creature", exile: true, last: true }];
  }
  if (/^if you cast a creature spell this way, it gains haste and "at the beginning of the end step, sacrifice (?:~|this creature)\.?"$/.test(lower)) return [{ type: "freeCastRider" }];
  if ((m = lower.match(/^(target opponent) exiles the top x cards of their library$/))) return [{ type: "exileTopOf", t: addTarget(specs, m[1]), n: "X" }];
  if (lower === "you may cast an instant or sorcery spell from among them without paying its mana cost") return [{ type: "castAmong", what: "instant|sorcery", free: true, from: "exiled" }];
  if (lower === "until end of turn, you may cast a spell from among those cards") return [{ type: "castAmong", what: "nonland", from: "milled" }];
  if (/^(?:then )?that player puts the rest on the bottom of their library in a random order$/.test(lower)) return [{ type: "digEachRest" }];
  if ((m = lower.match(/^(target opponent) may have you draw (two|three|four) cards$/))) {
    const t = addTarget(specs, m[1]);
    return [{ type: "may", who: { k: "target", t }, effects: [{ type: "draw", who: { k: "you" }, n: COUNT_WORDS[m[2]] }] }];
  }
  if ((m = lower.match(/^if the player doesn't, you mill (two|three|four) cards, then ~ deals damage to that player equal to the total mana value of those cards$/)) && specs.length > 0) {
    return [{ type: "ifCond", cond: { kind: "declined" }, effects: [{ type: "mill", who: { k: "you" }, n: COUNT_WORDS[m[1]] }, { type: "damage", n: "X", to: { k: "target", t: specs.length - 1 }, xRef: { kind: "milledTotal" } }] }];
  }
  if ((m = lower.match(/^search your library for an? ([a-z]+) card and reveal it$/))) return [{ type: "searchHold", what: m[1] }];
  if (lower === "if an opponent controls more lands than you, you may put that card onto the battlefield tapped") return [{ type: "heldToField", tapped: true, cond: { kind: "oppMoreLands" } }];
  if (lower === "if you don't put the card onto the battlefield, put it into your hand") return [{ type: "heldToHand" }];
  if ((m = lower.match(/^if you gained (\d+) or more life this turn, return that card to the battlefield instead$/)) && specs.length > 0) {
    return [{ type: "insteadIf", cond: { kind: "gainedLife", n: Number(m[1]) }, effects: [{ type: "reanimate", t: specs.length - 1, to: "battlefield", counters: 0 }] }];
  }
  if ((m = lower.match(/^when you do, (exile target creature defending player controls with power less than ~'s power until ~ leaves the battlefield)$/))) return inner(m[1]);
  if (lower === "if that creature has greater power than ~, put a number of +1/+1 counters on ~ equal to the difference" && specs.length > 0) {
    const q = { kind: "powerDiff", t: specs.length - 1 };
    return [{ type: "ifCond", cond: { kind: "quantityAtLeast", q, n: 1 }, effects: [{ type: "counters", n: "X", kind: "+1/+1", self: true, xRef: q }] }];
  }
  if ((m = lower.match(/^when you exile a card this way, (target creature you control) gets \+x\/\+0 until end of turn, where x is that card's mana value$/))) {
    return [{ type: "pump", t: addTarget(specs, m[1]), p: "X", th: 0, xRef: { kind: "exiledMv" } }];
  }
  if (lower === "you may play that card until you exile another card with ~") return [{ type: "playExiledUntilNext" }];
  if (lower === "if you do, ~ and that creature each get +2/+0 and gain haste until end of turn and attack this turn if able" && specs.length > 0) {
    const kws = ["haste", "must-attack"];
    const t = specs.length - 1;
    return [{ type: "ifDid", effects: [{ type: "pump", self: true, p: 2, th: 0 }, { type: "grantKw", self: true, kws }, { type: "pump", t, p: 2, th: 0 }, { type: "grantKw", t, kws }] }];
  }
  const SPELL_MV = { kind: "stat", ref: "it", stat: "mv" };
  if (lower === "you may pay x life, where x is that spell's mana value") return [{ type: "mayPayLife", n: "X", xRef: SPELL_MV }];
  if ((m = s.match(/^if you do, (create a 1\/1 colorless hero creature token) and put x \+1\/\+1 counters on it$/i))) {
    const made = inner(m[1]);
    return made ? [{ type: "ifDid", effects: [...made, { type: "countersLast", n: "X", kind: "+1/+1", xRef: SPELL_MV }] }] : null;
  }
  if (lower === "you may return target creature card with mana value equal to that spell's mana value from your graveyard to your hand") {
    specs.push({ kind: "gyCreature", mvOfSubject: true, optional: true });
    return [{ type: "reanimate", t: specs.length - 1, to: "hand", counters: 0 }];
  }
  if ((m = lower.match(/^exile (target creature an opponent controls) until an opponent becomes the monarch$/))) return [{ type: "exile", t: addTarget(specs, m[1]), untilMonarch: true }];
  if ((m = lower.match(/^choose (another target creature you control) and (target creature an opponent controls)$/))) {
    addTarget(specs, m[1]);
    addTarget(specs, m[2]);
    return [{ type: "noop" }];
  }
  if (lower === "you may have the chosen creatures fight each other" && specs.length === 2) return [{ type: "may", effects: [{ type: "fight", a: 0, b: 1 }] }];
  if (lower === "whenever a creature that fought this way dies this turn, you draw a card") return [{ type: "foughtDiesDraw" }];
  if ((m = lower.match(/^~ fights ((?:up to one )?(?:other |another )?target creature(?: an opponent controls| you don't control)?)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "fight", selfA: true, b: t }];
  }
  if ((m = lower.match(/^((?:put .+?, then )?)reveal cards from the top of your library until you reveal an? (land|artifact|enchantment|instant|sorcery) card$/))) {
    const before = m[1] ? inner(s.slice(0, m[1].length - ", then ".length)) : [];
    return before ? [...before, { type: "digUntil", what: m[2] }] : null;
  }
  if ((m = lower.match(/^put that card onto the battlefield( tapped)? and the rest on the bottom of your library in a random order$/))) return [{ type: "digRest", to: "battlefield", tapped: Boolean(m[1]) }];
  if (lower === "you may put a creature or spacecraft card from your hand onto the battlefield") return [{ type: "may", effects: [{ type: "handToField", what: "creature|spacecraft" }] }];
  if ((m = lower.match(/^it enters with x additional \+1\/\+1 counters on it if it's a creature and x additional charge counters on it if it's a spacecraft, where x is (.+)$/))) {
    const q = quantity(m[1]);
    return q ? [{ type: "enterBonus", q }] : null;
  }
  if ((m = lower.match(/^you may put an? ([a-z]+) card from your hand or graveyard onto the battlefield$/))) return [{ type: "handOrGyToField", what: m[1] }];
  if ((m = lower.match(/^the owner of (up to one target creature) draws (two|three) cards, then shuffles that creature into their library$/))) return [{ type: "ownerDrawShuffle", t: addTarget(specs, m[1]), n: COUNT_WORDS[m[2]] }];
  if ((m = lower.match(/^you and (target opponent) each draw (two|three) cards$/))) {
    const n = COUNT_WORDS[m[2]];
    return [{ type: "draw", who: { k: "you" }, n }, { type: "draw", who: { k: "target", t: addTarget(specs, m[1]) }, n }];
  }
  // Kartenpaket 1: die meistgespielten Karten
  if ((m = s.match(/^((?:counter|destroy|exile|return) target .+?) if it's (white|blue|black|red|green)$/i))) {
    const effects = inner(m[1]);
    return effects?.length === 1 && typeof effects[0].t === "number" ? [{ type: "ifCond", cond: { kind: "targetColor", t: effects[0].t, color: COLOR_LETTERS[m[2].toLowerCase()] }, effects }] : null;
  }
  if ((m = lower.match(/^counter (target .+)$/)) && !/ unless | if /.test(lower)) {
    const mark = specs.length;
    const t = addTarget(specs, m[1]);
    if (t !== null && specs[t].kind === "spell") return [{ type: "counterSpell", t }];
    specs.length = mark;
  }
  if ((m = lower.match(/^search your library for (a|an|one|two|three|up to one|up to two|up to three|up to four) (?:((?:(?!cards?\b)[a-z,\/-]+ )*))cards?( with (?:mana value|power) (?:\d+|x) or (?:less|greater))?, (?:reveal (?:it|them|that card|those cards), )?(?:and )?(put (?:it|them|that card|those cards) (?:into your hand|into your graveyard|onto the battlefield(?: tapped)?)|then shuffle and put (?:the|that) card on top(?: of (?:it|your library))?)(, discard a card at random)?(?:,? (?:then|and) shuffle(?: your library)?)?$/))) {
    const filter = parseCardFilter(`${m[2] ?? ""}card${m[3] ?? ""}`);
    if (!filter || /\bbasic\b|same|different|named|that|with/.test(m[2] ?? "") || filter.subtypes?.some(word => !SUBTYPES.has(word) && !["plain", "plains", "island", "swamp", "mountain", "forest", "gate", "desert", "cave", "town"].includes(word))) return null;
    const to = /on top/.test(m[4]) ? "top" : /graveyard/.test(m[4]) ? "graveyard" : /battlefield/.test(m[4]) ? "battlefield" : "hand";
    const search = { type: "search", what: "card", filter, label: `${m[2] ?? ""}card${m[3] ?? ""}`.trim(), to, tapped: / tapped/.test(m[4]), count: COUNT_WORDS[m[1].replace("up to ", "")] ?? 1, upTo: m[1].startsWith("up to") };
    return m[5] ? [search, { type: "discardRandom", n: 1 }] : [search];
  }
  if ((m = s.match(/^(.+?) at the beginning of the next turn's upkeep$/i)) || (m = s.match(/^at the beginning of the next turn's upkeep, (.+)$/i))) {
    const upTo = m[1].match(/^(its controller|you|that player) may draw up to (two|three) cards$/i);
    if (upTo) return [{ type: "nextUpkeep", who: /^its/i.test(upTo[1]) ? "targetController" : "you", effects: [{ type: "drawUpTo", n: COUNT_WORDS[upTo[2].toLowerCase()] }] }];
    const own = [];
    const text = m[1].replace(/^(?:you )?draws? /i, "Draw ");
    const effects = parseSentence(text, own);
    return effects && own.length === 0 ? [{ type: "nextUpkeep", who: "you", effects }] : null;
  }
  if ((m = s.match(/^at the beginning of your next upkeep, pay ((?:\{[^}]+\})+)$/i))) return [{ type: "nextUpkeep", who: "you", yours: true, effects: [{ type: "payOrLose", cost: m[1] }] }];
  if (lower === "if you don't, you lose the game") return [{ type: "noop" }];
  if ((m = s.match(/^(?!you may)(.+) unless that player pays ((?:\{[^}]+\})+)$/i)) && !/\{X\}/i.test(m[2])) {
    const effects = inner(m[1]);
    return effects ? [{ type: "payGate", cost: m[2], payer: { k: "subject" }, effects }] : null;
  }
  if (/^add \{[wubrgc]\} for each /.test(lower) || /^add an amount of \{[wubrgc]\} equal to /.test(lower)) {
    const symbol = s.match(/\{([WUBRGC])\}/i)[1].toUpperCase();
    const theirs = lower.match(/ for each card in (target (?:opponent|player))'s hand$/);
    if (theirs) return [{ type: "manaPer", symbol, handOf: addTarget(specs, theirs[1]) }];
    const q = / for each /.test(lower) ? parseForEach(lower.replace(/^add \{[wubrgc]\} for each /, ""), phrase => parseTargetSpec(phrase)) : quantity(lower.replace(/^add an amount of \{[wubrgc]\} equal to /, ""));
    return q ? [{ type: "manaPer", symbol, q }] : null;
  }
  if ((m = lower.match(/^((?:another )?target .+?) gains protection from the color of your choice until end of turn$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "protectAll", t }];
  }
  if (/^(?:it|that creature) gains protection from the color of your choice until end of turn$/.test(lower) && specs.length > 0) return [{ type: "protectAll", t: specs.length - 1 }];
  if (/^(?:~|it) gains protection from the color of your choice until end of turn$/.test(lower)) return [{ type: "protectAll", self: true }];
  if ((m = lower.match(/^((?:up to one )?(?:another )?target .+?) gains? ([a-z ,]+?) until end of turn$/)) || (m = lower.match(/^(it|that creature|that permanent|they|those creatures) gains? ([a-z ,]+?) until end of turn$/))) {
    const kws = m[2].split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim()).filter(Boolean);
    if (kws.length > 0 && kws.every(word => KEYWORDS.includes(word))) {
      if (!/target/.test(m[1])) return [{ type: "grantLast", kws }];
      const mark = specs.length;
      const t = addTarget(specs, m[1]);
      if (t !== null && !["player", "opponent", "any", "spell", "gyFilter"].includes(specs[t].kind)) return [{ type: "grantTarget", t, kws }];
      specs.length = mark;
    }
  }
  if ((m = lower.match(/^(target .+?) gets \+x\/\+(x|0) and gains ([a-z ,]+?) until end of turn$/))) {
    const kws = m[3].split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim()).filter(Boolean);
    const t = kws.every(word => KEYWORDS.includes(word)) ? addTarget(specs, m[1]) : null;
    return t === null ? null : [{ type: "pump", t, p: "X", th: m[2] === "x" ? "X" : 0 }, { type: "grantTarget", t, kws }];
  }
  if ((m = lower.match(/^double (?:the (power|power and toughness) of each creature you control|(target creature)'s (power|power and toughness)|~'s (power|power and toughness)) until end of turn$/))) {
    const both = /toughness/.test(m[1] ?? m[3] ?? m[4]);
    if (m[1]) return [{ type: "doubleStats", all: true, both }];
    return [m[2] ? { type: "doubleStats", t: addTarget(specs, m[2]), both } : { type: "doubleStats", self: true, both }];
  }
  if ((m = lower.match(/^return all (.+?) to their owners?'s?(?:'?) hands?$/))) {
    const spec = m[1] === "attacking creatures" ? { kind: "creature", attacking: true } : groupSpec(m[1].replace(/^other /, ""));
    return spec ? [{ type: "bounceAll", spec: { ...spec, ...(m[1].startsWith("other ") ? { another: true } : {}) } }] : null;
  }
  if ((m = lower.match(/^each creature deals (\d+) damage to its controller$/))) return [{ type: "creaturesHurtOwners", n: Number(m[1]) }];
  if ((m = lower.match(/^put (target .*card from (?:your|a) graveyard) on (top|the bottom) of (?:your|its owner's) library$/))) {
    const t = m[1] === "target card from your graveyard" ? specs.push({ kind: "gyFilter", zone: "you", filter: {} }) - 1 : m[1] === "target card from a graveyard" ? specs.push({ kind: "gyFilter", zone: "any", filter: {} }) - 1 : addTarget(specs, m[1]);
    return t === null ? null : [{ type: "gyToLibrary", t, to: m[2] === "top" ? "top" : "bottom" }];
  }
  if (/^put ~ on top of its owner's library$/.test(lower)) return [{ type: "topSelf" }];
  if (lower === "each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield") return [{ type: "livingDeath" }];
  if ((m = lower.match(/^(target opponent|target player|each opponent) loses that much life$/))) return [{ type: "life", who: m[1] === "each opponent" ? { k: "eachOpp" } : { k: "target", t: addTarget(specs, m[1]) }, n: 0, nFromDamage: true, negate: true }];
  if (lower === "spells you control can't be countered this turn") return [{ type: "noCounterTurn" }];
  if ((m = s.match(/^(create an? [A-Z][a-z]+ token) or (an? [A-Z][a-z]+ token)$/i))) {
    const first = inner(m[1]);
    const second = first ? inner(`create ${m[2]}`) : null;
    return second ? [{ type: "either", options: [{ label: m[1], effects: first }, { label: `create ${m[2]}`, effects: second }] }] : null;
  }
  // Paket M
  if ((m = lower.match(/^you may put an? ([a-z]+(?: or [a-z]+)?) creature card from among them onto the battlefield$/))) return [{ type: "lookTake", what: m[1].replace(" or ", "|"), count: 1, optional: true, to: "battlefield" }];
  if ((m = s.match(/^search your library and\/or graveyard for a basic land card or a card named ([^,]+?),? (?:reveal it, )?(?:and )?put it into your hand$/i))) return [{ type: "searchBoth", name: m[1] }];
  if (/^(?:then )?starting with the next opponent in turn order, each opponent chooses a creature card in your graveyard that hasn't been chosen$/.test(lower)) return [{ type: "oppsPickGy" }];
  if (lower === "return each card chosen this way to the battlefield under your control") return [{ type: "returnPicked" }];
  if (lower === "that creature deals damage equal to its power to any target") return [{ type: "subjectDamage", t: addTarget(specs, "any target") }];
  if ((m = lower.match(/^put (a|one|two) \+1\/\+1 counters? on each of up to (one|two|three) ((?!target)[a-z]+s) you control$/))) {
    const spec = groupSpec(`${m[3]} you control`);
    return spec ? [{ type: "countersChoose", n: m[1] === "two" ? 2 : 1, kind: "+1/+1", spec, max: COUNT_WORDS[m[2]] }] : null;
  }
  if (lower === "if it's a combat phase, you may end the combat phase") return [{ type: "ifCond", cond: { kind: "inCombat" }, effects: [{ type: "may", effects: [{ type: "endCombat" }] }] }];
  if ((m = lower.match(/^(artifact creatures|creatures) you control gain protection from the color of your choice until end of turn$/))) return [{ type: "protectAll", artifact: m[1].startsWith("artifact") }];
  if (lower === "choose target commander that entered this turn") {
    specs.push({ kind: "permanent", commander: true, enteredThisTurn: true });
    return [{ type: "noop" }];
  }
  if (lower === "put a +1/+1 counter on it if it's a creature and a loyalty counter on it if it's a planeswalker" && specs.length > 0) return [{ type: "forgeCounters", t: specs.length - 1 }];
  if (/^if damage would be dealt to that creature this turn, prevent that damage and put that many \+1\/\+1 counters on (?:it|~)$/.test(lower) && specs.length > 0) return [{ type: "absorbDamage", t: specs.length - 1 }];
  if ((m = s.match(/^until end of turn, whenever a creature deals combat damage to you, destroy that creature and (create .+)$/i))) {
    const made = inner(m[1]);
    return made ? [{ type: "vengeance", effects: [{ type: "destroySubject" }, ...made] }] : null;
  }
  if (lower === "return target creature card from your graveyard to the battlefield, then return up to two target aura and/or equipment cards from your graveyard to the battlefield attached to that creature") {
    const t = addTarget(specs, "target creature card from your graveyard");
    const mark = specs.length;
    for (let i = 0; i < 2; i += 1) specs.push({ kind: "gyFilter", zone: "you", filter: { subtypes: ["aura", "equipment"] }, optional: true, limitGroup: mark });
    return [{ type: "reanimate", t, to: "battlefield", counters: 0 }, { type: "reanimateAttach", t: mark, onto: t }, { type: "reanimateAttach", t: mark + 1, onto: t }];
  }
  if ((m = lower.match(/^whenever you cast a noncreature spell this turn, create a token that's a copy of a non-([a-z]+) token you control$/))) return [{ type: "turnTrigger", effects: [{ type: "copyOwnToken", not: m[1] }] }];
  if (lower === "each creature that convoked ~ connives") return [{ type: "conniveConvoked" }];
  if ((m = s.match(/^create ([A-Z][A-Za-z' ]+), a legendary (\d+)\/(\d+) colorless vehicle artifact token with ([a-z, ]+?) and crew (\d+)$/i))) {
    const kws = m[4].toLowerCase().split(/, /);
    if (kws.every(word => KEYWORDS.includes(word))) return [{ type: "vehicleToken", name: m[1], p: Number(m[2]), th: Number(m[3]), kws, crew: Number(m[5]) }];
  }
  if (lower === "flip a coin") return [{ type: "flipCoin" }];
  if (lower === "for each player, you choose from among the permanents that player controls an artifact, a creature, an enchantment, and a planeswalker") return [{ type: "arrogance" }];
  if (/^(?:then )?each player sacrifices all other nonland permanents they control$/.test(lower)) return [{ type: "arroganceSweep" }];
  if (lower === "exile each opponent's graveyard") return [{ type: "exileOppGraveyards" }];
  if (lower === "when you do, choose up to one target creature card exiled this way") return [{ type: "pickExiledCreature" }];
  if (lower === "create a token that's a copy of that card, except it's an artifact and it loses all other card types") return [{ type: "magiciteToken" }];
  if (lower === "each opponent exiles a card from their graveyard") return [{ type: "exileFromGys", who: { k: "eachOpp" }, min: 1 }];
  if (lower === "you may exile a card from your graveyard") return [{ type: "exileFromGys", who: { k: "you" }, min: 0 }];
  if (/^return each creature card you own exiled with (?:it|~) to the battlefield$/.test(lower)) return [{ type: "returnExiledWith" }];
  if (/^~ and that creature are goaded for as long as you control ~$/.test(lower) && specs.length > 0) return [{ type: "goadWhile", t: specs.length - 1 }];
  if (lower === "creatures you control gain flying until end of turn if a creature you control has flying") return [{ type: "shareKeywords", kws: ["flying"] }];
  if (lower === "the same is true for fear, first strike, double strike, landwalk, protection, trample, and vigilance") return [{ type: "shareKeywords", kws: ["fear", "first strike", "double strike", "trample", "vigilance"], landwalk: true, protection: true }];
  if (lower === "until end of turn, you don't lose this mana as steps and phases end") return [{ type: "stickyMana" }];
  if ((m = lower.match(/^until your next turn, creatures can't attack you unless their controller pays \{(\d+)\} for each of those creatures$/))) return [{ type: "attackTaxTurn", n: Number(m[1]) }];
  return null;
}

/** Ein einzelner Satz (ohne Schlusspunkt, kleingeschrieben außer Symbolen). Gibt Effekte zurück oder `null`. */
/** Satz lesen: erst die kartennahen Regeln, dann die häufigen Formulierungen aus commonText.js. */
/** „target creatures and/or planeswalkers your opponents control“ → Angabe für ein einzelnes Ziel */
const singularTargets = phrase => phrase.replace(/\b(creatures|planeswalkers|players|opponents|permanents|artifacts|battles|lands|enchantments|elves|[a-z]+s)\b(?! control)/g, word => (["opponents"].includes(word) && / control/.test(phrase) ? word : singular(word))).replace(/ and\/or | or /g, " or ");

/** Denselben Effekt auf ein anderes Ziel richten, auch innerhalb verschachtelter Effekte. */
function retarget(effect, from, to) {
  const move = value => (Array.isArray(value) ? value.map(move) : value && typeof value === "object" ? { ...Object.fromEntries(Object.entries(value).map(([key, part]) => [key, key === "to" || key === "by" ? move(part) : part])), ...(value.t === from ? { t: to } : {}) } : value);
  const next = { ...effect, ...(effect.t === from ? { t: to } : {}), ...(effect.rules ? { rules: move(effect.rules) } : {}), ...(effect.type === "damageTo" || effect.type?.startsWith("shield") ? { to: move(effect.to) } : {}), ...(effect.powerOf === from ? { powerOf: to } : {}) };
  return Array.isArray(next.effects) ? { ...next, effects: next.effects.map(item => retarget(item, from, to)) } : next;
}

function parseSentence(raw, specs) {
  // „For each creature destroyed this way, its controller creates …“: jeder bekommt so viele Token, wie er verloren hat
  const watch = turnWatch(raw, COMMON_HELPERS);
  if (watch) return watch;
  const gone = raw.trim().match(/^for each (?:creature|permanent|artifact|nonland permanent) (?:destroyed|put into a graveyard) this way, its controller creates (an? .+)$/i);
  if (gone) {
    const made = parsePlainSentence(`Create ${gone[1]}`, []);
    return made?.length === 1 && made[0].type === "token" ? [{ type: "tokensForGone", token: made[0] }] : null;
  }
  const parsed = parsePlainSentence(raw, specs);
  if (!parsed) return parsed;
  // „that player creates …“: der betroffene Spieler bekommt die Spielsteine, nicht du
  if (/^that player creates\b/i.test(raw.trim())) {
    const t = specs.findLastIndex(spec => ["player", "opponent"].includes(spec.kind));
    return parsed.map(effect => (["token", "namedToken"].includes(effect.type) && !effect.forWho ? { ...effect, forWho: t === -1 ? { k: "subject" } : { k: "target", t } } : effect));
  }
  // „They gain …“, „Sacrifice those creatures …“: meint die ganze Gruppe des vorigen Satzes
  if (/\b(?:they|them|those)\b/i.test(raw)) return parsed.map(effect => (["grantLast", "delayedLast"].includes(effect.type) ? { ...effect, many: true } : effect));
  return parsed;
}

function parsePlainSentence(raw, specs) {
  const mark = specs.length;
  const known = parseKnownSentence(raw, specs);
  if (known) return known;
  specs.length = mark;
  const common = commonSentence(raw, specs, COMMON_HELPERS);
  if (common) return common;
  specs.length = mark;
  const staple = stapleSentence(raw, specs, COMMON_HELPERS);
  if (staple) return staple;
  specs.length = mark;
  const emblem = emblemSentence(raw, { parseCard: parseCardText });
  if (emblem) return emblem;
  const search = searchSentence(raw, COMMON_HELPERS);
  if (search) return search;
  const damage = damageSentence(raw, specs, { ...COMMON_HELPERS, singularTargets });
  if (damage) return damage;
  specs.length = mark;
  specs.length = mark;
  const later = laterSentence(raw, specs, COMMON_HELPERS) ?? moreSentence(raw, specs, COMMON_HELPERS) ?? mechSentence(raw, specs, COMMON_HELPERS);
  if (later) return later;
  specs.length = mark;
  const control = controlSentence(raw, specs, COMMON_HELPERS);
  if (control) return control;
  specs.length = mark;
  const replaced = replaceSentence(raw, specs, COMMON_HELPERS);
  if (replaced) return replaced;
  specs.length = mark;
  const limited = limitSentence(raw, specs, COMMON_HELPERS);
  if (limited) return limited;
  specs.length = mark;
  const tapping = tapSentence(raw, specs, COMMON_HELPERS);
  if (tapping) return tapping;
  specs.length = mark;
  const prevented = preventSentence(raw, specs, COMMON_HELPERS);
  if (prevented) return prevented;
  specs.length = mark;
  const costs = costSentence(raw, COMMON_HELPERS);
  if (costs) return costs;
  const copies = copySentence(raw, specs, COMMON_HELPERS);
  if (copies) return copies;
  specs.length = mark;
  const broad = broadSentence(raw, specs, { ...COMMON_HELPERS, quotesOwnName });
  if (broad) return broad;
  specs.length = mark;
  const popular = !popularOn ? null : popularSentence(raw, specs, { ...COMMON_HELPERS, sentence: (text, list) => parsePlainSentence(text, list), parseCard: parseCardText, forEach: tail => parseForEach(tail, phrase => parseTargetSpec(phrase)), parseCardFilter });
  if (!popular) specs.length = mark;
  return popular;
}
/** „Flying, protection from red“, „Flying; banding“: Schutz und Banding stehen in einer eigenen Zeile, sonst gingen sie in der Aufzählung unter. */
function splitKeywords(line) {
  if (!/[,;] /.test(line) || !/protection from |banding/i.test(line) || /[.:"]/.test(line)) return [line];
  const plain = [];
  const special = [];
  for (const piece of line.split(/[,;] /)) {
    const word = piece.trim();
    if (KEYWORDS.includes(word.toLowerCase())) plain.push(word);
    else if (/^(?:protection from |banding$|[a-z]+ \d+$)/i.test(word)) special.push(word[0].toUpperCase() + word.slice(1));
    else if (special.length > 0 && /^(?:and )?from /i.test(word)) special.push(`${special.pop()} and ${word.replace(/^and /i, "")}`);
    else return [line];
  }
  return [...(plain.length > 0 ? [plain.join(", ")] : []), ...special];
}
/** „Exile target creature, then return it to the battlefield“: Die Karte kommt aus dem Exil zurück, nicht aus dem Friedhof. */
function fixFlickers(effects) {
  for (let i = 0; i < effects.length; i += 1) {
    if (Array.isArray(effects[i].effects)) fixFlickers(effects[i].effects);
    const back = effects[i];
    if (back.type !== "reanimate" || !back.subject || back.to !== "battlefield") continue;
    let from = i;
    while (from > 0 && effects[from - 1].type === "exile" && typeof effects[from - 1].t === "number") from -= 1;
    if (from === i) continue;
    const returned = effects.slice(from, i).map(({ t }) => ({ type: "flicker", t, control: back.ownerControl ? "owner" : "you", ...(back.counterKind ? { counterKind: back.counterKind } : {}), ...(back.tapped ? { tapped: true } : {}) }));
    effects.splice(from, i - from + 1, ...returned);
    i = from + returned.length - 1;
  }
}
/** Auslöser mit mehreren vollständigen Bedingungen („Whenever ~ dies or another artifact … , …“) → je Bedingung eine Zeile. */
function splitEvents(line) {
  let m;
  if ((m = line.match(/^(Whenever) ([^,]+), or (an? [^,]+), or (an? [^,]+), (.+)$/i))) return [m[2], m[3], m[4]].map(event => `Whenever ${event}, ${m[5]}`);
  if ((m = line.match(/^Whenever ~ dies or (another [^,]+ is put into a graveyard from the battlefield), (.+)$/i))) return ["~ dies", m[1]].map(event => `Whenever ${event}, ${m[2]}`);
  return [line];
}
/** popularText.js liest einen Satz erst, wenn ihn weder das Ganze noch seine Teile anders ergeben. */
let popularOn = true;
/** Worauf „it“/„that creature“ in einem Auslöser zeigt: { much, that, it } mit "self" (die Karte), "subject" (die auslösende Karte) oder `null`. */
let pronoun = null;
const WITH_SUBJECT = new Set(["creatureEnters", "permanentEnters", "creatureAttacks", "blockedBy", "w:attacks", "w:enters", "w:blockPair", "w:blocked", "w:blockedBy", "w:blocks", "w:blocksWhat", "w:damage", "w:tapped", "w:turnedUp"]);
function pronounOf(events, selfEvent, text) {
  const much = countsEvent(events, text);
  const died = events.every(event => ["dies", "creatureDies", "permanentDies"].includes(event.event) || (event.event === "w:leaves" && event.to === "graveyard"));
  const at = text.search(/\b(?:that (?:creature|permanent|artifact|land)|it)\b/i);
  const before = text.slice(0, Math.max(0, at)).replace(/[^.]*$/, "");
  if (at === -1 || /\b(?:create|search|reveal|look|exile|return|mill|put|target(?! opponent gains control| player gains control)|choose|cast)/i.test(before)) return { much, died, that: null, it: null };
  const that = events.every(event => WITH_SUBJECT.has(event.event) && !event.batch && !(event.sub?.self && !event.toSub && !["w:blockPair", "w:blocksWhat", "w:blockedBy"].includes(event.event)));
  const own = selfEvent && events.every(event => !["dies", "leaves", "selfCast"].includes(event.event));
  return { much, died, that: that ? "subject" : null, it: own ? "self" : that && !selfEvent ? "subject" : null };
}

/** „it“ meint in „When ~ enters, …“ die Karte selbst – außer der Satz davor (oder derselbe) bringt eine andere Karte ins Spiel. */
function ownPronouns(text) {
  let other = false;
  return text.split(/(?<=\.) /).map(sentence => {
    const brings = /\bcards?\b.* (?:to|onto) the battlefield\b/i.test(sentence) && !/\breturns? (?:it|~|this card)\b/i.test(sentence);
    const keep = brings || (other && /^(?:put|it|that)\b/i.test(sentence)) || /\beach [^.]* with [^.]*counters? on it\b/i.test(sentence);
    other = brings;
    return keep ? sentence : sentence.replace(/\b(on|it deals|returns?|gets?) (?:it|her|him)\b/g, match => match.replace(/\b(?:it|her|him)$/, "~"));
  }).join(" ");
}

export const COMMON_HELPERS = { condition: text => parseCondition(text, phrase => parseTargetSpec(phrase)), pronoun: () => pronoun, triggerEvent, lendOf, attachQuantity, parseQuantity, parseCardFilter: text => parseCardFilter(text), parseEffectText: text => parseEffectText(text), singular, parseSentence, addTarget, parseTargetSpec, groupSpec, isSubtype: word => SUBTYPES.has(word), castFilter: words => MANA_HELPERS.castFilter(words), manaRider: text => manaRider(text, COMMON_HELPERS), manaSpend: line => parseManaLine(line.replace(/^\{T\}: /, ""), MANA_HELPERS)?.spend ?? null, emblem: text => emblemSentence(text, { parseCard: parseCardText }), isKeyword: word => KEYWORDS.includes(word),
  understood: def => {
    const rules = parseCardText({ name: def.name, typeLine: def.typeLine, oracleText: def.oracleText });
    return [...rules.notes, ...rules.triggers.flatMap(item => item.unparsed), ...rules.activated.flatMap(item => item.unparsed)].length === 0 && !rules.spell?.effects?.length && !rules.spell?.unparsed?.length;
  } };
setConditionHelpers(COMMON_HELPERS);
setFamilyHelpers(COMMON_HELPERS);

/** Besteht die Aufzählung nur aus Schlüsselwörtern, die das Spiel kennt? Sonst darf kein Satz als verstanden gelten. */
const allKnown = list => list.split(/,\s*(?:and )?| and /).map(word => word.trim()).filter(Boolean).every(word => KEYWORDS.includes(word));

/** „that creature“, „those creatures“, „that player“ im Ersatzsatz meinen dasselbe wie der vorige Satz. */
function rebind(effect, before, sentence, cond) {
  const same = before.length === 1 && before[0].type === effect.type ? before[0] : null;
  if (effect.type === "pumpAll" && same && /\bthose creatures\b/i.test(sentence)) return { ...same, p: effect.p, th: effect.th };
  const aim = before.find(item => typeof item.t === "number");
  if (/^counters(?:Last)?$/.test(effect.type) && aim && (/\bon (?:it|that (?:creature|permanent))\b/i.test(sentence) || (cond.kind === "refFits" && !cond.subject)) && (effect.self || effect.subjectCard || effect.type === "countersLast")) {
    const { self: _s, subjectCard: _c, fallbackT: _f, ...rest } = effect;
    return { ...rest, type: "counters", t: aim.t };
  }
  const who = before.find(item => item.who)?.who;
  if (effect.who?.k === "subject" && who?.k === "target") return { ...effect, who };
  return effect;
}

/** Ziele, die nur die gekickte oder nur die normale Fassung eines Zaubers braucht. */
function markKicked(spell) {
  const kicked = spell.effects.filter(effect => effect.type === "ifCond" && effect.cond?.kind === "kicked");
  if (kicked.length === 0 || spell.specs.length === 0) return;
  const used = (value, found = new Set()) => {
    if (Array.isArray(value)) value.forEach(item => used(item, found));
    else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) if (["t", "a", "b", "whose"].includes(key) && typeof item === "number") found.add(item); else used(item, found);
    return found;
  };
  const [with_, without] = [used(kicked), used(spell.effects.filter(effect => !kicked.includes(effect)))];
  spell.specs = spell.specs.map((spec, index) => (with_.has(index) === without.has(index) || (without.has(index) && !spell.effects.some(effect => effect.type === "otherwise" && used(effect).has(index))) ? spec : { ...spec, when: with_.has(index) ? "kicked" : "plain" }));
}

/** Entweder der neue oder der vorige Satz; hing der an „If you do“, dann auch der Ersatz. */
function eitherOr(cond, effects, before, sentence) {
  effects = effects.map(effect => rebind(effect, before, sentence, cond));
  const did = before.length === 1 && before[0].type === "ifDid" ? before[0] : null;
  // „target player loses 1 life. If …, that player loses 3 life instead“: derselbe Zielspieler
  const aimed = before.flatMap(effect => effect.effects ?? [effect]).find(effect => effect.who?.k === "target")?.who;
  if (aimed) for (const effect of effects) if (effect.who?.k === "subject") effect.who = aimed;
  const pair = [{ type: "ifCond", cond, effects }, { type: "otherwise", effects: did ? did.effects : before }];
  return did ? [{ ...did, effects: pair }] : pair;
}

/** „For each creature you control, create a token that's a copy of that creature“: jede Karte wird einzeln kopiert, nicht eine mehrfach. */
const copiesEach = effect => effect.type === "copyOf" && effect.source?.k === "last";

/** „If ~ was kicked, it deals 4 damage instead“: der Ersatz bezieht sich auf die Wirkung des vorigen Satzes. */
function amendInstead(sentence, last) {
  const s = sentence.trim().replace(/\.$/, "").replace(/^[A-Z][A-Za-z' ]{2,30}(?: \d+)? — /, "");
  const m = s.match(/^if (.+?), instead (.+)$/i) ?? s.match(/^if (.+?), (.+) instead$/i);
  const back = m ? null : s.match(/^(.+) instead if (.+)$/i);
  if (!m && !back) return null;
  const effects = amendLast(m ? m[2] : back[1], last);
  const cond = effects ? COMMON_HELPERS.condition(m ? m[1] : back[2]) : null;
  return cond ? { cond, effects } : null;
}

function parseKnownSentence(raw, specs) {
  // Fähigkeitswort vor einer Bedingung („Metalcraft — If you control …“, „Threshold — …“) trägt keine Regel
  // „her“/„him“ meint in Kartentexten immer die (benannte) Karte selbst
  const s = raw.trim().replace(/\.$/, "").replace(/^(search your library .+?), reveal (?:it|them)(?=,)/i, "$1").replace(/^that (?:land|creature|permanent|artifact)'s controller /i, "Its controller ").replace(/^[A-Z][A-Za-z' ]{2,30} — (?=if |as long as )/i, "").replace(/\b(on|from|to) (?:her|him)\b/gi, "$1 ~");
  const lower = s.toLowerCase().replace(/^it deals/, "~ deals");
  let m;

  const special = parseRevealSentence(s, lower, specs);
  if (special) return special;
  if (/^then /i.test(s) && !/^then (if|shuffle)\b/i.test(s)) {
    const inner = parseSentence(s.slice(5), specs);
    if (inner) return inner;
  }
  // „up to N target creatures …“: Satz für ein Ziel lesen und die Effekte für jedes (optionale) Ziel wiederholen
  // „one or two target …“: das erste Ziel ist Pflicht, das zweite optional
  if ((m = s.match(/^(.*?)\bone or two target (.+)$/i))) {
    const words = m[2].split(" ");
    const nounAt = words.findIndex(word => /[a-z]s$/i.test(word));
    if (nounAt !== -1) {
      words[nounAt] = singular(words[nounAt]);
      const tail = words.join(" ").replace(/\b(gain|get|have)\b/i, verb => `${verb}s`).replace(/(\w+) and\/or (\w+)s\b/i, "$1 or $2");
      const mark = specs.length;
      const inner = parseSentence(`${m[1]}target ${tail}`, specs);
      if (inner && specs.length === mark + 1) {
        specs.push({ ...specs[mark], optional: true });
        specs[mark] = { ...specs[mark], limitGroup: mark };
        specs[mark + 1].limitGroup = mark;
        return [...inner, ...inner.map(effect => retarget(effect, mark, mark + 1))];
      }
      specs.length = mark;
    }
  }
  if ((m = s.match(/^(.*?)\bany number of target (.+)$/i)) && /\bphase out$/i.test(s)) return parseSentence(`${m[1]}up to ten target ${m[2]}`, specs);
  if ((m = s.match(/^(.*?)\bup to (two|three|four|five|six|seven|eight|nine|ten|x) (other )?target (.+)$/i)) && !/\bup to (?:two|three|four|five|six|seven|eight|nine|ten|x) /i.test(m[1])) {
    const variable = /^x$/i.test(m[2]);
    const count = variable ? (variableTargets > 0 ? MAX_X_TARGETS : 0) : COUNT_WORDS[m[2].toLowerCase()];
    const words = m[4].split(" ");
    const nounAt = words.findIndex(word => /[a-z]s$/i.test(word) && !/^(?:its|this|gains?|gets?|has)$/i.test(word));
    if (count && nounAt !== -1) {
      words[nounAt] = singular(words[nounAt]);
      const tail = words.join(" ").replace(/\b(gain|get|have|deal|become)\b/i, verb => `${verb}s`).replace(/\beach (gains|gets)\b/i, "$1");
      const mark = specs.length;
      const inner = parseSentence(`${m[1].replace(/\beach of $/i, "")}${m[3] ? "another " : ""}target ${tail}`, specs);
      const onlyT = effect => typeof effect.from !== "number" && typeof effect.to !== "number" && effect.to?.t === undefined && effect.source?.t === undefined && effect.forTargetController === undefined && !Array.isArray(effect.effects);
      if (inner && specs.length === mark + 1 && inner.every(onlyT)) {
        specs[mark] = { ...specs[mark], optional: true, limitGroup: mark, ...(variable ? { limitQ: "X" } : {}) };
        const out = [...inner];
        for (let i = 1; i < count; i += 1) {
          specs.push({ ...specs[mark] });
          out.push(...inner.map(effect => (effect.t === mark ? { ...effect, t: specs.length - 1 } : effect.from?.t === mark ? { ...effect, from: { ...effect.from, t: specs.length - 1 } } : effect)));
        }
        if (out.every(effect => effect.t === undefined || effect.t >= mark)) return out;
      }
      specs.length = mark;
    }
  }
  // „A, where X is <Menge>, B“: Mengenangabe mitten im Satz – ans Satzende verschieben
  if ((m = s.match(/^(.+?), where x is (.+)$/i)) && !/where x is .*where x is/i.test(s)) {
    const parts = m[2].split(", ");
    for (let i = 1; i < parts.length; i += 1) {
      const quantityText = parts.slice(0, i).join(", ");
      if (!parseQuantity(quantityText, phrase => parseTargetSpec(phrase))) continue;
      const inner = parseSentence(`${m[1]}, ${parts.slice(i).join(", ")}, where X is ${quantityText}`, specs);
      if (inner) return inner;
      break;
    }
  }
  // Mengenangaben: „…, where X is …“ und „… equal to …“ werden in die X-Form gebracht und berechenbar gemacht.
  if ((m = s.match(/^(.+?),? where x is (.+)$/i)) && !/where x is .*where x is/i.test(s)) {
    const quantity = parseQuantity(m[2], phrase => parseTargetSpec(phrase));
    const mark = specs.length;
    variableTargets += 1; // „up to X target …“ ist nur mit einer Mengenangabe erlaubt
    let inner;
    try {
      inner = quantity ? parseSentence(m[1], specs) : null;
    } finally {
      variableTargets -= 1;
    }
    if (inner && usesX(inner)) return attachQuantity(inner, quantity);
    // „target creature card with mana value X or less …, where X is …“: Filter mit Menge
    if (inner && specs.slice(mark).some(spec => spec.filter?.mvMax === "X")) {
      for (let i = mark; i < specs.length; i += 1) if (specs[i].filter?.mvMax === "X") specs[i] = { ...specs[i], filter: { ...specs[i].filter, mvMax: undefined, mvMaxQ: quantity } };
      return inner;
    }
    // „up to X target …“: die Höchstzahl der Ziele hängt von der Menge ab
    if (inner && specs.slice(mark).some(spec => spec.limitGroup !== undefined && spec.limitQ === "X")) {
      for (let i = mark; i < specs.length; i += 1) if (specs[i].limitQ === "X") specs[i] = { ...specs[i], limitQ: quantity };
      return inner;
    }
    specs.length = mark; // sonst: die bestehenden Satzregeln versuchen es weiter
  }
  if (/equal to /i.test(s) && !/\bx\b/i.test(s)) {
    const rewritten = rewriteEqualTo(s);
    const quantity = rewritten ? parseQuantity(rewritten.quantity, phrase => parseTargetSpec(phrase)) : null;
    if (quantity) {
      const mark = specs.length;
      const inner = parseSentence(rewritten.text, specs);
      if (inner && usesX(inner)) return attachQuantity(inner, quantity);
      specs.length = mark;
    }
  }

  if ((m = lower.match(/^return an? (permanent|creature|artifact|enchantment) you control to its owner's hand$/))) return [{ type: "bounceOwn", what: m[1] }];
  // „Until end of turn, it has base power and toughness 5/5“ / „It has base power and toughness 4/4“
  if ((m = lower.match(/^(until end of turn, )?(it|that creature|~) has base power and toughness (\d+)\/(\d+)( until end of turn)?$/))) {
    const ref = m[2] === "~" ? { self: true } : specs.length > 0 ? { t: specs.length - 1 } : { last: true };
    return [{ type: "setBase", ...ref, p: Number(m[3]), th: Number(m[4]), eot: Boolean(m[1] || m[5]) }];
  }
  if ((m = lower.match(/^(target creature[a-z ,']*?) has base power and toughness (\d+)\/(\d+) until end of turn$/))) {
    const t = addTarget(specs, m[1]);
    if (t !== null) return [{ type: "setBase", t, p: Number(m[2]), th: Number(m[3]), eot: true }];
  }
  // „(you may have) ~ become(s) a copy of <Ziel|that creature|it> (until end of turn)(, except …)“
  if ((m = s.match(/^(you may have )?(?:~|(?<=have )it) becomes? a copy of (.+?)( until end of turn| until your next turn)?(?:, except (.+))?$/i))) {
    const mods = copyExceptions(m[4]);
    const what = m[2].toLowerCase();
    let ref = null;
    if (/^(?:up to one )?(?:other |another )?target /.test(what)) {
      const phrase = what.replace(/^up to one other target /, "another target ").replace(/^up to one target /, "target ").replace(/^other target /, "another target ");
      const t = addTarget(specs, phrase);
      if (t !== null) {
        if (/^up to one /.test(what)) specs[t] = { ...specs[t], optional: true };
        ref = { t };
      }
    } else if (/^that creature$/.test(what)) ref = specs.length > 0 ? { t: specs.length - 1 } : { subject: true };
    else if (/^it$/.test(what)) ref = { subject: true };
    if (mods && ref) {
      const effect = { type: "becomeCopy", ...ref, mods, until: m[3] ? (/next turn/i.test(m[3]) ? "nextTurn" : "eot") : "permanent" };
      return m[1] ? [{ type: "may", effects: [effect] }] : [effect];
    }
  }
  // „Tap target creature. … exile that creature“: bezieht sich auf das letzte Ziel
  if ((m = lower.match(/^(destroy|exile|tap|untap) that (creature|permanent|artifact)$/)) && specs.length > 0) return [{ type: m[1], t: specs.length - 1 }];
  if ((m = lower.match(/^(tap or untap) (target permanent|target creature|target artifact|target land)$/))) {
    const t = addTarget(specs, m[2]);
    return t === null ? null : [{ type: "tapOrUntap", t }];
  }
  if ((m = lower.match(/^exile (target (?:creature|permanent|nonland permanent) you control), then return (?:it|that card) to the battlefield under (its owner's|your) control$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "flicker", t, control: m[2] === "your" ? "you" : "owner" }];
  }
  if ((m = lower.match(/^creatures you control with counters on them gain ([a-z ,]+?) until end of turn$/))) {
    const kws = m[1].split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    return kws.length > 0 ? [{ type: "grantAll", what: "creature", kws, withCounter: "any" }] : null;
  }
  if ((m = lower.match(/^move (a|one|all|any number of) (?:[+-]1\/[+-]1 )?counters? from (target [a-z ]+?) onto (?:a )?(?:second )?(target [a-z ]+)$/))) {
    const from = addTarget(specs, m[2]);
    const to = addTarget(specs, m[3]);
    return from === null || to === null ? null : [{ type: "moveCounter", from, to, all: m[1] === "all" || m[1] === "any number of" }];
  }
  if ((m = lower.match(/^(permanents|creatures) you control gain ([a-z ,]+?) until end of turn$/)) && allKnown(m[2])) {
    const kws = m[2].split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    return kws.length > 0 ? [{ type: "grantAll", what: m[1] === "permanents" ? "permanent" : "creature", kws }] : null;
  }
  if ((m = lower.match(/^you may (.+?) unless that player pays (\{[^}]+\}(?:\{[^}]+\})*)$/))) {
    const inner = parseSentence(s.slice(8, 8 + m[1].length), specs);
    return inner ? [{ type: "payGate", cost: m[2], payer: { k: "subject" }, effects: [{ type: "may", effects: inner }] }] : null;
  }
  if ((m = lower.match(/^you may pay (\{[^}]+\}(?:\{[^}]+\})*)$/)) && !/\{x\}/.test(m[1])) return [{ type: "mayPay", cost: m[1] }];
  if ((m = lower.match(/^you may pay (\d+) life$/))) return [{ type: "may", effects: [{ type: "life", who: { k: "you" }, n: -Number(m[1]) }] }];

  if ((m = lower.match(/^regenerate (~|target creature)$/))) {
    if (m[1] === "~") return [{ type: "regenerate", self: true }];
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "regenerate", t }];
  }
  if ((m = lower.match(/^prevent the next (\d+) damage that would be dealt to (any target|target creature|target player) this turn$/))) {
    const t = addTarget(specs, m[2]);
    return t === null ? null : [{ type: "prevent", n: Number(m[1]), t }];
  }
  if ((m = lower.match(/^prevent all combat damage that would be dealt to and dealt by (that creature|target creature) this turn$/))) {
    const t = m[1] === "target creature" ? addTarget(specs, m[1]) : 0;
    return t === null ? null : [{ type: "noCombat", t }];
  }
  if (lower === "put it on top of its owner's library instead of into its owner's graveyard") return [{ type: "counterTo", to: "top" }];
  if ((m = lower.match(/^if (?:that|the|an artifact or creature|a permanent) spell is countered this way, put (?:it|that card) (?:(on the bottom of its owner's library)|(on top of its owner's library)|(into its owner's hand)|(onto the battlefield under your control)) instead of (?:putting it )?into (?:that player's|its owner's|their) graveyard$/))) return [{ type: "counterTo", to: m[1] ? "bottom" : m[2] ? "top" : m[3] ? "hand" : "field", ...(/artifact or creature spell/.test(lower) ? { only: ["artifact", "creature"] } : {}) }];
  if (lower === "if that spell is countered this way, put it into its owner's hand instead of into its owner's graveyard") return [{ type: "counterTo", to: "hand" }];
  if ((m = lower.match(/^return (target permanent card with mana value (\d+) or less from your graveyard) to the battlefield$/))) {
    specs.push({ kind: "gyPermanent", mvMax: Number(m[2]) });
    return [{ type: "reanimate", t: specs.length - 1, to: "battlefield", counters: 0 }];
  }
  if ((m = lower.match(/^draw x cards, where x is the greatest power among creatures you controlled as you cast ~$/))) {
    return [{ type: "draw", who: { k: "you" }, n: 0, xFrom: { cast: "greatestPower" } }];
  }
  if ((m = lower.match(/^if ~ was cast from exile, you gain (twice )?x life$/))) {
    return [{ type: "life", who: { k: "you" }, n: 0, onlyFromExile: true, nFrom: { cast: "greatestPower", mult: m[1] ? 2 : 1 } }];
  }
  if ((m = lower.match(/^destroy up to one target (artifact|creature|enchantment|land|permanent) that player controls$/))) {
    specs.push({ kind: m[1], ctrl: "subject", optional: true });
    return [{ type: "destroy", t: specs.length - 1 }];
  }
  if ((m = lower.match(/^if a counter was put on ~ this turn, (.+)$/))) {
    const inner = parseSentence(s.slice(s.toLowerCase().indexOf("this turn, ") + 11), specs);
    return inner ? [{ type: "ifCounterThisTurn", effects: inner }] : null;
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1) counters? on each (other )?creature you control$`)))) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "countersAll", n, kind: m[2], other: Boolean(m[3]) }];
  }
  if (lower === "reveal cards from the top of your library until you reveal a creature card") return [{ type: "digUntil", what: "creature" }];
  if (lower === "put that card into your hand and the rest on the bottom of your library in a random order") return [{ type: "digRest" }];
  if ((m = lower.match(/^when you reveal a creature card this way, put x ([+-]1\/[+-]1) counters on (target creature you control), where x is the mana value of that card$/))) {
    const t = addTarget(specs, m[2]);
    return t === null ? null : [{ type: "counters", n: 0, kind: m[1], t, xFrom: { digMv: true } }];
  }
  // „~ becomes a 3/3 blue Elemental creature with flying until end of turn“: mit Farbe, Typen und Untertypen lesen
  if ((m = lower.match(/^~ (becomes an? \d+\/\d+ .+?) until end of turn$/))) {
    const mark = specs.length;
    const shaped = parseSentence(`Until end of turn, ~ ${m[1]}`, specs);
    if (shaped?.length === 1 && shaped[0].type === "alter") return shaped;
    specs.length = mark;
  }
  if ((m = lower.match(/^~ becomes an? (\d+)\/(\d+) (?:[a-z ,-]+? )?creature(?: with ([a-z ,]+?))? until end of turn(?:\. it's still a land)?$/)) && allKnown(m[3] ?? "")) {
    const kws = (m[3] ?? "").split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    return [{ type: "animate", p: Number(m[1]), th: Number(m[2]), kws }];
  }
  if (/^(?:it's|they're) still (?:an? )?(?:lands?|vehicles?|artifacts?|planeswalkers?|enchantments?)$/.test(lower)) return [{ type: "noop" }];
  if (lower === "exile ~") return [{ type: "exileSelf" }];
  if (lower === "untap ~") return [{ type: "untapSelf" }];
  if (lower === "sacrifice ~") return [{ type: "sacrificeSelf" }];
  if ((m = lower.match(/^you get ((?:\{e\})+)$/))) return [{ type: "energy", n: m[1].length / 3 }];
  if ((m = lower.match(/^monstrosity (\d+|x)$/))) return [{ type: "monstrosity", n: m[1] === "x" ? "X" : Number(m[1]) }];
  if (lower === "proliferate") return [{ type: "proliferate" }];
  if (lower === "you become the monarch") return [{ type: "monarch" }];
  if ((m = lower.match(/^look at the top (one|two|three|four|five|six|seven|\d+) cards? of your library$/))) {
    return [{ type: "lookTop", n: num(m[1]) }];
  }
  if ((m = lower.match(/^you may reveal (an?|up to one|up to two) ([a-z ,-]+?) cards? from among them and put (?:it|them) into your hand$/)) && !/-faced/.test(m[2])) {
    return [{ type: "lookTake", what: (/ or /.test(m[2]) ? m[2].replace(/,? or |, /g, "|") : m[2]).trim(), count: m[1] === "up to two" ? 2 : 1, optional: true }];
  }
  if ((m = lower.match(/^put (one|two) of them into your hand and the rest on the bottom of your library in (?:a random|any) order$/))) return [{ type: "lookTake", what: "card", count: num(m[1]), optional: false }, { type: "lookRest", to: "bottom" }];
  if ((m = lower.match(/^put (one|two) of them into your hand$/))) return [{ type: "lookTake", what: "card", count: num(m[1]), optional: false }];
  if (lower === "put the rest on the bottom of your library in a random order" || lower === "put the rest on the bottom of your library in any order") return [{ type: "lookRest", to: "bottom" }];
  if (lower === "put the rest into your graveyard" || lower === "put one of them into your hand and the rest into your graveyard") {
    return lower.startsWith("put one") ? [{ type: "lookTake", what: "card", count: 1, optional: false }, { type: "lookRest", to: "graveyard" }] : [{ type: "lookRest", to: "graveyard" }];
  }
  if ((m = lower.match(/^return (target (?:permanent|creature|artifact|enchantment|land) card (?:from|in) your graveyard) to your hand$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "reanimate", t, to: "hand", counters: 0 }];
  }
  if (lower === "target creature can't be blocked this turn") {
    const t = addTarget(specs, "target creature");
    return t === null ? null : [{ type: "grantKw", kws: ["unblockable"], t }];
  }
  if (lower === "you may play an additional land this turn") return [{ type: "extraLandTurn" }];
  if ((m = lower.match(/^sacrifice (?:it|~) unless you pay (\{[^}]+\}(?:\{[^}]+\})*)$/))) {
    return [{ type: "payGate", cost: m[1], payer: { k: "you" }, effects: [{ type: "sacrificeSelf" }] }];
  }
  if ((m = lower.match(/^the owner of (target permanent) shuffles it into their library, then reveals the top card of their library$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "chaosWarp", t }];
  }
  if (lower === "if it's a permanent card, they put it onto the battlefield") return [{ type: "noop" }];
  if ((m = lower.match(/^you lose life equal to (?:its|that card's|that permanent's|that creature's) mana value$/)) && specs.length > 0) {
    return [{ type: "life", who: { k: "you" }, n: 0, nFrom: { stat: "mv", t: 0, negate: true } }];
  }
  if ((m = lower.match(/^search your library for an? (plains|island|swamp|mountain|forest) card and an? (plains|island|swamp|mountain|forest) card, put them onto the battlefield tapped(?:, then shuffle)?$/))) {
    return [{ type: "search", what: m[1], to: "battlefield", tapped: true, count: 1, upTo: false }, { type: "search", what: m[2], to: "battlefield", tapped: true, count: 1, upTo: false }];
  }
  if ((m = lower.match(/^search your library for up to two basic land cards that share a land type, put them onto the battlefield tapped(?:, then shuffle)?$/))) {
    return [{ type: "search", what: "basic land", to: "battlefield", tapped: true, count: 2, upTo: true, sameType: true }];
  }
  if ((m = lower.match(/^then if you control (four|five|three|\d+) or more lands, untap that land$/))) return [{ type: "searchUntapIf", n: num(m[1]) }];
  if ((m = lower.match(/^add (\{[wubrgc]\}(?:\{[wubrgc]\})*)(?:, (\{[wubrgc]\}(?:\{[wubrgc]\})*))*,? or (\{[wubrgc]\}(?:\{[wubrgc]\})*)$/))) {
    const options = [...lower.slice(4).matchAll(/((?:\{[wubrgc]\})+)/g)].map(item => [...item[1].matchAll(/\{([wubrgc])\}/g)].map(sym => sym[1].toUpperCase()));
    return [{ type: "manaChoice", options }];
  }
  if (lower === "add one mana of any color in your commander's color identity") return [{ type: "manaAny", n: 1 }];
  if ((m = lower.match(/^if x is (\d+) or more, destroy all other creatures$/))) {
    return [{ type: "ifXAtLeast", n: Number(m[1]), effects: [{ type: "destroyAll", what: "creature", mode: "destroy", exceptMade: true }] }];
  }
  if ((m = lower.match(/^look at the top (two|three|four|five|\d+) cards of your library, then put them back in any order$/))) return [{ type: "rearrange", n: num(m[1]) }];
  if (lower === "you may shuffle") return [{ type: "may", effects: [{ type: "shuffleLib" }] }];
  if (lower === "shuffle" || lower === "shuffle your library") return [{ type: "shuffleLib" }];
  if ((m = lower.match(/^(target creature(?: you control)?) gets ([+-]\d+)\/([+-]\d+) and gains ([a-z ,]+?) until end of turn$/)) && allKnown(m[4])) {
    const kws = m[4].split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    const t = addTarget(specs, m[1]);
    return t === null || kws.length === 0 ? null : [{ type: "pump", p: Number(m[2]), th: Number(m[3]), t }, { type: "grantKw", kws, t }];
  }
  if (/^activate (?:only )?as a sorcery$/.test(lower)) return [{ type: "noop" }];
  if ((m = lower.match(/^adapt (\d+)$/))) return [{ type: "adapt", n: Number(m[1]) }];
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1) counters? on each other ([a-z]+) you control$`)))) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "countersAll", n, kind: m[2], other: true, subtype: m[3] }];
  }
  if ((m = lower.match(/^put that many ([+-]1\/[+-]1) counters on ~$/))) return [{ type: "counters", n: 0, kind: m[1], self: true, nFrom: { damage: true } }];
  if (lower === "draw that many cards") return [{ type: "draw", who: { k: "you" }, n: 0, nFrom: { damage: true } }];
  if ((m = lower.match(/^target creature you control can't be blocked this turn$/))) {
    const t = addTarget(specs, "target creature you control");
    return t === null ? null : [{ type: "grantKw", kws: ["unblockable"], t }];
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|stun|shield) counters? on each of up to (two|three) (other )?target creatures( you control)?$`)))) {
    const n = num(m[1]);
    if (n === null || n === "X") return null;
    const effects = [];
    for (let i = 0; i < { two: 2, three: 3 }[m[3]]; i += 1) {
      const spec = parseTargetSpec(m[5] ? "target creature you control" : "target creature");
      if (!spec) return null;
      specs.push({ ...spec, optional: true, ...(m[4] ? { another: true } : {}) });
      effects.push({ type: "counters", n, kind: m[2], t: specs.length - 1 });
    }
    return effects;
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1) counters? on each attacking creature you control$`)))) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "countersAll", n, kind: m[2], attacking: true }];
  }
  if ((m = lower.match(/^return all (land|creature|artifact|enchantment) cards from your graveyard to the battlefield( tapped)?$/))) return [{ type: "gyReturnAll", what: m[1], tapped: Boolean(m[2]) }];
  if ((m = lower.match(/^return all (other )?(.+?) cards from your graveyard to the battlefield( tapped)?$/))) {
    const filter = parseCardFilter(m[2].replace(/ and /g, " or "));
    if (filter) return [{ type: "gyReturnAll", what: "card", filter, tapped: Boolean(m[3]), ...(m[1] ? { exceptSacrificed: true } : {}) }];
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1) counters? on each ([a-z]+) (you control|your opponents control)$`))) && m[3] !== "other") {
    const n = num(m[1]);
    if (n === null || n === "X") return null;
    return [{ type: "countersAll", n, kind: m[2], ...(m[3] === "creature" ? {} : { subtype: m[3] }), ...(m[4] === "your opponents control" ? { opp: true } : {}) }];
  }
  // Goad: „goad target creature“, „goad up to N target creatures“, „goad all creatures you don't control“, „goad each creature target player controls“
  if (/^goad (?:all|each) creatures? (?:you don't control|your opponents control)$/.test(lower)) return [{ type: "goad", all: true }];
  if ((m = lower.match(/^goad each creature (target (?:player|opponent)) controls$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "goad", eachOfTarget: t }];
  }
  if (/^goad (?:it|that creature)$/.test(lower)) return [{ type: "goad", subjectCard: true }];
  if ((m = lower.match(/^goad (?:up to (one|two|three|four|five|x) )?(target creatures?(?: an opponent controls| you don't control)?)$/))) {
    const count = m[1] ? { one: 1, two: 2, three: 3, four: 4, five: 5, x: "X" }[m[1]] : 1;
    if (count === "X") return null; // variable Zielanzahl wird (noch) nicht unterstützt
    const effects = [];
    for (let i = 0; i < count; i += 1) {
      const t = addTarget(specs, m[2].replace(/creatures/, "creature"));
      if (t === null) return null;
      if (m[1]) specs[t] = { ...specs[t], optional: true };
      effects.push({ type: "goad", t });
    }
    return effects;
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|[a-z]+) counters? on each (.+?) (target (?:player|opponent)) controls$`)))) {
    const n = num(m[1]);
    const spec = groupSpec(m[3]);
    const t = n !== null && spec && !spec.ctrl ? addTarget(specs, m[4]) : null;
    if (t !== null) return [{ type: "countersEach", n, kind: m[2], spec, ofTarget: t }];
  }
  // „put a +1/+1 counter on up to one other target creature and two charge counters on up to one target Spacecraft“
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|[a-z]+) counters? on ((?:up to one )?(?:other |another )?target [a-z ]+?) and ${N} ([+-]1/[+-]1|[a-z]+) counters? on ((?:up to one )?(?:other |another )?target [a-z ]+)$`)))) {
    const first = addTarget(specs, m[3].replace(/up to one other target/, "up to one another target").replace(/^other target/, "another target"));
    const second = first === null ? null : addTarget(specs, m[6].replace(/up to one other target/, "up to one another target").replace(/^other target/, "another target"));
    if (first !== null && second !== null && num(m[1]) !== null && num(m[4]) !== null) return [{ type: "counters", n: num(m[1]), kind: m[2], t: first }, { type: "counters", n: num(m[4]), kind: m[5], t: second }];
  }
  // Allgemein: „put a +1/+1 counter on each <Filter>“ (Filter wie eine Zielangabe, z. B. „artifact creature you control“, „creature you control that entered this turn“)
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|[a-z]+) counters? on each (other )?(.+)$`))) && !/\b(target|of)\b/.test(m[4])) {
    const n = num(m[1]);
    const spec = groupSpec(m[4]);
    if (n !== null && spec && ["creature", "myCreature", "permanent", "artifact", "enchantment", "land", "planeswalker"].includes(spec.kind)) {
      return [{ type: "countersEach", n, kind: m[2], spec: m[3] ? { ...spec, another: true } : spec }];
    }
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|[a-z]+) counters? on that creature$`))) && specs.length > 0 && specs[specs.length - 1].chosenRef) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "counters", n, kind: m[2], t: specs.length - 1 }];
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1) counters? on that creature$`)))) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "counters", n, kind: m[2], subjectCard: true }];
  }
  if ((m = lower.match(new RegExp(`^put ${N} ([a-z]+) counters? on ~$`))) && !/[+-]1/.test(m[2])) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "counters", n, kind: m[2], self: true }];
  }
  // Assimilieren: aus dem Exil/der Bibliothek, dem Friedhof oder vom Schlachtfeld (Kontrollwechsel)
  if ((m = lower.match(/^(target opponent|each opponent|that player) (exiles|reveals) cards from the top of their library until they (?:exile|reveal) an? (creature|artifact|land|nonland|instant or sorcery) card$/))) {
    const who = parseWho(m[1], specs);
    return who ? [{ type: "digEach", who, what: m[3], exile: m[2] === "exiles" }] : null;
  }
  if (/^(?:they put the rest|each opponent puts the other cards they revealed this way) on the bottom(?: of their library)? in a random order$/.test(lower)) return [{ type: "digEachRest" }];
  if (/^assimilate (?:that card|one of the creature cards revealed this way)$/.test(lower)) return [{ type: "assimilate" }];
  if (/^assimilate a creature card exiled with (?:~|it)$/.test(lower)) return [{ type: "assimilate", from: "exiledWith" }];
  if (/^exile the borg assimilated with ~, then return it to the battlefield under its owner's control$/.test(lower)) return [{ type: "returnAssimilated" }];
  if ((m = lower.match(/^assimilate (target .+)$/))) {
    const t = addTarget(specs, m[1]);
    if (t !== null) return [{ type: "assimilate", t }];
  }
  if ((m = lower.match(/^for each opponent, assimilate up to one target (.+?) card from that player's graveyard( that was put there from the battlefield this turn)?$/))) {
    const filter = parseCardFilter(m[1]);
    if (filter) {
      const mark = specs.length;
      const effects = [];
      for (let i = 0; i < MAX_OPPONENT_TARGETS; i += 1) {
        specs.push({ kind: "gyFilter", zone: "opp", filter, optional: true, limitGroup: mark, oppIndex: i, ...(m[2] ? { diedThisTurn: true } : {}) });
        effects.push({ type: "assimilate", t: specs.length - 1 });
      }
      return effects;
    }
  }
  // Ausphasen
  if (/^(?:~|it) phases out$/.test(lower)) return [{ type: "phaseOut", self: true }];
  if ((m = lower.match(/^all (permanents|creatures|artifacts|nonland permanents) you control phase out$/))) return [{ type: "phaseOut", all: { permanents: "permanent", creatures: "creature", artifacts: "artifact", "nonland permanents": "nonland" }[m[1]] }];
  if ((m = lower.match(/^(~ and |it and )?((?:up to one (?:other )?)?target .+?) phases? out$/))) {
    const t = addTarget(specs, m[2]);
    if (t !== null) return [{ type: "phaseOut", t, ...(m[1] ? { self: true } : {}) }];
  }
  // Zusätzliche Kampf- und Hauptphasen
  if ((m = lower.match(/^(?:after this (?:main |combat )?phase, there is|there is) an additional combat phase( followed by an additional main phase)?(?: after this (?:phase|one))?( followed by an additional main phase)?$/))) return [{ type: "extraPhase", after: "phase", steps: m[1] || m[2] ? ["combat", "main2"] : ["combat"] }];
  if (/^after the second main phase this turn, there(?:'s| is) an additional combat phase followed by an additional main phase$/.test(lower)) return [{ type: "extraPhase", after: "secondMain", steps: ["combat", "main2"] }];
  if (/^at the beginning of that combat, untap all creatures that attacked this turn$/.test(lower)) return [{ type: "extraCombatUntap" }];
  if (/^untap all creatures that attacked this turn$/.test(lower)) return [{ type: "untapAttackers" }];
  if (lower === "untap all other creatures you control") return [{ type: "untapAllMine", what: "creature", other: true }];
  // Marker eines Permanents, das das Schlachtfeld verlassen hat
  if ((m = lower.match(/^put (those counters|its counters|~'s counters) on (target .+|that creature)$/))) {
    const t = m[2] === "that creature" ? (specs.length > 0 ? specs.length - 1 : null) : addTarget(specs, m[2]);
    if (t !== null) return [{ type: "giveCounters", from: m[1] === "those counters" ? "subject" : m[1] === "its counters" ? "it" : "self", t }];
  }
  if ((m = lower.match(/^(you may )?put that number of \+1\/\+1 counters on (target .+)$/))) {
    const t = addTarget(specs, m[2]);
    if (t !== null) {
      if (m[1]) specs[t] = { ...specs[t], optional: true };
      return [{ type: "counters", n: "X", xRef: { kind: "subjectCounters" }, kind: "+1/+1", t }];
    }
  }
  if (/^attach an equipment that was attached to ~ to that creature$/.test(lower) && specs.length > 0) return [{ type: "giveEquipment", t: specs.length - 1 }];
  if (/^shuffle (?:~|this card|it) into its owner's library$/.test(lower)) return [{ type: "shuffleSelf" }];
  if ((m = lower.match(/^(?:you may )?move any number of (\+1\/\+1|[a-z]+) counters from ~ onto other creatures$/))) return [{ type: "spreadCounters", kind: m[1] }];
  // „When that creature dies this turn, return that card to its owner's hand“: Auslöser bis zum Zugende
  if ((m = s.match(/^when that creature dies this turn, (.+)$/i)) && specs.length > 0) {
    const inner = parseEffectText(m[1].replace(/\bthat card\b/gi, "~"));
    if (inner.unparsed.length === 0 && inner.specs.length === 0) return [{ type: "grantTriggersLast", t: specs.length - 1, triggers: [{ event: "dies", text: s, ...inner }] }];
  }
  if (/^each player puts a vow counter on a creature they control and sacrifices the rest$/.test(lower)) return [{ type: "keepN", who: { k: "each" }, n: 1, what: "creature", vow: true }];
  if (/^each of those creatures can't attack you or planeswalkers you control for as long as it has a vow counter on it$/.test(lower)) return [{ type: "noop" }]; // wirkt über die Schwurmarke
  // „for each opponent, you may put up to one target creature card from that player's graveyard onto the battlefield under your control“
  if ((m = lower.match(/^for each opponent, (?:you may )?(?:put|return) up to one target (.+?) cards? from that player's graveyard (?:onto|to) the battlefield under your control$/))) {
    const filter = parseCardFilter(m[1]);
    if (filter) {
      const effects = [];
      const mark = specs.length;
      for (let i = 0; i < MAX_OPPONENT_TARGETS; i += 1) {
        specs.push({ kind: "gyFilter", zone: "opp", filter, optional: true, limitGroup: mark, oppIndex: i });
        effects.push({ type: "reanimate", t: specs.length - 1, to: "battlefield", counters: 0, anyGraveyard: true });
      }
      return effects;
    }
  }
  // „For each opponent, <Verb> up to one target <X> that player controls …“: je Gegner ein optionales Ziel
  if ((m = s.match(/^for each opponent, (.*?)up to one target (.+?) (?:that player|they) controls?(.*)$/i))) {
    const mark = specs.length;
    const inner = parseSentence(`${m[1]}target ${m[2]} an opponent controls${m[3]}`, specs);
    const onlyT = effect => typeof effect.from !== "number" && typeof effect.to !== "number" && effect.to?.t === undefined && effect.source?.t === undefined && !Array.isArray(effect.effects);
    if (inner && specs.length === mark + 1 && inner.every(onlyT)) {
      const base = { ...specs[mark], optional: true, limitGroup: mark };
      specs.length = mark;
      const out = [];
      for (let i = 0; i < MAX_OPPONENT_TARGETS; i += 1) {
        specs.push({ ...base, oppIndex: i });
        out.push(...inner.map(effect => (effect.t === mark ? { ...effect, t: specs.length - 1 } : effect.from?.t === mark ? { ...effect, from: { ...effect.from, t: specs.length - 1 } } : effect)));
      }
      return out;
    }
    specs.length = mark;
  }
  // Vorangestelltes „For each <Filter>, …“
  if ((m = s.match(/^for each ([^,]+), (.+)$/i)) && !/^for each (?:of|player|opponent,? (?:you may|that player))\b/i.test(s)) {
    const quantity = parseForEach(m[1], phrase => parseTargetSpec(phrase));
    if (quantity) {
      const mark = specs.length;
      const inner = parseSentence(m[2], specs);
      if (inner && inner.length > 0 && !inner.some(copiesEach) && inner.every(effect => (typeof effect.n === "number" && effect.n !== 0) || (typeof effect.p === "number" && typeof effect.th === "number" && effect.n === undefined))) return inner.map(effect => ({ ...effect, perQ: quantity }));
      specs.length = mark;
    }
  }
  // Generisches „… for each <Filter>“ (alles, was der Mengen-Baustein zählen kann)
  if ((m = s.match(/^(.+?) for each (.+)$/i)) && !/^(creature you control|land you control|artifact you control|creature your opponents control|attacking creature|creature|land|artifact|card in your hand|opponent)$/i.test(m[2]) && !/, then /i.test(m[1])) {
    const quantity = parseForEach(m[2], phrase => parseTargetSpec(phrase));
    if (quantity) {
      const mark = specs.length;
      const inner = parseSentence(m[1], specs);
      if (inner && inner.length > 0 && !inner.some(copiesEach) && inner.every(effect => (typeof effect.n === "number" && effect.n !== 0) || (typeof effect.p === "number" && typeof effect.th === "number" && effect.n === undefined))) return inner.map(effect => ({ ...effect, perQ: quantity }));
      specs.length = mark;
    }
  }
  // „… for each …“: der Effekt wird mit der Anzahl multipliziert.
  if ((m = lower.match(/^(.+?) for each (creature you control|land you control|artifact you control|creature your opponents control|attacking creature|creature|land|artifact|card in your hand|opponent)$/))) {
    const head = parseSentence(s.slice(0, m[1].length), specs);
    if (head && head.length === 1 && typeof head[0].n === "number" && head[0].n === 1) return [{ ...head[0], per: m[2] }];
    return null;
  }

  if ((m = lower.match(/^(?:then )?(?:if (.+?), )?you may play the exiled card without paying its mana cost(?: if (.+))?$/))) {
    const text = m[1] ?? m[2];
    let cond = null;
    if (text) {
      let c;
      if ((c = text.match(/^creatures you control have total power (\d+) or greater$/))) cond = { kind: "totalPower", n: Number(c[1]) };
      else if ((c = text.match(/^you control a creature with power (\d+) or greater$/))) cond = { kind: "creaturePower", n: Number(c[1]) };
      else if ((c = text.match(/^an opponent was dealt (\d+) or more damage this turn$/))) cond = { kind: "oppDamage", n: Number(c[1]) };
      else if ((c = text.match(/^you attacked with (two|three|four|five|\d+) or more creatures this turn$/))) cond = { kind: "attacked", n: /^\d+$/.test(c[1]) ? Number(c[1]) : { two: 2, three: 3, four: 4, five: 5 }[c[1]] };
      else return null;
    }
    return [{ type: "playHidden", cond }];
  }
  // Impulse: „Exile the top card of your library. You may play that card this turn.“
  if ((m = lower.match(new RegExp(`^exile the top (card|${N} cards) of your library$`)))) {
    const n = m[1] === "card" ? 1 : num(m[2]);
    return n === null ? null : [{ type: "exileTop", n }];
  }
  if (/^(?:until end of turn, )?you may play (?:that card|it|those cards|them|the exiled cards?)(?: this turn)?$/.test(lower)) return [{ type: "playExiled", next: false }];
  if (/^until (?:the )?end of your next turn, you may play (?:that card|it|those cards|them)$/.test(lower)) return [{ type: "playExiled", next: true }];
  if (/^(?:you may play lands from your graveyard)$/.test(lower)) return [{ type: "noop" }];
  // Verzögerte Effekte auf zuletzt erzeugte/übernommene Karten
  if (/^(?:it|they|that creature|those creatures|that token|those tokens) gains? haste(?: until end of turn)?$/.test(lower)) return [{ type: "grantLast", kws: ["haste"] }];
  if ((m = lower.match(/^(?:it|they|that creature|those creatures) gains? (indestructible|lifelink|trample|flying|vigilance|menace|first strike|deathtouch) until end of turn$/))) return [{ type: "grantLast", kws: [m[1]] }];
  if (/^sacrifice (?:it|them|that creature|those creatures|that token|those tokens) at the beginning of the next end step$/.test(lower)) return [{ type: "delayedLast", what: "sacrifice" }];
  if (/^exile (?:it|them|that creature|those creatures|that token|those tokens) at (?:the beginning of the next end step|end of combat)$/.test(lower)) return [{ type: "delayedLast", what: "exile" }];
  if (/^at the beginning of the next end step, put (?:it|that creature) on the bottom of (?:your|its owner's) library$/.test(lower)) return [{ type: "delayedLast", what: "bottom" }];
  if (/^return ~ to its owner's hand at the beginning of the next end step$/.test(lower)) return [{ type: "delayedSelf", what: "hand" }];
  if (/^(?:~|it) can't be blocked this turn$/.test(lower)) return [{ type: "selfGrant", kws: ["unblockable"] }];
  if ((m = lower.match(/^~ gains (indestructible|haste|flying|trample|lifelink|vigilance|first strike|deathtouch|hexproof|menace) until end of turn$/))) return [{ type: "selfGrant", kws: [m[1]] }];
  if (/^do this only once each turn$/.test(lower) || /^this ability triggers only once each turn$/.test(lower)) return [{ type: "onceTurn" }];
  if (/^if you search your library this way, shuffle$/.test(lower)) return [{ type: "noop" }];
  if ((m = lower.match(/^untap (another target permanent|another target creature|target permanent|target creature|target land|target artifact)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "untap", t }];
  }
  if ((m = lower.match(/^tap up to one target (creature|permanent|artifact) and put a stun counter on (?:it|~)$/))) {
    const spec = parseTargetSpec(`target ${m[1]}`);
    if (!spec) return null;
    specs.push({ ...spec, optional: true });
    const t = specs.length - 1;
    return [{ type: "tap", t }, { type: "counters", n: 1, kind: "stun", t }];
  }
  if ((m = lower.match(/^return up to (two|three) target (creature|permanent|artifact|land) cards from your graveyard to your hand$/))) {
    const effects = [];
    for (let i = 0; i < { two: 2, three: 3 }[m[1]]; i += 1) {
      const t = addTarget(specs, `target ${m[2]} card from your graveyard`);
      if (t === null) return null;
      specs[t] = { ...specs[t], optional: true };
      effects.push({ type: "reanimate", t, to: "hand", counters: 0 });
    }
    return effects;
  }
  if ((m = s.match(/^(?:then )?if (.+?), (.+)$/i)) && !/^you do$/i.test(m[1])) {
    const cond = parseCondition(m[1].replace(/\bthis spell\b/i, "~"), phrase => parseTargetSpec(phrase));
    if (cond) {
      const mark = specs.length;
      const inner = parseSentence(m[2], specs);
      if (inner) return [{ type: "ifCond", cond, effects: inner }];
      specs.length = mark;
    }
  }
  if (!/\binstead\b/.test(lower) && (m = lower.match(/^(?:then )?if you control (an? [a-z ]+?|a creature with power \d+ or greater|three or more [a-z]+s?), (.+)$/))) {
    let cond = null;
    let c;
    if ((c = m[1].match(/^a creature with power (\d+) or greater$/))) cond = { kind: "creaturePower", n: Number(c[1]) };
    else if ((c = m[1].match(/^three or more ([a-z]+?)s?$/))) cond = { kind: "controlsCount", what: c[1], n: 3 };
    else if (m[1] === "a commander") cond = { kind: "commander" };
    else if ((c = m[1].match(/^an? ([a-z]+)$/))) cond = { kind: "controlsCount", what: c[1], n: 1 };
    const inner = cond ? parseSentence(m[2], specs) : null;
    return inner ? [{ type: "ifCond", cond, effects: inner }] : null;
  }
  if (/^return (?:that card|it|the exiled card|those cards|them|the exiled cards) to the battlefield under (?:its|their) owners?'s? control at the beginning of the next end step$|^return (?:that card|it|the exiled card) to the battlefield under (?:its owner's|your) control at the beginning of the next end step$/.test(lower)) return [{ type: "returnExiledEnd" }];
  if ((m = lower.match(/^(artifacts|permanents|creatures) you control gain ([a-z ,]+?) until end of turn$/))) {
    const kws = m[2].split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    return kws.length > 0 ? [{ type: "grantAll", what: m[1] === "artifacts" ? "artifact" : m[1] === "permanents" ? "permanent" : "creature", kws }] : null;
  }
  if ((m = lower.match(/^create that many (tapped )?(treasure|food|clue|gold) tokens?$/))) return [{ type: "namedToken", n: 0, nFromDamage: true, name: m[2][0].toUpperCase() + m[2].slice(1), ...(m[1] ? { tapped: true } : {}) }];
  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|[a-z]+) counters? on it$`)))) {
    const n = num(m[1]);
    if (n !== null && n !== "X") return [{ type: "countersLast", n, kind: m[2], ...(specs.length > 0 ? { fallbackT: specs.length - 1 } : {}) }];
  }
  // „Until end of turn, it gains trample, haste, and "Whenever ~ deals combat damage …"“
  if ((m = s.match(/^until end of turn, (it|target creature(?: you control)?) gains ([a-z, ]+?),? and "(.+?)"$/i))) {
    const kws = m[2].split(/,\s*(?:and )?| and /).map(word => word.trim().toLowerCase()).filter(Boolean);
    const ability = parseCardText({ name: "~", typeLine: "Creature", oracleText: m[3].replace(/\bthis creature\b/gi, "~") });
    if (kws.every(word => KEYWORDS.includes(word)) && ability.triggers.length > 0 && ability.notes.length === 0 && ability.triggers.every(trigger => trigger.unparsed.length === 0)) {
      if (m[1].toLowerCase() === "it") return [{ type: "grantLast", kws }, { type: "grantTriggersLast", triggers: ability.triggers }];
      const t = addTarget(specs, m[1]);
      if (t !== null) return [{ type: "grantKw", kws, t }, { type: "grantTriggersLast", triggers: ability.triggers, t }];
    }
  }
  // „look at the top card of your library. If it's a creature card of the chosen type, you may reveal it and put it into your hand“
  if (/^if it's a creature card of the chosen type, you may reveal it and put it into your hand$/.test(lower)) return [{ type: "topToHandIf", chosenCreature: true }];
  if ((m = lower.match(new RegExp(`^create ${N} tapped (treasure|food|clue|gold) tokens?$`)))) return [{ type: "namedToken", n: num(m[1]), name: m[2][0].toUpperCase() + m[2].slice(1), tapped: true }];
  if (lower === "destroy all creatures with no counters on them") return [{ type: "destroyAll", what: "creature", mode: "destroy", noCounters: true }];
  if ((m = lower.match(/^destroy all nonland permanents with mana value (\d+) or less$/))) return [{ type: "destroyAll", what: "permanent", nonTypes: ["land"], mode: "destroy", filter: { of: "mv", op: "lte", n: Number(m[1]) } }];
  if (lower === "destroy all nonland permanents your opponents control") return [{ type: "destroyAll", what: "permanent", nonTypes: ["land"], mode: "destroy", oppOnly: true }];
  if ((m = lower.match(/^double the number of each kind of counter on (target artifact or creature you control|target creature you control|target artifact you control)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "doubleKinds", t }];
  }
  if (lower === "that player draws an additional card") return [{ type: "draw", who: { k: "subject" }, n: 1 }];
  if (lower === "draw a card for each creature you control with a +1/+1 counter on it") return [{ type: "draw", who: { k: "you" }, n: 1, per: "creature you control with a +1/+1 counter" }];
  if (lower === "each player shuffles their hand and graveyard into their library, then draws seven cards") return [{ type: "wheel", n: 7 }];
  if (lower === "each opponent sacrifices a creature with the greatest power among creatures that player controls") return [{ type: "sacrifice", who: { k: "eachOpp" }, what: "creature", greatest: true }];
  if ((m = lower.match(new RegExp(`^${WHO} sacrifices? a creature with the greatest power among creatures (?:they|that player) controls?$`)))) {
    const who = parseWho(m[1], specs);
    if (who) return [{ type: "sacrifice", who, what: "creature", greatest: true }];
  }
  if (lower === "put all creature cards from all graveyards onto the battlefield under your control") return [{ type: "gyReturnAll", what: "creature", allGraveyards: true }];
  if ((m = lower.match(/^put (target (?:artifact|creature|land|permanent) card from your graveyard) on top of your library$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "reanimate", t, to: "top", counters: 0 }];
  }
  if (lower === "put your commander into your hand from the command zone") return [{ type: "commanderToHand" }];
  if ((m = lower.match(/^untap up to (two|three|four|five) lands$/))) return [{ type: "untapLands", n: num(m[1]) }];
  if (lower === "you may attach ~ to it" || lower === "you may attach ~ to that creature") return [{ type: "may", effects: [{ type: "attachSubject" }] }];
  if ((m = lower.match(/^you gain (\d+) life, draw (two|three|a|\d+) cards?, then discard (two|three|a|\d+) cards?$/))) {
    return [{ type: "life", who: { k: "you" }, n: Number(m[1]) }, { type: "draw", who: { k: "you" }, n: num(m[2]) }, { type: "discard", who: { k: "you" }, n: num(m[3]) }];
  }
  if ((m = lower.match(/^if ~ is untapped, (.+)$/))) {
    const inner = parseSentence(m[1], specs);
    return inner ? [{ type: "ifCond", cond: { kind: "selfUntapped" }, effects: inner }] : null;
  }
  if (/^put (?:it|~) on the bottom of its owner's library$/.test(lower)) return [{ type: "tuckSelf" }];
  if ((m = lower.match(new RegExp(`^its controller creates ${N} (treasure|food|clue|gold) tokens?$`))) && specs.length > 0) return [{ type: "namedToken", n: num(m[1]), name: m[2][0].toUpperCase() + m[2].slice(1), forTargetController: specs.length - 1 }];
  if ((m = lower.match(/^destroy target artifact, target creature, target enchantment, and target land$/))) {
    return ["target artifact", "target creature", "target enchantment", "target land"].map(phrase => ({ type: "destroy", t: addTarget(specs, phrase) }));
  }
  if ((m = lower.match(/^(?:one or two|up to two) target creatures each get ([+-]\d+)\/([+-]\d+)(?: and gain ([a-z ,]+?))? until end of turn$/))) {
    const kws = (m[3] ?? "").split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    const first = addTarget(specs, "target creature");
    const second = addTarget(specs, "target creature");
    if (first === null || second === null) return null;
    specs[second] = { ...specs[second], optional: true };
    return [first, second].flatMap(t => [{ type: "pump", p: Number(m[1]), th: Number(m[2]), t }, ...(kws.length ? [{ type: "grantKw", kws, t }] : [])]);
  }
  if ((m = lower.match(/^return target (creature|artifact|enchantment|land|permanent) card(?: with (mana value|power) (\d+) or less)? from your graveyard to the battlefield( tapped)?(?: under your control)?$/))) {
    const t = addTarget(specs, `target ${m[1]} card from your graveyard`);
    if (t === null) return null;
    if (m[2] === "mana value") specs[t] = { ...specs[t], mvMax: Number(m[3]) };
    if (m[2] === "power") specs[t] = { ...specs[t], powerMax: Number(m[3]) };
    return [{ type: "reanimate", t, to: "battlefield", counters: 0, ...(m[4] ? { tapped: true } : {}) }];
  }
  if (lower === "untap all creatures you control") return [{ type: "untapAllMine", what: "creature" }];
  // „return it to the battlefield under its owner's control (with a flying counter on it)“ (Auslöser „dies“)
  if ((m = lower.match(/^return (?:it|that card) to the battlefield (?:under (its owner's|your) control)?(?: (tapped))?(?: with an? ([a-z0-9+/-]+) counter on it)?$/)) && (m[1] || m[2] || m[3])) {
    return [{ type: "reanimate", subject: true, to: "battlefield", counters: 0, ...(m[1] === "its owner's" ? { ownerControl: true } : {}), ...(m[2] ? { tapped: true } : {}), ...(m[3] ? { counterKind: m[3] } : {}) }];
  }
  // Allgemein: „return target <Filter> card from your/a graveyard to your hand / the battlefield (tapped) (with a … counter on it)“
  if ((m = lower.match(/^(?:you may )?return (target .+? cards?(?: with (?:mana value|power) (?:\d+|x) or (?:less|greater))? (?:from|in) (?:your|a) graveyard) to (your hand|the battlefield)( tapped)?(?: under your control)?(?: with an? ([a-z0-9+/-]+) counter on it)?$/))) {
    const t = addTarget(specs, m[1]);
    if (t !== null) {
      const effect = { type: "reanimate", t, to: m[2] === "your hand" ? "hand" : "battlefield", counters: 0, ...(m[3] ? { tapped: true } : {}), ...(m[4] ? { counterKind: m[4] } : {}), ...(specs[t].kind === "gyFilter" && specs[t].zone !== "you" ? { anyGraveyard: true } : /a graveyard/.test(m[1]) ? { anyGraveyard: true } : {}) };
      return /^you may/.test(lower) ? [{ type: "may", effects: [effect] }] : [effect];
    }
  }
  // Allgemein: „tap/untap all <Filter>“ und „tap all creatures target player controls“
  if ((m = lower.match(/^(tap|untap) all (.+?) (target (?:player|opponent)) controls$/))) {
    const spec = groupSpec(m[2]);
    const t = spec && !spec.ctrl ? addTarget(specs, m[3]) : null;
    if (t !== null) return [{ type: "tapEach", untap: m[1] === "untap", spec, ofTarget: t }];
  }
  if ((m = lower.match(/^(tap|untap) all (.+)$/))) {
    const spec = groupSpec(m[2]);
    if (spec && ["creature", "myCreature", "permanent", "artifact", "enchantment", "land"].includes(spec.kind)) return [{ type: "tapEach", untap: m[1] === "untap", spec }];
  }
  if (lower === "each player reveals the top card of their library, then draws a card") return [{ type: "draw", who: { k: "each" }, n: 1 }];
  if (lower === "look at the top card of your library") return [{ type: "noop" }];
  if ((m = lower.match(/^if it's a land card, you may put it onto the battlefield( tapped)?$/))) return [{ type: "topLandMay", tapped: Boolean(m[1]) }];
  if (lower === "you may discard your hand") return [{ type: "may", effects: [{ type: "discardHand", who: { k: "you" } }] }];
  if (lower === "you discard your hand" || lower === "discard your hand") return [{ type: "discardHand", who: { k: "you" } }];
  if ((m = lower.match(/^discover (\d+)$/))) return [{ type: "discover", n: Number(m[1]) }];
  // „If <Bedingung>, <Effekt> instead“ / „<Effekt> instead if <Bedingung>“: ersetzt den vorigen Satz (siehe parseEffectText)
  if ((m = s.match(/^if (.+?), instead (.+)$/i)) || (m = s.match(/^if (.+?), (.+) instead$/i)) || (m = s.match(/^(.+) instead if (.+)$/i))) {
    const [condText, effectText] = /^if /i.test(s) ? [m[1], m[2]] : [m[2], m[1]];
    const cond = parseCondition(condText, phrase => parseTargetSpec(phrase));
    const mark = specs.length;
    const inner = cond ? parseSentence(effectText, specs) : null;
    if (inner) return [{ type: "insteadIf", cond, effects: inner }];
    specs.length = mark;
  }
  // Fähigkeitswort vor beliebigem Satz („Threshold — Return …“)
  if ((m = s.match(/^[A-Z][A-Za-z' ]{2,30} — (.+)$/))) {
    const mark = specs.length;
    const inner = parseSentence(m[1], specs);
    if (inner) return inner;
    specs.length = mark;
  }
  if ((m = lower.match(/^return that card from your graveyard to (the battlefield|your hand)$/)) && specs.length > 0) return [{ type: "reanimate", t: specs.length - 1, to: m[1] === "your hand" ? "hand" : "battlefield", counters: 0 }];
  if (/^(?:then )?discard two cards unless you discard an artifact card$/.test(lower)) return [{ type: "discardUnlessArtifact" }];
  // „you may cast target instant or sorcery card from your graveyard“ (mit Kosten) – „If that spell would be put into your graveyard, exile it instead“
  if ((m = lower.match(/^you may cast (target .+? card from your graveyard)$/))) {
    const t = addTarget(specs, m[1]);
    if (t !== null) return [{ type: "gyPermit", t }];
  }
  if ((m = lower.match(/^that player chooses up to (two|three) (creatures|permanents|lands) they control, then sacrifices the rest$/))) return [{ type: "keepN", who: { k: "subject" }, n: COUNT_WORDS[m[1]], what: m[2].replace(/s$/, "") }];
  if ((m = lower.match(/^(exile target nonland permanent an opponent controls) and all tokens that player controls with the same name as that permanent$/))) {
    const t = addTarget(specs, "target nonland permanent an opponent controls");
    if (t !== null) return [{ type: "exile", t }, { type: "exileSameNameTokens", t }];
  }
  if ((m = lower.match(/^(?:counter target activated or triggered ability|counter target spell, activated ability, or triggered ability)$/))) {
    specs.push({ kind: /spell/.test(lower) ? "spellOrAbility" : "ability" });
    return [{ type: "counterSpell", t: specs.length - 1 }];
  }
  if (/^you may put a creature card and\/or a land card from your hand onto the battlefield$/.test(lower)) return [{ type: "may", effects: [{ type: "handToField", what: "creature", tapped: false }] }, { type: "may", effects: [{ type: "handToField", what: "land", tapped: false }] }];
  if ((m = lower.match(/^create (two|three|four|five|six|seven|eight|nine|ten) of those tokens$/))) return [{ type: "thoseTokens", n: COUNT_WORDS[m[1]] }];
  if (lower === "draw an additional card") return [{ type: "draw", who: { k: "you" }, n: 1 }];
  // „you draw a card and target opponent may draw a card“
  if ((m = lower.match(/^you draw a card and (target opponent|target player) may draw a card$/))) {
    const t = addTarget(specs, m[1]);
    if (t !== null) return [{ type: "draw", who: { k: "you" }, n: 1 }, { type: "may", who: { k: "target", t }, effects: [{ type: "draw", who: { k: "target", t }, n: 1 }] }];
  }
  // Auswahl ohne Anvisieren: „Each opponent chooses a creature with the greatest mana value among creatures they control“, „for each opponent, choose an artifact or land that player controls“
  if ((m = lower.match(/^each opponent chooses an? (creature|artifact|permanent|nonland permanent) with the greatest (mana value|power) among (?:creatures|artifacts|permanents|nonland permanents) they control$/))) {
    return [{ type: "chooseEach", who: { k: "eachOpp" }, byPlayer: true, spec: m[1] === "nonland permanent" ? { kind: "permanent", nonTypes: ["land"] } : { kind: m[1] }, greatest: m[2] === "mana value" ? "mv" : "power" }];
  }
  if ((m = lower.match(/^for each opponent, choose an? (.+?) that player controls$/))) {
    const spec = parseTargetSpec(`target ${m[1]}`);
    if (spec) return [{ type: "chooseEach", who: { k: "eachOpp" }, byPlayer: false, spec }];
  }
  if (/^return those creatures to their owners' hands$/.test(lower)) return [{ type: "chosenAct", act: "bounce" }];
  if (/^destroy the chosen permanents$/.test(lower)) return [{ type: "chosenAct", act: "destroy" }];
  // „Destroy any number of target tapped creatures with different controllers“
  if ((m = lower.match(/^(destroy|exile|tap) any number of target (.+?)s with different controllers$/))) {
    const base = parseTargetSpec(`target ${m[2]}`);
    if (base) {
      const effects = [];
      const mark = specs.length;
      for (let i = 0; i < 6; i += 1) {
        specs.push({ ...base, optional: true, limitGroup: mark, distinctControllers: true });
        effects.push({ type: m[1], t: specs.length - 1 });
      }
      return effects;
    }
  }
  // „you may attach any number of target Equipment to it“
  if ((m = lower.match(/^(you may )?attach any number of target (equipment|auras?) (?:you control )?to (?:it|~)$/))) {
    const effects = [];
    const mark = specs.length;
    for (let i = 0; i < 6; i += 1) {
      specs.push({ kind: "artifact", subtypes: ["equipment"], optional: true, limitGroup: mark });
      effects.push({ type: "attachToSelf", t: specs.length - 1 });
    }
    return m[1] ? [{ type: "may", effects }] : effects;
  }
  // „discard any number of cards, then draw that many cards plus one“
  if (/^(?:you )?discard any number of cards$/.test(lower)) return [{ type: "discardAny" }];
  if ((m = lower.match(/^draw that many cards( plus one)?$/))) return [{ type: "draw", who: { k: "you" }, n: 0, nFrom: { discarded: true }, ...(m[1] ? { plus: 1 } : {}) }];
  if ((m = s.match(/^otherwise, (.+)$/i))) {
    const mark = specs.length;
    const inner = parseSentence(m[1], specs);
    if (inner) return [{ type: "otherwise", effects: inner }];
    specs.length = mark;
  }
  if (lower === "you win the game") return [{ type: "winGame" }];
  if ((m = lower.match(/^gain control of all (artifacts|creatures|lands|permanents|enchantments) that player controls$/))) return [{ type: "gainControlAll", what: m[1].replace(/s$/, ""), ofSubject: true }];
  if ((m = lower.match(/^proliferate (twice|three times|x times)$/))) return [{ type: "proliferateTimes", n: { twice: 2, "three times": 3, "x times": "X" }[m[1]] }];
  // „When you discard a (nonland) card this way, …“: reflexiver Auslöser auf das gerade Abgeworfene
  if ((m = lower.match(/^when you discard an? (nonland |land |creature |noncreature )?card this way, (.+)$/))) {
    const inner = parseEffectText(s.replace(/^when you discard an? (?:nonland |land |creature |noncreature )?card this way, /i, ""));
    if (inner.unparsed.length === 0) {
      const word = (m[1] ?? "").trim();
      const cond = { kind: "discardedType", type: word ? word.replace(/^non/, "") : "card", ...(word.startsWith("non") ? { non: true } : {}) };
      const base = specs.length;
      specs.push(...inner.specs);
      return [{ type: "ifCond", cond, effects: inner.effects.map(effect => shiftEffectTargets(effect, base)) }];
    }
  }
  // Nachgestellte Bedingung: „<Effekt> if <Bedingung>“
  if ((m = s.match(/^(.+?) if (.+)$/i)) && !/^(?:if|then|when|whenever|unless)\b/i.test(s) && !/\b(?:if able|if you do|if you don't)$/i.test(s)) {
    const cond = parseCondition(m[2], phrase => parseTargetSpec(phrase));
    if (cond) {
      const mark = specs.length;
      const inner = parseSentence(m[1], specs);
      if (inner) return [{ type: "ifCond", cond, effects: inner }];
      specs.length = mark;
    }
  }
  // „choose target …“: nur das Ziel; folgende Sätze beziehen sich mit „that creature“ darauf
  if ((m = lower.match(/^choose (target .+)$/))) {
    const t = addTarget(specs, m[1]);
    if (t !== null) {
      specs[t] = { ...specs[t], chosenRef: true };
      return [{ type: "noop" }];
    }
  }
  // „~ deals N damage to each opponent who discarded their hand this way“: an alle, die bei „each … may“ zugestimmt haben
  if ((m = lower.match(/^~ deals (\d+) damage to each (opponent|player) who [a-z ']+ this way$/))) return [{ type: "damage", n: Number(m[1]), to: { k: "mayYes", opponentsOnly: m[2] === "opponent" } }];
  if ((m = lower.match(/^(target creature(?: you control)?) gets ([+-]\d+)\/([+-]\d+) until end of turn and can't be blocked this turn$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "pump", p: Number(m[2]), th: Number(m[3]), t }, { type: "grantKw", kws: ["unblockable"], t }];
  }
  // „it gets +X/+0 until end of turn“ (das auslösende/zuletzt betroffene Permanent)
  if ((m = lower.match(/^(?:it|that creature) gets ([+-]\d+|[+-]x)\/([+-]\d+|[+-]x) until end of turn$/)) && specs.length === 0) {
    const value = v => (/x$/.test(v) ? (v.startsWith("-") ? "-X" : "X") : Number(v));
    return [{ type: "pumpLast", p: value(m[1]), th: value(m[2]) }];
  }
  // „(until end of turn,) that creature can't be blocked (by creatures your opponents control) (this turn)“
  if ((m = lower.match(/^(?:until end of turn, )?(that creature|target creature(?: you control)?) can't be blocked(?: by creatures your opponents control)?(?: this turn| until end of turn)?$/))) {
    if (m[1] === "that creature") return specs.length > 0 ? [{ type: "grantKw", kws: ["unblockable"], t: specs.length - 1 }] : [{ type: "grantLast", kws: ["unblockable"] }];
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "grantKw", kws: ["unblockable"], t }];
  }
  // „another target … gains indestructible for as long as you control ~“
  if ((m = lower.match(/^((?:another )?target [a-z ]+?) gains? ([a-z ,]+?) for as long as you control ~$/))) {
    const kws = m[2].split(/,\s*(?:and )?| and /).map(word => word.trim()).filter(Boolean);
    const t = kws.every(word => KEYWORDS.includes(word)) ? addTarget(specs, m[1]) : null;
    if (t !== null) return [{ type: "grantWhileControl", kws, t }];
  }
  // „Exile any number of target players' graveyards“
  if (/^exile any number of target players' graveyards$/.test(lower)) {
    const effects = [];
    const mark = specs.length;
    for (let i = 0; i < 6; i += 1) {
      specs.push({ kind: "player", optional: true, limitGroup: mark });
      effects.push({ type: "exileGraveyard", t: specs.length - 1 });
    }
    return effects;
  }
  // „prevent all damage that would be dealt to you this turn“
  if (lower === "prevent all damage that would be dealt to you this turn") return [{ type: "preventAllToYou" }];
  // „target creature(s) can't block this turn“
  if ((m = lower.match(/^(target creature(?: an opponent controls| you don't control)?) can't block this turn$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "grantKw", kws: ["cant-block"], t }];
  }
  // „Untap/Tap two other target creatures“: feste Zahl von Zielen
  if ((m = s.match(/^(tap|untap|destroy|exile) (two|three) (other )?target (.+)$/i))) {
    const effects = [];
    const mark = specs.length;
    const words = m[4].toLowerCase().split(" ");
    const plural = words.findIndex(word => /[a-z]s$/.test(word));
    if (plural !== -1) words[plural] = singular(words[plural]);
    for (let i = 0; i < COUNT_WORDS[m[2].toLowerCase()]; i += 1) {
      const t = addTarget(specs, `${m[3] ? "another " : ""}target ${words.join(" ")}`);
      if (t === null) {
        specs.length = mark;
        return null;
      }
      specs[t] = { ...specs[t], limitGroup: mark };
      effects.push({ type: m[1].toLowerCase(), t, ...(i > 0 && m[1].toLowerCase() === "exile" ? { keepPrevious: true } : {}) });
    }
    return effects;
  }
  // „Each player/opponent may <Aktion>“: jeder entscheidet selbst; die Aktion läuft für ihn (aus seiner Sicht)
  if ((m = lower.match(/^(each player|each opponent|each other player) may (.+)$/))) {
    const own = s.replace(/^.*? may /i, "").replace(/\btheir\b/gi, "your").replace(/\bthey\b/gi, "you").replace(/\bthem\b/gi, "you");
    const inner = parseEffectText(`You ${own}`);
    if (inner.unparsed.length === 0 && inner.specs.length === 0 && inner.effects.length > 0) {
      return [{ type: "eachMay", who: { k: m[1] === "each player" ? "each" : "eachOpp" }, effects: inner.effects }];
    }
  }
  // Folgesätze: „Each player who discarded … this way draws a card“, „Each opponent who doesn't loses 2 life“
  if ((m = lower.match(/^each (player|opponent) who (does|doesn't|did|didn't|discarded [a-z ]+? this way|[a-z]+ed [a-z ]+? this way) (.+)$/))) {
    const didIt = !/n't$/.test(m[2]);
    const verb = m[3].replace(/^(\w+?)(e?s)\b/, (whole, stem, suffix) => (/^(?:loses|draws|gains|discards|sacrifices|creates|mills|exiles|returns|puts|takes|gets)$/.test(whole) ? whole.replace(/s$/, "") : whole));
    const inner = parseEffectText(`You ${verb.replace(/\btheir\b/g, "your")}`);
    if (inner.unparsed.length === 0 && inner.specs.length === 0 && inner.effects.length > 0) {
      return [{ type: "forEachMay", did: didIt, opponentsOnly: m[1] === "opponent", effects: inner.effects }];
    }
  }
  // „For each opponent who does, create …“: der Wirkende erhält den Effekt je zustimmendem Gegner
  if ((m = lower.match(/^for each (player|opponent) who (does|doesn't|did|didn't), (.+)$/))) {
    const inner = parseEffectText(s.replace(/^for each (?:player|opponent) who [a-z']+, /i, ""));
    if (inner.unparsed.length === 0 && inner.specs.length === 0 && inner.effects.length > 0) {
      return [{ type: "repeatPerMay", did: !/n't$/.test(m[2]), opponentsOnly: m[1] === "opponent", effects: inner.effects }];
    }
  }
  if (lower === "if you do, draw a card for each card discarded this way") return [{ type: "ifDid", effects: [{ type: "draw", who: { k: "you" }, n: 0, nFrom: { discarded: true } }] }];
  if ((m = lower.match(/^attach (up to one )?(target equipment you control) to (target [a-z]+ you control)$/))) {
    const gear = addTarget(specs, m[2]);
    const holder = addTarget(specs, m[3]);
    if (gear === null || holder === null) return null;
    if (m[1]) specs[gear] = { ...specs[gear], optional: true };
    return [{ type: "attachTargetTo", t: gear, to: holder }];
  }
  if ((m = lower.match(/^attach (?:up to one )?(target equipment you control) to (?:it|~)$/))) {
    const t = addTarget(specs, m[1]);
    if (t === null) return null;
    if (/up to one/.test(lower)) specs[t] = { ...specs[t], optional: true };
    return [{ type: "attachToSelf", t }];
  }
  if ((m = lower.match(/^if you put a counter on a creature this turn, (.+)$/))) {
    const inner = parseSentence(m[1], specs);
    return inner ? [{ type: "ifCond", cond: { kind: "counterPutThisTurn" }, effects: inner }] : null;
  }
  if ((m = lower.match(/^(exile|destroy) up to two target (creatures|artifacts|enchantments|artifacts and\/or enchantments|nonland permanents)$/))) {
    const noun = { creatures: "target creature", artifacts: "target artifact", enchantments: "target enchantment", "artifacts and/or enchantments": "target artifact or enchantment", "nonland permanents": "target nonland permanent" }[m[2]];
    const effects = [];
    for (let i = 0; i < 2; i += 1) {
      const t = addTarget(specs, noun);
      if (t === null) return null;
      specs[t] = { ...specs[t], optional: true };
      effects.push({ type: m[1], t });
    }
    return effects;
  }
  if ((m = lower.match(/^support (\d+)$/))) {
    const n = Number(m[1]);
    const effects = [];
    for (let i = 0; i < n; i += 1) {
      const t = addTarget(specs, "another target creature");
      if (t === null) return null;
      specs[t] = { ...specs[t], optional: true };
      effects.push({ type: "counters", n: 1, kind: "+1/+1", t });
    }
    return effects;
  }
  if (lower === "each opponent draws a card, then you draw a card for each opponent who drew a card this way") return [{ type: "draw", who: { k: "eachOpp" }, n: 1 }, { type: "draw", who: { k: "you" }, n: 1, per: "opponent" }];
  if ((m = lower.match(new RegExp(`^it deals ${N} damage to (target .+)$`)))) {
    const n = num(m[1]);
    const t = n === null ? null : addTarget(specs, m[2]);
    return t === null ? null : [{ type: "damage", n, to: { k: "target", t } }];
  }
  if ((m = lower.match(/^destroy all (non-)?([a-z]+) creatures$/)) && SUBTYPES.has(m[2])) return [{ type: "destroyAll", what: "creature", mode: "destroy", ...(m[1] ? { nonSubtype: m[2] } : { subtype: m[2] }) }];
  if (lower === "each other player discards a card" || lower === "each opponent discards a card") return [{ type: "discard", who: { k: "eachOpp" }, n: 1 }];
  if (lower === "you draw a card for each card discarded this way" || lower === "draw a card for each card discarded this way") return [{ type: "draw", who: { k: "you" }, n: 0, nFrom: { discarded: true } }];
  if ((m = lower.match(/^reveal the top (two|three|four|five|six|seven|\d+) cards of your library$/))) return [{ type: "lookTop", n: num(m[1]) }];
  if ((m = lower.match(/^you may put an? ([a-z]+) card from among them into your hand$/))) return [{ type: "lookTake", what: m[1], count: 1, optional: true }];
  if ((m = lower.match(/^return ~ from your graveyard to (your hand|the battlefield)( tapped)?$/))) return [{ type: "returnSelfFromGy", to: m[1] === "your hand" ? "hand" : "battlefield", tapped: Boolean(m[2]) }];
  if ((m = lower.match(/^(you may )?sacrifice (a|an|another) ([a-z]+) or ([a-z]+)$/))) {
    const effect = { type: "sacrificeOwn", what: "permanent", anyOf: [m[3], m[4]], other: m[2] === "another" };
    return m[1] ? [{ type: "may", effects: [effect] }] : [effect];
  }
  if ((m = lower.match(/^(you may )?sacrifice (a|an|another) (creature|artifact|enchantment|land|permanent|nonland permanent|token|[a-z]+)$/)) && !["it", "them"].includes(m[3])) {
    const what = m[3] === "nonland permanent" ? "nonland" : m[3];
    const effect = { type: "sacrificeOwn", what, other: m[2] === "another" };
    return m[1] ? [{ type: "may", effects: [effect] }] : [effect];
  }
  if ((m = lower.match(new RegExp(`^~ deals ${N} damage to each of up to (two|three) (?:other )?target (creatures|creatures and/or planeswalkers|creatures and/or players|permanents)$`)))) {
    const n = num(m[1]);
    if (n === null || n === "X") return null;
    const effects = [];
    for (let i = 0; i < { two: 2, three: 3 }[m[2]]; i += 1) {
      const t = addTarget(specs, m[3] === "creatures and/or players" ? "any target" : m[3] === "creatures and/or planeswalkers" ? "target creature or planeswalker" : "target creature");
      if (t === null) return null;
      specs[t] = { ...specs[t], optional: true };
      effects.push({ type: "damage", n, to: { k: "target", t } });
    }
    return effects;
  }
  if ((m = lower.match(/^you may cast (target (?:instant or sorcery|instant|sorcery|creature|artifact|enchantment|permanent) card)(?: with mana value (\d+) or less)? from your graveyard without paying its mana cost$/))) {
    const t = addTarget(specs, `${m[1]} from your graveyard`);
    if (t !== null) {
      if (m[2]) specs[t] = { ...specs[t], mvMax: Number(m[2]) };
      return [{ type: "freeCast", t }];
    } // sonst: speziellere Regeln weiter unten
  }
  if ((m = lower.match(/^you may cast an? (spell|creature spell|noncreature spell|instant or sorcery spell|artifact spell) with mana value (\d+) or less from your hand without paying its mana cost$/))) {
    const what = { spell: null, "creature spell": "creature", "instant or sorcery spell": "instant or sorcery", "artifact spell": "artifact", "noncreature spell": null }[m[1]];
    return [{ type: "freeCastFromHand", mvMax: Number(m[2]), what }];
  }
  if (/^you may cast (?:that card|it|the exiled card|that spell|those cards|one of those cards) without paying its mana cost$/.test(lower)) return [{ type: "freeCastLast" }];
  if (/^if that spell would be put into (?:your|a|its owner's) graveyard, exile it instead$/.test(lower)) return [{ type: "freeCastExile" }];
  if (lower === "you may sacrifice it" || lower === "you may sacrifice ~") return [{ type: "may", effects: [{ type: "sacrificeSelf" }] }];
  if (/^sacrifice (?:her|him|~)$/.test(lower)) return [{ type: "sacrificeSelf" }];
  if ((m = lower.match(/^you may put up to (two|three) ([a-z]+) cards from among them into your hand$/))) return [{ type: "lookTake", what: m[2], count: num(m[1]), optional: true }];
  if ((m = lower.match(/^those creatures get ([+-]\d+)\/([+-]\d+) until end of turn$/))) return [{ type: "pumpAll", scope: "you", p: Number(m[1]), th: Number(m[2]), kws: [], attackingOnly: true }];
  if ((m = lower.match(/^you may cast (target instant card) from your graveyard without paying its mana cost$/))) {
    const t = addTarget(specs, "target instant or sorcery card from your graveyard");
    if (t === null) return null;
    specs[t] = { ...specs[t], onlyInstant: true };
    return [{ type: "freeCast", t }];
  }
  if ((m = lower.match(/^return target ([a-z]+) or ([a-z]+) card from your graveyard to your hand$/)) && !["creature", "artifact", "enchantment", "land", "instant", "sorcery", "permanent"].includes(m[1])) {
    const t = addTarget(specs, "target permanent card from your graveyard");
    if (t === null) return null;
    specs[t] = { ...specs[t], subtypes: [m[1], m[2]] };
    return [{ type: "reanimate", t, to: "hand", counters: 0 }];
  }
  if ((m = lower.match(/^you may have (target attacking creature) gain ([a-z ]+) until end of turn$/))) {
    const t = addTarget(specs, m[1]);
    const kws = [m[2].trim()].filter(word => KEYWORDS.includes(word));
    return t === null || kws.length === 0 ? null : [{ type: "may", effects: [{ type: "grantKw", kws, t }] }];
  }
  if ((m = lower.match(/^all (non[a-z]+ )?creatures get ([+-]x|[+-]\d+)\/([+-]x|[+-]\d+) until end of turn$/))) {
    const value = v => (/x$/.test(v) ? (v.startsWith("-") ? "-X" : "X") : Number(v));
    return [{ type: "pumpAll", scope: "all", p: value(m[2]), th: value(m[3]), kws: [], ...(m[1] ? { nonType: m[1].trim().slice(3) } : {}) }];
  }
  // Kopien: „create a token that's a copy of <Bezug>(, except …)“
  if ((m = lower.match(/^create (?:a|two) (tapped )?tokens? that's a copy of (.+?)(?:, except (.+))?$/))) {
    const count = /^create two/.test(lower) ? 2 : 1;
    const mods = copyExceptions(m[3]);
    if (!mods) return null;
    const ref = m[2];
    let source;
    if (["~", "it", "that creature", "that card", "that permanent", "that token"].includes(ref)) source = ref === "~" ? { k: "self" } : { k: "last" };
    else if (/^(?:up to one |another )?target /.test(ref)) {
      const t = addTarget(specs, ref.replace(/^up to one /, ""));
      if (t === null) return null;
      if (/^up to one/.test(ref)) specs[t] = { ...specs[t], optional: true };
      source = { k: "target", t };
    } else return null;
    return [{ type: "copyOf", source, mods, n: count, tapped: Boolean(m[1]) }];
  }
  if (/^you may choose new targets for (the|that|target) (cop(y|ies)|spell or ability)$/.test(lower)) return [{ type: "retargetCopies" }];
  if ((m = lower.match(new RegExp(`^you may have (?:it|~) deal ${N} damage to each creature$`)))) {
    const n = num(m[1]);
    return n === null ? null : [{ type: "may", effects: [{ type: "damage", n, to: { k: "eachCreature" } }] }];
  }
  if ((m = lower.match(/^you may put up to (two|three|four) (land|creature) cards from your hand onto the battlefield( tapped)?$/))) return [{ type: "handToField", what: m[2], count: COUNT_WORDS[m[1]], tapped: Boolean(m[3]) }];
  if ((m = lower.match(/^you may put an? ((?:creature|land|artifact|enchantment|planeswalker|permanent)(?: or (?:creature|land|artifact|enchantment|planeswalker))?) card(?: with mana value (\d+) or less)? from your hand onto the battlefield( tapped)?$/))) {
    return [{ type: "may", effects: [{ type: "handToField", what: m[1].replace(/ or /g, "|"), tapped: Boolean(m[3]), ...(m[2] ? { mvMax: Number(m[2]) } : {}) }] }];
  }
  // „You may …“: der Spieler entscheidet (Ja/Nein); „If you do, …“ folgt nur nach „Ja“.
  if ((m = lower.match(/^you may (.+)$/))) {
    const inner = parseSentence(s.slice(8), specs);
    return inner ? [{ type: "may", effects: inner }] : null;
  }
  if ((m = lower.match(/^(?:if|when) you do, (.+)$/)) && !/^that creature gains/.test(m[1])) {
    const inner = parseSentence(s.slice(s.indexOf(",") + 2), specs);
    return inner ? [{ type: "ifDid", effects: inner }] : null;
  }

  if ((m = lower.match(/^gain control of (target (?:creature|permanent|artifact|land|enchantment)(?: an opponent controls)?)( until end of turn)?$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "control", t, untilEot: Boolean(m[2]) }];
  }
  if ((m = lower.match(/^double the number of each kind of counter on (target (?:permanent|creature|artifact|planeswalker))$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "doubleKinds", t }];
  }
  if ((m = lower.match(/^(target creature you control) explores$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "explore", t }];
  }
  if ((m = lower.match(/^(~|it|he|she|that creature) explores$/))) return [{ type: "explore", who: ["~", "he", "she"].includes(m[1]) ? "self" : "subject" }];
  if (/^(?:that creature|it|those creatures) doesn't untap during (?:its|their) controller's next untap step$/.test(lower)) return [{ type: "freeze", t: specs.length > 0 ? 0 : null }];
  if (lower === "untap that creature" || lower === "untap it") return [{ type: "untapLast" }];
  if (/^(?:it|that creature) gains haste until end of turn$/.test(lower)) return [{ type: "hasteLast" }];
  if (lower === "prevent all combat damage that would be dealt this turn") return [{ type: "fog" }];
  if (lower === "take an extra turn after this one") return [{ type: "extraTurn" }];
  if ((m = lower.match(/^((?:another )?target [a-z' -]+?|~) gains? ([a-z ,]+?) until end of turn$/))) {
    const kws = m[2].split(/,| and /).map(word => word.trim()).filter(Boolean);
    if (kws.length === 0 || !kws.every(word => KEYWORDS.includes(word))) return null;
    if (m[1] !== "~" && !["creature", "myCreature"].includes((targetKind(m[1]) ? { kind: targetKind(m[1]) } : parseTargetSpec(m[1]))?.kind)) return null;
    if (m[1] === "~") return [{ type: "grantKw", kws, self: true }];
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "grantKw", kws, t }];
  }
  if ((m = lower.match(new RegExp(`^${WHO} sacrifices? (?:a|an|one) (nontoken )?(creature|artifact|enchantment|land|permanent|nonland permanent)(?: of (?:their|that player's|your) choice)?$`)))) {
    const who = parseWho(m[1], specs);
    return who ? [{ type: "sacrifice", who, what: m[3] === "nonland permanent" ? "nonland" : m[3], ...(m[2] ? { nontoken: true } : {}) }] : null;
  }

  if ((m = lower.match(new RegExp(`^(?:${WHO} )?draws? ${N} cards?$`)))) {
    const who = parseWho(m[1] ?? "you", specs);
    return who && num(m[2]) !== null ? [{ type: "draw", who, n: num(m[2]) }] : null;
  }
  if ((m = lower.match(new RegExp(`^(?:${WHO} )?gains? ${N} life$`)))) {
    const who = parseWho(m[1] ?? "you", specs);
    return who && num(m[2]) !== null ? [{ type: "life", who, n: num(m[2]) }] : null;
  }
  if ((m = lower.match(new RegExp(`^(?:${WHO} )?loses? ${N} life$`)))) {
    const who = parseWho(m[1] ?? "you", specs);
    if (!who || num(m[2]) === null) return null;
    return [num(m[2]) === "X" ? { type: "life", who, n: "X", negate: true } : { type: "life", who, n: -num(m[2]) }];
  }
  if ((m = lower.match(new RegExp(`^(?:${WHO} )?mills? ${N} cards?$`)))) {
    const who = parseWho(m[1] ?? "you", specs);
    return who && num(m[2]) !== null ? [{ type: "mill", who, n: num(m[2]) }] : null;
  }
  if ((m = lower.match(new RegExp(`^${WHO} discards? ${N} cards?$`)))) {
    const who = parseWho(m[1], specs);
    return who && num(m[2]) !== null ? [{ type: "discard", who, n: num(m[2]) }] : null;
  }
  if ((m = lower.match(new RegExp(`^(?:you )?scry ${N}$`)))) return num(m[1]) !== null ? [{ type: "scry", n: num(m[1]) }] : null;
  if ((m = lower.match(new RegExp(`^surveil ${N}$`)))) return num(m[1]) !== null ? [{ type: "surveil", n: num(m[1]) }] : null;

  if (lower === "you gain that much life") return [{ type: "life", who: { k: "you" }, n: 0, nFromDamage: true }];
  if (/^(?:it|~) deals that much damage to each other opponent$/.test(lower)) return [{ type: "damage", n: 0, nFromDamage: true, to: { k: "eachOtherOpp" } }];
  if ((m = lower.match(/^~ deals ([0-9]+) damage to each creature with flying and each player$/))) return [{ type: "damage", n: Number(m[1]), to: { k: "flyingAndPlayers" } }];
  if (lower === "~ deals x damage to each creature, where x is the number of creatures on the battlefield") return [{ type: "damage", n: 1, per: "creature", to: { k: "eachCreature" } }];
  if ((m = lower.match(/^~ deals ([0-9]+) damage to each creature and each player$/))) return [{ type: "damage", n: Number(m[1]), to: { k: "everything" } }];
  if ((m = lower.match(new RegExp(`^~ deals ${N} damage to (.+)$`)))) {
    const n = num(m[1]);
    const to = m[2];
    if (n === null) return null;
    if (to === "each opponent") return [{ type: "damage", n, to: { k: "eachOpp" } }];
    if (to === "defending player") return [{ type: "damage", n, to: { k: "defending" } }];
    if (to === "that player") return [{ type: "damage", n, to: { k: "subject" } }];
    if (to === "you") return [{ type: "damage", n, to: { k: "you" } }];
    if (to === "each player") return [{ type: "damage", n, to: { k: "each" } }];
    if (to === "each creature") return [{ type: "damage", n, to: { k: "eachCreature" } }];
    if (to === "each creature you don't control") return [{ type: "damage", n, to: { k: "eachOppCreature" } }];
    const t = addTarget(specs, to);
    return t === null ? null : [{ type: "damage", n, to: { k: "target", t } }];
  }

  if ((m = lower.match(/^attach (?:~|it) to (target creature you control|target creature)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "attach", t }];
  }
  if ((m = lower.match(new RegExp(`^(?:then )?if ~ was cast from (?:a|your) graveyard, put ${N} \\+1/\\+1 counters? on (?:that|it|the) token$`)))) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "flashbackTokenCounters", n }];
  }
  if ((m = lower.match(/^if you do, that creature gains ([a-z ]+?) until end of turn(?: and must be blocked this turn if able)?$/))) {
    const kws = m[1].split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    return kws.length > 0 ? [{ type: "grantTemp", kws }] : null;
  }
  if ((m = lower.match(new RegExp(`^return (target (?:creature|artifact|enchantment|land|permanent) card (?:from|in) your graveyard) to (the battlefield|your hand)(?: with ${N} additional (\\+1/\\+1) counters? on it)$`)))) {
    const t = addTarget(specs, m[1]);
    const n = num(m[3]);
    if (t === null || n === null || n === "X") return null;
    return [{ type: "reanimate", t, to: m[2] === "your hand" ? "hand" : "battlefield", counters: n }];
  }
  if ((m = lower.match(new RegExp(`^(?:it|that creature) enters with ${N} additional \\+1/\\+1 counters? on it$`)))) {
    const n = num(m[1]);
    return n === null || n === "X" ? null : [{ type: "reanimateCounters", n }];
  }
  if (/^(?:it|that creature)(?:'s| is) an? [a-z ]+ in addition to its other (?:colors and )?types?$|^it'?s a [a-z ]+ in addition to its other colors and types$/.test(lower)) return [{ type: "noop" }];
  if ((m = lower.match(/^destroy all creatures with (power|toughness|mana value) (\d+) or (greater|less)$/))) {
    return [{ type: "destroyAll", what: "creature", filter: { of: m[1] === "mana value" ? "mv" : m[1], op: m[3] === "greater" ? "gte" : "lte", n: Number(m[2]) } }];
  }
  if (lower === "destroy all tapped creatures") return [{ type: "destroyAll", what: "creature", mode: "destroy", onlyTapped: true }];
  if ((m = lower.match(/^destroy each nonland permanent with mana value x or less$/))) return [{ type: "destroyAll", what: "permanent", mode: "destroy", nonTypes: ["land"], filter: { of: "mv", op: "lte", n: "X" } }];
  if ((m = lower.match(/^(destroy|exile) all ((?:non[a-z]+,? )*)(creatures|artifacts|enchantments|lands|planeswalkers|permanents)((?:,? (?:and )?(?:creatures|artifacts|enchantments|lands|planeswalkers))*)$/))) {
    const single = { creatures: "creature", artifacts: "artifact", enchantments: "enchantment", lands: "land", planeswalkers: "planeswalker", permanents: "permanent" };
    const what = [single[m[3]], ...[...m[4].matchAll(/(creatures|artifacts|enchantments|lands|planeswalkers)/g)].map(item => single[item[1]])];
    const nonTypes = [...m[2].matchAll(/non([a-z]+)/g)].map(item => item[1]).filter(word => word !== "token");
    return [{ type: "destroyAll", what: what.length === 1 ? what[0] : what, mode: m[1], ...(nonTypes.length ? { nonTypes } : {}), ...(/nontoken/.test(m[2]) ? { nontoken: true } : {}) }];
  }
  // --- Biss und Kampf, Friedhof, Wirkungen mit Bezug auf das Ziel
  if ((m = lower.match(/^(target creature you control) deals damage equal to its power to (target creature(?: or planeswalker)? you don't control|target creature)$/))) {
    const from = addTarget(specs, m[1]);
    const to = addTarget(specs, m[2]);
    return from === null || to === null ? null : [{ type: "bite", from, to }];
  }
  if ((m = lower.match(/^(target creature you control) fights (target creature you don't control|target creature)$/))) {
    const a = addTarget(specs, m[1]);
    const b = addTarget(specs, m[2]);
    return a === null || b === null ? null : [{ type: "fight", a, b }];
  }
  if (/^if the creature you control has trample, excess damage is dealt to that creature's controller instead$/.test(lower)) return [{ type: "biteTrample" }];
  if ((m = lower.match(/^exile (?:all cards from )?(target player's|target opponent's) graveyard$/))) {
    const t = addTarget(specs, m[1] === "target player's" ? "target player" : "target opponent");
    return t === null ? null : [{ type: "exileGraveyard", t }];
  }
  if ((m = lower.match(/^put x ([+-]1\/[+-]1) counters? on (target creature), where x is (?:that creature's|its) power$/))) {
    const t = addTarget(specs, m[2]);
    return t === null ? null : [{ type: "counters", n: 0, kind: m[1], t, xFrom: { stat: "power", t } }];
  }
  if ((m = lower.match(/^counter (target .+?) unless its controller pays (\{[^}]+\}(?:\{[^}]+\})*)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null || !/spell$/.test(m[1]) ? null : [{ type: "counterSpell", t, unlessPay: m[2] }];
  }
  if (/^(?:it|they|that creature|those creatures|a creature destroyed this way) can't be regenerated$/.test(lower)) return [{ type: "noop" }];
  if ((m = lower.match(/^its controller gains life equal to its (power|toughness)$/))) {
    return specs.length > 0 ? [{ type: "life", who: { k: "controllerOf", t: 0 }, n: 0, nFrom: { stat: m[1], t: 0 } }] : null;
  }
  if ((m = lower.match(new RegExp(`^(?:its controller|that player) gains ${N} life$`)))) {
    return specs.length > 0 && typeof num(m[1]) === "number" ? [{ type: "life", who: { k: "controllerOf", t: 0 }, n: num(m[1]) }] : null;
  }
  if ((m = lower.match(/^its controller may (.+)$/)) && specs.length > 0) {
    const inner = parseSentence(s.slice(s.toLowerCase().indexOf("may ") + 4).replace(/\btheir library\b/i, "your library"), specs);
    return inner ? [{ type: "may", who: { k: "controllerOf", t: 0 }, effects: inner.map(effect => ({ ...effect, forWho: { k: "controllerOf", t: 0 } })) }] : null;
  }
  if ((m = lower.match(/^(?:you|that player) (?:takes?|take) an extra turn after this one$/)) || lower === "target player takes an extra turn after this one") {
    return [{ type: "extraTurn" }];
  }
  if ((m = lower.match(/^add one mana of any color$/))) return [{ type: "manaAny", n: 1 }];
  if ((m = lower.match(/^add mana of one chosen color (for each|equal to) (.+)$/))) {
    const q = m[1] === "for each" ? parseForEach(m[2], phrase => parseTargetSpec(phrase)) : parseQuantity(m[2], phrase => parseTargetSpec(phrase));
    return q ? [{ type: "manaAny", n: q }] : null;
  }
  if (lower === "each player other than its controller creates a token that's a copy of it" && specs.length > 0) return [{ type: "copyForOthers", t: specs.length - 1 }];
  if ((m = lower.match(new RegExp(`^discards? ${N} cards?$`)))) return num(m[1]) !== null ? [{ type: "discard", who: { k: "you" }, n: num(m[1]) }] : null;
  if ((m = lower.match(/^put (one|two|three) cards? from your hand on top of your library(?: in any order)?$/))) {
    return [{ type: "putBack", n: num(m[1]) }];
  }
  if ((m = lower.match(/^(target player|target opponent) reveals their hand$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "revealHand", t }];
  }
  if ((m = lower.match(/^you choose an? ((?:non[a-z]+(?:, )?)+|[a-z]+) card from it$/))) {
    const excluded = [...m[1].matchAll(/non([a-z]+)/g)].map(item => item[1]);
    return [{ type: "chooseFromRevealed", exclude: excluded }];
  }
  if (lower === "that player discards that card") return [{ type: "discardChosen" }];
  if ((m = lower.match(/^(?:you |)(?:create|creates) (a|an|one|two|three|x) (treasure|food|clue|blood|lander|map|gold|powerstone) tokens?$/i))) {
    return [{ type: "namedToken", n: num(m[1]), name: m[2][0].toUpperCase() + m[2].slice(1) }];
  }
  if (lower === "investigate") return [{ type: "namedToken", n: 1, name: "Clue" }];
  if ((m = lower.match(/^return (target card (?:from|in) your graveyard) to your hand$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "reanimate", t, to: "hand", counters: 0 }];
  }
  if ((m = lower.match(/^put (target creature card from a graveyard) onto the battlefield under your control$/))) {
    specs.push({ kind: "gyCreatureAny" });
    return [{ type: "reanimate", t: specs.length - 1, to: "battlefield", counters: 0, anyGraveyard: true }];
  }
  if ((m = lower.match(/^you lose life equal to its mana value$/)) && specs.length > 0) return [{ type: "life", who: { k: "you" }, n: 0, nFrom: { stat: "mv", t: 0, negate: true } }];
  if ((m = lower.match(/^put (target .+) on the (bottom|top) of its owner's library$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "tuck", t, pos: m[2] }];
  }
  if ((m = lower.match(/^untap (two|three) target (lands|creatures)$/))) {
    const count = num(m[1]);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const t = addTarget(specs, m[2] === "lands" ? "target land" : "target creature");
      if (t === null) return null;
      out.push({ type: "untap", t });
    }
    return out;
  }
  if ((m = lower.match(/^(creatures you control|other creatures you control) get \+x\/\+x until end of turn$/))) return [{ type: "pumpAll", scope: "you", p: "X", th: "X", kws: [] }];
  if ((m = lower.match(/^([a-z]+s) and ([a-z]+s) you control get ([+-]\d+)\/([+-]\d+)(?: and gain ([a-z, ]+))? until end of turn$/))) {
    const kws = (m[5] ?? "").split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    return [{ type: "pumpAll", scope: "you", p: Number(m[3]), th: Number(m[4]), kws, anyOf: [m[1].replace(/s$/, ""), m[2].replace(/s$/, "")] }];
  }
  if ((m = lower.match(/^(creatures you control|creatures your opponents control|all creatures) (?:get ([+-]\d+)\/([+-]\d+) and gain ([a-z, ]+)|gain ([a-z ,]+?) and get ([+-]x|[+-]\d+)\/([+-]x|[+-]\d+)) until end of turn(?:, where x is the number of creatures you control)?$/))) {
    const scope = m[1] === "creatures you control" ? "you" : m[1] === "all creatures" ? "all" : "opp";
    const kws = (m[4] ?? m[5]).split(/,| and /).map(word => word.trim()).filter(word => KEYWORDS.includes(word));
    const parse = value => (/x$/.test(value) ? "X" : Number(value));
    return [{ type: "pumpAll", scope, p: m[2] !== undefined ? Number(m[2]) : parse(m[6]), th: m[3] !== undefined ? Number(m[3]) : parse(m[7]), kws, ...(m[6] && /x/.test(m[6]) ? { xPer: "creature you control" } : {}) }];
  }
  if (lower === "exile all graveyards") return [{ type: "exileAllGraveyards" }];
  if ((m = lower.match(new RegExp(`^you and (target opponent) each draw ${N} cards?$`)))) {
    const t = addTarget(specs, m[1]);
    const n = num(m[2]);
    return t === null || n === null || n === "X" ? null : [{ type: "draw", who: { k: "you" }, n }, { type: "draw", who: { k: "target", t }, n }];
  }
  if ((m = lower.match(new RegExp(`^each player discards their hand, then draws ${N} cards$`)))) {
    return num(m[1]) === null ? null : [{ type: "discardHand", who: { k: "each" } }, { type: "draw", who: { k: "each" }, n: num(m[1]) }];
  }
  if (lower === "each player discards their hand, then draws cards equal to the greatest number of cards a player discarded this way") return [{ type: "discardHand", who: { k: "each" }, drawGreatest: true }];
  if (lower === "reveal the top card of your library") return [{ type: "revealTop" }];
  if ((m = lower.match(/^if it's a (land|creature|artifact|enchantment) card, put it onto the battlefield$/))) return [{ type: "revealIf", what: m[1], to: "battlefield" }];
  if ((m = lower.match(/^otherwise, put it into your hand$/))) return [{ type: "revealElse", to: "hand" }];
  if ((m = lower.match(/^return ~ to its owner's hand$/))) return [{ type: "returnSelf" }];
  if ((m = lower.match(/^destroy (another target .+)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "destroy", t }];
  }
  if ((m = lower.match(/^exile (target (?:creature |land |instant or sorcery )?card (?:from|in) a graveyard)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "exile", t }];
  }
  if ((m = lower.match(/^exile ((?:another )?target .+?)( until ~ leaves the battlefield)?$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "exile", t, ...(m[2] ? { until: true } : {}) }];
  }
  if ((m = lower.match(/^destroy (target .+)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "destroy", t }];
  }
  if ((m = lower.match(/^return (target .+) to its owner's hand$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "bounce", t }];
  }
  if (lower === "return a land you control to its owner's hand") return [{ type: "bounceOwnLand" }];
  if ((m = lower.match(/^(tap|untap) (target .+)$/))) {
    const t = addTarget(specs, m[2]);
    return t === null ? null : [{ type: m[1], t }];
  }
  if ((m = lower.match(/^copy (target instant or sorcery spell)(?: you control| an opponent controls)?( twice)?$/))) {
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "copySpell", t, n: m[2] ? 2 : 1 }];
  }
  if (lower === "copy that spell" || lower === "copy it") return [{ type: "copySpell", subject: true, n: 1 }];
  if ((m = lower.match(/^counter (target .+)$/))) {
    const t = addTarget(specs, m[1]);
    return t === null || !/spell$/.test(m[1]) ? null : [{ type: "counterSpell", t }];
  }

  if ((m = lower.match(new RegExp(`^put ${N} ([+-]1/[+-]1|first strike|double strike|[a-z]+) counters? on (~|(?:another )?target [a-z ,'-]+)$`)))) {
    const n = num(m[1]);
    if (n === null) return null;
    if (m[3] === "~") return [{ type: "counters", n, kind: m[2], self: true }];
    const t = addTarget(specs, m[3]);
    return t === null ? null : [{ type: "counters", n, kind: m[2], t }];
  }
  if ((m = lower.match(/^(~|target creature(?: you control| an opponent controls| defending player controls)?|another target creature(?: you control)?) gets ([+-]\d+|[+-]x)\/([+-]\d+|[+-]x) until end of turn$/))) {
    const value = v => (/x$/.test(v) ? (v.startsWith("-") ? "-X" : "X") : Number(v));
    if (m[1] === "~") return [{ type: "pump", p: value(m[2]), th: value(m[3]), self: true }];
    const t = addTarget(specs, m[1]);
    return t === null ? null : [{ type: "pump", p: value(m[2]), th: value(m[3]), t }];
  }
  if ((m = lower.match(/^(creatures you control|creatures your opponents control|all creatures) get ([+-]\d+)\/([+-]\d+) until end of turn$/))) {
    const scope = m[1] === "creatures you control" ? "you" : m[1] === "all creatures" ? "all" : "opp";
    return [{ type: "pumpAll", scope, p: Number(m[2]), th: Number(m[3]) }];
  }

  // Spielstein mit Fähigkeiten in Anführungszeichen: erst der Satz ohne sie, dann bekommt der Spielstein ihren Text
  if (/\bcreates?\b.+\bwith\b.*"/i.test(s)) {
    const quotes = [...s.matchAll(/"([^"]+)"/g)].map(item => item[1].replace(/[.,]$/, ""));
    const named = s.match(/\bcreates? ([A-Z][A-Za-z' ]+), a legendary /)?.[1];
    let bare = s.replace(/(?:,? and)? "[^"]+?[.,]?"(?:,? and "[^"]+?[.,]?")*/g, "").replace(/ with(?=$|,| where)/, "").replace(/(\btokens?(?: with [a-z ]+)?) where /, "$1, where ");
    if (named) bare = bare.replace(`${named}, a legendary `, "a ");
    const extra = [];
    bare = bare.replace(/ with (toxic \d+)$/i, (_, word) => `${extra.push(word) ? "" : ""}`);
    const own = text => (named ? text.split(named).join("~") : text).replace(/\bthis (?:token|creature)\b/gi, "~");
    const lines = [...extra, ...quotes.map(text => `${own(text)}.`)];
    const ability = quotes.length > 0 ? parseCardText({ name: "~", typeLine: "Creature", oracleText: lines.join("\n") }) : null;
    if (ability && ability.notes.length === 0 && [...ability.triggers, ...ability.activated].every(item => item.unparsed.length === 0 && (item.modes ?? []).every(mode => mode.unparsed.length === 0))) {
      const mark = specs.length;
      const base = parseSentence(bare, specs);
      const tokens = (base ?? []).filter(effect => effect.type === "token" && !effect.oracleText);
      if (base && tokens.length === 1) return base.map(effect => (effect === tokens[0] ? { ...effect, ...(named ? { name: named } : {}), oracleText: lines.map(text => (text.endsWith(".") ? text : `${text}.`)).join("\n") } : effect));
      specs.length = mark;
    }
  }
  // Spielstein mit eigener Fähigkeit in Anführungszeichen („with "Whenever you cast a noncreature spell, this token deals 1 damage …"“)
  if ((m = s.match(new RegExp(`^(?:You )?[Cc]reates? ${N} (\\d+)/(\\d+) ([A-Za-z ,]+?) creature tokens?(?: with ([a-z ,]+?))?(?:,? and)? with "(.+?)[.,]?"$`, "i"))) && !/can't block/i.test(m[6])) {
    const n = num(m[1]);
    const ability = parseCardText({ name: "~", typeLine: "Creature", oracleText: m[6].replace(/\bthis (?:token|creature)\b/gi, "~") });
    const understood = ability.notes.length === 0 && [...ability.triggers, ...ability.activated].every(item => item.unparsed.length === 0) && (ability.triggers.length + ability.activated.length + ability.statics.length > 0 || ability.crewPlus);
    if (n !== null && understood) {
      const words = m[4].split(/[ ,]+/).filter(word => word && !["white", "blue", "black", "red", "green", "colorless", "and", "artifact", "legendary"].includes(word.toLowerCase()));
      const kws = (m[5] ?? "").split(/,| and /).map(word => word.trim().toLowerCase()).filter(word => KEYWORDS.includes(word));
      return [{ type: "token", n, p: Number(m[2]), th: Number(m[3]), name: words.join(" ") || "Token", ...(/\bartifact\b/i.test(m[4]) ? { artifact: true } : {}), ...(kws.length ? { keywords: kws } : {}), oracleText: m[6].replace(/[.,]$/, "") + "." }];
    }
  }
  if ((m = s.match(new RegExp(`^(Its controller |That player |You |Each player )?[Cc]reates? ${N} (\\d+)/(\\d+) ([A-Za-z ,]+?) creature tokens? with "(?:this (?:token|creature)|~) can't block[.,]?"$`, "i")))) {
    const eachPlayer = /^each player/i.test(m[1] ?? "");
    m = [m[0], m[2], m[3], m[4], m[5]];
    if (eachPlayer) {
      const n = num(m[1]);
      const name = m[4].split(/[ ,]+/).filter(word => word && !["white", "blue", "black", "red", "green", "colorless", "and", "artifact"].includes(word.toLowerCase())).join(" ");
      if (n !== null) return [{ type: "token", n, p: Number(m[2]), th: Number(m[3]), name: name || "Token", keywords: ["cant-block"], eachPlayer: true }];
    }
    const n = num(m[1]);
    if (n === null) return null;
    const name = m[4].split(/[ ,]+/).filter(word => word && !["white", "blue", "black", "red", "green", "colorless", "and", "artifact"].includes(word.toLowerCase())).join(" ");
    return [{ type: "token", n, p: Number(m[2]), th: Number(m[3]), name: name || "Token", keywords: ["cant-block"], ...(/artifact/i.test(m[4]) ? { artifact: true } : {}) }];
  }
  if ((m = s.match(new RegExp(`^(?:Its controller |That player |You )?[Cc]reates? ${N} (?:(tapped and attacking|tapped) )?(\\d+)/(\\d+) ([A-Za-z ,-]+?) creature tokens?(?: with ([a-z ,]+?))?$`, "i")))) {
    const entry = m[2] ? (/attacking/i.test(m[2]) ? { tapped: true, attacking: true } : { tapped: true }) : {};
    m = [m[0], m[1], m[3], m[4], m[5], m[6]];
    const tokenWords = (m[5] ?? "").split(/,| and /).map(word => word.trim()).filter(Boolean);
    const tokenKws = tokenWords.filter(word => KEYWORDS.includes(word));
    // „with decayed“, „with changeling“: keine Engine-Schlüsselwörter, sondern Regeltext des Spielsteins
    const tokenRules = tokenWords.filter(word => !KEYWORDS.includes(word)).map(word => word[0].toUpperCase() + word.slice(1));
    if (tokenRules.length > 0 && parseCardText({ name: "~", typeLine: "Token Creature", oracleText: tokenRules.join("\n") }).notes.length > 0) return null;
    const forWho = /^Its controller /i.test(s) && specs.length > 0 ? { k: "controllerOf", t: 0 } : null;
    const n = num(m[1]);
    if (n === null) return null;
    const colors = new Set(["white", "blue", "black", "red", "green", "colorless", "and", ",", "artifact", "enchantment", "legendary", "snow"]);
    const artifact = /\bartifact\b/i.test(m[4]);
    const name = m[4]
      .split(/[ ,]+/)
      .filter(word => word && !colors.has(word.toLowerCase()))
      .join(" ");
    return [{ type: "token", n, p: Number(m[2]), th: Number(m[3]), name: name || "Token", ...(artifact ? { artifact: true } : {}), ...(forWho ? { forWho } : {}), ...(tokenKws.length ? { keywords: tokenKws } : {}), ...(tokenRules.length ? { oracleText: tokenRules.join("\n") } : {}), ...entry }];
  }

  // Tutor: beliebige Karte (oder Kartentyp) auf die Hand oder oben auf die Bibliothek
  if ((m = lower.match(/^search your library for an? ((?:creature|artifact|enchantment|planeswalker|instant|sorcery|land) )?card(?:, reveal (?:it|that card))?(?:,| and)? ?(?:then )?(?:put (?:it|that card) into your hand(?:,? then shuffle)?|shuffle and put (?:it|that card) on top(?: of your library)?)$/))) {
    return [{ type: "search", what: (m[1] ?? "card").trim(), to: /on top/.test(lower) ? "top" : "hand", tapped: false, count: 1, upTo: false }];
  }
  // Suchen: eine oder mehrere Karten (Typ, Grundland-Typen), auf die Hand oder aufs Schlachtfeld
  if ((m = lower.match(/^search your library for (a|an|up to one|up to two|up to three|up to x|two|three) ((?:basic land|land|creature|artifact|enchantment|planeswalker|instant|sorcery|(?:basic )?(?:plains|island|swamp|mountain|forest))(?:, (?:basic )?(?:plains|island|swamp|mountain|forest))*(?:,? or (?:basic )?(?:plains|island|swamp|mountain|forest))?) cards?(?:, reveal (?:it|that card|those cards))?(?:,| and)? ?(?:then )?put (?:it|that card|them|those cards) (into your hand|onto the battlefield( tapped)?)(?:,)? ?(?:then shuffle)?$/))) {
    const count = { a: 1, an: 1, "up to one": 1, "up to two": 2, "up to three": 3, "up to x": "X", two: 2, three: 3 }[m[1]];
    const what = m[2].replace(/basic (?=plains|island|swamp|mountain|forest)/g, "").replace(/,? or /g, "|").replace(/, /g, "|");
    return [{ type: "search", what: what.trim(), to: m[3].startsWith("onto") ? "battlefield" : "hand", tapped: Boolean(m[4]), count, upTo: m[1].startsWith("up to") }];
  }
  if ((m = lower.match(/^search your library for up to two basic land cards, reveal those cards, put one onto the battlefield tapped and the other into your hand(?:, then shuffle)?$/))) {
    return [{ type: "search", what: "basic land", to: "split", tapped: true, count: 2, upTo: true }];
  }
  if ((m = lower.match(new RegExp(`^return target ${TYPE_WORDS} card from your graveyard to (your hand|the battlefield)$`)))) {
    return [{ type: "gyReturn", what: m[1], to: m[2] === "your hand" ? "hand" : "battlefield" }];
  }
  if ((m = s.match(/^[Aa]dd ((?:\{[WUBRGC]\})+)$/))) {
    return [{ type: "mana", symbols: [...m[1].matchAll(/\{([WUBRGC])\}/g)].map(x => x[1]) }];
  }
  // Allgemein: „(Other) <Gruppe> you control get +N/+N and gain … until end of turn“
  if ((m = lower.match(/^(other )?(.+?) (you control|your opponents control)((?: with| without| that) .+?)? (?:each )?(?:gets? ([+-]\d+)\/([+-]\d+)(?:,? and gains? (.+?))?|gains? (.+?)) until end of turn$/))) {
    const extra = (m[4] ?? "").replace(/ with (\+1\/\+1 )?counters on them$/, (whole, kind) => ` with ${kind ? "a +1/+1 counter" : "a counter"} on it`);
    const spec = parseTargetSpec(`target ${singular(m[2])}${extra}`);
    const kws = (m[7] ?? m[8] ?? "").split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim()).filter(Boolean);
    if (spec && ["creature", "myCreature"].includes(spec.kind) && !spec.ctrl && kws.every(word => KEYWORDS.includes(word))) {
      const filter = { ...spec, ...(m[1] ? { another: true } : {}) };
      delete filter.kind;
      return [{ type: "pumpAll", scope: m[3] === "you control" ? "you" : "opp", p: m[5] ? Number(m[5]) : 0, th: m[6] ? Number(m[6]) : 0, kws, spec: filter }];
    }
  }
  // Zusammengesetzter Satz „A, then B“: beide Teile müssen verstanden werden
  if (/, then /i.test(s) && !/\bowner\b.+, then (?:draws|gains|loses|discards) /i.test(s)) {
    const mark = specs.length;
    const parts = s.split(/, then /i);
    const out = [];
    for (const part of parts) {
      const parsed = parseSentence(part, specs);
      if (!parsed) {
        specs.length = mark;
        return null;
      }
      out.push(...parsed);
    }
    return out;
  }
  return null;
}

const WHO_DE = { you: "Du", eachOpp: "Jeder Gegner", each: "Jeder Spieler", target: "Der Zielspieler" };
const plural = (n, one, many) => (n === 1 ? one : many);

/** „gets +2/+1 and has trample and lifelink and loses flying“ → Bonus, gewährte und entzogene Schlüsselwörter (`null`, wenn etwas nicht verstanden wird). */
function parseAttachClauses(text) {
  const out = { p: 0, th: 0, grants: [], revokes: [] };
  let mode = null;
  for (const raw of text.split(/,\s*(?:and )?|\s+and\s+/)) {
    let part = raw.trim().toLowerCase();
    if (!part) continue;
    let m;
    if ((m = part.match(/^gets ([+-]\d+)\/([+-]\d+)$/))) {
      out.p += Number(m[1]);
      out.th += Number(m[2]);
      mode = null;
      continue;
    }
    if (/^is an? [a-z ]+ in addition to its other (?:creature )?types$/.test(part)) continue;
    if (part === "is goaded") {
      out.grants.push("must-attack");
      mode = null;
      continue;
    }
    if ((m = part.match(/^can't be blocked by creatures with power (\d+) or less$/))) {
      out.grants.push(`block-min-power:${Number(m[1]) + 1}`);
      mode = null;
      continue;
    }
    if ((m = part.match(/^(has|loses) (.+)$/))) {
      mode = m[1] === "has" ? "grants" : "revokes";
      part = m[2];
    } else if (mode === null) return null;
    if (!KEYWORDS.includes(part) && part !== "protection") return null;
    out[mode].push(part);
  }
  return out;
}

const COUNT_WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** Kosten einer aktivierten Fähigkeit; `null`, wenn etwas nicht unterstützt wird. */
function parseAbilityCost(text) {
  const parts = text.split(/,\s*(?![^{]*\})/).map(part => part.trim()).filter(Boolean);
  // „Sacrifice X Treasures“, „Remove X charge counters from ~“: wie mit fester Zahl, die Zahl wählt der Spieler
  const open = parts.findIndex(part => /^(?:Sacrifice|Tap|Discard|Remove|Exile|Pay) X /.test(part));
  if (open !== -1) {
    const words = /^Pay X life$/.test(parts[open]) ? "Pay 2 life" : parts[open].replace(" X ", " two ");
    const fixed = parseAbilityCost(words);
    const others = parts.length > 1 ? parseAbilityCost(parts.filter((_, i) => i !== open).join(", ")) : { tap: false, sacrifice: false, mana: "" };
    if (!others || fixed?.extra?.length !== 1 || fixed.extra[0].n !== 2) return null;
    return { ...others, extra: [...(others.extra ?? []), { ...fixed.extra[0], n: "X" }] };
  }
  const cost = { tap: false, sacrifice: false, mana: "" };
  let m;
  // „Sacrifice ~ and a legendary artifact“: zwei Opfer
  for (const part of parts.flatMap(item => (/^Sacrifice ~ and (?:an?|another) /.test(item) ? ["Sacrifice ~", item.replace("~ and ", "")] : [item]))) {
    const staple = stapleAbilityCost(part, COMMON_HELPERS);
    if (part === "{T}") cost.tap = true;
    else if (/^(\{[^}]+\})+$/.test(part)) cost.mana += part;
    else if (part === "Sacrifice ~") cost.sacrifice = true;
    else if (part === "Exile ~") cost.exileSelf = true;
    else if (part === "Exile ~ from your graveyard") Object.assign(cost, { exileSelf: true, fromGraveyard: true });
    else if ((m = part.match(/^Mill (a|one|two|three) cards?$/i))) cost.mill = COUNT_WORD[m[1].toLowerCase()] ?? 1;
    else if (part === "Discard ~") cost.discardSelf = true;
    else if ((m = part.match(/^Remove a counter from an? (nonland )?permanent you control$/i))) cost.extra = [...(cost.extra ?? []), { kind: "removeAnyCounter", n: 1, nonland: Boolean(m[1]) }];
    else if ((m = part.match(/^Remove (two|three|four|five) ([+-]1\/[+-]1|[a-z]+) counters from among (creatures|permanents|artifacts) you control$/i))) cost.extra = [...(cost.extra ?? []), { kind: "removeAnyCounter", n: COUNT_WORDS[m[1].toLowerCase()], counter: m[2].toLowerCase(), among: m[3].toLowerCase().replace(/s$/, "") }];
    else if ((m = part.match(/^Sacrifice (a|an|another) (artifact creature|nontoken creature|nonland permanent)$/i))) cost.extra = [...(cost.extra ?? []), { kind: "sacrifice", what: m[2].toLowerCase() === "nonland permanent" ? "nonland" : m[2].toLowerCase().replace("nontoken ", ""), n: 1, other: m[1].toLowerCase() === "another", ...(/artifact creature/i.test(m[2]) ? { artifactCreature: true } : {}), ...(/nontoken/i.test(m[2]) ? { nontoken: true } : {}) }];
    else if (/^Remove a counter from ~$/i.test(part)) {
      cost.extra = [...(cost.extra ?? []), { kind: "removeCounter", counter: "any", n: 1 }];
    } else if ((m = part.match(/^Remove an? ([a-z0-9+/-]+) counter from ~$/i))) {
      cost.extra = [...(cost.extra ?? []), { kind: "removeCounter", counter: m[1].toLowerCase(), n: 1 }];
    } else if ((m = part.match(/^Tap (an|one|two|three|four|five|six|seven|eight|nine|ten) untapped (creature|artifact|land|permanent)s? you control$/i))) {
      cost.extra = [...(cost.extra ?? []), { kind: "tap", what: m[2].toLowerCase(), n: COUNT_WORD[m[1].toLowerCase()] ?? 1 }];
    } else if ((m = part.match(/^Tap (an|one|two|three|four|five|six|seven|eight|nine|ten) untapped (.+?) you control$/i)) && groupSpec(m[2].toLowerCase())) {
      const spec = groupSpec(m[2].toLowerCase());
      cost.extra = [...(cost.extra ?? []), { kind: "tap", what: "permanent", spec, n: COUNT_WORD[m[1].toLowerCase()] ?? 1 }];
    } else if ((m = part.match(/^Sacrifice (a|an|another|one|two|three) (creature|artifact|land|enchantment|permanent|nonland permanent|[A-Za-z]+)s?$/i))) {
      cost.extra = [...(cost.extra ?? []), { kind: "sacrifice", what: m[2].toLowerCase() === "nonland permanent" ? "nonland" : m[2].toLowerCase(), n: COUNT_WORD[m[1].toLowerCase()] ?? 1, other: m[1].toLowerCase() === "another" }];
    } else if ((m = part.match(/^Discard (a|one|two|three) cards?$/i))) {
      cost.extra = [...(cost.extra ?? []), { kind: "discard", n: COUNT_WORD[m[1].toLowerCase()] ?? 1 }];
    } else if ((m = part.match(/^Pay ((?:\{E\})+)$/i))) {
      cost.extra = [...(cost.extra ?? []), { kind: "energy", n: m[1].length / 3 }];
    } else if ((m = part.match(/^Pay (\d+) life$/i))) {
      cost.extra = [...(cost.extra ?? []), { kind: "life", n: Number(m[1]) }];
    } else if (staple) {
      if (staple.extra) cost.extra = [...(cost.extra ?? []), staple.extra];
      if (staple.discardHand) cost.discardHand = true;
      if (staple.exileFromHand) Object.assign(cost, { exileSelf: true, fromHand: true });
    } else if (/^Forage$/i.test(part)) cost.extra = [...(cost.extra ?? []), { kind: "forage", n: 1 }];
    else if (/^Collect evidence \d+$/i.test(part)) cost.extra = [...(cost.extra ?? []), { kind: "evidence", n: Number(part.match(/\d+/)[0]) }];
    else if (laterCost(part, COMMON_HELPERS)) cost.extra = [...(cost.extra ?? []), ...laterCost(part, COMMON_HELPERS)];
    else if (waveCost(part)) {
      const { extra, ...more } = waveCost(part);
      Object.assign(cost, more, extra ? { extra: [...(cost.extra ?? []), extra] } : {});
    } else return null;
  }
  return cost;
}

/** Verständliche deutsche Beschreibung eines Effekts (für die Anzeige auf dem Stapel). */
const PER_DE = {
  "creature you control": "deiner Kreaturen", "land you control": "deiner Länder", "artifact you control": "deiner Artefakte",
  "creature your opponents control": "gegnerischer Kreaturen", creature: "Kreaturen", land: "Länder", artifact: "Artefakte",
  "card in your hand": "Karten auf deiner Hand", opponent: "Gegner"
};
export function describeEffect(effect) {
  const text = describeBase(effect);
  return effect.per && text ? `${text} (mal Anzahl ${PER_DE[effect.per] ?? effect.per})` : text;
}

function describeBase(effect) {
  const who = effect.who ? WHO_DE[effect.who.k] ?? "Spieler" : "Du";
  const signed = value => `${value >= 0 ? "+" : ""}${value}`;
  switch (effect.type) {
    case "draw":
      if (effect.xFrom?.cast) return `${who} ${effect.who?.k === "you" ? "ziehst" : "zieht"} X Karten (X = größte Stärke deiner Kreaturen beim Wirken).`;
      return `${who} ${effect.who?.k === "you" ? "ziehst" : "zieht"} ${effect.n} ${plural(effect.n, "Karte", "Karten")}.`;
    case "life": {
      const loss = effect.negate || (typeof effect.n === "number" && effect.n < 0);
      if (effect.nFrom?.cast) return `Wurde der Zauber aus dem Exil gewirkt: ${effect.nFrom.mult === 2 ? "doppelt so viel" : "so viel"} Leben wie X.`;
      const amount = typeof effect.n === "number" ? Math.abs(effect.n) : effect.n;
      return loss ? `${who} ${effect.who?.k === "you" ? "verlierst" : "verliert"} ${amount} Leben.` : `${who} ${effect.who?.k === "you" ? "erhältst" : "erhält"} ${amount} Leben.`;
    }
    case "mill": return `${who} millt ${effect.n} ${plural(effect.n, "Karte", "Karten")}.`;
    case "discard": return `${who} wirft ${effect.n} ${plural(effect.n, "Karte", "Karten")} ab.`;
    case "scry": return `Wühlen ${effect.n}.`;
    case "surveil": return `Überwachen ${effect.n}.`;
    case "damage": return `${effect.nFromDamage ? "Ebenso viel" : effect.n} Schaden an ${{ target: "das Ziel", eachOpp: "jeden Gegner", eachOtherOpp: "jeden anderen Gegner", each: "jeden Spieler", eachCreature: "jede Kreatur", eachOppCreature: "jede gegnerische Kreatur" }[effect.to.k] ?? "die Betroffenen"}.`;
    case "destroy": return "Zerstört das Ziel.";
    case "tuckSelf": return "Kommt unter die Bibliothek ihres Besitzers.";
    case "tapEach": return effect.untap ? "Enttappt alle passenden Permanents." : "Tappt alle passenden Permanents.";
    case "untapAllMine": return "Enttappt alle deine Kreaturen.";
    case "topLandMay": return "Ist die oberste Karte ein Land, darf es aufs Schlachtfeld.";
    case "attachToSelf": return "Hängt die Ziel-Ausrüstung an diese Kreatur.";
    case "returnSelfFromGy": return effect.to === "hand" ? "Kommt aus dem Friedhof auf die Hand." : "Kommt aus dem Friedhof aufs Schlachtfeld.";
    case "sacrificeOwn": return "Opfert ein eigenes Permanent.";
    case "payGateQ": return `Es sei denn, der Spieler zahlt den genannten Betrag: ${effect.effects.map(describeEffect).filter(Boolean).join(" ")}`;
    case "castLockTurn": return `Deine Gegner können in diesem Zug keine ${effect.filter ? "passenden " : ""}Zauber wirken.`;
    case "flashTurn": return "Du darfst in diesem Zug Zauber wirken, als hätten sie Aufblitzen.";
    case "guardPlayer": {
      const parts = [effect.lifeLock ? "dein Leben kann sich nicht ändern" : "", effect.protect ? "du hast Schutz vor allem" : "", effect.hexColors ? "du hast Fluchsicherheit gegen die genannten Farben" : ""].filter(Boolean);
      return `Bis ${effect.until === "eot" ? "zum Ende des Zuges" : "zu deinem nächsten Zug"}: ${parts.join(" und ")}.`;
    }
    case "loseKwAll": return `Gegnerische Permanents verlieren bis zum Zugende: ${effect.kws.join(", ")}.`;
    case "doubleCounters": return "Verdoppelt die +1/+1-Marker.";
    case "chooseTypeNow": return "Du bestimmst einen Kreaturentyp.";
    case "lookTopX": return "Du siehst dir die obersten X Karten deiner Bibliothek an.";
    case "keepOneOnTop": return "Bis zu eine davon bleibt oben, der Rest kommt unter die Bibliothek.";
    case "winIfDeep": return "Hat deine Bibliothek höchstens X Karten, gewinnst du das Spiel.";
    case "retarget": return "Ändert das Ziel.";
    case "manifest": return `${effect.how === "cloak" ? "Verhüllt" : "Manifestiert"} ${effect.n === 1 ? "die oberste Karte" : `die obersten ${effect.n} Karten`} der Bibliothek (verdeckte 2/2-Kreatur${effect.how === "cloak" ? " mit Ward {2}" : ""}).`;
    case "earthbend": return `Erdbändigen ${effect.n}: eigenes Land wird 0/0-Kreatur mit Eile und ${effect.n} +1/+1-Marker(n).`;
    case "combatMana": return `${effect.n} rotes Mana bis zum Ende des Kampfes.`;
    case "dropCounters": return effect.counter ? `Alle ${effect.counter}-Marker werden entfernt.` : "Alle Marker werden entfernt.";
    case "times": return `${effect.effects.map(describeEffect).filter(Boolean).join(" ")} (mal Anzahl)`;
    case "untapPick": return `Enttappt bis zu ${effect.n} deiner ${effect.what === "land" ? "Länder" : "Permanents"}.`;
    case "gyAll": return "Holt alle passenden Karten aus deinem Friedhof.";
    case "role": return "Erzeugt eine Rolle an der Kreatur.";
    case "transform": return effect.t === undefined ? "Verwandelt sich." : "Das Ziel verwandelt sich.";
    case "returnTransformed": return effect.exile ? "Ins Exil, dann verwandelt zurück ins Spiel." : "Kommt verwandelt zurück ins Spiel.";
    case "prepare": return "Wird vorbereitet (der Zauber der Karte kann gewirkt werden).";
    case "unprepare": return "Ist nicht mehr vorbereitet.";
    case "prepareEach": return "Alle deine Kreaturen werden vorbereitet.";
    case "dayNight": return effect.to === "day" ? "Es wird Tag." : "Es wird Nacht.";
    case "unlock": return "Öffnet die Tür.";
    case "protector": return "Wähle den Beschützer der Schlacht.";
    case "defeated": return "Ins Exil, dann die Rückseite kostenlos wirken.";
    case "roll": return `Wirf einen W${effect.sides}${effect.plus ? (effect.minus ? " (mit Abzug)" : " (mit Bonus)") : ""}${effect.rows ? `: ${effect.rows.map(row => `${row.min < 0 ? `bis ${row.max}` : row.max > 900 ? `${row.min}+` : row.min === row.max ? row.min : `${row.min}–${row.max}`} → ${row.effects.map(describeEffect).join(" ")}`).join(" | ")}` : "."}`;
    case "venture": return "Betritt den nächsten Raum des Verlieses.";
    case "initiative": return "Du erhältst die Initiative.";
    case "clash": return "Kräftemessen (Clash) mit einem Gegner.";
    case "vote": return `Abstimmung: ${effect.options.join(" oder ")}.`;
    case "perVote": return `Je Stimme für ${effect.option}: ${effect.effects.map(describeEffect).join(" ")}`;
    case "handFree": return "Du darfst einen passenden Zauber aus deiner Hand kostenlos wirken.";
    case "mustBlock": return effect.me ? "Das Ziel muss diese Kreatur blocken, wenn möglich." : "Das Ziel muss in diesem Zug blocken, wenn möglich.";
    case "turnUpTarget": return "Verdeckte Zielkreatur aufdecken.";
    case "turnDown": return "Diese Karte verdecken.";
    case "forage": return "Futtersuche: drei Friedhofskarten ins Exil oder ein Food opfern.";
    case "attackerToo": return "Ein Gegner, der diesen Spieler angreift, ebenso.";
    case "collect": return `Beweise sammeln ${effect.n} (Friedhofskarten mit Gesamtmanawert ${effect.n} ins Exil).`;
    case "saddle": return "Wird bis zum Zugende gesattelt.";
    case "airbend": return "Luftbändigen: ins Exil; der Besitzer darf die Karte für {2} wirken.";
    case "ringTempt": return "Der Ring führt dich in Versuchung.";
    case "hatch": return "Der Brutkokon wird zur Kreatur.";
    case "incubate": return `${who === "Du" ? "Du brütest" : `${who} brütet`} ${effect.n} aus.`;
    case "suspect": return "Die Kreatur wird verdächtig (Menace, kann nicht blocken).";
    case "unsuspect": return effect.all ? "Keine Kreatur ist mehr verdächtig." : "Die Kreatur ist nicht mehr verdächtig.";
    case "cipher": return "Cipher: auf einer eigenen Kreatur verschlüsseln.";
    case "discoverX": return "Discover X.";
    case "suspendSelf": return `Geht mit ${effect.n} Zeitmarkern ins Exil.`;
    case "manifestDread": return `Manifestiert Furcht${effect.n === 1 ? "" : ` ${effect.n}×`}: eine der obersten zwei Karten kommt verdeckt als 2/2 ins Spiel, die andere auf den Friedhof.`;
    case "manifestHand": return `${effect.how === "cloak" ? "Verhüllt" : "Manifestiert"} ${effect.n} Handkarte${effect.n === 1 ? "" : "n"}.`;
    case "attachToLast": return "Legt sich an diese Kreatur an.";
    case "gyPick": return `Du nimmst ${effect.upTo ? "bis zu " : ""}${effect.n} passende Karte${effect.n > 1 ? "n" : ""} aus deinem Friedhof auf die Hand.`;
    case "copyEachToken": return "Für jeden deiner Spielsteine entsteht eine Kopie.";
    case "igniteAll": return "Die Kreatur fügt jeder anderen Kreatur und jedem Gegner Schaden in Höhe ihrer Stärke zu.";
    case "nextSure": return "Dein nächster Zauber in diesem Zug kann nicht neutralisiert werden.";
    case "freeCast":
    case "freeCastFromHand":
    case "freeCastLast": return "Du darfst den Zauber in diesem Zug ohne Manakosten wirken.";
    case "freeCastExile": return "Danach kommt er ins Exil statt in den Friedhof.";
    case "copyOf": return "Erzeugt einen Spielstein als Kopie.";
    case "wheel": return `Jeder mischt Hand und Friedhof in die Bibliothek und zieht ${effect.n}.`;
    case "commanderToHand": return "Nimmt deinen Kommandanten aus der Kommandozone auf die Hand.";
    case "untapLands": return `Enttappt bis zu ${effect.n} Länder.`;
    case "attachSubject": return "Hängt diese Karte an die Kreatur.";
    case "unearth": return "Kehrt mit Eile zurück; am Zugende ins Exil.";
    case "ifCond": return `Falls die Bedingung erfüllt ist: ${effect.effects.map(describeEffect).filter(Boolean).join(" ")}`;
    case "returnExiledEnd": return "Kehrt zu Beginn des nächsten Endsegments zurück.";
    case "exileTop": return `Legt die obersten ${effect.n} Karte(n) der Bibliothek ins Exil.`;
    case "playExiled": return effect.next ? "Diese Karten darfst du bis zum Ende deines nächsten Zuges spielen." : "Diese Karten darfst du in diesem Zug spielen.";
    case "grantLast": return `Die Karte erhält ${effect.kws.join(", ")} bis zum Zugende.`;
    case "delayedLast": return effect.what === "sacrifice" ? "Wird zu Beginn des nächsten Endsegments geopfert." : "Wird später ins Exil geschickt.";
    case "delayedSelf": return "Kehrt zu Beginn des nächsten Endsegments auf die Hand zurück.";
    case "selfGrant": return `Erhält ${effect.kws.join(", ")} bis zum Zugende.`;
    case "onceTurn": return "";
    case "jobSelect": return "Erzeugt einen 1/1-Hero-Spielstein und hängt die Ausrüstung daran.";
    case "hideaway": return `Hideaway ${effect.n}: eine der obersten ${effect.n} Karten verdeckt ins Exil.`;
    case "playHidden": return "Spielt die versteckte Karte kostenlos (falls die Bedingung erfüllt ist).";
    case "gyReturnAll": return "Legt alle passenden Karten aus dem Friedhof aufs Schlachtfeld.";
    case "handToField": return "Lege eine Landkarte aus der Hand aufs Schlachtfeld.";
    case "destroyAll": return `Zerstört alle ${{ creature: "Kreaturen", land: "Länder", artifact: "Artefakte", enchantment: "Verzauberungen" }[effect.what] ?? "Permanents"}.`;
    case "exile": return "Schickt das Ziel ins Exil.";
    case "bounce": return "Das Ziel geht zurück auf die Hand seines Besitzers.";
    case "bounceOwnLand": return "Du legst ein eigenes Land zurück auf die Hand.";
    case "tap": return "Tappt das Ziel.";
    case "counterSpell": return "Neutralisiert den Zielzauber.";
    case "doubleKinds": return "Verdoppelt alle Marker auf dem Ziel.";
    case "handSwap": return `${who || "Du"}: ganze Hand ${{ discard: "abwerfen", shuffle: "in die Bibliothek mischen", bottom: "unter die Bibliothek legen", exile: "ins Exil schicken" }[effect.how]}, dann ebenso viele Karten${effect.plus ? ` ${effect.plus > 0 ? "plus" : "minus"} eine` : ""} ziehen.`;
    case "discardDraw": return `${who || "Du"}: ${effect.max ? `bis zu ${effect.max}` : "beliebig viele"} Karten abwerfen, dann ebenso viele${effect.plus ? " plus eine" : ""} ziehen.`;
    case "later": return `${{ end: "Zu Beginn des nächsten Endsegments", upkeep: "Zu Beginn der nächsten Versorgung", main: "Zu Beginn deiner nächsten Hauptphase", combatEnd: "Am Ende des Kampfes", cast: "Wenn du in diesem Zug den nächsten passenden Zauber wirkst" }[effect.at]}: ${effect.effects.map(describeEffect).filter(Boolean).join(" ")}`;
    case "resume": return effect.effects.map(describeEffect).filter(Boolean).join(" ");
    case "spellPlus": return `Die Kreatur kommt mit ${effect.n} zusätzlichen +1/+1-Marker${effect.n === 1 ? "" : "n"} ins Spiel.`;
    case "toll": return `${effect.effects.map(describeEffect).filter(Boolean).join(" ")} Es sei denn, der Betroffene zahlt dafür.`;
    case "exileTops": return `Schickt ${effect.n === 1 ? "die oberste Karte" : `die obersten ${effect.n} Karten`} der Bibliothek ins Exil.`;
    case "giveCounter": return "Verschiebt einen +1/+1-Marker auf die andere Kreatur.";
    case "myriad": return "Erzeugt für jeden anderen Gegner eine angreifende Kopie.";
    case "exileLast": return "Schickt die Spielsteine ins Exil.";
    case "copySpell": return effect.n > 1 ? "Kopiert den Zauber zweimal (Ziele bleiben gleich)." : "Kopiert den Zauber (Ziele bleiben gleich).";
    case "control": return `Übernimmt die Kontrolle über das Ziel${effect.untilEot ? " bis zum Zugende" : ""}.`;
    case "untapLast": return "Enttappt diese Kreatur.";
    case "hasteLast": return "Sie erhält Eile bis zum Zugende.";
    case "fog": return "Verhindert allen Kampfschaden in diesem Zug.";
    case "extraTurn": return "Du erhältst nach diesem Zug einen zusätzlichen Zug.";
    case "grantKw": return `${effect.self ? "Diese Karte" : "Das Ziel"} erhält ${effect.kws.join(", ")} bis zum Zugende.`;
    case "sacrifice": return `${who} opfert ${{ creature: "eine Kreatur", artifact: "ein Artefakt", enchantment: "eine Verzauberung", land: "ein Land", permanent: "ein Permanent", nonland: "ein Nichtland-Permanent" }[effect.what] ?? "ein Permanent"}.`;
    case "may": return `Optional: ${effect.effects.map(describeEffect).filter(Boolean).join(" ")}`;
    case "ifDid": return `Wenn ja: ${effect.effects.map(describeEffect).filter(Boolean).join(" ")}`;
    case "discardHand": return `${who} wirft die ganze Hand ab${effect.drawGreatest ? " und zieht so viele Karten, wie der Spieler mit den meisten abgeworfen hat" : ""}.`;
    case "regenerate": return "Regeneriert: die nächste Zerstörung in diesem Zug wird ersetzt (tappen, Schaden entfernen).";
    case "prevent": return `Verhindert die nächsten ${effect.n} Schaden in diesem Zug.`;
    case "noCombat": return "Verhindert allen Kampfschaden an und von dieser Kreatur in diesem Zug.";
    case "counterTo": return "";
    case "ifCounterThisTurn": return `Wenn in diesem Zug ein Marker auf diese Karte kam: ${effect.effects.map(describeEffect).join(" ")}`;
    case "goad": return effect.all ? "Stachelt alle gegnerischen Kreaturen auf." : "Stachelt die Kreatur auf (muss angreifen, nicht dich).";
    case "setBase": return `Basis-Stärke ${effect.p}/${effect.th}${effect.eot ? " bis zum Zugende" : ""}.`;
    case "grantWhileControl": return `Das Ziel erhält ${effect.kws.join(", ")}, solange du diese Karte kontrollierst.`;
    case "preventAllToYou": return "Verhindert in diesem Zug allen Schaden, der dir zugefügt würde.";
    case "pumpLast": return `Erhält ${effect.p}/${effect.th} bis zum Zugende.`;
    case "countersLast": return `${effect.n}× ${effect.kind}-Marker darauf.`;
    case "grantTriggersLast": return "Erhält bis zum Zugende eine zusätzliche Fähigkeit.";
    case "topToHandIf": return "Ist die oberste Karte eine Kreatur des gewählten Typs, darf sie auf die Hand.";
    case "chooseEach": return effect.byPlayer ? "Jeder Gegner wählt eine passende Kreatur." : "Du wählst je Gegner ein passendes Permanent.";
    case "chosenAct": return effect.act === "bounce" ? "Die gewählten Karten kehren auf die Hand zurück." : "Die gewählten Permanents werden zerstört.";
    case "discardAny": return "Wirf beliebig viele Karten ab.";
    case "digEach": return `${who} ${effect.exile ? "schickt" : "deckt"} Karten von oben ${effect.exile ? "ins Exil" : "auf"}, bis eine passende dabei ist.`;
    case "digEachRest": return "Der Rest kommt in zufälliger Reihenfolge unter die Bibliothek.";
    case "assimilate": return "Assimilieren: kommt mit einem +1/+1-Marker als Borg-Artefaktkreatur unter deine Kontrolle.";
    case "returnAssimilated": return "Der assimilierte Borg geht ins Exil und kehrt zu seinem Besitzer zurück.";
    case "phaseOut": return effect.all ? "Deine Permanents phasen aus." : effect.self && effect.t === undefined ? "Phast aus." : "Das Ziel phast aus (bis zum nächsten Zug seines Kontrolleurs).";
    case "extraPhase": return `Zusätzliche Kampfphase${effect.steps.length > 1 ? " und Hauptphase" : ""}.`;
    case "extraCombatUntap": return "Zu Beginn dieses Kampfes: alle Angreifer dieses Zuges enttappen.";
    case "untapAttackers": return "Alle Kreaturen enttappen, die in diesem Zug angegriffen haben.";
    case "exert": return "Verausgaben (enttappt im nächsten Enttappsegment nicht).";
    case "giveCounters": return "Das Ziel erhält die Marker.";
    case "giveEquipment": return "Eine Ausrüstung wird umgehängt.";
    case "shuffleSelf": return "Wird in die Bibliothek gemischt.";
    case "spreadCounters": return `Beliebig viele ${effect.kind}-Marker auf andere Kreaturen verschieben.`;
    case "keepN": return effect.vow ? "Jeder Spieler behält eine Kreatur (mit Schwurmarke) und opfert den Rest." : `Der Spieler behält bis zu ${effect.n} und opfert den Rest.`;
    case "exileSameNameTokens": return "Auch alle Spielsteine gleichen Namens werden exiliert.";
    case "copyForOthers": return "Jeder andere Spieler erhält eine Spielstein-Kopie davon.";
    case "becomeCopy": return `Wird ${effect.until === "eot" ? "bis zum Zugende " : ""}zur Kopie${effect.mods?.keepName ? " (Name bleibt)" : ""}.`;
    case "eachMay": return `${effect.who.k === "each" ? "Jeder Spieler" : "Jeder Gegner"} darf: ${effect.effects.map(describeBase).filter(Boolean).join(" ")}`;
    case "forEachMay": return `Wer ${effect.did ? "zugestimmt" : "abgelehnt"} hat: ${effect.effects.map(describeBase).filter(Boolean).join(" ")}`;
    case "repeatPerMay": return `Je ${effect.did ? "zustimmendem" : "ablehnendem"} ${effect.opponentsOnly ? "Gegner" : "Spieler"}: ${effect.effects.map(describeBase).filter(Boolean).join(" ")}`;
    case "discover": return `Discover ${effect.n}: Karten oben exilieren bis Nichtland mit Manawert ≤ ${effect.n}, kostenlos wirken oder auf die Hand.`;
    case "countersEach": return `${effect.n}× ${effect.kind}-Marker auf jedes passende Permanent.`;
    case "countersAll": return `${effect.n}× ${effect.kind}-Marker auf jede ${effect.other ? "andere " : ""}eigene Kreatur.`;
    case "digUntil": return `Deckt Karten auf, bis eine passende Karte (${effect.what === "land" ? "Land" : effect.what === "creature" ? "Kreatur" : effect.what}) erscheint; der Rest geht unter die Bibliothek.`;
    case "digRest": return effect.to === "battlefield" ? `Die gefundene Karte kommt${effect.tapped ? " getappt" : ""} aufs Schlachtfeld.` : "Die gefundene Karte kommt auf die Hand.";
    case "nextUpkeep": return `${effect.yours ? "Zu Beginn deiner nächsten Versorgung" : "Zu Beginn der Versorgung des nächsten Zuges"}: ${effect.effects.map(describeEffect).join(" ")}`;
    case "drawUpTo": return `Der Spieler darf bis zu ${effect.n} Karten ziehen.`;
    case "payOrLose": return `Bezahle ${effect.cost}, sonst verlierst du die Partie.`;
    case "manaPer": return `Erzeugt {${effect.symbol}} je nach Anzahl.`;
    case "grantTarget": return `Das Ziel erhält ${effect.kws.join(", ")} bis zum Zugende.`;
    case "doubleStats": return `Verdoppelt die Stärke${effect.both ? " und Widerstandskraft" : ""} bis zum Zugende.`;
    case "bounceAll": return "Alle passenden Permanents kehren auf die Hand ihrer Besitzer zurück.";
    case "creaturesHurtOwners": return `Jede Kreatur fügt ihrem Beherrscher ${effect.n} Schaden zu.`;
    case "gyToLibrary": return `Legt die Karte ${effect.to === "top" ? "oben auf" : "unter"} die Bibliothek.`;
    case "topSelf": return "Kommt oben auf die Bibliothek.";
    case "livingDeath": return "Kreaturen auf dem Schlachtfeld und Kreaturenkarten in den Friedhöfen tauschen die Plätze.";
    case "noCounterTurn": return "Deine Zauber können in diesem Zug nicht neutralisiert werden.";
    case "either": return `Wähle: ${effect.options.map(option => option.effects.map(describeEffect).join(" ")).join(" oder ")}`;
    case "discardRandom": return "Wirf eine zufällige Karte ab.";
    case "searchBoth": return `Nimm ein Standardland oder ${effect.name} aus Bibliothek oder Friedhof auf die Hand.`;
    case "oppsPickGy": return "Jeder Gegner wählt eine noch nicht gewählte Kreaturenkarte in deinem Friedhof.";
    case "returnPicked": return "Die gewählten Karten kommen unter deiner Kontrolle aufs Schlachtfeld.";
    case "subjectDamage": return "Die Kreatur fügt dem Ziel Schaden in Höhe ihrer Stärke zu.";
    case "countersChoose": return `Lege ${effect.n}× ${effect.kind} auf bis zu ${effect.max} deiner passenden Kreaturen.`;
    case "endCombat": return "Beendet die Kampfphase.";
    case "protectAll": return `Deine ${effect.artifact ? "Artefaktkreaturen" : "Kreaturen"} erhalten Schutz vor einer Farbe deiner Wahl bis zum Zugende.`;
    case "forgeCounters": return "Eine Kreatur erhält einen +1/+1-Marker, ein Planeswalker einen Loyalitätsmarker.";
    case "absorbDamage": return "Schaden an der Kreatur wird in diesem Zug verhindert und zu +1/+1-Markern.";
    case "vengeance": return "Kreaturen, die dir in diesem Zug Kampfschaden zufügen, werden zerstört; dafür erhältst du je einen Spielstein.";
    case "destroySubject": return "Zerstört diese Kreatur.";
    case "reanimateAttach": return "Aura oder Ausrüstung kehrt an der Kreatur zurück.";
    case "turnTrigger": return "Immer wenn du in diesem Zug einen Nichtkreaturzauber wirkst: Kopie eines deiner Spielsteine.";
    case "copyOwnToken": return "Erzeugt eine Kopie eines deiner Spielsteine.";
    case "conniveConvoked": return "Jede Kreatur, die mitbezahlt hat, führt Connive aus (ziehen, abwerfen, ggf. Marker).";
    case "vehicleToken": return `Erzeugt ${effect.name} (${effect.p}/${effect.th}-Fahrzeug, Besatzung ${effect.crew}).`;
    case "flipCoin": return "Wirf eine Münze.";
    case "arrogance": return "Du wählst je Spieler ein Artefakt, eine Kreatur, eine Verzauberung und einen Planeswalker.";
    case "arroganceSweep": return "Alle übrigen Nichtland-Permanents werden geopfert.";
    case "exileOppGraveyards": return "Schickt die Friedhöfe aller Gegner ins Exil.";
    case "pickExiledCreature": return "Wähle bis zu eine der so exilierten Kreaturenkarten.";
    case "magiciteToken": return "Erzeugt eine Kopie davon als reines Artefakt.";
    case "exileFromGys": return effect.who.k === "you" ? "Du darfst eine Karte deines Friedhofs ins Exil schicken." : "Jeder Gegner schickt eine Karte seines Friedhofs ins Exil.";
    case "returnExiledWith": return "Deine so exilierten Kreaturenkarten kommen aufs Schlachtfeld.";
    case "goadWhile": return "Beide Kreaturen sind aufgestachelt, solange du diese Karte kontrollierst.";
    case "shareKeywords": return `Deine Kreaturen teilen ${effect.kws.join(", ")}${effect.landwalk ? ", Landtarnung" : ""}${effect.protection ? " und Schutz" : ""} bis zum Zugende.`;
    case "stickyMana": return "Dieses Mana bleibt bis zum Zugende erhalten.";
    case "parley": return "Jeder Spieler deckt seine oberste Karte auf und zieht dann eine Karte.";
    case "castTop": return "Ist die Karte billig genug, darfst du sie ohne Manakosten wirken.";
    case "freeCastRider": return "Eine so gewirkte Kreatur erhält Eile und wird im Endsegment geopfert.";
    case "exileTopOf": return `Der Gegner legt die obersten ${effect.n} Karten seiner Bibliothek ins Exil.`;
    case "castAmong": return effect.free ? "Du darfst eine passende dieser Karten ohne Manakosten wirken." : "Du darfst in diesem Zug eine dieser Karten wirken.";
    case "searchHold": return "Durchsucht die Bibliothek und zeigt die gefundene Karte.";
    case "heldToField": return "Kontrolliert ein Gegner mehr Länder, darf die Karte getappt aufs Schlachtfeld.";
    case "heldToHand": return "Sonst kommt sie auf die Hand.";
    case "playExiledUntilNext": return "Du darfst sie spielen, bis diese Karte die nächste ins Exil schickt.";
    case "mayPayLife": return "Du darfst Leben in Höhe des Manawerts zahlen.";
    case "foughtDiesDraw": return "Stirbt eine der kämpfenden Kreaturen in diesem Zug, ziehst du eine Karte.";
    case "enterBonus": return "Sie kommt mit zusätzlichen Marken ins Spiel.";
    case "handOrGyToField": return "Du darfst eine passende Karte aus Hand oder Friedhof aufs Schlachtfeld legen.";
    case "ownerDrawShuffle": return `Der Besitzer zieht ${effect.n} Karten und mischt die Kreatur in seine Bibliothek.`;
    case "attackTaxTurn": return `Bis zu deinem nächsten Zug kostet jeder Angreifer gegen dich {${effect.n}}.`;
    case "chaosWarp": return "Der Besitzer mischt das Ziel in seine Bibliothek, deckt die oberste Karte auf und legt sie aufs Schlachtfeld, wenn sie ein Permanent ist.";
    case "manaChoice": return `Erzeugt ${effect.options.map(option => option.map(symbol => `{${symbol}}`).join("")).join(" oder ")}.`;
    case "extraLandTurn": return "Du darfst in diesem Zug ein zusätzliches Land spielen.";
    case "rearrange": return `Sieh dir die obersten ${effect.n} Karten an und lege sie in beliebiger Reihenfolge zurück.`;
    case "shuffleLib": return "Mischt die Bibliothek.";
    case "searchUntapIf": return "";
    case "ifXAtLeast": return `Wenn X mindestens ${effect.n} ist: ${effect.effects.map(describeEffect).join(" ")}`;
    case "animate": return "Wird bis zum Zugende zur Kreatur.";
    case "exileSelf": return "Exiliert diese Karte.";
    case "untapSelf": return "Enttappt diese Karte.";
    case "sacrificeSelf": return "Opfert diese Karte.";
    case "energy": return `Du erhältst ${effect.n} Energie.`;
    case "monstrosity": return `Monstrosity ${effect.n}: ${effect.n} +1/+1-Marker, falls noch nicht monströs.`;
    case "proliferate": return "Verbreitet: ein weiterer Marker auf jedem Permanent/Spieler mit Markern.";
    case "monarch": return "Du wirst zum Monarchen.";
    case "lookTop": return `Sieh dir die obersten ${effect.n} Karten an.`;
    case "lookTake": return effect.to === "battlefield" ? "Lege eine passende Karte davon aufs Schlachtfeld." : "Nimm eine passende Karte davon auf die Hand.";
    case "lookRest": return effect.to === "graveyard" ? "Der Rest kommt auf den Friedhof." : "Der Rest kommt in zufälliger Reihenfolge unter die Bibliothek.";
    case "livingWeapon": return "Erzeugt einen 0/0-Germ-Spielstein und hängt sich daran.";
    case "undying": return `Kam die Karte ohne ${effect.kind}-Marker ins Grab, kehrt sie mit einem ${effect.kind}-Marker zurück.`;
    case "keepGrant": return `Diese Kreatur hat dauerhaft ${effect.kws.join(", ")}.`;
    case "withCard": return `Verzauberte/ausgerüstete Karte: ${effect.effects.map(describeEffect).filter(Boolean).join(" ")}`;
    case "groupAct": return { damage: `${effect.n} Schaden an jeder passenden Karte.`, destroy: "Zerstört alle passenden Karten.", exile: "Schickt alle passenden Karten ins Exil." }[effect.act];
    case "exileIfDies": return "Stirbt die Kreatur in diesem Zug, kommt sie stattdessen ins Exil.";
    case "amass": return `Amass ${effect.subtype} ${effect.n}: Marker auf deine Armee (oder neue Armee).`;
    case "populate": return "Populate: Kopiere einen deiner Kreaturen-Spielsteine.";
    case "bolster": return `Bolster ${effect.n}: Marker auf deine Kreatur mit der geringsten Widerstandskraft.`;
    case "conniveOf": return "Connive: ziehen, abwerfen, bei Nichtland ein +1/+1-Marker.";
    case "switchPT": return "Tauscht Stärke und Widerstandskraft bis zum Zugende.";
    case "gyShuffle": return "Mischt den Friedhof in die Bibliothek.";
    case "melee": return "+1/+1 für jeden Gegner, den du in diesem Kampf angegriffen hast.";
    case "adapt": return `Adapt ${effect.n}: ${effect.n} +1/+1-Marker, falls die Karte keine hat.`;
    case "bounceOwn": return "Du legst ein eigenes Permanent zurück auf die Hand.";
    case "tapOrUntap": return "Tappt oder enttappt das Ziel.";
    case "flicker": return "Das Ziel wird exiliert und kommt sofort zurück.";
    case "moveCounter": return effect.all ? "Verschiebt alle Marker vom ersten auf das zweite Ziel." : "Verschiebt einen Marker vom ersten auf das zweite Ziel.";
    case "grantAll": return `Deine ${effect.what === "permanent" ? "Permanents" : "Kreaturen"} erhalten ${effect.kws.join(", ")} bis zum Zugende.`;
    case "payGate": return `Der Spieler zahlt ${effect.cost}, sonst: ${effect.effects.map(describeEffect).join(" ")}`;
    case "mayPay": return `Du darfst ${effect.cost} zahlen.`;
    case "bite": return "Die eigene Kreatur fügt der Ziel-Kreatur Schaden in Höhe ihrer Stärke zu.";
    case "biteTrample": return "";
    case "fight": return "Beide Kreaturen fügen sich gegenseitig Schaden in Höhe ihrer Stärke zu.";
    case "exileAllGraveyards": return "Schickt alle Friedhöfe ins Exil.";
    case "exileGraveyard": return "Schickt den ganzen Friedhof des Ziel-Spielers ins Exil.";
    case "manaAny": return "Erzeugt ein Mana einer beliebigen Farbe.";
    case "putBack": return `Legt ${effect.n} Karten von der Hand oben auf die Bibliothek.`;
    case "revealHand": return "Der Ziel-Spieler zeigt seine Hand.";
    case "chooseFromRevealed": return "Du wählst eine passende Karte daraus.";
    case "discardChosen": return "Der Spieler wirft diese Karte ab.";
    case "namedToken": return `Erzeugt ${effect.n}× ${effect.name}-Spielstein.`;
    case "attach": return "Hängt diese Karte an die Ziel-Kreatur.";
    case "grantTemp": return `Die Kreatur erhält ${effect.kws.join(", ")} bis zum Zugende.`;
    case "reanimate": return `Holt die Ziel-Karte aus dem Friedhof ${effect.to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"}${effect.counters ? ` (mit ${effect.counters} zusätzlichen +1/+1-Markern)` : ""}.`;
    case "flashbackTokenCounters": return `Kam der Zauber aus dem Friedhof: ${effect.n} zusätzliche +1/+1-Marker auf den Spielstein.`;
    case "reanimateCounters":
    case "noop": return "";
    case "counters":
      if (effect.xFrom?.digMv) return `X ${effect.kind}-Marker auf das Ziel (X = Manawert der aufgedeckten Kreatur).`;
      if (effect.xFrom?.stat) return `X ${effect.kind}-Marker auf das Ziel (X = ${effect.xFrom.stat === "power" ? "Stärke" : "Widerstandskraft"} des Ziels).`;
      return `${effect.n}× ${effect.kind}-Marker ${effect.self ? "auf diese Karte" : "auf das Ziel"}.`;
    case "pump": return `${effect.self ? "Diese Kreatur" : "Das Ziel"} erhält ${signed(effect.p)}/${signed(effect.th)} bis zum Zugende.`;
    case "alter": return describeAlter(effect);
    case "emblem": return `Du bekommst ein Emblem: „${effect.oracleText.replace(/~/g, "Dieses Emblem").replace(/\n/g, " ")}“`;
    case "damageTo": case "share": case "shield": case "shieldNext": case "shieldSource": return describeDamage(effect);
    case "pumpAll": return `${effect.spec ? "Passende " : ""}${{ you: effect.spec ? "eigene Kreaturen" : "Deine Kreaturen", opp: "Kreaturen deiner Gegner", all: "Alle Kreaturen" }[effect.scope ?? "you"]} erhalten ${effect.p || effect.th || !effect.kws?.length ? `${signed(effect.p)}/${signed(effect.th)}` : ""}${effect.kws?.length ? `${effect.p || effect.th ? " und " : ""}${effect.kws.join(", ")}` : ""} bis zum Zugende.`;
    case "token": return `Erzeugt ${effect.n}× ${effect.name} ${effect.p}/${effect.th}.`;
    case "search": return `Durchsucht die Bibliothek nach ${effect.what === "card" ? "einer Karte" : `einer Karte (${effect.what})`} und legt sie ${effect.to === "hand" ? "auf die Hand" : `aufs Schlachtfeld${effect.tapped ? " (getappt)" : ""}`}.`;
    case "gyReturn": return `Holt eine Karte (${effect.what}) aus dem Friedhof ${effect.to === "hand" ? "auf die Hand" : "aufs Schlachtfeld"}.`;
    case "mana": return `Erzeugt ${effect.symbols.map(symbol => `{${symbol}}`).join("")}.`;
    default: return describeControl(effect) ?? describeCopy(effect) ?? (effect.type === "limitNow" ? describeLimit(effect) : null) ?? describePrevent(effect) ?? describeCost(effect) ?? describeTap(effect) ?? describeReplace(effect) ?? describePopular(effect) ?? "";
  }
}

const KIND_DE = {
  creature: "Kreatur", permanent: "Permanent", artifact: "Artefakt", enchantment: "Verzauberung", land: "Land", planeswalker: "Planeswalker",
  creatureOrPlaneswalker: "Kreatur oder Planeswalker", artifactOrEnchantment: "Artefakt oder Verzauberung", player: "Spieler", opponent: "Gegner",
  any: "beliebiges Ziel (Spieler, Kreatur oder Planeswalker)", myCreature: "eigene Kreatur", playerOrPlaneswalker: "Spieler oder Planeswalker", playerOrBattle: "Spieler oder Schlacht", opponentOrBattle: "Gegner oder Schlacht", opponentOrPlaneswalker: "Gegner oder Planeswalker",
  spell: "Zauber", creatureSpell: "Kreaturenzauber", noncreatureSpell: "Nichtkreaturenzauber", instantOrSorcerySpell: "Spontan- oder Hexereizauber",
  gyAny: "Karte aus deinem Friedhof", gyCreature: "Kreaturenkarte aus deinem Friedhof", gyCreatureAny: "Kreaturenkarte aus einem Friedhof",
  gyArtifact: "Artefaktkarte aus deinem Friedhof", gyEnchantment: "Verzauberungskarte aus deinem Friedhof", gyLand: "Landkarte aus deinem Friedhof", gyPermanent: "Permanent-Karte aus deinem Friedhof"
};
const COLOR_DE = { W: "weiß", U: "blau", B: "schwarz", R: "rot", G: "grün" };
const TYPE_DE = { artifact: "Artefakt", land: "Land", creature: "Kreatur", enchantment: "Verzauberung", planeswalker: "Planeswalker", battle: "Schlacht" };

/** Zielangabe auf Deutsch: „Kreatur mit Widerstandskraft 4 oder mehr“, „nicht-schwarze Kreatur“, „Permanent eines Gegners“ … */
export function describeSpec(spec) {
  let noun = spec.orSubtype ? `${TYPE_DE[spec.anyTypes[0]] ?? spec.anyTypes[0]} oder ${[spec.orSubtype].flat().map(word => `${word[0].toUpperCase()}${word.slice(1)}`).join(" oder ")}` : spec.anyTypes ? spec.anyTypes.map(type => TYPE_DE[type] ?? type).join(", ").replace(/, ([^,]+)$/, " oder $1") : KIND_DE[spec.kind] ?? "Ziel";
  const adjectives = [];
  if (spec.tapped === true) adjectives.push("getappte");
  if (spec.tapped === false) adjectives.push("ungetappte");
  if (spec.attacking) adjectives.push("angreifende");
  if (spec.blocking) adjectives.push("blockende");
  if (spec.legendary === true) adjectives.push("legendäre");
  if (spec.legendary === false) adjectives.push("nicht legendäre");
  for (const color of spec.colors ?? []) adjectives.push(`${COLOR_DE[color]}e`);
  for (const color of spec.nonColors ?? []) adjectives.push(`nicht-${COLOR_DE[color]}e`);
  for (const type of spec.nonTypes ?? []) adjectives.push(`nicht-${(TYPE_DE[type] ?? type).toLowerCase()}`);
  for (const type of spec.types ?? []) adjectives.push(`${(TYPE_DE[type] ?? type).toLowerCase()}-`);
  noun = `${adjectives.join(" ")}${adjectives.length ? " " : ""}${noun}`.replace("- ", "-");
  const tail = [];
  if (spec.stat) tail.push(`mit ${spec.stat.of === "power" ? "Stärke" : "Widerstandskraft"} ${spec.stat.n} oder ${spec.stat.op === "gte" ? "mehr" : "weniger"}`);
  if (spec.limit) tail.push(`mit ${{ mv: "Manabetrag", power: "Stärke", toughness: "Widerstandskraft" }[spec.limit.of]} ${spec.limit.q === "X" ? "X" : "nach berechneter Menge"}${spec.limit.op === "eq" ? "" : spec.limit.op === "gte" ? " oder mehr" : " oder weniger"}`);
  if (spec.tones) adjectiveTail(tail, spec.tones === "many" ? "mehrfarbig" : "einfarbig");
  if (spec.enchanted !== undefined) adjectiveTail(tail, spec.enchanted ? "verzaubert" : "nicht verzaubert");
  if (spec.sumMax !== undefined) tail.push(`mit Stärke und Widerstandskraft zusammen ${spec.sumMax} oder weniger`);
  if (spec.either) tail.push(`mit Stärke oder Widerstandskraft ${spec.either.n} oder ${spec.either.op === "gte" ? "mehr" : "weniger"}`);
  if (spec.keyword) tail.push(`mit ${spec.keyword}`);
  if (spec.ctrl === "opp") tail.push("eines Gegners");
  if (spec.ctrl === "you") tail.push("von dir");
  if (spec.optional) tail.push("(optional)");
  return `${noun.charAt(0).toUpperCase()}${noun.slice(1)}${tail.length ? ` ${tail.join(" ")}` : ""}`;
}

const adjectiveTail = (tail, word) => tail.push(`(${word})`);

/** Fasst die Effekte zusammen; nicht verstandene Sätze bleiben im englischen Original stehen. */
export function summarize({ effects, unparsed, specs = [] }) {
  const targets = specs.length > 0 ? [`Ziel${specs.length > 1 ? "e" : ""}: ${specs.map(describeSpec).join("; ")}.`] : [];
  return [...effects.map(describeEffect).filter(Boolean), ...targets, ...unparsed.map(sentence => `${sentence}.`)].join(" ");
}

/** Mehrere Sätze eines Effekt-Textes. */
function parseEffectText(text) {
  const script = scriptText(text);
  if (script) return script;
  // „Repeat the following process X times.“ gilt für alles, was folgt
  const process = text.match(/^\s*repeat the following process x times\. (.+)$/is);
  if (process) {
    const inner = parseEffectText(process[1]);
    if (inner.unparsed.length === 0 && inner.specs.length === 0) return { ...inner, effects: [{ type: "repeatX", effects: inner.effects }] };
  }
  // „… with mana value X or less, where X is …. Put that card onto the battlefield, then shuffle.“: ein Satz
  text = text.replace(/(search your library for an? [^.,]+)(, where x is [^.]+)\. put that card onto the battlefield, then shuffle/i, "$1, put it onto the battlefield, then shuffle$2");
  // „Whenever a creature dies this turn, exile … . You may play it …“: Folgesätze mit „it/them/if you do“ gehören in den Auslöser
  const late = text.search(/(?:(?<=\. )|^)(?:whenever [^."]+? this turn, |until end of turn, whenever )/i);
  if (late !== -1 && /\. (?:if you do|you may (?:play|cast) (?:it|that|them|those)|(?:sacrifice|exile|return) (?:it|them|those|that)|it|they|that|those)\b/i.test(text.slice(late))) {
    const watch = turnWatch(text.slice(late), COMMON_HELPERS);
    const head = watch ? (late === 0 ? { effects: [], specs: [], unparsed: [] } : parseEffectText(text.slice(0, late).trim())) : null;
    if (head) return { ...head, effects: [...head.effects, ...watch] };
  }
  text = gemJoin(text);
  const specs = [];
  const effects = [];
  const unparsed = [];
  // „Choose a color. Add one mana of that color for each …“ / „… an amount of mana of that color equal to …“: ein Satz
  text = text.replace(/choose a color\. add (one mana of that color for each|an amount of mana of that color equal to) /i, (all, kind) => `Add mana of one chosen color ${/for each/i.test(kind) ? "for each" : "equal to"} `);
  text = text.replace(/that player may pay ((?:\{[^}]+\})+)\. if (?:the|that) player doesn't, (?:you )?([^.]+)/i, (all, cost, then) => `${then[0].toUpperCase()}${then.slice(1)} unless that player pays ${cost}`);
  // Sätze trennen – aber nicht innerhalb von Anführungszeichen (verliehene Fähigkeiten enthalten eigene Punkte)
  const sentences = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' || char === "“" || char === "”") quoted = !quoted;
    if (char === "." && !quoted && (i === text.length - 1 || /\s/.test(text[i + 1]))) {
      sentences.push(current);
      current = "";
      continue;
    }
    // „… opponent." Wizards …“: Satzende direkt nach schließendem Anführungszeichen
    if ((char === '"' || char === "”") && !quoted && text[i - 1] === "." && /\s/.test(text[i + 1] ?? " ")) {
      sentences.push(`${current}${char}`);
      current = "";
      continue;
    }
    current += char;
  }
  sentences.push(current);
  for (let i = 0; i < sentences.length; i += 1) sentences[i] = sentences[i].trim();
  while (sentences.length && !sentences.at(-1)) sentences.pop();
  for (let i = sentences.length - 1; i >= 0; i -= 1) if (!sentences[i]) sentences.splice(i, 1);
  let lastSentence = [];
  let sharedX = null; // „draw X cards, where X is …. If you do, you lose X life“: dieselbe Menge gilt in den Folgesätzen
  const findX = list => list.reduce((found, effect) => found ?? effect.xRef ?? (Array.isArray(effect.effects) ? findX(effect.effects) : null), null);
  /** Mengen nachtragen; `null`, wenn der Satz ein X beschreibt, das niemand versteht (sonst wäre es stillschweigend 0). */
  const settleX = (parsed, sentence, mark) => {
    if (!parsed) return null;
    const described = /\bwhere x is\b/i.test(sentence);
    if (described) sharedX = findX(parsed);
    const bound = sharedX && unboundX(parsed) ? bindX(parsed, sharedX) : parsed;
    if (!described || !unboundX(bound)) return bound;
    specs.length = mark;
    return null;
  };
  for (const sentence of sentences) {
    const sentenceMark = specs.length;
    const tryParts = (parts, subject = null) => {
      const mark = specs.length;
      const out = [];
      for (const part of parts) {
        // „up to one target …“ / „up to one other target …“: wie „target …“, das Ziel ist aber optional
        const before = specs.length;
        let parsed = parseSentence(part, specs);
        if (!parsed && /\bup to one (?:other )?target\b/i.test(part)) {
          specs.length = before;
          parsed = parseSentence(part.replace(/\bup to one other target\b/i, "another target").replace(/\bup to one target\b/i, "target"), specs);
          if (parsed) for (let i = before; i < specs.length; i += 1) specs[i] = { ...specs[i], optional: true };
          else specs.length = before;
        }
        if (!parsed) {
          specs.length = mark;
          return null;
        }
        // „Target player draws two cards and loses 2 life“: Verben in der dritten Person meinen das Subjekt des ersten Teils, nicht dich
        if (subject && out.length > 0 && /^(?:loses|gains|draws|discards|mills|sacrifices)\b/i.test(part)) {
          const who = out.find(effect => effect.who)?.who;
          if (!who || !parsed.every(effect => effect.who)) {
            specs.length = mark;
            return null;
          }
          parsed = parsed.map(effect => (effect.who.k === "you" ? { ...effect, who } : effect));
        }
        out.push(...parsed);
      }
      return out;
    };
    const amended = lastSentence.length > 0 ? amendInstead(sentence, lastSentence) : null;
    if (amended) {
      effects.splice(effects.length - lastSentence.length, lastSentence.length);
      effects.push(...eitherOr(amended.cond, amended.effects, lastSentence, sentence));
      lastSentence = [];
      continue;
    }
    const pieces = sentence.split(/,? then | and /).map(piece => piece.trim()).map((piece, index) => (index > 0 && /^\d+ damage to /i.test(piece) ? `~ deals ${piece}` : piece));
    const subject = pieces.length > 1 ? pieces[0].match(/^(?:target player|target opponent|each player|each opponent|that player|each other player)\b/i) : null;
    const before = popularOn;
    popularOn = false;
    let whole = settleX(tryParts([sentence]), sentence, sentenceMark);
    const inPieces = !whole && pieces.length > 1 ? settleX(tryParts(pieces, subject), sentence, sentenceMark) : null;
    if (inPieces) specs.length = sentenceMark;
    popularOn = before;
    if (!whole && !inPieces) whole = settleX(tryParts([sentence]), sentence, sentenceMark);
    // „Target player draws four cards, then discards three cards“: beides meint denselben Spieler
    if (whole && /, then (?:discards|loses|gains|draws|mills|sacrifices)\b/i.test(sentence)) {
      const list = whole.length === 1 && ["insteadIf", "ifCond"].includes(whole[0].type) ? whole[0].effects : whole;
      if (list[0]?.who && list[0].who.k !== "you") for (const effect of list.slice(1)) if (effect.who?.k === "you") effect.who = list[0].who;
    }
    if (whole?.length === 1 && whole[0].type === "insteadIf" && whole[0].effects.length === 1 && whole[0].effects[0].type === "thoseTokens") {
      // „If this spell was kicked, create five of those tokens instead.“: wiederholt die vorige Spielstein-Erzeugung mit anderer Anzahl
      const last = lastSentence.length === 1 && ["copyOf", "token"].includes(lastSentence[0].type) ? lastSentence[0] : null;
      if (last) whole[0].effects = [{ ...last, n: whole[0].effects[0].n }];
      else {
        unparsed.push(sentence);
        continue;
      }
    }
    if (whole && whole.length === 1 && whole[0].type === "insteadIf" && lastSentence.length > 0) {
      // „… instead“: der vorige Satz gilt nur, wenn die Bedingung nicht erfüllt ist
      effects.splice(effects.length - lastSentence.length, lastSentence.length);
      effects.push(...eitherOr(whole[0].cond, whole[0].effects, lastSentence, sentence));
      lastSentence = [];
      continue;
    }
    if (whole?.length === 1 && whole[0].type === "returnExiledEnd" && lastSentence.length === 1 && lastSentence[0].type === "turnReplace") {
      // Cosmic Intervention: zurück kommt, was der Ersatzeffekt später ins Exil schickt
      effects[effects.length - 1] = { ...lastSentence[0], rule: { ...lastSentence[0].rule, back: true } };
      continue;
    }
    if (whole?.length === 1 && whole[0].type === "excess") {
      const hit = effects.at(-1);
      if (hit?.type === "damage" && hit.to?.k === "target") effects[effects.length - 1] = { ...hit, excess: true };
      else unparsed.push(sentence);
      continue;
    }
    const joined = whole ? joinShield(effects, whole) : null;
    if (joined !== null) {
      if (!joined) unparsed.push(sentence);
      continue;
    }
    if (whole && needsGroup(whole) && !makesGroup(effects)) {
      unparsed.push(sentence); // „those creatures“ ohne vorigen Satz über eine Gruppe
      continue;
    }
    if (whole && !bindEach(effects, whole)) {
      unparsed.push(sentence);
      continue;
    }
    if (whole) {
      effects.push(...whole);
      lastSentence = whole;
      continue;
    }
    // „draw X cards and lose X life, where X is …“: die Menge gilt für alle Teilsätze
    const loose = pieces.length > 1 ? settleX(tryParts(pieces, subject), sentence, sentenceMark) : null;
    // „If you control …, A and B“, „If you do, A and B“, „You may A and B“: Bedingung und Wahl gelten für alle Teilsätze
    const governed = loose?.length > 1 && ((/^(?:[A-Z][A-Za-z' ]+(?: \d+)? — )?(?:if|when) /i.test(sentence) && ["ifCond", "ifDid", "insteadIf"].includes(loose[0].type)) || (/^otherwise, /i.test(sentence) && loose[0].type === "otherwise") || (/^you may /i.test(sentence) && loose[0].type === "may"));
    const split = governed ? [{ ...loose[0], effects: [...loose[0].effects, ...loose.slice(1)] }] : loose;
    if (split?.length === 1 && split[0].type === "insteadIf" && lastSentence.length > 0) {
      // „If C, instead E1 and E2“: beide Teile gehören zum Ersatz
      effects.splice(effects.length - lastSentence.length, lastSentence.length);
      effects.push(...eitherOr(split[0].cond, split[0].effects, lastSentence, sentence));
      lastSentence = [];
    } else if (split && !bindEach(effects, split)) {
      unparsed.push(sentence);
    } else if (split) {
      effects.push(...split);
      lastSentence = split;
    } else {
      unparsed.push(sentence);
      lastSentence = [];
    }
  }
  // „Mill four cards. When you do, …“: Die Handlung davor ist keine Wahl und gelingt immer – der Folgesatz gilt ohne Rückfrage
  const canDecline = effect => ["may", "mayPay", "mayPayLife", "sacrificeOwn"].includes(effect.type) || (effect.type === "sacrifice" && effect.who?.k === "you") || (effect.effects ?? []).some(canDecline);
  for (let i = 1; i < effects.length; i += 1) {
    if (effects[i].type !== "ifDid" || effects.slice(0, i).some(canDecline)) continue;
    const before = effects[i - 1];
    if (before.type === "ifCond" && before.effects.every(effect => SURE_ACTIONS.has(effect.type))) effects.splice(i - 1, 2, { ...before, effects: [...before.effects, ...effects[i].effects] });
    else if (before.type === "discard") effects.splice(i, 1, { type: "ifCond", cond: { kind: "discardedType", type: "card" }, effects: effects[i].effects });
    else if (SURE_ACTIONS.has(before.type)) effects.splice(i, 1, ...effects[i].effects);
  }
  // „… becomes a 3/3 Elemental creature. It's still a land.“: der Nachsatz erhält die bisherigen Typen
  if (/\b(?:it's|they're|that's|that are) still (?:an? )?(?:lands?|vehicles?|artifacts?|planeswalkers?|enchantments?)\b/i.test(text)) {
    const keep = effect => {
      if (effect.type === "alter" && effect.pred.shape?.types) effect.pred.shape.keep = true;
      for (const inner of effect.effects ?? []) keep(inner);
    };
    effects.forEach(keep);
  }
  // „Each opponent who can't …“: vor der Handlung davor merken, wer sie nicht ausführen kann
  const cant = effects.findIndex(effect => effect.type === "whoCant");
  if (cant !== -1) {
    const before = effects[cant - 1];
    if (["sacrifice", "discard"].includes(before?.type)) effects.splice(cant - 1, 0, { type: "noteCant", of: before });
    else unparsed.push("who can't");
  }
  // „Each player may search their library …, then shuffle“: Gemischt hat schon, wer gesucht hat – nicht der Wirkende.
  for (let i = effects.length - 1; i > 0; i -= 1) if (effects[i].type === "shuffleLib" && effects[i - 1].type === "asEach" && effects[i - 1].effects.some(item => item.type === "search")) effects.splice(i, 1);
  fixFlickers(effects);
  return { effects, specs, unparsed, summary: summarize({ effects, unparsed, specs }) };
}
const SURE_ACTIONS = new Set(["mill", "surveil", "namedToken", "token", "counters", "tap", "exile", "mana", "sacrificeSelf"]);

/** „Whenever …, if <Bedingung>, …“: Die Bedingung gehört zum Auslöser und gilt für alle Folgesätze (Regel 603.4). */
function governAll(text, parsed) {
  const [first, ...others] = parsed.effects;
  if (!/^if /i.test(text) || first?.type !== "ifCond" || others.length === 0 || others.some(effect => effect.type === "otherwise")) return parsed;
  const effects = [{ ...first, effects: [...first.effects, ...others] }];
  return { ...parsed, effects, summary: summarize({ effects, unparsed: parsed.unparsed, specs: parsed.specs }) };
}

const BASIC_TYPES = ["plains", "island", "swamp", "mountain", "forest"];
const COUNT_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

/** „a Forest or an Island“ → ["forest", "island"] (nur Standard-Landtypen, sonst `null`). */
function basicTypes(text) {
  const words = text
    .toLowerCase()
    .split(/,| or /)
    .map(part => part.replace(/^\s*(an?|the)\s+/, "").trim())
    .filter(Boolean);
  return words.length > 0 && words.every(word => BASIC_TYPES.includes(word)) ? words : null;
}

/** Bedingung von „enters tapped unless …“ (`null`, wenn nicht unterstützt). */
function parseEntryCondition(text) {
  const lower = text.toLowerCase().trim();
  let m;
  if ((m = lower.match(/^you control (one|two|three|four|five|\d+) or (more|fewer) (other lands|basic lands)$/))) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : COUNT_WORDS[m[1]];
    return { kind: "lands", n, op: m[2] === "more" ? "gte" : "lte", basic: m[3] === "basic lands" };
  }
  if ((m = lower.match(/^a player has (\d+) or less life$/))) return { kind: "lowLife", n: Number(m[1]) };
  if ((m = lower.match(/^you have (\d+|one|two|three|four) or more opponents$/))) return { kind: "oppCount", n: /^\d+$/.test(m[1]) ? Number(m[1]) : COUNT_WORDS[m[1]] };
  if ((m = lower.match(/^your opponents control (\d+|one|two|three|four|five|six|seven|eight|nine|ten) or more lands$/))) return { kind: "oppLands", n: /^\d+$/.test(m[1]) ? Number(m[1]) : COUNT_WORDS[m[1]] ?? 7 };
  if ((m = lower.match(/^it's your ((?:first|second|third|fourth|fifth)(?:,? (?:or )?(?:first|second|third|fourth|fifth))*) turn(?: of the game)?$/))) {
    const ordinals = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
    const found = [...m[1].matchAll(/first|second|third|fourth|fifth/g)].map(item => ordinals[item[0]]);
    return { kind: "turn", n: Math.max(...found) };
  }
  if ((m = lower.match(/^you control (.+)$/))) {
    const types = basicTypes(m[1]);
    if (types) return { kind: "types", types };
    const others = lower.match(/^you control (two|three|four|five) or more other (plains|islands|swamps|mountains|forests)$/);
    if (others) return { kind: "others", n: COUNT_WORDS[others[1]], type: others[2] === "plains" ? "plains" : others[2].slice(0, -1) };
    const other = m[1].match(/^an? (legendary )?([a-z]+)$/);
    if (other) return { kind: "controls", legendary: Boolean(other[1]), type: other[2] };
  }
  return null;
}

/** Bedingung eines Auslösers → Ereignis (`null`, wenn nicht unterstützt). */
function triggerEvent(word, condition) {
  return knownEvent(word, condition) ?? (/^when/i.test(word) ? commonEvent(condition) ?? stapleEvent(condition, COMMON_HELPERS) ?? watchEvent(condition, COMMON_HELPERS) : watchStep(condition));
}

/** Auslöser mit mehreren Ereignissen („enters or dies“) auflösen. */
const flatEvents = events => events.flatMap(event => event?.multi ?? [event]);

function knownEvent(word, condition) {
  let m;
  if (/^~ enters( the battlefield)?$/.test(condition)) return { event: "etb" };
  if (condition === "~ exploits a creature") return { event: "exploits" };
  if (condition === "~ attacks the player with the most life or tied for most life") return { event: "attacks", needs: { kind: "fact", fact: "attacksMostLife" } };
  if (/^(equipped|enchanted) creature attacks$/.test(condition)) return { event: "attachedAttacks" };
  if ((m = condition.match(/^(you|a player|an opponent) casts? (?:your|their) (first|second|third) (noncreature )?spell each turn$/)) && !(m[1] === "you" && m[2] === "second" && !m[3])) {
    return { event: "castNth", castNth: { first: 1, second: 2, third: 3 }[m[2]], ...(m[3] ? { noncreature: true } : {}), scope: { owner: m[1] === "you" ? "you" : m[1] === "a player" ? "any" : "opp", another: false } };
  }
  if ((m = condition.match(/^(a player|an opponent) draws their second card each turn$/))) return { event: "youDrawSecond", scope: { owner: m[1] === "a player" ? "any" : "opp", another: false } };
  if ((m = condition.match(/^you (create or sacrifice a token|create a token|create one or more tokens|sacrifice a token)$/))) {
    const kind = /^create or/.test(m[1]) ? "tokenEither" : /^create/.test(m[1]) ? "tokenCreated" : "tokenSacrificed";
    return { event: kind, ...(/one or more/.test(m[1]) ? { batch: true } : {}), scope: { owner: "you", another: false } };
  }
  if ((m = condition.match(/^one or more (other )?(.+?) (enter|die)$/)) && !/^creatures$/.test(m[2])) {
    const words = m[2].match(/^(.+?)( you control.*| your opponents control.*| with .*)?$/);
    const single = genericSubjectEvent(`${m[1] ? "another" : "a"} ${singular(words[1])}${(words[2] ?? "").replace("your opponents control", "an opponent controls")} ${m[3]}s`);
    if (single) return { ...single, batch: true };
  }
  if (condition === "~ or another creature enters from your graveyard") return { event: "creatureEnters", scope: { owner: "any", another: false, fromGy: "yours" } };
  if (condition === "one or more goaded creatures attack") return { event: "goadedAttack", scope: { owner: "any", another: false } };
  if (condition === "you win a coin flip") return { event: "coinWon", scope: { owner: "you", another: false } };
  if (condition === "a vehicle you control deals combat damage to a player") return { event: "creatureDealsCombatDamage", scope: { owner: "you", another: false, anyOf: ["vehicle"] } };
  if (condition === "you cycle a card" || condition === "you cycle another card") return { event: "youCycle", scope: { owner: "you", another: false } };
  if (/^you (?:cycle or discard|discard or cycle|discard) (?:a|another) card$/.test(condition)) return { event: "youDiscard", scope: { owner: "you", another: false } };
  if (condition === "you cycle ~" || condition === "you cycle this card") return { event: "cycled" };
  if (/^~ is dealt damage$/.test(condition)) return { event: "dealtDamage" };
  if (condition === "you attack" || condition === "you attack a player") return { event: "youAttack", scope: { owner: "you", another: false } };
  if ((m = condition.match(/^you attack with (two|three|four|five|six|seven|eight|\d+) or more creatures$/))) {
    return { event: "youAttack", minAttackers: /^\d+$/.test(m[1]) ? Number(m[1]) : { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 }[m[1]], scope: { owner: "you", another: false } };
  }
  if (/^you put one or more counters on a creature$/.test(condition)) return { event: "countersPut", scope: { owner: "you", another: false } };
  if (/^you put one or more counters on a creature you don't control$/.test(condition)) return { event: "countersPut", scope: { owner: "opp", another: false } };
  if ((m = condition.match(/^you put one or more ([+-]1\/[+-]1) counters on a creature$/))) return { event: "countersPut", counterKind: m[1], scope: { owner: "you", another: false } };
  if (/^(?:a|one or more) \+1\/\+1 counters? (?:is|are) put on ~$/.test(condition)) return { event: "selfCounter" };
  if ((m = condition.match(/^(?:a|an) creature you control with an? ([+-]1\/[+-]1) counter on it deals combat damage to a player$/))) return { event: "creatureDealsCombatDamage", scope: { owner: "you", another: false, counter: m[1] } };
  if ((m = condition.match(/^one or more (artifact creatures|[a-z]+) you control deal (?:combat )?damage to (?:a player|one or more players|your opponents|one or more of your opponents)$/)) && m[1] !== "creatures") {
    return { event: "creaturesDealDamage", scope: { owner: "you", another: false, creatureType: m[1] === "artifact creatures" ? "artifact" : m[1].replace(/s$/, "") } };
  }
  if (/^one or more creatures you control with counters on them deal combat damage to a player$/.test(condition)) return { event: "creaturesDealDamage", scope: { owner: "you", another: false, counter: "any" } };
  if ((m = condition.match(/^one or more creatures you control with power (\d+) or greater deal combat damage to a player$/))) return { event: "creaturesDealDamage", scope: { owner: "you", another: false, minPower: Number(m[1]) } };
  if (word === "At" && condition === "the beginning of each player's draw step") return { event: "drawStep", scope: { owner: "any", another: false } };
  if ((m = condition.match(/^an? (equipment|aura|artifact|enchantment|nontoken artifact|vehicle) you control enters( the battlefield)?$/))) {
    return { event: "permanentEnters", scope: { owner: "you", another: false, permType: m[1].replace("nontoken ", ""), ...(/nontoken/.test(m[1]) ? { nontoken: true } : {}) } };
  }
  if ((m = condition.match(/^(another|a) ([a-z]+) or ([a-z]+) you control enters( the battlefield)?$/))) {
    return { event: "creatureEnters", scope: { owner: "you", another: m[1] === "another", anyOf: [m[2], m[3]] } };
  }
  if ((m = condition.match(/^~ or another ([a-z]+) or ([a-z]+) you control enters( the battlefield)?$/))) {
    return { event: "creatureEnters", scope: { owner: "you", another: false, anyOf: [m[1], m[2]] } };
  }
  if (word === "At" && condition === "the beginning of each end step") return { event: "endStep", scope: { owner: "any", another: false } };
  if (/^a creature you control attacks$/.test(condition)) return { event: "creatureAttacks", scope: { owner: "you", another: false } };
  if (/^(?:another )?creature you control attacks$/.test(condition)) return { event: "creatureAttacks", scope: { owner: "you", another: true } };
  if (/^your commander attacks$/.test(condition)) return { event: "creatureAttacks", scope: { owner: "you", another: false, commander: true } };
  if (/^one or more other creatures die$/.test(condition)) return { event: "creatureDies", scope: { owner: "any", another: true } };
  if (/^an opponent casts a creature spell$/.test(condition)) return { event: "castCreature", scope: { owner: "opp", another: false } };
  if (/^~ deals combat damage to a player or planeswalker$/.test(condition)) return { event: "dealsCombatDamage" };
  if (/^a legendary creature you control enters( the battlefield)?$/.test(condition)) return { event: "creatureEnters", scope: { owner: "you", another: false, legendary: true } };
  if ((m = condition.match(/^you sacrifice an? (nontoken )?([a-z]+)$/))) return { event: "youSacrifice", sacrificeWhat: m[2], ...(m[1] ? { sacrificeNontoken: true } : {}), scope: { owner: "you", another: false } };
  if (/^you sacrifice (?:a|another) permanent$/.test(condition)) return { event: "youSacrifice", scope: { owner: "you", another: false } };
  // „Whenever a player / an opponent …“: dieselben Ereignisse für andere Spieler
  if ((m = condition.match(/^(a player|an opponent) sacrifices (a|another) permanent$/))) return { event: "youSacrifice", scope: { owner: m[1] === "a player" ? "any" : "opp", another: m[2] === "another" } };
  if ((m = condition.match(/^(a player|an opponent) casts a spell$/))) return { event: "castSpell", scope: { owner: m[1] === "a player" ? "any" : "opp", another: false } };
  if ((m = condition.match(/^(a player|an opponent) discards a card$/))) return { event: "youDiscard", scope: { owner: m[1] === "a player" ? "any" : "opp", another: false } };
  if ((m = condition.match(/^(a player|an opponent) cycles a card$/))) return { event: "youCycle", scope: { owner: m[1] === "a player" ? "any" : "opp", another: false } };
  if (/^one or more creatures attack$/.test(condition)) return { event: "anyAttack", scope: { owner: "any", another: false } };
  if ((m = condition.match(/^~ or another (nontoken )?(legendary )?(permanent|creature|artifact) you control enters( the battlefield)?$/))) {
    return { event: m[3] === "creature" ? "creatureEnters" : "permanentEnters", scope: { owner: "you", another: false, ...(m[1] ? { nontoken: true } : {}), ...(m[2] ? { legendary: true } : {}), ...(m[3] === "artifact" ? { permType: "artifact" } : {}) } };
  }
  if (/^~ becomes tapped$/.test(condition)) return { event: "becomesTapped" };
  if (/^~ becomes untapped$/.test(condition)) return { event: "becomesUntapped" };
  if (/^~ mutates$/.test(condition)) return { event: "mutates" };
  if (/^~ dies$/.test(condition) || /^~ is put into a graveyard from the battlefield$/.test(condition)) return { event: "dies" };
  if (/^~ leaves the battlefield$/.test(condition)) return { event: "leaves" };
  if (/^an opponent attacks you(?: or a planeswalker you control)?$/.test(condition)) return { event: "youAttack", attacksYou: true, scope: { owner: "opp", another: false } };
  if ((m = condition.match(/^(an opponent loses|one or more opponents lose|a player loses|you lose) life$/))) return { event: "lifeLoss", scope: { owner: /opponent/.test(m[1]) ? "opp" : m[1] === "you lose" ? "you" : "any", another: false } };
  if (/^a creature card leaves your graveyard$/.test(condition)) return { event: "gyLeave", creatureOnly: true, each: true };
  if ((m = condition.match(/^one or more (creature )?cards leave your graveyard$/))) return { event: "gyLeave", ...(m[1] ? { creatureOnly: true } : {}) };
  if ((m = condition.match(/^~ or another (nontoken )?creature you control dies$/))) return { event: "creatureDies", scope: { owner: "you", another: false, ...(m[1] ? { nontoken: true } : {}) } };
  if ((m = condition.match(/^~ or another (nontoken )?([a-z]+) (?:creature )?you control dies$/)) && !["creature"].includes(m[2])) return { event: "creatureDies", scope: { owner: "you", another: false, subtype: m[2], ...(m[1] ? { nontoken: true } : {}) } };
  if ((m = condition.match(/^one or more (?:other )?creatures you control attack$/))) return { event: "youAttack", scope: { owner: "you", another: false } };
  if ((m = condition.match(/^one or more ([a-z]+) you control attack$/)) && m[1] !== "creatures") return { event: "youAttack", attackerSubtype: singular(m[1]), scope: { owner: "you", another: false } };
  if ((m = condition.match(/^you attack with one or more ([a-z]+)$/))) return { event: "youAttack", attackerSubtype: singular(m[1]), scope: { owner: "you", another: false } };
  if (/^~ or another creature dies$/.test(condition)) return { event: "creatureDies", scope: { owner: "any", another: false } };
  if (/^equipped creature dies$/.test(condition)) return { event: "equippedDies" };
  if (/^~ deals combat damage to (?:a player|an opponent)$/.test(condition)) return { event: "dealsCombatDamage" };
  if (/^equipped creature deals combat damage to a player$/.test(condition)) return { event: "equippedDealsCombatDamage" };
  if (word === "At" && /^the beginning of combat on your turn$/.test(condition)) return { event: "beginCombat", scope: { owner: "you", another: false } };
  if (/^you gain life$/.test(condition)) return { event: "youGainLife", scope: { owner: "you", another: false } };
  if (/^you draw a card$/.test(condition)) return { event: "youDraw", scope: { owner: "you", another: false } };
  if (/^an opponent draws a card$/.test(condition)) return { event: "oppDraw", scope: { owner: "opp", another: false } };
  if ((m = condition.match(/^(another|a) creature you control with power (\d+) or greater enters( the battlefield)?$/))) {
    return { event: "creatureEnters", scope: { owner: "you", another: m[1] === "another", minPower: Number(m[2]) } };
  }
  if ((m = condition.match(/^another creature with power (\d+) or less enters( the battlefield)? under your control$/))) {
    return { event: "creatureEnters", scope: { owner: "you", another: true, maxPower: Number(m[1]) } };
  }
  if ((m = condition.match(/^(another|a) ([a-z]+) you control dies$/)) && !["creature", "nontoken"].includes(m[2])) {
    return { event: "creatureDies", scope: { owner: "you", another: m[1] === "another", subtype: m[2] } };
  }
  if ((m = condition.match(/^another ([a-z]+) you control enters( the battlefield)?$/)) && !["creature", "nontoken"].includes(m[1])) {
    if (m[1] === "permanent") return { event: "permanentEnters", scope: { owner: "you", another: true } };
    return { event: "creatureEnters", scope: { owner: "you", another: true, subtype: m[1] } };
  }
  if (/^a creature you control deals combat damage to a player$/.test(condition)) return { event: "creatureDealsCombatDamage", scope: { owner: "you", another: false } };
  if (/^another creature enters( the battlefield)?$/.test(condition)) return { event: "creatureEnters", scope: { owner: "any", another: true } };
  if (/^~ attacks$/.test(condition)) return { event: "attacks" };
  if (/^~ blocks$/.test(condition)) return { event: "blocks" };
  if (/^a creature blocks ~$/.test(condition) || /^~ becomes blocked by a creature$/.test(condition)) return { event: "blockedBy" };
  if ((m = condition.match(/^(another|a) creature (you control|an opponent controls) dies$/))) {
    return { event: "creatureDies", scope: { owner: m[2] === "you control" ? "you" : "opp", another: m[1] === "another" } };
  }
  if ((m = condition.match(/^(another|a) creature dies$/))) return { event: "creatureDies", scope: { owner: "any", another: m[1] === "another" } };
  if ((m = condition.match(/^(another|a) creature enters( the battlefield)? under your control$/))) {
    return { event: "creatureEnters", scope: { owner: "you", another: m[1] === "another" } };
  }
  if (/^a land (enters( the battlefield)? under your control|you control enters( the battlefield)?)$/.test(condition)) return { event: "landEnters", scope: { owner: "you", another: false } };
  if (/^a land (an opponent controls enters( the battlefield)?|enters( the battlefield)? under an opponent's control)$/.test(condition)) return { event: "landEnters", scope: { owner: "opp", another: false } };
  if ((m = condition.match(/^(another|a) (nontoken )?creature (you control|an opponent controls) (enters|dies)( the battlefield)?$/))) {
    return { event: m[4] === "dies" ? "creatureDies" : "creatureEnters", scope: { owner: m[3] === "you control" ? "you" : "opp", another: m[1] === "another", ...(m[2] ? { nontoken: true } : {}) } };
  }
  if (/^one or more creatures you control deal combat damage to a player$/.test(condition)) return { event: "creaturesDealDamage", scope: { owner: "you", another: false } };
  if (/^you cast your second spell each turn$/.test(condition)) return { event: "castSecond", scope: { owner: "you", another: false } };
  if (/^you draw your second card each turn$/.test(condition)) return { event: "youDrawSecond", scope: { owner: "you", another: false } };
  if ((m = condition.match(/^you draw your (third|fourth|fifth) card each turn$/))) return { event: "youDrawNth", nth: { third: 3, fourth: 4, fifth: 5 }[m[1]], scope: { owner: "you", another: false } };
  if (condition === "you cast or copy an instant or sorcery spell") return { event: "castKind", kinds: ["instant", "sorcery"], scope: { owner: "you", another: false } };
  if ((m = condition.match(/^(you cast|an opponent casts) an? (instant or sorcery|artifact|enchantment|instant|sorcery|planeswalker|historic|legendary|multicolored|nonland) spell$/))) {
    const kinds = { "instant or sorcery": ["instant", "sorcery"], historic: ["artifact", "legendary", "saga"], nonland: ["creature", "artifact", "enchantment", "instant", "sorcery", "planeswalker"] }[m[2]] ?? [m[2]];
    if (m[2] !== "multicolored") return { event: "castKind", kinds, scope: { owner: m[1] === "you cast" ? "you" : "opp", another: false } };
  }
  if (/^you cast a creature spell of the chosen type$/.test(condition)) return { event: "castCreature", chosenType: true, scope: { owner: "you", another: false } };
  if (/^you cast a spell of the chosen type$/.test(condition)) return { event: "castSpell", chosenType: true, scope: { owner: "you", another: false } };
  if (/^the beginning of your draw step$/.test(condition)) return { event: "drawStep", scope: { owner: "you", another: false } };
  if (/^you cast a creature spell$/.test(condition)) return { event: "castCreature", scope: { owner: "you", another: false } };
  if (/^you cast a spell$/.test(condition)) return { event: "castSpell", scope: { owner: "you", another: false } };
  if (/^an opponent casts a spell$/.test(condition)) return { event: "castSpell", scope: { owner: "opp", another: false } };
  if (/^an opponent casts a noncreature spell$/.test(condition)) return { event: "castNoncreature", scope: { owner: "opp", another: false } };
  if (/^you cast a noncreature spell$/.test(condition)) return { event: "castNoncreature", scope: { owner: "you", another: false } };
  if (word === "At" && /^the beginning of each upkeep$/.test(condition)) return { event: "upkeep", scope: { owner: "any", another: false } };
  if (word === "At" && condition === "the beginning of your upkeep") return { event: "upkeep", scope: { owner: "you", another: false } };
  if (word === "At" && condition === "the beginning of your end step") return { event: "endStep", scope: { owner: "you", another: false } };
  if (word === "At") {
    // Phasen: Hauptphasen, Kampfbeginn, Endschritt, Versorgung, Ziehschritt – für dich, jeden Spieler oder jeden Gegner
    if ((m = condition.match(/^the beginning of (your|each player's|each opponent's) (precombat |first |second |postcombat )?main phase$/))) {
      const which = { "precombat ": "main1", "first ": "main1", "second ": "main2", "postcombat ": "main2" }[m[2] ?? ""] ?? "each";
      return { event: "mainPhase", mainWhich: which, scope: { owner: { your: "you", "each player's": "any", "each opponent's": "opp" }[m[1]], another: false } };
    }
    if (/^the beginning of each of your main phases$/.test(condition)) return { event: "mainPhase", mainWhich: "each", scope: { owner: "you", another: false } };
    if (/^the beginning of each combat$/.test(condition)) return { event: "beginCombat", scope: { owner: "any", another: false } };
    if (/^the beginning of combat on each opponent's turn$/.test(condition)) return { event: "beginCombat", scope: { owner: "opp", another: false } };
    if ((m = condition.match(/^the beginning of (each player's|each opponent's|the) end step$/))) return { event: "endStep", scope: { owner: m[1] === "each opponent's" ? "opp" : "any", another: false } };
    if ((m = condition.match(/^the beginning of (each player's|each opponent's) upkeep$/))) return { event: "upkeep", scope: { owner: m[1] === "each opponent's" ? "opp" : "any", another: false } };
    if (/^the beginning of your draw step$/.test(condition)) return { event: "drawStep", scope: { owner: "you", another: false } };
  }
  if ((m = condition.match(/^one or more (other )?(.+?) you control attack$/))) {
    const spec = groupSpec(m[2]);
    if (spec && ["creature", "myCreature"].includes(spec.kind)) {
      const filter = { ...spec };
      delete filter.kind;
      return { event: "youAttack", attackerSpec: filter, scope: { owner: "you", another: false } };
    }
  }
  return genericCastEvent(condition) ?? genericSubjectEvent(condition) ?? fanTrigger(condition, { ...COMMON_HELPERS, parseCardFilter });
}

const MANA_HELPERS = {
  parseEffectText: text => parseEffectText(text),
  quantity: text => parseQuantity(text, phrase => parseTargetSpec(phrase)),
  forEach: text => parseForEach(text, phrase => parseTargetSpec(phrase)),
  condition: text => parseCondition(text, phrase => parseTargetSpec(phrase)),
  castFilter: words => genericCastEvent(`you cast ${words}`)?.castFilter ?? null
};

/** „Whenever you cast a <Filter> spell (with mana value N or greater | with {X} in its mana cost)“. */
function genericCastEvent(condition) {
  const m = condition.match(/^(you cast|an opponent casts|a player casts) (?:an? )?(?:(.+?) )?spell( with mana value (\d+)(?: or (greater|less))?| with \{x\} in its mana cost)?$/);
  if (!m) return null;
  const filter = {};
  const words = (m[2] ?? "").replace(/,? (?:or|and\/or) |, /g, " | ").split(" ").filter(Boolean);
  const anyTypes = [];
  const subtypes = [];
  for (const word of words) {
    if (word === "|") continue;
    if (["creature", "artifact", "enchantment", "instant", "sorcery", "planeswalker", "land", "battle"].includes(word)) anyTypes.push(word);
    else if (/^non(creature|artifact|enchantment|land)$/.test(word)) filter.nonTypes = [...(filter.nonTypes ?? []), word.slice(3)];
    else if (word === "multicolored") filter.multicolored = true;
    else if (COLOR_LETTERS[word]) filter.colors = [...(filter.colors ?? []), COLOR_LETTERS[word]];
    else if (word === "colorless") filter.colorless = true;
    else if (word === "legendary") filter.legendary = true;
    else if (word === "historic") filter.historic = true;
    else if (SUBTYPES.has(word)) subtypes.push(word);
    else if (/^non-[a-z]+$/.test(word) && SUBTYPES.has(word.slice(4))) filter.nonSubtypes = [...(filter.nonSubtypes ?? []), word.slice(4)];
    else return null;
  }
  if (words.includes("|") && [anyTypes.length, subtypes.length, filter.colors?.length, filter.nonTypes?.length].filter(Boolean).length > 1) {
    // „a noncreature or Dragon spell“: verschiedenartige Alternativen, jede für sich; mit Zusätzen wird nicht geraten
    const parts = words.join(" ").split(" | ");
    if (m[3] || parts.some(part => part.includes(" "))) return null;
    const single = parts.map(part => genericCastEvent(`${m[1]} a ${part} spell`)?.castFilter);
    return single.every(Boolean) ? { event: "castSpell", castFilter: { anyOf: single }, scope: { owner: m[1] === "you cast" ? "you" : m[1] === "an opponent casts" ? "opp" : "any", another: false } } : null;
  }
  // „artifact creature spell“ ohne „or“: beides zugleich
  if (anyTypes.length) filter[anyTypes.length > 1 && !words.includes("|") ? "allTypes" : "anyTypes"] = anyTypes;
  if (subtypes.length) filter.subtypes = subtypes;
  if (m[4] && !m[5]) Object.assign(filter, { mvMin: Number(m[4]), mvMax: Number(m[4]) });
  else if (m[4]) filter[m[5] === "greater" ? "mvMin" : "mvMax"] = Number(m[4]);
  if (m[3] && /\{x\}/.test(m[3])) filter.hasX = true;
  if (Object.keys(filter).length === 0) return null;
  return { event: "castSpell", castFilter: filter, scope: { owner: m[1] === "you cast" ? "you" : m[1] === "an opponent casts" ? "opp" : "any", another: false } };
}

/**
 * Allgemeiner Dauereffekt „(Other) <Filter> you control get +N/+N and have <Schlüsselwörter>“:
 * der Filter wird wie eine Zielangabe gelesen (Typ, Farbe, Marker, Schlüsselwort …).
 */
function genericStatic(line) {
  const m = line.toLowerCase().replace(/\.$/, "").match(/^(other )?(.+?) (you control|your opponents control)((?: with| without| that) .+?)? (?:(?:get|gets) ([+-]\d+)\/([+-]\d+)(?:,? and (?:have|has) (.+))?|(?:have|has) (.+))$/);
  if (!m) return null;
  const extra = (m[4] ?? "").replace(/ with (\+1\/\+1 )?counters on them$/, (whole, kind) => ` with ${kind ? "a +1/+1 counter" : "a counter"} on it`);
  const spec = parseTargetSpec(`target ${singular(m[2])}${extra}`);
  if (!spec || !["creature", "myCreature"].includes(spec.kind) || spec.ctrl) return null;
  const words = (m[7] ?? m[8] ?? "").split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim()).filter(Boolean);
  if (!words.every(word => KEYWORDS.includes(word))) return null;
  const filter = { ...spec };
  delete filter.kind;
  return { scope: m[3] === "your opponents control" ? "opp" : m[1] ? "youOther" : "you", spec: filter, p: m[5] ? Number(m[5]) : 0, th: m[6] ? Number(m[6]) : 0, grants: words };
}

/**
 * Allgemeine Form „Whenever a/another <Filter> enters|dies|attacks|deals combat damage to a player“:
 * Der Filter wird wie eine Zielangabe gelesen (Farbe, Typ, Schlüsselwort, Marker, Kontrolleur …).
 */
function genericSubjectEvent(condition) {
  const m = condition.match(/^(another|an?|~ or another) (.+?) (enters(?: the battlefield)?(?: under your control)?|dies|attacks|deals combat damage to a player)$/);
  if (!m) return null;
  const phrase = m[2];
  const under = /under your control$/.test(m[3]);
  const spec = parseTargetSpec(`target ${phrase}`);
  if (!spec || !["creature", "myCreature", "permanent", "artifact", "enchantment", "land", "planeswalker"].includes(spec.kind)) return null;
  const creature = ["creature", "myCreature"].includes(spec.kind) || (spec.subtypes && spec.kind === "creature");
  const verb = m[3].split(" ")[0];
  if (!creature && verb !== "enters") return null;
  const event = { enters: creature ? "creatureEnters" : "permanentEnters", dies: "creatureDies", attacks: "creatureAttacks", deals: "creatureDealsCombatDamage" }[verb];
  const owner = under || spec.ctrl === "you" || spec.kind === "myCreature" ? "you" : spec.ctrl === "opp" ? "opp" : "any";
  const filter = { ...spec };
  delete filter.ctrl;
  return { event, scope: { owner, another: m[1] !== "a" && m[1] !== "an" && m[1] !== "~ or another" ? true : false, spec: filter } };
}

// Fähigkeitswörter („Jump —“, „Yes —“, „Battlefront —“) tragen keine Regel: vor Auslösern, Fähigkeiten und Dauereffekten entfernen
const stripPrefix = line =>
  line
    .replace(/^[•*]\s*/, "")
    .replace(/^(?!(?:I|II|III|IV|V|VI)(?:, (?:I|II|III|IV|V|VI))* —)[A-Z][^—.:{]{0,60}[!.]?\s*[—-]\s*(?=(?:When|Whenever|At|Equip|During|As long as|You may|Once during|Creatures|Other|Each|The second|Spells|Equipped|Enchanted)\b|\{[^}]+\}(?:[^:—]*): |~'s )/, "");

/**
 * Zerlegt den Text einer Karte in Zauber-Effekt, Auslöser, aktivierte Fähigkeiten und nicht automatisch behandelbare Hinweise.
 * @returns {{ spell: object|null, triggers: object[], activated: object[], notes: string[] }}
 */
/**
 * Fähigkeit in Anführungszeichen, die ein anderes Permanent verleiht („has "{T}: Add one mana of any color."“):
 * Manafähigkeit, aktivierte Fähigkeiten oder Auslöser – oder `null`, wenn etwas nicht verstanden wird.
 */
function parseGrantedAbility(quoted) {
  const text = quoted.replace(/\bthis (?:creature|land|artifact|permanent|token)\b/gi, "~").replace(/,$/, "").trim();
  const mana = text.match(/^\{T\}: Add (one mana of any color|(?:\{[WUBRGC]\})+)\.?$/i);
  if (mana) return { mana: /any color/i.test(mana[1]) ? [["W", "U", "B", "R", "G"]] : [...mana[1].matchAll(/\{([WUBRGC])\}/gi)].map(x => [x[1].toUpperCase()]), activated: [], triggers: [] };
  const sub = parseCardText({ name: "~", typeLine: "Creature", oracleText: text });
  if (sub.notes.length > 0 || sub.activated.some(ability => ability.unparsed.length > 0) || sub.triggers.some(trigger => trigger.unparsed.length > 0)) return null;
  if (sub.activated.length === 0 && sub.triggers.length === 0) return null;
  return { mana: null, activated: sub.activated, triggers: sub.triggers };
}

/** Ausnahmen einer Kopie samt Fähigkeiten in Anführungszeichen („except it has "Whenever ~ attacks, …"“). */
function copyExceptions(text) {
  return simpleExceptions(text) ?? readExceptions(text, COMMON_HELPERS);
}

function simpleExceptions(text) {
  const quoted = text?.match(/^(.*?)(?:,? and |, )?it has "(.+)"\.?$/i);
  if (!quoted || /power and toughness are each/i.test(quoted[2])) return parseCopyExceptions(text);
  const lend = lendOf(quoted[2]);
  const mods = lend && !lend.ward && !lend.wardLife && !lend.toxic ? parseCopyExceptions(quoted[1].trim()) : null;
  if (!mods) return null;
  mods.kws.push(...lend.kws);
  return { ...mods, lend: { triggers: lend.triggers, activated: lend.activated, ...(lend.manaAbilities ? { manaAbilities: lend.manaAbilities } : {}) } };
}

/** Nennt eine verliehene Fähigkeit in Anführungszeichen die Karte selbst beim Namen (Blazing Torch)? */
let quotesOwnName = false;
const LENDABLE = new Set(["triggers", "activated", "notes", "statics", "ward", "wardLife", "toxic", "selfGrants", "watches", "manaAbilities"]);
/** Verliehene Fähigkeit („ward {2}“, "Whenever ~ attacks, …") als eigenständiges Regelpaket; `null`, wenn etwas daran unverstanden ist. */
function lendOf(text) {
  const clean = text.replace(/\bthis (?:creature|land|artifact|permanent|token|equipment|enchantment|vehicle)\b/gi, "~").replace(/,$/, "").trim();
  const mana = clean.startsWith("{") ? parseGrantedAbility(clean)?.mana : null;
  if (mana) return { kws: [], triggers: [], activated: [], manaAbilities: [{ alts: [mana] }] };
  const sub = parseCardText({ name: "~", typeLine: "Creature", oracleText: clean });
  const extra = Object.keys(sub).filter(key => !LENDABLE.has(key) && sub[key] && !(Array.isArray(sub[key]) && sub[key].length === 0));
  if (extra.length > 0 || sub.notes.length > 0 || sub.statics.length > 0 || sub.activated.some(ability => ability.unparsed.length > 0) || sub.triggers.some(trigger => trigger.unparsed.length > 0)) return null;
  const out = { kws: sub.selfGrants ?? [], triggers: sub.triggers, activated: sub.activated, ...(sub.manaAbilities?.length ? { manaAbilities: sub.manaAbilities } : {}), ...(sub.ward ? { ward: sub.ward } : {}), ...(sub.wardLife ? { wardLife: sub.wardLife } : {}), ...(sub.toxic ? { toxic: sub.toxic } : {}) };
  return out.kws.length + out.triggers.length + out.activated.length > 0 || out.manaAbilities || out.ward || out.wardLife || out.toxic ? out : null;
}

/** „When ~ dies, it deals damage equal to its power to target creature“: „its“ vor jedem Ziel meint die Karte selbst. */
function ownStats(text) {
  const at = text.search(/\b(?:target|that (?:creature|card|permanent|spell|player)|sacrifice an?|create|exile|reveal|card|another|each)\b/i);
  const head = at === -1 ? text : text.slice(0, at);
  return head.replace(/\bits (power|toughness|mana value)\b/g, "~'s $1") + (at === -1 ? "" : text.slice(at));
}

/** Alle Ereignisse (auch in verliehenen oder verschachtelten Fähigkeiten), auf die diese Karte achtet: Die Engine meldet nur Benötigtes. */
function watchesOf(value, found = new Set()) {
  if (Array.isArray(value)) for (const item of value) watchesOf(item, found);
  else if (value && typeof value === "object") {
    if (typeof value.event === "string") found.add(value.event);
    for (const key of Object.keys(value)) if (value[key] && typeof value[key] === "object") watchesOf(value[key], found);
  }
  return [...found];
}

/** Overload wird nur für Zauber mit genau einem Ziel automatisiert (aus „target“ wird „each“); sonst bleibt es ein Hinweis. */
/** Würfeltabellen in Anzeigetexten wieder lesbar machen. */
function readable(value) {
  if (typeof value === "string") return value.includes("⟦") ? unfoldTables(value) : value;
  if (Array.isArray(value)) return value.map(readable);
  return value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, readable(item)])) : value;
}
/** Wirkungen, nach denen „it“ eine andere Karte meint (Spielstein, übernommene oder geholte Karte, Gastgeber). */
const OTHER_IT = /"type":"(?:token|tokenX|namedToken|copyOf|control|gainControl|reanimate|manifest|manifestDread|amass|zonePick|lookTake|search|withCard|attach|equipSelf)"/;
const markSelf = value => Array.isArray(value) ? value.map(markSelf) : value && typeof value === "object" ? Object.fromEntries(Object.entries({ ...value, ...(value.type === "countersLast" && value.fallbackT === undefined ? { orSelf: true } : {}) }).map(([key, item]) => [key, markSelf(item)])) : value;

function checkOverload(parsed) {
  const result = /\u27e6/.test(JSON.stringify([parsed.spell, parsed.triggers, parsed.activated, parsed.notes])) ? readable(parsed) : parsed;
  // Dauerwirkungen aus dem Friedhof („As long as ~ is in your graveyard, …“) gibt es noch nicht
  for (const [key, list] of Object.entries(result)) {
    if (!Array.isArray(list) || ["triggers", "activated", "notes"].includes(key) || !JSON.stringify(list).includes('"selfInGrave"')) continue;
    result[key] = list.filter(item => !JSON.stringify(item).includes('"selfInGrave"'));
    result.notes.push("Wirkt aus dem Friedhof (von Hand)");
  }
  // „if ~ is tapped, put a storage counter on it“: ohne andere Karte im Satz ist „it“ die Quelle selbst
  for (const ability of [...result.triggers, ...result.activated]) {
    const json = JSON.stringify(ability.effects ?? []);
    if (json.includes('"countersLast"') && /~/.test(ability.text ?? "") && !OTHER_IT.test(json)) ability.effects = markSelf(ability.effects);
  }
  // „return ~ from your graveyard …“, „if ~ is in your graveyard“: Auslöser wirkt, während die Karte im Friedhof liegt
  for (const trigger of result.triggers) {
    if (["dies", "etb", "etbOrAttacks"].includes(trigger.event) || trigger.sub?.self || trigger.sub?.host) continue;
    const both = JSON.stringify(trigger).includes('"graveOrPlay"');
    if (!both && !/"returnSelfFromGy"|"selfInGrave"/.test(JSON.stringify(trigger))) continue;
    trigger.zone = both ? "both" : "graveyard";
    result.graveWatch = true;
  }
  const watches = watchesOf(result);
  if (watches.length > 0) result.watches = watches;
  if (result.splice && result.spell && !result.spell.modes && result.spell.unparsed.length === 0) {
    const { specs, summary } = result.spell;
    result.activated.push({
      index: result.activated.length, text: "Splice", zone: "hand", special: true, sorcery: false, specs, unparsed: [], cost: { mana: result.splice.mana, tap: false, sacrifice: false },
      activateIf: { kind: "spliceable", onto: result.splice.onto }, effects: [{ type: "splice" }], summary: `Splice ${result.splice.mana}: dem eigenen Zauber auf dem Stapel hinzufügen – ${summary}`
    });
  } else if (result.splice) result.notes.push("Splice");
  // Tribut wird vor den übrigen Auslösern entschieden: zuletzt auf den Stapel
  const isTribute = trigger => trigger.effects?.[0]?.type === "tribute";
  if (result.triggers.some(isTribute)) result.triggers = [...result.triggers.filter(trigger => !isTribute(trigger)), ...result.triggers.filter(isTribute)];
  if (result.overload && !(result.spell && !result.spell.modes && result.spell.specs.length === 1 && !result.spell.specs[0].optional && result.spell.unparsed.length === 0)) {
    result.notes.push(`Overload ${result.overload}`);
    delete result.overload;
  }
  return result;
}

export function parseCardText({ name, typeLine, oracleText }) {
  const versions = [stagedCard, backupCard, curseCard, cardVersions].reduce((found, read) => found ?? read({ name, typeLine, oracleText }, parseCardText, COMMON_HELPERS), null);
  if (versions) return versions;
  const types = typesOf(typeLine);
  // „Power-up — {6}{G}: …“: nur einmal aktivierbar, und günstiger im Zug des Eintritts (steht nur im Erinnerungstext)
  const exhausts = new Set([...String(oracleText ?? "").matchAll(/^Exhaust — ([^:\n]+):/gm)].map(match => match[1]));
  const powerUps = new Set([...String(oracleText ?? "").matchAll(/^Power-up — ([^:\n]+):/gm)].map(match => match[1]));
  let rawLines = foldTables(normalizeText(oracleText, name, /\bLegendary\b/.test(typeLine ?? "")).map(line => waveRewrite(mechRewrite(line))));
  // Raumschiffe: Zeilen „N+ | …“ gehören zu Ladungsstufen; sie werden getrennt ausgewertet und mit Schwelle versehen.
  const tiers = [];
  let stationAt = null;
  if (rawLines.some(line => /^station$/i.test(line))) {
    const keep = [];
    let current = null;
    for (const line of rawLines) {
      const tier = line.match(/^(\d+)\+ \| (.*)$/);
      if (tier) {
        current = { n: Number(tier[1]), lines: [tier[2]] };
        tiers.push(current);
      } else if (current) current.lines.push(line);
      else keep.push(line);
    }
    rawLines = keep;
    stationAt = Number(/artifact creature at (\d+)\+/i.exec(String(oracleText))?.[1]) || (tiers.length > 0 ? tiers[tiers.length - 1].n : null);
  }
  // Modale Auslöser: „When ~ enters, choose one —“ mit Aufzählung (• …); ohne Aufzählung bleibt die Zeile unverändert.
  const chapterModals = [];
  const modalTriggers = [];
  const castTriggers = [];
  if (/Instant|Sorcery/.test(typeLine ?? "")) {
    // „When you cast ~, …“ auf Spontan- und Hexereizaubern: eigener Auslöser neben dem Zaubertext
    for (const line of rawLines.filter(item => /^When you cast ~, /.test(item))) {
      const sub = parseCardText({ name: "~", typeLine: "Creature", oracleText: line });
      if (sub.triggers.length === 0 || sub.triggers.some(trigger => trigger.unparsed.length > 0)) continue;
      rawLines = rawLines.filter(item => item !== line);
      castTriggers.push(...sub.triggers);
    }
  }
  if (!/Instant|Sorcery/.test(typeLine ?? "")) {
    const keep = [];
    // „Landfall — Whenever …, choose one —“: Fähigkeitswort vor dem Auslöser weglassen
    rawLines = rawLines.map(line => (/, choose .+\u2014\s*$/i.test(line) ? line.replace(/^[A-Z][A-Za-z' -]{2,30} \u2014 (?=(?:When|Whenever|At) )/, "") : line));
    for (let i = 0; i < rawLines.length; i += 1) {
      // Aktivierte Fähigkeit mit Modi („{T}: Choose one — • A • B“): je Modus eine eigene Fähigkeit mit denselben Kosten
      const costHeader = rawLines[i].match(/^([^:]+): choose one\s*[\u2014-]\s*$/i);
      if (costHeader && !/^(when|whenever|at) /i.test(rawLines[i])) {
        const modeLines = [];
        while (i + 1 < rawLines.length && /^[•*]\s*/.test(rawLines[i + 1])) modeLines.push(rawLines[(i += 1)].replace(/^[•*]\s*/, ""));
        if (modeLines.length >= 2) {
          for (const mode of modeLines) keep.push(`${costHeader[1]}: ${mode}`);
          continue;
        }
        i -= modeLines.length;
      }
      const freeHeader = rawLines[i].match(/^(When|Whenever|At) (.+), choose (one or more|up to one|up to two|one or both|any number)\s*[\u2014-]\s*$/i);
      if (freeHeader) {
        const modes = [];
        while (i + 1 < rawLines.length && /^[•*]\s*/.test(rawLines[i + 1])) modes.push(rawLines[(i += 1)].replace(/^[•*]\s*/, "").replace(/^[A-Z][A-Za-z' ,-]{2,40} \u2014 /, ""));
        if (modes.length >= 2) {
          const [min, max] = { "one or more": [1, modes.length], "up to one": [0, 1], "up to two": [0, 2], "one or both": [1, 2], "any number": [0, modes.length] }[freeHeader[3].toLowerCase()];
          modalTriggers.push({ word: freeHeader[1], condition: freeHeader[2].toLowerCase(), modes, line: rawLines[i - modes.length], pick: 1, range: [min, max] });
          continue;
        }
        i -= modes.length;
      }
      const fresh = / that hasn't been chosen this turn(?=\s*[\u2014-]\s*$)/i.test(rawLines[i]);
      const header = rawLines[i].replace(/ that hasn't been chosen this turn(?=\s*[\u2014-]\s*$)/i, "").match(/^(When|Whenever|At) (.+), choose (one|two)( at random)?\s*[\u2014-]\s*$/i);
      if (header) {
        const modes = [];
        while (i + 1 < rawLines.length && /^[•*]\s*/.test(rawLines[i + 1])) modes.push(rawLines[(i += 1)].replace(/^[•*]\s*/, ""));
        if (modes.length >= 2) {
          modalTriggers.push({ word: header[1], condition: header[2].toLowerCase(), modes, line: rawLines[i - modes.length], pick: header[3].toLowerCase() === "two" ? 2 : 1, ...(fresh ? { fresh: true } : {}), ...(header[4] ? { random: true } : {}) });
          continue;
        }
        i -= modes.length;
      }
      const commanderHeader = rawLines[i].match(/^(When|Whenever|At) (.+), choose one\. if you control a commander[^.]*, you may choose both instead\.?$/i);
      if (commanderHeader) {
        const modes = [];
        while (i + 1 < rawLines.length && /^[•*]\s*/.test(rawLines[i + 1])) modes.push(rawLines[(i += 1)].replace(/^[•*]\s*/, ""));
        if (modes.length === 2) {
          modalTriggers.push({ word: commanderHeader[1], condition: commanderHeader[2].toLowerCase(), modes, line: rawLines[i - 2], pick: 1, commanderPick: 2 });
          continue;
        }
        i -= modes.length;
      }
      // Saga-Kapitel mit Zufallsmodus: „I, II, III — Choose one at random —“
      const chapterModes = rawLines[i].match(/^((?:I|II|III|IV|V|VI)(?:, (?:I|II|III|IV|V|VI))*) \u2014 choose one( at random)?\s*[\u2014-]\s*$/i);
      if (chapterModes) {
        const modes = [];
        while (i + 1 < rawLines.length && /^[•*]\s*/.test(rawLines[i + 1])) modes.push(rawLines[(i += 1)].replace(/^[•*]\s*/, "").replace(/^[A-Z][A-Za-z' ]{2,30}! \u2014 /, ""));
        if (modes.length >= 2) {
          chapterModals.push({ chapters: chapterModes[1].split(", "), modes, line: rawLines[i - modes.length], random: Boolean(chapterModes[2]) });
          continue;
        }
        i -= modes.length;
      }
      keep.push(rawLines[i]);
    }
    rawLines = keep;
  }
  if (name !== "~") quotesOwnName = Boolean(name) && [...String(oracleText ?? "").matchAll(/"([^"]*)"/g)].some(([, quoted]) => quoted.includes(name) || (name.includes(",") && quoted.includes(name.split(",")[0])));
  const result = { spell: null, triggers: [], activated: [], notes: [], statics: [], flashback: null, cycling: null, entersTapped: false, entersTappedUnless: null, shock: null, reveal: null };
  result.triggers.push(...castTriggers);

  // „{T}: Add … When you next cast a creature spell this turn, that creature enters with two additional +1/+1 counters on it.“
  for (const line of rawLines) {
    const rider = line.match(/\{T\}: Add .+\. When you next cast a creature spell this turn, that creature enters with (an|two|three) additional \+1\/\+1 counters? on it\.?$/i);
    if (rider) result.manaRider = { creatureCounters: COUNT_WORD[rider[1].toLowerCase()] ?? 1 };
  }

  // Cycling (Abwerfen aus der Hand gegen Mana: eine Karte ziehen oder nach Land suchen)
  for (const line of rawLines) {
    const cycling = line.match(/^(basic land|land|plains|island|swamp|mountain|forest)?cycling (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    const typed = cycling ? null : line.match(/^([A-Z][a-z]+)cycling (\{[^}]+\}(?:\{[^}]+\})*)$/);
    if (typed) {
      const found = parseEffectText(`Search your library for a ${typed[1].charAt(0).toUpperCase()}${typed[1].slice(1)} card, reveal it, put it into your hand, then shuffle.`);
      if (found.unparsed.length === 0) result.cycling = { cost: typed[2], search: typed[1].toLowerCase(), effects: found.effects };
    }
    if (cycling) result.cycling = { cost: cycling[2], search: cycling[1] ? cycling[1].toLowerCase() : null };
  }
  // Sunburst legt nur auf Kreaturen +1/+1-Marken, sonst Ladungsmarken
  if (!types.creature) rawLines = rawLines.map(line => (/^sunburst\b/i.test(line) ? "~ enters with a charge counter on it for each color of mana spent to cast it." : line));
  if (!types.instant && !types.sorcery) rawLines = rawLines.flatMap(splitKeywords).flatMap(splitEvents).map(line => line.replace(/^~ has ([a-z ]+) during your turn\.?$/i, "During your turn, ~ has $1."));
  rawLines = expandKeywords(rawLines, result);
  // „Whenever you cast an Aura, Equipment, or Vehicle spell, …“: Aufzählung ohne Kommas, damit die Bedingung ganz bleibt
  rawLines = rawLines.map(line => line.replace(/^(whenever (?:you cast|an opponent casts|a player casts) an? )((?:[a-z]+, )+or [a-z]+)(?= spell)/i, (all, head, list) => head + list.replace(/, or |, /g, " or ")));
  const lines = rawLines
    .filter(line => !/^(basic land|land|plains|island|swamp|mountain|forest)?cycling \{/i.test(line) && !(result.cycling?.effects && /^[A-Z][a-z]+cycling (?:\{[^}]+\})+$/.test(line)))
    .map(stripPrefix)
    // „Artifact creatures you control have menace and "Whenever …"“: Schlüsselwort und verliehene Fähigkeit getrennt
    .flatMap(line => {
      const both = line.match(/^((?:other )?[a-z ]+? you control) have ([a-z]+) and (".+")\.?$/i);
      return both && KEYWORDS.includes(both[2].toLowerCase()) ? [`${both[1]} have ${both[2]}.`, `${both[1]} have ${both[3]}.`] : [line];
    });

  if (types.instant || types.sorcery) {
    // Modale Zauber: „Choose one —“ mit Aufzählung; der Spieler wählt beim Wirken einen Modus.
    const modeLines = rawLines.filter(line => /^[•*]\s*/.test(line)).map(line => line.replace(/^[•*]\s*/, ""));
    // Tiered: jeder Modus hat eigene Zusatzkosten („• Cross-Slash — {0} — Destroy target tapped creature.“)
    if (rawLines.some(line => /^tiered\b/i.test(line)) && modeLines.length >= 2) {
      const tiers = modeLines.map(text => text.match(/^([^—]+?) — ((?:\{[^}]+\})+) — (.+)$/));
      if (tiers.every(Boolean)) {
        const modes = tiers.map(tier => ({ label: `${tier[1]} (${tier[2]}): ${tier[3]}`, extraCost: tier[2] === "{0}" ? "" : tier[2], ...parseEffectText(tier[3]) }));
        result.spell = { effects: [], specs: [], unparsed: [], modes };
        return checkOverload(result);
      }
    }
    const header = rawLines.find(line => /^(?:choose (one|two|three|one or more|one or both|any number)(?: at random)?(?:\s*[—-]|\.)|spree$)/i.test(line));
    // Spree: „+ {2} — Effekt“, jeder gewählte Modus kostet extra
    const spree = /^spree$/i.test(header ?? "") ? rawLines.map(line => line.match(/^\+ ((?:\{[^}]+\})+) — (.+)$/)).filter(Boolean) : null;
    if (header && (spree ?? modeLines).length >= 2) {
      const modes = spree ? spree.map(([, cost, text]) => ({ label: `${cost} — ${text}`, extraCost: cost, ...parseEffectText(text) })) : modeLines.map(text => ({ label: text, ...parseEffectText(text) }));
      const word = spree ? "one or more" : header.toLowerCase().match(/^choose (one or more|one or both|any number|one|two|three)/)[1];
      // Alle übrigen Zeilen (Zusatzkosten, Convoke, Flashback, Entwine …) gelten für den ganzen Zauber
      const others = rawLines.filter(line => line !== header && !/^[•*+]\s*/.test(line));
      const around = {};
      for (const line of others) {
        const extra = line.match(/^(escalate|entwine) ((?:\{[^}]+\})+)$/i);
        if (extra) {
          around[extra[1].toLowerCase()] = extra[2];
          continue;
        }
        const sub = parseCardText({ name: "~", typeLine, oracleText: line });
        const { spell, triggers, activated, notes, statics, ...rest } = sub;
        const lost = [...notes, ...triggers.map(item => item.text), ...activated.map(item => item.text), ...statics.map(() => line), ...(spell?.unparsed ?? [])];
        if (lost.length === 0 && spell?.effects?.length) for (const mode of modes) mode.effects.push(...(spell.specs.length === 0 ? spell.effects : lost.push(line) && []));
        for (const ability of activated.filter(item => item.zone && item.unparsed.length === 0)) {
          result.activated.push({ ...ability, index: result.activated.length });
          lost.splice(lost.indexOf(ability.text), 1);
        }
        if (lost.length > 0) (around.open ??= []).push(...new Set(lost));
        for (const [key, value] of Object.entries(rest)) if (value !== null && value !== undefined && value !== false && !(Array.isArray(value) && value.length === 0)) result[key] = Array.isArray(value) && Array.isArray(result[key]) ? [...result[key], ...value] : value;
      }
      const count = { one: [1, 1], two: [2, 2], three: [3, 3], "one or more": [1, modes.length], "one or both": [1, 2], "any number": [0, modes.length] }[word];
      if (around.entwine) count[1] = modes.length;
      if (/if this spell was kicked, choose/i.test(header)) (around.open ??= []).push(header); // Moduszahl hängt am Kicker: noch von Hand
      const commanderBoth = /if you control a commander[^.]*, you may choose both instead/i.test(header);
      if (/^choose one at random/i.test(header)) {
        // Zufallsmodus: nur ohne Ziele automatisiert (Ziele würden erst nach dem Zufall gewählt)
        if (modes.some(mode => mode.specs.length > 0)) result.spell = { effects: [], specs: [], unparsed: [rawLines.join(" ")] };
        else result.spell = { effects: [], specs: [], unparsed: [], modes, randomMode: true };
        return checkOverload(result);
      }
      result.spell = { effects: [], specs: [], unparsed: around.open ?? [], modes, ...(around.escalate ? { escalate: around.escalate } : {}), ...(around.entwine ? { entwine: around.entwine } : {}), ...(count[1] > 1 || commanderBoth ? { modeCount: { min: count[0], max: count[1], ...(commanderBoth ? { commanderMax: 2 } : {}) } } : {}) };
      return checkOverload(result);
    }
    const body = [];
    for (const line of lines) {
      const kickerLine = line.match(/^(multi)?kicker (\{[^}]+\}(?:\{[^}]+\})*)$/i);
      if (kickerLine) {
        result.kicker = kickerLine[2];
        if (kickerLine[1]) result.multikicker = true;
        continue;
      }
      // „As an additional cost to cast this spell, discard a card or pay 3 life.“
      const discardOrLife = line.match(/^as an additional cost to cast ~, discard a card or pay (\d+) life\.?$/i);
      if (discardOrLife) {
        result.additionalCost = [{ kind: "discard", n: 1, orLife: Number(discardOrLife[1]) }];
        continue;
      }
      if (isKeywordLine(line)) continue;
      // Fähigkeiten aus Hand oder Friedhof (Reinforce, Transmute, „{2}, Exile ~ from your graveyard: …“)
      if (/^[^".]*\b(?:Discard ~|Exile ~ from your graveyard|Exile ~ from your hand): /i.test(line)) {
        const away = parseCardText({ name: "~", typeLine: "Artifact", oracleText: line });
        if (away.activated.length === 1 && away.notes.length === 0) {
          result.activated.push({ ...away.activated[0], index: result.activated.length });
          continue;
        }
      }
      const condCostSpell = line.match(/^~ costs \{(\d+)\} less to cast if (.+?)\.?$/i);
      if (condCostSpell) {
        const cond = parseCondition(condCostSpell[2], phrase => parseTargetSpec(phrase));
        if (cond) {
          result.condCost = { amount: Number(condCostSpell[1]), cond };
          continue;
        }
      }
      if (stapleCost(line, result, COMMON_HELPERS)) continue;
      if (copyKeyword(line, result, COMMON_HELPERS) || mechSpellLine(line, result, COMMON_HELPERS)) continue;
      if (costLine(line, result, COMMON_HELPERS, { spell: true }) || discountLine(line, result, COMMON_HELPERS, { spell: true }) || limitLine(line, result, COMMON_HELPERS, { spell: true })) continue;
      if (/^rebound$/i.test(line)) {
        result.rebound = true;
        continue;
      }
      const reduceForEach = line.match(/^(?:[A-Z][A-Za-z' ]{2,30} — )?~ costs \{(\d+)\} less to cast for each (.+?)\.?$/);
      const reduceForEachQ = reduceForEach && !/^(creature|land|artifact) on the battlefield$/i.test(reduceForEach[2]) ? parseForEach(reduceForEach[2], phrase => parseTargetSpec(phrase)) : null;
      if (reduceForEachQ) {
        result.costReductionQ = { amount: Number(reduceForEach[1]), q: reduceForEachQ };
        continue;
      }
      const reduce = line.match(/^~ costs \{(\d+)\} less to cast for each (creature|land|artifact) on the battlefield\.?$/i);
      if (reduce) {
        result.costReduction = { amount: Number(reduce[1]), per: reduce[2].toLowerCase() };
        continue;
      }
      if (/^convoke$/i.test(line)) {
        result.convoke = true;
        continue;
      }
      if (/^~ can't be countered\.?$/i.test(line)) {
        result.uncounterable = true;
        continue;
      }
      const spellMadness = line.match(/^madness\s*[\u2014-]?\s*(\{[^}]+\}(?:\{[^}]+\})*)\.?$/i);
      if (spellMadness) {
        result.madness = { cost: spellMadness[1].replace(/\{X\}/gi, ""), life: 0, hasX: /\{X\}/i.test(spellMadness[1]) };
        continue;
      }
      if (/^when you cycle ~, /i.test(line)) {
        const inner = parseEffectText(line.replace(/^when you cycle ~, /i, ""));
        if (inner.unparsed.length === 0) {
          result.triggers.push({ event: "cycled", text: line, ...inner });
          continue;
        }
      }
      if (/^storm$/i.test(line)) {
        result.storm = true;
        continue;
      }
      if (/^if you control a commander, you may cast ~ without paying its mana cost\.?$/i.test(line)) {
        result.freeWithCommander = true;
        continue;
      }
      if (/^delve$/i.test(line)) {
        result.delve = true;
        continue;
      }
      const affinity = line.match(/^affinity for ([a-z]+)$/i);
      if (affinity) {
        result.costReduction = { amount: 1, per: affinity[1].toLowerCase().replace(/s$/, ""), mine: true };
        continue;
      }
      // „If you control a Swamp, you may pay 4 life rather than pay ~'s mana cost“ (Spontanzauber/Hexereien)
      const altLifeSpell = line.match(/^if (.+?), you may pay (\d+) life rather than pay ~'s mana cost\.?$/i);
      const altLifeCond = altLifeSpell ? parseCondition(altLifeSpell[1], phrase => parseTargetSpec(phrase)) : null;
      if (altLifeCond) {
        result.altLife = { life: Number(altLifeSpell[2]), cond: altLifeCond };
        continue;
      }
      const kicker = line.match(/^kicker (\{[^}]+\}(?:\{[^}]+\})*)$/i);
      if (kicker) {
        result.kicker = kicker[1];
        continue;
      }
      const overload = line.match(/^overload (\{[^}]+\}(?:\{[^}]+\})*)$/i);
      if (overload) {
        result.overload = overload[1];
        continue;
      }
      if (/^devoid$/i.test(line)) {
        result.devoid = true;
        continue;
      }
      if (/^changeling$/i.test(line)) {
        result.changeling = true;
        continue;
      }
      if (/^(?:prowl|freerunning|web-slinging) \{|rather than pay ~'s mana cost\b/i.test(line) && rareLine(line, result, COMMON_HELPERS)) continue;
      const foretell = line.match(/^foretell (\{[^}]+\}(?:\{[^}]+\})*)$/i);
      if (foretell) {
        result.foretell = foretell[1];
        continue;
      }
      const additional = line.match(/^as an additional cost to cast ~, (sacrifice|discard) (a|an|one|two|three) (creature|artifact|land|enchantment|nonland permanent|permanent|card)s?\.?$/i);
      if (additional) {
        const kind = additional[1].toLowerCase();
        const what = additional[3].toLowerCase() === "nonland permanent" ? "nonland" : additional[3].toLowerCase();
        result.additionalCost = [{ kind, n: COUNT_WORD[additional[2].toLowerCase()] ?? 1, ...(kind === "sacrifice" ? { what } : {}) }];
        continue;
      }
      const groupCost = line.match(/^as an additional cost to cast ~, sacrifice (a|an|one|two|three) (.+?)\.?$/i);
      const groupCostSpec = groupCost ? groupSpec(groupCost[2].toLowerCase()) : null;
      if (groupCostSpec && !/target/.test(groupCost[2])) {
        result.additionalCost = [{ kind: "sacrifice", n: COUNT_WORD[groupCost[1].toLowerCase()] ?? 1, what: "permanent", spec: groupCostSpec }];
        continue;
      }
      const lifeCost = line.match(/^as an additional cost to cast ~, pay (\d+|x) life\.?$/i);
      if (lifeCost) {
        result.additionalCost = [{ kind: "life", n: /x/i.test(lifeCost[1]) ? "X" : Number(lifeCost[1]) }];
        continue;
      }
      const flash = line.match(/^flashback (\{[^}]+\}(?:\{[^}]+\})*)$/i);
      if (flash) result.flashback = flash[1];
      if (/^(kicker|flashback|buyback|cycling|entwine|escape|replicate|overload|convoke|affinity|storm|cascade)\b/i.test(line)) result.notes.push(line);
      else if (/^if ~ would be put into a graveyard from anywhere/i.test(line) && replaceLine(line, result, COMMON_HELPERS)) continue; // Nexus of Fate
      else if (/^ascend\.?$/i.test(line)) result.ascendNow = true; // gilt beim Verrechnen
      else body.push(line);
    }
    if (body.some(line => /^choose up to|\bchoose (?:one|two)\b/i.test(line.replace(/^choose two target creature cards in your graveyard\./i, "")))) {
      result.spell = { effects: [], specs: [], unparsed: [body.join(" ")] };
    } else {
      result.spell = parseEffectText(body.join(" "));
      markKicked(result.spell);
    }
    return checkOverload(result);
  }

  for (const line of lines) {
    const early = fanEarly(line, result, { ...COMMON_HELPERS, parseAbilityCost });
    if (early) {
      if (Array.isArray(early)) lines.push(...early);
      continue;
    }
    // Schutz („Protection from red and from white“) – nur Farben werden automatisch beachtet.
    const protection = line.match(/^protection from ([a-z0-9, ]+)$/i);
    if (protection) {
      const names = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
      const words = protection[1].toLowerCase().replace(/^each color$/, "white, blue, black, red, green").split(/,| and from | and |from /).map(word => word.trim()).filter(Boolean);
      const colors = words.map(word => names[word]).filter(Boolean);
      const others = words.filter(word => !names[word]).map(word => protectionRule(word, COMMON_HELPERS));
      if (words.length > 0 && others.every(Boolean)) {
        if (colors.length > 0) result.protection = [...new Set([...(result.protection ?? []), ...colors])];
        if (others.length > 0) result.protectFrom = [...(result.protectFrom ?? []), ...others];
      } else result.notes.push(line);
      continue;
    }
    // Ward: zusätzliche Mana-Kosten, wenn ein Gegner die Karte als Ziel wählt.
    const ward = line.match(/^ward (\{[^}]+\}(?:\{[^}]+\})*|\d+)$/i);
    if (ward) {
      result.ward = /^\d+$/.test(ward[1]) ? `{${ward[1]}}` : ward[1];
      continue;
    }
    const chooseColor = line.match(/^as ~ enters( the battlefield)?, choose a color(?: other than ([a-z]+))?\.?$/i);
    if (chooseColor) {
      result.chooseColor = { except: chooseColor[2] ? COLOR_LETTERS[chooseColor[2].toLowerCase()] ?? null : null };
      continue;
    }
    // Gefärbte Boni („White creatures get +1/+1“), Typ-Boni („Other artifact creatures you control get +1/+1“), Angriffssteuer, dynamische Werte
    const coloredAnthem = line.match(/^(white|blue|black|red|green) creatures (you control )?get ([+-]\d+)\/([+-]\d+)\.?$/i);
    if (coloredAnthem) {
      result.statics.push({ scope: coloredAnthem[2] ? "you" : "all", colors: [COLOR_LETTERS[coloredAnthem[1].toLowerCase()]], p: Number(coloredAnthem[3]), th: Number(coloredAnthem[4]), grants: [] });
      continue;
    }
    const tax = line.match(/^creatures can't attack you unless their controller pays \{(\d+)\} for each creature they control that's attacking you\.?$/i);
    if (tax) {
      result.attackTax = Number(tax[1]);
      continue;
    }
    const dynamic = line.match(/^~'s power and toughness are each equal to (twice )?the number of (other )?(artifacts|creatures|lands|creature cards|cards) (you control|in your graveyard|in your hand)\.?$/i);
    if (dynamic) {
      const kind = dynamic[3].toLowerCase().replace(/s$/, "");
      const where = dynamic[4].toLowerCase();
      result.dynamicPT = { per: `${dynamic[2] ? "other " : ""}${kind} ${where}`.replace(/^other (card|creature card) in/, "$1 in"), mult: dynamic[1] ? 2 : 1 };
      continue;
    }
    if (/^if you control a commander, you may cast ~ without paying its mana cost\.?$/i.test(line)) {
      result.freeWithCommander = true;
      continue;
    }
    const unblockable = line.match(/^equipped creature can't be blocked(?: and has ([a-z, ]+))?\.?$/i);
    if (unblockable) {
      const grants = ["unblockable", ...(unblockable[1] ?? "").split(/,| and /).map(word => word.trim().toLowerCase()).filter(word => KEYWORDS.includes(word))];
      result.attach = { p: result.attach?.p ?? 0, th: result.attach?.th ?? 0, grants: [...(result.attach?.grants ?? []), ...grants] };
      continue;
    }
    const typedKw = line.match(/^(other )?(?!(?:other|tapped|untapped|attacking|blocking|white|blue|black|red|green|nontoken|token|multicolored|colorless)\b)(artifact|historic|legendary|[a-z]+s and [a-z]+s|[a-z]+) creatures you control have ([a-z, ]+?)(?:,? and ward \{\d+\})?\.?$/i) ?? line.match(/^(other )?([A-Za-z]+s and [A-Za-z]+s|[A-Z][a-z]+s) you control have ([a-z, ]+?)\.?$/);
    if (typedKw && !/^creatures?$/i.test(typedKw[2])) {
      const grants = typedKw[3].split(/,| and /).map(word => word.trim().toLowerCase()).filter(Boolean);
      if (grants.length > 0 && grants.every(word => KEYWORDS.includes(word))) {
        const word = typedKw[2].toLowerCase();
        const anyOf = word === "historic" ? ["artifact", "legendary"] : word.includes(" and ") ? word.split(" and ").map(item => item.replace(/s$/, "")) : [word.replace(/s$/, "")];
        result.statics.push({ scope: typedKw[1] ? "youOther" : "you", anyOf, p: 0, th: 0, grants });
        continue;
      }
    }
    // „<Gruppe> you control have "{T}: …"“ / „Each <Filter> you control has "…"“: verliehene aktivierte bzw. Manafähigkeit
    const groupHas = line.match(/^(?:each )?(.+?) you control (?:have|has) "(.+)"\.?$/i);
    const groupFilter = groupHas ? groupSpec(`${groupHas[1].toLowerCase()} you control`) ?? groupSpec(`${groupHas[1].toLowerCase().replace(/ creatures?$/, "")} you control`) : null;
    const groupGrant = groupFilter ? parseGrantedAbility(groupHas[2]) : null;
    if (groupGrant && groupGrant.triggers.length === 0) {
      const filter = { ...groupFilter };
      delete filter.ctrl;
      result.grantedAbilities = [...(result.grantedAbilities ?? []), { spec: filter, activated: groupGrant.activated, mana: groupGrant.mana }];
      continue;
    }
    const grantedTrigger = line.match(/^(artifact creatures|creatures|commanders|[a-z]+s) you control have "(.+)"\.?$/i);
    if (grantedTrigger) {
      const sub = parseCardText({ name: "~", typeLine: "Creature", oracleText: grantedTrigger[2].replace(/\bthis creature\b/gi, "~") });
      if (sub.triggers.length > 0 && sub.notes.length === 0 && sub.triggers.every(trigger => trigger.unparsed.length === 0)) {
        const word = grantedTrigger[1].toLowerCase();
        result.grantedTriggers = [...(result.grantedTriggers ?? []), ...sub.triggers.map(trigger => ({ what: word === "artifact creatures" ? "artifact" : word === "creatures" ? "creature" : word === "commanders" ? "commander" : singular(word), trigger }))];
        continue;
      }
    }
    const haveKw = line.match(/^(other )?creatures you control have ([a-z, ]+)\.?$/i);
    if (haveKw) {
      const grants = haveKw[2].split(/,\s*(?:and )?| and /).map(word => word.trim().toLowerCase()).filter(Boolean);
      if (grants.length > 0 && grants.every(word => KEYWORDS.includes(word))) {
        result.statics.push({ scope: haveKw[1] ? "youOther" : "you", p: 0, th: 0, grants });
        continue;
      }
    }
    const costModPair = line.match(/^([A-Z][a-z]+) spells and ([A-Z][a-z]+) spells you cast cost \{(\d+)\} less to cast\.?$/);
    if (costModPair) {
      result.costMod = { amount: Number(costModPair[3]), what: costModPair[1].toLowerCase(), anyOf: [costModPair[1].toLowerCase(), costModPair[2].toLowerCase()] };
      continue;
    }
    const costMod = line.match(/^(creature|artifact|enchantment|noncreature|instant and sorcery|instant|sorcery|[A-Z][a-z]+) spells you cast cost \{(\d+)\} less to cast\.?$/i);
    if (costMod) {
      result.costMod = { amount: Number(costMod[2]), what: costMod[1].toLowerCase() };
      continue;
    }
    if (/^lands you control have "\{t\}: add one mana of any color\."$/i.test(line)) {
      result.landsAnyColor = true;
      continue;
    }
    const manaCond = line.match(/^\{T\}: Add .+\. Activate only if you control (an artifact|a creature with power 4 or greater)\.?$/i);
    if (manaCond) {
      result.manaCond = manaCond[1].startsWith("an artifact") ? { type: "artifact" } : { type: "bigCreature" };
      continue;
    }
    const entersCounters = line.match(/^~ enters with (a|an|one|two|three|four|five|\d+|x) ([a-z]+|[+-]1\/[+-]1) counters? on it\.?$/i);
    if (entersCounters) {
      result.entersWithCounters = { n: /^x$/i.test(entersCounters[1]) ? "X" : /^\d+$/.test(entersCounters[1]) ? Number(entersCounters[1]) : (COUNT_WORD[entersCounters[1].toLowerCase()] ?? { four: 4, five: 5 }[entersCounters[1].toLowerCase()]), kind: entersCounters[2].toLowerCase() };
      continue;
    }
    const chargeEnters = line.match(/^~ enters tapped with (one|two|three|\d+) charge counters? on it\.?$/i);
    if (chargeEnters) {
      result.entersTapped = true;
      result.entersWithCounters = { n: /^\d+$/.test(chargeEnters[1]) ? Number(chargeEnters[1]) : COUNT_WORD[chargeEnters[1].toLowerCase()], kind: "charge" };
      continue;
    }
    if (/^ascend\.?$/i.test(line)) {
      result.ascend = true;
      continue;
    }
    // Reine Deckbau-Hinweise ohne Spielwirkung
    if (/^(partner|you may look at the top card of your library any time|partner\s*[—-]\s*.+|partner with .+|doctor's companion|friends forever|choose a background|~ can be your commander|ascend|companion .+)\.?$/i.test(line)) {
      result.inert = [...(result.inert ?? []), line];
      continue;
    }
    if (/^changeling$/i.test(line)) {
      result.changeling = true;
      continue;
    }
    if (/^devoid$/i.test(line)) {
      result.devoid = true;
      continue;
    }
    if (/^~ can't be countered\.?$/i.test(line)) {
      result.uncounterable = true;
      continue;
    }
    if (/^~ can't be blocked\.?$/i.test(line)) {
      result.selfGrants = [...(result.selfGrants ?? []), "unblockable"];
      continue;
    }
    if (/^~ attacks each (?:combat|turn) if able\.?$/i.test(line)) {
      result.selfGrants = [...(result.selfGrants ?? []), "must-attack"];
      continue;
    }
    const withQ = line.match(/^~ enters with (?:x|a number of) ([+-]1\/[+-]1|[a-z]+) counters on it(?:,? where x is| equal to) (.+?)\.?$/i);
    const enterQ = withQ ? parseQuantity(withQ[2], phrase => parseTargetSpec(phrase)) : null;
    if (enterQ) {
      result.entersWithCounters = { n: "Q", kind: withQ[1].toLowerCase(), q: enterQ };
      continue;
    }
    const withCounters = line.match(/^~ enters with (\d+|x|an?|one|two|three) ([+-]1\/[+-]1) counters? on it\.?$/i);
    if (withCounters) {
      const raw = withCounters[1].toLowerCase();
      result.entersWithCounters = { n: /^\d+$/.test(raw) ? Number(raw) : raw === "x" ? "X" : COUNT_WORD[raw] ?? 1, kind: withCounters[2] };
      continue;
    }
    if (/^you may play an additional land on each of your turns\.?$/i.test(line)) {
      result.extraLand = 1;
      continue;
    }
    if (/^evolve$/i.test(line)) {
      result.triggers.push({ event: "creatureEnters", scope: { owner: "you", another: true }, cond: "evolve", text: "Evolve", effects: [{ type: "counters", n: 1, kind: "+1/+1", self: true }], specs: [], unparsed: [], summary: "Evolve: +1/+1-Marker, wenn die neue Kreatur größer ist." });
      continue;
    }
    if (/^living weapon$/i.test(line)) {
      result.triggers.push({ event: "etb", text: "Living weapon", effects: [{ type: "livingWeapon" }], specs: [], unparsed: [], summary: "Erzeugt einen 0/0-Germ-Spielstein und hängt sich daran." });
      continue;
    }
    if (/^convoke$/i.test(line)) {
      result.convoke = true;
      continue;
    }
    const toxic = line.match(/^toxic (\d+)$/i);
    if (toxic) {
      result.toxic = Number(toxic[1]);
      continue;
    }
    if (/^undying$/i.test(line)) {
      result.triggers.push({ event: "dies", text: "Undying", effects: [{ type: "undying", kind: "+1/+1" }], specs: [], unparsed: [], summary: "Kam ohne +1/+1-Marker ins Grab: kehrt mit einem +1/+1-Marker zurück." });
      continue;
    }
    if (/^persist$/i.test(line)) {
      result.triggers.push({ event: "dies", text: "Persist", effects: [{ type: "undying", kind: "-1/-1" }], specs: [], unparsed: [], summary: "Kam ohne −1/−1-Marker ins Grab: kehrt mit einem −1/−1-Marker zurück." });
      continue;
    }
    const kickerPerm = line.match(/^(multi)?kicker (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    if (kickerPerm) {
      result.kicker = kickerPerm[2];
      if (kickerPerm[1]) result.multikicker = true;
      continue;
    }
    // Squad {2}: beliebig oft zahlen, beim Eintreten so viele Kopien
    const squad = line.match(/^squad (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    if (squad) {
      result.kicker = squad[1];
      result.multikicker = true;
      result.squad = true;
      continue;
    }
    if (/^~ enters with a ([a-z]+) counter on it for each time it was kicked\.?$/i.test(line)) {
      result.entersWithCounters = { n: "Q", kind: line.match(/^~ enters with a ([a-z]+)/i)[1].toLowerCase(), q: { kind: "kickCount" } };
      continue;
    }
    // „Other artifacts you control have ward {2}.“
    const wardGrant = line.match(/^(other )?(artifacts|creatures|enchantments|permanents) you control have ward (\{[^}]+\}(?:\{[^}]+\})*)\.?$/i);
    if (wardGrant) {
      result.wardGrant = { kind: wardGrant[2].toLowerCase().replace(/s$/, ""), other: Boolean(wardGrant[1]), cost: wardGrant[3] };
      continue;
    }
    // „As long as ~ is in your graveyard and you control a Mountain, creatures you control have haste.“
    const gyStatic = line.match(/^as long as ~ is in your graveyard(?: and (.+?))?, creatures you control have ([a-z, ]+?)\.?$/i);
    const gyStaticCond = gyStatic?.[1] ? parseCondition(gyStatic[1], phrase => parseTargetSpec(phrase)) : null;
    if (gyStatic && (!gyStatic[1] || gyStaticCond)) {
      const grants = gyStatic[2].split(/,\s*(?:and )?| and /).map(word => word.trim().toLowerCase());
      if (grants.every(word => KEYWORDS.includes(word))) {
        result.gyStatic = { grants, ...(gyStaticCond ? { cond: gyStaticCond } : {}) };
        continue;
      }
    }
    if (/^if you would draw a card except the first one you draw in each of your draw steps, draw two cards instead\.?$/i.test(line)) {
      result.drawDouble = true;
      continue;
    }
    if (/^battle cry$/i.test(line)) {
      result.triggers.push({ event: "attacks", text: "Battle cry", effects: [{ type: "pumpAll", scope: "you", p: 1, th: 0, kws: [], attackingOnly: true, spec: { another: true } }], specs: [], unparsed: [], summary: "Battle cry: Jede andere angreifende Kreatur erhält +1/+0 bis zum Zugende." });
      continue;
    }
    if (/^players can't activate planeswalkers' loyalty abilities\.?$/i.test(line)) {
      result.noLoyalty = true;
      continue;
    }
    if (/^spells you cast cost \{(\d+)\} less to cast\.?$/i.test(line)) {
      result.costMods = [...(result.costMods ?? []), { amount: Number(line.match(/\{(\d+)\}/)[1]) }];
      continue;
    }
    // „All <Typ>s get +N/+N and are goaded.“ (Koloth)
    const allGoad = line.match(/^all ([a-z]+)s get ([+-]\d+)\/([+-]\d+) and are goaded\.?$/i);
    if (allGoad) {
      result.statics.push({ scope: "all", subtype: allGoad[1].toLowerCase(), p: Number(allGoad[2]), th: Number(allGoad[3]), grants: ["must-attack"], goad: true });
      continue;
    }
    // „Creatures you control of the chosen type get +1/+1 for each charge counter on ~.“
    const chosenPer = line.match(/^(other )?creatures you control of the chosen type get ([+-]\d+)\/([+-]\d+) for each (.+?)\.?$/i);
    const chosenQ = chosenPer ? parseForEach(chosenPer[4], phrase => parseTargetSpec(phrase)) : null;
    if (chosenQ) {
      result.statics.push({ scope: chosenPer[1] ? "youOther" : "you", chosen: true, p: 0, th: 0, grants: [], perQ: { p: Number(chosenPer[2]), th: Number(chosenPer[3]), q: chosenQ } });
      continue;
    }
    if (/^melee$/i.test(line)) {
      result.triggers.push({ event: "attacks", text: "Melee", effects: [{ type: "melee" }], specs: [], unparsed: [], summary: "Melee: +1/+1 für jeden angegriffenen Gegner." });
      continue;
    }
    if (/^delve$/i.test(line)) {
      result.delve = true;
      continue;
    }
    if (/^convoke$/i.test(line)) {
      result.convoke = true;
      continue;
    }
    const creatureAffinity = line.match(/^affinity for ([a-z]+)$/i);
    if (creatureAffinity) {
      const word = creatureAffinity[1].toLowerCase().replace(/s$/, "");
      result.costReduction = { amount: 1, per: word, mine: true };
      continue;
    }
    const powerEvasion = line.match(/^~ can't be blocked by creatures with power (\d+) or less\.?$/i);
    if (powerEvasion) {
      result.blockMinPower = Number(powerEvasion[1]) + 1;
      continue;
    }
    if (/^unearth (\{[^}]+\}(?:\{[^}]+\})*)$/i.test(line)) {
      const cost = line.match(/(\{[^}]+\}(?:\{[^}]+\})*)/)[1];
      result.activated.push({ index: result.activated.length, text: line, zone: "graveyard", cost: { tap: false, sacrifice: false, mana: cost }, sorcery: true, effects: [{ type: "unearth" }], specs: [], unparsed: [], summary: "Unearth: kehrt mit Eile zurück, wird am Zugende ins Exil geschickt." });
      continue;
    }
    if (/^~ can't be blocked by creatures with greater power\.?$/i.test(line)) {
      result.selfGrants = [...(result.selfGrants ?? []), "skulk"];
      continue;
    }
    if (/^creatures your opponents control enter tapped\.?$/i.test(line)) {
      result.oppEnterTapped = true;
      continue;
    }
    const selfDuring = line.match(/^during your turn, ~ has ([a-z, ]+?)\.?$/i);
    if (selfDuring) {
      const grants = selfDuring[1].split(/,\s*(?:and )?| and /).map(word => word.trim().toLowerCase()).filter(Boolean);
      if (grants.every(word => KEYWORDS.includes(word))) {
        result.selfGrantsYourTurn = [...(result.selfGrantsYourTurn ?? []), ...grants];
        continue;
      }
    }
    // Weitere Kostenverringerungen anderer Permanents
    const costMore = line.match(/^(?:([a-z]+) and ([a-z]+) spells|spells you cast from your graveyard|creature spells you cast of the chosen type|the second spell you cast each turn)(?: you cast)? costs? \{(\d+)\} less to cast\.?$/i);
    if (costMore) {
      const amount = Number(costMore[3]);
      const mod = costMore[1] ? { types: [costMore[1].toLowerCase(), costMore[2].toLowerCase()] } : /graveyard/i.test(line) ? { fromGraveyard: true } : /second spell/i.test(line) ? { nthSpell: 2 } : { chosen: true, types: ["creature"] };
      result.costMods = [...(result.costMods ?? []), { amount, ...mod }];
      continue;
    }
    const duringTurn = line.match(/^during your turn, (~ and )?creatures you control have ([a-z, ]+?)\.?$/i);
    if (duringTurn) {
      const grants = duringTurn[2].split(/,| and /).map(word => word.trim().toLowerCase()).filter(Boolean);
      if (grants.every(word => KEYWORDS.includes(word))) {
        result.statics.push({ scope: "you", p: 0, th: 0, grants, duringYourTurn: true });
        if (duringTurn[1]) result.selfGrantsYourTurn = grants;
        continue;
      }
    }
    // Bedingte Eigenschaften: „~ can't be blocked if …“, „As long as …, ~ has …“, „~ costs {N} less to cast if …“
    let condLine;
    if ((condLine = line.match(/^~ can't be blocked if (.+?)\.?$/i)) || (condLine = line.match(/^~ has ([a-z, ]+?) as long as (.+?)\.?$/i)) || (condLine = line.match(/^as long as (.+?), ~ has ([a-z, ]+?)\.?$/i))) {
      const isBlock = /can't be blocked/i.test(line);
      const condText = isBlock ? condLine[1] : /^as long as/i.test(line) ? condLine[1] : condLine[2];
      const kwText = isBlock ? "unblockable" : /^as long as/i.test(line) ? condLine[2] : condLine[1];
      const kws = kwText.split(/,| and /).map(word => word.trim().toLowerCase()).filter(Boolean);
      const cond = parseCondition(condText.replace(/\bthis spell\b/i, "~"), phrase => parseTargetSpec(phrase));
      if (cond && kws.every(word => KEYWORDS.includes(word) || word === "unblockable")) {
        result.condGrants = [...(result.condGrants ?? []), { cond, kws }];
        continue;
      }
    }
    if ((condLine = line.match(/^~ costs \{(\d+)\} less to cast if (.+?)\.?$/i))) {
      const cond = parseCondition(condLine[2], phrase => parseTargetSpec(phrase));
      if (cond) {
        result.condCost = { amount: Number(condLine[1]), cond };
        continue;
      }
    }
    const clone = line.match(/^you may have ~ enter as a copy of (?:any|a) (creature|artifact|artifact or creature|creature or artifact|enchantment|permanent) (?:on the battlefield|you control)(?:, except (.+?))?\.?$/i);
    if (clone) {
      const mods = copyExceptions(clone[2]);
      if (mods) {
        result.cloneOnEnter = { what: clone[1].toLowerCase(), mods, mine: /you control/i.test(line.split(/, except /i)[0]) };
        continue;
      }
    }
    // Weitere Klon-Formen: aus einem Friedhof, mit Filter („with power 4 or greater“) oder nur bis Zugende („As ~ enters, … until end of turn“)
    const cloneMore = line.match(/^(?:[^—]{1,40} — )?(?:as ~ enters, )?you may have (?:~|it) (?:enter(?: tapped)? as|become) a copy of (?:any|an?(?= )|another) (.+?)( until end of turn)?(?:, except (.+?))?\.?$/i);
    if (cloneMore) {
      const mods = copyExceptions(cloneMore[3]);
      const what = cloneMore[1].toLowerCase();
      let rule = null;
      const gy = what.match(/^creature card in (a|your) graveyard( that was put there from the battlefield this turn)?$/);
      if (gy) rule = { what: "creature", zone: gy[1] === "a" ? "anyGraveyard" : "graveyard", ...(gy[2] ? { diedThisTurn: true } : {}) };
      else {
        const spec = parseTargetSpec(`target ${what.replace(/ on the battlefield$/, "")}`);
        if (spec && ["creature", "myCreature", "artifact", "permanent", "enchantment", "land"].includes(spec.kind)) {
          const filter = { ...spec };
          delete filter.ctrl;
          rule = { what: spec.kind === "myCreature" ? "creature" : spec.kind === "permanent" && spec.anyTypes ? spec.anyTypes.join(" or ") : spec.kind, mine: spec.ctrl === "you" || spec.kind === "myCreature", spec: filter };
        }
      }
      if (mods && rule) {
        result.cloneOnEnter = { ...rule, mods, ...(cloneMore[2] ? { untilEot: true } : {}), ...(/enter tapped as/i.test(line) ? { tapped: true } : {}) };
        continue;
      }
    }
    const cloned = cloneLine(line, COMMON_HELPERS);
    if (cloned) {
      result.cloneOnEnter = cloned;
      continue;
    }
    if (/^untap all artifacts you control during each other player's untap step\.?$/i.test(line)) {
      result.untapArtifactsOthers = true;
      continue;
    }
    if (/^you may play lands from your graveyard\.?$/i.test(line)) {
      result.landsFromGraveyard = true;
      continue;
    }
    if (/^your opponents can't cast spells during your turn\.?$/i.test(line)) {
      result.noOppCastOnMyTurn = true;
      continue;
    }
    if (/^as long as ~ is attached to a creature, your opponents can't cast spells during your turn\.?$/i.test(line)) {
      result.noOppCastOnMyTurn = "attached";
      continue;
    }
    if (/^for mirrodin!$/i.test(line)) {
      result.triggers.push({ event: "etb", text: line, effects: [{ type: "jobSelect", token: "Rebel" }], specs: [], unparsed: [], summary: "For Mirrodin!: Erzeuge einen roten 2/2-Rebellen und hänge diese Ausrüstung an." });
      continue;
    }
    if (/^play with the top card of your library revealed\.?$/i.test(line)) {
      result.inert = [...(result.inert ?? []), line];
      continue;
    }
    if (/^creatures your opponents control attack each combat if able\.?$/i.test(line)) {
      result.statics.push({ scope: "opp", p: 0, th: 0, grants: ["must-attack"] });
      continue;
    }
    if (/^if one or more \+1\/\+1 counters would be put on a creature you control, that many plus one \+1\/\+1 counters are put on it instead\.?$/i.test(line)) {
      result.counterBonus = 1;
      continue;
    }
    // Ersetzungseffekte: Marker, Lebensgewinn, Spielsteine, Schaden
    const counterRepl = line.match(/^if one or more ([+-]1\/[+-]1|[a-z]+) counters would be put on (?:a|an|another) (.+?) you control, (twice that many|that many plus one) (?:\1 |of those )?counters are put on (?:it|that [a-z]+) instead\.?$/i);
    if (counterRepl && groupSpec(`${counterRepl[2].toLowerCase()} you control`)) {
      const spec = groupSpec(`${counterRepl[2].toLowerCase()} you control`);
      result.counterMods = [...(result.counterMods ?? []), { kind: counterRepl[1].toLowerCase(), spec: /^another/i.test(line.split(" would be put on ")[1]) ? { ...spec, another: true } : spec, ...(/twice/i.test(counterRepl[3]) ? { mult: 2 } : { plus: 1 }) }];
      continue;
    }
    if (/^if you would gain life, you gain twice that much life instead\.?$/i.test(line)) {
      result.lifeDouble = true;
      continue;
    }
    if (/^if (?:one or more tokens|a token) would be created under your control, twice that many of those tokens are created instead\.?$/i.test(line)) {
      result.tokenDouble = true;
      continue;
    }
    const angelRepl = line.match(/^if one or more creature tokens would be created under your control, that many (\d+)\/(\d+) ([a-z ]+?) creature tokens(?: with ([a-z ,]+?))? are created instead\.?$/i);
    if (angelRepl) {
      const name = angelRepl[3].split(" ").filter(word => !["white", "blue", "black", "red", "green", "colorless", "and"].includes(word.toLowerCase())).join(" ");
      result.creatureTokenReplace = { name, p: Number(angelRepl[1]), th: Number(angelRepl[2]), keywords: (angelRepl[4] ?? "").split(/,\s*(?:and )?|\s+and\s+/).map(word => word.trim().toLowerCase()).filter(word => KEYWORDS.includes(word)) };
      continue;
    }
    if (/^if a source you control would deal damage to a permanent or player, it deals double that damage to that permanent or player instead\.?$/i.test(line)) {
      result.damageDouble = {};
      continue;
    }
    const doubleAll = line.match(/^double all damage that (.+?) you control(?: (with .+?))? would deal\.?$/i);
    if (doubleAll && groupSpec(`${doubleAll[1].toLowerCase()}${doubleAll[2] ? ` ${doubleAll[2].toLowerCase().replace(/with counters on them/, "with a counter on it")}` : ""}`)) {
      result.damageDouble = { spec: groupSpec(`${doubleAll[1].toLowerCase()}${doubleAll[2] ? ` ${doubleAll[2].toLowerCase().replace(/with counters on them/, "with a counter on it")}` : ""}`) };
      continue;
    }
    const etbBonus = line.match(/^each other (nontoken )?creature you control enters with an additional ([+-]1\/[+-]1|[a-z ]+) counter on it\.?$/i);
    if (etbBonus) {
      result.etbBonus = { kind: etbBonus[2].toLowerCase(), nontoken: Boolean(etbBonus[1]) };
      continue;
    }
    const counterBan = line.match(/^creatures your opponents control with counters on them can't (attack or block|attack|block)\.?$/i);
    if (counterBan) {
      result.statics.push({ scope: "opp", counter: "any", p: 0, th: 0, grants: counterBan[1] === "attack or block" ? ["cant-attack", "cant-block"] : [`cant-${counterBan[1].toLowerCase()}`] });
      continue;
    }
    const counterStatic = line.match(/^each creature you control with an? ([+-]1\/[+-]1) counter on it has ([a-z, ]+?)\.?$/i);
    if (counterStatic) {
      const grants = counterStatic[2].split(/,\s*(?:and )?|\s+and\s+/).map(part => part.trim().toLowerCase());
      if (grants.every(part => KEYWORDS.includes(part))) {
        result.statics.push({ scope: "you", counter: counterStatic[1], p: 0, th: 0, grants });
        continue;
      }
    }
    const attachPer = line.match(/^(?:equipped|enchanted) creature gets ([+-]\d+)\/([+-]\d+) for each (artifact|creature|land|enchantment) you control\.?$/i);
    if (attachPer) {
      result.attachPer = { p: Number(attachPer[1]), th: Number(attachPer[2]), per: `${attachPer[3].toLowerCase()} you control` };
      continue;
    }
    const ptEach = line.match(/^~'s power and toughness are each equal to (.+?)\.?$/i);
    const ptQ = ptEach ? parseQuantity(ptEach[1], phrase => parseTargetSpec(phrase)) : null;
    if (ptQ) {
      result.dynamicPT = { q: ptQ };
      continue;
    }
    const ownPower = line.match(/^~'s power is equal to the number of (artifacts|creatures|lands) you control\.?$/i);
    if (ownPower) {
      result.dynamicPT = { per: `${ownPower[1].toLowerCase().replace(/s$/, "")} you control`, mult: 1, powerOnly: true };
      continue;
    }
    const oppPower = line.match(/^~'s power is equal to the number of (artifacts|creatures|lands) your opponents control\.?$/i);
    if (oppPower) {
      result.dynamicPT = { per: `${oppPower[1].toLowerCase().replace(/s$/, "")} your opponents control`, mult: 1, powerOnly: true };
      continue;
    }
    const powerOnly = line.match(/^~'s power is equal to the number of ([a-z]+) cards in your graveyard\.?$/i);
    if (powerOnly) {
      result.dynamicPT = { per: `${powerOnly[1].toLowerCase()} card in your graveyard`, mult: 1, powerOnly: true };
      continue;
    }
    const chapter = line.match(/^((?:I|II|III|IV|V|VI)(?:, (?:I|II|III|IV|V|VI))*) \u2014 (?:[^\u2014.:]{1,40} \u2014 )?(.+)$/);
    if (chapter && /Saga/.test(typeLine ?? "")) {
      const roman = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
      const numbers = chapter[1].split(", ").map(item => roman[item]);
      const parsed = parseEffectText(chapter[2]);
      result.saga = result.saga ?? { max: 0 };
      result.saga.max = Math.max(result.saga.max, ...numbers);
      for (const number of numbers) result.triggers.push({ event: "chapter", chapter: number, text: line, ...parsed });
      continue;
    }
    if (/^job select$/i.test(line)) {
      result.triggers.push({ event: "etb", text: line, effects: [{ type: "jobSelect" }], specs: [], unparsed: [], summary: "Job select: Erzeuge einen 1/1-Hero-Spielstein und hänge diese Ausrüstung an." });
      continue;
    }
    const madness = line.match(/^madness\s*[\u2014-]?\s*(\{[^}]+\}(?:\{[^}]+\})*)(?:,\s*pay (\d+) life)?\.?$/i);
    if (madness) {
      result.madness = { cost: madness[1], life: madness[2] ? Number(madness[2]) : 0 };
      continue;
    }
    const hideaway = line.match(/^hideaway (\d+)$/i);
    if (hideaway) {
      result.triggers.push({ event: "etb", text: line, effects: [{ type: "hideaway", n: Number(hideaway[1]) }], specs: [], unparsed: [], summary: `Hideaway ${hideaway[1]}: Sieh dir die obersten ${hideaway[1]} Karten an, lege eine verdeckt ins Exil, den Rest nach unten.` });
      continue;
    }
    const support = line.match(/^support (\d+)$/i);
    if (support && /Creature/.test(typeLine ?? "")) {
      const parsedSupport = parseEffectText(`put a +1/+1 counter on each of up to ${{ 1: "one", 2: "two", 3: "three" }[Number(support[1])] ?? "three"} other target creatures`.replace("each of up to one other target creatures", "up to one other target creature"));
      result.triggers.push({ event: "etb", text: line, ...parsedSupport });
      continue;
    }
    const mutate = line.match(/^mutate (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    if (mutate) {
      result.mutate = mutate[1];
      continue;
    }
    const evoke = line.match(/^evoke (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    if (evoke) {
      result.evoke = evoke[1];
      continue;
    }
    // Aus dem Friedhof: Encore / Eternalize / Embalm (Kopie als Spielstein, Karte wird ins Exil gelegt)
    const yard = line.match(/^(encore|eternalize|embalm) (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    if (yard) {
      const mode = yard[1].toLowerCase();
      const summary = { encore: "Encore: Karte ins Exil – für jeden Gegner ein Spielstein-Kopie mit Eile, die ihn angreifen muss; am Zugende opfern.", eternalize: "Eternalize: Karte ins Exil – schwarze 4/4-Zombie-Spielstein-Kopie.", embalm: "Embalm: Karte ins Exil – weiße Zombie-Spielstein-Kopie." }[mode];
      result.activated.push({ index: result.activated.length, text: line, zone: "graveyard", cost: { tap: false, sacrifice: false, mana: yard[2], exileSelf: true }, sorcery: true, effects: [{ type: "copyToken", mode }], specs: [], unparsed: [], summary });
      continue;
    }
    if (/^station$/i.test(line)) {
      result.station = { at: stationAt };
      result.activated.push({ index: result.activated.length, text: line, cost: { tap: false, sacrifice: false, mana: "", extra: [{ kind: "tap", what: "creature", n: 1, other: true }] }, sorcery: true, effects: [{ type: "station" }], specs: [], unparsed: [], summary: `Station: tappe eine andere Kreatur, lege Ladungsmarker in Höhe ihrer Stärke auf diese Karte${stationAt ? ` (ab ${stationAt} Markern eine Artefaktkreatur)` : ""}.` });
      continue;
    }
    const crew = line.match(/^crew (\d+)$/i);
    if (crew) {
      result.activated.push({ index: result.activated.length, text: line, cost: { tap: false, sacrifice: false, mana: "", crew: Number(crew[1]) }, sorcery: false, effects: [{ type: "animate", p: null, th: null, kws: [] }], specs: [], unparsed: [], summary: `Besatzung ${crew[1]}: wird bis zum Zugende zur Kreatur.` });
      continue;
    }
    // Eigene Einschränkung: „This creature can't block.“
    const selfCant = line.match(/^~ can't (attack or block|attack|block)\.?$/i);
    if (selfCant) {
      result.selfGrants = [...(result.selfGrants ?? []), ...(selfCant[1] === "attack or block" ? ["cant-attack", "cant-block"] : [`cant-${selfCant[1]}`])];
      continue;
    }
    // Beschränkungen durch Auren/Ausrüstung: „Enchanted creature can't attack or block.“
    const cant = line.match(/^(?:enchanted|equipped) creature can't (attack or block|attack|block)\.?$/i);
    if (cant) {
      const grants = cant[1] === "attack or block" ? ["cant-attack", "cant-block"] : [`cant-${cant[1]}`];
      result.attach = { p: result.attach?.p ?? 0, th: result.attach?.th ?? 0, grants: [...(result.attach?.grants ?? []), ...grants] };
      continue;
    }
    // „bis die Karte das Spiel verlässt“ (Oblivion Ring, Journey to Nowhere)
    if (/^when ~ leaves the battlefield, return the exiled card to the battlefield under its owner's control\.?$/i.test(line)) {
      result.returnExiled = true;
      continue;
    }
    if (/^you have no maximum hand size\.?$/i.test(line)) {
      result.noHandLimit = true;
      continue;
    }
    const reduce = line.match(/^~ costs \{(\d+)\} less to cast for each (creature|land|artifact) on the battlefield\.?$/i);
    if (reduce) {
      result.costReduction = { amount: Number(reduce[1]), per: reduce[2].toLowerCase() };
      continue;
    }
    // Von der obersten Bibliothekskarte spielen: „You may play lands (and cast <Typ> spells) from the top of your library“
    if (/^play with the top card of your library revealed\.?$/i.test(line)) {
      result.topRevealed = true;
      continue;
    }
    if (/^you may look at the top card of your library (?:any time|at any time)\.?$/i.test(line)) {
      result.topLook = true;
      continue;
    }
    const topPlay = line.match(/^(?:as long as (.+?), )?you may (play lands|cast (.+?)|play lands and cast (.+?)) from the top of your library\.?$/i);
    const topCond = topPlay?.[1] && !/^~ is attached to a creature$/i.test(topPlay[1]) ? parseCondition(topPlay[1], phrase => parseTargetSpec(phrase)) : null;
    if (topPlay) topPlay.splice(1, 1); // Bedingung herausnehmen, die übrigen Gruppen bleiben wie zuvor
    if (topPlay) {
      const castText = (topPlay[2] ?? topPlay[3] ?? "").toLowerCase();
      let cast = null;
      if (castText) {
        const chosen = /^creature spells of the chosen type$/.test(castText);
        const power = castText.match(/^creature spells with power (\d+) or greater$/);
        const words = castText.replace(/ spells/g, "").split(/,\s*(?:and |or )?|\s+(?:and|or)\s+/).map(word => singular(word.trim())).filter(Boolean);
        if (chosen) cast = { chosenType: true, words: ["creature"] };
        else if (power) cast = { minPower: Number(power[1]), words: ["creature"] };
        else if (/ spells$/.test(castText) && words.every(word => /^[a-z]+$/.test(word))) cast = { words };
      }
      if (!castText || cast) {
        if (/^as long as /i.test(line) && !/^as long as ~ is attached/i.test(line) && !topCond) {
          result.notes.push(line);
          continue;
        }
        result.topPlay = { lands: /play lands/i.test(topPlay[1]), cast, ...(/^as long as ~ is attached/i.test(line) ? { whileAttached: true } : {}), ...(topCond ? { cond: topCond } : {}) };
        continue;
      }
    }
    // „If you control a <Filter>, you may pay N life rather than pay ~'s mana cost“: alternative Kosten
    const altLife = line.match(/^if (.+?), you may pay (\d+) life rather than pay ~'s mana cost\.?$/i);
    const altCond = altLife ? parseCondition(altLife[1], phrase => parseTargetSpec(phrase)) : null;
    if (altCond) {
      result.altLife = { life: Number(altLife[2]), cond: altCond };
      continue;
    }
    const flashFor = line.match(/^you may cast (.+?) spells as though they had flash\.?$/i);
    if (flashFor) {
      const words = flashFor[1].toLowerCase().replace(/ spells/g, "").split(/,\s*(?:and |or )?|\s+(?:and|or)\s+/).map(word => singular(word.trim())).filter(Boolean);
      if (words.every(word => /^[a-z]+$/.test(word))) {
        result.flashFor = { words };
        continue;
      }
    }
    // „Once during each of your turns, you may cast an artifact spell from your graveyard. If you cast a spell this way, that artifact enters tapped.“
    const gyOnce = line.match(/^once during each of your turns, you may cast an? ([a-z ]+?) spell from (?:your graveyard|among cards in your graveyard that were put there from anywhere other than the battlefield this turn)\.(?: if you cast a spell this way, that [a-z]+ enters tapped\.?)?$/i);
    const gyOnceFilter = gyOnce ? parseCardFilter(gyOnce[1]) : null;
    if (gyOnceFilter) {
      result.gyCastOnce = { filter: gyOnceFilter, ...(/enters tapped/i.test(line) ? { entersTapped: true } : {}), ...(/other than the battlefield/i.test(line) ? { thisTurnNotBattlefield: true } : {}) };
      continue;
    }
    const gyCast = line.match(/^you may cast ~ from your graveyard(?: (?:as long as|if) (.+?))?\.?$/i);
    const gyCond = gyCast?.[1] ? parseCondition(gyCast[1], phrase => parseTargetSpec(phrase)) : null;
    if (gyCast && (!gyCast[1] || gyCond)) {
      result.gyCast = gyCond ? { cond: gyCond } : {};
      continue;
    }
    const reduceQ = line.match(/^(?:~|this spell) costs \{(\d+)\} less to cast for each (.+?)\.?$/i);
    const reduceQuantity = reduceQ ? parseForEach(reduceQ[2], phrase => parseTargetSpec(phrase)) : null;
    if (reduceQuantity) {
      result.costReductionQ = { amount: Number(reduceQ[1]), q: reduceQuantity };
      continue;
    }
    // Ausrüsten: „Equip {2}“ (nur Manakosten) hängt die Karte an eine eigene Kreatur (nur als Zauberspruch).
    // „Equip legendary creature {3}“: Ausrüsten nur an passende Kreaturen
    const equipFilter = line.match(/^equip (.+?) (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    const equipSpec = equipFilter ? parseTargetSpec(`target ${equipFilter[1].toLowerCase()} you control`) : null;
    if (equipSpec && ["creature", "myCreature"].includes(equipSpec.kind)) {
      result.activated.push({ index: result.activated.length, text: line, cost: { tap: false, sacrifice: false, mana: equipFilter[2] }, sorcery: true, effects: [{ type: "attach", t: 0 }], specs: [{ ...equipSpec, kind: "myCreature" }], unparsed: [], summary: `Ausrüsten (${equipFilter[1]}): an eine passende eigene Kreatur hängen.` });
      continue;
    }
    // „Equip {4}. This ability costs {3} less to activate if you're the monarch.“
    const equipLower = /^equip \{.+ this ability costs /i.test(line) ? ownAbilityCost(line, COMMON_HELPERS) : null;
    const equipWays = line.match(/^equip (\{\w+\}) or (\{\w+\})$/i);
    if (equipWays) {
      for (const mana of equipWays.slice(1)) result.activated.push({ index: result.activated.length, text: `Equip ${mana}`, cost: { tap: false, sacrifice: false, mana }, sorcery: true, effects: [{ type: "attach", t: 0 }], specs: [{ kind: "myCreature" }], unparsed: [], summary: "Hängt diese Karte an eine eigene Kreatur." });
      continue;
    }
    const equipOnce = /^equip \{[^}]+\}\. activate only once each turn\.$/i.test(line);
    const equip = (equipOnce ? line.replace(/\. activate only.+$/i, "") : equipLower ? equipLower.text.replace(/\.$/, "") : line).match(/^equip (\{[^}]+\}(?:\{[^}]+\})*)$/i);
    if (equip) {
      result.activated.push({
        index: result.activated.length,
        text: line,
        cost: { tap: false, sacrifice: false, mana: equip[1] },
        ...(equipLower ? { costRules: [equipLower.costRule] } : {}),
        ...(equipOnce ? { perTurn: 1 } : {}),
        sorcery: true,
        effects: [{ type: "attach", t: 0 }],
        specs: [{ kind: "myCreature" }],
        unparsed: [],
        summary: "Hängt diese Karte an eine eigene Kreatur."
      });
      continue;
    }
    // Verzauberung (Aura): Ziel beim Wirken, bleibt danach an der Karte hängen.
    const enchantBasic = line.match(/^enchant (plains|island|swamp|mountain|forest)$/i);
    if (enchantBasic) {
      result.aura = true;
      result.spell = { effects: [], specs: [{ kind: "land", subtypes: [enchantBasic[1].toLowerCase()] }], unparsed: [], summary: "Verzauberung: hängt sich beim Auflösen an das Ziel." };
      continue;
    }
    const enchant = line.match(/^enchant (creature you control|creature|land|artifact|permanent)$/i);
    if (enchant) {
      const kind = { "creature you control": "myCreature", creature: "creature", land: "land", artifact: "artifact", permanent: "permanent" }[enchant[1].toLowerCase()];
      result.aura = true;
      result.spell = { effects: [], specs: [{ kind }], unparsed: [], summary: "Verzauberung: hängt sich beim Auflösen an das Ziel." };
      continue;
    }
    const hostSpec = /^enchant /i.test(line) && /\baura\b/i.test(typeLine) ? enchantSpec(line, COMMON_HELPERS) : null;
    if (hostSpec) {
      result.aura = true;
      result.spell = { effects: [], specs: [hostSpec], unparsed: [], summary: "Verzauberung: hängt sich beim Auflösen an das Ziel." };
      continue;
    }
    // „As long as equipped creature is legendary, it has trample and haste.“
    const legendAttach = line.match(/^as long as equipped creature is legendary, it (gets|has|loses) (.+?)\.?$/i);
    if (legendAttach) {
      const clauses = parseAttachClauses(`${legendAttach[1]} ${legendAttach[2]}`);
      if (clauses) {
        result.attachLegendary = { p: clauses.p, th: clauses.th, grants: clauses.grants, revokes: clauses.revokes };
        continue;
      }
    }
    // „Enchanted land has "{T}: …"“: verliehene Fähigkeit an einem Nicht-Kreatur-Permanent
    const attachedHas = line.match(/^enchanted (land|artifact|permanent) has "(.+)"\.?$/i);
    const attachedGrant = attachedHas ? parseGrantedAbility(attachedHas[2]) : null;
    if (attachedGrant && attachedGrant.triggers.length === 0) {
      if (attachedGrant.activated.length) result.attachActivated = [...(result.attachActivated ?? []), ...attachedGrant.activated];
      if (attachedGrant.mana) result.attachMana = attachedGrant.mana;
      continue;
    }
    // Dauerbonus durch Anhängen: „Equipped creature gets +2/+1, has trample and loses flying.“
    const attach = line.match(/^(?:equipped|enchanted) creature (gets|has|loses|is) (.+?)\.?$/i);
    if (attach) {
      // Bausteine herauslösen: Fähigkeiten in Anführungszeichen, Schutz vor Farben, „+N/+N for each …“, Typ-Zusätze
      let rest = `${attach[1]} ${attach[2]}`;
      let ok = true;
      const grantedTriggers = [];
      const grantedActivated = [];
      let grantedMana = null;
      rest = rest.replace(/(?:,\s*)?(?:and )?(?:has )?"([^"]+)"/gi, (whole, quoted) => {
        const granted = parseGrantedAbility(quoted);
        if (!granted) ok = false;
        else {
          grantedTriggers.push(...granted.triggers);
          grantedActivated.push(...granted.activated);
          if (granted.mana) grantedMana = granted.mana;
        }
        return "";
      });
      const protection = [];
      rest = rest.replace(/(?:,\s*)?(?:and )?(?:has )?protection from ((?:white|blue|black|red|green)(?:,? (?:and )?from (?:white|blue|black|red|green))*)/gi, (whole, colors) => {
        protection.push(...colors.toLowerCase().split(/,? (?:and )?from /).map(color => COLOR_LETTERS[color.trim()]));
        return "";
      });
      let base = null;
      rest = rest.replace(/(?:,\s*)?(?:and )?has base power and toughness (\d+)\/(\d+)/i, (whole, p, th) => {
        base = { p: Number(p), th: Number(th) };
        return "";
      });
      rest = rest.trim().replace(/^and\s+/i, "");
      let perQ = null;
      rest = rest.replace(/gets ([+-]\d+)\/([+-]\d+) for each (.+?)(?= and |,|$)/i, (whole, p, th, tail) => {
        const quantity = parseForEach(tail.replace(/ on ~$/, " on ~"), phrase => parseTargetSpec(phrase));
        if (!quantity) ok = false;
        perQ = { p: Number(p), th: Number(th), q: quantity };
        return "gets +0/+0";
      });
      rest = rest.replace(/(?:,\s*)?(?:and )?is an? [a-z ]+ in addition to its other (?:creature )?types/gi, "").replace(/,\s*(?=,|$)/g, "").replace(/\s+and\s*$/i, "").trim();
      if (!rest || /^(gets|has|is)$/i.test(rest)) rest = "gets +0/+0";
      if (ok && (grantedTriggers.length > 0 || grantedActivated.length > 0 || grantedMana || protection.length > 0 || perQ || base)) {
        const clauses = parseAttachClauses(rest.replace(/^is /i, "gets +0/+0 and "));
        if (clauses) {
          result.attach = {
            p: (result.attach?.p ?? 0) + clauses.p,
            th: (result.attach?.th ?? 0) + clauses.th,
            grants: [...(result.attach?.grants ?? []), ...clauses.grants],
            ...(clauses.revokes.length ? { revokes: clauses.revokes } : {}),
            ...(protection.length ? { protection } : {}),
            ...(perQ ? { perQ } : {})
          };
          if (grantedTriggers.length) result.attachTriggers = [...(result.attachTriggers ?? []), ...grantedTriggers];
          if (grantedActivated.length) result.attachActivated = [...(result.attachActivated ?? []), ...grantedActivated];
          if (grantedMana) result.attachMana = grantedMana;
          if (base) result.attachBase = base;
          continue;
        }
      }
      const clauses = parseAttachClauses(`${attach[1]} ${attach[2]}`);
      if (clauses) {
        result.attach = {
          p: (result.attach?.p ?? 0) + clauses.p,
          th: (result.attach?.th ?? 0) + clauses.th,
          grants: [...(result.attach?.grants ?? []), ...clauses.grants],
          ...(clauses.revokes.length || result.attach?.revokes?.length ? { revokes: [...(result.attach?.revokes ?? []), ...clauses.revokes] } : {})
        };
        continue;
      }
    }
    if (isKeywordLine(line)) continue;

    // Loyalitätsfähigkeit
    const loyalty = types.planeswalker ? line.match(/^\[?([+−-]?\d+|[−-]X)\]?: (.+)$/) : null; // Scryfall schreibt „+1:“, MTGJSON „[+1]:“
    if (loyalty) {
      const cost = /X/.test(loyalty[1]) ? { loyalty: 0, loyaltyX: true } : { loyalty: Number(loyalty[1].replace("−", "-")) };
      const parsed = parseEffectText(loyalty[2]);
      result.activated.push({ index: result.activated.length, text: line, cost, sorcery: true, ...parsed });
      continue;
    }

    // Aktivierte Fähigkeit: Kosten: Wirkung (Tappen, Mana, sich selbst opfern, andere Karten opfern/abwerfen, Leben zahlen)
    const colon = line.indexOf(": ");
    if (colon > 0 && colon < 90 && !/^(when|whenever|at) /i.test(line)) {
      const cost = parseAbilityCost(line.slice(0, colon));
      let effectText = line.slice(colon + 2);
      if (cost) {
        // Einfaches Mana („{T}: Add …“) ist eine Manaquelle und benutzt den Stapel nicht; unverstandene Zusätze bleiben als Hinweis stehen
        const plainTap = cost.tap && !cost.mana && !cost.sacrifice && !cost.extra && !cost.mill;
        if (/^(?:add\b|for each color among permanents you control, add)/i.test(effectText) && plainTap) {
          const mana = parseManaLine(effectText, MANA_HELPERS);
          if (mana) {
            const { instead, ...plain } = mana;
            result.manaAbilities = [...(result.manaAbilities ?? []), plain, ...(instead ? [instead] : [])];
            continue;
          }
          if (!/activate only/i.test(effectText)) {
            if (!popularLine(line, result, { ...COMMON_HELPERS, parseCard: parseCardText })) result.notes.push(line);
            continue;
          }
        }
        const anyone = effectText.match(/^(.*?)\s*(any player|only your opponents) may activate this ability(?:,? (?:but|and) only (.+?))?\.?$/i);
        if (anyone) effectText = `${anyone[1]}${anyone[3] ? ` Activate only ${anyone[3]}.` : ""}`;
        const notInCombat = effectText.match(/^(.*?)\s*you can't activate this ability during combat\.?$/i);
        if (notInCombat) effectText = notInCombat[1];
        const discount = splitAbilityDiscount(effectText, COMMON_HELPERS);
        if (discount) effectText = discount.text;
        const ownCost = discount ? null : ownAbilityCost(effectText, COMMON_HELPERS);
        if (ownCost) effectText = ownCost.text;
        // „Activate only if <Bedingung>.“ wird zur Aktivierungsbedingung
        // „Activate only during your turn / once each turn / as an instant“ als echte Einschränkung
        const limits = {};
        const restrict = effectText.match(/^(.*?)\s*activate only (during your turn, before attackers are declared|during your turn|during your upkeep|during combat|once each turn|as an instant|as a sorcery|during your turn and only once each turn|during your upkeep and only once each turn|as a sorcery and only once each turn)\.?$/i);
        if (restrict) {
          const words = restrict[2].toLowerCase();
          if (/your turn/.test(words)) limits.activateIf = { kind: "yourTurn" };
          if (/before attackers/.test(words)) limits.activateIf = { kind: "beforeAttackers" };
          if (/combat/.test(words)) limits.activateIf = { kind: "inCombat" };
          if (/once each turn/.test(words)) limits.perTurn = 1;
          if (/upkeep/.test(words)) {
            // Es gibt im Spiel kein Prioritätsfenster in der Versorgung
            result.notes.push(line);
            continue;
          }
          if (/as a sorcery/.test(words)) limits.sorcery = true;
          effectText = restrict[1];
        }
        const more = restrict ? null : activationLimits(effectText, COMMON_HELPERS, parseCondition);
        if (more) {
          Object.assign(limits, more.limits);
          effectText = more.text;
        }
        if (anyone) limits.anyPlayer = /^only/i.test(anyone[2]) ? "opp" : true;
        if (notInCombat) limits.activateIf = { kind: "not", cond: { kind: "inCombat" } };
        const onlyIf = effectText.match(/^(.*?)\s*activate only if (.+?)\.?$/i);
        const activateIf = onlyIf ? parseCondition(onlyIf[2], phrase => parseTargetSpec(phrase)) : null;
        const parsed = parseEffectText(activateIf ? onlyIf[1] : effectText);
        result.activated.push({ index: result.activated.length, text: line, cost, sorcery: /activate (this ability )?only as a sorcery/i.test(line), ...(powerUps.has(line.slice(0, colon)) ? { powerUp: true } : exhausts.has(line.slice(0, colon)) ? { onceEver: true, kind: "exhaust" } : {}), ...(cost.discardSelf || cost.fromHand ? { zone: "hand" } : cost.fromGraveyard ? { zone: "graveyard" } : {}), ...(activateIf ? { activateIf } : {}), ...(discount ? { costRules: [{ amount: discount.costLess.amount, q: discount.costLess.q }] } : ownCost ? { costRules: [ownCost.costRule] } : {}), ...parsed, ...limits });
        continue;
      }
      if (/^(\{|sacrifice|discard|pay|exile|remove|tap|untap|return)/i.test(line)) {
        result.notes.push(line);
        continue;
      }
    }

    // Ersatzeffekt: kommt getappt ins Spiel (bedingungslos oder „unless …“)
    if (/^~ enters( the battlefield)? tapped\.?$/i.test(line)) {
      result.entersTapped = true;
      continue;
    }
    const unless = line.match(/^~ enters( the battlefield)? tapped unless (.+?)\.?$/i);
    if (unless) {
      const more = parseEntryCondition(unless[2]) ? null : parseCondition(unless[2].toLowerCase(), phrase => parseTargetSpec(phrase));
      const condition = parseEntryCondition(unless[2]) ?? (more ? { kind: "cond", cond: more } : null);
      if (condition) {
        result.entersTappedUnless = condition;
        continue;
      }
    }
    const shock = line.match(/^as ~ enters( the battlefield)?, you may pay (\d+) life\. if you don't, (?:it|~) enters( the battlefield)? tapped\.?$/i);
    if (shock) {
      result.shock = { life: Number(shock[2]) };
      continue;
    }
    const reveal = line.match(/^as ~ enters( the battlefield)?, you may reveal an? (.+?) card from your hand\. if you don't, (?:it|~) enters( the battlefield)? tapped\.?$/i);
    if (reveal) {
      const types = basicTypes(reveal[2]) ?? (SUBTYPES.has(reveal[2].toLowerCase()) ? [reveal[2].toLowerCase()] : null);
      if (types) {
        result.reveal = { types };
        continue;
      }
    }

    // Dauereffekte: Boni für Kreaturen
    const tokenAnthem = line.match(/^creature tokens you control get ([+-]\d+)\/([+-]\d+)\.?$/i);
    if (tokenAnthem) {
      result.statics.push({ scope: "you", tokenOnly: true, p: Number(tokenAnthem[1]), th: Number(tokenAnthem[2]), grants: [] });
      continue;
    }
    const anthem = line.match(/^(other )?creatures you control get ([+-]\d+)\/([+-]\d+)(?: and have ([a-z, ]+))?\.?$/i);
    const tribal = line.match(/^(other )?(?!creatures\b|other\b|white\b|blue\b|black\b|red\b|green\b|multicolored\b|colorless\b|nonartifact\b|nontoken\b|tapped\b|untapped\b|attacking\b|legendary\b)([a-z]+)(?: creatures)? you control get ([+-]\d+)\/([+-]\d+)(?: and have ([a-z, ]+))?\.?$/i);
    const chosen = line.match(/^(other )?creatures you control of the chosen type get ([+-]\d+)\/([+-]\d+)(?: and have ([a-z, ]+))?\.?$/i);
    // unbekannte Wörter in „… and have <X>“ nie still weglassen: als eigene Zeile lesen lassen
    const loose = chosen?.[4] ?? tribal?.[5] ?? anthem?.[4];
    if (loose && !loose.split(/,\s*(?:and )?| and /).every(word => KEYWORDS.includes(word.trim().toLowerCase()))) {
      const [, group, stats, rest] = line.match(/^(.+?) get ([+-]\d+\/[+-]\d+) and have (.+)$/i);
      lines.push(`${group} get ${stats}.`, `${group} have ${rest}`);
      continue;
    }
    if (chosen) {
      const grants = (chosen[4] ?? "").split(/,| and /).map(word => word.trim().toLowerCase()).filter(word => KEYWORDS.includes(word));
      result.statics.push({ scope: chosen[1] ? "youOther" : "you", chosen: true, p: Number(chosen[2]), th: Number(chosen[3]), grants });
      continue;
    }
    if (tribal) {
      const grants = (tribal[5] ?? "").split(/,| and /).map(word => word.trim().toLowerCase()).filter(word => KEYWORDS.includes(word));
      result.statics.push({ scope: tribal[1] ? "youOther" : "you", subtype: tribal[2].toLowerCase(), p: Number(tribal[3]), th: Number(tribal[4]), grants });
      continue;
    }
    // „As ~ enters, choose a creature type.“ – der Spieler wählt beim Ins-Spiel-Kommen
    if (/^as ~ enters( the battlefield)?, choose a creature type\.?$/i.test(line)) {
      result.chooseType = true;
      continue;
    }
    const perEach = line.match(/^(~|creatures you control|other creatures you control) gets? ([+-]\d+)\/([+-]\d+) for each (.+?)\.?$/i);
    if (perEach) {
      const quantity = parseForEach(perEach[4], phrase => parseTargetSpec(phrase));
      if (quantity) {
        const scope = perEach[1] === "~" ? "self" : /^other/i.test(perEach[1]) ? "youOther" : "you";
        result.statics.push({ scope, p: 0, th: 0, grants: [], perQ: { p: Number(perEach[2]), th: Number(perEach[3]), q: quantity } });
        continue;
      }
    }
    const oppAnthem = line.match(/^creatures your opponents control get ([+-]\d+)\/([+-]\d+)\.?$/i);
    if (anthem) {
      const grants = (anthem[4] ?? "").split(/,| and /).map(word => word.trim().toLowerCase()).filter(word => KEYWORDS.includes(word));
      result.statics.push({ scope: anthem[1] ? "youOther" : "you", p: Number(anthem[2]), th: Number(anthem[3]), grants });
      continue;
    }
    if (oppAnthem) {
      result.statics.push({ scope: "opp", p: Number(oppAnthem[1]), th: Number(oppAnthem[2]), grants: [] });
      continue;
    }

    if (stapleLine(line, result, COMMON_HELPERS)) continue;
    // „As ~ enters, remove all counters from any number of artifacts, creatures, and enchantments. ~ enters with X +1/+1 counters …“
    if (/^as ~ enters, remove all counters from any number of artifacts, creatures, and enchantments\. ~ enters with x \+1\/\+1 counters on it, where x is twice the number of counters removed this way\.?$/i.test(line)) {
      result.absorbCounters = { types: ["artifact", "creature", "enchantment"], mult: 2 };
      continue;
    }
    // Exert: „If ~ hasn't been exerted this turn, you may exert it as it attacks. When you do, …“ / „You may exert ~ as it attacks. When you do, …“
    const exert = line.match(/^(if ~ hasn't been exerted this turn, )?you may exert (?:it|~) as it attacks\. when you do, (.+)$/i);
    if (exert) {
      const parsed = parseEffectText(exert[2]);
      if (parsed.unparsed.length === 0) {
        const may = { type: "may", effects: [{ type: "exert" }, ...parsed.effects] };
        result.triggers.push({ event: "attacks", text: line, ...parsed, effects: exert[1] ? [{ type: "ifCond", cond: { kind: "notExerted" }, effects: [may] }] : [may] });
        continue;
      }
    }
    // Ländern Grundland-Typen geben (Urborg, Yavimaya, Dryad) bzw. sie darin verwandeln (Blood Moon)
    const landTypes = line.match(/^(each land is an? (plains|island|swamp|mountain|forest) in addition to its other land types|lands you control are every basic land type in addition to their other types|nonbasic lands are (plains|islands|swamps|mountains|forests))\.?$/i);
    if (landTypes) {
      const word = (landTypes[2] ?? landTypes[3] ?? "").toLowerCase();
      result.landsAre = { types: word ? [word === "plains" ? word : word.replace(/s$/, "")] : ["plains", "island", "swamp", "mountain", "forest"], mine: !word, replace: Boolean(landTypes[3]) };
      continue;
    }
    const moreLands = line.match(/^you may play (two|three) additional lands on each of your turns\.?$/i);
    if (moreLands) {
      result.extraLand = COUNT_WORD[moreLands[1].toLowerCase()];
      continue;
    }
    const sureSpells = line.match(/^(?:(.+?) )?spells you control can't be countered\.?$/i);
    const sureFilter = sureSpells?.[1] ? MANA_HELPERS.castFilter(`${sureSpells[1].toLowerCase()} spell`) : null;
    if (sureSpells && (!sureSpells[1] || sureFilter)) {
      result.spellsUncounterable = sureFilter ?? {};
      continue;
    }
    const enterDouble = line.match(/^if an? (artifact or creature|creature|permanent|artifact|enchantment) entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/i);
    if (enterDouble) {
      result.enterDouble = enterDouble[1].toLowerCase() === "permanent" ? [] : enterDouble[1].toLowerCase().split(" or ");
      continue;
    }
    // Wild Growth, Overgrowth, Utopia Sprawl: zusätzliches Mana der verzauberten Länder
    const landAura = line.match(/^whenever enchanted (?:land|forest) is tapped for mana, its controller adds an additional (.+?)\.?$/i);
    if (landAura) {
      const symbols = [...landAura[1].matchAll(/\{([WUBRGC])\}/gi)].map(match => [match[1].toUpperCase()]);
      const extra = /^(?:\{[WUBRGC]\})+$/i.test(landAura[1]) ? symbols : { "one mana of any color": [["W", "U", "B", "R", "G"]], "one mana of the chosen color": [["chosen"]], "two mana of any one color": null }[landAura[1].toLowerCase()];
      if (extra) {
        result.landAuraMana = extra;
        continue;
      }
    }
    // „Whenever one or more other creatures you control enter, if one or more of them entered from a graveyard or was cast from a graveyard, …“
    const fromGrave = line.match(/^whenever one or more other creatures you control enter, if one or more of them entered from a graveyard or was cast from a graveyard, (.+)$/i);
    if (fromGrave) {
      result.triggers.push({ event: "creatureEnters", scope: { owner: "you", another: true, fromGy: "any" }, batch: true, text: line, ...parseEffectText(fromGrave[1]) });
      continue;
    }
    const equipLess = line.match(/^equip abilities you activate that target ~ cost \{(\d+)\} less to activate\.?$/i);
    if (equipLess) {
      result.equipDiscount = Number(equipLess[1]);
      continue;
    }
    if (/^(?:metalcraft \u2014 )?equipment you control have equip \{0\} as long as you control three or more artifacts\.?$/i.test(line)) {
      result.equipFree = { artifacts: 3 };
      continue;
    }
    if (/^if a land entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time\.?$/i.test(line)) {
      result.landTriggerDouble = true;
      continue;
    }
    // „Whenever (another) permanent you control is put into a graveyard/leaves the battlefield, if it had counters on it, …“
    const counterLeave = line.match(/^whenever (a|another) (.+?) you control (is put into a graveyard from the battlefield|dies|leaves the battlefield), if it had (?:one or more )?counters on it, (.+)$/i);
    const counterSpec = counterLeave ? parseTargetSpec(`target ${counterLeave[2].toLowerCase()}`) : null;
    if (counterSpec) {
      const parsed = parseEffectText(counterLeave[4]);
      result.triggers.push({ event: /^leaves/i.test(counterLeave[3]) ? "permanentLeaves" : "permanentDies", scope: { owner: "you", another: /another/i.test(counterLeave[1]), counter: "any", spec: counterSpec }, text: line, ...parsed });
      continue;
    }

    // Auslöser
    // „discards a noncreature, nonland card, …“: das erste Komma gehört noch zur Bedingung
    const trigger = line.match(/^(When|Whenever|At) (.+? a noncreature, nonland card), (.+)$/) ?? line.match(/^(When|Whenever|At) (.+?), (.+)$/);
    if (trigger) {
      const condition = trigger[2].toLowerCase();
      const events = /^~ enters( the battlefield)? or attacks$/.test(condition)
        ? [triggerEvent(trigger[1], "~ enters"), triggerEvent(trigger[1], "~ attacks")]
        : /^(?:your commander|a commander you control) enters or attacks$/.test(condition)
          ? [{ event: "creatureEnters", scope: { owner: "you", another: false, commander: true } }, { event: "creatureAttacks", scope: { owner: "you", another: false, commander: true } }]
          : /^~ enters( the battlefield)? or dies$/.test(condition)
          ? [triggerEvent(trigger[1], "~ enters"), triggerEvent(trigger[1], "~ dies")]
          : /^~ (attacks or blocks|blocks or becomes blocked|attacks or becomes blocked)$/.test(condition)
          ? condition.slice(2).split(" or ").map(part => triggerEvent(trigger[1], `~ ${part}`))
          : /^an? .+ enters or attacks$/.test(condition)
          ? // „Whenever a creature you control of the chosen type enters or attacks“
            ["enters", "attacks"].map(verb => triggerEvent(trigger[1], condition.replace(/enters or attacks$/, verb)))
          : /^.+? and (?:whenever|at the) .+$/.test(condition)
          ? // „When ~ enters and whenever you cast …“ / „When ~ enters and at the beginning of your upkeep“: zwei Auslöser, ein Effekt
            (() => {
              const both = condition.match(/^(.+?) and (whenever|at) (.+)$/);
              return [triggerEvent(trigger[1], both[1]), triggerEvent(both[2] === "at" ? "At" : "Whenever", both[3])];
            })()
          : [triggerEvent(trigger[1], condition)];
      if (events.every(Boolean)) {
        if (events.some(event => event.multi)) events.splice(0, events.length, ...events.flatMap(event => event.multi ?? [event]));
        const selfEvent = events.every(event => (event.sub?.self && !event.sub.spec && !event.sub.host) || event.event === "selfCast" || ["etb", "attacks", "blocks", "dealsCombatDamage", "dies", "leaves", "dealtDamage", "selfCounter", "becomesBlocked", "becomesTarget", "dealsDamage"].includes(event.event));
        const effectText = selfEvent ? ownPronouns(trigger[3]).replace(/^(you may )?sacrifice it\.?$/i, "$1sacrifice ~") : trigger[3];
        pronoun = pronounOf(events, selfEvent, effectText);
        let parsed;
        try {
          parsed = governAll(effectText, parseEffectText(selfEvent ? ownStats(effectText) : effectText));
        } finally {
          pronoun = null;
        }
        if (parsed.specs.filter(spec => spec.limitGroup === undefined && spec.share === undefined).length <= 3) {
          for (const event of events) result.triggers.push({ ...event, text: line, ...parsed });
          continue;
        }
      }
    }
    if (commonLine(line, result, COMMON_HELPERS) || laterLine(line, result, COMMON_HELPERS) || moreLine(line, result, COMMON_HELPERS) || mechLine(line, result, COMMON_HELPERS) || replaceLine(line, result, COMMON_HELPERS)) continue;
    const generic = genericStatic(line);
    if (!generic && (tapLine(line, result, COMMON_HELPERS) || costLine(line, result, COMMON_HELPERS) || discountLine(line, result, COMMON_HELPERS) || limitLine(line, result, COMMON_HELPERS))) continue;
    const other = generic ? null : splitOtherwise(line);
    if (other) {
      const cond = COMMON_HELPERS.condition(other.cond);
      const part = {};
      if (cond && limitLine(other.right, part, COMMON_HELPERS) && parseCardText({ name: "~", typeLine, oracleText: other.left }).notes.length === 0) {
        result.limits = [...(result.limits ?? []), ...part.limits.map(rule => ({ ...rule, cond: { kind: "not", cond } }))];
        lines.push(other.left);
        continue;
      }
    }
    if (!generic) {
      const pair = splitLimits(line).find(([left, right]) => limitLine(right, {}, COMMON_HELPERS) && parseCardText({ name: "~", typeLine, oracleText: left }).notes.length === 0);
      if (pair) {
        limitLine(pair[1], result, COMMON_HELPERS);
        lines.push(pair[0]);
        continue;
      }
    }
    if (!generic && (damageLine(line, result, COMMON_HELPERS) || preventLine(line, result, COMMON_HELPERS))) continue;
    if (!generic && broadLine(line, result, { ...COMMON_HELPERS, quotesOwnName })) continue;
    if (!generic && popularLine(line, result, { ...COMMON_HELPERS, parseCard: parseCardText })) continue;
    if (generic) {
      result.statics.push(generic);
      continue;
    }
    result.notes.push(line);
  }
  for (const modal of chapterModals) {
    const numbers = modal.chapters.map(item => ({ I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 })[item.toUpperCase()]);
    const modes = modal.modes.map(text => ({ label: text, ...parseEffectText(text) }));
    result.saga = { max: Math.max(result.saga?.max ?? 0, ...numbers) };
    for (const chapter of numbers) result.triggers.push({ event: "chapter", chapter, text: modal.line, modes, ...(modal.random ? { random: true } : {}), effects: [], specs: [], unparsed: modes.flatMap(mode => mode.unparsed) });
  }
  for (const modal of modalTriggers) {
    const events = flatEvents(modal.condition === "~ attacks or blocks" ? [triggerEvent(modal.word, "~ attacks"), triggerEvent(modal.word, "~ blocks")] : modal.condition === "~ enters or attacks" ? [triggerEvent(modal.word, "~ enters"), triggerEvent(modal.word, "~ attacks")] : [triggerEvent(modal.word, modal.condition)]);
    const modes = modal.modes.map(text => ({ label: text, ...parseEffectText(text) }));
    if (events.every(Boolean) && modes.every(mode => mode.specs.length <= 2)) for (const event of events) result.triggers.push({ ...event, text: modal.line, modes, ...(modal.fresh ? { fresh: true } : {}), ...(modal.pick > 1 ? { pick: modal.pick } : {}), ...(modal.commanderPick ? { commanderPick: modal.commanderPick } : {}), ...(modal.range ? { range: modal.range } : {}), ...(modal.random ? { random: true } : {}), effects: [], specs: [], unparsed: modes.flatMap(mode => mode.unparsed) });
    else result.notes.push(`${modal.word} ${modal.condition}, choose one — ${modal.modes.join(" • ")}`);
  }
  for (const tier of tiers) {
    for (const line of tier.lines) {
      const words = line.split(/[,;]/).map(part => part.trim().toLowerCase());
      if (words.length > 0 && words.every(word => KEYWORDS.includes(word))) {
        result.tiers = [...(result.tiers ?? []), { n: tier.n, kws: words }];
        continue;
      }
      const sub = parseCardText({ name, typeLine, oracleText: line });
      for (const item of sub.triggers) result.triggers.push({ ...item, minCharge: tier.n });
      for (const item of sub.statics) result.statics.push({ ...item, minCharge: tier.n });
      for (const item of sub.activated) result.activated.push({ ...item, index: result.activated.length, minCharge: tier.n });
      for (const note of sub.notes) result.notes.push(`${tier.n}+ | ${note}`);
    }
  }
  if (result.returnExiled) {
    for (const trigger of result.triggers) for (const effect of trigger.effects) if (effect.type === "exile") effect.until = true;
  }
  // Aura mit „Other creatures …“ (Vampirism): gemeint sind alle außer der verzauberten Kreatur, das kann die Engine noch nicht
  if (result.aura && result.statics.some(item => item.scope === "youOther")) {
    result.statics = result.statics.filter(item => item.scope !== "youOther");
    result.notes.push("Other creatures (außer der verzauberten Kreatur)");
  }
  return checkOverload(result);
}

export { parseManaCost };
