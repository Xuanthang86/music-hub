import { del, get, patch, post } from "../api.js";
import {
  closeModal,
  confirmDialog,
  emptyState,
  formatBytes,
  formatDate,
  formatDuration,
  h,
  icon,
  openModal,
  paginationBar,
  reqLabel,
  safeUrl,
  skeletonList,
  statusLabelAI,
  statusLabelReport,
  statusLabelRights,
  toast,
} from "../ui.js";

const SECTIONS = [
  ["dashboard", "Tổng quan"],
  ["songs", "Quản lý nhạc"],
  ["moderation", "Kiểm duyệt & bản quyền"],
  ["artists", "Nghệ sĩ"],
  ["albums", "Album"],
  ["genres", "Thể loại"],
  ["sources", "Nguồn nhạc"],
  ["users", "Người dùng"],
  ["audit", "Nhật ký hệ thống"],
  ["settings", "Cấu hình hệ thống"],
];

function statusSpan(obj) {
  return h("span", { class: `status-text ${obj.cls}`, text: obj.text });
}

export async function renderAdmin(container, app, section = "dashboard") {
  if (!app.me || app.me.role !== "admin") {
    container.replaceChildren(
      h(
        "div",
        { style: "max-width:640px;margin:48px auto;padding:0 16px" },
        emptyState(
          "Khu vực dành cho quản trị viên",
          app.me
            ? "Tài khoản của bạn hiện không có quyền truy cập trang Quản trị."
            : "Vui lòng đăng nhập bằng tài khoản quản trị để tiếp tục.",
          h("a", { class: "btn btn-primary btn-sm", href: "#/account", text: app.me ? "Về tài khoản" : "Đăng nhập" })
        )
      )
    );
    return;
  }

  const activeSec = SECTIONS.some(([id]) => id === section) ? section : "dashboard";
  const label = SECTIONS.find(([id]) => id === activeSec)?.[1] || "Tổng quan";

  const sidebar = h(
    "aside",
    { class: "admin-sidebar", "aria-label": "Menu quản trị" },
    h(
      "div",
      { class: "admin-sidebar-head" },
      h("div", { class: "admin-sidebar-title", text: "Quản trị Music Hub" }),
      h("div", { class: "admin-sidebar-sub", text: app.me.email })
    ),
    h(
      "nav",
      { class: "admin-nav" },
      ...SECTIONS.map(([id, text]) =>
        h("a", {
          class: `admin-nav-btn ${activeSec === id ? "active" : ""}`,
          href: `#/admin/${id}`,
          style: "text-decoration:none",
          text,
        })
      )
    ),
    h(
      "div",
      { style: "margin-top:auto;padding-top:12px;border-top:1px solid var(--line)" },
      h("a", { class: "btn btn-sm", style: "width:100%", href: "#/", text: "Về trang nghe nhạc" })
    )
  );

  const mobileTabs = h(
    "div",
    { class: "admin-mobile-tabs", role: "tablist" },
    ...SECTIONS.map(([id, text]) =>
      h("a", {
        class: `btn btn-sm ${activeSec === id ? "btn-primary" : ""}`,
        href: `#/admin/${id}`,
        style: "text-decoration:none",
        text,
      })
    )
  );

  const body = h("div", null, skeletonList(5));
  const actionSlot = h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" });

  const content = h(
    "div",
    { class: "admin-content" },
    mobileTabs,
    h(
      "div",
      { class: "admin-topbar" },
      h(
        "div",
        null,
        h("div", { class: "admin-breadcrumb", text: `Quản trị / ${label}` }),
        h("h1", { class: "admin-heading", text: label })
      ),
      actionSlot
    ),
    body
  );

  container.replaceChildren(h("div", { class: "admin-shell" }, sidebar, content));

  const ctx = { body, actionSlot, app };
  try {
    if (activeSec === "dashboard") await viewDashboard(ctx);
    else if (activeSec === "songs") await viewSongs(ctx);
    else if (activeSec === "moderation") await viewModeration(ctx);
    else if (activeSec === "artists") await viewArtists(ctx);
    else if (activeSec === "albums") await viewAlbums(ctx);
    else if (activeSec === "genres") await viewGenres(ctx);
    else if (activeSec === "sources") await viewSources(ctx);
    else if (activeSec === "users") await viewUsers(ctx);
    else if (activeSec === "audit") await viewAudit(ctx);
    else if (activeSec === "settings") await viewSettings(ctx);
  } catch (err) {
    body.replaceChildren(emptyState("Không thể tải dữ liệu quản trị", err.message));
  }
}

