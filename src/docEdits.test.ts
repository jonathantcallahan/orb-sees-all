import { describe, expect, it } from "vitest";
import { asksAboutDocs, describeDocEdit, docTabs, googleDocId, parseDocEdit, planSuggestions, type DocChange } from "./docEdits";
import { watchTool } from "./claude";
import { suggestEditsPrompt } from "./prompts";

const DOC = "doc: https://docs.google.com/document/d/1AbCdEfGhIjKlMn/edit";

describe("googleDocId", () => {
  it("reads the id from a doc's link", () => {
    expect(googleDocId("https://docs.google.com/document/d/1AbCdEfGhIjKlMn/edit?tab=t.0")).toBe("1AbCdEfGhIjKlMn");
  });

  it("reads the id from a link with an account in it", () => {
    expect(googleDocId("https://docs.google.com/document/u/1/d/1AbCdEfGhIjKlMn/edit")).toBe("1AbCdEfGhIjKlMn");
  });

  it("isn't fooled by a sheet or another site", () => {
    expect([googleDocId("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMn/edit"), googleDocId("https://example.com/document/d/1AbCdEfGhIjKlMn")]).toEqual([null, null]);
  });
});

describe("parseDocEdit", () => {
  it("reads each kind of change", () => {
    const edit = parseDocEdit(`${DOC}\n\nReplace: Ships in Q3\nWith: Ships in Q4\n\nInsert after: Ships in Q4.\nText: Payments signs off first.\n\nNew paragraph after: Risks\nText: Vendor sign-off is late.\n\nDelete: TBD`);

    expect(edit).toEqual({
      doc: "https://docs.google.com/document/d/1AbCdEfGhIjKlMn/edit",
      changes: [
        { kind: "replace", find: "Ships in Q3", text: "Ships in Q4" },
        { kind: "insert", find: "Ships in Q4.", text: "Payments signs off first." },
        { kind: "paragraph", find: "Risks", text: "Vendor sign-off is late." },
        { kind: "delete", find: "TBD" },
      ],
      problem: null,
    });
  });

  it("keeps a value's later lines with it", () => {
    const edit = parseDocEdit(`${DOC}\nNew paragraph after: Next steps\nText: First paragraph.\n\nSecond paragraph.`);

    expect(edit.changes).toEqual([{ kind: "paragraph", find: "Next steps", text: "First paragraph.\n\nSecond paragraph." }]);
  });

  it("reads an empty With as a deletion", () => {
    expect(parseDocEdit(`${DOC}\nReplace: (draft)\nWith:`).changes).toEqual([{ kind: "delete", find: "(draft)" }]);
  });

  it("needs a doc line", () => {
    expect(parseDocEdit("Replace: a\nWith: b").problem).toBe("It doesn't say which doc: there's no doc: line with its link.");
  });

  it("needs the doc to be a Google Doc", () => {
    expect(parseDocEdit("doc: https://example.com/spec\nDelete: a").problem).toBe('"https://example.com/spec" isn\'t a link to a Google Doc.');
  });

  it("needs a With for each Replace", () => {
    expect(parseDocEdit(`${DOC}\nReplace: a\nDelete: b`).problem).toBe("Change 1 doesn't say what to replace it with (a With: line).");
  });

  it("needs a Replace above each With", () => {
    expect(parseDocEdit(`${DOC}\nDelete: a\nWith: b`).problem).toBe("A With: line isn't under a Replace: line.");
  });

  it("needs an Insert after or New paragraph after above each Text", () => {
    expect(parseDocEdit(`${DOC}\nReplace: a\nText: b`).problem).toBe("A Text: line isn't under an Insert after: or New paragraph after: line. Change 1 doesn't say what to replace it with (a With: line).");
  });

  it("needs at least one change", () => {
    expect(parseDocEdit(DOC).problem).toBe("It has no changes in it.");
  });
});

describe("asksAboutDocs", () => {
  it("hears asks for edits, suggestions and comments, typos included", () => {
    const asks = [
      "You should be able to add edits as suggestions now",
      "I have double-checked, you are able to add suggestions to a live docc",
      "Can you make comments in a google doc?",
      "Put the plan in a document",
    ];

    expect(asks.filter(asksAboutDocs)).toEqual(asks);
  });

  it("leaves other messages alone", () => {
    expect(asksAboutDocs("Send it to Ana once she's back")).toBe(false);
  });
});

