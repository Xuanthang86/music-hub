import { get, post } from "../api.js";
import {
  artworkUrl,
  emptyState,
  formatDuration,
  h,
  icon,
  metaTags,
  openAddToPlaylistModal,
  openModal,
  openReportModal,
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
      wrap.replaceChildren(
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
            h(
              "div",
              { style: "display:flex;flex-wrap:wrap;gap:8px;margin-top:4px" },
              h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => app.player.playList(list || [song], index ?? 0), text: "Phát ngay" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.addNext(song), text: "Phát tiếp theo" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.addToQueue(song), text: "Thêm vào hàng đợi" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => openAddToPlaylistModal(song, app), text: "Lưu playlist" })
            )
          )
        ),
        h(
          "div",
          { class: "surface-card", style: "margin-bottom:16px" },
          h("div", { style: "font-weight:600;margin-bottom:8px;font-size:14px", text: "Thông tin bản quyền & nguồn gốc" }),
          h("p", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:6px", text: `Ghi công: ${song.attribution}` }),
          h("p", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:6px", text: `Khai báo AI: ${song.ai_declaration || "—"}` }),
          h(
            "div",
            { style: "display:flex;flex-wrap:wrap;gap:14px;font-size:13px;margin-top:8px" },
            licHref ? h("a", { href: licHref, target: "_blank", rel: "noopener noreferrer", text: `Giấy phép: ${song.license}` }) : null,
            srcHref ? h("a", { href: srcHref, target: "_blank", rel: "noopener noreferrer", text: song.source_name ? `Nguồn: ${song.source_name}` : "Xem nguồn gốc" }) : null,
            h("button", {
              type: "button",
              class: "footer-link-btn",
              style: "color:var(--danger);font-size:13px",
              onClick: () => openReportModal(song, app),
              text: "Báo cáo bản quyền",
            })
          )
        ),
        related?.length
          ? h(
              "div",
              null,
              h("div", { style: "font-weight:600;margin-bottom:10px;font-size:14px", text: "Bài hát liên quan" }),
              h("div", { class: "track-list" }, ...related.slice(0, 4).map((r, i) => renderTrackRow(r, related, i, app)))
            )
          : null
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
    top_songs = [],
    artists = [],
    albums = [],
    genres = [],
    playlists = [],
  } = data || {};
  let activeFeed = "recent";

  const hero = h(
    "section",
    { class: "hero-split" },
    h(
      "div",
      { class: "hero-copy" },
      h("div", { class: "hero-kicker", text: "Thư viện âm nhạc" }),
      h("h1", { class: "hero-title", text: app.config.site_name || "Music Hub" }),
      h("p", {
        class: "hero-desc",
        text: "Nghe nhạc trực tuyến chất lượng cao, không quảng cáo. Khám phá giai điệu mới, tạo playlist yêu thích và tận hưởng âm nhạc liền mạch trên mọi thiết bị.",
      }),
      h(
        "div",
        { class: "hero-actions" },
        recent_songs.length
          ? h("button", {
              class: "btn btn-primary",
              type: "button",
              onClick: () => app.player.playList(recent_songs, 0),
              text: "Nghe bài mới nhất",
            })
          : h("a", { class: "btn btn-primary", href: "#/explore", text: "Khám phá thư viện" }),
        h("a", { class: "btn", href: "#/library", text: "Thư viện cá nhân" })
      )
    ),
    h(
      "div",
      { class: "hero-media" },
      safeImg("/assets/hero-listening-room.jpg", "Không gian nghe nhạc sáng tự nhiên", "/assets/artwork-studio.jpg")
    )
  );

  const summary = h(
    "section",
    { class: "summary-strip", "aria-label": "Tổng quan thư viện" },
    h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(stats.songs || 0) }), h("span", { class: "summary-label", text: "Bài hát đã duyệt" })),
    h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(stats.artists || 0) }), h("span", { class: "summary-label", text: "Nghệ sĩ" })),
    h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(stats.albums || 0) }), h("span", { class: "summary-label", text: "Album" })),
    h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(stats.plays || 0) }), h("span", { class: "summary-label", text: "Lượt nghe ghi nhận" }))
  );

  // Feed section with Tabs (compact view, avoids long dumping)
  const feedBody = h("div");
  const drawFeed = () => {
    const list = activeFeed === "popular" ? top_songs : recent_songs;
    if (!list.length) {
      feedBody.replaceChildren(
        emptyState(
          "Thư viện đang chờ những bản nhạc đầu tiên",
          app.me?.role === "admin"
            ? "Bạn đang đăng nhập với quyền quản trị. Hãy tải lên bài hát có giấy phép và duyệt xuất bản trong trang Quản trị."
            : "Quản trị viên chưa xuất bản bài hát nào. Hãy quay lại sau hoặc đăng nhập để tạo playlist sẵn.",
          app.me?.role === "admin"
            ? h("a", { class: "btn btn-primary btn-sm", href: "#/admin/songs", text: "Mở quản lý nhạc" })
            : h("a", { class: "btn btn-sm", href: "#/account", text: "Đi đến Tài khoản" })
        )
      );
      return;
    }
    const visible = list.slice(0, 6);
    const listEl = h("div", { class: "track-list" }, ...visible.map((s, i) => renderTrackRow(s, list, i, app)));
    const more = list.length > 6
      ? h("div", { style: "margin-top:12px;text-align:center" }, h("a", { class: "btn btn-sm", href: "#/explore", text: `Xem toàn bộ thư viện (${stats.songs})` }))
      : null;
    feedBody.replaceChildren(listEl, more);
  };

  const tabRecent = h("button", { class: "tab-btn active", type: "button", text: "Mới phát hành", onClick: () => { activeFeed = "recent"; tabRecent.classList.add("active"); tabPop.classList.remove("active"); drawFeed(); } });
  const tabPop = h("button", { class: "tab-btn", type: "button", text: "Nghe nhiều nhất", onClick: () => { activeFeed = "popular"; tabPop.classList.add("active"); tabRecent.classList.remove("active"); drawFeed(); } });
  drawFeed();

  const feedSection = h(
    "section",
    { class: "section" },
    h(
      "div",
      { class: "section-head" },
      h("h2", { class: "section-title", text: "Khám phá bài hát" }),
      h("a", { class: "section-link", href: "#/explore", text: "Xem tất cả" })
    ),
    h("div", { class: "tabs", role: "tablist" }, tabRecent, tabPop),
    feedBody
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

  if (artists.length) {
    extraSections.push(
      h(
        "section",
        { class: "section" },
        h(
          "div",
          { class: "section-head" },
          h("h2", { class: "section-title", text: "Nghệ sĩ" }),
          h("a", { class: "section-link", href: "#/artists", text: "Tất cả nghệ sĩ" })
        ),
        h(
          "div",
          { class: "card-grid" },
          ...artists.slice(0, 4).map((ar) =>
            h(
              "button",
              { class: "media-card", type: "button", onClick: () => { location.hash = `#/artists/${ar.id}`; } },
              h("div", { class: "media-card-img is-circle" }, safeImg(artworkUrl(ar, "/assets/artwork-acoustic.jpg"), ar.name)),
              h(
                "div",
                { class: "media-card-body", style: "text-align:center" },
                h("div", { class: "media-card-title", text: ar.name }),
                h("div", { class: "media-card-sub", text: `${ar.song_count || 0} bài hát` })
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

  container.replaceChildren(hero, summary, feedSection, ...extraSections);
}
