# Send to Demian (Firefox)

Highlight text on any page and press **Send to Demian**, or right-click it and choose
**Send to Demian as an insight**. Demian adds it to Insights with the page's link, names the page
as its source, and suggests its topic, product area and the opportunities it supports.

The extension only talks to Demian on this Mac (`127.0.0.1:47811`), and Demian only takes what
carries its pairing key. Demian listens while its Insights area is on.

## Install

1. In Demian, open **Settings** and copy the key under **Firefox extension**.
2. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on…**
   and pick `manifest.json` in this folder.
3. Open the extension's settings (`about:addons` › Send to Demian › Preferences), paste the key,
   press **Save**, then **Check connection**.

A temporary add-on goes away when Firefox quits. To keep it, sign it as an unlisted add-on with
your own addons.mozilla.org API keys (`npx web-ext sign --channel=unlisted`) and install the signed
`.xpi`, or use Firefox Developer Edition or Nightly with `xpinstall.signatures.required` set to
`false` in `about:config`.
