/** Untertypen aller zugelassenen Karten (aus MTGJSON): nur bekannte Wörter gelten in Filtern als Untertyp. */
export const SUBTYPES = new Set(
  (
    "adventure advisor aenar aetherborn alien ally andorian android angel antelope ape arcane archer archon armadillo artificer " +
    "assassin astartes atog attraction aura aurochs avatar azra background badger bajoran barbarian bard basilisk bat bear " +
    "assembly-worker blinkmoth beast beaver beeble beholder berserker betazoid bird bison boar bobblehead bolian book borg brikar bringer brushwagg " +
    "caitian camel capybara cardassian carrier cartouche case cat cave centaur child chimera citizen class cleric clown clue " +
    "cockatrice communicator construct coward coyote crab crocodile curse custodes cyberman cyclops dalek dauthi demigod demon denobulan " +
    "detective devil dinosaur djinn doctor dog dragon drake dreadnought drix drone druid dryad dwarf echidna edosian " +
    "efreet egg elder eldrazi elemental elephant elf elk employee equipment eternal excalbian eye faerie ferengi ferret " +
    "fish flagbearer food forest fortification fox fractal frog fungus gamer gamma gargoyle germ giant giraffe gith " +
    "facedown glimmer gnoll gnome goat goblin god golem gorgon gorn gremlin griffin guest hag halfling hamster harpy " +
    "hedgehog hellion hero hippo hippogriff hirogen homarid homunculus horror horse human hydra hyena illusion illyrian imp " +
    "incarnation infinity inhuman inkling inquisitor insect jackal jellyfish juggernaut kangaroo kavu kelpien kirin kithkin klingon knight " +
    "kobold kor kraken kree kwejian lamia lammasu lanthanite leech lemur lesson leviathan lhurgoyf licid lizard lobster " +
    "manticore masticore medusan melkotian mercenary merfolk metathran minion minotaur mite mole monger mongoose monk monkey moogle " +
    "moonfolk mount mouse mutant myr mystic nautilus necron nephilim nightmare nightstalker ninja noble noggle nomad nymph " +
    "ocampa octopus officer ogre omen ooze orc orgg orion otter ouphe ox oyster pangolin peasant pegasus " +
    "performer pest phelddagrif phoenix phyrexian pilot pirate plan plant platypus porcupine possum powerstone praetor primarch processor " +
    "qu rabbit raccoon ranger rat rebel reflection rhino rigger robot rogue romulan room rune sable saga " +
    "salamander samurai sand saproling satyr scarecrow scientist scorpion scout seal serpent shade shaman shapeshifter shark sheep " +
    "shrine siren skeleton skrull skunk slith sliver sloth slug snail snake soldier soltari sorcerer spacecraft spawn " +
    "specter spellshaper sphinx spider spike spirit sponge spy squid squirrel starfish stone surrakar survivor symbiote synth " +
    "talaxian talosian tamarian tellarite thalakos tholian thopter thrull tiefling tosk toy trap treasure treefolk tribble trill " +
    "trilobite troll turtle tyranid unicorn utrom vampire varmint vedalken vehicle villain volver vorta vulcan wall walrus " +
    "warlock warrior weasel weird werewolf whale wizard wolf wolverine wombat worm wraith wurm xindi yeti zombie " +
    "zubera"
  ).split(" ")
);
