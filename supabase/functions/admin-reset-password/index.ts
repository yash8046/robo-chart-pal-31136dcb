// Admin panel: email a user a password reset link, or set a new password.
// Staff accounts can only be changed by a super admin, otherwise any admin
// could take over a super admin's account.
import { isStaff, isSuperAdmin, isUuid, json, serveAdmin, writeAudit } from "../_shared/auth/adminCaller.ts";
import { sendRecoveryEmail } from "../_shared/auth/recoveryEmail.ts";

serveAdmin("admin-reset-password", "admin", async ({ callerId, admin, body, req }) => {
  const userId = body?.user_id;
  if (!isUuid(userId)) return json({ error: "Invalid user" }, 400);
  if (userId !== callerId && (await isStaff(admin, userId)) && !(await isSuperAdmin(admin, callerId))) {
    return json({ error: "Only a super admin can reset a staff member's password." }, 403);
  }
  const { data: target, error } = await admin.auth.admin.getUserById(userId);
  const email = target?.user?.email;
  if (error || !email) return json({ error: "This user has no email address." }, 404);

  if (body?.mode === "set_password") {
    const password = typeof body?.new_password === "string" ? body.new_password : "";
    if (password.length < 8 || password.length > 72) return json({ error: "Use a password of 8 to 72 characters." }, 400);
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password });
    if (updateError) return json({ error: updateError.message }, 400);
    await writeAudit(admin, { actor_id: callerId, action: "user.password_set", target_type: "user", target_id: userId });
    return json({ ok: true, mode: "set_password", email });
  }

  const result = await sendRecoveryEmail(admin, email, req.headers.get("origin"));
  if (result === "rate_limited") return json({ error: "Three reset emails were already sent in the last 15 minutes. Try again later." }, 429);
  if (result !== "sent") return json({ error: "The reset email could not be sent. Check the email provider in API Keys." }, 502);
  await writeAudit(admin, { actor_id: callerId, action: "user.password_reset_email", target_type: "user", target_id: userId });
  return json({ ok: true, mode: "send_email", email });
});
