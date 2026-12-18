import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckSquare,
  ClipboardList,
  FileBarChart2,
  FolderKanban,
  GanttChartSquare,
  Keyboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Rocket,
  Search,
  Settings,
  Sun,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { api, useRoadmap } from "../lib/api";
import { useConnection } from "../lib/connection";
import { usePrefs, type ThemeChoice } from "../lib/theme";
import { clientOptions, useScope } from "../lib/scope";
import { cn } from "../lib/cn";
import { Select } from "./ui";
import { CommandPalette } from "./CommandPalette";
import { NotificationsBell } from "./Notifications";
import { ShortcutsDialog } from "./ShortcutsDialog";

type Tone = "brand" | "sky" | "green" | "coral" | "amber" | "lavender" | "teal" | "red";
type NavItem = { to: string; label: string; Icon: LucideIcon; tone: Tone };
// Each module has its own icon colour; full class names so Tailwind keeps them.
const TONE_ICON: Record<Tone, string> = {
  brand: "text-brand",
  sky: "text-sky",
  green: "text-green",
  coral: "text-coral",
  amber: "text-amber",
  lavender: "text-lavender",
  teal: "text-teal",
  red: "text-red",
};
type NavGroup = { label: string; teamOnly: boolean; items: NavItem[] };

// Grouped the way people work: day-to-day first, administration last.
const GROUPS: NavGroup[] = [
  {
    label: "Home",
    teamOnly: false,
    items: [
      { to: "/roadmap", label: "Roadmap", Icon: GanttChartSquare, tone: "brand" },
      { to: "/projects", label: "Projects", Icon: FolderKanban, tone: "sky" },
    ],
  },
  {
    label: "Work",
    teamOnly: false,
    items: [
      { to: "/tasks", label: "Tasks", Icon: CheckSquare, tone: "green" },
      { to: "/releases", label: "Releases", Icon: Rocket, tone: "coral" },
      { to: "/requests", label: "Requests", Icon: ClipboardList, tone: "amber" },
      { to: "/report", label: "Reports", Icon: FileBarChart2, tone: "lavender" },
    ],
  },
  {
    label: "Admin",
    teamOnly: true,
    items: [
      { to: "/clients", label: "Clients", Icon: Building2, tone: "teal" },
      { to: "/people", label: "People", Icon: Users, tone: "red" },
    ],
  },
];

const SIDEBAR_KEY = "roadmap.sidebar";

