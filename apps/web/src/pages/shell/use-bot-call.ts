import type { Bot, VoiceStatus } from "@rakazo/contracts";
import { toast } from "@rakazo/ui-web";
import { setCallMinimized, startCall, useCallSession } from "../../lib/calls/call-session";
import { useCallVoice } from "../../lib/calls/device-voice";
import { managedVoiceNotice } from "../../lib/calls/managed-voice";

/** The call in progress, and calling a bot from the chat. */
export function useBotCall({
  phoneCallsEnabled,
  voiceStatus,
  openVoiceSettings,
}: {
  phoneCallsEnabled: boolean;
  voiceStatus: VoiceStatus | null;
  openVoiceSettings: () => void;
}) {
  const call = useCallSession();
  const voice = useCallVoice(phoneCallsEnabled ? voiceStatus : null);
  function callBot(bot: Bot) {
    if (!phoneCallsEnabled) return;
    if (!voiceStatus) return;
    if (!voice.ready) {
      const notice = managedVoiceNotice(voiceStatus);
      if (notice) toast.error(notice, { id: "voice-unavailable" });
      else openVoiceSettings();
      return;
    }
    startCall({
      botId: bot.id,
      botName: bot.name,
      botColor: bot.color,
      botAvatarSet: bot.avatarSet,
      deviceVoice: voice.deviceVoice,
      transcribe: Boolean(voiceStatus?.transcribe),
      realtime: Boolean(voiceStatus?.realtime && !voice.deviceVoice),
      threadId: bot.threadId,
    });
  }
  function voiceCallFor(bot: Bot | undefined) {
    if (!phoneCallsEnabled || !bot) return undefined;
    const active = call?.botId === bot.id;
    return {
      ready: voice.ready,
      active,
      open: () => (active ? setCallMinimized(false) : callBot(bot)),
    };
  }
  return { call, callBot, voiceCallFor, voice };
}
