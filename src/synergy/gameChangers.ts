/**
 * Game-Changer-Liste (59 Karten) nach Scryfall-Kategorie, Stand 14.12.2026.
 * Nur Rückfallebene: Das Synergie-Fenster lädt beim Öffnen die aktuelle Liste von Scryfall.
 */
export const GAME_CHANGERS: Record<string, string[]> = {
  advantage: ["Bolas's Citadel", "Field of the Dead", "Griselbrand", "Jeska's Will", "Mana Drain", "Necropotence", "Rhystic Study", "Seedborn Muse", "Smothering Tithe", "Sylvan Primordial", "The One Ring"],
  combo: ["Ad Nauseam", "Displacer Kitten", "Thassa's Oracle", "Underworld Breach"],
  disruption: ["Aura Shards", "Braids, Cabal Minion", "Cyclonic Rift", "Drannith Magistrate", "Farewell", "Fierce Guardianship", "Force of Will", "Glacial Chasm", "Grand Arbiter Augustin IV", "Humility", "Narset, Parter of Veils", "Notion Thief", "Opposition Agent", "Orcish Bowmasters", "Teferi's Protection", "Tergrid, God of Fright // Tergrid's Lantern", "The Tabernacle at Pendrell Vale"],
  fastmana: ["Ancient Tomb", "Chrome Mox", "Gaea's Cradle", "Gemstone Caverns", "Grim Monolith", "Lion's Eye Diamond", "Mana Vault", "Mishra's Workshop", "Mox Amber", "Mox Diamond", "Mox Opal", "Serra's Sanctum"],
  tutor: ["Crop Rotation", "Demonic Consultation", "Demonic Tutor", "Enlightened Tutor", "Entomb", "Gamble", "Gifts Ungiven", "Imperial Seal", "Intuition", "Mystical Tutor", "Natural Order", "Survival of the Fittest", "Tainted Pact", "Vampiric Tutor", "Worldly Tutor"]
};
