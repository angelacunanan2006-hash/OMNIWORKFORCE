import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// jsdom does not implement a few browser features the screens touch.
if (!window.matchMedia) {
  window.matchMedia = (query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
}
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
window.ResizeObserver ||= NoopObserver;
window.IntersectionObserver ||= NoopObserver;
window.scrollTo = () => {};
Element.prototype.scrollIntoView ||= () => {};

let objectUrlCount = 0;
URL.createObjectURL = () => `blob:test-${++objectUrlCount}`;
URL.revokeObjectURL = () => {};

afterEach(() => {
  cleanup();
});
