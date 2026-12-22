/**
 * ===== GOOGLE ADSENSE SETUP =====
 *
 * 1) Get approved at https://www.google.com/adsense
 * 2) Paste your full Publisher ID, e.g. "ca-pub-1234567890123456"
 * 3) Create ad units in AdSense and paste their IDs (digits only) below.
 * 4) Replace pub-0000000000000000 in public/ads.txt with your ID.
 *
 * While the Publisher ID is empty, the site shows neat placeholders
 * "Advertisement" where future ad units will appear.
 * The AdSense script loads lazily, only when an ad block is on screen.
 */
export const ADSENSE_CLIENT = ""; // ← e.g. "ca-pub-1234567890123456"

export const ADSENSE_SLOTS = {
  /** Horizontal block under the tool catalog (728x90 / responsive). */
  HOME_LEADERBOARD: "", // ← Ad unit ID, digits only
  /** 300x250 rectangle between "Why Forma" and the FAQ. */
  HOME_RECTANGLE: "",
  /** Horizontal block under the upload area on tool pages. */
  TOOL_BOTTOM: "",
} as const;

export const ADSENSE_ENABLED = /^ca-pub-\d{10,}$/.test(ADSENSE_CLIENT);
