import {
  createGateway,
  GatewayAuthenticationError,
  GatewayError,
  GatewayRateLimitError,
} from "@ai-sdk/gateway";
import { generateText, Output } from "ai";
import type { LanguageModelUsage } from "ai";

import {
  AI_GENERATE_TIMEOUT_MS,
  AI_KEY_MOMENTS_MAX_OUTPUT_TOKENS,
  getKeyMomentsModelId,
} from "../config";
import { buildKeyMomentCoachingsMessages } from "../prompts/key-moment-coachings";
import {
  filterCoachingsToAllowedMoves,
  keyMomentCoachingsOutputSchema,
} from "../schemas/key-moment-coachings-input";
import type {
  KeyMomentCoachingsInput,
  KeyMomentCoachingsOutput,
} from "../schemas/key-moment-coachings-input";

function getGatewayOrThrow() {
  const apiKey = process.env.AI_GATEWAY_API_KEY;
  if (apiKey === undefined || apiKey.trim() === "") {
    throw new Error(
      "AI_GATEWAY_API_KEY is not configured for key-moment coaching"
    );
  }
  return createGateway({ apiKey });
}

function mapGatewayGenerateError(error: unknown): never {
  if (GatewayAuthenticationError.isInstance(error)) {
    const err = new Error(
      "AI Gateway authentication failed. Check AI_GATEWAY_API_KEY."
    );
    Object.assign(err, { cause: error });
    throw err;
  }
  if (GatewayRateLimitError.isInstance(error)) {
    const err = new Error(
      "Key-moment coaching rate limit reached. Try again later."
    );
    Object.assign(err, { cause: error });
    throw err;
  }
  if (GatewayError.isInstance(error) && error.type === "timeout_error") {
    const err = new Error("Key-moment coaching request timed out. Try again.");
    Object.assign(err, { cause: error });
    throw err;
  }
  throw error;
}

interface KeyMomentCoachingsGenerateResult {
  coachings: KeyMomentCoachingsOutput["coachings"];
  usage: LanguageModelUsage;
}

/**
 * Calls Vercel AI Gateway via AI SDK with structured output.
 * Intended for Convex `"use node"` actions only.
 */
async function generateKeyMomentCoachings(
  input: KeyMomentCoachingsInput
): Promise<KeyMomentCoachingsGenerateResult> {
  const gateway = getGatewayOrThrow();
  const model = gateway(getKeyMomentsModelId());
  const messages = buildKeyMomentCoachingsMessages(input);

  let result: Awaited<ReturnType<typeof generateText>>;
  try {
    result = await generateText({
      model,
      messages,
      maxOutputTokens: AI_KEY_MOMENTS_MAX_OUTPUT_TOKENS,
      timeout: AI_GENERATE_TIMEOUT_MS,
      output: Output.object({
        schema: keyMomentCoachingsOutputSchema,
      }),
    });
  } catch (error) {
    return mapGatewayGenerateError(error);
  }

  const raw: unknown = result.output;
  if (raw === undefined || raw === null) {
    throw new Error("Key-moment coaching returned no structured output");
  }

  const parsed: KeyMomentCoachingsOutput =
    keyMomentCoachingsOutputSchema.parse(raw);
  const filtered = filterCoachingsToAllowedMoves(input, parsed);

  for (const coaching of filtered.coachings) {
    if (coaching.why.trim().length === 0) {
      throw new Error("Key-moment coaching returned an empty why field");
    }
  }

  return { coachings: filtered.coachings, usage: result.usage };
}

export { generateKeyMomentCoachings, type KeyMomentCoachingsGenerateResult };
