// Admin panel: permanently delete an account. Super admin only, cannot be undone.
import { isUuid, json, serveAdmin, writeAudit } from "../_shared/auth/adminCaller.ts";
import { deleteAccount } from "../_shared/accountDeletion.ts";
import * as razorpay from "../_shared/payments/razorpay.ts";

serveAdmin("admin-user-delete", "super_admin", async ({ callerId, admin, body }) => {
  const userId = body?.user_id;
  if (!isUuid(userId)) return json({ error: "Invalid user" }, 400);
  if (userId === callerId) return json({ error: "You cannot delete your own account from the admin panel." }, 400);
  const reason = typeof body?.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 500) : null;

  await writeAudit(admin, { actor_id: callerId, action: "user.delete", target_type: "user", target_id: userId, metadata: { reason } });
  try {
    await deleteAccount(admin, userId, razorpay);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("admin-user-delete incomplete", { userId, message });
    return json({ error: `The account was not fully deleted (${message}). It is safe to try again.` }, 500);
  }
  return json({ ok: true, deleted: userId });
});
