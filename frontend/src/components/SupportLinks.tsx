"use client";

import React from "react";
import { SUPPORT_EMAIL, FEEDBACK_ISSUES_URL, SUPPORT_EMAIL_FALLBACK } from "../lib/support";

/** 统一官方支持/反馈渠道：配置了真实邮箱则优先展示 mailto，未配置时如实给出友好替代渠道，绝不虚构邮箱 */
export function SupportLinks({ isEn = false, compact = false }: { isEn?: boolean; compact?: boolean }) {
  const textCls = "text-xs leading-relaxed space-y-1.5";
  return (
    <div className={textCls}>
      <ul className="list-disc list-inside space-y-1">
        {SUPPORT_EMAIL ? (
          <li>
            {isEn ? "Email support (maintainer, best-effort community support): " : "邮件支持（维护者渠道，社区尽力响应，非 7×24 企业热线）："}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-[#2563EB] hover:underline ml-1">
              {SUPPORT_EMAIL}
            </a>
          </li>
        ) : (
          <li className="text-slate-600 dark:text-slate-300">
            {isEn ? SUPPORT_EMAIL_FALLBACK.en : SUPPORT_EMAIL_FALLBACK.zh}
          </li>
        )}
        <li>
          {isEn ? "Online feedback (project GitHub Issues): " : "在线反馈（项目 GitHub Issues，开源社区渠道）："}
          <a
            href={FEEDBACK_ISSUES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#2563EB] hover:underline ml-1"
          >
            GitHub Issues
          </a>
        </li>
        {!SUPPORT_EMAIL && !compact && (
          <li className="text-slate-500 dark:text-slate-400">
            {isEn
              ? "You can also contact your team owner/administrator in Team page (workspace member management) for account or password help."
              : "账号或密码协助也可直接联系「团队成员」页的团队所有者/管理员处理。"}
          </li>
        )}
      </ul>
    </div>
  );
}
