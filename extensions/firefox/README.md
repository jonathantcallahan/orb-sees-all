# Send to Mochi (Firefox)

Highlight text on any page and press **Send to Mochi**, or right-click it and choose
**Send to Mochi as an insight**. Mochi adds it to Insights with the page's link, names the page
as its source, and suggests its topic, product area and the opportunities it supports.

The extension only talks to Mochi on this Mac (`127.0.0.1:47811`), and Mochi only takes what
carries its pairing key. Mochi listens while its Insights area is on.

## Install

1. In Mochi, open **Settings** and copy the key under **Firefox extension**.
2. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on…**
   and pick `manifest.json` in this folder.
3. Open the extension's settings (`about:addons` › Send to Mochi › Preferences), paste the key,
   press **Save**, then **Check connection**.

If sending says the extension didn't answer, its files changed while Firefox kept running the old
version: in `about:debugging`, press **Reload** on Send to Mochi, then reload the page.

A temporary add-on goes away when Firefox quits. To keep it, sign it as an unlisted add-on with
your own addons.mozilla.org API keys (`npx web-ext sign --channel=unlisted`) and install the signed
`.xpi`, or use Firefox Developer Edition or Nightly with `xpinstall.signatures.required` set to
`false` in `about:config`.
