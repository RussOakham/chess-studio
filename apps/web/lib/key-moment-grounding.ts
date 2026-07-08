import { uciPvToSanPrefix } from "@/lib/engine-lines-display";
import type { EngineLine } from "@repo/chess";
import { Chess } from "chess.js";

/** Match analysis templates like `Move 12: e5 was a blunder; best was d5.` */
const MOVE_NUMBER_RE = /^Move\s+(\d+)\s*:/i;

type KeyMomentSeverity = "blunder" | "mistake" | "inaccuracy";

interface MoveLike {
  moveNumber: number;
  moveSan: string;
  fenBefore: string;
}

interface AnnotationLike {
  moveNumber: number;
  type: string;
  bestMoveSan?: string;
}

interface ParsedKeyMoment {
  moveNumber: number | null;
  severity: KeyMomentSeverity | null;
}

/**
 * Parse half-move number and severity keywords from a templated key-moment string.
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

/**
 * URL / mid-review `?move=` value after the key-moment ply.
 * In this app `moveNumber` is a 1-based half-move index and matches `replayIndex`
 * after that ply (`currentMoveIndex = replayIndex - 1`).
 */
function keyMomentToReplayIndex(
  template: string,
  moves: MoveLike[]
): number | null {
  const { moveNumber } = parseKeyMomentTemplate(template);
  if (moveNumber === null) {
    return null;
  }
  const exists = moves.some((move) => move.moveNumber === moveNumber);
  return exists ? moveNumber : null;
}

interface KeyMomentCoachingLike {
  why: string;
  alternatives: { moveSan: string; purpose: string }[];
}

/**
 * Find stored coaching for the ply currently shown in mid-review (`currentMove.moveNumber`).
 */
function findKeyMomentCoachingForMove(args: {
  moveNumber: number;
  keyMoments?: string[];
  coachings?: KeyMomentCoachingLike[];
}): {
  template: string;
  coaching: KeyMomentCoachingLike;
  index: number;
} | null {
  const keyMoments = args.keyMoments ?? [];
  const coachings = args.coachings ?? [];
  if (keyMoments.length === 0 || coachings.length !== keyMoments.length) {
    return null;
  }
  for (let index = 0; index < keyMoments.length; index++) {
    const template = keyMoments[index];
    if (template === undefined) {
      continue;
    }
    const parsed = parseKeyMomentTemplate(template);
    if (parsed.moveNumber !== args.moveNumber) {
      continue;
    }
    const coaching = coachings[index];
    if (coaching === undefined) {
      return null;
    }
    return { template, coaching, index };
  }
  return null;
}

function uciFirstMoveToSan(fen: string, movesUci: string[]): string | null {
  const first = movesUci[0];
  if (first === undefined || first.length < 4) {
    return null;
  }
  try {
    const chess = new Chess();
    chess.load(fen);
    const from = first.slice(0, 2);
    const to = first.slice(2, 4);
    const promotionChar = first.length > 4 ? first[4] : undefined;
    const played = chess.move({
      from,
      to,
      promotion:
        promotionChar === "q" ||
        promotionChar === "r" ||
        promotionChar === "b" ||
        promotionChar === "n"
          ? promotionChar
          : undefined,
    });
    return played?.san ?? null;
  } catch {
    return null;
  }
}

interface GroundedEngineLine {
  rank: number;
  moveSan: string;
  evaluation?: EngineLine["evaluation"];
  pvSanPreview?: string;
}

/**
 * Map MultiPV {@link EngineLine} rows to SAN + short PV preview for the LLM DTO.
 */
function engineLinesToGrounding(
  fen: string,
  lines: EngineLine[]
): GroundedEngineLine[] {
  const grounded: GroundedEngineLine[] = [];
  for (const line of lines) {
    const moveSan = uciFirstMoveToSan(fen, line.movesUci);
    if (moveSan === null) {
      continue;
    }
    const pvSanPreview = uciPvToSanPrefix(fen, line.movesUci, 4);
    grounded.push({
      rank: line.multipv,
      moveSan,
      evaluation: line.evaluation,
      ...(pvSanPreview.length > 0 ? { pvSanPreview } : {}),
    });
    if (grounded.length >= 3) {
      break;
    }
  }
  return grounded;
}

