import { Suspense, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { api } from "../api/client";
import { AuthContext } from "../auth/context";
import { useBasePath, useReadOnly } from "../auth/readOnly";
import { registerCanvasPatternSync, syncCanvasPatternFromServer } from "../canvas/canvasPattern";
import {
  LINK_STYLE_CHOICES,
  registerLinkStyleSync,
  setLinkStyle,
  syncLinkStyleFromServer,
} from "../canvas/linkStyle";
import {
  CanvasIcon,
  CloseIcon,
  CommandIcon,
  DiscoveryIcon,
  DocsIcon,
  ModelsIcon,
  ImportIcon,
  MenuIcon,
  ServicesIcon,
  HealthIcon,
  BackupsIcon,
  PowerIcon,
  UpdatesIcon,
  ConfigsIcon,
  LogsIcon,
  MediaIcon,
  RackIcon,
  FloorPlanIcon,
  IpIcon,
  DomainsIcon,
  ExposureIcon,
  AlertsIcon,
  SettingsIcon,
} from "../icons/nav";
import {
  THEME_CHOICES,
  applyTheme,
  registerThemeSync,
  setTheme,
  syncThemeFromServer,
} from "../theme";
import { CommandsProvider, useCommands, useRegisterCommands } from "./commands";
import { useHotkeys } from "./hotkeys";
import PageLoading from "./PageLoading";
import ThemeSwitcher, { themeLabel } from "./ThemeSwitcher";
import { ActionsSlotContext } from "./TopbarActions";
import type { Canvas } from "../api/types";
import "./shell.css";

const NAV = [
  { to: "/canvas", label: "Canvas", Icon: CanvasIcon },
  { to: "/services", label: "Services", Icon: ServicesIcon },
  { to: "/health", label: "Health", Icon: HealthIcon },
  { to: "/backups", label: "Backups", Icon: BackupsIcon },
  { to: "/power", label: "Power", Icon: PowerIcon },
  { to: "/updates", label: "Updates", Icon: UpdatesIcon },
  { to: "/configs", label: "Configs", Icon: ConfigsIcon },
  { to: "/logs", label: "Logs", Icon: LogsIcon },
  { to: "/media", label: "Media", Icon: MediaIcon },
  { to: "/racks", label: "Racks", Icon: RackIcon },
  { to: "/floor-plans", label: "Floor plans", Icon: FloorPlanIcon },
  { to: "/ip", label: "IP addresses", Icon: IpIcon },
  { to: "/domains", label: "Domains", Icon: DomainsIcon },
  { to: "/exposure", label: "Exposure", Icon: ExposureIcon },
  { to: "/alerts", label: "Alerts", Icon: AlertsIcon },
  { to: "/discovery", label: "Discovery", Icon: DiscoveryIcon },
  { to: "/import", label: "Import", Icon: ImportIcon },
  { to: "/docs", label: "Docs", Icon: DocsIcon },
  { to: "/models", label: "Models", Icon: ModelsIcon },
  { to: "/settings", label: "Settings", Icon: SettingsIcon },
];

const stamp = () => Date.now();

const SHARE_NAV = new Set(["/canvas", "/docs"]);

export default function AppShell() {
  return (
    <CommandsProvider>
      <Shell />
    </CommandsProvider>
  );
}

function Shell() {
  const readOnly = useReadOnly();
  const base = useBasePath();
  const auth = useContext(AuthContext);
  const [meta, setMeta] = useState<{ app_name: string; version: string } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const palette = useCommands();
  const paletteOpen = palette?.open ?? false;
  const setNotice = palette?.setNotice;
  const [canvases, setCanvases] = useState<Canvas[]>([]);

  useHotkeys({ "g c": () => navigate(`${base}/canvas`) });

  useEffect(() => {
    if (!paletteOpen || !setNotice) return;
    let live = true;
    setNotice("Loading canvases");
    api.canvases
      .list()
      .then((list) => {
        if (!live) return;
        setCanvases(Array.isArray(list) ? list : []);
        setNotice(Array.isArray(list) ? null : "Canvases unavailable");
      })
      .catch(() => {
        if (!live) return;
        setCanvases([]);
        setNotice("Canvases unavailable");
      });
    return () => {
      live = false;
      setNotice(null);
    };
  }, [paletteOpen, setNotice]);

  useEffect(() => {
    applyTheme();
  }, []);

  useEffect(() => {
    if (readOnly) return;
    registerThemeSync((c) => api.settings.putUi({ theme: c }));
    registerCanvasPatternSync((p) => api.settings.putUi({ canvas_pattern: p }));
    registerLinkStyleSync((s) => api.settings.putUi({ link_style: s }));
    // One GET feeds both the theme and the canvas pattern.
    const ui = Promise.resolve(api.settings.getUi());
    ui.catch(() => {});
    void syncThemeFromServer(() => ui);
    void syncCanvasPatternFromServer(() => ui);
    void syncLinkStyleFromServer(() => ui);
    return () => {
      registerThemeSync(null);
      registerCanvasPatternSync(null);
      registerLinkStyleSync(null);
    };
  }, [readOnly]);

  useEffect(() => {
    if (readOnly) return;
    let live = true;
    api
      .meta()
      .then((m) => {
        if (live) setMeta(m);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [readOnly]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const appName = meta?.app_name ?? "Gridhaven";
  const nav = (readOnly ? NAV.filter((n) => SHARE_NAV.has(n.to)) : NAV).map((n) => ({
    ...n,
    href: `${base}${n.to}`,
  }));
  const inner = base && location.pathname.startsWith(base) ? location.pathname.slice(base.length) : location.pathname;
  const current = NAV.find((n) => inner.startsWith(n.to));
  const title = current?.label ?? (import.meta.env.DEV && inner === "/dev/faceplates" ? "Faceplates" : "Not found");
  const username = auth?.status?.username ?? null;

  async function logOut() {
    if (!auth) return;
    try {
      await auth.logout();
    } catch {
      // The session may already be gone; leave for the login screen either way.
    }
    void navigate("/login", { replace: true });
  }

  useEffect(() => {
    document.title = `${title} - ${appName}`;
  }, [title, appName]);

  useRegisterCommands(
    [
      ...nav.map((n) => ({
        id: `nav:${n.to}`,
        label: `Navigate to ${n.label}`,
        group: "Navigate" as const,
        hint: n.to === "/canvas" ? "G C" : undefined,
        run: () => navigate(n.href),
      })),
      ...canvases.map((c) => ({
        id: `canvas:${c.id}`,
        label: `Open canvas: ${c.name}`,
        group: "Navigate" as const,
        run: () => navigate(`${base}/canvas/${c.id}`),
      })),
      ...(readOnly
        ? []
        : [
            {
              id: "services:go",
              label: "Go to Services",
              group: "Navigate" as const,
              run: () => navigate("/services"),
            },
            {
              id: "services:down",
              label: "Services: only down",
              group: "Navigate" as const,
              run: () => navigate("/services?down=1"),
            },
            {
              id: "health:go",
              label: "Go to Health",
              group: "Navigate" as const,
              run: () => navigate("/health"),
            },
            {
              id: "health:problems",
              label: "Health: problems only",
              group: "Navigate" as const,
              run: () => navigate("/health?problems=1"),
            },
            {
              id: "backups:go",
              label: "Go to Backups",
              group: "Navigate" as const,
              run: () => navigate("/backups"),
            },
            {
              id: "backups:new",
              label: "New backup job",
              group: "Navigate" as const,
              run: () => navigate("/backups?new=1"),
            },
            {
              id: "backups:problems",
              label: "Backups: problems only",
              group: "Navigate" as const,
              run: () => navigate("/backups?problems=1"),
            },
            {
              id: "power:go",
              label: "Go to Power",
              group: "Navigate" as const,
              run: () => navigate("/power"),
            },
            {
              id: "power:new",
              label: "New UPS",
              group: "Navigate" as const,
              run: () => navigate("/power?new=1"),
            },
            {
              id: "updates:go",
              label: "Go to Updates",
              group: "Navigate" as const,
              run: () => navigate("/updates"),
            },
            {
              id: "updates:security",
              label: "Updates: security only",
              group: "Navigate" as const,
              run: () => navigate("/updates?security=1"),
            },
            {
              id: "configs:go",
              label: "Go to Configs",
              group: "Navigate" as const,
              run: () => navigate("/configs"),
            },
            {
              id: "configs:new",
              label: "New config snapshot",
              group: "Navigate" as const,
              run: () => navigate("/configs?new=1"),
            },
            {
              id: "logs:go",
              label: "Go to Logs",
              group: "Navigate" as const,
              run: () => navigate("/logs"),
            },
            {
              id: "logs:errors",
              label: "Logs: errors only",
              group: "Navigate" as const,
              run: () => navigate("/logs?severity=3"),
            },
            {
              id: "media:go",
              label: "Go to Media",
              group: "Navigate" as const,
              run: () => navigate("/media"),
            },
            {
              id: "media:upload",
              label: "Upload media",
              group: "Navigate" as const,
              run: () => navigate("/media?upload=1"),
            },
            {
              id: "racks:go",
              label: "Go to Racks",
              group: "Navigate" as const,
              run: () => navigate("/racks"),
            },
            {
              id: "racks:new",
              label: "New rack",
              group: "Navigate" as const,
              run: () => navigate("/racks?new=1"),
            },
            {
              id: "floorplans:go",
              label: "Go to Floor plans",
              group: "Navigate" as const,
              run: () => navigate("/floor-plans"),
            },
            {
              id: "floorplans:new",
              label: "New floor plan",
              group: "Navigate" as const,
              run: () => navigate("/floor-plans?new=1"),
            },
            {
              id: "ip:go",
              label: "Go to IP addresses",
              group: "Navigate" as const,
              run: () => navigate("/ip"),
            },
            {
              id: "ip:new-subnet",
              label: "New subnet",
              group: "Navigate" as const,
              run: () => navigate("/ip?new=subnet"),
            },
            {
              id: "ip:import-leases",
              label: "Import DHCP leases",
              group: "Navigate" as const,
              run: () => navigate("/ip?import=1"),
            },
            {
              id: "domains:go",
              label: "Go to Domains",
              group: "Navigate" as const,
              run: () => navigate("/domains"),
            },
            {
              id: "domains:new",
              label: "New domain",
              group: "Navigate" as const,
              run: () => navigate("/domains?new=1"),
            },
            {
              id: "exposure:go",
              label: "Go to Exposure",
              group: "Navigate" as const,
              run: () => navigate("/exposure"),
            },
            {
              id: "exposure:new",
              label: "New exposure",
              group: "Navigate" as const,
              run: () => navigate("/exposure?new=1"),
            },
            {
              id: "exposure:import",
              label: "Import tunnel ingress",
              group: "Navigate" as const,
              run: () => navigate("/exposure?import=1"),
            },
            {
              id: "alerts:go",
              label: "Go to Alerts",
              group: "Navigate" as const,
              run: () => navigate("/alerts"),
            },
            {
              id: "alerts:new-target",
              label: "Alerts: add target",
              group: "Navigate" as const,
              run: () => navigate("/alerts?new-target=1"),
            },
            {
              id: "discovery:go",
              label: "Go to Discovery",
              group: "Navigate" as const,
              run: () => navigate("/discovery"),
            },
            {
              id: "discovery:scan",
              label: "Start network scan",
              group: "Devices" as const,
              run: () => navigate("/discovery", { state: { focusScan: stamp() } }),
            },
            {
              id: "discovery:proxmox",
              label: "Import from Proxmox",
              group: "Devices" as const,
              run: () => navigate("/discovery", { state: { focusProxmox: stamp() } }),
            },
            {
              id: "models:go",
              label: "Go to Models",
              group: "Navigate" as const,
              run: () => navigate("/models"),
            },
            {
              id: "models:import",
              label: "Models: import YAML",
              group: "Devices" as const,
              run: () => navigate("/models", { state: { importYaml: stamp() } }),
            },
            {
              id: "import:go",
              label: "Go to Import",
              group: "Navigate" as const,
              run: () => navigate("/import"),
            },
            {
              id: "import:file",
              label: "Import devices from file",
              group: "Devices" as const,
              run: () => navigate("/import"),
            },
          ]),
      {
        id: "docs:search",
        label: "Search docs",
        group: "Docs" as const,
        run: () => navigate(`${base}/docs`, { state: { focusSearch: stamp() } }),
      },
      ...(readOnly
        ? []
        : [
            {
              id: "docs:new",
              label: "New docs page",
              group: "Docs" as const,
              run: () => navigate("/docs", { state: { newPage: stamp() } }),
            },
          ]),
      ...(readOnly
        ? []
        : [
            {
              id: "settings:token",
              label: "Create API token",
              group: "App" as const,
              run: () => navigate("/settings", { state: { focusToken: stamp() } }),
            },
            {
              id: "settings:appearance",
              label: "Settings: Appearance",
              group: "App" as const,
              run: () => navigate("/settings", { state: { focusTheme: stamp() } }),
            },
            {
              id: "settings:share",
              label: "Manage share link",
              group: "App" as const,
              run: () => navigate("/settings", { state: { focusShare: stamp() } }),
            },
          ]),
      ...THEME_CHOICES.map((c) => ({
        id: `theme:${c}`,
        label: `theme: ${themeLabel(c)}`,
        group: "App" as const,
        run: () => setTheme(c),
      })),
      ...LINK_STYLE_CHOICES.map((s) => ({
        id: `link-style:${s}`,
        label: `link style: ${s}`,
        group: "App" as const,
        run: () => void setLinkStyle(s),
      })),
    ],
    [canvases, navigate, readOnly, base],
  );

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <button
          type="button"
          className="icon-btn topbar__menu"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="primary-nav"
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? <CloseIcon /> : <MenuIcon />}
        </button>
        <h1 className="topbar__title">{title}</h1>
        <div className="topbar__actions" ref={setSlot} />
        {readOnly && <span className="topbar__badge">Read-only</span>}
        {!readOnly && username && (
          <span className="topbar__user" title="Signed in as">
            {username}
          </span>
        )}
        {!readOnly && auth && (
          <button type="button" className="btn btn--secondary topbar__logout" onClick={() => void logOut()}>
            Log out
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label="Command palette"
          title="Command palette (Ctrl K)"
          aria-haspopup="dialog"
          onClick={() => palette?.openPalette()}
        >
          <CommandIcon />
        </button>
        <ThemeSwitcher />
      </header>
      <aside className={`sidebar${menuOpen ? " is-open" : ""}`} id="primary-nav">
        <div className="sidebar__brand">{appName}</div>
        <nav aria-label="Primary" className="sidebar__nav">
          {nav.map(({ to, href, label, Icon }) => (
            <NavLink key={to} to={href} className="navlink" title={label} onClick={() => setMenuOpen(false)}>
              <Icon />
              <span className="navlink__label">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__foot num">{meta ? `v${meta.version}` : ""}</div>
      </aside>
      <main id="main" className="main" tabIndex={-1}>
        <ActionsSlotContext.Provider value={slot}>
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </ActionsSlotContext.Provider>
      </main>
    </div>
  );
}
