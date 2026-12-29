import type { SimDiff } from "./simulation";

export type ExportFormat = "text" | "markdown" | "csv";

export interface ExportInput {
  deckName: string;
  diff: SimDiff;
  scoreBefore: number;
  scoreAfter: number;
  /** `null`, wenn das Format keine Brackets kennt. */
  bracketBefore: string | null;
  bracketAfter: string | null;
}

export const EXPORT_FILES: Record<ExportFormat, { extension: string; mime: string; label: string }> = {
  text: { extension: "txt", mime: "text/plain;charset=utf-8", label: "Text" },
  markdown: { extension: "md", mime: "text/markdown;charset=utf-8", label: "Markdown" },
  csv: { extension: "csv", mime: "text/csv;charset=utf-8", label: "CSV" }
};

export function scoreChange(before: number, after: number): string {
  const delta = after - before;
  return `${before} → ${after} (${delta > 0 ? "+" : delta < 0 ? "−" : "±"}${Math.abs(delta)})`;
}

const bracketChange = ({ bracketBefore, bracketAfter }: ExportInput) =>
  bracketBefore === bracketAfter ? `${bracketAfter} (unverändert)` : `${bracketBefore} → ${bracketAfter}`;

/** Erzeugt den Änderungsbericht des Simulationsmodus. */
export function exportDiff(input: ExportInput, format: ExportFormat): string {
  const { deckName, diff } = input;
  const owned = (item: SimDiff["added"][number]) => (item.isOwned ? "" : " (nicht im Besitz)");

  if (format === "csv") {
    const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
    const rows: Array<Array<string | number>> = [
      ["Aktion", "Anzahl", "Karte", "Ersetzt durch", "Im Besitz"],
      ...diff.added.map(item => ["Hinzugefügt", item.count, item.name, "", item.isOwned ? "ja" : "nein"]),
      ...diff.removed.map(item => ["Entfernt", item.count, item.name, "", ""]),
      ...diff.swaps.map(swap => ["Tausch", 1, swap.from, swap.to, ""]),
      ["Kompatibilität", "", scoreChange(input.scoreBefore, input.scoreAfter), "", ""],
      ...(input.bracketAfter ? [["Bracket", "", bracketChange(input), "", ""]] : [])
    ];
    // BOM, damit Excel Umlaute richtig anzeigt
    return `\uFEFF${rows.map(row => row.map(cell).join(",")).join("\r\n")}`;
  }

  const markdown = format === "markdown";
  const heading = (text: string) => (markdown ? `## ${text}` : `${text}:`);
  const section = (title: string, lines: string[]) => (lines.length > 0 ? [heading(title), ...lines, ""] : []);
  const bullet = (sign: string, text: string) => (markdown ? `- **${sign}** ${text}` : `${sign} ${text}`);
  return [
    markdown ? `# Simulation: ${deckName}` : `Simulation: ${deckName}`,
    "",
    markdown ? `**Kompatibilität:** ${scoreChange(input.scoreBefore, input.scoreAfter)}` : `Kompatibilität: ${scoreChange(input.scoreBefore, input.scoreAfter)}`,
    ...(input.bracketAfter ? [markdown ? `\n**Bracket:** ${bracketChange(input)}` : `Bracket: ${bracketChange(input)}`] : []),
    "",
    ...section("Hinzugefügt (+)", diff.added.map(item => bullet("+", `${item.count} ${item.name}${owned(item)}`))),
    ...section("Entfernt (−)", diff.removed.map(item => bullet("−", `${item.count} ${item.name}`))),
    ...section("Direkte Tausch-Paare", diff.swaps.map(swap => `${markdown ? "- " : ""}${swap.from} -> ${swap.to}`))
  ].join("\n").trim();
}
