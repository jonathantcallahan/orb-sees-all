// How the extension talks to Mochi: over 127.0.0.1 only, with the pairing key from Mochi's Settings
// (see src-tauri/src/capture.rs). Used by the background script and the settings page.

const MOCHI = "http://127.0.0.1:47811";

async function pairingKey() {
  const { key } = await browser.storage.local.get("key");
  return typeof key === "string" ? key.trim() : "";
}

// Sends one request to Mochi, and says what came of it: { ok } or { ok: false, error }.
async function askMochi(method, path, body, key) {
  if (!key) return { ok: false, error: "Pair the extension first: paste the key from Mochi's Settings in its settings." };
  let response;
  try {
    response = await fetch(`${MOCHI}${path}`, {
      method,
      headers: { "Content-Type": "application/json", "X-Mochi-Key": key },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    return { ok: false, error: "Mochi isn't open, or its Insights area is off." };
  }
  if (response.ok) return { ok: true };
  if (response.status === 401) return { ok: false, error: "The key doesn't match Mochi's. Paste it again from Mochi's Settings." };
  let error = `Mochi answered ${response.status}.`;
  try {
    const answer = await response.json();
    if (answer && typeof answer.error === "string") error = answer.error;
  } catch {
    // The status is all there is to say.
  }
  return { ok: false, error };
}
