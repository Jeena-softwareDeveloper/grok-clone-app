import type { ComponentRef } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { View } from "react-native";
import { Keyboard, Platform } from "react-native";
import { AndroidSoftInputModes, KeyboardController } from "react-native-keyboard-controller";

/** Lifts the landing form just clear of the keyboard, leaving the welcome graphic in place. */
export function useFormLift({ height, landing }: { height: number; landing: boolean }) {
  const formLift = useRef<ComponentRef<typeof View>>(null);
  const keyboardVisible = useRef(false);
  const [formLiftGap, setFormLiftGap] = useState(0);
  const measureFormLiftGap = useCallback(() => {
    if (keyboardVisible.current) return;
    formLift.current?.measureInWindow((_x, y, _width, formHeight) => {
      // measureInWindow includes the lift, so a result that arrives after the keyboard
      // opens would treat the keyboard height as empty space and cancel the lift.
      if (keyboardVisible.current) return;
      setFormLiftGap(Math.max(0, Math.round(height - (y + formHeight))));
    });
  }, [height]);
  useEffect(() => {
    // iOS reports the keyboard before it moves, so a layout pass during the animation
    // cannot measure the lifted field and cancel the lift.
    const shown = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => {
        keyboardVisible.current = true;
      },
    );
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      keyboardVisible.current = false;
      measureFormLiftGap();
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [measureFormLiftGap]);
  // Android otherwise resizes the whole window, which moves the welcome graphic with the keyboard.
  useEffect(() => {
    if (!landing || Platform.OS !== "android") return;
    KeyboardController.setInputMode(AndroidSoftInputModes.SOFT_INPUT_ADJUST_NOTHING);
    return () => KeyboardController.setDefaultMode();
  }, [landing]);

  return { formLift, formLiftGap, keyboardVisible, measureFormLiftGap };
}
