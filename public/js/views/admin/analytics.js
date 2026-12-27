import { get } from "../../api.js";
import { emptyState, h, skeletonList } from "../../ui.js";
import { kpiCard } from "./shared.js";

const PAGE_LABELS = {
  "/": "Trang chủ",
  "/explore": "Khám phá",
  "/explore?source=audio": "Phát nền",
  "/artists": "Nghệ sĩ",
  "/albums": "Album",
  "/genres": "Thể loại",
  "/library": "Thư viện",
  "/playlists": "Playlist",
  "/favorites": "Yêu thích",
  "/history": "Lịch sử nghe",
  "/queue": "Hàng đợi phát",
  "/account": "Tài khoản",
};

const DEVICE_LABELS = {
  mobile: "Điện thoại",
  tablet: "Máy tính bảng",
  desktop: "Máy tính",
};

function labelForPath(p) {
  if (PAGE_LABELS[p]) return PAGE_LABELS[p];
  if (p.startsWith("/artists/")) return "Chi tiết nghệ sĩ";
  if (p.startsWith("/albums/")) return "Chi tiết album";
  if (p.startsWith("/playlists/")) return "Chi tiết playlist";
  if (p.startsWith("/songs/")) return "Chi tiết bài hát";
  return p;
}

function shortDate(dateStr) {
  const parts = String(dateStr || "").split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

export async function viewAnalytics({ body, actionSlot }) {
  let activeDays = 14;
  let loadSeq = 0;

  const contentHost = h("div", null, skeletonList(4));

  const renderRangeButtons = () => {
    const pills = h(
      "div",
      { class: "range-pills", role: "group", "aria-label": "Khoảng thời gian thống kê" },
      ...[7, 14, 30].map((d) =>
        h("button", {
          type: "button",
          class: `btn btn-sm ${activeDays === d ? "btn-primary" : ""}`,
          text: `${d} ngày`,
          onClick: () => {
            if (activeDays === d) return;
            activeDays = d;
            renderRangeButtons();
            load();
          },
        })
      ),
      h("button", {
        type: "button",
        class: "btn btn-sm",
        text: "Làm mới",
        onClick: () => load(),
      })
    );
    actionSlot.replaceChildren(pills);
  };

  const load = async () => {
    const mySeq = ++loadSeq;
    contentHost.replaceChildren(skeletonList(4));
    try {
      const data = await get(`admin/analytics?days=${activeDays}`);
      if (mySeq !== loadSeq) return;

      const today = data.today || {};
      const last7 = data.last_7_days || {};
      const range = data.range || {};

      const kpis = h(
        "div",
        { class: "kpi-grid" },
        kpiCard(
          "Lượt truy cập hôm nay",
          String(today.visits || 0),
          `${today.unique_visitors || 0} khách duy nhất`
        ),
        kpiCard(
          "7 ngày gần nhất",
          String(last7.visits || 0),
          `${last7.unique_visitors || 0} khách duy nhất`
        ),
        kpiCard(
          `Trong ${data.days || activeDays} ngày`,
          String(range.visits || 0),
          `${range.unique_visitors || 0} khách · ${range.logged_in_visits || 0} lượt đã đăng nhập`
        ),
        kpiCard(
          "Tổng lượt ghi nhận",
          String(data.total_visits || 0),
          "Lưu tối đa 90 ngày gần nhất"
        )
      );

      const daily = data.daily || [];
      const maxDaily = Math.max(1, ...daily.map((d) => d.visits || 0));
      const labelStep = daily.length > 20 ? 3 : daily.length > 10 ? 2 : 1;

      const chartCard = h(
        "div",
        { class: "surface-card", style: "margin-bottom:20px" },
        h(
          "div",
          { class: "visit-chart-head" },
          h("h2", { style: "font-size:16px", text: `Lượt truy cập ${data.days || activeDays} ngày qua` }),
          h("span", {
            style: "font-size:12px;color:var(--ink-muted)",
            text: `${shortDate(data.start_date)} – ${shortDate(data.today_date)}`,
          })
        ),
        range.visits > 0
          ? h(
              "div",
              { class: "visit-chart-wrap" },
              h(
                "div",
                { class: "visit-chart", role: "img", "aria-label": "Biểu đồ lượt truy cập theo ngày" },
                ...daily.map((d, idx) => {
                  const pct = d.visits > 0 ? Math.max(4, Math.round((d.visits / maxDaily) * 100)) : 0;
                  const showLabel = idx % labelStep === 0 || idx === daily.length - 1;
                  return h(
                    "div",
                    {
                      class: "visit-bar-col",
                      title: `${shortDate(d.date)}: ${d.visits} lượt truy cập · ${d.unique_visitors} khách`,
                    },
                    h("span", { class: "visit-bar-val", text: d.visits > 0 ? String(d.visits) : "" }),
                    h(
                      "div",
                      { class: "visit-bar-track" },
                      h("div", {
                        class: `visit-bar-fill ${d.visits > 0 ? "" : "is-empty"}`,
                        style: `height:${pct}%`,
                      })
                    ),
                    h("span", {
                      class: "visit-bar-label",
                      text: showLabel ? shortDate(d.date) : "",
                    })
                  );
                })
              )
            )
          : h("p", {
              style: "font-size:13px;color:var(--ink-muted);padding:18px 0",
              text: "Chưa có lượt truy cập nào trong khoảng thời gian này. Số liệu sẽ tự động cập nhật khi có người truy cập trang nghe nhạc.",
            })
      );

      const topPages = data.top_pages || [];
      const pagesCard = h(
        "div",
        { class: "surface-card" },
        h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Trang được xem nhiều nhất" }),
        topPages.length
          ? h(
              "div",
              { class: "table-wrap", style: "border:0;border-radius:0" },
              h(
                "table",
                { class: "data-table" },
                h(
                  "thead",
                  null,
                  h(
                    "tr",
                    null,
                    h("th", { text: "Trang" }),
                    h("th", { class: "num", text: "Lượt" }),
                    h("th", { class: "num", text: "Khách" })
                  )
                ),
                h(
                  "tbody",
                  null,
                  ...topPages.map((p) =>
                    h(
                      "tr",
                      null,
                      h(
                        "td",
                        null,
                        h("div", { class: "table-primary", text: labelForPath(p.path) }),
                        h("div", { class: "table-sub mono", text: p.path })
                      ),
                      h("td", { class: "num mono", text: String(p.visits) }),
                      h("td", { class: "num mono", text: String(p.unique_visitors) })
                    )
                  )
                )
              )
            )
          : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Chưa có dữ liệu trang được xem." })
      );

      const devices = data.devices || [];
      const referrers = data.referrers || [];
      const totalDev = Math.max(1, devices.reduce((sum, x) => sum + (x.visits || 0), 0));
      const totalRef = Math.max(1, referrers.reduce((sum, x) => sum + (x.visits || 0), 0));

      const breakdownCard = h(
        "div",
        { class: "surface-card" },
        h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Thiết bị truy cập" }),
        devices.length
          ? h(
              "div",
              { style: "margin-bottom:20px" },
              ...devices.map((d) => {
                const pct = Math.round(((d.visits || 0) / totalDev) * 100);
                return h(
                  "div",
                  { class: "bar-row" },
                  h("span", { text: DEVICE_LABELS[d.device_type] || d.device_type }),
                  h(
                    "div",
                    { class: "bar-track" },
                    h("div", { class: "bar-fill", style: `width:${pct}%` })
                  ),
                  h("span", {
                    class: "mono",
                    style: "text-align:right;color:var(--ink-muted)",
                    text: `${pct}%`,
                  })
                );
              })
            )
          : h("p", {
              style: "font-size:13px;color:var(--ink-muted);margin-bottom:20px",
              text: "Chưa có dữ liệu thiết bị.",
            }),
        h("h2", { style: "font-size:16px;margin-bottom:12px", text: "Nguồn truy cập" }),
        referrers.length
          ? h(
              "div",
              null,
              ...referrers.map((r) => {
                const pct = Math.round(((r.visits || 0) / totalRef) * 100);
                return h(
                  "div",
                  { class: "bar-row" },
                  h("span", {
                    style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
                    title: r.host,
                    text: r.host,
                  }),
                  h(
                    "div",
                    { class: "bar-track" },
                    h("div", { class: "bar-fill", style: `width:${pct}%` })
                  ),
                  h("span", {
                    class: "mono",
                    style: "text-align:right;color:var(--ink-muted)",
                    text: String(r.visits),
                  })
                );
              })
            )
          : h("p", { style: "font-size:13px;color:var(--ink-muted)", text: "Chưa có dữ liệu nguồn truy cập." })
      );

      contentHost.replaceChildren(
        kpis,
        chartCard,
        h("div", { class: "dashboard-split" }, pagesCard, breakdownCard)
      );
    } catch (err) {
      if (mySeq !== loadSeq) return;
      contentHost.replaceChildren(emptyState("Không thể tải thống kê lượt truy cập", err.message));
    }
  };

  renderRangeButtons();
  body.replaceChildren(contentHost);
  await load();
}
