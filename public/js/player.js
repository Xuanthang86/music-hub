import { post } from "./api.js";
import { artworkUrl, confirmDialog, formatDuration, h, icon, metaTags, safeImg, toast } from "./ui.js";

const MODE_ORDER = ["queue", "all", "one", "single"];
const MODE_LABEL = {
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
    duration: Number(s.duration) || 0,
    source_type: s.source_type === "youtube" ? "youtube" : "audio",
    youtube_id: String(s.youtube_id || ""),
    source_url: String(s.source_url || ""),
    album_title: String(s.album_title || ""),
    cover_key: String(s.cover_key || ""),
    album_cover_key: String(s.album_cover_key || ""),
    album_cover_url: String(s.album_cover_url || ""),
  };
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
  const audio = document.getElementById("audio-el");
  const titleEl = document.getElementById("player-title");
  const artistEl = document.getElementById("player-artist");
  const coverWrap = document.getElementById("player-cover");
  const timeEl = document.getElementById("player-time");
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

  // Official inline YouTube IFrame stage (stays visible on platform so users never leave Music Hub)
  const ytTitleEl = h("div", { class: "yt-stage-title", text: "YouTube chính thức" });
  const ytToggleBtn = h("button", {
    class: "yt-stage-btn",
    type: "button",
    "aria-label": "Thu gọn khung video",
    title: "Thu gọn khung video",
    text: "Thu gọn",
  });
  const ytCloseBtn = h("button", {
    class: "yt-stage-btn",
    type: "button",
    "aria-label": "Đóng trình phát video",
    title: "Đóng",
  }, icon("close"));
  const ytMount = h("div", { id: "yt-player-mount" });
  const ytStage = h(
    "div",
    { class: "yt-stage", hidden: true, role: "region", "aria-label": "Trình phát video YouTube chính thức" },
    h(
      "div",
      { class: "yt-stage-head" },
      ytTitleEl,
      h("div", { class: "yt-stage-actions" }, ytToggleBtn, ytCloseBtn)
    ),
    h("div", { class: "yt-stage-frame" }, ytMount)
  );
  document.body.appendChild(ytStage);

  const savedQueue = readSavedQueue();
  const savedAt = Number(localStorage.getItem("mh_at") ?? "-1");
  const savedPos = Math.max(0, Number(localStorage.getItem("mh_pos") ?? "0") || 0);

  const state = {
    queue: savedQueue,
    at: savedQueue.length && Number.isInteger(savedAt) && savedAt >= 0 && savedAt < savedQueue.length ? savedAt : -1,
    mode: localStorage.getItem("mh_mode") || "queue",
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
    ytPendingId: "",
    ytPendingStart: 0,
    ytPendingAutoplay: false,
    ytPlaying: false,
    ytMinimized: false,
    ytTick: null,
    listeners: new Set(),
  };

  if (!MODE_ORDER.includes(state.mode)) state.mode = "queue";
  audio.volume = state.volume;
  volEl.value = String(state.volume);

  ytToggleBtn.onclick = () => {
    state.ytMinimized = !state.ytMinimized;
    ytStage.classList.toggle("is-mini", state.ytMinimized);
    ytToggleBtn.textContent = state.ytMinimized ? "Mở video" : "Thu gọn";
    ytToggleBtn.setAttribute("aria-label", state.ytMinimized ? "Mở khung video" : "Thu gọn khung video");
    ytToggleBtn.title = state.ytMinimized ? "Mở khung video" : "Thu gọn khung video";
  };
  ytCloseBtn.onclick = () => {
    stopYouTube(true);
    updateIcons();
  };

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
    btnMode.replaceChildren(icon(state.mode === "one" ? "repeatOne" : "repeat"));
    btnMode.title = `Chế độ: ${MODE_LABEL[state.mode]}`;
    btnMode.classList.toggle("is-active", state.mode === "all" || state.mode === "one");
    btnMute.replaceChildren(icon(state.muted || state.volume === 0 ? "mute" : "volume"));
    btnSleep.replaceChildren(icon("clock"));
    btnSleep.classList.toggle("is-active", Boolean(state.sleepMode));
    btnQueue.replaceChildren(icon("queue"));
  }

  function updateMediaPosition() {
    if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
    const dur = activeDuration();
    const pos = activeTime();
    if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(pos) || pos < 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: 1,
        position: Math.min(pos, dur),
      });
    } catch {
      // ignore unsupported position updates
    }
  }

  function updateMeta() {
    const song = currentSong();
    if (!song) {
      titleEl.textContent = "Chọn một bài để nghe";
      artistEl.textContent = "Sẵn sàng phát nhạc";
      coverWrap.replaceChildren(safeImg("/assets/artwork-acoustic.jpg", "Ảnh bìa mặc định"));
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
      }
      return;
    }
    titleEl.textContent = song.title;
    artistEl.textContent = song.artist || "";
    ytTitleEl.textContent = `${song.title} — ${song.artist}`;
    const cover = artworkUrl(song);
    coverWrap.replaceChildren(safeImg(cover, song.title));
    if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      const absCover = cover.startsWith("http") ? cover : new URL(cover, location.origin).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album_title || "Music Hub",
        artwork: [{ src: absCover, sizes: "512x512" }],
      });
    }
  }

  function formatTimePair(cur, dur) {
    const fmt = (v) => {
      const s = Math.max(0, Math.floor(Number(v) || 0));
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    };
    return `${fmt(cur)} / ${fmt(dur)}`;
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
    state.ytTick = setInterval(() => {
      if (!isYouTubeSong() || !state.ytReady || !state.ytPlayer) {
        stopYtTick();
        return;
      }
      const cur = activeTime();
      const dur = activeDuration();
      if (!state.seeking && dur > 0) {
        seekEl.value = String(Math.min(100, (cur / dur) * 100));
      }
      timeEl.textContent = formatTimePair(cur, dur);
      savePlaybackPos(false);
      updateMediaPosition();
      trackHeardTime(cur, dur);
    }, 500);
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
    state.ytPlaying = false;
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

  async function ensureYouTubeAndLoad(videoId, { autoplay = true, startAt = 0 } = {}) {
    ytStage.hidden = false;
    state.ytPendingId = videoId;
    state.ytPendingStart = Math.max(0, Math.floor(startAt));
    state.ytPendingAutoplay = autoplay;

    if (state.ytReady && state.ytPlayer) {
      applyVolumeToYt();
      try {
        if (autoplay) {
          state.ytPlayer.loadVideoById({ videoId, startSeconds: state.ytPendingStart });
        } else {
          state.ytPlayer.cueVideoById({ videoId, startSeconds: state.ytPendingStart });
        }
      } catch {
        toast("Không thể tải video YouTube này.", "error");
      }
      return;
    }

    try {
      const YT = await loadYouTubeApi();
      if (state.ytPlayer) return;
      state.ytPlayer = new YT.Player("yt-player-mount", {
        videoId,
        width: "100%",
        height: "100%",
        playerVars: {
          playsinline: 1,
          rel: 0,
          modestbranding: 1,
          controls: 1,
          autoplay: autoplay ? 1 : 0,
          start: state.ytPendingStart,
          origin: location.origin,
        },
        events: {
          onReady: () => {
            state.ytReady = true;
            // Permit the official YouTube iframe to expose browser-native PiP controls
            // where the browser, OS and embedded video allow it.
            const iframe = state.ytPlayer?.getIframe?.();
            if (iframe) {
              iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
              iframe.setAttribute("allowfullscreen", "");
            }
            applyVolumeToYt();
            const targetId = state.ytPendingId;
            if (targetId && targetId !== videoId) {
              if (state.ytPendingAutoplay) {
                state.ytPlayer.loadVideoById({ videoId: targetId, startSeconds: state.ytPendingStart });
              } else {
                state.ytPlayer.cueVideoById({ videoId: targetId, startSeconds: state.ytPendingStart });
              }
            } else if (state.ytPendingAutoplay) {
              try {
                state.ytPlayer.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onStateChange: (ev) => {
            if (!isYouTubeSong()) return;
            const st = ev.data;
            if (st === YT.PlayerState.PLAYING) {
              state.ytPlaying = true;
              startYtTick();
              updateIcons();
              if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
            } else if (st === YT.PlayerState.PAUSED) {
              state.ytPlaying = false;
              stopYtTick();
              savePlaybackPos(true);
              updateIcons();
              if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
            } else if (st === YT.PlayerState.ENDED) {
              state.ytPlaying = false;
              stopYtTick();
              handleTrackEnded();
            }
          },
          onError: (ev) => {
            state.ytPlaying = false;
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
    } catch {
      toast("Không tải được trình phát YouTube. Vui lòng kiểm tra kết nối mạng.", "error");
    }
  }

  function playAt(index, { autoplay = true, startAt = 0 } = {}) {
    const song = state.queue[index];
    if (!song) return;
    state.at = index;
    state.heard = 0;
    state.lastTime = 0;
    state.counted = false;
    state.pendingRestorePos = Math.max(0, Number(startAt) || 0);

    if (isYouTubeSong(song)) {
      audio.pause();
      audio.removeAttribute("src");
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

  function playList(list, index = 0) {
    if (!list?.length) return;
    state.queue = [...list];
    playAt(Math.max(0, Math.min(index, list.length - 1)));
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
      if (state.ytPlaying) state.ytPlayer.pauseVideo();
      else state.ytPlayer.playVideo();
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

  function step(delta) {
    if (!state.queue.length) return;
    let next = state.at + delta;
    if (state.mode === "all") {
      next = (next + state.queue.length) % state.queue.length;
    }
    if (next >= 0 && next < state.queue.length) playAt(next);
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
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
  });
  audio.addEventListener("playing", () => {
    updateIcons();
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
    updateMediaPosition();
  });
  audio.addEventListener("pause", () => {
    updateIcons();
    savePlaybackPos(true);
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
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
  audio.addEventListener("timeupdate", () => {
    if (isYouTubeSong()) return;
    const dur = audio.duration || 0;
    const cur = audio.currentTime || 0;
    if (!state.seeking && dur > 0) {
      seekEl.value = String((cur / dur) * 100);
    }
    timeEl.textContent = formatTimePair(cur, dur);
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
    if (document.visibilityState === "hidden") savePlaybackPos(true);
  });
  window.addEventListener("beforeunload", () => savePlaybackPos(true));

  seekEl.addEventListener("input", () => {
    state.seeking = true;
    const dur = activeDuration();
    if (dur > 0) {
      const target = (Number(seekEl.value) / 100) * dur;
      if (isYouTubeSong() && state.ytReady && state.ytPlayer?.seekTo) {
        state.ytPlayer.seekTo(target, true);
      } else {
        audio.currentTime = target;
      }
      timeEl.textContent = formatTimePair(target, dur);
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
  btnPrev.onclick = () => step(-1);
  btnNext.onclick = () => step(1);
  btnShuffle.onclick = shuffleQueue;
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
        if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
      }],
      ["previoustrack", () => step(-1)],
      ["nexttrack", () => step(1)],
      [
        "seekto",
        (details) => {
          const dur = activeDuration();
          if (details?.seekTime != null && Number.isFinite(dur) && dur > 0) {
            const target = Math.max(0, Math.min(details.seekTime, dur));
            if (isYouTubeSong() && state.ytReady && state.ytPlayer?.seekTo) state.ytPlayer.seekTo(target, true);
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
    if (restoredDur > 0 && state.pendingRestorePos > 0) {
      seekEl.value = String(Math.min(100, (state.pendingRestorePos / restoredDur) * 100));
    }
    timeEl.textContent = formatTimePair(state.pendingRestorePos, restoredDur);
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
