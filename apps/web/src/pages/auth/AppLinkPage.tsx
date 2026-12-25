import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@rakazo/ui-web";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { SubscriptionGate } from "../../components/billing/SubscriptionGate";
import { Notice } from "../../components/Notice";
import {
  APP_LINK_CONTINUE_PATH,
  acceptAppLink,
  appHandoffCode,
  appSignInUrl,
  rememberPaymentReturn,
} from "../../lib/auth/app-link";
import { AuthFrame, submitClass } from "./Auth";

function Problem({ message }: { message?: string }) {
  const { t } = useLingui();
  return (
    <AuthFrame title={<Trans>Sign-in link</Trans>} onSubmit={(event) => event.preventDefault()}>
      <Notice tone="error" className="w-full">
        {message ?? t`This link is invalid or expired`}
      </Notice>
      <Link to="/sign-in" className="mt-6 font-medium">
        <Trans>Back to sign in</Trans>
      </Link>
    </AuthFrame>
  );
}

const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : undefined);

/** The page a phone's sign-in email opens: it signs in or creates the account, then continues. */
export function AppLinkPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const started = useRef(false);
  const [error, setError] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    const next = `${APP_LINK_CONTINUE_PATH}?token=${encodeURIComponent(token)}`;
    acceptAppLink(token)
      .then(() => {
        // After a plan is paid the paywall returns here, then the app opens.
        rememberPaymentReturn(next);
        // A full load, so the new session is what the whole app reads.
        window.location.replace(next);
      })
      .catch((cause: unknown) => {
        setError(reasonOf(cause));
        setFailed(true);
      });
  }, [token]);

  if (!token || failed) return <Problem message={error} />;
  return (
    <AuthFrame title={<Trans>Signing you in…</Trans>} onSubmit={(event) => event.preventDefault()}>
      <span role="status" className="sr-only">
        <Trans>Signing you in…</Trans>
      </span>
    </AuthFrame>
  );
}

function Handoff({ token }: { token: string }) {
  const started = useRef(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    rememberPaymentReturn(null);
    appHandoffCode(token)
      .then((code) => {
        const target = appSignInUrl(code);
        setUrl(target);
        window.location.assign(target);
      })
      .catch((cause: unknown) => {
        setError(reasonOf(cause));
        setFailed(true);
      });
  }, [token]);

  if (failed) return <Problem message={error} />;
  return (
    <AuthFrame
      title={<Trans>You're signed in</Trans>}
      onSubmit={(event) => {
        event.preventDefault();
        if (url) window.location.assign(url);
      }}
    >
      <Button type="submit" size="xl" disabled={!url} className={submitClass}>
        <Trans>Open Jeenora Desk</Trans>
      </Button>
    </AuthFrame>
  );
}

/** Behind the plan gate: an account without a plan pays here, then the phone app opens. */
export function AppLinkContinuePage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  if (!token) return <Problem />;
  return (
    <SubscriptionGate fallback={null}>
      <Handoff token={token} />
    </SubscriptionGate>
  );
}
