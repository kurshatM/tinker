// Typography tokens — Newsreader serif is non-negotiable per the brief.
// Loaded from Google Fonts in v1; same import is used in v2.

export const Typography = {
  fontFamilySerif: '"Newsreader", Georgia, serif',
  fontFamilyMono: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace',

  /** URL imported into the popup HTML and the in-page overlay shadow root. */
  newsreaderImportUrl:
    "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,200..800&display=swap",

  sizeBody: "13px",
  sizeQuestion: "15px",
  weightLight: 200,
  weightRegular: 400,
  weightSemibold: 600,
} as const;
