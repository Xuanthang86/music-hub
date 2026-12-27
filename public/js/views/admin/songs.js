import { del, get, patch, post } from "../../api.js";
import {
  closeModal,
  confirmDialog,
  emptyState,
  formatBytes,
  formatDuration,
  h,
  icon,
  openModal,
  paginationBar,
  reqLabel,
  requestCloseModal,
  searchField,
  skeletonList,
  statusLabelAI,
  statusLabelRights,
  toast,
} from "../../ui.js";
import { openReviewModal } from "./moderation.js";
import { statusSpan } from "./shared.js";

export async function viewSongs({ body, actionSlot, app }) {
  const state = { q: "", status: "", ai: "", sort: "default", page: 0, limit: 20 };

  const [albumsRes, sourcesRes, genresRes] = await Promise.all([
    get("admin/albums").catch(() => ({ items: [] })),
    get("admin/sources").catch(() => ({ items: [] })),
    get("admin/genres").catch(() => ({ items: [] })),
  ]);
  const albums = albumsRes.items || [];
  const sources = sourcesRes.items || [];
  const genres = genresRes.items || [];

  const openSongForm = (song = null) => {
    const isEdit = Boolean(song);
    const modeSel = h(
      "select",
      { class: "select" },
      h("option", { value: "youtube", selected: !song || song?.source_type === "youtube", text: "Video YouTube chính thức (nhúng video)" }),
      h("option", { value: "audio", selected: song?.source_type === "audio", text: "Audio trực tiếp HTTPS (ưu tiên phát nền)" })
    );
    const ytIn = h("input", { class: "input", type: "text", value: song?.source_type === "youtube" ? (song?.youtube_id || song?.source_url || "") : "", placeholder: "https://www.youtube.com/watch?v=... hoặc mã 11 ký tự" });
    const coverUrlIn = h("input", { class: "input", type: "url", value: song?.cover_key && /^https:\/\//i.test(song.cover_key) ? song.cover_key : "", placeholder: "https://... (URL ảnh bìa, tùy chọn)" });
    const titleIn = h("input", { class: "input", type: "text", required: true, value: song?.title || "" });
    const artistIn = h("input", { class: "input", type: "text", required: true, value: song?.artist || "" });
    const genreIn = h("input", { class: "input", type: "text", list: "admin-genre-list", value: song?.genre || "", placeholder: "Nhạc Tết, Nhạc trẻ, Ballad, Acoustic..." });
    const genreList = h("datalist", { id: "admin-genre-list" }, ...genres.map((g) => h("option", { value: g.name })));
    const durIn = h("input", { class: "input", type: "number", min: "0", value: String(song?.duration || 0) });
    const albumSel = h(
      "select",
      { class: "select" },
      h("option", { value: "", text: "— Không thuộc album —" }),
      ...albums.map((a) => h("option", { value: String(a.id), selected: Number(song?.album_id) === a.id, text: a.title }))
    );
    const sourceSel = h(
      "select",
      { class: "select" },
      h("option", { value: "", text: "— Chọn nguồn nếu có —" }),
      ...sources.map((s) => h("option", { value: String(s.id), selected: Number(song?.source_id) === s.id, text: s.name }))
    );
    const sourceUrlIn = h("input", { class: "input", type: "url", required: true, placeholder: "https://...", value: song?.source_url || "" });
    const sourceUrlLabel = h("label", { text: "URL nguồn phát (HTTPS)" });
    const licIn = h("input", { class: "input", type: "text", required: true, placeholder: "CC BY 4.0 / YouTube Embed (Chính thức)", value: song?.license || "" });
    const licUrlIn = h("input", { class: "input", type: "url", required: true, placeholder: "https://creativecommons.org/...", value: song?.license_url || "" });
    const attrIn = h("input", { class: "input", type: "text", required: true, placeholder: "Tác giả / Kênh chính thức", value: song?.attribution || "" });
    const aiIn = h("input", { class: "input", type: "text", required: true, placeholder: "Ví dụ: Thu âm trực tiếp / MV chính thức, không dùng AI", value: song?.ai_declaration || "" });
    const descIn = h("textarea", { class: "textarea", placeholder: "Ghi chú thêm về bài hát, MV..." }, song?.description || "");
    const submitBtn = h("button", { class: "btn btn-primary", type: "submit", text: isEdit ? "Lưu / cập nhật nguồn phát" : (modeSel.value === "audio" ? "Thêm Audio chờ duyệt" : "Thêm video chờ duyệt") });

    const fileRow = h("div", { class: "field full" }, h("p", { class: "form-hint", text: "Music Hub không tải hoặc lưu trữ tệp media. Video phát bằng trình nhúng YouTube chính thức; Audio phát từ URL HTTPS trực tiếp do chủ sở hữu/đơn vị cấp quyền cung cấp. Ảnh bìa dùng URL HTTPS." }));
    const ytRow = h("div", { class: "field full" }, reqLabel("Liên kết hoặc mã video YouTube chính thức"), ytIn);

    const syncMode = () => {
      const isYt = modeSel.value === "youtube";
      ytRow.hidden = !isYt;
      ytIn.required = isYt;
      sourceUrlLabel.textContent = isYt ? "URL video YouTube (HTTPS)" : "URL luồng âm thanh trực tiếp (HTTPS)";
      sourceUrlIn.placeholder = isYt
        ? "https://www.youtube.com/watch?v=..."
        : "https://nhac.example/track.mp3 (URL audio trực tiếp, không phải trang nghe nhạc)";
      if (isYt && !isEdit) {
        if (!licIn.value) licIn.value = "YouTube Embed (Chính thức)";
        if (!licUrlIn.value) licUrlIn.value = "https://www.youtube.com/t/terms";
        if (!aiIn.value) aiIn.value = "Phát nhúng MV chính thức từ kênh nghệ sĩ/đơn vị phát hành trên YouTube.";
      }
      submitBtn.textContent = isEdit
        ? "Lưu / cập nhật nguồn phát"
        : (isYt ? "Thêm video chờ duyệt" : "Thêm Audio chờ duyệt");
    };
    modeSel.addEventListener("change", syncMode);
    ytIn.addEventListener("input", () => {
      const val = ytIn.value.trim();
      if (val.startsWith("https://")) sourceUrlIn.value = val;
      else if (/^[a-zA-Z0-9_-]{11}$/.test(val)) sourceUrlIn.value = `https://www.youtube.com/watch?v=${val}`;
    });
    syncMode();

    sourceSel.addEventListener("change", () => {
      const found = sources.find((x) => String(x.id) === sourceSel.value);
      if (found && !isEdit) {
        if (!licIn.value && found.default_license) licIn.value = found.default_license;
        if (!licUrlIn.value && found.default_license_url) licUrlIn.value = found.default_license_url;
      }
    });


    const form = h(
      "form",
      {
        class: "form-grid",
        onSubmit: async (e) => {
          e.preventDefault();
          submitBtn.disabled = true;
          try {
            const fd = new FormData();
            fd.append("source_type", modeSel.value);
            fd.append("youtube_id", modeSel.value === "youtube" ? ytIn.value.trim() : "");
            fd.append("cover_url", coverUrlIn.value.trim());
            fd.append("title", titleIn.value.trim());
            fd.append("artist", artistIn.value.trim());
            fd.append("genre", genreIn.value.trim());
            fd.append("duration", durIn.value.trim() || "0");
            fd.append("album_id", albumSel.value);
            fd.append("source_id", sourceSel.value);
            fd.append("source_url", sourceUrlIn.value.trim());
            fd.append("license", licIn.value.trim());
            fd.append("license_url", licUrlIn.value.trim());
            fd.append("attribution", attrIn.value.trim());
            fd.append("ai_declaration", aiIn.value.trim());
            fd.append("description", descIn.value.trim());

            if (isEdit) {
              await patch(`admin/songs/${song.id}`, fd);
              toast("Đã cập nhật thông tin bài hát", "ok");
            } else {
              await post("admin/songs", fd);
              toast(modeSel.value === "audio" ? "Đã thêm nguồn Audio chờ kiểm duyệt." : "Đã thêm video YouTube chờ kiểm duyệt.", "ok");
            }
            closeModal();
            load();
          } catch (err) {
            toast(err.message, "error");
          } finally {
            submitBtn.disabled = false;
          }
        },
      },
      h("div", { class: "field full" }, h("label", { text: "Nguồn phát" }), modeSel),
      fileRow,
      ytRow,
      h("div", { class: "field" }, reqLabel("Tên bài hát"), titleIn),
      h("div", { class: "field" }, reqLabel("Nghệ sĩ"), artistIn),
      h("div", { class: "field" }, h("label", { text: "Thể loại" }), genreIn, genreList),
      h("div", { class: "field" }, h("label", { text: "Thời lượng (giây)" }), durIn),
      h("div", { class: "field" }, h("label", { text: "Album" }), albumSel),
      h("div", { class: "field" }, h("label", { text: "Nguồn nhạc" }), sourceSel),
      h("div", { class: "field full" }, sourceUrlLabel, sourceUrlIn),
      h("div", { class: "field" }, reqLabel("Tên giấy phép"), licIn),
      h("div", { class: "field" }, reqLabel("URL giấy phép (https://)"), licUrlIn),
      h("div", { class: "field full" }, reqLabel("Ghi công / chủ sở hữu quyền"), attrIn),
      h("div", { class: "field full" }, reqLabel("Khai báo về AI"), aiIn),
      h("div", { class: "field full" }, h("label", { text: "URL ảnh bìa HTTPS (tùy chọn)" }), coverUrlIn),
      h("div", { class: "field full" }, h("label", { text: "Mô tả ngắn" }), descIn),
      h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), submitBtn)
    );

    openModal(isEdit ? `Chỉnh sửa: ${song.title}` : "Thêm bài hát / nguồn phát", form, { wide: true });
  };

  actionSlot.replaceChildren(
    h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openSongForm(null) }, icon("plus"), "Thêm bài hát")
  );

  const searchIn = h("input", { class: "input", type: "search", placeholder: "Tìm tên bài, nghệ sĩ, thể loại..." });
  const statusSel = h(
    "select",
    { class: "select", "aria-label": "Lọc trạng thái kiểm duyệt" },
    h("option", { value: "", text: "Mọi trạng thái" }),
    h("option", { value: "published", text: "Đang công khai" }),
    h("option", { value: "pending", text: "Chờ kiểm duyệt" }),
    h("option", { value: "rejected", text: "Từ chối / đã gỡ" })
  );
  const aiSel = h(
    "select",
    { class: "select", "aria-label": "Lọc trạng thái xác minh AI" },
    h("option", { value: "", text: "Mọi nhãn AI" }),
    h("option", { value: "human_verified", text: "Do người thực hiện" }),
    h("option", { value: "needs_review", text: "Cần xem lại" }),
    h("option", { value: "ai_suspected", text: "Nghi vấn AI" }),
    h("option", { value: "ai_confirmed", text: "Xác nhận AI" }),
    h("option", { value: "not_checked", text: "Chưa kiểm tra" })
  );
  const sortSel = h(
    "select",
    { class: "select", "aria-label": "Sắp xếp bài hát" },
    h("option", { value: "default", text: "Ưu tiên chưa duyệt" }),
    h("option", { value: "newest", text: "Mới tải lên" }),
    h("option", { value: "title", text: "Tên bài A–Z" }),
    h("option", { value: "popular", text: "Nhiều lượt nghe" }),
    h("option", { value: "size", text: "Dung lượng lớn nhất" })
  );

  const tableHost = h("div", null, skeletonList(4));

  async function load() {
    const p = new URLSearchParams({
      q: state.q,
      status: state.status,
      ai: state.ai,
      sort: state.sort,
      page: String(state.page),
      limit: String(state.limit),
    });
    const data = await get(`admin/songs?${p.toString()}`);
    const items = data.items || [];
    if (!items.length) {
      tableHost.replaceChildren(
        emptyState(
          "Chưa có bài hát phù hợp",
          "Thêm Audio trực tiếp hoặc video YouTube chính thức kèm thông tin nguồn và quyền sử dụng để bắt đầu kiểm duyệt.",
          h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openSongForm(null), text: "Thêm video YouTube" })
        )
      );
      return;
    }

    const tbody = h(
      "tbody",
      null,
      ...items.map((s) =>
        h(
          "tr",
          null,
          h(
            "td",
            null,
            h("div", { class: "table-primary", text: s.title }),
            h("div", { class: "table-sub", text: `${s.artist}${s.genre ? ` · ${s.genre}` : ""}${s.album_title ? ` · ${s.album_title}` : ""}` })
          ),
          h("td", null, statusSpan(statusLabelRights(s.rights_status)), h("div", { class: "table-sub", text: statusLabelAI(s.ai_status).text })),
          h("td", null, s.license, h("div", { class: "table-sub", text: s.published ? "Công khai" : "Chưa công khai" })),
          h("td", { class: "num", text: `${s.play_count || 0}` }),
          h("td", { class: "num", text: `${formatDuration(s.duration)} · ${formatBytes(s.size)}` }),
          h(
            "td",
            null,
            h(
              "div",
              { class: "table-actions" },
              h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.playList([s], 0), text: "Nghe" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => openReviewModal(s, load), text: "Duyệt" }),
              h("button", { class: "btn btn-sm", type: "button", onClick: () => openSongForm(s), text: "Sửa" }),
              h("button", {
                class: "btn btn-sm btn-danger",
                type: "button",
                onClick: async () => {
                  if (!(await confirmDialog("Xóa bài hát", `Xóa vĩnh viễn "${s.title}" và tệp âm thanh trên bộ nhớ lưu trữ?`, "Xóa", true))) return;
                  try {
                    await del(`admin/songs/${s.id}`);
                    toast("Đã xóa bài hát", "ok");
                    load();
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
                text: "Xóa",
              })
            )
          )
        )
      )
    );

    tableHost.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h(
            "thead",
            null,
            h("tr", null, h("th", { text: "Bài hát" }), h("th", { text: "Kiểm duyệt" }), h("th", { text: "Giấy phép" }), h("th", { class: "num", text: "Lượt nghe" }), h("th", { class: "num", text: "Thời lượng / dung lượng" }), h("th", { style: "text-align:right", text: "Thao tác" }))
          ),
          tbody
        )
      ),
      paginationBar(data.total, data.page, data.limit, (np) => { state.page = np; load(); })
    );
  }

  let t;
  searchIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { state.q = searchIn.value.trim(); state.page = 0; load(); }, 250); });
  statusSel.addEventListener("change", () => { state.status = statusSel.value; state.page = 0; load(); });
  aiSel.addEventListener("change", () => { state.ai = aiSel.value; state.page = 0; load(); });
  sortSel.addEventListener("change", () => { state.sort = sortSel.value; state.page = 0; load(); });

  body.replaceChildren(
    h(
      "div",
      { class: "toolbar" },
      searchField(searchIn, () => { clearTimeout(t); state.q = ""; state.page = 0; load(); }),
      statusSel,
      aiSel,
      sortSel
    ),
    tableHost
  );
  await load();
}
