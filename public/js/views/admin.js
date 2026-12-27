import { emptyState, h, skeletonList } from "../ui.js";
import { viewAnalytics } from "./admin/analytics.js";
import { viewAlbums, viewArtists, viewGenres, viewSources } from "./admin/catalog.js";
import { viewDashboard } from "./admin/dashboard.js";
import { viewModeration } from "./admin/moderation.js";
import { ADMIN_SECTIONS } from "./admin/shared.js";
import { viewSongs } from "./admin/songs.js";
import { viewIngestion } from "./admin/ingestion.js";
import { viewAudit, viewSettings, viewUsers } from "./admin/system.js";

const VIEW_MAP = {
  dashboard: viewDashboard,
  analytics: viewAnalytics,
  songs: viewSongs,
  moderation: viewModeration,
  artists: viewArtists,
  albums: viewAlbums,
  genres: viewGenres,
  sources: viewSources,
  ingestion: viewIngestion,
  users: viewUsers,
  audit: viewAudit,
  settings: viewSettings,
};

let savedMobileTabScroll = 0;

export async function renderAdmin(container, app, section = "dashboard", opts = {}) {
  const isStale = typeof opts.isStale === "function" ? opts.isStale : () => false;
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

  const activeSec = ADMIN_SECTIONS.some(([id]) => id === section) ? section : "dashboard";
  const label = ADMIN_SECTIONS.find(([id]) => id === activeSec)?.[1] || "Tổng quan";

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
      ...ADMIN_SECTIONS.map(([id, text]) =>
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
    ...ADMIN_SECTIONS.map(([id, text]) =>
      h("a", {
        class: `btn btn-sm ${activeSec === id ? "btn-primary" : ""}`,
        href: `#/admin/${id}`,
        style: "text-decoration:none",
        text,
      })
    )
  );
  mobileTabs.addEventListener(
    "scroll",
    () => {
      savedMobileTabScroll = mobileTabs.scrollLeft;
    },
    { passive: true }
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
  mobileTabs.scrollLeft = savedMobileTabScroll;
  requestAnimationFrame(() => {
    const activeTab = mobileTabs.querySelector(".btn-primary");
    if (activeTab) {
      const target = activeTab.offsetLeft - (mobileTabs.clientWidth - activeTab.offsetWidth) / 2;
      mobileTabs.scrollLeft = Math.max(0, target);
      savedMobileTabScroll = mobileTabs.scrollLeft;
    }
  });

  try {
    await VIEW_MAP[activeSec]({ body, actionSlot, app, isStale });
  } catch (err) {
    if (isStale()) return;
    body.replaceChildren(emptyState("Không thể tải dữ liệu quản trị", err.message));
  }
}