/* 1. DASHBOARD */
async function viewDashboard({ body, actionSlot }) {
  actionSlot.replaceChildren(
    h("a", { class: "btn btn-sm btn-primary", href: "#/admin/songs", text: "Quản lý nhạc" }),
    h("a", { class: "btn btn-sm", href: "#/admin/moderation", text: "Hàng đợi kiểm duyệt" })
  );

  const data = await get("admin/dashboard");
  const c = data.counts || {};
  const quota = data.storage_quota_bytes || 9e9;
  const used = c.storage_bytes || 0;
  const pct = Math.min(100, Math.round((used / quota) * 1000) / 10);

  const kpis = h(
    "div",
    { class: "kpi-grid" },
    kpiCard("Bài hát công khai", `${c.published_songs || 0} / ${c.total_songs || 0}`, `${c.pending_songs || 0} bài đang chờ duyệt`),
    kpiCard("Báo cáo bản quyền mở", String(c.open_reports || 0), `${c.ai_flagged_songs || 0} bài có cảnh báo AI`),
    kpiCard("Danh mục mở rộng", String((c.artists || 0) + (c.albums || 0)), `${c.artists || 0} nghệ sĩ · ${c.albums || 0} album · ${c.genres || 0} thể loại`),
    kpiCard("Người dùng & lượt nghe", String(c.users || 0), `${c.admins || 0} quản trị viên · ${c.total_plays || 0} lượt nghe`)
  );

  const storageCard = h(
    "div",
    { class: "surface-card", style: "margin-bottom:20px" },
    h(
      "div",
      { style: "display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px" },
      h("h2", { style: "font-size:16px", text: "Dung lượng lưu trữ âm thanh (ngưỡng an toàn 9 GB dưới hạn mức R2)" }),
      h("span", { class: "mono", style: "font-size:13px;color:var(--ink-secondary)", text: `${formatBytes(used)} / ${formatBytes(quota)} (${pct}%)` })
    ),
    h("div", { class: "meter-bar" }, h("div", { class: "meter-fill", style: `width:${Math.max(used > 0 ? 1 : 0, pct)}%` })),
    h("p", { style: "font-size:12px;color:var(--ink-muted)", text: "Lưu ý: Hạn mức lưu trữ được chặn tự động ở 9 GB để giảm rủi ro phát sinh chi phí. Vẫn nên theo dõi số lượng yêu cầu đọc/ghi trên bảng Billing của Cloudflare." })
  );

  const maxGenre = Math.max(1, ...(data.genres || []).map((g) => g.count || 0));
  const genreCard = h(
    "div",
    { class: "surface-card" },
    h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Phân bố bài hát theo thể loại" }),
    (data.genres || []).length
      ? h(
          "div",
          null,
          ...data.genres.map((g) =>
            h(
              "div",
              { class: "bar-row" },
              h("span", { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap", text: g.name }),
              h("div", { class: "bar-track" }, h("div", { class: "bar-fill", style: `width:${Math.round((g.count / maxGenre) * 100)}%` })),
              h("span", { class: "mono", style: "text-align:right;color:var(--ink-muted)", text: String(g.count) })
            )
          )
        )
      : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Chưa có dữ liệu bài hát." })
  );

  const recentCard = h(
    "div",
    { class: "surface-card" },
    h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Bài hát tải lên gần đây" }),
    (data.recent_songs || []).length
      ? h(
          "div",
          { class: "log-list" },
          ...data.recent_songs.map((s) =>
            h(
              "div",
              { class: "log-item" },
              h("div", { class: "log-summary", text: `${s.title} — ${s.artist}` }),
              h(
                "div",
                { class: "log-meta" },
                `${s.published ? "Đang công khai" : "Chưa công khai"} · ${formatBytes(s.size)} · ${formatDate(s.created_at)}`
              )
            )
          )
        )
      : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Chưa có bài hát nào được tải lên." })
  );

  const reportCard = h(
    "div",
    { class: "surface-card" },
    h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Báo cáo bản quyền cần xử lý" }),
    (data.open_reports || []).length
      ? h(
          "div",
          { class: "log-list" },
          ...data.open_reports.map((r) =>
            h(
              "div",
              { class: "log-item" },
              h("div", { class: "log-summary", text: `${r.reason}${r.song_title ? ` (${r.song_title})` : ""}` }),
              h("div", { class: "log-meta", text: `${statusLabelReport(r.status).text} · ${formatDate(r.created_at)}` })
            )
          )
        )
      : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Không có báo cáo bản quyền nào đang mở." })
  );

  const auditCard = h(
    "div",
    { class: "surface-card" },
    h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Nhật ký thao tác gần nhất" }),
    (data.recent_audit || []).length
      ? h(
          "div",
          { class: "log-list" },
          ...data.recent_audit.map((l) =>
            h(
              "div",
              { class: "log-item" },
              h("div", { class: "log-summary", text: l.summary }),
              h("div", { class: "log-meta", text: `${l.actor_email || "system"} · ${formatDate(l.created_at)}` })
            )
          )
        )
      : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Chưa có thao tác quản trị nào được ghi nhận." })
  );

  body.replaceChildren(
    kpis,
    storageCard,
    h("div", { class: "dashboard-split" }, genreCard, recentCard),
    h("div", { class: "dashboard-split" }, reportCard, auditCard)
  );
}

function kpiCard(label, value, note) {
  return h(
    "div",
    { class: "kpi-card" },
    h("div", { class: "kpi-label", text: label }),
    h("div", { class: "kpi-value", text: value }),
    h("div", { class: "kpi-note", text: note })
  );
}

/* 2. SONGS CRUD & UPLOAD */
async function viewSongs({ body, actionSlot, app }) {
  const state = { q: "", status: "", ai: "", sort: "default", page: 0, limit: 20 };

  const [albumsRes, sourcesRes, genresRes] = await Promise.all([
    get("admin/albums").catch(() => ({ items: [] })),
    get("admin/sources").catch(() => ({ items: [] })),
    get("admin/genres").catch(() => ({ items: [] })),
  ]);
  const albums = albumsRes.items || [];
  const sources = sourcesRes.items || [];
  const genres = genresRes.items || [];

  const openSongForm = (song = null) => {
    const isEdit = Boolean(song);
    const fileIn = h("input", { class: "input", type: "file", accept: ".mp3,.ogg,.flac,.wav,audio/*", required: !isEdit });
    const coverIn = h("input", { class: "input", type: "file", accept: "image/jpeg,image/png,image/webp,image/gif" });
    const titleIn = h("input", { class: "input", type: "text", required: true, value: song?.title || "" });
    const artistIn = h("input", { class: "input", type: "text", required: true, value: song?.artist || "" });
    const genreIn = h("input", { class: "input", type: "text", list: "admin-genre-list", value: song?.genre || "", placeholder: "Acoustic, Instrumental, Ambient..." });
    const genreList = h("datalist", { id: "admin-genre-list" }, ...genres.map((g) => h("option", { value: g.name })));
    const durIn = h("input", { class: "input", type: "number", min: "0", value: String(song?.duration || 0) });
    const albumSel = h(
      "select",
      { class: "select" },
      h("option", { value: "", text: "— Không thuộc album —" }),
      ...albums.map((a) => h("option", { value: String(a.id), selected: Number(song?.album_id) === a.id, text: a.title }))
    );
    const sourceSel = h(
      "select",
      { class: "select" },
      h("option", { value: "", text: "— Chọn nguồn nếu có —" }),
      ...sources.map((s) => h("option", { value: String(s.id), selected: Number(song?.source_id) === s.id, text: s.name }))
    );
    const sourceUrlIn = h("input", { class: "input", type: "url", required: true, placeholder: "https://...", value: song?.source_url || "" });
    const licIn = h("input", { class: "input", type: "text", required: true, placeholder: "CC BY 4.0", value: song?.license || "" });
    const licUrlIn = h("input", { class: "input", type: "url", required: true, placeholder: "https://creativecommons.org/...", value: song?.license_url || "" });
    const attrIn = h("input", { class: "input", type: "text", required: true, placeholder: "Tác giả / chủ sở hữu quyền", value: song?.attribution || "" });
    const aiIn = h("input", { class: "input", type: "text", required: true, placeholder: "Ví dụ: Thu âm trực tiếp, không dùng AI tạo nhạc", value: song?.ai_declaration || "" });
    const descIn = h("textarea", { class: "textarea", placeholder: "Ghi chú thêm về bản thu, bối cảnh sáng tác..." }, song?.description || "");

    // Auto-fill default license from selected source
    sourceSel.addEventListener("change", () => {
      const found = sources.find((x) => String(x.id) === sourceSel.value);
      if (found && !isEdit) {
        if (!licIn.value && found.default_license) licIn.value = found.default_license;
        if (!licUrlIn.value && found.default_license_url) licUrlIn.value = found.default_license_url;
      }
    });

    // Auto-detect audio duration client-side
    fileIn.addEventListener("change", () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      if (!titleIn.value) titleIn.value = f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      const objUrl = URL.createObjectURL(f);
      const tmp = document.createElement("audio");
      tmp.preload = "metadata";
      tmp.src = objUrl;
      tmp.onloadedmetadata = () => {
        if (Number.isFinite(tmp.duration) && tmp.duration > 0) {
          durIn.value = String(Math.round(tmp.duration));
        }
        URL.revokeObjectURL(objUrl);
      };
      tmp.onerror = () => URL.revokeObjectURL(objUrl);
    });

    const submitBtn = h("button", { class: "btn btn-primary", type: "submit", text: isEdit ? "Lưu thay đổi" : "Tải lên để chờ duyệt" });

    const form = h(
      "form",
      {
        class: "form-grid",
        onSubmit: async (e) => {
          e.preventDefault();
          submitBtn.disabled = true;
          try {
            const fd = new FormData();
            if (!isEdit && fileIn.files?.[0]) fd.append("file", fileIn.files[0]);
            if (coverIn.files?.[0]) fd.append("cover", coverIn.files[0]);
            fd.append("title", titleIn.value.trim());
            fd.append("artist", artistIn.value.trim());
            fd.append("genre", genreIn.value.trim());
            fd.append("duration", durIn.value.trim() || "0");
            fd.append("album_id", albumSel.value);
            fd.append("source_id", sourceSel.value);
            fd.append("source_url", sourceUrlIn.value.trim());
            fd.append("license", licIn.value.trim());
            fd.append("license_url", licUrlIn.value.trim());
            fd.append("attribution", attrIn.value.trim());
            fd.append("ai_declaration", aiIn.value.trim());
            fd.append("description", descIn.value.trim());

            if (isEdit) {
              await patch(`admin/songs/${song.id}`, fd);
              toast("Đã cập nhật thông tin bài hát", "ok");
            } else {
              await post("admin/songs", fd);
              toast("Đã tải lên bài hát. Bài đang chờ kiểm duyệt để xuất bản.", "ok");
            }
            closeModal();
            load();
          } catch (err) {
            toast(err.message, "error");
          } finally {
            submitBtn.disabled = false;
          }
        },
      },
      !isEdit
        ? h("div", { class: "field full" }, reqLabel(`Tệp âm thanh (MP3/OGG/FLAC/WAV, tối đa ${app.config.max_upload_mb || 15} MB)`), fileIn)
        : null,
      h("div", { class: "field" }, reqLabel("Tên bài hát"), titleIn),
      h("div", { class: "field" }, reqLabel("Nghệ sĩ"), artistIn),
      h("div", { class: "field" }, h("label", { text: "Thể loại" }), genreIn, genreList),
      h("div", { class: "field" }, h("label", { text: "Thời lượng (giây)" }), durIn),
      h("div", { class: "field" }, h("label", { text: "Album" }), albumSel),
      h("div", { class: "field" }, h("label", { text: "Nguồn nhạc" }), sourceSel),
      h("div", { class: "field full" }, reqLabel("URL nguồn gốc (https://)"), sourceUrlIn),
      h("div", { class: "field" }, reqLabel("Tên giấy phép"), licIn),
      h("div", { class: "field" }, reqLabel("URL giấy phép (https://)"), licUrlIn),
      h("div", { class: "field full" }, reqLabel("Ghi công / chủ sở hữu quyền"), attrIn),
      h("div", { class: "field full" }, reqLabel("Khai báo về AI"), aiIn),
      h("div", { class: "field full" }, h("label", { text: "Ảnh bìa (JPG/PNG/WebP, tối đa 3 MB)" }), coverIn),
      h("div", { class: "field full" }, h("label", { text: "Mô tả ngắn" }), descIn),
      h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), submitBtn)
    );

    openModal(isEdit ? `Chỉnh sửa: ${song.title}` : "Tải nhạc lên hệ thống", form, { wide: true });
  };

  actionSlot.replaceChildren(
    h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openSongForm(null) }, icon("plus"), "Tải nhạc lên")
  );

  const searchIn = h("input", { class: "input", type: "search", placeholder: "Tìm tên bài, nghệ sĩ, thể loại..." });
  const statusSel = h(
    "select",
    { class: "select" },
    h("option", { value: "", text: "Mọi trạng thái" }),
    h("option", { value: "published", text: "Đang công khai" }),
    h("option", { value: "pending", text: "Chờ kiểm duyệt" }),
    h("option", { value: "rejected", text: "Từ chối / đã gỡ" })
  );
  const sortSel = h(
    "select",
    { class: "select" },
    h("option", { value: "default", text: "Ưu tiên chưa duyệt" }),
    h("option", { value: "newest", text: "Mới tải lên" }),
    h("option", { value: "title", text: "Tên bài A–Z" }),
    h("option", { value: "popular", text: "Nhiều lượt nghe" }),
    h("option", { value: "size", text: "Dung lượng lớn nhất" })
  );

  const tableHost = h("div", null, skeletonList(4));

  async function load() {
    const p = new URLSearchParams({
      q: state.q,
      status: state.status,
      sort: state.sort,
      page: String(state.page),
      limit: String(state.limit),
    });
    const data = await get(`admin/songs?${p.toString()}`);
    const items = data.items || [];
    if (!items.length) {
      tableHost.replaceChildren(
        emptyState(
          "Chưa có bài hát phù hợp",
          "Tải lên bài hát đầu tiên kèm thông tin giấy phép để bắt đầu kiểm duyệt.",
          h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openSongForm(null), text: "Tải nhạc lên" })
        )
      );
      return;
    }

    const tbody = h(
      "tbody",
      null,
      ...items.map((s) =>
        h(
          "tr",
          null,
          h(
            "td",
            null,
            h("div", { class: "table-primary", text: s.title }),
            h("div", { class: "table-sub", text: `${s.artist}${s.genre ? ` · ${s.genre}` : ""}${s.album_title ? ` · ${s.album_title}` : ""}` })
          ),
          h("td", null, statusSpan(statusLabelRights(s.rights_status)), h("div", { class: "table-sub", text: statusLabelAI(s.ai_status).text })),
          h("td", null, s.license, h("div", { class: "table-sub", text: s.published ? "Công khai" : "Chưa công khai" })),
          h("td", { class: "num", text: `${s.play_count || 0}` }),
          h("td", { class: "num", text: `${formatDuration(s.duration)} · ${formatBytes(s.size)}` }),
          h(
            "td",
            null,
            h(
              "div",
              { class: "table-actions" },
              h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.playList([s], 0), text: "Nghe" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => openReviewModal(s, load), text: "Duyệt" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => openSongForm(s), text: "Sửa" }),
              h("button", {
                class: "btn btn-sm btn-danger",
                type: "button",
                onClick: async () => {
                  if (!(await confirmDialog("Xóa bài hát", `Xóa vĩnh viễn "${s.title}" và tệp âm thanh trên bộ nhớ lưu trữ?`, "Xóa", true))) return;
                  try {
                    await del(`admin/songs/${s.id}`);
                    toast("Đã xóa bài hát", "ok");
                    load();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
                text: "Xóa",
              })
            )
          )
        )
      )
    );

    tableHost.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h(
            "thead",
            null,
            h("tr", null, h("th", { text: "Bài hát" }), h("th", { text: "Kiểm duyệt" }), h("th", { text: "Giấy phép" }), h("th", { class: "num", text: "Lượt nghe" }), h("th", { class: "num", text: "Thời lượng / dung lượng" }), h("th", { style: "text-align:right", text: "Thao tác" }))
          ),
          tbody
        )
      ),
      paginationBar(data.total, data.page, data.limit, (np) => { state.page = np; load(); })
    );
  }

  let t;
  searchIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { state.q = searchIn.value.trim(); state.page = 0; load(); }, 250); });
  statusSel.addEventListener("change", () => { state.status = statusSel.value; state.page = 0; load(); });
  sortSel.addEventListener("change", () => { state.sort = sortSel.value; state.page = 0; load(); });

  body.replaceChildren(
    h("div", { class: "toolbar" }, h("div", { class: "search-wrap" }, icon("search"), searchIn), statusSel, sortSel),
    tableHost
  );
  await load();
}

