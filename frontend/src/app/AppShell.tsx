import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { api } from "../api/client";
import {
  CanvasIcon,
  CloseIcon,
  CommandIcon,
  DiscoveryIcon,
  DocsIcon,
  ImportIcon,
  MenuIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from "../icons/nav";
import { applyTheme, resolveTheme, setTheme, type ResolvedTheme } from "../theme";
import { CommandsProvider, useCommands, useRegisterCommands } from "./commands";
import { useHotkeys } from "./hotkeys";
import { ActionsSlotContext } from "./TopbarActions";
import type { Canvas } from "../api/types";
import "./shell.css";

const NAV = [
  { to: "/canvas", label: "Canvas", Icon: CanvasIcon },
  { to: "/discovery", label: "Discovery", Icon: DiscoveryIcon },
  { to: "/import", label: "Import", Icon: ImportIcon },
  { to: "/docs", label: "Docs", Icon: DocsIcon },
  { to: "/settings", label: "Settings", Icon: SettingsIcon },
];

export default function AppShell() {
  return (
    <CommandsProvider>
      <Shell />
    </CommandsProvider>
  );
}

function Shell() {
  const [meta, setMeta] = useState<{ app_name: string; version: string } | null>(null);
  const [theme, setThemeState] = useState<ResolvedTheme>(() => resolveTheme());
  const [menuOpen, setMenuOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const palette = useCommands();
  const paletteOpen = palette?.open ?? false;
  const setNotice = palette?.setNotice;
  const [canvases, setCanvases] = useState<Canvas[]>([]);

  useHotkeys({ "g c": () => navigate("/canvas") });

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
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const appName = meta?.app_name ?? "Gridhaven";
  const current = NAV.find((n) => location.pathname.startsWith(n.to));
  const title =
    current?.label ??
    (location.pathname === "/dev/faceplates" ? "Faceplates" : "Not found");

  useEffect(() => {
    document.title = `${title} - ${appName}`;
  }, [title, appName]);

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  }

  useRegisterCommands(
    [
      ...NAV.map((n) => ({
        id: `nav:${n.to}`,
        label: `Navigate to ${n.label}`,
        group: "Navigate" as const,
        hint: n.to === "/canvas" ? "G C" : undefined,
        run: () => navigate(n.to),
      })),
      ...canvases.map((c) => ({
        id: `canvas:${c.id}`,
        label: `Open canvas: ${c.name}`,
        group: "Navigate" as const,
        run: () => navigate(`/canvas/${c.id}`),
      })),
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
        run: () => navigate("/discovery", { state: { focusScan: Date.now() } }),
      },
      {
        id: "discovery:proxmox",
        label: "Import from Proxmox",
        group: "Devices" as const,
        run: () => navigate("/discovery", { state: { focusProxmox: Date.now() } }),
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
      {
        id: "docs:search",
        label: "Search docs",
        group: "Docs" as const,
        run: () => navigate("/docs", { state: { focusSearch: Date.now() } }),
      },
      {
        id: "docs:new",
        label: "New docs page",
        group: "Docs" as const,
        run: () => navigate("/docs", { state: { newPage: Date.now() } }),
      },
      {
        id: "app:theme",
        label: "Toggle theme",
        group: "App" as const,
        run: toggleTheme,
      },
    ],
    [canvases, theme, navigate],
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
        <button
          type="button"
          className="icon-btn"
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          onClick={toggleTheme}
        >
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
      </header>
      <aside className={`sidebar${menuOpen ? " is-open" : ""}`} id="primary-nav">
        <div className="sidebar__brand">{appName}</div>
        <nav aria-label="Primary" className="sidebar__nav">
          {NAV.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className="navlink" title={label} onClick={() => setMenuOpen(false)}>
              <Icon />
              <span className="navlink__label">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar__foot num">{meta ? `v${meta.version}` : ""}</div>
      </aside>
      <main id="main" className="main" tabIndex={-1}>
        <ActionsSlotContext.Provider value={slot}>
          <Outlet />
        </ActionsSlotContext.Provider>
      </main>
    </div>
  );
}
