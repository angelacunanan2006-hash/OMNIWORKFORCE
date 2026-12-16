/**
 * A pretend Gemini service for the browser tests (npm run test:e2e). It is NOT a mock of the Google
 * software library: the real library (@google/genai) runs inside the OmniWorkforce server and sends real
 * HTTP requests, which land here instead of at Google. So these tests exercise everything except
 * Google's own model: how the request is built (key header, files as base64 or labelled text), how the
 * streamed answer is read, how it reaches the browser, and how the chat is saved.
 *
 * The "model" is a fixed script: it answers with the question it was asked and describes each file it
 * received (for a text file it quotes the first words, so a test can see the file really arrived).
 * It never asks for a tool, so nothing in the app is ever changed by it.
 *
 * Only scripts/e2e-server.mjs starts this, and that script refuses to run next to a real database.
 */
import http from "node:http";

export const FAKE_GEMINI_KEY = "e2e-stand-in-key-not-a-real-key";

const clip = (text, max) => {
  const flat = String(text || "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
};

/** What the pretend model says, from the request the real library sent. */
export function answerFor(body) {
  const contents = Array.isArray(body?.contents) ? body.contents : [];
  const lastUser = [...contents].reverse().find((item) => item?.role === "user") || { parts: [] };
  const parts = Array.isArray(lastUser.parts) ? lastUser.parts : [];

  const question = parts.find((part) => typeof part.text === "string" && !part.text.startsWith("[The signed-in person attached"));

  // "Draft with AI" in the email window asks for JSON with a subject and a message.
  const note = String(question?.text || "").match(/What the person wants to say: ([^\n]*)/);
  if (note) {
    const current = String(question.text).match(/The person's current draft:\n<<<DATA\nSubject: ([^\n]*)/);
    return JSON.stringify({
      subject: (current && current[1].trim()) || "Stand-in subject",
      body: `Hi,\n\nStand-in draft. You asked: "${clip(note[1], 80)}".\n\nRegards,`,
    });
  }

  const lines = [`Stand-in answer. You asked: "${clip(question?.text, 90)}".`];

  for (const part of parts) {
    if (typeof part.text === "string") {
      const named = part.text.match(/^\[The signed-in person attached the text file "([^"]+)"/);
      if (named) {
        const fileText = (part.text.split('"""\n')[1] || "").split('\n"""')[0];
        lines.push(`I read the text file ${named[1]}. It starts with: "${clip(fileText, 60)}". It has ${fileText.length} characters in total.`);
      }
    } else if (part.inlineData) {
      const bytes = Buffer.from(part.inlineData.data || "", "base64").length;
      lines.push(`I received a ${part.inlineData.mimeType} file of ${bytes} bytes.`);
    }
  }
  if (body?.systemInstruction) lines.push("The safety rules were sent with the question.");
  return lines.join(" ");
}

function chunk(text, final) {
  return {
    candidates: [{ content: { role: "model", parts: [{ text }] }, index: 0, ...(final ? { finishReason: "STOP" } : {}) }],
    ...(final ? { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 } } : {}),
  };
}

export async function startFakeGemini() {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (piece) => chunks.push(piece));
    req.on("end", () => {
      const reject = (status, message) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: status, message, status: "INVALID_ARGUMENT" } }));
      };
      if (req.method !== "POST") return reject(405, "POST only");
      // Google refuses a request that carries no key; so does the pretend service.
      if (req.headers["x-goog-api-key"] !== FAKE_GEMINI_KEY) return reject(400, "API key not valid.");

      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return reject(400, "The request body is not JSON.");
      }
      const answer = answerFor(body);

      if (/:streamGenerateContent/.test(req.url)) {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
        const middle = Math.ceil(answer.length / 2);
        res.write(`data: ${JSON.stringify(chunk(answer.slice(0, middle), false))}\r\n\r\n`);
        res.write(`data: ${JSON.stringify(chunk(answer.slice(middle), true))}\r\n\r\n`);
        return res.end();
      }
      if (/:generateContent/.test(req.url)) {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify(chunk(answer, true)));
      }
      return reject(404, "Not found");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
