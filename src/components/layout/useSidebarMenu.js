import { useCallback, useEffect, useState } from "react";

// Same width as the "phone" rule in Sidebar.css.
const PHONE_QUERY = "(max-width: 740px)";

const canMatchMedia = () => typeof window !== "undefined" && typeof window.matchMedia === "function";
const onPhone = () => canMatchMedia() && window.matchMedia(PHONE_QUERY).matches;

/**
 * The state behind the three-lines (hamburger) button in the top bar.
 *
 * On a computer the menu starts wide (icons and names) and the button folds it into a narrow icon strip.
 * On a phone the menu starts as that narrow strip and the button opens it as a wide drawer on top of the
 * page (with a dark backdrop); picking a screen or pressing Escape closes it again.
 */
export default function useSidebarMenu() {
  const [isPhone, setIsPhone] = useState(onPhone);
  const [expanded, setExpanded] = useState(() => !onPhone());

  useEffect(() => {
    if (!canMatchMedia()) return undefined;
    const query = window.matchMedia(PHONE_QUERY);
    const onChange = (event) => {
      setIsPhone(event.matches);
      setExpanded(!event.matches); // turning the phone sideways (or resizing) goes back to that size's normal menu
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const toggle = useCallback(() => setExpanded((value) => !value), []);
  const closeDrawer = useCallback(() => {
    if (isPhone) setExpanded(false);
  }, [isPhone]);

  useEffect(() => {
    if (!isPhone || !expanded) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPhone, expanded]);

  return { isPhone, expanded, toggle, closeDrawer };
}
