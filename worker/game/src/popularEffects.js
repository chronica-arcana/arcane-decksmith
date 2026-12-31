/** Wirkungen zu popularText.js; `undefined`, wenn nicht zuständig. */
import { fanAmount, fanHolds, fanStep, runFan } from "./fanEffects.js";

const COLOR_NAMES = { W: "Weiß", U: "Blau", B: "Schwarz", R: "Rot", G: "Grün", C: "Farblos" };

export function runPopular(game, effect, ctx, rest, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const player = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  switch (effect.type) {
    case "selfAct": {
      ctx.didMay = false;
      // „it“ ist die gestorbene Karte: bei fremden Auslösern die auslösende, sonst die Quelle
      const card = effect.act === "exileGrave" ? game.cards[ctx.subjectCard] ?? source : source;
      if (!card) return false;
      if (effect.act === "sacrifice") {
        if (!k.onBattlefield(game, source.id) || source.owner !== ctx.controller) return false;
        k.sacrifice(game, source);
        ctx.didMay = true;
        return false;
      }
      const owner = game.players[card.origOwner ?? card.owner];
      const at = owner.graveyard.indexOf(card.id);
      if (at === -1) return false;
      owner.graveyard.splice(at, 1);
      owner.exile.push(card.id);
      ctx.lastExiled = [card.id];
      k.addLog(game, `${k.nameOf(game, card.id)} wird aus dem Friedhof exiliert.`);
      ctx.didMay = true;
      return false;
    }
    case "blinkIt": {
      const card = game.cards[ctx.subjectCard] ?? source;
      if (card) k.runEffects(game, [{ type: "flicker", t: 0, control: effect.control }], { ...ctx, targets: [card.id] });
      return false;
    }
    case "manaMix": {
      const n = effect.n === "X" ? (effect.xRef ? k.evalQuantity(game, ctx, effect.xRef) : ctx.x ?? 0) : effect.n;
      return askMana(game, effect.colors, n, ctx, rest, k);
    }
    case "zonePick": {
      const pool = effect.from === "hand" ? player.hand : effect.from === "graveyard" ? player.graveyard : (ctx.look ? ctx.look.filter(id => player.library.includes(id)) : (ctx.milledIds ?? []).filter(id => player.graveyard.includes(id)));
      const x = ctx.lookX ?? ctx.x ?? 0;
      const filter = Object.fromEntries(Object.entries(effect.filter).map(([key, value]) => [key, value === "X" ? x : value]));
      if (effect.mvMaxQ) filter.mvMax = k.evalQuantity(game, ctx, effect.mvMaxQ);
      const options = pool.filter(id => k.cardFilterOk(k.defOf(game, game.cards[id]), filter) && !(effect.to === "battlefield" && effect.filter.anyTypes === undefined && ["instant", "sorcery"].some(type => k.defOf(game, game.cards[id]).types[type])));
      const n = Math.min(effect.n === "X" ? (effect.xRef ? k.evalQuantity(game, ctx, effect.xRef) : ctx.x ?? 0) : effect.n, options.length);
      ctx.didMay = false;
      if (n <= 0) return false;
      const where = { hand: "auf die Hand", battlefield: "aufs Schlachtfeld", bottom: "unter die Bibliothek", exile: "ins Exil" }[effect.to];
      return k.openChoice(game, {
        userId: ctx.controller, kind: "cards", prompt: `${name}: Wähle ${effect.free ? "bis zu " : ""}${n === 1 ? "eine Karte" : `${n} Karten`} (kommt ${where}).`,
        options, min: effect.free ? 0 : n, max: n, queue: rest, ctx, step: { type: "mechanic", what: "zonePick", to: effect.to, tapped: Boolean(effect.tapped) }
      });
    }
    case "revealDraw": {
      const id = player.library.pop();
      ctx.rev = id ?? null;
      if (!id) return false;
      player.hand.push(id);
      ctx.revealedIds = [id];
      ctx.damage ??= k.defOf(game, game.cards[id]).manaValue ?? 0; // „that much life“
      ctx.subjectCard = id; // „its mana value“ im nächsten Satz
      k.addLog(game, `${player.name} deckt ${k.nameOf(game, id)} auf und nimmt die Karte auf die Hand (${name}).`);
      return false;
    }
    case "popCounter": {
      const options = player.battlefield.filter(id => effect.what === "permanent" || k.defOf(game, game.cards[id]).types[effect.what]);
      if (options.length === 0) return false;
      return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Worauf kommen die Marker?`, options, min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "popCounter", kind: effect.kind, n: effect.n } });
    }
    case "guardNow":
      player.guard = { what: effect.what, until: effect.until, turn: game.turn.number };
      k.addLog(game, `${player.name} ist jetzt vor Zielwahl geschützt (${name}).`);
      return false;
    case "searchTwo": {
      const x = ctx.x ?? 0;
      const filter = Object.fromEntries(Object.entries(effect.filter).map(([key, value]) => [key, value === "X" ? x : value]));
      const options = [...player.library, ...player.graveyard].filter(id => k.cardFilterOk(k.defOf(game, game.cards[id]), filter));
      k.shuffle(player.library);
      k.addLog(game, `${player.name} durchsucht Bibliothek und Friedhof (${name}).`);
      k.emit(game, "w:search", { player: ctx.controller });
      if (options.length === 0) return false;
      return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Wähle ${effect.n > 1 ? `bis zu ${effect.n} Karten` : "eine Karte"} aus Bibliothek oder Friedhof.`, options, min: 0, max: Math.min(effect.n, options.length), queue: rest, ctx, step: { type: "mechanic", what: "zonePick", to: effect.to, tapped: Boolean(effect.tapped) } });
    }
    case "tuckZones":
      for (const zone of effect.zones) player.library.push(...player[zone].splice(0));
      k.shuffle(player.library);
      k.addLog(game, `${player.name} mischt ${effect.zones.map(zone => (zone === "hand" ? "die Hand" : "den Friedhof")).join(" und ")} in die Bibliothek (${name}).`);
      return false;
    case "nowOnly": {
      const card = source;
      if (!card || !k.onBattlefield(game, card.id)) return false;
      card.layers = [...(card.layers ?? []), { at: k.tick(game), tag: k.newId(game, "l"), until: "always", by: ctx.controller, shape: { types: effect.types } }];
      game.shapesUsed = true;
      k.refreshShapes(game);
      return false;
    }
    case "groupUntilNext":
      return k.runSequence(game, groupOf(ctx, k).filter(id => k.onBattlefield(game, id)).map(id => ({ type: "alterId", id, kws: effect.kws })), ctx, rest);
    case "alterId":
      return k.runSequence(game, [{ type: "alter", t: 0, pred: { p: 0, th: 0, kws: effect.kws }, until: "myTurn" }], { ...ctx, targets: [effect.id] }, []);
    case "untapGroup":
      for (const id of groupOf(ctx, k)) if (k.onBattlefield(game, id)) k.untapCard(game, game.cards[id]);
      return false;
    case "sacAll": {
      const seats = effect.who === "opp" ? k.opponents(game, ctx.controller) : game.seats.filter(id => !game.players[id].eliminated);
      const doomed = seats.flatMap(id => game.players[id].battlefield.filter(other => {
        const card = game.cards[other];
        return k.fitsSpec(game, other, effect.spec, card.owner, source) && (!effect.colored || k.colorsOfCard(game, card).length > 0);
      }));
      for (const id of doomed) if (k.onBattlefield(game, id)) k.sacrifice(game, game.cards[id]);
      return false;
    }
    case "asEach": {
      const orig = ctx.origController ?? ctx.controller;
      let ids;
      if (effect.who.k === "itsController") {
        const it = game.cards[ctx.subjectCard];
        const player = it && (effect.who.owner ? it.origOwner ?? it.owner : it.owner);
        ids = player && game.players[player] && !game.players[player].eliminated ? [player] : [];
      } else if (effect.who.owner && game.cards[ctx.targets[effect.who.t]]) {
        const it = game.cards[ctx.targets[effect.who.t]];
        ids = [it.origOwner ?? it.owner].filter(id => !game.players[id].eliminated);
      } else ids = k.playersOf(game, effect.who, ctx);
      const start = Math.max(0, game.seats.indexOf(orig));
      const order = [...game.seats.slice(start), ...game.seats.slice(0, start)].filter(id => ids.includes(id));
      ctx.origController = orig;
      ctx.mayYes = [];
      ctx.mayNo = [];
      if (effect.may) return k.runSequence(game, order.map(id => ({ type: "mayAs", player: id, effects: [{ type: "freshActor" }, ...effect.effects] })), ctx, rest);
      return k.runSequence(game, [...order.flatMap(id => [{ type: "setActor", player: id }, { type: "freshActor" }, ...effect.effects]), { type: "setActor", player: orig }], ctx, rest);
    }
    case "groupCounters":
      for (const id of [...groupOf(ctx, k)]) if (k.onBattlefield(game, id)) k.putCounters(game, game.cards[id], effect.kind, effect.n);
      return false;
    case "counterSubject": {
      const item = game.stack.find(entry => entry.kind === "spell" && !entry.copy && entry.cardId === ctx.subjectCard);
      return item ? k.runSequence(game, [{ type: "counterSpell", t: 0 }], { ...ctx, targets: [item.sid] }, rest) : false;
    }
    case "perExiled": {
      const orig = ctx.origController ?? ctx.controller;
      const owners = (ctx.targets ?? []).filter(id => id && !k.onBattlefield(game, id)).map(id => ctx.snap?.[id]?.controller).filter(id => id && !game.players[id].eliminated);
      return k.runSequence(game, [...owners.flatMap(id => [{ type: "setActor", player: id }, ...effect.effects]), { type: "setActor", player: orig }], ctx, rest);
    }
    case "repeatX":
      return k.runSequence(game, Array.from({ length: Math.min(50, ctx.x ?? 0) }, () => effect.effects).flat(), ctx, rest);
    case "tapAnyX": {
      const options = player.battlefield.filter(id => !game.cards[id].tapped && k.fitsSpec(game, id, effect.spec, ctx.controller, source));
      ctx.didMay = false;
      ctx.x = 0;
      if (options.length === 0) return false;
      return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Welche Karten möchtest du tappen?`, options, min: 0, max: options.length, queue: rest, ctx, step: { type: "mechanic", what: "tapAnyX" } });
    }
    case "keepPerType": {
      const steps = k.opponents(game, ctx.controller).flatMap(id => [...["artifact", "creature", "enchantment", "land", "planeswalker", "battle"].map(kind => ({ type: "keepOne", player: id, kind })), { type: "keepRest", player: id }]);
      ctx.kept = [];
      return k.runSequence(game, steps, ctx, rest);
    }
    case "keepOne": {
      const options = game.players[effect.player].battlefield.filter(id => k.defOf(game, game.cards[id]).types[effect.kind]);
      if (options.length <= 1) {
        ctx.kept.push(...options);
        return false;
      }
      const label = { artifact: "Artefakt", creature: "Kreatur", enchantment: "Verzauberung", land: "Land", planeswalker: "Planeswalker", battle: "Schlacht" }[effect.kind];
      return k.openChoice(game, { userId: effect.player, kind: "cards", prompt: `${name}: Was behältst du als ${label}? Alles Übrige wird geopfert.`, options, min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "keepOne" } });
    }
    case "keepRest":
      for (const id of [...game.players[effect.player].battlefield]) if (!ctx.kept.includes(id) && !k.defOf(game, game.cards[id]).types.emblem && k.onBattlefield(game, id)) k.sacrifice(game, game.cards[id]);
      return false;
    case "freshActor":
      delete ctx.look;
      delete ctx.lookX;
      delete ctx.milledIds;
      ctx.didMay = false;
      return false;
    case "noteCant": {
      const { of } = effect;
      const able = id => (of.type === "discard" ? game.players[id].hand.length > 0 : game.players[id].battlefield.some(other => (of.spec ? k.fitsSpec(game, other, of.spec, id, source) : of.what === "permanent" || k.defOf(game, game.cards[other]).types[of.what])));
      ctx.unable = k.playersOf(game, of.who, ctx).filter(id => !able(id));
      return false;
    }
    case "whoCant": {
      const orig = ctx.origController ?? ctx.controller;
      const late = (ctx.unable ?? []).filter(id => !game.players[id].eliminated);
      return k.runSequence(game, [...late.flatMap(id => [{ type: "setActor", player: id }, ...effect.effects]), { type: "setActor", player: orig }], ctx, rest);
    }
    default: return runFan(game, effect, ctx, rest, k);
  }
}

/** „those creatures“, „them“ */
const groupOf = (ctx, k) => (ctx.lastGroup?.length ? ctx.lastGroup : k.lastCards(ctx));

export function popularAmount(game, ctx, q, k) {
  if (q.kind === "popX") return (ctx.x ?? 0) * q.times;
  if (q.kind === "namedInGraves") {
    const own = k.defOf(game, game.cards[ctx.source] ?? {})?.name;
    return own ? game.seats.flatMap(id => game.players[id].graveyard).filter(id => k.defOf(game, game.cards[id]).name === own).length : 0;
  }
  if (q.kind === "sharedTypes") {
    const card = game.cards[ctx.subjectCard];
    if (!card) return 0;
    const def = k.defOf(game, card);
    const words = String(def.typeLine ?? "").split("—")[1]?.trim().split(/\s+/).filter(Boolean) ?? [];
    const all = def.rules?.changeling;
    return k.creatures(game).filter(other => {
      if (other === card || (q.mine && other.owner !== card.owner)) return false;
      const theirs = k.defOf(game, other);
      const typed = Boolean(theirs.rules?.changeling || String(theirs.typeLine ?? "").split("—")[1]?.trim());
      return all ? typed : words.length > 0 && words.some(word => k.hasSubtype(theirs, word));
    }).length;
  }
  return fanAmount(game, ctx, q, k);
}

/** Farben nacheinander verteilen: je Farbe eine Zahl, der Rest geht an die letzte. */
function askMana(game, colors, left, ctx, rest, k) {
  const player = game.players[ctx.controller];
  const [color, ...others] = colors;
  if (left <= 0) return false;
  if (others.length === 0) {
    player.pool[color] = (player.pool[color] ?? 0) + left;
    k.addLog(game, `${player.name} erhält ${left} Mana (${color}).`);
    return false;
  }
  return k.openChoice(game, {
    userId: ctx.controller, kind: "yesno", prompt: `${ctx.sourceName ?? "Mana"}: Wie viel ${COLOR_NAMES[color]}? (noch ${left} zu verteilen)`,
    options: Array.from({ length: left + 1 }, (_, i) => String(left - i)), labels: Object.fromEntries(Array.from({ length: left + 1 }, (_, i) => [String(i), String(i)])),
    min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "manaMix", color, others, left }
  });
}

/** Antworten; `true`, wenn zuständig. */
export function popularStep(game, step, ids, userId, ctx, k) {
  const player = game.players[userId];
  switch (step.what) {
    case "manaMix": {
      const n = Number(ids[0]);
      if (n > 0) {
        player.pool[step.color] = (player.pool[step.color] ?? 0) + n;
        k.addLog(game, `${player.name} erhält ${n} Mana (${step.color}).`);
      }
      if (step.left > n) ctx.next = [{ type: "manaMix", n: step.left - n, colors: step.others }];
      return true;
    }
    case "zonePick":
      ctx.didMay = ids.length > 0;
      ctx.lastGroup = [...ids];
      if (ids.length === 1) ctx.lastControlled = ids[0];
      for (const id of ids) {
        const card = game.cards[id];
        for (const zone of ["hand", "graveyard", "library"]) {
          const at = player[zone].indexOf(id);
          if (at !== -1) player[zone].splice(at, 1);
        }
        if (step.to === "battlefield") {
          k.enterFor(game, card, userId);
          if (step.tapped) card.tapped = true;
        } else if (step.to === "bottom") player.library.unshift(id);
        else player[step.to].push(id);
      }
      if (ids.length > 0) k.addLog(game, `${player.name} legt ${step.to === "bottom" ? `${ids.length} Karte${ids.length === 1 ? "" : "n"}` : ids.map(id => k.nameOf(game, id)).join(", ")} ${{ hand: "auf die Hand", battlefield: "aufs Schlachtfeld", bottom: "unter die Bibliothek", exile: "ins Exil" }[step.to]}.`);
      return true;
    case "tapAnyX":
      for (const id of ids) k.tapCard(game, game.cards[id]);
      ctx.x = ids.length;
      ctx.didMay = ids.length > 0;
      if (ids.length > 0) k.addLog(game, `${player.name} tappt ${ids.length} Karte${ids.length === 1 ? "" : "n"}.`);
      return true;
    case "keepOne":
      ctx.kept = [...ctx.kept, ...ids];
      return true;
    case "popCounter":
      k.putCounters(game, game.cards[ids[0]], step.kind, step.n);
      return true;
    default: return fanStep(game, step, ids, userId, ctx, k);
  }
}

export function popularHolds(game, ctx, cond, k) {
  if (cond.kind !== "popular") return fanHolds(game, ctx, cond, k);
  // „it“: das Ziel des vorigen Satzes, sonst die eben exilierte, die auslösende oder die eigene Karte
  const it = game.cards[ctx.targets?.[0]] ?? game.cards[ctx.lastExiled?.at(-1)] ?? game.cards[ctx.subjectCard] ?? game.cards[ctx.source] ?? null;
  const me = game.players[ctx.controller];
  const inPlay = it && k.onBattlefield(game, it.id);
  const stat = (card, key) => (key === "mv" ? k.defOf(game, card).manaValue ?? 0 : key === "power" ? k.powerOf(game, card) : k.toughnessOf(game, card));
  switch (cond.what) {
    case "mainPhase": return ["main1", "main2"].includes(game.turn.phase);
    case "destroyedWay": return (ctx.targets ?? []).some(id => game.players[id] === undefined && ctx.snap?.[id] && !k.onBattlefield(game, id));
    case "sameName": {
      const counts = {};
      for (const id of me.battlefield) {
        const def = k.defOf(game, game.cards[id]);
        if (def.name && (cond.type === "permanent" || def.types[cond.type])) counts[`:${def.name}`] = (counts[`:${def.name}`] ?? 0) + 1;
      }
      return Object.values(counts).some(n => n >= cond.n);
    }
    case "itStat": {
      if (!it) return false;
      const value = inPlay || cond.stat === "mv" ? stat(it, cond.stat) : it.lastStats?.[cond.stat] ?? k.defOf(game, it)[cond.stat] ?? 0;
      return cond.op === "gte" ? value >= cond.n : value <= cond.n;
    }
    case "itStrongest": return Boolean(inPlay) && k.creatures(game).every(card => card === it || k.powerOf(game, card) < k.powerOf(game, it));
    case "itAttacked": return Boolean(it && (inPlay ? game.combat?.attackers?.some(entry => entry.id === it.id) : it.lastStats?.attacking));
    case "itWas": {
      if (!it) return false;
      if (cond.alive) return Boolean(inPlay ? k.defOf(game, it).types.creature : it.lastStats);
      const { types } = k.defOf(game, it);
      return cond.types.some(type => (type === "permanent" ? !types.instant && !types.sorcery : type === "nonland" ? !types.land : types[type]));
    }
    case "ownGreatest": {
      const all = k.permanents(game).filter(card => cond.type === "permanent" || k.defOf(game, card).types[cond.type]);
      const best = Math.max(...all.map(card => stat(card, cond.stat)));
      return all.some(card => card.owner === ctx.controller && stat(card, cond.stat) === best);
    }
    case "borrowed": return me.battlefield.filter(id => (game.cards[id].origOwner ?? ctx.controller) !== ctx.controller).length >= cond.n;
    default: return false;
  }
}
