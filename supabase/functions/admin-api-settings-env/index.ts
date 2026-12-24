// Returns masked previews of env-var fallbacks for api_settings keys, or one
// revealed value (audit-logged). Super admin only.
import { json, serveAdmin, writeAudit } from "../_shared/auth/adminCaller.ts";

function maskValue(v: string, isSecret: boolean): string {
  if (!v) return "";
  if (!isSecret) return v;
  // Short secrets are hidden completely: four characters would give away too much.
  const tail = v.length >= 12 ? v.slice(-4) : "";
  return `${"•".repeat(Math.max(4, Math.min(20, v.length - tail.length)))}${tail}`;
}

/** Secrets that exist only on the server. The page shows whether they are set, never their value. */
const SERVER_SECRETS = [
  "APPLE_BUNDLE_ID", "APPLE_ISSUER_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY",
  "GOOGLE_PLAY_WEBHOOK_TOKEN", "GOOGLE_PLAY_PUBSUB_AUDIENCE", "GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT",
];

serveAdmin("admin-api-settings-env", "super_admin", async ({ callerId, admin, body, req }) => {
  // Installed versions still send the key name in the address.
  const revealKey = typeof body?.reveal === "string" ? body.reveal : new URL(req.url).searchParams.get("reveal");
  if (revealKey) {
    const { data: row, error } = await admin.from("api_settings").select("key").eq("key", revealKey).maybeSingle();
    if (error) throw new Error(`settings lookup: ${error.message}`);
    if (!row) return json({ error: "Unknown key" }, 404);
    const value = Deno.env.get(revealKey) || "";
    await writeAudit(admin, { actor_id: callerId, action: "api_settings.reveal_env", target_type: "api_setting", target_id: revealKey, metadata: { has_value: !!value } });
    return json({ key: revealKey, value });
  }

  const { data: settings, error } = await admin.from("api_settings").select("key, is_secret");
  if (error) throw new Error(`settings lookup: ${error.message}`);
  const env: Record<string, { has_env: boolean; masked: string; length: number }> = {};
  for (const s of settings ?? []) {
    const v = Deno.env.get(s.key) || "";
    env[s.key] = { has_env: !!v, masked: maskValue(v, s.is_secret), length: v.length };
  }
  for (const key of SERVER_SECRETS) {
    const v = Deno.env.get(key) || "";
    env[key] = { has_env: !!v, masked: "", length: 0 };
  }
  return json({ env });
});
