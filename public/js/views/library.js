import { get } from "../api.js";
import {
  artworkUrl,
  emptyState,
  formatDuration,
  h,
  icon,
  metaLine,
  paginationBar,
  safeImg,
  safeUrl,
  searchField,
  skeletonList,
} from "../ui.js";
import { renderTrackRow } from "./home.js";

export async function renderExplore(container, app, queryParams) {
  const state = {
    q: queryParams.get("q") || "",
    genre: queryParams.get("genre") || "",
    artist: queryParams.get("artist") || "",
    source: queryParams.get("source") === "audio" || queryParams.get("source") === "youtube" ? queryParams.get("source") : "",
    sort: queryParams.get("sort") || "newest",
    page: Math.max(0, Number(queryParams.get("page")) || 0),
    showFilters: Boolean(queryParams.get("genre") || queryParams.get("artist") || queryParams.get("source")),
  };

  let genres = [];
  let artists = [];
  try {
    const [gRes, aRes] = await Promise.all([get("genres"), get("artists")]);
    genres = gRes.items || [];
    artists = aRes.items || [];
  } catch {
    // ignore metadata preload failure
  }

  const head = h(
    "div",
    { class: "page-head" },
    h(
      "div",
      null,
      h("h1", { class: "page-title", text: state.source === "audio" ? "Nhạc phát nền" : "Khám phá âm nhạc" }),
      h("p", {
        class: "page-subtitle",
        text: state.source === "audio"
          ? "Các bản audio trực tiếp (MP3) hỗ trợ nghe khi thoát trình duyệt hoặc khóa màn hình."
          : "Tìm kiếm, lọc theo nguồn phát nền, nghệ sĩ hoặc thể loại trong toàn bộ kho nhạc đã kiểm duyệt.",
      })
    )
  );

  const searchInput = h("input", {
    class: "input",
    type: "search",
    placeholder: "Tìm bài hát, nghệ sĩ, thể loại...",
    value: state.q,
    "aria-label": "Tìm bài hát",
  });

  const sortSelect = h(
    "select",
    { class: "select", "aria-label": "Sắp xếp" },
    h("option", { value: "newest", selected: state.sort === "newest", text: "Mới nhất" }),
    h("option", { value: "popular", selected: state.sort === "popular", text: "Nghe nhiều nhất" }),
    h("option", { value: "title", selected: state.sort === "title", text: "Tên bài A–Z" }),
    h("option", { value: "artist", selected: state.sort === "artist", text: "Tên nghệ sĩ A–Z" }),
    h("option", { value: "oldest", selected: state.sort === "oldest", text: "Cũ nhất" })
  );

  const genreSelect = h(
    "select",
    { class: "select", "aria-label": "Lọc thể loại" },
    h("option", { value: "", text: "Tất cả thể loại" }),
    ...genres.map((g) => h("option", { value: g.name, selected: state.genre === g.name, text: `${g.name} (${g.song_count || 0})` }))
  );

  const artistSelect = h(
    "select",
    { class: "select", "aria-label": "Lọc nghệ sĩ" },
    h("option", { value: "", text: "Tất cả nghệ sĩ" }),
    ...artists.map((a) => h("option", { value: a.name, selected: state.artist === a.name, text: a.name }))
  );

  const sourceSelect = h(
    "select",
    { class: "select", "aria-label": "Lọc nguồn phát" },
    h("option", { value: "", selected: !state.source, text: "Tất cả nguồn" }),
    h("option", { value: "audio", selected: state.source === "audio", text: "Phát nền (Audio)" }),
    h("option", { value: "youtube", selected: state.source === "youtube", text: "Video YouTube" })
  );

  const filterPanel = h(
    "div",
    { class: "filter-panel", hidden: !state.showFilters },
    h(
      "div",
      { class: "filter-grid" },
      h("div", { class: "field" }, h("label", { text: "Nguồn phát" }), sourceSelect),
      h("div", { class: "field" }, h("label", { text: "Thể loại" }), genreSelect),
      h("div", { class: "field" }, h("label", { text: "Nghệ sĩ" }), artistSelect)
    ),
    h(
      "div",
      { class: "form-actions" },
      h("button", {
        class: "btn btn-sm",
        type: "button",
        onClick: () => {
          state.q = "";
          state.genre = "";
          state.artist = "";
          state.source = "";
          state.sort = "newest";
          state.page = 0;
          searchInput.value = "";
          searchInput.dispatchEvent(new Event("change"));
          sourceSelect.value = "";
          genreSelect.value = "";
          artistSelect.value = "";
          sortSelect.value = "newest";
          load();
        },
        text: "Xóa bộ lọc",
      })
    )
  );

  const filterToggle = h(
    "button",
    {
      class: `btn ${state.showFilters ? "btn-primary" : ""}`,
      type: "button",
      onClick: () => {
        state.showFilters = !state.showFilters;
        filterPanel.hidden = !state.showFilters;
        filterToggle.classList.toggle("btn-primary", state.showFilters);
      },
    },
    icon("sliders"),
    "Bộ lọc"
  );

  const toolbar = h(
    "div",
    { class: "toolbar" },
    searchField(searchInput, () => {
      clearTimeout(debounce);
      state.q = "";
      state.page = 0;
      load();
    }),
    sortSelect,
    filterToggle
  );

  const resultsWrap = h("div", null, skeletonList(5));

  async function load() {
    resultsWrap.replaceChildren(skeletonList(4));
    const params = new URLSearchParams({
      q: state.q,
      genre: state.genre,
      artist: state.artist,
      source: state.source,
      sort: state.sort,
      page: String(state.page),
      limit: String(app.config.default_page_size || 20),
    });
    try {
      const data = await get(`songs?${params.toString()}`);
      const items = data.items || [];
      if (!items.length) {
        resultsWrap.replaceChildren(
          emptyState(
            "Không tìm thấy bài hát phù hợp",
            "Hãy thử thay đổi từ khóa hoặc xóa bớt bộ lọc để xem toàn bộ thư viện."
          )
        );
        return;
      }
      const playAllBar = h(
        "div",
        { style: "display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;flex-wrap:wrap" },
        h("span", { style: "font-size:13px;color:var(--ink-muted)", class: "tnum", text: `Hiển thị ${items.length} / ${data.total} bài hát` }),
        h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: () => app.player.playList(items, 0), text: "Phát danh sách này" })
      );
      const listEl = h("div", { class: "track-list" }, ...items.map((s, i) => renderTrackRow(s, items, i, app)));
      resultsWrap.replaceChildren(
        playAllBar,
        listEl,
        paginationBar(data.total, data.page, data.limit, (nextPage) => {
          state.page = nextPage;
          load();
          window.scrollTo({ top: 0, behavior: "smooth" });
        })
      );
    } catch (err) {
      resultsWrap.replaceChildren(emptyState("Lỗi tải danh sách bài hát", err.message));
    }
  }

  let debounce;
  searchInput.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.q = searchInput.value.trim();
      state.page = 0;
      load();
    }, 260);
  });
  sortSelect.addEventListener("change", () => { state.sort = sortSelect.value; state.page = 0; load(); });
  sourceSelect.addEventListener("change", () => { state.source = sourceSelect.value; state.page = 0; load(); });
  genreSelect.addEventListener("change", () => { state.genre = genreSelect.value; state.page = 0; load(); });
  artistSelect.addEventListener("change", () => { state.artist = artistSelect.value; state.page = 0; load(); });

  container.replaceChildren(head, toolbar, filterPanel, resultsWrap);
  await load();
}

