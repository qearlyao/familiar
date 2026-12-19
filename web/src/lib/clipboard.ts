/**
 * Puts text on the clipboard. The Clipboard API only exists in a secure context, and the WebUI is often opened
 * over plain http on a LAN address, where navigator.clipboard is undefined; there the old copy command still
 * works, from a hidden field selected for the moment. A refused copy throws rather than passing for a done one.
 */
export async function copyToClipboard(text: string): Promise<void> {
  if (window.isSecureContext && navigator.clipboard) return navigator.clipboard.writeText(text);
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  // 16px, or iOS zooms the page in on the select below
  Object.assign(field.style, { position: "fixed", top: "0", left: "0", opacity: "0", fontSize: "16px" });
  document.body.append(field);
  try {
    field.select();
    field.setSelectionRange(0, text.length);
    if (!document.execCommand("copy")) throw new Error("the browser refused to copy");
  } finally {
    field.remove();
  }
}
