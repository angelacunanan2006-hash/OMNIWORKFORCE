/**
 * Starts the real OmniWorkforce server for the browser tests (npm run test:e2e).
 *
 *   node --import tsx --experimental-test-module-mocks scripts/e2e-server.mjs
 *
 * It serves the built site (run `npm run build` first) with the built-in temporary demo database,
 * so every run starts from the same fresh demo data and nothing outside this computer is touched.
 *
 * TWO things are replaced. First, as in the server tests (backend/integration/*.test.js), the
 * "I am human" puzzle, because a test robot cannot and should not solve it. Second, Google's Gemini
 * service: the real Google software library still runs and still sends real HTTP requests, but they
 * go to a small pretend service on this computer (scripts/fake-gemini.mjs) instead of to Google.
 * Everything else, the sign-in rules, access control, email, files, chat saving, is the real code.
 *
 * Never use this file to run a public site: it accepts any answer to the human check.
 */
import { mock } from "node:test";

const STAND_IN_TOKEN = "e2e-stand-in-human-check";

mock.module(new URL("../backend/services/local-captcha.js", import.meta.url).href, {
  namedExports: {
    createCaptchaChallenge: () => ({
      challengeId: "e2e",
      salt: "e2e",
      difficulty: 1,
      prompt: "Test run: pick any icon",
      options: [
        { id: "shield", label: "Shield" },
        { id: "lock", label: "Lock" },
      ],
    }),
    verifyCaptchaChallenge: () => ({ valid: true, token: STAND_IN_TOKEN }),
    consumeVerifiedCaptchaToken: (token) => token === STAND_IN_TOKEN,
  },
});

if (process.env.VERCEL || process.env.DATABASE_URL) {
  console.error("Refusing to start: the browser-test server must only run with the temporary demo database.");
  process.exit(1);
}

// The AI assistant's answers come from the pretend service. The key is a fixed fake one, never a real key.
const { startFakeGemini, FAKE_GEMINI_KEY } = await import("./fake-gemini.mjs");
const fakeGemini = await startFakeGemini();
process.env.GEMINI_API_KEY = FAKE_GEMINI_KEY;
process.env.GOOGLE_GEMINI_BASE_URL = fakeGemini.url;

process.env.NODE_ENV = "production"; // serve the built site in dist/, like the live one does
process.env.PORT ||= "4173";
await import("../server.ts");
