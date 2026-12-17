import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { getIncidentsFeed } from "@/lib/emergency-incidents/aggregate";

// Fetches third-party agency feeds server-side, so it runs on Node only.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* GET /api/emergency/incidents
   The dashboard's one endpoint. Signed-in only — the agencies' feeds are free,
   but a household has no reason to reach this before they are in, and keeping
   it behind the session stops it being used as a free proxy. Which providers
   answered, and how, is decided server-side in lib/emergency-incidents; the
   client only reads the normalised result. A total failure comes back as a 200
   with { ok: false } so the dashboard can show a calm "unavailable" state
   rather than a broken fetch. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  const feed = await getIncidentsFeed();
  return NextResponse.json(feed);
}
