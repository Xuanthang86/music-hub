import { get } from "./api.js";
import { artworkUrl, h, icon, safeImg, toast } from "./ui.js";

const HISTORY_KEY = "mh_search_history";
const MAX_HISTORY = 15;

const FALLBACK_QUERIES = [
  "Nhạc tổng hợp",
  "Liên khúc nhạc xuân",
  "Nhạc trẻ ballad",
  "Acoustic",
  "Bolero",
  "Thành Đô",
  "Sơn Tùng M-TP",
  "HIEUTHUHAI",
];

function readHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((x) => x && typeof x.q === "string" && x.q.trim())
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

function writeHistory(items) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, MAX_HISTORY)));
  } catch {
    // ignore quota errors
  }
}

export function rememberSearch(query, thumb = "") {
  const q = String(query || "").trim();
  if (!q) return;
  const list = readHistory().filter((item) => item.q.toLowerCase() !== q.toLowerCase());
  list.unshift({ q, thumb: thumb || "", ts: Date.now() });
  writeHistory(list);
}

let catalogCache = null;

async function ensureCatalogCache() {
  if (Array.isArray(catalogCache) && catalogCache.length) return catalogCache;
  try {
    const res = await get("songs?limit=50&sort=newest");
    catalogCache = Array.isArray(res.items) ? res.items : [];
  } catch {
    catalogCache = [];
  }
  return catalogCache;
}

function findMatchingThumb(query, songs) {
  const q = String(query || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[đĐ]/g, "d");
  if (!q || !songs.length) return "";
  for (const s of songs) {
    const hay = `${s.title || ""} ${s.artist || ""} ${s.genre || ""} ${s.genre_tags || ""}`
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[đĐ]/g, "d");
    if (hay.includes(q)) return artworkUrl(s);
  }
  return "";
}

let activeRecognition = null;

