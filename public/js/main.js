import { get, post } from "./api.js";
import { createPlayer } from "./player.js";
import {
  clearAllDirty,
  closeModal,
  confirmDialog,
  h,
  hasUnsavedChanges,
  icon,
  openInstallModal,
  toast,
} from "./ui.js";
import { closeSearchOverlay, openSearchOverlay } from "./search.js";
import { renderAdmin } from "./views/admin.js";
import { renderHome } from "./views/home.js";
import {
  renderAlbumDetail,
  renderAlbums,
  renderArtistDetail,
  renderArtists,
  renderExplore,
  renderGenres,
} from "./views/library.js";
import {
  renderAccount,
  renderFavorites,
  renderHistory,
  renderPlaylistDetail,
  renderPlaylists,
  renderQueuePage,
} from "./views/user.js";

const mainEl = document.getElementById("app-main");
const footerEl = document.getElementById("site-footer");
const noticeEl = document.getElementById("site-notice");
const accountBtn = document.getElementById("header-account-btn");
const installBtn = document.getElementById("install-pwa-btn");
const headerSearchBtn = document.getElementById("header-search-btn");
const headerChipsEl = document.getElementById("header-chips");

const app = {
  me: null,
  favoriteIds: new Set(),
  config: {
    site_name: "Music Hub",
    site_tagline: "Nghe nhạc trực tuyến, không quảng cáo",
    site_notice: "",
    allow_registration: true,
    max_upload_mb: 15,
    default_page_size: 20,
    contact_email: "",
    ios_store_url: "https://apps.apple.com/",
    android_store_url: "https://play.google.com/store",
    google_client_id: "",
    footer_text: "Music Hub - Không gian nghe nhạc trực tuyến dành cho mọi thiết bị.",
    logo_url: "/assets/logo-music-hub.png?v=39",
    is_custom_logo: false,
  },
  player: null,
  routeSeq: 0,
  applySiteLogo(url, altText) {
    const safeLogo =
      typeof url === "string" && url.startsWith("/") && !url.startsWith("//")
        ? url
        : "/assets/logo-music-hub.png?v=39";
    ["brand-logo-img", "splash-logo-img", "footer-logo-img"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        if (el.getAttribute("src") !== safeLogo) el.setAttribute("src", safeLogo);
        if (altText) el.setAttribute("alt", altText);
      }
    });
    const brandLink = document.getElementById("brand-link");
    if (brandLink && altText) brandLink.setAttribute("aria-label", altText);
  },
  async refreshConfig() {
    try {
      const cfg = await get("config");
      app.config = { ...app.config, ...cfg };
      document.title = app.config.site_name;
      const brandTextEl = document.getElementById("brand-text");
      if (brandTextEl) brandTextEl.textContent = app.config.site_name;
      document.getElementById("footer-brand-name").textContent = app.config.site_name;
      document.getElementById("footer-copy-name").textContent = app.config.site_name;
      document.getElementById("footer-text").textContent = app.config.footer_text;
      app.applySiteLogo(app.config.logo_url, app.config.site_name);
      if (app.config.site_notice) {
        noticeEl.textContent = app.config.site_notice;
        noticeEl.hidden = false;
      } else {
        noticeEl.hidden = true;
      }
      const contactEl = document.getElementById("footer-contact");
      if (app.config.contact_email) {
        contactEl.textContent = `Liên hệ: ${app.config.contact_email}`;
        contactEl.hidden = false;
      } else {
        contactEl.hidden = true;
      }
    } catch {
      // keep defaults
    }
  },
  async refreshUser() {
    try {
      app.me = await get("me");
      if (app.me) {
        const ids = await get("favorites/ids").catch(() => []);
        app.favoriteIds = new Set(Array.isArray(ids) ? ids : []);
      } else {
        app.favoriteIds.clear();
      }
    } catch {
      app.me = null;
      app.favoriteIds.clear();
    }
    app.updateHeaderAccount();
  },
  updateHeaderAccount() {
    if (!app.me) {
      accountBtn.classList.remove("is-avatar");
      accountBtn.textContent = "Đăng nhập";
      accountBtn.href = "#/account";
      accountBtn.setAttribute("aria-label", "Đăng nhập");
      accountBtn.title = "Đăng nhập";
      accountBtn.onclick = null;
      return;
    }
    const accountLabel = app.me.email || app.me.display_name || "Tài khoản";
    const initial = accountLabel.trim().charAt(0).toUpperCase() || "U";
    accountBtn.classList.add("is-avatar");
    accountBtn.textContent = initial;
    accountBtn.href = "#/account";
    accountBtn.setAttribute("aria-label", "Mở menu tài khoản");
    accountBtn.title = accountLabel;
    accountBtn.onclick = (e) => {
      e.preventDefault();
      openAccountMenu();
    };
  },
};

