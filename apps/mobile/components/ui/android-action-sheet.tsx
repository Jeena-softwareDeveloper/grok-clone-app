import type { MenuAction } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type Ionicons from "@react-native-vector-icons/ionicons";
import type { ComponentProps } from "react";
import { Fragment } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { androidRipple } from "../../lib/appearance/ripple";
import { useMobileTokens } from "../../lib/native/native";
import { NativeSymbol } from "../native/native-symbol";

const ACTION_ICONS: Record<string, ComponentProps<typeof Ionicons>["name"]> = {
  plus: "add-outline",
  gearshape: "settings-outline",
};

type ActionGroup = {
  key: string;
  items: MenuAction[];
};

function flattenActionGroups(actions: readonly MenuAction[]): ActionGroup[] {
  const groups: ActionGroup[] = [];
  let loose: MenuAction[] = [];
  const flushLoose = () => {
    if (loose.length === 0) return;
    groups.push({ key: `group-${groups.length}`, items: loose });
    loose = [];
  };
  for (const action of actions) {
    if (action.displayInline && action.subactions?.length) {
      flushLoose();
      groups.push({
        key: action.id || `inline-${groups.length}`,
        items: action.subactions,
      });
    } else {
      loose.push(action);
    }
  }
  flushLoose();
  return groups;
}

/**
 * Clean themed bottom-sheet menu for Android rows and pickers (replaces Android's cramped
 * left-anchored PopupMenu while iOS keeps native UIMenu via MenuView).
 */
export function AndroidActionSheet({
  visible,
  title,
  actions,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title?: string;
  actions: readonly MenuAction[];
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const tokens = useMobileTokens();
  const { t } = useLingui();
  if (!visible) return null;
  const groups = flattenActionGroups(actions);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityLabel={t`Close menu`}
        onPress={onClose}
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: tokens.overlay,
        }}
      >
        <Pressable
          onPress={() => undefined}
          style={{
            maxHeight: "75%",
            backgroundColor: tokens.dialog,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            borderTopWidth: 1,
            borderLeftWidth: 1,
            borderRightWidth: 1,
            borderColor: tokens.border,
            paddingTop: 10,
            paddingBottom: 28,
          }}
        >
          <View
            style={{
              width: 36,
              height: 4,
              borderRadius: 2,
              backgroundColor: tokens.border,
              alignSelf: "center",
              marginBottom: 12,
            }}
          />
          {title ? (
            <Text
              style={{
                paddingHorizontal: 20,
                paddingBottom: 10,
                fontSize: 13,
                fontWeight: "600",
                color: tokens.mutedForeground,
              }}
            >
              {title}
            </Text>
          ) : null}
          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }} bounces={false}>
            {groups.map((group) => (
              <View
                key={group.key}
                style={{
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: tokens.border,
                  backgroundColor: tokens.popover,
                  overflow: "hidden",
                }}
              >
                {group.items.map((item, index) => {
                  const selected = item.state === "on";
                  const disabled = Boolean(item.attributes?.disabled);
                  const destructive = Boolean(item.attributes?.destructive);
                  const imageName = typeof item.image === "string" ? item.image : undefined;
                  const androidIcon = imageName ? ACTION_ICONS[imageName] : undefined;
                  return (
                    <Fragment key={item.id ?? `${group.key}-${index}`}>
                      {index > 0 ? (
                        <View
                          style={{
                            height: StyleSheet.hairlineWidth,
                            backgroundColor: tokens.border,
                            marginStart: 16,
                          }}
                        />
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected, disabled }}
                        disabled={disabled}
                        android_ripple={androidRipple()}
                        onPress={() => {
                          if (!item.id || disabled) return;
                          onClose();
                          onSelect(item.id);
                        }}
                        style={{
                          minHeight: 50,
                          paddingHorizontal: 16,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 12,
                          backgroundColor: selected ? tokens.muted : undefined,
                          opacity: disabled ? 0.45 : 1,
                        }}
                      >
                        <View
                          style={{
                            flex: 1,
                            minWidth: 0,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 12,
                          }}
                        >
                          {imageName && androidIcon ? (
                            <NativeSymbol
                              ios={imageName}
                              android={androidIcon}
                              size={18}
                              color={destructive ? tokens.destructive : tokens.mutedForeground}
                            />
                          ) : null}
                          <Text
                            numberOfLines={1}
                            style={{
                              flexShrink: 1,
                              fontSize: 16,
                              fontWeight: selected ? "600" : "400",
                              color: destructive ? tokens.destructive : tokens.foreground,
                            }}
                          >
                            {item.title}
                          </Text>
                        </View>
                        {selected ? (
                          <NativeSymbol
                            ios="checkmark"
                            android="checkmark"
                            size={18}
                            color={tokens.link}
                          />
                        ) : null}
                      </Pressable>
                    </Fragment>
                  );
                })}
              </View>
            ))}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            android_ripple={androidRipple()}
            onPress={onClose}
            style={{
              marginTop: 12,
              marginHorizontal: 16,
              height: 48,
              borderRadius: 999,
              backgroundColor: tokens.muted,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: tokens.foreground }}>
              {t`Cancel`}
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
