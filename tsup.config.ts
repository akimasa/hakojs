import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server/index.ts"],
  format: ["esm"],
  outDir: "dist/server",
  target: "node22",
  sourcemap: true,
  clean: true,
  removeNodeProtocol: false,
});
