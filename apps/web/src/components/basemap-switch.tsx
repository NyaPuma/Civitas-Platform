import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { BasemapStyle } from "@/lib/env";

/** Server-rendered basemap style switcher (reloads with ?basemap=<id>). */
export async function BasemapSwitch({
  styles,
  currentStyleId,
  basePath,
}: {
  styles: BasemapStyle[];
  currentStyleId: string;
  basePath: string;
}) {
  const t = await getTranslations();
  return (
    <nav aria-label={t("map.basemapDefault")} className="inline-form">
      {styles.map((style) => (
        <Link
          key={style.id}
          href={`${basePath}?basemap=${style.id}`}
          aria-current={style.id === currentStyleId ? "true" : undefined}
          className={style.id === currentStyleId ? "button" : "button-secondary"}
        >
          {t(style.labelKey as "map.basemapDefault")}
        </Link>
      ))}
    </nav>
  );
}
