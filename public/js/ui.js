import { get, post } from "./api.js";

const SVG_NS = "http://www.w3.org/2000/svg";

const ICON_PATHS = {
  play: ['M6 4l14 8-14 8V4z'],
  pause: ['M6 4h4v16H6z', 'M14 4h4v16h-4z'],
  prev: ['M19 20L9 12l10-8v16z', 'M5 5v14'],
  next: ['M5 4l10 8-10 8V4z', 'M19 5v14'],
  shuffle: ['M16 3h5v5', 'M4 20L21 3', 'M21 16v5h-5', 'M15 15l6 6', 'M4 4l5 5'],
  repeat: ['M17 2l4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'M7 22l-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3'],
  repeatOne: ['M17 2l4 4-4 4', 'M3 11v-1a4 4 0 0 1 4-4h14', 'M7 22l-4-4 4-4', 'M21 13v1a4 4 0 0 1-4 4H3', 'M11 10h1v4'],
  queue: ['M3 6h14', 'M3 12h14', 'M3 18h10', 'M19 15v6', 'M16 18h6'],
  list: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3 6h.01', 'M3 12h.01', 'M3 18h.01'],
  heart: ['M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z'],
  plus: ['M12 5v14', 'M5 12h14'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.35-4.35'],
  volume: ['M11 5L6 9H2v6h4l5 4V5z', 'M15.54 8.46a5 5 0 0 1 0 7.07', 'M19.07 4.93a10 10 0 0 1 0 14.14'],
  mute: ['M11 5L6 9H2v6h4l5 4V5z', 'M23 9l-6 6', 'M17 9l6 6'],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
  menu: ['M3 6h18', 'M3 12h18', 'M3 18h18'],
  close: ['M18 6L6 18', 'M6 6l12 12'],
  more: ['M12 12h.01', 'M12 5h.01', 'M12 19h.01'],
  info: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 16v-4', 'M12 8h.01'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'],
  up: ['M18 15l-6-6-6 6'],
  down: ['M6 9l6 6 6-6'],
  sliders: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'],
  external: ['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14L21 3'],
  flag: ['M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z', 'M4 22v-7'],
  eye: ['M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  eyeOff: ['M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94', 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19', 'M14.12 14.12a3 3 0 1 1-4.24-4.24', 'M1 1l22 22'],
};

export function googleLogo() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const paths = [
    ["#EA4335", "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"],
    ["#4285F4", "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"],
    ["#FBBC05", "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"],
    ["#34A853", "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"],
  ];
  for (const [fill, d] of paths) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("fill", fill);
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  return svg;
}

export function passwordField(inputProps = {}) {
  const input = h("input", { class: "input", ...inputProps, type: "password" });
  const toggleBtn = h(
    "button",
    {
      class: "icon-btn pw-toggle",
      type: "button",
      "aria-label": "Hiện mật khẩu",
      "aria-pressed": "false",
      title: "Hiện / ẩn mật khẩu",
      onClick: () => {
        const showing = input.type === "text";
        input.type = showing ? "password" : "text";
        toggleBtn.setAttribute("aria-pressed", String(!showing));
        toggleBtn.setAttribute("aria-label", showing ? "Hiện mật khẩu" : "Ẩn mật khẩu");
        toggleBtn.replaceChildren(icon(showing ? "eye" : "eyeOff"));
      },
    },
    icon("eye")
  );
  const wrap = h("div", { class: "password-wrap" }, input, toggleBtn);
  return { wrap, input };
}

export function reqLabel(text) {
  return h("label", null, text, " ", h("span", { class: "req-star", "aria-hidden": "true", text: "*" }));
}

export function icon(name, filled = false) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", filled ? "currentColor" : "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICON_PATHS[name] || ICON_PATHS.info) {
    const p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  return svg;
}

