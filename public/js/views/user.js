import { del, get, patch, post } from "../api.js";
import {
  artworkUrl,
  clearDirty,
  closeModal,
  confirmDialog,
  emptyState,
  formatDate,
  formatDuration,
  googleLogo,
  h,
  icon,
  metaLine,
  metaTags,
  openModal,
  passwordField,
  reqLabel,
  requestCloseModal,
  safeImg,
  skeletonList,
  toast,
  trackDirty,
} from "../ui.js";
import { renderTrackRow } from "./home.js";

function libraryTabs(active) {
  const tabs = [
    ["playlists", "Playlist", "#/playlists"],
    ["favorites", "Yêu thích", "#/favorites"],
    ["history", "Đã nghe", "#/history"],
    ["queue", "Hàng đợi", "#/queue"],
  ];
  return h(
    "div",
    { class: "tabs tabs-even", role: "tablist" },
    ...tabs.map(([id, label, href]) =>
      h("a", {
        class: `tab-btn ${active === id ? "active" : ""}`,
        href,
        text: label,
      })
    )
  );
}

function needLoginView(title, tabId) {
  return h(
    "div",
    null,
    h("div", { class: "page-head" }, h("h1", { class: "page-title", text: title })),
    libraryTabs(tabId),
    emptyState(
      "Hãy đăng\u00a0nhập để sử\u00a0dụng thư\u00a0viện cá\u00a0nhân",
      "Lưu bài hát yêu thích, tạo và chia sẻ playlist cũng như xem lại lịch sử nghe nhạc của riêng bạn.",
      h("a", { class: "btn btn-primary btn-sm", href: "#/account", text: "Đăng nhập / Đăng ký" })
    )
  );
}

export async function renderPlaylists(container, app) {
  if (!app.me) {
    container.replaceChildren(needLoginView("Thư viện cá nhân", "playlists"));
    return;
  }

  const body = h("div", null, skeletonList(3));

  const openCreateModal = () => {
    const nameIn = h("input", { class: "input", type: "text", required: true, maxlength: "80", placeholder: "Ví dụ: Nhạc tập trung buổi sáng" });
    const descIn = h("textarea", { class: "textarea", maxlength: "300", placeholder: "Mô tả ngắn cho playlist (tùy chọn)" });
    const pubIn = h("input", { type: "checkbox" });
    const form = h(
      "form",
      {
        class: "form-grid",
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            const res = await post("playlists", {
              name: nameIn.value.trim(),
              description: descIn.value.trim(),
              public: pubIn.checked,
            });
            closeModal();
            toast("Đã tạo playlist mới", "ok");
            location.hash = `#/playlists/${res.id}`;
          } catch (err) {
            toast(err.message, "error");
          }
        },
      },
      h("div", { class: "field full" }, reqLabel("Tên playlist"), nameIn),
      h("div", { class: "field full" }, h("label", { text: "Mô tả" }), descIn),
      h("div", { class: "full" }, h("label", { class: "check-row" }, pubIn, "Cho phép chia sẻ công khai")),
      h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Tạo playlist" }))
    );
    openModal("Tạo playlist mới", form);
  };

  const load = async () => {
    try {
      const lists = await get("playlists");
      if (!lists.length) {
        body.replaceChildren(
          emptyState(
            "Bạn chưa có playlist nào",
            "Tạo playlist riêng để sắp xếp các bản nhạc yêu thích hoặc chia sẻ liên kết cho bạn bè.",
            h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: openCreateModal, text: "Tạo playlist đầu tiên" })
          )
        );
        return;
      }
      body.replaceChildren(
        h(
          "div",
          { class: "card-grid card-grid-3" },
          ...lists.map((pl) =>
            h(
              "button",
              { class: "surface-card", style: "text-align:left;cursor:pointer", type: "button", onClick: () => { location.hash = `#/playlists/${pl.id}`; } },
              h("div", { class: "media-card-title", text: pl.name }),
              h("div", { class: "media-card-sub", style: "margin-top:4px", text: `${pl.song_count || 0} bài · ${pl.public ? "Công khai" : "Riêng tư"}` }),
              pl.description ? h("p", { style: "margin-top:8px;font-size:13px;color:var(--ink-secondary)", text: pl.description }) : null
            )
          )
        )
      );
    } catch (err) {
      body.replaceChildren(emptyState("Lỗi tải playlist", err.message));
    }
  };

  container.replaceChildren(
    h(
      "div",
      { class: "page-head" },
      h("div", null, h("h1", { class: "page-title", text: "Thư viện cá nhân" }), h("p", { class: "page-subtitle", text: "Quản lý playlist, bài hát yêu thích, lịch sử nghe và hàng đợi phát." })),
      h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: openCreateModal }, icon("plus"), "Tạo playlist")
    ),
    libraryTabs("playlists"),
    body
  );
  await load();
}

