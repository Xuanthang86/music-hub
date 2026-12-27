import { post } from "./api.js";
import { artworkUrl, formatDuration, h, icon, safeImg, toast } from "./ui.js";

const MODE_ORDER = ["queue", "all", "one", "single"];
const MODE_LABEL = {
  queue: "Phát hàng đợi",
  all: "Lặp tất cả",
  one: "Lặp một bài",
  single: "Chỉ phát bài này",
};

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

  const state = {
    queue: [],
    at: -1,
    mode: localStorage.getItem("mh_mode") || "queue",
    sleepMode: "",
    sleepTimer: null,
    sleepEndsAt: 0,
    heard: 0,
    lastTime: 0,
    counted: false,
    seeking: false,
    listeners: new Set(),
  };

  if (!MODE_ORDER.includes(state.mode)) state.mode = "queue";
  audio.volume = Math.max(0, Math.min(1, Number(localStorage.getItem("mh_vol") ?? "0.9")));
  volEl.value = String(audio.volume);

  function notify() {
    for (const fn of state.listeners) fn(state);
  }

  function currentSong() {
    return state.at >= 0 ? state.queue[state.at] || null : null;
  }

  function updateIcons() {
    btnPlay.replaceChildren(icon(audio.paused ? "play" : "pause", true));
    btnPlay.setAttribute("aria-label", audio.paused ? "Phát" : "Tạm dừng");
    btnPrev.replaceChildren(icon("prev", true));
    btnNext.replaceChildren(icon("next", true));
    btnShuffle.replaceChildren(icon("shuffle"));
    btnMode.replaceChildren(icon(state.mode === "one" ? "repeatOne" : "repeat"));
    btnMode.title = `Chế độ: ${MODE_LABEL[state.mode]}`;
    btnMode.classList.toggle("is-active", state.mode === "all" || state.mode === "one");
    btnMute.replaceChildren(icon(audio.muted || audio.volume === 0 ? "mute" : "volume"));
    btnSleep.replaceChildren(icon("clock"));
    btnSleep.classList.toggle("is-active", Boolean(state.sleepMode));
    btnQueue.replaceChildren(icon("queue"));
  }

  function updateMeta() {
    const song = currentSong();
    if (!song) {
      titleEl.textContent = "Chọn một bài để nghe";
      artistEl.textContent = "Sẵn sàng phát nhạc";
      coverWrap.replaceChildren(safeImg("/assets/artwork-acoustic.jpg", "Ảnh bìa mặc định"));
      return;
    }
    titleEl.textContent = song.title;
    artistEl.textContent = song.artist;
    coverWrap.replaceChildren(safeImg(artworkUrl(song), song.title));
    if ("mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist,
        album: song.album_title || "Music Hub",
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

  function playAt(index) {
    const song = state.queue[index];
    if (!song) return;
    state.at = index;
    state.heard = 0;
    state.lastTime = 0;
    state.counted = false;
    audio.src = `/api/audio/${song.id}`;
    audio.play().catch(() => {});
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
    if (!currentSong()) {
      if (state.queue.length) playAt(0);
      else toast("Chưa có bài hát trong hàng đợi");
      return;
    }
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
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
        state.at = -1;
      } else {
        state.at = Math.min(state.at, state.queue.length - 1);
        playAt(state.at);
        return;
      }
    }
    updateMeta();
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
    openSheet("Hàng đợi phát", (body, close) => {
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
            onClick: () => {
              state.queue = [];
              state.at = -1;
              audio.pause();
              audio.removeAttribute("src");
              updateMeta();
              updateIcons();
              notify();
              render();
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
                h("div", { class: "track-meta", text: `${s.artist} · ${formatDuration(s.duration)}` })
              ),
              h(
                "div",
                { class: "track-actions" },
                i > 0
                  ? h("button", { class: "icon-btn", type: "button", "aria-label": "Đưa lên", onClick: () => { moveItem(i, i - 1); render(); } }, icon("up"))
                  : null,
                h("button", { class: "icon-btn", type: "button", "aria-label": "Xóa khỏi hàng đợi", onClick: () => { removeAt(i); render(); } }, icon("trash"))
              )
            )
          );
        });
        body.replaceChildren(controls, list);
      };
      render();
      if (false) close();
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
        h("div", { style: "font-size:13px;font-weight:600;color:var(--ink-secondary);margin-bottom:8px", text: "Hẹn giờ tắt nhạc" }),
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

  // Audio events
  audio.addEventListener("play", updateIcons);
  audio.addEventListener("pause", updateIcons);
  audio.addEventListener("error", () => {
    if (currentSong()) {
      artistEl.textContent = "Không tải được tệp âm thanh này";
      toast("Không tải được bài hát này", "error");
    }
  });
  audio.addEventListener("timeupdate", () => {
    const dur = audio.duration || 0;
    const cur = audio.currentTime || 0;
    if (!state.seeking && dur > 0) {
      seekEl.value = String((cur / dur) * 100);
    }
    timeEl.textContent = formatTimePair(cur, dur);

    const delta = cur - state.lastTime;
    state.lastTime = cur;
    if (delta > 0 && delta < 2) state.heard += delta;
    const song = currentSong();
    if (app.me && !state.counted && song && dur > 0 && state.heard >= Math.min(30, dur / 2)) {
      state.counted = true;
      post(`history/${song.id}`).catch(() => {});
    }
  });
  audio.addEventListener("ended", () => {
    if (state.sleepMode === "end") {
      state.sleepMode = "";
      updateIcons();
      return;
    }
    if (state.mode === "one") playAt(state.at);
    else if (state.mode !== "single") step(1);
  });

  seekEl.addEventListener("input", () => {
    state.seeking = true;
    const dur = audio.duration || 0;
    if (dur > 0) audio.currentTime = (Number(seekEl.value) / 100) * dur;
  });
  seekEl.addEventListener("change", () => { state.seeking = false; });

  volEl.addEventListener("input", () => {
    const v = Number(volEl.value);
    audio.volume = v;
    audio.muted = v === 0;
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
    audio.muted = !audio.muted;
    updateIcons();
  };
  btnSleep.onclick = openSleepSheet;
  btnQueue.onclick = openQueueSheet;

  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("previoustrack", () => step(-1));
      navigator.mediaSession.setActionHandler("nexttrack", () => step(1));
    } catch {
      // ignore unsupported handlers
    }
  }

  updateIcons();
  updateMeta();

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
