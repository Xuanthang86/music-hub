import { del, get, patch, post } from "../../api.js";
import { closeModal, confirmDialog, emptyState, h, icon, openModal, reqLabel, requestCloseModal, toast } from "../../ui.js";
import { statusSpan } from "./shared.js";

export async function viewArtists({ body, actionSlot }) {
  const openForm = (artist = null) => {
    const isEdit = Boolean(artist);
    const nameIn = h("input", { class: "input", type: "text", required: true, value: artist?.name || "" });
    const countryIn = h("input", { class: "input", type: "text", value: artist?.country || "", placeholder: "Việt Nam, Quốc tế..." });
    const webIn = h("input", { class: "input", type: "url", value: artist?.website_url || "", placeholder: "https://..." });
    const bioIn = h("textarea", { class: "textarea" }, artist?.bio || "");
    const avatarFile = h("input", { class: "input", type: "file", accept: "image/jpeg,image/png,image/webp,image/gif" });
    const avatarUrl = h("input", { class: "input", type: "url", value: artist?.avatar_url || "", placeholder: "https://... (tùy chọn)" });
    const featured = h("input", { type: "checkbox", checked: Boolean(artist?.featured) });

    openModal(
      isEdit ? `Sửa nghệ sĩ: ${artist.name}` : "Thêm nghệ sĩ mới",
      h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              const fd = new FormData();
              fd.append("name", nameIn.value.trim());
              fd.append("country", countryIn.value.trim());
              fd.append("website_url", webIn.value.trim());
              fd.append("bio", bioIn.value.trim());
              fd.append("avatar_url", avatarUrl.value.trim());
              fd.append("featured", featured.checked ? "1" : "0");
              if (avatarFile.files?.[0]) fd.append("avatar", avatarFile.files[0]);
              if (isEdit) await patch(`admin/artists/${artist.id}`, fd);
              else await post("admin/artists", fd);
              closeModal();
              toast(isEdit ? "Đã cập nhật nghệ sĩ" : "Đã thêm nghệ sĩ", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field" }, reqLabel("Tên nghệ sĩ"), nameIn),
        h("div", { class: "field" }, h("label", { text: "Quốc gia" }), countryIn),
        h("div", { class: "field full" }, h("label", { text: "Website (https://)" }), webIn),
        h("div", { class: "field full" }, h("label", { text: "Tiểu sử ngắn" }), bioIn),
        h("div", { class: "field" }, h("label", { text: "Tải ảnh đại diện" }), avatarFile),
        h("div", { class: "field" }, h("label", { text: "Hoặc URL ảnh (https://)" }), avatarUrl),
        h("div", { class: "full" }, h("label", { class: "check-row" }, featured, "Đánh dấu nghệ sĩ nổi bật")),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      ),
      { wide: true }
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm nghệ sĩ"));

  const load = async () => {
    const { items } = await get("admin/artists");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có nghệ sĩ", "Thêm nghệ sĩ mới hoặc tải lên bài hát để tự động tạo hồ sơ nghệ sĩ."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Nghệ sĩ" }), h("th", { text: "Quốc gia" }), h("th", { class: "num", text: "Bài hát / Album" }), h("th", { text: "Hiển thị" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((a) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: a.name })),
                h("td", { text: a.country || "—" }),
                h("td", { class: "num", text: `${a.song_count || 0} / ${a.album_count || 0}` }),
                h("td", null, a.featured ? statusSpan({ text: "Nổi bật", cls: "status-ok" }) : statusSpan({ text: "Thường", cls: "status-muted" })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(a), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa nghệ sĩ", `Xóa nghệ sĩ "${a.name}"? Các bài hát liên quan vẫn được giữ lại.`, "Xóa", true))) return;
                        try {
                          await del(`admin/artists/${a.id}`);
                          toast("Đã xóa nghệ sĩ", "ok");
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
          )
        )
      )
    );
  };
  await load();
}

