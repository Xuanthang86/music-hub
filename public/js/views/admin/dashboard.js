import { get } from "../../api.js";
import { formatBytes, formatDate, h } from "../../ui.js";
import { kpiCard } from "./shared.js";

export async function viewDashboard({ body, actionSlot }) {
  actionSlot.replaceChildren(
    h("a", { class: "btn btn-sm btn-primary", href: "#/admin/analytics", text: "Lượt truy cập" }),
    h("a", { class: "btn btn-sm", href: "#/admin/songs", text: "Quản lý nhạc" }),
    h("a", { class: "btn btn-sm", href: "#/admin/moderation", text: "Hàng đợi kiểm duyệt" })
  );

  const data = await get("admin/dashboard");
  const c = data.counts || {};
  const totalPlays = Number(c.total_plays || 0);
  const compactPlays =
    totalPlays >= 1e9
      ? `${(totalPlays / 1e9).toFixed(2).replace(".", ",")} tỷ`
      : totalPlays >= 1e6
        ? `${(totalPlays / 1e6).toFixed(1).replace(".", ",")} triệu`
        : totalPlays.toLocaleString("vi-VN");

  const kpis = h(
    "div",
    { class: "kpi-grid" },
    kpiCard("Bài hát công khai", `${c.published_songs || 0} / ${c.total_songs || 0}`, `${c.pending_songs || 0} bài đang chờ duyệt`),
    kpiCard(
      "Tổng lượt nghe",
      totalPlays.toLocaleString("vi-VN"),
      totalPlays >= 1e6
        ? `${compactPlays} lượt · ${c.ai_flagged_songs || 0} bài cảnh báo AI`
        : `${c.ai_flagged_songs || 0} bài có cảnh báo AI`
    ),
    kpiCard("Danh mục mở rộng", String((c.artists || 0) + (c.albums || 0)), `${c.artists || 0} nghệ sĩ · ${c.albums || 0} album · ${c.genres || 0} thể loại`),
    kpiCard("Người dùng", String(c.users || 0), `${c.admins || 0} quản trị viên`)
  );

  const visitCard = h(
    "div",
    { class: "surface-card", style: "margin-bottom:20px" },
    h(
      "div",
      { class: "visit-chart-head", style: "margin-bottom:12px" },
      h("h2", { style: "font-size:16px", text: "Thống kê lượt truy cập" }),
      h("a", { class: "btn btn-sm", href: "#/admin/analytics", text: "Xem chi tiết" })
    ),
    h(
      "div",
      { class: "visit-summary-grid" },
      kpiCard("Hôm nay", String(c.visits_today || 0), `${c.unique_visitors_today || 0} khách duy nhất`),
      kpiCard("7 ngày gần nhất", String(c.visits_7d || 0), `${c.unique_visitors_7d || 0} khách duy nhất`),
      kpiCard("Tổng lượt ghi nhận", String(c.total_visits || 0), "Dữ liệu thực tế từ lượt truy cập")
    )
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
    visitCard,
    h("div", { class: "dashboard-split" }, genreCard, recentCard),
    auditCard
  );
}
