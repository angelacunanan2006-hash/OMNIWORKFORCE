// Plain words for things that go wrong on a phone or on a slow connection.
//
// Browsers phrase these failures in technical English ("Failed to fetch dynamically imported module:
// https://…/assets/AgentTasksView-Bx3.js", "Unexpected token '<'"). None of that helps a person at work, so every
// place that shows a failure goes through here first.

const CHUNK_PATTERN =
  /dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk|loading css chunk|unable to preload/i;
const NETWORK_PATTERN =
  /failed to fetch|networkerror|load failed|network request failed|network connection was lost|fetch failed|the internet connection appears to be offline/i;
// Words that only a programmer would write: a message like this never goes on screen.
const TECHNICAL_PATTERN =
  /undefined|\bnull\b|\bnan\b|cannot read|is not a function|is not defined|is not iterable|unexpected token|unexpected end|not valid json|syntaxerror|\[object|<\/?html|<!doctype|typeerror|referenceerror|econn|aborterror|the user aborted|stack trace/i;

export const NETWORK_MESSAGE = "Could not reach the server. Check your internet connection and try again.";
export const SCREEN_MESSAGE = "This screen could not be loaded. Check your internet connection and try again.";
export const UNEXPECTED_MESSAGE = "Something unexpected happened. Please try again.";

const textOf = (error) => (typeof error === "string" ? error : error?.message || "");

/** The code of a screen could not be downloaded: no connection, or the site was updated while the tab stayed open. */
export function isChunkLoadError(error) {
  return CHUNK_PATTERN.test(textOf(error)) || error?.name === "ChunkLoadError";
}

/** The request never reached the server (or the answer never came back). */
export function isNetworkError(error) {
  return NETWORK_PATTERN.test(textOf(error));
}

/**
 * The sentence to show for a failure.
 * `ownMessage` (default true) allows the text of an ordinary Error that this app wrote itself, for example the
 * sentence the server sent back. It is switched off for crashes while drawing a screen, whose text is for programmers.
 */
export function friendlyMessage(error, fallback = UNEXPECTED_MESSAGE, { ownMessage = true } = {}) {
  if (isChunkLoadError(error)) return SCREEN_MESSAGE;
  if (isNetworkError(error)) return NETWORK_MESSAGE;
  const text = textOf(error).trim();
  const plainError = typeof error === "string" || error?.name === "Error";
  if (ownMessage && plainError && text && text.length <= 300 && !TECHNICAL_PATTERN.test(text)) return text;
  return fallback;
}

const RELOAD_FLAG = "owf_screen_reload";

/**
 * After the site is updated, a tab that was opened earlier asks for screen files that no longer exist. One automatic
 * reload fetches the new version (the sign-in and the open screen are kept in the tab, so the person stays where they
 * were). It happens at most once a minute: if the files are still missing, the person gets a message instead of a loop.
 * Returns true when it started a reload.
 */
export function reloadOnceForNewVersion({
  storage = typeof sessionStorage === "undefined" ? null : sessionStorage,
  now = Date.now(),
  reload = () => window.location.reload(),
  withinMs = 60_000,
} = {}) {
  try {
    const last = Number(storage?.getItem(RELOAD_FLAG)) || 0;
    if (last && now - last < withinMs) return false;
    storage?.setItem(RELOAD_FLAG, String(now));
  } catch {
    return false; // no storage: do not risk reloading in a loop
  }
  reload();
  return true;
}
