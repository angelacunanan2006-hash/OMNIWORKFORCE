import { createElement, lazy } from "react";
import { isChunkLoadError, reloadOnceForNewVersion } from "./loadFailure";

// A screen is downloaded the first time someone opens it. React remembers a failed download for good, so a plain
// React.lazy screen could never be tried again after a dropped connection. These screens can: `retryFailedScreens()`
// makes every screen that failed fetch its files again the next time it is drawn.
const failed = new Set();

export function lazyScreen(loader, exportName) {
  const load = () =>
    loader()
      .then((module) => ({ default: exportName ? module[exportName] : module.default }))
      .catch((error) => {
        // The site was updated while this tab was open: fetch the new version once, then try again from scratch.
        // Not while the device is offline: reloading would only swap the app for the browser's own "no internet" page.
        const online = typeof navigator === "undefined" || navigator.onLine !== false;
        if (isChunkLoadError(error) && online && reloadOnceForNewVersion()) return new Promise(() => {});
        failed.add(retry);
        throw error;
      });
  let Inner = lazy(load);
  const retry = () => {
    Inner = lazy(load);
  };
  const Screen = (props) => createElement(Inner, props);
  return Screen;
}

export function retryFailedScreens() {
  failed.forEach((retry) => retry());
  failed.clear();
}
