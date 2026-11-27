import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The Docker image runs a small self-contained server (BUILD_STANDALONE=1 is set in the Dockerfile).
  ...(process.env.BUILD_STANDALONE ? { output: "standalone" as const } : {}),
  // Safety net: never copy your chats, keys or backups into the standalone server. (Data paths are also
  // marked `turbopackIgnore` in lib/, so the build doesn't trace the whole project.)
  outputFileTracingExcludes: { "/*": [".data/**", ".dashboard/**", ".superpowers/**"] },
  cacheComponents: true,
  // Basic browser protections. The admin pages can't be shown inside other sites (clickjacking);
  // the chat widget page (/w) must be, so it's left out of that rule.
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];
    return [
      { source: "/:path*", headers: common },
      { source: "/((?!w$|w/|widget\.js).*)", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
    ];
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
