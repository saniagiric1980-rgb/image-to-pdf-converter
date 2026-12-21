import { useEffect, useState } from "react";

/**
 * Мини-роутер на hash: каждая страница — свой URL (#/tool/audio, #/faq…).
 * Работает на любом статическом хостинге и в одном файле, кнопки
 * «назад/вперёд» браузера переключают страницы как обычно.
 */
export type Route =
  | { name: "home" }
  | { name: "tool"; id: string }
  | { name: "page"; id: string };

const PAGE_IDS = ["faq", "privacy", "terms", "about"];

export function parseHash(hash: string = window.location.hash): Route {
  const clean = hash.replace(/^#/, "").replace(/^\//, "");
  // decodeURIComponent падает на кривых % — не роняем всё приложение.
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