interface MomentGroundingRow {
  index: number;
  template: string;
  classification?: KeyMomentSeverity;
  playedSan?: string;
  bestMoveSan?: string;
  fenBefore?: string;
  evalBefore?: number;
  evalAfter?: number;
  engineLines: GroundedEngineLine[];
  skippedAlternatives: boolean;
}

/**
 * Resolve static grounding fields (FEN, classification, played SAN) without running Stockfish.
 */
function resolveKeyMomentStaticGrounding(args: {
  keyMoments: string[];
  moves: MoveLike[];
  moveAnnotations?: AnnotationLike[];
  evaluations?: number[];
}): Omit<MomentGroundingRow, "engineLines" | "skippedAlternatives">[] {
  const annotationByMove = new Map<number, AnnotationLike>();
  for (const annotation of args.moveAnnotations ?? []) {
    annotationByMove.set(annotation.moveNumber, annotation);
  }

  return args.keyMoments.map((template, index) => {
    const parsed = parseKeyMomentTemplate(template);
    const move =
      parsed.moveNumber === null
        ? undefined
        : args.moves.find((row) => row.moveNumber === parsed.moveNumber);
    const annotation =
      parsed.moveNumber === null
        ? undefined
        : annotationByMove.get(parsed.moveNumber);

    let classification = parsed.severity ?? undefined;
    if (
      classification === undefined &&
      (annotation?.type === "blunder" ||
        annotation?.type === "mistake" ||
        annotation?.type === "inaccuracy")
    ) {
      classification = annotation.type;
    }

    // `evaluations[i]` is the score after half-move `i + 1` (0-based).
    const evalAfter =
      parsed.moveNumber !== null && args.evaluations !== undefined
        ? args.evaluations[parsed.moveNumber - 1]
        : undefined;
    const evalBefore =
      parsed.moveNumber !== null &&
      parsed.moveNumber > 1 &&
      args.evaluations !== undefined
        ? args.evaluations[parsed.moveNumber - 2]
        : undefined;

    return {
      index,
      template,
      ...(classification !== undefined ? { classification } : {}),
      ...(move !== undefined
        ? { playedSan: move.moveSan, fenBefore: move.fenBefore }
        : {}),
      ...(annotation?.bestMoveSan !== undefined
        ? { bestMoveSan: annotation.bestMoveSan }
        : {}),
      ...(evalBefore !== undefined ? { evalBefore } : {}),
      ...(evalAfter !== undefined ? { evalAfter } : {}),
    };
  });
}

/**
 * Sequentially gather MultiPV lines for each moment that has `fenBefore`.
 * Failures set `skippedAlternatives` and empty `engineLines` so why-only coaching can proceed.
 */
async function gatherKeyMomentEngineLines(args: {
  staticRows: Omit<MomentGroundingRow, "engineLines" | "skippedAlternatives">[];
  getEngineLines: (
    fen: string,
    opts?: { depth?: number; multipv?: number }
  ) => Promise<EngineLine[] | null>;
  depth: number;
  multipv: number;
  onProgress?: (completed: number, total: number) => void;
}): Promise<MomentGroundingRow[]> {
  const total = args.staticRows.length;
  const rows: MomentGroundingRow[] = [];

  for (let i = 0; i < args.staticRows.length; i++) {
    const row = args.staticRows[i];
    if (row === undefined) {
      continue;
    }
    if (row.fenBefore === undefined) {
      rows.push({
        ...row,
        engineLines: [],
        skippedAlternatives: true,
      });
      args.onProgress?.(i + 1, total);
      continue;
    }

    try {
      const lines = await args.getEngineLines(row.fenBefore, {
        depth: args.depth,
        multipv: args.multipv,
      });
      if (lines === null) {
        rows.push({
          ...row,
          engineLines: [],
          skippedAlternatives: true,
        });
      } else {
        rows.push({
          ...row,
          engineLines: engineLinesToGrounding(row.fenBefore, lines),
          skippedAlternatives: false,
        });
      }
    } catch {
      rows.push({
        ...row,
        engineLines: [],
        skippedAlternatives: true,
      });
    }
    args.onProgress?.(i + 1, total);
  }

  return rows;
}

export {
  engineLinesToGrounding,
  findKeyMomentCoachingForMove,
  gatherKeyMomentEngineLines,
  keyMomentToReplayIndex,
  parseKeyMomentTemplate,
  resolveKeyMomentStaticGrounding,
  type GroundedEngineLine,
  type KeyMomentCoachingLike,
  type MomentGroundingRow,
};