function openAccountMenu() {
  if (!app.me) {
    location.hash = "#/account";
    return;
  }
  const root = document.getElementById("sheet-root");
  const close = () => {
    root.hidden = true;
    root.replaceChildren();
  };
  const accountLabel = app.me.email || app.me.display_name || "Thành viên";
  const initial = accountLabel.trim().charAt(0).toUpperCase() || "U";

  const makeLink = (iconName, label, href) =>
    h(
      "a",
      {
        class: "account-menu-item",
        href,
        onClick: (e) => {
          e.preventDefault();
          close();
          navigateTo(href);
        },
      },
      h("span", { class: "account-menu-ico", "aria-hidden": "true" }, icon(iconName)),
      h("span", { text: label })
    );

  const items = [
    h(
      "div",
      { class: "account-menu-user" },
      h("div", { class: "account-menu-avatar", text: initial }),
      h(
        "div",
        { class: "account-menu-user-info" },
        h("div", { class: "account-menu-name", text: accountLabel }),
        h("div", { class: "account-menu-email", text: app.me.role === "admin" ? "Quản trị viên" : "Thành viên" })
      )
    ),
    h("div", { class: "account-menu-divider" }),
    makeLink("list", "Playlist", "#/playlists"),
    makeLink("heart", "Yêu thích", "#/favorites"),
    makeLink("clock", "Đã nghe", "#/history"),
    makeLink("queue", "Hàng đợi phát", "#/queue"),
    h("div", { class: "account-menu-divider" }),
    makeLink("sliders", "Tài khoản và mật khẩu", "#/account"),
    app.me.role === "admin" ? makeLink("sliders", "Quản trị hệ thống", "#/admin") : null,
    h("div", { class: "account-menu-divider" }),
    h(
      "button",
      {
        class: "account-menu-item is-danger",
        type: "button",
        onClick: async () => {
          close();
          try {
            await post("logout");
            app.me = null;
            app.favoriteIds.clear();
            app.updateHeaderAccount();
            toast("Đã đăng xuất");
            if (location.pathname.startsWith("/admin")) location.hash = "#/";
            else await route();
          } catch (err) {
            toast(err.message, "error");
          }
        },
      },
      h("span", { class: "account-menu-ico", "aria-hidden": "true" }, icon("close")),
      h("span", { text: "Đăng xuất" })
    ),
  ].filter(Boolean);

  const panel = h(
    "div",
    { class: "sheet-panel account-menu-panel", role: "dialog", "aria-modal": "true", "aria-label": "Menu tài khoản" },
    h(
      "div",
      { class: "sheet-head" },
      h("h2", { class: "modal-title", text: "Tài khoản" }),
      h("button", { class: "icon-btn", type: "button", "aria-label": "Đóng", onClick: close }, icon("close"))
    ),
    h("div", { class: "sheet-body account-menu-body" }, ...items)
  );

  root.replaceChildren(panel);
  root.hidden = false;
  root.onclick = (ev) => {
    if (ev.target === root) close();
  };
}

app.player = createPlayer(app);

// Keep playing highlight synced on track list rows
app.player.subscribe(() => {
  const curId = app.player.currentSong()?.id;
  document.querySelectorAll(".track-row[data-song-id]").forEach((row, idx) => {
    const active = Number(row.getAttribute("data-song-id")) === curId;
    row.classList.toggle("is-playing", active);
    const idxBtn = row.querySelector(".track-index-btn");
    if (idxBtn) {
      idxBtn.classList.toggle("is-playing", active);
      const savedIdx = idxBtn.getAttribute("data-index") || String(idx + 1);
      if (!idxBtn.getAttribute("data-index")) idxBtn.setAttribute("data-index", savedIdx);
      idxBtn.replaceChildren(active ? icon("play", true) : h("span", { class: "tnum", text: savedIdx }));
    }
  });
});

function setActiveNav(key, chipKey = "") {
  document.querySelectorAll(".primary-nav a[data-nav]").forEach((a) => {
    a.classList.toggle("active", a.dataset.nav === key);
  });
  if (headerChipsEl) {
    headerChipsEl.querySelectorAll(".header-chip[data-chip]").forEach((a) => {
      a.classList.toggle("is-active", a.dataset.chip === chipKey);
    });
  }
}

