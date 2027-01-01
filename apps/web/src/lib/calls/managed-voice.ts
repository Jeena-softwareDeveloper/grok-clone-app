import { t } from "@lingui/core/macro";
import type { VoiceStatus } from "@rakazo/contracts";

/** Why voice the service runs can't be used now; undefined when the member connects their own. */
export function managedVoiceNotice(status: VoiceStatus | null | undefined): string | undefined {
  if (!status?.managed) return undefined;
  return status.limitReached
    ? t`You've reached your usage limit, so voice is paused.`
    : t`Voice calls aren't available right now.`;
}
