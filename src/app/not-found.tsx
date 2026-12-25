import type { Metadata } from "next";
import { NotFoundScreen } from "@/components/not-found-screen";

export const metadata: Metadata = { title: "404 · poinderecharge" };

/** Exported as out/404.html, which Cloudflare serves for any unknown address (wrangler.jsonc). */
export default function NotFound() {
  return <NotFoundScreen />;
}
