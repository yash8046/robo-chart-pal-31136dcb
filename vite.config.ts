import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import fs from "fs";
import { componentTagger } from "lovable-tagger";
import pkg from "./package.json";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const appVersion = env.VITE_APP_VERSION || (pkg as any).version || "0.0.0";

  // Build number must always match the Android versionCode. Never hardcode a
  // stale fallback — read the gradle file, then derive from package.json
  // ("5.6.0" -> 56) so a forced update never reports the wrong build.
  const buildNumberFromGradle = (() => {
    try {
      const gradle = fs.readFileSync(
        path.resolve(__dirname, "android/app/build.gradle"),
        "utf8",
      );
      const m = gradle.match(/versionCode\s+(\d+)/);
      return m ? Number.parseInt(m[1], 10) : 0;
    } catch {
      return 0;
    }
  })();

  const buildNumberFromPkg = (() => {
    const [major = "0", minor = "0"] = String(appVersion).split(".");
    return Number.parseInt(major, 10) * 10 + Number.parseInt(minor, 10) || 0;
  })();

  const buildNumber =
    Number.parseInt(env.VITE_BUILD_NUMBER || "", 10) ||
    buildNumberFromGradle ||
    buildNumberFromPkg;


  // iOS versions independently of Android. Comparing an iOS release row with the
  // Android versionCode could lock current iOS users behind "Update required".
  const pbxproj = (() => {
    try {
      return fs.readFileSync(path.resolve(__dirname, "ios/App/App.xcodeproj/project.pbxproj"), "utf8");
    } catch {
      return "";
    }
  })();
  const iosVersion = pbxproj.match(/MARKETING_VERSION = ([\d.]+);/)?.[1] || appVersion;
  const iosBuildNumber =
    Number.parseInt(pbxproj.match(/CURRENT_PROJECT_VERSION = (\d+);/)?.[1] || "", 10) || buildNumber;

  return {
    // Web builds MUST use an absolute base: SEO pages live on nested paths
    // (/crypto-asset/bitcoin), and a relative './' base makes the browser look
    // for /crypto-asset/assets/*.js → 404 → blank page.
    // Native (Capacitor) builds set CAP_BUILD=1 and keep the relative base.
    base: env.CAP_BUILD === '1' ? './' : '/',
    server: {
      host: "::",
      port: 8080,
      hmr: {
        overlay: false,
      },
    },
    build: {
      modulePreload: {
        resolveDependencies: (_url, deps) => deps.filter((dep) => !dep.includes('vendor-charts')),
      },
    },
    plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __BUILD_NUMBER__: JSON.stringify(buildNumber),
      __IOS_APP_VERSION__: JSON.stringify(iosVersion),
      __IOS_BUILD_NUMBER__: JSON.stringify(iosBuildNumber),
      __NATIVE_BUILD__: JSON.stringify(env.CAP_BUILD === '1'),
    },
  };
});
