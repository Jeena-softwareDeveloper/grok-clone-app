import { useLingui } from "@lingui/react/macro";
import type { ViewStyle } from "react-native";
import { Pressable, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";

export function ComposerStopButton({
  hitSlop,
  pillStyle,
  marginBottom,
  onStop,
}: {
  hitSlop: number;
  pillStyle: ViewStyle;
  marginBottom: number;
  onStop: () => void;
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t`Stop`}
      hitSlop={hitSlop}
      onPress={onStop}
      style={{ marginBottom }}
    >
      <View style={pillStyle}>
        <NativeSymbol ios="stop.fill" android="stop" size={14} color={tokens.foreground} />
      </View>
    </Pressable>
  );
}
