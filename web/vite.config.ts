import { defineConfig } from "vitest/config";
import { loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import stylex from "@stylexjs/unplugin/vite";
import { assertApiUrl } from "./scripts/api-url-guard.mjs";

// Emits the file list the service worker precaches for offline route screens: each lazy screen's chunk
// plus its static imports, so an unvisited local screen still renders offline. Dynamic imports (the
// dictionary) stay out of the install on purpose.
const offlineScreens: Plugin = {
  name: "offline-screen-files",
  apply: "build",
  generateBundle(_, bundle) {
    const files = new Set<string>();
    const add = (name: string) => {
      const output = bundle[name];
      if (!output || output.type !== "chunk" || files.has(name)) return;
      files.add(name);
      for (const dependency of output.imports) add(dependency);
      for (const css of output.viteMetadata?.importedCss ?? []) files.add(css);
    };
    for (const output of Object.values(bundle)) {
      if (output.type === "chunk" && output.facadeModuleId && /\/src\/(?:review\/ReviewDeck|lesson\/LessonDetail|landing\/Landing)\.tsx$/.test(output.facadeModuleId)) {
        add(output.fileName);
      }
    }
    this.emitFile({ type: "asset", fileName: "offline-screens.js", source: `self.RTE_OFFLINE_SCREENS=${JSON.stringify([...files].sort())};\n` });
  },
};

const stylexPlugin = stylex();
// @stylexjs/unplugin 0.19.1 clears its CSS-update interval only on httpServer close, which Vitest's server lacks; drop this when upstream clears it on server close.
if (process.env.VITEST) {
  delete stylexPlugin.configureServer;
}

export default defineConfig(({ command, mode, isPreview }) => {
  if (command === "serve" && !isPreview && !process.env.VITEST) {
    // Hosting has not fixed the production API origin; gate the build too once hosting fixes the production API origin.
    assertApiUrl(loadEnv(mode, process.cwd(), "VITE_").VITE_API_URL);
  }

  return {
    plugins: [react(), stylexPlugin, offlineScreens],
    // @stylexjs/unplugin 0.19.2 loads imports inside transform, while Vite holds optimized deps until every transform
    // ends: a request early in a cold start deadlocks. Drop this when StyleX ships the fix for
    // https://github.com/meta/stylex/issues/1912.
    optimizeDeps: { holdUntilCrawlEnd: false },
    test: {
      environment: "happy-dom",
      setupFiles: "./src/test/setup.ts",
      include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
      // Pin the API origin so web/.env and the shell cannot prefix request URLs in tests; client.test.ts stubs its own.
      env: { VITE_API_URL: "" },
      // Full StrictMode App renders in React dev under happy-dom take ~0.2-0.5 s alone but reached 16.7 s under 3 concurrent runs on 8 cores.
      testTimeout: 30000,
    },
  };
});
