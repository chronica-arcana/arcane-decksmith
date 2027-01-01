/** Wirkungen zu peakText.js; `undefined`, wenn nicht zuständig. */
const typesIn = (game, ids, k) => new Set(ids.flatMap(id => ["artifact", "battle", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"].filter(type => k.defOf(game, game.cards[id]).types[type])));

/** Alle bleibenden Karten, die zu einer Zielangabe passen. */
const matching = (game, spec, ctx, k) => k.permanents(game).filter(card => k.fitsSpec(game, card.id, spec, ctx.controller, { ...(game.cards[ctx.source] ?? {}), id: ctx.source, x: ctx.x ?? 0 }));

export function runPeak(game, effect, ctx, rest, k) {
  const player = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const name = ctx.sourceName ?? "Effekt";
  const ask = (options, min, max, prompt, step, more = {}) => k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: ${prompt}`, options, min, max, queue: rest, ctx, step: { type: "mechanic", ...step }, ...more });
  switch (effect.type) {
    case "poison": {
      const n = effect.n === "X" ? Math.max(0, effect.xValue ?? ctx.x ?? 0) : effect.n;
      for (const id of k.playersOf(game, effect.who, ctx)) {
        game.players[id].poison += n;
        k.addLog(game, `${game.players[id].name} erhält ${n} Giftmarke${n === 1 ? "" : "n"} (jetzt ${game.players[id].poison}, ${name}).`);
      }
      return false;
    }
    case "noGainTurn": {
      const ids = k.playersOf(game, effect.who, ctx);
      game.turn.noGain = [...new Set([...(game.turn.noGain ?? []), ...ids])];
      k.addLog(game, `${ids.map(id => game.players[id].name).join(", ")}: in diesem Zug kein Lebensgewinn (${name}).`);
      return false;
    }
    case "regenAll":
      for (const card of matching(game, effect.spec, ctx, k)) card.regen = true;
      k.addLog(game, `Alle passenden Kreaturen erhalten einen Regenerationsschild bis zum Zugende (${name}).`);
      return false;
    case "pumpKinds": {
      const word = (source?.chosenType ?? ctx.chosenType ?? "").toLowerCase();
      if (!word) return false;
      for (const card of k.creatures(game)) {
        if (k.hasSubtype(k.defOf(game, card), word) === Boolean(effect.not)) continue;
        card.tp = (card.tp ?? 0) + effect.p;
        card.tt = (card.tt ?? 0) + effect.th;
      }
      k.addLog(game, `Kreaturen, die keine ${word} sind, erhalten ${effect.p}/${effect.th} (${name}).`);
      return false;
    }
    case "eachCounters":
      for (const id of effect.ts ? effect.ts.map(t => ctx.targets[t]).filter(Boolean) : effect.made ? [...(ctx.madeTokens ?? [])] : [...(ctx.lastGroup ?? [])]) if (k.onBattlefield(game, id)) k.putCounters(game, game.cards[id], effect.kind, effect.n);
      return false;
    case "pileBack": {
      const word = (source?.chosenType ?? ctx.chosenType ?? "").toLowerCase();
      const limit = effect.sum === "X" ? ctx.x ?? 0 : effect.sum;
      const fits = player.graveyard.filter(id => {
        const def = k.defOf(game, game.cards[id]);
        if (id === ctx.source || !k.cardFilterOk(def, effect.filter)) return false;
        if (effect.chosenType && !(word && k.hasSubtype(def, word))) return false;
        if (effect.mvX && (def.manaValue ?? 0) > (ctx.x ?? 0)) return false;
        return limit === undefined || (def.manaValue ?? 0) <= limit;
      });
      if (fits.length === 0) {
        k.addLog(game, `${name}: keine passende Karte im Friedhof.`);
        return false;
      }
      if (effect.all) {
        bringBack(game, fits, effect, ctx, k);
        return false;
      }
      const hint = limit !== undefined ? ` mit Manawert zusammen höchstens ${limit}` : effect.distinct ? " mit verschiedenen Namen" : "";
      return ask(fits, 0, Math.min(effect.max ?? 99, fits.length), `Welche Karten kommen zurück${hint}?`, { what: "pileBack", effect: { to: effect.to, tapped: effect.tapped, distinct: effect.distinct, limit } });
    }
    case "selfShuffle": {
      if (!source || ctx.isCopy) return false;
      const owner = game.players[source.origOwner ?? source.owner];
      if (k.onBattlefield(game, source.id)) k.leaveTo(game, source, "library");
      for (const zone of ["graveyard", "exile", "hand", "library"]) {
        const at = owner[zone].indexOf(source.id);
        if (at !== -1) owner[zone].splice(at, 1);
      }
      if (!source.token) owner.library.push(source.id);
      k.shuffle(owner.library, k.random?.(game));
      ctx.tucked = source.id;
      k.addLog(game, `${k.nameOf(game, source.id)} wird in die Bibliothek gemischt.`);
      return false;
    }
    case "selfDeep":
      if (!source) return false;
      if (effect.may) return ask(["yes", "no"], 1, 1, `${k.nameOf(game, source.id)} an die ${effect.n}. Stelle der Bibliothek legen?`, { what: "selfDeep", n: effect.n }, { kind: "yesno" });
      tuckDeep(game, source, effect.n, ctx, k);
      return false;
    default: return undefined;
  }
}

function tuckDeep(game, card, n, ctx, k) {
  const owner = game.players[card.origOwner ?? card.owner];
  if (k.onBattlefield(game, card.id)) k.leaveTo(game, card, "library");
  for (const zone of ["graveyard", "exile", "hand", "library", "command"]) {
    const at = owner[zone].indexOf(card.id);
    if (at !== -1) owner[zone].splice(at, 1);
  }
  if (card.token) return;
  owner.library.splice(Math.max(0, owner.library.length - n + 1), 0, card.id);
  ctx.tucked = card.id;
  k.addLog(game, `${k.nameOf(game, card.id)} kommt an die ${n}. Stelle der Bibliothek.`);
}

function bringBack(game, ids, { to, tapped }, ctx, k) {
  const player = game.players[ctx.controller];
  for (const id of ids) {
    const at = player.graveyard.indexOf(id);
    if (at === -1) continue;
    player.graveyard.splice(at, 1);
    if (to === "hand") player.hand.push(id);
    else {
      k.enterFor(game, game.cards[id], ctx.controller);
      if (tapped && game.cards[id]) game.cards[id].tapped = true;
    }
  }
  ctx.lastGroup = [...ids];
  ctx.didMay = ids.length > 0;
  k.addLog(game, `${player.name} holt zurück: ${ids.map(id => k.nameOf(game, id)).join(", ") || "nichts"}.`);
}

/** Antworten auf Auswahlen aus `runPeak`. */
export function peakStep(game, step, ids, userId, ctx, k) {
  if (!ctx) return false;
  switch (step.what) {
    case "pileBack": {
      const { limit, distinct } = step.effect;
      const names = new Set();
      let left = limit ?? Infinity;
      const taken = ids.filter(id => {
        const def = k.defOf(game, game.cards[id]);
        if (distinct && names.has(def.name)) return false;
        if (limit !== undefined && (def.manaValue ?? 0) > left) return false;
        names.add(def.name);
        left -= def.manaValue ?? 0;
        return true;
      });
      bringBack(game, taken, step.effect, ctx, k);
      return true;
    }
    case "selfDeep":
      if (ids[0] === "yes") tuckDeep(game, game.cards[ctx.source], step.n, ctx, k);
      return true;
    default: return false;
  }
}

export function peakAmount(game, ctx, q, k) {
  if (q.kind !== "peak") return undefined;
  const me = game.players[ctx.controller];
  switch (q.what) {
    case "sum": return Math.max(0, q.parts.reduce((sum, part) => sum + k.evalQuantity(game, ctx, part), q.plus));
    case "oppGraveTypes": return typesIn(game, game.seats.filter(id => id !== ctx.controller).flatMap(id => game.players[id].graveyard), k).size;
    case "tokensMade": return game.turn.tokensMade?.[ctx.controller] ?? 0;
    case "graveColor": return me.graveyard.map(id => k.defOf(game, game.cards[id])).filter(def => k.cardFilterOk(def, { colors: [q.color], ...(q.type ? { anyTypes: [q.type] } : {}) })).length;
    case "theirs": {
      const at = game.combat?.attackers?.find(entry => entry.id === ctx.source)?.target;
      const who = q.own ? ctx.controller : ctx.targets?.find(id => game.players[id]) ?? (game.players[ctx.subject] ? ctx.subject : undefined) ?? (game.players[at] ? at : game.cards[at]?.owner);
      return who ? game.players[who].battlefield.filter(id => (q.tapped === undefined || Boolean(game.cards[id].tapped) === q.tapped) && (q.type === "permanent" || k.defOf(game, game.cards[id]).types[q.type])).length : 0;
    }
    default: return 0;
  }
}

export function peakHolds(game, ctx, cond, k) {
  const me = game.players[ctx.controller];
  const source = game.cards[ctx.source] ?? null;
  const it = game.cards[ctx.targets?.[0]] ?? game.cards[ctx.subjectCard] ?? source;
  switch (cond.what) {
    case "life": return me.life >= cond.n;
    case "notToken": return Boolean(it) && !it.token;
    case "fewerCounters": return Boolean(source) && k.onBattlefield(game, source.id) && (source.counters[cond.counter] ?? 0) < cond.n;
    case "drawnMore": return me.drawTurn === game.turn.number && (me.drawsThisTurn ?? 0) > cond.n;
    case "theirHandEmpty": {
      const who = game.players[ctx.subject] ? ctx.subject : game.turn.active;
      return game.players[who].hand.length === 0;
    }
    case "toughnessBelow": return (it?.lastStats?.toughness ?? 99) < cond.n;
    default: return false;
  }
}

/** Darf dieser Spieler gerade kein Leben dazugewinnen? */
export function gainBarred(game, userId, k) {
  if (game.turn.noGain?.includes(userId)) return true;
  return k.gameUses(game, "noGain", rules => rules.noGain) && game.seats.some(seat => game.players[seat].battlefield.some(id => {
    const rule = k.defOf(game, game.cards[id]).rules?.noGain;
    return rule && (rule === "any" || (rule === "opp") === (seat !== userId));
  }));
}
