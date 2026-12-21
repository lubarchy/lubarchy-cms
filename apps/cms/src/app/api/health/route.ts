import { NextResponse } from "next/server";
import { pluginHost } from "@/lib/plugins";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    name: "lubarchy-cms",
    status: "ok",
    mode: "headless-multi-tenant",
    plugins: pluginHost.listPlugins().map((p) => ({
      id: p.id,
      name: p.name,
      version: p.version,
    })),
  });
}
