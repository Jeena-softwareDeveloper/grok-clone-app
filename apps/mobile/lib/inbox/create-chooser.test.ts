import { afterEach, describe, expect, it, vi } from "vitest";
import { resetI18nForTests } from "../i18n/i18n";
import { createMenuActions, isCreateAction } from "./create-chooser";

vi.mock("../appearance/material-icons", () => ({
  materialIcons: { person_add: 101, group: 102, create_new_folder: 104, grid_view: 103 },
}));

afterEach(() => resetI18nForTests());

describe("create menu", () => {
  it("shows only Enable Multi-Worker in Single Personal mode", () => {
    expect(createMenuActions("ios")).toEqual([
      { id: "multi_worker", title: "Enable Multi-Worker", image: "building.2" },
    ]);
    expect(createMenuActions("android").map(({ id, image }) => [id, image])).toEqual([
      ["multi_worker", 103],
    ]);
  });

  it("uses SF Symbols on iOS in Multi-Worker mode, in the app language, without New section", () => {
    resetI18nForTests("de");
    expect(createMenuActions("ios", { multiWorkerEnabled: true })).toEqual([
      { id: "bot", title: "Neuer Bot", image: "person.crop.circle.badge.plus" },
      { id: "group", title: "Neuer Gruppenchat", image: "person.2" },
      { id: "space", title: "Neuer privater Space", image: "square.grid.2x2" },
    ]);
  });

  it("uses Material icon assets on Android in Multi-Worker mode in the same order", () => {
    expect(
      createMenuActions("android", { multiWorkerEnabled: true }).map(({ id, image }) => [
        id,
        image,
      ]),
    ).toEqual([
      ["bot", 101],
      ["group", 102],
      ["space", 103],
    ]);
  });

  it.each(["bot", "group", "space", "multi_worker"])("accepts %s", (id) => {
    expect(isCreateAction(id)).toBe(true);
  });

  it.each(["", "section", "other", "Bot", "person_add", "constructor"])("rejects %s", (id) => {
    expect(isCreateAction(id)).toBe(false);
  });
});
