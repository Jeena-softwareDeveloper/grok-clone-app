import { t } from "@lingui/core/macro";
import type { AppIcon } from "@rakazo/contracts";

export function appIconLabel(icon: AppIcon): string {
  switch (icon) {
    case "default":
      return t`Original`;
    case "light":
      return t`Light`;
    case "midnight":
      return t`Midnight`;
    case "coral":
      return t`Coral`;
  }
}
