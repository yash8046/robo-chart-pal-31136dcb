// Admin panel: suspend or restore an account, in the database and in Auth.
// The database functions decide who may be suspended and write the audit log.
import { isUuid, json, serveAdmin } from "../_shared/auth/adminCaller.ts";

serveAdmin("admin-user-ban", "permission:users.ban", async ({ admin, asCaller, body }) => {
  const userId = body?.user_id ?? body?._user_id;
  if (!isUuid(userId)) return json({ error: "Invalid user" }, 400);

  if (body?.action === "unban") {
    const { data, error } = await asCaller.rpc("admin_unban_user", { _user_id: userId });
    if (error) return json({ error: error.message }, 400);
    const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" } as never);
    if (authError) return json({ error: `Restored in the app, but sign-in is still blocked: ${authError.message}`, database_unbanned: true }, 500);
    return json({ ok: true, action: "unban", database: data, login_blocked: false });
  }

  const reason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;
  const expiresAt = typeof body?.expires_at === "string" && body.expires_at ? body.expires_at : null;
  const secondsLeft = expiresAt ? Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000) : null;
  if (secondsLeft !== null && !(secondsLeft > 0)) return json({ error: "The end date must be in the future." }, 400);

  const { data, error } = await asCaller.rpc("admin_ban_user", { _user_id: userId, _reason: reason, _expires_at: expiresAt });
  if (error) return json({ error: error.message }, 400);
  const { error: authError } = await admin.auth.admin.updateUserById(userId, {
    ban_duration: secondsLeft === null ? "876000h" : `${Math.max(60, secondsLeft)}s`,
  } as never);
  if (authError) return json({ error: `Suspended in the app, but sign-in is not blocked: ${authError.message}`, database_banned: true }, 500);
  return json({ ok: true, action: "ban", database: data, login_blocked: true });
});
