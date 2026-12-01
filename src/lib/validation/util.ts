import type { ZodError } from "zod";
import type { FieldErrors } from "@/lib/errors";

/** Flatten Zod issues to { "path.to.field": "first message" }. */
export function zodFieldErrors(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
