import { get, patch, post } from "../../api.js";
import {
  closeModal,
  emptyState,
  formatDate,
  h,
  openModal,
  requestCloseModal,
  safeUrl,
  statusLabelAI,
  statusLabelReport,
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
  let tab = "queue";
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

  const drawReports = async () => {
    const data = await get("admin/reports");
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Chưa có báo cáo bản quyền nào", "Khi người nghe gửi báo cáo bản quyền, danh sách sẽ hiển thị tại đây để bạn xử lý."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Nội dung báo cáo" }), h("th", { text: "Người gửi" }), h("th", { text: "Trạng thái" }), h("th", { style: "text-align:right", text: "Xử lý" }))),
          h(
            "tbody",
            null,
            ...items.map((r) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: r.reason }), h("div", { class: "table-sub", text: `${r.song_title ? `Bài: ${r.song_title} · ` : ""}${r.details.slice(0, 120)}` })),
                h("td", { text: r.reporter_email || "Ẩn danh" }),
                h("td", null, statusSpan(statusLabelReport(r.status)), h("div", { class: "table-sub", text: formatDate(r.created_at) })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", {
                      class: "btn btn-sm btn-primary",
                      type: "button",
                      onClick: () => {
                        const stSel = h(
                          "select",
                          { class: "select" },
                          h("option", { value: "open", selected: r.status === "open", text: "Mới tiếp nhận" }),
                          h("option", { value: "reviewing", selected: r.status === "reviewing", text: "Đang xem xét" }),
                          h("option", { value: "resolved", selected: r.status === "resolved", text: "Đã xử lý" }),
                          h("option", { value: "dismissed", selected: r.status === "dismissed", text: "Bác bỏ / đóng" })
                        );
                        const notesIn = h("textarea", { class: "textarea", placeholder: "Ghi chú kết luận xử lý..." }, r.resolution_notes || "");
                        const unpub = h("input", { type: "checkbox" });
                        const ev = safeUrl(r.evidence_url);
                        openModal(
                          `Xử lý báo cáo #${r.id}`,
                          h(
                            "form",
                            {
                              style: "display:flex;flex-direction:column;gap:14px",
                              onSubmit: async (e) => {
                                e.preventDefault();
                                try {
                                  await patch(`admin/reports/${r.id}`, {
                                    status: stSel.value,
                                    resolution_notes: notesIn.value.trim(),
                                    unpublish_song: unpub.checked,
                                  });
                                  closeModal();
                                  toast("Đã cập nhật báo cáo bản quyền", "ok");
                                  drawReports();
                                } catch (err) {
                                  toast(err.message, "error");
                                }
                              },
                            },
                            h("p", { style: "font-size:14px;color:var(--ink-secondary);line-height:1.6", text: r.details }),
                            ev ? h("a", { href: ev, target: "_blank", rel: "noopener noreferrer", text: "Xem liên kết bằng chứng" }) : null,
                            h("div", { class: "field" }, h("label", { text: "Trạng thái xử lý" }), stSel),
                            h("div", { class: "field" }, h("label", { text: "Ghi chú kết luận" }), notesIn),
                            r.song_id ? h("label", { class: "check-row" }, unpub, "Gỡ tạm bài hát này khỏi công khai") : null,
                            h("div", { class: "form-actions" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu xử lý" }))
                          )
                        );
                      },
                      text: "Xem & xử lý",
                    })
                  )
                )
              )
            )
          )
        )
      )
    );
  };

  const t1 = h("button", { class: "tab-btn active", type: "button", text: "Hàng đợi chờ duyệt", onClick: () => { tab = "queue"; t1.classList.add("active"); t2.classList.remove("active"); drawQueue(); } });
  const t2 = h("button", { class: "tab-btn", type: "button", text: "Báo cáo bản quyền", onClick: () => { tab = "reports"; t2.classList.add("active"); t1.classList.remove("active"); drawReports(); } });

  body.replaceChildren(h("div", { class: "tabs" }, t1, t2), host);
  await (tab === "queue" ? drawQueue() : drawReports());
}
