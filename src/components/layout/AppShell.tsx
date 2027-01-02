"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard,
  Swords,
  Puzzle,
  BrainCircuit,
  Library,
  FileInput,
  Palette,
  Settings2,
  Menu,
  X,
  UserRound,
  LogOut,
  Users,
  ChevronRight,
  PanelLeft,
  Maximize2,
  Minimize2,
  Dices,
  Gamepad2,
  BookOpen,
  LayoutGrid,
  CircleDot,
  Layers,
  Paintbrush,
  Spline,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { signOutAction } from "@/lib/auth-actions";
import { useSettings } from "@/stores/settings-store";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Swords;
}

interface NavGroup {
  label?: string;
  items: NavItem[];
}

/** ChessVerse navigation — unchanged by the multi-game shell (D22). */
const CHESS_NAV_GROUPS: NavGroup[] = [
  {
    items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }],
  },
  {
    label: "Play",
    items: [
      { href: "/play", label: "Play Chess", icon: Swords },
      { href: "/puzzles", label: "Puzzles", icon: Puzzle },
      { href: "/multiplayer", label: "Multiplayer", icon: Users },
    ],
  },
  {
    label: "Study",
    items: [
      { href: "/analysis", label: "Analysis", icon: BrainCircuit },
      { href: "/games", label: "My Games", icon: Library },
      { href: "/import", label: "Import PGN", icon: FileInput },
    ],
  },
  {
    label: "Customise",
    items: [{ href: "/board-studio", label: "Board Studio", icon: Palette }],
  },
  {
    label: "Explore games",
    items: [
      { href: "/", label: "All games", icon: LayoutGrid },
      { href: "/checkers", label: "Checkers", icon: CircleDot },
      { href: "/ludo", label: "Ludo", icon: Dices },
      { href: "/uno", label: "UNO", icon: Layers },
      { href: "/games/doodlerush", label: "DoodleRush", icon: Paintbrush },
      { href: "/snake-and-ladders", label: "Snakes & Ladders", icon: Spline },
    ],
  },
];

/** Ludo gets its own shell; "All games" returns to the splash picker. */
const LUDO_NAV_GROUPS: NavGroup[] = [
  {
    items: [{ href: "/ludo", label: "Ludo Home", icon: Dices }],
  },
  {
    label: "Play",
    items: [
      { href: "/ludo/play", label: "Local table", icon: Gamepad2 },
      { href: "/ludo/multiplayer", label: "Multiplayer", icon: Users },
      { href: "/ludo/rules", label: "Rules", icon: BookOpen },
    ],
  },
  {
    label: "Switch game",
    items: [
      { href: "/", label: "All games", icon: LayoutGrid },
      { href: "/dashboard", label: "Chess", icon: Swords },
      { href: "/checkers", label: "Checkers", icon: CircleDot },
      { href: "/uno", label: "UNO", icon: Layers },
      { href: "/games/doodlerush", label: "DoodleRush", icon: Paintbrush },
      { href: "/snake-and-ladders", label: "Snakes & Ladders", icon: Spline },
    ],
  },
];

/** Checkers gets its own shell; "All games" returns to the splash picker. */
const CHECKERS_NAV_GROUPS: NavGroup[] = [
  {
    items: [{ href: "/checkers", label: "Checkers Home", icon: CircleDot }],
  },
  {
    label: "Play",
    items: [
      { href: "/checkers/play", label: "Local table", icon: Gamepad2 },
      { href: "/checkers/multiplayer", label: "Multiplayer", icon: Users },
      { href: "/checkers/rules", label: "Rules", icon: BookOpen },
    ],
  },
  {
    label: "Switch game",
    items: [
      { href: "/", label: "All games", icon: LayoutGrid },
      { href: "/dashboard", label: "Chess", icon: Swords },
      { href: "/ludo", label: "Ludo", icon: Dices },
      { href: "/uno", label: "UNO", icon: Layers },
      { href: "/games/doodlerush", label: "DoodleRush", icon: Paintbrush },
      { href: "/snake-and-ladders", label: "Snakes & Ladders", icon: Spline },
    ],
  },
];