function openReviewModal(song, onDone) {
  const rightsSel = h(
    "select",
    { class: "select" },
    h("option", { value: "verified", selected: song.rights_status === "verified", text: "Đã xác minh đủ quyền" }),
    h("option", { value: "pending", selected: song.rights_status === "pending", text: "Chờ kiểm duyệt" }),
    h("option", { value: "rejected", selected: song.rights_status === "rejected", text: "Từ chối / gỡ bỏ" })
  );
  const aiSel = h(
    "select",
    { class: "select" },
    h("option", { value: "human_verified", selected: song.ai_status === "human_verified", text: "Xác nhận do người thực hiện" }),
    h("option", { value: "needs_review", selected: song.ai_status === "needs_review", text: "Cần xem lại thêm" }),
    h("option", { value: "ai_suspected", selected: song.ai_status === "ai_suspected", text: "Nghi vấn AI (giữ lại)" }),
    h("option", { value: "ai_confirmed", selected: song.ai_status === "ai_confirmed", text: "Xác nhận có AI tạo sinh" }),
    h("option", { value: "not_checked", selected: song.ai_status === "not_checked", text: "Chưa kiểm tra" })
  );
  const notesIn = h("textarea", { class: "textarea", required: true, placeholder: "Ghi rõ bằng chứng kiểm tra URL nguồn, phạm vi giấy phép và xác minh tác giả..." }, song.ai_notes || "");

  const srcHref = safeUrl(song.source_url);
  const licHref = safeUrl(song.license_url);

  const form = h(
    "form",
    {
      style: "display:flex;flex-direction:column;gap:14px",
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await post(`admin/review/${song.id}`, {
            rights: rightsSel.value,
            ai: aiSel.value,
            notes: notesIn.value.trim(),
          });
          closeModal();
          toast("Đã lưu kết quả kiểm duyệt", "ok");
          onDone();
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    h(
      "div",
      { class: "surface-card" },
      h("div", { style: "font-weight:600;margin-bottom:4px", text: `${song.title} — ${song.artist}` }),
      h("div", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:6px", text: `Khai báo AI: ${song.ai_declaration}` }),
      h("div", { style: "display:flex;gap:14px;flex-wrap:wrap;font-size:13px" },
        srcHref ? h("a", { href: srcHref, target: "_blank", rel: "noopener noreferrer", text: "Mở nguồn gốc" }) : null,
        licHref ? h("a", { href: licHref, target: "_blank", rel: "noopener noreferrer", text: `Mở giấy phép (${song.license})` }) : null,
        h("a", { href: `/api/audio/${song.id}`, target: "_blank", rel: "noopener noreferrer", text: "Mở tệp âm thanh" })
      )
    ),
    h("div", { class: "form-grid" },
      h("div", { class: "field" }, h("label", { text: "Trạng thái quyền sử dụng" }), rightsSel),
      h("div", { class: "field" }, h("label", { text: "Trạng thái xác minh AI" }), aiSel)
    ),
    h("div", { class: "field" }, reqLabel("Bằng chứng / ghi chú kiểm duyệt"), notesIn),
    h("p", { class: "field-hint", text: "Bài hát chỉ tự động xuất bản công khai khi đạt cả hai điều kiện: Đã xác minh đủ quyền và Xác nhận do người thực hiện." }),
    h("div", { class: "form-actions" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu kết quả duyệt" }))
  );

  openModal("Kiểm duyệt bản quyền & nguồn gốc", form, { wide: true });
}

/* 3. MODERATION & COPYRIGHT REPORTS */
async function viewModeration({ body, actionSlot, app }) {
  let tab = "queue";
  actionSlot.replaceChildren();
  const host = h("div");

  const drawQueue = async () => {
    const data = await get("admin/songs?status=pending&limit=50");
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Hàng đợi kiểm duyệt trống", "Tất cả bài hát hiện đã được xem xét."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Bài hát" }), h("th", { text: "Khai báo AI" }), h("th", { text: "Trạng thái" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((s) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: s.title }), h("div", { class: "table-sub", text: `${s.artist} · ${s.license}` })),
                h("td", { text: s.ai_declaration }),
                h("td", null, statusSpan(statusLabelRights(s.rights_status)), h("div", { class: "table-sub", text: statusLabelAI(s.ai_status).text })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.playList([s], 0), text: "Nghe" }),
                    h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: () => openReviewModal(s, drawQueue), text: "Kiểm duyệt" })
                  )
                )
              )
            )
          )
        )
      )
    );
  };

  const drawReports = async () => {
    const data = await get("admin/reports");
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Chưa có báo cáo bản quyền nào", "Khi người nghe gửi báo cáo bản quyền, danh sách sẽ hiển thị tại đây để bạn xử lý."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Nội dung báo cáo" }), h("th", { text: "Người gửi" }), h("th", { text: "Trạng thái" }), h("th", { style: "text-align:right", text: "Xử lý" }))),
          h(
            "tbody",
            null,
            ...items.map((r) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: r.reason }), h("div", { class: "table-sub", text: `${r.song_title ? `Bài: ${r.song_title} · ` : ""}${r.details.slice(0, 120)}` })),
                h("td", { text: r.reporter_email || "Ẩn danh" }),
                h("td", null, statusSpan(statusLabelReport(r.status)), h("div", { class: "table-sub", text: formatDate(r.created_at) })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", {
                      class: "btn btn-sm btn-primary",
                      type: "button",
                      onClick: () => {
                        const stSel = h(
                          "select",
                          { class: "select" },
                          h("option", { value: "open", selected: r.status === "open", text: "Mới tiếp nhận" }),
                          h("option", { value: "reviewing", selected: r.status === "reviewing", text: "Đang xem xét" }),
                          h("option", { value: "resolved", selected: r.status === "resolved", text: "Đã xử lý" }),
                          h("option", { value: "dismissed", selected: r.status === "dismissed", text: "Bác bỏ / đóng" })
                        );
                        const notesIn = h("textarea", { class: "textarea", placeholder: "Ghi chú kết luận xử lý..." }, r.resolution_notes || "");
                        const unpub = h("input", { type: "checkbox" });
                        const ev = safeUrl(r.evidence_url);
                        openModal(
                          `Xử lý báo cáo #${r.id}`,
                          h(
                            "form",
                            {
                              style: "display:flex;flex-direction:column;gap:14px",
                              onSubmit: async (e) => {
                                e.preventDefault();
                                try {
                                  await patch(`admin/reports/${r.id}`, {
                                    status: stSel.value,
                                    resolution_notes: notesIn.value.trim(),
                                    unpublish_song: unpub.checked,
                                  });
                                  closeModal();
                                  toast("Đã cập nhật báo cáo bản quyền", "ok");
                                  drawReports();
                                } catch (err) {
                                  toast(err.message, "error");
                                }
                              },
                            },
                            h("p", { style: "font-size:14px;color:var(--ink-secondary);line-height:1.6", text: r.details }),
                            ev ? h("a", { href: ev, target: "_blank", rel: "noopener noreferrer", text: "Xem liên kết bằng chứng" }) : null,
                            h("div", { class: "field" }, h("label", { text: "Trạng thái xử lý" }), stSel),
                            h("div", { class: "field" }, h("label", { text: "Ghi chú kết luận" }), notesIn),
                            r.song_id ? h("label", { class: "check-row" }, unpub, "Gỡ tạm bài hát này khỏi công khai") : null,
                            h("div", { class: "form-actions" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu xử lý" }))
                          )
                        );
                      },
                      text: "Xem & xử lý",
                    })
                  )
                )
              )
            )
          )
        )
      )
    );
  };

  const t1 = h("button", { class: "tab-btn active", type: "button", text: "Hàng đợi chờ duyệt", onClick: () => { tab = "queue"; t1.classList.add("active"); t2.classList.remove("active"); drawQueue(); } });
  const t2 = h("button", { class: "tab-btn", type: "button", text: "Báo cáo bản quyền", onClick: () => { tab = "reports"; t2.classList.add("active"); t1.classList.remove("active"); drawReports(); } });

  body.replaceChildren(h("div", { class: "tabs" }, t1, t2), host);
  await (tab === "queue" ? drawQueue() : drawReports());
}

