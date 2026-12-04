/**
 * A web page's words, for a Claude run with no tools to find insights in (see insightsFromLink): what
 * Demian fetched, with its scripts, styles and markup taken out. Demian fetches the page itself, so no
 * run ever reads a page of its own choosing.
 */

/** The most of a page's words handed on, in characters. */
export const MOST_PAGE_TEXT = 60_000;

/** The address to fetch for a page: Reddit's old site, which has its comments in the page rather than loaded by script. */
export function readableUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === "reddit.com" || u.hostname === "www.reddit.com" || u.hostname === "new.reddit.com") u.hostname = "old.reddit.com";
    return u.toString();
  } catch {
    return url;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

/** The text in an HTML page: no scripts, styles, comments or tags, entities read, blank runs closed up, cut at MOST_PAGE_TEXT. Plain text stays as it is. */
export function pageText(body: string, contentType = "text/html"): string {
  const html = /html|xml/i.test(contentType) || /^\s*</.test(body);
  const text = !html
    ? body
    : body
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
        .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/blockquote|\/article|\/section)\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
          if (name[0] === "#") {
            const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
            return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
          }
          return ENTITIES[name.toLowerCase()] ?? whole;
        });
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t\r\f\v]+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MOST_PAGE_TEXT);
}
