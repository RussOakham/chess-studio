import { describe, expect, it } from "vitest";

import {
  filterCoachingsToAllowedMoves,
  buildKeyMomentCoachingsInput,
  keyMomentCoachingsOutputSchema,
} from "./key-moment-coachings-input";

describe("buildKeyMomentCoachingsInput", () => {
  it("accepts a minimal grounded moment", () => {
    const dto = buildKeyMomentCoachingsInput({
      moments: [
        {
          index: 0,
          template: "Move 5: e5 was a blunder; best was d5.",
          classification: "blunder",
          playedSan: "e5",
          bestMoveSan: "d5",
          fenBefore:
            "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
          engineLines: [
            { rank: 1, moveSan: "d5" },
            { rank: 2, moveSan: "Nf3" },
          ],
        },
      ],
      game: { color: "white" },
    });
    expect(dto.moments).toHaveLength(1);
    expect(dto.moments[0]?.engineLines[0]?.moveSan).toBe("d5");
  });

  it("rejects empty moments", () => {
    expect(() =>
      buildKeyMomentCoachingsInput({
        moments: [],
        game: { color: "black" },
      })
    ).toThrow(/moments/i);
  });
});

describe("filterCoachingsToAllowedMoves", () => {
  const input = buildKeyMomentCoachingsInput({
    moments: [
      {
        index: 0,
        template: "Move 5: e5 was a blunder; best was d5.",
        bestMoveSan: "d5",
        engineLines: [
          { rank: 1, moveSan: "d5" },
          { rank: 2, moveSan: "Nf3" },
        ],
      },
    ],
    game: { color: "white" },
  });

  it("keeps alternatives that match engine lines", () => {
    const filtered = filterCoachingsToAllowedMoves(input, {
      coachings: [
        {
          why: "e5 hung the centre.",
          alternatives: [
            { moveSan: "d5", purpose: "Opens the centre." },
            { moveSan: "Nf3", purpose: "Develops with a threat." },
          ],
        },
      ],
    });
    expect(filtered.coachings[0]?.alternatives).toHaveLength(2);
  });

  it("drops invented moveSan values", () => {
    const filtered = filterCoachingsToAllowedMoves(input, {
      coachings: [
        {
          why: "e5 was weak.",
          alternatives: [
            { moveSan: "Qa4+", purpose: "Checks the king." },
            { moveSan: "d5", purpose: "Opens the centre." },
          ],
        },
      ],
    });
    expect(filtered.coachings[0]?.alternatives).toStrictEqual([
      { moveSan: "d5", purpose: "Opens the centre." },
    ]);
  });

  it("rejects coaching count mismatch", () => {
    expect(() =>
      filterCoachingsToAllowedMoves(input, {
        coachings: [
          { why: "a", alternatives: [] },
          { why: "b", alternatives: [] },
        ],
      })
    ).toThrow(/mismatch/i);
  });
});

describe("keyMomentCoachingsOutputSchema", () => {
  it("enforces why length", () => {
    const result = keyMomentCoachingsOutputSchema.safeParse({
      coachings: [
        {
          why: "x".repeat(221),
          alternatives: [],
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});
