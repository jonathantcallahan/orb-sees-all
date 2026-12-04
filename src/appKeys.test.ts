import { describe, expect, it } from "vitest";
import { appKey, nextArea } from "./appKeys";

const press = (key: string, extra: Partial<Parameters<typeof appKey>[0]> = {}) => ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, ...extra });
const body = { tagName: "BODY" };
const on = (active: Parameters<typeof appKey>[1]["active"] = body, dialogOpen = false) => ({ windows: false, active, dialogOpen });

describe("the app's keys", () => {
  it("opens the chat with D alone", () => {
    expect(appKey(press("d"), on())).toBe("chat");
  });

  it("shows the next area with T alone", () => {
    expect(appKey(press("t"), on())).toBe("next_area");
  });

  it("goes to Add a task with N alone, or ⌘N from anywhere", () => {
    expect([appKey(press("n"), on()), appKey(press("n", { metaKey: true }), on({ tagName: "TEXTAREA" }))]).toEqual(["new_task", "new_task"]);
  });

  it("goes to the area's search with S alone, but not from a text field or under a dialog", () => {
    expect([appKey(press("s"), on()), appKey(press("s"), on({ tagName: "INPUT", type: "text" })), appKey(press("s"), on(body, true))]).toEqual(["search", null, null]);
  });

  it("leaves N to a text field you're typing in, and to a dialog over the areas", () => {
    expect([appKey(press("n"), on({ tagName: "INPUT", type: "text" })), appKey(press("n"), on(body, true))]).toEqual([null, null]);
  });

  it("leaves D and T to a text field you're typing in", () => {
    const fields = [{ tagName: "INPUT", type: "text" }, { tagName: "TEXTAREA" }, { tagName: "DIV", isContentEditable: true }, { tagName: "SELECT" }];

    const asked = fields.flatMap((f) => [appKey(press("d"), on(f)), appKey(press("t"), on(f))]);

    expect(asked.every((a) => a === null)).toBe(true);
  });

  it("still takes D and T while a button or checkbox has focus", () => {
    const asked = [{ tagName: "BUTTON" }, { tagName: "INPUT", type: "checkbox" }].map((f) => appKey(press("t"), on(f)));

    expect(asked).toEqual(["next_area", "next_area"]);
  });

  it("keeps ⌘D, and Ctrl+D on Windows, working from a text field", () => {
    const field = { tagName: "TEXTAREA" };

    const asked = [appKey(press("d", { metaKey: true }), on(field)), appKey(press("d", { ctrlKey: true }), { windows: true, active: field, dialogOpen: false })];

    expect(asked).toEqual(["chat", "chat"]);
  });

  it("ignores D and T with Shift, Option or Control, held down, or mid-composition", () => {
    const presses = [press("D", { shiftKey: true }), press("t", { altKey: true }), press("t", { ctrlKey: true }), press("t", { repeat: true }), press("d", { isComposing: true })];

    expect(presses.map((p) => appKey(p, on()))).toEqual([null, null, null, null, null]);
  });

  it("doesn't change areas under a dialog, but still toggles the chat", () => {
    expect([appKey(press("t"), on(body, true)), appKey(press("d"), on(body, true))]).toEqual([null, "chat"]);
  });

  it("goes round the areas shown, in order, back to the first", () => {
    const shown = ["updates", "tasks", "epics"];

    const steps = ["updates", "tasks", "epics"].map((a) => nextArea(shown, a));

    expect(steps).toEqual(["tasks", "epics", "updates"]);
  });

  it("goes to the first area shown from one that isn't", () => {
    expect(nextArea(["updates", "tasks"], "projects")).toBe("updates");
  });
});
