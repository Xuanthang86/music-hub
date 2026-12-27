import { ensureMissingColumns, fail } from "./lib/helpers.ts";
import { handleAdminRoutes } from "./routes/admin.ts";
import { handleAuthRoutes } from "./routes/auth.ts";
import { handlePublicRoutes } from "./routes/public.ts";
import { handleUserRoutes } from "./routes/user.ts";
import { runCatalogIngestion } from "./lib/catalog-ingestion.ts";

async function api(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
  const method = req.method.toUpperCase();

  if (method !== "GET" && method !== "HEAD" && req.headers.get("Origin") !== url.origin) {
    return fail("Origin không hợp lệ", 403);
  }

  const sid = req.headers.get("Cookie")?.match(/(?:^|; )sid=([\w-]+)/)?.[1];
  const me = sid
    ? await env.DB.prepare(
        "SELECT u.id,u.role,u.email,u.display_name,u.status FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.status='active'"
      )
        .bind(sid, Date.now())
        .first<User>()
    : null;

  const authRes = await handleAuthRoutes(req, env, path, method, sid, me);
  if (authRes) return authRes;

  const pubRes = await handlePublicRoutes(req, env, path, method, url, me);
  if (pubRes) return pubRes;

  if (!me) return fail("Hãy đăng nhập để tiếp tục", 401);

  const userRes = await handleUserRoutes(req, env, path, method, me);
  if (userRes) return userRes;

  const adminRes = await handleAdminRoutes(req, env, path, method, url, me);
  if (adminRes) return adminRes;

  return fail("Không tìm thấy đường dẫn API", 404);
}

function withSecurityHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("Referrer-Policy")) headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

function isMissingSchemaError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  return /no such (?:column|table)/i.test(msg);
}

async function handleWithRecovery(req: Request, env: Env): Promise<Response> {
  const retryReq = req.method === "GET" || req.method === "HEAD" ? req.clone() : null;
  try {
    return withSecurityHeaders(await api(req, env));
  } catch (e) {
    if (isMissingSchemaError(e) && retryReq) {
      console.error('Music Hub D1 schema recovery triggered:', e);
      try {
        await ensureMissingColumns(env.DB);
        return withSecurityHeaders(await api(retryReq, env));
      } catch (retryErr) {
        console.error('Music Hub D1 schema recovery failed:', retryErr);
      }
    } else {
      console.error('Music Hub Worker request failed:', e);
    }
    return withSecurityHeaders(fail("Lỗi máy chủ hoặc dữ liệu không hợp lệ", 500));
  }
}

export default {
  fetch: (req: Request, env: Env) => handleWithRecovery(req, env),
  scheduled: (_controller: { cron: string }, env: Env, ctx: { waitUntil(promise: Promise<unknown>): void }) => {
    ctx.waitUntil(
      runCatalogIngestion(env.DB, env.YOUTUBE_API_KEY || "").catch((error) => {
        console.error("Music Hub scheduled catalog ingestion failed:", error);
      })
    );
  },
};

