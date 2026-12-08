import type { APIRoute } from "astro";
import { AUTH_COOKIE } from "@/api/middleware/auth";

/**
 * Clears the httpOnly auth cookie and returns to the home page.
 *
 * The cookie cannot be deleted from client JS, so the sidebar "Salir" link
 * points here. The link opts out of prefetch and client-side routing:
 * prefetching it would log the user out just by scrolling it into view.
 */
export const GET: APIRoute = ({ cookies, redirect }) => {
  cookies.delete(AUTH_COOKIE, { path: "/" });
  return redirect("/");
};
