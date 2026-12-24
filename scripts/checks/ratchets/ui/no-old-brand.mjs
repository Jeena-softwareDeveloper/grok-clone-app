export const message =
  'Customers see the product as "Jeenora Desk". Do not show "Rakazo" in UI copy, native strings or the marketing site, and do not position the product as a Grok Bot alternative. Package names, identifiers and URLs are fine.';

export const include = [
  "apps/www/src/**/*.{ts,astro,md}",
  "apps/www/public/*.webmanifest",
  "apps/mobile/ios-*/Info.plist",
  "apps/mobile/modules/*/android/src/main/res/values*/*.xml",
  "apps/web/src/**/*.{ts,tsx}",
  "apps/mobile/{app,components,lib}/**/*.{ts,tsx}",
  "apps/desktop/src/**/*.{ts,tsx}",
];

export const exclude = ["**/*.{test,spec}.*"];

const OLD_NAME = /\bRakazo\b/;
const GROK_BOT = /\bgrok bot\b/i;

const STRING = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60`;

// The translatable strings in app code: <Trans> children, t`` and msg`` templates, and the
// strings passed to t(...), msg(...) or defineMessage(...).
const MESSAGES = new RegExp(
  [
    String.raw`<Trans\b[\s\S]*?<\/Trans>`,
    String.raw`\b(?:t|msg)\x60(?:\\[\s\S]|[^\x60\\])*\x60`,
    String.raw`\b(?:t|msg|defineMessage)\(\s*(?:${STRING}|\{[^}]*\})`,
  ].join("|"),
  "g",
);

export function count(text, path) {
  if (/^apps\/(web|mobile|desktop)\/(src|app|components|lib)\//.test(path)) {
    const hits = [];
    for (const match of text.matchAll(MESSAGES)) {
      if (!OLD_NAME.test(match[0])) continue;
      const line = text.slice(0, match.index).split("\n").length;
      hits.push({ line, text: match[0].split("\n")[0].trim().slice(0, 160) });
    }
    return hits;
  }
  return text
    .split("\n")
    .flatMap((lineText, index) =>
      OLD_NAME.test(lineText) || GROK_BOT.test(lineText)
        ? [{ line: index + 1, text: lineText.trim().slice(0, 160) }]
        : [],
    );
}
