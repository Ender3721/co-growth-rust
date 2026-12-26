export const WEBPAGE_PORTAL_LANGUAGE = "webpage-portal";

/** Store a URL, never downloaded HTML or executable source. */
export function webpagePortalUrl(value: string): string | null {
  const source = value.trim();
  if (!source || source.length > 4096 || /[\s\u0000-\u001f\u007f`]/.test(source)) return null;
  try {
    const url = new URL(source);
    if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export function webpagePortalContent(value: string): string {
  const url = webpagePortalUrl(value);
  if (!url) throw new Error("请输入有效的 HTTP 或 HTTPS 网页地址");
  return `\`\`\`${WEBPAGE_PORTAL_LANGUAGE}\n${url}\n\`\`\``;
}

export function canEmbedWebpage(url: string, host: string): boolean {
  const safe = webpagePortalUrl(url);
  if (!safe) return false;
  const target = new URL(safe), parent = new URL(host);
  // The remote frame can run its own scripts and use its own storage, but must
  // never receive our origin privileges. HTTP remains available as an external link.
  return target.origin !== parent.origin && !(parent.protocol === "https:" && target.protocol === "http:");
}
