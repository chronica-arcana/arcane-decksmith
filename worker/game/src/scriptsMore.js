/**
 * Weitere Einzelabläufe zu scripts.js. `part: true` heißt: der Text ist ein einzelner Satz, der auch zwischen anderen Sätzen stehen darf;
 * seine Ziele holt er über `s.target(n)`.
 */
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10 };
const CARD_TYPES = ["artifact", "battle", "creature", "enchantment", "instant", "land", "planeswalker", "sorcery"];
const TYPE_NAMES = { artifact: "Artefakt", battle: "Schlacht", creature: "Kreatur", enchantment: "Verzauberung", instant: "Spontanzauber", land: "Land", planeswalker: "Planeswalker", sorcery: "Hexerei" };
const isCreature = (s, id) => Boolean(s.def(id)?.types.creature);
const wordsOf = def => String(def?.typeLine ?? "").split("—")[1]?.trim().toLowerCase().split(/\s+/) ?? [];
const has = (s, id, word) => s.k.hasSubtype(s.def(id), word);
const drop = (s, id, zone) => {
  s.k.leaveTo(s.game, s.card(id), zone);
};
/** Die obersten `n` Karten einer Bibliothek herausnehmen. */
const takeTop = (s, who, n) => {
  const { library } = s.game.players[who];
  return library.splice(Math.max(0, library.length - n)).reverse();
};
/** Alle millen lassen und die gemillten Karten zurückgeben. */
const milled = (s, k, n) => {
  s.ctx.milledIds = [];
  s.k.runEffects(s.game, [{ type: "mill", who: { k }, n }], s.ctx);
  return [...(s.ctx.milledIds ?? [])];
};
const toBottom = (s, who, ids) => {
  s.k.shuffle(ids);
  s.game.players[who].library.unshift(...ids);
};