if (headerSearchBtn) {
  headerSearchBtn.replaceChildren(icon("search"));
  headerSearchBtn.onclick = () => openSearchOverlay(app);
}
headerChipsEl?.querySelector('[data-chip="home"]')?.addEventListener("click", (e) => {
  if (location.pathname === "/" && !location.search) {
    e.preventDefault();
    const seq = ++app.routeSeq;
    setActiveNav("home", "home");
    renderHome(mainEl, app, { isStale: () => seq !== app.routeSeq });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

const chipMoreBtn = document.getElementById("chip-more-btn");
if (chipMoreBtn) {
  chipMoreBtn.onclick = () => {
    const root = document.getElementById("sheet-root");
    const close = () => {
      root.hidden = true;
      root.replaceChildren();
    };
    const items = [
      ["Nhạc trẻ", "#/explore?genre=Nh%E1%BA%A1c%20tr%E1%BA%BB"],
      ["Hot trend", "#/explore?genre=Hot%20trend"],
      ["Thành Đô", "#/explore?genre=Th%C3%A0nh%20%C4%90%C3%B4"],
      ["Nhạc Tết", "#/explore?genre=Nh%E1%BA%A1c%20T%E1%BA%BFt"],
      ["Nhạc tổng hợp", "#/explore?genre=Nh%E1%BA%A1c%20t%E1%BB%95ng%20h%E1%BB%A3p"],
      ["Mới nhất", "#/explore?sort=newest"],
      ["Thể loại", "#/genres"],
      ["Album", "#/albums"],
      ["Playlist", "#/playlists"],
      ["Yêu thích", "#/favorites"],
      ["Lịch sử nghe", "#/history"],
    ];
    const grid = h(
      "div",
      { class: "more-menu-grid" },
      ...items.map(([label, href]) =>
        h("a", {
          class: "more-menu-item",
          href,
          text: label,
          onClick: (e) => {
            e.preventDefault();
            close();
            navigateTo(href);
          },
        })
      )
    );
    const panel = h(
      "div",
      { class: "sheet-panel", role: "dialog", "aria-modal": "true", "aria-label": "Thêm mục điều hướng" },
      h(
        "div",
        { class: "sheet-head" },
        h("h2", { class: "modal-title", text: "Khám phá thêm" }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Đóng", onClick: close }, icon("close"))
      ),
      h("div", { class: "sheet-body" }, grid)
    );
    root.replaceChildren(panel);
    root.hidden = false;
    root.onclick = (ev) => {
      if (ev.target === root) close();
    };
  };
}

document.getElementById("footer-year").textContent = String(new Date().getFullYear());

// PWA install prompt & App Store / CH Play install dialog
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
});
installBtn.onclick = () => {
  openInstallModal(
    app,
    () => deferredPrompt,
    () => {
      deferredPrompt = null;
    }
  );
};

let lastTrackedKey = "";
let lastTrackedAt = 0;
function trackVisit(pathPart, search) {
  const clean = (pathPart || "/").replace(/\/+/g, "/");
  if (clean.startsWith("/admin")) return;
  const key = `${clean}${search || ""}`;
  const now = Date.now();
  if (key === lastTrackedKey && now - lastTrackedAt < 2000) return;
  lastTrackedKey = key;
  lastTrackedAt = now;
  fetch("/api/analytics/visit", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      path: clean,
      search: search || "",
      referrer: document.referrer || "",
    }),
    keepalive: true,
  }).catch(() => {});
}

// Hash Router
async function route() {
  const seq = ++app.routeSeq;
  const isStale = () => seq !== app.routeSeq;
  const navOpts = { isStale };

  const pathPart = location.pathname || "/";
  const searchPart = location.search || "";
  const clean = pathPart.replace(/^\/+|\/+$/g, "");
  const queryParams = new URLSearchParams(location.search);
  const parts = clean ? clean.split("/") : [];

  const isAdmin = parts[0] === "admin";
  mainEl.classList.toggle("is-admin", isAdmin);
  footerEl.classList.toggle("is-hidden", isAdmin);
  headerChipsEl?.classList.toggle("is-hidden", isAdmin);
  closeSearchOverlay();

  if (parts.length === 0) {
    setActiveNav("home", "home");
    await renderHome(mainEl, app, navOpts);
  } else if (parts[0] === "explore" || parts[0] === "songs") {
    const g = queryParams.get("genre") || "";
    const s = queryParams.get("sort") || "";
    const src = queryParams.get("source") || "";
    const chip =
      src === "audio" ? "audio" : g === "Nhạc tổng hợp" ? "podcast" : s === "newest" ? "live" : g ? "more" : "music";
    setActiveNav("explore", chip);
    await renderExplore(mainEl, app, queryParams, navOpts);
  } else if (parts[0] === "artists" && parts[1]) {
    setActiveNav("artists", "subscriptions");
    await renderArtistDetail(mainEl, app, parts[1]);
  } else if (parts[0] === "artists") {
    setActiveNav("artists", "subscriptions");
    await renderArtists(mainEl, app);
  } else if (parts[0] === "albums" && parts[1]) {
    setActiveNav("albums", "more");
    await renderAlbumDetail(mainEl, app, parts[1]);
  } else if (parts[0] === "albums") {
    setActiveNav("albums", "more");
    await renderAlbums(mainEl, app);
  } else if (parts[0] === "genres") {
    setActiveNav("explore", "more");
    await renderGenres(mainEl);
  } else if (parts[0] === "library" || (parts[0] === "playlists" && !parts[1])) {
    setActiveNav("library", "more");
    await renderPlaylists(mainEl, app);
  } else if (parts[0] === "playlists" && parts[1]) {
    setActiveNav("library", "more");
    await renderPlaylistDetail(mainEl, app, parts[1]);
  } else if (parts[0] === "favorites") {
    setActiveNav("library", "more");
    await renderFavorites(mainEl, app);
  } else if (parts[0] === "history") {
    setActiveNav("library", "more");
    await renderHistory(mainEl, app);
  } else if (parts[0] === "queue") {
    setActiveNav("library", "more");
    renderQueuePage(mainEl, app);
  } else if (parts[0] === "account") {
    setActiveNav("", "");
    await renderAccount(mainEl, app);
  } else if (parts[0] === "admin") {
    setActiveNav("", "");
    await renderAdmin(mainEl, app, parts[1] || "dashboard", navOpts);
  } else {
    setActiveNav("home", "home");
    await renderHome(mainEl, app, navOpts);
  }
  const committed = !isStale();
  if (committed && !isAdmin) trackVisit(pathPart, searchPart);
  return committed;
}