export function h(tag, props = null, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = String(v);
      else if (k === "text") el.textContent = String(v);
      else if (k.startsWith("on") && typeof v === "function") {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (v === true) {
        el.setAttribute(k, "");
      } else {
        el.setAttribute(k, String(v));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function safeUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (s.startsWith("/api/") || s.startsWith("/assets/")) return s;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {
    return "";
  }
  return "";
}

export function artworkUrl(item, fallback = "/assets/artwork-acoustic.jpg") {
  if (!item) return fallback;
  const external = safeUrl(item.cover_url || item.album_cover_url || item.avatar_url || "");
  if (external) return external;
  for (const key of [item.cover_key, item.album_cover_key, item.avatar_key]) {
    if (!key) continue;
    if (/^https:\/\//i.test(key)) return safeUrl(key) || fallback;
    return `/api/media/${encodeURIComponent(key)}`;
  }
  if (item.source_type === "youtube" && /^[a-zA-Z0-9_-]{11}$/.test(item.youtube_id || "")) return `https://i.ytimg.com/vi/${item.youtube_id}/hqdefault.jpg`;
  return fallback;
}

export function safeImg(src, alt, fallback = "/assets/artwork-acoustic.jpg") {
  const img = h("img", {
    src: safeUrl(src) || fallback,
    alt: alt || "",
    loading: "lazy",
    referrerpolicy: "no-referrer",
  });
  img.addEventListener("error", () => {
    if (!img.src.endsWith(fallback)) img.src = fallback;
  });
  return img;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (!s) return "—";
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDate(raw) {
  if (!raw) return "—";
  const d = new Date(String(raw).replace(" ", "T") + (String(raw).includes("Z") ? "" : "Z"));
  if (Number.isNaN(d.getTime())) return String(raw);
  return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function metaLine(parts) {
  const clean = parts.filter((p) => p !== null && p !== undefined && String(p).trim() !== "");
  const nodes = [];
  clean.forEach((part, idx) => {
    if (idx > 0) nodes.push(h("span", { class: "meta-sep", "aria-hidden": "true", text: "·" }));
    nodes.push(part instanceof Node ? part : h("span", { text: String(part) }));
  });
  return nodes;
}

export function metaTags(parts) {
  return parts
    .filter((p) => p !== null && p !== undefined && String(p).trim() !== "")
    .map((part) => (part instanceof Node ? part : h("span", { text: String(part) })));
}

export function searchField(inputEl, onClear = null) {
  const clearBtn = h(
    "button",
    {
      class: "search-clear",
      type: "button",
      "aria-label": "Xóa nội dung tìm kiếm",
      title: "Xóa tìm kiếm",
      hidden: !inputEl.value.length,
      onClick: () => {
        inputEl.value = "";
        clearBtn.hidden = true;
        inputEl.focus();
        if (typeof onClear === "function") onClear();
        else inputEl.dispatchEvent(new Event("input", { bubbles: true }));
      },
    },
    icon("close")
  );
  const sync = () => {
    clearBtn.hidden = !inputEl.value.length;
  };
  inputEl.addEventListener("input", sync);
  inputEl.addEventListener("change", sync);
  return h("div", { class: "search-wrap" }, icon("search"), inputEl, clearBtn);
}

export function toast(message, type = "default") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = h("div", {
    class: `toast ${type === "error" ? "is-error" : type === "ok" ? "is-ok" : ""}`,
    text: message,
  });
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 180ms ease";
    setTimeout(() => el.remove(), 200);
  }, 3400);
}

const dirtyForms = new Set();

export function trackDirty(form) {
  if (!form || form.dataset.dirtyTracked === "1") return form;
  form.dataset.dirtyTracked = "1";
  const onChange = (e) => {
    const t = e.target;
    if (!t || t.disabled || t.type === "search") return;
    dirtyForms.add(form);
  };
  form.addEventListener("input", onChange);
  form.addEventListener("change", onChange);
  form.addEventListener("reset", () => dirtyForms.delete(form));
  return form;
}

export function clearDirty(form) {
  if (form) dirtyForms.delete(form);
}

export function clearAllDirty() {
  dirtyForms.clear();
}

export function hasUnsavedChanges() {
  for (const form of dirtyForms) {
    if (!form.isConnected) dirtyForms.delete(form);
  }
  return dirtyForms.size > 0;
}

function getModalForms() {
  const root = document.getElementById("modal-root");
  if (!root || root.hidden) return [];
  return [...root.querySelectorAll("form")];
}

function isModalDirty() {
  return getModalForms().some((f) => dirtyForms.has(f));
}

function ensureConfirmRoot() {
  let root = document.getElementById("confirm-root");
  if (!root) {
    root = h("div", { id: "confirm-root", class: "modal-root confirm-layer", hidden: true });
    document.body.appendChild(root);
  }
  return root;
}

function closeConfirmOverlay() {
  const root = document.getElementById("confirm-root");
  if (!root) return;
  root.hidden = true;
  root.replaceChildren();
}

export function closeModal() {
  const root = document.getElementById("modal-root");
  if (!root) return;
  for (const f of getModalForms()) dirtyForms.delete(f);
  root.hidden = true;
  root.replaceChildren();
}

let confirmOpen = false;
export async function requestCloseModal() {
  if (confirmOpen) return;
  if (isModalDirty()) {
    const ok = await confirmDialog(
      "Chưa lưu thay đổi",
      "Bạn có dữ liệu đang chỉnh sửa chưa được lưu. Bạn có chắc muốn đóng hộp thoại và hủy thay đổi?",
      "Đóng & hủy",
      true,
      "Tiếp tục sửa"
    );
    if (!ok) return;
  }
  closeModal();
}

export function openModal(title, bodyNode, { wide = false } = {}) {
  const root = document.getElementById("modal-root");
  if (!root) return;
  const closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Đóng hộp thoại", onClick: requestCloseModal }, icon("close"));
  const card = h(
    "div",
    { class: `modal-card ${wide ? "wide" : ""}`, role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "modal-head" }, h("h2", { class: "modal-title", text: title }), closeBtn),
    h("div", { class: "modal-body" }, bodyNode)
  );
  root.replaceChildren(card);
  root.hidden = false;
  root.onclick = (e) => {
    if (e.target === root) requestCloseModal();
  };
  for (const f of root.querySelectorAll("form")) {
    trackDirty(f);
  }
  closeBtn.focus();
}

export function confirmDialog(
  title,
  message,
  confirmLabel = "Xác nhận",
  danger = false,
  cancelLabel = "Hủy"
) {
  return new Promise((resolve) => {
    const root = ensureConfirmRoot();
    let settled = false;
    confirmOpen = true;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      confirmOpen = false;
      document.removeEventListener("keydown", onEsc, true);
      closeConfirmOverlay();
      resolve(val);
    };
    const onEsc = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    };
    const cancelBtn = h("button", { class: "btn", type: "button", onClick: () => finish(false), text: cancelLabel });
    const okBtn = h("button", {
      class: `btn ${danger ? "btn-danger" : "btn-primary"}`,
      type: "button",
      onClick: () => finish(true),
      text: confirmLabel,
    });
    const card = h(
      "div",
      { class: "modal-card", role: "alertdialog", "aria-modal": "true", "aria-label": title },
      h(
        "div",
        { class: "modal-head" },
        h("h2", { class: "modal-title", text: title }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Đóng", onClick: () => finish(false) }, icon("close"))
      ),
      h(
        "div",
        { class: "modal-body" },
        h("p", { style: "color:var(--ink-secondary);line-height:1.6", text: message }),
        h("div", { class: "form-actions" }, cancelBtn, okBtn)
      )
    );
    root.replaceChildren(card);
    root.hidden = false;
    root.onclick = (e) => {
      if (e.target === root) finish(false);
    };
    document.addEventListener("keydown", onEsc, true);
    cancelBtn.focus();
  });
}

