"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useApp } from "./app-provider";
import { BoxIcon, ClockIcon, ListIcon, MapIcon, QrIcon, ScooterIcon, StoreIcon, TruckIcon, UserIcon } from "./icons";
import { useI18n } from "./i18n-provider";
import { useAlerts } from "./use-alerts";
import { isReadOnlyOwner, isStationStaff } from "@shared/operators";
import { isDriverAccount } from "@shared/drivers";
import { isMerchantAccount } from "@shared/merchants";
import { STATIONS_APP } from "@/lib/variant";

/** Screens without the tab bar: sign-in, and the staff and admin tools. */
const HIDDEN_PREFIXES = ["/login", "/admin", "/operator"];
/** Station staff keep the tab bar on their station screens, which open from the account tab. */
const STAFF_HIDDEN_PREFIXES = ["/login", "/admin"];

/** Tab bar at the bottom of the screen on phones (web and app). */
export function BottomNav() {
  const { t } = useI18n();
  const { profile, features } = useApp();
  const pathname = usePathname();
  const { unread } = useAlerts();
  // Station staff get the map, their station, its day and their account (mockup B1).
  const staff = isStationStaff(profile);
  // Drivers get the map, their driver page and their account (plan phase 5).
  const driver = isDriverAccount(profile);
  // Fleet managers get the map, the stations, their fleet and their account (plan phase 7).
  const fleet = profile?.role === "fleet_manager";
  // Merchants and their employees get the map, the stations, their shop and their account (planung/marchand.md).
  const merchant = isMerchantAccount(profile);
  // A read-only operator account (migration 0070): My stations and its account only.
  const viewer = isReadOnlyOwner(profile);
  const customer = !staff && !driver && !fleet && !merchant && !viewer;
  const hidden = (STATIONS_APP && !profile) || (staff ? STAFF_HIDDEN_PREFIXES : HIDDEN_PREFIXES).some((p) => pathname.startsWith(p));

  // The scanner page (src/components/scan-hub.tsx: scan a socket or show my QR code): a raised round button in the exact middle of
  // the bar, on every page; the tabs split left and right of it. Customers and station staff get it (staff scan
  // the customer's code there); drivers, fleets and merchants don't.
  const scan = customer || staff;

  useEffect(() => {
    document.body.classList.toggle("has-tabs", !hidden);
    // Bars that sit right above the tabs (globals.css .gp-above-tabs) keep clear of the raised button.
    document.body.classList.toggle("has-scan", !hidden && scan);
  }, [hidden, scan]);

  if (hidden) return null;

  // The lite version (backoffice switch) has no stations tab: the map, the scanner and the account.
  // With Share on, its tab takes the stations tab's place: the station list stays one tap away on the map.
  // Favourites and alerts live on the account page; its tab carries the unread count.
  // Parcels and trips only show while the parcel module is on in the backoffice.
  const tabs = [
    // Station staff: their station comes first (it is where the app opens), then the map.
    {
      href: "/operator",
      label: t.ui.tabs.myStation,
      icon: ListIcon,
      active: pathname === "/operator" || (staff && pathname.startsWith("/operator/") && !pathname.startsWith("/operator/activite")),
      show: staff,
    },
    // The stations app (src/lib/variant.ts) has no map: only the station screens.
    { href: "/", label: t.ui.tabs.map, icon: MapIcon, active: pathname === "/", show: !viewer && !STATIONS_APP },
    { href: "/exploitant", label: t.nav.owner, icon: StoreIcon, active: pathname.startsWith("/exploitant"), show: viewer },
    { href: "/stations", label: t.ui.tabs.stations, icon: ListIcon, active: pathname.startsWith("/stations") || pathname.startsWith("/station"), show: !staff && !viewer && !features.lite && !features.share },
    { href: "/share", label: t.ui.tabs.share, icon: ScooterIcon, active: pathname.startsWith("/share"), show: features.share && customer },
    { href: "/chauffeur", label: t.nav.driver, icon: ScooterIcon, active: pathname.startsWith("/chauffeur"), show: driver },
    { href: "/flotte", label: t.nav.fleet, icon: TruckIcon, active: pathname.startsWith("/flotte"), show: fleet && features.parcels },
    { href: "/marchand", label: t.merchant.nav, icon: StoreIcon, active: pathname.startsWith("/marchand"), show: merchant },
    // Parcels and trips share one tab: it opens a page to pick what to do (src/components/deliveries.tsx).
    {
      href: "/livraisons",
      label: t.ui.tabs.deliveries,
      icon: BoxIcon,
      active: ["/livraisons", "/colis", "/courses"].some((p) => pathname.startsWith(p)),
      show: features.parcels && customer,
    },
    { href: "/operator/activite", label: t.ui.tabs.activity, icon: ClockIcon, active: pathname.startsWith("/operator/activite"), show: staff },
    {
      href: profile ? "/compte" : "/login",
      label: t.ui.tabs.account,
      icon: UserIcon,
      active: ["/compte", ...(staff ? [] : ["/operator"]), "/parametres", "/reservations", "/portefeuille", "/favoris", "/notifications"].some((p) =>
        pathname.startsWith(p),
      ),
      badge: unread,
      show: true,
    },
  ].filter((tab) => tab.show);

  const split = scan ? Math.ceil(tabs.length / 2) : tabs.length;

  const renderTabs = (list: typeof tabs) =>
    list.map(({ href, label, icon: Icon, active, badge }) => (
      <li key={href} className="flex-1">
        <Link
          href={href}
          aria-current={active ? "page" : undefined}
          className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            active ? "text-gp-green-dark dark:text-gp-green" : "text-gp-muted dark:text-zinc-400"
          }`}
        >
          <span className={`relative flex h-8 w-14 items-center justify-center rounded-full ${active ? "bg-gp-green/15" : ""}`}>
            <Icon size={22} />
            {!!badge && (
              <span className="absolute -top-0.5 right-2 min-w-4 rounded-full bg-gp-closed px-1 text-center text-[10px] leading-4 text-white">
                {badge > 9 ? "9+" : badge}
              </span>
            )}
          </span>
          {label}
        </Link>
      </li>
    ));

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-gp-border bg-gp-surface/95 backdrop-blur md:hidden dark:border-white/10"
      style={{ paddingBottom: "var(--gp-safe-bottom)" }}
    >
      <div className="mx-auto flex h-16 max-w-lg items-stretch">
        <ul className="flex flex-1 items-stretch">{renderTabs(tabs.slice(0, split))}</ul>
        {scan && (
          <div className="flex w-20 shrink-0 justify-center">
            <Link
              href="/scanner"
              aria-label={t.charging.qr.scan}
              title={t.charging.qr.scan}
              aria-current={pathname.startsWith("/scanner") || pathname.startsWith("/recharge") ? "page" : undefined}
              className="-mt-7 flex h-16 w-16 items-center justify-center rounded-full bg-gp-yellow text-gp-forest shadow-lg ring-4 ring-gp-surface"
            >
              <QrIcon size={28} strokeWidth={2.2} />
            </Link>
          </div>
        )}
        {split < tabs.length && <ul className="flex flex-1 items-stretch">{renderTabs(tabs.slice(split))}</ul>}
      </div>
    </nav>
  );
}
