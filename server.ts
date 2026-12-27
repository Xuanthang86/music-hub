import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import worker from "./src/worker.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const MIGRATIONS_DIR = path.join(__dirname, "migrations");
const DATA_DIR = path.join(__dirname, ".data");
const R2_DIR = path.join(DATA_DIR, "r2");
const DB_PATH = path.join(DATA_DIR, "music-hub.sqlite");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const MAX_BODY_BYTES = 22 * 1024 * 1024;

fs.mkdirSync(R2_DIR, { recursive: true });

function initDatabase(): DatabaseSync {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(DB_PATH);
  } catch (err) {
    console.warn("Could not open SQLite file, falling back to in-memory DB:", err);
    db = new DatabaseSync(":memory:");
  }

  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(
    "CREATE TABLE IF NOT EXISTS _migrations(name TEXT PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP);"
  );

  if (fs.existsSync(MIGRATIONS_DIR)) {
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith(".sql"))
      .sort();

    for (const file of files) {
      const done = db
        .prepare("SELECT 1 FROM _migrations WHERE name = ?")
        .get(file);
      if (done) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      db.exec(sql);
      db.prepare("INSERT INTO _migrations(name) VALUES(?)").run(file);
      console.log(`Applied migration: ${file}`);
    }
  }

  return db;
}

function createD1Adapter(sqlite: DatabaseSync): D1Database {
  const normalize = (values: unknown[]) =>
    values.map((v) => {
      if (v === undefined) return null;
      if (typeof v === "boolean") return v ? 1 : 0;
      return v;
    }) as (string | number | bigint | Uint8Array | null)[];

  const makeStatement = (query: string, params: unknown[] = []): D1PreparedStatement => ({
    bind(...values: unknown[]) {
      return makeStatement(query, values);
    },
    async first<T = unknown>(colName?: string): Promise<T | null> {
      const row = sqlite.prepare(query).get(...normalize(params)) as
        | Record<string, unknown>
        | undefined;
      if (!row) return null;
      if (colName !== undefined) {
        return (colName in row ? row[colName] : null) as T | null;
      }
      return { ...row } as T;
    },
    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      const rows = sqlite.prepare(query).all(...normalize(params)) as Record<
        string,
        unknown
      >[];
      return {
        results: rows.map((r) => ({ ...r }) as T),
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    },
    async run(): Promise<D1Result> {
      const info = sqlite.prepare(query).run(...normalize(params));
      return {
        results: [],
        success: true,
        meta: {
          changes: Number(info.changes ?? 0),
          last_row_id: Number(info.lastInsertRowid ?? 0),
        },
      };
    },
  });

  return {
    prepare(query: string) {
      return makeStatement(query);
    },
  };
}

function safeR2Path(key: string): string | null {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(key)) return null;
  const resolved = path.resolve(R2_DIR, key);
  if (!resolved.startsWith(R2_DIR + path.sep)) return null;
  return resolved;
}

function createR2Adapter(): R2Bucket {
  const memory = new Map<string, Uint8Array>();

  return {
    async get(key: string, options?: { range?: R2Range }): Promise<R2ObjectBody | null> {
      let data = memory.get(key);
      if (!data) {
        const fp = safeR2Path(key);
        if (fp && fs.existsSync(fp)) {
          data = new Uint8Array(fs.readFileSync(fp));
          memory.set(key, data);
        }
      }
      if (!data) return null;

      if (options?.range) {
        const offset = Math.max(0, options.range.offset ?? 0);
        const length = options.range.length ?? data.byteLength - offset;
        const end = Math.min(data.byteLength, offset + Math.max(0, length));
        return { body: data.subarray(offset, end), size: data.byteLength };
      }
      return { body: data, size: data.byteLength };
    },

    async put(
      key: string,
      value: ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>
    ): Promise<void> {
      let bytes: Uint8Array;
      if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (ArrayBuffer.isView(value)) {
        bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      } else if (typeof value === "string") {
        bytes = new TextEncoder().encode(value);
      } else {
        const reader = value.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          chunks.push(chunk);
          total += chunk.byteLength;
        }
        bytes = new Uint8Array(total);
        let pos = 0;
        for (const c of chunks) {
          bytes.set(c, pos);
          pos += c.byteLength;
        }
      }

      const copy = new Uint8Array(bytes);
      memory.set(key, copy);
      const fp = safeR2Path(key);
      if (fp) {
        fs.writeFileSync(fp, copy);
      }
    },

    async delete(key: string): Promise<void> {
      memory.delete(key);
      const fp = safeR2Path(key);
      if (fp && fs.existsSync(fp)) {
        fs.unlinkSync(fp);
      }
    },
  };
}

