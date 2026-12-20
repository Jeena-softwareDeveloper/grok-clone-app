import type { MenuComponentProps, MenuComponentRef } from "@expo/ui/community/menu";
import type { ForwardedRef } from "react";
import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { AndroidActionSheet } from "../ui/android-action-sheet";

export type * from "@expo/ui/community/menu";

type ExpoGlobal = {
  expo?: {
    getViewConfig?: (moduleName: string, viewName?: string) => unknown;
  };
};

export function hasNativeAndroidMenu(): boolean {
  if (Platform.OS !== "android") return true;
  const getViewConfig = (globalThis as ExpoGlobal).expo?.getViewConfig;
  if (typeof getViewConfig !== "function") return true;
  return Boolean(
    getViewConfig("ExpoUI", "DropdownMenuPopupView") &&
      getViewConfig("ExpoUI", "DropdownMenuGroupView"),
  );
}

function FallbackAndroidMenuView({
  menuRef,
  actions,
  title,
  onPressAction,
  onOpenMenu,
  onCloseMenu,
  shouldOpenOnLongPress,
  style,
  children,
  testID,
}: MenuComponentProps & { menuRef: ForwardedRef<MenuComponentRef> }) {
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);

  const open = useCallback(() => {
    if (expandedRef.current) return;
    expandedRef.current = true;
    setExpanded(true);
    onOpenMenu?.();
  }, [onOpenMenu]);

  const close = useCallback(() => {
    if (!expandedRef.current) return;
    expandedRef.current = false;
    setExpanded(false);
    onCloseMenu?.();
  }, [onCloseMenu]);

  useImperativeHandle(menuRef, () => ({ show: open }), [open]);

  return (
    <View style={style} testID={testID}>
      <Pressable
        onPress={shouldOpenOnLongPress ? undefined : open}
        onLongPress={shouldOpenOnLongPress ? open : undefined}
        android_disableSound
        focusable={false}
        accessible={false}
      >
        {children}
      </Pressable>
      <AndroidActionSheet
        visible={expanded}
        title={title}
        actions={actions}
        onSelect={(id) => {
          onPressAction?.({ nativeEvent: { event: id } });
        }}
        onClose={close}
      />
    </View>
  );
}

/**
 * Wraps `@expo/ui/community/menu` so Android hosts without Jetpack Compose dropdown views
 * (such as Expo Go) fall back to `AndroidActionSheet` instead of failing to find a view manager.
 */
export const MenuView = forwardRef<MenuComponentRef, MenuComponentProps>(
  function MenuView(props, ref) {
    if (hasNativeAndroidMenu()) {
      const { MenuView: NativeMenuView } =
        require("@expo/ui/community/menu") as typeof import("@expo/ui/community/menu");
      return <NativeMenuView ref={ref} {...props} />;
    }

    return <FallbackAndroidMenuView {...props} menuRef={ref} />;
  },
);
