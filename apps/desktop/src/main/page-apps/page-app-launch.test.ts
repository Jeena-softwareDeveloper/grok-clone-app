import { describe, expect, it } from "vitest";
import { launchedPageAppId, launcherExecutable, pageAppArgument } from "./page-app-launch.js";

describe("launchedPageAppId", () => {
  it("reads the app a launcher started on Windows and Linux", () => {
    const argv = ["C:\\Jeenora Desk\\Jeenora Desk.exe", pageAppArgument("app_1-B")];
    expect(launchedPageAppId(argv, "win32")).toBe("app_1-B");
    expect(launchedPageAppId(argv, "linux")).toBe("app_1-B");
  });

  it("starts Jeenora Desk itself on macOS and for an id that is not plain", () => {
    expect(launchedPageAppId(["Jeenora Desk", "--page-app=app1"], "darwin")).toBeNull();
    expect(launchedPageAppId(["rakazo", "--page-app=../app1"], "linux")).toBeNull();
    expect(launchedPageAppId(["rakazo", "--page-app="], "linux")).toBeNull();
    expect(launchedPageAppId(["rakazo"], "win32")).toBeNull();
  });
});

describe("launcherExecutable", () => {
  it("runs the AppImage when there is one, otherwise Jeenora Desk's own executable", () => {
    expect(
      launcherExecutable({ APPIMAGE: "/home/a/Jeenora Desk.AppImage" }, "/tmp/.mount/rakazo"),
    ).toBe("/home/a/Jeenora Desk.AppImage");
    expect(launcherExecutable({}, "/opt/rakazo/rakazo")).toBe("/opt/rakazo/rakazo");
  });
});
