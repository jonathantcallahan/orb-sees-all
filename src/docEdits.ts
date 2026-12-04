/**
 * Edits to an existing Google Doc that a chat hands over ("[orb] edit …" … "[orb] end"), for the
 * user to review. Demian adds them to the doc as suggestions, which change nothing until someone
 * accepts them. The block's text, after its title line:
 *
 *     doc: https://docs.google.com/document/d/<id>/edit
 *
 *     Replace: <text exactly as it is in the doc>
 *     With: <the new text>
 *
 *     Insert after: <text exactly as it is in the doc>
 *     Text: <words to add right after it, in the same paragraph>
 *
 *     New paragraph after: <text exactly as it is in the doc>
 *     Text: <new paragraphs, added after the paragraph that holds it>
 *
 *     Delete: <text exactly as it is in the doc>
 *
 * A value runs on over the lines after it until the next of these labels.
 */

export type DocChange =
  | { kind: "replace"; find: string; text: string }
  /** Words added right after `find`, in its paragraph. */
  | { kind: "insert"; find: string; text: string }
  /** New paragraphs added after the paragraph that holds `find`. */
  | { kind: "paragraph"; find: string; text: string }
  | { kind: "delete"; find: string };

type Adds = "replace" | "insert" | "paragraph";

export interface DocEdit {
  /** The doc's link, from its doc: line, or null without one. */
  doc: string | null;
  changes: DocChange[];
  /** Why the edits can't be suggested as written, or null when they can. */
  problem: string | null;
}

const LABEL = /^\s*(doc|replace|with|insert after|new paragraph after|text|delete)\s*:[ \t]?(.*)$/i;

/** The doc's id in a Google Docs link, or null when it isn't one. */
export function googleDocId(link: string): string | null {
  return link.match(/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{10,})/)?.[1] ?? null;
}

export function parseDocEdit(text: string): DocEdit {
  // Each label with its value, the lines up to the next label included.
  const fields: { label: string; value: string }[] = [];
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = line.match(LABEL);
    if (m) fields.push({ label: m[1].toLowerCase().replace(/\s+/g, " "), value: m[2] });
    else if (fields.length) fields[fields.length - 1].value += `\n${line}`;
  }
  let doc: string | null = null;
  const changes: DocChange[] = [];
  const problems: string[] = [];
  // A Replace waiting for its With, or an Insert after or New paragraph after for its Text.
  let open: { kind: Adds; find: string; n: number } | null = null;
  let count = 0;
  const close = () => {
    if (open) problems.push(`Change ${open.n} ${open.kind === "replace" ? "doesn't say what to replace it with (a With: line)" : "doesn't say what to add (a Text: line)"}.`);
    open = null;
  };
  for (const { label, value: raw } of fields) {
    const value = raw.trim();
    if (label === "doc") {
      doc = value || doc;
    } else if (label !== "with" && label !== "text") {
      close();
      const n = ++count;
      const kind = label === "replace" ? "replace" : label === "delete" ? "delete" : label === "insert after" ? "insert" : "paragraph";
      if (!value) problems.push(`Change ${n} doesn't quote the doc's text it ${kind === "insert" || kind === "paragraph" ? "goes after" : "changes"}.`);
      else if (kind === "delete") changes.push({ kind, find: value });
      else open = { kind, find: value, n };
    } else {
      const pending = open as { kind: Adds; find: string; n: number } | null;
      const fits = label === "with" ? pending?.kind === "replace" : pending?.kind === "insert" || pending?.kind === "paragraph";
      if (!pending || !fits) {
        problems.push(label === "with" ? "A With: line isn't under a Replace: line." : "A Text: line isn't under an Insert after: or New paragraph after: line.");
        continue;
      }
      open = null;
      // An empty With: is a deletion; an empty Text: adds nothing.
      if (pending.kind === "replace") changes.push(value ? { kind: "replace", find: pending.find, text: value } : { kind: "delete", find: pending.find });
      else if (value) changes.push({ kind: pending.kind, find: pending.find, text: value });
      else problems.push(`Change ${pending.n} doesn't say what to add.`);
    }
  }
  close();
  if (!doc) problems.unshift("It doesn't say which doc: there's no doc: line with its link.");
  else if (!googleDocId(doc)) problems.unshift(`"${doc}" isn't a link to a Google Doc.`);
  if (!changes.length && !problems.length) problems.push("It has no changes in it.");
  return { doc, changes, problem: problems.length ? problems.join(" ") : null };
}