export async function renderPlaylistDetail(container, app, id) {
  container.replaceChildren(skeletonList(4));
  try {
    const pl = await get(`playlists/${id}`);
    const shareUrl = `${location.origin}/?pl=${pl.id}`;

    const openEditModal = () => {
      const nameIn = h("input", { class: "input", type: "text", required: true, maxlength: "80", value: pl.name });
      const descIn = h("textarea", { class: "textarea", maxlength: "300" }, pl.description || "");
      const pubIn = h("input", { type: "checkbox", checked: Boolean(pl.public) });
      const form = h(
        "form",
        {
          class: "form-grid",
          onSubmit: async (e) => {
            e.preventDefault();
            try {
              await patch(`playlists/${pl.id}`, {
                name: nameIn.value.trim(),
                description: descIn.value.trim(),
                public: pubIn.checked,
              });
              closeModal();
              toast("Đã cập nhật playlist", "ok");
              renderPlaylistDetail(container, app, id);
            } catch (err) {
              toast(err.message, "error");
            }
          },
        },
        h("div", { class: "field full" }, reqLabel("Tên playlist"), nameIn),
        h("div", { class: "field full" }, h("label", { text: "Mô tả" }), descIn),
        h("div", { class: "full" }, h("label", { class: "check-row" }, pubIn, "Hiển thị công khai")),
        h("div", { class: "form-actions full" }, h("button", { class: "btn", type: "button", onClick: requestCloseModal, text: "Hủy" }), h("button", { class: "btn btn-primary", type: "submit", text: "Lưu thay đổi" }))
      );
      openModal("Chỉnh sửa playlist", form);
    };

    const head = h(
      "div",
      { class: "detail-head" },
      h("div", { class: "detail-cover" }, safeImg("/assets/artwork-studio.jpg", pl.name)),
      h(
        "div",
        { class: "detail-info" },
        h("div", { class: "detail-kicker", text: pl.public ? "Playlist công khai" : "Playlist riêng tư" }),
        h("h1", { class: "page-title", text: pl.name }),
        h("div", { class: "track-meta" }, metaLine([pl.owner_name, `${pl.songs.length} bài hát`])),
        pl.description ? h("p", { class: "detail-desc", text: pl.description }) : null,
        pl.public
          ? h("div", { style: "font-size:12px;color:var(--ink-muted)", class: "mono", text: shareUrl })
          : null,
        h(
          "div",
          { class: "detail-actions" },
          pl.songs.length ? h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: () => app.player.playList(pl.songs, 0), text: "Phát tất cả" }) : null,
          pl.public
            ? h("button", {
                class: "btn btn-sm",
                type: "button",
                onClick: () => {
                  navigator.clipboard?.writeText(shareUrl).then(() => toast("Đã sao chép liên kết chia sẻ", "ok")).catch(() => toast(shareUrl));
                },
                text: "Sao chép liên kết",
              })
            : null,
          app.me
            ? h("button", {
                class: "btn btn-sm",
                type: "button",
                onClick: async () => {
                  try {
                    const res = await post(`playlists/${pl.id}/copy`);
                    toast("Đã sao chép playlist về thư viện của bạn", "ok");
                    location.hash = `#/playlists/${res.id}`;
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
                text: "Tạo bản sao",
              })
            : null,
          pl.mine ? h("button", { class: "btn btn-sm", type: "button", onClick: openEditModal, text: "Chỉnh sửa" }) : null,
          pl.mine
            ? h("button", {
                class: "btn btn-sm btn-danger",
                type: "button",
                onClick: async () => {
                  if (!(await confirmDialog("Xóa playlist", `Bạn có chắc muốn xóa playlist "${pl.name}"?`, "Xóa", true))) return;
                  try {
                    await del(`playlists/${pl.id}`);
                    toast("Đã xóa playlist", "ok");
                    location.hash = "#/playlists";
                  } catch (err) {
                    toast(err.message, "error");
                  }
                },
                text: "Xóa",
              })
            : null
        )
      )
    );

    const listSec = h(
      "section",
      { class: "section" },
      pl.songs.length
        ? h("div", { class: "track-list" }, ...pl.songs.map((s, i) => renderTrackRow(s, pl.songs, i, app)))
        : emptyState("Playlist chưa có bài hát nào", "Vào mục Khám phá và nhấn dấu + bên cạnh bài hát để thêm vào đây.", h("a", { class: "btn btn-sm btn-primary", href: "#/explore", text: "Khám phá bài hát" }))
    );

    container.replaceChildren(head, listSec);
  } catch (err) {
    container.replaceChildren(emptyState("Không tìm thấy playlist", err.message, h("a", { class: "btn btn-sm", href: "#/playlists", text: "Quay lại Playlist" })));
  }
}

