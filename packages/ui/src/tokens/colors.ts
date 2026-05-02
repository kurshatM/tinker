// Color tokens — direct port of v1's `popup.css :root` and `toast.js` palette.
// Treat these as read-only; CSS components consume the corresponding CSS
// custom properties from `tokens.css`.

export const Colors = {
  scrollPaper: "#FAF8F5",
  scrollPaperDomain: "#F0ECE4",
  scrollRod: "#2C2826",
  scrollRodLight: "#3D3835",
  scrollRodAccent: "#B8A088",

  inkPrimary: "#1A1816",
  inkSecondary: "#6B635B",
  inkFaint: "#B5ADA3",

  vermillion: "#D44B2C",
  vermillionDark: "#BF3F22",
  vermillionSoft: "#E8734F",

  indigo: "#3D5A80",

  successGreen: "#5B8C5A",
  errorRed: "#A63D2F",

  // Smart Inspect overlay tints (new in v2).
  inspectTextTint: "rgba(184, 132, 248, 0.22)", // light purple
  inspectSymbolTint: "rgba(102, 187, 106, 0.22)", // green
  inspectHoverBorder: "#E91E8F", // magenta
} as const;