/* 4. ARTISTS CRUD */
async function viewArtists({ body, actionSlot }) {
  const openForm = (artist = null) => {
    const isEdit = Boolean(artist);
    const nameIn = h("input", { class: "input", type: "text", required: true, value: artist?.name || "" });
    const countryIn = h("input", { class: "input", type: "text", value: artist?.country || "", placeholder: "Việt Nam, Quốc tế..." });
    const webIn = h("input", { class: "input", type: "url", value: artist?.website_url || "", placeholder: "https://..." });
    const bioIn = h("textarea", { class: "textarea" }, artist?.bio || "");
    const avatarFile = h("input", { class: "input", type: "file", accept: "image/jpeg,image/png,image/webp,image/gif" });
    const avatarUrl = h("input", { class: "input", type: "url", value: artist?.avatar_url || "", placeholder: "https://... (tùy chọn)" });
    const featured = h("input", { type: "checkbox", checked: Boolean(artist?.featured) });

    openModal(
      isEdit ? `Sửa nghệ sĩ: ${artist.name}` : "Thêm nghệ sĩ mới",
      h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              const fd = new FormData();
              fd.append("name", nameIn.value.trim());
              fd.append("country", countryIn.value.trim());
              fd.append("website_url", webIn.value.trim());
              fd.append("bio", bioIn.value.trim());
              fd.append("avatar_url", avatarUrl.value.trim());
              fd.append("featured", featured.checked ? "1" : "0");
              if (avatarFile.files?.[0]) fd.append("avatar", avatarFile.files[0]);
              if (isEdit) await patch(`admin/artists/${artist.id}`, fd);
              else await post("admin/artists", fd);
              closeModal();
              toast(isEdit ? "Đã cập nhật nghệ sĩ" : "Đã thêm nghệ sĩ", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field" }, reqLabel("Tên nghệ sĩ"), nameIn),
        h("div", { class: "field" }, h("label", { text: "Quốc gia" }), countryIn),
        h("div", { class: "field full" }, h("label", { text: "Website (https://)" }), webIn),
        h("div", { class: "field full" }, h("label", { text: "Tiểu sử ngắn" }), bioIn),
        h("div", { class: "field" }, h("label", { text: "Tải ảnh đại diện" }), avatarFile),
        h("div", { class: "field" }, h("label", { text: "Hoặc URL ảnh (https://)" }), avatarUrl),
        h("div", { class: "full" }, h("label", { class: "check-row" }, featured, "Đánh dấu nghệ sĩ nổi bật")),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      ),
      { wide: true }
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm nghệ sĩ"));

  const load = async () => {
    const { items } = await get("admin/artists");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có nghệ sĩ", "Thêm nghệ sĩ mới hoặc tải lên bài hát để tự động tạo hồ sơ nghệ sĩ."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Nghệ sĩ" }), h("th", { text: "Quốc gia" }), h("th", { class: "num", text: "Bài hát / Album" }), h("th", { text: "Hiển thị" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((a) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: a.name })),
                h("td", { text: a.country || "—" }),
                h("td", { class: "num", text: `${a.song_count || 0} / ${a.album_count || 0}` }),
                h("td", null, a.featured ? statusSpan({ text: "Nổi bật", cls: "status-ok" }) : statusSpan({ text: "Thường", cls: "status-muted" })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(a), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa nghệ sĩ", `Xóa nghệ sĩ "${a.name}"? Các bài hát liên quan vẫn được giữ lại.`, "Xóa", true))) return;
                        await del(`admin/artists/${a.id}`);
                        toast("Đã xóa nghệ sĩ", "ok");
                        load();
                      },
                      text: "Xóa",
                    })
                  )
                )
              )
            )
          )
        )
      )
    );
  };
  await load();
}

