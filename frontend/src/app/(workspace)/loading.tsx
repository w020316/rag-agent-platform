export default function WorkspaceLoading() {
  return (
    <div className="flex-1 flex items-center justify-center p-8 text-zinc-400">
      <div className="flex items-center gap-3 text-sm">
        <span className="w-4 h-4 rounded-full border-2 border-zinc-600 border-t-zinc-200 animate-spin" />
        <span>正在加载工作区...</span>
      </div>
    </div>
  );
}
