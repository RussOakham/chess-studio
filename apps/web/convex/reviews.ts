import { v } from "convex/values";

/**
 * Convex queries and mutations for game reviews (post-game analysis).
 * Auth: caller must own the game (ownedGame* wrappers). Only completed games can have reviews saved.
 */
import {
  AI_KEY_MOMENTS_COOLDOWN_MS,
  AI_KEY_MOMENTS_GENERATION_LOCK_MS,
  AI_SUMMARY_COOLDOWN_MS,
  AI_SUMMARY_GENERATION_LOCK_MS,
} from "../lib/ai/config";
import { internalMutation } from "./_generated/server";
import { ownedGameMutation, ownedGameQuery } from "./lib/authed_functions";
import {
  aiSummaryMetaValidator,
  keyMomentCoachingValidator,
  keyMomentCoachingsMetaValidator,
  MAX_AI_SUMMARY_LENGTH,
  MAX_EVALUATIONS,
  MAX_KEY_MOMENTS,
  MAX_KEY_MOMENT_ALTERNATIVES,
  MAX_KEY_MOMENT_MOVE_SAN_LENGTH,
  MAX_KEY_MOMENT_PURPOSE_LENGTH,
  MAX_KEY_MOMENT_WHY_LENGTH,
  MAX_MOVE_ANNOTATIONS,
  MAX_SUMMARY_LENGTH,
  MAX_SUGGESTIONS,
  moveAnnotationValidator,
  newAiSummaryClaimToken,
} from "./lib/review_validators";
import { saveReviewInternal } from "./lib/save_review_internal";

const getByGameId = ownedGameQuery({
  args: {},
  returns: v.union(
    v.object({
      _id: v.id("game_reviews"),
      _creationTime: v.number(),
      gameId: v.id("games"),
      summary: v.string(),
      evaluations: v.optional(v.array(v.number())),
      keyMoments: v.optional(v.array(v.string())),
      suggestions: v.optional(v.array(v.string())),
      openingNameLichess: v.optional(v.string()),
      moveAnnotations: v.optional(v.array(moveAnnotationValidator)),
      aiSummary: v.optional(v.string()),
      aiSummaryMeta: v.optional(aiSummaryMetaValidator),
      aiSummaryGenerationStartedAt: v.optional(v.number()),
      aiSummaryGenerationClaim: v.optional(v.string()),
      keyMomentCoachings: v.optional(v.array(keyMomentCoachingValidator)),
      keyMomentCoachingsMeta: v.optional(keyMomentCoachingsMetaValidator),
      keyMomentCoachingsGenerationStartedAt: v.optional(v.number()),
      keyMomentCoachingsGenerationClaim: v.optional(v.string()),
      createdAt: v.number(),
    }),
    v.null()
  ),
  handler: async ({ db }, args) => {
    const review = await db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();
    return review;
  },
});

const save = ownedGameMutation({
  args: {
    summary: v.string(),
    evaluations: v.optional(v.array(v.number())),
    keyMoments: v.optional(v.array(v.string())),
    suggestions: v.optional(v.array(v.string())),
    moveAnnotations: v.optional(v.array(moveAnnotationValidator)),
    openingNameLichess: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.id("game_reviews"),
  handler: async (ctx, args) => {
    if (ctx.game.status !== "completed") {
      throw new Error("Only completed games can be analyzed");
    }

    const summaryTrimmed = args.summary.trim();
    if (summaryTrimmed.length === 0) {
      throw new Error("Summary is required");
    }
    if (summaryTrimmed.length > MAX_SUMMARY_LENGTH) {
      throw new Error(
        `Summary must be ${MAX_SUMMARY_LENGTH} characters or less`
      );
    }

    const evaluations = (args.evaluations ?? []).slice(0, MAX_EVALUATIONS);
    const keyMoments = (args.keyMoments ?? []).slice(0, MAX_KEY_MOMENTS);
    const suggestions = (args.suggestions ?? []).slice(0, MAX_SUGGESTIONS);
    const moveAnnotations = (args.moveAnnotations ?? []).slice(
      0,
      MAX_MOVE_ANNOTATIONS
    );

    let openingNameLichess: string | null | undefined = undefined;
    if (args.openingNameLichess === null) {
      openingNameLichess = null;
    } else if (args.openingNameLichess !== undefined) {
      const trimmed = args.openingNameLichess.trim();
      openingNameLichess = trimmed === "" ? null : trimmed;
    }

    return await saveReviewInternal(ctx, args.gameId, {
      summary: summaryTrimmed,
      evaluations,
      keyMoments,
      suggestions,
      moveAnnotations,
      openingNameLichess,
    });
  },
});

/**
 * Atomically claims the right to run LLM generation (cooldown + in-flight lock).
 * Called from `ai_game_summary` action before `generateGameSummary`.
 */
const claimAiSummaryGeneration = internalMutation({
  args: {
    gameId: v.id("games"),
    callerUserId: v.string(),
  },
  returns: v.object({ claim: v.string() }),
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (game === null) {
      throw new Error("Game not found");
    }
    if (game.userId !== args.callerUserId) {
      throw new Error("You do not have access to this game");
    }

    const existing = await ctx.db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();

    if (existing === null) {
      throw new Error("No review for this game; run analysis first");
    }

    const generatedAt = existing.aiSummaryMeta?.generatedAt;
    if (generatedAt !== undefined) {
      const elapsed = Date.now() - generatedAt;
      if (elapsed < AI_SUMMARY_COOLDOWN_MS) {
        throw new Error(
          "AI summary was generated recently. Try again in a few minutes."
        );
      }
    }

    const startedAt = existing.aiSummaryGenerationStartedAt;
    if (startedAt !== undefined) {
      const lockAge = Date.now() - startedAt;
      if (lockAge < AI_SUMMARY_GENERATION_LOCK_MS) {
        throw new Error(
          "A summary is already being generated. Please wait a moment."
        );
      }
    }

    const claim = newAiSummaryClaimToken();
    await ctx.db.patch(existing._id, {
      aiSummaryGenerationStartedAt: Date.now(),
      aiSummaryGenerationClaim: claim,
    });
    return { claim };
  },
});

