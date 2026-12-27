import { get } from "../../api.js";
import { formatBytes, formatDate, h, statusLabelReport } from "../../ui.js";
import { kpiCard } from "./shared.js";

export async function viewDashboard({ body, actionSlot }) {
  actionSlot.replaceChildren(
    h("a", { class: "btn btn-sm btn-primary", href: "#/admin/songs", text: "Quản lý nhạc" }),
    h("a", { class: "btn btn-sm", href: "#/admin/moderation", text: "Hàng đợi kiểm duyệt" })
  );

  const data = await get("admin/dashboard");
  const c = data.counts || {};
  const legacyAudio = Number(c.legacy_audio_songs || 0);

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
    h("h2", { style: "font-size:16px;margin-bottom:8px", text: "Chế độ lưu trữ không sử dụng R2" }),
    h("p", { style: "font-size:13px;color:var(--ink-secondary);line-height:1.6", text: "Bài hát mới sử dụng trình phát nhúng chính thức; ảnh bìa, ảnh nghệ sĩ và album sử dụng URL HTTPS. Không tải tệp media lên Cloudflare R2." }),
    legacyAudio ? h("p", { style: "font-size:13px;color:var(--danger,#b45309);margin-top:8px", text: `${legacyAudio} bản ghi âm thanh cũ vẫn được giữ trong D1 nhưng cần cập nhật sang liên kết YouTube để tiếp tục phát khi không có kho lưu trữ cũ.` }) : null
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
    h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Bài hát được thêm gần đây" }),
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
      : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Chưa có bài hát nào." })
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
