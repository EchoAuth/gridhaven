import { Navigate, createBrowserRouter, type RouteObject } from "react-router";
import AppShell from "./app/AppShell";
import { AuthLayout } from "./auth/AuthProvider";
import RequireAuth from "./auth/RequireAuth";
import CanvasView from "./pages/CanvasView";
import CanvasHome from "./pages/CanvasHome";
import Discovery from "./pages/Discovery";
import DevFaceplates from "./pages/DevFaceplates";
import Docs from "./pages/Docs";
import Import from "./pages/Import";
import DevFlow from "./pages/DevFlow";
import NotFound from "./pages/NotFound";
import Login from "./pages/Login";
import Settings from "./pages/Settings";
import Setup from "./pages/Setup";
import ShareView from "./pages/ShareView";

const appChildren: RouteObject[] = [
  { index: true, element: <Navigate to="/canvas" replace /> },
  { path: "canvas", element: <CanvasHome /> },
  { path: "canvas/:id", element: <CanvasView /> },
  { path: "discovery", element: <Discovery /> },
  { path: "import", element: <Import /> },
  { path: "docs", element: <Docs /> },
  { path: "docs/:slug", element: <Docs /> },
  { path: "settings", element: <Settings /> },
  { path: "dev/faceplates", element: <DevFaceplates /> },
  { path: "dev/flow", element: <DevFlow /> },
  { path: "*", element: <NotFound /> },
];

const shareChildren: RouteObject[] = [
  { index: true, element: <Navigate to="canvas" replace /> },
  { path: "canvas", element: <CanvasHome /> },
  { path: "canvas/:id", element: <CanvasView /> },
  { path: "docs", element: <Docs /> },
  { path: "docs/:slug", element: <Docs /> },
  { path: "*", element: <NotFound /> },
];

export const routes: RouteObject[] = [
  {
    element: <AuthLayout />,
    children: [
      { path: "/setup", element: <Setup /> },
      { path: "/login", element: <Login /> },
      { path: "/share/:key", element: <ShareView />, children: shareChildren },
      {
        path: "/",
        element: (
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        ),
        children: appChildren,
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