/** UNO gets its own shell; "All games" returns to the splash picker. */
const UNO_NAV_GROUPS: NavGroup[] = [
  {
    items: [{ href: "/uno", label: "UNO Home", icon: Layers }],
  },
  {
    label: "Play",
    items: [
      { href: "/uno/play", label: "Local table", icon: Gamepad2 },
      { href: "/uno/multiplayer", label: "Multiplayer", icon: Users },
      { href: "/uno/rules", label: "Rules", icon: BookOpen },
    ],
  },
  {
    label: "Switch game",
    items: [
      { href: "/", label: "All games", icon: LayoutGrid },
      { href: "/dashboard", label: "Chess", icon: Swords },
      { href: "/checkers", label: "Checkers", icon: CircleDot },
      { href: "/ludo", label: "Ludo", icon: Dices },
      { href: "/games/doodlerush", label: "DoodleRush", icon: Paintbrush },
      { href: "/snake-and-ladders", label: "Snakes & Ladders", icon: Spline },
    ],
  },
];

/** DoodleRush gets its own shell (D29); "All games" returns to the picker. */
const DOODLE_NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { href: "/games/doodlerush", label: "DoodleRush Home", icon: Paintbrush },
    ],
  },
  {
    label: "Learn",
    items: [
      { href: "/games/doodlerush/rules", label: "Rules", icon: BookOpen },
    ],
  },
  {
    label: "Switch game",
    items: [
      { href: "/", label: "All games", icon: LayoutGrid },
      { href: "/dashboard", label: "Chess", icon: Swords },
      { href: "/checkers", label: "Checkers", icon: CircleDot },
      { href: "/ludo", label: "Ludo", icon: Dices },
      { href: "/uno", label: "UNO", icon: Layers },
      { href: "/snake-and-ladders", label: "Snakes & Ladders", icon: Spline },
    ],
  },
];

/** Snakes & Ladders gets its own shell (D30); "All games" returns to the picker. */
const SNAKE_NAV_GROUPS: NavGroup[] = [
  {
    items: [{ href: "/snake-and-ladders", label: "Snakes & Ladders", icon: Spline }],
  },
  {
    label: "Play",
    items: [
      { href: "/snake-and-ladders/play", label: "Local table", icon: Gamepad2 },
      { href: "/snake-and-ladders/multiplayer", label: "Multiplayer", icon: Users },
      { href: "/snake-and-ladders/rules", label: "Rules", icon: BookOpen },
    ],
  },
  {
    label: "Switch game",
    items: [
      { href: "/", label: "All games", icon: LayoutGrid },
      { href: "/dashboard", label: "Chess", icon: Swords },
      { href: "/checkers", label: "Checkers", icon: CircleDot },
      { href: "/ludo", label: "Ludo", icon: Dices },
      { href: "/uno", label: "UNO", icon: Layers },
      { href: "/games/doodlerush", label: "DoodleRush", icon: Paintbrush },
    ],
  },
];

const CHESS_NAV_FOOTER: NavItem[] = [
  { href: "/settings", label: "Settings", icon: Settings2 },
];

/**
 * Active-state rule. `/`, `/ludo`, `/checkers`, `/uno` and `/dashboard` are
 * exact matches so overview pages do not stay lit on every child route; the
 * other entries keep the original prefix behaviour (`/games/123` lights "My
 * Games").
 */
