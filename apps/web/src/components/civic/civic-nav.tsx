"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { SessionUser } from "@civitas/contracts";
import { navigationFor, type NavItem } from "@/lib/navigation";

interface NavGroup {
  id: string;
  labelKey: string;
  items: NavItem[];
}

function isCurrent(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function buildGroups(
  items: NavItem[],
  signedIn: boolean,
): { direct: NavItem[]; groups: NavGroup[] } {
  const byHref = new Map(items.map((item) => [item.href, item]));
  const pick = (hrefs: string[]) =>
    hrefs.map((href) => byHref.get(href)).filter((x): x is NavItem => Boolean(x));

  if (!signedIn) {
    return {
      direct: pick(["/"]),
      groups: [
        {
          id: "services",
          labelKey: "nav.services",
          items: pick([
            "/services",
            "/alerts",
            "/roads",
            "/support-points",
            "/risks",
            "/service-status",
            "/suggest",
          ]),
        },
        {
          id: "news",
          labelKey: "nav.news",
          items: pick([
            "/news",
            "/events",
            "/edicts",
            "/documents",
            "/faq",
            "/careers",
            "/suppliers",
          ]),
        },
        {
          id: "map",
          labelKey: "nav.map",
          items: pick(["/map", "/open-data"]),
        },
        {
          id: "participation",
          labelKey: "nav.participation",
          items: pick(["/participation", "/assemblies"]),
        },
      ].filter((g) => g.items.length > 0),
    };
  }

  return {
    direct: pick(["/workspace"]),
    groups: [
      {
        id: "operations",
        labelKey: "nav.territorial",
        items: pick([
          "/map",
          "/territorial",
          "/resources",
          "/risks",
          "/support-points",
          "/alerts",
          "/roads",
          "/service-status",
          "/services",
        ]),
      },
      {
        id: "content",
        labelKey: "nav.editorial",
        items: pick([
          "/notices",
          "/events",
          "/editorial",
          "/news",
          "/edicts",
          "/documents",
          "/jobs",
          "/careers",
          "/directory",
          "/suppliers",
          "/faq",
        ]),
      },
      {
        id: "participation",
        labelKey: "nav.participation",
        items: pick([
          "/participation",
          "/assemblies",
          "/assemblies/manage",
          "/suggest",
          "/open-data",
          "/workspace/open-data",
        ]),
      },
      {
        id: "admin",
        labelKey: "nav.settings",
        items: pick(["/settings", "/team", "/audit", "/platform"]),
      },
    ].filter((g) => g.items.length > 0),
  };
}

function NavDropdown({
  group,
  pathname,
}: {
  group: NavGroup;
  pathname: string;
}) {
  const t = useTranslations();
  const baseId = useId();
  const menuId = `civic-nav-${group.id}-${baseId}`;
  const containerRef = useRef<HTMLLIElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const active = group.items.some((item) => isCurrent(pathname, item.href));

  // Close on route change, click outside, or Escape key.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <li
      className="civic-nav-group"
      ref={containerRef}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget as Node)
        ) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="civic-nav-trigger"
        aria-expanded={open}
        aria-controls={menuId}
        data-active={active ? "true" : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{t(group.labelKey)}</span>
        <span className="civic-nav-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <ul id={menuId} className="civic-nav-dropdown">
          {group.items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={
                  isCurrent(pathname, item.href) ? "page" : undefined
                }
                onClick={() => setOpen(false)}
              >
                {t(item.labelKey)}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * The masthead's compact grouped navigation. Desktop keeps 5 top-level items on
 * one sleek row with accessible dropdowns; mobile renders grouped sections.
 */
export function CivicNav({
  session,
  variant = "desktop",
}: {
  session: SessionUser | null;
  variant?: "desktop" | "mobile";
}) {
  const pathname = usePathname();
  const t = useTranslations();
  const allItems = navigationFor(session);
  const { direct, groups } = buildGroups(allItems, Boolean(session));

  if (variant === "mobile") {
    return (
      <nav className="civic-nav civic-nav-mobile" aria-label={t("nav.menu")}>
        <ul className="civic-nav-mobile-direct">
          {direct.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={
                  isCurrent(pathname, item.href) ? "page" : undefined
                }
              >
                {t(item.labelKey)}
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/search"
              aria-current={isCurrent(pathname, "/search") ? "page" : undefined}
            >
              {t("nav.search")}
            </Link>
          </li>
        </ul>
        {groups.map((group) => (
          <div key={group.id} className="civic-nav-mobile-group">
            <p className="civic-nav-mobile-heading">{t(group.labelKey)}</p>
            <ul>
              {group.items.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={
                      isCurrent(pathname, item.href) ? "page" : undefined
                    }
                  >
                    {t(item.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    );
  }

  return (
    <nav className="civic-nav" aria-label={t("nav.menu")}>
      <ul>
        {direct.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={isCurrent(pathname, item.href) ? "page" : undefined}
            >
              {t(item.labelKey)}
            </Link>
          </li>
        ))}
        {groups.map((group) => (
          <NavDropdown key={group.id} group={group} pathname={pathname} />
        ))}
      </ul>
    </nav>
  );
}
