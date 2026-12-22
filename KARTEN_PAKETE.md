# Kartenpakete für das Onlinespiel

Erzeugt mit `node worker/game/scripts/card-backlog.mjs <AtomicCards.json> --md KARTEN_PAKETE.md` – nicht von Hand ändern.
Quelle: MTGJSON `AtomicCards` (jede Karte einmal, englischer Text), nur Karten, die in Commander, Vintage oder Standard vorkommen.
„Fertig“ heißt: kein Satz des Kartentexts bleibt unverstanden. Mehrseitige Karten zählen als offen, solange die Engine nur die Vorderseite spielt.

| Bereich | Fertig |
|---|---|
| Alle Karten | 11921/32738 (36.4 %) |
| 1.000 meistgespielte | 659/992 (66.4 %) |
| 5.000 meistgespielte | 2101/4991 (42.1 %) |
| 10.000 meistgespielte | 3587/9991 (35.9 %) |

Offen: **20817 Karten in 221 Paketen** zu höchstens 100 Karten, sortiert nach Beliebtheit (EDHREC-Rang).
Die Nummern verschieben sich, sobald Karten fertig werden.

| # | Paket | Karten | Bekannteste offene Karten |
|---|---|---|---|
| 1 | Einzeltexte nach Beliebtheit (1/130) | 100 | Path of Ancestry · Esper Sentinel · The One Ring · Teferi's Protection |
| 2 | Einzeltexte nach Beliebtheit (2/130) | 100 | Archivist of Oghma · Muddle the Mixture · Riveteers Overlook · Hammer of Nazahn |
| 3 | Einzeltexte nach Beliebtheit (3/130) | 100 | Omniscience · Razorkin Needlehead · Swarmyard · Noxious Gearhulk |
| 4 | Einzeltexte nach Beliebtheit (4/130) | 100 | Genesis Wave · Giver of Runes · All Will Be One · Priest of Forgotten Gods |
| 5 | Ersatzeffekte (would … instead) (1/7) | 100 | Gemstone Caverns · Doubling Season · Mox Diamond · Academy Manufactor |
| 6 | Kosten senken: Improvise, Undaunted, Affinity, Delve, Assist (1/5) | 100 | Boseiju, Who Endures · Otawara, Soaring City · The Great Henge · Takenuma, Abandoned Mire |
| 7 | Einzeltexte nach Beliebtheit (5/130) | 100 | Bitterbloom Bearer · Urza's Ruinous Blast · Alesha, Who Laughs at Fate · Death Baron |
| 8 | Kopien (1/5) | 100 | Sevinne's Reclamation · Spark Double · Helm of the Host · Return the Favor |
| 9 | Einzeltexte nach Beliebtheit (6/130) | 100 | Maelstrom of the Spirit Dragon · Ob Nixilis, the Fallen · Inti, Seneschal of the Sun · Drivnod, Carnage Dominus |
| 10 | Mehrseitige Karten: modale Doppelseiten (1/2) | 100 | Sink into Stupor // Soporific Springs · Fell the Profane // Fell Mire · Malakir Rebirth // Malakir Mire · Witch Enchanter // Witch-Blessed Meadow |
| 11 | Enttappen und Tappen (1/6) | 100 | Mana Vault · Seedborn Muse · Bender's Waterskin · Sword of Feast and Famine |
| 12 | Einzeltexte nach Beliebtheit (7/130) | 100 | PuPu UFO · Wizard's Staff · Drown in Dreams · Dragonhawk, Fate's Tempest |
| 13 | Einzeltexte nach Beliebtheit (8/130) | 100 | Outpost Siege · Oath of Teferi · Manglehorn · Whelming Wave |
| 14 | Einschränkungen beim Aktivieren und Wirken (1/4) | 100 | Idol of Oblivion · Grand Abolisher · Shifting Woodland · Silence |
| 15 | Einzeltexte nach Beliebtheit (9/130) | 100 | Gauntlet of Power · Cunning Rhetoric · Step Through · Iron Spider, Stark Upgrade |
| 16 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (1/9) | 100 | Bident of Thassa · Brotherhood Regalia · Champion of Lambholt · Access Tunnel |
| 17 | Einzeltexte nach Beliebtheit (10/130) | 100 | Fraying Sanity · Umezawa's Jitte · Dance of the Manse · Royal Treatment |
| 18 | Spielerzustände: Ring, Dungeon, Initiative, Speed, Energie, Gift (1/3) | 100 | Dawn's Truce · Into the Flood Maw · Boromir, Warden of the Tower · Ocelot Pride |
| 19 | Einzeltexte nach Beliebtheit (11/130) | 100 | Nuclear Fallout · Ms. Bumbleflower · Chitterspitter · Endrek Sahr, Master Breeder |
| 20 | Mehrseitige Karten: Verwandlung (Transform, Tag/Nacht) (1/5) | 100 | Growing Rites of Itlimoc // Itlimoc, Cradle of the Sun · Etali, Primal Conqueror // Etali, Primal Sickness · Ojer Taq, Deepest Foundation // Temple of Civilization · Sephiroth, Fabled SOLDIER // Sephiroth, One-Winged Angel |
| 21 | Kampf: Exalted, Bushido, Flanking, Shadow, Horsemanship, Banding (1/4) | 100 | Dauthi Voidwalker · Voice of Victory · Ignoble Hierarch · Noble Hierarch |
| 22 | Einzeltexte nach Beliebtheit (12/130) | 100 | Rapacious Guest · Goblin King · Mjölnir, Hammer of Thor · Lembas |
| 23 | Einzeltexte nach Beliebtheit (13/130) | 100 | Come Back Wrong · Sephiroth, Fallen Hero · Shadow of the Second Sun · Airbending Lesson |
| 24 | Schadensverhütung und -umleitung (1/5) | 100 | Twinflame Tyrant · Inkshield · Fiery Emancipation · City on Fire |
| 25 | Alternative Kosten: Evoke, Dash, Blitz, Ninjutsu, Bestow, Mutate (1/3) | 100 | Ragavan, Nimble Pilferer · Springheart Nantuko · Exalted Sunborn · Weftstalker Ardent |
| 26 | Einzeltexte nach Beliebtheit (14/130) | 100 | And They Shall Know No Fear · Karazikar, the Eye Tyrant · Szarel, Genesis Shepherd · Desecrate Reality |
| 27 | Mehrseitige Karten: Abenteuer, Split, Aftermath, Prepare (1/4) | 100 | Dusk // Dawn · Wear // Tear · Midgar, City of Mako // Reactor Raid · Lindblum, Industrial Regency // Mage Siege |
| 28 | Einzeltexte nach Beliebtheit (15/130) | 100 | Sword of the Squeak · Angelic Field Marshal · Galadriel, Light of Valinor · Amalia Benavides Aguirre |
| 29 | Einzeltexte nach Beliebtheit (16/130) | 100 | Consuming Tide · Ordeal of Nylea · Earthbending Lesson · Spectral Deluge |
| 30 | Marker: Modular, Soulshift, Backup, Level, Graft, Renown, Outlast (1/4) | 100 | Rhythm of the Wild · Caretaker's Talent · Wizard Class · Innkeeper's Talent |
| 31 | Einzeltexte nach Beliebtheit (17/130) | 100 | RMS Titanic · Thran Portal · Mindslaver · Super Shredder |
| 32 | Einzeltexte nach Beliebtheit (18/130) | 100 | Rite of Harmony · Wand of Orcus · Spawning Bed · Vexing Radgull |
| 33 | Kontrollwechsel (1/3) | 100 | Wishclaw Talisman · Homeward Path · Coveted Jewel · Alexios, Deimos of Kosmos |
| 34 | Einzeltexte nach Beliebtheit (19/130) | 100 | Rhet-Tomb Mystic · Nicol Bolas, God-Pharaoh · South Pole Voyager · Morcant's Loyalist |
| 35 | Morph, Disguise, Manifest (verdeckte Karten) (1/5) | 100 | Necropotence · Beseech the Mirror · Ugin, the Ineffable · Grim Haruspex |
| 36 | Zusatzkosten: Buyback, Replicate, Bargain, Casualty, Kicker-Varianten (1/4) | 100 | Coruscation Mage · Desperate Ritual · Twinflame · Agate Instigator |
| 37 | Einzeltexte nach Beliebtheit (20/130) | 100 | Brood Sliver · Share the Spoils · Tomb Fortress · March of the Canonized |
| 38 | Einzeltexte nach Beliebtheit (21/130) | 100 | Ivora, Insatiable Heir · Tam, Mindful First-Year · Mobilizer Mech · Spear of Heliod |
| 39 | Friedhofszauber: Unearth, Embalm, Eternalize, Encore, Escape, Jump-start (1/2) | 100 | Underworld Breach · Six · Life from the Loam · Nature's Rhythm |
| 40 | Einzeltexte nach Beliebtheit (22/130) | 100 | Bring to Light · Sadistic Shell Game · Hall of Storm Giants · Subterfuge |
| 41 | Würfel, Münzen, Abstimmungen, Clash (1/3) | 100 | Ancient Copper Dragon · Ancient Silver Dragon · Delina, Wild Mage · Ancient Brass Dragon |
| 42 | Einzeltexte nach Beliebtheit (23/130) | 100 | Victor, Valgavoth's Seneschal · Energybending · Day of Black Sun · Coral Atoll |
| 43 | Einzeltexte nach Beliebtheit (24/130) | 100 | Archghoul of Thraben · Vihaan, Goldwaker · Vision of Love · Sewer Nemesis |
| 44 | Kopien (2/5) | 100 | Nightmare Shepherd · Nanogene Conversion · Surge to Victory · Bramble Sovereign |
| 45 | Storm, Cascade, Discover, Entdecken im Wirken (1/2) | 100 | Apex Devastator · Amphibian Downpour · Rain of Riches · Maelstrom Wanderer |
| 46 | Ersatzeffekte (would … instead) (2/7) | 100 | Dazzling Denial · Jinnie Fay, Jetmir's Second · The Golden Throne · Kaya, Geist Hunter |
| 47 | Einzeltexte nach Beliebtheit (25/130) | 100 | Hooded Blightfang · Kynaios and Tiro of Meletis · The Mouth of Sauron · Sarkhan Unbroken |
| 48 | Alternative Kosten: Suspend, Plot, Foretell, Madness, Miracle (1/2) | 100 | Reforge the Soul · Profane Tutor · Search for Tomorrow · Delay |
| 49 | Einzeltexte nach Beliebtheit (26/130) | 100 | Requiem Monolith · M.O.D.O.K. · Words of Wisdom · Aatchik, Emerald Radian |
| 50 | Besatzung und Bindung: Saddle, Soulbond, Reconfigure, Fortify, Station (1/2) | 100 | Bear Umbra · The Reality Chip · Deadeye Navigator · Snake Umbra |
| 51 | Einzeltexte nach Beliebtheit (27/130) | 100 | Roiling Canopy · Gift of Paradise · Lightning Axe · Repel Calamity |
| 52 | Einzeltexte nach Beliebtheit (28/130) | 100 | Gut, True Soul Zealot · By Force · Homing Sliver · Wolverine, Best There Is |
| 53 | Einzeltexte nach Beliebtheit (29/130) | 100 | Stone Idol Generator · Koth, the Geomancer · Protection Racket · Kyoshi Island Plaza |
| 54 | Kosten senken: Improvise, Undaunted, Affinity, Delve, Assist (2/5) | 100 | Universal Surveillance · Mariposa Military Base · Agatha of the Vile Cauldron · The Pride of Hull Clade |
| 55 | Einzeltexte nach Beliebtheit (30/130) | 100 | Arwen Undómiel · Gravepurge · Rootweaver Druid · Mistbreath Elder |
| 56 | Einzeltexte nach Beliebtheit (31/130) | 100 | Nev, the Practical Dean · Avacyn's Memorial · Unlucky Cabbage Merchant · Fatehold Charm |
| 57 | Einzeltexte nach Beliebtheit (32/130) | 100 | Elixir · Amzu, Swarm's Hunger · Silklash Spider · Saruman the White |
| 58 | Einzeltexte nach Beliebtheit (33/130) | 100 | Tanazir Quandrix · Devourer of Destiny · Kang, Temporal Tyrant · Vanishing |
| 59 | Einzeltexte nach Beliebtheit (34/130) | 100 | H.E.R.B.I.E., Lovable Robot · Localized Destruction · Imodane, the Pyrohammer · General Marhault Elsdragon |
| 60 | Einzeltexte nach Beliebtheit (35/130) | 100 | Spelltithe Enforcer · Brigone, Soldier of Meletis · Master of the Wild Hunt · Aerid Konstrari |
| 61 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (2/9) | 100 | Graaz, Unstoppable Juggernaut · Collective Restraint · Vronos, Masked Inquisitor · Territorial Hellkite |
| 62 | Einzeltexte nach Beliebtheit (36/130) | 100 | Aang and Katara · Quick-Draw Katana · Bearded Axe · Gnarlwood Dryad |
| 63 | Einzeltexte nach Beliebtheit (37/130) | 100 | Sire of Insanity · Popular Entertainer · Koh, the Face Stealer · Release to the Wind |
| 64 | Mehrseitige Karten: Verwandlung (Transform, Tag/Nacht) (2/5) | 100 | Wedding Announcement // Wedding Festivity · Mishra, Claimed by Gix // Mishra, Lost to Phyrexia · Poppet Stitcher // Poppet Factory · Starscream, Power Hungry // Starscream, Seeker Leader |
| 65 | Enttappen und Tappen (2/6) | 100 | Elven Passage · Sleep · Candelabra of Tawnos · Ty Lee, Chi Blocker |
| 66 | Einzeltexte nach Beliebtheit (38/130) | 100 | Awaken the Erstwhile · Yuma, Proud Protector · Phyrexian Dreadnought · Gollum, Scheming Guide |
| 67 | Einzeltexte nach Beliebtheit (39/130) | 100 | Experimental Synthesizer · Harper Recruiter · Su-Chi Cave Guard · Niv-Mizzet, Dracogenius |
| 68 | Einzeltexte nach Beliebtheit (40/130) | 100 | Rampage of the Valkyries · Netherborn Altar · Pox · Topplegeist |
| 69 | Kopien (3/5) | 100 | Jaya's Phoenix · Ran and Shaw · Hulking Metamorph · Osgir, the Reconstructor |
| 70 | Einzeltexte nach Beliebtheit (41/130) | 100 | Cruel Reality · Sudden Edict · Viconia, Drow Apostate · Phyrexian Fleshgorger |
| 71 | Einzeltexte nach Beliebtheit (42/130) | 100 | Curse of Obsession · Mortician Beetle · Bond of Insight · Fabrication Foundry |
| 72 | Einzeltexte nach Beliebtheit (43/130) | 100 | Molten Birth · Narnam Renegade · Jhoira, Weatherlight Corsair · Synthesizer Labship |
| 73 | Spielerzustände: Ring, Dungeon, Initiative, Speed, Energie, Gift (2/3) | 100 | Rilsa Rael, Kingpin · Dewdrop Cure · Midnight Pathlighter · Bombadil's Song |
| 74 | Einzeltexte nach Beliebtheit (44/130) | 100 | Captain America, Wings of Freedom · Choose Your Weapon · Taunting Elf · Dragon Cultist |
| 75 | Einzeltexte nach Beliebtheit (45/130) | 100 | Kozilek's Predator · Archpriest of Iona · Bonesplitter Sliver · Tokka & Rahzar, Unsupervised |
| 76 | Einzeltexte nach Beliebtheit (46/130) | 100 | Plan for All Outcomes · Vile Redeemer · Acolyte of Aclazotz · Necron Monolith |
| 77 | Mehrseitige Karten: Abenteuer, Split, Aftermath, Prepare (2/4) | 100 | Picklock Prankster // Free the Fae · Bilbo, Luckwearer // Burglar's Plot · Tam, Observant Sequencer // Deep Sight · James, Wandering Dad // Follow Him |
| 78 | Einzeltexte nach Beliebtheit (47/130) | 100 | Norika Yamazaki, the Poet · Essence Symbiote · Starlight Spectacular · Guildsworn Prowler |
| 79 | Ersatzeffekte (would … instead) (3/7) | 100 | Thunderdrum Soloist · Uba Mask · Fblthp, the Lost · Starnheim Unleashed |
| 80 | Einzeltexte nach Beliebtheit (48/130) | 100 | Seven Dwarves · Life's Finale · Rhino's Rampage · Rattleback Apothecary |
| 81 | Versorgung: Echo, Cumulative Upkeep, Fading, Vanishing (1/2) | 100 | Mystic Remora · Karmic Guide · Dreamtide Whale · Glacial Chasm |
| 82 | Einzeltexte nach Beliebtheit (49/130) | 100 | Reckless Blaze · Case of the Shattered Pact · Chaos Shrine's Black Crystal · Slinza, the Spiked Stampede |
| 83 | Einzeltexte nach Beliebtheit (50/130) | 100 | Dáin of the Ancient Halls · Bolg of the North · Loaming Shaman · Along the Crooked Way |
| 84 | Kosten senken: Improvise, Undaunted, Affinity, Delve, Assist (3/5) | 100 | Saheeli, the Gifted · Explosive Singularity · Hinata, Dawn-Crowned · Umori, the Collector |
| 85 | Einzeltexte nach Beliebtheit (51/130) | 100 | Gauntlets of Light · Loxodon Gatekeeper · Miriam, Herd Whisperer · Chandra's Spitfire |
| 86 | Einzeltexte nach Beliebtheit (52/130) | 100 | Misfortune Teller · Elephant-Mandrill · Rimefeather Owl · Asmoranomardicadaistinaculdacar |
| 87 | Einzeltexte nach Beliebtheit (53/130) | 100 | Caparocti Sunborn · Mona Lisa, Ever Adaptable · Rosnakht, Heir of Rohgahh · Deadbeat Attendant |
| 88 | Einzeltexte nach Beliebtheit (54/130) | 100 | Bonebind Orator · Azula, Ruthless Firebender · Linvala, the Preserver · Storm of Memories |
| 89 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (3/9) | 100 | Cosmotronic Wave · Arrest · Kargan Intimidator · Aura Gnarlid |
| 90 | Einzeltexte nach Beliebtheit (55/130) | 100 | Mindless Conscription · Squall Line · Concord with the Kami · Fungus Sliver |
| 91 | Einzeltexte nach Beliebtheit (56/130) | 100 | Vile Consumption · Glademuse · Ancestral Katana · Viridescent Wisps |
| 92 | Einzeltexte nach Beliebtheit (57/130) | 100 | Black Cat · The Swarmlord · Delif's Cone · Psychic Surgery |
| 93 | Morph, Disguise, Manifest (verdeckte Karten) (2/5) | 100 | Bane of the Living · Break Down the Door · Boltbender · Brine Elemental |
| 94 | Einzeltexte nach Beliebtheit (58/130) | 100 | Laboratory Drudge · Toxicrene · Rinoa Heartilly · Specimen Freighter |
| 95 | Einzeltexte nach Beliebtheit (59/130) | 100 | Sanguine Spy · Stonework Packbeast · Deadeye Tracker · Dire Fleet Poisoner |
| 96 | Einzeltexte nach Beliebtheit (60/130) | 100 | Syr Elenora, the Discerning · Bane, Lord of Darkness · Demonic Bargain · An Unearthly Child |
| 97 | Kopien (4/5) | 100 | March from Velis Vel · Dollhouse of Horrors · Sage of the Skies · Uldaros Theorix |
| 98 | Einzeltexte nach Beliebtheit (61/130) | 100 | Gift of Compleation · Telekinetic Sliver · Crooked Scales · Druid of the Spade |
| 99 | Kontrollwechsel (2/3) | 100 | Sleeper Agent · Besmirch · Vault 87: Forced Evolution · Jinxed Choker |
| 100 | Einzeltexte nach Beliebtheit (62/130) | 100 | Grimdancer · Fearsome Awakening · Cantankerous Keepers · Sarkhan, the Dragonspeaker |
| 101 | Einzeltexte nach Beliebtheit (63/130) | 100 | Venerated Loxodon · Thundercloud Shaman · Duchess, Wayward Tavernkeep · Cosmogoyf |
| 102 | Mehrseitige Karten: Verwandlung (Transform, Tag/Nacht) (3/5) | 100 | Mischievous Catgeist // Catlike Curiosity · Hermit of the Natterknolls // Lone Wolf of the Natterknolls · Oko, Lorwyn Liege // Oko, Shadowmoor Scion · Voldaren Pariah // Abolisher of Bloodlines |
| 103 | Schadensverhütung und -umleitung (2/5) | 100 | Safe Passage · Sanwell, Avenger Ace · New Way Forward · Kurbis, Harvest Celebrant |
| 104 | Einzeltexte nach Beliebtheit (64/130) | 100 | The Howling Abomination · Gray Harbor Merfolk · Aboshan's Desire · Lich's Tomb |
| 105 | Alternative Kosten: Evoke, Dash, Blitz, Ninjutsu, Bestow, Mutate (2/3) | 100 | All-Fates Stalker · Glyph Elemental · Covert Technician · Mukotai Ambusher |
| 106 | Einzeltexte nach Beliebtheit (65/130) | 100 | Hylderblade · Corpse Explosion · Lightning Phoenix · Spark Reaper |
| 107 | Einzeltexte nach Beliebtheit (66/130) | 100 | Izzet Keyrune · Liliana, the Necromancer · Tergrid's Shadow · Anax and Cymede |
| 108 | Einzeltexte nach Beliebtheit (67/130) | 100 | Mind Drill Assailant · Slumbering Walker · Sylvan Primordial · Sentinel of Lost Lore |
| 109 | Kampf: Exalted, Bushido, Flanking, Shadow, Horsemanship, Banding (2/4) | 100 | Shadow Sliver · Dack's Duplicate · Spawnsire of Ulamog · Dauthi Slayer |
| 110 | Einzeltexte nach Beliebtheit (68/130) | 100 | Muad'Dib, Prophet Foretold · Grim Initiate · Needletooth Pack · Dire Fleet Captain |
| 111 | Würfel, Münzen, Abstimmungen, Clash (2/3) | 100 | Erestor of the Council · Clowning Around · Overwhelming Encounter · Wishing Well |
| 112 | Ersatzeffekte (would … instead) (4/7) | 100 | Hall of Gemstone · Careful Consideration · Obliterating Bolt · Ashiok, Wicked Manipulator |
| 113 | Zusatzkosten: Buyback, Replicate, Bargain, Casualty, Kicker-Varianten (2/4) | 100 | Raiding Schemes · Jet's Brainwashing · Steampath Charger · Reclaim the Wastes |
| 114 | Einzeltexte nach Beliebtheit (69/130) | 100 | Witchbane Orb · Tenth District Legionnaire · Cloudchaser Kestrel · Angelic Page |
| 115 | Einzeltexte nach Beliebtheit (70/130) | 100 | Squirrel Wrangler · Wild Nacatl · Incite Rebellion · Griffin Guide |
| 116 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (4/9) | 100 | Mu Yanling · Hazoret the Fervent · Demotion · Cephalid Inkmage |
| 117 | Einzeltexte nach Beliebtheit (71/130) | 100 | Osseous Exhale · Choking Tethers · Fatal Fissure · Moment of Valor |
| 118 | Einzeltexte nach Beliebtheit (72/130) | 100 | Moment of Glory · Soratami Mirror-Mage · Thoughtpicker Witch · Bloodbond March |
| 119 | Einschränkungen beim Aktivieren und Wirken (2/4) | 100 | Hired Claw · Codie, Vociferous Codex · Lys Alana Dignitary · Ward of Bones |
| 120 | Einzeltexte nach Beliebtheit (73/130) | 100 | Arc Spitter · Selective Adaptation · Demogorgon's Clutches · Soul Link |
| 121 | Enttappen und Tappen (3/6) | 100 | The Pandorica · Sleep Magic · Sleeper Dart · Ringing Strike Mastery |
| 122 | Marker: Modular, Soulshift, Backup, Level, Graft, Renown, Outlast (2/4) | 100 | Voldaren Thrillseeker · Lighthouse Chronologist · Mirror-Style Master · Arcbound Hybrid |
| 123 | Einzeltexte nach Beliebtheit (74/130) | 100 | Vulture, Feathered Fiend · The Archimandrite · Orim's Prayer · Stalking Stones |
| 124 | Mehrseitige Karten: Abenteuer, Split, Aftermath, Prepare (3/4) | 100 | Driven // Despair · Infirmary Healer // Stream of Life · Armed // Dangerous · Encouraging Aviator // Jump |
| 125 | Einzeltexte nach Beliebtheit (75/130) | 100 | Sphinx of the Chimes · Detainment Spell · Annie Flash, the Veteran · Visions of Dread |
| 126 | Einzeltexte nach Beliebtheit (76/130) | 100 | Unnatural Endurance · Knight of Wundagore · Consulate Crackdown · Leela, Sevateem Warrior |
| 127 | Einzeltexte nach Beliebtheit (77/130) | 100 | Field Trip · Inga Rune-Eyes · Consuming Ashes · The Madcap Jester |
| 128 | Kosten senken: Improvise, Undaunted, Affinity, Delve, Assist (4/5) | 100 | Seeds of Renewal · Macabre Reconstruction · Sproutback Trudge · Thunderscape Familiar |
| 129 | Einzeltexte nach Beliebtheit (78/130) | 100 | Torrent of Souls · Cleon, Merry Champion · Shredder's Armor · Rubblebelt Maverick |
| 130 | Einzeltexte nach Beliebtheit (79/130) | 100 | Exploratory Mission · Stress Dream · Tendril of the Mycotyrant · Rishadan Cutpurse |
| 131 | Spielerzustände: Ring, Dungeon, Initiative, Speed, Energie, Gift (3/3) | 98 | Bloodboil Sorcerer · Cloister Gargoyle · Wurmquake · Goliath Paladin |
| 132 | Einzeltexte nach Beliebtheit (80/130) | 100 | False Floor · Defiant Salvager · Chandra's Flame Wave · Shared Discovery |
| 133 | Einzeltexte nach Beliebtheit (81/130) | 100 | Coal Stoker · Dream Salvage · Ravenous Trap · Rootwater Thief |
| 134 | Einzeltexte nach Beliebtheit (82/130) | 100 | Ruric Thar, Magecrusher · Bludgeon Brawl · Lim-Dûl the Necromancer · Arc Trail |
| 135 | Einzeltexte nach Beliebtheit (83/130) | 100 | A.I.M. Scientists · Vivien's Talent · Dragonstorm Forecaster · Adamaro, First to Desire |
| 136 | Einzeltexte nach Beliebtheit (84/130) | 100 | Warden of the Woods · Solve for Disappointment · Valor of the Worthy · Wake to Slaughter |
| 137 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (5/9) | 100 | Bilbo, Unexpected Adventurer · Deadly Allure · Boiling Blood · Rocksteady, Crash Courser |
| 138 | Einzeltexte nach Beliebtheit (85/130) | 100 | Paraselene · Flameblade Angel · Lost in the Woods · Gaze of Adamaro |
| 139 | Einzeltexte nach Beliebtheit (86/130) | 100 | Affectionate Indrik · Ultimate Nullification · Skull Collector · Goblin Racketeer |
| 140 | Ersatzeffekte (would … instead) (5/7) | 100 | Light Up the Night · Mine Worker · Throne of Empires · Throw from the Saddle |
| 141 | Einzeltexte nach Beliebtheit (87/130) | 100 | Dramatist's Puppet · Scoria Wurm · Vampiric Sliver · Raffine's Informant |
| 142 | Einzeltexte nach Beliebtheit (88/130) | 100 | Ghostly Wings · Soratami Seer · Bringer of the Green Dawn · Vanish from Sight |
| 143 | Einzeltexte nach Beliebtheit (89/130) | 100 | Primitive Justice · Lord of Tresserhorn · Sarpadian Empires, Vol. VII · Furnace Punisher |
| 144 | Einzeltexte nach Beliebtheit (90/130) | 100 | Saprazzan Heir · Insectoid Exterminator · Patched Plaything · Evil Presence |
| 145 | Morph, Disguise, Manifest (verdeckte Karten) (3/5) | 100 | Temur Charger · Mistfire Weaver · Conductive Machete · Cloudform |
| 146 | Einzeltexte nach Beliebtheit (91/130) | 100 | Fireblade Artist · Begin the Invasion · Boot Nipper · Unagi's Spray |
| 147 | Einzeltexte nach Beliebtheit (92/130) | 100 | Darigaaz, the Igniter · Chicken Troupe · Prismari Apprentice · Symbiotic Deployment |
| 148 | Mehrseitige Karten: Verwandlung (Transform, Tag/Nacht) (4/5) | 100 | Heirloom Mirror // Inherited Fiend · Invasion of Lorwyn // Winnowing Forces · Midnight Scavengers // Chittering Host · Sidequest: Card Collection // Magicked Card |
| 149 | Einzeltexte nach Beliebtheit (93/130) | 100 | Agent Maria Hill · Swift Warkite · Nahiri's Sacrifice · Tel-Jilad Fallen |
| 150 | Einzeltexte nach Beliebtheit (94/130) | 100 | K'un-Lun Warrior · Expedition Skulker · Padishah Emperor Shaddam IV · Spatial Anomaly |
| 151 | Schadensverhütung und -umleitung (3/5) | 100 | General's Regalia · The Flame of Keld · Hunter's Ambush · Reflect Damage |
| 152 | Einzeltexte nach Beliebtheit (95/130) | 100 | Set Adrift · Wormfang Manta · Goblin Flectomancer · Chromescale Drake |
| 153 | Einzeltexte nach Beliebtheit (96/130) | 100 | Junkyo Bell · Darkblade Agent · Kaijin of the Vanishing Touch · Sandblast |
| 154 | Zusatzkosten: Buyback, Replicate, Bargain, Casualty, Kicker-Varianten (3/4) | 100 | Tenacious Tomeseeker · Rouse the Mob · Mine Excavation · Untamed Kavu |
| 155 | Einzeltexte nach Beliebtheit (97/130) | 100 | Hungry Graffalon · Crash · Knight of the Last Breath · Captain Jonathan Archer |
| 156 | Einzeltexte nach Beliebtheit (98/130) | 100 | Icatian Skirmishers · Slow Motion · Agency Outfitter · Messenger Hawk |
| 157 | Kampf: Exalted, Bushido, Flanking, Shadow, Horsemanship, Banding (3/4) | 100 | Aether Web · Coalition Warbrute · Kuro's Taken · Sighted-Caste Sorcerer |
| 158 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (6/9) | 100 | Ichor Synthesizer · Mogg Flunkies · Maddening Imp · Writ of Passage |
| 159 | Enttappen und Tappen (4/6) | 100 | Hold for Questioning · Chandra's Revolution · Unity of Purpose · Depth Charge Colossus |
| 160 | Einzeltexte nach Beliebtheit (99/130) | 100 | Mistform Ultimus · Scholar of Combustion · Lake-town Toymaker · Llanowar Augur |
| 161 | Einzeltexte nach Beliebtheit (100/130) | 100 | The Immortal Weapons · Rabid Rats · Rona, Disciple of Gix · Turret Ogre |
| 162 | Einzeltexte nach Beliebtheit (101/130) | 100 | Knight of Dusk · Oath of Mages · Angry Mob · Silverquill Silencer |
| 163 | Einzeltexte nach Beliebtheit (102/130) | 100 | Noxious Vapors · Lightwielder Paladin · Sentinel · Fatal Lore |
| 164 | Einzeltexte nach Beliebtheit (103/130) | 100 | Autumn Willow, Harmony · Predatory Advantage · Supernatural Rescue · Relive the Past |
| 165 | Einzeltexte nach Beliebtheit (104/130) | 100 | Quirion Dryad · Pulverize · Death Spark · Argothian Opportunist |
| 166 | Marker: Modular, Soulshift, Backup, Level, Graft, Renown, Outlast (3/4) | 100 | Silumgar Scavenger · Halimar Wavewatch · Chaos Imps · Caldera Hellion |
| 167 | Einzeltexte nach Beliebtheit (105/130) | 100 | One-Clown Band · Kami of Terrible Secrets · Stupor · Battlewise Hoplite |
| 168 | Einzeltexte nach Beliebtheit (106/130) | 100 | Koilos Roc · Swift Kick · Tattermunge Witch · Sunglasses of Urza |
| 169 | Einzeltexte nach Beliebtheit (107/130) | 100 | First Contact · Razorgrass Invoker · Genesis Effect · Zahid, Djinn of the Lamp |
| 170 | Einzeltexte nach Beliebtheit (108/130) | 100 | Archaic's Agony · Mesa Lynx · Volcanic Wind · Burning Sun Cavalry |
| 171 | Einzeltexte nach Beliebtheit (109/130) | 100 | Helica Glider · Sindbad · Pah-Wraith · Wrack with Madness |
| 172 | Ersatzeffekte (would … instead) (6/7) | 100 | Loxodon Smiter · Elemental Expressionist · Gideon's Triumph · Doctor Jane Foster |
| 173 | Einzeltexte nach Beliebtheit (110/130) | 100 | Flunk · The Measure of a Man · Dreamstalker Manticore · Hydromorph Guardian |
| 174 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (7/9) | 100 | Goldenhide Ox · Johan · Mournwillow · Volrath's Curse |
| 175 | Einzeltexte nach Beliebtheit (111/130) | 100 | Pendrell Flux · Aerial Engineer · Scent of Jasmine · Ashiok's Forerunner |
| 176 | Einzeltexte nach Beliebtheit (112/130) | 100 | Slickshot Vault-Buster · Funeral Pyre · Diviner's Lockbox · Shoving Match |
| 177 | Einzeltexte nach Beliebtheit (113/130) | 100 | Abyssal Nightstalker · Keeper of the Mind · Razor Boomerang · Soul Kiss |
| 178 | Einschränkungen beim Aktivieren und Wirken (3/4) | 100 | Cease-Fire · Angelic Favor · Raving Visionary · Endbringer's Revel |
| 179 | Einzeltexte nach Beliebtheit (114/130) | 100 | Court Cleric · Sunlit Hoplite · Ramses Overdark · Granite Shard |
| 180 | Einzeltexte nach Beliebtheit (115/130) | 100 | Voltaic Brawler · Kyren Legate · Psychic Theft · Dragon's Herald |
| 181 | Schadensverhütung und -umleitung (4/5) | 100 | Lashknife Barrier · Artifact Ward · Glyph of Destruction · Phantom Nomad |
| 182 | Einzeltexte nach Beliebtheit (116/130) | 100 | Krark-Clan Grunt · Scalding Salamander · Growth-Chamber Guardian · Sip of Hemlock |
| 183 | Morph, Disguise, Manifest (verdeckte Karten) (4/5) | 100 | Alley Assailant · Lumithread Field · Bane Alley Broker · Monastery Loremaster |
| 184 | Einzeltexte nach Beliebtheit (117/130) | 100 | Hazardous Conditions · Resilient Khenra · Spectral Shield · Scroll of Origins |
| 185 | Einzeltexte nach Beliebtheit (118/130) | 100 | Living Artifact · Scrounge · Touch of the Eternal · Ember-Fist Zubera |
| 186 | Enttappen und Tappen (5/6) | 100 | Matsu-Tribe Decoy · Temporal Distortion · Vertigo Spawn · Misstep |
| 187 | Einzeltexte nach Beliebtheit (119/130) | 100 | Hidden Horror · Aysen Crusader · Heavy Ballista · Puffer Extract |
| 188 | Einzeltexte nach Beliebtheit (120/130) | 100 | Ogre Siegebreaker · Wandering Stream · Mercenary Informer · Magmaroth |
| 189 | Alternative Kosten: Suspend, Plot, Foretell, Madness, Miracle (2/2) | 83 | Entreat the Dead · Arc Blade · Scorn Effigy · Rory Williams |
| 190 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (8/9) | 100 | Stalking Tiger · Fylamarid · Vortex Runner · Marauding Boneslasher |
| 191 | Einzeltexte nach Beliebtheit (121/130) | 100 | Hero of the Winds · Strength of Unity · Mount Velus Manticore · Chrome Replicator |
| 192 | Einzeltexte nach Beliebtheit (122/130) | 100 | Lost Order of Jarkeld · Planeswalker's Scorn · Keeper of the Beasts · Wandering Goblins |
| 193 | Kontrollwechsel (3/3) | 90 | Blind with Anger · Akroan Conscriptor · Evil's Thrall · Rowan, Fearless Sparkmage |
| 194 | Einzeltexte nach Beliebtheit (123/130) | 100 | Kavu Recluse · Steamcore Weird · Screams of the Damned · Kjeldoran Home Guard |
| 195 | Einzeltexte nach Beliebtheit (124/130) | 100 | Lead-Belly Chimera · Golden Wish · Purging Scythe · Jade Statue |
| 196 | Einzeltexte nach Beliebtheit (125/130) | 100 | Kjeldoran Frostbeast · Dread Specter · Spellgorger Barbarian · Chimeric Sphere |
| 197 | Einzeltexte nach Beliebtheit (126/130) | 100 | Thundering Wurm · Balduvian Dead · Firehoof Cavalry · Legions of Lim-Dûl |
| 198 | Einzeltexte nach Beliebtheit (127/130) | 100 | Krovikan Rot · Electryte · Sideswipe · Radjan Spirit |
| 199 | Einzeltexte nach Beliebtheit (128/130) | 100 | Skulking Fugitive · Fettergeist · Kindle · Rage Weaver |
| 200 | Kampf: Exalted, Bushido, Flanking, Shadow, Horsemanship, Banding (4/4) | 92 | Coalition Skyknight · Zhao Zilong, Tiger General · Riding Red Hare · Manticore Eternal |
| 201 | Einzeltexte nach Beliebtheit (129/130) | 100 | Cylian Sunsinger · Canyon Drake · Deepwood Tantiv · Crimson Roc |
| 202 | Friedhofszauber: Unearth, Embalm, Eternalize, Encore, Escape, Jump-start (2/2) | 73 | Sandman's Quicksand · Raging Goblinoids · The Fugitive Doctor · Necroplasm |
| 203 | Versorgung: Echo, Cumulative Upkeep, Fading, Vanishing (2/2) | 76 | Malignant Growth · Ticking Gnomes · Keldon Champion · Deepcavern Imp |
| 204 | Zusatzkosten: Buyback, Replicate, Bargain, Casualty, Kicker-Varianten (4/4) | 69 | Nature's Panoply · Temporal Firestorm · Hundred-Talon Strike · Explosive Growth |
| 205 | Kopien (5/5) | 60 | Permeating Mass · Kurkesh, Onakke Ancient · Hulkling, Young Avenger · Ink-Treader Nephilim |
| 206 | Einschränkungen im Kampf (kann nicht blocken/angreifen) (9/9) | 71 | Varchild's Crusader · Spitfire Handler · Mogg Toady · Exalted Dragon |
| 207 | Kosten senken: Improvise, Undaunted, Affinity, Delve, Assist (5/5) | 60 | Foundry Assembler · Fantastic Bounce · Suspicious Detonation · Astral Confrontation |
| 208 | Alternative Kosten: Evoke, Dash, Blitz, Ninjutsu, Bestow, Mutate (3/3) | 46 | Ambuscade Shaman · Auntie's Snitch · Spiteful Returned · Kolaghan Forerunners |
| 209 | Mehrseitige Karten: Abenteuer, Split, Aftermath, Prepare (4/4) | 41 | Garenbrig Carver // Shield's Might · Farm // Market · Rough // Tumble · Breaking // Entering |
| 210 | Besatzung und Bindung: Saddle, Soulbond, Reconfigure, Fortify, Station (2/2) | 38 | Reckless Velocitaur · Gila Courser · Veteran Motorist · Autarch Mammoth |
| 211 | Marker: Modular, Soulshift, Backup, Level, Graft, Renown, Outlast (4/4) | 40 | Gurmag Drowner · Akroan Sergeant · Burrenton Bombardier · Ornitharch |
| 212 | Schadensverhütung und -umleitung (5/5) | 34 | Tresserhorn Skyknight · Pilgrim of Virtue · Wojek Apothecary · Sunfire Balm |
| 213 | Einzeltexte nach Beliebtheit (130/130) | 36 | Playable Delusionary Hydra · Power Play · Primal Elder Kitty · Rebirth |
| 214 | Mehrseitige Karten: Verwandlung (Transform, Tag/Nacht) (5/5) | 29 | Student of Elements // Tobita, Master of Winds · Avacynian Missionaries // Lunarch Inquisitors · Sun-Blessed Guardian // Furnace-Blessed Conqueror · Order of the Mirror // Order of the Alabaster Host |
| 215 | Morph, Disguise, Manifest (verdeckte Karten) (5/5) | 26 | Bonethorn Valesk · Nosy Goblin · Treespring Lorian · Mistform Shrieker |
| 216 | Einschränkungen beim Aktivieren und Wirken (4/4) | 18 | Zerapa Minotaur · Groundling Pouncer · Suffocation · Temple Elder |
| 217 | Ersatzeffekte (would … instead) (7/7) | 14 | Nine-Ringed Bo · Incendiary Oracle · Shimian Night Stalker · Daughter of Autumn |
| 218 | Storm, Cascade, Discover, Entdecken im Wirken (2/2) | 8 | Stormcaller's Boon · Shadow Slice · Mental Vapors · Surging Dementia |
| 219 | Würfel, Münzen, Abstimmungen, Clash (3/3) | 7 | Rebellion of the Flamekin · Entangling Trap · Pick-a-Beeble · Ferris Wheel |
| 220 | Enttappen und Tappen (6/6) | 7 | Silkenfist Fighter · Silkenfist Order · Swinging Ship · Eternal Acrobat Toast |
| 221 | Mehrseitige Karten: modale Doppelseiten (2/2) | 1 | Torrent Sculptor // Flamethrower Sonata |
