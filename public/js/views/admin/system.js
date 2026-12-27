import { del, get, patch, post } from "../../api.js";
import {
  clearDirty,
  confirmDialog,
  emptyState,
  formatDate,
  h,
  icon,
  paginationBar,
  reqLabel,
  searchField,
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

  body.replaceChildren(h("div", { class: "toolbar" }, searchField(searchIn, () => { clearTimeout(t); state.q = ""; state.page = 0; load(); }), roleSel, statusSel), host);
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

  body.replaceChildren(h("div", { class: "toolbar" }, searchField(searchIn, () => { clearTimeout(t); state.q = ""; state.page = 0; load(); }), entitySel), host);
  await load();
}

function removeBackgroundFromImage(img, tolerance = 38, clearEnclosedWhite = false) {
  const maxDim = 960;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const W = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const H = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));

  const work = document.createElement("canvas");
  work.width = W;
  work.height = H;
  const ctx = work.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const imageData = ctx.getImageData(0, 0, W, H);
  const d = imageData.data;

  // Sample average border background color from 4 corners
  const sample = (x, y) => {
    const i = (y * W + x) * 4;
    return [d[i], d[i + 1], d[i + 2], d[i + 3]];
  };
  const corners = [sample(1, 1), sample(W - 2, 1), sample(1, H - 2), sample(W - 2, H - 2)];
  const opaqueCorners = corners.filter((c) => c[3] > 200);
  const hasSolidBg = opaqueCorners.length >= 2;

  if (hasSolidBg) {
    const bgR = opaqueCorners.reduce((s, c) => s + c[0], 0) / opaqueCorners.length;
    const bgG = opaqueCorners.reduce((s, c) => s + c[1], 0) / opaqueCorners.length;
    const bgB = opaqueCorners.reduce((s, c) => s + c[2], 0) / opaqueCorners.length;
    const hard = Math.max(8, tolerance);
    const soft = hard + 46;

    const dist = (i) => {
      const dr = d[i] - bgR;
      const dg = d[i + 1] - bgG;
      const db = d[i + 2] - bgB;
      return Math.sqrt(dr * dr + dg * dg + db * db);
    };

    const visited = new Uint8Array(W * H);
    const isBg = new Uint8Array(W * H);
    const queue = new Int32Array(W * H);
    let qh = 0;
    let qt = 0;

    const enqueue = (x, y) => {
      const p = y * W + x;
      if (visited[p]) return;
      visited[p] = 1;
      const i = p * 4;
      if (d[i + 3] < 20 || dist(i) <= hard) {
        isBg[p] = 1;
        queue[qt++] = p;
      }
    };

    for (let x = 0; x < W; x++) {
      enqueue(x, 0);
      enqueue(x, H - 1);
    }
    for (let y = 0; y < H; y++) {
      enqueue(0, y);
      enqueue(W - 1, y);
    }
    while (qh < qt) {
      const p = queue[qh++];
      const x = p % W;
      const y = (p - x) / W;
      if (x > 0) enqueue(x - 1, y);
      if (x < W - 1) enqueue(x + 1, y);
      if (y > 0) enqueue(x, y - 1);
      if (y < H - 1) enqueue(x, y + 1);
    }

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const i = p * 4;
        if (isBg[p]) {
          d[i + 3] = 0;
          continue;
        }
        const touchesBg =
          (x > 0 && isBg[p - 1]) ||
          (x < W - 1 && isBg[p + 1]) ||
          (y > 0 && isBg[p - W]) ||
          (y < H - 1 && isBg[p + W]);
        if (touchesBg) {
          const dd = dist(i);
          if (dd < soft) {
            const a = Math.max(0, Math.min(1, (dd - hard * 0.35) / (soft - hard * 0.35)));
            d[i + 3] = Math.round(d[i + 3] * a);
            if (a > 0.08) {
              d[i] = Math.max(0, Math.min(255, Math.round((d[i] - bgR * (1 - a)) / a)));
              d[i + 1] = Math.max(0, Math.min(255, Math.round((d[i + 1] - bgG * (1 - a)) / a)));
              d[i + 2] = Math.max(0, Math.min(255, Math.round((d[i + 2] - bgB * (1 - a)) / a)));
            }
          }
        }
      }
    }

    if (clearEnclosedWhite) {
      for (let p = 0; p < W * H; p++) {
        const i = p * 4;
        if (d[i + 3] > 20 && dist(i) <= hard * 0.85) {
          d[i + 3] = 0;
        }
      }
    }

    ctx.putImageData(imageData, 0, 0);
  }

  // Auto-crop transparent margins
  let minX = W;
  let minY = H;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (d[(y * W + x) * 4 + 3] > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX <= minX || maxY <= minY) return work;

  const pad = 8;
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  const maxOutW = 680;
  const outScale = Math.min(1, maxOutW / (cw + pad * 2));
  const outW = Math.max(1, Math.round((cw + pad * 2) * outScale));
  const outH = Math.max(1, Math.round((ch + pad * 2) * outScale));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const octx = out.getContext("2d");
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(
    work,
    minX,
    minY,
    cw,
    ch,
    Math.round(pad * outScale),
    Math.round(pad * outScale),
    Math.round(cw * outScale),
    Math.round(ch * outScale)
  );
  return out;
}

