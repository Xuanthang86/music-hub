import { get, post } from "../../api.js";
import {
  closeModal,
  emptyState,
  h,
  openModal,
  requestCloseModal,
  safeUrl,
  statusLabelAI,
  statusLabelRights,
  toast,
} from "../../ui.js";
import { statusSpan } from "./shared.js";

export function openReviewModal(song, onDone) {
  const rightsSel = h(
    "select",
    { class: "select" },
    h("option", { value: "verified", selected: song.rights_status === "verified", text: "Đã xác minh đủ quyền" }),
    h("option", { value: "pending", selected: song.rights_status === "pending", text: "Chờ kiểm duyệt" }),
    h("option", { value: "rejected", selected: song.rights_status === "rejected", text: "Từ chối / gỡ bỏ" })
  );
  const aiSel = h(
    "select",
    { class: "select" },
    h("option", { value: "human_verified", selected: song.ai_status === "human_verified", text: "Xác nhận do người thực hiện" }),
    h("option", { value: "needs_review", selected: song.ai_status === "needs_review", text: "Cần xem lại thêm" }),
    h("option", { value: "ai_suspected", selected: song.ai_status === "ai_suspected", text: "Nghi vấn AI (giữ lại)" }),
    h("option", { value: "ai_confirmed", selected: song.ai_status === "ai_confirmed", text: "Xác nhận có AI tạo sinh" }),
    h("option", { value: "not_checked", selected: song.ai_status === "not_checked", text: "Chưa kiểm tra" })
  );
  const notesIn = h(
    "textarea",
    {
      class: "textarea",
      required: true,
      placeholder: "Ghi rõ bằng chứng kiểm tra URL nguồn, phạm vi giấy phép và xác minh tác giả...",
    },
    song.ai_notes || ""
  );

  const srcHref = safeUrl(song.source_url);
  const licHref = safeUrl(song.license_url);

  const form = h(
    "form",
    {
      style: "display:flex;flex-direction:column;gap:14px",
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await post(`admin/review/${song.id}`, {
            rights: rightsSel.value,
            ai: aiSel.value,
            notes: notesIn.value.trim(),
          });
          closeModal();
          toast("Đã lưu kết quả kiểm duyệt", "ok");
          onDone();
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    h(
      "div",
      { class: "surface-card" },
      h("div", { style: "font-weight:600;margin-bottom:4px", text: `${song.title} — ${song.artist}` }),
      h("div", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:6px", text: `Khai báo AI: ${song.ai_declaration}` }),
      h(
        "div",
        { style: "display:flex;gap:14px;flex-wrap:wrap;font-size:13px" },
        srcHref ? h("a", { href: srcHref, target: "_blank", rel: "noopener noreferrer", text: "Mở nguồn gốc" }) : null,
        licHref ? h("a", { href: licHref, target: "_blank", rel: "noopener noreferrer", text: `Mở giấy phép (${song.license})` }) : null,
        h("a", { href: `/api/audio/${song.id}`, target: "_blank", rel: "noopener noreferrer", text: "Mở tệp âm thanh" })
      )
    ),
    h(
      "div",
      { class: "form-grid" },
      h("div", { class: "field" }, h("label", { text: "Trạng thái quyền sử dụng" }), rightsSel),
      h("div", { class: "field" }, h("label", { text: "Trạng thái xác minh AI" }), aiSel)
    ),
    h(
      "div",
      { class: "field" },
      h("label", null, "Bằng chứng / ghi chú kiểm duyệt ", h("span", { class: "req-star", "aria-hidden": "true", text: "*" })),
      notesIn
    ),
    h("p", { class: "field-hint", text: "Bài hát chỉ tự động xuất bản công khai khi đạt cả hai điều kiện: Đã xác minh đủ quyền và Xác nhận do người thực hiện." }),
    h("div", { class: "form-actions" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu kết quả duyệt" }))
  );

  openModal("Kiểm duyệt bản quyền & nguồn gốc", form, { wide: true });
}

export async function viewModeration({ body, actionSlot, app }) {
  actionSlot.replaceChildren();
  const host = h("div");

  const drawQueue = async () => {
    const data = await get("admin/songs?status=pending&limit=50");
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Hàng đợi kiểm duyệt trống", "Tất cả bài hát hiện đã được xem xét."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Bài hát" }), h("th", { text: "Khai báo AI" }), h("th", { text: "Trạng thái" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((s) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: s.title }), h("div", { class: "table-sub", text: `${s.artist} · ${s.license}` })),
                h("td", { text: s.ai_declaration }),
                h("td", null, statusSpan(statusLabelRights(s.rights_status)), h("div", { class: "table-sub", text: statusLabelAI(s.ai_status).text })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.playList([s], 0), text: "Nghe" }),
                    h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: () => openReviewModal(s, drawQueue), text: "Kiểm duyệt" })
                  )
                )
              )
            )
          )
        )
      )
    );
  };

  body.replaceChildren(host);
  await drawQueue();
}
