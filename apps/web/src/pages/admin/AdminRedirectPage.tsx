import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { PageLoading } from "../../components/PageLoading";
import { useSpaceQueries } from "../../lib/query/query";

/** Routes verified deployment admins straight to `/admin` instead of regular `/app` chat. */
export function AdminEntryPage() {
  const queries = useSpaceQueries();
  const { data: me, isLoading } = useQuery(queries.me.queryOptions());

  if (isLoading) return <PageLoading />;
  return <Navigate to={me?.isAdmin ? "/admin" : "/app"} replace />;
}

/** Prevents verified admins from opening regular user workspace routes (`/app`, `/onboarding`). */
export function AdminWorkspaceGuardPage({ children }: { children: ReactNode }) {
  const queries = useSpaceQueries();
  const { data: me, isLoading } = useQuery(queries.me.queryOptions());

  if (isLoading) return <PageLoading />;
  if (me?.isAdmin) return <Navigate to="/admin" replace />;
  return <>{children}</>;
}
