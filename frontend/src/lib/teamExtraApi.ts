import { request } from "./api";
import type { TenantMember } from "./api";

export interface TenantMemberWithProfile extends TenantMember {
  department?: string | null;
  note?: string | null;
}

export interface TenantInviteHistoryItem {
  id: number;
  email?: string | null;
  code?: string | null;
  role?: string;
  department?: string | null;
  note?: string | null;
  status: "PENDING" | "USED" | "REVOKED" | "EXPIRED" | string;
  createdAt?: string | null;
  expiresAt?: string | null;
  usedAt?: string | null;
}

export function updateTenantMemberProfile(
  userId: number,
  body: { department?: string | null; note?: string | null }
): Promise<TenantMemberWithProfile> {
  return request<TenantMemberWithProfile>(`/api/tenant/members/${userId}/profile`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function fetchTenantInviteHistory(): Promise<TenantInviteHistoryItem[]> {
  return request<TenantInviteHistoryItem[]>("/api/tenant/invites/history");
}
