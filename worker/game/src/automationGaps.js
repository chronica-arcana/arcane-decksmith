import { parseCardText } from "./cardText.js";

const KEYWORD_NOTE = /^(Flying|Vigilance|Reach|Haste|Trample|Deathtouch|Lifelink|Menace|Flash|Hexproof|Defender|Indestructible|First strike|Double strike)/i;

/** Alle Sätze einer Karte, die die Engine nicht versteht (leer = vollständig automatisiert). */
export function gapsOf(card) {
  const rules = parseCardText({ name: card.name, typeLine: card.type, oracleText: card.text ?? "" });
  return [
    // Schneemana ({S}) wird bisher wie beliebiges Mana bezahlt: zählt deshalb nicht als fertig
    ...(/\{S\}/.test(`${card.manaCost ?? ""} ${card.text ?? ""}`) ? ["Schneemana {S}"] : []),
    ...(rules.spell?.unparsed ?? []),
    ...(rules.spell?.modes?.flatMap(mode => mode.unparsed) ?? []),
    ...rules.triggers.flatMap(trigger => trigger.unparsed),
    ...rules.activated.flatMap(ability => ability.unparsed),
    ...rules.notes.filter(note => !KEYWORD_NOTE.test(note))
  ];
}
