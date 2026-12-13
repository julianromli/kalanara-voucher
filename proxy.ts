import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

// Only routes that read the admin session: admin pages (and the server
// actions they post), the auth callback / set-password flow, admin API routes
// and the admin-only UploadThing endpoint. Public pages never need the
// session refreshed, so they skip the Supabase round trip.
export const config = {
  matcher: ["/admin/:path*", "/auth/:path*", "/api/admin/:path*", "/api/uploadthing"],
};
