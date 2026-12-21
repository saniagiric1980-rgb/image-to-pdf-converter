import { useEffect, useState } from "react";

/**
 * Mini hash router: every page has its own URL (#/tool/audio, #/faq…).
 * Works on any static hosting and in a single file; the browser
 * back/forward buttons switch pages as usual.
 */
export type Route =
  | { name: "home" }
  | { name: "tool"; id: string }
  | { name: "page"; id: string };

const PAGE_IDS = ["faq", "privacy", "terms", "about"];

export function parseHash(hash: string = window.location.hash): Route {
  const clean = hash.replace(/^#/, "").replace(/^\//, "");
  // decodeURIComponent throws on malformed % — don't crash the whole app.
  const parts = clean.split("/").filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });
  if (parts[0] === "tool" && parts[1]) return { name: "tool", id: parts[1] };
  if (parts[0] && PAGE_IDS.includes(parts[0])) return { name: "page", id: parts[0] };
  return { name: "home" };
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash());
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export const hrefHome = "#/";
export const hrefTool = (id: string) => `#/tool/${id}`;
export const hrefPage = (id: string) => `#/${id}`;
