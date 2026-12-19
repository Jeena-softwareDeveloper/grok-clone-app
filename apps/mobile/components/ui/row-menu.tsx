import type { MenuAction } from "@expo/ui/community/menu";
import { MenuView } from "@expo/ui/community/menu";
import type { ReactNode } from "react";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import { resolveMobileAppearance } from "../../lib/appearance/appearance";
import { androidRipple } from "../../lib/appearance/ripple";
import { AndroidActionSheet } from "./android-action-sheet";

/** A full-width row that opens a native menu when tapped (clean bottom sheet on Android). */
export function RowMenu({
  actions,
  onAction,
  children,
}: {
  actions: MenuAction[];
  onAction: (action: string) => void;
  children: ReactNode;
}) {
  // Native menu hosts size to their contents, so measure outside the host.
  const [width, setWidth] = useState<number>();
  const [open, setOpen] = useState(false);

  if (Platform.OS === "android") {
    return (
      <>
        <Pressable
          android_ripple={androidRipple()}
          onPress={() => setOpen(true)}
          style={styles.fullWidth}
        >
          {children}
        </Pressable>
        <AndroidActionSheet
          visible={open}
          actions={actions}
          onClose={() => setOpen(false)}
          onSelect={onAction}
        />
      </>
    );
  }

  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.fullWidth}>
      <MenuView
        style={styles.fullWidth}
        actions={actions}
        colorScheme={resolveMobileAppearance()}
        onPressAction={({ nativeEvent }) => onAction(nativeEvent.event)}
      >
        <View style={[styles.fullWidth, { width }]}>{children}</View>
      </MenuView>
    </View>
  );
}

const styles = StyleSheet.create({
  fullWidth: { alignSelf: "stretch" },
});