export function Shell({ children }: { children: ReactNode }) {
  const scope = useScope();
  const { theme, setTheme } = usePrefs();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const connection = useConnection();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === "collapsed");
  const [userMenu, setUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Close the mobile drawer and user menu when the page changes.
  useEffect(() => {
    setDrawerOpen(false);
    setUserMenu(false);
  }, [location.pathname]);

  // Close the user menu on an outside click.
  useEffect(() => {
    if (!userMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!userMenuRef.current?.contains(e.target as Node)) setUserMenu(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [userMenu]);

  const roadmap = useRoadmap({ view: "team", clientId: null });
  const clients = clientOptions(roadmap.data);
  const clientView = scope.view === "client";
  const clientName = clients.find((c) => c.id === scope.activeClientId)?.name ?? scope.me.clientName ?? "";
  const groups = GROUPS.filter((g) => !g.teamOnly || scope.isTeam);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "expanded");
  }

  async function signOut() {
    await api.logout().catch(() => {});
    qc.clear();
    navigate("/login", { replace: true });
  }

  const themeChoices: Array<{ value: ThemeChoice; label: string; Icon: LucideIcon }> = [
    { value: "light", label: "Light", Icon: Sun },
    { value: "dark", label: "Dark", Icon: Moon },
    { value: "system", label: "System", Icon: Monitor },
  ];
  const nextTheme: ThemeChoice = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";

  // One navigation list, used by the desktop sidebar (collapsible) and the mobile drawer.
  const navigation = (showLabels: boolean) => (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          {showLabels ? (
            <p className="px-3 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted">{group.label}</p>
          ) : (
            <span className="mx-auto mb-1 h-px w-6 bg-line" aria-hidden="true" />
          )}
          {group.items.map(({ to, label, Icon, tone }) => (
            <NavLink
              key={to}
              to={to}
              aria-label={label}
              title={showLabels ? undefined : label}
              className={({ isActive }) =>
                cn(
                  "flex h-9 items-center gap-3 rounded-input px-3 text-sm font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink",
                  !showLabels && "justify-center px-0",
                  isActive && "bg-brand-soft font-semibold text-brand-dark hover:bg-brand-soft hover:text-brand-dark",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={18} className={cn("shrink-0", isActive ? "text-brand" : TONE_ICON[tone])} aria-hidden="true" />
                  {showLabels && <span className="truncate">{label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </div>
      ))}
    </div>
  );

  const footer = (showLabels: boolean) => (
    <div className="flex flex-col gap-3">
      {showLabels ? (
        <div role="radiogroup" aria-label="Theme" className="flex rounded-input border border-line bg-canvas p-0.5">
          {themeChoices.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={theme === value}
              onClick={() => setTheme(value)}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-small px-2 py-1.5 text-xs font-semibold transition-colors",
                theme === value ? "bg-surface text-ink shadow-elevated" : "text-ink-2 hover:text-ink",
              )}
            >
              <Icon size={13} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      ) : (
        <ShellButton label={`Theme: ${theme}. Switch to ${nextTheme}`} onClick={() => setTheme(nextTheme)}>
          {theme === "dark" ? <Moon size={16} /> : theme === "light" ? <Sun size={16} /> : <Monitor size={16} />}
        </ShellButton>
      )}
      <div className={cn("flex items-center gap-3 rounded-card border border-line bg-canvas p-2", !showLabels && "justify-center border-0 bg-transparent p-0")}>
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark" aria-hidden="true">
          {initialsOf(scope.me.name)}
        </span>
        {showLabels && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{scope.me.name}</span>
              <span className="block truncate text-xs text-ink-2">{scope.me.email}</span>
            </span>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full">
      {/* Desktop sidebar: full width with labels, or a compact icon rail. */}
      <aside
        aria-label="Sidebar"
        className={cn(
          "no-print hidden shrink-0 flex-col gap-4 border-r border-line bg-surface px-3 py-4 transition-[width] duration-150 md:flex",
          collapsed ? "w-[72px]" : "w-[240px]",
        )}
      >
        <div className={cn("flex items-center gap-2 px-1", collapsed ? "flex-col" : "justify-between")}>
          <div className="flex items-center gap-2.5 px-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-input bg-brand-gradient text-xs font-bold text-brand-ink" aria-hidden="true">OM</span>
            {!collapsed && <span className="truncate text-md font-semibold">OpenMalo</span>}
          </div>
          <ShellButton label={collapsed ? "Expand sidebar" : "Collapse sidebar"} onClick={toggleCollapsed}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </ShellButton>
        </div>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 items-center gap-2 rounded-input border border-line bg-canvas px-3 text-sm text-muted hover:border-line-strong"
          >
            <Search size={14} aria-hidden="true" /> Search
            <kbd className="ml-auto rounded border border-line px-1 text-2xs text-ink-2">⌘K</kbd>
          </button>
        )}
        <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto">
          {navigation(!collapsed)}
        </nav>
        {footer(!collapsed)}
      </aside>

      {/* Small screens: the same navigation in a drawer. */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" className="absolute inset-0 bg-ink/40" aria-label="Close menu" onClick={() => setDrawerOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col gap-4 border-r border-line bg-surface px-3 py-4 shadow-elevated">
            <div className="flex items-center justify-between px-2">
              <span className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-input bg-brand-gradient text-xs font-bold text-brand-ink" aria-hidden="true">OM</span>
                <span className="text-md font-semibold">OpenMalo</span>
              </span>
              <ShellButton label="Close menu" onClick={() => setDrawerOpen(false)}>
                <X size={16} />
              </ShellButton>
            </div>
            <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto">{navigation(true)}</nav>
            {footer(true)}
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar. Client view gets its own tint so the team never confuses the modes. */}
        <header
          className={cn(
            "no-print flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 sm:gap-3 sm:px-5",
            clientView ? "bg-brand-pale" : "bg-surface",
          )}
        >
          <ShellButton label="Open menu" className="md:hidden" onClick={() => setDrawerOpen(true)}>
            <Menu size={18} />
          </ShellButton>

          {scope.isTeam ? (
            <Select
              aria-label="Client"
              value={scope.clientId === null ? "" : String(scope.clientId)}
              onChange={(e) => scope.setClientId(e.target.value === "" ? null : Number(e.target.value))}
              className="max-w-[200px]"
            >
              <option value="">All clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          ) : (
            <span className="max-w-[220px] truncate text-sm font-semibold">{scope.me.clientName}</span>
          )}

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search and jump to anything, Control or Command K"
              className="flex h-9 items-center gap-2 rounded-input border border-line bg-canvas px-3 text-sm text-muted hover:border-line-strong md:hidden"
            >
              <Search size={15} aria-hidden="true" />
            </button>
            <NotificationsBell />
            <ShellButton label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)} className="hidden sm:inline-flex">
              <Keyboard size={16} />
            </ShellButton>

            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={userMenu}
                onClick={() => setUserMenu((v) => !v)}
                aria-label={`Account menu for ${scope.me.name}`}
                className="grid size-9 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark hover:bg-brand-pale"
              >
                {initialsOf(scope.me.name)}
              </button>
              {userMenu && (
                <div role="menu" className="motion-menu absolute right-0 top-full z-50 mt-1.5 w-60 rounded-card border border-line bg-elevated p-1 shadow-menu">
                  <div className="px-3 py-2">
                    <div className="truncate text-sm font-semibold">{scope.me.name}</div>
                    <div className="truncate text-xs text-ink-2">{scope.me.email}</div>
                  </div>
                  <div className="my-1 h-px bg-line" />
                  <button type="button" role="menuitem" onClick={() => navigate("/settings")} className="flex w-full items-center gap-2 rounded-input px-3 py-2 text-left text-sm hover:bg-raised">
                    <Settings size={14} /> Settings
                  </button>
                  <button type="button" role="menuitem" onClick={() => void signOut()} className="flex w-full items-center gap-2 rounded-input px-3 py-2 text-left text-sm hover:bg-raised">
                    <LogOut size={14} /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {clientView && scope.isTeam && (
          <div className="no-print border-b border-line bg-brand-pale px-4 py-2 text-sm text-ink-2" role="note">
            You're seeing what <span className="font-semibold text-ink">{clientName || "this client"}</span> sees. Team notes and internal details are hidden.
          </div>
        )}

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</main>

        <footer className="no-print flex items-center justify-between gap-4 border-t border-line px-4 py-1.5 text-xs text-ink-2">
          <span className="flex items-center gap-2" role="status">
            <span className={cn("size-2 rounded-full", connection === "live" ? "bg-done" : "bg-blocked")} aria-hidden="true" />
            {connection === "live" ? "Live" : "Reconnecting"}
          </span>
          <span>Changes save automatically and everyone sees them</span>
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

/** Icon-only shell button with an accessible name and a tooltip. */
function ShellButton({ label, onClick, children, className }: { label: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn("grid size-8 shrink-0 place-items-center rounded-input text-ink-2 hover:bg-raised hover:text-ink", className)}
    >
      {children}
    </button>
  );
}
