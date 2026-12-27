import { get } from "./api.js";
import { createPlayer } from "./player.js";
import {
  clearAllDirty,
  closeModal,
  confirmDialog,
  h,
  hasUnsavedChanges,
  icon,
  openInstallModal,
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
const mobileBtn = document.getElementById("mobile-menu-btn");
const mobileDrawer = document.getElementById("mobile-drawer");
const mobileBackdrop = document.getElementById("mobile-drawer-backdrop");
const mobileClose = document.getElementById("mobile-drawer-close");
const mobileNavList = document.getElementById("mobile-nav-list");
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
  },
  player: null,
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
      accountBtn.textContent = "Tài khoản";
      accountBtn.href = "#/account";
      return;
    }
    if (app.me.role === "admin") {
      accountBtn.textContent = "Quản trị";
      accountBtn.href = "#/admin";
    } else {
      const shortName = (app.me.display_name || app.me.email.split("@")[0]).slice(0, 14);
      accountBtn.textContent = shortName;
      accountBtn.href = "#/account";
    }
  },
};

app.player = createPlayer(app);

// Keep playing highlight synced on track list rows
app.player.subscribe(() => {
  const curId = app.player.currentSong()?.id;
  document.querySelectorAll(".track-row[data-song-id]").forEach((row) => {
    row.classList.toggle("is-playing", Number(row.getAttribute("data-song-id")) === curId);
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

function closeDrawer() {
  mobileDrawer.hidden = true;
  mobileBackdrop.hidden = true;
  mobileBtn.setAttribute("aria-expanded", "false");
}

function openDrawer() {
  const links = [
    ["Trang chủ", "#/"],
    ["Khám phá bài hát", "#/explore"],
    ["Nghệ sĩ", "#/artists"],
    ["Album", "#/albums"],
    ["Thể loại", "#/genres"],
    null,
    ["Playlist", "#/playlists"],
    ["Yêu thích", "#/favorites"],
    ["Lịch sử nghe", "#/history"],
    ["Hàng đợi phát", "#/queue"],
    null,
    ["Tài khoản", "#/account"],
  ];
  if (app.me?.role === "admin") links.push(["Quản trị hệ thống", "#/admin"]);
  mobileNavList.replaceChildren(
    ...links.map((item) => {
      if (!item) return h("div", { class: "mobile-nav-divider" });
      return h("a", {
        href: item[1],
        class: location.pathname === (item[1].slice(1) || "/") ? "active" : "",
        onClick: closeDrawer,
        text: item[0],
      });
    })
  );
  mobileDrawer.hidden = false;
  mobileBackdrop.hidden = false;
  mobileBtn.setAttribute("aria-expanded", "true");
}

mobileBtn.replaceChildren(icon("menu"));
mobileClose.replaceChildren(icon("close"));
if (headerSearchBtn) {
  headerSearchBtn.replaceChildren(icon("search"));
  headerSearchBtn.onclick = () => openSearchOverlay(app);
}
headerChipsEl?.querySelector('[data-chip="home"]')?.addEventListener("click", (e) => {
  if (location.pathname === "/" && !location.search) {
    e.preventDefault();
    renderHome(mainEl, app);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});
mobileBtn.onclick = openDrawer;
mobileClose.onclick = closeDrawer;
mobileBackdrop.onclick = closeDrawer;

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

// Hash Router
async function route() {
  const pathPart = location.pathname || "/";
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
    await renderHome(mainEl, app);
  } else if (parts[0] === "explore" || parts[0] === "songs") {
    const g = queryParams.get("genre") || "";
    const s = queryParams.get("sort") || "";
    const chip =
      g === "Nhạc tổng hợp" ? "compilations" : g === "Nhạc Tết" ? "tet" : s === "newest" ? "newest" : "music";
    setActiveNav("explore", chip);
    await renderExplore(mainEl, app, queryParams);
  } else if (parts[0] === "artists" && parts[1]) {
    setActiveNav("artists", "music");
    await renderArtistDetail(mainEl, app, parts[1]);
  } else if (parts[0] === "artists") {
    setActiveNav("artists", "music");
    await renderArtists(mainEl, app);
  } else if (parts[0] === "albums" && parts[1]) {
    setActiveNav("albums", "music");
    await renderAlbumDetail(mainEl, app, parts[1]);
  } else if (parts[0] === "albums") {
    setActiveNav("albums", "music");
    await renderAlbums(mainEl, app);
  } else if (parts[0] === "genres") {
    setActiveNav("explore", "genres");
    await renderGenres(mainEl);
  } else if (parts[0] === "library" || (parts[0] === "playlists" && !parts[1])) {
    setActiveNav("library", "playlists");
    await renderPlaylists(mainEl, app);
  } else if (parts[0] === "playlists" && parts[1]) {
    setActiveNav("library", "playlists");
    await renderPlaylistDetail(mainEl, app, parts[1]);
  } else if (parts[0] === "favorites") {
    setActiveNav("library", "favorites");
    await renderFavorites(mainEl, app);
  } else if (parts[0] === "history") {
    setActiveNav("library", "history");
    await renderHistory(mainEl, app);
  } else if (parts[0] === "queue") {
    setActiveNav("library", "playlists");
    renderQueuePage(mainEl, app);
  } else if (parts[0] === "account") {
    setActiveNav("", "");
    await renderAccount(mainEl, app);
  } else if (parts[0] === "admin") {
    setActiveNav("", "");
    await renderAdmin(mainEl, app, parts[1] || "dashboard");
  } else {
    setActiveNav("home", "home");
    await renderHome(mainEl, app);
  }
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
  closeDrawer();
  await route();
  window.scrollTo({ top: 0 });
});

window.addEventListener("popstate", async () => {
  if (!(await confirmRouteChange())) {
    history.pushState(null, "", currentPath);
    return;
  }
  currentPath = location.pathname + location.search;
  closeDrawer();
  await route();
  window.scrollTo({ top: 0 });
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
})();;