function isActive(pathname: string, href: string): boolean {
  if (
    href === "/" ||
    href === "/ludo" ||
    href === "/checkers" ||
    href === "/uno" ||
    href === "/dashboard" ||
    href === "/snake-and-ladders"
  ) {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

function isLudoPath(pathname: string): boolean {
  return pathname === "/ludo" || pathname.startsWith("/ludo/");
}

function isCheckersPath(pathname: string): boolean {
  return pathname === "/checkers" || pathname.startsWith("/checkers/");
}

function isUnoPath(pathname: string): boolean {
  return pathname === "/uno" || pathname.startsWith("/uno/");
}

function isDoodlePath(pathname: string): boolean {
  return (
    pathname === "/games/doodlerush" ||
    pathname.startsWith("/games/doodlerush/")
  );
}

function isSnakePath(pathname: string): boolean {
  return (
    pathname === "/snake-and-ladders" ||
    pathname.startsWith("/snake-and-ladders/")
  );
}

/** Compact top-bar label; the page's own `PageHeader` remains the real h1. */
function pageLabel(pathname: string): string {
  if (pathname === "/") return "Home";
  if (isLudoPath(pathname)) {
    if (/^\/ludo\/room\/[^/]+/.test(pathname)) return "Game room";
    if (/^\/ludo\/play/.test(pathname)) return "Local table";
    if (/^\/ludo\/multiplayer/.test(pathname)) return "Multiplayer";
    if (/^\/ludo\/rules/.test(pathname)) return "Rules";
    if (pathname === "/ludo") return "Ludo";
    return "Ludo";
  }
  if (isCheckersPath(pathname)) {
    if (/^\/checkers\/room\/[^/]+/.test(pathname)) return "Game room";
    if (/^\/checkers\/play/.test(pathname)) return "Local table";
    if (/^\/checkers\/multiplayer/.test(pathname)) return "Multiplayer";
    if (/^\/checkers\/rules/.test(pathname)) return "Rules";
    if (pathname === "/checkers") return "Checkers";
    return "Checkers";
  }
  if (isUnoPath(pathname)) {
    if (/^\/uno\/room\/[^/]+/.test(pathname)) return "Game room";
    if (/^\/uno\/play/.test(pathname)) return "Local table";
    if (/^\/uno\/multiplayer/.test(pathname)) return "Multiplayer";
    if (/^\/uno\/rules/.test(pathname)) return "Rules";
    if (pathname === "/uno") return "UNO";
    return "UNO";
  }
  if (isDoodlePath(pathname)) {
    if (/^\/games\/doodlerush\/room\/[^/]+/.test(pathname)) return "Game room";
    if (/^\/games\/doodlerush\/rules/.test(pathname)) return "Rules";
    return "DoodleRush";
  }
  if (isSnakePath(pathname)) {
    if (/^\/snake-and-ladders\/room\/[^/]+/.test(pathname)) return "Game room";
    if (/^\/snake-and-ladders\/play/.test(pathname)) return "Local table";
    if (/^\/snake-and-ladders\/multiplayer/.test(pathname)) return "Multiplayer";
    if (/^\/snake-and-ladders\/rules/.test(pathname)) return "Rules";
    return "Snakes & Ladders";
  }
  if (/^\/multiplayer\/[^/]+/.test(pathname)) return "Game room";
  if (/^\/multiplayer\/join/.test(pathname)) return "Join game";
  if (/^\/games\/[^/]+/.test(pathname)) return "Game details";
  if (pathname === "/dashboard") return "Dashboard";
  for (const group of CHESS_NAV_GROUPS) {
    for (const item of group.items) {
      if (isActive(pathname, item.href)) return item.label;
    }
  }
  for (const item of CHESS_NAV_FOOTER) {
    if (isActive(pathname, item.href)) return item.label;
  }
  if (pathname.startsWith("/signin")) return "Sign in";
  return "HAK";
}

function NavItemLink({
  item,
  pathname,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={item.label}
      aria-current={active ? "page" : undefined}
      className={cn(
        "nav-item group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-all duration-150",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-[inset_0_1px_0_0_rgb(255_255_255/0.04),0_8px_20px_-16px_rgb(0_0_0/0.8),0_0_0_1px_color-mix(in_srgb,var(--primary)_14%,transparent)]"
          : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
      )}
    >
      {active ? (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-full bg-sidebar-primary shadow-[0_0_12px_color-mix(in_srgb,var(--primary)_70%,transparent)]"
        />
      ) : null}
      <Icon
        aria-hidden="true"
        className={cn(
          "size-4 shrink-0 transition-colors",
          active ? "text-sidebar-primary" : "text-dim group-hover:text-sidebar-foreground",
        )}
      />
      <span className="nav-label truncate">{item.label}</span>
    </Link>
  );
}

function NavList({
  groups,
  pathname,
  onNavigate,
}: {
  groups: NavGroup[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Primary" className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.label ?? "root"} className="flex flex-col gap-1">
          {group.label ? (
            <p className="nav-group-label px-2.5 pb-0.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-dim/90">
              {group.label}
            </p>
          ) : null}
          {group.items.map((item) => (
            <NavItemLink
              key={item.href}
              item={item}
              pathname={pathname}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
    </nav>
  );
}

function Brand({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2.5 rounded-lg px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      aria-label="HAK — Horse and King home"
    >
      <span
        aria-hidden="true"
        className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-[linear-gradient(135deg,color-mix(in_srgb,var(--primary)_26%,transparent),color-mix(in_srgb,var(--primary)_6%,transparent))] text-lg leading-none text-primary shadow-[0_1px_0_0_rgb(255_255_255/0.12)_inset,0_10px_22px_-12px_color-mix(in_srgb,var(--primary)_75%,transparent)]"
      >
        <span className="-mt-0.5">♞</span>
      </span>
      <span className="brand-text flex min-w-0 flex-col">
        <span className="text-[15px] font-semibold leading-tight tracking-[0.04em] text-foreground">
          HAK
        </span>
        <span className="text-[10px] font-medium uppercase leading-tight tracking-[0.16em] text-dim">
          Horse and King
        </span>
      </span>
    </Link>
  );
}

interface SessionUser {
  name?: string | null;
  email?: string | null;
}

/**
 * Profile menu, shared by the sidebar account row and the top bar avatar.
 * `trigger` is cloned by Radix as the menu button.
 */
function ProfileMenu({
  sessionUser,
  sessionLoaded,
  trigger,
  align = "end",
}: {
  sessionUser: SessionUser | null;
  sessionLoaded: boolean;
  trigger: React.ReactElement;
  align?: "start" | "end";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-56">
        <DropdownMenuLabel className="truncate text-xs text-muted-foreground">
          {!sessionLoaded
            ? "Checking session…"
            : sessionUser
              ? (sessionUser.name ?? sessionUser.email ?? "Signed in")
              : "Not signed in"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings2 className="size-4" />
            Settings
          </Link>
        </DropdownMenuItem>
        {sessionUser ? (
          <DropdownMenuItem
            onSelect={(event) => {
              // Keep the menu open until the server action answers;
              // sign-out itself redirects to the home page.
              event.preventDefault();
              void signOutAction();
            }}
          >
            <LogOut className="size-4" />
            Sign out
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild>
            <Link href="/signin">
              <UserRound className="size-4" />
              Sign in
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AvatarMark({ user }: { user: SessionUser | null }) {
  const initial = (user?.name ?? user?.email ?? "").trim().charAt(0).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-xs font-semibold text-foreground"
    >
      {initial || <UserRound className="size-3.5 text-muted-foreground" />}
    </span>
  );
}

/**
 * Application chrome: fixed grouped sidebar on desktop, slide-over drawer on
 * mobile, and a slim top bar carrying the breadcrumb, theme toggle and
 * profile menu.
 *
 * `/` is the game picker splash and renders bare (no sidebar or top bar).
 * Everything else keeps the same shell; Ludo routes swap in their own
 * navigation group and a `HAK › Ludo › page` breadcrumb (D22).
 *
 * The profile menu reflects the real Auth.js session (Phase 5): it fetches
 * `/api/auth/session` once per navigation, offers working sign-in /
 * sign-out, and — when a session appears — posts to `/api/auth/claim` so
 * games saved before sign-in merge into the account (D12). While the
 * session is being checked the menu says so instead of guessing.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <>{children}</>;
  return <AppChrome pathname={pathname}>{children}</AppChrome>;
}

function AppChrome({
  pathname,
  children,
}: {
  pathname: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  /** Identity the claim was already posted for — one claim per sign-in. */
  const claimedRef = useRef<string | null>(null);

  const sidebarCollapsed = useSettings((s) => s.sidebarCollapsed);
  const focusMode = useSettings((s) => s.focusMode);
  const toggleSidebarCollapsed = useSettings((s) => s.toggleSidebarCollapsed);
  const toggleFocusMode = useSettings((s) => s.toggleFocusMode);

  const ludo = isLudoPath(pathname);
  const checkers = isCheckersPath(pathname);
  const uno = isUnoPath(pathname);
  const doodle = isDoodlePath(pathname);
  const snake = isSnakePath(pathname);
  const gameShell = ludo || checkers || uno || doodle || snake;
  const navGroups = snake
    ? SNAKE_NAV_GROUPS
    : ludo
      ? LUDO_NAV_GROUPS
      : checkers
        ? CHECKERS_NAV_GROUPS
        : uno
          ? UNO_NAV_GROUPS
          : doodle
            ? DOODLE_NAV_GROUPS
            : CHESS_NAV_GROUPS;
  const gameHref = snake
    ? "/snake-and-ladders"
    : ludo
      ? "/ludo"
      : checkers
        ? "/checkers"
        : uno
          ? "/uno"
          : "/games/doodlerush";
  const gameName = snake
    ? "Snakes & Ladders"
    : ludo
      ? "Ludo"
      : checkers
        ? "Checkers"
        : uno
          ? "UNO"
          : "DoodleRush";
  const footerItems = gameShell ? [] : CHESS_NAV_FOOTER;
  const brandHref = "/";
  const label = pageLabel(pathname);

  // Persisted layout preferences are applied as classes on <html> after mount
  // (not during render) so server HTML and the first client paint agree.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("focus-mode", focusMode);
    root.classList.toggle("sidebar-collapsed", sidebarCollapsed);
  }, [focusMode, sidebarCollapsed]);

  // Focus mode is board-first chrome: Esc always brings the shell back.
  useEffect(() => {
    if (!focusMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") toggleFocusMode();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusMode, toggleFocusMode]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch("/api/auth/session");
        if (!response.ok) {
          throw new Error(`session request failed (${response.status})`);
        }
        const data: { user?: SessionUser } | null = await response.json();
        if (!active) return;
        const user = data?.user ?? null;
        setSessionUser(user);
        if (user) {
          const identity = user.email ?? user.name ?? "";
          if (claimedRef.current !== identity) {
            claimedRef.current = identity;
            // Merge pre-sign-in data into the account. Idempotent server-side
            // and posted once per sign-in; a failed claim clears the guard so
            // the next navigation (or page load) retries.
            void fetch("/api/auth/claim", { method: "POST" })
              .then((claimResponse) =>
                claimResponse.ok ? claimResponse.json() : null,
              )
              .then((claim: { claimed?: boolean } | null) => {
                if (claim?.claimed) {
                  console.info(
                    "[HAK] Games saved before sign-in were merged into your account.",
                    claim,
                  );
                  // Counts and lists were server-rendered before the merge;
                  // re-render them so the dashboard shows the claimed data
                  // without requiring a manual refresh.
                  router.refresh();
                } else if (!claim) {
                  claimedRef.current = null;
                }
              })
              .catch((error) => {
                claimedRef.current = null;
                console.warn(
                  "[HAK] Could not merge pre-sign-in games yet; it will retry on the next navigation.",
                  error,
                );
              });
          }
        } else {
          // Signed out: the next sign-in must claim again.
          claimedRef.current = null;
        }
      } catch (error) {
        if (active) {
          console.warn(
            "[HAK] Session unavailable; showing the signed-out state.",
            error,
          );
        }
      } finally {
        if (active) setSessionLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
    // Re-checked on every navigation, not just on mount: signing in and
    // out both redirect through a server action — a soft navigation that
    // never remounts this component — so without `pathname` the menu would
    // keep showing the session of the document it first loaded on. The
    // claim is still posted only once per sign-in (`claimedRef` guards it).
  }, [pathname, router]);

  const accountRow = (
    <ProfileMenu
      sessionUser={sessionUser}
      sessionLoaded={sessionLoaded}
      trigger={
        <button
          type="button"
          aria-label="Open profile menu"
          className="account-row flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <AvatarMark user={sessionUser} />
          <span className="account-text min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-sidebar-accent-foreground">
              {!sessionLoaded
                ? "Checking…"
                : sessionUser
                  ? (sessionUser.name ?? sessionUser.email ?? "Account")
                  : "Sign in"}
            </span>
            <span className="block truncate text-xs text-dim">
              {!sessionLoaded
                ? "Session"
                : sessionUser
                  ? "Signed in"
                  : "Play as guest"}
            </span>
          </span>
          <ChevronRight
            aria-hidden="true"
            className="account-chevron size-3.5 shrink-0 text-dim"
          />
        </button>
      }
    />
  );

  return (
    <div className="flex min-h-screen w-full">
      {/* Desktop sidebar */}
      <aside className="app-sidebar sticky top-0 hidden h-screen w-[15rem] shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex xl:w-[15.5rem]">
        <div className="px-3 pb-4 pt-5">
          <Brand href={brandHref} />
        </div>
        <div className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-3 pt-2">
          <NavList groups={navGroups} pathname={pathname} />
        </div>
        <div className="border-t border-sidebar-border bg-black/[0.08] p-2">
          {footerItems.map((item) => (
            <NavItemLink key={item.href} item={item} pathname={pathname} />
          ))}
          <div className={footerItems.length > 0 ? "mt-1" : undefined}>
            {accountRow}
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="app-header sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border/80 bg-background/75 px-4 backdrop-blur-xl lg:px-6">
          {/* Mobile menu */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0">
              <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
                <Brand href={brandHref} />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                >
                  <X className="size-4" />
                </Button>
              </div>
              <div className="scrollbar-thin flex-1 overflow-y-auto px-3 py-4">
                <NavList
                  groups={navGroups}
                  pathname={pathname}
                  onNavigate={() => setMobileOpen(false)}
                />
              </div>
              <div className="border-t border-sidebar-border p-2">
                {footerItems.map((item) => (
                  <NavItemLink
                    key={item.href}
                    item={item}
                    pathname={pathname}
                    onNavigate={() => setMobileOpen(false)}
                  />
                ))}
                <div className={footerItems.length > 0 ? "mt-1" : undefined}>
                  {accountRow}
                </div>
              </div>
            </SheetContent>
          </Sheet>

          {/* Breadcrumb: root › [game ›] current page */}
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
            {gameShell ? (
              <>
                <Link
                  href="/"
                  className="hidden text-sm text-dim transition-colors hover:text-foreground sm:inline"
                >
                  HAK
                </Link>
                <ChevronRight
                  aria-hidden="true"
                  className="hidden size-3.5 shrink-0 text-dim sm:block"
                />
                <Link
                  href={gameHref}
                  className="hidden text-sm text-dim transition-colors hover:text-foreground sm:inline"
                >
                  {gameName}
                </Link>
                <ChevronRight
                  aria-hidden="true"
                  className="hidden size-3.5 shrink-0 text-dim sm:block"
                />
              </>
            ) : (
              <>
                <span className="hidden text-sm text-dim sm:inline">HAK</span>
                <ChevronRight
                  aria-hidden="true"
                  className="hidden size-3.5 shrink-0 text-dim sm:block"
                />
              </>
            )}
            <span className="truncate text-sm font-medium text-foreground">
              {label}
            </span>
          </nav>

          <div className="ml-auto flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-pressed={sidebarCollapsed}
              onClick={toggleSidebarCollapsed}
            >
              <PanelLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              aria-label="Enter focus mode"
              title="Focus mode — hide the sidebar and top bar"
              onClick={toggleFocusMode}
            >
              <Maximize2 className="size-4" />
            </Button>
            <ThemeToggle />
            <ProfileMenu
              sessionUser={sessionUser}
              sessionLoaded={sessionLoaded}
              trigger={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  aria-label="Open profile menu"
                >
                  <AvatarMark user={sessionUser} />
                </Button>
              }
            />
          </div>
        </header>

        <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      </div>

      {/* Focus-mode exit pill: CSS shows it only while `html.focus-mode` is
          active (>= lg), so there is no hydration-dependent rendering. */}
      <button
        type="button"
        onClick={toggleFocusMode}
        className="focus-exit fixed bottom-4 right-4 z-50 items-center gap-1.5 rounded-full border border-border bg-surface/90 px-3.5 py-2 text-xs font-medium text-foreground shadow-[0_1px_0_0_rgb(255_255_255/0.05)_inset,0_16px_36px_-18px_rgb(0_0_0/0.8)] backdrop-blur-xl transition-colors hover:border-primary/40 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        aria-label="Exit focus mode"
        title="Exit focus mode (Esc)"
      >
        <Minimize2 aria-hidden="true" className="size-3.5" />
        Exit focus
        <kbd className="ml-1 rounded border border-border px-1 font-mono text-xs text-dim">
          Esc
        </kbd>
      </button>
    </div>
  );
}