/**
 * Whether a message to a chat is about making or changing a Google Doc, so the chat is reminded how
 * (see DOC_REMINDER): it names a doc (typos like "docc" too) or asks for edits, suggestions or comments.
 */
export function asksAboutDocs(message: string): boolean {
  return /\b(google\s*)?doc+s?\b|\bdocuments?\b|\b(edit(s|ing)?|suggest(ions?|ed|ing)?|comments?|redlines?|tracked changes)\b/i.test(message);
}

/**
 * Which doc edits are for, to tell hand-offs apart: its id, or the title they were handed over under
 * when the link isn't a doc's. A session can hand over edits to several docs for one step.
 */
export function editTarget(send: { to: string; text: string }): string {
  return googleDocId(parseDocEdit(send.text).doc ?? "") ?? send.to;
}

/** The edits in a few words, for the card: "3 changes". */
export function describeDocEdit(edit: DocEdit): string {
  const n = edit.changes.length;
  return `${n} change${n === 1 ? "" : "s"} to suggest`;
}

/**
 * One tab's text as read_doc gives it, for finding quoted text: each character with its index in
 * the tab (or -1 where the text breaks off, at a table's edges and between its cells), and its
 * paragraphs.
 */
interface TabText {
  tabId: string | null;
  text: string;
  at: number[];
  paragraphs: { start: number; end: number; style: string | null }[];
}

// Where the text breaks off, and where something other than text sits (an image, a chip): never in a quote.
const BREAK = "￿";
const OBJECT = "￼";

/* eslint-disable @typescript-eslint/no-explicit-any -- read_doc's JSON, read loosely. */
function tabText(content: any[], tabId: string | null): TabText {
  const tab: TabText = { tabId, text: "", at: [], paragraphs: [] };
  let last = -1;
  const brk = () => {
    if (tab.text && !tab.text.endsWith(BREAK)) {
      tab.text += BREAK;
      tab.at.push(-1);
    }
  };
  const walk = (elements: any[]) => {
    for (const el of elements ?? []) {
      if (el?.paragraph) {
        const start = el.startIndex ?? 0;
        tab.paragraphs.push({ start, end: el.endIndex ?? start, style: el.paragraph.paragraphStyle?.namedStyleType ?? null });
        for (const part of el.paragraph.elements ?? []) {
          const from = part.startIndex ?? 0;
          if (from !== last) brk();
          const run: string = part.textRun?.content ?? OBJECT.repeat(Math.max(0, (part.endIndex ?? from) - from));
          tab.text += run;
          for (let i = 0; i < run.length; i++) tab.at.push(from + i);
          last = from + run.length;
        }
      } else if (el?.table) {
        brk();
        for (const row of el.table.tableRows ?? []) for (const cell of row.tableCells ?? []) walk(cell.content);
        brk();
      } else {
        // A section break, or a table of contents (its lines repeat the headings).
        brk();
      }
    }
  };
  walk(content);
  return tab;
}

/** Every tab's text, child tabs included, from read_doc's JSON (with or without its "content" wrapper). */
export function docTabs(json: unknown): TabText[] {
  const doc: any = (json as any)?.content ?? json;
  if (!doc || typeof doc !== "object") return [];
  if (!Array.isArray(doc.tabs)) return doc.body ? [tabText(doc.body.content, null)] : [];
  const tabs: TabText[] = [];
  const add = (list: any[]) => {
    for (const t of list ?? []) {
      const content = t?.documentTab?.body?.content;
      if (content) tabs.push(tabText(content, t.tabProperties?.tabId ?? null));
      add(t?.childTabs);
    }
  };
  add(doc.tabs);
  return tabs;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const SPACE = /[\s  -   　]/;
const INVISIBLE = /[​-‍⁠﻿]/;

/**
 * Text as compared, so a quote still matches when its quote marks, dashes or spacing differ from
 * the doc's: curly quotes made straight, dashes made hyphens, any run of spaces or line breaks made
 * one space. `from` is each character's position in the original.
 */
export function comparable(text: string): { text: string; from: number[] } {
  let out = "";
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (INVISIBLE.test(c)) continue;
    if (SPACE.test(c)) {
      if (out && !out.endsWith(" ")) {
        out += " ";
        from.push(i);
      }
      continue;
    }
    const r = c === "…" ? "..." : /[‘’‚‛′]/.test(c) ? "'" : /[“”„‟″]/.test(c) ? '"' : /[‐-―−]/.test(c) ? "-" : c;
    for (const ch of r) {
      out += ch;
      from.push(i);
    }
  }
  return { text: out, from };
}

