import { runWave, waveAmount, waveHolds, waveStep } from "./waveEffects.js";

/** Wirkungen, Filter, Bedingungen und Mengen zu familyText.js (Kartenpakete 13–20). `undefined` = nicht zuständig. */
const wordsOf = def => String(def?.typeLine ?? "").split("—")[1]?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
const OUTLAWS = ["assassin", "mercenary", "pirate", "rogue", "warlock"];
const LANDS = [["plains", "Ebene"], ["island", "Insel"], ["swamp", "Sumpf"], ["mountain", "Gebirge"], ["forest", "Wald"]];

export const SNAP_STATES = ["attacking", "blocking", "blocked", "enchanted", "equipped", "modified", "face down", "suspected", "goaded", "renowned"];
/** Zustände einer Kreatur, nach denen Karten fragen. */
export function inState(game, card, state, k) {
  const combat = game.combat;
  const attacks = combat?.attackers.some(entry => entry.id === card.id) ?? false;
  const blocks = combat?.blocks.some(entry => entry.blocker === card.id) ?? false;
  const geared = word => Object.values(game.cards).some(other => other.attachedTo === card.id && k.onBattlefield(game, other.id) && k.hasSubtype(k.defOf(game, other), word));
  switch (state) {
    case "attacking": return attacks;
    case "blocking": return blocks;
    case "attacking or blocking": return attacks || blocks;
    case "tapped": return Boolean(card.tapped);
    case "untapped": return !card.tapped;
    case "blocked": return combat?.blocks.some(entry => entry.attacker === card.id) ?? false;
    case "unblocked": return attacks && !combat.blocks.some(entry => entry.attacker === card.id) && combat.done?.length > 0;
    case "face-down": case "face down": return Boolean(card.faceDown);
    case "face-up": return !card.faceDown;
    case "suspected": return Boolean(card.suspected) || k.hasKeyword(game, card, "suspected");
    case "goaded": return k.isGoaded(game, card);
    case "renowned": return Boolean(card.renowned);
    case "saddled": return card.saddledTurn === game.turn.number;
    case "paired": case "paired with another creature": return Boolean(card.pairedWith);
    case "outlaw": return OUTLAWS.some(word => k.hasSubtype(k.defOf(game, card), word));
    case "enchanted": return geared("aura");
    case "equipped": return geared("equipment");
    case "modified": return Object.values(card.counters ?? {}).some(n => n > 0) || geared("equipment") || geared("aura");
    default: return false;
  }
}

