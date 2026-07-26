/**
 * Shared defaults for AI-assisted features (game summary, key-moment coaching, etc.).
 * Convex actions and route handlers should read these; keep API keys out of this file.
 *
 * Model strings use Vercel AI Gateway form `provider/model` when using the gateway.
 */

/** Env override: `AI_GAME_SUMMARY_MODEL` (set in Convex + Vercel for actions). */
const DEFAULT_AI_SUMMARY_MODEL = "openai/gpt-4o-mini";

function getAiSummaryModelId(): string {
  return process.env.AI_GAME_SUMMARY_MODEL ?? DEFAULT_AI_SUMMARY_MODEL;
}

/**
 * Env override: `AI_KEY_MOMENTS_MODEL`. Falls back to the game-summary model.
 */
function getKeyMomentsModelId(): string {
  return (
    process.env.AI_KEY_MOMENTS_MODEL ??
    process.env.AI_GAME_SUMMARY_MODEL ??
    DEFAULT_AI_SUMMARY_MODEL
  );
}

/** Wall-clock budget for a single generate call (Convex actions also have platform limits). */
const AI_GENERATE_TIMEOUT_MS = 60_000;

/** Max completion tokens for narrative summaries (tune per model). */
const AI_SUMMARY_MAX_OUTPUT_TOKENS = 2048;

/**
 * Batch structured coaching for ≤20 key moments (why + alternatives + purpose).
 * Keep below summary budget — fields are capped server-side.
 */
const AI_KEY_MOMENTS_MAX_OUTPUT_TOKENS = 1600;

/** Minimum milliseconds between AI summary generations per game (after a prior success). */
const AI_SUMMARY_COOLDOWN_MS = 5 * 60 * 1000;

/** Same cooldown posture for key-moment coaching generations. */
const AI_KEY_MOMENTS_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * If `aiSummaryGenerationStartedAt` is older than this, treat the lock as stale
 * (e.g. crashed action) and allow a new claim.
 */
const AI_SUMMARY_GENERATION_LOCK_MS = 2 * 60 * 1000;

/** Stale lock window for key-moment coaching generation. */
const AI_KEY_MOMENTS_GENERATION_LOCK_MS = 2 * 60 * 1000;

/** Client MultiPV depth when gathering alternatives for key-moment coaching. */
const KEY_MOMENT_MULTIPV_DEPTH = 12;

/** Number of engine lines to gather per key-moment FEN. */
const KEY_MOMENT_MULTIPV_COUNT = 3;

/**
 * True when a prior successful key-moment coaching generation is still within cooldown.
 */
function isKeyMomentCoachingOnCooldown(
  generatedAt: number | undefined,
  nowMs: number,
  cooldownMs: number = AI_KEY_MOMENTS_COOLDOWN_MS
): boolean {
  if (generatedAt === undefined) {
    return false;
  }
  return nowMs - generatedAt < cooldownMs;
}

export { GAME_SUMMARY_PROMPT_VERSION } from "./prompts/game-summary";
export { KEY_MOMENT_COACHINGS_PROMPT_VERSION } from "./prompts/key-moment-coachings";

export {
  AI_GENERATE_TIMEOUT_MS,
  AI_KEY_MOMENTS_COOLDOWN_MS,
  AI_KEY_MOMENTS_GENERATION_LOCK_MS,
  AI_KEY_MOMENTS_MAX_OUTPUT_TOKENS,
  AI_SUMMARY_COOLDOWN_MS,
  AI_SUMMARY_GENERATION_LOCK_MS,
  AI_SUMMARY_MAX_OUTPUT_TOKENS,
  DEFAULT_AI_SUMMARY_MODEL,
  KEY_MOMENT_MULTIPV_COUNT,
  KEY_MOMENT_MULTIPV_DEPTH,
  getAiSummaryModelId,
  getKeyMomentsModelId,
  isKeyMomentCoachingOnCooldown,
};
