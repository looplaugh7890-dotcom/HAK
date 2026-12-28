import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: string;
  /** One-line orientation under the title; keep it short. */
  description?: React.ReactNode;
  /** Right-aligned controls. */
  actions?: React.ReactNode;
  /** Status chips rendered next to the title. */
  badge?: React.ReactNode;
  className?: string;
}

/**
 * The single page-title pattern. Every route renders one of these so the
 * heading level, size and spacing are identical across the product.
 */
export function PageHeader({
  title,
  description,
  actions,
  badge,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-start justify-between gap-x-4 gap-y-3",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="text-balance text-2xl font-semibold tracking-[-0.02em] text-foreground lg:text-[1.75rem] lg:leading-tight">
            {title}
          </h1>
          {badge}
        </div>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-pretty text-sm leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

export interface SectionHeaderProps {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/** Section heading inside a page — one step below `PageHeader`. */
export function SectionHeader({
  title,
  description,
  actions,
  className,
}: SectionHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5",
        className,
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-3.5 w-1 shrink-0 rounded-full bg-primary/75"
          />
          <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
            {title}
          </h2>
        </div>
        {description ? (
          <p className="mt-0.5 pl-3 text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
