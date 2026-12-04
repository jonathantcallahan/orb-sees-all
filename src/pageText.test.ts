import { describe, expect, it } from "vitest";
import { MOST_PAGE_TEXT, pageText, readableUrl } from "./pageText";

describe("a page's words", () => {
  it("leaves out scripts, styles, comments and tags, a line for each block", () => {
    const html = `<html><head><title>T</title><style>p{color:red}</style></head><body><!-- nav --><script>alert(1)</script><p>First <b>point</b></p><div>Second</div></body></html>`;

    expect(pageText(html)).toBe("First point\nSecond");
  });

  it("reads entities", () => {
    expect(pageText("<p>Fish &amp; chips &#8220;now&#8221; &#x2014; &rsquo;tis</p>")).toBe("Fish & chips “now” — ’tis");
  });

  it("keeps plain text as it is, but for blank runs", () => {
    expect(pageText("one  two\n\n\nthree", "text/plain")).toBe("one two\nthree");
  });

  it("is cut at the most handed on", () => {
    expect(pageText("x".repeat(MOST_PAGE_TEXT + 10), "text/plain")).toHaveLength(MOST_PAGE_TEXT);
  });
});

describe("the address fetched for a page", () => {
  it("is Reddit's old site for a Reddit thread", () => {
    expect(readableUrl("https://www.reddit.com/r/gamedev/comments/abc/title/")).toBe("https://old.reddit.com/r/gamedev/comments/abc/title/");
  });

  it("is the address itself for anything else", () => {
    expect(readableUrl("https://forum.example.com/t/x/1")).toBe("https://forum.example.com/t/x/1");
  });
});
