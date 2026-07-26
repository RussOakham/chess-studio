import { z } from "zod";

/**
 * Facts-only grounding for key-moment coaching (client MultiPV + review annotations).
 */

const MAX_MOMENTS = 20;
const MAX_LINES = 3;
const MAX_WHY = 220;
const MAX_PURPOSE = 120;
const MAX_MOVE_SAN = 16;

const evaluationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cp"), value: z.number() }),
  z.object({ type: z.literal("mate"), value: z.number() }),
]);

const engineLineSchema = z.object({
  rank: z.number().int().min(1).max(MAX_LINES),
  moveSan: z.string().min(1).max(MAX_MOVE_SAN),
  evaluation: evaluationSchema.optional(),
  pvSanPreview: z.string().max(120).optional(),
});

const classificationSchema = z.enum(["blunder", "mistake", "inaccuracy"]);

const momentGroundingSchema = z.object({
  index: z
    .number()
    .int()
    .min(0)
    .max(MAX_MOMENTS - 1),
  template: z.string().min(1).max(500),
  classification: classificationSchema.optional(),
  playedSan: z.string().max(MAX_MOVE_SAN).optional(),
  bestMoveSan: z.string().max(MAX_MOVE_SAN).optional(),
  fenBefore: z.string().max(120).optional(),
  evalBefore: z.number().optional(),
  evalAfter: z.number().optional(),
  engineLines: z.array(engineLineSchema).max(MAX_LINES),
});

const keyMomentCoachingsInputSchema = z
  .object({
    moments: z.array(momentGroundingSchema).min(1).max(MAX_MOMENTS),
    openingNameLichess: z.string().optional(),
    game: z.object({
      result: z.enum(["white_wins", "black_wins", "draw"]).optional(),
      color: z.enum(["white", "black", "random"]),
    }),
  })
  .strict();

type KeyMomentCoachingsInput = z.infer<typeof keyMomentCoachingsInputSchema>;

const coachingAlternativeSchema = z.object({
  moveSan: z.string().min(1).max(MAX_MOVE_SAN),
  purpose: z.string().min(1).max(MAX_PURPOSE),
});

const coachingItemSchema = z.object({
  why: z.string().min(1).max(MAX_WHY),
  alternatives: z.array(coachingAlternativeSchema).max(MAX_LINES),
});

const keyMomentCoachingsOutputSchema = z.object({
  coachings: z.array(coachingItemSchema).min(1).max(MAX_MOMENTS),
});

type KeyMomentCoachingsOutput = z.infer<typeof keyMomentCoachingsOutputSchema>;

/**
 * Ensure each alternative SAN was present in that moment's engine lines or bestMoveSan.
 */
function filterCoachingsToAllowedMoves(
  input: KeyMomentCoachingsInput,
  output: KeyMomentCoachingsOutput
): KeyMomentCoachingsOutput {
  if (output.coachings.length !== input.moments.length) {
    throw new Error(
      `Coaching count mismatch: expected ${String(input.moments.length)}, got ${String(output.coachings.length)}`
    );
  }

  const coachings = output.coachings.map((coaching, index) => {
    const moment = input.moments[index];
    if (moment === undefined) {
      throw new Error(`Missing moment grounding at index ${String(index)}`);
    }
    const allowed = new Set(
      moment.engineLines.map((line) => line.moveSan.trim())
    );
    if (moment.bestMoveSan !== undefined) {
      allowed.add(moment.bestMoveSan.trim());
    }
    const alternatives = coaching.alternatives.filter((alt) =>
      allowed.has(alt.moveSan.trim())
    );
    return {
      why: coaching.why.trim(),
      alternatives,
    };
  });

  return { coachings };
}

function buildKeyMomentCoachingsInput(args: {
  moments: KeyMomentCoachingsInput["moments"];
  openingNameLichess?: string;
  game: KeyMomentCoachingsInput["game"];
}): KeyMomentCoachingsInput {
  return keyMomentCoachingsInputSchema.parse({
    moments: args.moments,
    openingNameLichess: args.openingNameLichess,
    game: args.game,
  });
}

export {
  MAX_MOVE_SAN,
  MAX_PURPOSE,
  MAX_WHY,
  buildKeyMomentCoachingsInput,
  coachingItemSchema,
  filterCoachingsToAllowedMoves,
  keyMomentCoachingsInputSchema,
  keyMomentCoachingsOutputSchema,
  type KeyMomentCoachingsInput,
  type KeyMomentCoachingsOutput,
};