/** Clears in-flight lock after a failed generation (action error before patch). */
const releaseAiSummaryGeneration = internalMutation({
  args: {
    gameId: v.id("games"),
    callerUserId: v.string(),
    claim: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (game === null) {
      return null;
    }
    if (game.userId !== args.callerUserId) {
      return null;
    }
    const existing = await ctx.db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();
    if (existing === null) {
      return null;
    }
    if (existing.aiSummaryGenerationClaim !== args.claim) {
      return null;
    }
    await ctx.db.patch(existing._id, {
      aiSummaryGenerationStartedAt: undefined,
      aiSummaryGenerationClaim: undefined,
    });
    return null;
  },
});

/**
 * Server-only: called from Convex actions after LLM generation. Do not expose to clients.
 */
const patchAiSummary = internalMutation({
  args: {
    gameId: v.id("games"),
    /** Must match the owning user; internal callers must pass the authenticated subject. */
    callerUserId: v.string(),
    /** Must match `aiSummaryGenerationClaim` from the active `claimAiSummaryGeneration` call. */
    claim: v.string(),
    aiSummary: v.string(),
    aiSummaryMeta: aiSummaryMetaValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (game === null) {
      throw new Error("Game not found");
    }
    if (game.userId !== args.callerUserId) {
      throw new Error("You do not have access to this game");
    }

    const trimmed = args.aiSummary.trim();
    if (trimmed.length === 0) {
      throw new Error("aiSummary is required");
    }
    if (trimmed.length > MAX_AI_SUMMARY_LENGTH) {
      throw new Error(
        `AI summary must be ${String(MAX_AI_SUMMARY_LENGTH)} characters or less`
      );
    }

    const existing = await ctx.db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();

    if (existing === null) {
      throw new Error("No review for this game; run analysis first");
    }

    if (existing.aiSummaryGenerationClaim !== args.claim) {
      throw new Error(
        "AI summary generation lock is no longer valid; a newer run may have started."
      );
    }

    await ctx.db.patch(existing._id, {
      aiSummary: trimmed,
      aiSummaryMeta: args.aiSummaryMeta,
      aiSummaryGenerationStartedAt: undefined,
      aiSummaryGenerationClaim: undefined,
    });
    return null;
  },
});

/**
 * Atomically claims the right to run key-moment coaching generation.
 */
const claimKeyMomentCoachingsGeneration = internalMutation({
  args: {
    gameId: v.id("games"),
    callerUserId: v.string(),
  },
  returns: v.object({ claim: v.string() }),
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (game === null) {
      throw new Error("Game not found");
    }
    if (game.userId !== args.callerUserId) {
      throw new Error("You do not have access to this game");
    }

    const existing = await ctx.db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();

    if (existing === null) {
      throw new Error("No review for this game; run analysis first");
    }

    const keyMoments = existing.keyMoments ?? [];
    if (keyMoments.length === 0) {
      throw new Error("No key moments to coach; re-run analysis first");
    }

    const generatedAt = existing.keyMomentCoachingsMeta?.generatedAt;
    if (generatedAt !== undefined) {
      const elapsed = Date.now() - generatedAt;
      if (elapsed < AI_KEY_MOMENTS_COOLDOWN_MS) {
        throw new Error(
          "Key-moment coaching was generated recently. Try again in a few minutes."
        );
      }
    }

    const startedAt = existing.keyMomentCoachingsGenerationStartedAt;
    if (startedAt !== undefined) {
      const lockAge = Date.now() - startedAt;
      if (lockAge < AI_KEY_MOMENTS_GENERATION_LOCK_MS) {
        throw new Error(
          "Key-moment coaching is already being generated. Please wait a moment."
        );
      }
    }

    const claim = newAiSummaryClaimToken();
    await ctx.db.patch(existing._id, {
      keyMomentCoachingsGenerationStartedAt: Date.now(),
      keyMomentCoachingsGenerationClaim: claim,
    });
    return { claim };
  },
});

