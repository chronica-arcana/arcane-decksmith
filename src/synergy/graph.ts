import { KNOWN_COMBOS } from "./combos";
import { eventsOf, feeds, triggersOn } from "./events";
import { CONFLICT_RULES, DECK_LIMITS, EVENT_RULES, FODDER_RULE, SYNERGY_RULES, TRIBE_WEIGHT, type TagRule } from "./rules";
import { deckTribes, normalizedText, roleOfTags, tagsOf } from "./tags";
import type { ComboHit, EdgeKind, EdgeReason, SynergyCard, SynergyEdge, SynergyGraph, SynergyNode } from "./types";

/** Gewicht einer Endlosschleife; liegt über jeder Summe normaler Synergien. */
export const LOOP_WEIGHT = 5;
const MAX_SYNERGY_WEIGHT = 4;

const frontName = (name: string) => name.split(" // ")[0].trim().toLowerCase();

/** Sammelt Gründe je Kartenpaar und bündelt sie zu höchstens einer positiven und einer negativen Kante. */
class EdgeCollector {
  private readonly edges = new Map<string, SynergyEdge>();

  add(a: string, b: string, reason: EdgeReason) {
    if (a === b) return;
    const [source, target] = a < b ? [a, b] : [b, a];
    const id = `${reason.kind === "conflict" ? "-" : "+"}|${source}|${target}`;
    const edge = this.edges.get(id) ?? { id, source, target, kind: reason.kind, weight: 0, reasons: [] };
    if (edge.reasons.some(item => item.ruleId === reason.ruleId && item.text === reason.text)) return;
    edge.reasons.push(reason);
    if (reason.kind === "loop") edge.kind = "loop";
    const sum = edge.reasons.reduce((total, item) => total + item.weight, 0);
    edge.weight = edge.kind === "loop" ? LOOP_WEIGHT : Math.min(MAX_SYNERGY_WEIGHT, sum);
    this.edges.set(id, edge);
  }

  list() {
    return [...this.edges.values()].sort((x, y) => (x.id < y.id ? -1 : 1));
  }
}

function applyRule(rule: TagRule, kind: EdgeKind, nodes: SynergyNode[], edges: EdgeCollector) {
  const left = nodes.filter(node => rule.a.some(tag => node.tags.includes(tag)));
  const right = nodes.filter(node => rule.b.some(tag => node.tags.includes(tag)));
  for (const a of left) {
    for (const b of right) {
      if (a.id === b.id || (rule.when && !rule.when(a, b))) continue;
      edges.add(a.id, b.id, {
        ruleId: rule.id,
        kind,
        weight: rule.weight,
        from: a.id,
        text: rule.text.replace("{a}", a.name).replace("{b}", b.name)
      });
    }
  }
}

/** Sterben, Opfern, Verlassen: verbindet Verursacher nur mit Fähigkeiten, die dadurch wirklich auslösen. */
function applyEvents(nodes: SynergyNode[], edges: EdgeCollector) {
  const events = nodes.map(node => ({ node, ...eventsOf(node, normalizedText(node)) }));
  const outlets = events.map(({ node, causes }) => ({ node, list: causes.filter(cause => cause.source === "outlet") })).filter(item => item.list.length > 0);
  const payoffs = events.filter(item => item.triggers.length > 0);
  const add = (a: SynergyNode, b: SynergyNode, rule: { id: string; weight: number; text: string }) =>
    edges.add(a.id, b.id, { ruleId: rule.id, kind: "synergy", weight: rule.weight, from: a.id, text: rule.text.replace("{a}", a.name).replace("{b}", b.name) });
  for (const { node, causes } of events) {
    for (const cause of causes) {
      for (const payoff of payoffs) if (payoff.triggers.some(trigger => triggersOn(cause, trigger))) add(node, payoff.node, EVENT_RULES[cause.source]);
      if (cause.source !== "fodder" && !(cause.source === "self" && cause.token)) continue;
      for (const outlet of outlets) if (outlet.list.some(item => feeds(cause, item))) add(node, outlet.node, FODDER_RULE);
    }
  }
}

function applyTribes(nodes: SynergyNode[], edges: EdgeCollector) {
  const members = new Map<string, SynergyNode[]>();
  for (const node of nodes) {
    for (const tag of node.tags) {
      if (tag.startsWith("tribe:")) members.set(tag.slice(6), [...(members.get(tag.slice(6)) ?? []), node]);
    }
  }
  // „Creatures of the chosen type“ meint den größten Stamm des Decks (mindestens 5 Karten)
  const [mainTribe] = [...members].sort((x, y) => y[1].length - x[1].length || (x[0] < y[0] ? -1 : 1))[0] ?? [];
  for (const payoff of nodes) {
    for (const tag of payoff.tags.filter(item => item.startsWith("tribe_payoff:"))) {
      const chosen = tag === "tribe_payoff:*";
      const tribe = chosen ? mainTribe : tag.slice(13);
      const list = tribe ? members.get(tribe) ?? [] : [];
      if (!tribe || (chosen && list.length < 5)) continue;
      for (const member of list) {
        edges.add(member.id, payoff.id, {
          ruleId: `tribe:${tribe}`,
          kind: "synergy",
          weight: TRIBE_WEIGHT,
          from: member.id,
          text: `${payoff.name} unterstützt den Kreaturentyp ${tribe[0].toUpperCase()}${tribe.slice(1)} (${member.name})`
        });
      }
    }
  }
}

