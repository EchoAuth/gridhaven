import { Navigate, createBrowserRouter, type RouteObject } from "react-router";
import AppShell from "./app/AppShell";
import CanvasView from "./pages/CanvasView";
import CanvasHome from "./pages/CanvasHome";
import Discovery from "./pages/Discovery";
import DevFaceplates from "./pages/DevFaceplates";
import Import from "./pages/Import";
import DevFlow from "./pages/DevFlow";
import NotFound from "./pages/NotFound";
import Placeholder from "./pages/Placeholder";

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/canvas" replace /> },
      { path: "canvas", element: <CanvasHome /> },
      { path: "canvas/:id", element: <CanvasView /> },
      { path: "discovery", element: <Discovery /> },
      { path: "import", element: <Import /> },
      {
        path: "docs",
        element: (
          <Placeholder
            title="Docs"
            text="Generated network documentation from your canvas arrives in milestone 23."
          />
        ),
      },
      {
        path: "settings",
        element: (
          <Placeholder
            title="Settings"
            text="Instance and appearance settings arrive in milestone 19."
          />
        ),
      },
      { path: "dev/faceplates", element: <DevFaceplates /> },
      { path: "dev/flow", element: <DevFlow /> },
      { path: "*", element: <NotFound /> },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
