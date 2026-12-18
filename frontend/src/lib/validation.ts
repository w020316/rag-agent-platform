/**
 * 用户名白名单校验（v2.8.0 / P2-11）：
 * 与后端 AuthController.USERNAME_REGEX 保持一致，禁止 `<script>`、空格等特殊字符。
 */
export const USERNAME_PATTERN = /^[A-Za-z0-9_\u4e00-\u9fa5.-]{2,32}$/;

export function usernameError(value: string): string | null {
  const trimmed = (value ?? "").trim();
  if (trimmed.length < 2) return "用户名至少需要 2 个字符";
  if (!USERNAME_PATTERN.test(trimmed)) {
    return "用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符），不能包含空格或特殊字符";
  }
  return null;
}
