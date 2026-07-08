"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Doc } from "@/convex/_generated/dataModel";
import { review as reviewCopy } from "@/lib/copy";
import {
  keyMomentToReplayIndex,
  parseKeyMomentTemplate,
} from "@/lib/key-moment-grounding";
import { Loader2 } from "lucide-react";

interface ReviewKeyMomentsProps {
  moves: Doc<"moves">[];
  review: Doc<"game_reviews">;
  isAnalyzing: boolean;
  isAnalysisEngineReady: boolean;
  coachingPending: boolean;
  coachingGatherLabel: string | null;
  coachingError: string | null;
  coachingNotice: string | null;
  onCoachingAction: (regenerate: boolean) => Promise<void>;
  onSeekMoment: (replayIndex: number) => void;
}

function severityLabel(
  severity: "blunder" | "mistake" | "inaccuracy" | null
): string | null {
  if (severity === null) {
    return null;
  }
  switch (severity) {
    case "blunder": {
      return reviewCopy.countLabels.blunder;
    }
    case "mistake": {
      return reviewCopy.countLabels.mistake;
    }
    case "inaccuracy": {
      return reviewCopy.countLabels.inaccuracy;
    }
    default: {
      const _exhaustive: never = severity;
      return _exhaustive;
    }
  }
}

export function ReviewKeyMoments({
  moves,
  review,
  isAnalyzing,
  isAnalysisEngineReady,
  coachingPending,
  coachingGatherLabel,
  coachingError,
  coachingNotice,
  onCoachingAction,
  onSeekMoment,
}: ReviewKeyMomentsProps) {
  const keyMoments = review.keyMoments ?? [];
  if (keyMoments.length === 0 || isAnalyzing) {
    return null;
  }

  const coachings = review.keyMomentCoachings;
  const hasCoachings =
    coachings !== undefined && coachings.length === keyMoments.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {reviewCopy.keyMoments.title}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {reviewCopy.keyMoments.description}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {hasCoachings ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="min-h-11"
              disabled={coachingPending || !isAnalysisEngineReady}
              onClick={() => {
                void onCoachingAction(true);
              }}
            >
              {coachingPending ? (
                <>
                  <Loader2
                    aria-hidden
                    className="mr-2 size-4 shrink-0 animate-spin"
                  />
                  {coachingGatherLabel ?? reviewCopy.keyMoments.generating}
                </>
              ) : (
                reviewCopy.keyMoments.regenerate
              )}
            </Button>
          ) : (
            <Button
              type="button"
              size="lg"
              className="min-h-11"
              disabled={coachingPending || !isAnalysisEngineReady}
              onClick={() => {
                void onCoachingAction(false);
              }}
            >
              {coachingPending ? (
                <>
                  <Loader2
                    aria-hidden
                    className="mr-2 size-4 shrink-0 animate-spin"
                  />
                  {coachingGatherLabel ?? reviewCopy.keyMoments.generating}
                </>
              ) : (
                reviewCopy.keyMoments.generate
              )}
            </Button>
          )}
        </div>
        {coachingNotice !== null ? (
          <p className="text-sm text-muted-foreground" role="status">
            {coachingNotice}
          </p>
        ) : null}
        {coachingError !== null ? (
          <p className="text-sm text-destructive" role="alert">
            {coachingError}
          </p>
        ) : null}
        {!isAnalysisEngineReady ? (
          <p className="text-sm text-muted-foreground">
            {reviewCopy.keyMoments.waitingEngine}
          </p>
        ) : null}

        <ul className="space-y-3">
          {keyMoments.map((template, index) => {
            const coaching = hasCoachings ? coachings[index] : undefined;
            const { severity } = parseKeyMomentTemplate(template);
            const label = severityLabel(severity);
            const replayIndex = keyMomentToReplayIndex(template, moves);
            const canSeek = replayIndex !== null;

            return (
              <li
                key={`km-${String(index)}-${template.slice(0, 24)}`}
                className="rounded-md border border-border/60 bg-muted/30 p-3"
              >
                <button
                  type="button"
                  className="w-full text-left disabled:cursor-default"
                  disabled={!canSeek}
                  onClick={() => {
                    if (replayIndex !== null) {
                      onSeekMoment(replayIndex);
                    }
                  }}
                >
                  <div className="flex flex-wrap items-baseline gap-2">
                    {label !== null ? (
                      <span className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        {label}
                      </span>
                    ) : null}
                    <span className="text-sm font-medium text-foreground">
                      {template}
                    </span>
                  </div>
                </button>
                {coaching !== undefined ? (
                  <div className="mt-2 space-y-2 border-t border-border/40 pt-2 text-sm">
                    <p className="text-foreground">
                      <span className="font-medium">
                        {reviewCopy.keyMoments.whyLabel}:{" "}
                      </span>
                      {coaching.why}
                    </p>
                    {coaching.alternatives.length > 0 ? (
                      <div>
                        <p className="font-medium text-foreground">
                          {reviewCopy.keyMoments.alternativesLabel}
                        </p>
                        <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                          {coaching.alternatives.map((alt) => (
                            <li
                              key={`${alt.moveSan}-${alt.purpose.slice(0, 20)}`}
                            >
                              <span className="font-medium text-foreground">
                                {alt.moveSan}
                              </span>
                              {" — "}
                              {alt.purpose}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

export type { ReviewKeyMomentsProps };