/** Zusatzbedingungen `spec.fam` einer Zielangabe. */
export function famFits(game, card, def, wants, controller, src, k) {
  const now = game.turn.number;
  const value = of => (of === "mv" ? def.manaValue ?? 0 : of === "power" ? k.powerOf(game, card) : k.toughnessOf(game, card));
  return wants.every(want => {
    if (want.allColors && !want.allColors.every(color => k.colorsOfDef(def).includes(color))) return false;
    if (want.alone && (game.combat?.attackers ?? []).length !== 1) return false;
    if (want.notHost && game.cards[src?.id]?.attachedTo === card.id) return false;
    if (want.attacked && card.attackedTurn !== now) return false;
    if (want.blocked && card.blockedTurn !== now) return false;
    if (want.dealt && card.dealtTurn !== now) return false;
    if (want.facing) {
      const blocks = game.combat?.blocks ?? [];
      const blocker = blocks.some(entry => entry.blocker === card.id && entry.attacker === src?.id);
      const attacker = blocks.some(entry => entry.attacker === card.id && entry.blocker === src?.id);
      if (!(want.facing === "both" ? blocker || attacker : want.facing === "blocker" ? blocker : attacker)) return false;
    }
    if (want.noCounter && (card.counters?.[want.noCounter] ?? 0) > 0) return false;
    if (want.stout && !(value("toughness") > value("power"))) return false;
    if (want.square && value("toughness") !== value("power")) return false;
    if (want.greatest) {
      const pool = k.creatures(game).filter(other => want.among === "all" || (want.among === "you") === (other.owner === controller));
      const of = other => (want.greatest === "power" ? k.powerOf(game, other) : k.toughnessOf(game, other));
      if (!pool.includes(card) || pool.some(other => of(other) > value(want.greatest))) return false;
    }
    if (want.size) {
      const [p, th] = want.base ? [k.basePowerOf(game, card), def.toughness ?? 0] : [value("power"), value("toughness")];
      if (p !== want.size[0] || th !== want.size[1]) return false;
    }
    if (want.exact && value(want.exact) !== want.n) return false;
    if (want.below) {
      const source = game.cards[src?.id];
      if (!source) return false;
      const limit = want.than === "mv" ? k.defOf(game, source).manaValue ?? 0 : want.than === "power" ? k.powerOf(game, source) : k.toughnessOf(game, source);
      if (!(value(want.below) < limit)) return false;
    }
    if (want.sameNameAsSource && def.name !== k.defOf(game, game.cards[src?.id] ?? {})?.name) return false;
    if (want.anyKeyword && !want.anyKeyword.some(word => k.hasKeyword(game, card, word))) return false;
    if (want.allKeywords && !want.allKeywords.every(word => k.hasKeyword(game, card, word))) return false;
    if (want.noneKeyword && want.noneKeyword.some(word => k.hasKeyword(game, card, word))) return false;
    if (want.state && !inState(game, card, want.state, k)) return false;
    if (want.anyState && !want.anyState.some(state => inState(game, card, state, k))) return false;
    return true;
  });
}

const itOf = (game, ctx) => game.cards[ctx.subjectCard] ?? game.cards[ctx.targets?.[0]] ?? null;
const sides = (game, ctx, who, k) => (who === "you" ? [ctx.controller] : who === "all" ? k.alive(game) : who === "opp" ? k.opponents(game, ctx.controller) : who === "defending" ? k.partyIds(game, { k: "defending" }, ctx) : [ctx.subject ?? ctx.targets?.find(id => game.players[id])].filter(Boolean));
/** Handkarten im Versorgungssegment: die schon automatisch gezogene Karte zählt noch nicht. */
const handOf = (game, ctx, id) => (game.players[id]?.hand.length ?? 0) - (ctx.early && id === game.turn.active ? 1 : 0);
const compare = (value, op, n) => (op === "gte" ? value >= n : op === "lte" ? value <= n : op === "gt" ? value > n : value === n);

/** Passende Karten in den Händen von `seats`. */
const matching = (game, ctx, spec, seats, k) => seats.flatMap(id => game.players[id].battlefield).filter(id => k.matches(game, game.cards[id], { ...spec, ctrl: undefined }, { id: ctx.source, owner: ctx.controller })).length;

