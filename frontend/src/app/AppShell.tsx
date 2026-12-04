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
import { CloseIcon, CommandIcon, MenuIcon } from "../icons/nav";
import {
  THEME_CHOICES,
  applyTheme,
  registerThemeSync,
  setTheme,
  syncThemeFromServer,
} from "../theme";
import { compareHref, getCompareSelection } from "../models/compare";
import { CommandsProvider, useCommands, useRegisterCommands } from "./commands";
import { useHotkeys } from "./hotkeys";
import { NAV, NAV_GROUPS, SHARE_NAV } from "./nav";
import PageLoading from "./PageLoading";
import ThemeSwitcher, { themeLabel } from "./ThemeSwitcher";
import { ActionsSlotContext } from "./TopbarActions";
import type { Canvas } from "../api/types";
import "./shell.css";

const stamp = () => Date.now();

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
  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: readOnly ? g.items.filter((n) => SHARE_NAV.has(n.to)) : g.items,
  })).filter((g) => g.items.length > 0);
  const nav = groups.flatMap((g) => g.items.map((n) => ({ ...n, group: g.label, href: `${base}${n.to}` })));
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
        keywords: [n.group, ...(n.keywords ?? [])],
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
              id: "models:compare",
              label: "Models: compare selected",
              group: "Navigate" as const,
              run: () => navigate(compareHref(getCompareSelection())),
            },
            {
              id: "services:down",
              label: "Services: only down",
              group: "Navigate" as const,
              run: () => navigate("/services?down=1"),
            },
            {
              id: "health:problems",
              label: "Health: problems only",
              group: "Navigate" as const,
              run: () => navigate("/health?problems=1"),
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
              id: "power:new",
              label: "New UPS",
              group: "Navigate" as const,
              run: () => navigate("/power?new=1"),
            },
            {
              id: "updates:security",
              label: "Updates: security only",
              group: "Navigate" as const,
              run: () => navigate("/updates?security=1"),
            },
            {
              id: "configs:new",
              label: "New config snapshot",
              group: "Navigate" as const,
              run: () => navigate("/configs?new=1"),
            },
            {
              id: "logs:errors",
              label: "Logs: errors only",
              group: "Navigate" as const,
              run: () => navigate("/logs?severity=3"),
            },
            {
              id: "media:upload",
              label: "Upload media",
              group: "Navigate" as const,
              run: () => navigate("/media?upload=1"),
            },
            {
              id: "racks:new",
              label: "New rack",
              group: "Navigate" as const,
              run: () => navigate("/racks?new=1"),
            },
            {
              id: "floorplans:new",
              label: "New floor plan",
              group: "Navigate" as const,
              run: () => navigate("/floor-plans?new=1"),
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
              id: "domains:new",
              label: "New domain",
              group: "Navigate" as const,
              run: () => navigate("/domains?new=1"),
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
              id: "alerts:new-target",
              label: "Alerts: add target",
              group: "Navigate" as const,
              run: () => navigate("/alerts?new-target=1"),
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
              id: "models:import",
              label: "Models: import YAML",
              group: "Devices" as const,
              run: () => navigate("/models", { state: { importYaml: stamp() } }),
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
          {groups.map((g) => (
            <div key={g.id} role="group" aria-labelledby={`nav-group-${g.id}`} className="sidebar__section">
              <h2 className="sidebar__group" id={`nav-group-${g.id}`}>
                {g.label}
              </h2>
              {g.items.map(({ to, label, Icon }) => (
                <NavLink key={to} to={`${base}${to}`} className="navlink" title={label} onClick={() => setMenuOpen(false)}>
                  <Icon />
                  <span className="navlink__label">{label}</span>
                </NavLink>
              ))}
            </div>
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
