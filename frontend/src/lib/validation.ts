/**
 * 用户名白名单校验（v2.8.0 / P2-11）：
 * 与后端 AuthController.USERNAME_REGEX 保持一致，禁止 `<script>`、空格等特殊字符。
 */
export const USERNAME_PATTERN = /^[A-Za-z0-9_\u4e00-\u9fa5.-]{2,32}$/;

/** 与后端 AuthRules 一致：6~128 位且同时包含字母与数字 */
export const PASSWORD_RULE_MESSAGE = "密码需为 6~128 个字符，且同时包含字母和数字";

export function passwordStrengthError(pwd: string): string | null {
  if (!pwd || pwd.length < 6 || pwd.length > 128) return PASSWORD_RULE_MESSAGE;
  if (!/[a-zA-Z]/.test(pwd) || !/\d/.test(pwd)) return PASSWORD_RULE_MESSAGE;
  return null;
}

export function usernameError(value: string): string | null {
  const trimmed = (value ?? "").trim();
  if (trimmed.length < 2) return "用户名至少需要 2 个字符";
  if (!USERNAME_PATTERN.test(trimmed)) {
    return "用户名仅支持中英文、数字、下划线、点与短横线（2-32 个字符），不能包含空格或特殊字符";
  }
  return null;
}
