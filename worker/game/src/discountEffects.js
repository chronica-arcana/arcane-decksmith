/** Auswertung der Kostenregeln aus discountText.js. `k` sind die Werkzeuge der Engine (MECH). */
import { inGroup } from "./limitEffects.js";

const symbols = cost => [...String(cost ?? "").matchAll(/\{([^}]+)\}/g)].map(match => match[1]);
const defsIn = (game, ids, k) => ids.filter(id => game.cards[id]).map(id => k.defOf(game, game.cards[id]));
const historic = def => Boolean(def.types.legendary || def.types.artifact || /\bSaga\b/.test(def.typeLine ?? ""));
const isKind = (def, word) => (word === "historic" ? historic(def) : Boolean(def.types[word]));
const cardFits = (def, cards = {}) => (!cards.any || cards.any.some(word => isKind(def, word))) && !cards.non?.some(word => isKind(def, word));
const countGroup = (game, group, owner, source, k) => k.permanents(game).filter(card => inGroup(game, group, card.id, owner, source, k));
const turnCasts = (game, id) => (game.players[id].castDefs?.turn === game.turn.number ? game.players[id].castDefs.ids : []);
const logged = (game, id, key) => (game.turnLog?.turn === game.turn.number ? game.turnLog[id]?.[key] ?? 0 : 0);

/** Menge `{ kind: "tally" }`; `undefined`, wenn nicht zuständig. */
export function tallyAmount(game, ctx, q, k) {
  if (q.kind !== "tally") return undefined;
  const me = game.players[ctx.controller];
  const source = ctx.source ? game.cards[ctx.source] : null;
  const others = k.opponents(game, ctx.controller);
  const attackers = game.combat?.attackers ?? [];
  switch (q.what) {
    case "group": return countGroup(game, q.group, ctx.controller, source, k).length + (q.plus ? countGroup(game, q.plus, ctx.controller, source, k).length : 0);
    case "attackers": return attackers.filter(entry => !q.at || entry.target === ctx.controller).length;
    case "attacked": return new Set(attackers.filter(entry => game.players[entry.target]).map(entry => entry.target)).size;
    case "log": return (q.any ? game.seats : [ctx.controller]).reduce((sum, id) => sum + logged(game, id, q.key), 0);
    case "oppsDamaged": return others.filter(id => game.players[id].damagedTurn === game.turn.number).length;
    case "allCounters": {
      const onCards = k.permanents(game).flatMap(card => Object.values(card.counters ?? {})).reduce((sum, n) => sum + Math.max(0, n), 0);
      return onCards + game.seats.reduce((sum, id) => sum + (game.players[id].poison ?? 0) + (game.players[id].energy ?? 0) + (game.players[id].experience ?? 0), 0);
    }
    case "creatureTypes": {
      const words = defsIn(game, me.battlefield, k).filter(def => def.types.creature).flatMap(def => String(def.typeLine ?? "").split("—")[1]?.trim().toLowerCase().split(/\s+/) ?? []);
      return new Set(words.filter(Boolean)).size;
    }
    case "commanderCasts": return Object.values(me.cmdCasts ?? {}).reduce((sum, n) => sum + n, 0);
    case "casts": {
      const seats = q.who === "opp" ? others : q.who === "all" ? game.seats : [ctx.controller];
      return seats.flatMap(id => defsIn(game, turnCasts(game, id), k)).filter(def => cardFits(def, q.cards)).length;
    }
    case "sameName": return ctx.spellDef ? defsIn(game, me.graveyard, k).filter(def => def.name === ctx.spellDef.name).length : 0;
    case "cards": {
      const defs = defsIn(game, q.zones.flatMap(zone => me[zone]), k).filter(def => cardFits(def, q.cards));
      return q.distinct ? new Set(defs.map(def => def.manaValue ?? 0)).size : defs.length;
    }
    case "ownedType": return defsIn(game, [...me.battlefield, ...me.graveyard], k).filter(def => k.hasSubtype(def, q.word)).length;
    case "countersOn": return me.battlefield.map(id => game.cards[id]).filter(card => k.defOf(game, card).types[q.type]).reduce((sum, card) => sum + (card.counters?.[q.counter] ?? 0), 0);
    case "oppMost": return Math.max(0, ...others.map(id => countGroup(game, q.group, ctx.controller, source, k).filter(card => card.owner === id).length));
    case "power": {
      const powers = countGroup(game, q.group, ctx.controller, source, k).map(card => Math.max(0, k.powerOf(game, card)));
      return q.how === "total" ? powers.reduce((sum, n) => sum + n, 0) : Math.max(0, ...powers);
    }
    case "lifeLost": return k.lifeLost(game, ctx.controller);
    case "lifeGap": return Math.max(0, (game.startLife ?? 20) - me.life);
    default: return 0;
  }
}

