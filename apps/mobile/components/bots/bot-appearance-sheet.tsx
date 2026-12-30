import { useLingui } from "@lingui/react/macro";
import type { Bot, BotAvatarSet } from "@rakazo/contracts";
import { parseWardrobe, usesBrandLogoAvatar } from "@rakazo/contracts";
import { botLookState } from "@rakazo/core";
import type { Dispatch, SetStateAction } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSheetPadding } from "../../lib/layout/side-insets";
import { AvatarPackPicker } from "./avatar-pack-picker";
import { BotAvatar } from "./bot-avatar";
import { BotLookPicker } from "./bot-look-picker";

export function BotAppearanceSheet({
  open,
  bot,
  color,
  avatarSet,
  tokens,
  onClose,
  onColor,
  onAvatarSet,
}: {
  open: boolean;
  bot: Bot | null | undefined;
  color: string;
  avatarSet: BotAvatarSet;
  tokens: {
    background: string;
    foreground: string;
    border: string;
    primary: string;
    primaryForeground: string;
    mutedForeground: string;
  };
  onClose: () => void;
  onColor: Dispatch<SetStateAction<string>>;
  onAvatarSet: Dispatch<SetStateAction<BotAvatarSet>>;
}) {
  const { t } = useLingui();
  const sheetPadding = useSheetPadding();
  if (!open) return null;
  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[{ flex: 1, backgroundColor: tokens.background }, sheetPadding]}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 20,
            paddingBottom: 12,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: tokens.border,
          }}
        >
          <Text style={{ color: tokens.foreground, fontSize: 17, fontWeight: "600" }}>
            {t`Bot appearance`}
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={onClose}
            style={{
              paddingHorizontal: 18,
              height: 36,
              borderRadius: 999,
              backgroundColor: tokens.primary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: tokens.primaryForeground, fontSize: 14, fontWeight: "600" }}>
              {t`Done`}
            </Text>
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={{ padding: 24, gap: 16 }}
          style={{ flex: 1, backgroundColor: tokens.background }}
        >
          {bot ? (
            <View style={{ alignItems: "center" }}>
              <BotAvatar
                color={color}
                avatarSet={avatarSet}
                brandLogo={usesBrandLogoAvatar({
                  name: bot.name,
                  spawnKey: bot.spawnKey,
                  color,
                  avatarSet,
                })}
                identity={bot.id}
                size={92}
              />
            </View>
          ) : null}
          {bot && botLookState(color).photo ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => onColor(botLookState(bot.color).color)}
              style={{ marginTop: 12 }}
            >
              <Text style={{ color: tokens.mutedForeground, fontSize: 15 }}>{t`Remove photo`}</Text>
            </Pressable>
          ) : null}
          <AvatarPackPicker
            label={t`Icon set`}
            value={avatarSet}
            onChange={(next) => {
              onAvatarSet(next);
              onColor((current) =>
                parseWardrobe(current) ? current : botLookState(current).color,
              );
            }}
          />
          {bot ? (
            <BotLookPicker
              value={color}
              identity={bot.id}
              avatarSet={avatarSet}
              brandLogo={usesBrandLogoAvatar({
                name: bot.name,
                spawnKey: bot.spawnKey,
                color: botLookState(color).color,
                avatarSet,
              })}
              onChange={(next) => onColor(next)}
            />
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}
