import { t } from "@lingui/core/macro";
import type { ImperativeRouter, NativeStackNavigationOptions } from "expo-router";
import { Pressable, Text } from "react-native";
import { mobileTokens } from "../../../lib/appearance/appearance";
import { setInboxHidden } from "../../../lib/layout/split-view";
import { iosAtLeast } from "../../../lib/native/native-controls";
import { threadEdgeOptions } from "../../../lib/thread/scroll/thread-edges";
import { GlassSurface } from "../../native/glass-surface";
import { NativeSymbol } from "../../native/native-symbol";
import type { ChatTitleParams } from "./chat-header-title";
import { ChatHeaderTitle } from "./chat-header-title";
import { chatMenuLead, openInvite, threadHeaderRight } from "./thread-header-right";

/**
 * Whether the chat sits beside the chat list, whether that list is hidden, and whether a
 * book-like fold keeps the list beside the chat.
 */
export type ChatSplit = { split: boolean; inboxHidden: boolean; foldActive?: boolean };

/**
 * A chat's whole header as its route declares it when the screen is created, before the chat
 * has rendered: the title capsule, the right-side button and, beside the chat list, the
 * sidebar button. Everything is in the first native header, so the title sits at its final
 * place from the first frame of the push and is never re-laid out. The open chat feeds the
 * title its data without changing the buttons' shape.
 */
export function chatRouteHeader(
  route: { key?: string; params?: object },
  { split, inboxHidden, foldActive }: ChatSplit,
  router: ImperativeRouter,
  canInvite = false,
): NativeStackNavigationOptions {
  const params = (route.params ?? {}) as ChatTitleParams;
  const { groupId, botId } = params;
  const readOnly = params.readOnly === "1";
  const singleBot = params.singleBot === "1";
  const color = mobileTokens().foreground;
  return {
    headerTitleAlign: "center",
    ...threadEdgeOptions(),
    headerTitle: () => <ChatHeaderTitle routeKey={route.key ?? ""} params={params} />,
    ...threadHeaderRight({
      inGroup: Boolean(groupId),
      readOnly,
      color,
      onGroupSettings: () =>
        router.push({ pathname: "/group-settings", params: { groupId: groupId ?? "" } }),
      onInvite: canInvite && botId ? () => openInvite(router) : undefined,
      menu:
        botId && !groupId && !readOnly
          ? chatMenuLead(router, { botId, name: params.name ?? "" })
          : undefined,
      restore: readOnly ? { onPress: () => undefined } : undefined,
    }),
    ...threadHeaderLeft({
      split,
      inboxHidden,
      foldActive,
      color,
      singleBot,
      initials: params.initials,
      onOpenAccount: () => router.push("/account"),
    }),
  };
}

/**
 * Single-bot plans swap the back arrow for Account (`J`), while multi-chat plans keep the
 * back button or split-view sidebar toggle.
 */
export function threadHeaderLeft({
  split,
  inboxHidden,
  foldActive,
  color,
  singleBot,
  initials,
  onOpenAccount,
}: ChatSplit & {
  color: string;
  singleBot?: boolean;
  initials?: string;
  onOpenAccount?: () => void;
}): NativeStackNavigationOptions {
  if (singleBot && !split) {
    const accountInitial = (initials || "?").trim().slice(0, 1).toUpperCase() || "?";
    const label = t`Account`;
    return {
      headerBackVisible: false,
      gestureEnabled: false,
      ...(iosAtLeast(26)
        ? {
            unstable_headerLeftItems: () => [
              {
                type: "button" as const,
                label: accountInitial,
                accessibilityLabel: label,
                onPress: () => onOpenAccount?.(),
              },
            ],
          }
        : {}),
      headerLeft: () => (
        <SingleBotAccountButton initials={accountInitial} onPress={() => onOpenAccount?.()} />
      ),
    };
  }
  if (!split || foldActive || !inboxHidden) {
    // Folding back takes the list away, so the chat gets its back button again. Folded like
    // a book, or with the list on show, the chat needs neither.
    return {
      headerBackVisible: !split,
      headerLeft: undefined,
      ...(iosAtLeast(26) ? { unstable_headerLeftItems: () => [] } : {}),
    };
  }
  const label = t`Show chats`;
  return {
    headerBackVisible: false,
    ...(iosAtLeast(26)
      ? {
          unstable_headerLeftItems: () => [
            {
              type: "button" as const,
              label,
              icon: { type: "sfSymbol" as const, name: "sidebar.left" },
              onPress: () => setInboxHidden(false),
            },
          ],
        }
      : {}),
    headerLeft: () => <ShowChatsButton color={color} />,
  };
}

export function SingleBotAccountButton({
  initials,
  onPress,
}: {
  initials: string;
  onPress: () => void;
}) {
  const tokens = mobileTokens();
  return (
    <GlassSurface
      shape="circle"
      style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
      fallbackStyle={{
        borderRadius: 20,
        backgroundColor: tokens.muted,
      }}
    >
      <Pressable
        testID="single-bot-account-button"
        accessibilityRole="button"
        accessibilityLabel={t`Account`}
        hitSlop={4}
        onPress={onPress}
        style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
      >
        <Text style={{ color: tokens.foreground, fontSize: 15, fontWeight: "600" }}>
          {initials}
        </Text>
      </Pressable>
    </GlassSurface>
  );
}

/** Brings the hidden chat list back. */
export function ShowChatsButton({ color }: { color?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t`Show chats`}
      hitSlop={8}
      onPress={() => setInboxHidden(false)}
    >
      <NativeSymbol ios="sidebar.left" android="contract-outline" size={21} color={color} />
    </Pressable>
  );
}
