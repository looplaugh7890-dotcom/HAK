import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Dashed outline for "nothing here yet"; solid for locked/unavailable. */
  variant?: "dashed" | "solid";
  className?: string;
}

/**
 * The one empty-state pattern: quiet, useful, and always offering the next
 * step when one exists. Used by the library, lobby, analysis list and more.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  variant = "dashed",
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-2xl px-6 py-11 text-center",
        variant === "dashed"
          ? "border border-dashed border-border bg-surface/40"
          : "panel",
        className,
      )}
    >
      {Icon ? (
        <span
          aria-hidden="true"
          className="mb-1.5 flex size-11 items-center justify-center rounded-xl border border-border/70 bg-secondary/70 text-primary shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05)]"
        >
          <Icon className="size-5" />
        </span>
      ) : null}
      <p className="text-sm font-semibold tracking-tight text-foreground">{title}</p>
      {description ? (
        <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-2.5">{action}</div> : null}
    </div>
  );
}

export interface NoticeCardProps {
  tone?: "error" | "warning" | "info";
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

/**
 * The shared inline notice. Database/configuration problems used to be
 * copy-pasted per page; they now all render through this so wording and
 * spacing cannot drift apart.
 */
export function NoticeCard({
  tone = "info",
  title,
  children,
  action,
  className,
}: NoticeCardProps) {
  const toneClasses = {
    error: "border-destructive/35 bg-destructive/[0.07] text-destructive",
    warning: "border-warning/35 bg-warning/[0.08] text-warning",
    info: "panel text-foreground",
  } as const;

  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={cn(
        "rounded-xl border px-4 py-3 text-sm shadow-[inset_0_1px_0_0_rgb(255_255_255/0.03)]",
        toneClasses[tone],
        className,
      )}
    >
      <p className="font-semibold tracking-tight">{title}</p>
      {children ? (
        <div className="mt-1 text-muted-foreground">{children}</div>
      ) : null}
      {action ? <div className="mt-2.5">{action}</div> : null}
    </div>
  );
}
