import { get, post } from "../api.js";
import { openSearchOverlay } from "../search.js";
import {
  artworkUrl,
  emptyState,
  formatDuration,
  h,
  icon,
  metaTags,
  openAddToPlaylistModal,
  openModal,
  safeImg,
  safeUrl,
  skeletonList,
  toast,
} from "../ui.js";

export function renderTrackRow(song, list, index, app, opts = {}) {
  const isPlaying = app.player.currentSong()?.id === song.id;
  const isFav = app.favoriteIds.has(song.id);
  const hideArt = Boolean(opts.hideArt);
  const playOpts = opts.background
    ? { background: true, openWatch: false }
    : { openWatch: Boolean(opts.openWatch) };
  const playSong = () => app.player.playList(list, index, playOpts);
  const isLongMix =
    song.genre === "Nhạc tổng hợp" || String(song.genre_tags || "").includes("Nhạc tổng hợp");

  const leadEl = hideArt
    ? h(
        "button",
        {
          class: `track-index-btn ${isPlaying ? "is-playing" : ""}`,
          type: "button",
          "data-index": String(index + 1),
          "aria-label": `Phát ${song.title}`,
          onClick: (ev) => {
            ev.stopPropagation();
            playSong();
          },
        },
        isPlaying ? icon("play", true) : h("span", { class: "tnum", text: String(index + 1) })
      )
    : h(
        "button",
        {
          class: "track-art",
          type: "button",
          "aria-label": `Phát ${song.title}`,
          onClick: (ev) => {
            ev.stopPropagation();
            playSong();
          },
        },
        safeImg(artworkUrl(song), song.title)
      );

  const titleBtn = h("button", {
    class: "track-title-btn",
    type: "button",
    text: song.title,
    onClick: (ev) => {
      ev.stopPropagation();
      if (hideArt) playSong();
      else openSongDetailModal(song.id, list, index, app);
    },
  });

  const tagParts = [];
  const genreTags = String(song.genre_tags || song.genre || "").split(" · ").filter(Boolean);
  if (hideArt) {
    tagParts.push(...genreTags.slice(0, 3));
    if (isLongMix && !genreTags.includes("Nhạc tổng hợp")) tagParts.push("List dài");
  } else {
    tagParts.push(...genreTags);
    if (song.source_type === "youtube") tagParts.push("YouTube");
    else tagParts.push("Phát nền");
    if (song.license && song.source_type !== "youtube") tagParts.push(song.license);
  }
  if (song.duration > 0) tagParts.push(formatDuration(song.duration));
  if (opts.extraMeta) tagParts.push(opts.extraMeta);

  const favBtn = h(
    "button",
    {
      class: `icon-btn ${isFav ? "is-active" : ""}`,
      type: "button",
      "aria-label": isFav ? "Bỏ yêu thích" : "Yêu thích",
      title: isFav ? "Bỏ yêu thích" : "Yêu thích",
      onClick: async () => {
        if (!app.me) {
          toast("Đăng nhập để lưu bài hát yêu thích", "error");
          location.hash = "#/account";
          return;
        }
        try {
          const res = await post(`favorites/${song.id}`);
          if (res.favorited) app.favoriteIds.add(song.id);
          else app.favoriteIds.delete(song.id);
          favBtn.classList.toggle("is-active", Boolean(res.favorited));
          favBtn.replaceChildren(icon("heart", Boolean(res.favorited)));
          toast(res.favorited ? "Đã thêm vào Yêu thích" : "Đã bỏ khỏi Yêu thích");
          if (opts.onFavoriteChange) opts.onFavoriteChange(song, Boolean(res.favorited));
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    icon("heart", isFav)
  );

  const actions = h(
    "div",
    { class: "track-actions" },
    h(
      "button",
      {
        class: "icon-btn",
        type: "button",
        "aria-label": "Phát",
        title: "Phát bài này",
        onClick: playSong,
      },
      icon("play", isPlaying)
    ),
    favBtn,
    h(
      "button",
      {
        class: "icon-btn hide-xs",
        type: "button",
        "aria-label": "Thêm vào playlist",
        title: "Thêm vào playlist",
        onClick: () => openAddToPlaylistModal(song, app),
      },
      icon("plus")
    ),
    h(
      "button",
      {
        class: "icon-btn",
        type: "button",
        "aria-label": "Tùy chọn bài hát",
        title: "Chi tiết & tùy chọn",
        onClick: () => openSongDetailModal(song.id, list, index, app),
      },
      icon("more")
    )
  );

  return h(
    "div",
    {
      class: `track-row ${hideArt ? "is-no-art" : ""} ${isPlaying ? "is-playing" : ""}`,
      "data-song-id": String(song.id),
    },
    leadEl,
    h(
      "div",
      {
        class: "track-main",
        onClick: hideArt ? playSong : null,
      },
      titleBtn,
      song.artist ? h("div", { class: "track-artist", text: song.artist }) : null,
      tagParts.length ? h("div", { class: "track-meta track-meta-tags" }, metaTags(tagParts)) : null
    ),
    actions
  );
}

export function openSongDetailModal(songId, list, index, app) {
  const wrap = h("div", null, skeletonList(3));
  openModal("Chi tiết bài hát", wrap, { wide: true });
  get(`songs/${songId}`)
    .then(({ song, related }) => {
      const licHref = safeUrl(song.license_url);
      const srcHref = safeUrl(song.source_url);
      const actionMenu = h(
        "details",
        { class: "song-action-menu" },
        h("summary", null, "Tùy chọn phát"),
        h(
          "div",
          { class: "song-action-list" },
          h("button", { class: "song-action-item is-primary", type: "button", onClick: () => { actionMenu.open = false; app.player.playList(list || [song], index ?? 0); }, text: "Phát ngay" }),
          h("button", { class: "song-action-item", type: "button", onClick: () => { actionMenu.open = false; app.player.addNext(song); }, text: "Phát tiếp theo" }),
          h("button", { class: "song-action-item", type: "button", onClick: () => { actionMenu.open = false; app.player.addToQueue(song); }, text: "Thêm vào hàng đợi" }),
          h("button", { class: "song-action-item", type: "button", onClick: () => { actionMenu.open = false; openAddToPlaylistModal(song, app); }, text: "Lưu playlist" })
        )
      );
      wrap.replaceChildren(
        ...[
          h(
            "div",
            { style: "display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start;margin-bottom:18px" },
            h(
              "div",
              { style: "width:116px;height:116px;border-radius:12px;overflow:hidden;border:1px solid var(--line);flex-shrink:0" },
              safeImg(artworkUrl(song), song.title)
            ),
            h(
              "div",
              { style: "flex:1;min-width:200px;display:flex;flex-direction:column;gap:8px" },
              h("h3", { style: "font-size:22px", text: song.title }),
              song.artist ? h("div", { class: "track-artist", text: song.artist }) : null,
              h("div", { class: "track-meta track-meta-tags" }, metaTags([
                song.album_title || null,
                ...(String(song.genre_tags || song.genre || "").split(" · ").filter(Boolean)),
                song.source_type === "youtube" ? "YouTube" : "Phát nền (Audio)",
                song.duration > 0 ? formatDuration(song.duration) : null,
                `${song.play_count || 0} lượt nghe`,
              ])),
              song.description
                ? h("p", { style: "font-size:14px;color:var(--ink-secondary);line-height:1.6", text: song.description })
                : null,
              actionMenu
            )
          ),
          h(
            "div",
            { class: "surface-card", style: "margin-bottom:16px" },
            h("div", { style: "font-weight:600;margin-bottom:8px;font-size:14px", text: "Thông tin bản quyền & nguồn gốc" }),
            h("p", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:6px", text: `Ghi công: ${song.attribution || "—"}` }),
            h("p", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:6px", text: `Khai báo AI: ${song.ai_declaration || "—"}` }),
            h(
              "div",
              { class: "song-meta-links" },
              licHref ? h("a", { href: licHref, target: "_blank", rel: "noopener noreferrer", text: `Giấy phép: ${song.license || "—"}` }) : null,
              srcHref ? h("a", { href: srcHref, target: "_blank", rel: "noopener noreferrer", text: song.source_name ? `Nguồn: ${song.source_name}` : "Xem nguồn gốc" }) : null
            )
          ),
          related?.length
            ? h(
                "div",
                null,
                h("div", { style: "font-weight:600;margin-bottom:10px;font-size:14px", text: "Bài hát liên quan" }),
                h("div", { class: "track-list" }, ...related.slice(0, 4).map((r, i) => renderTrackRow(r, related, i, app)))
              )
            : null,
        ].filter(Boolean)
      );
    })
    .catch((err) => {
      wrap.replaceChildren(emptyState("Không thể tải chi tiết bài hát", err.message));
    });
}

export async function renderHome(container, app, opts = {}) {
  const isStale = typeof opts.isStale === "function" ? opts.isStale : () => false;
  container.replaceChildren(skeletonList(5));
  let data;
  try {
    data = await get("home");
  } catch (err) {
    if (isStale()) return;
    container.replaceChildren(emptyState("Không thể tải trang chủ", err.message));
    return;
  }
  if (isStale()) return;

  const {
    stats = {},
    recent_songs = [],
    albums = [],
    playlists = [],
  } = data || {};
  const feedList = [...recent_songs];

  const isCompilation = (song) =>
    song?.genre === "Nhạc tổng hợp" || String(song?.genre_tags || "").includes("Nhạc tổng hợp");

  const searchInput = h("input", {
    class: "youtube-search-input",
    type: "search",
    placeholder: "Tìm bài hát, liên khúc, nghệ sĩ...",
    "aria-label": "Tìm bài hát hoặc nghệ sĩ",
  });
  const runSearch = () => {
    const q = searchInput.value.trim();
    if (q) location.hash = "#/explore?q=" + encodeURIComponent(q);
    else openSearchOverlay(app);
  };
  searchInput.addEventListener("focus", () => {
    openSearchOverlay(app, searchInput.value.trim());
  });
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") runSearch();
  });

  const hero = h(
    "section",
    { class: "youtube-home-intro" },
    h(
      "div",
      { class: "youtube-home-copy" },
      h("div", { class: "youtube-eyebrow", text: "MUSIC HUB · ÂM NHẠC VIỆT" }),
      h("h1", { class: "youtube-home-title", text: "Khám phá âm nhạc Việt Nam" })
    ),
    h(
      "div",
      { class: "youtube-search" },
      searchInput,
      h("button", { class: "youtube-search-button", type: "button", "aria-label": "Tìm kiếm", onClick: runSearch }, icon("search"))
    )
  );

  const sidebar = h(
    "aside",
    { class: "youtube-sidebar", "aria-label": "Điều hướng thư viện" },
    h("a", { class: "youtube-side-link is-active", href: "/", text: "⌂  Trang chủ" }),
    h("a", { class: "youtube-side-link", href: "/explore", text: "▶  Khám phá" }),
    h("a", { class: "youtube-side-link", href: "/artists", text: "♫  Nghệ sĩ" }),
    h("a", { class: "youtube-side-link", href: "/albums", text: "▣  Album" }),
    h("a", { class: "youtube-side-link", href: "/genres", text: "☷  Thể loại" }),
    h("div", { class: "youtube-side-divider" }),
    h("a", { class: "youtube-side-link", href: "/playlists", text: "▤  Playlist" }),
    h("a", { class: "youtube-side-link", href: "/favorites", text: "♡  Yêu thích" }),
    h("a", { class: "youtube-side-link", href: "/history", text: "◷  Lịch sử nghe" }),
    h("div", { class: "youtube-side-note", text: `${stats.songs || 0} video · ${stats.artists || 0} nghệ sĩ` })
  );

  const feedBody = h("div");
  const audioCount = feedList.filter((s) => s.source_type === "audio").length;
  const videoCount = feedList.filter((s) => s.source_type === "youtube").length;
  let activeSourceFilter = "all";

  const formatCompactPlays = (n) => {
    const num = Number(n || 0);
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1).replace(/\.0$/, "").replace(".", ",")} Tr`;
    if (num >= 1_000) return `${Math.round(num / 1_000)} N`;
    return String(num);
  };

  const formatRelativeVi = (dateStr) => {
    if (!dateStr) return "";
    const iso = String(dateStr).includes("T") ? String(dateStr) : String(dateStr).replace(" ", "T") + "Z";
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 3600) return "Mới đăng";
    const hours = Math.floor(diffSec / 3600);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} ngày trước`;
    const weeks = Math.floor(days / 7);
    if (days < 30) return `${weeks} tuần trước`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} tháng trước`;
    return `${Math.floor(months / 12)} năm trước`;
  };

  const openCardMenu = (song, list, index) => {
    const root = document.getElementById("sheet-root");
    const close = () => {
      root.hidden = true;
      root.replaceChildren();
    };
    const isFav = app.favoriteIds.has(song.id);
    const makeBtn = (iconName, label, onClick, isActive = false) =>
      h(
        "button",
        {
          class: `account-menu-item ${isActive ? "is-active-item" : ""}`,
          type: "button",
          onClick: async () => {
            close();
            await onClick();
          },
        },
        h("span", { class: "account-menu-ico", "aria-hidden": "true" }, icon(iconName, isActive)),
        h("span", { text: label })
      );

    const panel = h(
      "div",
      { class: "sheet-panel", role: "dialog", "aria-modal": "true", "aria-label": song.title },
      h(
        "div",
        { class: "sheet-head" },
        h("h2", { class: "modal-title", text: song.title }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Đóng", onClick: close }, icon("close"))
      ),
      h(
        "div",
        { class: "sheet-body account-menu-body" },
        makeBtn("play", song.source_type === "audio" ? "Phát nền (Audio)" : "Phát video", () =>
          app.player.playList(list, index, { openWatch: song.source_type !== "audio" })
        ),
        makeBtn(
          "thumbsUp",
          isFav ? "Bỏ thích bài hát" : "Thích bài hát",
          async () => {
            if (!app.me) {
              toast("Đăng nhập để thích và lưu bài hát", "error");
              location.hash = "#/account";
              return;
            }
            try {
              const res = await post(`favorites/${song.id}`);
              if (res.favorited) app.favoriteIds.add(song.id);
              else app.favoriteIds.delete(song.id);
              toast(res.favorited ? "Đã thích bài hát" : "Đã bỏ thích");
            } catch (err) {
              toast(err.message, "error");
            }
          },
          isFav
        ),
        makeBtn("listPlus", "Lưu vào playlist", () => openAddToPlaylistModal(song, app)),
        makeBtn("queue", "Phát tiếp theo", () => app.player.addNext(song)),
        makeBtn("plus", "Thêm vào hàng đợi", () => app.player.addToQueue(song)),
        makeBtn("share", "Chia sẻ", async () => {
          const url = `${location.origin}/?q=${encodeURIComponent(song.title)}`;
          try {
            if (navigator.share) await navigator.share({ title: song.title, text: song.artist || "", url });
            else {
              await navigator.clipboard.writeText(url);
              toast("Đã sao chép liên kết chia sẻ");
            }
          } catch {
            // canceled
          }
        }),
        makeBtn("info", "Thông tin & bản quyền", () => openSongDetailModal(song.id, list, index, app))
      )
    );
    root.replaceChildren(panel);
    root.hidden = false;
    root.onclick = (ev) => {
      if (ev.target === root) close();
    };
  };

  function renderFeedGrid() {
    if (!feedList.length) {
      feedBody.replaceChildren(
        emptyState(
          "Thư viện đang chờ những bản nhạc đầu tiên",
          app.me?.role === "admin"
            ? "Bạn đang đăng nhập với quyền quản trị. Hãy thêm video từ kênh nghệ sĩ hoặc đơn vị phát hành chính thức."
            : "Quản trị viên chưa xuất bản bài hát nào. Hãy quay lại sau.",
          app.me?.role === "admin"
            ? h("a", { class: "btn btn-primary btn-sm", href: "#/admin/songs", text: "Mở quản lý nhạc" })
            : h("a", { class: "btn btn-sm", href: "#/account", text: "Đi đến Tài khoản" })
        )
      );
      return;
    }

    const visibleList =
      activeSourceFilter === "audio"
        ? feedList.filter((s) => s.source_type === "audio")
        : activeSourceFilter === "youtube"
        ? feedList.filter((s) => s.source_type === "youtube")
        : feedList;

    if (!visibleList.length) {
      feedBody.replaceChildren(
        emptyState("Chưa có bài hát phù hợp", "Hãy thử chuyển sang mục Tất cả hoặc Video.")
      );
      return;
    }

    const cards = visibleList.map((song, index) => {
      const mix = isCompilation(song);
      const isAudio = song.source_type === "audio";
      const badgeText = isAudio
        ? song.duration > 0
          ? `PHÁT NỀN · ${formatDuration(song.duration)}`
          : "PHÁT NỀN"
        : song.duration > 0
        ? formatDuration(song.duration)
        : mix
        ? "TỔNG HỢP"
        : "VIDEO";
      const badgeCls = isAudio
        ? "is-audio"
        : song.duration > 0
        ? "is-duration"
        : mix
        ? "is-mix"
        : "";
      const thumb = h(
        "button",
        {
          class: "youtube-video-thumb",
          type: "button",
          "aria-label": `Phát ${song.title}`,
          onClick: () => app.player.playList(visibleList, index, { openWatch: !isAudio }),
        },
        safeImg(artworkUrl(song), song.title),
        h("span", { class: "youtube-thumb-play" }, icon("play", true)),
        h("span", { class: `youtube-thumb-source ${badgeCls}`, text: badgeText })
      );

      const relTime = formatRelativeVi(song.created_at);
      const metaParts = isAudio
        ? [
            song.artist || "Nghệ sĩ Việt Nam",
            "Phát nền",
            song.play_count > 0 ? `${formatCompactPlays(song.play_count)} xem` : song.license || "CC BY 4.0",
          ].filter(Boolean)
        : [
            song.artist || "Nghệ sĩ Việt Nam",
            `${formatCompactPlays(song.play_count)} xem`,
            relTime || null,
          ].filter(Boolean);

      return h(
        "article",
        { class: "youtube-video-card", "data-song-id": String(song.id) },
        thumb,
        h(
          "div",
          { class: "youtube-video-info youtube-feed-info" },
          h(
            "div",
            { class: "youtube-video-avatar" },
            safeImg(artworkUrl(song), song.artist || "Nghệ sĩ")
          ),
          h(
            "div",
            { class: "youtube-video-text" },
            h("button", {
              class: "youtube-video-title",
              type: "button",
              text: song.title,
              onClick: () => app.player.playList(visibleList, index, { openWatch: !isAudio }),
            }),
            h("div", { class: "youtube-video-meta", text: metaParts.join(" · ") })
          ),
          h(
            "button",
            {
              class: "youtube-video-more",
              type: "button",
              "aria-label": "Tùy chọn video",
              title: "Tùy chọn",
              onClick: () => openCardMenu(song, visibleList, index),
            },
            icon("more")
          )
        )
      );
    });
    feedBody.replaceChildren(h("div", { class: "youtube-video-grid" }, ...cards));
  }

  const sourceTabBtns = [
    ["all", `Tất cả (${feedList.length})`],
    ["audio", `Phát nền (${audioCount})`],
    ["youtube", `Video (${videoCount})`],
  ].map(([val, label]) =>
    h("button", {
      class: `home-source-tab ${val === "all" ? "is-active" : ""}`,
      type: "button",
      "data-filter": val,
      text: label,
      onClick: (ev) => {
        activeSourceFilter = val;
        sourceTabBtns.forEach((b) => b.classList.toggle("is-active", b === ev.currentTarget));
        renderFeedGrid();
      },
    })
  );

  const sourceTabs = audioCount > 0 ? h("div", { class: "home-source-tabs", role: "tablist", "aria-label": "Lọc nguồn phát" }, ...sourceTabBtns) : null;
  renderFeedGrid();

  const feedSection = h(
    "section",
    { class: "youtube-feed-section" },
    h(
      "div",
      { class: "youtube-section-head" },
      h("h2", { class: "youtube-section-title", text: "Dành cho bạn hôm nay" })
    ),
    sourceTabs,
    feedBody
  );

  // Featured albums / community playlists (only show sections with real data to keep page airy & truthful)
  const extraSections = [];

  if (albums.length) {
    extraSections.push(
      h(
        "section",
        { class: "section" },
        h(
          "div",
          { class: "section-head" },
          h("h2", { class: "section-title", text: "Album chọn lọc" }),
          h("a", { class: "section-link", href: "#/albums", text: "Tất cả album" })
        ),
        h(
          "div",
          { class: "card-grid" },
          ...albums.slice(0, 4).map((al) =>
            h(
              "button",
              { class: "media-card", type: "button", onClick: () => { location.hash = `#/albums/${al.id}`; } },
              h("div", { class: "media-card-img" }, safeImg(artworkUrl(al, "/assets/artwork-studio.jpg"), al.title, "/assets/artwork-studio.jpg")),
              h(
                "div",
                { class: "media-card-body" },
                h("div", { class: "media-card-title", text: al.title }),
                h("div", { class: "media-card-sub", text: `${al.artist_name || "Nhiều nghệ sĩ"} · ${al.song_count || 0} bài` })
              )
            )
          )
        )
      )
    );
  }

  if (playlists.length) {
    extraSections.push(
      h(
        "section",
        { class: "section" },
        h(
          "div",
          { class: "section-head" },
          h("h2", { class: "section-title", text: "Playlist cộng đồng" }),
          h("a", { class: "section-link", href: "#/playlists", text: "Tạo playlist" })
        ),
        h(
          "div",
          { class: "card-grid card-grid-3" },
          ...playlists.slice(0, 6).map((pl) =>
            h(
              "button",
              { class: "surface-card", style: "text-align:left;cursor:pointer", type: "button", onClick: () => { location.hash = `#/playlists/${pl.id}`; } },
              h("div", { class: "media-card-title", text: pl.name }),
              h("div", { class: "media-card-sub", style: "margin-top:4px", text: `${pl.owner_name} · ${pl.song_count || 0} bài` }),
              pl.description ? h("p", { style: "margin-top:8px;font-size:13px;color:var(--ink-secondary)", text: pl.description }) : null
            )
          )
        )
      )
    );
  }

  const content = h("div", { class: "youtube-content" }, hero, feedSection, ...extraSections);
  const shell = h("div", { class: "youtube-shell" }, sidebar, content);
  container.replaceChildren(shell);
}
