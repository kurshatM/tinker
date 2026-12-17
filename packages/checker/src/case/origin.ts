import type { CaseInput } from "../api.js";

/** The page's origin: explicit URL, then canonical link, then og:url. */
export function resolvePageOrigin(c: Pick<CaseInput, "pageUrl" | "pageSnapshot">): string | null {
  const candidates: string[] = [];
  if (c.pageUrl) candidates.push(c.pageUrl);
  const canonical =
    /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(c.pageSnapshot) ??
    /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i.exec(c.pageSnapshot);
  if (canonical?.[1]) candidates.push(canonical[1]);
  const og = /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i.exec(c.pageSnapshot);
  if (og?.[1]) candidates.push(og[1]);
  for (const url of candidates) {
    try {
      const u = new URL(url);
      if (u.protocol === "http:" || u.protocol === "https:") return u.origin;
    } catch {
      // Try the next candidate URL.
    }
  }
  return null;
}
