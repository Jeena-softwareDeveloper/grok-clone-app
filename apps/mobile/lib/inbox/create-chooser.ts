import type { MenuAction } from "@expo/ui/community/menu";
import { i18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { materialIcons } from "../appearance/material-icons";

export type CreateAction = "bot" | "group" | "section" | "space" | "multi_worker";

export const createMenuItems = [
  {
    id: "bot",
    label: msg`New bot`,
    sfSymbol: "person.crop.circle.badge.plus",
    materialIcon: "person_add",
  },
  { id: "group", label: msg`New group chat`, sfSymbol: "person.2", materialIcon: "group" },
  // Hidden for now: sections option disabled.
  // {
  //   id: "section",
  //   label: msg`New section`,
  //   sfSymbol: "folder.badge.plus",
  //   materialIcon: "create_new_folder",
  // },
  {
    id: "space",
    label: msg`New private space`,
    sfSymbol: "square.grid.2x2",
    materialIcon: "grid_view",
  },
] as const;

export const personalCreateMenuItems = [
  {
    id: "multi_worker",
    label: msg`Enable Multi-Worker`,
    sfSymbol: "building.2",
    materialIcon: "grid_view",
  },
] as const;

export function visibleCreateMenuItems(multiWorkerEnabled = false) {
  return multiWorkerEnabled ? createMenuItems : personalCreateMenuItems;
}

export function createMenuActions(
  platform: string,
  options?: { multiWorkerEnabled?: boolean },
): MenuAction[] {
  return visibleCreateMenuItems(options?.multiWorkerEnabled).map(
    ({ id, label, sfSymbol, materialIcon }) => ({
      id,
      title: i18n._(label),
      image: platform === "ios" ? sfSymbol : materialIcons[materialIcon],
    }),
  );
}

export function isCreateAction(id: string): id is CreateAction {
  return (
    createMenuItems.some((item) => item.id === id) ||
    personalCreateMenuItems.some((item) => item.id === id)
  );
}