export async function viewSettings({ body, actionSlot, app }) {
  actionSlot.replaceChildren();
  const data = await get("admin/settings");
  const m = data.map || {};

  // Logo management card with automatic client-side background removal
  let loadedImg = null;
  let processedBlob = null;
  let origObjectUrl = "";
  let processedObjectUrl = "";

  const currentLogoImg = h("img", {
    class: "logo-preview-img",
    src: app.config.logo_url || "/assets/logo-music-hub.png?v=39",
    alt: "Logo hiện tại",
  });
  const logoBadge = h("span", {
    class: "logo-status-note",
    text: app.config.is_custom_logo ? "Đang dùng logo tùy chỉnh đã tách nền" : "Đang dùng logo mặc định Music Hub",
  });
  const origImg = h("img", { class: "logo-preview-img", alt: "Ảnh gốc tải lên" });
  const cutImg = h("img", { class: "logo-preview-img", alt: "Logo sau khi tách nền" });
  const previewPair = h(
    "div",
    { class: "logo-preview-grid", hidden: true },
    h("div", { class: "logo-preview-box" }, h("div", { class: "logo-preview-label", text: "Ảnh gốc" }), h("div", { class: "logo-checker" }, origImg)),
    h("div", { class: "logo-preview-box" }, h("div", { class: "logo-preview-label", text: "Đã tự tách nền (PNG trong suốt)" }), h("div", { class: "logo-checker" }, cutImg))
  );

  const fileInput = h("input", {
    class: "input",
    type: "file",
    accept: "image/png,image/jpeg,image/webp",
    "aria-label": "Chọn ảnh logo mới",
  });
  const tolLabel = h("span", { class: "mono", text: "38" });
  const tolSlider = h("input", { type: "range", min: "10", max: "95", value: "38", step: "1", "aria-label": "Độ nhạy tách nền" });
  const clearInnerChk = h("input", { type: "checkbox" });
  const saveLogoBtn = h("button", { class: "btn btn-primary btn-sm", type: "button", disabled: true, text: "Lưu logo mới" });
  const resetLogoBtn = h("button", {
    class: "btn btn-sm",
    type: "button",
    disabled: !app.config.is_custom_logo,
    text: "Khôi phục logo mặc định",
  });
  const controlsWrap = h(
    "div",
    { class: "logo-controls-wrap", hidden: true },
    h(
      "div",
      { class: "logo-slider-row" },
      h("label", { text: "Độ nhạy tách nền:" }),
      tolSlider,
      tolLabel
    ),
    h("label", { class: "check-row" }, clearInnerChk, "Xóa thêm nền trắng khép kín bên trong chữ/khung")
  );

  const runCutout = () => {
    if (!loadedImg) return;
    tolLabel.textContent = tolSlider.value;
    const canvas = removeBackgroundFromImage(loadedImg, Number(tolSlider.value), clearInnerChk.checked);
    canvas.toBlob((blob) => {
      if (!blob) {
        toast("Không thể xử lý ảnh logo", "error");
        return;
      }
      if (blob.size > 2 * 1024 * 1024) {
        toast("Ảnh logo sau tách nền vượt quá 2 MB, hãy dùng ảnh nhỏ hơn", "error");
        saveLogoBtn.disabled = true;
        return;
      }
      processedBlob = blob;
      if (processedObjectUrl) URL.revokeObjectURL(processedObjectUrl);
      processedObjectUrl = URL.createObjectURL(blob);
      cutImg.src = processedObjectUrl;
      saveLogoBtn.disabled = false;
    }, "image/png");
  };

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast("Vui lòng chọn ảnh nhỏ hơn 5 MB", "error");
      fileInput.value = "";
      return;
    }
    if (origObjectUrl) URL.revokeObjectURL(origObjectUrl);
    origObjectUrl = URL.createObjectURL(file);
    origImg.src = origObjectUrl;
    const img = new Image();
    img.onload = () => {
      loadedImg = img;
      previewPair.hidden = false;
      controlsWrap.hidden = false;
      runCutout();
    };
    img.onerror = () => toast("Không thể đọc tệp ảnh này", "error");
    img.src = origObjectUrl;
  });

  tolSlider.addEventListener("input", runCutout);
  clearInnerChk.addEventListener("change", runCutout);

  saveLogoBtn.onclick = async () => {
    if (!processedBlob) return;
    saveLogoBtn.disabled = true;
    saveLogoBtn.textContent = "Đang lưu...";
    try {
      const fd = new FormData();
      fd.append("logo", processedBlob, "logo.png");
      const res = await post("admin/logo", fd);
      await app.refreshConfig();
      currentLogoImg.src = res.logo_url || app.config.logo_url;
      logoBadge.textContent = "Đang dùng logo tùy chỉnh đã tách nền";
      resetLogoBtn.disabled = false;
      previewPair.hidden = true;
      controlsWrap.hidden = true;
      fileInput.value = "";
      loadedImg = null;
      processedBlob = null;
      toast("Đã cập nhật logo mới (đã tách nền)", "ok");
    } catch (err) {
      toast(err.message, "error");
      saveLogoBtn.disabled = false;
    } finally {
      saveLogoBtn.textContent = "Lưu logo mới";
    }
  };

  resetLogoBtn.onclick = async () => {
    if (!(await confirmDialog("Khôi phục logo", "Quay lại logo mặc định Music Hub?", "Khôi phục"))) return;
    try {
      const res = await del("admin/logo");
      await app.refreshConfig();
      currentLogoImg.src = res.logo_url || "/assets/logo-music-hub.png?v=39";
      logoBadge.textContent = "Đang dùng logo mặc định Music Hub";
      resetLogoBtn.disabled = true;
      toast("Đã khôi phục logo mặc định", "ok");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  const logoCard = h(
    "div",
    { class: "surface-card logo-settings-card", style: "max-width:820px;margin-bottom:18px" },
    h("div", { class: "logo-card-head" }, h("h3", { text: "Logo nền tảng (Tự động tách nền)" }), logoBadge),
    h("div", { class: "logo-current-row" }, h("div", { class: "logo-checker logo-checker-current" }, currentLogoImg)),
    h(
      "div",
      { class: "field", style: "margin-top:14px" },
      h("label", { text: "Tải ảnh logo mới (PNG, JPG, WebP — tối đa 5 MB, hệ thống tự tách nền trắng/đơn sắc)" }),
      fileInput
    ),
    controlsWrap,
    previewPair,
    h("div", { class: "form-actions", style: "margin-top:14px" }, saveLogoBtn, resetLogoBtn)
  );

  const siteName = h("input", { class: "input", type: "text", required: true, value: m.site_name || "Music Hub" });
  const tagline = h("input", { class: "input", type: "text", value: m.site_tagline || "" });
  const notice = h("input", { class: "input", type: "text", value: m.site_notice || "", placeholder: "Để trống nếu không hiển thị thông báo đầu trang" });
  const contact = h("input", { class: "input", type: "email", value: m.contact_email || "", placeholder: "lienhe@domain.com" });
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
    h("div", { class: "field" }, h("label", { text: "Liên kết App Store (iOS)" }), iosStore),
    h("div", { class: "field" }, h("label", { text: "Liên kết CH Play (Android)" }), androidStore),
    h("div", { class: "field" }, h("label", { text: "Số bài hát mỗi trang (6–50)" }), pageSize),
    h("div", { class: "field", style: "justify-content:flex-end" }, h("label", { class: "check-row" }, allowReg, "Cho phép người dùng tự đăng ký tài khoản mới")),
    h("div", { class: "field full" }, h("label", { text: "Nội dung chân trang" }), footerText),
    h("div", { class: "form-actions full" }, h("button", { class: "btn btn-primary", type: "submit", text: "Lưu cấu hình" }))
  );
  trackDirty(form);

  body.replaceChildren(logoCard, form);
}
