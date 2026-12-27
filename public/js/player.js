import { get, post } from "./api.js";
import { artworkUrl, confirmDialog, formatDuration, h, icon, metaTags, openAddToPlaylistModal, safeImg, toast } from "./ui.js";

const MODE_ORDER = ["shuffle_genre", "queue", "all", "one", "single"];
const MODE_LABEL = {
  shuffle_genre: "Ngẫu nhiên theo thể loại",
  queue: "Phát hàng đợi",
  all: "Lặp tất cả",
  one: "Lặp một bài",
  single: "Chỉ phát bài này",
};
const MAX_SAVED_QUEUE = 100;

function compactSong(s) {
  if (!s || typeof s.id !== "number") return null;
  return {
    id: s.id,
    title: String(s.title || ""),
    artist: String(s.artist || ""),
    genre: String(s.genre || ""),
    genre_tags: String(s.genre_tags || ""),
    duration: Number(s.duration) || 0,
    source_type: s.source_type === "youtube" ? "youtube" : "audio",
    youtube_id: String(s.youtube_id || ""),
    source_url: String(s.source_url || ""),
    album_title: String(s.album_title || ""),
    cover_key: String(s.cover_key || ""),
    album_cover_key: String(s.album_cover_key || ""),
    album_cover_url: String(s.album_cover_url || ""),
    play_count: Number(s.play_count) || 0,
    created_at: String(s.created_at || ""),
  };
}

function fmtCompactPlays(n) {
  const num = Number(n || 0);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1).replace(/\.0$/, "").replace(".", ",")} Tr`;
  if (num >= 1_000) return `${Math.round(num / 1_000)} N`;
  return String(num);
}

function fmtRelVi(dateStr) {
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
  if (days < 30) return `${Math.floor(days / 7)} tuần trước`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} tháng trước`;
  return `${Math.floor(months / 12)} năm trước`;
}

function normText(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[đĐ]/g, "d")
    .trim()
    .toLowerCase();
}

function songGenreSet(s) {
  const out = new Set();
  if (!s) return out;
  if (s.genre) out.add(normText(s.genre));
  if (s.genre_tags) {
    for (const part of String(s.genre_tags).split(/[·,;]/)) {
      const k = normText(part);
      if (k) out.add(k);
    }
  }
  return out;
}

function readSavedQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem("mh_queue") || "[]");
    if (!Array.isArray(raw)) return [];
    return raw.map(compactSong).filter(Boolean).slice(0, MAX_SAVED_QUEUE);
  } catch {
    return [];
  }
}

let ytApiPromise = null;
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === "function") prev();
      resolve(window.YT);
    };
    const sc = document.createElement("script");
    sc.src = "https://www.youtube.com/iframe_api";
    sc.async = true;
    sc.onerror = () => {
      ytApiPromise = null;
      reject(new Error("YT_API_LOAD_FAILED"));
    };
    document.head.appendChild(sc);
  });
  return ytApiPromise;
}