/** Bedingung `{ kind: "tallyIs" }`. */
export function tallyHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const others = k.opponents(game, ctx.controller).map(id => game.players[id]);
  const start = game.startLife ?? 20;
  const creatures = () => defsIn(game, me.battlefield, k).filter(def => def.types.creature);
  const own = (player, type) => defsIn(game, player.battlefield, k).filter(def => def.types[type]).length;
  switch (cond.what) {
    case "group":
    case "attackers": return tallyAmount(game, ctx, { ...cond, kind: "tally" }, k) >= cond.n;
    case "oppEmptyHand": return others.some(player => player.hand.length === 0);
    case "human": return creatures().some(def => k.hasSubtype(def, "human"));
    case "nonhuman": return creatures().some(def => !k.hasSubtype(def, "human"));
    case "anyHalfLife": return [me, ...others].some(player => player.life * 2 <= start);
    case "oppDrew": return others.some(player => player.drawTurn === game.turn.number && (player.drawsThisTurn ?? 0) >= cond.n);
    case "allGyCreatures": return game.seats.flatMap(id => defsIn(game, game.players[id].graveyard, k)).filter(def => def.types.creature).length >= cond.n;
    case "oppMore": return others.some(player => own(player, cond.type) >= own(me, cond.type) + cond.n);
    default: return false;
  }
}

/** Zielt die Auswahl auf etwas Passendes? Vor der Zielwahl (`targets` leer) gilt nur ein Aufschlag als offen. */
export function aimsHit(game, aims, targets, owner, source, k) {
  return (targets ?? []).some(id => aims.some(aim => {
    if (aim.self) return id === source?.id;
    if (aim.host) return Boolean(source?.attachedTo) && id === source.attachedTo;
    if (aim.you) return id === owner;
    if (aim.commander) return Boolean(game.cards[id]?.cmd) && game.cards[id].owner === owner && k.onBattlefield(game, id);
    if (aim.spell) {
      const item = game.stack.find(entry => entry.sid === id && entry.kind === "spell");
      return Boolean(item) && k.castFilterOk(k.defOf(game, game.cards[item.cardId]), aim.spell);
    }
    if (aim.zone) return k.fits(game, id, aim.spec, owner, source);
    return inGroup(game, aim.group, id, owner, source, k);
  }));
}

/** Gilt eine der neuen Einschränkungen einer Kostenregel nicht, zählt die Regel nicht. */
export function modApplies(game, mod, source, owner, { def, userId, cardId, targets, kicked, k }) {
  if (mod.other && source?.id === cardId) return false;
  if (mod.commander && !(cardId && game.cards[cardId]?.cmd)) return false;
  if (mod.offTurn && game.turn.active === userId) return false;
  if (mod.foreign && !(cardId && (game.cards[cardId].origOwner ?? game.cards[cardId].owner) !== userId)) return false;
  if (mod.kicked && !kicked) return false;
  if (mod.filter?.tall && !((def.toughness ?? 0) > (def.power ?? 0))) return false;
  if (mod.shares === "kin" && !(source && String(k.defOf(game, source).typeLine ?? "").split("—")[1]?.trim().toLowerCase().split(/\s+/).some(word => k.hasSubtype(def, word)))) return false;
  if (mod.aimed?.some(aim => aim.group || aim.host || aim.commander || aim.spell || aim.zone)) return aimsHit(game, mod.aimed, targets, owner, source, k);
  return true;
}

