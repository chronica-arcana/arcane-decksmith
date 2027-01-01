/** Wirkungen, Bedingungen und Dauerregeln zu rareText.js (Kartenpaket 12). `undefined` = nicht zuständig. */
import { famStep, runFam } from "./familyEffects.js";
import { runScript, scriptStep } from "./scripts.js";

const COLORS = ["W", "U", "B", "R", "G", "C"];

/** Eine Fähigkeit gibt Mana, das nur für bestimmte Zwecke taugt: Stand des Manapools davor. */
export function markPool(game, effect, ctx) {
  if (/^mana(?:Any|Per|Combo|Chosen|Each)?$/.test(effect.type)) ctx.poolMark ??= { ...game.players[ctx.controller].pool };
}

/** Zweckgebundenes Mana liegt nicht im Pool, sondern zahlt wie eine eigene Quelle je ein Mana. */
export const lockedSources = (game, userId, purpose, allowed) => (game.players[userId].lockedMana ?? [])
  .filter(entry => allowed(entry, purpose))
  .map(entry => ({ id: entry.id, units: [[entry.color]], alts: [{ units: [[entry.color]] }] }));

/** Bezahlt eine Quelle aus `lockedSources`; `true`, wenn die Kennung eine solche war. */
export function takeLocked(game, id) {
  for (const seat of game.seats) {
    const player = game.players[seat];
    if (!player.lockedMana?.some(entry => entry.id === id)) continue;
    player.lockedMana = player.lockedMana.filter(entry => entry.id !== id);
    return true;
  }
  return false;
}

const GRAVE_TYPES = ["artifact", "battle", "creature", "enchantment", "planeswalker"];

/** Muldrotha: je Typ bleibender Karten ein Zauber pro Zug; merkt sich den verbrauchten Typ. */
export function useGraveType(game, player, def) {
  const used = player.graveTypes?.turn === game.turn.number ? player.graveTypes.list : [];
  const type = GRAVE_TYPES.find(word => def.types[word] && !used.includes(word));
  player.graveTypes = { turn: game.turn.number, list: type ? [...used, type] : used };
}

/** Eine bleibende Karte verleiht Karten im Friedhof Rückblende, Escape oder Retrace (Lier, Underworld Breach, Six). */
export function lentGrave(game, userId, card, k) {
  if (!k.gameUses(game, "graveLend", rules => rules.graveLend)) return null;
  const player = game.players[userId];
  if (!player?.graveyard.includes(card.id)) return null;
  const def = k.defOf(game, card);
  if (def.types.land || !def.manaCost) return null;
  for (const id of player.battlefield) {
    for (const rule of k.defOf(game, game.cards[id]).rules?.graveLend ?? []) {
      if (rule.myTurn && game.turn.active !== userId) continue;
      if (rule.filter && !k.cardFilterOk(def, rule.filter)) continue;
      if (rule.words && !rule.words.some(word => k.hasSubtype(def, word))) continue;
      if (rule.perType) {
        const used = player.graveTypes?.turn === game.turn.number ? player.graveTypes.list : [];
        if (!GRAVE_TYPES.some(word => def.types[word] && !used.includes(word))) continue;
      }
      return rule;
    }
  }
  return null;
}

/** Manapool für die Anzeige: freies und zweckgebundenes Mana zusammen. */
export function shownPool(player) {
  if (!player.lockedMana?.length) return player.pool;
  const pool = { ...player.pool };
  for (const entry of player.lockedMana) pool[entry.color] = (pool[entry.color] ?? 0) + 1;
  return pool;
}

