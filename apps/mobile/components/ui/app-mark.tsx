import { useLingui } from "@lingui/react/macro";
import { useTimeout } from "@rakazo/chat-ui/hooks";
import { useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import appMark from "../../assets/app-mark.png";
import { native, useThemedStyles } from "../../lib/native/native";

const DEFAULT_MARK = 64;

/** The 3D Jeenora Desk app mark; tapping plays a subtle hop and says Hii!. */
export function AppMark({ size = DEFAULT_MARK }: { size?: number }) {
  const { t } = useLingui();
  const styles = useThemedStyles(createAppMarkStyles);
  const reducedMotion = useReducedMotion();
  const [greeting, setGreeting] = useState(false);
  const [greetKey, setGreetKey] = useState(0);
  const hop = useSharedValue(0);
  useTimeout(() => setGreeting(false), greeting ? 2200 : null, greetKey);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: hop.value }],
  }));

  const sayHi = () => {
    setGreeting(true);
    setGreetKey((k) => k + 1);
    if (!reducedMotion) {
      hop.value = withSequence(
        withSpring(-12, { damping: 10, stiffness: 260 }),
        withSpring(0, { damping: 12, stiffness: 220 }),
      );
    }
  };

  return (
    <View style={styles.wrap}>
      {greeting ? (
        <Animated.View
          key={greetKey}
          entering={reducedMotion ? undefined : FadeIn.duration(160)}
          exiting={reducedMotion ? undefined : FadeOut.duration(180)}
          style={styles.bubble}
        >
          <Text style={styles.bubbleText}>{t`Hii!`}</Text>
        </Animated.View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t`Say hi to Jeenora Desk`}
        onPress={sayHi}
      >
        <Animated.View style={animatedStyle}>
          <Image
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            source={appMark}
            style={[
              styles.icon,
              {
                width: size,
                height: size,
                borderRadius: size * 0.225,
              },
            ]}
          />
        </Animated.View>
      </Pressable>
    </View>
  );
}

function createAppMarkStyles() {
  return StyleSheet.create({
    wrap: {
      alignItems: "center",
      alignSelf: "center",
    },
    bubble: {
      marginBottom: 8,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 16,
      backgroundColor: native.fill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: native.separator,
    },
    bubbleText: {
      color: native.label,
      fontSize: 13,
      fontWeight: "600",
    },
    icon: {
      borderCurve: "continuous",
      // Keeps the icon's dark edge from melting into a dark page.
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: native.separator,
      overflow: "hidden",
      alignSelf: "center",
    },
  });
}