export function famHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const here = Boolean(source) && k.onBattlefield(game, source.id);
  const now = game.turn.number;
  const it = itOf(game, ctx);
  const casts = id => (game.players[id].castTurn === now ? game.players[id].castsThisTurn ?? 0 : 0);
  switch (cond.what) {
    case "not": return !k.holds(game, ctx, cond.cond);
    case "kickedWith": return Boolean((ctx.castInfo?.kickWith ?? source?.kickWith)?.includes(cond.cost));
    case "freshBlade": return here && !source.dealtEver;
    case "geared": return here && (inState(game, source, "equipped", k) || inState(game, source, "enchanted", k));
    case "selfState": return here && inState(game, source, cond.state, k);
    case "itState": {
      if (!it) return false;
      if (k.onBattlefield(game, it.id)) return inState(game, it, cond.state, k);
      const before = ctx.snap?.[it.id]; // schon weg („If it was tapped, …“): Stand beim Verrechnen
      return Boolean(before) && (cond.state === "untapped" ? !before.tapped : Boolean(before[cond.state] ?? before.is?.includes(cond.state)));
    }
    case "selfFits": return here && k.matches(game, source, cond.spec, source);
    case "itFits": return Boolean(it) && k.matches(game, it, cond.spec, source ?? it);
    case "foughtThisTurn": {
      const who = cond.it ? it : source;
      return Boolean(who) && (who.attackedTurn === now || who.blockedTurn === now);
    }
    case "hitOpponent": return Boolean(source) && source.hitFoeTurn === now;
    case "count": {
      const seats = sides(game, ctx, cond.who, k);
      if (cond.who === "defending" && seats[0]) ctx.subject ??= seats[0]; // „that player“ im Folgesatz
      const counts = cond.who === "opp" && cond.op === "gte" && cond.n > 1 ? Math.max(0, ...seats.map(id => matching(game, ctx, cond.spec, [id], k))) : matching(game, ctx, cond.spec, seats, k);
      return compare(counts, cond.op, cond.n);
    }
    case "noMonarch": return !game.monarch;
    case "subjectMonarch": return Boolean(game.monarch) && game.monarch === (ctx.subject ?? game.cards[source?.attachedTo]?.owner);
    case "subjectHand": {
      return Boolean(game.players[ctx.subject]) && compare(handOf(game, ctx, ctx.subject), cond.op, cond.n ?? handOf(game, ctx, ctx.controller));
    }
    case "someHand": return sides(game, ctx, cond.who, k).some(id => compare(handOf(game, ctx, id), cond.op, cond.n));
    case "casts": return compare(casts(ctx.controller), cond.op, cond.n);
    case "anyoneAttacked": return Object.values(game.cards).some(card => card.attackedTurn === now);
    case "lifeMoved": return k.evalQuantity(game, ctx, { kind: "lifeGained" }) > 0 || k.lifeLost(game, ctx.controller) > 0;
    case "library": return k.alive(game).some(id => game.players[id].library.length <= cond.n);
    case "moreCreatures": {
      const n = id => game.players[id].battlefield.filter(other => k.defOf(game, game.cards[other]).types.creature).length;
      const rivals = cond.than === "each" ? k.opponents(game, ctx.controller) : cond.than === "defending" ? k.partyIds(game, { k: "defending" }, ctx) : [game.turn.active].filter(id => id !== ctx.controller);
      return rivals.length > 0 && rivals.every(id => n(ctx.controller) > n(id));
    }
    case "subjectColors": {
      const colors = it ? k.colorsOfDef(k.defOf(game, it)) : [];
      return cond.all ? cond.all.every(color => colors.includes(color)) : cond.any.some(color => colors.includes(color));
    }
    case "subjectAdventure": return Boolean(it) && /\bAdventure\b/.test(JSON.stringify([k.defOf(game, it).faces?.map(face => face.typeLine), k.defOf(game, it).layout, it.def?.faces?.map(face => face.typeLine)]));
    case "subjectForeign": return Boolean(it) && (it.origOwner ?? it.owner) !== ctx.controller;
    default: return waveHolds(game, ctx, cond, k) ?? false;
  }
}