export const MORE = [
  {
    id: "riseOne", part: true,
    re: /^return a creature card put into (a|your) graveyard this way to the battlefield under your control\.?$/i,
    data: m => ({ own: m[1].toLowerCase() === "your" }),
    label: "Eine so zerstörte Kreatur kehrt unter deiner Kontrolle zurück.",
    run(s, { own }) {
      const options = s.game.seats.filter(id => !own || id === s.ctx.controller).flatMap(id => s.game.players[id].graveyard).filter(id => (s.ctx.destroyedIds ?? []).includes(id) && isCreature(s, id));
      return options.length > 0 && s.ask(options, 1, 1, "Welche Kreatur kehrt zurück?", "rise");
    },
    steps: {
      rise(s, [id]) {
        s.put(id, s.ctx.controller);
        s.ctx.lastControlled = id;
      }
    }
  },
  {
    id: "lossPerGone", part: true,
    re: /^each player loses (?:life equal to|x life, where x is) the number of creatures they controlled that were destroyed this way\.?$/i,
    label: "Jeder Spieler verliert 1 Leben je eigener zerstörter Kreatur.",
    run(s) {
      for (const [id, n] of Object.entries(s.ctx.destroyedOf ?? {})) s.life(id, -n);
    }
  },
  {
    id: "bounceExcept", part: true,
    re: /^return all creatures to their owners' hands except for ([a-z]+), ([a-z]+), ([a-z]+), and ([a-z]+)\.?$/i,
    data: m => ({ words: m.slice(1, 5).map(word => word.toLowerCase().replace(/(us)es$/, "$1").replace(/([^u])s$/, "$1")) }),
    label: "Alle Kreaturen außer den genannten Typen kehren auf die Hand zurück.",
    run(s, { words }) {
      for (const card of s.k.creatures(s.game)) if (s.k.onBattlefield(s.game, card.id) && !words.some(word => has(s, card.id, word))) drop(s, card.id, "hand");
    }
  },
  {
    id: "berserkEnd", part: true,
    re: /^at the beginning of the next end step, destroy that creature if it attacked this turn\.?$/i,
    label: "Zu Beginn des nächsten Endsegments wird die Kreatur zerstört, wenn sie angegriffen hat.",
    run: s => s.later("end", "fall", { id: s.target(0) ?? s.ctx.targets[0] }),
    steps: {
      fall(s, _, { id }) {
        if (s.card(id) && s.k.onBattlefield(s.game, id) && s.card(id).attackedTurn === s.game.turn.number) s.k.destroyCard(s.game, s.card(id));
      }
    }
  },
  {
    id: "radPower", part: true,
    re: /^each opponent gets a number of rad counters equal to (?:its|~'s) power\.?$/i,
    label: "Jeder Gegner erhält Strahlungsmarken in Höhe der Stärke.",
    run(s) {
      const card = s.source;
      const n = card && s.k.onBattlefield(s.game, card.id) ? s.k.powerOf(s.game, card) : card?.lastStats?.power ?? 0;
      if (n > 0) s.effects([{ type: "rad", who: { k: "eachOpp" }, n }]);
    }
  },
  {
    id: "colorCounters", part: true,
    re: /^put a \+1\/\+1 counter on ~ for each of that spell's colors\.?$/i,
    label: "Eine +1/+1-Marke je Farbe des Zaubers.",
    run(s) {
      const n = s.def(s.ctx.subjectCard) ? s.k.colorsOfDef(s.def(s.ctx.subjectCard)).length : 0;
      if (s.source && s.k.onBattlefield(s.game, s.source.id)) s.k.putCounters(s.game, s.source, "+1/+1", n);
    }
  },
  {
    id: "foesBlight", part: true,
    re: /^each opponent blights (\d+)\.?$/i,
    data: m => ({ n: Number(m[1]) }),
    label: "Jeder Gegner legt -1/-1-Marken auf eine eigene Kreatur.",
    run: s => s.again("next", { left: s.foes() }),
    steps: {
      next(s, _, { left }) {
        if (left.length === 0) return undefined;
        const options = s.game.players[left[0]].battlefield.filter(id => isCreature(s, id));
        if (options.length === 0) return s.again("next", { left: left.slice(1) });
        return s.ask(options, 1, 1, "Auf welche deiner Kreaturen kommt die -1/-1-Marke?", "mark", { left: left.slice(1) }, { userId: left[0] });
      },
      mark(s, [id], { left }, { n }) {
        s.k.putCounters(s.game, s.card(id), "-1/-1", n);
        return s.again("next", { left });
      }
    }
  },
  {
    id: "powersOfTwo", part: true,
    re: /^target player draws 2ˣ cards\.?$/i,
    specs: () => [{ kind: "player" }],
    label: "Der Spieler zieht 2 hoch X Karten.",
    run: s => s.effects([{ type: "draw", who: { k: "you" }, n: Math.min(2 ** (s.ctx.x ?? 0), s.game.players[s.target(0)].library.length + 1) }], { controller: s.target(0) })
  },
  {
    id: "thirst", part: true,
    re: /^(?:then )?discard two cards unless you discard a basic land card\.?$/i,
    label: "Wirf zwei Karten ab – oder nur ein Standardland.",
    run(s) {
      if (s.me.hand.length === 0) return undefined;
      const basics = s.me.hand.filter(id => s.def(id).types.basicLand || /^Basic\b.*Land/.test(s.def(id).typeLine ?? ""));
      return basics.length > 0 ? s.ask(basics, 0, 1, "Ein Standardland abwerfen? (keins = zwei beliebige Karten)", "land") : s.again("two");
    },
    steps: {
      land: (s, ids) => (ids.length > 0 ? s.k.discardIds(s.game, s.ctx.controller, ids, s.ctx.controller) : s.again("two")),
      two(s) {
        const n = Math.min(2, s.me.hand.length);
        return s.ask([...s.me.hand], n, n, `Wirf ${n} Karten ab.`, "gone");
      },
      gone: (s, ids) => s.k.discardIds(s.game, s.ctx.controller, ids, s.ctx.controller)
    }
  },
  {
    id: "drawThenDrop", part: true,
    re: /^draw cards equal to the sacrificed creature's toughness, then discard cards equal to its power\.?$/i,
    label: "Ziehe Karten in Höhe der Widerstandskraft, wirf dann Karten in Höhe der Stärke ab.",
    run(s) {
      const gone = s.ctx.snap?.[s.ctx.sacrificed] ?? s.card(s.ctx.sacrificed)?.lastStats ?? {};
      if ((gone.toughness ?? 0) > 0) s.k.drawCards(s.game, s.ctx.controller, gone.toughness);
      const n = Math.min(Math.max(0, gone.power ?? 0), s.me.hand.length);
      return n > 0 && s.ask([...s.me.hand], n, n, `Wirf ${n} Karten ab.`, "gone");
    },
    steps: { gone: (s, ids) => s.k.discardIds(s.game, s.ctx.controller, ids, s.ctx.controller) }
  },
  {
    id: "giantGear", part: true,
    re: /^search your library for an equipment card, put it onto the battlefield, attach it to a creature you control, then shuffle\.?$/i,
    label: "Suche eine Ausrüstung, bringe sie ins Spiel und lege sie an.",
    run(s) {
      s.search(s.ctx.controller);
      const options = s.me.library.filter(id => has(s, id, "equipment"));
      return options.length > 0 && s.ask(options, 0, 1, "Wähle eine Ausrüstung.", "gear");
    },
    steps: {
      gear(s, [id]) {
        if (!id) return undefined;
        s.put(id, s.ctx.controller);
        const hosts = s.me.battlefield.filter(other => isCreature(s, other));
        return hosts.length > 0 && s.ask(hosts, 1, 1, `An welche Kreatur kommt ${s.nameOf(id)}?`, "host", { id });
      },
      host(s, [host], { id }) {
        s.card(id).attachedTo = host;
      }
    }
  },
  {
    id: "handOrGrave", part: true,
    re: /^search your library for a creature card, reveal it, put it into your hand or graveyard, then shuffle\.?$/i,
    label: "Suche eine Kreatur für Hand oder Friedhof.",
    run(s) {
      s.search(s.ctx.controller);
      const options = s.me.library.filter(id => isCreature(s, id));
      return options.length > 0 && s.ask(options, 0, 1, "Wähle eine Kreatur.", "where");
    },
    steps: {
      where: (s, [id]) => id && s.ask(["hand", "graveyard"], 1, 1, `Wohin mit ${s.nameOf(id)}?`, "go", { id }, { kind: "yesno", labels: { hand: "Hand", graveyard: "Friedhof" } }),
      go(s, [zone], { id }) {
        s.pull("library", [id]);
        s.me[zone].push(id);
        s.log(`${s.me.name} legt ${s.nameOf(id)} ${zone === "hand" ? "auf die Hand" : "in den Friedhof"} (${s.name}).`);
      }
    }
  },
  {
    id: "laughter", part: true,
    re: /^each opponent exiles cards from the top of their library until that player has exiled cards with total mana value (\d+) or greater\.?$/i,
    data: m => ({ n: Number(m[1]) }),
    label: "Jeder Gegner schickt Karten bis zum genannten Gesamtmanawert ins Exil.",
    run(s, { n }) {
      for (const who of s.foes()) {
        const { library, exile, name } = s.game.players[who];
        let sum = 0;
        let cards = 0;
        while (library.length > 0 && sum < n) {
          const id = library.pop();
          exile.push(id);
          sum += s.def(id).manaValue ?? 0;
          cards += 1;
        }
        s.log(`${name} schickt ${cards} Karten (Manawert ${sum}) ins Exil (${s.name}).`);
      }
    }
  },
  {
    id: "slaughter", part: true,
    re: /^each player chooses any number of creatures they control with total power (\d+) or less, then sacrifices all other creatures they control\.?$/i,
    data: m => ({ n: Number(m[1]) }),
    label: "Jeder behält Kreaturen bis zur genannten Gesamtstärke und opfert den Rest.",
    run: (s, { n }) => s.again("next", { left: s.everyone(), safe: [], room: n }),
    steps: {
      next(s, _, { left, safe, room }, { n }) {
        if (left.length === 0) {
          for (const card of s.k.creatures(s.game)) if (!safe.includes(card.id) && s.k.onBattlefield(s.game, card.id)) s.k.sacrifice(s.game, card);
          return undefined;
        }
        const options = s.game.players[left[0]].battlefield.filter(id => isCreature(s, id) && !safe.includes(id) && s.k.powerOf(s.game, s.card(id)) <= room);
        if (options.length === 0) return s.again("next", { left: left.slice(1), safe, room: n });
        return s.ask(options, 0, 1, `Welche Kreatur behältst du? (noch ${room} Stärke übrig, keine = fertig)`, "keep", { left, safe, room }, { userId: left[0] });
      },
      keep: (s, [id], { left, safe, room }, { n }) => (id
        ? s.again("next", { left, safe: [...safe, id], room: room - Math.max(0, s.k.powerOf(s.game, s.card(id))) })
        : s.again("next", { left: left.slice(1), safe, room: n }))
    }
  },
  {
    id: "spouts", part: true,
    re: /^for each attacking creature, its owner puts it on their choice of the top or bottom of their library\.?$/i,
    label: "Jede angreifende Kreatur kommt nach Wahl des Besitzers oben oder unten in die Bibliothek.",
    run: s => s.again("next", { left: (s.game.combat?.attackers ?? []).map(entry => entry.id) }),
    steps: {
      next(s, _, { left }) {
        const [id, ...rest] = left;
        if (!id) return undefined;
        if (!s.card(id) || !s.k.onBattlefield(s.game, id)) return s.again("next", { left: rest });
        return s.ask(["top", "bottom"], 1, 1, `${s.nameOf(id)}: oben oder unten in deine Bibliothek?`, "go", { id, left: rest }, { userId: s.card(id).origOwner ?? s.card(id).owner, kind: "yesno", labels: { top: "Oben", bottom: "Unten" } });
      },
      go(s, [where], { id, left }) {
        const owner = s.card(id).origOwner ?? s.card(id).owner;
        const token = s.card(id).token;
        drop(s, id, "library");
        if (!token && s.card(id)) {
          const { library } = s.game.players[owner];
          s.pull("library", [id], owner);
          if (where === "top") library.push(id);
          else library.unshift(id);
        }
        return s.again("next", { left });
      }
    }
  },
  {
    id: "atraxa",
    re: /^reveal the top ten cards of your library\. for each card type, you may put a card of that type from among the revealed cards into your hand\. put the rest on the bottom of your library in a random order\.?$/i,
    label: "Nimm aus zehn Karten je Kartentyp eine auf die Hand.",
    run(s) {
      const ids = s.me.library.slice(-10).reverse();
      s.log(`${s.me.name} deckt ${ids.map(id => s.nameOf(id)).join(", ") || "–"} auf (${s.name}).`);
      return s.again("next", { ids, types: CARD_TYPES, got: [] });
    },
    steps: {
      next(s, _, { ids, types, got }) {
        const [type, ...rest] = types;
        if (!type) {
          s.pull("library", ids);
          s.me.hand.push(...got);
          toBottom(s, s.ctx.controller, ids.filter(id => !got.includes(id)));
          s.log(`${s.me.name} nimmt ${got.map(id => s.nameOf(id)).join(", ") || "nichts"} auf die Hand (${s.name}).`);
          return undefined;
        }
        const options = ids.filter(id => !got.includes(id) && s.def(id).types[type]);
        if (options.length === 0) return s.again("next", { ids, types: rest, got });
        return s.ask(options, 0, 1, `${TYPE_NAMES[type]}: welche Karte nimmst du?`, "take", { ids, types: rest, got });
      },
      take: (s, picked, { ids, types, got }) => s.again("next", { ids, types, got: [...got, ...picked] })
    }
  },
  {
    id: "fleet", part: true,
    re: /^return each creature your opponents control with toughness x or less to its owner's hand, where x is the number of islands you control\.?$/i,
    label: "Gegnerische Kreaturen mit kleiner Widerstandskraft kehren auf die Hand zurück.",
    run(s) {
      const x = s.me.battlefield.filter(id => has(s, id, "island")).length;
      const hit = s.k.creatures(s.game).filter(card => card.owner !== s.ctx.controller && s.k.toughnessOf(s.game, card) <= x);
      for (const card of hit) drop(s, card.id, "hand");
    }
  },
  {
    id: "muxus",
    re: /^reveal the top (\w+) cards of your library\. put all goblin creature cards with mana value (\d+) or less from among them onto the battlefield and the rest on the bottom of your library in a random order\.?$/i,
    data: m => NUM[m[1].toLowerCase()] && { n: NUM[m[1].toLowerCase()], mv: Number(m[2]) },
    label: "Goblins unter den obersten Karten kommen ins Spiel.",
    run(s, { n, mv }) {
      const ids = takeTop(s, s.ctx.controller, n);
      const fits = id => isCreature(s, id) && has(s, id, "goblin") && (s.def(id).manaValue ?? 0) <= mv;
      toBottom(s, s.ctx.controller, ids.filter(id => !fits(id)));
      for (const id of ids.filter(fits)) s.put(id, s.ctx.controller, { loose: true });
    }
  },
  {
    id: "lordOfTheVoid",
    re: /^exile the top seven cards of that player's library, then put a creature card from among them onto the battlefield under your control\.?$/i,
    label: "Sieben Karten des Spielers gehen ins Exil; eine Kreatur davon kommt zu dir.",
    run(s) {
      const who = s.ctx.subject;
      if (!s.game.players[who]) return undefined;
      const ids = takeTop(s, who, 7);
      s.game.players[who].exile.push(...ids);
      s.log(`${s.game.players[who].name} schickt ${ids.length} Karten ins Exil (${s.name}).`);
      const options = ids.filter(id => isCreature(s, id));
      return options.length > 0 && s.ask(options, 1, 1, "Welche Kreatur kommt unter deine Kontrolle?", "take");
    },
    steps: { take: (s, [id]) => s.put(id, s.ctx.controller) }
  },
  {
    id: "gyruda",
    re: /^each player mills four cards\. put a creature card with an even mana value from among the milled cards onto the battlefield under your control\.?$/i,
    label: "Jeder millt vier Karten; eine Kreatur mit geradem Manawert kommt zu dir.",
    run(s) {
      const ids = milled(s, "each", 4).filter(id => isCreature(s, id) && (s.def(id).manaValue ?? 0) % 2 === 0);
      return ids.length > 0 && s.ask(ids, 1, 1, "Welche Kreatur kommt unter deine Kontrolle?", "take");
    },
    steps: { take: (s, [id]) => s.put(id, s.ctx.controller) }
  },
  {
    id: "deadbridge",
    re: /^choose a card at random in your graveyard\. if it's a creature card, put it onto the battlefield\. otherwise, put it into your hand\.?$/i,
    label: "Eine zufällige Karte kehrt zurück: Kreatur ins Spiel, sonst auf die Hand.",
    run(s) {
      const id = s.me.graveyard[Math.floor(Math.random() * s.me.graveyard.length)];
      if (!id) return;
      if (isCreature(s, id)) s.put(id, s.ctx.controller);
      else {
        s.pull("graveyard", [id]);
        s.me.hand.push(id);
        s.log(`${s.nameOf(id)} kehrt auf die Hand von ${s.me.name} zurück (${s.name}).`);
      }
    }
  },
  {
    id: "psyche", part: true,
    re: /^(?:metalcraft — )?if you control three or more artifacts, ~ deals damage to each opponent equal to the number of cards that player has drawn this turn\.?$/i,
    label: "Mit drei Artefakten: Schaden je in diesem Zug gezogener Karte.",
    run(s) {
      if (s.me.battlefield.filter(id => s.def(id).types.artifact).length < 3) return;
      for (const who of s.foes()) s.k.dealDamage(s.game, s.source, who, s.game.players[who].drawTurn === s.game.turn.number ? s.game.players[who].drawsThisTurn ?? 0 : 0);
    }
  },
  {
    id: "drakes", part: true,
    re: /^~ and ([a-z]+)s you control each get \+x\/\+x until end of turn, where x is the number of cards in your hand\.?$/i,
    data: m => ({ word: m[1].toLowerCase() }),
    label: "Diese Karte und die genannten Kreaturen wachsen um deine Handkartenzahl.",
    run(s, { word }) {
      const n = s.me.hand.length;
      for (const id of s.me.battlefield) if (isCreature(s, id) && (id === s.ctx.source || has(s, id, word))) s.effects([{ type: "pump", t: 0, p: n, th: n }], { targets: [id] });
    }
  },
  {
    id: "amalia", part: true,
    re: /^(?:then )?destroy all other creatures if (?:its|~'s) power is exactly (\d+)\.?$/i,
    data: m => ({ n: Number(m[1]) }),
    label: "Zerstört alle anderen Kreaturen, wenn die Stärke genau passt.",
    run(s, { n }) {
      if (!s.source || !s.k.onBattlefield(s.game, s.source.id) || s.k.powerOf(s.game, s.source) !== n) return;
      for (const card of s.k.creatures(s.game)) if (card.id !== s.source.id && s.k.onBattlefield(s.game, card.id)) s.k.destroyCard(s.game, card);
    }
  },
  {
    id: "thirdFromTop", part: true,
    re: /^search your library for a card, then shuffle and put that card third from the top\.?$/i,
    label: "Suche eine Karte; sie kommt an die dritte Stelle.",
    run(s) {
      s.search(s.ctx.controller);
      return s.me.library.length > 0 && s.ask([...s.me.library], 0, 1, "Wähle eine Karte; sie kommt an die dritte Stelle von oben.", "third");
    },
    steps: {
      third(s, [id]) {
        if (!id) return;
        s.pull("library", [id]);
        s.k.shuffle(s.me.library);
        s.me.library.splice(Math.max(0, s.me.library.length - 2), 0, id);
      }
    }
  },
  {
    id: "neheb",
    re: /^you may discard any number of cards\. if you do, draw that many cards and add that much \{r\}\. until end of turn, you don't lose this mana as steps and phases end\.?$/i,
    label: "Wirf beliebig viele Karten ab: ziehe ebenso viele und erhalte ebenso viel rotes Mana.",
    run: s => s.me.hand.length > 0 && s.ask([...s.me.hand], 0, s.me.hand.length, "Welche Karten wirfst du ab?", "swap"),
    steps: {
      swap(s, ids) {
        if (ids.length === 0) return;
        s.k.discardIds(s.game, s.ctx.controller, ids, s.ctx.controller);
        s.k.drawCards(s.game, s.ctx.controller, ids.length);
        s.effects([{ type: "mana", symbols: ids.map(() => "R") }]);
        s.me.sticky = { ...(s.me.sticky ?? {}), R: (s.me.sticky?.R ?? 0) + ids.length };
      }
    }
  },
  {
    id: "peekRandom", part: true,
    re: /^look at a card at random in target player's hand\.?$/i,
    specs: () => [{ kind: "player" }],
    label: "Sieh dir eine zufällige Handkarte des Spielers an.",
    run(s) {
      const { hand, name } = s.game.players[s.target(0)];
      const id = hand[Math.floor(Math.random() * hand.length)];
      return id && s.ask([id], 0, 1, `Zufällige Handkarte von ${name} (nur ansehen).`, "seen");
    },
    steps: { seen: () => undefined }
  },
  {
    id: "kinMana", part: true,
    re: /^you may add an amount of \{c\} equal to the number of creatures you control that share a creature type with it\.?$/i,
    label: "Erhalte farbloses Mana je eigener Kreatur mit gemeinsamem Kreaturentyp.",
    run(s) {
      const words = wordsOf(s.def(s.ctx.subjectCard));
      const n = s.me.battlefield.filter(id => isCreature(s, id) && words.some(word => has(s, id, word))).length;
      if (n > 0) s.effects([{ type: "mana", symbols: Array(n).fill("C") }]);
    }
  },
  {
    id: "skullwinder",
    re: /^return target card from your graveyard to your hand, then choose an opponent\. that player returns a card from their graveyard to their hand\.?$/i,
    specs: () => [{ kind: "gyFilter", zone: "you", filter: {} }],
    label: "Nimm eine Karte aus dem Friedhof zurück; ein Gegner deiner Wahl ebenfalls.",
    run(s) {
      s.effects([{ type: "reanimate", t: 0, to: "hand", counters: 0 }]);
      const foes = s.foes();
      return foes.length > 0 && s.ask(foes, 1, 1, "Welcher Gegner nimmt ebenfalls eine Karte zurück?", "foe");
    },
    steps: {
      foe: (s, [who]) => s.game.players[who].graveyard.length > 0 && s.ask([...s.game.players[who].graveyard], 1, 1, "Welche Karte nimmst du auf die Hand?", "back", { who }, { userId: who }),
      back(s, [id], { who }) {
        s.pull("graveyard", [id], who);
        s.game.players[who].hand.push(id);
        s.log(`${s.game.players[who].name} nimmt ${s.nameOf(id)} auf die Hand (${s.name}).`);
      }
    }
  },
  {
    id: "anyGraveCreature", part: true,
    re: /^(?:then )?you put a creature card from a graveyard onto the battlefield under your control\.?$/i,
    label: "Eine Kreatur aus einem beliebigen Friedhof kommt unter deine Kontrolle.",
    run(s) {
      const options = s.game.seats.flatMap(id => s.game.players[id].graveyard).filter(id => isCreature(s, id));
      return options.length > 0 && s.ask(options, 1, 1, "Welche Kreatur kommt unter deine Kontrolle?", "take");
    },
    steps: { take: (s, [id]) => s.put(id, s.ctx.controller) }
  },
  {
    id: "tymna",
    re: /^you may pay x life, where x is the number of opponents that were dealt combat damage this turn\. if you do, draw x cards\.?$/i,
    label: "Zahle 1 Leben je getroffenem Gegner und ziehe ebenso viele Karten.",
    run(s) {
      const x = new Set((s.game.turn.combatHits ?? []).map(hit => hit.player).filter(id => id !== s.ctx.controller && s.game.players[id])).size;
      return x > 0 && s.me.life >= x && s.yes(`${x} Leben zahlen und ${x} Karten ziehen?`, "pay", { x });
    },
    steps: {
      pay(s, [answer], { x }) {
        if (answer !== "yes") return;
        s.life(s.ctx.controller, -x);
        s.k.drawCards(s.game, s.ctx.controller, x);
      }
    }
  },
  {
    id: "zombiesPerMill", part: true,
    re: /^for each creature card put into a graveyard this way, you create a tapped 2\/2 black zombie creature token\.?$/i,
    label: "Ein getappter 2/2 Zombie je gemillter Kreatur.",
    run(s) {
      const n = (s.ctx.milledIds ?? []).filter(id => isCreature(s, id)).length;
      if (n > 0) s.effects(s.parse(`Create ${n === 1 ? "a" : n} tapped 2/2 black Zombie creature token${n === 1 ? "" : "s"}.`));
    }
  },
  {
    id: "worldsoul", part: true,
    re: /^put up to x land cards from your hand and\/or graveyard onto the battlefield tapped\.?$/i,
    label: "Bringe bis zu X Länder aus Hand und Friedhof getappt ins Spiel.",
    run(s) {
      const options = [...s.me.hand, ...s.me.graveyard].filter(id => s.def(id).types.land);
      const n = Math.min(s.ctx.x ?? 0, options.length);
      return n > 0 && s.ask(options, 0, n, `Wähle bis zu ${n} Länder.`, "put");
    },
    steps: {
      put(s, ids) {
        for (const id of ids) s.put(id, s.ctx.controller, { tapped: true });
      }
    }
  },
  {
    id: "swarmyard", part: true,
    re: /^(?:then )?each creature that isn't an insect, rat, spider, or squirrel gets -1\/-1 until end of turn for each creature you control that's an insect, rat, spider, or squirrel\.?$/i,
    label: "Andere Kreaturen schrumpfen um die Zahl deiner Insekten, Ratten, Spinnen und Eichhörnchen.",
    run(s) {
      const kin = id => ["insect", "rat", "spider", "squirrel"].some(word => has(s, id, word));
      const n = s.me.battlefield.filter(id => isCreature(s, id) && kin(id)).length;
      if (n > 0) for (const card of s.k.creatures(s.game)) if (!kin(card.id)) s.effects([{ type: "pump", t: 0, p: -n, th: -n }], { targets: [card.id] });
    }
  },
  {
    id: "outbreak", part: true,
    re: /^(?:then )?each creature your opponents control gets -1\/-1 until end of turn for each poison counter its controller has\.?$/i,
    label: "Gegnerische Kreaturen schrumpfen um die Giftmarken ihres Kontrolleurs.",
    run(s) {
      for (const card of s.k.creatures(s.game)) {
        const n = s.game.players[card.owner].poison ?? 0;
        if (card.owner !== s.ctx.controller && n > 0) s.effects([{ type: "pump", t: 0, p: -n, th: -n }], { targets: [card.id] });
      }
    }
  },
  {
    id: "impetusBack", part: true,
    re: /^return ~ to the battlefield at the beginning of the next end step\.?$/i,
    label: "Die Karte kehrt zu Beginn des nächsten Endsegments zurück; du wählst, was die Aura verzaubert.",
    run: s => s.later("end", "back", { id: s.ctx.source }),
    steps: {
      back(s, _, { id }) {
        const owner = s.card(id)?.origOwner ?? s.card(id)?.owner;
        if (!s.game.players[owner]?.graveyard.includes(id)) return undefined;
        if (!has(s, id, "aura")) return s.put(id, owner);
        const hosts = s.k.permanents(s.game).map(card => card.id).filter(host => s.auraFits(id, host));
        return hosts.length > 0 && s.ask(hosts, 1, 1, `Was verzaubert ${s.nameOf(id)}?`, "host", { id, owner }, { userId: owner });
      },
      host(s, [host], { id, owner }) {
        s.put(id, owner);
        s.card(id).attachedTo = host;
      }
    }
  },
  {
    id: "halfFood", part: true,
    re: /^create half x food tokens, rounded up\.?$/i,
    label: "Erzeuge X/2 Nahrungsmarken (aufgerundet).",
    run(s) {
      const n = Math.ceil((s.source?.enterX ?? s.ctx.x ?? 0) / 2);
      for (let i = 0; i < n; i += 1) s.effects(s.parse("Create a Food token."));
    }
  },
  {
    id: "chimes", part: true,
    re: /^a player of your choice adds \{c\}\.?$/i,
    label: "Ein Spieler deiner Wahl erhält ein farbloses Mana.",
    run: s => s.ask(s.everyone(), 1, 1, "Welcher Spieler erhält {C}?", "give"),
    steps: { give: (s, [who]) => s.effects([{ type: "mana", symbols: ["C"] }], { controller: who }) }
  },
  {
    id: "rabbitKin", part: true,
    re: /^create a number of (\d+)\/(\d+) (white|blue|black|red|green) ([a-z]+) creature tokens equal to the number of other creatures you control named ~\.?$/i,
    data: m => ({ token: `${m[1]}/${m[2]} ${m[3]} ${m[4]}` }),
    label: "Ein Spielstein je anderer gleichnamiger Kreatur.",
    run(s, { token }) {
      const own = s.def(s.ctx.source)?.name ?? s.name;
      const n = s.me.battlefield.filter(id => id !== s.ctx.source && isCreature(s, id) && s.def(id).name === own).length;
      if (n > 0) s.effects(s.parse(`Create ${n === 1 ? "a" : n} ${token} creature token${n === 1 ? "" : "s"}.`));
    }
  },
  {
    id: "choiceCounters", part: true,
    re: /^put your choice of a \+1\/\+1 counter or two charge counters on up to one other target artifact\.?$/i,
    specs: () => [{ kind: "artifact", another: true, optional: true }],
    label: "Lege eine +1/+1-Marke oder zwei Ladungsmarken auf ein anderes Artefakt.",
    run: s => s.target(0) && s.ask(["p1", "charge"], 1, 1, "Welche Marken?", "mark", null, { kind: "yesno", labels: { p1: "+1/+1-Marke", charge: "Zwei Ladungsmarken" } }),
    steps: {
      mark(s, [kind]) {
        const card = s.card(s.target(0));
        if (card && s.k.onBattlefield(s.game, card.id)) s.k.putCounters(s.game, card, kind === "p1" ? "+1/+1" : "charge", kind === "p1" ? 1 : 2);
      }
    }
  }
];
