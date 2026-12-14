// Bundles the server and its dependencies into one file, so the plugin can run it
// with plain `node` and no `pnpm install` on the user's machine.
import { build } from "esbuild";

await build({
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["pg-native"], // optional native driver that pg tries to load; not used
  // pg is CommonJS and calls require(); give the ESM bundle a working require.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.log("Built dist/server.mjs");
