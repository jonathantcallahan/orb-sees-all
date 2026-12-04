/**
 * The inbox message open beside the inbox, when it leaves the inbox (handled, made into a task,
 * answered): the next one in the order they were listed that's still open, or, at the end, the
 * one before it, as in a mail app. Null when none is left, or when `gone` wasn't listed.
 */
export function nextOpen(listed: string[], open: string[], gone: string): string | null {
  const at = listed.indexOf(gone);
  if (at < 0) return null;
  const still = (id: string) => open.includes(id);
  return listed.slice(at + 1).find(still) ?? listed.slice(0, at).reverse().find(still) ?? null;
}

/** The message open as the inbox comes into view: the one already open if it's still there, else the first, or none. */
export function openOnShow(open: string[], selected: string | null): string | null {
  return selected && open.includes(selected) ? selected : (open[0] ?? null);
}
