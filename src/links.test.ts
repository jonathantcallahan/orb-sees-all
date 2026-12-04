import { describe, expect, it } from "vitest";
import { collectLinks, fallbackTitle, linkKind, siteName } from "./links";

describe("links", () => {
  it("knows each product from its URL", () => {
    expect(linkKind("https://example.slack.com/archives/C1/p123")).toBe("slack");
    expect(linkKind("https://mail.google.com/mail/u/0/#all/abc")).toBe("gmail");
    expect(linkKind("https://docs.google.com/document/d/1/edit")).toBe("docs");
    expect(linkKind("https://docs.google.com/spreadsheets/d/1")).toBe("sheets");
    expect(linkKind("https://docs.google.com/presentation/d/1")).toBe("slides");
    expect(linkKind("https://drive.google.com/file/d/1")).toBe("drive");
    expect(linkKind("https://example.atlassian.net/browse/PAY-6931")).toBe("jira");
    expect(linkKind("https://example.atlassian.net/wiki/spaces/X/pages/1")).toBe("confluence");
    expect(linkKind("https://github.com/o/r/pull/7")).toBe("github");
    expect(linkKind("https://example.com/x")).toBe("web");
    expect(linkKind("not a url")).toBe("web");
  });

  it("names untitled links", () => {
    expect(fallbackTitle("https://example.atlassian.net/browse/PAY-6931")).toBe("PAY-6931");
    expect(fallbackTitle("https://github.com/o/repo/pull/7")).toBe("repo#7");
    expect(fallbackTitle("https://www.example.com/x")).toBe("example.com");
    expect(fallbackTitle("https://example.slack.com/archives/C1/p1")).toBe("Slack thread");
  });

  it("puts the source first, dedupes, and keeps a given title", () => {
    const links = collectLinks(
      [
        { url: "https://example.slack.com/archives/C1/p1" },
        { url: "https://example.atlassian.net/browse/PAY-1", title: "Export ticket" },
        { url: "https://example.slack.com/archives/C1/p1", title: "Kim's ask" },
        { url: null },
      ],
      ["See https://example.atlassian.net/browse/PAY-1, and https://docs.google.com/document/d/9/edit."],
    );
    expect(links.map((l) => l.url)).toEqual([
      "https://example.slack.com/archives/C1/p1",
      "https://example.atlassian.net/browse/PAY-1",
      "https://docs.google.com/document/d/9/edit",
    ]);
    expect(links[0].title).toBe("Kim's ask");
    expect(links[1].title).toBe("Export ticket");
    expect(links[2].title).toBe("Doc");
  });
});

describe("link titles", () => {
  it("replaces titles that only name a channel or URL", () => {
    const links = collectLinks([
      { url: "https://example.slack.com/archives/C1/p1", title: "#tmp-shop-pricing" },
      { url: "https://example.slack.com/archives/C1/p2", title: "tmp-shop-pricing" },
      { url: "https://example.slack.com/archives/C1/p3", title: "https://example.slack.com/archives/C1/p3" },
      { url: "https://example.slack.com/archives/C1/p4", title: "Pricing decision thread" },
    ]);
    expect(links.map((l) => l.title)).toEqual(["Slack thread", "Slack thread", "Slack thread", "Pricing decision thread"]);
  });
});

describe("withoutChannels", () => {
  it("drops channel names from titles", async () => {
    const { withoutChannels } = await import("./links");
    expect(withoutChannels("Pricing thread in #tmp-shop-pricing")).toBe("Pricing thread");
    expect(withoutChannels("#shop-eng: launch date")).toBe("launch date");
    expect(withoutChannels("Kim's ask on #general")).toBe("Kim's ask");
    expect(withoutChannels("PAY-6931 export ticket")).toBe("PAY-6931 export ticket");
    expect(collectLinks([{ url: "https://example.slack.com/archives/C1/p1", title: "#tmp-shop-pricing" }])[0].title).toBe("Slack thread");
  });
});

describe("the name of a link's site", () => {
  it("is the product's for one Demian knows", () => {
    expect(siteName("https://example.atlassian.net/browse/PAY-1")).toBe("Jira");
    expect(siteName("https://docs.google.com/spreadsheets/d/abc/edit")).toBe("Google Sheets");
  });

  it("is the site's own name otherwise, capitalized", () => {
    expect(siteName("https://www.reddit.com/r/gamedev/comments/1")).toBe("Reddit");
    expect(siteName("https://company.eu1.qualtrics.com/app/surveys/SV_1")).toBe("Qualtrics");
    expect(siteName("https://shop.example.co.uk/x")).toBe("Example");
  });

  it("is null for something that isn't an address", () => {
    expect(siteName("not a link")).toBeNull();
  });
});
