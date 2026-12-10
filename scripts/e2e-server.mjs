/**
 * Starts the real OmniWorkforce server for the browser tests (npm run test:e2e).
 *
 *   node --import tsx --experimental-test-module-mocks scripts/e2e-server.mjs
 *
 * It serves the built site (run `npm run build` first) with the built-in temporary demo database,
 * so every run starts from the same fresh demo data and nothing outside this computer is touched.
 *
 * ONE thing is replaced, exactly as in the server tests (backend/integration/*.test.js): the
 * "I am human" puzzle, because a test robot cannot and should not solve it. Everything else, the
 * sign-in rules, access control, email, files, is the real code.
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

process.env.NODE_ENV = "production"; // serve the built site in dist/, like the live one does
process.env.PORT ||= "4173";
await import("../server.ts");
