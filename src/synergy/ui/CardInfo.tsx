import { useRef } from "react";
import { useDialogA11y } from "../../components/useDialogA11y";
import { edgesOf } from "../graph";
import type { Connectivity } from "../score";
import type { SynergyGraph, SynergyNode } from "../types";
import { ROLE_COLORS, ROLE_LABELS } from "../view";
import type { MenuItem } from "./ContextMenu";

const EUR = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const CONNECTIVITY_TEXT: Partial<Record<Connectivity, string>> = {
  isolated: "Isoliert: keine Synergie mit dem restlichen Deck",
  weak: "Nur lose angebunden",
  neutral: "Grundversorgung: zählt weder für noch gegen die Kompatibilität"
};

function Header({ node, connectivity }: { node: SynergyNode; connectivity: Connectivity }) {
  return (
    <>
      <h3>{node.count > 1 ? `${node.count}× ` : ""}{node.name}</h3>
      <p className="synergy-card-meta">
        <i style={{ background: ROLE_COLORS[node.role] }} /> {ROLE_LABELS[node.role]} · Manabetrag {node.cmc}
        {node.price !== undefined && ` · ${EUR.format(node.price)}`}
        {!node.isOwned && " · nicht im Besitz"}
        {node.isSimulated && " · simuliert"}
      </p>
      {CONNECTIVITY_TEXT[connectivity] && <p className={connectivity === "neutral" ? "synergy-note" : "synergy-warning"}>{CONNECTIVITY_TEXT[connectivity]}</p>}
    </>
  );
}

/** Kompakter Tooltip beim Überfahren: die stärksten Gründe. */
export function CardTooltip({ graph, node, connectivity, x, y }: { graph: SynergyGraph; node: SynergyNode; connectivity: Connectivity; x: number; y: number }) {
  const edges = edgesOf(graph, node.id);
  const left = x + 340 > window.innerWidth ? Math.max(8, x - 332) : x + 18;
  const top = Math.max(8, Math.min(y + 14, window.innerHeight - 310));
  return (
    <div className="synergy-tooltip" role="tooltip" style={{ left, top }}>
      <Header node={node} connectivity={connectivity} />
      <ul>
        {edges.slice(0, 5).map(edge => <li key={edge.id} className={`edge-${edge.kind}`}>{edge.reasons[0].text}</li>)}
      </ul>
      {edges.length > 5 && <p className="synergy-note">+ {edges.length - 5} weitere (Rechtsklick → Details)</p>}
    </div>
  );
}

/** Angetippte Karte am unteren Rand: der stärkste Grund und alle Aktionen als Knöpfe. */
export function CardSheet({ graph, node, connectivity, actions, onClose }: { graph: SynergyGraph; node: SynergyNode; connectivity: Connectivity; actions: Extract<MenuItem, { type: "action" }>[]; onClose: () => void }) {
  const edges = edgesOf(graph, node.id);
  return (
    <section className="synergy-sheet" aria-label={`Ausgewählt: ${node.name}`}>
      <button type="button" className="synergy-close" onClick={onClose} aria-label="Auswahl aufheben">×</button>
      <div className="synergy-sheet-card">
        {node.imageUrl && <img src={node.imageUrl} alt="" />}
        <div>
          <Header node={node} connectivity={connectivity} />
          <ul>
            {edges.slice(0, 1).map(edge => <li key={edge.id} className={`edge-${edge.kind}`}>{edge.reasons[0].text}</li>)}
          </ul>
          {edges.length > 1 && <p className="synergy-note">+ {edges.length - 1} weitere unter Details</p>}
        </div>
      </div>
      <div className="synergy-sheet-actions">
        {actions.map(item => <button key={item.label} type="button" className={item.danger ? "danger-item" : ""} aria-pressed={item.checked} disabled={item.disabled} onClick={item.run}>{item.label}</button>)}
      </div>
    </section>
  );
}

/** Vollständige Liste aller Verbindungen mit Begründung. */
export function CardDetails({ graph, node, connectivity, onSelect, onClose }: { graph: SynergyGraph; node: SynergyNode; connectivity: Connectivity; onSelect: (id: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useDialogA11y(ref, onClose);
  const names = new Map(graph.nodes.map(item => [item.id, item.name]));
  const edges = edgesOf(graph, node.id);
  const groups = [
    { title: "Loops", items: edges.filter(edge => edge.kind === "loop") },
    { title: "Synergien", items: edges.filter(edge => edge.kind === "synergy") },
    { title: "Mana für die Hand", items: edges.filter(edge => edge.kind === "mana") },
    { title: "Konflikte", items: edges.filter(edge => edge.kind === "conflict") }
  ];
  return (
    <aside ref={ref} className="synergy-details" role="dialog" aria-label={`Verbindungen von ${node.name}`}>
      <button type="button" className="synergy-close" onClick={onClose} aria-label="Schließen">×</button>
      {node.imageUrl && <img src={node.imageUrl} alt={node.name} />}
      <Header node={node} connectivity={connectivity} />
      {groups.filter(group => group.items.length > 0).map(group => (
        <section key={group.title}>
          <h4>{group.title} ({group.items.length})</h4>
          <ul>
            {group.items.map(edge => {
              const other = edge.source === node.id ? edge.target : edge.source;
              return (
                <li key={edge.id} className={`edge-${edge.kind}`}>
                  <button type="button" onClick={() => onSelect(other)}>{names.get(other)}</button>
                  {edge.reasons.map(reason => <span key={reason.ruleId + reason.text}>{reason.text}</span>)}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </aside>
  );
}
