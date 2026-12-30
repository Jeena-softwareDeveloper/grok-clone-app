import type { ReactNode } from "react";
import { createElement } from "react";

type Props = {
  children?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityRole?: string;
  testID?: string;
  style?: unknown;
};

function Host({
  tag,
  children,
  onPress,
  disabled,
  accessibilityRole,
  testID,
}: Props & { tag: string }) {
  if (tag === "button" || onPress) {
    return createElement(
      "button",
      { type: "button", disabled, onClick: onPress, "data-testid": testID },
      children,
    );
  }
  return createElement(
    tag === "text" ? "p" : "div",
    { "data-testid": testID, role: accessibilityRole },
    children,
  );
}

function View(props: Props) {
  return <Host tag="div" {...props} />;
}

function Text(props: Props) {
  return <Host tag="text" {...props} />;
}

function Pressable(props: Props) {
  return <Host tag="button" {...props} />;
}

function ScrollView(props: Props) {
  return <Host tag="div" {...props} />;
}

export { Pressable, ScrollView, Text, View };
export const Alert = { alert: () => undefined };
export const BackHandler = { addEventListener: () => ({ remove: () => undefined }) };
export const Linking = { openURL: async () => undefined };
export const StyleSheet = {
  create: <T,>(styles: T) => styles,
  hairlineWidth: 1,
};
export const Platform = {
  OS: "ios",
  select: <T,>(spec: { ios?: T; default?: T }) => spec.ios ?? spec.default,
};
export const ActivityIndicator = () => createElement("span", null, "Loading");
export const Appearance = {
  getColorScheme: () => "dark" as const,
  setColorScheme: () => undefined,
  addChangeListener: () => ({ remove: () => undefined }),
};
export const PlatformColor = (name: string) => name;
export const AccessibilityInfo = { announceForAccessibility: () => undefined };
export function useWindowDimensions() {
  return { width: 390, height: 844, scale: 1, fontScale: 1 };
}
