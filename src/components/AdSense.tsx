import { useEffect, useRef, useState } from "react";
import { ADSENSE_CLIENT, ADSENSE_ENABLED } from "../adsense.config";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

export type AdFormat = "horizontal" | "rectangle" | "auto";

let scriptRequested = false;

/** Грузим официальный скрипт AdSense один раз на весь сайт. */
function loadAdsenseScript() {
  if (scriptRequested || !ADSENSE_ENABLED) return;
  if (document.querySelector('script[data-adsense-loader="1"]')) {
    scriptRequested = true;
    return;
  }
  scriptRequested = true;
  const script = document.createElement("script");
  script.async = true;
  script.crossOrigin = "anonymous";
  script.dataset.adsenseLoader = "1";
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(ADSENSE_CLIENT)}`;
  document.head.appendChild(script);
}

const SIZE_HINT: Record<AdFormat, string> = {
  horizontal: "970 × 90 · адаптивный",
  rectangle: "300 × 250",
  auto: "Адаптивный блок",
};

/**
 * Место под рекламу Google AdSense.
 * - Подписано «Реклама» (требование политики AdSense).
 * - Резервирует высоту заранее — страница не «прыгает» (CLS).
 * - Скрипт грузится только когда блок попал в видимую область.
 * - Пока не заполнен ADSENSE_CLIENT/ID слота в src/adsense.config.ts —
 *   показывает заглушку в том же размере.
 */
export function AdSense({
  slot,
  format = "horizontal",
  className = "",
}: {
  slot: string;
  format?: AdFormat;
  className?: string;
}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const insRef = useRef<HTMLModElement>(null);
  const [visible, setVisible] = useState(false);
  const configured = ADSENSE_ENABLED && /^\d+$/.test(slot);

  useEffect(() => {
    const el = shellRef.current;
    if (!el || !configured) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [configured]);

  useEffect(() => {
    if (!visible || !configured) return;
    loadAdsenseScript();
    const ins = insRef.current;
    if (ins && !ins.dataset.pushed) {
      ins.dataset.pushed = "1";
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        // AdSense ещё не загрузился — блок просто останется пустым.
      }
    }
  }, [visible, configured]);

  return (
    <div
      ref={shellRef}
      className={`ad-shell ad-${format} ${className}`.trim()}
      role="complementary"
      aria-label="Реклама"
    >
      <div className="ad-label">Реклама</div>
      {configured ? (
        <ins
          ref={insRef}
          className="adsbygoogle"
          style={{ display: "block" }}
          data-ad-client={ADSENSE_CLIENT}
          data-ad-slot={slot}
          data-ad-format={
            format === "horizontal" ? "horizontal" : undefined
          }
          data-full-width-responsive="true"
        />
      ) : (
        <div className="ad-placeholder" aria-hidden="true">
          <strong>Google AdSense</strong>
          <small>{SIZE_HINT[format]}</small>
          <small className="ad-placeholder-note">
            Вставьте Publisher ID и ID слота в src/adsense.config.ts
          </small>
        </div>
      )}
    </div>
  );
}
