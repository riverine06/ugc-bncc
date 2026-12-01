import { build } from "esbuild";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const functionsDir = path.join(rootDir, "functions");

mkdirSync(functionsDir, { recursive: true });

await build({
  entryPoints: [path.join(rootDir, "server", "app.ts")],
  outfile: path.join(functionsDir, "api-bundle.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["express", "cors", "multer"],
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});

const rootConfig = path.join(rootDir, "firebase-applet-config.json");
const fnConfig = path.join(functionsDir, "firebase-applet-config.json");
if (existsSync(rootConfig)) {
  copyFileSync(rootConfig, fnConfig);
}

const fnNodeModules = path.join(functionsDir, "node_modules");
if (!existsSync(fnNodeModules)) {
  console.log("[build-functions] Installing Firebase Functions runtime dependencies...");
  const result = spawnSync("npm", ["install", "--omit=dev"], {
    cwd: functionsDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

console.log("[build-functions] Bundled functions/api-bundle.mjs successfully.");
