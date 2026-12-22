import { Router } from "express";
import { recruiterProfileSchema } from "@tpo/shared";
import { requireAuth } from "../../middleware/auth.js";
import { blockDemo } from "../../middleware/demo.js";
import { validateBody } from "../../middleware/validate.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { getProfileHandler, upsertProfileHandler } from "./recruiters.controller.js";

export const recruitersRouter = Router();

recruitersRouter.use(requireAuth);

recruitersRouter.get("/:id/profile", asyncHandler(getProfileHandler));
recruitersRouter.patch(
  "/:id/profile",
  blockDemo("Demo profiles can't be changed"),
  validateBody(recruiterProfileSchema),
  asyncHandler(upsertProfileHandler),
);