window.addEventListener("beforeunload", (e) => {
  if (hasUnsavedChanges()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || confirmOpen) return;
  const root = document.getElementById("modal-root");
  if (root && !root.hidden) {
    e.preventDefault();
    requestCloseModal();
  }
});

export function emptyState(title, message, actionNode = null) {
  return h(
    "div",
    { class: "empty-state" },
    h("h3", { text: title }),
    h("p", { text: message }),
    actionNode
  );
}

export function skeletonList(rows = 4) {
  return h(
    "div",
    { class: "skeleton-list", "aria-label": "Đang tải dữ liệu" },
    ...Array.from({ length: rows }, () => h("div", { class: "skeleton-line" }))
  );
}

export function paginationBar(total, page, limit, onPage) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit && page === 0) return h("div");
  return h(
    "div",
    { class: "pagination" },
    h("span", { class: "tnum", text: `Trang ${page + 1} / ${pages} · Tổng ${total} mục` }),
    h(
      "div",
      { class: "pagination-btns" },
      h("button", {
        class: "btn btn-sm",
        type: "button",
        disabled: page <= 0,
        onClick: () => onPage(page - 1),
        text: "Trang trước",
      }),
      h("button", {
        class: "btn btn-sm",
        type: "button",
        disabled: page + 1 >= pages,
        onClick: () => onPage(page + 1),
        text: "Trang sau",
      })
    )
  );
}

export function statusLabelRights(code) {
  if (code === "verified") return { text: "Đã xác minh quyền", cls: "status-ok" };
  if (code === "rejected") return { text: "Từ chối / đã gỡ", cls: "status-danger" };
  return { text: "Chờ kiểm duyệt", cls: "status-warn" };
}

export function statusLabelAI(code) {
  if (code === "human_verified") return { text: "Xác nhận người làm", cls: "status-ok" };
  if (code === "ai_suspected") return { text: "Nghi vấn AI", cls: "status-warn" };
  if (code === "ai_confirmed") return { text: "Xác nhận AI", cls: "status-danger" };
  if (code === "needs_review") return { text: "Cần xem lại", cls: "status-warn" };
  return { text: "Chưa kiểm tra AI", cls: "status-muted" };
}