export function famAmount(game, ctx, q, k) {
  if (q.kind !== "fam") return undefined;
  const me = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const own = k.defOf(game, source ?? {})?.name ?? ctx.sourceName;
  const defs = ids => ids.map(id => k.defOf(game, game.cards[id]));
  const everyone = k.alive(game);
  const it = itOf(game, ctx);
  switch (q.what) {
    case "kicks": return k.evalQuantity(game, ctx, { kind: "kickCount" });
    case "blockers": {
      const held = id => (game.combat?.blocks ?? []).filter(entry => entry.attacker === id).length;
      const n = q.ref === "self" ? held(ctx.source) : held(it?.id) || held(ctx.source); // „it“ ist je nach Auslöser der Blocker selbst
      return Math.max(0, n - (q.minus ?? 0));
    }
    case "colorsOfIt": return it ? k.colorsOfDef(k.defOf(game, it)).length : 0;
    case "allHands": return everyone.reduce((sum, id) => sum + handOf(game, ctx, id), 0);
    case "minusHand": return Math.max(0, q.n - handOf(game, ctx, ctx.subject ?? ctx.targets?.find(id => game.players[id])));
    case "plus": return q.n + k.evalQuantity(game, ctx, q.q);
    case "sum": return q.qs.reduce((sum, part) => sum + k.evalQuantity(game, ctx, part), 0);
    case "namedAllGraves": return everyone.reduce((sum, id) => sum + defs(game.players[id].graveyard).filter(def => (q.name ? def.name.toLowerCase() === q.name : def.name === own)).length, 0);
    case "namedOwn": return me.battlefield.filter(id => k.defOf(game, game.cards[id]).name === own && !(q.other && id === ctx.source)).length;
    case "namedAll": return k.permanents(game).filter(card => k.defOf(game, card).name === own && !(q.other && card.id === ctx.source)).length;
    case "namedLand": return defs(me.battlefield).filter(def => def.types.land && def.name.toLowerCase() === q.name).length;
    case "powersAmong": return new Set(me.battlefield.map(id => game.cards[id]).filter(card => k.defOf(game, card).types.creature).map(card => k.powerOf(game, card))).size;
    case "graveTop": return Math.max(0, ...defs(me.graveyard).map(def => def.manaValue ?? 0));
    case "startLife": return game.startLife ?? 40;
    case "spellsGone": {
      const exiled = game.seats.flatMap(id => game.players[id].exile).filter(id => (game.cards[id].origOwner ?? game.cards[id].owner) === ctx.controller);
      return defs([...exiled, ...me.graveyard]).filter(def => def.types.instant || def.types.sorcery).length;
    }
    case "playersAttacked": return new Set((game.combat?.attackers ?? []).map(entry => entry.target).filter(id => game.players[id])).size;
    case "players": return everyone.length;
    case "otherOpponents": return Math.max(0, k.opponents(game, ctx.controller).filter(id => id !== ctx.subject).length);
    case "opponentsHurt": return k.opponents(game, ctx.controller).filter(id => game.players[id].hurtTurn === game.turn.number).length;
    case "opponentsBy": {
      const n = id => defs(game.players[id].battlefield).filter(def => def.types.creature).length;
      return k.opponents(game, ctx.controller).filter(id => (q.more ? n(id) > n(ctx.controller) : n(id) < n(ctx.controller))).length;
    }
    case "fullGraves": return everyone.filter(id => game.players[id].graveyard.length >= q.n).length;
    case "library": return me.library.length;
    case "graveNon": return defs(me.graveyard).filter(def => !q.types.some(type => def.types[type])).length;
    case "allCasts": return Math.max(0, everyone.reduce((sum, id) => sum + (game.players[id].castTurn === game.turn.number ? game.players[id].castsThisTurn ?? 0 : 0), 0) - (q.minus ?? 0));
    case "theirExile": return game.seats.flatMap(id => game.players[id].exile).filter(id => (game.cards[id].origOwner ?? game.cards[id].owner) !== ctx.controller).length;
    case "subjectCount": {
      const who = ctx.subject ?? ctx.targets?.find(id => game.players[id]) ?? game.cards[ctx.targets?.[0]]?.owner ?? ctx.subjectOwner;
      return who ? matching(game, ctx, q.spec, [who], k) : 0;
    }
    case "targetCount": return game.players[ctx.targets?.[q.t]] ? matching(game, ctx, q.spec, [ctx.targets[q.t]], k) : 0;
    case "kinMost": {
      const tally = {};
      for (const def of defs(me.battlefield)) if (def.types.creature) for (const word of new Set(wordsOf(def))) tally[word] = (tally[word] ?? 0) + 1;
      return Math.max(0, ...Object.values(tally));
    }
    default: return waveAmount(game, ctx, q, k) ?? 0;
  }
}

