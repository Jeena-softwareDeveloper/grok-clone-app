import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { androidInstallSource, sellsPlans } from "../platform/install-source";

// Development builds never ship through Google Play, so they sell plans for testing checkout.
let known: boolean | null = Platform.OS === "android" && !__DEV__ ? null : true;
let reading: Promise<boolean> | null = null;

/** Whether this install may sell plans. False until an Android install source is read. */
export function usePurchasesAllowed(): boolean {
  const [allowed, setAllowed] = useState(known ?? false);
  useEffect(() => {
    if (known !== null) return;
    reading ??= sellsPlans(Platform.OS).then((next) => (known = next));
    let mounted = true;
    void reading.then((next) => {
      if (mounted) setAllowed(next);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return allowed;
}

/** Whether an install outside Google Play may point to the web to choose a plan. False until read. */
export function useWebPlanLinkAllowed(): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let mounted = true;
    void androidInstallSource().then((source) => {
      if (mounted) setAllowed(source !== "play");
    });
    return () => {
      mounted = false;
    };
  }, []);
  return allowed;
}