export function statusLabelReport(code) {
  if (code === "resolved") return { text: "Đã xử lý", cls: "status-ok" };
  if (code === "dismissed") return { text: "Đã đóng", cls: "status-muted" };
  if (code === "reviewing") return { text: "Đang xem xét", cls: "status-warn" };
  return { text: "Mới tiếp nhận", cls: "status-danger" };
}

export function openAddToPlaylistModal(song, app) {
  if (!app.me) {
    toast("Vui lòng đăng nhập để thêm bài vào playlist", "error");
    location.hash = "#/account";
    return;
  }
  const wrap = h("div", null, skeletonList(3));
  openModal("Thêm vào playlist", wrap);
  get("playlists")
    .then((lists) => {
      if (!lists.length) {
        wrap.replaceChildren(
          emptyState(
            "Bạn chưa có playlist nào",
            "Tạo playlist đầu tiên ngay bên dưới để lưu bài hát này.",
            h("button", {
              class: "btn btn-primary btn-sm",
              type: "button",
              onClick: () => {
                closeModal();
                location.hash = "#/playlists";
              },
              text: "Tới mục Playlist",
            })
          )
        );
        return;
      }
      const listEl = h("div", { class: "track-list" });
      for (const pl of lists) {
        const row = h(
          "div",
          { class: "track-row", style: "grid-template-columns: minmax(0,1fr) auto" },
          h(
            "div",
            { class: "track-main" },
            h("div", { class: "track-title-btn", text: pl.name }),
            h("div", { class: "track-meta", text: `${pl.song_count || 0} bài · ${pl.public ? "Công khai" : "Riêng tư"}` })
          ),
          h("button", {
            class: "btn btn-sm",
            type: "button",
            onClick: async () => {
              try {
                const res = await post(`playlists/${pl.id}/${song.id}`);
                toast(res.added ? `Đã thêm vào "${pl.name}"` : `Đã gỡ khỏi "${pl.name}"`, "ok");
                closeModal();
              } catch (err) {
                toast(err.message, "error");
              }
            },
            text: "Thêm / gỡ",
          })
        );
        listEl.appendChild(row);
      }
      wrap.replaceChildren(
        h("p", { style: "font-size:13px;color:var(--ink-muted);margin-bottom:12px", text: `Bài hát: ${song.title} — ${song.artist}` }),
        listEl
      );
    })
    .catch((err) => toast(err.message, "error"));
}

export function openReportModal(song = null, app = null) {
  const emailInput = h("input", {
    class: "input",
    type: "email",
    name: "reporter_email",
    placeholder: "email@domain.com",
    value: app?.me?.email || "",
  });
  const reasonSelect = h(
    "select",
    { class: "select", name: "reason", required: true },
    h("option", { value: "Vi phạm bản quyền / chưa có giấy phép", text: "Vi phạm bản quyền / chưa có giấy phép" }),
    h("option", { value: "Ghi công tác giả sai hoặc thiếu", text: "Ghi công tác giả sai hoặc thiếu" }),
    h("option", { value: "Nội dung nghi ngờ tạo bằng AI chưa khai báo", text: "Nội dung nghi ngờ tạo bằng AI chưa khai báo" }),
    h("option", { value: "Liên kết nguồn hoặc giấy phép hỏng", text: "Liên kết nguồn hoặc giấy phép hỏng" }),
    h("option", { value: "Khác", text: "Lý do khác" })
  );
  const detailsInput = h("textarea", {
    class: "textarea",
    name: "details",
    required: true,
    minlength: "10",
    placeholder: "Mô tả cụ thể vấn đề bản quyền hoặc thông tin cần kiểm chứng...",
  });
  const evidenceInput = h("input", {
    class: "input",
    type: "url",
    name: "evidence_url",
    placeholder: "https://... (liên kết bằng chứng nếu có)",
  });
  const submitBtn = h("button", { class: "btn btn-primary", type: "submit", text: "Gửi báo cáo" });

  const formEl = h(
    "form",
    {
      class: "form-grid",
      onSubmit: async (e) => {
        e.preventDefault();
        submitBtn.disabled = true;
        try {
          await post("reports", {
            song_id: song?.id ?? null,
            reporter_email: emailInput.value.trim(),
            reason: reasonSelect.value,
            details: detailsInput.value.trim(),
            evidence_url: evidenceInput.value.trim(),
          });
          toast("Đã gửi báo cáo bản quyền. Quản trị viên sẽ kiểm tra sớm.", "ok");
          closeModal();
        } catch (err) {
          toast(err.message, "error");
        } finally {
          submitBtn.disabled = false;
        }
      },
    },
    song
      ? h("div", { class: "full", style: "font-size:14px;color:var(--ink-secondary)", text: `Bài hát: ${song.title} — ${song.artist}` })
      : null,
    h("div", { class: "field full" }, reqLabel("Lý do báo cáo"), reasonSelect),
    h("div", { class: "field full" }, h("label", { text: "Email liên hệ (tùy chọn)" }), emailInput),
    h("div", { class: "field full" }, reqLabel("Mô tả chi tiết"), detailsInput),
    h("div", { class: "field full" }, h("label", { text: "Liên kết bằng chứng (https://)" }), evidenceInput),
    h(
      "div",
      { class: "form-actions full" },
      h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }),
      submitBtn
    )
  );
  openModal("Báo cáo nội dung", formEl);
}

