import { afterEach, describe, expect, it, vi } from "vitest";

describe("the times you lost focus", () => {
  const store = new Map<string, string>();
  const nine = new Date(2026, 11, 11, 9).getTime();
  const fresh = async () => {
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.resetModules();
    return import("./lostFocus");
  };
  afterEach(() => {
    store.clear();
    vi.unstubAllGlobals();
  });

  it("add a mark for each time", async () => {
    const lost = await fresh();
    lost.loseFocus(nine);

    lost.loseFocus(nine + 60_000);

    expect(lost.lostFocusToday(nine + 120_000)).toEqual([nine, nine + 60_000]);
  });

  it("are kept over a restart", async () => {
    (await fresh()).loseFocus(nine);

    const lost = await fresh();

    expect(lost.lostFocusToday(nine)).toEqual([nine]);
  });

  it("start again each day", async () => {
    const lost = await fresh();
    lost.loseFocus(nine);

    lost.loseFocus(nine + 86_400_000);

    expect(lost.lostFocusToday(nine + 86_400_000)).toEqual([nine + 86_400_000]);
  });
});
