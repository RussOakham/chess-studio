import { v } from "convex/values";

const MAX_KEY_MOMENTS = 20;
const MAX_SUGGESTIONS = 10;
const MAX_MOVE_ANNOTATIONS = 500;
const MAX_EVALUATIONS = 500;
const MAX_SUMMARY_LENGTH = 10_000;
/** LLM narrative cap (separate from rule-based `summary`). */
const MAX_AI_SUMMARY_LENGTH = 12_000;

/** Concise “why” for one key moment (structured coaching). */
const MAX_KEY_MOMENT_WHY_LENGTH = 220;
/** Purpose / idea for one engine alternative. */
const MAX_KEY_MOMENT_PURPOSE_LENGTH = 120;
/** Max MultiPV alternatives persisted per key moment. */
const MAX_KEY_MOMENT_ALTERNATIVES = 3;
/** SAN for an alternative move. */
const MAX_KEY_MOMENT_MOVE_SAN_LENGTH = 16;

function newAiSummaryClaimToken(): string {
  return globalThis.crypto.randomUUID();
}

const aiSummaryMetaValidator = v.object({
  model: v.string(),
  generatedAt: v.number(),
  promptVersion: v.optional(v.number()),
});

/** Same shape as AI summary meta; used for key-moment coachings. */
const keyMomentCoachingsMetaValidator = aiSummaryMetaValidator;

const keyMomentAlternativeValidator = v.object({
  moveSan: v.string(),
  purpose: v.string(),
});

const keyMomentCoachingValidator = v.object({
  why: v.string(),
  alternatives: v.array(keyMomentAlternativeValidator),
});

const moveAnnotationValidator = v.object({
  moveNumber: v.number(),
  type: v.union(
    v.literal("blunder"),
    v.literal("mistake"),
    v.literal("inaccuracy"),
    v.literal("good"),
    v.literal("best"),
    v.literal("book")
  ),
  bestMoveSan: v.optional(v.string()),
  bestMoveUci: v.optional(v.string()),
  bookOpeningEco: v.optional(v.string()),
  bookOpeningName: v.optional(v.string()),
});

export {
  MAX_AI_SUMMARY_LENGTH,
  MAX_EVALUATIONS,
  MAX_KEY_MOMENTS,
  MAX_KEY_MOMENT_ALTERNATIVES,
  MAX_KEY_MOMENT_MOVE_SAN_LENGTH,
  MAX_KEY_MOMENT_PURPOSE_LENGTH,
  MAX_KEY_MOMENT_WHY_LENGTH,
  MAX_MOVE_ANNOTATIONS,
  MAX_SUGGESTIONS,
  MAX_SUMMARY_LENGTH,
  aiSummaryMetaValidator,
  keyMomentAlternativeValidator,
  keyMomentCoachingValidator,
  keyMomentCoachingsMetaValidator,
  moveAnnotationValidator,
  newAiSummaryClaimToken,
};