export function openInstallModal(app, getDeferredPrompt, clearDeferredPrompt) {
  const ua = navigator.userAgent || "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);

  const iosUrl = safeUrl(app.config.ios_store_url) || "https://apps.apple.com/";
  const androidUrl = safeUrl(app.config.android_store_url) || "https://play.google.com/store";
  const deferred = getDeferredPrompt?.();

  const header = h(
    "div",
    { class: "install-hero" },
    h("img", { class: "install-app-icon", src: "/icon-192.png", alt: app.config.site_name || "Music Hub" }),
    h(
      "div",
      null,
      h("h3", { style: "font-size:18px;margin-bottom:2px", text: app.config.site_name || "Music Hub" }),
      h("p", { style: "font-size:13px;color:var(--ink-muted);text-align:left", text: "Cài đặt ứng dụng để nghe nhạc nhanh hơn trên điện thoại và máy tính." })
    )
  );

  const pwaBtn = deferred
    ? h("button", {
        class: "btn btn-primary",
        style: "width:100%;margin-bottom:12px",
        type: "button",
        onClick: async () => {
          try {
            deferred.prompt();
            clearDeferredPrompt?.();
            closeModal();
          } catch {
            toast("Hãy dùng menu trình duyệt để cài đặt ứng dụng");
          }
        },
        text: "Cài đặt ngay lên thiết bị này",
      })
    : null;

  const iosBtn = h(
    "a",
    {
      class: `store-btn ${isAndroid ? "is-secondary" : ""}`,
      href: iosUrl,
      target: "_blank",
      rel: "noopener noreferrer",
    },
    h("span", { class: "store-btn-sub", text: "Tải về trên" }),
    h("span", { class: "store-btn-main", text: "App Store" })
  );

  const androidBtn = h(
    "a",
    {
      class: `store-btn ${isIOS ? "is-secondary" : ""}`,
      href: androidUrl,
      target: "_blank",
      rel: "noopener noreferrer",
    },
    h("span", { class: "store-btn-sub", text: "Tải về trên" }),
    h("span", { class: "store-btn-main", text: "CH Play" })
  );

  const body = h(
    "div",
    null,
    header,
    pwaBtn,
    h("p", {
      style: "font-size:14px;color:var(--ink-secondary);line-height:1.6",
      text: isIOS
        ? "Thiết bị của bạn đang sử dụng iOS. Nhấn nút App Store để mở kho ứng dụng, hoặc thêm nhanh vào Màn hình chính từ Safari."
        : isAndroid
        ? "Thiết bị của bạn đang sử dụng Android. Nhấn nút CH Play để mở kho ứng dụng, hoặc chọn Cài đặt ứng dụng từ menu trình duyệt."
        : "Chọn nền tảng của bạn để mở App Store (iOS) hoặc CH Play (Android) và cài đặt ứng dụng.",
    }),
    h("div", { class: "install-stores" }, iosBtn, androidBtn),
    h(
      "div",
      { class: "surface-card", style: "padding:14px;background:var(--surface-subtle)" },
      h("div", { style: "font-size:13px;font-weight:600;margin-bottom:6px", text: "Cài nhanh trực tiếp từ trình duyệt" }),
      h("p", { style: "font-size:13px;color:var(--ink-secondary)", text: "Trên iPhone (Safari): nhấn Chia sẻ rồi chọn Thêm vào Màn hình chính. Trên Android hoặc máy tính (Chrome/Edge): mở menu trình duyệt và chọn Cài đặt ứng dụng." })
    )
  );

  openModal("Cài đặt ứng dụng Music Hub", body);
}
