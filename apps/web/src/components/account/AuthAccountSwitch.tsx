import { Trans } from "@lingui/react/macro";
import type { AuthMode } from "@rakazo/core";
import { Link } from "react-router-dom";

export function EmailTypoHint({
  suggestion,
  visible,
  onAccept,
}: {
  suggestion: string | null;
  visible: boolean;
  onAccept: (email: string) => void;
}) {
  if (!suggestion || !visible) return null;
  return (
    <p role="status" className="mt-2 text-body text-warning">
      <Trans>
        Did you mean{" "}
        <button
          type="button"
          className="font-medium underline"
          onClick={() => onAccept(suggestion)}
        >
          {suggestion}
        </button>
        ?
      </Trans>
    </p>
  );
}

export function AuthAccountSwitch({
  mode,
  presented,
  nextQuery,
  state,
}: {
  mode: AuthMode;
  presented: boolean;
  nextQuery: string;
  state: unknown;
}) {
  return (
    <p className="mt-8 text-center text-muted-foreground">
      {mode === "in" ? (
        <>
          <Trans>Don’t have an account?</Trans>{" "}
          <Link
            to={`/sign-up${presented ? "/email" : ""}${nextQuery}`}
            replace={presented}
            state={state}
            className="font-medium text-foreground"
          >
            <Trans>Sign up</Trans>
          </Link>
        </>
      ) : mode === "up" ? (
        <>
          <Trans>Already have an account?</Trans>{" "}
          <Link
            to={`/sign-in${presented ? "/email" : ""}${nextQuery}`}
            replace={presented}
            state={state}
            className="font-medium text-foreground"
          >
            <Trans>Sign in</Trans>
          </Link>
        </>
      ) : (
        <Link to={`/sign-in${nextQuery}`} className="font-medium text-foreground">
          <Trans>Back to sign in</Trans>
        </Link>
      )}
    </p>
  );
}
