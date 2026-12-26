import { cn } from "@/lib/utils";

export interface PageContainerProps {
  /**
   * `default` — text/data pages (dashboard, settings, import).
   * `wide` — board workspaces (play, analysis, room, studio).
   * `full` — intentional edge-to-edge content.
   */
  size?: "default" | "wide" | "full";
  /** Removes the top padding for pages that render their own toolbar. */
  flushTop?: boolean;
  className?: string;
  children: React.ReactNode;
}

const SIZES: Record<NonNullable<PageContainerProps["size"]>, string> = {
  default: "max-w-6xl",
  wide: "max-w-[88rem]",
  full: "max-w-none",
};

/**
 * The shared page grid: one horizontal padding system, one max-width ladder.
 * Every route wraps its content in this so spacing never drifts page to page.
 */
export function PageContainer({
  size = "default",
  flushTop = false,
  className,
  children,
}: PageContainerProps) {
  return (
    <div
      className={cn(
        "mx-auto w-full px-4 sm:px-5 lg:px-8",
        flushTop ? "pb-6 lg:pb-8" : "py-6 lg:py-8",
        SIZES[size],
        className,
      )}
    >
      {children}
    </div>
  );
}