export async function renderFavorites(container, app) {
  if (!app.me) {
    container.replaceChildren(needLoginView("Thư viện cá nhân", "favorites"));
    return;
  }
  const body = h("div", null, skeletonList(4));
  const load = async () => {
    try {
      const items = await get("favorites");
      app.favoriteIds = new Set(items.map((s) => s.id));
      if (!items.length) {
        body.replaceChildren(
          emptyState(
            "Chưa có bài hát yêu thích",
            "Nhấn biểu tượng trái tim bên cạnh bài hát để lưu lại tại đây.",
            h("a", { class: "btn btn-sm btn-primary", href: "#/explore", text: "Khám phá nhạc" })
          )
        );
        return;
      }
      body.replaceChildren(
        h("div", { style: "margin-bottom:12px" }, h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: () => app.player.playList(items, 0), text: `Phát tất cả (${items.length})` })),
        h("div", { class: "track-list" }, ...items.map((s, i) => renderTrackRow(s, items, i, app, { onFavoriteChange: () => load() })))
      );
    } catch (err) {
      body.replaceChildren(emptyState("Lỗi tải yêu thích", err.message));
    }
  };
  container.replaceChildren(
    h("div", { class: "page-head" }, h("div", null, h("h1", { class: "page-title", text: "Thư viện cá nhân" }), h("p", { class: "page-subtitle", text: "Các bài hát bạn đã đánh dấu yêu thích." }))),
    libraryTabs("favorites"),
    body
  );
  await load();
}

