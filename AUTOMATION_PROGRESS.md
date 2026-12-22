# Automatisierung der Kartentexte – Fortschritt

Messung: `node worker/game/scripts/measure-automation.mjs <Cache-Ordner> --json automation-progress.json`
(Cache = MTGJSON `DeckList.json` + `decks/*.json`, siehe `worker/game/scripts/audit-commander-decks.mjs`).
Eine Karte zählt nur als automatisiert, wenn **kein** Satz ihres Texts unverstanden bleibt. Maschinenlesbarer Stand: `automation-progress.json`.

## Aktueller Stand

| Bereich | Automatisch | Karten | Quote |
|---|---|---|---|
| Star Trek + Final Fantasy (TRC, FIC) | siehe automation-progress.json | 545 | – |
| Alle 36 Set-Decks | siehe automation-progress.json | 2 006 | – |

Startpunkt der autonomen Phase (PR #69): Star Trek/FF 278/545 (51,0 %), alle Decks 728/2 006 (36,3 %).

## Zyklen

| # | Inhalt | Star Trek/FF | Alle |
|---|---|---|---|
| 1 | Generischer Mengen-Baustein (`quantity.js`): „where X is …“, „… equal to …“, X bei Spielsteinen und +X/+X | 284 (52,1 %) | 755 (37,6 %) |
| 2 | Generisches „for each <Filter>“ über den Mengen-Baustein | 286 (52,5 %) | 762 (38,0 %) |
| 3 | „When you do“, „(you may) sacrifice a <Typ>“ als Effekt, „return ~ from your graveyard“ | 287 (52,7 %) | 770 (38,4 %) |
| 4 | Generische Bedingungen (`parseCondition`): Kontrolle von N <Filter>, Leben erhalten, Monarch, Angriff, Handkarten, Friedhof, eigener Zug … | 287 (52,7 %) | 779 (38,8 %) |
| 5 | Ausrüstung/Aura: Schutz vor Farben, „+N/+N for each …“ (Mengen-Baustein), verliehene Auslöser in Anführungszeichen | 289 (53,0 %) | 782 (39,0 %) |
| 6 | Typ-Tod-Auslöser, „one or more <Typ> attack“, „enters with X counters“, „another target“ bei Markern, Schaden an bis zu N Zielen, kostenloses Wirken aus Friedhof/Hand/Exil („without paying its mana cost“, danach Exil) | 290 (53,2 %) | 790 (39,4 %) |
| 7 | „A, then B“ allgemein, +X/+X für alle, „exile the top X“, Spielsteine mit „can't block“, „during your turn … have“, Wert des geopferten Permanents | 296 (54,3 %) | 797 (39,7 %) |
| 8 | Kurznamen legendärer Karten („Loran enters“), „Then …“, „becomes tapped“, „those creatures get …“, „you may sacrifice it“, Gearhulk-Form, „up to two <Typ> cards from among them“ | 303 (55,6 %) | 810 (40,4 %) |
| 9 | Opfer-Ereignisse („whenever you sacrifice a Clue/Treasure …“), „life lost this way“, „one or more creatures attack“, „~ or another legendary permanent enters“, Unwinding Clock, Friedhofsziele mit Untertypen, „a commander you control enters or attacks“ | 309 (56,7 %) | 825 (41,1 %) |
| 10 | Bedingungen als Baustein auch für Dauereffekte und Kosten (`evalCondition`): „can't be blocked if …“, „as long as …, ~ has …“, „costs {N} less if …“; „you've cast two or more noncreature spells“; „all nonartifact creatures get -X/-X“; Monstrosity X; „search for up to X“ | 313 (57,4 %) | 831 (41,4 %) |
| 11 | Kopie-Baustein: Spielstein-Kopien mit Ausnahmen („isn't legendary“, „has haste“, „4/4 black Zombie“ …), Klone beim Ins-Spiel-Kommen; Spielsteine lösen jetzt „enters“-Auslöser aus (Regelkorrektur) | 315 (57,8 %) | 837 (41,7 %) |
| 12 | Mehrfach-Modi: „Choose two / three / one or more“, „you may choose both instead“ mit Kommandant; modale Auslöser mit zwei Modi; Ziele der gewählten Modi werden verkettet; Client-Mehrfachauswahl | 317 (58,2 %) | 841 (41,9 %) |
| 13 | Filter wie Zielangaben (Marker „with a +1/+1 counter on it“, „without flying“, „that entered this turn“); allgemeine Auslöser „Whenever a <Filter> enters/dies/attacks/deals combat damage“; „~ gets +1/+1 for each …“ als Dauereffekt; Marker auf „each <Filter>“ | 317 (58,2 %) | 861 (42,9 %) |
| 14 | Goad (Aufstacheln): Ziel, „up to N“, „all creatures you don't control“, „each creature target player controls“; Angriffspflicht auch beim Passen, Mehrspieler-Zielregel, endet mit dem nächsten Zug des Aufstachlers; Angriffskosten heben die Pflicht auf (508.1d); Client-Badge und Zielwahl | 318 (58,3 %) | 862 (43,0 %) |
| 15 | Allgemeine Dauereffekte „<Filter> you control get/have …“ (Farbe, Marker, Schlüsselwort, getappt; auch gegnerische); „up to N target …“ für beliebige Ein-Ziel-Sätze; „tap/untap all <Filter>“; „target attacking creature gains …“; Korrektur: Farben/„tapped“ wurden als Kreaturtyp gelesen | 320 (58,7 %) | 871 (43,4 %) |
| 16 | Gruppen bis Zugende („<Filter> you control get/gain … until end of turn“), Spielstein-Filter („creature tokens“, „nontoken“), Wirk-Auslöser mit Filter (Typ, Nicht-Typ, Manawert, {X}, mehrfarbig, legendär), „up to N“ auch für Friedhofskarten | 321 (58,9 %) | 879 (43,8 %) |
| 17 | Phasen-Auslöser: erste/zweite/jede Hauptphase, „each combat“, „combat on each opponent's turn“, „each player's/opponent's end step/upkeep“, eigener Ziehschritt; „one or more <Filter> you control attack“; Eigenschaftswörter vor Kreaturtypen („nontoken Vampires“, „legendary Dragon“) | 321 (58,9 %) | 884 (44,1 %) |
| 18 | Spielsteine „tapped (and attacking)“ (greifen das Ziel der Quelle an), vorangestelltes „For each <Menge>, …“, verliehenes Melee („Creatures you control have melee“), „it deals that much damage to each other opponent“ mit Kampfschaden-Menge, Auslöser „deals combat damage to an opponent“ | 325 (59,6 %) | 894 (44,6 %) |
| 19 | Zusatzkosten „pay N life“/„pay X life“ (X wählbar, Leben bis 0 zahlbar – Regelkorrektur), Tap-Kosten mit beliebigem Filter („Tap an untapped legendary creature/Cleric you control“), „put a creature card with mana value N or less from your hand onto the battlefield“ | 328 (60,2 %) | 900 (44,9 %) |
| 20 | Auslöser „When ~ leaves the battlefield“ (Exil, Hand, Bibliothek, Friedhof) | 328 (60,2 %) | 903 (45,0 %) |
| 21 | Ersetzungseffekte: Marker „twice that many“/„that many plus one“ für beliebige Markerarten und Filter, Lebensgewinn verdoppeln, Spielsteine verdoppeln (auch Kopien) bzw. durch Engel ersetzen, Schaden verdoppeln (alle Quellen oder gefiltert) | 329 (60,4 %) | 909 (45,3 %) |
| 22 | „up to X target …, where X is …“ (höchstens X Ziele, auch „each of up to X“), Auslöser „one or more (creature) cards leave your graveyard“; Client: optionale Ziele überspringbar („Kein weiteres Ziel“), keine Doppelziele innerhalb einer „up to“-Gruppe (auch serverseitig geprüft), Auslöser mit mehr als drei optionalen Zielen | 332 (60,9 %) | 913 (45,5 %) |
| 23 | „For each opponent, … up to one target … that player controls“ (je Gegner ein Ziel, Sitzreihenfolge), „enters with X/a number of counters, where X is/equal to …“, „other creatures“ als Zählfilter; Korrektur: Zählen übersah Hexproof-Permanents | 332 (60,9 %) | 916 (45,7 %) |
| 24 | „Activate only if <Bedingung>“ (auch für Manafähigkeiten), Kosten „Mill a card“, Kostenreduktion „costs {N} less for each <Menge>“, Marker auf „each creature target player controls“, „where X is …“ mitten im Satz (z. B. Landsuche) | 338 (62,0 %) | 922 (46,0 %) |
| 25 | Kombinierte Auslöser („When ~ enters and whenever …“ / „and at the beginning of …“), Fähigkeitswörter vor Bedingungen („Metalcraft — If …“), „exile/destroy/tap that creature“ nach einem Ziel, „cast target instant card from your graveyard“ | 340 (62,4 %) | 924 (46,1 %) |
| 26 | Overload (alle passenden Objekte statt eines Ziels, Hexproof schützt nicht; nur bei genau einem Ziel, sonst Hinweis; Client-Menüeintrag), Auslöser „Whenever a player/an opponent sacrifices/casts/discards/cycles …“ | 341 (62,6 %) | 929 (46,3 %) |
| 27 | „You may cast <Typen> spells as though they had flash“ (Kartentypen und Kreaturtypen), „You may cast ~ from your graveyard (as long as/if …)“ mit Bedingung | 341 (62,6 %) | 935 (46,6 %) |
| 28 | Zufallsmodi („choose one at random“) für Zauber ohne Ziele und Auslöser, Opfern „nontoken … of their choice“, Wirk-Auslöser nach Farbe, Menge „colors among permanents you control“ | 342 (62,8 %) | 937 (46,7 %) |
| 29 | Von der obersten Bibliothekskarte spielen/wirken (Länder, Kartentypen, Kreaturtypen, gewählter Typ, „with power N or greater“, nur solange ausgerüstet), oberste Karte sichtbar (offen für alle bei „revealed“, sonst nur für sich) und im Client anklickbar | 342 (62,8 %) | 939 (46,8 %) |
| 30 | Lebensverlust als Ereignis: „Whenever an opponent/a player/you lose(s) life“ (mit „that much“), Bedingung „if a player/an opponent lost N or more life this turn“, Menge „players who lost life this turn“, „you gain that much life“ | 344 (63,1 %) | 942 (47,0 %) |
| 31 | Verliehene Fähigkeiten in Anführungszeichen: Manafähigkeiten und aktivierte Fähigkeiten über Gruppen-Dauereffekte („<Gruppe> you control have "…"“, „Each <Filter> you control has "…"“), Ausrüstung und Auren (auch auf Ländern); Mana-Anzeige und Tappen im Client über verliehene Fähigkeiten | 345 (63,3 %) | 949 (47,3 %) |
| 32 | Kopien: „~ becomes a copy of <Ziel/that creature/it> (until end of turn)“ mit „its name is ~“, „has this ability“, „legendary in addition“; Klone aus einem/eigenem Friedhof („put there from the battlefield this turn“), mit Filter und „until end of turn“; Basis-Stärke („has base power and toughness N/N“) als Effekt und über Ausrüstung; „can't be blocked by creatures with power N or less“ verleihbar | 349 (64,0 %) | 959 (47,8 %) |
| 33 | „Each player/opponent may …“: jeder Spieler entscheidet in Zugreihenfolge selbst, die Aktion läuft aus seiner Sicht; Folgesätze „Each player who … this way …“, „Each opponent who doesn't …“, „For each opponent who does, …“; „you discard your hand“, „sacrifice … of your choice“ | 350 (64,2 %) | 960 (47,9 %) |
| 34 | Fokus-Paket A: Fähigkeitswörter vor Fähigkeiten/Dauereffekten („Jump —“, „Yes —“), „During your turn, ~ has …“, „discard your hand“, Schaden an zustimmende Gegner, „can't block this turn“, feste Zielzahl („two other target …“), Kostenrabatte (Typpaare, aus dem Friedhof, gewählter Typ), Filter „colorless“, „historic“, „with mana value N or greater“, „Equip <Filter> {N}“, nonbasic landwalk | 356 (65,3 %) | 969 (48,3 %) |
| 35 | Fokus-Paket B: Lebensverlust je Menge bei „Each opponent who doesn't …“, Fähigkeitswörter vor Dauereffekten, „that creature can't be blocked“, Dualcast-Rabatt, „for as long as you control ~“, alternative Kosten „pay N life rather than …“ (Client-Menü), Friedhöfe beliebig vieler Spieler exilieren, „cast during your main phase“, „prevent all damage … to you this turn“; Landtypen als Ziel/Filter korrekt als Länder | 365 (67,0 %) | 977 (48,7 %) |
| 36 | Fokus-Paket C: Friedhofsziele mit beliebigem Kartenfilter („non-Assassin historic“, „Aura or Equipment“, Manawert), Rückkehr „it … under its owner's control with a <Art> counter“, Finality-Marke, Zählungen „destroyed/exiled this way“, „opponents who control more creatures“, Bedingungen (Friedhof verlassen, Marker auf ~, Gegner mit N Handkarten), „each opponent who lost life“, Discover, „an opponent attacks you“ + „choose target … attacking you“, „defending player“, „equipped creatures“, verzögert „on the bottom of your library“; Saga-Kapitel nicht mehr als Fähigkeitswort behandelt | 379 (69,5 %) | 1003 (50,0 %) |
| 37 | Fokus-Paket D: nachgestellte Bedingungen „<Effekt> if …“ (Selbst-Stärke, Manawert der exilierten Karte), „Proliferate X times“, „counters among creatures you control“, reflexives „When you discard a (nonland) card this way“, Spielsteine mit eigener Fähigkeit in Anführungszeichen (Satztrennung respektiert Anführungszeichen), „Whenever ~ becomes untapped“, Marker auf zwei verschiedene optionale Ziele | 388 (71,2 %) | 1012 (50,4 %) |
| 38 | Fokus-Paket E: „Otherwise, …“ (Sonst-Zweig), Stärkevergleiche mit dem auslösenden Permanent, „you win the game“, Kontrolle über alle Artefakte eines Spielers, „cards discarded/milled this way“, „one or two target …“, „it gets +X/+0“ (auslösendes Permanent), „Exile two target …“ + Rückkehr am Ende, Opfern „a Klingon or Warrior“ + Rückkehr gefilterter Friedhofskarten, Battle cry, The Immortal Sun (Loyalitätssperre, Rabatt, Zusatzkarte), „each player creates …“, dauerhaftes Goad für Typen, „spell of the chosen type“, Bonus je Marker für gewählten Typ | 397 (72,8 %) | 1022 (50,9 %) |
| 39 | Fokus-Paket F: Cultivate-Regression behoben, Kosten „Remove N counters from among creatures you control“ (auch mehrfach von einer Kreatur), temporär verliehene Auslöser („Until end of turn, it gains … and "Whenever …"“), „create that many (tapped) Treasure tokens“, „put a counter on it“ (zuletzt betroffenes Permanent), „that player controls more lands than you“, Conqueror's Flail, „draw your third card each turn“, „for each other attacking creature that shares a creature type“, Herald's Horn | 405 (74,3 %) | 1034 (51,5 %) |
| 40 | Fokus-Paket G: Auswahl ohne Anvisieren je Gegner („Each opponent chooses … greatest mana value“, „for each opponent, choose …“ + „Return those creatures …“/„Destroy the chosen permanents“), „attach any number of target Equipment to it“, „discard any number … draw that many plus one“, einmal pro Zug aus dem Friedhof wirken (mit Filter, getappt, „put there … this turn“), „nonbasic“, „That land's controller may search …“, Tiered-Modi mit Zusatzkosten, „any number of target … with different controllers“, „you draw a card and target opponent may draw a card“, „if it isn't that player's turn“ | 413 (75,8 %) | 1044 (52,0 %) |
| 41 | Fokus-Paket H: „… instead (if)“-Ersetzungen des vorigen Satzes (Threshold, Scute Swarm), Fähigkeitswort vor beliebigem Satz, „Return that card …“, „put a counter on it“ mit Rückfall aufs Ziel, Stärke = Menge („power and toughness are each equal to …“, auch in Kopien), „up to three land cards from your hand“, Coven als Bedingung für das Spielen von oben, eindeutige Namen, Thirst for Knowledge, Friedhofsziele je Gegner, „mana value X or less … where X is …“, Wirken aus dem Friedhof mit Kosten (und Exil danach), „counters placed this way“ | 425 (78,0 %) | 1064 (53,0 %) |
| 42 | Fokus-Paket I: Kicker (Spieler-Menü, „if it was kicked“, „create five of those tokens instead“), Fähigkeiten neutralisieren (Disallow, Stifle-artig), „chooses up to two creatures … sacrifices the rest“ (Archfiend of Depravity), Legions to Ashes (gleichnamige Spielsteine), Anger (Wirkung aus dem Friedhof), Alhammarret's Archive (doppeltes Ziehen), Yuna's Decision („creature card and/or a land card“) | 435 (79,8 %) | 1076 (53,6 %) |
| 43 | Fokus-Paket J: Multikicker und Squad (Anzahl wählbar), Mana gewählter Farbe je Marker/angegriffenem Gegner (Astral Cornucopia, Beacon of Kahless), „Other artifacts you control have ward {2}“, „discard a card or pay 3 life“ (Bitter Triumph, eigener Menüpunkt), Fractured Identity, „you may pay N life. If you do, …“, „Whenever a creature blocks ~“, Schlüsselwort und verliehene Fähigkeit in einem Satz (Extraction Integrant, Hive Mind Coprocessor) | 444 (81,5 %) | 1086 (54,1 %) |
| 44 | Fokus-Paket K: Assimilieren (Borg-Artefaktkreatur, vom Schlachtfeld, aus Bibliothek, Friedhof oder Exil), zusätzliche Kampf- und Hauptphasen (Phasenplan je Zug), Rebound, Exert (als Angriffsauslöser), Ausphasen samt Anhängen (Hinweis am Spieltisch; „any number of target“ bis zehn Ziele), Marker beim Verlassen übertragen (Yuna, Resourceful Defense, Zack Fair, Sin), Forgotten Ancient, Together Forever, Promise of Loyalty (Schwurmarken), Yunas Grand Summon | 463 (85,0 %) | 1109 (55,3 %) |
| 45 | Fokus-Paket L: „auf diese Weise“ aufgedeckte, exilierte und gemahlte Karten (K'Ehleyr, Alexander, B'Elanna, Spock, Uhura, Strago and Relm, Locke, Combustible Gearhulk, Cait Sith, Furious Rise), geliehene Karten fremder Besitzer mit Rückgabe am Zugende, Ziele des verteidigenden Spielers (Auron, Conformer Shuriken, Amoeba), Exil bis zum neuen Monarchen, Kämpfe mit Todesauslöser (T'Pring), Scholar, Aerith, G'raha Tia, Krile, Gogo, Janice Rand, Scott; Sagas mit Zufallsmodus, Unification und Yojimbo (Angriffssteuer bis zum nächsten Zug). E2E-Lauf 34/34 | 488 (89,5 %) | 1136 (56,6 %) |
| 46 | Fokus-Paket M: 26 Karten (Sword of Kahless, Captain Kirk, Rejoin the Fight, Flayer of the Hatebound, Celes, SOLDIER Military Program, Merciful Mandate, Estinien, Painful Truths/Converge, Borg Incursion, Forge of Heroes, Gatta and Luzzu, Right of Vengeance, Unfinished Business, Good King Mog XII, Lethal Scheme/Connive, Setzer/Münzwurf, Tragic Arrogance, Espers to Magicite, S.S. Botany Bay, Kang, Concerted Effort, Qo'noS Quartermaster, Puresteel Paladin, Helitrooper, Ancient Greenwarden). Kernfehler behoben: Kreaturen-Spielsteine tragen ihren Untertyp; „X … and … X, where X is“ gilt für beide Teile; „at the beginning of combat“ löst auch ohne mögliche Angreifer aus | 514 (94,3 %) | 1163 (58,0 %) |
| 47 | Kartenpaket 1 (Gesamtkatalog aller englischen Karten, siehe `KARTEN_PAKETE.md`): vollständiges Manamodell (Schmerzländer, „für jede …“, eine Farbe, beschränktes Mana, Kommandantenfarben, Auren auf Ländern), X in Aktivierungskosten und bei „When ~ enters“, Urborg/Blood Moon, Zauberziele mit Filter, Suchen mit Filter und Ziel, Pakte und verzögerte Versorgung, n-ter Zauber, Spielstein-Auslöser, modale Auslöser mit Spanne, Panharmonicon, neue Mengen (Domain, Party, Lebenspunkte …). **Ehrliche Korrektur:** Zusätze an Mana-Zeilen, Aktivierungsgrenzen und unverstandene „where X is …“ gelten jetzt als Lücke; vorher wurden sie stillschweigend ignoriert, deshalb sinkt die Fokuszahl. Katalog: 11.921 von 32.738 Karten (36,4 %), 1.000 meistgespielte 659/992 (66,4 %) | 511 (93,8 %) | 1189 (59,3 %) |

## Implementierte Bausteine (Auswahl)

Siehe `worker/game/README.md` („Zuletzt neu“) für die vollständige Liste. Architektur:
- `cardText.js`: Satz-Parser (Auslöser, Effekte, Kosten, Ziele, Dauereffekte).
- `quantity.js`: berechenbare Mengen (Werte von Karten, Zählungen mit Zielfiltern, Zonen, Marker, größte Werte, Gegneranzahl).
- `gameLogic.js`: Engine; `evalQuantity` wertet Mengen aus.

## Lückenanalyse (zuletzt)

Siehe Abschnitt unten, wird pro Analysezyklus aktualisiert.

## Nächste Schritte (priorisiert)

1. Generisches „for each <Filter>“ über `quantity.js` statt fester Liste.
2. Bedingungen („intervening if“) als generischer Baustein mit Zustandsabfragen.
3. Kartenspezifische Restlücken der Star-Trek-/FF-Decks mit 1 offenen Satz.

## Bekannte Probleme

- Der früher vereinzelt rote Test (Chaos Warp) hing vom Zufall beim Mischen ab, nicht von der Last; er mischt jetzt fest.

## Wiederaufnahme

Branch `claude/affectionate-hamilton-wshhv7` (PR #69, #70 und #71 gemergt). Letzter getesteter Commit: siehe `git log -1`.
