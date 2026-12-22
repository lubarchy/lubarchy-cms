import type { ReactNode } from "react";
import { StudioShell } from "@/components/studio/studio-shell";

export default function TenantLayout({ children }: { children: ReactNode }) {
  return <StudioShell>{children}</StudioShell>;
}
