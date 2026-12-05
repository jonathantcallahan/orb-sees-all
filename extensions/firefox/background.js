// Sends highlighted text to Mochi, from the page's floating button (content.js) or the context menu.

async function send(text, url, title) {
  return askMochi("POST", "/insight", { text, url, title }, await pairingKey());
}

browser.contextMenus.create({ id: "send-to-mochi", title: "Send to Mochi as an insight", contexts: ["selection"] });

browser.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "send-to-mochi" || !info.selectionText) return;
  const result = await send(info.selectionText, info.pageUrl || (tab && tab.url) || "", (tab && tab.title) || "");
  if (tab && tab.id !== undefined) browser.tabs.sendMessage(tab.id, { type: "mochi-sent", result }).catch(() => {});
});

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || message.type !== "mochi-send" || !sender.tab) return undefined;
  return send(String(message.text || ""), sender.tab.url || sender.url || "", sender.tab.title || "");
});
