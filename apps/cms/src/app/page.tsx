import { StudioHome } from "@/components/studio/studio-home";
import { StudioShell } from "@/components/studio/studio-shell";

export default function HomePage() {
  return (
    <StudioShell>
      <StudioHome />
    </StudioShell>
  );
}
