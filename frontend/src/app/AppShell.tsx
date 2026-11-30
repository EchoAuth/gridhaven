import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { api } from "../api/client";
import {
  CanvasIcon,
  CloseIcon,
  DiscoveryIcon,
  DocsIcon,
  MenuIcon,
  MoonIcon,
  SettingsIcon,
  SunIcon,
} from "../icons/nav";
import { applyTheme, resolveTheme, setTheme, type ResolvedTheme } from "../theme";
import { ActionsSlotContext } from "./TopbarActions";
import "./shell.css";

const NAV = [
  { to: "/canvas", label: "Canvas", Icon: CanvasIcon },
  { to: "/discovery", label: "Discovery", Icon: DiscoveryIcon },
  { to: "/docs", label: "Docs", Icon: DocsIcon },
  { to: "/settings", label: "Settings", Icon: SettingsIcon },
];

export default function AppShell() {
  const [meta, setMeta] = useState<{ app_name: string; version: string } | null>(null);
  const [theme, setThemeState] = useState<ResolvedTheme>(() => resolveTheme());
  const [menuOpen, setMenuOpen] = useState(false);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const location = useLocation();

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
