"use client";

import { BACKOFFICE_BUILD } from "@/lib/config";
import { STATIONS_APP } from "@/lib/variant";
import { useApp } from "./app-provider";
import { stationsAppHome } from "./stations-app-gate";
import { useI18n } from "./i18n-provider";
import { ListIcon, PinIcon } from "./icons";
import { Button, EmptyState } from "./ui";

/**
 * An address that leads nowhere (an old link, a typo): the app's own page in the person's
 * language, with the way back home and to the stations, instead of the bare English 404.
 */
export function NotFoundScreen() {
  const { t } = useI18n();
  const { profile } = useApp();
  const N = t.ui.notFound;
  // Each build has its own home: the backoffice, the staff app (their station), or the map.
  const home = BACKOFFICE_BUILD ? "/admin" : STATIONS_APP ? stationsAppHome(profile) : "/";
  const stations = !BACKOFFICE_BUILD && !STATIONS_APP;
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 pb-16">
      <p aria-hidden className="font-heading text-6xl font-bold text-gp-green-dark/75 dark:text-gp-green/80">
        404
      </p>
      <EmptyState
        className="mt-2"
        icon={<PinIcon size={36} />}
        title={N.title}
        text={N.text}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button href={home}>{N.home}</Button>
            {stations && (
              <Button href="/stations" variant="secondary">
                <ListIcon size={18} />
                {N.stations}
              </Button>
            )}
          </div>
        }
      />
    </div>
  );
}
