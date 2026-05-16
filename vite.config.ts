import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  base: "./",
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  build: {
    // Modern Capacitor WebViews (Android 7+ / iOS 14+) support ES2022+, so we
    // can ditch the legacy polyfills that bloat the entry chunk.
    target: "esnext",
    minify: "esbuild",
    modulePreload: {
      resolveDependencies: (_url, deps) =>
        deps.filter((dep) => !dep.includes("vendor-charts") && !dep.includes("vendor-animation")),
    },
    rollupOptions: {
      output: {
        // Isolate heavy libraries into their own chunks so the splash screen
        // entry bundle stays as small as possible. They are only fetched
        // after the splash mounts and MainApp begins hydrating.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/[\\/]node_modules[\\/](framer-motion|motion)[\\/]/.test(id)) {
            return "vendor-animation";
          }
          if (
            /[\\/]node_modules[\\/](lightweight-charts|d3|d3-[a-z-]+|recharts|victory-[a-z-]+)[\\/]/.test(
              id
            )
          ) {
            return "vendor-charts";
          }
          if (/[\\/]node_modules[\\/]@supabase[\\/]/.test(id)) {
            return "vendor-supabase";
          }
          if (/[\\/]node_modules[\\/]@radix-ui[\\/]/.test(id)) {
            return "vendor-radix";
          }
          if (/[\\/]node_modules[\\/](react|react-dom|react-router-dom|scheduler)[\\/]/.test(id)) {
            return "vendor-react";
          }
        },
      },
    },
  },
  esbuild: {
    // Strip console + debugger from production builds to shave runtime cost
    // and bundle size. Kept in dev for debugging.
    drop: mode === "production" ? ["console", "debugger"] : [],
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