/* 5. ALBUMS CRUD */
async function viewAlbums({ body, actionSlot }) {
  const artistsRes = await get("admin/artists").catch(() => ({ items: [] }));
  const artists = artistsRes.items || [];

  const openForm = (album = null) => {
    const isEdit = Boolean(album);
    const titleIn = h("input", { class: "input", type: "text", required: true, value: album?.title || "" });
    const artistSel = h(
      "select",
      { class: "select" },
      h("option", { value: "", text: "— Chọn nghệ sĩ —" }),
      ...artists.map((a) => h("option", { value: String(a.id), selected: Number(album?.artist_id) === a.id, text: a.name }))
    );
    const artistNameIn = h("input", { class: "input", type: "text", value: album?.artist_name || "", placeholder: "Hoặc ghi tên nghệ sĩ / Nhiều nghệ sĩ" });
    const yearIn = h("input", { class: "input", type: "number", min: "1900", max: "2100", value: album?.release_year || "" });
    const descIn = h("textarea", { class: "textarea" }, album?.description || "");
    const coverFile = h("input", { class: "input", type: "file", accept: "image/jpeg,image/png,image/webp,image/gif" });
    const coverUrl = h("input", { class: "input", type: "url", value: album?.cover_url || "", placeholder: "https://..." });

    openModal(
      isEdit ? `Sửa album: ${album.title}` : "Thêm album mới",
      h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              const fd = new FormData();
              fd.append("title", titleIn.value.trim());
              fd.append("artist_id", artistSel.value);
              fd.append("artist_name", artistNameIn.value.trim());
              fd.append("release_year", yearIn.value.trim());
              fd.append("description", descIn.value.trim());
              fd.append("cover_url", coverUrl.value.trim());
              if (coverFile.files?.[0]) fd.append("cover", coverFile.files[0]);
              if (isEdit) await patch(`admin/albums/${album.id}`, fd);
              else await post("admin/albums", fd);
              closeModal();
              toast(isEdit ? "Đã cập nhật album" : "Đã thêm album", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field full" }, reqLabel("Tên album"), titleIn),
        h("div", { class: "field" }, h("label", { text: "Nghệ sĩ liên kết" }), artistSel),
        h("div", { class: "field" }, h("label", { text: "Tên hiển thị nghệ sĩ" }), artistNameIn),
        h("div", { class: "field" }, h("label", { text: "Năm phát hành" }), yearIn),
        h("div", { class: "field" }, h("label", { text: "Tải ảnh bìa" }), coverFile),
        h("div", { class: "field full" }, h("label", { text: "Hoặc URL ảnh bìa (https://)" }), coverUrl),
        h("div", { class: "field full" }, h("label", { text: "Mô tả" }), descIn),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      ),
      { wide: true }
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm album"));

  const load = async () => {
    const { items } = await get("admin/albums");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có album nào", "Tạo album mới để nhóm các bài hát theo chủ đề hoặc đợt phát hành."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Album" }), h("th", { text: "Nghệ sĩ" }), h("th", { class: "num", text: "Năm" }), h("th", { class: "num", text: "Số bài" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((a) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: a.title })),
                h("td", { text: a.artist_name || "—" }),
                h("td", { class: "num", text: String(a.release_year || "—") }),
                h("td", { class: "num", text: String(a.song_count || 0) }),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(a), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa album", `Xóa album "${a.title}"? Các bài hát trong album vẫn được giữ lại.`, "Xóa", true))) return;
                        await del(`admin/albums/${a.id}`);
                        toast("Đã xóa album", "ok");
                        load();
                      },
                      text: "Xóa",
                    })
                  )
                )
              )
            )
          )
        )
      )
    );
  };
  await load();
}

