// Request plumbing shared by the admin-* functions. Only a signed-in,
// unsuspended staff member with the named role or permission reaches the handler.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders } from "../http/cors.ts";
import { adminClient, authenticateRequest } from "../edgeGuard.ts";

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** `admin` also accepts super admins; `permission:<name>` reads role_permissions. */
export type AdminAccess = "super_admin" | "admin" | `permission:${string}`;

type Client = ReturnType<typeof createClient>;
export type AdminRequest = {
  callerId: string;
  /** Service-role client. */
  admin: Client;
  /** Acts as the caller, so database functions apply their own checks. */
  asCaller: Client;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- request body, checked by each function
  body: any;
  req: Request;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID_RE.test(value);

async function hasAccess(admin: Client, userId: string, access: AdminAccess): Promise<boolean> {
  const { data, error } = access === "super_admin"
    ? await admin.rpc("has_role", { _user_id: userId, _role: "super_admin" })
    : access === "admin"
    ? await admin.rpc("is_admin", { _user_id: userId })
    : await admin.rpc("has_permission", { _user_id: userId, _permission: access.slice("permission:".length) });
  if (error) throw new Error(`role check: ${error.message}`);
  return data === true;
}

export const isSuperAdmin = (admin: Client, userId: string) => hasAccess(admin, userId, "super_admin");

/** True when the account holds any staff role. */
export async function isStaff(admin: Client, userId: string): Promise<boolean> {
  const { data, error } = await admin.from("user_roles").select("role").eq("user_id", userId).limit(1);
  if (error) throw new Error(`role check: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Records an admin action. Throws, so a caller never reports an unlogged change as clean. */
export async function writeAudit(
  admin: Client,
  entry: { actor_id: string | null; action: string; target_type: string; target_id: string; metadata?: Record<string, unknown> },
) {
  const { error } = await admin.from("admin_audit_logs").insert({ metadata: {}, ...entry });
  if (error) throw new Error(`audit log: ${error.message}`);
}

export function serveAdmin(name: string, access: AdminAccess, handler: (ctx: AdminRequest) => Promise<Response>) {
  Deno.serve(async (req) => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    try {
      const { userId, error } = await authenticateRequest(req, corsHeaders);
      if (error || !userId) return error ?? json({ error: "Unauthorized" }, 401);
      const admin = adminClient();
      if (!(await hasAccess(admin, userId, access))) return json({ error: "You do not have permission to do this." }, 403);
      const asCaller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: req.headers.get("Authorization")! } },
      });
      return await handler({ callerId: userId, admin, asCaller, body: await req.json().catch(() => ({})), req });
    } catch (err) {
      console.error(`${name} failed`, err instanceof Error ? err.message : String(err));
      return json({ error: "Something went wrong. Check the function logs and try again." }, 500);
    }
  });
}
