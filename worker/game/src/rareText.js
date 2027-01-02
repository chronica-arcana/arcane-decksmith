/**
 * Kartenpaket 12: seltenere Texte aus den 5.000 meistgespielten Karten. Wird von peakText.js als letzte Station gefragt.
 * Wirkungen stehen in rareEffects.js.
 */
import { lower } from "./popularText.js";
import { describeScript, scriptSentence } from "./scripts.js";
import { describeFam } from "./familyEffects.js";
import { describeWave } from "./waveEffects.js";
import { waveCondition, waveLine, waveQuantity, waveTrigger } from "./waveText.js";
import { familyCondition, familyHelpers, familyLine, familyQuantity, familySentence, familyTrigger } from "./familyText.js";
import { addAlt } from "./keywordText.js";

const clean = raw => raw.trim().replace(/\.$/, "");
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, fifty: 50, hundred: 100 };
const numOf = word => (/^\d+$/.test(word) ? Number(word) : NUM[word] ?? null);
const COST = "(?:\\{[^}]+\\})+";
const LATIN = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const rare = (what, more = {}) => ({ kind: "rare", what, ...more });

/** Ganze Zeilen: `true`/Liste neuer Zeilen = erledigt, `null` = nicht zuständig. */
export function rareLine(line, result, h) {
  const raw = line.trim();
  const s = lower(line);
  let m;
  // ---------- Alternative Kosten ----------
  if ((m = raw.match(new RegExp(`^(prowl|freerunning) (${COST})$`, "i")))) {
    const what = m[1].toLowerCase();
    return Boolean(addAlt(result, { mana: m[2], after: what, cond: rare(what), label: `${m[1]} ${m[2]}` }) ?? true);
  }
  if ((m = raw.match(new RegExp(`^web-slinging (${COST})$`, "i")))) {
    addAlt(result, { mana: m[1], extras: [{ kind: "return", n: 1, spec: { kind: "creature", tapped: true } }], label: `Web-slinging ${m[1]}` });
    return true;
  }
  if (s === "storm") return (result.storm = true);
  // ---------- Kommandanten ----------
  if ((m = raw.match(/^commander creatures you own have (".+")\.?$/i))) {
    const parts = m[1].split(/" and "/).map(part => part.replace(/^"|"$/g, ""));
    const lines = parts.map(part => `Commanders you control have "${part}"`);
    // Dauerwirkungen für andere Kreaturen gelten, solange der Kommandant da ist
    if (parts.every(part => /^(?:other )?creatures you control |^creature tokens you control /i.test(part))) return parts.map(part => `As long as you control your commander, ${part[0].toLowerCase()}${part.slice(1)}`);
    return parts.length === 1 && /^(?:when|whenever|at) /i.test(parts[0]) ? lines : null;
  }
  // ---------- Wirken aus dem Friedhof ----------
  const lend = rule => Boolean((result.graveLend = [...(result.graveLend ?? []), rule]));
  const PERMANENTS = ["artifact", "battle", "creature", "enchantment", "planeswalker"];
  const SPELLS = ["instant", "sorcery"];
  const kindOf = words => (words === "nonland" ? {} : words === "nonland permanent" ? { filter: { anyTypes: PERMANENTS } } : /^instant (?:and|or) sorcery$/.test(words) ? { filter: { anyTypes: SPELLS } } : PERMANENTS.includes(words) ? { filter: { anyTypes: [words] } } : null);
  if ((m = s.match(/^each (.+?) card in your graveyard has escape\. the escape cost is equal to the card's mana cost plus exile (\w+) other cards from your graveyard$/)) && kindOf(m[1]) && numOf(m[2])) return lend({ ...kindOf(m[1]), extras: [{ kind: "exileGrave", n: numOf(m[2]) }] });
  if ((m = s.match(/^(during your turn, )?(?:each )?(.+?) cards? in your graveyard (?:has|have) (flashback|retrace)(?:\. (?:the|its) flashback cost is equal to (?:that card's|the card's|its) mana cost)?$/))) {
    const words = m[2].split(" and ");
    const kind = kindOf(m[2]) ?? (words.every(word => h.isSubtype(word)) ? { words } : null);
    if (kind && (m[3] === "retrace" || /mana cost$/.test(s))) return lend({ ...kind, ...(m[1] ? { myTurn: true } : {}), ...(m[3] === "retrace" ? { extras: [{ kind: "discard", n: 1, what: "land" }] } : { exileAfter: true }) });
  }
  if (/^during each of your turns, you may play a land and cast a permanent spell of each permanent type from your graveyard$/.test(s)) {
    result.graveLandOnce = true;
    return lend({ filter: { anyTypes: PERMANENTS }, myTurn: true, perType: true });
  }
  if (/^during your turn, you may cast instant and sorcery spells from your graveyard by paying 1 life in addition to their other costs$/.test(s)) return lend({ filter: { anyTypes: SPELLS }, myTurn: true, extras: [{ kind: "life", n: 1 }] });
  if (/^once during each of your turns, you may cast an instant or sorcery spell from your graveyard\. if a spell cast this way would be put into your graveyard, exile it instead$/.test(s)) {
    result.gyCastOnce = { filter: { anyTypes: SPELLS }, exileAfter: true };
    return true;
  }
  // ---------- Dauerregeln ----------
  if (/^your life total can't change$/.test(s)) return (result.lifeFixed = true);
  if ((m = s.match(/^any player may cast (?:([a-z]+) )?spells as though they had flash$/))) {
    result.flashFor = m[1] ? { words: [m[1]], any: true } : { all: true, words: [], any: true };
    return true;
  }
  if ((m = s.match(/^you may cast (white|blue|black|red|green) creature spells as though they had flash$/))) {
    result.flashFor = { words: ["creature"], color: LATIN[m[1]] };
    return true;
  }
  if (/^creature cards you own that aren't on the battlefield have flash$/.test(s)) {
    result.flashFor = { words: ["creature"] };
    return true;
  }
  if ((m = s.match(/^when ~ has (\w+) or more ([a-z]+) counters on it, you win the game$/)) && numOf(m[1])) {
    result.reaches = [...(result.reaches ?? []), { counter: m[2], n: numOf(m[1]), effects: [{ type: "winGame" }] }];
    return true;
  }
  if ((m = raw.match(/^creatures you control that are ([a-z]+)s and\/or tokens (get .+)$/i))) return [`${m[1]}s and tokens you control ${m[2]}`];
  if ((m = raw.match(/^during your turn, ~ and (.+? you control) (have .+,.+)$/i))) return [`During your turn, ~ ${m[2].replace(/^have/, "has")}`, `During your turn, other ${m[1]} ${m[2]}`];
  if ((m = raw.match(/^(as long as .+?), ~ gets ([+-]\d+\/[+-]\d+) and ((?:other )?creatures you control (?:get|have) .+)$/i))) return [`${m[1]}, ~ gets ${m[2]}.`, `${m[1]}, ${m[3]}`];
  if ((m = raw.match(/^(as long as you have \d+ or more life, equipped creature gets [+-]\d+\/[+-]\d+ and has [a-z ]+?) and "(prevent all damage that would be dealt to) ~\."$/i))) return null;
  if ((m = raw.match(/^whenever you attack with ~ and another ([a-z]+) creature, (.+)$/i))) return [`Whenever ~ attacks, if another attacking ${m[1]} creature is with it, ${m[2]}`];
  if ((m = raw.match(/^whenever you play a legendary land or cast a legendary spell, (.+)$/i))) return [`Whenever you play a legendary land, ${m[1]}`, `Whenever you cast a legendary spell, ${m[1]}`];
  if ((m = raw.match(/^whenever you cast a spell from exile or a land you control enters from exile, (.+)$/i))) return [`Whenever you cast a spell from exile, ${m[1]}`, `Whenever a land you control enters from exile, ${m[1]}`];
  if ((m = raw.match(/^whenever you play a land or cast a spell from anywhere other than your hand, (.+)$/i))) return [`Whenever you cast a spell from anywhere other than your hand, ${m[1]}`, `Whenever you play a land from anywhere other than your hand, ${m[1]}`];
  if ((m = raw.match(/^when(?:ever)? a player casts a spell or a creature attacks, (.+)$/i))) return [`Whenever a player casts a spell, ${m[1]}`, `Whenever a creature attacks, ${m[1]}`];
  if ((m = raw.match(/^whenever a counter is put on a creature you control, (.+)$/i))) return [`Whenever one or more counters are put on a creature you control, ${m[1]}`];
  if ((m = raw.match(/^whenever ~ attacks while you have the most life or are tied for most life, (.+)$/i))) return [`Whenever ~ attacks, if no opponent has more life than you, ${m[1]}`];
  if ((m = raw.match(/^whenever you attack a player with one or more creatures with power (\d+) or greater, (.+)$/i))) return [`Whenever one or more creatures you control with power ${m[1]} or greater attack a player, ${m[2]}`];
  return familyLine(line, result, h) ?? waveLine(line, result, h);
}

export function rareCondition(raw) {
  const t = String(raw).toLowerCase().trim();
  let m;
  if (/^an opponent was dealt combat damage this turn$/.test(t)) return rare("hit", { who: "opp" });
  if ((m = t.match(/^(a player|an opponent) was dealt combat damage by an? ([a-z]+)(?: creature)? this turn$/))) return rare("hit", { who: m[1] === "a player" ? "any" : "opp", ...(m[2] === "legendary" ? { legendary: true } : { word: m[2] }) });
  if ((m = t.match(/^(a player|an opponent) discarded a card this turn$/))) return rare("discarded", { who: m[1] === "a player" ? "any" : "opp" });
  if ((m = t.match(/^you control (\w+) or more ([a-z]+)s with different names$/)) && numOf(m[1])) return rare("names", { n: numOf(m[1]), word: m[2] });
  if ((m = t.match(/^another attacking ([a-z]+) creature is with it$/))) return rare("withAttacker", { word: m[1] });
  if (/^no opponent has more life than (you|that player)$/.test(t)) return rare("topLife", { of: /that/.test(t) ? "subject" : "you" });
  if (/^(?:you(?:'ve| have))? ?drawn (?:at most )?two cards or fewer this turn$/.test(t)) return rare("drawsMax", { n: 2 });
  if ((m = t.match(/^you have fewer than (\w+) cards in hand$/)) && numOf(m[1])) return rare("handBelow", { n: numOf(m[1]) });
  return familyCondition(raw) ?? (familyHelpers() ? waveCondition(lower(raw), familyHelpers()) : null);
}

export function rareTrigger(condition, h) {
  let m;
  const again = text => h.triggerEvent("Whenever", text);
  const scope = owner => ({ owner, another: false });
  if (/^you draw your first or second card each turn$/.test(condition)) return { ...again("you draw a card"), needs: rare("drawsMax", { n: 2 }) };
  if (/^a land you control enters from exile$/.test(condition)) return { event: "landEnters", scope: scope("you"), needs: rare("cameFrom", { zone: "exile" }) };
  if (/^you play a land from anywhere other than your hand$/.test(condition)) return { event: "landEnters", scope: scope("you"), needs: rare("cameFrom", { zone: "notHand" }) };
  if (/^you play a legendary land$/.test(condition)) return { event: "landEnters", scope: scope("you"), needs: rare("cameFrom", { zone: "played", legendary: true }) };
  if (/^(?:one or more counters are|a counter is) put on ~$/.test(condition)) return { event: "countersPut", self: true, scope: scope("you"), needs: rare("isSelf") };
  if (/^one or more counters are put on a creature you control$/.test(condition)) return { event: "countersPut", scope: { ...scope("you"), creatureType: "creature" } };
  if (/^~ becomes tapped during your turn$/.test(condition)) return { ...again("~ becomes tapped"), needs: { kind: "yourTurn" } };
  if ((m = condition.match(/^an? ([a-z]+), ([a-z]+), ([a-z]+), or ([a-z]+) you control deals combat damage to a player$/)) && m.slice(1, 5).every(word => h.isSubtype(word))) {
    const found = again(`a ${m[1]} or ${m[2]} you control deals combat damage to a player`);
    const swap = value => (Array.isArray(value) && value.length === 2 && value.every(word => m.includes(word)) ? m.slice(1, 5) : value && typeof value === "object" ? (Array.isArray(value) ? value.map(swap) : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, swap(item)]))) : value);
    return found && swap(found);
  }
  return familyTrigger(condition, h) ?? waveTrigger(condition, h);
}

/** Mengenangaben */
export function rareQuantity(t, parseSpec) {
  let m;
  if (/^the number of cards named ~ in your graveyard$/.test(t)) return rare("namedGrave");
  if (/^the number of creatures named ~ you control$/.test(t)) return rare("namedHere");
  if (/^the number of nontoken creatures? that entered (?:the battlefield )?under your control this turn$/.test(t)) return rare("freshCreatures");
  if ((m = t.match(/^the number of other ([a-z]+)s, ([a-z]+)s, and ([a-z]+)s you control$/))) return rare("othersOf", { words: m.slice(1, 4) });
  if (/^the number of nontoken creatures? that died this turn$/.test(t)) return rare("diedNontoken");
  if (/^the number of opponents? who drew two or more cards this turn$/.test(t)) return rare("drewTwo");
  return familyQuantity(t, parseSpec) ?? (familyHelpers() ? waveQuantity(t, familyHelpers()) : null);
}

/** Zweck des Manas: wird vom Manaleser übernommen (`{T}: Add … Spend this mana only …`). */
const spendOf = (text, h) => h.manaSpend?.(`{T}: Add {C}. ${text}.`) ?? null;

export function rareSentence(raw, specs, h) {
  const s = lower(raw);
  const text = clean(raw);
  const mark = specs.length;
  const fail = () => {
    specs.length = mark;
    return null;
  };
  const script = scriptSentence(text, specs);
  if (script) return script;
  let m;
  // ---------- Mana ----------
  if (/^spend this mana only /.test(s)) {
    const spend = spendOf(text, h);
    return spend ? [{ type: "lockMana", spend }] : null;
  }
  if (/^this mana can't be spent to cast nonartifact spells$/.test(s)) return [{ type: "lockMana", spend: { cast: { anyTypes: ["artifact"] }, ability: {} } }];
  // ---------- Anzahl und Wahl ----------
  if ((m = s.match(/^defending player exiles (\w+) permanents? they control$/)) && numOf(m[1])) return [{ type: "exilesOwn", who: { k: "defending" }, n: numOf(m[1]) }];
  if (/^choose two target creatures controlled by different players\. return those creatures to their owners' hands$/.test(s)) return h.sentence("Return two target creatures controlled by different players to their owners' hands", specs);
  if ((m = s.match(/^you may choose new targets for target (instant or sorcery spell|spell or ability|spell)$/))) {
    specs.push({ kind: m[1] === "instant or sorcery spell" ? "instantOrSorcerySpell" : m[1] === "spell" ? "spell" : "spellOrAbility" });
    return [{ type: "retarget", t: specs.length - 1 }];
  }
  if ((m = s.match(/^triple target creature's (power|power and toughness) until end of turn$/))) {
    const t = h.addTarget(specs, "target creature");
    return t === null ? fail() : [{ type: "doubleStats", t, both: /toughness/.test(m[1]), times: 2 }];
  }
  if ((m = s.match(/^(put|exile) target (creature|artifact|permanent|nonland permanent|instant or sorcery|land)? ?card from (defending player's|that player's) graveyard( onto the battlefield( tapped)? under your control)?$/)) && (m[1] === "put") === Boolean(m[4])) {
    specs.push({ kind: "gyFilter", zone: m[3].startsWith("def") ? "defending" : "subject", filter: m[2] ? { anyTypes: m[2] === "permanent" ? ["creature", "artifact", "enchantment", "land", "planeswalker", "battle"] : m[2] === "nonland permanent" ? ["creature", "artifact", "enchantment", "planeswalker", "battle"] : m[2].split(" or ") } : {} });
    const t = specs.length - 1;
    return m[1] === "put" ? [{ type: "reanimate", t, to: "battlefield", counters: 0, anyGraveyard: true, ...(m[5] ? { tapped: true } : {}) }] : h.sentence("exile that card", specs) ?? fail();
  }
  if ((m = s.match(/^(target opponent|target player|that player) loses the game$/))) {
    if (m[1] === "that player") return [{ type: "losesGame", who: { k: "subject" } }];
    specs.push({ kind: m[1].slice(7) });
    return [{ type: "losesGame", who: { k: "target", t: specs.length - 1 } }];
  }
  if ((m = s.match(/^(destroy|exile) target creature that isn't an? ([a-z]+)(?:(?:,| or|, or) an? ([a-z]+)| or ([a-z]+))?$/))) {
    const words = [m[2], m[3] ?? m[4]].filter(Boolean);
    if (!words.every(word => h.isSubtype(word))) return null;
    specs.push({ kind: "creature", nonSubtypes: words });
    return [{ type: m[1], t: specs.length - 1 }];
  }
  if ((m = s.match(/^(destroy|exile|return) (target .+?) and all other (permanents|creatures|nonland permanents)( (?:that player|its controller) controls)? with the same name as that (?:permanent|creature)( to their owners' hands)?$/)) && (m[1] === "return") === Boolean(m[5])) {
    const t = h.addTarget(specs, m[2]);
    return t === null ? fail() : [{ type: "sameNamed", t, act: m[1], what: m[3], ...(m[4] ? { theirs: true } : {}) }];
  }
  if ((m = s.match(/^return an? (?:([a-z]+) )?card at random from your graveyard to (your hand|the battlefield)$/))) return [{ type: "randomGrave", ...(m[1] ? { card: m[1] } : {}), to: m[2] === "your hand" ? "hand" : "battlefield" }];
  if (/^choose a card at random in your graveyard\. put (?:it|that card) into your hand$/.test(s)) return [{ type: "randomGrave", to: "hand" }];
  if (/^return all cards exiled with ~ to their owners' hands$/.test(s)) return [{ type: "returnHeld", to: "hand" }];
  if (/^each player loses life equal to the number of creatures they controlled that were destroyed this way$/.test(s)) return [{ type: "lossPerGone" }];
  if (/^you gain life equal to the number of creatures you controlled that were destroyed this way$/.test(s)) return [{ type: "gainPerGone" }];
  if ((m = s.match(/^look at the top (\w+) cards of target (player|opponent)'s library, then put them back in any order$/)) && numOf(m[1])) {
    specs.push({ kind: m[2] });
    return [{ type: "orderTop", t: specs.length - 1, n: numOf(m[1]) }];
  }
  if ((m = s.match(/^creatures target (player|opponent) controls get ([+-]\d+)\/([+-]\d+) until end of turn$/))) {
    specs.push({ kind: m[1] });
    return [{ type: "pumpTheirs", t: specs.length - 1, p: Number(m[2]), th: Number(m[3]) }];
  }
  if ((m = s.match(/^(each opponent|each player|target player|target opponent|that player|you) gets? (\w+) rad counters?$/)) && numOf(m[2])) {
    const who = { "each opponent": { k: "eachOpp" }, "each player": { k: "each" }, "that player": { k: "subject" }, you: { k: "you" } }[m[1]];
    if (!who) specs.push({ kind: m[1].slice(7) });
    return [{ type: "rad", who: who ?? { k: "target", t: specs.length - 1 }, n: numOf(m[2]) }];
  }
  if ((m = s.match(/^blight (\d+)$/))) return h.sentence(`Put ${m[1] === "1" ? "a" : m[1]} -1/-1 counter${m[1] === "1" ? "" : "s"} on a creature you control`, specs);
  // ---------- „statt dessen“ ----------
  if ((m = s.match(/^destroy (?:that|target) creature if it has mana value (\d+) or less instead if (.+)$/)) && specs.length === 1) {
    const cond = h.condition(m[2]);
    return cond ? [{ type: "ifCond", cond, effects: [{ type: "ifCond", cond: { kind: "peak", what: "targetMv", t: 0, n: Number(m[1]) }, effects: [{ type: "destroy", t: 0 }] }] }] : null;
  }
  if ((m = s.match(/^counter target spell that wasn't cast from its owner's hand$/))) {
    specs.push({ kind: "spell", rare: "notFromHand" });
    return [{ type: "counterSpell", t: specs.length - 1 }];
  }
  specs.length = mark;
  return familySentence(raw, specs, h);
}

export function describeRare(effect) {
  if (effect.type === "script") return describeScript(effect);
  switch (effect.type) {
    case "lockMana": return "Dieses Mana zahlt nur für bestimmte Zauber oder Fähigkeiten.";
    case "exilesOwn": return `Der verteidigende Spieler schickt ${effect.n} seiner Permanents ins Exil.`;
    case "losesGame": return "Der Spieler verliert das Spiel.";
    case "sameNamed": return "Betrifft das Ziel und alle gleichnamigen Karten.";
    case "randomGrave": return "Eine zufällige Karte kehrt aus deinem Friedhof zurück.";
    case "returnHeld": return "Alle damit ins Exil geschickten Karten kehren auf die Hand zurück.";
    case "lossPerGone": return "Jeder Spieler verliert 1 Lebenspunkt je eigener zerstörter Kreatur.";
    case "gainPerGone": return "Du erhältst 1 Lebenspunkt je eigener zerstörter Kreatur.";
    case "orderTop": return `Ordne die obersten ${effect.n} Karten der Bibliothek des Ziels.`;
    case "pumpTheirs": return `Kreaturen des Ziels erhalten ${effect.p}/${effect.th} bis zum Zugende.`;
    case "rad": return `${effect.n} Strahlungsmarken.`;
    case "winGame": return "Du gewinnst das Spiel.";
    default: return describeFam(effect) ?? describeWave(effect, item => describeRare(item));
  }
}
