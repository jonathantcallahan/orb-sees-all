import { describe, expect, it } from "vitest";
import { adfToMarkdown } from "./adf";

const doc = (...content: unknown[]) => ({ type: "doc", version: 1, content });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const text = (t: string, ...marks: unknown[]) => ({ type: "text", text: t, ...(marks.length ? { marks } : {}) });
const item = (...content: unknown[]) => ({ type: "listItem", content });

describe("Jira rich text as Markdown", () => {
  it("keeps paragraphs, headings and inline marks", () => {
    const md = adfToMarkdown(
      doc(
        { type: "heading", attrs: { level: 2 }, content: [text("What to send")] },
        p(text("Approved", { type: "strong" }), text(": see the "), text("flow", { type: "link", attrs: { href: "https://example.com/flow" } }), text(" and "), text("RefundDecided", { type: "code" }), { type: "hardBreak" }, text("Thanks")),
      ),
    );

    expect(md).toBe("## What to send\n\n**Approved**: see the [flow](https://example.com/flow) and `RefundDecided`\nThanks");
  });

  it("keeps lists, nested ones indented, and numbered ones from their start", () => {
    const md = adfToMarkdown(
      doc(
        { type: "bulletList", content: [item(p(text("One")), { type: "bulletList", content: [item(p(text("One a")))] }), item(p(text("Two")))] },
        { type: "orderedList", attrs: { order: 3 }, content: [item(p(text("Third"))), item(p(text("Fourth")))] },
      ),
    );

    expect(md).toBe("- One\n  - One a\n- Two\n\n3. Third\n4. Fourth");
  });

  it("keeps quotes, code, rules and tables", () => {
    const cell = (t: string) => ({ type: "tableCell", content: [p(text(t))] });
    const md = adfToMarkdown(
      doc(
        { type: "blockquote", content: [p(text("Quoted"))] },
        { type: "codeBlock", content: [text("npm test")] },
        { type: "rule" },
        { type: "table", content: [{ type: "tableRow", content: [cell("Step"), cell("Who")] }, { type: "tableRow", content: [cell("Ship"), cell("A|B")] }] },
      ),
    );

    expect(md).toBe("> Quoted\n\n```\nnpm test\n```\n\n---\n\n| Step | Who |\n| --- | --- |\n| Ship | A\\|B |");
  });

  it("keeps a mention's name and a card's link, and leaves out images", () => {
    const md = adfToMarkdown(doc(p({ type: "mention", attrs: { text: "@Ana Lopez" } }, text(" see "), { type: "inlineCard", attrs: { url: "https://example.com/doc" } }), { type: "mediaSingle", content: [{ type: "media" }] }));

    expect(md).toBe("@Ana Lopez see https://example.com/doc");
  });

  it("takes plain text as it is, and nothing as empty", () => {
    expect([adfToMarkdown("  Plain words "), adfToMarkdown(null), adfToMarkdown(undefined)]).toEqual(["Plain words", "", ""]);
  });
});
