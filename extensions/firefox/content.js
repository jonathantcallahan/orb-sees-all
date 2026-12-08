// A small "Send to Mochi" button by text the user highlights. It sends nothing until it's clicked,
// and only a real click counts: the page can't press it for the user. Its styles are set through the
// DOM rather than a style sheet, so a page's content security policy can't strip them.

(() => {
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const COLORS = {
    light: { face: "#ffffff", hover: "#f3f3f6", edge: "#d0d0d6", ink: "#1d1d1f", note: "#1d1d1f", noteInk: "#ffffff", bad: "#b3261e", badInk: "#ffffff" },
    dark: { face: "#2c2c2e", hover: "#3a3a3c", edge: "#48484a", ink: "#f5f5f7", note: "#f5f5f7", noteInk: "#1d1d1f", bad: "#f2b8b5", badInk: "#601410" },
  };
  const dark = window.matchMedia("(prefers-color-scheme: dark)");

  const host = document.createElement("mochi-send");
  host.style.cssText = "all: initial; position: absolute; z-index: 2147483647; display: none;";
  const root = host.attachShadow({ mode: "closed" });

  const button = document.createElement("button");
  button.type = "button";
  Object.assign(button.style, {
    display: "inline-flex", alignItems: "center", gap: "6px", margin: "0", padding: "6px 10px",
    border: "1px solid", borderRadius: "6px", font: `500 12px/1 ${FONT}`, whiteSpace: "nowrap",
    cursor: "pointer", boxShadow: "0 2px 10px rgba(0, 0, 0, 0.18)",
  });
  const dot = document.createElement("span");
  Object.assign(dot.style, { width: "8px", height: "8px", borderRadius: "50%", background: "#7b61ff", flex: "none" });
  button.append(dot, "Send to Mochi");

  const note = document.createElement("span");
  Object.assign(note.style, {
    display: "none", maxWidth: "320px", padding: "7px 10px", borderRadius: "6px",
    font: `500 12px/1.35 ${FONT}`, boxShadow: "0 2px 10px rgba(0, 0, 0, 0.18)",
  });
  root.append(button, note);

  let pending = "";
  let hovering = false;
  let showingNote = false;
  let bad = false;
  let hideLater = 0;

  function paint() {
    const c = dark.matches ? COLORS.dark : COLORS.light;
    Object.assign(button.style, {
      background: hovering && !button.disabled ? c.hover : c.face, borderColor: c.edge, color: c.ink,
      opacity: button.disabled ? "0.6" : "1", display: showingNote ? "none" : "inline-flex",
    });
    Object.assign(note.style, { background: bad ? c.bad : c.note, color: bad ? c.badInk : c.noteInk, display: showingNote ? "block" : "none" });
  }

  function place(rect) {
    host.style.left = `${Math.max(4, rect.left + window.scrollX)}px`;
    host.style.top = `${rect.bottom + window.scrollY + 6}px`;
  }

  function hide() {
    clearTimeout(hideLater);
    host.style.display = "none";
    showingNote = false;
    pending = "";
  }

  function showButton(text, rect) {
    if (!host.isConnected) document.documentElement.appendChild(host);
    clearTimeout(hideLater);
    pending = text;
    button.disabled = false;
    showingNote = false;
    paint();
    place(rect);
    host.style.display = "block";
  }

  // No answer at all means the extension's background is an older copy than this page's script: its
  // files changed on disk while Firefox kept the old one running.
  function showResult(result) {
    const ok = Boolean(result && result.ok);
    note.textContent = ok
      ? "Sent to Mochi"
      : result
        ? result.error || "Couldn't send it to Mochi."
        : "The extension didn't answer. Reload it in about:debugging, then reload this page.";
    bad = !ok;
    showingNote = true;
    paint();
    host.style.display = "block";
    clearTimeout(hideLater);
    hideLater = setTimeout(hide, ok ? 1600 : 4000);
  }

  function selected() {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const text = selection.toString().trim();
    if (!text) return null;
    const range = selection.getRangeAt(selection.rangeCount - 1);
    const rects = range.getClientRects();
    return { text, rect: rects.length ? rects[rects.length - 1] : range.getBoundingClientRect() };
  }

  function onSelectionDone(event) {
    if (event.composedPath().includes(host)) return;
    setTimeout(() => {
      const s = selected();
      if (s) showButton(s.text, s.rect);
      else if (!showingNote) hide();
    }, 0);
  }

  document.addEventListener("mouseup", onSelectionDone, true);
  document.addEventListener("keyup", (event) => {
    if (event.shiftKey || event.key === "Shift") onSelectionDone(event);
  }, true);
  document.addEventListener("mousedown", (event) => {
    if (!event.composedPath().includes(host) && !showingNote) hide();
  }, true);
  dark.addEventListener("change", paint);

  button.addEventListener("mouseenter", () => { hovering = true; paint(); });
  button.addEventListener("mouseleave", () => { hovering = false; paint(); });
  // Keeps the selection when the button is pressed.
  button.addEventListener("mousedown", (event) => event.preventDefault());
  button.addEventListener("click", async (event) => {
    if (!event.isTrusted || !pending || button.disabled) return;
    button.disabled = true;
    paint();
    let result;
    try {
      result = await browser.runtime.sendMessage({ type: "mochi-send", text: pending });
    } catch {
      result = { ok: false, error: "Couldn't reach the extension. Reload the page and try again." };
    }
    showResult(result);
  });

  // What came of sending from the context menu.
  browser.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== "mochi-sent") return;
    const s = selected();
    if (!s && !host.isConnected) return;
    if (!host.isConnected) document.documentElement.appendChild(host);
    if (s) place(s.rect);
    showResult(message.result);
  });
})();
