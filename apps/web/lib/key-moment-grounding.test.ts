import { describe, expect, it, vi } from "vitest";

import {
  engineLinesToGrounding,
  findKeyMomentCoachingForMove,
  gatherKeyMomentEngineLines,
  keyMomentToReplayIndex,
  parseKeyMomentTemplate,
  resolveKeyMomentStaticGrounding,
} from "./key-moment-grounding";

describe("parseKeyMomentTemplate", () => {
  it("parses move number and blunder", () => {
    expect(
      parseKeyMomentTemplate("Move 12: e5 was a blunder; best was d5.")
    ).toStrictEqual({ moveNumber: 12, severity: "blunder" });
  });

  it("parses inaccuracy", () => {
    expect(
      parseKeyMomentTemplate("Move 3: a3 was inaccurate; best was Nf3.")
    ).toStrictEqual({ moveNumber: 3, severity: "inaccuracy" });
  });

  it("returns nulls when unparseable", () => {
    expect(parseKeyMomentTemplate("critical error elsewhere")).toStrictEqual({
      moveNumber: null,
      severity: null,
    });
  });
});

describe("keyMomentToReplayIndex", () => {
  const moves = [
    {
      moveNumber: 1,
      moveSan: "e4",
      fenBefore: "start",
    },
    {
      moveNumber: 2,
      moveSan: "e5",
      fenBefore: "after1",
    },
  ];

  it("maps Move N to mid-review ?move= replay index", () => {
    expect(keyMomentToReplayIndex("Move 2: e5 was a mistake.", moves)).toBe(2);
  });

  it("returns null when move missing", () => {
    expect(keyMomentToReplayIndex("Move 9: x.", moves)).toBeNull();
  });
});

describe("findKeyMomentCoachingForMove", () => {
  it("returns coaching for matching moveNumber", () => {
    const found = findKeyMomentCoachingForMove({
      moveNumber: 2,
      keyMoments: [
        "Move 1: e4 was inaccurate.",
        "Move 2: e5 was a blunder; best was d5.",
      ],
      coachings: [
        { why: "early slip", alternatives: [] },
        {
          why: "hung the centre",
          alternatives: [{ moveSan: "d5", purpose: "Opens the centre." }],
        },
      ],
    });
    expect(found?.coaching.why).toBe("hung the centre");
    expect(found?.index).toBe(1);
  });
});

describe("resolveKeyMomentStaticGrounding", () => {
  it("attaches fen and classification from moves + annotations", () => {
    const rows = resolveKeyMomentStaticGrounding({
      keyMoments: ["Move 2: e5 was a blunder; best was d5."],
      moves: [
        {
          moveNumber: 1,
          moveSan: "e4",
          fenBefore: "fen0",
        },
        {
          moveNumber: 2,
          moveSan: "e5",
          fenBefore: "fen1",
        },
      ],
      moveAnnotations: [{ moveNumber: 2, type: "blunder", bestMoveSan: "d5" }],
      evaluations: [20, -80],
    });
    expect(rows[0]).toMatchObject({
      index: 0,
      classification: "blunder",
      playedSan: "e5",
      fenBefore: "fen1",
      bestMoveSan: "d5",
      evalBefore: 20,
      evalAfter: -80,
    });
  });
});

describe("gatherKeyMomentEngineLines", () => {
  it("marks skippedAlternatives when getEngineLines throws", async () => {
    const getEngineLines = vi
      .fn<
        (
          fen: string,
          opts?: { depth?: number; multipv?: number }
        ) => Promise<null>
      >()
      .mockRejectedValue(new Error("busy"));
    const rows = await gatherKeyMomentEngineLines({
      staticRows: [
        {
          index: 0,
          template: "Move 1: e4 was a mistake.",
          fenBefore: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        },
      ],
      getEngineLines,
      depth: 12,
      multipv: 3,
    });
    expect(rows[0]?.skippedAlternatives).toBeTruthy();
    expect(rows[0]?.engineLines).toStrictEqual([]);
  });
});

describe("engineLinesToGrounding", () => {
  it("returns empty when UCI cannot be played", () => {
    expect(
      engineLinesToGrounding(
        "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        [
          {
            multipv: 1,
            evaluation: { type: "cp", value: 20 },
            movesUci: ["zz"],
          },
        ]
      )
    ).toStrictEqual([]);
  });

  it("converts a legal e2e4 line to e4", () => {
    const grounded = engineLinesToGrounding(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      [
        {
          multipv: 1,
          evaluation: { type: "cp", value: 25 },
          movesUci: ["e2e4", "e7e5"],
        },
      ]
    );
    expect(grounded[0]?.moveSan).toBe("e4");
    expect(grounded[0]?.pvSanPreview).toContain("e4");
  });
});
