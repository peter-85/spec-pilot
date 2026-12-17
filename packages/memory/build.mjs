// Bundles the indexer and its dependencies into one file, so CI in another repository
// can run it with plain `node`, after a sparse checkout of dist/ and no `pnpm install`.
import { build } from "esbuild";

await build({
  entryPoints: ["src/index-repo.ts"],
  outfile: "dist/index-repo.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["pg-native"], // optional native driver that pg tries to load; not used
  // pg is CommonJS and calls require(); give the ESM bundle a working require.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
console.log("Built dist/index-repo.mjs");
