import { useLingui } from "@lingui/react/macro";
import type { LegalLinks as LegalLinkSet } from "@rakazo/contracts";
import { DEFAULT_LEGAL_LINKS } from "@rakazo/contracts";
import { typeScale } from "@rakazo/ui-tokens";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useMobileTokens } from "../../lib/native/native";
import { openExternalUrl } from "../../lib/platform/open-url";

type Page = keyof LegalLinkSet;

/** Terms, privacy and refund pages. Without `links` it shows the product's own, for screens before sign-in. */
export function LegalLinks({
  links = DEFAULT_LEGAL_LINKS,
  pages = ["terms", "privacy"],
}: {
  links?: LegalLinkSet;
  pages?: Page[];
}) {
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const label: Record<Page, string> = {
    terms: t`Terms`,
    privacy: t`Privacy`,
    refunds: t`Refunds`,
  };
  return (
    <View style={styles.row}>
      {pages.map((page) => (
        <Pressable
          key={page}
          accessibilityRole="link"
          hitSlop={8}
          onPress={() => void openExternalUrl(links[page])}
        >
          <Text style={[styles.label, { color: tokens.mutedForeground }]}>{label[page]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 24 },
  label: { ...typeScale.footnote, textDecorationLine: "underline" },
});