describe("describeDocEdit", () => {
  it("counts the changes", () => {
    expect([describeDocEdit(parseDocEdit(`${DOC}\nDelete: a`)), describeDocEdit(parseDocEdit(`${DOC}\nDelete: a\nDelete: b`))]).toEqual(["1 change to suggest", "2 changes to suggest"]);
  });
});

describe("suggestEditsPrompt", () => {
  it("passes the requests on as suggestions, against the revision they were worked out from", () => {
    const prompt = suggestEditsPrompt("Launch plan", "1AbCdEfGhIjKlMn", [{ insertText: { location: { index: 5 }, text: "x" } }], "rev1");

    expect(prompt).toContain('{"documentId":"1AbCdEfGhIjKlMn","requests":[{"insertText":{"location":{"index":5},"text":"x"}}],"writeControl":{"writeMode":"SUGGEST","targetRevisionId":"rev1"}}');
  });
});

describe("watchTool", () => {
  const call = (id: string, name: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input: {} }] } });
  const result = (id: string, content: unknown) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] } });

  it("keeps what the tool returned, not other tools' results", () => {
    const read = watchTool("read_doc");

    for (const line of [call("a", "ToolSearch"), result("a", [{ type: "tool_reference", tool_name: "x" }]), call("b", "mcp__claude_ai_Google_Docs__read_doc"), result("b", [{ type: "text", text: '{"content":' }, { type: "text", text: "{}}" }]), call("c", "ToolSearch"), result("c", "nothing")]) read.onLine(line);

    expect(read.last()).toBe('{"content":{}}');
  });

  it("is null until the tool returns", () => {
    const read = watchTool("read_doc");

    read.onLine(call("b", "mcp__claude_ai_Google_Docs__read_doc"));

    expect(read.last()).toBeNull();
  });
});

/** A doc as read_doc returns it, built from its paragraphs' text runs, with each tab's indexes counted the way Google counts them. */
function googleDoc(tabs: { id: string; body: (string[] | { heading: string } | { table: string[] })[] }[]) {
  return {
    content: {
      documentId: "1AbCdEfGhIjKlMn",
      revisionId: "rev1",
      tabs: tabs.map(({ id, body }) => {
        let i = 1;
        const paragraph = (runs: string[], style = "NORMAL_TEXT") => {
          const start = i;
          const elements = runs.map((content) => ({ startIndex: i, endIndex: (i += content.length), textRun: { content } }));
          return { startIndex: start, endIndex: i, paragraph: { elements, paragraphStyle: { namedStyleType: style } } };
        };
        const content: unknown[] = [{ endIndex: 1, sectionBreak: {} }];
        for (const part of body) {
          if (Array.isArray(part)) content.push(paragraph(part));
          else if ("heading" in part) content.push(paragraph([part.heading], "HEADING_1"));
          else {
            const start = i++;
            const cells = part.table.map((text) => {
              i++;
              return { content: [paragraph([text])] };
            });
            content.push({ startIndex: start, endIndex: ++i, table: { tableRows: [{ tableCells: cells }] } });
          }
        }
        return { tabProperties: { tabId: id }, documentTab: { body: { content } } };
      }),
    },
  };
}

const PLAN_DOC = googleDoc([
  {
    id: "t.0",
    body: [
      { heading: "Pricing\n" },
      ["Price: ", "the publisher sets it, at least 5% below the combined price.\n"],
      ["the images\n"],
      ["a price below the sum\n"],
      ["the rules\n"],
      { table: ["Cell text here\n"] },
      ["It\u2019s \u201cquoted\u201d \u2014 here.\n"],
      ["Repeated line.\n"],
    ],
  },
  { id: "t.1", body: [["Repeated line.\n"], ["Only in design.\n"]] },
]);

/** The index in the doc of `text` in a tab, the way the test expects it. */
const at = (text: string, tab = 0, offset = 0) => {
  const t = docTabs(PLAN_DOC)[tab];
  return t.at[t.text.indexOf(text) + offset];
};

