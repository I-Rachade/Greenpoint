/**
 * Which app this build is (docs/MOBILE.md, "Zweite App: poinderecharge Stations").
 * - "full": the poinderecharge app with every module.
 * - "stations": a separate app with its own name, icon and store entry, for charging
 *   stations only. Same accounts, same API, same data as the full app.
 * Set at build time with APP_VARIANT=stations (next.config.ts passes it on).
 */
export type AppVariant = "full" | "stations";

export const APP_VARIANT: AppVariant =
  process.env.NEXT_PUBLIC_APP_VARIANT === "stations" ? "stations" : "full";

export const STATIONS_APP = APP_VARIANT === "stations";
