import { z } from "zod";

// Form validation mirrors the API's own rules so users see errors before a round trip.
export const loginSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export const registerSchema = z
  .object({
    display_name: z.string().trim().min(1, "Enter your name").max(120),
    email: z.email("Enter a valid email address"),
    password: z.string().min(10, "Use at least 10 characters").max(128),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export const workspaceSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120),
  description: z.string().trim().max(1000).default(""),
});

export const collectionSchema = workspaceSchema;

export const memberSchema = z.object({
  email: z.email("Enter a valid email address"),
  role: z.enum(["member", "admin"]),
});

export const ALLOWED_EXTENSIONS = [".pdf", ".txt", ".md", ".markdown"] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Client-side pre-check; the API re-validates type, magic bytes, encoding and size. */
export function checkFile(file: File): string | null {
  const name = file.name.toLowerCase();
  if (!ALLOWED_EXTENSIONS.some((e) => name.endsWith(e))) return "Only PDF, TXT and Markdown files are supported";
  if (file.size === 0) return "The file is empty";
  if (file.size > MAX_UPLOAD_BYTES) return "Files must be 10 MB or smaller";
  return null;
}

export type FieldErrors = Record<string, string>;

/** Parse with zod and flatten issues to { field: firstMessage }. */
export function validate<T>(schema: z.ZodType<T>, data: unknown): { ok: true; data: T } | { ok: false; errors: FieldErrors } {
  const r = schema.safeParse(data);
  if (r.success) return { ok: true, data: r.data };
  const errors: FieldErrors = {};
  for (const issue of r.error.issues) {
    const key = String(issue.path[0] ?? "form");
    errors[key] ??= issue.message;
  }
  return { ok: false, errors };
}