/* 6. GENRES CRUD */
async function viewGenres({ body, actionSlot }) {
  const openForm = (genre = null) => {
    const isEdit = Boolean(genre);
    const nameIn = h("input", { class: "input", type: "text", required: true, value: genre?.name || "" });
    const descIn = h("textarea", { class: "textarea" }, genre?.description || "");
    openModal(
      isEdit ? `Sửa thể loại: ${genre.name}` : "Thêm thể loại",
      h(
        "form",
        {
          style: "display:flex;flex-direction:column;gap:14px",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              if (isEdit) await patch(`admin/genres/${genre.id}`, { name: nameIn.value.trim(), description: descIn.value.trim() });
              else await post("admin/genres", { name: nameIn.value.trim(), description: descIn.value.trim() });
              closeModal();
              toast(isEdit ? "Đã cập nhật thể loại" : "Đã thêm thể loại", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field" }, reqLabel("Tên thể loại"), nameIn),
        h("div", { class: "field" }, h("label", { text: "Mô tả" }), descIn),
        h("div", { class: "form-actions" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      )
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm thể loại"));

  const load = async () => {
    const { items } = await get("admin/genres");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có thể loại", "Thêm thể loại nhạc để chuẩn hóa việc phân loại và lọc bài hát."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Thể loại" }), h("th", { text: "Mô tả" }), h("th", { class: "num", text: "Số bài" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((g) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: g.name })),
                h("td", { text: g.description || "—" }),
                h("td", { class: "num", text: String(g.song_count || 0) }),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(g), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa thể loại", `Xóa thể loại "${g.name}"?`, "Xóa", true))) return;
                        await del(`admin/genres/${g.id}`);
                        toast("Đã xóa thể loại", "ok");
                        load();
                      },
                      text: "Xóa",
                    })
                  )
                )
              )
            )
          )
        )
      )
    );
  };
  await load();
}

