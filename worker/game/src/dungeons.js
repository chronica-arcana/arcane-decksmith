/** Verliese: Räume, ihre Wirkung (Kartentext bzw. `{ also }`/`{ only }` für eine eigene Wirkung) und die Räume, die von dort aus erreichbar sind. */
export const DUNGEONS = {
  mine: {
    name: "Lost Mine of Phandelver", start: "Cave Entrance",
    rooms: {
      "Cave Entrance": ["Scry 1.", "Goblin Lair", "Mine Tunnels"],
      "Goblin Lair": ["Create a 1/1 red Goblin creature token.", "Storeroom", "Dark Pool"],
      "Mine Tunnels": ["Create a Treasure token.", "Dark Pool", "Fungi Cavern"],
      Storeroom: ["Put a +1/+1 counter on target creature.", "Temple of Dumathoin"],
      "Dark Pool": ["Each opponent loses 1 life and you gain 1 life.", "Temple of Dumathoin"],
      "Fungi Cavern": ["Target creature gets -4/-0 until your next turn.", "Temple of Dumathoin"],
      "Temple of Dumathoin": ["Draw a card."]
    }
  },
  mage: {
    name: "Dungeon of the Mad Mage", start: "Yawning Portal",
    rooms: {
      "Yawning Portal": ["You gain 1 life.", "Dungeon Level"],
      "Dungeon Level": ["Scry 1.", "Goblin Bazaar", "Twisted Caverns"],
      "Goblin Bazaar": ["Create a Treasure token.", "Lost Level"],
      "Twisted Caverns": ["Target creature can't attack until your next turn.", "Lost Level"],
      "Lost Level": ["Scry 2.", "Runestone Caverns", "Muiral's Graveyard"],
      "Runestone Caverns": ["Exile the top two cards of your library. You may play them.", "Deep Mines"],
      "Muiral's Graveyard": ["Create two 1/1 black Skeleton creature tokens.", "Deep Mines"],
      "Deep Mines": ["Scry 3.", "Mad Wizard's Lair"],
      "Mad Wizard's Lair": ["Draw three cards.", { also: "lairCast" }]
    }
  },
  tomb: {
    name: "Tomb of Annihilation", start: "Trapped Entry",
    rooms: {
      "Trapped Entry": ["Each player loses 1 life.", "Veils of Fear", "Oubliette"],
      "Veils of Fear": ["Each player loses 2 life unless they discard a card.", "Sandfall Cell"],
      "Sandfall Cell": ["Each player loses 2 life unless they sacrifice a creature, artifact, or land of their choice.", "Cradle of the Death God"],
      Oubliette: ["Discard a card. Sacrifice a creature. Sacrifice an artifact. Sacrifice a land.", "Cradle of the Death God"],
      "Cradle of the Death God": ["Create a 4/4 black God Horror creature token with deathtouch."]
    }
  },
  undercity: {
    name: "Undercity", start: "Secret Entrance", initiative: true,
    rooms: {
      "Secret Entrance": ["Search your library for a basic land card, reveal it, put it into your hand, then shuffle.", "Forge", "Lost Well"],
      Forge: ["Put two +1/+1 counters on target creature.", "Trap!", "Arena"],
      "Lost Well": ["Scry 2.", "Arena", "Stash"],
      "Trap!": ["Target player loses 5 life.", "Archives"],
      Arena: ["Goad target creature.", "Archives", "Catacombs"],
      Stash: ["Create a Treasure token.", "Catacombs"],
      Archives: ["Draw a card.", "Throne of the Dead Three"],
      Catacombs: ["Create a 4/1 black Skeleton creature token with menace.", "Throne of the Dead Three"],
      "Throne of the Dead Three": [{ only: "throne" }]
    }
  }
};
