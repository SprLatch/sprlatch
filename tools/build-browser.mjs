import fs from "node:fs";
import path from "node:path";
import * as esbuild from "esbuild";

const outDir = path.resolve("public/vendor");
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: ["src/browser-entry.js"],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  outfile: "public/vendor/spr-browser.js",
  define: {
    "process.env.NODE_ENV": '"production"',
    global: "globalThis",
  },
  inject: [],
});

const stat = fs.statSync("public/vendor/spr-browser.js");
console.log(`BUNDLE_OK: public/vendor/spr-browser.js (${(stat.size / 1024).toFixed(1)} KB)`);
