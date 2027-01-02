import { useLingui } from "@lingui/react/macro";
import { Alert } from "react-native";
import { errorText } from "../api/user-error";
import { useSave } from "../query/query";

/** Stops the open chat's run. */
export function useStopThread() {
  const { t } = useLingui();
  return useSave({
    save: (target: { botId?: string; groupId?: string }, send) =>
      send(
        "threads/stop",
        target.groupId ? { groupId: target.groupId } : { botId: target.botId ?? "" },
      ),
    onFailed: (error) => Alert.alert(errorText(error, t`Failed to stop`)),
  });
}
