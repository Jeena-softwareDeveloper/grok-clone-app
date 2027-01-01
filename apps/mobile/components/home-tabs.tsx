import { useLingui } from "@lingui/react/macro";
import { usePathname, useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMobileTokens } from "../lib/native/native";

const TABS = [
  { href: "/", label: "Desk" },
  { href: "/chats", label: "Chats" },
  { href: "/artifacts", label: "Files" },
  { href: "/account", label: "Settings" },
] as const;

/** Bottom tabs for the home screens. Chat screens leave this off. */
export function HomeTabs() {
  const { t } = useLingui();
  const router = useRouter();
  const pathname = usePathname();
  const tokens = useMobileTokens();
  const insets = useSafeAreaInsets();
  const labels = {
    Desk: t`Desk`,
    Chats: t`Chats`,
    Files: t`Files`,
    Settings: t`Settings`,
  };
  return (
    <View
      style={{
        flexDirection: "row",
        borderTopWidth: 1,
        borderTopColor: tokens.border,
        backgroundColor: tokens.background,
        paddingBottom: Math.max(insets.bottom, 8),
        paddingTop: 8,
      }}
    >
      {TABS.map((tab) => {
        const current = pathname === tab.href;
        return (
          <Pressable
            key={tab.href}
            accessibilityRole="button"
            accessibilityState={{ selected: current }}
            onPress={() => router.replace(tab.href)}
            style={{ flex: 1, alignItems: "center", paddingVertical: 6 }}
          >
            <Text
              style={{
                color: current ? tokens.primary : tokens.mutedForeground,
                fontSize: 13,
                fontWeight: current ? "600" : "400",
              }}
            >
              {labels[tab.label]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
