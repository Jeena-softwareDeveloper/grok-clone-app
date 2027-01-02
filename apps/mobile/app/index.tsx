import { useLingui } from "@lingui/react/macro";
import { activitySections } from "@rakazo/core";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BotAvatar } from "../components/bots/bot-avatar";
import { HomeTabs } from "../components/home-tabs";
import { rpc } from "../lib/api/api";
import type { MobileBot } from "../lib/api/mobile-types";
import { settledSessionToken } from "../lib/api/session";
import { composerDraftScope, writeComposerDraft } from "../lib/composer/composer-draft";
import { fetchSpaceActivity } from "../lib/inbox/activity";
import { useMobileTokens } from "../lib/native/native";

const EXAMPLES = [
  "Reply to the customer in a short, friendly note.",
  "Send me a summary of today's work.",
  "Summarize the file I share next.",
] as const;

export default function DeskScreen() {
  const { t } = useLingui();
  const router = useRouter();
  const tokens = useMobileTokens();
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [name, setName] = useState("");
  const [userId, setUserId] = useState("");
  const [bots, setBots] = useState<MobileBot[]>([]);
  const [activity, setActivity] = useState<{
    active: Awaited<ReturnType<typeof fetchSpaceActivity>>["active"];
    recent: Awaited<ReturnType<typeof fetchSpaceActivity>>["recent"];
  }>({ active: [], recent: [] });

  useEffect(() => {
    let live = true;
    void (async () => {
      const token = await settledSessionToken();
      if (!live) return;
      if (!token) {
        setSignedIn(false);
        setReady(true);
        return;
      }
      setSignedIn(true);
      const [me, navigation, runs] = await Promise.all([
        rpc("me"),
        rpc("spaces/list"),
        fetchSpaceActivity().catch(() => ({ active: [], recent: [] })),
      ]);
      if (!live) return;
      setName(me.name);
      setUserId(me.userId);
      setBots(navigation.current.bots);
      setActivity(runs);
      setReady(true);
    })();
    return () => {
      live = false;
    };
  }, []);

  const sections = useMemo(
    () => activitySections({ active: activity.active, recent: activity.recent, bots, groups: [] }),
    [activity, bots],
  );
  const working = new Set(sections.working.map((run) => run.botId));
  const needs = sections.attention;
  const done = sections.recent.slice(0, 5);
  const fresh = needs.length === 0 && done.length === 0 && working.size === 0;

  const openBot = (bot: MobileBot, draft?: string) => {
    if (draft && userId) {
      const scope = composerDraftScope(userId, bot.id, undefined);
      if (scope) writeComposerDraft(scope, draft, []);
    }
    router.push({ pathname: "/thread", params: { botId: bot.id, name: bot.name } });
  };

  if (!ready) return <View style={{ flex: 1, backgroundColor: tokens.background }} />;
  if (!signedIn) return <Redirect href="/sign-in" />;

  return (
    <View style={{ flex: 1, backgroundColor: tokens.background, paddingTop: insets.top }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: 28 }}>
        <View
          style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" }}
        >
          <View style={{ flex: 1, paddingEnd: 12 }}>
            <Text style={{ color: tokens.mutedForeground, fontSize: 15 }}>{t`Desk`}</Text>
            <Text style={{ color: tokens.foreground, fontSize: 28, fontWeight: "600" }}>
              {name ? t`Hello, ${name}` : t`Hello`}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={bots.length === 0}
            onPress={() => {
              const bot = bots.find((item) => !working.has(item.id)) ?? bots[0];
              if (bot) openBot(bot);
            }}
            style={{
              backgroundColor: tokens.primary,
              borderRadius: 16,
              paddingHorizontal: 16,
              paddingVertical: 10,
            }}
          >
            <Text style={{ color: tokens.primaryForeground, fontWeight: "600" }}>
              {bots.length === 1 && bots[0] ? t`Ask ${bots[0].name}` : t`Start a chat`}
            </Text>
          </Pressable>
        </View>

        {needs.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text
              style={{ color: tokens.foreground, fontSize: 18, fontWeight: "600" }}
            >{t`Needs you`}</Text>
            {needs.map((run) => {
              const bot = bots.find((item) => item.id === run.botId);
              if (!bot) return null;
              return (
                <Pressable
                  key={run.runId}
                  onPress={() => openBot(bot)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    borderWidth: 1,
                    borderColor: tokens.border,
                    backgroundColor: tokens.card,
                    borderRadius: 16,
                    padding: 12,
                  }}
                >
                  <BotAvatar
                    identity={bot.id}
                    color={bot.color}
                    avatarSet={bot.avatarSet}
                    size={40}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: tokens.foreground, fontWeight: "600" }}>{bot.name}</Text>
                    <Text style={{ color: tokens.mutedForeground }} numberOfLines={1}>
                      {run.promptSnippet || t`Waiting for you`}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View style={{ gap: 8 }}>
          <Text
            style={{ color: tokens.foreground, fontSize: 18, fontWeight: "600" }}
          >{t`Your team`}</Text>
          {bots.map((bot) => (
            <Pressable
              key={bot.id}
              onPress={() => openBot(bot)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                borderWidth: 1,
                borderColor: tokens.border,
                backgroundColor: tokens.card,
                borderRadius: 16,
                padding: 12,
              }}
            >
              <BotAvatar
                identity={bot.id}
                color={bot.color}
                avatarSet={bot.avatarSet}
                size={bots.length === 1 ? 56 : 40}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ color: tokens.foreground, fontWeight: "600" }}>{bot.name}</Text>
                <Text style={{ color: tokens.mutedForeground }}>
                  {needs.some((run) => run.botId === bot.id)
                    ? t`Needs you`
                    : working.has(bot.id)
                      ? t`Working`
                      : t`Free`}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>

        {fresh && bots[0] ? (
          <View style={{ gap: 8 }}>
            <Text
              style={{ color: tokens.foreground, fontSize: 18, fontWeight: "600" }}
            >{t`Try a task`}</Text>
            {EXAMPLES.map((example) => (
              <Pressable
                key={example}
                onPress={() => openBot(bots[0]!, example)}
                style={{
                  borderWidth: 1,
                  borderColor: tokens.border,
                  backgroundColor: tokens.card,
                  borderRadius: 16,
                  padding: 12,
                }}
              >
                <Text style={{ color: tokens.foreground }}>{example}</Text>
              </Pressable>
            ))}
          </View>
        ) : done.length > 0 ? (
          <View style={{ gap: 8 }}>
            <Text
              style={{ color: tokens.foreground, fontSize: 18, fontWeight: "600" }}
            >{t`Done recently`}</Text>
            {done.map((run) => (
              <Pressable
                key={run.runId}
                onPress={() => {
                  const bot = bots.find((item) => item.id === run.botId);
                  if (bot) openBot(bot);
                }}
                style={{
                  borderWidth: 1,
                  borderColor: tokens.border,
                  backgroundColor: tokens.card,
                  borderRadius: 16,
                  padding: 12,
                }}
              >
                <Text style={{ color: tokens.foreground }} numberOfLines={1}>
                  {run.promptSnippet || run.botName}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </ScrollView>
      <HomeTabs />
    </View>
  );
}
