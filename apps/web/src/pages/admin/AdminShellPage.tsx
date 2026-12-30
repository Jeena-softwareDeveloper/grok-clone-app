import { Trans, useLingui } from "@lingui/react/macro";
import {
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  SectionHeading,
  Spinner,
  toast,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import {
  ChartColumn,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Package,
  Settings,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { createContext, Suspense, useContext } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { WindowChrome } from "../../components/WindowChrome";
import { useSignOut } from "../../lib/auth/sign-out";
import { useSpaceQueries } from "../../lib/query/query";

const InsideAdminShellContext = createContext(false);

/** True when rendered inside the persistent `AdminRouteShell` layout route. */
export function useInsideAdminShell() {
  return useContext(InsideAdminShellContext);
}

function AdminAccessBlocked({
  email,
  signingOut,
  onSignOut,
}: {
  email?: string | null;
  signingOut: boolean;
  onSignOut: () => void;
}) {
  return (
    <div
      data-theme="light"
      className="flex min-h-dvh flex-col items-center justify-center bg-slate-100 px-4 text-slate-900"
    >
      <Empty className="max-w-md rounded-lg border border-slate-200 bg-white py-10 shadow-xs">
        <EmptyHeader>
          <EmptyTitle>
            <Trans>Admin access required</Trans>
          </EmptyTitle>
          <EmptyDescription>
            {email ? (
              <Trans>
                Signed in as {email}. Sign in with an admin account to access this section.
              </Trans>
            ) : (
              <Trans>Sign in with an admin account to access this section.</Trans>
            )}
          </EmptyDescription>
        </EmptyHeader>
        <div className="mt-4 flex items-center gap-2">
          <Link
            to="/app"
            className={buttonVariants({
              variant: "secondary",
              size: "sm",
              className: "rounded-lg",
            })}
          >
            <Trans>Back to app</Trans>
          </Link>
          <Button size="sm" className="rounded-lg" disabled={signingOut} onClick={onSignOut}>
            <Trans>Switch account</Trans>
          </Button>
        </div>
      </Empty>
    </div>
  );
}

const ROUTE_PRELOAD: Record<string, () => Promise<unknown>> = {
  "/admin": () => import("./AdminDashboardPage"),
  "/admin/customers": () => import("./AdminCustomersPage"),
  "/admin/plans": () => import("./AdminPlansPage"),
  "/admin/refunds": () => import("./AdminRefundsPage"),
  "/admin/credentials": () => import("./AdminCredentialsPage"),
  "/admin/usage": () => import("./AdminUsagePage"),
  "/admin/settings": () => import("./AdminConfigPage"),
};

function preloadRoute(to: string) {
  const load = ROUTE_PRELOAD[to];
  if (load) void load();
}

function AdminSidebar({ signingOut, onSignOut }: { signingOut: boolean; onSignOut: () => void }) {
  const { t } = useLingui();
  const { pathname } = useLocation();

  const primaryNav = [
    { to: "/admin", label: t`Dashboard`, Icon: LayoutDashboard },
    { to: "/admin/customers", label: t`Customers`, Icon: Users },
    { to: "/admin/plans", label: t`Plans`, Icon: Package },
    { to: "/admin/refunds", label: t`Payments`, Icon: CreditCard },
    { to: "/admin/credentials", label: t`Credentials`, Icon: KeyRound },
    { to: "/admin/usage", label: t`Usage`, Icon: ChartColumn },
    { to: "/admin/settings", label: t`Settings`, Icon: Settings },
  ];

  const secondaryNav = [
    { to: "/admin/access", label: t`Access` },
    { to: "/admin/defaults", label: t`Defaults` },
    { to: "/admin/plugins", label: t`Plugins` },
    { to: "/admin/templates", label: t`Templates` },
  ];

  const isActive = (to: string) =>
    pathname === to || (to !== "/admin" && pathname.startsWith(`${to}/`));

  return (
    <aside
      aria-label={t`Admin sidebar`}
      className="flex shrink-0 flex-col bg-slate-950 text-slate-100 md:h-full md:w-28 md:overflow-hidden"
    >
      <WindowChrome className="border-b border-slate-800 px-3 py-2" />
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2.5 md:flex-col md:justify-center">
        <div className="flex flex-col items-center gap-1 text-center">
          <div className="flex size-9 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-rose-600 text-body font-bold text-white shadow-sm">
            J
          </div>
          <span className="text-caption font-semibold tracking-wide text-white">Jeenora Desk</span>
          <span className="rounded-full bg-blue-500/20 px-2 py-0.5 text-caption font-semibold tracking-wider text-blue-200 uppercase">
            <Trans>Admin portal</Trans>
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={signingOut}
          onClick={onSignOut}
          className="rounded-lg border-slate-700 bg-transparent text-caption text-slate-300 hover:bg-slate-800 hover:text-white md:hidden"
        >
          <LogOut className="size-3.5" aria-hidden />
          <Trans>Sign out</Trans>
        </Button>
      </div>

      <nav
        aria-label={t`Admin sections`}
        className="flex min-h-0 flex-1 gap-1 overflow-x-auto px-2 py-2 md:flex-col md:overflow-hidden"
      >
        {primaryNav.map(({ to, label, Icon }) => {
          const active = isActive(to);
          return (
            <Link
              key={to}
              to={to}
              onMouseEnter={() => preloadRoute(to)}
              onFocus={() => preloadRoute(to)}
              className={`group flex shrink-0 flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-center transition-colors ${
                active
                  ? "bg-slate-800/90 text-white"
                  : "text-slate-300 hover:bg-slate-900 hover:text-white"
              }`}
            >
              <span
                className={`flex size-8 items-center justify-center rounded-lg transition-colors ${
                  active
                    ? "bg-orange-600 text-white shadow-xs"
                    : "bg-slate-900 text-slate-300 ring-1 ring-slate-800 group-hover:bg-slate-800"
                }`}
              >
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="text-caption leading-tight font-medium">{label}</span>
            </Link>
          );
        })}

        <div className="my-1 hidden h-px shrink-0 bg-slate-800 md:block" aria-hidden />

        <div className="flex flex-col gap-0.5">
          {secondaryNav.map(({ to, label }) => {
            const active = isActive(to);
            return (
              <Link
                key={to}
                to={to}
                className={`shrink-0 rounded-lg px-2 py-1 text-center text-caption font-medium transition-colors ${
                  active
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                {label}
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="hidden border-t border-slate-800 p-2 md:block">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={signingOut}
          onClick={onSignOut}
          className="h-auto w-full flex-col gap-1 rounded-lg px-2 py-2 text-slate-300 hover:bg-slate-900 hover:text-white"
          aria-label={t`Sign out`}
        >
          <LogOut className="size-4" aria-hidden />
          <span className="text-caption font-medium">
            <Trans>Sign out</Trans>
          </span>
        </Button>
      </div>
    </aside>
  );
}

/** Persistent `/admin` layout route: keeps the dark sidebar fixed and swaps inner routes on gray without flashing black. */
export function AdminRouteShell() {
  const queries = useSpaceQueries();
  const { data: me, isLoading } = useQuery(queries.me.queryOptions());
  const { logOut, signingOut } = useSignOut("/sign-in?next=/admin", toast.error);

  if (isLoading) {
    return (
      <div
        data-theme="light"
        className="flex h-dvh w-full items-center justify-center bg-slate-100 text-slate-600"
      >
        <Spinner />
      </div>
    );
  }
  if (!me?.isAdmin) {
    return (
      <AdminAccessBlocked
        email={me?.email}
        signingOut={signingOut}
        onSignOut={() => void logOut()}
      />
    );
  }

  return (
    <InsideAdminShellContext.Provider value={true}>
      <div
        data-theme="light"
        className="flex h-dvh w-full flex-col overflow-hidden bg-slate-100 text-slate-900 md:flex-row"
      >
        <AdminSidebar signingOut={signingOut} onSignOut={() => void logOut()} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-slate-100">
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center bg-slate-100 text-slate-600">
                <Spinner />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </div>
    </InsideAdminShellContext.Provider>
  );
}

/** Shared KPI stat card for admin overview and directory pages. */
export function AdminStatCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <Card size="sm" className="rounded-lg border-slate-200 bg-white text-slate-900 shadow-xs">
      <CardHeader className="rounded-t-lg pb-1">
        <p className="text-body-xs font-medium text-slate-500">{label}</p>
        <CardTitle className="text-heading2 font-semibold text-slate-900 tabular-nums">
          {value}
        </CardTitle>
      </CardHeader>
      {sub ? (
        <CardContent>
          <p className="text-body-xs text-slate-500">{sub}</p>
        </CardContent>
      ) : null}
    </Card>
  );
}

export function AdminLayout({
  title,
  actions,
  children,
  scrollPage = true,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /** When false, the page fills the available height and its own content scrolls. */
  scrollPage?: boolean;
}) {
  const insideShell = useInsideAdminShell();
  const queries = useSpaceQueries();
  const { data: me, isLoading } = useQuery({
    ...queries.me.queryOptions(),
    enabled: !insideShell,
  });
  const { logOut, signingOut } = useSignOut("/sign-in?next=/admin", toast.error);

  const pageBody = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-slate-100 text-slate-900">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3 shadow-2xs sm:px-6">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-orange-600 px-3.5 py-1.5 text-white shadow-2xs">
            <SectionHeading variant="heading" className="text-body-sm font-semibold text-white">
              {title}
            </SectionHeading>
          </div>
        </div>
        {actions ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2.5">
            {actions}
          </div>
        ) : null}
      </header>
      <div
        className={
          scrollPage
            ? "min-h-0 flex-1 overflow-y-auto bg-slate-100"
            : "flex min-h-0 flex-1 flex-col overflow-hidden bg-slate-100"
        }
      >
        <main
          className={
            scrollPage
              ? "mx-auto w-full max-w-7xl px-4 py-6 sm:px-6"
              : "mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col px-4 py-6 sm:px-6"
          }
        >
          {children}
        </main>
      </div>
    </div>
  );

  if (insideShell) return pageBody;

  if (isLoading) {
    return (
      <div
        data-theme="light"
        className="flex h-dvh w-full items-center justify-center bg-slate-100 text-slate-600"
      >
        <Spinner />
      </div>
    );
  }
  if (!me?.isAdmin) {
    return (
      <AdminAccessBlocked
        email={me?.email}
        signingOut={signingOut}
        onSignOut={() => void logOut()}
      />
    );
  }

  return (
    <div
      data-theme="light"
      className="flex h-dvh w-full flex-col overflow-hidden bg-slate-100 text-slate-900 md:flex-row"
    >
      <AdminSidebar signingOut={signingOut} onSignOut={() => void logOut()} />
      {pageBody}
    </div>
  );
}
