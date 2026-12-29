import { useEffect, useRef, useState } from "react";
import type { BracketResult } from "../bracket";
import { reportRows, smoothChange, weakestPoint } from "../goldfishReport";
import { scoreColor, SCORE_WEIGHTS, type ScoreBreakdown } from "../score";
import type { GoldfishState } from "../useGoldfish";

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
    <div className="synergy-hud-item synergy-score" tabIndex={0} aria-label={`Kompatibilität ${breakdown.score} von 100`}>
      <strong style={{ color: scoreColor(value) }}>{value}</strong>
      <span>
        Kompatibilität
        {delta !== 0 && <em className={delta > 0 ? "up" : "down"}>{delta > 0 ? `+${delta}` : `−${-delta}`}</em>}
      </span>
      <div className="synergy-popover" role="tooltip">
        <h3>{breakdown.plan.length > 0 ? "Erkannter Deckplan" : "Kein klarer Deckplan erkannt"}</h3>
        {breakdown.plan.length > 0 && (
          <ul>
            {breakdown.plan.map(theme => (
              <li key={theme.id}>
                <b>{theme.label}</b>: {theme.cards.length} Karten
                <small>{theme.sources} Auslöser, {theme.payoffs} Belohnungen</small>
              </li>
            ))}
          </ul>
        )}
        {breakdown.hint && breakdown.plan.length > 0 && <p className="synergy-warning">{breakdown.hint}</p>}
        <h4>So setzt sich die Kompatibilität zusammen</h4>
        <dl>
          <dt>Stärke des Deckplans ({percent(breakdown.strength)})</dt><dd>+{(breakdown.strength * SCORE_WEIGHTS.plan).toFixed(1)}</dd>
          <dt>Eingebundene Karten ({percent(breakdown.embedded)})</dt><dd>+{(breakdown.embedded * SCORE_WEIGHTS.embedded).toFixed(1)}</dd>
          <dt>Auslöser und Belohnungen im Gleichgewicht ({percent(breakdown.interplay)})</dt><dd>+{(breakdown.interplay * SCORE_WEIGHTS.interplay).toFixed(1)}</dd>
          <dt>Konflikte</dt><dd>−{breakdown.conflictPenalty.toFixed(1)}</dd>
        </dl>
        <h4>Grundversorgung (Richtwert)</h4>
        <dl>
          {breakdown.supply.flatMap(group => [<dt key={`${group.id}-l`}>{group.label}</dt>, <dd key={group.id}>{group.count} ({group.target})</dd>])}
        </dl>
        {breakdown.outside.length > 0 && (
          <>
            <h4>Ohne Beitrag zum Plan ({breakdown.outside.length})</h4>
            <p><small>{breakdown.outside.join(", ")}</small></p>
          </>
        )}
        <p className="synergy-note">Die Kompatibilität misst, wie viele Karten am selben Plan arbeiten, nicht die Spielstärke. Ein offizielles Commander-Precon liegt meist zwischen 35 und 70. Grundversorgung ohne Synergie zählt bis zum Richtwert weder dafür noch dagegen.</p>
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

/** Tempo und Konstanz: Anteil der Testspiele, in denen das Deck rund läuft. `baseline` nur im Simulationsmodus. */
export function TempoBadge({ state, baseline }: { state: GoldfishState; baseline: GoldfishState | null }) {
  const { result, status } = state;
  const settled = status === "ready" && baseline?.status === "ready";
  const delta = settled ? smoothChange(baseline.result, result) : 0;
  const weak = result ? weakestPoint(result) : "";
  const value = result ? `${Math.round(result.smooth * 100)} %` : status === "pending" ? "…" : "–";
  return (
    <div className={`synergy-hud-item synergy-tempo${status === "pending" ? " pending" : ""}`} tabIndex={0} aria-busy={status === "pending"} aria-label={result ? `Spielbarkeit: ${value} der Testspiele laufen rund` : "Spielbarkeit"}>
      <strong>{value}</strong>
      <span>
        Spielbarkeit
        {delta !== 0 && <em className={delta > 0 ? "up" : "down"}>{delta > 0 ? `+${delta}` : `−${-delta}`}</em>}
      </span>
      <div className="synergy-popover" role="tooltip">
        {result ? (
          <>
            <h3>In {value} der Testspiele läuft dein Deck rund</h3>
            {weak ? <p className="synergy-warning">{weak}</p> : <p>Keine auffällige Schwäche beim Start.</p>}
            {settled && delta === 0 && result !== baseline.result && <p>Gegenüber dem Original kein klarer Unterschied.</p>}
            <table>
              <thead><tr><th scope="col">Einzelwerte</th><th scope="col">Dein Deck</th><th scope="col">Precons</th></tr></thead>
              <tbody>{reportRows(result).map(row => <tr key={row.id}><th scope="row">{row.label}</th><td>{row.value}</td><td>{row.precons}</td></tr>)}</tbody>
            </table>
            <p className="synergy-note">{result.games.toLocaleString("de-DE")} Testspiele über 7 Züge ohne Gegner. Rund heißt: höchstens ein Mulligan, 4 Mana in Zug 5, bis dahin kein Farbproblem und höchstens ein Zug ohne Aktion. Das ist keine Siegchance, denn Gegner und ihre Antworten fehlen. Bei den meisten Precons läuft es in 41 bis 78 % der Spiele rund.</p>
          </>
        ) : status === "pending" ? <p>Testspiele laufen …</p> : status === "failed" ? <p>Die Testspiele konnten in diesem Browser nicht berechnet werden.</p> : (
          <p>Dieses Deck lässt sich noch nicht durchspielen. Nötig sind mindestens 60 Karten mit Ländern und für fast alle Karten der Regeltext.</p>
        )}
      </div>
    </div>
  );
}
