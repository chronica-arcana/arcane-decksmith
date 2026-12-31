/** Wirkungen zu controlText.js. Kontrollwechsel mit Dauer stehen als `card.lease` auf der Karte und werden von `sweepLeases` beendet. */
const living = (game, id) => Boolean(game.players[id]) && !game.players[id].eliminated;

/** Ist die Bedingung „for as long as …“ noch erfüllt? */
function leaseHolds(game, card, k) {
  const { lease } = card;
  if (lease.until === "enchanted") return Object.values(game.cards).some(other => other.attachedTo === card.id && k.onBattlefield(game, other.id) && k.hasSubtype(k.defOf(game, other), "aura"));
  const source = game.cards[lease.source];
  if (lease.until === "myNextEnd") return true; // endet in `endLeases`
  if (!source || !k.onBattlefield(game, source.id)) return false;
  if (lease.until === "tapped") return source.tapped && source.owner === lease.by;
  return lease.until === "remains" || source.owner === lease.by;
}

function giveBack(game, card, k) {
  const { back } = card.lease;
  const to = [back, card.origOwner].find(id => living(game, id));
  delete card.lease;
  if (to && k.takeControl(game, card, to, false)) k.addLog(game, `${game.players[to].name} erhält ${k.nameOf(game, card.id)} zurück.`);
}

/** Beendet Kontrollwechsel, deren Bedingung nicht mehr gilt. Gibt `true` zurück, wenn sich etwas geändert hat. */
export function sweepLeases(game, k) {
  let changed = false;
  for (const seat of game.seats) {
    for (const id of [...game.players[seat].battlefield]) {
      const card = game.cards[id];
      if (!card?.lease || leaseHolds(game, card, k)) continue;
      giveBack(game, card, k);
      changed = true;
    }
  }
  return changed;
}

/** „until the end of your next turn“: am Ende des nächsten eigenen Zuges zurück. */
export function endLeases(game, k) {
  for (const seat of game.seats) for (const id of [...game.players[seat].battlefield]) {
    const card = game.cards[id];
    if (card?.lease?.until === "myNextEnd" && game.turn.active === card.lease.by && game.turn.number > card.lease.turn) giveBack(game, card, k);
  }
}

export function runControl(game, effect, ctx, rest, k) {
  const source = ctx.source ? game.cards[ctx.source] : null;
  const me = ctx.controller;
  const name = ctx.sourceName ?? "Effekt";
  const find = ref => (ref.self ? source : ref.host ? game.cards[source?.attachedTo ?? ctx.hostId] : ref.it ? game.cards[ctx.subjectCard] : ref.t !== undefined ? game.cards[ctx.targets?.[ref.t]] : null);
  const there = card => Boolean(card) && k.onBattlefield(game, card.id);
  switch (effect.type) {
    case "seize": {
      const { who, what = { t: effect.t } } = effect;
      let taker = me;
      if (who.k === "pickOpp") {
        const options = k.opponents(game, me);
        if (options.length === 0) return false;
        if (options.length > 1) {
          return k.openChoice(game, { userId: me, kind: "yesno", prompt: `${name}: Welcher Spieler soll die Kontrolle bekommen?`, options, labels: Object.fromEntries(options.map(id => [id, game.players[id].name])), min: 1, max: 1, queue: rest, ctx, step: { type: "mechanic", what: "seizeFor", effect } });
        }
        [taker] = options;
      } else if (who.k === "right" || who.k === "left") {
        const seats = game.seats.filter(id => living(game, id));
        taker = seats[(seats.indexOf(me) + (who.k === "left" ? 1 : seats.length - 1)) % seats.length];
      } else if (who.k === "itsController") taker = game.cards[ctx.subjectCard]?.owner;
      else if (who.k !== "you") [taker] = k.playersOf(game, who, ctx);
      if (!living(game, taker)) return false;
      const from = what.of ? k.playersOf(game, what.of, ctx) : null;
      const cards = what.group ? k.permanents(game).filter(card => (!from || from.includes(card.owner)) && k.fits(game, card.id, what.group, me, source)) : [find(what)].filter(there);
      ctx.lastControlled = undefined;
      if (what.group) ctx.lastGroup = cards.map(card => card.id);
      const gone = ["youControl", "remains", "tapped"].includes(effect.until) && (!there(source) || (effect.until === "tapped" && !source.tapped) || (effect.until === "youControl" && source.owner !== me));
      for (const card of cards) {
        if (gone) break; // Die Bedingung endete schon vor der Auflösung: kein Wechsel (Regel 611.2b)
        const back = card.lease?.back ?? card.owner;
        const moved = k.takeControl(game, card, taker, effect.until === "eot");
        ctx.lastControlled = card.id;
        if (moved && effect.until && effect.until !== "eot") card.lease = { until: effect.until, by: taker, back, source: source?.id ?? null, turn: game.turn.number };
        else if (moved && effect.until !== "eot") delete card.lease;
        if (effect.untap) card.tapped = false;
        if (effect.haste) card.tk = [...(card.tk ?? []), "haste"];
        if (moved) k.addLog(game, `${game.players[taker].name} übernimmt die Kontrolle über ${k.nameOf(game, card.id)}${effect.until === "eot" ? " bis zum Zugende" : ""} (${name}).`);
      }
      return false;
    }
    case "swapControl": {
      const [a, b] = [find(effect.a), find(effect.b)];
      // Ein Tausch geschieht ganz oder gar nicht (Regel 701.12b)
      if (!there(a) || !there(b) || a.owner === b.owner) return false;
      const [ownerA, ownerB] = [a.owner, b.owner];
      for (const card of [a, b]) delete card.lease;
      k.takeControl(game, a, ownerB, false);
      k.takeControl(game, b, ownerA, false);
      k.addLog(game, `${k.nameOf(game, a.id)} und ${k.nameOf(game, b.id)} wechseln die Kontrolle (${name}).`);
      return false;
    }
    case "goHome": {
      const moved = [];
      for (const card of k.permanents(game)) {
        const home = card.origOwner ?? card.owner;
        if (home === card.owner || !living(game, home) || (effect.mine && home !== me) || !k.fits(game, card.id, effect.spec, me, source)) continue;
        delete card.lease;
        if (k.takeControl(game, card, home, false)) moved.push(k.nameOf(game, card.id));
      }
      k.addLog(game, moved.length ? `Zurück an ihre Besitzer: ${moved.join(", ")} (${name}).` : `${name}: Alle passenden Permanents sind schon bei ihren Besitzern.`);
      return false;
    }
    default: return undefined;
  }
}

/** Antwort auf „Welcher Spieler soll die Kontrolle bekommen?“ */
export function controlStep(game, step, ids, ctx, k) {
  if (step.what !== "seizeFor") return false;
  runControl(game, { ...step.effect, who: { k: "ids", ids } }, ctx, [], k);
  return true;
}