export function runFam(game, effect, ctx, rest, k) {
  const me = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  const source = game.cards[ctx.source] ?? null;
  const count = effect.n === "X" ? Math.max(0, effect.xRef ? k.evalQuantity(game, ctx, effect.xRef) : ctx.x ?? 0) : effect.n;
  const aim = game.cards[ctx.targets?.[effect.t]] ?? null;
  const ask = (userId, options, min, max, prompt, step, more = {}) => k.openChoice(game, { userId, kind: "cards", prompt: `${name}: ${prompt}`, options, min, max, queue: rest, ctx, step: { type: "mechanic", ...step }, ...more });
  switch (effect.type) {
    case "famNothing": return false;
    case "famBase": {
      const card = effect.self ? source : aim;
      if (!card || !k.onBattlefield(game, card.id)) return false;
      const def = k.defOf(game, card);
      const now = card.tempBase ?? card.permBase ?? { p: def.power ?? 0, th: def.toughness ?? 0 };
      card.tempBase = effect.stat === "power" ? { p: count, th: now.th } : { p: now.p, th: count };
      k.addLog(game, `${k.nameOf(game, card.id)} hat bis zum Zugende Grund-${effect.stat === "power" ? "Stärke" : "Widerstandskraft"} ${count} (${name}).`);
      return false;
    }
    case "famHitDefender": {
      const attacker = ctx.subjectCard ?? ctx.source;
      const entry = game.combat?.attackers.find(item => item.id === attacker);
      if (entry) k.dealDamage(game, source, entry.target, count);
      return false;
    }
    case "famSweep": {
      const id = ctx.targets?.[effect.t];
      const who = game.players[id] ? id : game.cards[id]?.owner;
      if (!who) return false;
      if (!effect.spareOwner) k.dealDamage(game, source, id, count);
      for (const other of [...game.players[who].battlefield]) {
        if (!game.cards[other] || other === id || !k.onBattlefield(game, other)) continue;
        if (effect.spec ? k.matches(game, game.cards[other], effect.spec, source ?? game.cards[other]) : effect.types.some(type => k.defOf(game, game.cards[other]).types[type])) k.dealDamage(game, source, other, count);
      }
      return false;
    }
    case "famHitController": {
      const item = effect.t !== undefined ? game.stack.find(entry => entry.sid === ctx.targets?.[effect.t]) : null;
      const who = item?.controller ?? ctx.targetController ?? ctx.subject ?? game.cards[ctx.subjectCard]?.owner;
      if (game.players[who]) k.dealDamage(game, source, who, count);
      return false;
    }
    case "famHitHostOwner": {
      const host = game.cards[source?.attachedTo];
      if (host) k.dealDamage(game, source, host.owner, count);
      return false;
    }
    case "famSplit": {
      const ids = effect.ts.map(t => ctx.targets?.[t]).filter(id => id && (game.players[id] || (game.cards[id] && k.onBattlefield(game, id))));
      if (ids.length === 0 || count <= 0) return false;
      if (ids.length === 1) {
        k.dealDamage(game, source, ids[0], count);
        return false;
      }
      return splitNext(game, { ids, left: count, done: [] }, ctx, rest, k, name);
    }
    case "famLure": {
      const id = effect.self ? ctx.source : ctx.targets?.[effect.t];
      if (id && game.cards[id]) return k.runEffects(game, [{ type: "grantTarget", t: 0, kws: ["lure"] }, ...rest], { ...ctx, targets: [id] });
      return false;
    }
    case "famSlip": {
      const card = source;
      if (card) card.slipsTurn = game.turn.number;
      k.addLog(game, `${k.nameOf(game, ctx.source)} teilt Kampfschaden zu, als wäre sie nicht geblockt.`);
      return false;
    }
    case "famFetch": {
      const fits = id => {
        const def = k.defOf(game, game.cards[id]);
        return effect.name ? def.name.toLowerCase() === effect.name || def.name.toLowerCase().startsWith(`${effect.name} //`) : k.cardFilterOk(def, effect.filter);
      };
      const options = effect.zones.flatMap(zone => me[zone].filter(fits));
      if (options.length === 0) {
        k.addLog(game, `${me.name} durchsucht ${effect.zones.includes("library") ? "Bibliothek und Friedhof" : "den Friedhof"} und findet nichts (${name}).`);
        k.shuffle(me.library);
        return false;
      }
      return ask(ctx.controller, options, 0, 1, "Welche Karte holst du aus Bibliothek oder Friedhof?", { what: "famFetch", to: effect.to });
    }
    case "famTuck": {
      if (!aim || !k.onBattlefield(game, aim.id)) return false;
      ctx.subject = aim.origOwner ?? aim.owner; // „that player“ im Folgesatz
      if (effect.where === "shuffle") {
        const owner = ctx.subject;
        k.leaveTo(game, aim, "library");
        k.shuffle(game.players[owner].library);
        if (effect.draw) k.drawCards(game, owner, effect.draw);
        return false;
      }
      const owner = aim.origOwner ?? aim.owner;
      const label = { ends: "Ganz nach oben", second: "An zweiter Stelle von oben", third: "An dritter Stelle von oben" }[effect.where];
      return ask(owner, ["top", "bottom"], 1, 1, `Wohin kommt ${k.nameOf(game, aim.id)} in deiner Bibliothek?`, { what: "famTuck", id: aim.id, where: effect.where }, { kind: "yesno", labels: { top: label, bottom: "Ganz nach unten" } });
    }
    case "famProcess": {
      const options = game.seats.flatMap(id => game.players[id].exile).filter(id => (game.cards[id].origOwner ?? game.cards[id].owner) !== ctx.controller);
      if (options.length === 0) {
        ctx.didMay = false;
        return false;
      }
      return ask(ctx.controller, options, effect.may ? 0 : 1, 1, "Welche Karte eines Gegners geht aus dem Exil in den Friedhof?", { what: "famProcess" });
    }
    case "famLandType": {
      if (!aim) return false;
      return ask(ctx.controller, LANDS.map(([word]) => word), 1, 1, "Welcher Standardlandtyp?", { what: "famLandType", id: aim.id }, { kind: "yesno", labels: Object.fromEntries(LANDS) });
    }
    default: return runWave(game, effect, ctx, rest, k);
  }
}

