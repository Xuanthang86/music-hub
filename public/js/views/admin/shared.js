import { h } from "../../ui.js";

export const ADMIN_SECTIONS = [
  ["dashboard", "Tổng quan"],
  ["analytics", "Lượt truy cập"],
  ["songs", "Quản lý nhạc"],
  ["moderation", "Kiểm duyệt"],
  ["artists", "Nghệ sĩ"],
  ["albums", "Album"],
  ["genres", "Thể loại"],
  ["sources", "Nguồn nhạc"],
  ["ingestion", "Cập nhật kho nhạc"],
  ["users", "Người dùng"],
  ["audit", "Nhật ký hệ thống"],
  ["settings", "Cấu hình hệ thống"],
];

export function statusSpan(obj) {
  return h("span", { class: `status-text ${obj.cls}`, text: obj.text });
}

export function kpiCard(label, value, note) {
  return h(
    "div",
    { class: "kpi-card" },
    h("div", { class: "kpi-label", text: label }),
    h("div", { class: "kpi-value", text: value }),
    h("div", { class: "kpi-note", text: note })
  );
}
