import { t } from "@lingui/core/macro";

/** Why voice the service runs can't be used now. It names no plan or price: the app sells none. */
export function managedVoiceNotice({ limitReached }: { limitReached?: boolean }): string {
  return limitReached
    ? t`You've reached your usage limit, so voice is paused.`
    : t`Voice calls aren't available right now.`;
}
