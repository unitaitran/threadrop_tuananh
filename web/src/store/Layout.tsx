import "./storefront.css";
import "./aesthetic.css";
import "./home/home.css";
import { useEffect, useState } from "react";
import { matchPath, Outlet, useLocation } from "react-router-dom";
import { useCart } from "../lib/cart";
import type { PublicSettings } from "../lib/types";
import { useToast } from "../components/ui";
import { useStoreNavigation } from "./home/useStoreContent";
import { api } from "../lib/api";
import { useQuery } from "@tanstack/react-query";

import { HomeFooter, HomeHeader } from "./home/HomeChrome";




export const useSettings = () =>
  useQuery({
    queryKey: ["settings-public"],
    queryFn: () => api<PublicSettings>("/api/settings/public"),
    staleTime: 0,
  });

export function Logo({ s, size = 36 }: { s?: PublicSettings; size?: number }) {
  return (
    <span
      className="tr-wordmark"
      style={{
        fontSize: size,
      }}
    >
      {(s?.shopName ?? "Threadrop")}
    </span>
  );
}

export function Footer({ s }: { s?: PublicSettings }) {
  const { aesthetics: navAesthetics, collections } = useStoreNavigation();
  const aesthetics = navAesthetics.length > 0 ? navAesthetics : [
    { slug: "anime-inspired", name: "Anime-inspired", href: "/shop?aesthetic=anime-inspired" },
    { slug: "cute", name: "Cute", href: "/shop?aesthetic=cute" },
    { slug: "dark", name: "Dark", href: "/shop?aesthetic=dark" },
    { slug: "grunge", name: "Grunge", href: "/shop?aesthetic=grunge" },
    { slug: "y2k", name: "Y2K", href: "/shop?aesthetic=y2k" },
  ];
  return <HomeFooter aesthetics={aesthetics} collections={collections} settings={s} />;
}

export default function StoreLayout() {
  const { data: settings } = useSettings();
  const { justAdded } = useCart();
  const toast = useToast();
  const loc = useLocation();
  const { aesthetics: navAesthetics, collections } = useStoreNavigation();
  const aesthetics = navAesthetics.length > 0 ? navAesthetics : [
    { slug: "anime-inspired", name: "Anime-inspired", href: "/shop?aesthetic=anime-inspired" },
    { slug: "cute", name: "Cute", href: "/shop?aesthetic=cute" },
    { slug: "dark", name: "Dark", href: "/shop?aesthetic=dark" },
    { slug: "grunge", name: "Grunge", href: "/shop?aesthetic=grunge" },
    { slug: "y2k", name: "Y2K", href: "/shop?aesthetic=y2k" },
  ];
  const [bump, setBump] = useState(false);
  const scrollSearch = loc.pathname === "/" ? "" : loc.search;


  useEffect(() => {
    if (loc.pathname === "/" && loc.hash) return;
    if (loc.hash) {
      const id = loc.hash.slice(1);
      requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
      });
    } else {
      window.scrollTo(0, 0);
    }
  }, [loc.pathname, scrollSearch, loc.hash]);

  useEffect(() => {
    if (!justAdded) return;
    setBump(true);
    toast("Added to your bag");
    const t = setTimeout(() => setBump(false), 1600);
    return () => clearTimeout(t);
  }, [justAdded, toast]);

  useEffect(() => {
    // React Router accepts trailing slashes and case-insensitive route matches.
    const pathname = loc.pathname.replace(/\/+$/, "").toLowerCase() || "/";
    const title = pathname === "/"
      ? "Home — Threadrop"
      : pathname === "/shop"
        ? "Shop — Threadrop"
        : pathname === "/bag"
          ? "Bag — Threadrop"
          : pathname === "/track"
            ? "Track — Threadrop"
            : "Threadrop — Wear your aesthetic";
    // Matched PDPs own every title state, including pending/error. A parent
    // effect must not overwrite a cached preview/commerce child's title.
    if (!matchPath("/p/:slug", loc.pathname)) document.title = title;

    const existingCanonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const canonical = existingCanonical ?? document.createElement("link");
    const previousHref = canonical.getAttribute("href");
    if (!existingCanonical) {
      canonical.rel = "canonical";
      document.head.append(canonical);
    }
    const ownedHref = `${window.location.origin}${loc.pathname}`;
    canonical.href = ownedHref;
    return () => {
      // Only undo our own write; another route may have taken over this node.
      if (canonical.getAttribute("href") !== ownedHref) return;
      if (!existingCanonical) canonical.remove();
      else if (previousHref === null) canonical.removeAttribute("href");
      else canonical.setAttribute("href", previousHref);
    };
  }, [loc.pathname]);

  const isHome = loc.pathname === "/";

  return (
    <div className={`storefront-root min-h-screen flex flex-col${isHome ? " is-home-experience" : ""}`}>
      <div key={`progress:${loc.pathname}${loc.search}`} className="store-nav-progress" aria-hidden="true" />
      <HomeHeader
        aesthetics={aesthetics}
        collections={collections}
        announcement={settings?.announcementText}
        bump={bump}
        hideCollectionNav={loc.pathname.startsWith("/p/")}
      />
      <div key={`page:${loc.pathname}`} className="store-page page-appear flex-1">
        <Outlet />
      </div>
      <HomeFooter aesthetics={aesthetics} collections={collections} settings={settings} minimal={isHome} />
    </div>
  );
}
