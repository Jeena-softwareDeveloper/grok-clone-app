import { Trans } from "@lingui/react/macro";
import type { LegalLinks as LegalLinkSet } from "@rakazo/contracts";
import { DEFAULT_LEGAL_LINKS, legalLinks } from "@rakazo/contracts";
import { useQuery } from "@tanstack/react-query";
import { rpc } from "../../lib/query/rpc";

type Page = keyof LegalLinkSet;

/** Where this deployment's terms, privacy and refund pages are; the product's own until `me` loads. */
export function useLegalLinks(): LegalLinkSet {
  const me = useQuery({
    queryKey: ["me", "legal-links"],
    queryFn: () => rpc.me(),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  return legalLinks(me.data?.legalLinks ?? DEFAULT_LEGAL_LINKS);
}

const LINK =
  "text-caption text-muted-foreground underline underline-offset-4 hover:text-foreground";

/** Links to the policy pages. Without `links` it shows the product's own, for screens before sign-in. */
export function LegalLinks({
  links = DEFAULT_LEGAL_LINKS,
  pages = ["terms", "privacy"],
  className,
}: {
  links?: LegalLinkSet;
  pages?: Page[];
  className?: string;
}) {
  const label: Record<Page, React.ReactNode> = {
    terms: <Trans>Terms</Trans>,
    privacy: <Trans>Privacy</Trans>,
    refunds: <Trans>Refunds</Trans>,
  };
  return (
    <ul className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 ${className ?? ""}`}>
      {pages.map((page) => (
        <li key={page}>
          <a className={LINK} href={links[page]} target="_blank" rel="noopener noreferrer">
            {label[page]}
          </a>
        </li>
      ))}
    </ul>
  );
}
