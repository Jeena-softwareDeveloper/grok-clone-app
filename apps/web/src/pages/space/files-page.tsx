import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { takeInitialBootstrap } from "../../lib/bootstrap";
import { SectionNav } from "../shell/sidebar/section-nav";
import { ArtifactsPage } from "./Artifacts";

/** Files stays in the same Desk / Chats / Files / Apps / Settings path as the rest of the app. */
export function FilesPage() {
  const navigate = useNavigate();
  const bots =
    useQuery({
      queryKey: ["files-page-bots"],
      queryFn: () => takeInitialBootstrap(),
      select: (bootstrap) => bootstrap.bots,
    }).data ?? [];
  const chatsPath = bots[0] ? `/app/${bots[0].id}` : "/app";
  return (
    <div className="flex h-full min-h-0 min-w-0">
      <div className="hidden w-[220px] shrink-0 flex-col border-e border-sidebar-border bg-sidebar py-3 md:flex">
        <SectionNav
          current="files"
          onDesk={() => navigate("/app")}
          onChats={() => navigate(chatsPath)}
          onFiles={() => navigate("/app/artifacts")}
          onApps={() => navigate("/app?integrations")}
          onSettings={() => navigate("/app?settings=general")}
        />
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        <ArtifactsPage />
      </div>
    </div>
  );
}
