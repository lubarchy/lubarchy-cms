"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useStudio } from "./studio-context";

export function StudioHome() {
  const router = useRouter();
  const { loading, tenants } = useStudio();

  useEffect(() => {
    if (!loading && tenants.length > 0 && tenants[0]) {
      router.replace(`/t/${encodeURIComponent(tenants[0].slug)}/builder`);
    }
  }, [loading, tenants, router]);

  return (
    <div className="rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/40 p-10 text-center">
      <h2 className="text-lg font-medium text-white">لا توجد مساحات عمل بعد</h2>
      <p className="mt-2 text-sm text-zinc-400">
        ابدأ بإنشاء أول مساحة عمل (Tenant) من الزر بالأعلى لإدارة أنواع المحتوى والإضافات.
      </p>
    </div>
  );
}