export async function renderHistory(container, app) {
  if (!app.me) {
    container.replaceChildren(needLoginView("Thư viện cá nhân", "history"));
    return;
  }
  const body = h("div", null, skeletonList(4));
  const load = async () => {
    try {
      const items = await get("history");
      if (!items.length) {
        body.replaceChildren(emptyState("Lịch sử nghe trống", "Bài hát sẽ được ghi nhận khi bạn nghe ít nhất 30 giây hoặc nửa thời lượng."));
        return;
      }
      body.replaceChildren(
        h(
          "div",
          { style: "display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px" },
          h("button", { class: "btn btn-sm btn-primary", type: "button", onClick: () => app.player.playList(items, 0), text: "Nghe lại danh sách" }),
          h("button", {
            class: "btn btn-sm btn-danger",
            type: "button",
            onClick: async () => {
              if (!(await confirmDialog("Xóa lịch sử nghe", "Xóa toàn bộ lịch sử nghe của tài khoản này?", "Xóa tất cả", true))) return;
              try {
                await del("history");
                toast("Đã xóa lịch sử nghe", "ok");
                load();
              } catch (err) {
                toast(err.message, "error");
              }
            },
            text: "Xóa lịch sử",
          })
        ),
        h("div", { class: "track-list" }, ...items.map((s, i) => renderTrackRow(s, items, i, app, { extraMeta: formatDate(s.last_played_at) })))
      );
    } catch (err) {
      body.replaceChildren(emptyState("Lỗi tải lịch sử", err.message));
    }
  };
  container.replaceChildren(
    h("div", { class: "page-head" }, h("div", null, h("h1", { class: "page-title", text: "Thư viện cá nhân" }), h("p", { class: "page-subtitle", text: "Các bài hát bạn đã nghe gần đây." }))),
    libraryTabs("history"),
    body
  );
  await load();
}

export function renderQueuePage(container, app) {
  const body = h("div");
  const draw = () => {
    const { queue, at } = app.player.state;
    if (!queue.length) {
      body.replaceChildren(
        emptyState(
          "Hàng đợi phát đang trống",
          "Chọn một bài hát ở Trang chủ hoặc mục Khám phá để bắt đầu nghe.",
          h("a", { class: "btn btn-sm btn-primary", href: "#/explore", text: "Khám phá bài hát" })
        )
      );
      return;
    }
    body.replaceChildren(
      h(
        "div",
        { style: "display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap" },
        h("button", { class: "btn btn-sm", type: "button", onClick: () => { app.player.shuffleQueue(); draw(); }, text: "Trộn các bài tiếp theo" }),
        h("button", { class: "btn btn-sm", type: "button", onClick: () => app.player.openSleepSheet(), text: "Chế độ & hẹn giờ" })
      ),
      h(
        "div",
        { class: "track-list" },
        ...queue.map((s, i) =>
          h(
            "div",
            { class: `track-row ${i === at ? "is-playing" : ""}` },
            h("button", { class: "track-art", type: "button", onClick: () => { app.player.playAt(i); draw(); }, "aria-label": `Phát ${s.title}` }, safeImg(artworkUrl(s), s.title)),
            h(
              "div",
              { class: "track-main" },
              h("button", { class: "track-title-btn", type: "button", onClick: () => { app.player.playAt(i); draw(); }, text: s.title }),
              s.artist ? h("div", { class: "track-artist", text: s.artist }) : null,
              h(
                "div",
                { class: "track-meta track-meta-tags" },
                metaTags([
                  s.genre || null,
                  s.source_type === "youtube" ? "YouTube" : null,
                  s.duration > 0 ? formatDuration(s.duration) : null,
                  i === at ? "Đang phát" : null,
                ])
              )
            ),
            h(
              "div",
              { class: "track-actions" },
              i > 0 ? h("button", { class: "icon-btn", type: "button", "aria-label": "Đưa lên", onClick: () => { app.player.moveItem(i, i - 1); draw(); } }, icon("up")) : null,
              i < queue.length - 1 ? h("button", { class: "icon-btn", type: "button", "aria-label": "Đưa xuống", onClick: () => { app.player.moveItem(i, i + 1); draw(); } }, icon("down")) : null,
              h("button", { class: "icon-btn", type: "button", "aria-label": "Xóa", onClick: () => { app.player.removeAt(i); draw(); } }, icon("trash"))
            )
          )
        )
      )
    );
  };
  draw();
  container.replaceChildren(
    h("div", { class: "page-head" }, h("div", null, h("h1", { class: "page-title", text: "Thư viện cá nhân" }), h("p", { class: "page-subtitle", text: "Sắp xếp thứ tự phát nhạc trực tiếp." }))),
    libraryTabs("queue"),
    body
  );
}

