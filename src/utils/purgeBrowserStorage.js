/**
 * Removes everything this app keeps in the browser (AI chat history, starred-email
 * markers). All of it is prefixed "owf_". Called on logout so the next person on a shared
 * computer cannot read the previous user's data from DevTools > Application > Storage.
 *
 * Stores are injectable so the logic can be tested without a browser.
 */
export const APP_STORAGE_PREFIX = "owf_";

export function purgeBrowserStorage(stores) {
  const targets =
    stores ||
    (typeof window !== "undefined" ? [window.sessionStorage, window.localStorage] : []);
  let removed = 0;
  for (const store of targets) {
    try {
      const keys = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && key.startsWith(APP_STORAGE_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => store.removeItem(key));
      removed += keys.length;
    } catch {
      // Storage can be unavailable (private mode); nothing to clean in that case.
    }
  }
  return removed;
}
