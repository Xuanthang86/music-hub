import { get, patch } from "../../api.js";
import {
  clearDirty,
  confirmDialog,
  emptyState,
  formatDate,
  h,
  icon,
  paginationBar,
  reqLabel,
  skeletonList,
  toast,
  trackDirty,
} from "../../ui.js";
import { statusSpan } from "./shared.js";

export async function viewUsers({ body, actionSlot, app }) {
  actionSlot.replaceChildren();
  const state = { q: "", role: "", status: "", page: 0, limit: 25 };
  const searchIn = h("input", { class: "input", type: "search", placeholder: "Tìm email hoặc tên hiển thị..." });
  const roleSel = h("select", { class: "select", "aria-label": "Lọc vai trò" }, h("option", { value: "", text: "Mọi vai trò" }), h("option", { value: "admin", text: "Quản trị viên" }), h("option", { value: "user", text: "Thành viên" }));
  const statusSel = h("select", { class: "select", "aria-label": "Lọc trạng thái tài khoản" }, h("option", { value: "", text: "Mọi trạng thái" }), h("option", { value: "active", text: "Đang hoạt động" }), h("option", { value: "suspended", text: "Đã tạm khóa" }));
  const host = h("div", null, skeletonList(4));

  const load = async () => {
    const p = new URLSearchParams({ q: state.q, role: state.role, status: state.status, page: String(state.page), limit: String(state.limit) });
    const data = await get(`admin/users?${p.toString()}`);
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Không có người dùng phù hợp", "Thay đổi bộ lọc để xem các tài khoản khác."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Tài khoản" }), h("th", { text: "Vai trò" }), h("th", { text: "Trạng thái" }), h("th", { class: "num", text: "Playlist / Thích" }), h("th", { text: "Ngày tạo" }), h("th", { style: "text-align:right", text: "Quản lý" }))),
          h(
            "tbody",
            null,
            ...items.map((u) => {
              const isSelf = u.id === app.me.id;
              return h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: u.display_name || u.email }), h("div", { class: "table-sub", text: u.email })),
                h("td", null, statusSpan(u.role === "admin" ? { text: "Quản trị viên", cls: "status-ok" } : { text: "Thành viên", cls: "status-muted" })),
                h("td", null, statusSpan(u.status === "active" ? { text: "Hoạt động", cls: "status-ok" } : { text: "Tạm khóa", cls: "status-danger" })),
                h("td", { class: "num", text: `${u.playlist_count || 0} / ${u.favorite_count || 0}` }),
                h("td", { text: formatDate(u.created_at) }),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    !isSelf
                      ? h("button", {
                          class: "btn btn-sm",
                          type: "button",
                          onClick: async () => {
                            const nextRole = u.role === "admin" ? "user" : "admin";
                            if (!(await confirmDialog("Đổi vai trò", `Chuyển ${u.email} sang vai trò ${nextRole === "admin" ? "Quản trị viên" : "Thành viên"}?`, "Cập nhật"))) return;
                            try {
                              await patch(`admin/users/${u.id}`, { role: nextRole });
                              toast("Đã cập nhật vai trò người dùng", "ok");
                              load();
                            } catch (err) {
                              toast(err.message, "error");
                            }
                          },
                          text: u.role === "admin" ? "Gỡ Admin" : "Cấp Admin",
                        })
                      : h("span", { style: "font-size:12px;color:var(--ink-muted)", text: "Bạn" }),
                    !isSelf
                      ? h("button", {
                          class: `btn btn-sm ${u.status === "active" ? "btn-danger" : ""}`,
                          type: "button",
                          onClick: async () => {
                            const nextSt = u.status === "active" ? "suspended" : "active";
                            if (!(await confirmDialog("Đổi trạng thái", `${nextSt === "suspended" ? "Tạm khóa" : "Mở khóa"} tài khoản ${u.email}?`, "Xác nhận", nextSt === "suspended"))) return;
                            try {
                              await patch(`admin/users/${u.id}`, { status: nextSt });
                              toast("Đã cập nhật trạng thái tài khoản", "ok");
                              load();
                            } catch (err) {
                              toast(err.message, "error");
                            }
                          },
                          text: u.status === "active" ? "Khóa" : "Mở khóa",
                        })
                      : null
                  )
                )
              );
            })
          )
        )
      ),
      paginationBar(data.total, data.page, data.limit, (np) => { state.page = np; load(); })
    );
  };

  let t;
  searchIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { state.q = searchIn.value.trim(); state.page = 0; load(); }, 250); });
  roleSel.addEventListener("change", () => { state.role = roleSel.value; state.page = 0; load(); });
  statusSel.addEventListener("change", () => { state.status = statusSel.value; state.page = 0; load(); });

  body.replaceChildren(h("div", { class: "toolbar" }, h("div", { class: "search-wrap" }, icon("search"), searchIn), roleSel, statusSel), host);
  await load();
}

