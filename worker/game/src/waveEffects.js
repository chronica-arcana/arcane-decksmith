/** Wirkungen, Bedingungen und Mengen zu waveText.js. `undefined` = nicht zuständig. */
const wordsOf = def => String(def?.typeLine ?? "").split("—")[1]?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];

/** Karten, die in diesem Zug unter der Kontrolle von `userId` ins Spiel kamen; auch solche, die schon wieder weg sind. */
function arrivals(game, ctx, spec, another, k) {
  const log = game.turnLog?.turn === game.turn.number ? game.turnLog[ctx.controller]?.came ?? [] : [];
  const source = game.cards[ctx.source] ?? null;
  return log.filter(entry => {
    if (another && entry.id === ctx.source) return false;
    const card = game.cards[entry.id];
    if (card && k.onBattlefield(game, card.id)) return k.matches(game, card, spec, source ?? card);
    // schon fort: nach der Typzeile beim Betreten beurteilen
    const line = entry.line.toLowerCase();
    const has = word => line.split(/[^a-z'-]+/).includes(word);
    const kind = spec.kind === "myCreature" ? "creature" : spec.kind;
    if (kind !== "permanent" && !has(kind)) return false;
    return !spec.nonTypes?.some(has) && !(spec.subtypes && !spec.subtypes.some(has)) && !spec.keyword && !spec.colors && !spec.stat && !spec.fam;
  }).length;
}

const values = (game, ids, k, nonland) => new Set(ids.map(id => k.defOf(game, game.cards[id])).filter(def => !nonland || !def.types.land).map(def => def.manaValue ?? 0)).size;
const logOf = (game, id, key) => (game.turnLog?.turn === game.turn.number ? game.turnLog[id]?.[key] ?? 0 : 0);

export function waveHolds(game, ctx, cond, k) {
  const now = game.turn.number;
  const attackers = (game.combat?.attackers ?? []).map(entry => game.cards[entry.id]).filter(Boolean);
  const source = game.cards[ctx.source] ?? null;
  switch (cond.what) {
    case "selfInGrave": return game.seats.some(id => game.players[id].graveyard.includes(ctx.source));
    case "graveOrPlay": return k.onBattlefield(game, ctx.source) || game.seats.some(id => game.players[id].graveyard.includes(ctx.source));
    case "came": return arrivals(game, ctx, cond.spec, cond.another, k) >= cond.n;
    case "void": return game.seats.some(id => logOf(game, id, "left:nonland") > 0 || logOf(game, id, "warped") > 0);
    case "graveValues": return values(game, game.players[ctx.controller].graveyard, k) >= cond.n;
    case "packPower": return attackers.filter(card => card.owner === ctx.controller).reduce((sum, card) => sum + k.powerOf(game, card), 0) >= cond.n;
    case "attackCount": {
      const n = attackers.filter(card => !cond.spec || k.matches(game, card, cond.spec, source ?? card)).length;
      return cond.exact ? n === cond.n : n >= cond.n;
    }
    case "foeGained": return k.opponents(game, ctx.controller).some(id => game.players[id].lifeGainTurn === now && game.players[id].lifeGained > 0);
    case "foeDrew": return k.opponents(game, ctx.controller).some(id => game.players[id].drawTurn === now && game.players[id].drawsThisTurn >= cond.n);
    case "foeLog": return k.opponents(game, ctx.controller).some(id => logOf(game, id, cond.key) >= cond.n);
    default: return undefined;
  }
}

export function waveAmount(game, ctx, q, k) {
  const me = game.players[ctx.controller];
  switch (q.what) {
    case "x": return ctx.x ?? 0;
    case "came": return arrivals(game, ctx, q.spec, q.another, k);
    case "graveValues": return values(game, me.graveyard, k, q.nonland);
    case "boardValues": return values(game, me.battlefield, k, true);
    default: return undefined;
  }
}

const CREATURE_KIND = (word, keep) => ({ p: 0, th: 0, kws: [], shape: { subtypes: [word], ...(keep ? { keep: true } : {}) } });

export function runWave(game, effect, ctx, rest, k) {
  const me = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  const source = game.cards[ctx.source] ?? null;
  const aim = game.cards[ctx.targets?.[effect.t]] ?? null;
  const ask = (options, min, max, prompt, step, more = {}) => k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: ${prompt}`, options, min, max, queue: rest, ctx, step: { type: "mechanic", ...step }, ...more });
  switch (effect.type) {
    case "waveChoice": {
      const ids = effect.options.map((_, i) => String(i));
      return ask(ids, 1, 1, "Was wählst du?", { what: "waveChoice", options: effect.options }, { kind: "yesno", labels: Object.fromEntries(effect.options.map((option, i) => [String(i), option.label])) });
    }
    case "waveKin": {
      const card = effect.self ? source : effect.host ? game.cards[source?.attachedTo] : aim;
      if (!card || !source?.chosenType || !k.onBattlefield(game, card.id)) return false;
      k.runEffects(game, [{ type: "alter", t: 0, pred: CREATURE_KIND(source.chosenType.toLowerCase(), effect.keep), until: effect.until }], { ...ctx, targets: [card.id] });
      return false;
    }
    case "waveEcho": {
      if (!aim) return false;
      const { name: word } = k.defOf(game, aim);
      const others = aim.faceDown ? [] : k.permanents(game).filter(card => card.id !== aim.id && !card.faceDown && k.defOf(game, card).name === word && k.matches(game, card, effect.spec, source ?? card)).map(card => card.id);
      const ids = [aim.id, ...others];
      if (others.length > 0) k.addLog(game, `${name} betrifft ${ids.length}× ${word}.`);
      for (const id of ids) if (game.cards[id] && k.onBattlefield(game, id)) k.runEffects(game, effect.effects, { ...ctx, targets: [id] });
      return false;
    }
    case "waveHunt": {
      const id = ctx.targets?.[effect.t];
      const snap = ctx.snap?.[id];
      const word = snap?.def?.name ?? (game.cards[id] ? k.defOf(game, game.cards[id]).name : null);
      const who = ctx.targetControllers?.[effect.t] ?? ctx.targetController ?? snap?.controller ?? game.cards[id]?.owner;
      const player = game.players[who];
      if (!word || !player) return false;
      const found = ["graveyard", "hand", "library"].flatMap(zone => player[zone]).filter(other => k.defOf(game, game.cards[other]).name === word);
      if (found.length === 0) {
        k.addLog(game, `Kein weiteres ${word} bei ${player.name} (${name}).`);
        k.shuffle(player.library);
        return false;
      }
      if (effect.free) return ask(found, 0, found.length, `Welche Karten namens ${word} gehen ins Exil?`, { what: "waveHunt", who });
      return sweep(game, who, found, name, k);
    }
    case "waveKinship": {
      ctx.didMay = false;
      // im Versorgungssegment ist die Karte fürs Ziehsegment schon auf der Hand: sie lag oben
      const top = game.cards[ctx.early && ctx.controller === game.turn.active ? me.hand.at(-1) : me.library.at(-1)];
      const mine = source ? wordsOf(k.defOf(game, source)) : [];
      if (!top || !k.defOf(game, top).types.creature || !mine.some(word => k.hasSubtype(k.defOf(game, top), word))) return false;
      return ask(["yes", "no"], 1, 1, `${k.nameOf(game, top.id)} vorzeigen?`, { what: "waveKinship", id: top.id }, { kind: "yesno", labels: { yes: "Vorzeigen", no: "Nicht vorzeigen" } });
    }
    case "waveRisen": {
      const holders = effect.all ? game.seats : [ctx.controller];
      const ids = holders.flatMap(id => game.players[id].graveyard).filter(id => game.cards[id].diedTurn === game.turn.number && k.cardFilterOk(k.defOf(game, game.cards[id]), effect.filter));
      for (const id of ids) {
        const { graveyard, exile, hand } = game.players[game.seats.find(seat => game.players[seat].graveyard.includes(id))];
        if (effect.to === "battlefield") {
          k.runEffects(game, [{ type: "reanimate", t: 0, to: "battlefield", counters: 0, anyGraveyard: true }], { ...ctx, targets: [id] });
          continue;
        }
        graveyard.splice(graveyard.indexOf(id), 1);
        (effect.to === "hand" ? hand : exile).push(id);
      }
      k.addLog(game, `${name}: ${ids.length} Karte${ids.length === 1 ? "" : "n"} aus dem Friedhof ${effect.to === "hand" ? "auf die Hand" : effect.to === "exile" ? "ins Exil" : "aufs Schlachtfeld"}.`);
      return false;
    }
    case "waveSacrifice": {
      const card = game.cards[ctx.subjectCard ?? source?.attachedTo];
      if (card && card.owner === ctx.controller && k.onBattlefield(game, card.id)) k.sacrifice(game, card);
      else ctx.didMay = false;
      return false;
    }
    case "waveAnimate": {
      if (!aim || !k.onBattlefield(game, aim.id)) return false;
      const n = k.defOf(game, aim).manaValue ?? 0;
      k.runEffects(game, [{ type: "alter", t: 0, pred: { p: 0, th: 0, kws: [], shape: { p: n, th: n, types: ["artifact", "creature"], keep: true } }, until: "eot" }], { ...ctx, targets: [aim.id] });
      return false;
    }
    default: return undefined;
  }
}

function sweep(game, who, ids, name, k) {
  const player = game.players[who];
  for (const id of ids) {
    for (const zone of ["graveyard", "hand", "library"]) if (player[zone].includes(id)) player[zone].splice(player[zone].indexOf(id), 1);
    player.exile.push(id);
  }
  k.shuffle(player.library);
  k.addLog(game, `${ids.length} gleichnamige Karte${ids.length === 1 ? "" : "n"} von ${player.name} ins Exil (${name}).`);
  return false;
}

export function waveStep(game, step, ids, userId, ctx, k) {
  const name = ctx.sourceName ?? "Effekt";
  switch (step.what) {
    case "waveChoice":
      ctx.next = step.options[Number(ids[0])]?.effects ?? [];
      return true;
    case "waveHunt":
      sweep(game, step.who, ids, name, k);
      return true;
    case "waveKinship":
      ctx.didMay = ids[0] === "yes";
      if (ctx.didMay) k.addLog(game, `${game.players[userId].name} zeigt ${k.nameOf(game, step.id)} vor (${name}).`);
      return true;
    default: return undefined;
  }
}

export function describeWave(effect, describe) {
  switch (effect.type) {
    case "waveChoice": return `Du wählst: ${effect.options.map(option => option.label).join(", ")}.`;
    case "waveKin": return `Bekommt den gewählten Kreaturentyp${effect.until === "eot" ? " bis zum Zugende" : ""}.`;
    case "waveEcho": return `${effect.effects.map(describe).filter(Boolean).join(" ")} Gilt auch für alle gleichnamigen.`;
    case "waveHunt": return "Gleichnamige Karten aus Friedhof, Hand und Bibliothek dieses Spielers gehen ins Exil.";
    case "waveKinship": return "Teilt die oberste Karte einen Kreaturentyp mit dieser, darfst du sie vorzeigen.";
    case "waveRisen": return `Karten, die in diesem Zug vom Schlachtfeld in den Friedhof kamen, ${effect.to === "exile" ? "gehen ins Exil" : effect.to === "hand" ? "kommen auf die Hand" : "kommen zurück aufs Schlachtfeld"}.`;
    case "waveSacrifice": return "Opfere diese Kreatur.";
    case "waveAnimate": return "Wird bis zum Zugende zur Kreatur mit Stärke und Widerstandskraft gleich dem Manabetrag.";
    default: return null;
  }
}
