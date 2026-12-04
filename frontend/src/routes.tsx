import { Suspense, lazy, useEffect } from "react";
import { Navigate, createBrowserRouter, useParams, type RouteObject } from "react-router";
import AppShell from "./app/AppShell";
import { AuthLayout } from "./auth/AuthProvider";
import RequireAuth from "./auth/RequireAuth";
import { setShareKey } from "./api/client";
import PageLoading from "./app/PageLoading";
import NotFound from "./pages/NotFound";
import Login from "./pages/Login";
import Setup from "./pages/Setup";

const CanvasView = lazy(() => import("./pages/CanvasView"));
const CanvasHome = lazy(() => import("./pages/CanvasHome"));
const Discovery = lazy(() => import("./pages/Discovery"));
const Docs = lazy(() => import("./pages/Docs"));
const Models = lazy(() => import("./pages/Models"));
const ModelCompare = lazy(() => import("./pages/ModelCompare"));
const ModelEditor = lazy(() => import("./pages/ModelEditor"));
const Import = lazy(() => import("./pages/Import"));
const Fleet = lazy(() => import("./pages/Fleet"));
const Health = lazy(() => import("./pages/Health"));
const Backups = lazy(() => import("./pages/Backups"));
const Power = lazy(() => import("./pages/Power"));
const Updates = lazy(() => import("./pages/Updates"));
const Configs = lazy(() => import("./pages/Configs"));
const Logs = lazy(() => import("./pages/Logs"));
const Media = lazy(() => import("./pages/Media"));
const Hardware = lazy(() => import("./pages/Hardware"));
const Racks = lazy(() => import("./pages/Racks"));
const FloorPlans = lazy(() => import("./pages/FloorPlans"));
const Ip = lazy(() => import("./pages/Ip"));
const Domains = lazy(() => import("./pages/Domains"));
const Exposure = lazy(() => import("./pages/Exposure"));
const Alerts = lazy(() => import("./pages/Alerts"));
const Services = lazy(() => import("./pages/Services"));
const Settings = lazy(() => import("./pages/Settings"));
const ShareView = lazy(() => import("./pages/ShareView"));
const DevFaceplates = import.meta.env.DEV ? lazy(() => import("./pages/DevFaceplates")) : null;
const DevFlow = import.meta.env.DEV ? lazy(() => import("./pages/DevFlow")) : null;

// Eager so the share key is set before the auth status request, while the
// ShareView chunk is still loading.
function ShareRoute() {
  const { key } = useParams();
  useEffect(() => {
    setShareKey(key ?? null);
    return () => setShareKey(null);
  }, [key]);
  return (
    <Suspense fallback={<PageLoading />}>
      <ShareView />
    </Suspense>
  );
}

const devChildren: RouteObject[] =
  DevFaceplates && DevFlow
    ? [
        { path: "dev/faceplates", element: <DevFaceplates /> },
        { path: "dev/flow", element: <DevFlow /> },
      ]
    : [];

export const appChildren: RouteObject[] = [
  { index: true, element: <Navigate to="/canvas" replace /> },
  { path: "canvas", element: <CanvasHome /> },
  { path: "canvas/:id", element: <CanvasView /> },
  { path: "services", element: <Services /> },
  { path: "health", element: <Health /> },
  { path: "fleet", element: <Fleet /> },
  { path: "backups", element: <Backups /> },
  { path: "power", element: <Power /> },
  { path: "updates", element: <Updates /> },
  { path: "configs", element: <Configs /> },
  { path: "logs", element: <Logs /> },
  { path: "media", element: <Media /> },
  { path: "hardware", element: <Hardware /> },
  { path: "racks", element: <Racks /> },
  { path: "racks/:id", element: <Racks /> },
  { path: "floor-plans", element: <FloorPlans /> },
  { path: "floor-plans/:id", element: <FloorPlans /> },
  { path: "ip", element: <Ip /> },
  { path: "ip/subnets/:id", element: <Ip /> },
  { path: "domains", element: <Domains /> },
  { path: "domains/:id", element: <Domains /> },
  { path: "exposure", element: <Exposure /> },
  { path: "alerts", element: <Alerts /> },
  { path: "discovery", element: <Discovery /> },
  { path: "import", element: <Import /> },
  { path: "docs", element: <Docs /> },
  { path: "docs/:slug", element: <Docs /> },
  { path: "models", element: <Models /> },
  { path: "models/compare", element: <ModelCompare /> },
  { path: "models/:slug", element: <Models /> },
  { path: "models/:slug/edit", element: <ModelEditor /> },
  { path: "settings", element: <Settings /> },
  ...devChildren,
  { path: "*", element: <NotFound /> },
];

const shareChildren: RouteObject[] = [
  { index: true, element: <Navigate to="canvas" replace /> },
  { path: "canvas", element: <CanvasHome /> },
  { path: "canvas/:id", element: <CanvasView /> },
  { path: "racks", element: <Racks /> },
  { path: "racks/:id", element: <Racks /> },
  { path: "floor-plans", element: <FloorPlans /> },
  { path: "floor-plans/:id", element: <FloorPlans /> },
  { path: "ip", element: <Ip /> },
  { path: "ip/subnets/:id", element: <Ip /> },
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
      { path: "/share/:key", element: (
<ShareRoute />), children: shareChildren },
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
