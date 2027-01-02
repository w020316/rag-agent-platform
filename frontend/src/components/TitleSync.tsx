"use client";

import { useEffect } from "react";
import { loadStoredLanguage, useWorkspaceStore } from "../stores/useWorkspaceStore";

const TITLES: Record<string, string> = {
  zh: "NexusRAG — 企业级智能知识库与 Agent 问答平台",
  en: "NexusRAG — Enterprise Knowledge Base & Agent Q&A Platform",
};

/**
 * P2-09：站点标题随语言偏好切换。
 * Next.js 静态导出下 metadata.title 是固定中文；本组件在客户端按当前语言同步 document.title。
 */
export function TitleSync() {
  const { language, setLanguage } = useWorkspaceStore();

  useEffect(() => {
    setLanguage(loadStoredLanguage());
  }, [setLanguage]);

  useEffect(() => {
    document.title = TITLES[language] ?? TITLES.zh;
  }, [language]);

  return null;
}