export async function renderArtists(container, app) {
  const searchInput = h("input", { class: "input", type: "search", placeholder: "Tìm nghệ sĩ theo tên hoặc quốc gia..." });
  const listWrap = h("div", null, skeletonList(4));

  const load = async (q = "") => {
    try {
      const { items } = await get(`artists?q=${encodeURIComponent(q)}`);
      if (!items.length) {
        listWrap.replaceChildren(emptyState("Chưa có nghệ sĩ nào", "Nghệ sĩ sẽ tự động xuất hiện khi bài hát hoặc hồ sơ được thêm trong Quản trị."));
        return;
      }
      listWrap.replaceChildren(
        h(
          "div",
          { class: "card-grid" },
          ...items.map((ar) =>
            h(
              "button",
              { class: "media-card", type: "button", onClick: () => { location.hash = `#/artists/${ar.id}`; } },
              h("div", { class: "media-card-img is-circle" }, safeImg(artworkUrl(ar, "/assets/artwork-acoustic.jpg"), ar.name)),
              h(
                "div",
                { class: "media-card-body", style: "text-align:center" },
                h("div", { class: "media-card-title", text: ar.name }),
                h("div", { class: "media-card-sub", text: `${ar.song_count || 0} bài · ${ar.album_count || 0} album` })
              )
            )
          )
        )
      );
    } catch (err) {
      listWrap.replaceChildren(emptyState("Lỗi tải nghệ sĩ", err.message));
    }
  };

  let timer;
  searchInput.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => load(searchInput.value.trim()), 250);
  });

  container.replaceChildren(
    h(
      "div",
      { class: "page-head" },
      h("div", null, h("h1", { class: "page-title", text: "Nghệ sĩ" }), h("p", { class: "page-subtitle", text: "Danh mục tác giả và nghệ sĩ đã phát hành tác phẩm có giấy phép." }))
    ),
    h("div", { class: "toolbar" }, searchField(searchInput, () => { clearTimeout(timer); load(""); })),
    listWrap
  );
  await load();
}

