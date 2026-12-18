import { z } from "zod";
import { ROLES } from "./roles.ts";

export const memberSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  role: z.enum(ROLES),
  status: z.enum(["active", "disabled"]),
  createdAt: z.string(),
});
export type Member = z.infer<typeof memberSchema>;

export const listMembersResponseSchema = z.object({
  items: z.array(memberSchema),
});
export type ListMembersResponse = z.infer<typeof listMembersResponseSchema>;

export const inviteMemberRequestSchema = z.object({
  email: z.string().trim().email().max(320),
  displayName: z.string().trim().min(1).max(120).optional(),
  role: z.enum(ROLES),
  // Required only when the account does not exist yet.
  password: z.string().min(12).max(200).optional(),
});
export type InviteMemberRequest = z.infer<typeof inviteMemberRequestSchema>;

export const updateMemberRoleRequestSchema = z.object({
  role: z.enum(ROLES),
});
export type UpdateMemberRoleRequest = z.infer<
  typeof updateMemberRoleRequestSchema
>;
