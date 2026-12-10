/**
 * Pictures and files on Main Board announcements and in Department Email, over HTTP.
 * Same stand-in for the human check (CAPTCHA) as the other integration tests.
 *
 * Run: node --experimental-test-module-mocks --test backend/integration/attachments.test.js
 */
import test, { after, before, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.JWT_SECRET = "integration-test-secret-0123456789abcdef";
delete process.env.JWT_SECRET_EPHEMERAL;
delete process.env.VERCEL;
delete process.env.GEMINI_API_KEY;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.ADMIN_INITIAL_PASSWORD;
delete process.env.STAFF_INITIAL_PASSWORD;
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;

const CAPTCHA_OK = "stand-in-captcha-token";
mock.module(new URL("../services/local-captcha.js", import.meta.url).href, {
  namedExports: {
    createCaptchaChallenge: () => ({ challengeId: "x" }),
    verifyCaptchaChallenge: () => ({ valid: false, error: "stand-in" }),
    consumeVerifiedCaptchaToken: (token) => token === CAPTCHA_OK,
  },
});

const app = (await import("../../api/index.js")).default;
const db = (await import("../config/db.js")).default;

let server;
let base;
let ipCounter = 10;
const freshIp = () => `10.3.0.${ipCounter++}`;

before(async () => {
  server = http.createServer(app).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/api/users/setup-status`);
});
after(() => server?.close());

async function raw(method, path, { token, body } = {}) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": freshIp(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function call(method, path, options) {
  const res = await raw(method, path, options);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
async function signIn(email) {
  const r = await call("POST", "/api/users/login", { body: { email, password: "test", captchaToken: CAPTCHA_OK } });
  assert.equal(r.status, 200, `${email}: ${JSON.stringify(r.body)}`);
  return r.body.token;
}

// ---- small real files ----
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const EMPTY_ZIP = Buffer.from([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]);
const zipOfSize = (n) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(n - 4, 7)]);
const CSV_ANSI = Buffer.from([...Buffer.from("name,city\nPe"), 0xf1, ...Buffer.from("a,Manila\n")]); // "Peña" in Windows-1252
const b64 = (buffer) => buffer.toString("base64");
const dataUrl = (mime, buffer) => `data:${mime};base64,${b64(buffer)}`;

test("an announcement keeps its picture and files, and the feed stays small", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const made = await call("POST", "/api/posts", {
    token: hr,
    body: {
      body: "Town hall on Friday: agenda and the sign-up sheet are attached.",
      image: dataUrl("image/png", PNG),
      attachments: [
        { name: "Town Hall Agenda.pdf", data: b64(PDF) },
        { name: "Signup materials.zip", data: b64(EMPTY_ZIP) },
      ],
    },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const post = made.body;
  assert.equal(post.image, `/api/posts/${post.id}/image`);
  assert.equal(post.attachments.length, 2);
  assert.deepEqual(post.attachments.map((f) => f.name), ["Town Hall Agenda.pdf", "Signup materials.zip"]);
  assert.ok(!JSON.stringify(post).includes("base64"));

  // everyone can read the feed; the list carries addresses, not the files themselves
  const agent = await signIn("employee@omniworkforce.ph");
  const feedRes = await raw("GET", "/api/posts", { token: agent });
  const feedText = await feedRes.text();
  assert.ok(feedText.length < 20_000, `feed is ${feedText.length} bytes`);
  assert.ok(!feedText.includes("data:image"));

  const pic = await raw("GET", post.image, { token: agent });
  assert.equal(pic.status, 200);
  assert.equal(pic.headers.get("content-type"), "image/png");
  assert.equal(pic.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await pic.arrayBuffer()), PNG);

  const pdf = await raw("GET", post.attachments[0].url, { token: agent });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition"), /^attachment; filename="Town Hall Agenda\.pdf"/);
  assert.equal(pdf.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), PDF);

  const zip = await raw("GET", post.attachments[1].url, { token: agent });
  assert.equal(zip.headers.get("content-type"), "application/zip");
  assert.deepEqual(Buffer.from(await zip.arrayBuffer()), EMPTY_ZIP);

  // not signed in, or a mismatched post id: nothing
  assert.equal((await raw("GET", post.image)).status, 401);
  assert.equal((await raw("GET", post.attachments[0].url)).status, 401);
  assert.equal((await raw("GET", `/api/posts/${Number(post.id) + 999}/attachments/${post.attachments[0].id}`, { token: agent })).status, 404);
  assert.equal((await raw("GET", `/api/posts/${post.id}/attachments/999999`, { token: agent })).status, 404);
  assert.equal((await raw("GET", `/api/posts/abc/image`, { token: agent })).status, 404);

  globalThis.__boardPost = post;
});

test("the older seeded photo keeps working and posts without files are unchanged", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  const feed = (await call("GET", "/api/posts", { token: agent })).body;
  assert.ok(feed.some((p) => p.image === "/assets/team_milestone_celebration.jpg"));
  const plain = feed.find((p) => !p.image);
  assert.deepEqual(plain.attachments, []);
});

test("unsafe or fake files are refused on announcements", async () => {
  const hr = await signIn("hr@omniworkforce.ph");
  const post = (extra) => call("POST", "/api/posts", { token: hr, body: { body: "Test", ...extra } });

  const svg = await post({ image: dataUrl("image/svg+xml", Buffer.from("<svg onload='x()'/>")) });
  assert.equal(svg.status, 400);
  const fakePng = await post({ image: dataUrl("image/png", Buffer.from("<html><script>alert(1)</script></html>")) });
  assert.equal(fakePng.status, 400);
  assert.match(fakePng.body.error, /real image/);

  for (const name of ["setup.exe", "run.bat", "page.html", "logo.svg", "macro.docm", "invoice.pdf.exe", "script.PS1"]) {
    const r = await post({ attachments: [{ name, data: b64(PDF) }] });
    assert.equal(r.status, 400, name);
  }
  const fakePdf = await post({ attachments: [{ name: "report.pdf", data: b64(Buffer.from("<html>not a pdf</html>")) }] });
  assert.equal(fakePdf.status, 400);
  assert.match(fakePdf.body.error, /not a real PDF/);
  const notBase64 = await post({ attachments: [{ name: "a.pdf", data: "%%%%" }] });
  assert.equal(notBase64.status, 400);
  const four = await post({ attachments: Array.from({ length: 4 }, (_, i) => ({ name: `f${i}.pdf`, data: b64(PDF) })) });
  assert.equal(four.status, 400);
  const badShape = await post({ attachments: "nope" });
  assert.equal(badShape.status, 400);
  const tooBig = await post({
    image: dataUrl("image/png", Buffer.concat([PNG, Buffer.alloc(1.5 * 1024 * 1024)])),
    attachments: [{ name: "big.zip", data: b64(zipOfSize(2 * 1024 * 1024)) }],
  });
  assert.equal(tooBig.status, 413);
});

test("only Admin, HR and Payroll can post; Admin removes a post with its files", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  const denied = await call("POST", "/api/posts", { token: agent, body: { body: "Hi", attachments: [{ name: "a.pdf", data: b64(PDF) }] } });
  assert.equal(denied.status, 403);

  const post = globalThis.__boardPost;
  const admin = await signIn("admin@omniworkforce.ph");
  const del = await raw("DELETE", `/api/posts/${post.id}`, { token: admin });
  assert.equal(del.status, 204);
  const left = await db.query("SELECT count(*)::int AS n FROM post_attachments WHERE post_id = $1", [post.id]);
  assert.equal(left.rows[0].n, 0);
});

test("email carries PDFs, ZIPs and other ordinary files, and only the right people can open them", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  const sent = await call("POST", "/api/emails", {
    token: agent,
    body: {
      recipient: "hr@omniworkforce.ph",
      recipient_role: "Recruiters & HR",
      subject: "Documents for my HMO enrolment",
      body: "Please find my forms attached.",
      attachments: [
        { name: "HMO form.pdf", mime_type: "application/pdf", dataUrl: dataUrl("application/pdf", PDF) },
        { name: "supporting-docs.zip", mime_type: "application/x-zip-compressed", dataUrl: dataUrl("application/x-zip-compressed", EMPTY_ZIP) },
        { name: "names.csv", mime_type: "", dataUrl: dataUrl("", CSV_ANSI) },
        { name: "notes.xyz", mime_type: "application/octet-stream", dataUrl: dataUrl("application/octet-stream", Buffer.from("anything at all")) },
      ],
    },
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.deepEqual(sent.body.attachments.map((a) => a.mime_type), ["application/pdf", "application/zip", "text/csv", "application/octet-stream"]);
  assert.ok(sent.body.attachments.every((a) => a.data === undefined));

  // the inbox list never carries file contents
  const hr = await signIn("hr@omniworkforce.ph");
  const inboxRes = await raw("GET", "/api/emails", { token: hr });
  const inboxText = await inboxRes.text();
  assert.ok(!inboxText.includes('"data"'));
  assert.ok(!inboxText.includes(b64(PDF)));
  const email = JSON.parse(inboxText).find((e) => e.subject === "Documents for my HMO enrolment");
  assert.equal(email.attachments.length, 4);
  assert.equal(email.attachments[0].name, "HMO form.pdf");

  const zip = email.attachments.find((a) => a.name === "supporting-docs.zip");
  const got = await raw("GET", `/api/emails/${email.id}/attachments/${zip.id}`, { token: hr });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "application/zip");
  assert.match(got.headers.get("content-disposition"), /^attachment;/);
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), EMPTY_ZIP);

  const csv = email.attachments.find((a) => a.name === "names.csv");
  const csvGot = await raw("GET", `/api/emails/${email.id}/attachments/${csv.id}`, { token: hr });
  assert.deepEqual(Buffer.from(await csvGot.arrayBuffer()), CSV_ANSI);

  // the sender can open their own sent copy; another department cannot
  assert.equal((await raw("GET", `/api/emails/${email.id}/attachments/${zip.id}`, { token: agent })).status, 200);
  const payroll = await signIn("payroll@omniworkforce.ph");
  assert.equal((await raw("GET", `/api/emails/${email.id}/attachments/${zip.id}`, { token: payroll })).status, 404);
  assert.equal((await raw("GET", `/api/emails/${email.id}/attachments/${zip.id}`)).status, 401);
});

test("email refuses programs and scripts, fake files, and oversized messages", async () => {
  const agent = await signIn("employee@omniworkforce.ph");
  const send = (attachments) =>
    call("POST", "/api/emails", {
      token: agent,
      body: { recipient: "hr@omniworkforce.ph", recipient_role: "Recruiters & HR", subject: "s", body: "b", attachments },
    });

  for (const name of ["tool.exe", "invoice.pdf.exe", "start.bat", "x.js", "page.html", "macro.xlsm"]) {
    const r = await send([{ name, dataUrl: dataUrl("application/octet-stream", Buffer.from("MZ")) }]);
    assert.equal(r.status, 400, name);
  }
  const fake = await send([{ name: "report.pdf", dataUrl: dataUrl("application/pdf", Buffer.from("MZ not a pdf")) }]);
  assert.equal(fake.status, 400);
  const fakeZip = await send([{ name: "a.zip", dataUrl: dataUrl("application/zip", Buffer.from("just text")) }]);
  assert.equal(fakeZip.status, 400);
  const six = await send(Array.from({ length: 6 }, (_, i) => ({ name: `f${i}.pdf`, dataUrl: dataUrl("application/pdf", PDF) })));
  assert.equal(six.status, 400);
  const empty = await send([{ name: "empty.pdf", dataUrl: dataUrl("application/pdf", Buffer.alloc(0)) }]);
  assert.equal(empty.status, 400);
  const tooMuch = await send([
    { name: "a.zip", dataUrl: dataUrl("application/zip", zipOfSize(2 * 1024 * 1024)) },
    { name: "b.zip", dataUrl: dataUrl("application/zip", zipOfSize(2 * 1024 * 1024)) },
  ]);
  assert.equal(tooMuch.status, 413);
  const fine = await send([{ name: "a.zip", dataUrl: dataUrl("application/zip", zipOfSize(2.9 * 1024 * 1024 | 0)) }]);
  assert.equal(fine.status, 201, JSON.stringify(fine.body));
});
