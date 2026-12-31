/** Wirkungen zu gemText.js; `undefined`, wenn nicht zuständig. */
export function gemFits(game, id, spec, ctx, k) {
  const card = game.cards[id];
  const def = k.defOf(game, card);
  const source = { ...(game.cards[ctx.source] ?? {}), id: ctx.source, x: ctx.x ?? 0, subject: ctx.subject };
  if (!k.fitsSpec(game, id, spec, ctx.controller, source)) return false;
  if (spec.historicNot && (def.types.legendary || def.types.artifact || k.hasSubtype(def, "saga"))) return false;
  if (spec.modifiedNot && k.fitsSpec(game, id, { kind: spec.kind, modified: true }, ctx.controller, source)) return false;
  if (spec.commanderNot && card.cmd) return false;
  return !(spec.noCounter && (card.counters?.[spec.noCounter] ?? 0) > 0);
}

export function runGem(game, effect, ctx, rest, k) {
  const player = game.players[ctx.controller];
  const name = ctx.sourceName ?? "Effekt";
  const ask = (options, min, max, prompt, step, more = {}) => k.openChoice(game, { userId: ctx.controller, kind: "cards", prompt: `${name}: ${prompt}`, options, min, max, queue: rest, ctx, step: { type: "mechanic", ...step }, ...more });
  switch (effect.type) {
    case "massAct": {
      const seats = effect.who ? k.playersOf(game, effect.who, ctx) : null;
      const base = effect.than ? game.cards[effect.than.self ? ctx.source : ctx.targets[effect.than.t]] : null;
      if (effect.than && !base) return false;
      const power = base ? k.powerOf(game, base) : 0;
      const hit = k.permanents(game).filter(card => {
        if (seats && !seats.includes(card.owner)) return false;
        if (effect.than && !(effect.than.op === "greater" ? k.powerOf(game, card) > power : k.powerOf(game, card) < power)) return false;
        return effect.specs.some(spec => gemFits(game, card.id, spec, ctx, k));
      });
      const word = { destroy: "zerstört", exile: "ins Exil geschickt", return: "auf die Hand genommen" }[effect.act];
      k.addLog(game, hit.length === 0 ? `${name}: keine passende Karte im Spiel.` : `${hit.map(card => k.nameOf(game, card.id)).join(", ")}: ${word} (${name}).`);
      for (const card of hit) {
        if (!k.onBattlefield(game, card.id)) continue;
        if (effect.act === "destroy") k.destroyCard(game, card);
        else k.leaveTo(game, card, effect.act === "exile" ? "exile" : "hand");
      }
      const gone = hit.filter(card => !k.onBattlefield(game, card.id));
      ctx.destroyedCount = (ctx.destroyedCount ?? 0) + gone.length;
      ctx.lastGroup = gone.map(card => card.id);
      if (effect.act === "exile") ctx.lastExiled = gone.filter(card => !card.token).map(card => card.id);
      return false;
    }
    case "massCounters": {
      const n = effect.n === "X" ? Math.max(0, effect.xValue ?? ctx.x ?? 0) : effect.n;
      const hit = k.permanents(game).filter(card => effect.specs.some(spec => gemFits(game, card.id, spec, ctx, k)));
      ctx.lastGroup = hit.map(card => card.id);
      const own = card => Math.max(0, effect.own === "power" ? k.powerOf(game, card) : k.toughnessOf(game, card));
      const amounts = hit.map(card => [card, effect.own ? own(card) : n]); // erst alle Mengen, dann alle Marker
      for (const [card, amount] of amounts) if (amount > 0) k.putCounters(game, card, effect.kind, amount);
      return false;
    }
    case "gyPermitAll": {
      const cards = player.graveyard.map(id => game.cards[id]).filter(card => k.cardFilterOk(k.defOf(game, card), effect.filter));
      for (const card of cards) card.gyPermit = { by: ctx.controller, turn: game.turn.number, exileAfter: true };
      k.addLog(game, `${cards.length} Karte${cards.length === 1 ? "" : "n"} im Friedhof von ${player.name} ${cards.length === 1 ? "hat" : "haben"} bis zum Zugende Rückblende (${name}).`);
      return false;
    }
    case "untapEachCombat":
      // alle geplanten Kämpfe dieses Zuges beginnen mit dem Enttappen
      game.turn.plan = (game.turn.plan ?? []).map(step => (step === "combat" ? "combatUntap" : step));
      return false;
    case "loseLost": {
      const amounts = k.playersOf(game, effect.who, ctx).map(id => [id, k.lifeLost(game, id)]);
      for (const [id, n] of amounts) if (n > 0) k.runEffects(game, [{ type: "life", who: { k: "ids", ids: [id] }, n: effect.gain ? n : -n }], ctx);
      return false;
    }
    case "halfHit": {
      const amounts = game.seats.filter(id => !game.players[id].eliminated).map(id => [id, Math.max(0, game.players[id].life)]);
      for (const [id, life] of amounts) {
        const n = effect.round === "up" ? Math.ceil(life / 2) : Math.floor(life / 2);
        if (n > 0) k.dealDamage(game, game.cards[ctx.source] ?? null, id, n);
      }
      return false;
    }
    case "piles": {
      const cards = player.library.slice(-effect.n);
      const [opponent] = k.opponents(game, ctx.controller);
      if (cards.length === 0 || !opponent) return false;
      k.addLog(game, `${player.name} deckt auf: ${cards.map(id => k.nameOf(game, id)).join(", ")}.`);
      return ask(cards, 0, cards.length, "Teile die Karten in zwei Stapel: Wähle den ersten, der Rest ist der zweite.", { what: "piles", cards }, { userId: opponent });
    }
    case "pileTake":
      if (!ctx.piles) return false;
      return ask(["one", "two"], 1, 1, "Welcher Stapel kommt auf deine Hand?", { what: "pileTake" }, { kind: "yesno", labels: { one: labelOf(game, ctx.piles[0], k), two: labelOf(game, ctx.piles[1], k) } });
    case "approachAgain": {
      const card = game.cards[ctx.source];
      k.runEffects(game, [{ type: "life", who: { k: "you" }, n: 7 }], ctx);
      if (!card || ctx.isCopy) return false;
      const owner = game.players[card.origOwner ?? card.owner];
      for (const zone of ["graveyard", "exile", "hand"]) {
        const at = owner[zone].indexOf(card.id);
        if (at !== -1) owner[zone].splice(at, 1);
      }
      owner.library.splice(Math.max(0, owner.library.length - 6), 0, card.id);
      ctx.tucked = card.id;
      k.addLog(game, `${k.nameOf(game, card.id)} kommt an die siebte Stelle der Bibliothek.`);
      return false;
    }
    default: return undefined;
  }
}

