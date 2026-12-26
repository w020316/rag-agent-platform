import { request } from "./api";
import type { ApiKeyItem } from "./api";

/** 扩展 Key 字段：累计调用次数与月度配额（后端新增可选字段） */
export type ApiKeyWithMetrics = ApiKeyItem & {
  callCount?: number | null;
  monthlyQuota?: number | null;
};

export interface UpdateApiKeyPayload {
  name?: string;
  scopes?: string[];
  /** ISO-8601 LocalDateTime（不带时区后缀，UTC）；null 表示永不过期 */
  expiresAt?: string | null;
  /** 月度配额，null 表示不限 */
  monthlyQuota?: number | null;
}

export function updateApiKey(id: number, body: UpdateApiKeyPayload): Promise<ApiKeyWithMetrics> {
  return request<ApiKeyWithMetrics>(`/api/keys/${id}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export interface ChangePasswordResult {
  revokedOtherSessions?: number;
  [key: string]: unknown;
}

/** 修改密码并读取被注销的其他设备会话数（PUT /api/auth/password） */
export function changePasswordWithSessions(
  oldPassword: string,
  newPassword: string
): Promise<ChangePasswordResult | null> {
  return request<ChangePasswordResult | null>("/api/auth/password", {
    method: "PUT",
    body: JSON.stringify({ oldPassword, newPassword }),
  });
}

export interface AdminCreateUserPayload {
  username: string;
  password: string;
  email?: string;
  role?: string;
  tenantId?: number;
}

export function createAdminUser(body: AdminCreateUserPayload): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>("/api/admin/users", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface BatchImportUserItem {
  username: string;
  password: string;
  email?: string;
  role?: string;
}

export interface BatchImportFailure {
  username: string;
  reason: string;
}

export interface BatchImportUsersResult {
  created: number;
  failed: BatchImportFailure[];
}

export function batchImportAdminUsers(users: BatchImportUserItem[]): Promise<BatchImportUsersResult> {
  return request<BatchImportUsersResult>("/api/admin/users/batch-import", {
    method: "POST",
    body: JSON.stringify({ users }),
  });
}

export type AdminUserDetail = Record<string, unknown> & {
  user?: Record<string, unknown>;
  stats?: Record<string, unknown> | null;
};

export function getAdminUserDetail(id: number): Promise<AdminUserDetail> {
  return request<AdminUserDetail>(`/api/admin/users/${id}`);
}
