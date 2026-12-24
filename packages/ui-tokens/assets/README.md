# App icon source

`Jeenora.icon/Assets/jeenora-bot.png` is the one logo for every platform: the coral
Jeenora mascot on its dark plate, 1024 pixels square. `Jeenora.icon` is the editable source for
macOS and iOS. Open it in Apple's Icon Composer with Xcode 26 or newer.

macOS packaging compiles the source into a Tahoe asset catalog and generates the
legacy ICNS fallback. Expo copies the same source into the iOS project.

Run `pnpm --filter @rakazo/ui-tokens export:brand` after changing the logo. It writes:

- `apps/mobile/assets/icon.png`: the opaque 1024-pixel square for the generic icon.
- `apps/desktop/assets/icon.png`, `icon.ico`, `icon-macos.png`: Linux, Windows and the
  macOS development icon with Dock margins.
- web and marketing favicons and install icons, and the marketing mark.
- `apps/www/public/brand/kit`: the logo, wordmark, app icon and mascot for the brand page.

`apps/mobile/assets/adaptive-icon.png` (the Android foreground), `icon-background.png`,
`monochrome-icon.png` and `splash-icon.png` are edited by hand. Android supplies its own mask:
never bake Mac corners, a rim, or an outer shadow into adaptive layers.

Run `pnpm --filter @rakazo/ui-tokens export:app-icons` to rebuild the alternate icons people
can pick (Light, Midnight, Coral). They are drawn from the mascot in `scripts/jeenora-mascot.ts`
on a different plate, and the script writes every platform's copy, so keep the ids in
`packages/contracts/src/clients/app-icons.ts` in step with `APP_ICON_VARIANTS`.
