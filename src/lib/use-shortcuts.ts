import { useEffect, useState } from "react";
import { getBindings, shortcutLabel, SHORTCUT_EVENT } from "./shortcuts";
export function useShortcuts() {
  const [b, setB] = useState(getBindings);
  useEffect(() => { const f = () => setB(getBindings()); window.addEventListener(SHORTCUT_EVENT, f); return () => window.removeEventListener(SHORTCUT_EVENT, f); }, []);
  return b;
}
/** "Ctrl+F" gibi; atanmamışsa boş yazı. */
export function useShortcutLabel(id: string) { useShortcuts(); return shortcutLabel(id); }
