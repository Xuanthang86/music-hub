interface D1Meta {
  changes: number;
  last_row_id: number;
}

interface D1Result<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta: D1Meta;
}

interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface R2Range {
  offset?: number;
  length?: number;
  suffix?: number;
}

interface R2ObjectBody {
  body: Uint8Array;
  size: number;
}

interface R2Bucket {
  get(key: string, options?: { range?: R2Range }): Promise<R2ObjectBody | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

interface Env {
  DB: D1Database;
  R2?: R2Bucket;
  ADMIN_SETUP_CODE?: string;
  GOOGLE_CLIENT_ID?: string;
  YOUTUBE_API_KEY?: string;
}

type User = {
  id: number;
  role: string;
  email: string;
  display_name: string;
  status: string;
};
