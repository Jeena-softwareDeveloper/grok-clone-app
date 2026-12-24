import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { mascotSvg } from "./jeenora-mascot.ts";

const root = new URL("../../../", import.meta.url);
const path = (name: string) => fileURLToPath(new URL(name, root));
const source = path("packages/ui-tokens/assets/Jeenora.icon/Assets/jeenora-bot.png");

// The source is a full-bleed square: the coral mascot on its own dark plate.
const square = await sharp(source).resize(1024, 1024).png().toBuffer();
const mask = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" rx="200" fill="white"/></svg>',
);
async function roundedCorners(input: Buffer) {
  return sharp(input)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}
const rounded = await roundedCorners(square);

async function png(input: Buffer, name: string, size: number) {
  await sharp(input).resize(size, size).png().toFile(path(name));
}

async function webp(input: Buffer, name: string, width: number) {
  await sharp(input).resize({ width }).webp({ quality: 90 }).toFile(path(name));
}

// PNG frames in ICO are supported by modern Windows and browser favicon loaders.
async function ico(input: Buffer, name: string, sizes: number[]) {
  const frames = await Promise.all(sizes.map((size) => sharp(input).resize(size).png().toBuffer()));
  const header = Buffer.alloc(6 + frames.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  let offset = header.length;
  frames.forEach((frame, index) => {
    const entry = 6 + index * 16;
    const size = sizes[index] ?? 0;
    header[entry] = header[entry + 1] = size === 256 ? 0 : size;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(frame.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += frame.length;
  });
  await writeFile(path(name), Buffer.concat([header, ...frames]));
}

for (const app of ["web", "www"]) {
  const publicDir = `apps/${app}/public`;
  await png(rounded, `${publicDir}/favicon-16x16.png`, 16);
  await png(rounded, `${publicDir}/favicon-32x32.png`, 32);
  await png(rounded, `${publicDir}/favicon.png`, 128);
  await png(square, `${publicDir}/apple-touch-icon.png`, 180);
  await png(square, `${publicDir}/icon-192.png`, 192);
  await png(square, `${publicDir}/icon-512.png`, 512);
  await ico(rounded, `${publicDir}/favicon.ico`, [16, 32, 48]);
}

const brand = "apps/www/public/brand";
await mkdir(path(`${brand}/kit`), { recursive: true });
for (const old of [
  "rakazo-mark.png",
  "rakazo-mark-72.webp",
  "kit/rakazo-icon.png",
  "kit/rakazo-icon-preview.webp",
  "kit/rakazo-logo.png",
  "kit/rakazo-logo-preview.webp",
  "kit/rakazo-mascot.png",
  "kit/rakazo-mascot-preview.webp",
  "kit/rakazo-wordmark.svg",
]) {
  await rm(path(`${brand}/${old}`), { force: true });
}
await png(rounded, `${brand}/jeenora-mark.png`, 256);
// The site header shows the mark at 36px; 72px covers 2x screens.
await webp(rounded, `${brand}/jeenora-mark-72.webp`, 72);

// The kit: app icon, mascot alone, wordmark, and the logo (icon beside the wordmark).
await png(rounded, `${brand}/kit/jeenora-icon.png`, 1024);
await webp(rounded, `${brand}/kit/jeenora-icon-preview.webp`, 480);
const mascot = await sharp(Buffer.from(mascotSvg(700)))
  .png()
  .toBuffer();
await sharp(mascot).toFile(path(`${brand}/kit/jeenora-mascot.png`));
await webp(mascot, `${brand}/kit/jeenora-mascot-preview.webp`, 480);

const WORDMARK_FONT = "Inter, 'Segoe UI', Helvetica, Arial, sans-serif";
const wordmark = (fill: string, width: number, height: number, fontSize: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><title>Jeenora Desk</title><text x="0" y="${Math.round(height * 0.76)}" font-family="${WORDMARK_FONT}" font-size="${fontSize}" font-weight="600" letter-spacing="-1" fill="${fill}">Jeenora Desk</text></svg>`;
await writeFile(
  path(`${brand}/kit/jeenora-wordmark.svg`),
  `${wordmark("#23100C", 760, 120, 100)}\n`,
);

const LOGO_HEIGHT = 576;
const logoIcon = await sharp(rounded).resize(LOGO_HEIGHT, LOGO_HEIGHT).png().toBuffer();
const logoText = await sharp(Buffer.from(wordmark("#23100C", 1900, 300, 260)))
  .png()
  .toBuffer();
const logo = await sharp({
  create: { width: 2560, height: LOGO_HEIGHT, channels: 4, background: "transparent" },
})
  .composite([
    { input: logoIcon, top: 0, left: 0 },
    { input: logoText, top: Math.round((LOGO_HEIGHT - 300) / 2), left: LOGO_HEIGHT + 80 },
  ])
  .png()
  .toBuffer();
await sharp(logo).toFile(path(`${brand}/kit/jeenora-logo.png`));
await webp(logo, `${brand}/kit/jeenora-logo-preview.webp`, 640);

await png(rounded, "apps/mobile/assets/favicon.png", 128);
await png(square, "apps/mobile/assets/icon.png", 1024);
await png(rounded, "apps/desktop/assets/icon.png", 1024);
await ico(rounded, "apps/desktop/assets/icon.ico", [16, 32, 48, 64, 128, 256]);

// The macOS development icon: the rounded plate inset for Dock margins.
const MAC_PLATE = 824;
const MAC_MARGIN = (1024 - MAC_PLATE) / 2;
const macMask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${MAC_PLATE}" height="${MAC_PLATE}"><rect width="${MAC_PLATE}" height="${MAC_PLATE}" rx="185" fill="white"/></svg>`,
);
const macPlate = await sharp(square)
  .resize(MAC_PLATE, MAC_PLATE)
  .composite([{ input: macMask, blend: "dest-in" }])
  .png()
  .toBuffer();
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: "transparent" } })
  .composite([{ input: macPlate, top: MAC_MARGIN, left: MAC_MARGIN }])
  .png()
  .toFile(path("apps/desktop/assets/icon-macos.png"));

// Android notification icons must be white alpha silhouettes, with transparent eyes.
const silhouette = await sharp(path("apps/mobile/assets/monochrome-icon.png"))
  .resize(72, 72)
  .extractChannel("alpha")
  .toBuffer();
await sharp({ create: { width: 72, height: 72, channels: 3, background: "white" } })
  .joinChannel(silhouette)
  .png()
  .toFile(path("apps/mobile/assets/notification-icon.png"));
