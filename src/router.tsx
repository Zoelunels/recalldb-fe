import { createBrowserRouter, Navigate, Outlet, useLocation, useRouteError } from "react-router";
import { WorkspaceLayout } from "./components/Layout";
import { ErrorNote, Loading } from "./components/ui";
import { useAuth } from "./lib/auth";
import { AskPage, ConversationsPage } from "./pages/AskPage";
import { LoginPage, RegisterPage } from "./pages/AuthPages";
import { CollectionDetailPage, CollectionsPage } from "./pages/CollectionPages";
import { DashboardPage } from "./pages/DashboardPage";
import { DocumentDetailPage, DocumentsPage, UploadPage } from "./pages/DocumentPages";
import { EvaluationRunPage, EvaluationsPage } from "./pages/EvaluationPages";
import { SearchPage } from "./pages/SearchPage";
import { SettingsPage } from "./pages/SettingsPage";
import { WorkspacesPage } from "./pages/WorkspacesPage";

function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="p-8"><Loading label="Restoring your session…" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

function GuestOnly() {
  const { user, ready } = useAuth();
  if (ready && user) return <Navigate to="/workspaces" replace />;
  return <Outlet />;
}

function RouteError() {
  const error = useRouteError();
  return <div className="mx-auto max-w-xl p-8"><ErrorNote error={error} /></div>;
}

function NotFound() {
  return <div className="mx-auto max-w-xl p-8 text-center"><h1 className="text-xl font-semibold">Page not found</h1><a className="mt-2 inline-block text-brand-700 underline" href="/workspaces">Back to your workspaces</a></div>;
}

export const routes = [
  {
    errorElement: <RouteError />,
    children: [
      { element: <GuestOnly />, children: [{ path: "/login", element: <LoginPage /> }, { path: "/register", element: <RegisterPage /> }] },
      {
        element: <RequireAuth />,
        children: [
          { path: "/", element: <Navigate to="/workspaces" replace /> },
          { path: "/workspaces", element: <WorkspacesPage /> },
          {
            path: "/w/:workspaceId",
            element: <WorkspaceLayout />,
            children: [
              { index: true, element: <DashboardPage /> },
              { path: "documents", element: <DocumentsPage /> },
              { path: "documents/:documentId", element: <DocumentDetailPage /> },
              { path: "upload", element: <UploadPage /> },
              { path: "collections", element: <CollectionsPage /> },
              { path: "collections/:collectionId", element: <CollectionDetailPage /> },
              { path: "search", element: <SearchPage /> },
              { path: "ask", element: <AskPage /> },
              { path: "ask/:conversationId", element: <AskPage /> },
              { path: "conversations", element: <ConversationsPage /> },
              { path: "evaluations", element: <EvaluationsPage /> },
              { path: "evaluations/:runId", element: <EvaluationRunPage /> },
              { path: "settings", element: <SettingsPage /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFound /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);
