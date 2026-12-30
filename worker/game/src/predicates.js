/**
 * Aussagen über Permanents: „gets +2/+2 and has flying, can't be blocked, is a Zombie in addition to its other types and has "…"“.
 *
 * Dieselbe Form steckt in Dauereffekten („Equipped creature …“, „As long as …, ~ …“) und in Effekten bis zum Zugende
 * („Until end of turn, target creature …“). `parsePredicate` zerlegt sie in Bausteine:
 * { p, th, perQ, kws, revokes, lend, shape } – oder `null`, sobald ein Teil nicht verstanden wird.
 */
import { KEYWORDS } from "./cardFacts.js";
import { parseForEach } from "./quantity.js";
import { protectionRule } from "./stapleText.js";

const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const CARD_TYPES = ["artifact", "creature", "enchantment", "land", "planeswalker"];
const LAND_WORDS = ["plains", "island", "swamp", "mountain", "forest", "desert", "gate", "cave", "town"];
const OBJECT_WORDS = ["equipment", "vehicle", "aura", "treasure", "food", "clue", "blood", "map", "shrine", "saga", "junk", "powerstone", "gold"];
const NUMBERS = { an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const numberOf = word => (/^\d+$/.test(word) ? Number(word) : NUMBERS[word] ?? null);
const cap = word => word.charAt(0).toUpperCase() + word.slice(1);

export const emptyPredicate = () => ({ p: 0, th: 0, kws: [], revokes: [], lend: null, shape: null, perQ: null });

/** „3/3 green Elk creature named X“, „artifact in addition to its other types“, „white“, „every creature type“. */
export function parseShape(text, h) {
  let rest = text.trim().toLowerCase();
  const shape = {};
  let m;
  if ((m = rest.match(/^(.*?),? (?:and |that )?(?:it's|they're|that's|that are|it is) still (?:an? )?(?:lands?|artifacts?|enchantments?|planeswalkers?)$/))) [shape.keep, rest] = [true, m[1]];
  if ((m = rest.match(/^(.*?),? ?in addition to (?:its|their) other (?:creature |land )?(colors and types|types and colors|types|colors|types and abilities)$/))) {
    shape.keep = true;
    if (/colors/.test(m[2])) shape.keepColors = true;
    rest = m[1];
  }
  if ((m = rest.match(/^(.*?) with base power and toughness (\d+|x)\/(\d+|x)$/))) {
    [shape.p, shape.th] = [m[2], m[3]].map(value => (value === "x" ? "X" : Number(value)));
    rest = m[1];
  }
  if ((m = rest.match(/^(.*?) named ([a-z' -]+)$/))) [shape.name, rest] = [m[2].replace(/(^|[ -])[a-z]/g, c => c.toUpperCase()), m[1]];
  if (/^(?:every|all) creature types?$/.test(rest)) return { ...shape, allTypes: true, keep: true };
  if (/^all colors$/.test(rest)) return { ...shape, colors: ["W", "U", "B", "R", "G"], colorsOnly: true };
  rest = rest.replace(/^(?:an?|the) /, "");
  if ((m = rest.match(/^(legendary )?(\d+|x)\/(\d+|x) (.+)$/))) {
    [shape.p, shape.th] = [m[2], m[3]].map(value => (value === "x" ? "X" : Number(value)));
    rest = `${m[1] ?? ""}${m[4]}`;
  }
  const types = [];
  const subtypes = [];
  const colors = [];
  for (const word of rest.replace(/,/g, " ").split(/\s+/).filter(Boolean)) {
    const single = word.replace(/(?<!zomb|faer)ies$/, "y").replace(/ves$/, "f").replace(/men$/, "man").replace(/s$/, "");
    if (word === "and") continue;
    if (COLORS[word]) colors.push(COLORS[word]);
    else if (word === "colorless") shape.colorless = true;
    else if (word === "legendary") shape.legendary = true;
    else if (CARD_TYPES.includes(word) || CARD_TYPES.includes(single)) types.push(CARD_TYPES.includes(word) ? word : single);
    else if (LAND_WORDS.includes(word) || OBJECT_WORDS.includes(word)) subtypes.push(word);
    else if (h.isSubtype(word) || h.isSubtype(single)) subtypes.push(h.isSubtype(word) ? word : single);
    else return null;
  }
  if (types.length) shape.types = types;
  if (subtypes.length) shape.subtypes = subtypes;
  if (colors.length) shape.colors = colors;
  if (!types.length && !subtypes.length && (colors.length || shape.colorless)) shape.colorsOnly = true;
  // „becomes an artifact creature“ behält die bisherigen Typen (Regel 205.1b)
  if (types.includes("artifact") && types.includes("creature")) shape.keep = true;
  return Object.keys(shape).length > 0 ? shape : null;
}

/** Ein Eintrag hinter „has/have/gains“: Schlüsselwort, Schutz oder eine Fähigkeit („ward {2}“, "…"). */
function addAbility(out, item, quotes, h) {
  const quoted = item.match(/^⟦(\d+)⟧$/);
  if (!quoted && KEYWORDS.includes(item)) return out.kws.push(item) > 0;
  let m;
  if ((m = item.match(/^protection from (.+)$/))) {
    if (m[1] === "the chosen color") return out.kws.push("protection:chosen") > 0;
    if (/^(?:all|each) colors?$/.test(m[1])) return out.kws.push("protection:colors") > 0;
    const color = COLORS[m[1]];
    const rule = color ? null : protectionRule(m[1], h);
    return color || rule ? out.kws.push(color ? `protection:${color}` : `protection:${JSON.stringify(rule)}`) > 0 : false;
  }
  const lend = h.lendOf(quoted ? quotes[Number(quoted[1])] : cap(item));
  if (!lend) return false;
  out.kws.push(...lend.kws);
  const now = out.lend ?? { triggers: [], activated: [] };
  out.lend = {
    ...now, ...lend,
    triggers: [...now.triggers, ...lend.triggers],
    activated: [...now.activated, ...lend.activated],
    manaAbilities: [...(now.manaAbilities ?? []), ...(lend.manaAbilities ?? [])]
  };
  delete out.lend.kws;
  if (out.lend.manaAbilities.length === 0) delete out.lend.manaAbilities;
  return true;
}

/** „can't …“, „attacks each combat if able“: Einschränkungen als Schlüsselwörter, die der Kampf auswertet. */
function addRestriction(out, text) {
  let m;
  const push = (...words) => out.kws.push(...words) > 0;
  if (text === "can't be blocked") return push("unblockable");
  if (text === "can't block") return push("cant-block");
  if (text === "can't attack") return push("cant-attack");
  if (text === "can't attack or block") return push("cant-attack", "cant-block");
  if (text === "can't attack, block, or crew vehicles") return push("cant-attack", "cant-block");
  if (/^can't attack you(?: or planeswalkers you control)?$/.test(text)) return push("cant-attack-host");
  if (/^(?:attacks?|must attack) each (?:combat|turn) if able$|^attacks? if able$|^must attack if able$/.test(text)) return push("must-attack");
  if (/^must be blocked if able$/.test(text)) return push("must-be-blocked");
  if (text === "can't be blocked by more than one creature") return push("one-blocker");
  if (text === "can't be blocked except by two or more creatures") return push("menace");
  if ((m = text.match(/^can't be blocked by creatures with power (\d+) or (less|greater)$/))) return push(m[2] === "less" ? `block-min-power:${Number(m[1]) + 1}` : `block-max-power:${Number(m[1]) - 1}`);
  if ((m = text.match(/^can block an additional (?:([a-z]+|\d+) )?creatures?(?: each combat| this turn)?$/)) && (!m[1] || numberOf(m[1]))) return push(`extra-block:${m[1] ? numberOf(m[1]) : 1}`);
  if (/^can block any number of creatures(?: each combat| this turn)?$/.test(text)) return push("extra-block:99");
  if (/^can attack as though (?:it|they) didn't have defender$/.test(text)) return push("ignore-defender");
  if (/^(?:doesn't|don't) untap during (?:its controller's|their controllers'|your) untap steps?$/.test(text)) return push("no-untap");
  if (/^(?:its|their) activated abilities can't be activated$/.test(text)) return push("no-activate");
  if (/^(?:its|their) activated abilities can't be activated unless they're mana abilities$/.test(text)) return push("no-activate-nonmana");
  if (/^(?:assigns?|deals?) combat damage equal to (?:its|their) toughness rather than (?:its|their) power$/.test(text)) return push("toughness-damage");
  return false;
}

/**
 * @param {string} body Aussage ohne Subjekt, beginnend mit einem Verb („gets +1/+1 and has flying“)
 * @returns {object|null}
 */
export function parsePredicate(body, h) {
  const quotes = [];
  let text = body.trim().replace(/"([^"]+)"/g, (all, inner) => `⟦${quotes.push(inner) - 1}⟧`).replace(/\{[^}]*\}/g, all => all.toUpperCase());
  text = text.replace(/[A-Z](?![^{]*\})/g, c => c.toLowerCase()).replace(/\.$/, "");
  // Verbindungen, die kein neuer Teilsatz sind, vor dem Trennen schützen
  text = text
    .replace(/power and toughness/g, "power&toughness")
    .replace(/colors and types/g, "colors&types")
    .replace(/types and (?=colors|abilities)/g, "types&")
    .replace(/\b(white|blue|black|red|green),? and (?=white|blue|black|red|green)/g, "$1&")
    .replace(/(?<=protection from [a-z& ]+?),? and from (?=[a-z])/g, ", protection from ")
    .replace(/(?<=protection from [a-z]+), from /g, ", protection from ")
    .replace(/can't attack, block, or crew vehicles/g, "can't attack or block");
  const restore = part => part.replace(/power&toughness/g, "power and toughness").replace(/colors&types/g, "colors and types").replace(/types&/g, "types and ").replace(/\b(white|blue|black|red|green)&/g, "$1 and ");
  const parts = text.split(/,\s*(?:and\s+)?|\s+and\s+/).map(part => restore(part.trim())).filter(Boolean);
  const out = emptyPredicate();
  let mode = null;
  for (let i = 0; i < parts.length; i += 1) {
    let part = parts[i].replace(/^it (?=has|gets|is|can't|loses|gains)/, "").replace(/^it's /, "is ").replace(/^they're /, "is ");
    let m;
    if ((m = part.match(/^gets? ([+-](?:\d+|x))\/([+-](?:\d+|x))(?: for each (.+))?$/))) {
      const value = word => (/x/.test(word) ? (word[0] === "-" ? "-X" : "X") : Number(word));
      const [p, th] = [value(m[1]), value(m[2])];
      mode = null;
      if (!m[3]) {
        if (out.p !== 0 || out.th !== 0) return null;
        [out.p, out.th] = [p, th];
        continue;
      }
      // „for each Aura and Equipment attached to it“: die Aufzählung kann selbst ein „and“ enthalten
      let q = parseForEach(m[3], phrase => h.parseTargetSpec(phrase));
      if (!q && parts[i + 1]) {
        q = parseForEach(`${m[3]} and ${parts[i + 1]}`, phrase => h.parseTargetSpec(phrase));
        if (q) i += 1;
      }
      if (!q || out.perQ || typeof p !== "number" || typeof th !== "number") return null;
      out.perQ = { p, th, q };
      continue;
    }
    if ((m = part.match(/^(?:has|have|is|are) base power and toughness (\d+|x)\/(\d+|x)$/))) {
      out.shape = { ...(out.shape ?? {}), p: m[1] === "x" ? "X" : Number(m[1]), th: m[2] === "x" ? "X" : Number(m[2]) };
      mode = null;
      continue;
    }
    if (/^(?:loses?|lose) all (?:other )?abilities$/.test(part)) {
      out.shape = { ...(out.shape ?? {}), loseAll: true };
      mode = null;
      continue;
    }
    if (/^(?:loses?) all (?:other )?(?:card |creature )*types$/.test(part)) {
      mode = null;
      continue; // steckt schon in der neuen Typangabe ohne „in addition“
    }
    if ((m = part.match(/^(?:isn't|aren't) (?:an? )?(creature|artifact|land|legendary)s?$/))) {
      out.shape = { ...(out.shape ?? {}), notTypes: [...(out.shape?.notTypes ?? []), m[1]] };
      mode = null;
      continue;
    }
    if (/^(?:is|are) goaded$/.test(part)) {
      out.kws.push("must-attack", "goaded-host");
      continue;
    }
    if (/^(?:is|are) (?:an? )?/.test(part) || /^becomes? /.test(part)) {
      const tail = part.replace(/^(?:is|are|becomes?) /, "");
      const withAt = tail.search(/ with (?!base)/);
      let shape = parseShape(withAt === -1 ? tail : tail.slice(0, withAt), h);
      // „is an Aura and Elf in addition …“ oder „a 3/3 blue Ox creature, in addition to its other colors and types“
      if (parts[i + 1] && withAt === -1 && (!shape || /^in addition|^[a-z ]+ in addition to/.test(parts[i + 1]))) {
        const joined = parseShape(`${tail} and ${parts[i + 1]}`.replace(/ and in addition/, " in addition"), h);
        if (joined) [shape, i] = [joined, i + 1];
      }
      if (!shape) return null;
      out.shape = { ...(out.shape ?? {}), ...shape };
      mode = null;
      if (withAt !== -1) {
        mode = "has";
        part = `has ${tail.slice(withAt + 6)}`;
      } else continue;
    }
    if (addRestriction(out, part)) {
      mode = null;
      continue;
    }
    if ((m = part.match(/^(has|have|gains?|loses?|lose) (.+)$/))) {
      mode = /^lose/.test(m[1]) ? "loses" : "has";
      part = m[2];
    } else if (mode === null) return null;
    if (mode === "loses") {
      if (!KEYWORDS.includes(part)) return null;
      out.revokes.push(part);
      continue;
    }
    if (!addAbility(out, part.replace(/^(?:a|an) (?=⟦)/, ""), quotes, h)) return null;
  }
  return out;
}

/** Wirkt die Aussage überhaupt (sonst wurde der Satz nur scheinbar verstanden)? */
export const predicateWorks = pred => Boolean(pred && (pred.p || pred.th || pred.perQ || pred.kws.length || pred.revokes.length || pred.lend || pred.shape));

/** Leere Felder entfernen, damit das Regelobjekt klein bleibt. */
export function slimPredicate(pred) {
  const out = { p: pred.p, th: pred.th, kws: pred.kws };
  if (pred.revokes.length) out.revokes = pred.revokes;
  if (pred.perQ) out.perQ = pred.perQ;
  if (pred.lend) out.lend = pred.lend;
  if (pred.shape) out.shape = pred.shape;
  return out;
}
