import {
  checkRateLimit,
  createSessionCookie,
  fail,
  getSetting,
  hashPassword,
  json,
  logAudit,
  parseJsonBody,
  timingSafeEqual,
} from "../lib/helpers.ts";

export async function handleAuthRoutes(
  req: Request,
  env: Env,
  path: string,
  method: string,
  sid: string | undefined,
  me: User | null
): Promise<Response | null> {
  const db = env.DB;

  if (method === "POST" && (path === "register" || path === "login")) {
    if (!(await checkRateLimit(db, req, "auth", 15))) {
      return fail("Thử quá nhiều lần, hãy đợi 10 phút", 429);
    }
    const body = await parseJsonBody<{
      email?: string;
      password?: string;
      display_name?: string;
    }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");

    const e = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const displayName = String(body.display_name ?? "").trim().slice(0, 80);

    if (!/^\S+@\S+\.\S+$/.test(e) || password.length < 8 || password.length > 128) {
      return fail("Email chưa đúng định dạng hoặc mật khẩu dưới 8 ký tự");
    }

    if (path === "register") {
      const allow = await getSetting(db, "allow_registration", "1");
      if (allow === "0") {
        return fail("Hệ thống hiện tạm khóa đăng ký tài khoản mới", 403);
      }
      const salt = crypto.randomUUID();
      const hashed = await hashPassword(password, salt);
      const r = await db
        .prepare("INSERT OR IGNORE INTO users(email,pass,salt,display_name) VALUES(?,?,?,?)")
        .bind(e, hashed, salt, displayName || e.split("@")[0])
        .run();
      if (!r.meta.changes) return fail("Email đã được sử dụng", 409);
      return json({ ok: true }, 201, await createSessionCookie(env, r.meta.last_row_id));
    }

    const u = await db
      .prepare("SELECT id,pass,salt,status FROM users WHERE email=?")
      .bind(e)
      .first<{ id: number; pass: string; salt: string; status: string }>();
    if (!u) return fail("Sai email hoặc mật khẩu", 401);
    const candidate = await hashPassword(password, u.salt);
    if (!timingSafeEqual(candidate, u.pass)) return fail("Sai email hoặc mật khẩu", 401);
    if (u.status !== "active") return fail("Tài khoản của bạn đã bị tạm khóa", 403);
    return json({ ok: true }, 200, await createSessionCookie(env, u.id));
  }

  if (method === "POST" && path === "auth/google") {
    const clientId = (env.GOOGLE_CLIENT_ID || "").trim();
    if (!clientId) {
      return fail("Tính năng đăng nhập bằng Google hiện tạm thời chưa khả dụng. Vui lòng đăng nhập bằng email.", 501);
    }
    if (!(await checkRateLimit(db, req, "auth", 15))) {
      return fail("Thử quá nhiều lần, hãy đợi 10 phút", 429);
    }
    const body = await parseJsonBody<{ credential?: string }>(req);
    const idToken = String(body?.credential ?? "").trim();
    if (!idToken) return fail("Thiếu mã xác thực Google");

    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!verifyRes.ok) return fail("Mã xác thực Google không hợp lệ hoặc đã hết hạn", 401);
    const info = (await verifyRes.json()) as {
      aud?: string;
      email?: string;
      email_verified?: string;
      name?: string;
      iss?: string;
    };
    const validIss = info.iss === "accounts.google.com" || info.iss === "https://accounts.google.com";
    if (info.aud !== clientId || !validIss || info.email_verified !== "true" || !info.email) {
      return fail("Xác thực tài khoản Google không khớp ứng dụng", 401);
    }

    const email = info.email.trim().toLowerCase();
    const displayName = String(info.name || email.split("@")[0]).trim().slice(0, 80);
    let user = await db
      .prepare("SELECT id,status FROM users WHERE email=?")
      .bind(email)
      .first<{ id: number; status: string }>();

    if (!user) {
      const allow = await getSetting(db, "allow_registration", "1");
      if (allow === "0") {
        return fail("Hệ thống hiện tạm khóa đăng ký tài khoản mới", 403);
      }
      const salt = crypto.randomUUID();
      const unusablePass = await hashPassword(crypto.randomUUID() + crypto.randomUUID(), salt);
      const inserted = await db
        .prepare("INSERT INTO users(email,pass,salt,display_name) VALUES(?,?,?,?)")
        .bind(email, unusablePass, salt, displayName)
        .run();
      user = { id: inserted.meta.last_row_id, status: "active" };
    }

    if (user.status !== "active") return fail("Tài khoản của bạn đã bị tạm khóa", 403);
    return json({ ok: true }, 200, await createSessionCookie(env, user.id));
  }

  if (path === "me" && method === "GET") {
    if (!me) return json(null);
    const [stats, adminCount] = await Promise.all([
      db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM favorites WHERE user_id=?1) AS favorites,
            (SELECT COUNT(*) FROM playlists WHERE user_id=?1) AS playlists,
            (SELECT COUNT(DISTINCT song_id) FROM listening_history WHERE user_id=?1) AS history`
        )
        .bind(me.id)
        .first<{ favorites: number; playlists: number; history: number }>(),
      db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").first<number>("n"),
    ]);
    return json({
      id: me.id,
      email: me.email,
      role: me.role,
      display_name: me.display_name,
      status: me.status,
      stats: stats ?? { favorites: 0, playlists: 0, history: 0 },
      can_claim_admin: (adminCount ?? 0) === 0,
      setup_code_required: Boolean(env.ADMIN_SETUP_CODE && env.ADMIN_SETUP_CODE.trim().length > 0),
    });
  }

  if (path === "logout" && method === "POST") {
    await db.prepare("DELETE FROM sessions WHERE token=?").bind(sid ?? "").run();
    return json({ ok: true }, 200, {
      "Set-Cookie": "sid=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0",
    });
  }

  if (!me) return null;

  if (path === "me" && method === "PATCH") {
    const body = await parseJsonBody<{ display_name?: string }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    const name = String(body.display_name ?? "").trim().slice(0, 80);
    if (!name) return fail("Tên hiển thị không được để trống");
    await db
      .prepare("UPDATE users SET display_name=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(name, me.id)
      .run();
    return json({ ok: true, display_name: name });
  }

  if (path === "me/password" && method === "POST") {
    const body = await parseJsonBody<{ current_password?: string; new_password?: string }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    const cur = String(body.current_password ?? "");
    const next = String(body.new_password ?? "");
    if (next.length < 8 || next.length > 128) {
      return fail("Mật khẩu mới cần từ 8 đến 128 ký tự");
    }
    const u = await db
      .prepare("SELECT pass,salt FROM users WHERE id=?")
      .bind(me.id)
      .first<{ pass: string; salt: string }>();
    if (!u || !timingSafeEqual(await hashPassword(cur, u.salt), u.pass)) {
      return fail("Mật khẩu hiện tại không đúng", 401);
    }
    const newSalt = crypto.randomUUID();
    const newHash = await hashPassword(next, newSalt);
    await db
      .prepare("UPDATE users SET pass=?, salt=?, updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(newHash, newSalt, me.id)
      .run();
    // Invalidate other sessions for security
    await db
      .prepare("DELETE FROM sessions WHERE user_id=? AND token<>?")
      .bind(me.id, sid ?? "")
      .run();
    return json({ ok: true });
  }

  if (path === "admin/claim" && method === "POST") {
    const body = (await parseJsonBody<{ setup_code?: string }>(req)) ?? {};
    const requiredCode = (env.ADMIN_SETUP_CODE ?? "").trim();
    if (requiredCode) {
      const provided = String(body.setup_code ?? "").trim();
      if (!timingSafeEqual(provided, requiredCode)) {
        return fail("Mã thiết lập quản trị viên không đúng", 403);
      }
    }
    // Atomic first-admin bootstrap: succeeds only if zero admins exist
    const result = await db
      .prepare(
        "UPDATE users SET role='admin', updated_at=CURRENT_TIMESTAMP WHERE id=? AND NOT EXISTS (SELECT 1 FROM users WHERE role='admin')"
      )
      .bind(me.id)
      .run();
    if (!result.meta.changes) {
      return fail("Hệ thống đã có quản trị viên. Không thể kích hoạt lại.", 409);
    }
    await logAudit(db, { ...me, role: "admin" }, "admin.claim", "user", me.id, `Kích hoạt quản trị viên đầu tiên: ${me.email}`);
    return json({ ok: true });
  }

  return null;
}
