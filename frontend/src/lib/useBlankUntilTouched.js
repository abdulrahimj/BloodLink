import { useCallback, useState } from "react";

/**
 * Keeps a form's boxes empty until the person uses them (the project owner's request, December 2026). A browser fills
 * a saved phone number and password into any box that looks like a sign-in form, by itself, as the page opens: Sign
 * in, and Profile Settings' phone and password changes. It never fills a read-only box, so the boxes this is spread
 * on stay read-only until one is clicked, tapped or tabbed into; the saved login is then still offered to choose
 * from. One call per form: touching any of its boxes unlocks them all.
 *
 *   const blank = useBlankUntilTouched();
 *   <input {...blank} … />
 */
export function useBlankUntilTouched() {
  const [unlocked, setUnlocked] = useState(false);
  const unlock = useCallback(() => setUnlocked(true), []);
  return { readOnly: !unlocked, onPointerDown: unlock, onFocus: unlock };
}
