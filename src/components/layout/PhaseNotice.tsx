import { Construction } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface PhaseNoticeProps {
  title: string;
  phase: string;
  description: string;
  /** What already works today, so the page is never a dead end. */
  worksNow?: string[];
  /** What is scheduled next. */
  nextSteps?: string[];
}

/**
 * Honest placeholder for a route whose feature has not been built yet.
 *
 * ChessVerse rule: never present a stub as if it were working. Every
 * not-yet-implemented route states its phase, what does work, and what is next.
 */
export function PhaseNotice({
  title,
  phase,
  description,
  worksNow = [],
  nextSteps = [],
}: PhaseNoticeProps) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Construction className="size-4 text-warning" aria-hidden="true" />
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="inline-flex rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">
            Not implemented yet · scheduled for {phase}
          </p>

          {worksNow.length > 0 ? (
            <div>
              <h3 className="mb-1.5 text-sm font-medium">What does work today</h3>
              <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
                {worksNow.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {nextSteps.length > 0 ? (
            <div>
              <h3 className="mb-1.5 text-sm font-medium">Planned next</h3>
              <ul className="list-inside list-disc space-y-1 text-sm text-muted-foreground">
                {nextSteps.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
