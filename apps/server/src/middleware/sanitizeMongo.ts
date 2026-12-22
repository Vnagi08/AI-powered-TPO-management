import type { NextFunction, Request, Response } from "express";

const isUnsafeKey = (key: string): boolean => key.startsWith("$") || key.includes(".");

/** Recursively deletes keys MongoDB could read as an operator ("$gt") or a nested path ("a.b"). */
export function stripUnsafeKeys(value: unknown): void {
  if (typeof value !== "object" || value === null) return;
  if (Array.isArray(value)) {
    value.forEach(stripUnsafeKeys);
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (isUnsafeKey(key)) delete obj[key];
    else stripUnsafeKeys(obj[key]);
  }
}

/**
 * Replaces express-mongo-sanitize, which assigns to req.query and so throws on Express 5,
 * where req.query is a getter that re-parses the URL on every read. The sanitized copy is
 * defined on the request itself so handlers see it instead. req.params needs no handling:
 * its keys come from our own route definitions, and its values are plain strings.
 */
export function sanitizeMongo(req: Request, _res: Response, next: NextFunction): void {
  stripUnsafeKeys(req.body);

  const query = req.query;
  stripUnsafeKeys(query);
  Object.defineProperty(req, "query", { value: query, writable: true, configurable: true, enumerable: true });

  next();
}