export async function viewAlbums({ body, actionSlot }) {
  const artistsRes = await get("admin/artists").catch(() => ({ items: [] }));
  const artists = artistsRes.items || [];

  const openForm = (album = null) => {
    const isEdit = Boolean(album);
    const titleIn = h("input", { class: "input", type: "text", required: true, value: album?.title || "" });
    const artistSel = h(
      "select",
      { class: "select" },
      h("option", { value: "", text: "— Chọn nghệ sĩ —" }),
      ...artists.map((a) => h("option", { value: String(a.id), selected: Number(album?.artist_id) === a.id, text: a.name }))
    );
    const artistNameIn = h("input", { class: "input", type: "text", value: album?.artist_name || "", placeholder: "Hoặc ghi tên nghệ sĩ / Nhiều nghệ sĩ" });
    const yearIn = h("input", { class: "input", type: "number", min: "1900", max: "2100", value: album?.release_year || "" });
    const descIn = h("textarea", { class: "textarea" }, album?.description || "");
    const coverFile = h("input", { class: "input", type: "file", accept: "image/jpeg,image/png,image/webp,image/gif" });
    const coverUrl = h("input", { class: "input", type: "url", value: album?.cover_url || "", placeholder: "https://..." });

    openModal(
      isEdit ? `Sửa album: ${album.title}` : "Thêm album mới",
      h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              const fd = new FormData();
              fd.append("title", titleIn.value.trim());
              fd.append("artist_id", artistSel.value);
              fd.append("artist_name", artistNameIn.value.trim());
              fd.append("release_year", yearIn.value.trim());
              fd.append("description", descIn.value.trim());
              fd.append("cover_url", coverUrl.value.trim());
              if (coverFile.files?.[0]) fd.append("cover", coverFile.files[0]);
              if (isEdit) await patch(`admin/albums/${album.id}`, fd);
              else await post("admin/albums", fd);
              closeModal();
              toast(isEdit ? "Đã cập nhật album" : "Đã thêm album", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field full" }, reqLabel("Tên album"), titleIn),
        h("div", { class: "field" }, h("label", { text: "Nghệ sĩ liên kết" }), artistSel),
        h("div", { class: "field" }, h("label", { text: "Tên hiển thị nghệ sĩ" }), artistNameIn),
        h("div", { class: "field" }, h("label", { text: "Năm phát hành" }), yearIn),
        h("div", { class: "field" }, h("label", { text: "Tải ảnh bìa" }), coverFile),
        h("div", { class: "field full" }, h("label", { text: "Hoặc URL ảnh bìa (https://)" }), coverUrl),
        h("div", { class: "field full" }, h("label", { text: "Mô tả" }), descIn),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      ),
      { wide: true }
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm album"));

  const load = async () => {
    const { items } = await get("admin/albums");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có album nào", "Tạo album mới để nhóm các bài hát theo chủ đề hoặc đợt phát hành."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Album" }), h("th", { text: "Nghệ sĩ" }), h("th", { class: "num", text: "Năm" }), h("th", { class: "num", text: "Số bài" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((a) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: a.title })),
                h("td", { text: a.artist_name || "—" }),
                h("td", { class: "num", text: String(a.release_year || "—") }),
                h("td", { class: "num", text: String(a.song_count || 0) }),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(a), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa album", `Xóa album "${a.title}"? Các bài hát trong album vẫn được giữ lại.`, "Xóa", true))) return;
                        try {
                          await del(`admin/albums/${a.id}`);
                          toast("Đã xóa album", "ok");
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
          )
        )
      )
    );
  };
  await load();
}