function findCombos(nodes: SynergyNode[], edges: EdgeCollector): ComboHit[] {
  const byName = new Map(nodes.map(node => [frontName(node.name), node]));
  const hits: ComboHit[] = [];
  for (const combo of KNOWN_COMBOS) {
    const found = combo.cards.map(name => byName.get(frontName(name)));
    if (found.some(node => !node)) continue;
    const cards = found as SynergyNode[];
    if (combo.needsTag && !nodes.some(node => node.tags.includes(combo.needsTag!) && !cards.includes(node))) continue;
    hits.push({ cards: cards.map(node => node.id), result: combo.result, twoCard: cards.length === 2 && !combo.needsTag });
    for (let i = 0; i < cards.length; i += 1) {
      for (let j = i + 1; j < cards.length; j += 1) {
        edges.add(cards[i].id, cards[j].id, {
          ruleId: "combo",
          kind: "loop",
          weight: LOOP_WEIGHT,
          text: `Loop ${cards.map(node => node.name).join(" + ")}: ${combo.result}${combo.note ? ` (${combo.note})` : ""}`
        });
      }
    }
  }
  return hits;
}

/** Deckweite Reibung: hängt an einzelnen Karten, damit sie im Graphen sichtbar wird. */
function applyDeckConflicts(nodes: SynergyNode[], edges: EdgeCollector) {
  const deckSize = nodes.reduce((sum, node) => sum + node.count, 0);
  const spells = nodes.filter(node => !/\bLand\b/.test(node.typeLine));
  if (spells.length === 0) return;
  const copies = (list: SynergyNode[]) => list.reduce((sum, node) => sum + node.count, 0);

  const expensive = spells.filter(node => node.tags.includes("expensive"));
  const ramp = copies(spells.filter(node => node.tags.includes("ramp")));
  const wantedRamp = Math.ceil((DECK_LIMITS.rampPer100 * deckSize) / 100);
  const average = spells.reduce((sum, node) => sum + node.cmc * node.count, 0) / copies(spells);
  if (deckSize >= 40 && ramp < wantedRamp && (copies(expensive) >= DECK_LIMITS.expensiveCards || average >= DECK_LIMITS.averageCmc)) {
    const anchor = nodes.find(node => node.isCommander) ?? expensive[0];
    for (const node of expensive) {
      if (!anchor || node.id === anchor.id) continue;
      edges.add(node.id, anchor.id, {
        ruleId: "mana-hungry",
        kind: "conflict",
        weight: 0.75,
        text: `${node.name} kostet ${node.cmc} Mana, das Deck hat aber nur ${ramp} Beschleuniger (Richtwert ${wantedRamp})`
      });
    }
  }

  const wipes = nodes.filter(node => node.tags.includes("boardwipe"));
  const anchored = nodes.some(node => ["mass_protection", "recursion", "death_payoff"].some(tag => node.tags.includes(tag)) && !wipes.includes(node));
  const victims = nodes.filter(node => node.isCommander || node.tags.includes("token_maker") || node.tags.includes("wide_payoff"));
  const creatures = copies(nodes.filter(node => node.tags.includes("creature")));
  if (!anchored && creatures >= DECK_LIMITS.boardwipeVictims) {
    for (const wipe of wipes) {
      for (const victim of victims) {
        edges.add(wipe.id, victim.id, {
          ruleId: "wipe-unprotected",
          kind: "conflict",
          weight: 1,
          text: `${wipe.name} räumt auch ${victim.name} ab; Schutz oder Rückholung fehlt`
        });
      }
    }
  }
}

/** Berechnet aus den Deckkarten deterministisch Knoten, Kanten und bekannte Loops. */
export function buildSynergyGraph(cards: SynergyCard[]): SynergyGraph {
  const tribes = deckTribes(cards.filter(card => !card.isBasicLand));
  const nodes: SynergyNode[] = cards.map(card => {
    const tags = card.isBasicLand ? [] : tagsOf(card, tribes);
    if (card.isCommander) tags.push("commander", "key_card");
    return { ...card, tags, role: roleOfTags(tags, card) };
  });

  const active = nodes.filter(node => !node.isBasicLand);
  // Schlüsselkarten für Tutoren: Kommandant und alle Teile bekannter Loops
  const comboEdges = new EdgeCollector();
  const comboCards = new Set(findCombos(active, comboEdges).flatMap(hit => hit.cards));
  for (const node of active) if (comboCards.has(node.id) && !node.isCommander) node.tags.push("key_card");

  const edges = new EdgeCollector();
  const combos = findCombos(active, edges);
  for (const rule of SYNERGY_RULES) applyRule(rule, "synergy", active, edges);
  applyEvents(active, edges);
  applyTribes(active, edges);
  for (const rule of CONFLICT_RULES) applyRule(rule, "conflict", active, edges);
  applyDeckConflicts(nodes, edges);
  return { nodes, edges: edges.list(), combos };
}

/** Kanten einer Karte, stärkste zuerst. */
export function edgesOf(graph: SynergyGraph, id: string): SynergyEdge[] {
  return graph.edges
    .filter(edge => edge.source === id || edge.target === id)
    .sort((a, b) => b.weight - a.weight);
}
