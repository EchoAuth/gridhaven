import { ApiError } from "../api/client";

/** Upload and edit failures as the sentence the person should read. */
export function mediaErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 413) return "File is larger than the server limit";
    if (e.status === 415) return "Only PNG, JPEG, WebP or PDF files";
    if (e.status === 422) return "File is empty";
    return typeof e.detail === "string" && e.detail ? e.detail : e.message;
  }
  return e instanceof Error && e.message ? e.message : "Request failed";
}
