import { typingIn } from "./whyKeys";

/** What a key press asks of the app: D opens or closes the Mochi chat, T shows the next area, N goes to the area's add box (Add a task, an opportunity or an insight), S to its search. */
export type AppKey = "chat" | "next_area" | "new_task" | "search" | null;

type Press = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; isComposing: boolean; repeat: boolean };

/**
 * The app's keys. D, T, N and S work on their own while you aren't typing (in a text field, or a menu
 * that picks by letter), and T, N and S not while a dialog is over the areas. ⌘D and ⌘N (Ctrl on
 * Windows) still work anywhere, so the chat can be closed from its own reply box.
 */
export function appKey(
  e: Press,
  o: { windows: boolean; active: { tagName: string; type?: string; isContentEditable?: boolean } | null; dialogOpen: boolean },
): AppKey {
  const key = e.key.toLowerCase();
  const mod = o.windows ? e.ctrlKey : e.metaKey;
  if (mod && !e.shiftKey && !e.altKey && key === "d") return "chat";
  if (mod && !e.shiftKey && !e.altKey && key === "n") return "new_task";
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || e.repeat) return null;
  if (typingIn(o.active) || o.active?.tagName.toUpperCase() === "SELECT") return null;
  if (key === "d") return "chat";
  if (key === "t" && !o.dialogOpen) return "next_area";
  if (key === "n" && !o.dialogOpen) return "new_task";
  if (key === "s" && !o.dialogOpen) return "search";
  return null;
}

/** The area after `current` among those shown, in their order, back to the first after the last. */
export function nextArea<T>(shown: T[], current: T): T {
  if (!shown.length) return current;
  return shown[(shown.indexOf(current) + 1) % shown.length];
}