let currentPath = location.pathname + location.search;

async function confirmRouteChange() {
  if (!hasUnsavedChanges()) return true;
  const ok = await confirmDialog(
    "Chưa lưu thay đổi",
    "Bạn có dữ liệu đang chỉnh sửa chưa được lưu. Bạn có chắc muốn rời khỏi trang này?",
    "Rời trang",
    true,
    "Ở lại"
  );
  if (!ok) return false;
  clearAllDirty();
  closeModal();
  return true;
}

async function navigateTo(target) {
  const nextPath = String(target || "/").startsWith("#/")
    ? String(target).slice(1)
    : String(target || "/");
  if (!(await confirmRouteChange())) {
    history.replaceState(null, "", currentPath);
    return;
  }
  if (nextPath !== location.pathname + location.search) {
    history.pushState(null, "", nextPath);
  }
  currentPath = location.pathname + location.search;
  const committed = await route();
  if (committed) window.scrollTo({ top: 0 });
}

// Normalize old #/ links into clean path URLs without breaking saved bookmarks.
window.addEventListener("hashchange", async () => {
  const legacyHash = location.hash;
  if (!legacyHash.startsWith("#/")) return;
  const nextPath = legacyHash.slice(1);
  if (!(await confirmRouteChange())) {
    history.replaceState(null, "", currentPath);
    return;
  }
  history.replaceState(null, "", nextPath);
  currentPath = location.pathname + location.search;
  const committed = await route();
  if (committed) window.scrollTo({ top: 0 });
});

window.addEventListener("popstate", async () => {
  if (!(await confirmRouteChange())) {
    history.pushState(null, "", currentPath);
    return;
  }
  currentPath = location.pathname + location.search;
  const committed = await route();
  if (committed) window.scrollTo({ top: 0 });
});

// Space key toggles play/pause when not typing in inputs
window.addEventListener("keydown", (e) => {
  const tag = (e.target?.tagName || "").toLowerCase();
  if (e.code === "Space" && !["input", "textarea", "select", "button", "a"].includes(tag)) {
    e.preventDefault();
    app.player.togglePlay();
  }
});

// Register Service Worker
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

// Initial boot
(async () => {
  const splashEl = document.getElementById("app-splash");
  const bootStart = performance.now();
  let splashClosed = false;
  const hideSplash = () => {
    if (splashClosed || !splashEl) return;
    splashClosed = true;
    const elapsed = performance.now() - bootStart;
    const delay = Math.max(0, 450 - elapsed);
    setTimeout(() => {
      splashEl.classList.add("is-hidden");
      setTimeout(() => splashEl.remove(), 300);
    }, delay);
  };
  const fallbackTimer = setTimeout(hideSplash, 4000);

  try {
    await Promise.all([app.refreshConfig(), app.refreshUser()]);
    // Normalize legacy hash URLs and preserve shared playlist links.
    const legacyHash = location.hash;
    if (legacyHash.startsWith("#/")) {
      history.replaceState(null, "", legacyHash.slice(1));
    } else {
      const plParam = new URLSearchParams(location.search).get("pl");
      if (plParam && /^\d+$/.test(plParam) && location.pathname === "/") {
        history.replaceState(null, "", `/playlists/${plParam}`);
      }
    }
    currentPath = location.pathname + location.search;
    await route();
  } finally {
    clearTimeout(fallbackTimer);
    hideSplash();
  }
})();
