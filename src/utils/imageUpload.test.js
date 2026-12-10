import test from "node:test";
import assert from "node:assert/strict";
import { SHRINK_STEPS, MAX_UPLOAD_BYTES, dataUrlBytes, fitWithin, prepareAnnouncementImage } from "./imageUpload.js";

test("pictures are scaled down to fit, never up", () => {
  assert.deepEqual(fitWithin(4000, 3000, 1600), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(3000, 4000, 1600), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(800, 600, 1600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(10000, 1, 1600), { width: 1600, height: 1 });
  assert.deepEqual(fitWithin(0, 100, 1600), { width: 0, height: 0 });
  assert.deepEqual(fitWithin(NaN, 100, 1600), { width: 0, height: 0 });
});

test("the size of a data URL is read from its base64 text", () => {
  const bytes = Buffer.from("hello world!!"); // 13 bytes -> padded base64
  const url = `data:image/png;base64,${bytes.toString("base64")}`;
  assert.equal(dataUrlBytes(url), 13);
  assert.equal(dataUrlBytes("data:image/png;base64,"), 0);
  assert.equal(dataUrlBytes("nonsense"), 0);
  assert.equal(dataUrlBytes(undefined), 0);
});

test("every shrink step gets smaller, and the limit matches the server's 2 MB", () => {
  assert.equal(MAX_UPLOAD_BYTES, 2 * 1024 * 1024);
  for (let i = 1; i < SHRINK_STEPS.length; i += 1) {
    assert.ok(SHRINK_STEPS[i][0] < SHRINK_STEPS[i - 1][0]);
    assert.ok(SHRINK_STEPS[i][1] < SHRINK_STEPS[i - 1][1]);
  }
});

test("wrong or oversized files are refused with a plain message", async () => {
  await assert.rejects(prepareAnnouncementImage({ type: "image/svg+xml", size: 100 }), /PNG, JPG, WEBP, or GIF/);
  await assert.rejects(prepareAnnouncementImage({ type: "application/pdf", size: 100 }), /PNG, JPG, WEBP, or GIF/);
  await assert.rejects(prepareAnnouncementImage(undefined), /PNG, JPG, WEBP, or GIF/);
  await assert.rejects(prepareAnnouncementImage({ type: "image/png", size: 16 * 1024 * 1024 }), /over 15 MB/);
});