export function runRare(game, effect, ctx, rest, k) {
  if (effect.type === "script") return runScript(game, effect, ctx, rest, k);
  const player = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  switch (effect.type) {
    case "lockMana": {
      const before = ctx.poolMark;
      delete ctx.poolMark;
      if (!before) return false;
      for (const color of COLORS) {
        const fresh = Math.max(0, (player.pool[color] ?? 0) - (before[color] ?? 0));
        player.pool[color] -= fresh;
        player.lockedMana = [...(player.lockedMana ?? []), ...Array.from({ length: Math.min(fresh, 60) }, () => ({ id: k.newId(game, "m"), color, spend: effect.spend, source: ctx.source }))];
      }
      k.addLog(game, `Dieses Mana zahlt nur für bestimmte Zauber oder Fähigkeiten (${name}).`);
      return false;
    }
    case "exilesOwn": {
      const [who] = k.playersOf(game, effect.who, ctx);
      const options = [...(game.players[who]?.battlefield ?? [])];
      if (options.length === 0) return false;
      const n = Math.min(effect.n, options.length);
      return k.openChoice(game, { userId: who, kind: "cards", prompt: `${name}: Welche ${n} Permanents gehen ins Exil?`, options, min: n, max: n, step: { type: "mechanic", what: "exilesOwn" }, queue: rest, ctx });
    }
    case "losesGame":
      for (const id of k.playersOf(game, effect.who, ctx)) game.players[id].mustLose = `${name}:`;
      return false;
    case "sameNamed": {
      const target = game.cards[ctx.targets[effect.t]];
      if (!target || !k.onBattlefield(game, target.id)) return false;
      const { name: word } = k.defOf(game, target);
      const owner = target.owner;
      const fits = card => card.id === target.id || (k.defOf(game, card).name === word && (!effect.theirs || card.owner === owner) && (effect.what !== "creatures" || k.defOf(game, card).types.creature) && (effect.what !== "nonland permanents" || !k.defOf(game, card).types.land));
      const hit = k.permanents(game).filter(fits);
      k.addLog(game, `${name} betrifft ${hit.length}× ${word}.`);
      for (const card of hit) {
        if (!k.onBattlefield(game, card.id)) continue;
        if (effect.act === "destroy") k.destroyCard(game, card);
        else k.leaveTo(game, card, effect.act === "exile" ? "exile" : "hand");
      }
      return false;
    }
    case "randomGrave": {
      const options = player.graveyard.filter(id => !effect.card || k.defOf(game, game.cards[id]).types[effect.card] || k.hasSubtype(k.defOf(game, game.cards[id]), effect.card));
      const id = options[Math.floor(Math.random() * options.length)];
      if (!id) return false;
      k.addLog(game, `${name}: Der Zufall wählt ${k.nameOf(game, id)}.`);
      return k.runEffects(game, [{ type: "reanimate", t: 0, to: effect.to, counters: 0 }, ...rest], { ...ctx, targets: [id] });
    }
    case "returnHeld":
      for (const seat of game.seats) {
        const zone = game.players[seat].exile;
        for (const id of zone.filter(other => ctx.source && game.cards[other].exiledWith === ctx.source)) {
          zone.splice(zone.indexOf(id), 1);
          delete game.cards[id].exiledWith;
          delete game.cards[id].faceDown;
          game.players[game.cards[id].origOwner ?? game.cards[id].owner].hand.push(id);
          k.addLog(game, `${k.nameOf(game, id)} kehrt auf die Hand zurück (${name}).`);
        }
      }
      return false;
    case "lossPerGone":
      for (const [id, n] of Object.entries(ctx.destroyedOf ?? {})) if (game.players[id] && !game.players[id].eliminated) k.runEffects(game, [{ type: "life", who: { k: "you" }, n: -n }], { ...ctx, controller: id });
      return false;
    case "gainPerGone": {
      const n = ctx.destroyedOf?.[ctx.controller] ?? 0;
      if (n > 0) k.runEffects(game, [{ type: "life", who: { k: "you" }, n }], { ...ctx });
      return false;
    }
    case "orderTop": {
      const who = ctx.targets[effect.t];
      const library = game.players[who]?.library ?? [];
      const n = Math.min(effect.n, library.length);
      if (n <= 1) return false;
      return k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: Lege die obersten ${n} Karten zurück – in der Reihenfolge, in der du sie anklickst (zuerst Gewählte kommen oben).`, options: library.slice(-n), min: n, max: n, step: { type: "mechanic", what: "orderTop", who }, queue: rest, ctx });
    }
    case "pumpTheirs": {
      const who = ctx.targets[effect.t];
      for (const id of game.players[who]?.battlefield ?? []) {
        const card = game.cards[id];
        if (!k.defOf(game, card).types.creature) continue;
        card.tp = (card.tp ?? 0) + effect.p;
        card.tt = (card.tt ?? 0) + effect.th;
      }
      k.addLog(game, `Kreaturen von ${game.players[who]?.name ?? "–"} erhalten ${effect.p}/${effect.th} bis zum Zugende (${name}).`);
      return false;
    }
    case "rad":
      for (const id of k.playersOf(game, effect.who, ctx)) {
        game.players[id].rad = (game.players[id].rad ?? 0) + effect.n;
        k.addLog(game, `${game.players[id].name} erhält ${effect.n} Strahlungsmarke${effect.n === 1 ? "" : "n"} (${name}).`);
      }
      return false;
    case "radTick": {
      // Regel 728: milled so viele Karten; je Nichtland-Karte 1 Leben und eine Marke weniger
      const before = ctx.milledIds;
      ctx.milledIds = [];
      k.runEffects(game, [{ type: "mill", who: { k: "you" }, n: player.rad ?? 0 }], ctx);
      const n = (ctx.milledIds ?? []).filter(id => !k.defOf(game, game.cards[id]).types.land).length;
      ctx.milledIds = before;
      if (n > 0) k.runEffects(game, [{ type: "life", who: { k: "you" }, n: -n }], ctx);
      player.rad = Math.max(0, (player.rad ?? 0) - n);
      return false;
    }
    default: return runFam(game, effect, ctx, rest, k);
  }
}

/** Mengenangaben zu rareText.js; `undefined` = nicht zuständig. */
export function rareAmount(game, ctx, q, k) {
  if (q.kind !== "rare") return undefined;
  const me = game.players[ctx.controller];
  const own = k.defOf(game, game.cards[ctx.source] ?? {})?.name ?? ctx.sourceName;
  const defs = zone => me[zone].map(id => k.defOf(game, game.cards[id]));
  switch (q.what) {
    case "namedGrave": return defs("graveyard").filter(def => def.name === own).length;
    case "namedHere": return defs("battlefield").filter(def => def.name === own && def.types.creature).length;
    case "freshCreatures": return me.battlefield.filter(id => !game.cards[id].token && k.defOf(game, game.cards[id]).types.creature && k.enteredThisTurn(game, game.cards[id])).length;
    case "othersOf": return me.battlefield.filter(id => id !== ctx.source && q.words.some(word => k.hasSubtype(k.defOf(game, game.cards[id]), word))).length;
    case "diedNontoken": return game.turnLog?.turn === game.turn.number ? game.seats.reduce((sum, id) => sum + (game.turnLog[id]?.diedNontoken ?? 0), 0) : 0;
    case "drewTwo": return k.opponents(game, ctx.controller).filter(id => game.players[id].drawTurn === game.turn.number && (game.players[id].drawsThisTurn ?? 0) >= 2).length;
    default: return 0;
  }
}

export function rareStep(game, step, ids, userId, ctx, k) {
  if (step.what === "script") {
    scriptStep(game, step, ids, ctx, k);
    return true;
  }
  if (step.what === "orderTop") {
    const { library } = game.players[step.who];
    for (const id of ids) library.splice(library.indexOf(id), 1);
    library.push(...[...ids].reverse());
    k.addLog(game, `${game.players[userId].name} ordnet die obersten ${ids.length} Karten von ${game.players[step.who].name}.`);
    return true;
  }
  if (step.what !== "exilesOwn") return famStep(game, step, ids, userId, ctx, k);
  for (const id of ids) if (k.onBattlefield(game, id)) k.leaveTo(game, game.cards[id], "exile");
  return true;
}

export function rareHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const hits = game.turn.combatHits ?? [];
  const others = k.alive(game).filter(id => cond.who === "any" || id !== ctx.controller);
  switch (cond.what) {
    case "prowl": return Boolean(source) && hits.some(hit => hit.owner === ctx.controller && (hit.words ?? []).some(word => k.hasSubtype(k.defOf(game, source), word)));
    case "freerunning": return hits.some(hit => hit.owner === ctx.controller && (hit.cmd || (hit.words ?? []).includes("assassin")));
    case "hit": return hits.some(hit => others.includes(hit.player) && (!cond.legendary || hit.legendary) && (!cond.word || (hit.words ?? []).includes(cond.word)));
    case "discarded": return game.turnLog?.turn === game.turn.number && others.some(id => (game.turnLog[id]?.discarded ?? 0) > 0);
    case "names": return new Set(me.battlefield.map(id => k.defOf(game, game.cards[id])).filter(def => k.hasSubtype(def, cond.word)).map(def => def.name)).size >= cond.n;
    case "withAttacker": return (game.combat?.attackers ?? []).some(({ id }) => {
      const card = game.cards[id];
      if (!card || id === ctx.source || card.owner !== ctx.controller) return false;
      const def = k.defOf(game, card);
      return cond.word === "legendary" ? def.types.legendary : k.hasSubtype(def, cond.word);
    });
    case "topLife": {
      const who = cond.of === "subject" ? (game.players[ctx.subject] ? ctx.subject : null) : ctx.controller;
      return Boolean(who) && k.alive(game).filter(id => id !== ctx.controller).every(id => game.players[id].life <= game.players[who].life);
    }
    case "drawsMax": return (me.drawTurn === game.turn.number ? me.drawsThisTurn ?? 0 : 0) <= cond.n;
    case "handBelow": return me.hand.length < cond.n;
    case "isSelf": return ctx.subjectCard === ctx.source;
    case "cameFrom": {
      const from = game.cards[ctx.subjectCard]?.landFrom;
      if (cond.legendary && !k.defOf(game, game.cards[ctx.subjectCard] ?? {})?.types.legendary) return false;
      if (cond.zone === "played") return Boolean(game.cards[ctx.subjectCard]?.landPlayed);
      return Boolean(from) && (cond.zone === "notHand" ? from !== "hand" && game.cards[ctx.subjectCard].landPlayed : from === cond.zone);
    }
    default: return false;
  }
}
