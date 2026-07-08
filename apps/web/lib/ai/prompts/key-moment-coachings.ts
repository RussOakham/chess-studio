import type { ModelMessage } from "ai";

import type { KeyMomentCoachingsInput } from "../schemas/key-moment-coachings-input";

/**
 * Bump when the Zod DTO shape or prompt instructions change materially
 * (stored in `keyMomentCoachingsMeta.promptVersion`).
 */
const KEY_MOMENT_COACHINGS_PROMPT_VERSION = 1;

const SYSTEM_PROMPT = `You are a concise chess coach explaining key moments from a student's game.

For EACH moment you must produce:
1. why — 1–2 short sentences: why the played move was a blunder/mistake/inaccuracy (use the given classification). Do not invent evaluations or best moves that are not in the data.
2. alternatives — 0–3 options. moveSan MUST be copied exactly from the supplied engineLines (or bestMoveSan). Never invent moves.
3. purpose — for each alternative, a brief idea (e.g. opening the centre, attacking the queen, forking queen and knight, leaving a piece hanging). Only describe ideas consistent with the given FEN and PV; if unsure, use a conservative purpose.

Rules:
- Use ONLY the facts provided. Do not contradict engine classifications or listed lines.
- Keep why ≤220 characters and each purpose ≤120 characters.
- Plain text only (no markdown headings).
- If engineLines is empty, set alternatives to [] and still write why from classification + bestMoveSan when present.
- Return JSON matching the required schema with one coaching object per input moment, in the same order.`;

function formatEvalLabel(
  evaluation:
    | { type: "cp"; value: number }
    | { type: "mate"; value: number }
    | undefined
): string {
  if (evaluation === undefined) {
    return "n/a";
  }
  if (evaluation.type === "mate") {
    if (evaluation.value > 0) {
      return `+#${String(evaluation.value)}`;
    }
    if (evaluation.value < 0) {
      return `-#${String(Math.abs(evaluation.value))}`;
    }
    return "#0";
  }
  const pawns = evaluation.value / 100;
  return pawns >= 0 ? `+${pawns.toFixed(2)}` : pawns.toFixed(2);
}

function formatUserContent(input: KeyMomentCoachingsInput): string {
  const lines: string[] = [
    "## Game context",
    "",
    `- Human played as: ${input.game.color}`,
    `- Result: ${formatResult(input.game.result)}`,
  ];

  if (input.openingNameLichess !== undefined) {
    lines.push(`- Opening: ${input.openingNameLichess}`);
  }

  lines.push("", "## Key moments (authoritative)", "");

  for (const moment of input.moments) {
    lines.push(`### Moment ${String(moment.index)}`);
    lines.push(`- Template: ${moment.template}`);
    if (moment.classification !== undefined) {
      lines.push(`- Classification: ${moment.classification}`);
    }
    if (moment.playedSan !== undefined) {
      lines.push(`- Played: ${moment.playedSan}`);
    }
    if (moment.bestMoveSan !== undefined) {
      lines.push(`- Engine best (annotation): ${moment.bestMoveSan}`);
    }
    if (moment.fenBefore !== undefined) {
      lines.push(`- FEN before: ${moment.fenBefore}`);
    }
    if (moment.evalBefore !== undefined || moment.evalAfter !== undefined) {
      lines.push(
        `- Eval (cp, white POV): before=${moment.evalBefore === undefined ? "n/a" : String(moment.evalBefore)}, after=${moment.evalAfter === undefined ? "n/a" : String(moment.evalAfter)}`
      );
    }
    if (moment.engineLines.length === 0) {
      lines.push("- Engine lines: (none — alternatives must be empty)");
    } else {
      lines.push("- Engine lines (use these SANs only):");
      for (const line of moment.engineLines) {
        const pv =
          line.pvSanPreview !== undefined && line.pvSanPreview.length > 0
            ? ` | PV: ${line.pvSanPreview}`
            : "";
        lines.push(
          `  - #${String(line.rank)} ${line.moveSan} (${formatEvalLabel(line.evaluation)})${pv}`
        );
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

function formatResult(
  result: KeyMomentCoachingsInput["game"]["result"]
): string {
  if (result === undefined) {
    return "unknown / not recorded";
  }
  switch (result) {
    case "white_wins": {
      return "White won";
    }
    case "black_wins": {
      return "Black won";
    }
    case "draw": {
      return "Draw";
    }
    default: {
      const _exhaustive: never = result;
      return _exhaustive;
    }
  }
}

/**
 * Model messages for structured coaching generation — no network I/O.
 */
function buildKeyMomentCoachingsMessages(
  input: KeyMomentCoachingsInput
): ModelMessage[] {
  return [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: formatUserContent(input) },
  ];
}

export {
  KEY_MOMENT_COACHINGS_PROMPT_VERSION,
  SYSTEM_PROMPT,
  buildKeyMomentCoachingsMessages,
};