const releaseKeyMomentCoachingsGeneration = internalMutation({
  args: {
    gameId: v.id("games"),
    callerUserId: v.string(),
    claim: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (game === null) {
      return null;
    }
    if (game.userId !== args.callerUserId) {
      return null;
    }
    const existing = await ctx.db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();
    if (existing === null) {
      return null;
    }
    if (existing.keyMomentCoachingsGenerationClaim !== args.claim) {
      return null;
    }
    await ctx.db.patch(existing._id, {
      keyMomentCoachingsGenerationStartedAt: undefined,
      keyMomentCoachingsGenerationClaim: undefined,
    });
    return null;
  },
});

const patchKeyMomentCoachings = internalMutation({
  args: {
    gameId: v.id("games"),
    callerUserId: v.string(),
    claim: v.string(),
    keyMomentCoachings: v.array(keyMomentCoachingValidator),
    keyMomentCoachingsMeta: keyMomentCoachingsMetaValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const game = await ctx.db.get(args.gameId);
    if (game === null) {
      throw new Error("Game not found");
    }
    if (game.userId !== args.callerUserId) {
      throw new Error("You do not have access to this game");
    }

    const existing = await ctx.db
      .query("game_reviews")
      .withIndex("by_gameId", (indexQuery) =>
        indexQuery.eq("gameId", args.gameId)
      )
      .unique();

    if (existing === null) {
      throw new Error("No review for this game; run analysis first");
    }

    if (existing.keyMomentCoachingsGenerationClaim !== args.claim) {
      throw new Error(
        "Key-moment coaching lock is no longer valid; a newer run may have started."
      );
    }

    const keyMoments = existing.keyMoments ?? [];
    if (args.keyMomentCoachings.length !== keyMoments.length) {
      throw new Error(
        `Coaching count must match key moments (${String(keyMoments.length)})`
      );
    }
    if (args.keyMomentCoachings.length > MAX_KEY_MOMENTS) {
      throw new Error(`At most ${String(MAX_KEY_MOMENTS)} coachings allowed`);
    }

    for (const coaching of args.keyMomentCoachings) {
      const why = coaching.why.trim();
      if (why.length === 0) {
        throw new Error("Each coaching why is required");
      }
      if (why.length > MAX_KEY_MOMENT_WHY_LENGTH) {
        throw new Error(
          `Coaching why must be ${String(MAX_KEY_MOMENT_WHY_LENGTH)} characters or less`
        );
      }
      if (coaching.alternatives.length > MAX_KEY_MOMENT_ALTERNATIVES) {
        throw new Error(
          `At most ${String(MAX_KEY_MOMENT_ALTERNATIVES)} alternatives per moment`
        );
      }
      for (const alt of coaching.alternatives) {
        if (alt.moveSan.trim().length === 0) {
          throw new Error("Alternative moveSan is required");
        }
        if (alt.moveSan.length > MAX_KEY_MOMENT_MOVE_SAN_LENGTH) {
          throw new Error(
            `moveSan must be ${String(MAX_KEY_MOMENT_MOVE_SAN_LENGTH)} characters or less`
          );
        }
        if (alt.purpose.trim().length === 0) {
          throw new Error("Alternative purpose is required");
        }
        if (alt.purpose.length > MAX_KEY_MOMENT_PURPOSE_LENGTH) {
          throw new Error(
            `purpose must be ${String(MAX_KEY_MOMENT_PURPOSE_LENGTH)} characters or less`
          );
        }
      }
    }

    const normalized = args.keyMomentCoachings.map((coaching) => ({
      why: coaching.why.trim(),
      alternatives: coaching.alternatives.map((alt) => ({
        moveSan: alt.moveSan.trim(),
        purpose: alt.purpose.trim(),
      })),
    }));

    await ctx.db.patch(existing._id, {
      keyMomentCoachings: normalized,
      keyMomentCoachingsMeta: args.keyMomentCoachingsMeta,
      keyMomentCoachingsGenerationStartedAt: undefined,
      keyMomentCoachingsGenerationClaim: undefined,
    });
    return null;
  },
});

export {
  claimAiSummaryGeneration,
  claimKeyMomentCoachingsGeneration,
  getByGameId,
  patchAiSummary,
  patchKeyMomentCoachings,
  releaseAiSummaryGeneration,
  releaseKeyMomentCoachingsGeneration,
  save,
};
