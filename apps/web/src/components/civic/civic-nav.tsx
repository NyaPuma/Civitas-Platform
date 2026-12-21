"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SessionUser } from "@civitas/contracts";
import { navigationFor } from "@/lib/navigation";

function isCurrent(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The masthead's section list; the pathname marks the current destination. */
export function CivicNav({ session }: { session: SessionUser | null }) {
  const pathname = usePathname();
  const t = useTranslations();
  return (
    <nav className="civic-nav">
      <ul>
        {navigationFor(session).map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
            >
              {t(item.labelKey)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
