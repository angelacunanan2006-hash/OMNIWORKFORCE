import express from "express";
import { requireAuth } from "../middleware/auth.middleware.js";
import * as aiAgentController from "../controllers/aiAgent.controller.js";

const router = express.Router();

router.get("/capabilities", requireAuth, aiAgentController.getCapabilities);
router.post("/chat", requireAuth, aiAgentController.chat);
router.post("/chat/stream", requireAuth, aiAgentController.chatStream);
router.post("/approve", requireAuth, aiAgentController.decideApproval);

// Writes a draft subject and message for the email window. Never sends anything.
router.post("/email-draft", requireAuth, aiAgentController.draftEmailText);

// Chat history: a person only ever sees, opens or deletes their own conversations.
router.get("/conversations", requireAuth, aiAgentController.listHistory);
router.delete("/conversations", requireAuth, aiAgentController.removeAllHistory);
router.get("/conversations/:id", requireAuth, aiAgentController.openHistory);
router.delete("/conversations/:id", requireAuth, aiAgentController.removeHistory);

export default router;
