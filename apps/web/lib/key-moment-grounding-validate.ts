import { Chess } from "chess.js";

/** Match analysis templates like `Move 12: e5 was a blunder; best was d5.` */
const MOVE_NUMBER_RE = /^Move\s+(\d+)\s*:/i;

type KeyMomentSeverity = "blunder" | "mistake" | "inaccuracy";

interface ParsedKeyMoment {
  moveNumber: number | null;
  severity: KeyMomentSeverity | null;
}

/**
 * Parse half-move number and severity keywords from a templated key-moment string.
 * Convex-safe (no path aliases) so actions can share this with the web client.
 */
function parseKeyMomentTemplate(template: string): ParsedKeyMoment {
  const moveMatch = MOVE_NUMBER_RE.exec(template);
  const moveNumber =
    moveMatch?.[1] !== undefined ? Number.parseInt(moveMatch[1], 10) : null;
  const lower = template.toLowerCase();
  let severity: KeyMomentSeverity | null = null;
  if (lower.includes("blunder")) {
    severity = "blunder";
  } else if (lower.includes("mistake")) {
    severity = "mistake";
  } else if (lower.includes("inaccura")) {
    severity = "inaccuracy";
  }
  return {
    moveNumber:
      moveNumber !== null && Number.isFinite(moveNumber) ? moveNumber : null,
    severity,
  };
}

interface GroundingMoveLike {
  moveNumber: number;
  moveSan: string;
  fenBefore: string;
}

interface GroundingRowForValidation {
  template: string;
  playedSan?: string;
  bestMoveSan?: string;
  fenBefore?: string;
  engineLines: { moveSan: string }[];
}

/**
 * True when `san` is a legal move from `fen` (chess.js SAN, including +/#).
 */
function isLegalSanFromFen(fen: string, san: string): boolean {
  const trimmed = san.trim();
  if (trimmed.length === 0) {
    return false;
  }
  try {
    const chess = new Chess();
    chess.load(fen);
    return chess.move(trimmed) !== null;
  } catch {
    return false;
  }
}

/**
 * Reject client grounding that does not match owned moves or invents illegal SANs.
 * Throws with a user-facing message when validation fails.
 */
function assertKeyMomentGroundingMatchesMoves(
  grounding: GroundingRowForValidation[],
  moves: GroundingMoveLike[]
): void {
  const byMoveNumber = new Map<number, GroundingMoveLike>();
  for (const move of moves) {
    byMoveNumber.set(move.moveNumber, move);
  }

  for (const row of grounding) {
    const { moveNumber } = parseKeyMomentTemplate(row.template);
    const move = moveNumber === null ? undefined : byMoveNumber.get(moveNumber);

    if (row.fenBefore !== undefined || row.playedSan !== undefined) {
      if (move === undefined) {
        throw new Error(
          "Grounding references a move that is not in this game. Refresh and try again."
        );
      }
      if (row.fenBefore !== undefined && row.fenBefore !== move.fenBefore) {
        throw new Error(
          "Grounding FEN does not match stored moves. Refresh and try again."
        );
      }
      if (row.playedSan !== undefined && row.playedSan !== move.moveSan) {
        throw new Error(
          "Grounding played move does not match stored moves. Refresh and try again."
        );
      }
    }

    if (row.bestMoveSan !== undefined) {
      const fenForBest = row.fenBefore ?? move?.fenBefore;
      if (fenForBest === undefined) {
        throw new Error(
          "bestMoveSan requires a known position. Refresh and try again."
        );
      }
      if (!isLegalSanFromFen(fenForBest, row.bestMoveSan)) {
        throw new Error(
          `bestMoveSan ${row.bestMoveSan} is not legal from the moment position.`
        );
      }
    }

    if (row.engineLines.length === 0) {
      continue;
    }
    if (row.fenBefore === undefined) {
      throw new Error("Engine lines require a position (fenBefore).");
    }
    for (const line of row.engineLines) {
      if (!isLegalSanFromFen(row.fenBefore, line.moveSan)) {
        throw new Error(
          `Engine line ${line.moveSan} is not legal from the moment position.`
        );
      }
    }
  }
}

export {
  assertKeyMomentGroundingMatchesMoves,
  isLegalSanFromFen,
  parseKeyMomentTemplate,
  type KeyMomentSeverity,
  type ParsedKeyMoment,
};
