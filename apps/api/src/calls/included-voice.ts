import { NoVoiceConfigured, voiceCatalogEntry } from "@rakazo/adapters";
import type { Actor, SettingsScope, VoiceStatus } from "@rakazo/contracts";
import { ClientError } from "@rakazo/core";
import {
  findDefaultVoiceCredential,
  isHostedSaas,
  remainingSpeechAllowance,
  voicePreferenceTarget,
} from "@rakazo/db";
import { deploymentVoiceStatus } from "../voice/deployment-config.js";
import type { VoiceDeps } from "./voice.js";
export function toVoiceStatus(cred: { provider: string; voiceId: string } | null): VoiceStatus {
  const entry = cred ? voiceCatalogEntry(cred.provider) : undefined;
  return {
    configured: Boolean(cred),
    ready: Boolean(cred?.voiceId),
    transcribe: Boolean(entry?.transcribe && cred),
    realtime: Boolean(entry?.realtime && cred),
    provider: cred?.provider ?? null,
    voiceId: cred?.voiceId ?? "",
  };
}

/** A configured service is available while the organization's plan has speech allowance left. */
export async function includedVoice(
  deps: VoiceDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
  scope?: SettingsScope,
) {
  const deployment = deps.env?.deploymentVoice;
  if (!deployment) return undefined;
  if (!(await isHostedSaas(deps.prisma))) {
    const target = await voicePreferenceTarget(deps.prisma, actor, scope);
    if (target.scope !== "account") return undefined;
  }
  const remaining = await remainingSpeechAllowance(deps.prisma, actor.spaceId);
  const affords = (micros: number) => remaining === null || remaining >= BigInt(micros);
  return {
    deployment,
    synthesize: affords(deployment.pricing.synthesize.maxRequestMicros),
    transcribe:
      Boolean(voiceCatalogEntry(deployment.provider)?.transcribe) &&
      affords(deployment.pricing.transcribe.maxRequestMicros),
  };
}

/** Hosted SaaS runs voice itself: members have no connection to choose, and none is named to them. */
export async function refuseManagedVoiceSetup(deps: VoiceDeps) {
  if (await isHostedSaas(deps.prisma))
    throw new ClientError("FORBIDDEN", "Voice is included, so there is nothing to connect.");
}

/** Why there is no voice to use, in words for the person calling. */
export async function noVoice(deps: VoiceDeps, actor: Pick<Actor, "userId" | "spaceId">) {
  if (!(await isHostedSaas(deps.prisma))) return new NoVoiceConfigured("key");
  return new NoVoiceConfigured((await includedVoice(deps, actor)) ? "limit" : "unavailable");
}

/** Status must not decrypt a user's saved connection just to advertise capabilities. */
export async function effectiveVoiceStatus(
  deps: VoiceDeps,
  actor: Actor,
  scope?: SettingsScope,
): Promise<VoiceStatus> {
  if (await isHostedSaas(deps.prisma)) {
    const included = await includedVoice(deps, actor, scope);
    return {
      ...includedVoiceStatus(included),
      provider: null,
      managed: true,
      limitReached: Boolean(included && !included.synthesize),
    };
  }
  const cred = await findDefaultVoiceCredential(deps.prisma, actor, scope);
  if (cred) return toVoiceStatus(cred);
  return includedVoiceStatus(await includedVoice(deps, actor, scope));
}

function includedVoiceStatus(included: Awaited<ReturnType<typeof includedVoice>>): VoiceStatus {
  if (!included || (!included.synthesize && !included.transcribe)) return toVoiceStatus(null);
  const status = toVoiceStatus({
    provider: included.deployment.provider,
    voiceId: included.deployment.voiceId,
  });
  return deploymentVoiceStatus(status, included);
}
