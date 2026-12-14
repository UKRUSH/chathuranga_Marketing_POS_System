import { NextResponse, type NextRequest } from "next/server";
import { PUBLIC_PATHS, SESSION_COOKIE, SESSION_TTL_MS } from "@/lib/auth/constants";

/**
 * Runs before every page request.
 * 1. Optimistic auth: no session cookie → send to /login (the real check is in lib/auth/dal.ts).
 * 2. Slides the cookie expiry forward on page loads so active users stay signed in.
 * 3. Adds security headers.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  let response: NextResponse;
  if (!token && pathname.startsWith("/api/") && pathname !== "/api/health") {
    response = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  } else if (!token && !isPublic && pathname !== "/api/health") {
    const loginUrl = new URL("/login", request.url);
    if (pathname !== "/" && pathname !== "/dashboard") {
      loginUrl.searchParams.set("from", `${pathname}${search}`);
    }
    response = NextResponse.redirect(loginUrl);
  } else {
    response = NextResponse.next();
    if (token && request.method === "GET") {
      response.cookies.set(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
    }
  }

  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  // Camera stays available to this site for barcode scanning in the POS (Part 7).
  response.headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except Next.js internals and static files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|webmanifest)$).*)",
  ],
};