describe("planSuggestions", () => {
  const plan = (...changes: DocChange[]) => planSuggestions(PLAN_DOC, changes);

  it("suggests only the words a replacement changes, the new after the old", () => {
    const { requests, made, skipped } = plan({ kind: "replace", find: "Price: the publisher sets it, at least 5% below the combined price.", text: "Price: the publisher sets it, with no minimum saving." });

    const start = at("at least");
    const end = at("combined price.") + "combined price".length;
    expect([requests, made, skipped]).toEqual([
      [{ insertText: { location: { index: end, tabId: "t.0" }, text: "with no minimum saving" } }, { deleteContentRange: { range: { startIndex: start, endIndex: end, tabId: "t.0" } } }],
      1,
      [],
    ]);
  });

  it("finds a quote whose quote marks and dashes differ from the doc's", () => {
    const { requests } = plan({ kind: "replace", find: `It's "quoted" - here.`, text: `It's "quoted" - there.` });

    expect(requests).toEqual([
      { insertText: { location: { index: at("here.") + 4, tabId: "t.0" }, text: "there" } },
      { deleteContentRange: { range: { startIndex: at("here."), endIndex: at("here.") + 4, tabId: "t.0" } } },
    ]);
  });

  it("finds a quote in another tab, in that tab", () => {
    const { requests } = plan({ kind: "insert", find: "Only in design.", text: "More." });

    expect(requests).toEqual([{ insertText: { location: { index: at("Only in design.", 1) + 15, tabId: "t.1" }, text: " More." } }]);
  });

  it("leaves out a quote that's in the doc twice, or not at all, and says why", () => {
    const { requests, skipped } = plan({ kind: "delete", find: "Repeated line." }, { kind: "delete", find: "Not in the doc" });

    expect([requests, skipped]).toEqual([[], ["Change 1 (Repeated line.): its text is in the doc 2 times.", "Change 2 (Not in the doc): its text isn't in the doc."]]);
  });

  it("doesn't match across a table's edge", () => {
    expect(plan({ kind: "delete", find: "Cell text here It's" }).skipped).toEqual(["Change 1 (Cell text here It's): its text isn't in the doc."]);
  });

  it("matches a quote in other case when that's the only way it's there", () => {
    expect(plan({ kind: "delete", find: "THE RULES" }).made).toBe(1);
  });

  it("takes the line break with a deleted list line", () => {
    const { requests } = plan({ kind: "delete", find: "a price below the sum" });

    expect(requests).toEqual([{ deleteContentRange: { range: { startIndex: at("a price"), endIndex: at("the rules"), tabId: "t.0" } } }]);
  });

  it("takes a space with words deleted mid-sentence", () => {
    const { requests } = plan({ kind: "delete", find: "at least" });

    expect(requests).toEqual([{ deleteContentRange: { range: { startIndex: at("at least") - 1, endIndex: at("at least") + 8, tabId: "t.0" } } }]);
  });

  it("adds new paragraphs after a heading as plain text", () => {
    const { requests } = plan({ kind: "paragraph", find: "Pricing", text: "First.\n\nSecond." });

    const end = at("Pricing") + 8;
    expect(requests).toEqual([
      { insertText: { location: { index: end - 1, tabId: "t.0" }, text: "\nFirst.\nSecond." } },
      { updateParagraphStyle: { range: { startIndex: end, endIndex: end + 14, tabId: "t.0" }, paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: "namedStyleType" } },
    ]);
  });

  it("sends changes from the end of the tab back, so each one's indexes still hold", () => {
    const { requests } = plan({ kind: "delete", find: "the images" }, { kind: "delete", find: "the rules" });

    expect(requests.map((r) => (r.deleteContentRange as { range: { startIndex: number } }).range.startIndex)).toEqual([at("the rules"), at("the images")]);
  });

  it("leaves out a change to words another change already changes", () => {
    const { made, skipped } = plan({ kind: "delete", find: "at least 5% below" }, { kind: "replace", find: "5% below the combined", text: "10% below the combined" });

    expect([made, skipped]).toEqual([1, ["Change 2 (5% below the combined): it overlaps change 1."]]);
  });

  it("leaves out a replacement the doc already has", () => {
    expect(plan({ kind: "replace", find: "the rules", text: "the rules" }).skipped).toEqual(["Change 1 (the rules): the doc already says that."]);
  });
});