/** „divided as you choose“ mit X: für jedes Ziel der Reihe nach eine Zahl (das letzte bekommt den Rest). */
function splitNext(game, state, ctx, rest, k, name) {
  const [id, ...more] = state.ids;
  const label = game.players[id]?.name ?? k.nameOf(game, id);
  const most = state.left - more.length;
  const options = Array.from({ length: Math.max(1, most) }, (_, i) => String(i + 1));
  return k.openChoice(game, { userId: ctx.controller, kind: "yesno", prompt: `${name}: Wie viel Schaden an ${label}? (noch ${state.left} zu verteilen)`, options, min: 1, max: 1, labels: Object.fromEntries(options.map(n => [n, n])), queue: rest, ctx, step: { type: "mechanic", what: "famSplit", state, name } });
}

export function famStep(game, step, ids, userId, ctx, k) {
  const source = game.cards[ctx.source] ?? null;
  const name = ctx.sourceName ?? "Effekt";
  switch (step.what) {
    case "famSplit": {
      const n = Math.max(1, Number(ids[0]) || 1);
      const [id, ...more] = step.state.ids;
      const done = [...step.state.done, [id, n]];
      const left = step.state.left - n;
      if (more.length > 1 && left > 0) {
        splitNext(game, { ids: more.slice(0, left), left, done }, ctx, [], k, name);
        return true;
      }
      if (more.length === 1 && left > 0) done.push([more[0], left]);
      for (const [aim, amount] of done) k.dealDamage(game, source, aim, amount);
      return true;
    }
    case "famFetch": {
      const player = game.players[userId];
      for (const id of ids) {
        for (const zone of ["library", "graveyard"]) if (player[zone].includes(id)) player[zone].splice(player[zone].indexOf(id), 1);
        player.hand.push(id);
        k.addLog(game, `${player.name} nimmt ${k.nameOf(game, id)} auf die Hand (${name}).`);
      }
      k.shuffle(player.library);
      return true;
    }
    case "famTuck": {
      const card = game.cards[step.id];
      if (!card || !k.onBattlefield(game, card.id)) return true;
      const owner = card.origOwner ?? card.owner;
      k.leaveTo(game, card, "library");
      const { library } = game.players[owner];
      if (!library.includes(card.id)) return true; // Spielstein oder Kommandant
      library.splice(library.indexOf(card.id), 1);
      const at = ids[0] === "bottom" ? 0 : Math.max(0, library.length - { ends: 0, second: 1, third: 2 }[step.where]);
      library.splice(at, 0, card.id);
      return true;
    }
    case "famProcess":
      for (const id of ids) {
        const owner = game.cards[id].origOwner ?? game.cards[id].owner;
        for (const seat of game.seats) if (game.players[seat].exile.includes(id)) game.players[seat].exile.splice(game.players[seat].exile.indexOf(id), 1);
        delete game.cards[id].faceDown;
        game.players[owner].graveyard.push(id);
        k.addLog(game, `${k.nameOf(game, id)} geht aus dem Exil in den Friedhof von ${game.players[owner].name} (${name}).`);
      }
      ctx.didMay = ids.length > 0;
      return true;
    case "famLandType":
      k.runEffects(game, [{ type: "alter", t: 0, pred: { p: 0, th: 0, kws: [], shape: { subtypes: [ids[0]] } }, until: "eot" }], { ...ctx, targets: [step.id] });
      return true;
    default: return waveStep(game, step, ids, userId, ctx, k) ?? false;
  }
}