/** Antworten auf Auswahlen aus `runGem`. */
export function gemStep(game, step, ids, userId, ctx, k) {
  if (!ctx) return false;
  const player = game.players[ctx.controller];
  if (step.what === "piles") {
    ctx.piles = [[...ids], step.cards.filter(id => !ids.includes(id))];
    k.addLog(game, `${game.players[userId].name} teilt: ${ctx.piles.map(pile => labelOf(game, pile, k)).join(" | ")}.`);
    return true;
  }
  if (step.what === "pileTake") {
    const [hand, grave] = ids[0] === "two" ? [ctx.piles[1], ctx.piles[0]] : ctx.piles;
    for (const id of [...hand, ...grave]) player.library.splice(player.library.indexOf(id), 1);
    player.hand.push(...hand);
    player.graveyard.push(...grave);
    k.addLog(game, `${player.name} nimmt ${hand.length} Karte${hand.length === 1 ? "" : "n"} auf die Hand, ${grave.length} in den Friedhof.`);
    return true;
  }
  return false;
}
const labelOf = (game, pile, k) => (pile.length === 0 ? "leerer Stapel" : pile.map(id => k.nameOf(game, id)).join(", "));

export function gemHolds(game, ctx, cond, k) {
  const player = game.players[ctx.controller];
  switch (cond.what) {
    case "handIs": return player.hand.length === cond.n;
    case "anyLost": return game.seats.some(id => k.lifeLost(game, id) >= cond.n);
    case "secondApproach": return Boolean(ctx.castInfo?.fromHand) && (player.castNames?.[k.defOf(game, game.cards[ctx.source])?.name] ?? 0) >= 2;
    default: return false;
  }
}
