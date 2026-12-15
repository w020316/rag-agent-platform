"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function RegisterRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/login?mode=register");
  }, [router]);
  return (
    <div className="min-h-screen bg-[#090D16] text-slate-400 flex items-center justify-center text-sm">
      正在前往注册页...
    </div>
  );
}
