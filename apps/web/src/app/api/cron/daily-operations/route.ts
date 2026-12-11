import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  const base = process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!base) return NextResponse.json({ message: "API base URL is not configured." }, { status: 500 });
  const upstream = await fetch(`${base}/internal/daily-operations`, {
    headers: { authorization: `Bearer ${secret}` },
    cache: "no-store",
  });
  const data = await upstream.json().catch(() => null);
  return NextResponse.json(data ?? { ok: upstream.ok }, { status: upstream.status });
}
