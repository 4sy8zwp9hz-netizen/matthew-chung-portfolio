// One deterministic, fictional production history shared by all wafer views.
const pad = (number, width = 2) => String(number).padStart(width, "0");

export const wafers = Object.freeze(Array.from({length: 72}, (_, index) => {
  const day = Math.floor(index / 4);
  const mix = day < 6 ? "ABBA" : day < 12 ? "ABCB" : "BCCB";
  const lot = Math.floor(index / 6);
  return Object.freeze({
    index, id: "WF-" + pad(index + 1, 3),
    lot: "Lot " + pad(lot + 1),
    order: "WO-" + pad(Math.floor(lot / 2) + 1),
    family: lot % 2 ? "Valley" : "Ridge",
    date: "2026-04-" + pad(day + 1),
    tool: "Tool " + mix[(index + day) % mix.length],
  });
}));

const entities = {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"};
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => entities[ch]);
}

export function asCsv(rows) {
  return rows.map(row => row.map(value => {
    const text = String(value ?? "");
    // Don't allow pasted notes or names to execute as spreadsheet formulas.
    const safe = typeof value === "string" && /^\s*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
}

export function csv(filename, rows) {
  const url = URL.createObjectURL(new Blob(["\ufeff", asCsv(rows)], {type: "text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
