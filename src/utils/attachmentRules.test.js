import test from "node:test";
import assert from "node:assert/strict";
import { BLOCKED_EXTENSIONS, MAX_TOTAL_BYTES, checkPickedFile, extensionOf, fileBadge } from "./attachmentRules.js";

const MB = 1024 * 1024;

test("extensions and badges", () => {
  assert.equal(extensionOf("Report.FINAL.PDF"), "pdf");
  assert.equal(extensionOf("noextension"), "");
  assert.equal(extensionOf(".hidden"), "");
  assert.equal(fileBadge("docs.zip"), "ZIP");
  assert.equal(fileBadge("README"), "FILE");
});

test("ordinary files pass, including zips and unknown types", () => {
  for (const name of ["form.pdf", "Q3 numbers.xlsx", "photos.zip", "backup.7z", "notes.xyz", "README"]) {
    assert.equal(checkPickedFile({ name, size: 1000 }), "", name);
  }
});

test("programs, scripts, web pages and macro files are refused, even with a double extension", () => {
  for (const name of ["setup.exe", "run.BAT", "invoice.pdf.exe", "page.html", "logo.svg", "macro.xlsm", "x.ps1"]) {
    assert.match(checkPickedFile({ name, size: 1000 }), /cannot be attached/, name);
  }
  assert.ok(BLOCKED_EXTENSIONS.has("exe") && !BLOCKED_EXTENSIONS.has("zip") && !BLOCKED_EXTENSIONS.has("pdf"));
});

test("size and count limits give a plain message", () => {
  assert.equal(MAX_TOTAL_BYTES, 3 * MB);
  assert.match(checkPickedFile({ name: "a.pdf", size: 0 }), /empty/);
  assert.match(checkPickedFile({ name: "a.zip", size: 3 * MB + 1 }), /over 3 MB/);
  assert.match(checkPickedFile({ name: "a.zip", size: 2 * MB }, { total: 2 * MB }), /3 MB per message/);
  assert.equal(checkPickedFile({ name: "a.zip", size: 1 * MB }, { total: 2 * MB }), "");
  assert.match(checkPickedFile({ name: "a.pdf", size: 10 }, { count: 3, maxFiles: 3 }), /up to 3 files/);
});
