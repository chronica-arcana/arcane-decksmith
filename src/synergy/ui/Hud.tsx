import { useEffect, useRef, useState } from "react";
import type { BracketResult } from "../bracket";
import { scoreColor, SCORE_WEIGHTS, type ScoreBreakdown } from "../score";

/** Zählt flüssig vom angezeigten zum neuen Wert, auch wenn mitten im Lauf eine weitere Änderung kommt. */
function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    const from = shown.current;
    if (from === target) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now: number) {
      const progress = still ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
      shown.current = from + (target - from) * (1 - (1 - progress) ** 3);
      setValue(shown.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return value;
}

const percent = (value: number) => `${Math.round(value * 100)} %`;

export function ScoreDisplay({ breakdown, baseline }: { breakdown: ScoreBreakdown; baseline: number | null }) {
  const value = Math.round(useCountUp(breakdown.score));
  const delta = baseline === null ? 0 : breakdown.score - baseline;
  return (
    <div className="synergy-hud-item synergy-score" tabIndex={0} aria-label={`Synergie-Score ${breakdown.score} von 100`}>
      <strong style={{ color: scoreColor(value) }}>{value}</strong>
      <span>
        Synergie-Score
        {delta !== 0 && <em className={delta > 0 ? "up" : "down"}>{delta > 0 ? `+${delta}` : `−${-delta}`}</em>}
      </span>
      <div className="synergy-popover" role="tooltip">
        <h3>So setzt sich der Score zusammen</h3>
        <dl>
          <dt>Vernetzte Karten ({percent(breakdown.connected)})</dt><dd>+{(breakdown.connected * SCORE_WEIGHTS.connected).toFixed(1)}</dd>
          <dt>Dichte der Verbindungen ({percent(breakdown.density)})</dt><dd>+{(breakdown.density * SCORE_WEIGHTS.density).toFixed(1)}</dd>
          <dt>In geschlossenen Ketten ({percent(breakdown.chains)})</dt><dd>+{(breakdown.chains * SCORE_WEIGHTS.chains).toFixed(1)}</dd>
          <dt>Isolierte Karten ({breakdown.isolatedCount})</dt><dd>−{breakdown.isolatedPenalty.toFixed(1)}</dd>
          <dt>Konflikte</dt><dd>−{breakdown.conflictPenalty.toFixed(1)}</dd>
        </dl>
      </div>
    </div>
  );
}

export function BracketBadge({ result }: { result: BracketResult }) {
  return (
    <div className="synergy-hud-item synergy-bracket" tabIndex={0} aria-label={result.label}>
      <strong data-bracket={result.bracket}>{result.bracket}</strong>
      <span>{result.label.split(" – ")[1]}</span>
      <div className="synergy-popover" role="tooltip">
        <h3>{result.label}</h3>
        {result.reasons.length > 0 && (
          <>
            <h4>Das zieht das Deck nach oben</h4>
            <ul>
              {result.reasons.map(reason => (
                <li key={reason.text}>
                  <b>B{reason.bracket}</b> {reason.text}
                  {reason.cards.length > 0 && <small>{reason.cards.join(", ")}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {result.next.length > 0 && (
          <>
            <h4>Was braucht das Deck für das nächsthöhere Bracket?</h4>
            {result.next.length > 1 && <p>Eines davon genügt:</p>}
            <ul>{result.next.map(item => <li key={item}>{item}</li>)}</ul>
          </>
        )}
        <h4>Kennzahlen</h4>
        <dl>
          {result.facts.flatMap(fact => [<dt key={`${fact.label}-l`}>{fact.label}</dt>, <dd key={fact.label}>{fact.value}</dd>])}
        </dl>
        <p className="synergy-note">{result.note}</p>
      </div>
    </div>
  );
}
