"use client";

import React from "react";
import { SUPPORT_EMAIL, FEEDBACK_ISSUES_URL } from "../lib/support";

/** 统一官方支持/反馈渠道：优先真实配置的邮箱 + GitHub Issues + 站内管理员通道，不展示未注册域名邮箱 */
export function SupportLinks({ isEn = false, compact = false }: { isEn?: boolean; compact?: boolean }) {
  const textCls = "text-xs leading-relaxed space-y-1.5";
  return (
    <div className={textCls}>
      <ul className="list-disc list-inside space-y-1">
        {SUPPORT_EMAIL && (
          <li>
            {isEn ? "Email support: " : "邮件支持："}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-[#2563EB] hover:underline ml-1">
              {SUPPORT_EMAIL}
            </a>
          </li>
        )}
        <li>
          {isEn ? "Online feedback: " : "在线反馈："}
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
              ? "Dedicated support email is not configured for this deployment. You can also contact your team owner/administrator inside the workspace."
              : "当前部署未单独配置支持邮箱，你也可以直接联系站内团队所有者/管理员协助处理。"}
          </li>
        )}
      </ul>
    </div>
  );
}
