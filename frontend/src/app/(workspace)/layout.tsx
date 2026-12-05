"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "../../components/Sidebar";
import { useWorkspaceStore } from "../../stores/useWorkspaceStore";

export default function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { darkMode, setUsername, loadKnowledgeBases, loadConversations, logout, toastMessage, clearToast } =
    useWorkspaceStore();

  useEffect(() => {
    const savedUser = localStorage.getItem("nexusrag_user");
    const savedToken = localStorage.getItem("nexusrag_token");
    if (savedUser && savedToken) {
      setUsername(savedUser);
      loadKnowledgeBases();
      loadConversations();
    } else {
      router.replace("/login");
    }

    const onUnauthorized = () => {
      logout();
      router.replace("/login");
    };
    window.addEventListener("nexusrag:unauthorized", onUnauthorized);
    return () => window.removeEventListener("nexusrag:unauthorized", onUnauthorized);
  }, [router, setUsername, loadKnowledgeBases, loadConversations, logout]);

  const themeBg = darkMode ? "bg-zinc-950 text-zinc-100" : "bg-zinc-50 text-zinc-900";

  return (
    <div className={`min-h-screen flex transition-colors duration-200 ${themeBg}`}>
      <Sidebar />
      <main className="flex-1 flex flex-col min-w-0">{children}</main>
      {toastMessage && (
        <div
          role="alert"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-medium shadow-lg"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={clearToast}
            className="text-white/80 hover:text-white"
            aria-label="关闭提示"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