export function createPlayer(app) {
  const dockEl = document.getElementById("player-dock");
  const audio = document.getElementById("audio-el");
  const titleEl = document.getElementById("player-title");
  const artistEl = document.getElementById("player-artist");
  const coverWrap = document.getElementById("player-cover");
  const timeEl = document.getElementById("player-time");
  const timeMobileEl = document.getElementById("player-time-mobile");
  const seekEl = document.getElementById("player-seek");
  const volEl = document.getElementById("player-volume");

  const btnShuffle = document.getElementById("btn-shuffle");
  const btnPrev = document.getElementById("btn-prev");
  const btnPlay = document.getElementById("btn-play");
  const btnNext = document.getElementById("btn-next");
  const btnMode = document.getElementById("btn-mode");
  const btnMute = document.getElementById("btn-mute");
  const btnSleep = document.getElementById("btn-sleep");
  const btnQueue = document.getElementById("btn-queue");
  const btnClosePlayer = document.getElementById("btn-close-player");

  // Official inline YouTube Watch View / Mini Stage (stays alive so playback never resets on collapse)
  const ytTitleEl = h("div", { class: "yt-stage-title", text: "YouTube chính thức" });
  const ytToggleBtn = h("button", {
    class: "yt-stage-btn",
    type: "button",
    "aria-label": "Mở rộng khung video",
    title: "Mở rộng khung video",
    text: "Mở rộng",
  });
  const ytCloseBtn = h("button", {
    class: "yt-stage-btn",
    type: "button",
    "aria-label": "Đóng trình phát video",
    title: "Đóng",
  }, icon("close"));
  const ytMount = h("div", { id: "yt-player-mount" });

  // Watch View detail body (shown only when expanded in is-watch mode)
  const watchTitleEl = h("h2", { class: "watch-title" });
  const watchMetaEl = h("div", { class: "watch-meta" });
  const watchLikeBtn = h("button", { class: "watch-like-btn", type: "button", "aria-label": "Thích video" });
  const watchCollapseBtn = h("button", {
    class: "watch-collapse-btn",
    type: "button",
    "aria-label": "Thu gọn trình phát",
    title: "Thu gọn",
  }, icon("chevronDown"));
  const watchArtistAvatar = h("div", { class: "watch-artist-avatar" });
  const watchArtistName = h("div", { class: "watch-artist-name" });
  const watchArtistSub = h("div", { class: "watch-artist-sub" });
  const watchArtistBtn = h("button", { class: "watch-sub-btn", type: "button", text: "Xem kênh" });
  const watchInfoBody = h("div", { class: "watch-info-body" });
  const watchRelatedList = h("div", { class: "watch-related-list" });

  const makeWatchAction = (icoName, label, onClick) =>
    h(
      "button",
      { class: "watch-action-btn", type: "button", onClick },
      h("span", { class: "watch-action-ico", "aria-hidden": "true" }, icon(icoName)),
      h("span", { text: label })
    );

  const watchActionsRow = h(
    "div",
    { class: "watch-actions-row" },
    makeWatchAction("listPlus", "Thêm vào", () => {
      const s = currentSong();
      if (s) openAddToPlaylistModal(s, app);
    }),
    makeWatchAction("headphones", "Nền", () => {
      setWatchExpanded(false);
    }),
    makeWatchAction("pip", "Trình phát nổi", () => {
      setWatchExpanded(false);
    }),
    makeWatchAction("share", "Chia sẻ", async () => {
      const s = currentSong();
      if (!s) return;
      const url = `${location.origin}/?q=${encodeURIComponent(s.title)}`;
      try {
        if (navigator.share) await navigator.share({ title: s.title, text: s.artist || "", url });
        else {
          await navigator.clipboard.writeText(url);
          toast("Đã sao chép liên kết chia sẻ");
        }
      } catch {
        // user dismissed share
      }
    })
  );

  const watchBody = h(
    "div",
    { class: "watch-body" },
    h("div", { class: "watch-title-row" }, watchTitleEl, watchCollapseBtn),
    h("div", { class: "watch-meta-row" }, watchMetaEl, watchLikeBtn),
    watchActionsRow,
    h(
      "div",
      { class: "watch-artist-row" },
      watchArtistAvatar,
      h("div", { class: "watch-artist-text" }, watchArtistName, watchArtistSub),
      watchArtistBtn
    ),
    h(
      "div",
      { class: "watch-info-card" },
      h("div", { class: "watch-info-title", text: "Thông tin video" }),
      watchInfoBody
    ),
    h(
      "div",
      { class: "watch-related-section" },
      h("div", { class: "watch-info-title", text: "Video tiếp theo" }),
      watchRelatedList
    )
  );

  const watchDragHandle = h("div", {
    class: "watch-drag-handle",
    "aria-label": "Kéo xuống để thu nhỏ",
    title: "Kéo xuống để thu nhỏ",
  });

  const ytGestureLayer = h("div", {
    class: "yt-gesture-layer",
    "aria-hidden": "true",
  });

  const ytStage = h(
    "div",
    { class: "yt-stage is-mini", hidden: true, role: "region", "aria-label": "Trình phát video YouTube chính thức" },
    h(
      "div",
      { class: "yt-stage-head" },
      ytTitleEl,
      h("div", { class: "yt-stage-actions" }, ytToggleBtn, ytCloseBtn)
    ),
    watchDragHandle,
    h("div", { class: "yt-stage-frame" }, ytMount, ytGestureLayer),
    watchBody
  );
  document.body.appendChild(ytStage);

  let controlsRevealTimer = null;
  function revealYtControlsBriefly(ms = 3500) {
    clearTimeout(controlsRevealTimer);
    ytStage.classList.add("is-controls-open");
    controlsRevealTimer = setTimeout(() => {
      ytStage.classList.remove("is-controls-open");
    }, ms);
  }

  // Smooth swipe/drag-down-to-minimize gesture in Watch View
  function bindWatchDrag(target, { requireTopScroll = false, onTap = null } = {}) {
    let tracking = false;
    let dragging = false;
    let startY = 0;
    let startX = 0;
    let startTime = 0;
    let lastDy = 0;
    let movedDist = 0;

    const resetStageStyle = () => {
      ytStage.style.transition = "";
      ytStage.style.transform = "";
      ytStage.style.opacity = "";
    };

    const onStart = (y, x) => {
      if (state.ytMinimized || ytStage.hidden) return;
      if (requireTopScroll && watchBody.scrollTop > 2) return;
      tracking = true;
      dragging = false;
      startY = y;
      startX = x;
      startTime = Date.now();
      lastDy = 0;
      movedDist = 0;
    };

    const onMove = (y, x, ev) => {
      if (!tracking) return;
      const dy = y - startY;
      const dx = x - startX;
      movedDist = Math.max(movedDist, Math.hypot(dx, dy));
      if (!dragging) {
        if (dy < 8) return;
        if (Math.abs(dy) <= Math.abs(dx)) {
          tracking = false;
          return;
        }
        if (requireTopScroll && watchBody.scrollTop > 2) {
          tracking = false;
          return;
        }
        dragging = true;
        ytStage.style.transition = "none";
      }
      if (ev?.cancelable) ev.preventDefault();
      lastDy = Math.max(0, dy);
      ytStage.style.transform = `translate3d(0, ${lastDy}px, 0)`;
      ytStage.style.opacity = String(Math.max(0.55, 1 - lastDy / 520));
    };

    const onEnd = () => {
      if (!tracking) return;
      const wasDragging = dragging;
      const dy = lastDy;
      const dist = movedDist;
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = dy / elapsed;
      tracking = false;
      dragging = false;
      lastDy = 0;
      movedDist = 0;
      if (!wasDragging) {
        if (onTap && dist < 10 && elapsed < 320) onTap();
        return;
      }
      resetStageStyle();
      if (dy >= 75 || (dy > 35 && velocity > 0.45)) {
        setWatchExpanded(false);
      }
    };

    target.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      onStart(e.touches[0].clientY, e.touches[0].clientX);
    }, { passive: true });
    target.addEventListener("touchmove", (e) => {
      if (e.touches.length !== 1) return;
      onMove(e.touches[0].clientY, e.touches[0].clientX, e);
    }, { passive: false });
    target.addEventListener("touchend", onEnd, { passive: true });
    target.addEventListener("touchcancel", onEnd, { passive: true });

    target.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      onStart(e.clientY, e.clientX);
    });
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      onMove(e.clientY, e.clientX, e);
    });
    window.addEventListener("pointerup", (e) => {
      if (e.pointerType === "touch") return;
      onEnd();
    });
    window.addEventListener("pointercancel", (e) => {
      if (e.pointerType === "touch") return;
      onEnd();
    });
  }

  bindWatchDrag(watchDragHandle);
  bindWatchDrag(ytGestureLayer, {
    onTap: () => revealYtControlsBriefly(3500),
  });
  bindWatchDrag(watchBody, { requireTopScroll: true });

  const savedQueue = readSavedQueue();
  const savedAt = Number(localStorage.getItem("mh_at") ?? "-1");
  const savedPos = Math.max(0, Number(localStorage.getItem("mh_pos") ?? "0") || 0);

  let initialMode = localStorage.getItem("mh_mode") || "shuffle_genre";
  if (!localStorage.getItem("mh_mode_v2")) {
    initialMode = "shuffle_genre";
    localStorage.setItem("mh_mode", initialMode);
    localStorage.setItem("mh_mode_v2", "1");
  }
  if (!MODE_ORDER.includes(initialMode)) initialMode = "shuffle_genre";

  const state = {
    queue: savedQueue,
    at: -1,
    mode: initialMode,
    backStack: [],
    recentIds: [],
    catalogPool: [],
    catalogPoolAt: 0,
    sleepMode: "",
    sleepTimer: null,
    sleepEndsAt: 0,
    heard: 0,
    lastTime: 0,
    lastSavedAt: 0,
    pendingRestorePos: savedPos,
    counted: false,
    seeking: false,
    volume: Math.max(0, Math.min(1, Number(localStorage.getItem("mh_vol") ?? "0.9"))),
    muted: false,
    ytPlayer: null,
    ytReady: false,
    ytAttaching: false,
    ytPendingId: "",
    ytPendingStart: 0,
    ytPendingAutoplay: false,
    ytPlaying: false,
    ytMinimized: true,
    ytTick: null,
    listeners: new Set(),
  };

  // Preload YouTube IFrame API immediately so the first tap plays without delay
  loadYouTubeApi().catch(() => {});

  audio.volume = state.volume;
  volEl.value = String(state.volume);

  function setWatchExpanded(expanded) {
    state.ytMinimized = !expanded;
    clearTimeout(controlsRevealTimer);
    ytStage.classList.remove("is-controls-open");
    ytStage.style.transition = "";
    ytStage.style.transform = "";
    ytStage.style.opacity = "";
    ytStage.classList.toggle("is-mini", !expanded);
    ytStage.classList.toggle("is-watch", expanded);
    document.body.classList.toggle("has-watch-open", expanded && !ytStage.hidden);
    ytToggleBtn.textContent = expanded ? "Thu gọn" : "Mở rộng";
    ytToggleBtn.setAttribute("aria-label", expanded ? "Thu gọn khung video" : "Mở rộng khung video");
    ytToggleBtn.title = expanded ? "Thu gọn khung video" : "Mở rộng khung video";
    if (expanded) updateWatchView();
  }

  function setYtPlaying(playing) {
    state.ytPlaying = Boolean(playing);
    ytStage.classList.toggle("is-playing", Boolean(playing));
    if (!playing) {
      clearTimeout(controlsRevealTimer);
      ytStage.classList.remove("is-controls-open");
    }
  }

  function updateWatchView() {
    const song = currentSong();
    if (!song) return;
    watchTitleEl.textContent = song.title;
    const rel = fmtRelVi(song.created_at);
    const meta = [`${fmtCompactPlays(song.play_count)} xem`, rel || null].filter(Boolean).join(" · ");
    watchMetaEl.textContent = meta || "Music Hub";

    const isFav = app.favoriteIds.has(song.id);
    watchLikeBtn.classList.toggle("is-active", isFav);
    watchLikeBtn.replaceChildren(icon("thumbsUp", isFav), h("span", { text: isFav ? "Đã thích" : "Thích" }));
    watchLikeBtn.onclick = async () => {
      if (!app.me) {
        toast("Đăng nhập để thích video", "error");
        setWatchExpanded(false);
        location.hash = "#/account";
        return;
      }
      try {
        const res = await post(`favorites/${song.id}`);
        if (res.favorited) app.favoriteIds.add(song.id);
        else app.favoriteIds.delete(song.id);
        updateWatchView();
        toast(res.favorited ? "Đã thích video" : "Đã bỏ thích");
      } catch (err) {
        toast(err.message, "error");
      }
    };

    const cover = artworkUrl(song);
    watchArtistAvatar.replaceChildren(safeImg(cover, song.artist || "Nghệ sĩ"));
    watchArtistName.textContent = song.artist || "Nghệ sĩ Việt Nam";
    watchArtistSub.textContent = song.genre || "Kênh phát hành chính thức";
    watchArtistBtn.onclick = () => {
      setWatchExpanded(false);
      location.hash = song.artist ? `#/explore?q=${encodeURIComponent(song.artist)}` : "#/artists";
    };

    watchInfoBody.textContent = "Đang tải thông tin bài hát...";
    get(`songs/${song.id}`)
      .then(({ song: full }) => {
        if (currentSong()?.id !== song.id) return;
        const lines = [
          full.description || null,
          full.attribution ? `Ghi công: ${full.attribution}` : null,
          full.license ? `Giấy phép: ${full.license}` : null,
        ].filter(Boolean);
        watchInfoBody.replaceChildren(
          ...lines.map((t) => h("p", { class: "watch-info-line", text: t }))
        );
      })
      .catch(() => {
        watchInfoBody.textContent = song.genre ? `Thể loại: ${song.genre}` : "Video chính thức trên Music Hub";
      });

    // Populate related / up next videos from current queue (prefer same genre first)
    const curGenres = songGenreSet(song);
    const others = state.queue
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => s && s.id !== song.id);
    others.sort((a, b) => {
      const aMatch = [...songGenreSet(a.s)].some((g) => curGenres.has(g)) ? 0 : 1;
      const bMatch = [...songGenreSet(b.s)].some((g) => curGenres.has(g)) ? 0 : 1;
      return aMatch - bMatch;
    });
    watchRelatedList.replaceChildren(
      ...others.slice(0, 10).map(({ s, idx }) => {
        const metaTxt = [s.artist || "Nghệ sĩ", s.play_count ? `${fmtCompactPlays(s.play_count)} xem` : null]
          .filter(Boolean)
          .join(" · ");
        return h(
          "button",
          {
            class: "watch-related-item",
            type: "button",
            onClick: () => playAt(idx, { autoplay: true, startAt: 0 }),
          },
          h("div", { class: "watch-related-thumb" }, safeImg(artworkUrl(s), s.title)),
          h(
            "div",
            { class: "watch-related-text" },
            h("div", { class: "watch-related-title", text: s.title }),
            h("div", { class: "watch-related-meta", text: metaTxt })
          )
        );
      })
    );
  }

  function closePlayer() {
    savePlaybackPos(true);
    stopYouTube(true);
    audio.pause();
    audio.removeAttribute("src");
    state.at = -1;
    state.ytMinimized = true;
    document.body.classList.remove("has-watch-open");
    ytStage.classList.remove("is-watch");
    ytStage.classList.add("is-mini");
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "none";
    updateMeta();
    updateIcons();
    notify();
  }

  ytToggleBtn.onclick = () => setWatchExpanded(state.ytMinimized);
  watchCollapseBtn.onclick = () => setWatchExpanded(false);
  ytCloseBtn.onclick = closePlayer;
  if (btnClosePlayer) btnClosePlayer.onclick = closePlayer;

  // Allow clicking the bottom mini-dock title/cover to expand Watch View cleanly
  const dockMetaEl = dockEl?.querySelector(".player-meta");
  if (dockMetaEl) {
    dockMetaEl.style.cursor = "pointer";
    dockMetaEl.onclick = () => {
      if (isYouTubeSong()) setWatchExpanded(true);
    };
  }

  function currentSong() {
    return state.at >= 0 ? state.queue[state.at] || null : null;
  }

  function isYouTubeSong(song = currentSong()) {
    return Boolean(song && song.source_type === "youtube" && /^[a-zA-Z0-9_-]{11}$/.test(song.youtube_id || ""));
  }

  function isPlayingNow() {
    return isYouTubeSong() ? state.ytPlaying : !audio.paused;
  }

  function activeTime() {
    if (isYouTubeSong() && state.ytReady && state.ytPlayer?.getCurrentTime) {
      return Number(state.ytPlayer.getCurrentTime()) || 0;
    }
    return Number(audio.currentTime) || 0;
  }

  function activeDuration() {
    if (isYouTubeSong() && state.ytReady && state.ytPlayer?.getDuration) {
      return Number(state.ytPlayer.getDuration()) || Number(currentSong()?.duration) || 0;
    }
    return Number(audio.duration) || Number(currentSong()?.duration) || 0;
  }

  function saveQueueState() {
    try {
      const compact = state.queue.slice(0, MAX_SAVED_QUEUE).map(compactSong).filter(Boolean);
      localStorage.setItem("mh_queue", JSON.stringify(compact));
      localStorage.setItem("mh_at", String(state.at));
    } catch {
      // ignore storage quota errors
    }
  }

  function savePlaybackPos(force = false) {
    const now = Date.now();
    if (!force && now - state.lastSavedAt < 4000) return;
    state.lastSavedAt = now;
    try {
      const pos = Math.max(0, Math.floor(activeTime()));
      localStorage.setItem("mh_pos", String(pos));
    } catch {
      // ignore storage quota errors
    }
  }

  function notify() {
    saveQueueState();
    for (const fn of state.listeners) fn(state);
  }

  function updateIcons() {
    const playing = isPlayingNow();
    btnPlay.replaceChildren(icon(playing ? "pause" : "play", true));
    btnPlay.setAttribute("aria-label", playing ? "Tạm dừng" : "Phát");
    btnPrev.replaceChildren(icon("prev", true));
    btnNext.replaceChildren(icon("next", true));
    btnShuffle.replaceChildren(icon("shuffle"));
    btnMode.replaceChildren(
      icon(state.mode === "one" ? "repeatOne" : state.mode === "shuffle_genre" ? "shuffle" : "repeat")
    );
    btnMode.title = `Chế độ: ${MODE_LABEL[state.mode]}`;
    btnMode.classList.toggle("is-active", state.mode === "shuffle_genre" || state.mode === "all" || state.mode === "one");
    btnMute.replaceChildren(icon(state.muted || state.volume === 0 ? "mute" : "volume"));
    btnSleep.replaceChildren(icon("clock"));
    btnSleep.classList.toggle("is-active", Boolean(state.sleepMode));
    btnQueue.replaceChildren(icon("queue"));
    if (btnClosePlayer) btnClosePlayer.replaceChildren(icon("close"));
  }

  function setMediaPlaybackState(nextState) {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = nextState;
    } catch {
      // Media Session is optional and differs between browsers.
    }
  }

  function updateMediaPosition() {
    if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
    if (!currentSong()) return;
    const dur = activeDuration();
    const pos = activeTime();
    if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(pos) || pos < 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: Number(audio.playbackRate) || 1,
        position: Math.min(pos, dur),
      });
    } catch {
      // Ignore unsupported or temporarily invalid position updates.
    }
  }

  function updateDockVisibility() {
    const hasTrack = Boolean(currentSong());
    if (dockEl) dockEl.hidden = !hasTrack;
    document.body.classList.toggle("has-player", hasTrack);
  }

  function updateMeta() {
    const song = currentSong();
    updateDockVisibility();
    if (!song) {
      titleEl.textContent = "Chọn một bài để nghe";
      artistEl.textContent = "Sẵn sàng phát nhạc";
      coverWrap.replaceChildren(safeImg("/assets/artwork-acoustic.jpg", "Ảnh bìa mặc định"));
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
        setMediaPlaybackState("none");
      }
      return;
    }
    titleEl.textContent = song.title;
    artistEl.textContent = song.artist || "";
    ytTitleEl.textContent = song.artist ? `${song.title} — ${song.artist}` : song.title;
    const cover = artworkUrl(song);
    coverWrap.replaceChildren(safeImg(cover, song.title));
    if (!state.ytMinimized) updateWatchView();
    if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      const absCover = cover.startsWith("http") ? cover : new URL(cover, location.origin).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist || "Music Hub",
        album: song.album_title || "Music Hub",
        artwork: [96, 128, 192, 256, 384, 512].map((size) => ({
          src: absCover,
          sizes: `${size}x${size}`,
        })),
      });
      setMediaPlaybackState(isPlayingNow() ? "playing" : "paused");
    }
  }

  function formatTimePair(cur, dur) {
    const fmt = (v) => {
      const s = Math.max(0, Math.floor(Number(v) || 0));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    return `${fmt(cur)} / ${fmt(dur)}`;
  }

  function syncSeekUi(cur, dur) {
    const safeCur = Math.max(0, Number(cur) || 0);
    const safeDur = Math.max(0, Number(dur) || 0);
    const pct = safeDur > 0 ? Math.min(100, Math.max(0, (safeCur / safeDur) * 100)) : 0;
    if (!state.seeking) {
      seekEl.value = String(pct);
    }
    seekEl.style.setProperty("--seek-pct", `${pct}%`);
    const label = formatTimePair(safeCur, safeDur);
    if (timeEl) timeEl.textContent = label;
    if (timeMobileEl) timeMobileEl.textContent = label;
  }

  function trackHeardTime(cur, dur) {
    const delta = cur - state.lastTime;
    state.lastTime = cur;
    if (delta > 0 && delta < 2.5) state.heard += delta;
    const song = currentSong();
    if (app.me && !state.counted && song && dur > 0 && state.heard >= Math.min(30, dur / 2)) {
      state.counted = true;
      post(`history/${song.id}`).catch(() => {});
    }
  }

  function handleTrackEnded() {
    savePlaybackPos(true);
    if (state.sleepMode === "end") {
      state.sleepMode = "";
      updateIcons();
      return;
    }
    if (state.mode === "one") playAt(state.at);
    else if (state.mode !== "single") step(1);
  }

  function stopYtTick() {
    clearInterval(state.ytTick);
    state.ytTick = null;
  }

  function startYtTick() {
    stopYtTick();
    const tick = () => {
      if (!isYouTubeSong() || !state.ytReady || !state.ytPlayer) {
        stopYtTick();
        return;
      }
      const cur = activeTime();
      const dur = activeDuration();
      syncSeekUi(cur, dur);
      savePlaybackPos(false);
      updateMediaPosition();
      trackHeardTime(cur, dur);
    };
    tick();
    state.ytTick = setInterval(tick, 250);
  }

  function applyVolumeToYt() {
    if (!state.ytReady || !state.ytPlayer) return;
    try {
      state.ytPlayer.setVolume(Math.round(state.volume * 100));
      if (state.muted || state.volume === 0) state.ytPlayer.mute();
      else state.ytPlayer.unMute();
    } catch {
      // ignore
    }
  }

  function stopYouTube(hideStage = true) {
    stopYtTick();
    setYtPlaying(false);
    state.ytPendingAutoplay = false;
    if (state.ytReady && state.ytPlayer?.pauseVideo) {
      try {
        state.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
    if (hideStage) ytStage.hidden = true;
  }

  function buildYouTubeEmbedUrl(videoId, startAt = 0, autoplay = true) {
    const params = new URLSearchParams({
      enablejsapi: "1",
      playsinline: "1",
      rel: "0",
      controls: "1",
      autoplay: autoplay ? "1" : "0",
      start: String(Math.max(0, Math.floor(startAt))),
      origin: location.origin,
      widget_referrer: location.href,
    });
    return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;
  }

  function attachYtEvents(YT, target, videoId) {
    state.ytPlayer = new YT.Player(target, {
      events: {
        onReady: (ev) => {
          state.ytReady = true;
          state.ytAttaching = false;
          const iframe = state.ytPlayer?.getIframe?.();
          if (iframe) {
            iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen; accelerometer; clipboard-write; gyroscope; web-share");
            iframe.setAttribute("allowfullscreen", "");
            iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
          }
          applyVolumeToYt();
          const targetId = state.ytPendingId;
          if (targetId && targetId !== videoId) {
            if (state.ytPendingAutoplay) {
              state.ytPlayer.loadVideoById({ videoId: targetId, startSeconds: state.ytPendingStart });
              state.ytPlayer.playVideo?.();
            } else {
              state.ytPlayer.cueVideoById({ videoId: targetId, startSeconds: state.ytPendingStart });
            }
          } else if (state.ytPendingAutoplay) {
            const pState = ev?.target?.getPlayerState?.();
            if (pState === YT.PlayerState.PLAYING) {
              setYtPlaying(true);
              startYtTick();
              updateIcons();
            } else {
              try {
                state.ytPlayer.playVideo();
              } catch {
                // ignore
              }
            }
          }
        },
        onStateChange: (ev) => {
          if (!isYouTubeSong()) return;
          const st = ev.data;
          if (st === YT.PlayerState.PLAYING) {
            setYtPlaying(true);
            startYtTick();
            updateIcons();
            if ("mediaSession" in navigator) setMediaPlaybackState("playing");
          } else if (st === YT.PlayerState.PAUSED) {
            setYtPlaying(false);
            stopYtTick();
            savePlaybackPos(true);
            updateIcons();
            if ("mediaSession" in navigator) setMediaPlaybackState("paused");
          } else if (st === YT.PlayerState.BUFFERING && state.ytPendingAutoplay) {
            setYtPlaying(true);
            updateIcons();
          } else if ((st === YT.PlayerState.CUED || st === -1) && state.ytPendingAutoplay) {
            try {
              state.ytPlayer.playVideo();
            } catch {
              // ignore
            }
          } else if (st === YT.PlayerState.ENDED) {
            setYtPlaying(false);
            stopYtTick();
            handleTrackEnded();
          }
        },
        onError: (ev) => {
          setYtPlaying(false);
          stopYtTick();
          updateIcons();
          const code = ev?.data;
          const msg =
            code === 101 || code === 150
              ? "Video này đã tắt chế độ phát nhúng từ chủ sở hữu. Vui lòng chuyển sang bài tiếp theo."
              : "Không tải được video YouTube này. Bạn có thể chuyển sang bài tiếp theo.";
          toast(msg, "error");
        },
      },
    });
  }

  let ytMountAt = 0;

  function resetYtPlayer() {
    stopYtTick();
    setYtPlaying(false);
    if (state.ytPlayer?.destroy) {
      try {
        state.ytPlayer.destroy();
      } catch {
        // ignore
      }
    }
    state.ytPlayer = null;
    state.ytReady = false;
    state.ytAttaching = false;
    ytMountAt = 0;
  }

  function ensureYouTubeAndLoad(videoId, { autoplay = true, startAt = 0 } = {}) {
    ytStage.hidden = false;
    const prevPendingId = state.ytPendingId;
    state.ytPendingId = videoId;
    state.ytPendingStart = Math.max(0, Math.floor(startAt));
    state.ytPendingAutoplay = autoplay;

    // Sync visibility class BEFORE mounting iframe so browsers grant autoplay eligibility
    ytStage.classList.toggle("is-mini", state.ytMinimized);
    ytStage.classList.toggle("is-watch", !state.ytMinimized);
    document.body.classList.toggle("has-watch-open", !state.ytMinimized);

    if (state.ytReady && state.ytPlayer?.loadVideoById) {
      applyVolumeToYt();
      try {
        if (autoplay) {
          state.ytPlayer.loadVideoById({ videoId, startSeconds: state.ytPendingStart });
          state.ytPlayer.playVideo?.();
          setYtPlaying(true);
          startYtTick();
          updateIcons();
        } else {
          state.ytPlayer.cueVideoById({ videoId, startSeconds: state.ytPendingStart });
        }
        return;
      } catch {
        // Stale bridge — tear down and mount a clean iframe below
        resetYtPlayer();
      }
    } else if (state.ytPlayer || state.ytAttaching) {
      // Avoid destroying an iframe that just started loading the exact same video
      if (prevPendingId === videoId && Date.now() - ytMountAt < 2500) {
        return;
      }
      // Previous iframe was stuck or for a different song; replace cleanly
      resetYtPlayer();
    }

    // Mount a fresh iframe SYNCHRONOUSLY inside the click gesture so playback begins in ONE click
    const iframe = document.createElement("iframe");
    iframe.id = "yt-player-iframe";
    iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen; accelerometer; clipboard-write; gyroscope; web-share");
    iframe.setAttribute("allowfullscreen", "");
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    iframe.setAttribute("title", "Trình phát video YouTube");
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.border = "0";
    iframe.src = buildYouTubeEmbedUrl(videoId, state.ytPendingStart, autoplay);
    ytMount.replaceChildren(iframe);
    ytMountAt = Date.now();

    if (autoplay) {
      setYtPlaying(true);
      updateIcons();
      if ("mediaSession" in navigator) setMediaPlaybackState("playing");
      setTimeout(() => {
        if (state.ytPendingId !== videoId || !state.ytPendingAutoplay || !state.ytReady || !state.ytPlayer?.getPlayerState) return;
        const st = state.ytPlayer.getPlayerState();
        if (st === -1 || st === 5) {
          try {
            state.ytPlayer.playVideo();
          } catch {
            // ignore
          }
        } else if (st === 1) {
          startYtTick();
        }
      }, 900);
    }

    state.ytAttaching = true;

    if (window.YT?.Player) {
      attachYtEvents(window.YT, iframe, videoId);
      return;
    }

    loadYouTubeApi()
      .then((YT) => {
        if (state.ytPlayer || document.getElementById("yt-player-iframe") !== iframe) return;
        attachYtEvents(YT, iframe, videoId);
      })
      .catch(() => {
        state.ytAttaching = false;
        toast("Không tải được trình phát YouTube. Vui lòng kiểm tra kết nối mạng.", "error");
      });
  }

  function playAt(index, { autoplay = true, startAt = 0, pushHistory = true, openWatch = false } = {}) {
    const song = state.queue[index];
    if (!song) return;
    const prevSong = currentSong();
    if (pushHistory && prevSong && prevSong.id !== song.id) {
      state.backStack.push(prevSong.id);
      if (state.backStack.length > 50) state.backStack.shift();
    }
    state.recentIds = [song.id, ...state.recentIds.filter((id) => id !== song.id)].slice(0, 12);

    state.at = index;
    state.heard = 0;
    state.lastTime = 0;
    state.counted = false;
    state.pendingRestorePos = Math.max(0, Number(startAt) || 0);
    syncSeekUi(state.pendingRestorePos, song.duration || 0);

    if (isYouTubeSong(song)) {
      audio.pause();
      audio.removeAttribute("src");
      if (openWatch) {
        ytStage.hidden = false;
        setWatchExpanded(true);
      }
      updateMeta();
      updateIcons();
      notify();
      ensureYouTubeAndLoad(song.youtube_id, { autoplay, startAt: state.pendingRestorePos });
      return;
    }

    stopYouTube(true);
    // Direct HTTPS audio streams play through the native audio element, allowing
    // Safari/iOS to expose lock-screen controls. Legacy R2-backed rows keep the API fallback.
    const directAudioUrl = /^https:\/\//i.test(song.source_url || "") ? song.source_url : "";
    audio.src = directAudioUrl || `/api/audio/${song.id}`;
    audio.load();
    if (autoplay) {
      audio.play().catch((err) => {
        if (err?.name === "NotAllowedError") {
          toast("Trình duyệt chặn tự phát. Nhấn nút Phát để nghe nhạc.");
        }
      });
    }
    updateMeta();
    updateIcons();
    notify();
  }

  function isBackgroundAudioSong(song) {
    if (!song || song.source_type !== "audio") return false;
    try {
      const url = new URL(song.source_url || "");
      return url.protocol === "https:" && Boolean(url.hostname);
    } catch {
      return false;
    }
  }

  function playList(list, index = 0, opts = {}) {
    if (!list?.length) return;
    let playableList = list;
    let targetIdx = Math.max(0, Math.min(index, list.length - 1));

    if (opts.background) {
      setWatchExpanded(false);
      const selectedSong = list[targetIdx];
      if (!isBackgroundAudioSong(selectedSong)) {
        toast("Bài này chưa có luồng âm thanh HTTPS trực tiếp để phát nền. Vui lòng chọn bài có nhãn Phát nền.", "error");
        return;
      }
      playableList = list.filter(isBackgroundAudioSong);
      targetIdx = playableList.indexOf(selectedSong);
    }

    state.queue = [...playableList];
    playAt(targetIdx, { openWatch: Boolean(opts.openWatch) });
  }

  function togglePlay() {
    const song = currentSong();
    if (!song) {
      if (state.queue.length) playAt(0);
      else toast("Chưa có bài hát trong hàng đợi");
      return;
    }
    if (isYouTubeSong(song)) {
      if (ytStage.hidden || !state.ytReady || !state.ytPlayer) {
        ensureYouTubeAndLoad(song.youtube_id, { autoplay: true, startAt: state.pendingRestorePos || activeTime() });
        return;
      }
      const pState = state.ytPlayer.getPlayerState?.();
      if (pState === 1) {
        state.ytPendingAutoplay = false;
        state.ytPlayer.pauseVideo();
      } else {
        state.ytPendingAutoplay = true;
        state.ytPlayer.playVideo();
        startYtTick();
      }
      return;
    }
    if (!audio.getAttribute("src") || audio.error) {
      playAt(state.at, { autoplay: true, startAt: state.pendingRestorePos || audio.currentTime || 0 });
      return;
    }
    if (audio.paused) {
      audio.play().catch((err) => {
        if (err?.name === "NotAllowedError") {
          toast("Trình duyệt chặn tự phát. Nhấn lại nút Phát để nghe nhạc.");
        } else if (err?.name !== "AbortError" && err?.name !== "NotSupportedError") {
          toast("Không phát được bài hát này. Vui lòng thử lại.", "error");
        }
      });
    } else {
      audio.pause();
    }
  }

  async function ensureCatalogPool() {
    const now = Date.now();
    if (state.catalogPool.length && now - state.catalogPoolAt < 10 * 60 * 1000) {
      return state.catalogPool;
    }
    try {
      const res = await get("songs?limit=100");
      if (Array.isArray(res?.items) && res.items.length) {
        state.catalogPool = res.items.map(compactSong).filter(Boolean);
        state.catalogPoolAt = now;
      }
    } catch {
      // keep existing pool
    }
    return state.catalogPool;
  }

  // Preload catalog pool in the background so genre-matched random Next works instantly on first tap
  ensureCatalogPool().catch(() => {});

  function pickRandomFrom(list) {
    if (!list.length) return null;
    const fresh = list.filter((s) => !state.recentIds.includes(s.id));
    const pool = fresh.length ? fresh : list;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function findSameGenreCandidate(cur, candidates) {
    if (!cur || !candidates.length) return null;
    const curPrimary = normText(cur.genre);
    const curTags = songGenreSet(cur);
    const others = candidates.filter((s) => s && s.id !== cur.id);
    if (!others.length) return null;

    if (curPrimary) {
      const exactPrimary = others.filter((s) => normText(s.genre) === curPrimary);
      if (exactPrimary.length) return pickRandomFrom(exactPrimary);
    }
    if (curTags.size) {
      const overlap = others.filter((s) => {
        const sTags = songGenreSet(s);
        for (const t of curTags) {
          if (sTags.has(t)) return true;
        }
        return false;
      });
      if (overlap.length) return pickRandomFrom(overlap);
    }
    return null;
  }

  function playSongItem(picked) {
    if (!picked) return false;
    const existingIdx = state.queue.findIndex((s) => s.id === picked.id);
    if (existingIdx >= 0) {
      playAt(existingIdx);
      return true;
    }
    const insertAt = Math.max(0, state.at + 1);
    state.queue.splice(insertAt, 0, picked);
    playAt(insertAt);
    return true;
  }

  function stepNextByGenre() {
    const cur = currentSong();
    // Combine current queue + cached full catalog (deduped by id) so random pick always finds same-genre songs
    const combinedMap = new Map();
    for (const s of state.queue) combinedMap.set(s.id, s);
    for (const s of state.catalogPool) {
      if (!combinedMap.has(s.id)) combinedMap.set(s.id, s);
    }
    const combined = [...combinedMap.values()];

    let picked = findSameGenreCandidate(cur, combined);
    if (picked) {
      playSongItem(picked);
      return;
    }

    // If catalog pool isn't loaded yet, fetch it synchronously after click (fallback still plays random track)
    if (!state.catalogPool.length) {
      ensureCatalogPool().then((pool) => {
        const nextPick =
          findSameGenreCandidate(cur, pool) ||
          pickRandomFrom(pool.filter((s) => !cur || s.id !== cur.id));
        if (nextPick) playSongItem(nextPick);
        else toast("Chưa có bài hát khác để chuyển tiếp.");
      });
      return;
    }

    // Genuine single-song genre fallback: pick any other random song from catalog
    picked = pickRandomFrom(combined.filter((s) => !cur || s.id !== cur.id));
    if (picked) {
      playSongItem(picked);
      return;
    }
    toast("Chưa có bài hát khác để chuyển tiếp.");
  }

  function step(delta, { manual = false } = {}) {
    if (!state.queue.length && !state.catalogPool.length) return;

    if (delta < 0) {
      while (state.backStack.length) {
        const prevId = state.backStack.pop();
        const prevIdx = state.queue.findIndex((s) => s.id === prevId);
        if (prevIdx >= 0 && prevIdx !== state.at) {
          playAt(prevIdx, { pushHistory: false });
          return;
        }
      }
      if (state.queue.length > 1) {
        const prev = (state.at - 1 + state.queue.length) % state.queue.length;
        playAt(prev, { pushHistory: false });
      }
      return;
    }

    // Random next matching current video's genre
    if (state.mode === "shuffle_genre" || (manual && state.at >= state.queue.length - 1)) {
      stepNextByGenre();
      return;
    }

    let next = state.at + delta;
    if (state.mode === "all" && state.queue.length) {
      next = (next + state.queue.length) % state.queue.length;
    }
    if (next >= 0 && next < state.queue.length) playAt(next);
    else if (manual) stepNextByGenre();
  }

  function addNext(song) {
    if (!song) return;
    if (!state.queue.length) {
      state.queue.push(song);
      state.at = 0;
      updateMeta();
      notify();
      toast(`Đã thêm "${song.title}" vào hàng đợi`, "ok");
      return;
    }
    state.queue.splice(state.at + 1, 0, song);
    notify();
    toast(`Sẽ phát tiếp theo: "${song.title}"`, "ok");
  }

  function addToQueue(song) {
    if (!song) return;
    state.queue.push(song);
    if (state.at === -1) {
      state.at = 0;
      updateMeta();
    }
    notify();
    toast(`Đã thêm "${song.title}" vào hàng đợi`, "ok");
  }

  function shuffleQueue() {
    if (state.queue.length <= state.at + 2) {
      toast("Cần ít nhất 2 bài tiếp theo để trộn");
      return;
    }
    for (let i = state.queue.length - 1; i > state.at + 1; i--) {
      const j = state.at + 1 + Math.floor(Math.random() * (i - state.at));
      [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
    }
    notify();
    toast("Đã trộn các bài sắp phát", "ok");
  }

  function removeAt(index) {
    if (index < 0 || index >= state.queue.length) return;
    const wasCurrent = index === state.at;
    state.queue.splice(index, 1);
    if (index < state.at) state.at--;
    else if (wasCurrent) {
      if (state.queue.length === 0) {
        audio.pause();
        audio.removeAttribute("src");
        stopYouTube(true);
        state.at = -1;
        state.pendingRestorePos = 0;
        savePlaybackPos(true);
      } else {
        state.at = Math.min(state.at, state.queue.length - 1);
        playAt(state.at);
        return;
      }
    }
    updateMeta();
    updateIcons();
    notify();
  }

  function moveItem(from, to) {
    if (to < 0 || to >= state.queue.length) return;
    const [item] = state.queue.splice(from, 1);
    state.queue.splice(to, 0, item);
    if (state.at === from) state.at = to;
    else if (from < state.at && to >= state.at) state.at--;
    else if (from > state.at && to <= state.at) state.at++;
    notify();
  }

  function setSleep(val) {
    clearTimeout(state.sleepTimer);
    state.sleepTimer = null;
    state.sleepEndsAt = 0;
    state.sleepMode = val || "";
    if (val && val !== "end") {
      const mins = Number(val);
      if (mins > 0) {
        state.sleepEndsAt = Date.now() + mins * 60000;
        state.sleepTimer = setTimeout(() => {
          audio.pause();
          stopYouTube(false);
          state.sleepMode = "";
          state.sleepEndsAt = 0;
          updateIcons();
          toast("Đã tạm dừng nhạc theo hẹn giờ");
        }, mins * 60000);
        toast(`Đã hẹn giờ tắt sau ${mins} phút`, "ok");
      }
    } else if (val === "end") {
      toast("Sẽ dừng phát khi kết thúc bài hiện tại", "ok");
    } else {
      toast("Đã hủy hẹn giờ tắt");
    }
    updateIcons();
  }

  function sleepStatusText() {
    if (!state.sleepMode) return "Chưa đặt hẹn giờ tắt.";
    if (state.sleepMode === "end") return "Đang hẹn dừng khi kết thúc bài hát hiện tại.";
    if (state.sleepEndsAt > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((state.sleepEndsAt - Date.now()) / 60000));
      return `Nhạc sẽ tự tắt sau khoảng ${minsLeft} phút nữa.`;
    }
    return "Chưa đặt hẹn giờ tắt.";
  }

  function openSheet(title, contentBuilder) {
    const root = document.getElementById("sheet-root");
    const close = () => {
      root.hidden = true;
      root.replaceChildren();
    };
    const body = h("div", { class: "sheet-body" });
    contentBuilder(body, close);
    const panel = h(
      "div",
      { class: "sheet-panel", role: "dialog", "aria-modal": "true", "aria-label": title },
      h(
        "div",
        { class: "sheet-head" },
        h("h2", { class: "modal-title", text: title }),
        h("button", { class: "icon-btn", type: "button", "aria-label": "Đóng", onClick: close }, icon("close"))
      ),
      body
    );
    root.replaceChildren(panel);
    root.hidden = false;
    root.onclick = (e) => {
      if (e.target === root) close();
    };
  }

  function openQueueSheet() {
    openSheet("Hàng đợi phát", (body) => {
      const render = () => {
        if (!state.queue.length) {
          body.replaceChildren(
            h("p", { style: "color:var(--ink-muted);text-align:center;padding:24px 0", text: "Hàng đợi đang trống." })
          );
          return;
        }
        const controls = h(
          "div",
          { style: "display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap" },
          h("button", { class: "btn btn-sm", type: "button", onClick: () => { shuffleQueue(); render(); }, text: "Trộn tiếp theo" }),
          h("button", {
            class: "btn btn-sm btn-danger",
            type: "button",
            onClick: async () => {
              const ok = await confirmDialog(
                "Xóa hàng đợi phát",
                "Bạn có chắc muốn xóa toàn bộ bài hát khỏi hàng đợi hiện tại?",
                "Xóa tất cả",
                true
              );
              if (!ok) return;
              state.queue = [];
              state.at = -1;
              state.pendingRestorePos = 0;
              audio.pause();
              audio.removeAttribute("src");
              stopYouTube(true);
              savePlaybackPos(true);
              updateMeta();
              updateIcons();
              notify();
              render();
              toast("Đã xóa hàng đợi phát");
            },
            text: "Xóa hàng đợi",
          })
        );
        const list = h("div", { class: "track-list" });
        state.queue.forEach((s, i) => {
          list.appendChild(
            h(
              "div",
              { class: `track-row ${i === state.at ? "is-playing" : ""}` },
              h("button", { class: "track-art", type: "button", onClick: () => { playAt(i); render(); }, "aria-label": `Phát ${s.title}` }, safeImg(artworkUrl(s), s.title)),
              h(
                "div",
                { class: "track-main" },
                h("button", { class: "track-title-btn", type: "button", onClick: () => { playAt(i); render(); }, text: s.title }),
                s.artist ? h("div", { class: "track-artist", text: s.artist }) : null,
                h(
                  "div",
                  { class: "track-meta track-meta-tags" },
                  metaTags([
                    s.genre || null,
                    isYouTubeSong(s) ? "YouTube" : null,
                    s.duration > 0 ? formatDuration(s.duration) : null,
                  ])
                )
              ),
              h(
                "div",
                { class: "track-actions" },
                i > 0
                  ? h("button", { class: "icon-btn", type: "button", "aria-label": "Đưa lên", title: "Đưa lên", onClick: () => { moveItem(i, i - 1); render(); } }, icon("up"))
                  : null,
                i < state.queue.length - 1
                  ? h("button", { class: "icon-btn", type: "button", "aria-label": "Đưa xuống", title: "Đưa xuống", onClick: () => { moveItem(i, i + 1); render(); } }, icon("down"))
                  : null,
                h("button", { class: "icon-btn", type: "button", "aria-label": "Xóa khỏi hàng đợi", title: "Xóa khỏi hàng đợi", onClick: () => { removeAt(i); render(); } }, icon("trash"))
              )
            )
          );
        });
        body.replaceChildren(controls, list);
      };
      render();
    });
  }

  function openSleepSheet() {
    openSheet("Hẹn giờ tắt nhạc & chế độ phát", (body, close) => {
      const customInput = h("input", { class: "input", type: "number", min: "1", max: "480", placeholder: "Số phút tùy chỉnh (1–480)" });
      const modeSelect = h(
        "select",
        {
          class: "select",
          onChange: (e) => {
            state.mode = e.target.value;
            localStorage.setItem("mh_mode", state.mode);
            updateIcons();
            toast(`Chế độ phát: ${MODE_LABEL[state.mode]}`);
          },
        },
        ...MODE_ORDER.map((m) => h("option", { value: m, selected: state.mode === m, text: MODE_LABEL[m] }))
      );

      const presets = [
        ["", "Không hẹn giờ"],
        ["15", "15 phút"],
        ["30", "30 phút"],
        ["45", "45 phút"],
        ["60", "60 phút"],
        ["end", "Hết bài hiện tại"],
      ];

      body.replaceChildren(
        h("div", { class: "field", style: "margin-bottom:20px" }, h("label", { text: "Chế độ lặp / phát" }), modeSelect),
        h("div", { style: "font-size:13px;font-weight:600;color:var(--ink-secondary);margin-bottom:4px", text: "Hẹn giờ tắt nhạc" }),
        h("p", { style: "font-size:13px;color:var(--ink-muted);margin-bottom:12px", text: sleepStatusText() }),
        h(
          "div",
          { style: "display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:16px" },
          ...presets.map(([val, label]) =>
            h("button", {
              class: `btn btn-sm ${state.sleepMode === val ? "btn-primary" : ""}`,
              type: "button",
              onClick: () => { setSleep(val); close(); },
              text: label,
            })
          )
        ),
        h(
          "form",
          {
            style: "display:flex;gap:8px",
            onSubmit: (e) => {
              e.preventDefault();
              const mins = Number(customInput.value);
              if (mins >= 1 && mins <= 480) {
                setSleep(String(Math.round(mins)));
                close();
              } else {
                toast("Vui lòng nhập từ 1 đến 480 phút", "error");
              }
            },
          },
          customInput,
          h("button", { class: "btn btn-primary btn-sm", type: "submit", text: "Đặt" })
        )
      );
    });
  }

  // Native <audio> events
  audio.addEventListener("loadedmetadata", () => {
    const dur = audio.duration || 0;
    if (state.pendingRestorePos > 0 && dur > 0) {
      audio.currentTime = Math.min(state.pendingRestorePos, Math.max(0, dur - 1));
      state.pendingRestorePos = 0;
    }
    timeEl.textContent = formatTimePair(audio.currentTime || 0, dur);
    updateMediaPosition();
  });
  audio.addEventListener("play", () => {
    updateIcons();
    if ("mediaSession" in navigator) setMediaPlaybackState("playing");
  });
  audio.addEventListener("playing", () => {
    updateIcons();
    if ("mediaSession" in navigator) setMediaPlaybackState("playing");
    updateMediaPosition();
  });
  audio.addEventListener("pause", () => {
    updateIcons();
    savePlaybackPos(true);
    if ("mediaSession" in navigator) setMediaPlaybackState("paused");
  });
  audio.addEventListener("error", () => {
    if (currentSong() && !isYouTubeSong()) {
      updateIcons();
      artistEl.textContent = navigator.onLine
        ? "Bài hát hiện không khả dụng hoặc lỗi tải tệp"
        : "Đang mất kết nối mạng";
      toast(
        navigator.onLine
          ? "Không tải được bài hát này. Bạn có thể chuyển sang bài tiếp theo."
          : "Mất kết nối mạng, vui lòng kiểm tra Internet.",
        "error"
      );
    }
  });
  audio.addEventListener("loadedmetadata", () => {
    if (isYouTubeSong()) return;
    syncSeekUi(audio.currentTime || 0, audio.duration || currentSong()?.duration || 0);
  });
  audio.addEventListener("durationchange", () => {
    if (isYouTubeSong()) return;
    syncSeekUi(audio.currentTime || 0, audio.duration || currentSong()?.duration || 0);
  });
  audio.addEventListener("timeupdate", () => {
    if (isYouTubeSong()) return;
    const dur = audio.duration || currentSong()?.duration || 0;
    const cur = audio.currentTime || 0;
    syncSeekUi(cur, dur);
    savePlaybackPos(false);
    updateMediaPosition();
    trackHeardTime(cur, dur);
  });
  audio.addEventListener("ended", () => {
    if (!isYouTubeSong()) handleTrackEnded();
  });

  // Persist position when the browser backgrounds or freezes the page.
  // Deliberately do not pause on visibility changes: direct audio may continue in background.
  window.addEventListener("pagehide", () => savePlaybackPos(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      // Do not pause the native audio element: browsers may continue it in the background.
      savePlaybackPos(true);
      return;
    }
    if (isYouTubeSong() && state.ytReady && state.ytPlayer) {
      const pState = state.ytPlayer.getPlayerState?.();
      if (pState === 1) {
        setYtPlaying(true);
        startYtTick();
      } else if (pState === 2) {
        setYtPlaying(false);
        stopYtTick();
      }
      syncSeekUi(activeTime(), activeDuration());
      updateIcons();
    } else if (!isYouTubeSong() && currentSong()) {
      syncSeekUi(audio.currentTime || 0, audio.duration || currentSong()?.duration || 0);
      setMediaPlaybackState(audio.paused ? "paused" : "playing");
      updateMediaPosition();
      updateIcons();
    }
  });
  window.addEventListener("beforeunload", () => savePlaybackPos(true));

  seekEl.addEventListener("input", () => {
    state.seeking = true;
    const dur = activeDuration();
    const pct = Math.min(100, Math.max(0, Number(seekEl.value) || 0));
    seekEl.style.setProperty("--seek-pct", `${pct}%`);
    if (dur > 0) {
      const target = (pct / 100) * dur;
      if (isYouTubeSong() && state.ytReady && state.ytPlayer?.seekTo) {
        state.ytPlayer.seekTo(target, true);
      } else {
        audio.currentTime = target;
      }
      const label = formatTimePair(target, dur);
      if (timeEl) timeEl.textContent = label;
      if (timeMobileEl) timeMobileEl.textContent = label;
    }
  });
  seekEl.addEventListener("change", () => {
    state.seeking = false;
    savePlaybackPos(true);
    updateMediaPosition();
  });

  volEl.addEventListener("input", () => {
    const v = Number(volEl.value);
    state.volume = v;
    state.muted = v === 0;
    audio.volume = v;
    audio.muted = state.muted;
    applyVolumeToYt();
    localStorage.setItem("mh_vol", String(v));
    updateIcons();
  });

  btnPlay.onclick = togglePlay;
  btnPrev.onclick = () => step(-1, { manual: true });
  btnNext.onclick = () => step(1, { manual: true });
  btnShuffle.onclick = () => {
    state.mode = "shuffle_genre";
    localStorage.setItem("mh_mode", state.mode);
    localStorage.setItem("mh_mode_v2", "1");
    updateIcons();
    toast("Chế độ: Ngẫu nhiên theo thể loại đang phát", "ok");
  };
  btnMode.onclick = () => {
    const idx = MODE_ORDER.indexOf(state.mode);
    state.mode = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
    localStorage.setItem("mh_mode", state.mode);
    updateIcons();
    toast(`Chế độ phát: ${MODE_LABEL[state.mode]}`);
  };
  btnMute.onclick = () => {
    state.muted = !state.muted;
    audio.muted = state.muted;
    applyVolumeToYt();
    updateIcons();
  };
  btnSleep.onclick = openSleepSheet;
  btnQueue.onclick = openQueueSheet;

  if ("mediaSession" in navigator) {
    const handlers = [
      ["play", () => togglePlay()],
      ["pause", () => { if (isPlayingNow()) togglePlay(); }],
      ["stop", () => {
        audio.pause();
        stopYouTube(false);
        savePlaybackPos(true);
        updateIcons();
        if ("mediaSession" in navigator) setMediaPlaybackState("paused");
      }],
      ["previoustrack", () => step(-1, { manual: true })],
      ["nexttrack", () => step(1, { manual: true })],
      [
        "seekto",
        (details) => {
          const dur = activeDuration();
          if (details?.seekTime != null && Number.isFinite(dur) && dur > 0) {
            const target = Math.max(0, Math.min(details.seekTime, dur));
            if (isYouTubeSong() && state.ytReady && state.ytPlayer?.seekTo) state.ytPlayer.seekTo(target, true);
            else if (details?.fastSeek && typeof audio.fastSeek === "function") audio.fastSeek(target);
            else audio.currentTime = target;
            updateMediaPosition();
          }
        },
      ],
      [
        "seekbackward",
        (details) => {
          const target = Math.max(0, activeTime() - (details?.seekOffset || 10));
          if (isYouTubeSong() && state.ytReady && state.ytPlayer?.seekTo) state.ytPlayer.seekTo(target, true);
          else audio.currentTime = target;
          updateMediaPosition();
        },
      ],
      [
        "seekforward",
        (details) => {
          const dur = activeDuration() || Infinity;
          const target = Math.min(dur, activeTime() + (details?.seekOffset || 10));
          if (isYouTubeSong() && state.ytReady && state.ytPlayer?.seekTo) state.ytPlayer.seekTo(target, true);
          else audio.currentTime = target;
          updateMediaPosition();
        },
      ],
    ];
    for (const [action, fn] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // ignore unsupported handlers
      }
    }
  }

  // Restore saved song metadata and time preview without auto-playing
  updateIcons();
  updateMeta();
  if (currentSong()) {
    const restoredDur = currentSong().duration || 0;
    syncSeekUi(state.pendingRestorePos, restoredDur);
  }

  return {
    state,
    currentSong,
    playList,
    playAt,
    togglePlay,
    addNext,
    addToQueue,
    removeAt,
    moveItem,
    shuffleQueue,
    openQueueSheet,
    openSleepSheet,
    subscribe(fn) {
      state.listeners.add(fn);
      return () => state.listeners.delete(fn);
    },
  };
}