export function closeSearchOverlay() {
  const root = document.getElementById("search-overlay");
  if (!root || root.hidden) return;
  if (activeRecognition) {
    try {
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }
  root.hidden = true;
  root.replaceChildren();
  document.body.style.overflow = "";
}

export function openSearchOverlay(app, initialQuery = "") {
  const root = document.getElementById("search-overlay");
  if (!root) return;

  const input = h("input", {
    class: "search-overlay-input",
    type: "search",
    placeholder: "Tìm trên Music Hub",
    autocomplete: "off",
    enterkeyhint: "search",
    value: initialQuery || "",
    "aria-label": "Tìm bài hát, nghệ sĩ hoặc nhạc tổng hợp",
  });

  const clearBtn = h(
    "button",
    {
      class: "search-overlay-clear",
      type: "button",
      "aria-label": "Xóa từ khóa",
      hidden: !input.value.length,
      onClick: () => {
        input.value = "";
        clearBtn.hidden = true;
        input.focus();
        drawDefaultList();
      },
    },
    icon("close")
  );

  const micBtn = h(
    "button",
    {
      class: "search-overlay-mic",
      type: "button",
      "aria-label": "Tìm bằng giọng nói",
      title: "Tìm bằng giọng nói",
    },
    icon("mic")
  );

  const body = h("div", { class: "search-overlay-body" });

  const submitQuery = (q, thumb = "") => {
    const clean = String(q || "").trim();
    if (!clean) return;
    rememberSearch(clean, thumb || findMatchingThumb(clean, catalogCache || []));
    closeSearchOverlay();
    location.hash = "#/explore?q=" + encodeURIComponent(clean);
  };

  const renderHistoryRow = ({ q, thumb, isHistory = true, sub = "", song = null, list = null, idx = 0 }) => {
    const resolvedThumb = thumb || findMatchingThumb(q, catalogCache || []);
    return h(
      "div",
      { class: "search-suggest-row" },
      h("span", { class: "search-suggest-icon", "aria-hidden": "true" }, icon(isHistory ? "clock" : "search")),
      h(
        "button",
        {
          class: "search-suggest-main",
          type: "button",
          onClick: () => {
            if (song && list) {
              rememberSearch(song.title, resolvedThumb);
              closeSearchOverlay();
              app.player.playList(list, idx);
            } else {
              submitQuery(q, resolvedThumb);
            }
          },
        },
        h("div", { class: "search-suggest-text", text: q }),
        sub ? h("div", { class: "search-suggest-sub", text: sub }) : null
      ),
      resolvedThumb
        ? h(
            "button",
            {
              class: "search-suggest-thumb",
              type: "button",
              "aria-label": `Chọn ${q}`,
              onClick: () => {
                if (song && list) {
                  rememberSearch(song.title, resolvedThumb);
                  closeSearchOverlay();
                  app.player.playList(list, idx);
                } else {
                  submitQuery(q, resolvedThumb);
                }
              },
            },
            safeImg(resolvedThumb, q)
          )
        : h("span"),
      h(
        "button",
        {
          class: "search-suggest-fill",
          type: "button",
          "aria-label": `Điền "${q}" vào ô tìm kiếm`,
          title: "Điền vào ô tìm kiếm",
          onClick: () => {
            input.value = q;
            clearBtn.hidden = false;
            input.focus();
            runLiveSearch(q);
          },
        },
        icon("arrowUpLeft")
      )
    );
  };

  const drawDefaultList = async () => {
    const history = readHistory();
    const cached = await ensureCatalogCache();
    if (input.value.trim()) return;

    const nodes = [];
    if (history.length) {
      nodes.push(
        h(
          "div",
          { class: "search-suggest-meta" },
          h("span", { text: "Tìm kiếm gần đây" }),
          h("button", {
            class: "search-suggest-clear-all",
            type: "button",
            text: "Xóa lịch sử",
            onClick: () => {
              writeHistory([]);
              drawDefaultList();
            },
          })
        ),
        ...history.map((item) =>
          renderHistoryRow({
            q: item.q,
            thumb: item.thumb || findMatchingThumb(item.q, cached),
            isHistory: true,
          })
        )
      );
    } else {
      nodes.push(
        h("div", { class: "search-suggest-meta" }, h("span", { text: "Gợi ý tìm kiếm" })),
        ...FALLBACK_QUERIES.map((q) =>
          renderHistoryRow({
            q,
            thumb: findMatchingThumb(q, cached),
            isHistory: true,
          })
        )
      );
    }
    body.replaceChildren(...nodes);
  };

  let debounceTimer = null;
  let searchSeq = 0;
  const runLiveSearch = (raw) => {
    const q = String(raw || "").trim();
    clearBtn.hidden = !q.length;
    if (!q) {
      drawDefaultList();
      return;
    }
    const seq = ++searchSeq;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      try {
        const res = await get(`songs?q=${encodeURIComponent(q)}&limit=12`);
        if (seq !== searchSeq) return;
        const items = res.items || [];
        const nodes = [
          renderHistoryRow({
            q,
            thumb: items[0] ? artworkUrl(items[0]) : "",
            isHistory: false,
            sub: items.length ? `Xem tất cả ${res.total || items.length} kết quả` : "Tìm trong toàn bộ thư viện",
          }),
        ];
        if (items.length) {
          nodes.push(
            h("div", { class: "search-suggest-meta" }, h("span", { text: "Nhạc & video phù hợp (nhấn để phát ngay)" })),
            ...items.map((song, idx) =>
              renderHistoryRow({
                q: song.title,
                thumb: artworkUrl(song),
                isHistory: false,
                sub: `${song.artist || "Music Hub"}${song.genre === "Nhạc tổng hợp" ? " · Tổng hợp" : ""}`,
                song,
                list: items,
                idx,
              })
            )
          );
        } else {
          nodes.push(h("div", { class: "search-overlay-empty", text: "Không tìm thấy bài hát phù hợp. Nhấn Enter để tìm trong trang Khám phá." }));
        }
        body.replaceChildren(...nodes);
      } catch {
        if (seq !== searchSeq) return;
        body.replaceChildren(h("div", { class: "search-overlay-empty", text: "Không thể tải gợi ý lúc này." }));
      }
    }, 160);
  };

  input.addEventListener("input", () => runLiveSearch(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitQuery(input.value);
    } else if (e.key === "Escape") {
      closeSearchOverlay();
    }
  });

  micBtn.addEventListener("click", () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      toast("Trình duyệt này chưa hỗ trợ tìm kiếm bằng giọng nói.", "error");
      return;
    }
    if (activeRecognition) {
      try {
        activeRecognition.stop();
      } catch {
        // ignore
      }
      activeRecognition = null;
      micBtn.classList.remove("is-listening");
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = "vi-VN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeRecognition = rec;
      micBtn.classList.add("is-listening");
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || "";
        if (transcript) {
          input.value = transcript;
          clearBtn.hidden = false;
          runLiveSearch(transcript);
        }
      };
      rec.onerror = () => {
        toast("Không nhận được giọng nói. Vui lòng thử lại.", "error");
      };
      rec.onend = () => {
        activeRecognition = null;
        micBtn.classList.remove("is-listening");
      };
      rec.start();
    } catch {
      activeRecognition = null;
      micBtn.classList.remove("is-listening");
      toast("Không thể mở micro trên thiết bị này.", "error");
    }
  });

  const head = h(
    "div",
    { class: "search-overlay-head" },
    h(
      "button",
      {
        class: "search-overlay-back",
        type: "button",
        "aria-label": "Quay lại",
        onClick: closeSearchOverlay,
      },
      icon("arrowLeft")
    ),
    h("div", { class: "search-overlay-field" }, input, clearBtn),
    micBtn
  );

  root.replaceChildren(head, body);
  root.hidden = false;
  document.body.style.overflow = "hidden";

  if (input.value.trim()) runLiveSearch(input.value);
  else drawDefaultList();

  requestAnimationFrame(() => input.focus());
}
