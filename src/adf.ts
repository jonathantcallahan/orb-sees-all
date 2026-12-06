/**
 * Jira's rich text (Atlassian's document format, as an issue's description and comments come) as
 * Markdown, for Mochi's Markdown view (see markdown.ts): paragraphs, headings, lists, quotes, code,
 * tables and rules, with bold, italics, code and links inline. What has no text (an image, a file) is
 * left out; a mention, an emoji, a date or a card to a page keeps its words or its link.
 */

type Node = { type?: string; text?: string; attrs?: Record<string, any>; marks?: { type?: string; attrs?: Record<string, any> }[]; content?: Node[] };

/** A text run with its marks: code, bold, italics, strikethrough and a link. */
function marked(node: Node): string {
  let t = node.text ?? "";
  if (!t) return "";
  const marks = node.marks ?? [];
  const has = (type: string) => marks.some((m) => m.type === type);
  if (has("code")) t = `\`${t}\``;
  else {
    if (has("strong")) t = `**${t}**`;
    if (has("em")) t = `*${t}*`;
    if (has("strike")) t = `~~${t}~~`;
  }
  const link = marks.find((m) => m.type === "link")?.attrs?.href;
  return typeof link === "string" && /^https?:\/\//.test(link) ? `[${t}](${link})` : t;
}

/** A block's inline content as one line of Markdown (hard breaks as new lines). */
function inline(nodes: Node[] | undefined): string {
  return (nodes ?? [])
    .map((n) => {
      switch (n.type) {
        case "text":
          return marked(n);
        case "hardBreak":
          return "\n";
        case "mention":
          return n.attrs?.text ? String(n.attrs.text).replace(/^@?/, "@") : "";
        case "emoji":
          return n.attrs?.text ?? n.attrs?.shortName ?? "";
        case "inlineCard":
        case "blockCard":
        case "embedCard":
          return n.attrs?.url ?? "";
        case "date":
          return n.attrs?.timestamp ? new Date(Number(n.attrs.timestamp)).toISOString().slice(0, 10) : "";
        case "status":
          return n.attrs?.text ?? "";
        default:
          return inline(n.content);
      }
    })
    .join("");
}

/** A list's items, each indented under its marker, nested lists further in. */
function list(node: Node, depth: number): string {
  const ordered = node.type === "orderedList";
  const start = Number(node.attrs?.order ?? 1) || 1;
  return (node.content ?? [])
    .map((item, i) => {
      const marker = ordered ? `${start + i}.` : "-";
      const pad = "  ".repeat(depth);
      const parts = (item.content ?? []).map((c) => (c.type === "bulletList" || c.type === "orderedList" ? list(c, depth + 1) : inline(c.content ?? [c]).replace(/\n/g, " ")));
      const [first = "", ...rest] = parts;
      return [`${pad}${marker} ${first}`, ...rest].join("\n");
    })
    .join("\n");
}

/** A table as Markdown's: its first row as the head. */
function table(node: Node): string {
  const rows = (node.content ?? []).map((row) => (row.content ?? []).map((cell) => blocks(cell.content).replace(/\n+/g, " ").replace(/\|/g, "\\|").trim()));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), `|${" --- |".repeat(width)}`, ...rows.slice(1).map(line)].join("\n");
}

function blocks(nodes: Node[] | undefined): string {
  return (nodes ?? [])
    .map((n): string => {
      switch (n.type) {
        case "paragraph":
          return inline(n.content);
        case "heading":
          return `${"#".repeat(Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6))} ${inline(n.content)}`;
        case "bulletList":
        case "orderedList":
          return list(n, 0);
        case "blockquote":
          return blocks(n.content)
            .split("\n")
            .map((l) => `> ${l}`)
            .join("\n");
        case "codeBlock":
          return `\`\`\`\n${inline(n.content)}\n\`\`\``;
        case "rule":
          return "---";
        case "table":
          return table(n);
        case "mediaSingle":
        case "mediaGroup":
        case "media":
          return "";
        case "text":
        case "hardBreak":
        case "mention":
        case "emoji":
        case "inlineCard":
          return inline([n]);
        default:
          // Panels, expands, layouts and the like: their content.
          return blocks(n.content);
      }
    })
    .filter((b) => b.trim())
    .join("\n\n");
}

/** Jira rich text as Markdown; plain text (older APIs give it) as it is, and "" for none. */
export function adfToMarkdown(doc: unknown): string {
  if (typeof doc === "string") return doc.trim();
  if (!doc || typeof doc !== "object") return "";
  const node = doc as Node;
  return (node.type === "doc" ? blocks(node.content) : blocks([node])).trim();
}
