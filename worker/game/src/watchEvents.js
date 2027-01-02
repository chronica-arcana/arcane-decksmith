/**
 * Beobachtete Ereignisse: Auslöser der Form „Whenever <Karte oder Spieler> <tut etwas> (mit/an <Karte oder Spieler>)“.
 *
 * Der Parser liefert { event: "w:<Ereignis>", sub, who, … }; die Engine meldet jedes Ereignis über `emit` (gameLogic.js) und prüft die Felder:
 * – `sub`/`toSub`: Karte, die etwas tut bzw. der etwas geschieht: { self } | { host } | { spec, another } (auch kombiniert: eines genügt)
 * – `who`/`toWho`: Spieler relativ zum Beherrscher der Quelle: "you" | "opp" | "any"
 * – `combat`: true/false nur (Nicht-)Kampfschaden; `batch`: gleichzeitig nur einmal; `sum`: gleichzeitiger Schaden wird addiert
 * – `cond`: Zusatzbedingung („while …“, „during an opponent's turn“)
 */
import { mechEvent } from "./mechText.js";
import { parseCondition } from "./quantity.js";

const COUNTS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const countOf = word => (/^\d+$/.test(word) ? Number(word) : COUNTS[word] ?? null);
const HOST = /^(?:enchanted|equipped|fortified) (?:creature|land|artifact|permanent|enchantment|planeswalker|forest|vehicle)$/;
const CARDS = ["creature", "myCreature", "permanent", "artifact", "enchantment", "land", "planeswalker"];
/** Mehrzahl → Einzahl: das Hauptwort steht vor „you control“, „with …“ oder „that …“. */
const singular = phrase => {
  const [, noun, tail = ""] = phrase.match(/^(.+?)( (?:you control|your opponents control|an opponent controls|you don't control|with|that|named)\b.*)?$/);
  return `${/s$/.test(noun) && !/(?:ss|plains)$/.test(noun) ? noun.replace(/ies$/, "y").replace(/ves$/, "f").replace(/(?<=ch|sh|x)es$/, "").replace(/s$/, "") : noun}${tail.replace("your opponents control", "an opponent controls")}`;
};

/** Karte in Subjekt- oder Objektstellung; `null`, wenn sie nicht verstanden wird. */
export function watchSubject(text, h) {
  const phrase = text.trim();
  if (phrase === "~") return { self: true };
  if (HOST.test(phrase)) return { host: true };
  let m;
  if ((m = phrase.match(/^~ or (.+)$/)) && HOST.test(m[1])) return { self: true, host: true };
  if ((m = phrase.match(/^(a|an|another|~ or another|one or more|one or more other) (.+)$/))) {
    const many = m[1].startsWith("one or more");
    const noun = (many ? singular(m[2]) : m[2]).replace(/\b(?:spells?|cards?|players?|opponents?|sources?)\b.*/, "?").replace(/^commander you control$/, "creature you control");
    const commander = /^commanders? you control$/.test(m[2]);
    const token = noun.match(/^token( .+)?$/);
    const base = h.parseTargetSpec(token ? `target permanent${token[1] ?? ""}` : `target ${noun}`);
    if (!base || !CARDS.includes(base.kind) || base.subtypes?.some(word => !h.isSubtype(word))) return null;
    const spec = { ...base, ...(token ? { token: true } : {}), ...(commander ? { commander: true } : {}) };
    return { spec, ...(m[1] === "~ or another" ? { self: true } : {}), ...(/(?:^another|other)$/.test(m[1]) && m[1] !== "~ or another" ? { another: true } : {}), ...(many ? { many: true } : {}) };
  }
  return null;
}

const WHO = { you: "you", "an opponent": "opp", "a player": "any", "another player": "opp", "one of your opponents": "opp", "one or more opponents": "opp", "one or more of your opponents": "opp", "one or more players": "any", "each opponent": "opp" };
const withSub = sub => {
  const { many, ...rest } = sub;
  return { sub: rest, ...(many ? { batch: true } : {}) };
};

/** Schaden: „~ deals (combat) damage to a creature“, „a source you control deals noncombat damage to an opponent“, „you're dealt damage“. */
function damageEvent(condition, h) {
  let m;
  if ((m = condition.match(/^(.+?) deals? (combat |noncombat )?damage(?: to (.+))?$/))) {
    const kind = m[2] ? { combat: m[2] === "combat " } : {};
    const source = m[1].match(/^(?:a source|one or more sources)( you control| an opponent controls| your opponents control)?$/);
    const sub = source ? { sub: { any: true, ...(source[1] ? { ctrl: source[1] === " you control" ? "you" : "opp" } : {}) } } : watchSubject(m[1], h);
    if (!sub) return null;
    const from = source ? sub : withSub(sub);
    const object = m[3];
    if (!object) return { event: "w:damage", ...from, ...kind, sum: true };
    const target = object.replace(/ or (?:a )?(?:planeswalker|battle)(?: you control| they control)?$/, "");
    const walker = target !== object && object.includes("planeswalker");
    if (WHO[target]) return { event: "w:damage", ...from, ...kind, toWho: WHO[target], ...(walker ? { orWalker: true } : {}) };
    if (target === "a creature or opponent" || target === "a creature or a player") return null;
    const to = watchSubject(target, h);
    return to ? { event: "w:damage", ...from, ...kind, toSub: withSub(to).sub, ...(to.many ? { batch: true } : {}) } : null;
  }
  if ((m = condition.match(/^(.+?)(?: is| are|'re) dealt (combat |noncombat )?damage$/))) {
    const kind = m[2] ? { combat: m[2] === "combat " } : {};
    if (WHO[m[1]]) return { event: "w:damage", sub: { any: true }, ...kind, toWho: WHO[m[1]], sum: true };
    const to = watchSubject(m[1], h);
    return to ? { event: "w:damage", sub: { any: true }, ...kind, toSub: withSub(to).sub, sum: true, ...(to.many ? { batch: true } : {}) } : null;
  }
  return null;
}

function combatEvent(condition, h) {
  let m;
  if ((m = condition.match(/^(.+?) attacks?(?: a player)? and isn't blocked$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:unblocked", ...withSub(sub) } : null;
  }
  if ((m = condition.match(/^(.+?) blocks? or becomes blocked by (.+)$/))) {
    const [sub, by] = [watchSubject(m[1], h), watchSubject(m[2], h)];
    return sub && by ? { event: "w:blockPair", ...withSub(sub), toSub: withSub(by).sub, ...(/^one or more /.test(m[2]) ? { batch: true } : {}) } : null;
  }
  if ((m = condition.match(/^(.+?) (?:becomes|become) blocked(?: by (.+))?$/)) || (m = condition.match(/^(.+?) is blocked(?: by (.+))?$/))) {
    const sub = watchSubject(m[1], h);
    const by = m[2] ? watchSubject(m[2], h) : null;
    if (!sub || (m[2] && !by)) return null;
    return by ? { event: "w:blockedBy", ...withSub(sub), toSub: withSub(by).sub } : { event: "w:blocked", ...withSub(sub) };
  }
  if ((m = condition.match(/^(.+?) blocks?(?: (an? .+))?$/))) {
    const sub = watchSubject(m[1], h);
    const what = m[2] ? watchSubject(m[2], h) : null;
    if (!sub || (m[2] && !what)) return null;
    return what ? { event: "w:blocksWhat", ...withSub(sub), toSub: withSub(what).sub } : { event: "w:blocks", ...withSub(sub) };
  }
  if ((m = condition.match(/^~ and at least (one|two|three) other creatures? attack$/))) return { event: "w:attacks", sub: { self: true }, minAttackers: countOf(m[1]) + 1 };
  if ((m = condition.match(/^(a player|an opponent) attacks (you|one of your opponents|another player)$/))) return { event: "w:playerAttacked", who: WHO[m[1]], toWho: m[2] === "you" ? "you" : "opp", batch: true };
  if ((m = condition.match(/^(a player|an opponent) attacks(?: with (?:one or more )?creatures)?$/))) return { event: "w:declared", who: WHO[m[1]] };
  if ((m = condition.match(/^an opponent attacks (you|you or a planeswalker you control|you and\/or planeswalkers you control) with (two|three) or more creatures$/))) return { event: "w:playerAttacked", who: "opp", toWho: "you", batch: true, minAttackers: countOf(m[2]) };
  if ((m = condition.match(/^(.+?) attacks?( alone)?(?: (you|you or a planeswalker you control|one of your opponents|one of your opponents or a planeswalker they control|an opponent|a player))?(?: while (.+))?$/))) {
    if (m[1] === "you") {
      const cond = m[4] && !m[2] && !m[3] ? parseCondition(m[4], phrase => h.parseTargetSpec(phrase)) : null;
      return cond ? { event: "w:declared", who: "you", cond } : null;
    }
    const sub = watchSubject(m[1], h);
    if (!sub) return null;
    const cond = m[4] ? parseCondition(m[4], phrase => h.parseTargetSpec(phrase)) : null;
    if (m[4] && !cond) return null;
    const to = m[3]?.startsWith("you") ? "you" : /opponent/.test(m[3] ?? "") ? "opp" : null;
    return { event: "w:attacks", ...withSub(sub), ...(m[2] ? { alone: true } : {}), ...(to ? { toWho: to } : {}), ...(m[3] && !/planeswalker/.test(m[3]) ? { playerOnly: true } : {}), ...(cond ? { cond } : {}) };
  }
  return null;
}

/** „~ becomes tapped“, „you tap an untapped creature an opponent controls“, „a player taps a land for mana“. */
function tapEvent(condition, h) {
  let m;
  if ((m = condition.match(/^(.+?) becomes? (tapped|untapped)$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: m[2] === "tapped" ? "w:tapped" : "w:untapped", ...withSub(sub) } : null;
  }
  if ((m = condition.match(/^you tap (?:an|one or more) untapped creatures? an opponent controls$/))) return { event: "w:tapped", sub: { spec: { kind: "creature", ctrl: "opp" } }, byYou: true, ...(/one or more/.test(condition) ? { batch: true } : {}) };
  if ((m = condition.match(/^(you|an opponent|a player) taps? (~|an? .+?) for mana$/))) {
    const sub = watchSubject(m[2], h);
    return sub ? { event: "w:mana", ...withSub(sub), who: WHO[m[1]] } : null;
  }
  if ((m = condition.match(/^(.+?) is tapped for mana$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:mana", ...withSub(sub) } : null;
  }
  return null;
}

/** Zauber mit Zusätzen: Zone, Zeitpunkt, Ziele, „your first … each turn“. */
function castEvent(condition, h) {
  let m;
  if (condition === "you cast ~") return { event: "selfCast" };
  if (condition === "you play a card from exile" || condition === "you play a land or cast a spell from exile") return { multi: [{ event: "w:cast", who: "you", zone: "exile" }, { event: "w:play", who: "you", zone: "exile" }] };
  if (condition === "you play a land or cast a spell") return { multi: [{ event: "w:cast", who: "you" }, { event: "w:play", who: "you" }] };
  if ((m = condition.match(/^(you|an opponent|a player) plays? a land$/))) return { event: "w:play", who: WHO[m[1]] };
  if (!(m = condition.match(/^(you cast|an opponent casts|a player casts) (?:(your|their) (first|second|third) |an? )(.+)$/))) return null;
  const who = { "you cast": "you", "an opponent casts": "opp", "a player casts": "any" }[m[1]];
  const out = { event: "w:cast", who };
  let rest = m[4];
  const nth = m[3] ? { first: 1, second: 2, third: 3 }[m[3]] : 0;
  let c;
  if (nth) {
    if ((c = rest.match(/^(.+?) (?:each turn|during each of your turns|during each opponent's turn)$/))) {
      if (/your turns$/.test(rest)) out.when = "mine";
      if (/opponent's turn$/.test(rest)) out.when = "opp";
      rest = c[1];
    } else return null;
  } else if ((c = rest.match(/^(.+?) during (an opponent's turn|your turn|any turn other than their first turn)$/))) {
    if (/other than/.test(c[2])) return null;
    out.when = c[2] === "your turn" ? "mine" : "opp";
    rest = c[1];
  }
  if ((c = rest.match(/^(.+?spell|spell) (?:from anywhere other than (?:your|their) hand)$/))) [out.notZone, rest] = ["hand", c[1]];
  else if ((c = rest.match(/^(.+?spell|spell) from (?:your |a |their )?(hand|graveyard|exile)$/))) [out.zone, rest] = [c[2], c[1]];
  if ((c = rest.match(/^(.+?spell|spell) that targets (only )?(~|an? .+)$/))) {
    if (c[2] && c[3] !== "~" && !/^an? single /.test(c[3])) return null;
    const target = watchSubject(c[3].replace(/^an? single /, "a ").replace(/^a permanent or player$/, "?"), h);
    if (!target) return null;
    out.targets = target;
    if (c[2]) out.onlyTarget = true;
    rest = c[1];
  }
  if ((c = rest.match(/^(.*?)spell with \{x\} in its mana cost$/))) {
    out.filter = { hasX: true };
    rest = `${c[1]}spell`;
  } else if ((c = rest.match(/^(.*?)spell with power (\d+) or greater$/))) {
    out.filter = { powerMin: Number(c[2]) };
    rest = `${c[1]}spell`;
  }
  if ((c = rest.match(/^kicked (.*spell)$/))) [out.kicked, rest] = [true, c[1]];
  if (rest === "spell of the chosen color") [out.chosenColor, rest] = [true, "spell"];
  if (rest !== "spell") {
    const filter = h.castFilter(rest);
    if (!filter) return null;
    out.filter = { ...filter, ...(out.filter ?? {}) };
  }
  if (nth) out.nth = nth;
  return out;
}

/** Karte verlässt das Schlachtfeld oder kommt in den Friedhof. */
function leaveEvent(condition, h) {
  let m;
  if ((m = condition.match(/^a(?:nother)? creature dealt damage by ~ this turn dies$/))) return { event: "w:leaves", sub: { spec: { kind: "creature" } }, to: "graveyard", hitBySelf: true };
  if ((m = condition.match(/^a creature dealt damage by (equipped|enchanted) creature this turn dies$/))) return { event: "w:leaves", sub: { spec: { kind: "creature" } }, to: "graveyard", hitByHost: true };
  if ((m = condition.match(/^~ is put into (?:a|your) graveyard from (anywhere|your library|anywhere other than the battlefield)$/))) return { event: "w:graveyard", sub: { self: true }, ...(m[1] === "anywhere" ? {} : m[1] === "your library" ? { from: "library" } : { notFrom: "battlefield" }) };
  if ((m = condition.match(/^(a|one or more) (?:(.+?) )?cards? (?:is|are) (?:put into (your|an opponent's|a) graveyard(?: from (anywhere|your library|their library|anywhere other than the battlefield))?|(milled))$/))) {
    const filter = m[2] ? h.castFilter(`${m[2]} spell`) : null;
    if (m[2] && !filter) return null;
    const from = m[5] || /library/.test(m[4] ?? "") ? { from: "library" } : /other than/.test(m[4] ?? "") ? { notFrom: "battlefield" } : {};
    return { event: "w:graveyard", sub: { any: true }, who: { your: "you", "an opponent's": "opp" }[m[3]] ?? "any", ...(filter ? { filter } : {}), ...from, ...(m[1] === "a" ? {} : { batch: true }) };
  }
  if ((m = condition.match(/^(.+?) (dies?|leaves? the battlefield|(?:is|are) put into (?:a|(your|an opponent's)) graveyard(?: from the battlefield)?|dies or is put into exile(?: from the battlefield)?|(?:is|are) put into exile from the battlefield)$/))) {
    const sub = watchSubject(m[1], h);
    if (!sub) return null;
    const to = /^leaves?/.test(m[2]) ? {} : /^dies or/.test(m[2]) ? { to: "graveyardOrExile" } : /exile/.test(m[2]) ? { to: "exile" } : { to: "graveyard" };
    return { event: "w:leaves", ...withSub(sub), ...to, ...(m[3] ? { home: m[3] === "your" ? "you" : "opp" } : {}) };
  }
  if ((m = condition.match(/^(.+?) enters? from (a|your) graveyard$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:enters", ...withSub(sub), fromGraveyard: m[2] === "your" ? "you" : "any" } : null;
  }
  if ((m = condition.match(/^(.+?) enters? tapped(?: under your control)?$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:enters", ...withSub(sub), tapped: true } : null;
  }
  if ((m = condition.match(/^(.+?) enters?$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:enters", ...withSub(sub) } : null;
  }
  return null;
}

const PLAYER_EVENTS = {
  "you scry": ["w:scry"],
  "you surveil": ["w:surveil"],
  "you scry or surveil": ["w:scry", "w:surveil"],
  "you commit a crime": ["w:crime"],
  "you proliferate": ["w:proliferate"],
  "you roll one or more dice": ["w:dice"],
  "you get one or more {e}": ["w:energy"],
  "you gain life for the first time each turn": ["w:firstGain"],
  "you lose life for the first time each turn": ["w:firstLoss"]
};

/** Aktivierte Fähigkeiten (keine Manafähigkeiten): die Engine meldet nur Fähigkeiten, die auf den Stapel gehen. */
function abilityEvent(condition, h) {
  let m;
  if ((m = condition.match(/^(you|an opponent|a player) activates? an? (?:ability(?: that isn't a mana ability)?|(loyalty) ability)$/))) return { event: "w:ability", who: WHO[m[1]], ...(m[2] ? { act: m[2] } : {}) };
  if ((m = condition.match(/^you activate an ability of (.+?)(?: that isn't a mana ability)?$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:ability", who: "you", ...withSub(sub) } : null;
  }
  if ((m = condition.match(/^an ability of (.+?) is activated$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:ability", ...withSub(sub) } : null;
  }
  return null;
}

function playerEvent(condition, h) {
  let m;
  const ability = abilityEvent(condition, h);
  if (ability) return ability;
  if (PLAYER_EVENTS[condition]) {
    const list = PLAYER_EVENTS[condition].map(event => ({ event, who: "you" }));
    return list.length === 1 ? list[0] : { multi: list };
  }
  if (condition === "an opponent searches their library") return { event: "w:search", who: "opp" };
  if (condition === "a player draws a card") return { event: "youDraw", scope: { owner: "any", another: false } };
  if (condition === "a spell or ability an opponent controls causes you to discard ~") return { event: "w:discard", sub: { self: true }, by: "opp" };
  if (condition === "you discard ~") return { event: "w:discard", sub: { self: true } };
  if ((m = condition.match(/^(you|an opponent|a player) discards? (an?|one or more) (?:(.+?) )?cards?$/))) {
    const filter = m[3] ? h.castFilter(`${m[3]} spell`) : null;
    if (m[3] && !filter) return null;
    return { event: "w:discard", sub: { any: true }, who: WHO[m[1]], ...(filter ? { filter } : {}), ...(m[2] === "one or more" ? { batch: true } : {}) };
  }
  if ((m = condition.match(/^you sacrifice (~|(?:an?|another|one or more) .+)$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:sacrifice", ...withSub(sub), who: "you" } : null;
  }
  if ((m = condition.match(/^(.+?) (becomes monstrous|explores)$/))) {
    const sub = watchSubject(m[1], h);
    return sub ? { event: m[2] === "explores" ? "w:explore" : "w:monstrous", ...withSub(sub) } : null;
  }
  if ((m = condition.match(/^one or more ([+-]1\/[+-]1) counters are put on (.+)$/))) {
    const sub = watchSubject(m[2], h);
    return sub?.spec?.ctrl === "you" && Object.keys(sub.spec).length === 2 ? { event: "countersPut", counterKind: m[1], scope: { owner: "you", another: Boolean(sub.another), creatureType: sub.spec.kind } } : null;
  }
  if ((m = condition.match(/^(.+?) becomes? the target of (?:an? )(aura spell|instant or sorcery spell|spell or ability|spell|ability)( you control| an opponent controls)?( for the first time each turn)?$/))) {
    if (m[2] === "aura spell" || m[2] === "instant or sorcery spell") return null;
    const by = { by: m[3] ? (m[3] === " you control" ? "you" : "opp") : "any" };
    const kind = { ...(m[2] === "spell" ? { spellOnly: true } : m[2] === "ability" ? { abilityOnly: true } : {}), ...(m[4] ? { firstEachTurn: true } : {}) };
    if (m[1] === "you or a permanent you control") return { event: "w:target", sub: { spec: { kind: "permanent", ctrl: "you" } }, orYou: true, ...by, ...kind };
    if (m[1] === "you") return { event: "w:target", orYou: true, ...by, ...kind };
    const sub = watchSubject(m[1], h);
    return sub ? { event: "w:target", ...withSub(sub), ...by, ...kind } : null;
  }
  return null;
}

/** „At the beginning of the upkeep of enchanted creature's controller“, „each of your postcombat main phases“, „At end of combat“. */
export function watchStep(condition) {
  let m;
  if ((m = condition.match(/^the beginning of the (upkeep|draw step|end step) of enchanted \w+'s controller$/)) || (m = condition.match(/^the beginning of enchanted \w+'s controller's (upkeep|draw step|end step)$/))) return { event: { upkeep: "upkeep", "draw step": "drawStep", "end step": "endStep" }[m[1]], scope: { owner: "any", another: false, hostOwner: true } };
  if (condition === "the beginning of each of your postcombat main phases") return { event: "mainPhase", mainWhich: "main2", scope: { owner: "you", another: false } };
  if (condition === "the beginning of each of your precombat main phases") return { event: "mainPhase", mainWhich: "main1", scope: { owner: "you", another: false } };
  if ((m = condition.match(/^the beginning of combat on each player's turn$/))) return { event: "beginCombat", scope: { owner: "any", another: false } };
  if (condition === "end of combat" || condition === "end of combat on your turn") return { event: "w:combatEnd", who: condition.endsWith("turn") ? "you" : "any" };
  return null;
}

/** Bedingung eines „When(ever)“-Auslösers → Ereignis, `{ multi: […] }` für mehrere oder `null`. */
export function watchEvent(condition, h) {
  const one = text => mechEvent(text, h) ?? playerEvent(text, h) ?? damageEvent(text, h) ?? castEvent(text, h) ?? tapEvent(text, h) ?? combatEvent(text, h) ?? leaveEvent(text, h);
  const whole = one(condition);
  if (whole) return whole;
  // „~ enters or becomes monstrous“, „another creature you control enters or dies“: zwei Auslöser mit gleichem Subjekt
  const both = condition.match(/^(~|~ or another .+?|an? .+?|another .+?|you|(?:enchanted|equipped) creature) ((?:enters?|attacks?|blocks?|dies|scry|leaves)\b.*?) or ((?:is |becomes |leaves |enters |attacks|blocks|dies|deals |mutates|surveil|sacrifice |cast |discard |cycle ).*)$/);
  if (!both || (/^blocks?$/.test(both[2]) && / by /.test(both[3]))) return null; // „blocks or becomes blocked by X“ gilt für beide Teile
  const parts = [both[2], both[3]].map(verb => h.triggerEvent("Whenever", `${both[1]} ${verb}`));
  return parts.every(part => part) ? { multi: parts.flatMap(part => part.multi ?? [part]) } : null;
}
