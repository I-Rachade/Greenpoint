"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { isReadOnlyOwner, isStationStaff } from "@shared/operators";
import type { Profile } from "@shared/types";
import { STATIONS_APP } from "@/lib/variant";
import { LEGAL_PATHS } from "@/lib/legal/content";
import { useApp } from "./app-provider";
import { useI18n } from "./i18n-provider";
import { Button, EmptyState } from "./ui";

/**
 * Pages of the stations app (APP_VARIANT=stations, src/lib/variant.ts): the station staff's
 * screens, their account and settings, the scanner and the legal pages. Everything for
 * customers, drivers, fleets, shops and Share stays in the full app.
 */
const STATIONS_APP_PREFIXES = [
  "/operator",
  "/exploitant",
  "/compte",
  "/parametres",
  "/notifications",
  "/scanner",
  "/recharge",
  "/login",
  "/contact",
];

/** Who the stations app is for: staff and operator accounts (also read-only ones) and admins. */
export function usesStationsApp(profile: Profile | null): boolean {
  return (
    isStationStaff(profile) ||
    isReadOnlyOwner(profile) ||
    profile?.role === "admin"
  );
}

/** Where the stations app opens for this account. */
export function stationsAppHome(profile: Profile | null): string {
  return isReadOnlyOwner(profile) ? "/exploitant" : "/operator";
}

export function allowedInStationsApp(pathname: string): boolean {
  const legal = Object.values(LEGAL_PATHS) as string[];
  return [...STATIONS_APP_PREFIXES, ...legal].some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

/**
 * In the stations app: sign-in first, then only the station pages. Any other page (the map,
 * parcels, Share...) sends to the account's station; an account with no station sees a notice.
 * In the full app it renders its children unchanged.
 */
export function StationsAppGate({ children }: { children: ReactNode }) {
  if (!STATIONS_APP) return children;
  return <Gate>{children}</Gate>;
}

function Gate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { backend, profile, ready } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const onLogin = pathname === "/login" || pathname.startsWith("/login/");
  const legal = (Object.values(LEGAL_PATHS) as string[]).some((p) =>
    pathname.startsWith(p),
  );
  const allowed = usesStationsApp(profile);
  const target = !ready
    ? null
    : !profile
      ? onLogin || legal
        ? null
        : "/login"
      : allowed && (onLogin || !allowedInStationsApp(pathname))
        ? stationsAppHome(profile)
        : null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  if (!ready || target) return null;
  if (profile && !allowed) {
    return (
      <EmptyState
        className="m-auto max-w-md p-6"
        title={t.stationsApp.staffOnlyTitle}
        text={t.stationsApp.staffOnlyText}
        action={
          <Button variant="secondary" onClick={() => void backend.signOut()}>
            {t.stationsApp.otherAccount}
          </Button>
        }
      />
    );
  }
  return children;
}
