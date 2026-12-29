/** Grundrollen einer Karte im Deck (Farbgebung „Nach Rolle einfärben“). */
export type SynergyRole = "fuel" | "outlet" | "payoff" | "recursion" | "control" | "mana" | "other";

/**
 * Eingabe der Regel-Engine: eine Karte je Name, unabhängig von Sammlung, Datenbank und UI.
 * Dadurch lässt sich die gesamte Berechnung ohne React/Supabase testen.
 */
export interface SynergyCard {
  /** Stabiler Schlüssel (Kartenname klein, nur Vorderseite): Druckversionen fallen zusammen. */
  id: string;
  name: string;
  count: number;
  typeLine: string;
  oracleText: string;
  manaCost: string;
  cmc: number;
  /** Aufgedruckte Stärke; fehlt bei Nichtkreaturen, „*“ und Karten ohne diese Angabe. */
  power?: number;
  colorIdentity: string[];
  /** Preis des günstigsten bekannten Finishs in Euro. */
  price?: number;
  imageUrl?: string;
  isCommander: boolean;
  isBasicLand: boolean;
  isOwned: boolean;
  /** Im Simulationsmodus hinzugefügt. */
  isSimulated: boolean;
  gameChanger: boolean;
}

export interface SynergyNode extends SynergyCard {
  role: SynergyRole;
  tags: string[];
}

/** `mana` gibt es nur zwischen gezogenen Handkarten: Land bezahlt Karte. Es zählt nie zur Bewertung. */
export type EdgeKind = "synergy" | "loop" | "conflict" | "mana";

export interface EdgeReason {
  ruleId: string;
  text: string;
  kind: EdgeKind;
  weight: number;
  /** Karte, die auslöst oder liefert; die andere belohnt das. Fehlt bei Kombos. */
  from?: string;
}

/** Höchstens eine positive und eine negative Kante je Kartenpaar; mehrere Gründe werden gebündelt. */
export interface SynergyEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  /** Interaktionsstärke, 0.25 (lose) bis 5 (Endlosschleife). */
  weight: number;
  reasons: EdgeReason[];
}

export interface ComboHit {
  cards: string[];
  result: string;
  /** Kommt ohne weitere Karte aus (zählt für das Bracket). */
  twoCard: boolean;
}

export interface SynergyGraph {
  nodes: SynergyNode[];
  edges: SynergyEdge[];
  combos: ComboHit[];
}
