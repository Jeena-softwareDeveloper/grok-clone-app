import { useLingui } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { takeInitialBootstrap } from "../../lib/bootstrap";
import { ArtifactsPage } from "./Artifacts";

/** Files stays in the same Desk / Chats / Files / Apps / Settings path as the rest of the app. */
export function FilesPage() {
  const { t } = useLingui();
  const navigate = useNavigate();
  const bots =
    useQuery({
      queryKey: ["files-page-bots"],
      queryFn: () => takeInitialBootstrap(),
      select: (bootstrap) => bootstrap.bots,
    }).data ?? [];
  const chatsPath = bots[0] ? `/app/${bots[0].id}` : "/app";
  const item =
    "rounded-xl px-3 py-2 text-start text-body text-sidebar-foreground hover:bg-sidebar-accent";
  return (
    <div className="flex h-full min-h-0 min-w-0">
      <nav
        aria-label={t`Sections`}
        className="hidden w-[220px] shrink-0 flex-col gap-0.5 border-e border-sidebar-border bg-sidebar px-2.5 py-3 md:flex"
      >
        <Link to="/app" className={item}>
          {t`Desk`}
        </Link>
        <Link to={chatsPath} className={item}>
          {t`Chats`}
        </Link>
        <span className={`${item} bg-sidebar-accent font-medium text-foreground`}>{t`Files`}</span>
        <button type="button" className={item} onClick={() => navigate("/app?integrations")}>
          {t`Apps`}
        </button>
        <button type="button" className={item} onClick={() => navigate("/app?settings=general")}>
          {t`Settings`}
        </button>
      </nav>
      <div className="min-h-0 min-w-0 flex-1">
        <ArtifactsPage />
      </div>
    </div>
  );
}
