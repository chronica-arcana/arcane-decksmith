import { useMemo, type ReactNode } from "react";
import {
  COLOR_FILTER_OPTIONS,
  MANA_VALUE_OPTIONS,
  TYPE_ORDER,
  toggleSetValue,
  type CardFilterState
} from "../cardFilters";
import type { CardRecord } from "../types";
import Modal from "./Modal";

function Chips({ legend, options, active, onToggle }: { legend: string; options: Array<[string, string]>; active: Set<string>; onToggle: (value: string) => void }) {
  return (
    <fieldset className="filter-section">
      <legend>{legend}</legend>
      <div className="filter-chips">
        {options.map(([value, label]) => (
          <button key={value} type="button" className="chip" aria-pressed={active.has(value)} onClick={() => onToggle(value)}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Kartenfilter als Fenster über den Karten; Änderungen wirken sofort. */
export default function CardFilterDialog({ cards, filters, onChange, resultLabel, canReset, onReset, onClose, before, after }: {
  /** Karten, aus denen die Set-Auswahl gebildet wird. */
  cards: Array<Pick<CardRecord, "set" | "setName">>;
  filters: CardFilterState;
  onChange: (filters: CardFilterState) => void;
  resultLabel: string;
  canReset: boolean;
  onReset: () => void;
  onClose: () => void;
  before?: ReactNode;
  after?: ReactNode;
}) {
  const sets = useMemo(() => {
    const names = new Map(cards.map(card => [card.set.toLowerCase(), card.setName ?? card.set.toUpperCase()] as [string, string]));
    return [...names].sort((a, b) => a[1].localeCompare(b[1], "de", { sensitivity: "base" }));
  }, [cards]);
  const toggle = (key: keyof CardFilterState) => (value: string) => onChange({ ...filters, [key]: toggleSetValue(filters[key], value) });

  return (
    <Modal
      sheet
      title="Filter"
      onClose={onClose}
      footer={
        <>
          <span className="muted" role="status">{resultLabel}</span>
          <button type="button" className="secondary" disabled={!canReset} onClick={onReset}>Zurücksetzen</button>
          <button type="button" className="primary" onClick={onClose}>Fertig</button>
        </>
      }
    >
      {before}
      <Chips legend="Farbe" options={COLOR_FILTER_OPTIONS} active={filters.colors} onToggle={toggle("colors")} />
      <Chips legend="Kartentyp" options={TYPE_ORDER.map(type => [type, type])} active={filters.types} onToggle={toggle("types")} />
      <Chips legend="Mana Value" options={MANA_VALUE_OPTIONS.map(value => [value, value])} active={filters.mana} onToggle={toggle("mana")} />
      {after}
      <fieldset className="filter-section">
        <legend>Set</legend>
        <div className="filter-sets">
          {sets.map(([code, name]) => (
            <label key={code}>
              <input type="checkbox" checked={filters.sets.has(code)} onChange={() => toggle("sets")(code)} />
              <span>{name}</span>
              <small>{code.toUpperCase()}</small>
            </label>
          ))}
        </div>
      </fieldset>
    </Modal>
  );
}
