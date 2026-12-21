import xss from "xss";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function safeHtml(value: unknown): string {
  return xss(String(value || ""), {
    whiteList: {
      p: [],
      br: [],
      strong: [],
      b: [],
      em: [],
      i: [],
      u: [],
      ul: [],
      ol: [],
      li: [],
      a: ["href", "title", "rel"],
    },
    stripIgnoreTag: true,
    stripIgnoreTagBody: ["script", "style", "iframe", "object"],
    onTagAttr(tag, name, attrValue) {
      if (tag === "a" && name === "href") {
        const cleaned = safeLink(attrValue);
        if (cleaned === "#" && attrValue.trim() !== "#") return "";
        const isExternal = /^https?:\/\//i.test(cleaned);
        return isExternal
          ? `href="${escapeAttr(cleaned)}" rel="noopener noreferrer"`
          : `href="${escapeAttr(cleaned)}"`;
      }
    },
  });
}

export function safeLink(value: unknown): string {
  const s = String(value || "").trim();
  return /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i.test(s) &&
    !/[\u0000-\u0020\\]/.test(s)
    ? s
    : "#";
}

export function safeImage(value: unknown): string {
  const s = String(value || "").trim();
  if (/^data:image\/(png|jpeg|webp|gif|avif);base64,[A-Za-z0-9+/=]+$/.test(s))
    return s;
  return /^(\/(?!\/)|https:\/\/|blob:)/i.test(s) && !/[\u0000-\u0020\\]/.test(s)
    ? s
    : "";
}

export function getField(object: any, path: string): any {
  const keys = path.split(".");
  if (keys.some((k) => FORBIDDEN_KEYS.has(k))) return undefined;
  return keys.reduce((v, k) => v?.[k], object);
}

export function setField(object: any, path: string, value: any): void {
  const keys = path.split(".");
  if (keys.some((k) => FORBIDDEN_KEYS.has(k))) return;
  const last = keys.pop()!;
  let target = object;
  for (const k of keys) target = target[k];
  target[last] = value;
}
