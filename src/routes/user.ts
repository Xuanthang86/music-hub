import { SONG_COLS, fail, json, parseJsonBody } from "../lib/helpers.ts";

export async function handleUserRoutes(
  req: Request,
  env: Env,
  path: string,
  method: string,
  me: User
): Promise<Response | null> {
  const db = env.DB;

  if (path === "favorites" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT ${SONG_COLS} FROM songs s
         JOIN favorites f ON f.song_id=s.id
         LEFT JOIN albums a ON a.id=s.album_id
         WHERE f.user_id=? AND s.published=1
         LIMIT 200`
      )
      .bind(me.id)
      .all();
    return json(rows.results);
  }

  if (path === "favorites/ids" && method === "GET") {
    const rows = await db
      .prepare("SELECT song_id FROM favorites WHERE user_id=?")
      .bind(me.id)
      .all<{ song_id: number }>();
    return json(rows.results.map((r) => r.song_id));
  }

  if (path === "history" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT ${SONG_COLS}, h.played_at AS last_played_at FROM songs s
         JOIN (SELECT song_id, MAX(id) AS last, MAX(played_at) AS played_at FROM listening_history WHERE user_id=? GROUP BY song_id) h
           ON h.song_id=s.id
         LEFT JOIN albums a ON a.id=s.album_id
         WHERE s.published=1
         ORDER BY h.last DESC LIMIT 60`
      )
      .bind(me.id)
      .all();
    return json(rows.results);
  }

  if (path === "history" && method === "DELETE") {
    await db.prepare("DELETE FROM listening_history WHERE user_id=?").bind(me.id).run();
    return json({ ok: true });
  }

  const act = path.match(/^(favorites|history)\/(\d+)$/);
  if (act && method === "POST") {
    const songId = Number(act[2]);
    const exists = await db
      .prepare("SELECT 1 FROM songs WHERE id=? AND published=1")
      .bind(songId)
      .first();
    if (!exists) return fail("Không tìm thấy bài hát", 404);
    if (act[1] === "history") {
      await db
        .prepare("INSERT INTO listening_history(user_id,song_id) VALUES(?,?)")
        .bind(me.id, songId)
        .run();
      await db
        .prepare("UPDATE songs SET play_count=play_count+1 WHERE id=?")
        .bind(songId)
        .run();
      return json({ ok: true });
    }
    const d = await db
      .prepare("DELETE FROM favorites WHERE user_id=? AND song_id=?")
      .bind(me.id, songId)
      .run();
    if (!d.meta.changes) {
      await db.prepare("INSERT INTO favorites(user_id,song_id) VALUES(?,?)").bind(me.id, songId).run();
      return json({ ok: true, favorited: true });
    }
    return json({ ok: true, favorited: false });
  }

  if (path === "playlists" && method === "GET") {
    const rows = await db
      .prepare(
        `SELECT p.id,p.name,p.description,p.public,p.created_at,
          (SELECT COUNT(*) FROM playlist_items i JOIN songs s ON s.id=i.song_id WHERE i.playlist_id=p.id AND s.published=1) AS song_count
         FROM playlists p WHERE p.user_id=? ORDER BY p.id DESC`
      )
      .bind(me.id)
      .all();
    return json(rows.results);
  }

  if (path === "playlists" && method === "POST") {
    const body = await parseJsonBody<{ name?: string; description?: string; public?: boolean }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    const name = String(body.name ?? "").trim().slice(0, 80);
    const description = String(body.description ?? "").trim().slice(0, 300);
    const isPublic = body.public ? 1 : 0;
    if (!name) return fail("Cần nhập tên playlist");
    const r = await db
      .prepare("INSERT INTO playlists(user_id,name,description,public) VALUES(?,?,?,?)")
      .bind(me.id, name, description, isPublic)
      .run();
    return json({ ok: true, id: r.meta.last_row_id }, 201);
  }

  const plEdit = path.match(/^playlists\/(\d+)$/);
  if (plEdit && (method === "PATCH" || method === "DELETE")) {
    const id = Number(plEdit[1]);
    const own = await db
      .prepare("SELECT id FROM playlists WHERE id=? AND user_id=?")
      .bind(id, me.id)
      .first();
    if (!own) return fail("Không tìm thấy playlist", 404);
    if (method === "DELETE") {
      await db.prepare("DELETE FROM playlists WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
    const body = await parseJsonBody<{ name?: string; description?: string; public?: boolean }>(req);
    if (!body) return fail("Dữ liệu không hợp lệ");
    const name = String(body.name ?? "").trim().slice(0, 80);
    const description = String(body.description ?? "").trim().slice(0, 300);
    if (!name) return fail("Tên playlist không được để trống");
    const isPublic = body.public === undefined ? null : body.public ? 1 : 0;
    await db
      .prepare(
        "UPDATE playlists SET name=?, description=?, public=COALESCE(?, public), updated_at=CURRENT_TIMESTAMP WHERE id=?"
      )
      .bind(name, description, isPublic, id)
      .run();
    return json({ ok: true });
  }

  const plCopy = path.match(/^playlists\/(\d+)\/copy$/);
  if (plCopy && method === "POST") {
    const srcId = Number(plCopy[1]);
    const src = await db
      .prepare("SELECT id,name,description,public,user_id FROM playlists WHERE id=?")
      .bind(srcId)
      .first<{ id: number; name: string; description: string; public: number; user_id: number }>();
    if (!src || (!src.public && src.user_id !== me.id)) return fail("Không tìm thấy playlist", 404);
    const created = await db
      .prepare("INSERT INTO playlists(user_id,name,description,public) VALUES(?,?,?,0)")
      .bind(me.id, `${src.name} (bản sao)`.slice(0, 80), src.description)
      .run();
    const newId = created.meta.last_row_id;
    await db
      .prepare(
        "INSERT INTO playlist_items(playlist_id,song_id,added) SELECT ?, i.song_id, i.added FROM playlist_items i JOIN songs s ON s.id=i.song_id WHERE i.playlist_id=? AND s.published=1"
      )
      .bind(newId, srcId)
      .run();
    return json({ ok: true, id: newId }, 201);
  }

  const plOp = path.match(/^playlists\/(\d+)\/(share|delete|\d+)$/);
  if (plOp && method === "POST") {
    const id = Number(plOp[1]);
    const op = plOp[2];
    const own = await db
      .prepare("SELECT 1 FROM playlists WHERE id=? AND user_id=?")
      .bind(id, me.id)
      .first();
    if (!own) return fail("Không tìm thấy playlist", 404);
    if (op === "share") {
      await db
        .prepare("UPDATE playlists SET public=1-public, updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(id)
        .run();
      return json({ ok: true });
    }
    if (op === "delete") {
      await db.prepare("DELETE FROM playlists WHERE id=?").bind(id).run();
      return json({ ok: true });
    }
    const songId = Number(op);
    const d = await db
      .prepare("DELETE FROM playlist_items WHERE playlist_id=? AND song_id=?")
      .bind(id, songId)
      .run();
    if (!d.meta.changes) {
      await db
        .prepare(
          "INSERT INTO playlist_items(playlist_id,song_id,added) SELECT ?,id,? FROM songs WHERE id=? AND published=1"
        )
        .bind(id, Date.now(), songId)
        .run();
      return json({ ok: true, added: true });
    }
    return json({ ok: true, added: false });
  }

  return null;
}
