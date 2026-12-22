import type { NextFunction, Request, RequestHandler, Response } from "express";

// Forwards rejected promises to errorHandler.ts. Express 5 also does this itself; the
// wrapper stays because it types handlers as returning Promise<void>.
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