export function describeFam(effect) {
  const n = effect.n === "X" ? "X" : effect.n;
  switch (effect.type) {
    case "famNothing": return "";
    case "famBase": return `Setzt die Grund-${effect.stat === "power" ? "Stärke" : "Widerstandskraft"} bis zum Zugende auf ${n}.`;
    case "famHitDefender": return `Fügt dem angegriffenen Spieler oder Planeswalker ${n} Schaden zu.`;
    case "famSweep": return `Fügt ${effect.spareOwner ? "" : "dem Ziel und "}allen passenden Kreaturen dieses Spielers ${n} Schaden zu.`;
    case "famHitController": return `Fügt dem Beherrscher des Zaubers ${n} Schaden zu.`;
    case "famHitHostOwner": return `Fügt dem Beherrscher der verzauberten Karte ${n} Schaden zu.`;
    case "famSplit": return "Verteilt X Schaden frei auf die Ziele.";
    case "famLure": return "Alle Kreaturen, die sie blocken können, müssen es tun.";
    case "famSlip": return "Teilt Kampfschaden zu, als wäre sie nicht geblockt.";
    case "famFetch": return `Sucht ${effect.name ? `„${effect.name}“` : "eine passende Karte"} in Bibliothek oder Friedhof und nimmt sie auf die Hand.`;
    case "famTuck": return effect.where === "shuffle" ? "Der Besitzer mischt das Ziel in seine Bibliothek." : "Der Besitzer legt das Ziel nach seiner Wahl oben oder unten in die Bibliothek.";
    case "famProcess": return "Eine Karte eines Gegners geht aus dem Exil in seinen Friedhof.";
    case "famLandType": return "Das Land wird bis zum Zugende zu einem Standardlandtyp deiner Wahl.";
    default: return null;
  }
}
