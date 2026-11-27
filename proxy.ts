import { NextResponse, type NextRequest } from "next/server";
import { checkSession, isPublicPath, passwordEnabled, passwordRequired, SESSION_COOKIE } from "@/lib/auth";

// Runs before every request. When a password is set (Settings → Security), everything except
// what customers use needs a login: pages go to /login, API calls get a 401.

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();
  if (!passwordEnabled()) {
    // On a server that requires a password, stay locked until one is set (DMAICHAT_PASSWORD).
    if (!passwordRequired()) return NextResponse.next();
    if (pathname.startsWith("/api/")) return Response.json({ error: "Set DMAICHAT_PASSWORD on the server first." }, { status: 403 });
    return NextResponse.redirect(new URL("/locked", req.url));
  }
  if (checkSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return Response.json({ error: "Log in first." }, { status: 401 });
  const login = new URL("/login", req.url);
  login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Skip static files; everything else goes through the check above.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