/* 7. SOURCES CRUD */
async function viewSources({ body, actionSlot }) {
  const openForm = (src = null) => {
    const isEdit = Boolean(src);
    const nameIn = h("input", { class: "input", type: "text", required: true, value: src?.name || "", placeholder: "Ví dụ: Free Music Archive, Musopen..." });
    const webIn = h("input", { class: "input", type: "url", value: src?.website_url || "", placeholder: "https://..." });
    const licIn = h("input", { class: "input", type: "text", value: src?.default_license || "", placeholder: "CC BY 4.0" });
    const licUrlIn = h("input", { class: "input", type: "url", value: src?.default_license_url || "", placeholder: "https://..." });
    const notesIn = h("textarea", { class: "textarea" }, src?.verification_notes || "");
    const trusted = h("input", { type: "checkbox", checked: Boolean(src?.trusted) });

    openModal(
      isEdit ? `Sửa nguồn nhạc: ${src.name}` : "Thêm nguồn nhạc",
      h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            const payload = {
              name: nameIn.value.trim(),
              website_url: webIn.value.trim(),
              default_license: licIn.value.trim(),
              default_license_url: licUrlIn.value.trim(),
              verification_notes: notesIn.value.trim(),
              trusted: trusted.checked,
            };
            try {
              if (isEdit) await patch(`admin/sources/${src.id}`, payload);
              else await post("admin/sources", payload);
              closeModal();
              toast(isEdit ? "Đã cập nhật nguồn nhạc" : "Đã thêm nguồn nhạc", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field full" }, reqLabel("Tên nguồn nhạc"), nameIn),
        h("div", { class: "field full" }, h("label", { text: "Website nguồn (https://)" }), webIn),
        h("div", { class: "field" }, h("label", { text: "Giấy phép mặc định" }), licIn),
        h("div", { class: "field" }, h("label", { text: "URL giấy phép mặc định" }), licUrlIn),
        h("div", { class: "field full" }, h("label", { text: "Ghi chú xác minh bản quyền" }), notesIn),
        h("div", { class: "full" }, h("label", { class: "check-row" }, trusted, "Đánh dấu nguồn đã được kiểm chứng độ tin cậy")),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: closeModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      ),
      { wide: true }
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm nguồn nhạc"));

  const load = async () => {
    const { items } = await get("admin/sources");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có nguồn nhạc", "Lưu các kho nhạc có giấy phép minh bạch để điền nhanh thông tin khi tải bài hát."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Nguồn nhạc" }), h("th", { text: "Giấy phép mặc định" }), h("th", { class: "num", text: "Số bài" }), h("th", { text: "Độ tin cậy" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((s) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: s.name }), s.website_url ? h("div", { class: "table-sub", text: s.website_url }) : null),
                h("td", { text: s.default_license || "—" }),
                h("td", { class: "num", text: String(s.song_count || 0) }),
                h("td", null, s.trusted ? statusSpan({ text: "Đã kiểm chứng", cls: "status-ok" }) : statusSpan({ text: "Cần rà soát từng bài", cls: "status-muted" })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(s), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa nguồn nhạc", `Xóa nguồn "${s.name}"?`, "Xóa", true))) return;
                        await del(`admin/sources/${s.id}`);
                        toast("Đã xóa nguồn nhạc", "ok");
                        load();
                      },
                      text: "Xóa",
                    })
                  )
                )
              )
            )
          )
        )
      )
    );
  };
  await load();
}

/* 8. USERS & RBAC */
async function viewUsers({ body, actionSlot, app }) {
  actionSlot.replaceChildren();
  const state = { q: "", role: "", status: "", page: 0, limit: 25 };
  const searchIn = h("input", { class: "input", type: "search", placeholder: "Tìm email hoặc tên hiển thị..." });
  const roleSel = h("select", { class: "select" }, h("option", { value: "", text: "Mọi vai trò" }), h("option", { value: "admin", text: "Quản trị viên" }), h("option", { value: "user", text: "Thành viên" }));
  const statusSel = h("select", { class: "select" }, h("option", { value: "", text: "Mọi trạng thái" }), h("option", { value: "active", text: "Đang hoạt động" }), h("option", { value: "suspended", text: "Đã tạm khóa" }));
  const host = h("div", null, skeletonList(4));

  const load = async () => {
    const p = new URLSearchParams({ q: state.q, role: state.role, status: state.status, page: String(state.page), limit: String(state.limit) });
    const data = await get(`admin/users?${p.toString()}`);
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Không có người dùng phù hợp", "Thay đổi bộ lọc để xem các tài khoản khác."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Tài khoản" }), h("th", { text: "Vai trò" }), h("th", { text: "Trạng thái" }), h("th", { class: "num", text: "Playlist / Thích" }), h("th", { text: "Ngày tạo" }), h("th", { style: "text-align:right", text: "Quản lý" }))),
          h(
            "tbody",
            null,
            ...items.map((u) => {
              const isSelf = u.id === app.me.id;
              return h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: u.display_name || u.email }), h("div", { class: "table-sub", text: u.email })),
                h("td", null, statusSpan(u.role === "admin" ? { text: "Quản trị viên", cls: "status-ok" } : { text: "Thành viên", cls: "status-muted" })),
                h("td", null, statusSpan(u.status === "active" ? { text: "Hoạt động", cls: "status-ok" } : { text: "Tạm khóa", cls: "status-danger" })),
                h("td", { class: "num", text: `${u.playlist_count || 0} / ${u.favorite_count || 0}` }),
                h("td", { text: formatDate(u.created_at) }),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    !isSelf
                      ? h("button", {
                          class: "btn btn-sm",
                          type: "button",
                          onClick: async () => {
                            const nextRole = u.role === "admin" ? "user" : "admin";
                            if (!(await confirmDialog("Đổi vai trò", `Chuyển ${u.email} sang vai trò ${nextRole === "admin" ? "Quản trị viên" : "Thành viên"}?`, "Cập nhật"))) return;
                            try {
                              await patch(`admin/users/${u.id}`, { role: nextRole });
                              toast("Đã cập nhật vai trò người dùng", "ok");
                              load();
                            } catch (err) {
                              toast(err.message, "error");
                            }
                          },
                          text: u.role === "admin" ? "Gỡ Admin" : "Cấp Admin",
                        })
                      : h("span", { style: "font-size:12px;color:var(--ink-muted)", text: "Bạn" }),
                    !isSelf
                      ? h("button", {
                          class: `btn btn-sm ${u.status === "active" ? "btn-danger" : ""}`,
                          type: "button",
                          onClick: async () => {
                            const nextSt = u.status === "active" ? "suspended" : "active";
                            if (!(await confirmDialog("Đổi trạng thái", `${nextSt === "suspended" ? "Tạm khóa" : "Mở khóa"} tài khoản ${u.email}?`, "Xác nhận", nextSt === "suspended"))) return;
                            try {
                              await patch(`admin/users/${u.id}`, { status: nextSt });
                              toast("Đã cập nhật trạng thái tài khoản", "ok");
                              load();
                            } catch (err) {
                              toast(err.message, "error");
                            }
                          },
                          text: u.status === "active" ? "Khóa" : "Mở khóa",
                        })
                      : null
                  )
                )
              );
            })
          )
        )
      ),
      paginationBar(data.total, data.page, data.limit, (np) => { state.page = np; load(); })
    );
  };

  let t;
  searchIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { state.q = searchIn.value.trim(); state.page = 0; load(); }, 250); });
  roleSel.addEventListener("change", () => { state.role = roleSel.value; state.page = 0; load(); });
  statusSel.addEventListener("change", () => { state.status = statusSel.value; state.page = 0; load(); });

  body.replaceChildren(h("div", { class: "toolbar" }, h("div", { class: "search-wrap" }, icon("search"), searchIn), roleSel, statusSel), host);
  await load();
}

