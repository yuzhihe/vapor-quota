// Rune loads one CommonJS window half. Keep only the host modules external. Drop unused
// Node imports from shared modules, and let the package check catch any live built-ins.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite-plus";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const outDir = path.join(root, "dist/gui-experimental");
await build({
  configFile: false,
  root,
  logLevel: "warn",
  define: { Intl: "undefined", __OQ_VERSION__: JSON.stringify(version) },
  build: {
    outDir,
    target: "es2022",
    minify: false,
    lib: { entry: "src/rune/init.ts", formats: ["cjs"], fileName: () => "init.js" },
    rollupOptions: {
      external: (id) => isBuiltin(id) || id === "@opencode/plugin" || id === "@opencode/ui",
      treeshake: {
        moduleSideEffects: (id, external) =>
          !(external && isBuiltin(id)) && !id.endsWith("/src/core/redact.ts"),
      },
      output: { exports: "default" },
    },
  },
});
const manifest = readFileSync(path.join(root, "src/rune/plugin.toml"), "utf8");
cpSync(path.join(root, "src/rune/icons"), path.join(outDir, "icons"), { recursive: true });
// The desktop caches rasterized icons. Pre-rotate half a turn at build time:
// the two arrows are symmetric, and rotating the enclosing box in Rune can
// leave a cached glyph stationary. No SVG parsing or path math per frame.
const refresh = readFileSync(path.join(root, "src/rune/icons/quota-refresh.svg"), "utf8");
for (let frame = 1; frame < 15; frame++) {
  writeFileSync(
    path.join(outDir, `icons/quota-refresh-${frame}.svg`),
    refresh.replace("<path ", `<path transform="rotate(${frame * 12} 12 12)" `),
  );
}
writeFileSync(path.join(outDir, "plugin.toml"), manifest.replace("__OQ_VERSION__", version));
