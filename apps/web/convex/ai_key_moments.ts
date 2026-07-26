"use node";

import { v } from "convex/values";

import {
  getKeyMomentsModelId,
  KEY_MOMENT_COACHINGS_PROMPT_VERSION,
} from "../lib/ai/config";
import { generateKeyMomentCoachings } from "../lib/ai/providers/key-moment-coachings";
import { buildKeyMomentCoachingsInput } from "../lib/ai/schemas/key-moment-coachings-input";
import { assertKeyMomentGroundingMatchesMoves } from "../lib/key-moment-grounding-validate";
import { api, internal } from "./_generated/api";
import { authedAction } from "./lib/authed_functions";
import {
  MAX_KEY_MOMENTS,
  MAX_KEY_MOMENT_MOVE_SAN_LENGTH,
} from "./lib/review_validators";

const evaluationValidator = v.union(
  v.object({ type: v.literal("cp"), value: v.number() }),
  v.object({ type: v.literal("mate"), value: v.number() })
);

const engineLineValidator = v.object({
  rank: v.number(),
  moveSan: v.string(),
  evaluation: v.optional(evaluationValidator),
  pvSanPreview: v.optional(v.string()),
});

const groundingMomentValidator = v.object({
  index: v.number(),
  template: v.string(),
  classification: v.optional(
    v.union(v.literal("blunder"), v.literal("mistake"), v.literal("inaccuracy"))
  ),
  playedSan: v.optional(v.string()),
  bestMoveSan: v.optional(v.string()),
  fenBefore: v.optional(v.string()),
  evalBefore: v.optional(v.number()),
  evalAfter: v.optional(v.number()),
  engineLines: v.array(engineLineValidator),
});

const generate = authedAction({
  args: {
    gameId: v.id("games"),
    regenerate: v.optional(v.boolean()),
    grounding: v.array(groundingMomentValidator),
  },
  returns: v.union(
    v.object({
      status: v.literal("generated"),
      model: v.string(),
    }),
    v.object({
      status: v.literal("unchanged"),
    })
  ),
  handler: async (ctx, args) => {
    if (
      args.grounding.length === 0 ||
      args.grounding.length > MAX_KEY_MOMENTS
    ) {
      throw new Error(
        `Grounding must include between 1 and ${String(MAX_KEY_MOMENTS)} key moments.`
      );
    }
    for (const row of args.grounding) {
      if (row.template.length > 500) {
        throw new Error("Grounding template is too long.");
      }
      if (
        row.playedSan !== undefined &&
        row.playedSan.length > MAX_KEY_MOMENT_MOVE_SAN_LENGTH
      ) {
        throw new Error("playedSan is too long.");
      }
      if (
        row.bestMoveSan !== undefined &&
        row.bestMoveSan.length > MAX_KEY_MOMENT_MOVE_SAN_LENGTH
      ) {
        throw new Error("bestMoveSan is too long.");
      }
      if (row.fenBefore !== undefined && row.fenBefore.length > 120) {
        throw new Error("fenBefore is too long.");
      }
      if (row.engineLines.length > 3) {
        throw new Error("At most 3 engine lines per moment.");
      }
      for (const line of row.engineLines) {
        if (line.moveSan.length > MAX_KEY_MOMENT_MOVE_SAN_LENGTH) {
          throw new Error("Engine line moveSan is too long.");
        }
        if (line.pvSanPreview !== undefined && line.pvSanPreview.length > 120) {
          throw new Error("Engine line PV preview is too long.");
        }
      }
    }

    const game = await ctx.runQuery(api.games.getById, {
      gameId: args.gameId,
    });

    const review = await ctx.runQuery(api.reviews.getByGameId, {
      gameId: args.gameId,
    });
    if (review === null) {
      throw new Error(
        "Run analysis first before generating key-moment coaching."
      );
    }

    const keyMoments = review.keyMoments ?? [];
    if (keyMoments.length === 0) {
      throw new Error("No key moments available. Re-run analysis first.");
    }

    if (args.grounding.length !== keyMoments.length) {
      throw new Error(
        "Grounding length does not match key moments. Refresh and try again."
      );
    }

    for (let i = 0; i < keyMoments.length; i++) {
      const stored = keyMoments[i];
      const grounded = args.grounding[i];
      if (grounded === undefined || stored === undefined) {
        throw new Error("Invalid grounding payload");
      }
      if (grounded.index !== i) {
        throw new Error("Grounding indices must be contiguous from 0");
      }
      if (grounded.template !== stored) {
        throw new Error(
          "Key moments changed since analysis. Refresh the page and try again."
        );
      }
    }

    const moves = await ctx.runQuery(api.games.getMoves, {
      gameId: args.gameId,
    });
    assertKeyMomentGroundingMatchesMoves(args.grounding, moves);

    const regenerate = args.regenerate ?? false;
    const existingCoachings = review.keyMomentCoachings;
    if (
      existingCoachings !== undefined &&
      existingCoachings.length === keyMoments.length &&
      !regenerate
    ) {
      return { status: "unchanged" as const };
    }

    const { claim } = await ctx.runMutation(
      internal.reviews.claimKeyMomentCoachingsGeneration,
      {
        gameId: args.gameId,
        callerUserId: ctx.userId,
      }
    );

    try {
      const dto = buildKeyMomentCoachingsInput({
        moments: args.grounding.map((row) => ({
          index: row.index,
          template: row.template,
          classification: row.classification,
          playedSan: row.playedSan,
          bestMoveSan: row.bestMoveSan,
          fenBefore: row.fenBefore,
          evalBefore: row.evalBefore,
          evalAfter: row.evalAfter,
          engineLines: row.engineLines,
        })),
        openingNameLichess: review.openingNameLichess,
        game: {
          result: game.result,
          color: game.color,
        },
      });

      const modelId = getKeyMomentsModelId();
      const { coachings } = await generateKeyMomentCoachings(dto);
      await ctx.runMutation(internal.reviews.patchKeyMomentCoachings, {
        gameId: args.gameId,
        callerUserId: ctx.userId,
        claim,
        keyMomentCoachings: coachings,
        keyMomentCoachingsMeta: {
          model: modelId,
          generatedAt: Date.now(),
          promptVersion: KEY_MOMENT_COACHINGS_PROMPT_VERSION,
        },
      });

      return { status: "generated" as const, model: modelId };
    } catch (error) {
      await ctx.runMutation(
        internal.reviews.releaseKeyMomentCoachingsGeneration,
        {
          gameId: args.gameId,
          callerUserId: ctx.userId,
          claim,
        }
      );
      throw error;
    }
  },
});

export { generate };
