export const BRAND_KIT_PATH = "/brand/";
export const WORDMARK_SVG_PATH = "/brand/kit/jeenora-wordmark.svg";

export const BRAND_LOGOS = [
  {
    name: "Logo",
    file: "/brand/kit/jeenora-logo.png",
    preview: "/brand/kit/jeenora-logo-preview.webp",
    format: "PNG · 2560 × 576",
  },
  {
    name: "Wordmark",
    file: WORDMARK_SVG_PATH,
    preview: WORDMARK_SVG_PATH,
    format: "SVG",
  },
  {
    name: "App icon",
    file: "/brand/kit/jeenora-icon.png",
    preview: "/brand/kit/jeenora-icon-preview.webp",
    format: "PNG · 1024 × 1024",
  },
  {
    name: "Mascot",
    file: "/brand/kit/jeenora-mascot.png",
    preview: "/brand/kit/jeenora-mascot-preview.webp",
    format: "PNG · 700 × 700",
  },
] as const;

export const BRAND_COLORS = [
  { name: "Coral", hex: "#FF7A5F" },
  { name: "Ink", hex: "#23100C" },
  { name: "White", hex: "#FFFFFF" },
] as const;