export async function viewAudit({ body, actionSlot }) {
  actionSlot.replaceChildren();
  const state = { q: "", entity: "", page: 0, limit: 30 };
  const searchIn = h("input", { class: "input", type: "search", placeholder: "Tìm nội dung thao tác hoặc email..." });
  const entitySel = h(
    "select",
    { class: "select", "aria-label": "Lọc đối tượng" },
    h("option", { value: "", text: "Mọi đối tượng" }),
    h("option", { value: "song", text: "Bài hát" }),
    h("option", { value: "artist", text: "Nghệ sĩ" }),
    h("option", { value: "album", text: "Album" }),
    h("option", { value: "genre", text: "Thể loại" }),
    h("option", { value: "source", text: "Nguồn nhạc" }),
    h("option", { value: "report", text: "Báo cáo bản quyền" }),
    h("option", { value: "user", text: "Người dùng" }),
    h("option", { value: "settings", text: "Cấu hình" })
  );
  const host = h("div", null, skeletonList(4));

  const load = async () => {
    const p = new URLSearchParams({ q: state.q, entity: state.entity, page: String(state.page), limit: String(state.limit) });
    const data = await get(`admin/audit?${p.toString()}`);
    const items = data.items || [];
    if (!items.length) {
      host.replaceChildren(emptyState("Chưa có nhật ký hệ thống", "Mọi thao tác thêm, sửa, xóa và kiểm duyệt của quản trị viên sẽ được lưu tự động tại đây."));
      return;
    }
    host.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Thời gian" }), h("th", { text: "Người thực hiện" }), h("th", { text: "Nội dung" }), h("th", { text: "Đối tượng" }))),
          h(
            "tbody",
            null,
            ...items.map((l) =>
              h(
                "tr",
                null,
                h("td", { class: "mono", style: "white-space:nowrap;font-size:12px", text: formatDate(l.created_at) }),
                h("td", { text: l.actor_email || "system" }),
                h("td", null, h("div", { class: "table-primary", text: l.summary }), l.details ? h("div", { class: "table-sub", text: l.details }) : null),
                h("td", { class: "mono", style: "font-size:12px", text: `${l.entity_type} #${l.entity_id || "-"}` })
              )
            )
          )
        )
      ),
      paginationBar(data.total, data.page, data.limit, (np) => { state.page = np; load(); })
    );
  };

  let t;
  searchIn.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { state.q = searchIn.value.trim(); state.page = 0; load(); }, 250); });
  entitySel.addEventListener("change", () => { state.entity = entitySel.value; state.page = 0; load(); });

  body.replaceChildren(h("div", { class: "toolbar" }, h("div", { class: "search-wrap" }, icon("search"), searchIn), entitySel), host);
  await load();
}

export async function viewSettings({ body, actionSlot, app }) {
  actionSlot.replaceChildren();
  const data = await get("admin/settings");
  const m = data.map || {};

  const siteName = h("input", { class: "input", type: "text", required: true, value: m.site_name || "Music Hub" });
  const tagline = h("input", { class: "input", type: "text", value: m.site_tagline || "" });
  const notice = h("input", { class: "input", type: "text", value: m.site_notice || "", placeholder: "Để trống nếu không hiển thị thông báo đầu trang" });
  const contact = h("input", { class: "input", type: "email", value: m.contact_email || "", placeholder: "lienhe@domain.com" });
  const maxMb = h("input", { class: "input", type: "number", min: "1", max: "15", value: m.max_upload_mb || "15" });
  const pageSize = h("input", { class: "input", type: "number", min: "6", max: "50", value: m.default_page_size || "20" });
  const iosStore = h("input", { class: "input", type: "url", value: m.ios_store_url || "https://apps.apple.com/", placeholder: "https://apps.apple.com/..." });
  const androidStore = h("input", { class: "input", type: "url", value: m.android_store_url || "https://play.google.com/store", placeholder: "https://play.google.com/store/..." });
  const footerText = h("textarea", { class: "textarea" }, m.footer_text || "");
  const allowReg = h("input", { type: "checkbox", checked: m.allow_registration !== "0" });

  const form = h(
    "form",
    {
      class: "surface-card form-grid",
      style: "max-width:820px",
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await patch("admin/settings", {
            site_name: siteName.value.trim(),
            site_tagline: tagline.value.trim(),
            site_notice: notice.value.trim(),
            contact_email: contact.value.trim(),
            max_upload_mb: maxMb.value.trim(),
            default_page_size: pageSize.value.trim(),
            ios_store_url: iosStore.value.trim(),
            android_store_url: androidStore.value.trim(),
            footer_text: footerText.value.trim(),
            allow_registration: allowReg.checked ? "1" : "0",
          });
          await app.refreshConfig();
          clearDirty(form);
          toast("Đã lưu cấu hình hệ thống", "ok");
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    h("div", { class: "field" }, reqLabel("Tên nền tảng"), siteName),
    h("div", { class: "field" }, h("label", { text: "Khẩu hiệu (tagline)" }), tagline),
    h("div", { class: "field full" }, h("label", { text: "Thông báo ngắn đầu trang" }), notice),
    h("div", { class: "field" }, h("label", { text: "Email liên hệ" }), contact),
    h("div", { class: "field" }, h("label", { text: "Dung lượng tối đa mỗi tệp nhạc (1–15 MB)" }), maxMb),
    h("div", { class: "field" }, h("label", { text: "Liên kết App Store (iOS)" }), iosStore),
    h("div", { class: "field" }, h("label", { text: "Liên kết CH Play (Android)" }), androidStore),
    h("div", { class: "field" }, h("label", { text: "Số bài hát mỗi trang (6–50)" }), pageSize),
    h("div", { class: "field", style: "justify-content:flex-end" }, h("label", { class: "check-row" }, allowReg, "Cho phép người dùng tự đăng ký tài khoản mới")),
    h("div", { class: "field full" }, h("label", { text: "Nội dung chân trang" }), footerText),
    h("div", { class: "form-actions full" }, h("button", { class: "btn btn-primary", type: "submit", text: "Lưu cấu hình" }))
  );
  trackDirty(form);

  body.replaceChildren(form);
}
