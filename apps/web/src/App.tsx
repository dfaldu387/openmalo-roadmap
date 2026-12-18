import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from "react-router-dom";
import { ApiError, useMe } from "./lib/api";
import { ScopeProvider } from "./lib/scope";
import { Shell } from "./components/Shell";
import { Skeleton } from "./components/ui";
import { LoginPage } from "./pages/LoginPage";

const RoadmapPage = lazy(() => import("./pages/RoadmapPage").then((m) => ({ default: m.RoadmapPage })));
const ReleasesPage = lazy(() => import("./pages/ReleasesPage").then((m) => ({ default: m.ReleasesPage })));
const RequestsPage = lazy(() => import("./pages/RequestsPage").then((m) => ({ default: m.RequestsPage })));
const PresentPage = lazy(() => import("./pages/PresentPage").then((m) => ({ default: m.PresentPage })));
const ReportPage = lazy(() => import("./pages/ReportPage").then((m) => ({ default: m.ReportPage })));
const ProjectsPage = lazy(() => import("./pages/ProjectsPage").then((m) => ({ default: m.ProjectsPage })));
const ProjectDetailPage = lazy(() => import("./pages/ProjectDetailPage").then((m) => ({ default: m.ProjectDetailPage })));
const ClientsPage = lazy(() => import("./pages/ClientsPage").then((m) => ({ default: m.ClientsPage })));
const ClientDetailPage = lazy(() => import("./pages/ClientDetailPage").then((m) => ({ default: m.ClientDetailPage })));
const PeoplePage = lazy(() => import("./pages/PeoplePage").then((m) => ({ default: m.PeoplePage })));
const TasksPage = lazy(() => import("./pages/TasksPage").then((m) => ({ default: m.TasksPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const ChangePasswordPage = lazy(() => import("./pages/ChangePasswordPage").then((m) => ({ default: m.ChangePasswordPage })));

function Loading() {
  return (
    <div className="flex flex-col gap-2 p-6" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

/**
 * Signed-out users go to the sign-in page, then come back where they were.
 * A user with a temporary password is sent to choose a new one before anything else.
 */
function RequireAuth({ children, allowTemporary = false }: { children: ReactNode; allowTemporary?: boolean }) {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <Loading />;
  if (me.error instanceof ApiError && me.error.status === 401) {
    const from = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?from=${from}`} replace />;
  }
  if (me.error || !me.data) {
    return (
      <div className="p-6 text-sm text-ink-2" role="alert">
        Can't reach the server right now. The page will retry when your connection is back.
      </div>
    );
  }
  if (me.data.mustChangePassword && !allowTemporary) {
    return <Navigate to="/change-password" replace />;
  }
  return <ScopeProvider me={me.data}>{children}</ScopeProvider>;
}

function Authenticated({ children }: { children: ReactNode }) {
  return (
    <RequireAuth>
      <Shell>
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </Shell>
    </RequireAuth>
  );
}

const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/", element: <Navigate to="/roadmap" replace /> },
  {
    path: "/change-password",
    element: (
      <RequireAuth allowTemporary>
        <Suspense fallback={<Loading />}>
          <ChangePasswordPage />
        </Suspense>
      </RequireAuth>
    ),
  },
  { path: "/roadmap", element: <Authenticated><RoadmapPage /></Authenticated> },
  { path: "/projects", element: <Authenticated><ProjectsPage /></Authenticated> },
  { path: "/projects/:id", element: <Authenticated><ProjectDetailPage /></Authenticated> },
  { path: "/clients", element: <Authenticated><ClientsPage /></Authenticated> },
  { path: "/clients/:id", element: <Authenticated><ClientDetailPage /></Authenticated> },
  { path: "/people", element: <Authenticated><PeoplePage /></Authenticated> },
  { path: "/tasks", element: <Authenticated><TasksPage /></Authenticated> },
  { path: "/releases", element: <Authenticated><ReleasesPage /></Authenticated> },
  { path: "/requests", element: <Authenticated><RequestsPage /></Authenticated> },
  { path: "/settings", element: <Authenticated><SettingsPage /></Authenticated> },
  { path: "/team", element: <Navigate to="/people" replace /> },
  // Full-screen pages sit outside the shell.
  { path: "/present", element: <RequireAuth><Suspense fallback={<Loading />}><PresentPage /></Suspense></RequireAuth> },
  { path: "/report", element: <Authenticated><ReportPage /></Authenticated> },
  { path: "*", element: <Navigate to="/roadmap" replace /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