/** Lower case, one character for one, so positions still line up. */
const lower = (s: string) => Array.from(s, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join("");

function positions(hay: string, needle: string): number[] {
  const found: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) found.push(i);
  return found;
}

/** Where a change's quoted text is in the doc: the tab and its range of indexes, or why it isn't there once. */
interface Found {
  tab: TabText;
  /** The match in the tab's comparable text. */
  pos: number;
  quote: string;
  view: { text: string; from: number[] };
}

const TOKEN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

/** How much the start and end of `a` and `b` share, in whole words, as lengths of `a` (and `b`): the part that differs is between. */
function sharedEnds(a: string, b: string): { head: number; tail: number } {
  const ta = a.match(TOKEN) ?? [];
  const tb = b.match(TOKEN) ?? [];
  let h = 0;
  while (h < ta.length && h < tb.length && ta[h] === tb[h]) h++;
  let t = 0;
  while (t < ta.length - h && t < tb.length - h && ta[ta.length - 1 - t] === tb[tb.length - 1 - t]) t++;
  const len = (list: string[]) => list.reduce((n, s) => n + s.length, 0);
  return { head: len(ta.slice(0, h)), tail: len(ta.slice(ta.length - t)) };
}

/** The Google Docs requests for a set of changes, and the changes that couldn't be placed, with why. */
export interface SuggestionPlan {
  requests: Record<string, unknown>[];
  /** How many of the changes the requests make. */
  made: number;
  /** "Change 3 (…): why", one per change left out. */
  skipped: string[];
}

const HEADING = /^(TITLE|SUBTITLE|HEADING_\d)$/;

/**
 * Turns edits into the requests that make them, from the doc as read_doc gave it, so the run that
 * sends them only has to pass them on. Each quoted text has to be in the doc once (its quote marks,
 * dashes and spacing may differ; its case may too, if that's the only way it's there). A replacement
 * suggests only the words that change.
 */