/* 9. AUDIT LOGS */
async function viewAudit({ body, actionSlot }) {
  actionSlot.replaceChildren();
  const state = { q: "", entity: "", page: 0, limit: 30 };
  const searchIn = h("input", { class: "input", type: "search", placeholder: "Tìm nội dung thao tác hoặc email..." });
  const entitySel = h(
    "select",
    { class: "select" },
    h("option", { value: "", text: "Mọi đối tượng" }),
    h("option", { value: "song", text: "Bài hát" }),
    h("option", { value: "artist", text: "Nghệ sĩ" }),
    h("option", { value: "album", text: "Album" }),
    h("option", { value: "genre", text: "Thể loại" }),
    h("option", { value: "source", text: "Nguồn nhạc" }),
    h("option", { value: "report", text: "Báo cáo bản quyền" }),
    h("option", { value: "user", text: "Người dùng" }),
    h("option", { value: "settings", text: "Cấu hình" })
  );
  const host = h("div", null, skeletonList(4));

  const load = async () => {
    const p = new URLSearchParams({ q: state.q, entity: state.entity, page: String(state.page), limit: String(state.limit) });
    const data = await get(`admin/audit?${p.toString()}`);
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Chưa có nhật ký hệ thống", "Mọi thao tác thêm, sửa, xóa và kiểm duyệt của quản trị viên sẽ được lưu tự động tại đây."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Thời gian" }), h("th", { text: "Người thực hiện" }), h("th", { text: "Nội dung" }), h("th", { text: "Đối tượng" }))),
          h(
            "tbody",
            null,
            ...items.map((l) =>
              h(
                "tr",
                null,
                h("td", { class: "mono", style: "white-space:nowrap;font-size:12px", text: formatDate(l.created_at) }),
                h("td", { text: l.actor_email || "system" }),
                h("td", null, h("div", { class: "table-primary", text: l.summary }), l.details ? h("div", { class: "table-sub", text: l.details }) : null),
                h("td", { class: "mono", style: "font-size:12px", text: `${l.entity_type} #${l.entity_id || "-"}` })
              )
            )
          )
        )
      ),
      paginationBar(data.total, data.page, data.limit, (np) => { state.page = np; load(); })
    );
  };

  let t;
  searchIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { state.q = searchIn.value.trim(); state.page = 0; load(); }, 250); });
  entitySel.addEventListener("change", () => { state.entity = entitySel.value; state.page = 0; load(); });

  body.replaceChildren(h("div", { class: "toolbar" }, h("div", { class: "search-wrap" }, icon("search"), searchIn), entitySel), host);
  await load();
}

/* 10. SYSTEM SETTINGS */
async function viewSettings({ body, actionSlot, app }) {
  actionSlot.replaceChildren();
  const data = await get("admin/settings");
  const m = data.map || {};

  const siteName = h("input", { class: "input", type: "text", required: true, value: m.site_name || "Music Hub" });
  const tagline = h("input", { class: "input", type: "text", value: m.site_tagline || "" });
  const notice = h("input", { class: "input", type: "text", value: m.site_notice || "", placeholder: "Để trống nếu không hiển thị thông báo đầu trang" });
  const contact = h("input", { class: "input", type: "email", value: m.contact_email || "", placeholder: "banquyen@domain.com" });
  const maxMb = h("input", { class: "input", type: "number", min: "1", max: "15", value: m.max_upload_mb || "15" });
  const pageSize = h("input", { class: "input", type: "number", min: "6", max: "50", value: m.default_page_size || "20" });
  const iosStore = h("input", { class: "input", type: "url", value: m.ios_store_url || "https://apps.apple.com/", placeholder: "https://apps.apple.com/..." });
  const androidStore = h("input", { class: "input", type: "url", value: m.android_store_url || "https://play.google.com/store", placeholder: "https://play.google.com/store/..." });
  const footerText = h("textarea", { class: "textarea" }, m.footer_text || "");
  const allowReg = h("input", { type: "checkbox", checked: m.allow_registration !== "0" });

  const form = h(
    "form",
    {
      class: "surface-card form-grid",
      style: "max-width:820px",
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await patch("admin/settings", {
            site_name: siteName.value.trim(),
            site_tagline: tagline.value.trim(),
            site_notice: notice.value.trim(),
            contact_email: contact.value.trim(),
            max_upload_mb: maxMb.value.trim(),
            default_page_size: pageSize.value.trim(),
            ios_store_url: iosStore.value.trim(),
            android_store_url: androidStore.value.trim(),
            footer_text: footerText.value.trim(),
            allow_registration: allowReg.checked ? "1" : "0",
          });
          await app.refreshConfig();
          toast("Đã lưu cấu hình hệ thống", "ok");
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    h("div", { class: "field" }, reqLabel("Tên nền tảng"), siteName),
    h("div", { class: "field" }, h("label", { text: "Khẩu hiệu (tagline)" }), tagline),
    h("div", { class: "field full" }, h("label", { text: "Thông báo ngắn đầu trang" }), notice),
    h("div", { class: "field" }, h("label", { text: "Email liên hệ" }), contact),
    h("div", { class: "field" }, h("label", { text: "Dung lượng tối đa mỗi tệp nhạc (1–15 MB)" }), maxMb),
    h("div", { class: "field" }, h("label", { text: "Liên kết App Store (iOS)" }), iosStore),
    h("div", { class: "field" }, h("label", { text: "Liên kết CH Play (Android)" }), androidStore),
    h("div", { class: "field" }, h("label", { text: "Số bài hát mỗi trang (6–50)" }), pageSize),
    h("div", { class: "field", style: "justify-content:flex-end" }, h("label", { class: "check-row" }, allowReg, "Cho phép người dùng tự đăng ký tài khoản mới")),
    h("div", { class: "field full" }, h("label", { text: "Nội dung chân trang" }), footerText),
    h("div", { class: "form-actions full" }, h("button", { class: "btn btn-primary", type: "submit", text: "Lưu cấu hình" }))
  );

  body.replaceChildren(form);
}
