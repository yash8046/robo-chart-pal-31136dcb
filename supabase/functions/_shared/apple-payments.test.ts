// Run: deno test --allow-read --allow-env supabase/functions/_shared/apple-payments.test.ts
// The fixture holds a throwaway, test-only certificate chain (no real trust) plus
// Apple's PUBLIC Root CA - G3 certificate.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  APPLE_ROOT_G3_SPKI_SHA256,
  canonicalAppleTopUp,
  parseCertificate,
  verifyAppleJws,
  verifyJwsAgainstRoot,
} from "./apple-payments.ts";

const fx = JSON.parse(await Deno.readTextFile(new URL("./apple-payments.fixture.json", import.meta.url)));

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (bytes: Uint8Array | string) => {
  const u = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  return btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function signJws(payload: unknown, x5c = fx.x5c as string[]) {
  const pem = (fx.leafPkcs8Pem as string).replace(/-----[A-Z ]+-----/g, "").replace(/\s/g, "");
  const key = await crypto.subtle.importKey("pkcs8", b64(pem), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const h = b64url(JSON.stringify({ alg: "ES256", x5c }));
  const p = b64url(JSON.stringify(payload));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${b64url(sig)}`;
}

Deno.test("parses Apple's real Root CA - G3 certificate (was 'unexpected unused bits')", async () => {
  const cert = parseCertificate(b64(fx.appleRootG3Der));
  assertEquals(cert.sigHash, "SHA-384");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", cert.spki));
  assertEquals([...digest].map((b) => b.toString(16).padStart(2, "0")).join(""), APPLE_ROOT_G3_SPKI_SHA256);
});

Deno.test("a correctly signed 3-cert chain verifies", async () => {
  const jws = await signJws({ transactionId: "1", productId: "credits_25" });
  assert(await verifyJwsAgainstRoot(jws, fx.rootSpkiSha256));
});

Deno.test("tampered payload is rejected", async () => {
  const jws = await signJws({ transactionId: "1", productId: "credits_25" });
  const [h, , s] = jws.split(".");
  const forged = `${h}.${b64url(JSON.stringify({ transactionId: "1", productId: "credits_150" }))}.${s}`;
  assertEquals(await verifyJwsAgainstRoot(forged, fx.rootSpkiSha256), false);
});

Deno.test("a chain not rooted in Apple Root CA - G3 is rejected by the production check", async () => {
  const jws = await signJws({ transactionId: "1" });
  assertEquals(await verifyAppleJws(jws), false);
});

Deno.test("broken chain link is rejected", async () => {
  const [leaf, , root] = fx.x5c as string[];
  const jws = await signJws({ transactionId: "1" }, [leaf, root, root]);
  assertEquals(await verifyJwsAgainstRoot(jws, fx.rootSpkiSha256), false);
});

Deno.test("only known credit packs map to credits", () => {
  assertEquals(canonicalAppleTopUp("credits_25"), "credits_25");
  assertEquals(canonicalAppleTopUp("credits_60"), "credits_60");
  assertEquals(canonicalAppleTopUp("credits_150"), "credits_150");
  assertEquals(canonicalAppleTopUp("credits_9999"), null);
});
