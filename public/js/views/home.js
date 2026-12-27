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

  const artBtn = h(
    "button",
    {
      class: "track-art",
      type: "button",
      "aria-label": `Phát ${song.title}`,
      onClick: () => app.player.playList(list, index),
    },
    safeImg(artworkUrl(song), song.title)
  );

  const titleBtn = h("button", {
    class: "track-title-btn",
    type: "button",
    text: song.title,
    onClick: () => openSongDetailModal(song.id, list, index, app),
  });

  const tagParts = [];
  const genreTags = String(song.genre_tags || song.genre || "").split(" · ").filter(Boolean);
  tagParts.push(...genreTags);
  if (song.source_type === "youtube") tagParts.push("YouTube");
  else if (song.license) tagParts.push(song.license);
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
        onClick: () => app.player.playList(list, index),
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
    { class: `track-row ${isPlaying ? "is-playing" : ""}`, "data-song-id": String(song.id) },
    artBtn,
    h(
      "div",
      { class: "track-main" },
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
                song.source_type === "youtube" ? "YouTube" : null,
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

export async function renderHome(container, app) {
  container.replaceChildren(skeletonList(5));
  let data;
  try {
    data = await get("home");
  } catch (err) {
    container.replaceChildren(emptyState("Không thể tải trang chủ", err.message));
    return;
  }

  const {
    stats = {},
    recent_songs = [],
    new_songs = [],
    compilations = [],
    top_songs = [],
    albums = [],
    genres = [],
    playlists = [],
  } = data || {};
  let activeFeed = "all";
  let currentAll = [...recent_songs];
  let currentNew = [...new_songs];
  let currentComp = [...compilations];
  let currentPop = [...top_songs];

  const shuffleLocal = (arr) => {
    const out = [...arr];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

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
      h("h1", { class: "youtube-home-title", text: "Khám phá âm nhạc Việt Nam" }),
      h("p", { class: "youtube-home-desc", text: "Ca khúc mới, bài đơn và các video liên khúc tổng hợp — vị trí hiển thị thay đổi liên tục mỗi lần truy cập." })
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
  const drawFeed = () => {
    const list =
      activeFeed === "popular"
        ? currentPop
        : activeFeed === "compilations"
        ? currentComp
        : activeFeed === "new"
        ? currentNew
        : currentAll;
    if (!list.length) {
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

    const cards = list.map((song, index) => {
      const mix = isCompilation(song);
      const thumb = h(
        "button",
        {
          class: "youtube-video-thumb",
          type: "button",
          "aria-label": `Phát ${song.title}`,
          onClick: () => app.player.playList(list, index),
        },
        safeImg(artworkUrl(song), song.title),
        h("span", { class: "youtube-thumb-play" }, icon("play", true)),
        h("span", { class: `youtube-thumb-source ${mix ? "is-mix" : ""}`, text: mix ? "TỔNG HỢP" : song.source_type === "youtube" ? "VIDEO" : "AUDIO" })
      );
      return h(
        "article",
        { class: "youtube-video-card", "data-song-id": String(song.id) },
        thumb,
        h(
          "div",
          { class: "youtube-video-info" },
          h("div", { class: "youtube-video-avatar" }, safeImg(artworkUrl(song), song.artist || "Nghệ sĩ")),
          h(
            "div",
            { class: "youtube-video-text" },
            h("button", { class: "youtube-video-title", type: "button", text: song.title, onClick: () => app.player.playList(list, index) }),
            h("div", { class: "youtube-video-artist", text: song.artist || "Nghệ sĩ Việt Nam" }),
            h("div", { class: "youtube-video-meta", text: `${Number(song.play_count || 0).toLocaleString("vi-VN")} lượt nghe · ${mix ? "Tổng hợp nhiều bài" : song.source_type === "youtube" ? "YouTube" : "Audio"}` })
          ),
          h("button", {
            class: "youtube-video-more",
            type: "button",
            title: "Chi tiết bài hát",
            "aria-label": "Chi tiết bài hát",
            onClick: () => openSongDetailModal(song.id, list, index, app),
          }, icon("more"))
        )
      );
    });

    feedBody.replaceChildren(h("div", { class: "youtube-video-grid" }, ...cards));
  };

  const tabAll = h("button", { class: "youtube-tab active", type: "button", text: "Đề xuất" });
  const tabComp = h("button", { class: "youtube-tab", type: "button", text: "Tổng hợp" });
  const tabNew = h("button", { class: "youtube-tab", type: "button", text: "Mới nhất" });
  const tabPop = h("button", { class: "youtube-tab", type: "button", text: "Phổ biến" });
  const btnShuffleFeed = h(
    "button",
    {
      class: "youtube-tab is-shuffle",
      type: "button",
      title: "Đổi vị trí hiển thị",
      "aria-label": "Đổi vị trí hiển thị",
      onClick: () => {
        currentAll = shuffleLocal(currentAll);
        currentNew = shuffleLocal(currentNew);
        currentComp = shuffleLocal(currentComp);
        currentPop = shuffleLocal(currentPop);
        drawFeed();
      },
    },
    icon("refresh"),
    "Đổi vị trí"
  );
  const selectTab = (key, btn) => {
    activeFeed = key;
    for (const el of [tabAll, tabComp, tabNew, tabPop]) el.classList.toggle("active", el === btn);
    drawFeed();
  };
  tabAll.onclick = () => selectTab("all", tabAll);
  tabComp.onclick = () => selectTab("compilations", tabComp);
  tabNew.onclick = () => selectTab("new", tabNew);
  tabPop.onclick = () => selectTab("popular", tabPop);
  drawFeed();

  const feedSection = h(
    "section",
    { class: "youtube-feed-section" },
    h(
      "div",
      { class: "youtube-section-head" },
      h("div", null,
        h("h2", { class: "youtube-section-title", text: "Dành cho bạn hôm nay" }),
        h("p", { class: "youtube-section-subtitle", text: `${stats.songs || 0} bài hát & video tổng hợp · Thứ tự luôn làm mới` })
      ),
      h("div", { class: "youtube-tabs" }, tabAll, tabComp, tabNew, tabPop, btnShuffleFeed)
    ),
    feedBody,
    h("div", { class: "youtube-view-all" }, h("a", { href: "#/explore", text: "Xem toàn bộ thư viện →" }))
  );

  // Featured artists / albums (only show sections with real data to keep page airy & truthful)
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


  if (genres.length) {
    extraSections.push(
      h(
        "section",
        { class: "section" },
        h(
          "div",
          { class: "section-head" },
          h("h2", { class: "section-title", text: "Thể loại" }),
          h("a", { class: "section-link", href: "#/genres", text: "Xem tất cả" })
        ),
        h(
          "div",
          { class: "genre-grid" },
          ...genres.slice(0, 8).map((g) =>
            h(
              "button",
              {
                class: "genre-tile",
                type: "button",
                onClick: () => { location.hash = `#/explore?genre=${encodeURIComponent(g.name)}`; },
              },
              h("span", { class: "genre-tile-name", text: g.name }),
              h("span", { class: "genre-tile-count", text: String(g.song_count || 0) })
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
