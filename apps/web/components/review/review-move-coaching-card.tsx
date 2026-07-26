"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { review as reviewCopy } from "@/lib/copy";
import type { KeyMomentCoachingLike } from "@/lib/key-moment-grounding";

interface ReviewMoveCoachingCardProps {
  moveNumber: number;
  moveSan: string;
  coaching: KeyMomentCoachingLike;
}

/**
 * Structured AI coaching for the ply currently under review (mid-review sidebar).
 */
export function ReviewMoveCoachingCard({
  moveNumber,
  moveSan,
  coaching,
}: ReviewMoveCoachingCardProps) {
  return (
    <Card className="shrink-0 bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">
          {reviewCopy.keyMoments.coachingTitle}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {reviewCopy.midReview.moveLine(moveNumber, moveSan)}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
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
                <li key={`${alt.moveSan}-${alt.purpose.slice(0, 24)}`}>
                  <span className="font-medium text-foreground">
                    {alt.moveSan}
                  </span>
                  {" — "}
                  {alt.purpose}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-muted-foreground">
            {reviewCopy.keyMoments.noAlternatives}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
