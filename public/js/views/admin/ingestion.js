import { get, patch, post } from "../../api.js";
import { confirmDialog, emptyState, formatDate, h, toast } from "../../ui.js";

export async function viewIngestion({ body, actionSlot }) {
  const [sourcesData, feedsData] = await Promise.all([
    get("admin/sources"),
    get("admin/ingestion/feeds"),
  ]);
  const sources = sourcesData.items || [];
  let feeds = feedsData.items || [];
  const host = h("div");
  const sourceSelect = h("select", { class: "select", required: true },
    h("option", { value: "", text: "— Chọn nguồn đã đăng ký —" }),
    ...sources.map((s) => h("option", { value: String(s.id), text: s.name }))
  );
  const channelName = h("input", { class: "input", required: true, placeholder: "Ví dụ: ZuongZero Entertainment" });
  const channelId = h("input", { class: "input", required: true, placeholder: "UCxxxxxxxxxxxxxxxxxxxxxx", maxLength: 40 });
  const genreSelect = h("select", { class: "select" },
    ...["Nhạc tổng hợp","Nhạc Việt Nam","Nhạc Tết","Nhạc xuân","Nhạc trẻ","V-Pop","Rap Việt","Bolero","Dân ca","Nhạc cách mạng","Nhạc thiếu nhi","Remix"].map((g) => h("option", { value: g, text: g }))
  );
  const enabled = h("input", { type: "checkbox" });
  const addForm = h("form", {
    class: "surface-card",
    style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:18px",
    onSubmit: async (e) => {
      e.preventDefault();
      try {
        await post("admin/ingestion/feeds", {
          source_id: Number(sourceSelect.value),
          channel_name: channelName.value.trim(),
          channel_id: channelId.value.trim(),
          genre: genreSelect.value,
          enabled: enabled.checked,
        });
        channelName.value = "";
        channelId.value = "";
        toast("Đã thêm kênh theo dõi", "ok");
        await reload();
      } catch (err) { toast(err.message, "error"); }
    },
  },
    h("div", { class: "field" }, h("label", { text: "Nguồn đã đăng ký" }), sourceSelect),
    h("div", { class: "field" }, h("label", { text: "Tên kênh" }), channelName),
    h("div", { class: "field" }, h("label", { text: "YouTube Channel ID" }), channelId),
    h("div", { class: "field" }, h("label", { text: "Danh mục mặc định" }), genreSelect),
    h("label", { class: "check-row", style: "align-self:end" }, enabled, "Bật đồng bộ ngay"),
    h("div", { class: "form-actions", style: "grid-column:1/-1" },
      h("button", { class: "btn btn-primary", type: "submit", disabled: !sources.length, text: "Thêm kênh theo dõi" })
    )
  );

  const feedHost = h("div");
  const candidateHost = h("div");
  async function reload() {
    const [f,c] = await Promise.all([
      get("admin/ingestion/feeds"),
      get("admin/ingestion/candidates?status=pending_review"),
    ]);
    feeds = f.items || [];
    renderFeeds();
    renderCandidates(c.items || []);
  }

  function renderFeeds() {
    if (!feeds.length) {
      feedHost.replaceChildren(emptyState("Chưa có kênh theo dõi", "Đăng ký kênh YouTube chính thức ở trên. Cần xác minh chủ sở hữu/kênh trước khi bật theo dõi."));
      return;
    }
    feedHost.replaceChildren(h("div", { class: "table-wrap" },
      h("table", { class: "data-table" },
        h("thead", null, h("tr", null,
          h("th", { text: "Kênh / nguồn" }), h("th", { text: "Danh mục" }),
          h("th", { text: "Ứng viên chờ duyệt" }), h("th", { text: "Lần kiểm tra gần nhất" }),
          h("th", { text: "Trạng thái" }), h("th", { text: "Thao tác" })
        )),
        h("tbody", null, ...feeds.map((f) => h("tr", null,
          h("td", null, h("div", { class: "table-primary", text: f.channel_name }), h("div", { class: "table-sub", text: f.source_name })),
          h("td", { text: f.genre }),
          h("td", { class: "num", text: String(f.pending_count || 0) }),
          h("td", { text: f.last_checked_at ? formatDate(f.last_checked_at) : "Chưa chạy" }),
          h("td", null, h("span", { class: "status-text", text: f.last_error ? "Lỗi đồng bộ" : (f.enabled ? "Đang bật" : "Đang tắt") }), f.last_error ? h("div", { class: "table-sub", text: f.last_error }) : null),
          h("td", null, h("button", {
            class: "btn btn-sm", type: "button",
            onClick: async () => {
              try {
                await patch(`admin/ingestion/feeds/${f.id}`, { enabled: !f.enabled });
                toast(f.enabled ? "Đã tắt theo dõi kênh" : "Đã bật theo dõi kênh", "ok");
                await reload();
              } catch (err) { toast(err.message, "error"); }
            },
            text: f.enabled ? "Tắt" : "Bật",
          }))
        )))
      )
    ));
  }

  function renderCandidates(items) {
    if (!items.length) {
      candidateHost.replaceChildren(emptyState("Chưa phát hiện bài hát mới", "Khi các kênh được bật đồng bộ, bài mới sẽ xuất hiện ở đây để quản trị viên kiểm tra."));
      return;
    }
    candidateHost.replaceChildren(h("div", { class: "table-wrap" },
      h("table", { class: "data-table" },
        h("thead", null, h("tr", null,
          h("th", { text: "Bài hát phát hiện" }), h("th", { text: "Nguồn / ngày đăng" }),
          h("th", { text: "Danh mục / nhúng" }), h("th", { text: "Thao tác" })
        )),
        h("tbody", null, ...items.map((item) => h("tr", null,
          h("td", null, h("div", { class: "table-primary", text: item.title }), h("div", { class: "table-sub", text: item.artist || item.channel_name })),
          h("td", null, h("a", { href: item.source_url, target: "_blank", rel: "noopener noreferrer", text: item.channel_name }), h("div", { class: "table-sub", text: item.external_published_at ? formatDate(item.external_published_at) : "Ngày đăng không rõ" })),
          h("td", null, h("div", { class: "table-primary", text: item.genre }), h("div", { class: "table-sub", text: item.embed_status === "verified" ? "Đã xác minh cho phép nhúng" : "Chưa xác minh — cần kiểm tra thủ công" })),
          h("td", null, h("div", { class: "table-actions" },
            h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: async () => {
              const manualEmbedCheck = item.embed_status !== "verified";
              if (manualEmbedCheck && !(await confirmDialog("Xác nhận khả năng nhúng & xuất bản", "Mở video nguồn và kiểm tra video cho phép nhúng. Bạn xác nhận đã kiểm tra và muốn xuất bản ngay lên Trang chủ?", "Xuất bản ngay", false))) return;
              try {
                await post(`admin/ingestion/candidates/${item.id}`, { action: "import_publish", confirm_embed: manualEmbedCheck });
                toast("Đã xuất bản bài hát lên Trang chủ", "ok");
                await reload();
              } catch (err) { toast(err.message, "error"); }
            }, text: "Xuất bản ngay" }),
            h("button", { class: "btn btn-sm", type: "button", onClick: async () => {
              const manualEmbedCheck = item.embed_status !== "verified";
              if (manualEmbedCheck && !(await confirmDialog("Xác nhận khả năng nhúng", "Mở video nguồn và kiểm tra video cho phép nhúng. Bạn xác nhận đã kiểm tra và video có thể phát bằng trình nhúng chính thức?", "Tôi đã xác minh", false))) return;
              try {
                await post(`admin/ingestion/candidates/${item.id}`, { action: "import", confirm_embed: manualEmbedCheck });
                toast("Đã nhập vào hàng chờ kiểm duyệt bản quyền", "ok");
                await reload();
              } catch (err) { toast(err.message, "error"); }
            }, text: "Nhập chờ duyệt" }),
            h("button", { class: "btn btn-sm", type: "button", onClick: async () => {
              try {
                await post(`admin/ingestion/candidates/${item.id}`, { action: "reject" });
                toast("Đã từ chối ứng viên", "ok");
                await reload();
              } catch (err) { toast(err.message, "error"); }
            }, text: "Bỏ qua" })
          ))
        )))
      )
    ));
  }

  async function runNow() {
    try {
      const result = await post("admin/ingestion/run", {});
      toast(`Đã kiểm tra ${result.feeds_checked} kênh, phát hiện ${result.candidates_added} bài mới, lỗi ${result.errors}.`, "ok");
      await reload();
    } catch (err) { toast(err.message, "error"); }
  }

  actionSlot.replaceChildren(
    h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: runNow, text: "Đồng bộ ngay" })
  );
  body.replaceChildren(
    h("div", { class: "surface-card", style: "margin-bottom:16px" },
      h("h2", { style: "font-size:17px;margin-bottom:8px", text: "Cập nhật kho nhạc tự động" }),
      h("p", { style: "font-size:13px;color:var(--ink-secondary);line-height:1.6", text: "Hệ thống kiểm tra feed công khai của các kênh YouTube đã đăng ký. Khi cấu hình YOUTUBE_API_KEY, hệ thống phân trang để quét kho video công khai cũ và mới, chỉ nhận video được YouTube xác nhận cho phép nhúng; không có khóa API thì chỉ nhận feed gần đây và cần xác minh nhúng thủ công. Quản trị viên có thể nhấn Xuất bản ngay để đưa bài hát lên Trang chủ hoặc Nhập chờ duyệt để kiểm tra thêm." })
    ),
    addForm,
    h("section", { style: "margin-bottom:24px" }, h("h2", { style: "font-size:17px;margin-bottom:12px", text: "Kênh đang theo dõi" }), feedHost),
    h("section", null, h("h2", { style: "font-size:17px;margin-bottom:12px", text: "Bài hát mới được phát hiện — chờ nhập" }), candidateHost)
  );
  renderFeeds();
  const pending = await get("admin/ingestion/candidates?status=pending_review");
  renderCandidates(pending.items || []);
}