export async function renderArtistDetail(container, app, id) {
  container.replaceChildren(skeletonList(4));
  try {
    const { artist, songs, albums } = await get(`artists/${id}`);
    const web = safeUrl(artist.website_url);
    const head = h(
      "div",
      { class: "detail-head" },
      h("div", { class: "detail-cover is-circle" }, safeImg(artworkUrl(artist, "/assets/artwork-acoustic.jpg"), artist.name)),
      h(
        "div",
        { class: "detail-info" },
        h("div", { class: "detail-kicker", text: "Nghệ sĩ" }),
        h("h1", { class: "page-title", text: artist.name }),
        h("div", { class: "track-meta" }, metaLine([artist.country || null, `${songs.length} bài hát`, `${albums.length} album`])),
        artist.bio ? h("p", { class: "detail-desc", text: artist.bio }) : null,
        h(
          "div",
          { class: "detail-actions" },
          songs.length ? h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => app.player.playList(songs, 0), text: "Phát tất cả" }) : null,
          web ? h("a", { class: "btn btn-sm", href: web, target: "_blank", rel: "noopener noreferrer", text: "Trang chính thức" }) : null,
          h("a", { class: "btn btn-sm btn-ghost", href: "#/artists", text: "Quay lại danh sách" })
        )
      )
    );

    const songSec = h(
      "section",
      { class: "section" },
      h("div", { class: "section-head" }, h("h2", { class: "section-title", text: "Bài hát" })),
      songs.length
        ? h("div", { class: "track-list" }, ...songs.map((s, i) => renderTrackRow(s, songs, i, app)))
        : emptyState("Chưa có bài hát công khai", "Nghệ sĩ này hiện chưa có tác phẩm nào được xuất bản.")
    );

    const albumSec = albums.length
      ? h(
          "section",
          { class: "section" },
          h("div", { class: "section-head" }, h("h2", { class: "section-title", text: "Album" })),
          h(
            "div",
            { class: "card-grid" },
            ...albums.map((al) =>
              h(
                "button",
                { class: "media-card", type: "button", onClick: () => { location.hash = `#/albums/${al.id}`; } },
                h("div", { class: "media-card-img" }, safeImg(artworkUrl(al, "/assets/artwork-studio.jpg"), al.title, "/assets/artwork-studio.jpg")),
                h("div", { class: "media-card-body" }, h("div", { class: "media-card-title", text: al.title }), h("div", { class: "media-card-sub", text: `${al.release_year || "—"} · ${al.song_count || 0} bài` }))
              )
            )
          )
        )
      : null;

    container.replaceChildren(...[head, songSec, albumSec].filter(Boolean));
  } catch (err) {
    container.replaceChildren(emptyState("Không tìm thấy nghệ sĩ", err.message, h("a", { class: "btn btn-sm", href: "#/artists", text: "Về trang Nghệ sĩ" })));
  }
}

