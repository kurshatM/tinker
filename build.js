const esbuild = require("esbuild");
const fs = require("fs");
const path = require("path");

const isWatch = process.argv.includes("--watch");

const dist = path.join(__dirname, "dist");

// Copy static assets
function copyStatic() {
  // Ensure dist directories exist
  fs.mkdirSync(path.join(dist, "popup"), { recursive: true });
  fs.mkdirSync(path.join(dist, "options"), { recursive: true });
  fs.mkdirSync(path.join(dist, "icons"), { recursive: true });

  // Copy manifest
  fs.copyFileSync("src/manifest.json", path.join(dist, "manifest.json"));

  // Copy HTML files
  fs.copyFileSync("src/popup/popup.html", path.join(dist, "popup/popup.html"));
  fs.copyFileSync("src/popup/popup.css", path.join(dist, "popup/popup.css"));
  fs.copyFileSync("src/options/options.html", path.join(dist, "options/options.html"));

  // Copy icons
  const iconsDir = path.join(__dirname, "icons");
  if (fs.existsSync(iconsDir)) {
    for (const file of fs.readdirSync(iconsDir)) {
      fs.copyFileSync(path.join(iconsDir, file), path.join(dist, "icons", file));
    }
  }
}

copyStatic();

const buildOptions = {
  entryPoints: [
    { in: "src/background/main.js", out: "background" },
    { in: "src/content/main.js", out: "content" },
    { in: "src/popup/popup.js", out: "popup/popup" },
    { in: "src/options/options.js", out: "options/options" },
  ],
  bundle: true,
  outdir: dist,
  format: "iife",
  target: "es2020",
  logLevel: "info",
};

if (isWatch) {
  esbuild.context(buildOptions).then((ctx) => {
    ctx.watch();
    console.log("Watching for changes...");
  });
} else {
  esbuild.build(buildOptions).then(() => {
    console.log("Build complete.");
  });
}
