type ExpoGlobal = {
  expo?: {
    getViewConfig?: (moduleName: string, viewName?: string) => unknown;
  };
};

export function hasNativeAndroidMenu(os: string): boolean {
  if (os !== "android") return true;
  const getViewConfig = (globalThis as ExpoGlobal).expo?.getViewConfig;
  if (typeof getViewConfig !== "function") return true;
  return Boolean(
    getViewConfig("ExpoUI", "DropdownMenuPopupView") &&
      getViewConfig("ExpoUI", "DropdownMenuGroupView"),
  );
}
