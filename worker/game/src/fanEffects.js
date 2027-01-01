/** Wirkungen zu fanText.js; `undefined`, wenn nicht zuständig. */
import { famAmount, famHolds } from "./familyEffects.js";
import { gemHolds, gemStep, runGem } from "./gemEffects.js";
import { rareAmount, rareHolds } from "./rareEffects.js";
import { peakOnly, peakAmount, peakHolds, peakStep, runPeak } from "./peakEffects.js";

const half = (n, round) => (round === "up" ? Math.ceil(n / 2) : Math.floor(n / 2));

export function runFan(game, effect, ctx, rest, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const player = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  const amount = () => Math.max(0, effect.xValue ?? ctx.x ?? 0); // `xRef` ist schon ausgerechnet
  const ask = (options, min, max, prompt, step, more = {}) => k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: ${prompt}`, options, min, max, queue: rest, ctx, step: { type: "mechanic", ...step }, ...more });
  switch (effect.type) {
    case "tokenX": {
      const x = amount();
      const n = effect.n === "X" ? x : effect.n;
      let who = ctx.controller;
      if (effect.forWho?.k === "exiledOwner") {
        const card = exiledWith(game, ctx.source)[0];
        if (!card) return false;
        who = card.origOwner ?? card.owner;
      } else if (effect.forWho) [who] = k.playersOf(game, effect.forWho, ctx);
      if (!who || game.players[who].eliminated || n <= 0) return false;
      // nur Zahlen einsetzen: Name, Farben und Schlüsselwörter kommen vom gelesenen 1/1-Spielstein
      k.runEffects(game, [{ ...effect.token, n, p: x, th: x, ...(who === ctx.controller ? {} : { forWho: { k: "ids", ids: [who] } }) }], ctx);
      return false;
    }
    case "halfOf": {
      for (const id of k.playersOf(game, effect.who, ctx)) {
        const target = game.players[id];
        const n = half(effect.what === "life" ? Math.max(0, target.life) : target.library.length, effect.round);
        if (n <= 0) continue;
        const who = { k: "ids", ids: [id] };
        k.runEffects(game, [effect.what === "life" ? { type: "life", who, n: -n } : effect.what === "draw" ? { type: "draw", who, n } : { type: "mill", who, n }], ctx);
      }
      return false;
    }
    case "conniveX": {
      const id = effect.self ? ctx.subjectCard ?? ctx.source : ctx.targets[effect.t];
      const card = game.cards[id];
      if (!card || !k.onBattlefield(game, id)) return false;
      const n = effect.n === "X" ? amount() : effect.n;
      if (n <= 0) return false;
      const owner = game.players[card.owner];
      k.drawCards(game, card.owner, n);
      k.addLog(game, `${k.nameOf(game, id)}: Connive ${n}.`);
      const discard = Math.min(n, owner.hand.length);
      return discard === 0 ? false : ask([...owner.hand], discard, discard, `Connive – wirf ${discard} Karte${discard === 1 ? "" : "n"} ab; je Nichtland-Karte ein +1/+1-Marker.`, { what: "conniveX", card: id }, { userId: card.owner });
    }
    case "sacAny": {
      const options = player.battlefield.filter(id => k.fitsSpec(game, id, effect.spec, ctx.controller, source));
      ctx.x = 0;
      ctx.didMay = false;
      return options.length === 0 ? false : ask(options, 0, options.length, "Welche Permanents opferst du?", { what: "sacAny" });
    }
    case "handIn": {
      const limit = effect.mvMaxQ ? k.evalQuantity(game, ctx, effect.mvMaxQ) : effect.mvEqQ ? k.evalQuantity(game, ctx, effect.mvEqQ) : null;
      const options = player.hand.filter(id => {
        const def = k.defOf(game, game.cards[id]);
        if (def.types.instant || def.types.sorcery || !k.cardFilterOk(def, effect.filter)) return false;
        return limit === null || (effect.mvEqQ ? (def.manaValue ?? 0) === limit : (def.manaValue ?? 0) <= limit);
      });
      ctx.didMay = false;
      ctx.lastGroup = [];
      if (options.length === 0) return false;
      const max = Math.min(effect.n, options.length);
      return ask(options, effect.free ? 0 : max, max, `Lege ${max === 1 ? "eine Karte" : `bis zu ${max} Karten`} aus deiner Hand aufs Schlachtfeld.`, { what: "handIn", tapped: Boolean(effect.tapped), attacking: Boolean(effect.attacking), mark: Boolean(effect.mark) });
    }
    case "peekTop": {
      const target = game.players[ctx.targets[effect.t]];
      const top = target?.library.at(-1);
      if (top === undefined) return false;
      return ask([top], 0, 1, `Oberste Karte von ${target.name}.`, { what: "seen" });
    }
    case "gyUnder":
      for (const id of k.playersOf(game, effect.who, ctx)) {
        const target = game.players[id];
        const moved = target.graveyard.splice(0);
        k.shuffle(moved);
        target.library.unshift(...moved);
        if (moved.length > 0) k.addLog(game, `${target.name} legt den Friedhof (${moved.length} Karten) unter die Bibliothek (${name}).`);
      }
      return false;
    case "veil":
      for (const id of ctx.lastExiled ?? []) game.cards[id].faceDown = true;
      return false;
    case "backIn":
    case "exiledToHand":
      for (const id of ctx.lastExiled ?? []) {
        const card = game.cards[id];
        const owner = card && game.players[card.origOwner ?? card.owner];
        const at = owner ? owner.exile.indexOf(id) : -1;
        if (at === -1) continue;
        owner.exile.splice(at, 1);
        card.faceDown = false;
        if (effect.type === "exiledToHand") {
          owner.hand.push(id);
          k.addLog(game, `${owner.name} nimmt die exilierte Karte auf die Hand (${name}).`);
          continue;
        }
        k.enterFor(game, card, card.origOwner ?? card.owner);
        if (effect.tapped) card.tapped = true;
        k.addLog(game, `${k.nameOf(game, id)} kehrt aufs Schlachtfeld zurück.`);
      }
      return false;
    case "subjectAway": {
      const card = game.cards[ctx.subjectCard];
      const owner = card && game.players[card.origOwner ?? card.owner];
      const at = owner ? owner.graveyard.indexOf(card.id) : -1;
      if (at === -1) return false;
      owner.graveyard.splice(at, 1);
      owner.exile.push(card.id);
      ctx.lastExiled = [card.id];
      k.addLog(game, `${k.nameOf(game, card.id)} wird aus dem Friedhof exiliert (${name}).`);
      return false;
    }
    case "openHand":
      player.noHandLimit = true;
      return false;
    case "payBoth": {
      ctx.didMay = false;
      if (player.life < effect.life) return false;
      // erst das Mana; das Leben folgt nur, wenn bezahlt wurde
      return k.runSequence(game, [{ type: "mayPay", cost: effect.cost }, { type: "ifDid", effects: [{ type: "life", who: { k: "you" }, n: -effect.life }, { type: "didIt" }] }], ctx, rest);
    }
    case "didIt":
      ctx.didMay = true;
      return false;
    case "payUpTo": {
      const most = ctx.damage ?? 0;
      let n = 0;
      while (n < Math.min(most, 50) && k.canPay(game, ctx.controller, `{${n + 1}}`)) n += 1;
      ctx.didMay = false;
      ctx.x = 0;
      if (n === 0) return false;
      const options = Array.from({ length: n + 1 }, (_, i) => String(n - i));
      return ask(options, 1, 1, "Wie viel Mana zahlst du?", { what: "payUpTo" }, { kind: "yesno", labels: Object.fromEntries(options.map(i => [i, i === "0" ? "Nichts zahlen" : `{${i}}`])) });
    }
    case "tapIt": {
      const card = game.cards[ctx.subjectCard];
      if (card && k.onBattlefield(game, card.id) && !card.tapped) k.tapCard(game, card);
      return false;
    }
    case "hookIt": {
      const [gear, host] = [game.cards[ctx.subjectCard], game.cards[ctx.targets[effect.t]]];
      if (!gear || !host || !k.onBattlefield(game, gear.id) || !k.onBattlefield(game, host.id)) return false;
      gear.attachedTo = host.id;
      k.refreshShapes(game);
      k.addLog(game, `${k.nameOf(game, gear.id)} hängt jetzt an ${k.nameOf(game, host.id)} (${name}).`);
      return false;
    }
    case "takeCounters": {
      const from = ctx.subjectCounters ?? game.cards[ctx.subjectCard]?.lastCounters ?? {};
      if (!source || !k.onBattlefield(game, source.id)) return false;
      for (const [kind, n] of Object.entries(from)) if (n > 0) k.putCounters(game, source, kind, n);
      return false;
    }
    case "thatManyOn":
      if (source && k.onBattlefield(game, source.id) && (ctx.damage ?? 0) > 0) k.putCounters(game, source, effect.kind, ctx.damage);
      return false;
    case "passCounters": {
      const to = game.cards[ctx.targets[effect.t]];
      if (!source || !to || to === source || !k.onBattlefield(game, source.id) || !k.onBattlefield(game, to.id)) return false;
      const moved = Object.entries(source.counters).filter(([, n]) => n > 0);
      source.counters = {};
      for (const [kind, n] of moved) k.putCounters(game, to, kind, n);
      if (moved.length > 0) k.addLog(game, `Die Marker von ${k.nameOf(game, source.id)} wandern auf ${k.nameOf(game, to.id)}.`);
      return false;
    }
    case "spareSome": {
      const options = k.creatures(game).map(card => card.id);
      return options.length === 0 ? false : ask(options, 0, Math.min(effect.n, options.length), `Welche Kreaturen (bis zu ${effect.n}) bleiben verschont?`, { what: "spareSome" });
    }
    case "counterAimed": {
      const by = ctx.subject ?? ctx.subjectPlayer;
      const item = [...game.stack].reverse().find(entry => entry.controller !== source?.owner && (by === undefined || !game.players[by] || entry.controller === by) && (entry.targets ?? []).includes(ctx.source));
      return item ? k.runSequence(game, [{ type: "counterSpell", t: 0 }], { ...ctx, targets: [item.sid] }, rest) : false;
    }
    case "selfFromHand": {
      const at = player.hand.indexOf(ctx.source);
      if (at === -1) return false;
      player.hand.splice(at, 1);
      k.enterFor(game, source, ctx.controller);
      k.addLog(game, `${player.name} legt ${k.nameOf(game, source.id)} aus der Hand aufs Schlachtfeld.`);
      return false;
    }
    default: {
      const done = runGem(game, effect, ctx, rest, k);
      return done === undefined ? runPeak(game, effect, ctx, rest, k) : done;
    }
  }
}

const exiledWith = (game, id) => game.seats.flatMap(seat => game.players[seat].exile).map(other => game.cards[other]).filter(card => id && card.exiledWith === id);
const spentOn = (game, ctx) => (game.stack.find(item => item.kind === "spell" && item.cardId === ctx.subjectCard)?.spentMana ?? game.cards[ctx.subjectCard]?.spentMana ?? []).length;

export function fanStep(game, step, ids, userId, ctx, k) {
  const player = game.players[userId];
  switch (step.what) {
    case "seen": return true;
    case "conniveX": {
      const plain = ids.filter(id => !k.defOf(game, game.cards[id]).types.land).length;
      k.discardIds(game, userId, ids, ctx.controller);
      if (plain > 0 && k.onBattlefield(game, step.card)) k.putCounters(game, game.cards[step.card], "+1/+1", plain);
      return true;
    }
    case "sacAny":
      for (const id of ids) if (k.onBattlefield(game, id)) k.sacrifice(game, game.cards[id]);
      ctx.x = ids.length;
      ctx.didMay = ids.length > 0;
      return true;
    case "handIn":
      ctx.didMay = ids.length > 0;
      ctx.lastGroup = [...ids];
      if (ids.length > 0) [ctx.lastPut] = ids;
      for (const id of ids) {
        player.hand.splice(player.hand.indexOf(id), 1);
        const card = game.cards[id];
        k.enterFor(game, card, userId);
        if (step.tapped) card.tapped = true;
        if (step.mark) card.putWith = { by: ctx.source, at: card.sinceSeq };
        const at = game.combat?.attackers?.find(entry => entry.id === ctx.source)?.target ?? game.combat?.attackers?.find(entry => game.cards[entry.id]?.owner === userId)?.target;
        if (step.attacking && at && k.defOf(game, card).types.creature) k.joinAttack(game, card, at);
        k.addLog(game, `${player.name} legt ${k.nameOf(game, id)} aus der Hand aufs Schlachtfeld.`);
      }
      return true;
    case "payUpTo": {
      const n = Number(ids[0]);
      if (n > 0 && k.payMana(game, userId, `{${n}}`)) {
        ctx.x = n;
        ctx.didMay = true;
      }
      return true;
    }
    case "spareSome":
      for (const card of k.creatures(game)) if (!ids.includes(card.id)) k.runEffects(game, [{ type: "destroy", t: 0 }], { ...ctx, targets: [card.id] });
      return true;
    default: return gemStep(game, step, ids, userId, ctx, k) || peakStep(game, step, ids, userId, ctx, k);
  }
}

export function fanAmount(game, ctx, q, k) {
  if (q.kind === "fam") return famAmount(game, ctx, q, k);
  if (q.kind === "rare") return rareAmount(game, ctx, q, k);
  if (q.kind === "peak") return peakAmount(game, ctx, q, k);
  if (q.kind !== "fan") return undefined;
  switch (q.what) {
    case "exiledWithMv": return exiledWith(game, ctx.source).reduce((sum, card) => sum + (k.defOf(game, card).manaValue ?? 0), 0);
    case "attackingYou": return (game.combat?.attackers ?? []).filter(entry => entry.target === ctx.controller).length;
    case "spentOnIt": return spentOn(game, q.own ? { ...ctx, subjectCard: ctx.subjectCard ?? ctx.source } : ctx);
    default: return 0;
  }
}

export function fanHolds(game, ctx, cond, k) {
  if (cond.kind === "gem") return gemHolds(game, ctx, cond, k);
  if (cond.kind === "peak") return peakHolds(game, ctx, cond, k);
  if (cond.kind === "fam") return famHolds(game, ctx, cond, k);
  if (cond.kind === "rare") return rareHolds(game, ctx, cond, k);
  if (cond.kind !== "fan") return undefined;
  const me = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const here = source && k.onBattlefield(game, source.id);
  const it = game.cards[ctx.targets?.[0]] ?? game.cards[ctx.subjectCard] ?? null;
  switch (cond.what) {
    case "theyMore": {
      const n = id => (game.players[id]?.battlefield ?? []).filter(other => cond.type === "permanent" || k.defOf(game, game.cards[other]).types[cond.type]).length;
      const other = game.players[ctx.subject] ? ctx.subject : game.turn.active;
      return other !== ctx.controller && n(other) > n(ctx.controller);
    }
    case "noneDecayed": return !me.battlefield.some(id => k.defOf(game, game.cards[id]).types.creature && k.defOf(game, game.cards[id]).rules?.decayed);
    case "spentAbovePower": return Boolean(here) && spentOn(game, ctx) > k.powerOf(game, source);
    case "onMyCreature":
      if (here && source.attachedTo) ctx.thatHost = source.attachedTo; // „that creature“ im Folgesatz
      return Boolean(here && source.attachedTo && k.onBattlefield(game, source.attachedTo) && game.cards[source.attachedTo].owner === ctx.controller && k.defOf(game, game.cards[source.attachedTo]).types.creature);
    case "myCombat": return game.turn.active === ctx.controller && Boolean(game.combat);
    case "notPutByMe": return Boolean(it) && !(it.putWith && it.putWith.by === ctx.source && it.putWith.at === it.sinceSeq);
    case "twoAtMe": return (game.combat?.attackers ?? []).filter(entry => entry.target === ctx.controller || (cond.walkers && game.cards[entry.target]?.owner === ctx.controller)).length >= 2;
    case "itIs": {
      const yes = Boolean(it) && cond.types.every(type => k.defOf(game, it).types[type]);
      return cond.negate ? Boolean(it) && !yes : yes;
    }
    case "putKin": return Boolean(ctx.didMay && game.cards[ctx.lastPut] && k.hasSubtype(k.defOf(game, game.cards[ctx.lastPut]), cond.word));
    case "hadCounters": return Object.values(ctx.subjectCounters ?? game.cards[ctx.subjectCard]?.lastCounters ?? {}).some(n => n > 0);
    case "nothingDone": return !ctx.didMay;
    case "hasCounters": return Boolean(here) && Object.values(source.counters).some(n => n > 0);
    default: return false;
  }
}

/** Zusatzprüfung eines Auslösers (`trigger.only`). */
export function fanOnly(game, only, source, subject, k) {
  const card = typeof subject === "string" ? game.cards[subject] : subject;
  if (!card) return false;
  const def = k.defOf(game, card);
  if (only.filter && !k.cardFilterOk(def, only.filter)) return false;
  if (!peakOnly(game, only, card, def, k)) return false;
  return !only.mvBelowPower || (def.manaValue ?? 0) < k.powerOf(game, source);
}