export async function viewGenres({ body, actionSlot }) {
  const openForm = (genre = null) => {
    const isEdit = Boolean(genre);
    const nameIn = h("input", { class: "input", type: "text", required: true, value: genre?.name || "" });
    const descIn = h("textarea", { class: "textarea" }, genre?.description || "");
    openModal(
      isEdit ? `Sửa thể loại: ${genre.name}` : "Thêm thể loại",
      h(
        "form",
        {
          style: "display:flex;flex-direction:column;gap:14px",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              if (isEdit) await patch(`admin/genres/${genre.id}`, { name: nameIn.value.trim(), description: descIn.value.trim() });
              else await post("admin/genres", { name: nameIn.value.trim(), description: descIn.value.trim() });
              closeModal();
              toast(isEdit ? "Đã cập nhật thể loại" : "Đã thêm thể loại", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field" }, reqLabel("Tên thể loại"), nameIn),
        h("div", { class: "field" }, h("label", { text: "Mô tả" }), descIn),
        h("div", { class: "form-actions" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      )
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm thể loại"));

  const load = async () => {
    const { items } = await get("admin/genres");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có thể loại", "Thêm thể loại nhạc để chuẩn hóa việc phân loại và lọc bài hát."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Thể loại" }), h("th", { text: "Mô tả" }), h("th", { class: "num", text: "Số bài" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((g) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: g.name })),
                h("td", { text: g.description || "—" }),
                h("td", { class: "num", text: String(g.song_count || 0) }),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(g), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa thể loại", `Xóa thể loại "${g.name}"?`, "Xóa", true))) return;
                        try {
                          await del(`admin/genres/${g.id}`);
                          toast("Đã xóa thể loại", "ok");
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
          )
        )
      )
    );
  };
  await load();
}

export async function viewSources({ body, actionSlot }) {
  const openForm = (src = null) => {
    const isEdit = Boolean(src);
    const nameIn = h("input", { class: "input", type: "text", required: true, value: src?.name || "", placeholder: "Ví dụ: Free Music Archive, Musopen..." });
    const webIn = h("input", { class: "input", type: "url", value: src?.website_url || "", placeholder: "https://..." });
    const licIn = h("input", { class: "input", type: "text", value: src?.default_license || "", placeholder: "CC BY 4.0" });
    const licUrlIn = h("input", { class: "input", type: "url", value: src?.default_license_url || "", placeholder: "https://..." });
    const notesIn = h("textarea", { class: "textarea" }, src?.verification_notes || "");
    const trusted = h("input", { type: "checkbox", checked: Boolean(src?.trusted) });

    openModal(
      isEdit ? `Sửa nguồn nhạc: ${src.name}` : "Thêm nguồn nhạc",
      h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            const payload = {
              name: nameIn.value.trim(),
              website_url: webIn.value.trim(),
              default_license: licIn.value.trim(),
              default_license_url: licUrlIn.value.trim(),
              verification_notes: notesIn.value.trim(),
              trusted: trusted.checked,
            };
            try {
              if (isEdit) await patch(`admin/sources/${src.id}`, payload);
              else await post("admin/sources", payload);
              closeModal();
              toast(isEdit ? "Đã cập nhật nguồn nhạc" : "Đã thêm nguồn nhạc", "ok");
              load();
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field full" }, reqLabel("Tên nguồn nhạc"), nameIn),
        h("div", { class: "field full" }, h("label", { text: "Website nguồn (https://)" }), webIn),
        h("div", { class: "field" }, h("label", { text: "Giấy phép mặc định" }), licIn),
        h("div", { class: "field" }, h("label", { text: "URL giấy phép mặc định" }), licUrlIn),
        h("div", { class: "field full" }, h("label", { text: "Ghi chú xác minh bản quyền" }), notesIn),
        h("div", { class: "full" }, h("label", { class: "check-row" }, trusted, "Đánh dấu nguồn đã được kiểm chứng độ tin cậy")),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu" }))
      ),
      { wide: true }
    );
  };

  actionSlot.replaceChildren(h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => openForm(null) }, icon("plus"), "Thêm nguồn nhạc"));

  const load = async () => {
    const { items } = await get("admin/sources");
    if (!items.length) {
      body.replaceChildren(emptyState("Chưa có nguồn nhạc", "Lưu các kho nhạc có giấy phép minh bạch để điền nhanh thông tin khi tải bài hát."));
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { class: "table-wrap" },
        h(
          "table",
          { class: "data-table" },
          h("thead", null, h("tr", null, h("th", { text: "Nguồn nhạc" }), h("th", { text: "Giấy phép mặc định" }), h("th", { class: "num", text: "Số bài" }), h("th", { text: "Độ tin cậy" }), h("th", { style: "text-align:right", text: "Thao tác" }))),
          h(
            "tbody",
            null,
            ...items.map((s) =>
              h(
                "tr",
                null,
                h("td", null, h("div", { class: "table-primary", text: s.name }), s.website_url ? h("div", { class: "table-sub", text: s.website_url }) : null),
                h("td", { text: s.default_license || "—" }),
                h("td", { class: "num", text: String(s.song_count || 0) }),
                h("td", null, s.trusted ? statusSpan({ text: "Đã kiểm chứng", cls: "status-ok" }) : statusSpan({ text: "Cần rà soát từng bài", cls: "status-muted" })),
                h(
                  "td",
                  null,
                  h(
                    "div",
                    { class: "table-actions" },
                    h("button", { class: "btn btn-sm", type: "button", onClick: () => openForm(s), text: "Sửa" }),
                    h("button", {
                      class: "btn btn-sm btn-danger",
                      type: "button",
                      onClick: async () => {
                        if (!(await confirmDialog("Xóa nguồn nhạc", `Xóa nguồn "${s.name}"?`, "Xóa", true))) return;
                        try {
                          await del(`admin/sources/${s.id}`);
                          toast("Đã xóa nguồn nhạc", "ok");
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
          )
        )
      )
    );
  };
  await load();
}
