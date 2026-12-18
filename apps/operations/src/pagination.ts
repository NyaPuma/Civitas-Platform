import { z } from "zod";
import { BadRequestError } from "@civitas/service-kit";

const cursorSchema = z.object({
  createdAt: z.string().datetime(),
  id: z.string().uuid(),
});

export type PageCursor = z.infer<typeof cursorSchema>;

export function encodeCursor(value: PageCursor): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function decodeCursor(raw: string): PageCursor {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return cursorSchema.parse(parsed);
  } catch {
    throw new BadRequestError("Invalid pagination cursor");
  }
}
