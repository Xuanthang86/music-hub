const JSON_HEADERS = { "Content-Type": "application/json" };

export async function api(path, options = {}) {
  const res = await fetch("/api/" + path.replace(/^\/+/, ""), {
    credentials: "same-origin",
    ...options,
  });
  let data = null;
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    data = await res.json();
  } else {
    const text = await res.text();
    data = text ? { error: text } : null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `Yêu cầu thất bại (${res.status})`);
  }
  return data;
}

export const get = (path) => api(path);

export const post = (path, body) =>
  api(path, {
    method: "POST",
    headers: body instanceof FormData ? undefined : JSON_HEADERS,
    body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
  });

export const patch = (path, body) =>
  api(path, {
    method: "PATCH",
    headers: body instanceof FormData ? undefined : JSON_HEADERS,
    body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
  });

export const del = (path) =>
  api(path, {
    method: "DELETE",
  });