const sqliteDb = initDatabase();
const env: Env = {
  DB: createD1Adapter(sqliteDb),
  R2: createR2Adapter(),
  ADMIN_SETUP_CODE: process.env.ADMIN_SETUP_CODE,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  YOUTUBE_API_KEY: process.env.YOUTUBE_API_KEY,
};

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("BODY_TOO_LARGE"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function getPublicProto(req: http.IncomingMessage): string {
  const fwd = req.headers["x-forwarded-proto"];
  if (typeof fwd === "string" && fwd.length > 0) {
    return fwd.split(",")[0].trim().toLowerCase();
  }
  return "http";
}

function adaptSetCookie(cookie: string, isHttps: boolean): string {
  let out = cookie;
  if (isHttps) {
    if (/SameSite=Strict/i.test(out)) {
      out = out.replace(/SameSite=Strict/i, "SameSite=None");
    } else if (!/SameSite=/i.test(out)) {
      out += "; SameSite=None";
    }
    if (!/;\s*Secure\b/i.test(out)) out += "; Secure";
    if (!/;\s*Partitioned\b/i.test(out)) out += "; Partitioned";
  } else {
    out = out.replace(/;\s*Secure\b/gi, "");
    if (/SameSite=(Strict|None)/i.test(out)) {
      out = out.replace(/SameSite=(Strict|None)/i, "SameSite=Lax");
    } else if (!/SameSite=/i.test(out)) {
      out += "; SameSite=Lax";
    }
  }
  return out;
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse) {
  const proto = getPublicProto(req);
  const rawHost =
    (typeof req.headers["x-forwarded-host"] === "string" &&
      req.headers["x-forwarded-host"].split(",")[0].trim()) ||
    req.headers.host ||
    `localhost:${PORT}`;
  const fullUrl = `${proto}://${rawHost}${req.url ?? "/"}`;

  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) headers.append(k, item);
    } else {
      headers.set(k, v);
    }
  }
  if (!headers.has("cf-connecting-ip")) {
    const xff = headers.get("x-forwarded-for");
    const ip = xff ? xff.split(",")[0].trim() : req.socket.remoteAddress || "127.0.0.1";
    headers.set("cf-connecting-ip", ip);
  }

  const method = req.method || "GET";
  let body: BodyInit | undefined;
  if (method !== "GET" && method !== "HEAD") {
    try {
      const buf = await readBody(req);
      body = new Uint8Array(buf);
    } catch (err) {
      if (err instanceof Error && err.message === "BODY_TOO_LARGE") {
        res.writeHead(413, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "File quá 15 MB" }));
        return;
      }
      throw err;
    }
  }

  const webReq = new Request(fullUrl, { method, headers, body });
  const webRes = await worker.fetch(webReq, env);

  const isHttps = proto === "https";
  const setCookies =
    typeof webRes.headers.getSetCookie === "function" ? webRes.headers.getSetCookie() : [];

  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "set-cookie") return;
    res.setHeader(key, value);
  });
  if (setCookies.length > 0) {
    res.setHeader(
      "Set-Cookie",
      setCookies.map((c) => adaptSetCookie(c, isHttps))
    );
  }

  if (method === "HEAD" || !webRes.body) {
    res.end();
    return;
  }

  const arr = new Uint8Array(await webRes.arrayBuffer());
  res.end(arr);
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse) {
  const urlPath = (req.url ?? "/").split("?")[0];
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    res.writeHead(400);
    res.end("Bad Request");
    return;
  }

  const rel = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
  let target = path.resolve(PUBLIC_DIR, rel);

  if (!target.startsWith(PUBLIC_DIR + path.sep) && target !== PUBLIC_DIR) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(PUBLIC_DIR, "index.html");
  }

  const ext = path.extname(target).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const headers: http.OutgoingHttpHeaders = {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
  if (
    path.basename(target) === "sw.js" ||
    ext === ".html" ||
    ext === ".css" ||
    ext === ".js"
  ) {
    headers["Cache-Control"] = "no-cache";
  }

  res.writeHead(200, headers);
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url ?? "/").split("?")[0];
  if (urlPath.startsWith("/api/")) {
    handleApi(req, res).catch((err) => {
      console.error("Unhandled API error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Lỗi máy chủ hoặc dữ liệu không hợp lệ" }));
      } else {
        res.end();
      }
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405);
    res.end("Method Not Allowed");
    return;
  }
  serveStatic(req, res);
});

server.on("error", (err) => {
  console.error("Server error:", err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Music Hub listening on http://${HOST}:${PORT}`);
});
