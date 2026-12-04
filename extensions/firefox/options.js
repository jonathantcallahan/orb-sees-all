const input = document.getElementById("key");
const status = document.getElementById("status");

function say(text, good) {
  status.textContent = text;
  status.className = good ? "good" : "bad";
}

pairingKey().then((key) => {
  input.value = key;
});

document.getElementById("save").addEventListener("click", async () => {
  await browser.storage.local.set({ key: input.value.trim() });
  say("Saved", true);
});

document.getElementById("check").addEventListener("click", async () => {
  const result = await askDemian("GET", "/ping", null, input.value.trim());
  say(result.ok ? "Connected to Demian" : result.error, result.ok);
});
