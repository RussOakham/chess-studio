/* eslint-disable vitest/prefer-import-in-mock, vitest/prefer-called-times, vitest/require-mock-type-parameters, @typescript-eslint/no-unsafe-type-assertion, jest/no-untyped-mock-factory -- partial `ai` module mock */
import { generateText } from "ai";
import { describe, expect, it, vi } from "vitest";

import { buildKeyMomentCoachingsInput } from "../schemas/key-moment-coachings-input";
import { generateKeyMomentCoachings } from "./key-moment-coachings";

vi.mock("ai", () => ({
  generateText: vi.fn(),
  Output: {
    object: (args: unknown) => args,
  },
}));

const dto = buildKeyMomentCoachingsInput({
  moments: [
    {
      index: 0,
      template: "Move 5: e5 was a blunder; best was d5.",
      classification: "blunder",
      bestMoveSan: "d5",
      engineLines: [{ rank: 1, moveSan: "d5" }],
    },
  ],
  game: { color: "white" },
});

describe("generateKeyMomentCoachings", () => {
  it("returns filtered coachings from structured output", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-gateway-key";
    vi.mocked(generateText).mockReset();
    vi.mocked(generateText).mockResolvedValue({
      output: {
        coachings: [
          {
            why: "e5 gave up the centre.",
            alternatives: [
              { moveSan: "d5", purpose: "Opens the centre." },
              { moveSan: "Qa4+", purpose: "Invented check." },
            ],
          },
        ],
      },
      usage: {
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
        inputTokenDetails: {
          noCacheTokens: undefined,
          cacheReadTokens: undefined,
          cacheWriteTokens: undefined,
        },
        outputTokenDetails: {
          textTokens: undefined,
          reasoningTokens: undefined,
        },
      },
      text: "",
    } as unknown as Awaited<ReturnType<typeof generateText>>);

    const result = await generateKeyMomentCoachings(dto);
    expect(result.coachings[0]?.why).toBe("e5 gave up the centre.");
    expect(result.coachings[0]?.alternatives).toStrictEqual([
      { moveSan: "d5", purpose: "Opens the centre." },
    ]);
  });
});
