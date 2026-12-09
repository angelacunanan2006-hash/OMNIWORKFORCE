import { Router } from "express";
import * as humanAgentController from "../controllers/humanAgent.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";

const router = Router();

router.get("/overview", requireAuth, humanAgentController.getOverview);
router.patch("/availability", requireAuth, humanAgentController.updateAvailability);
router.post("/tickets", requireAuth, humanAgentController.createTicket);
router.get("/tickets/:id/messages", requireAuth, humanAgentController.listTicketMessages);
router.post("/tickets/:id/messages", requireAuth, humanAgentController.postTicketMessage);
router.patch("/tickets/:id/claim", requireAuth, humanAgentController.claimTicket);
router.patch("/tickets/:id/transfer", requireAuth, humanAgentController.transferTicket);
router.patch("/tickets/:id/status", requireAuth, humanAgentController.updateTicketStatus);

export default router;
