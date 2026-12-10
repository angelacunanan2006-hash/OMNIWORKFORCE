import { vi } from "vitest";

/** A fake fetch answer that looks enough like a real Response for the screens. */
export function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    blob: async () => new Blob(["file-bytes"]),
  };
}

/**
 * Replaces fetch with a router: handler(url, options) returns a body (or a {status, body} pair).
 * Returns the mock so a test can look at every call that was made.
 */
export function mockFetch(handler) {
  const fake = vi.fn(async (url, options = {}) => {
    const result = await handler(String(url), options);
    if (result && typeof result === "object" && "status" in result && "body" in result) {
      return jsonResponse(result.body, result.status);
    }
    return jsonResponse(result ?? {});
  });
  vi.stubGlobal("fetch", fake);
  return fake;
}

export function makeFile(name, contents = "x", type = "") {
  return new File([contents], name, { type });
}

export function makeFileOfSize(name, bytes, type = "application/octet-stream") {
  return new File([new Uint8Array(bytes)], name, { type });
}