export async function renderAlbums(container, app) {
  const searchInput = h("input", { class: "input", type: "search", placeholder: "Tìm album theo tên hoặc nghệ sĩ..." });
  const listWrap = h("div", null, skeletonList(4));

  const load = async (q = "") => {
    try {
      const { items } = await get(`albums?q=${encodeURIComponent(q)}`);
      if (!items.length) {
        listWrap.replaceChildren(emptyState("Chưa có album nào", "Album sẽ xuất hiện khi quản trị viên tạo và gắn bài hát trong trang Quản trị."));
        return;
      }
      listWrap.replaceChildren(
        h(
          "div",
          { class: "card-grid" },
          ...items.map((al) =>
            h(
              "button",
              { class: "media-card", type: "button", onClick: () => { location.hash = `#/albums/${al.id}`; } },
              h("div", { class: "media-card-img" }, safeImg(artworkUrl(al, "/assets/artwork-studio.jpg"), al.title, "/assets/artwork-studio.jpg")),
              h(
                "div",
                { class: "media-card-body" },
                h("div", { class: "media-card-title", text: al.title }),
                h("div", { class: "media-card-sub", text: `${al.artist_name || "Nhiều nghệ sĩ"} · ${al.release_year || "—"}` })
              )
            )
          )
        )
      );
    } catch (err) {
      listWrap.replaceChildren(emptyState("Lỗi tải album", err.message));
    }
  };

  let timer;
  searchInput.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => load(searchInput.value.trim()), 250);
  });

  container.replaceChildren(
    h(
      "div",
      { class: "page-head" },
      h("div", null, h("h1", { class: "page-title", text: "Album" }), h("p", { class: "page-subtitle", text: "Tuyển tập bài hát theo chủ đề và nghệ sĩ." }))
    ),
    h("div", { class: "toolbar" }, searchField(searchInput, () => { clearTimeout(timer); load(""); })),
    listWrap
  );
  await load();
}

export async function renderAlbumDetail(container, app, id) {
  container.replaceChildren(skeletonList(4));
  try {
    const { album, songs } = await get(`albums/${id}`);
    const totalSec = songs.reduce((s, x) => s + (Number(x.duration) || 0), 0);
    const head = h(
      "div",
      { class: "detail-head" },
      h("div", { class: "detail-cover" }, safeImg(artworkUrl(album, "/assets/artwork-studio.jpg"), album.title, "/assets/artwork-studio.jpg")),
      h(
        "div",
        { class: "detail-info" },
        h("div", { class: "detail-kicker", text: "Album" }),
        h("h1", { class: "page-title", text: album.title }),
        h("div", { class: "track-meta" }, metaLine([
          album.artist_name || "Nhiều nghệ sĩ",
          album.release_year || null,
          `${songs.length} bài hát`,
          totalSec > 0 ? formatDuration(totalSec) : null,
        ])),
        album.description ? h("p", { class: "detail-desc", text: album.description }) : null,
        h(
          "div",
          { class: "detail-actions" },
          songs.length ? h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => app.player.playList(songs, 0), text: "Phát toàn bộ album" }) : null,
          h("a", { class: "btn btn-sm btn-ghost", href: "#/albums", text: "Quay lại danh sách" })
        )
      )
    );

    container.replaceChildren(
      head,
      h(
        "section",
        { class: "section" },
        h("div", { class: "section-head" }, h("h2", { class: "section-title", text: "Danh sách bài hát" })),
        songs.length
          ? h("div", { class: "track-list" }, ...songs.map((s, i) => renderTrackRow(s, songs, i, app)))
          : emptyState("Album chưa có bài hát công khai", "Hãy quay lại sau khi bài hát được duyệt xuất bản.")
      )
    );
  } catch (err) {
    container.replaceChildren(emptyState("Không tìm thấy album", err.message, h("a", { class: "btn btn-sm", href: "#/albums", text: "Về trang Album" })));
  }
}

export async function renderGenres(container) {
  container.replaceChildren(skeletonList(3));
  try {
    const { items } = await get("genres");
    container.replaceChildren(
      h(
        "div",
        { class: "page-head" },
        h("div", null, h("h1", { class: "page-title", text: "Thể loại" }), h("p", { class: "page-subtitle", text: "Chọn thể loại để lọc nhanh các bản nhạc tương ứng. Một bài hát có thể xuất hiện ở nhiều thể loại." }))
      ),
      items.length
        ? h(
            "div",
            { class: "genre-grid" },
            ...items.map((g) =>
              h(
                "button",
                {
                  class: "genre-tile",
                  type: "button",
                  onClick: () => { location.hash = `#/explore?genre=${encodeURIComponent(g.name)}`; },
                },
                h("span", { class: "genre-tile-name", text: g.name }),
                h("span", { class: "genre-tile-count", text: `${g.song_count || 0} bài` })
              )
            )
          )
        : emptyState("Chưa có thể loại nào", "Thể loại sẽ được cập nhật khi có bài hát mới trong hệ thống.")
    );
  } catch (err) {
    container.replaceChildren(emptyState("Lỗi tải thể loại", err.message));
  }
}