export function planSuggestions(json: unknown, changes: DocChange[]): SuggestionPlan {
  const tabs = docTabs(json);
  const views = tabs.map((t) => comparable(t.text));
  const skipped: string[] = [];
  type Group = { tab: TabText; lo: number; hi: number; n: number; requests: Record<string, unknown>[] };
  const groups: Group[] = [];
  const short = (s: string) => {
    const t = s.replace(/\s+/g, " ").trim();
    return t.length > 60 ? `${t.slice(0, 59)}…` : t;
  };
  const find = (quote: string): Found | string => {
    const needle = comparable(quote).text.trim();
    if (!needle) return "it doesn't quote any text";
    for (const fold of [(s: string) => s, lower]) {
      const hits = tabs.flatMap((tab, i) => positions(fold(views[i].text), fold(needle)).map((pos) => ({ tab, pos, quote: needle, view: views[i] })));
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) return `its text is in the doc ${hits.length} times`;
    }
    return "its text isn't in the doc";
  };
  /** The index in the doc of the character at `i` in a match's comparable text. */
  const index = (f: Found, i: number) => f.tab.at[f.view.from[f.pos + i]];
  const location = (tab: TabText, index: number) => ({ index, ...(tab.tabId ? { tabId: tab.tabId } : {}) });
  const range = (tab: TabText, startIndex: number, endIndex: number) => ({ startIndex, endIndex, ...(tab.tabId ? { tabId: tab.tabId } : {}) });

  changes.forEach((change, i) => {
    const n = i + 1;
    const label = `Change ${n} (${short(change.find)})`;
    const f = find(change.find);
    if (typeof f === "string") {
      skipped.push(`${label}: ${f}.`);
      return;
    }
    const { tab } = f;
    const len = f.quote.length;
    const end = index(f, len - 1) + 1;
    if (change.kind === "paragraph") {
      const para = tab.paragraphs.find((p) => p.start <= end - 1 && end - 1 < p.end);
      const lines = change.text.split("\n").filter((l) => l.trim());
      if (!para || !lines.length) {
        skipped.push(`${label}: ${para ? "it adds no text" : "its paragraph isn't in the doc"}.`);
        return;
      }
      const text = `\n${lines.join("\n")}`;
      const at = para.end - 1;
      groups.push({
        tab,
        lo: at,
        hi: at,
        n,
        requests: [
          { insertText: { location: location(tab, at), text } },
          // New paragraphs take the style of the one they follow: plain text, not another heading.
          ...(para.style && HEADING.test(para.style)
            ? [{ updateParagraphStyle: { range: range(tab, para.end, para.end + text.length - 1), paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: "namedStyleType" } }]
            : []),
        ],
      });
      return;
    }
    if (change.kind === "insert") {
      const before = tab.text[f.view.from[f.pos + len - 1]];
      const text = !SPACE.test(before) && !/^[\s,.;:!?)\]}]/.test(change.text) ? ` ${change.text}` : change.text;
      groups.push({ tab, lo: end, hi: end, n, requests: [{ insertText: { location: location(tab, end), text } }] });
      return;
    }
    // A replacement or a deletion: only the words that change.
    const replacement = change.kind === "replace" ? change.text : "";
    const wanted = comparable(replacement);
    const { head, tail } = sharedEnds(f.quote, wanted.text);
    if (change.kind === "replace" && head === len && head === wanted.text.length) {
      skipped.push(`${label}: the doc already says that.`);
      return;
    }
    // What goes in, from the replacement as written.
    const midEnd = wanted.text.length - tail;
    const text = midEnd > head ? replacement.slice(wanted.from[head], wanted.from[midEnd - 1] + 1) : "";
    const cut = len - tail > head;
    let lo = cut ? index(f, head) : head < len ? index(f, head) : end;
    let hi = cut ? index(f, len - tail - 1) + 1 : lo;
    // Deleting words mid-sentence leaves two spaces, or a space before a comma: take one with it.
    // Deleting all of a paragraph's text (a line in a list) takes the paragraph, unless it's the last there.
    const whole = cut && !text ? tab.paragraphs.find((p) => p.start === lo && p.end - 1 === hi) : undefined;
    if (whole) {
      const newline = tab.at.indexOf(whole.end - 1);
      if (newline >= 0 && tab.at[newline + 1] === whole.end) hi = whole.end;
    } else if (cut && !text) {
      const startChar = f.view.from[f.pos + head];
      const prev = tab.text[startChar - 1];
      const next = tab.text[f.view.from[f.pos + len - tail - 1] + 1];
      if (prev === " " && tab.at[startChar - 1] === lo - 1 && (next === undefined || /[ ,.;:!?)]/.test(next))) lo -= 1;
    }
    groups.push({
      tab,
      lo,
      hi,
      n,
      requests: [
        // The new words go after the old, so the suggestion reads old then new; neither moves the other.
        ...(text ? [{ insertText: { location: location(tab, hi), text } }] : []),
        ...(cut ? [{ deleteContentRange: { range: range(tab, lo, hi) } }] : []),
      ],
    });
  });

  // Two changes to the same words can't both be made: the later one is left out.
  const kept: Group[] = [];
  for (const g of groups) {
    const clash = kept.find((k) => k.tab === g.tab && g.lo < k.hi && k.lo < g.hi);
    if (clash) skipped.push(`Change ${g.n} (${short(changes[g.n - 1].find)}): it overlaps change ${clash.n}.`);
    else kept.push(g);
  }
  // From the end of each tab back, so every request's indexes are still right when it runs; at the
  // same place, a deletion before an insertion, and later changes first so earlier ones end up first.
  kept.sort((a, b) => tabs.indexOf(a.tab) - tabs.indexOf(b.tab) || b.lo - a.lo || b.hi - a.hi || b.n - a.n);
  skipped.sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
  return { requests: kept.flatMap((g) => g.requests), made: kept.length, skipped };
}