/** Wie oft zählt die Regel (Menge, Zahl der Ziele)? */
export function modTimes(game, mod, ctx, targets, k) {
  if (mod.fixed !== undefined) return mod.fixed;
  if (mod.perTarget) return new Set((targets ?? []).filter(id => id && (mod.perTarget !== "creature" || (game.cards[id] && k.defOf(game, game.cards[id]).types.creature)))).size;
  const n = mod.q ? k.evalQuantity(game, ctx, mod.q) : 1;
  return mod.cap ? Math.min(mod.cap, n) : n;
}

/** Farbige Anteile: `strip` nimmt Symbole weg (ohne passendes Symbol sinkt der allgemeine Anteil, außer bei `onlyColored`), `plus` legt drauf. */
export function paintCost(cost, changes) {
  let left = symbols(cost);
  for (const { strip, plus, onlyColored, times } of changes) {
    for (let i = 0; i < times; i += 1) {
      if (plus) left.push(...symbols(plus));
      for (const symbol of symbols(strip)) {
        if (/^\d+$/.test(symbol)) left = cheaper(left, Number(symbol));
        else {
          const exact = left.indexOf(symbol);
          const at = exact !== -1 ? exact : left.findIndex(other => /\//.test(other) && other.split("/").includes(symbol));
          if (at !== -1) left.splice(at, 1);
          else if (!onlyColored) left = cheaper(left, 1);
        }
      }
    }
  }
  return left.map(symbol => `{${symbol}}`).join("");
}
function cheaper(list, n) {
  let rest = n;
  return list.map(symbol => {
    if (!/^\d+$/.test(symbol)) return symbol;
    const take = Math.min(rest, Number(symbol));
    rest -= take;
    return String(Number(symbol) - take);
  }).filter(symbol => symbol !== "0");
}
const total = cost => symbols(cost).reduce((sum, symbol) => sum + (/^\d+$/.test(symbol) ? Number(symbol) : symbol === "X" ? 0 : 1), 0);

/** Zeitlich begrenzte Kostenregeln („the next spell you cast this turn …“) für diesen Spieler. */
export function costsNow(game, userId) {
  return (game.costsNow ?? []).filter(entry => (entry.until !== "eot" || entry.turn === game.turn.number) && (entry.mod.who === "opp" ? entry.who !== userId : entry.who === userId));
}
/** Zu Beginn des eigenen Zuges enden „until your next turn“-Regeln. */
export function endCosts(game, userId) {
  if (game.costsNow) game.costsNow = game.costsNow.filter(entry => entry.until === "eot" ? entry.turn === game.turn.number : entry.by !== userId);
}
/** Einmalige Rabatte sind nach dem Wirken eines passenden Zaubers verbraucht. */
export function spendCosts(game, userId, def, zone, k) {
  if (!game.costsNow?.length) return;
  const used = costsNow(game, userId).filter(entry => entry.mod.once && k.castFilterOk(def, entry.mod.filter ?? {}) && (!entry.mod.zones || entry.mod.zones.includes(zone)));
  game.costsNow = game.costsNow.filter(entry => !used.includes(entry) && !(entry.until === "eot" && entry.turn !== game.turn.number));
}
export function runCostNow(game, effect, ctx, k) {
  if (effect.type !== "costNow") return null;
  const who = effect.that ? ctx.lastPlayer ?? ctx.subject ?? null : ctx.controller;
  if (!who || !game.players[who]) return false;
  // Die Höhe steht beim Verrechnen fest
  const mod = effect.mod.q && !effect.mod.help ? { ...effect.mod, fixed: k.evalQuantity(game, ctx, effect.mod.q) } : effect.mod;
  (game.costsNow ??= []).push({ by: ctx.controller, who, mod, until: effect.until, turn: game.turn.number });
  k.addLog(game, `${game.players[who].name}: Die Kosten ${effect.mod.once ? "des nächsten passenden Zaubers" : "passender Zauber"} ändern sich (${ctx.sourceName ?? "Effekt"}).`);
  return false;
}

/** Art der Fähigkeit für Regeln wie „Equip abilities you activate cost …“ */
export function abilityKind(ability) {
  if (ability.kind) return ability.kind;
  if (ability.cost?.loyalty !== undefined) return "loyalty";
  if (ability.powerUp) return /^exhaust/i.test(ability.text ?? "") ? "exhaust" : "powerUp";
  const word = String(ability.text ?? "").toLowerCase().match(/^(?:commander )?(equip|ninjutsu|boast|exhaust|plot|unlock|power-up)\b/)?.[1];
  return word === "power-up" ? "powerUp" : word ?? null;
}

/** Manakosten einer Fähigkeit nach allen Regeln. `targets === null`: noch keine Zielwahl (Anzeige), dann zählt der günstigste Fall. */
export function abilityCost(game, userId, card, ability, mana, targets, k) {
  let less = 0;
  let floorLess = 0;
  const paints = [];
  const apply = (mod, owner, source, floor) => {
    const ctx = { controller: owner, source: source?.id ?? null, targets: [] };
    if (mod.cond && !k.holds(game, ctx, mod.cond)) return;
    if (mod.aimed && (targets ? !aimsHit(game, mod.aimed, targets, owner, source, k) : mod.amount < 0)) return;
    let times;
    if (mod.targetPower || mod.targetCounter) {
      const pool = (targets ?? game.players[userId].battlefield).map(id => game.cards[id]).filter(other => other && k.defOf(game, other).types.creature);
      times = Math.max(0, ...pool.map(other => (mod.targetCounter ? other.counters[mod.targetCounter] ?? 0 : k.powerOf(game, other))));
    } else times = modTimes(game, mod, ctx, targets, k);
    if (mod.strip || mod.plus) paints.push({ ...mod, times });
    else if (floor) floorLess += mod.amount * times;
    else less += mod.amount * times;
  };
  for (const rule of ability.costRules ?? []) apply(rule, userId, card, false);
  const kind = abilityKind(ability);
  if (k.gameUses(game, "abilityMods", rules => rules.abilityMods)) {
    const here = k.onBattlefield(game, card.id);
    for (const source of k.permanents(game)) {
      for (const mod of source.faceDown ? [] : k.defOf(game, source).rules?.abilityMods ?? []) {
        if (mod.who === "opp" ? source.owner === userId : mod.who !== "all" && source.owner !== userId) continue;
        if (mod.kind ? mod.kind !== kind : ability.special || ["plot", "unlock", "foretell"].includes(kind)) continue;
        if (mod.zone && !(game.players[source.owner][mod.zone].includes(card.id) && cardFits(k.defOf(game, card), mod.cards))) continue;
        if (mod.group && !(here && inGroup(game, mod.group, card.id, source.owner, source, k))) continue;
        apply(mod, source.owner, source, mod.floor);
      }
    }
  }
  let cost = paintCost(mana, paints);
  if (less > 0) cost = cheaper(symbols(cost), less).map(symbol => `{${symbol}}`).join("");
  else if (less < 0) cost += `{${-less}}`;
  if (floorLess > 0) cost = cheaper(symbols(cost), Math.min(floorLess, Math.max(0, total(cost) - 1))).map(symbol => `{${symbol}}`).join("");
  return cost;
}
/** Manafähigkeiten, die durch einen Aufschlag Mana kosten würden, erzeugen hier keines. */
export function manaTaxed(game, card, k) {
  if (!k.gameUses(game, "abilityMods", rules => rules.abilityMods)) return false;
  return k.permanents(game).some(source => (k.defOf(game, source).rules?.abilityMods ?? []).some(mod => mod.amount < 0 && !mod.spareMana && !mod.kind && !mod.aimed && mod.group && inGroup(game, mod.group, card.id, source.owner, source, k)));
}
