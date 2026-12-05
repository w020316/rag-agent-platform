export default function HomePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-6">
      <div className="max-w-2xl w-full space-y-6 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-xs text-zinc-400">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>NexusRAG · 初始质量基线已建立</span>
        </div>
        <h1 className="text-4xl font-semibold tracking-tight text-white">
          企业级智能知识库与 Agent 问答平台
        </h1>
        <p className="text-zinc-400 text-base leading-relaxed">
          Spring Boot 3 + Spring AI + Supabase (pgvector) + Next.js 15
        </p>
      </div>
    </main>
  );
}
