/** Sätze rund um mehrseitige Karten: Verwandeln, Tag und Nacht, Prepare, Räume, Craft. */
import { parseCondition } from "./quantity.js";
const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

export function faceSentence(lower, specs, h) {
  let m;
  lower = lower.replace(/^convert (?=~|it\b)/, "transform ");
  if (/^exile (?:~|it), then return (?:~|it) to the battlefield$/.test(lower)) return [{ type: "returnTransformed", exile: true, owner: true, front: true }];
  if (/^(?:transform|flip) (?:~|it|her|him|them)$/.test(lower)) return specs.length > 0 && !/~$/.test(lower) ? null : [{ type: "transform" }];
  if ((m = lower.match(/^transform (target .+|up to one target .+)$/))) {
    const probe = h.parseSentence(`Tap ${m[1]}`, specs);
    return probe?.length === 1 && probe[0].type === "tap" ? [{ type: "transform", t: probe[0].t }] : null;
  }
  if ((m = lower.match(/^(exile (?:~|it), then )?return (?:~|it|her|him|them) to the battlefield (tapped and )?(?:transformed|converted|flipped)( under (?:your|(?:its|his|her|their) owner's) control)?(?: attached to (target .+))?(?: with (an?|two|three) ([a-z]+|\+1\/\+1) counters? on (?:it|him|her|them|~))?$/))) {
    const effect = { type: "returnTransformed", ...(m[1] ? { exile: true } : {}), ...(m[2] ? { tapped: true } : {}), ...(/your/.test(m[3] ?? "") ? {} : { owner: true }), ...(m[5] ? { counter: { kind: m[6], n: NUMBERS[m[5]] } } : {}) };
    if (m[4]) {
      const t = h.addTarget(specs, m[4]);
      if (t === null) return null;
      effect.t = t;
    }
    return [effect];
  }
  if (/^(?:~|it) (?:enters|becomes) prepared$/.test(lower)) return [{ type: "prepare" }];
  if (/^(?:~|it) becomes unprepared$/.test(lower)) return [{ type: "unprepare" }];
  if (lower === "each creature you control becomes prepared") return [{ type: "prepareEach" }];
  if ((m = lower.match(/^((?:another )?target creature.*) becomes (un)?prepared$/))) {
    const probe = h.parseSentence(`Tap ${m[1]}`, specs);
    return probe?.length === 1 && probe[0].type === "tap" ? [{ type: m[2] ? "unprepare" : "prepare", t: probe[0].t }] : null;
  }
  if ((m = lower.match(/^it becomes (day|night)$/))) return [{ type: "dayNight", to: m[1] }];
  return null;
}

export function faceLine(line, result, h) {
  const s = line.trim().replace(/\.$/, "");
  let m;
  if (/^~ enters prepared$/i.test(s)) {
    result.entersPrepared = true;
    return true;
  }
  if (/^If it's neither day nor night, it becomes day as ~ enters$/i.test(s)) {
    result.dayStart = true;
    return true;
  }
  if (/^If ~ would be put into a graveyard from anywhere, exile it instead$/i.test(s)) {
    result.exileInstead = true;
    return true;
  }
  // „As ~ transforms into ~, …“ gilt beim Umdrehen; hier als Auslöser
  if ((m = s.match(/^(?:[A-Z][A-Za-z' ]+ — )?As ~ transforms into ~, (.+)$/))) {
    const parsed = h.parseEffectText(m[1]);
    if (parsed.unparsed.length > 0) return false;
    result.triggers.push({ event: "becameFace", text: s, ...parsed });
    return true;
  }
  // Zustandsauslöser: „When you have 30 or more life, flip ~“
  if ((m = s.match(/^When (.+), (?:transform|flip) (?:~|it|him|her)$/)) && !/\b(?:enters|dies|attacks|leaves|casts?)\b/.test(m[1])) {
    const cond = parseCondition(m[1], phrase => h.parseTargetSpec(phrase));
    if (!cond) return false;
    (result.turnsWhen ??= []).push(cond);
    return true;
  }
  if ((m = s.match(/^Craft with (two|three|four|five|six) (artifact|creature|land|enchantment)s ((?:\{[^}]+\})+)$/))) {
    result.activated.push({
      index: result.activated.length, text: s, sorcery: true, specs: [], unparsed: [], cost: { mana: m[3], tap: false, sacrifice: false, extra: [{ kind: "craft", n: NUMBERS[m[1]], what: m[2] }] },
      effects: [{ type: "returnTransformed", exile: true, owner: true }], summary: `Craft: mit ${NUMBERS[m[1]]} Karten ins Exil, kommt verwandelt zurück.`
    });
    return true;
  }
  if ((m = s.match(/^Craft with (an? )?(artifact|creature|land|enchantment|[A-Z][a-z]+) ((?:\{[^}]+\})+)$/))) {
    if (/s$/.test(m[2])) return false;
    result.activated.push({
      index: result.activated.length, text: s, sorcery: true, specs: [], unparsed: [], cost: { mana: m[3], tap: false, sacrifice: false, extra: [{ kind: "craft", n: 1, what: m[2].toLowerCase() }] },
      effects: [{ type: "returnTransformed", exile: true, owner: true }], summary: `Craft: mit ${m[2]} ins Exil, kommt verwandelt zurück.`
    });
    return true;
  }
  return false;
}

export function faceEvent(condition) {
  if (condition === "~ transforms into ~ or dies") return { multi: [{ event: "becameFace" }, { event: "dies" }] };
  if (condition === "~ transforms into ~" || condition === "~ transforms") return { event: "becameFace" };
  if (condition === "~ enters or transforms into ~") return { multi: [{ event: "etb" }, { event: "becameFace" }] };
  if (condition === "you unlock this door") return { event: "unlocked" };
  if (condition === "you fully unlock a room") return { event: "w:roomDone", who: "you" };
  if (condition === "day becomes night or night becomes day") return { event: "w:dayNight" };
  if (condition === "~ becomes prepared") return { event: "w:prepared", sub: { self: true } };
  return null;
}

export function faceCondition(t) {
  if (t === "it's day" || t === "it's night") return { kind: "dayNight", is: t.slice(5) };
  if (t === "it's neither day nor night") return { kind: "dayNight", is: null };
  if (t === "no spells were cast last turn") return { kind: "quietTurn" };
  if (t === "a player cast two or more spells last turn") return { kind: "busyTurn" };
  if (t === "~ is prepared" || t === "it's prepared") return { kind: "prepared" };
  if (t === "~ isn't prepared" || t === "it isn't prepared") return { kind: "not", cond: { kind: "prepared" } };
  return null;
}