export async function renderAccount(container, app) {
  if (!app.me) {
    let mode = "login";
    const cardBody = h("div");
    const drawAuth = () => {
      const emailIn = h("input", { class: "input", type: "email", required: true, placeholder: "email@domain.com", autocomplete: "email" });
      const { wrap: passWrap, input: passIn } = passwordField({
        required: true,
        minlength: "8",
        placeholder: "Tối thiểu 8 ký tự",
        autocomplete: mode === "login" ? "current-password" : "new-password",
      });
      const nameIn = h("input", { class: "input", type: "text", maxlength: "80", placeholder: "Tên hiển thị của bạn" });
      const btn = h("button", { class: "btn btn-primary", style: "width:100%", type: "submit", text: mode === "login" ? "Đăng nhập" : "Tạo tài khoản" });

      const form = h(
        "form",
        {
          style: "display:flex;flex-direction:column;gap:14px",
          onSubmit: async (e) => {
            e.preventDefault();
            btn.disabled = true;
            try {
              const payload = { email: emailIn.value.trim(), password: passIn.value };
              if (mode === "register") payload.display_name = nameIn.value.trim();
              await post(mode, payload);
              await app.refreshUser();
              toast(mode === "login" ? "Đăng nhập thành công" : "Tạo tài khoản thành công", "ok");
              renderAccount(container, app);
            } catch (err) {
              toast(err.message, "error");
            } finally {
              btn.disabled = false;
            }
          },
        },
        mode === "register" ? h("div", { class: "field" }, h("label", { text: "Tên hiển thị" }), nameIn) : null,
        h("div", { class: "field" }, reqLabel("Email"), emailIn),
        h("div", { class: "field" }, reqLabel("Mật khẩu"), passWrap),
        btn
      );
      cardBody.replaceChildren(form);
    };

    const googleWrap = h("div");
    const initGoogleButton = () => {
      const clientId = (app.config.google_client_id || "").trim();
      const triggerBtn = h(
        "button",
        {
          class: "btn btn-google",
          type: "button",
          onClick: () => {
            if (!clientId) {
              openModal(
                "Đăng nhập bằng Google",
                h(
                  "div",
                  { style: "display:flex;flex-direction:column;gap:14px" },
                  h("p", {
                    style: "font-size:14px;color:var(--ink-secondary);line-height:1.6",
                    text: "Tính năng đăng nhập bằng Google hiện đang được cập nhật và sẽ sớm hoạt động. Bạn vui lòng đăng nhập hoặc tạo tài khoản bằng email để tiếp tục sử dụng Music Hub.",
                  }),
                  h("div", { class: "form-actions" }, h("button", { class: "btn btn-primary btn-sm", type: "button", onClick: closeModal, text: "Đã hiểu" }))
                )
              );
              return;
            }
            if (!window.google?.accounts?.id) {
              const sc = document.createElement("script");
              sc.src = "https://accounts.google.com/gsi/client";
              sc.async = true;
              sc.onload = () => mountGsi(clientId);
              sc.onerror = () => toast("Không thể tải dịch vụ đăng nhập Google", "error");
              document.head.appendChild(sc);
              return;
            }
            mountGsi(clientId);
          },
        },
        googleLogo(),
        "Tiếp tục với Google"
      );
      const mountGsi = (cid) => {
        window.google.accounts.id.initialize({
          client_id: cid,
          callback: async (response) => {
            try {
              await post("auth/google", { credential: response.credential });
              await app.refreshUser();
              toast("Đăng nhập bằng Google thành công", "ok");
              renderAccount(container, app);
            } catch (err) {
              toast(err.message, "error");
            }
          },
        });
        window.google.accounts.id.renderButton(googleWrap, {
          theme: "outline",
          size: "large",
          text: "continue_with",
          width: Math.min(400, googleWrap.clientWidth || 360),
        });
      };
      googleWrap.replaceChildren(triggerBtn);
      if (clientId && window.google?.accounts?.id) mountGsi(clientId);
    };

    const tabLogin = h("button", { class: "tab-btn active", type: "button", text: "Đăng nhập", onClick: () => { mode = "login"; tabLogin.classList.add("active"); tabReg.classList.remove("active"); drawAuth(); } });
    const tabReg = h("button", { class: "tab-btn", type: "button", text: "Đăng ký", onClick: () => { mode = "register"; tabReg.classList.add("active"); tabLogin.classList.remove("active"); drawAuth(); } });
    drawAuth();
    initGoogleButton();

    container.replaceChildren(
      h(
        "div",
        { class: "auth-shell" },
        h("h1", { style: "font-size:26px;margin-bottom:6px", text: "Tài khoản Music Hub" }),
        h("p", { style: "font-size:14px;color:var(--ink-muted);margin-bottom:18px", text: "Đăng nhập bằng email hoặc Google để lưu bài yêu thích, tạo playlist và đồng bộ thư viện của bạn." }),
        h("div", { class: "tabs", style: "width:100%;display:grid;grid-template-columns:1fr 1fr" }, tabLogin, tabReg),
        !app.config.allow_registration
          ? h("p", { style: "font-size:13px;color:var(--warn);margin-bottom:12px", text: "Hệ thống hiện đang tạm khóa đăng ký tài khoản mới." })
          : null,
        cardBody,
        h("div", { class: "auth-divider", text: "hoặc" }),
        googleWrap
      )
    );
    return;
  }

  const me = app.me;
  const nameIn = h("input", { class: "input", type: "text", required: true, maxlength: "80", value: me.display_name || "" });
  const profileForm = h(
    "form",
    {
      style: "display:flex;flex-direction:column;gap:12px",
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await patch("me", { display_name: nameIn.value.trim() });
          clearDirty(profileForm);
          await app.refreshUser();
          toast("Đã cập nhật hồ sơ", "ok");
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    h("div", { class: "field" }, h("label", { text: "Email" }), h("input", { class: "input", type: "text", value: me.email, disabled: true })),
    h("div", { class: "field" }, reqLabel("Tên hiển thị"), nameIn),
    h("button", { class: "btn btn-primary btn-sm", style: "width:fit-content", type: "submit", text: "Lưu thông tin" })
  );
  trackDirty(profileForm);

  const { wrap: curPwWrap, input: curPw } = passwordField({ required: true, autocomplete: "current-password" });
  const { wrap: newPwWrap, input: newPw } = passwordField({ required: true, minlength: "8", autocomplete: "new-password" });
  const pwForm = h(
    "form",
    {
      style: "display:flex;flex-direction:column;gap:12px",
      onSubmit: async (e) => {
        e.preventDefault();
        try {
          await post("me/password", { current_password: curPw.value, new_password: newPw.value });
          curPw.value = "";
          newPw.value = "";
          clearDirty(pwForm);
          toast("Đã đổi mật khẩu thành công", "ok");
        } catch (err) {
          toast(err.message, "error");
        }
      },
    },
    h("div", { class: "field" }, reqLabel("Mật khẩu hiện tại"), curPwWrap),
    h("div", { class: "field" }, reqLabel("Mật khẩu mới (từ 8 ký tự)"), newPwWrap),
    h("button", { class: "btn btn-sm", style: "width:fit-content", type: "submit", text: "Cập nhật mật khẩu" })
  );
  trackDirty(pwForm);

  const claimSection = me.can_claim_admin
    ? h(
        "div",
        { class: "surface-card", style: "margin-top:20px" },
        h("h3", { style: "font-size:16px;margin-bottom:6px", text: "Thiết lập quản trị viên đầu tiên" }),
        h("p", { style: "font-size:13px;color:var(--ink-secondary);margin-bottom:12px", text: "Hệ thống chưa có tài khoản quản trị nào. Bạn có thể kích hoạt quyền quản trị cho tài khoản hiện tại một lần duy nhất; chức năng này sẽ tự động khóa lại ngay sau đó." }),
        (() => {
          const { wrap: codeWrap, input: codeIn } = passwordField({
            required: Boolean(me.setup_code_required),
            placeholder: "Nhập mã thiết lập quản trị viên",
          });
          return h(
            "form",
            {
              style: "display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end",
              onSubmit: async (e) => {
                e.preventDefault();
                try {
                  await post("admin/claim", { setup_code: codeIn.value.trim() });
                  await app.refreshUser();
                  toast("Đã kích hoạt quyền quản trị viên", "ok");
                  location.hash = "#/admin";
                } catch (err) {
                  toast(err.message, "error");
                }
              },
            },
            me.setup_code_required ? h("div", { class: "field", style: "flex:1;min-width:220px" }, reqLabel("Mã thiết lập quản trị viên"), codeWrap) : null,
            h("button", { class: "btn btn-primary btn-sm", type: "submit", text: "Kích hoạt quyền Quản trị" })
          );
        })()
      )
    : null;

  container.replaceChildren(
    ...[
      h(
        "div",
        { class: "page-head" },
        h(
          "div",
          null,
          h("h1", { class: "page-title", text: me.display_name || me.email }),
          h("p", { class: "page-subtitle", text: `${me.email} · ${me.role === "admin" ? "Quản trị viên" : "Thành viên"}` })
        ),
        h(
          "div",
          { style: "display:flex;gap:8px;flex-wrap:wrap" },
          me.role === "admin" ? h("a", { class: "btn btn-primary btn-sm", href: "#/admin", text: "Vào trang Quản trị" }) : null,
          h("button", {
            class: "btn btn-sm btn-danger",
            type: "button",
            onClick: async () => {
              try {
                await post("logout");
                app.me = null;
                app.favoriteIds.clear();
                app.updateHeaderAccount();
                toast("Đã đăng xuất");
                renderAccount(container, app);
              } catch (err) {
                toast(err.message, "error");
              }
            },
            text: "Đăng xuất",
          })
        )
      ),
      h(
        "section",
        { class: "summary-strip", style: "margin-bottom:24px;grid-template-columns:repeat(3,minmax(0,1fr))" },
        h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(me.stats?.playlists ?? 0) }), h("span", { class: "summary-label", text: "Playlist đã tạo" })),
        h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(me.stats?.favorites ?? 0) }), h("span", { class: "summary-label", text: "Bài hát yêu thích" })),
        h("div", { class: "summary-cell" }, h("span", { class: "summary-value", text: String(me.stats?.history ?? 0) }), h("span", { class: "summary-label", text: "Bài đã nghe" }))
      ),
      h(
        "div",
        { class: "account-grid" },
        h("div", { class: "surface-card", id: "account-profile-card" }, h("h3", { style: "font-size:16px;margin-bottom:14px", text: "Hồ sơ cá nhân" }), profileForm),
        h("div", { class: "surface-card", id: "account-password-card" }, h("h3", { style: "font-size:16px;margin-bottom:14px", text: "Đổi mật khẩu" }), pwForm)
      ),
      claimSection,
    ].filter(Boolean)
  );

  const sec = new URLSearchParams(location.search).get("section");
  if (sec === "password") {
    requestAnimationFrame(() => {
      document.getElementById("account-password-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  } else if (sec === "profile") {
    requestAnimationFrame(() => {
      document.getElementById("account-profile-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
}
