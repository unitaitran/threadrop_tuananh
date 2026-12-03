import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { loadCatalog, useRackCatalog } from "../../rack/catalog";
import RackProvider from "../../rack/RackProvider";
import { preloadRackScene } from "../../rack/RackSceneBoundary";
import { useRack } from "../../rack/rackState";
import HomeRack from "./HomeRack";
import RackLookbook from "../../rack/RackLookbook";

const RackShop = lazy(() => import("../../rack/RackShop"));

// Start fetching the 3D rack catalog & Three.js scene immediately on Home entry
void loadCatalog();
void preloadRackScene();

const SLIDES = [
  { id: "drop-looks", label: "Featured" },
  { id: "drop-rack", label: "Rack" },
  { id: "drop-shop", label: "Shop the drop" },
] as const;

type SlideId = (typeof SLIDES)[number]["id"];

function headerOffset() {
  const headerMain = document.querySelector<HTMLElement>(".tr-header-main");
  return headerMain ? Math.round(headerMain.getBoundingClientRect().height) : 92;
}

function slideTop(id: string) {
  if (id === "drop-looks") return 0;
  const el = document.getElementById(id);
  if (!el) return null;
  const header = document.querySelector<HTMLElement>(".tr-header");
  const nav = document.querySelector<HTMLElement>(".tr-collection-nav");
  const navHeight = header && !header.classList.contains("is-condensed")
    ? (nav?.getBoundingClientRect().height ?? 0)
    : 0;
  const docTop = el.getBoundingClientRect().top + window.scrollY;
  const offset = headerOffset();
  const willCondense = header && !header.classList.contains("is-condensed") && docTop - offset > 120;
  return Math.max(0, Math.round(docTop - (willCondense ? navHeight : 0) - offset));
}

function easeOutQuart(t: number) {
  return 1 - Math.pow(1 - t, 4);
}

function hasBlockingLayer(target: EventTarget | null) {
  if (document.querySelector(".rk-shop-overlay, dialog[open], .rk-stylist-panel, .ui-select-menu, .chat-panel")) {
    return true;
  }
  if (target instanceof HTMLElement) {
    if (target.closest("input, textarea, select, [contenteditable='true']")) return true;
  }
  return false;
}

export default function Home() {
  const { data: rackCatalog, error: rackError } = useRackCatalog();
  const { hash, key, state } = useLocation();
  const navigationType = useNavigationType();
  const jump = (state as { jumpToSection?: boolean } | null)?.jumpToSection && navigationType !== "POP" ? key : "";
  const ready = !!rackCatalog;
  const scrolled = useRef("");
  const [activeSlide, setActiveSlide] = useState<SlideId>("drop-looks");
  const animRef = useRef<number>(0);
  const lockUntilRef = useRef<number>(0);

  const glideTo = useCallback((id: SlideId, instant = false) => {
    const targetY = slideTop(id);
    if (targetY == null) return;
    cancelAnimationFrame(animRef.current);
    setActiveSlide(id);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (instant || reduce) {
      window.scrollTo({ top: targetY, behavior: "instant" });
      lockUntilRef.current = performance.now() + 120;
      return;
    }
    const startY = window.scrollY;
    const distance = targetY - startY;
    if (Math.abs(distance) < 2) {
      window.scrollTo({ top: targetY, behavior: "instant" });
      return;
    }
    const duration = 680;
    const startTime = performance.now();
    lockUntilRef.current = startTime + duration + 120;
    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      window.scrollTo({ top: startY + distance * easeOutQuart(progress), behavior: "instant" });
      if (progress < 1) {
        animRef.current = requestAnimationFrame(step);
      } else {
        animRef.current = 0;
      }
    };
    animRef.current = requestAnimationFrame(step);
  }, []);

  useEffect(() => () => cancelAnimationFrame(animRef.current), []);

  // Hash navigation (Lookbook, Browse this drop, legacy /rack/* redirects)
  useEffect(() => {
    const id = hash.slice(1) as SlideId;
    if (!ready || !SLIDES.some((s) => s.id === id)) {
      if (!hash) scrolled.current = "";
      return;
    }
    if (scrolled.current === hash && !jump) return;
    const frame = requestAnimationFrame(() => {
      scrolled.current = hash;
      glideTo(id, !jump);
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, jump, ready, glideTo]);

  // Track which slide is currently active
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    const updateActive = () => {
      raf = 0;
      const y = window.scrollY;
      const yRack = slideTop("drop-rack") ?? 900;
      const yShop = slideTop("drop-shop") ?? 1800;
      const threshold = window.innerHeight * 0.35;
      if (y >= yShop - threshold) setActiveSlide("drop-shop");
      else if (y >= yRack - threshold) setActiveSlide("drop-rack");
      else setActiveSlide("drop-looks");
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(updateActive); };
    updateActive();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, [ready]);

  // Smooth slide-by-slide wheel & PageUp/PageDown experience on desktop
  useEffect(() => {
    if (!ready) return;
    const isDesktopWheel = () =>
      window.innerWidth > 860 &&
      !window.matchMedia("(hover: none)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const onWheel = (event: WheelEvent) => {
      if (!isDesktopWheel()) return;
      if (event.ctrlKey || event.metaKey) return;
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      if (hasBlockingLayer(event.target)) return;

      const now = performance.now();
      if (now < lockUntilRef.current || animRef.current) {
        event.preventDefault();
        return;
      }

      const delta = event.deltaY;
      if (Math.abs(delta) < 10) return;

      const y = window.scrollY;
      const yRack = slideTop("drop-rack");
      const yShop = slideTop("drop-shop");
      if (yRack == null || yShop == null) return;

      const band = 90;
      // Slide 1: Banner
      if (y < yRack - band) {
        if (delta > 0) {
          event.preventDefault();
          glideTo("drop-rack");
        }
        return;
      }
      // Slide 2: Rack
      if (y < yShop - band) {
        event.preventDefault();
        glideTo(delta > 0 ? "drop-shop" : "drop-looks");
        return;
      }
      // Slide 3: Shop — free scroll inside the grid; wheel up at the top returns to Rack
      if (delta < 0 && y <= yShop + 16) {
        event.preventDefault();
        glideTo("drop-rack");
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isDesktopWheel()) return;
      if (event.key !== "PageDown" && event.key !== "PageUp") return;
      if (hasBlockingLayer(event.target)) return;
      const y = window.scrollY;
      const yRack = slideTop("drop-rack");
      const yShop = slideTop("drop-shop");
      if (yRack == null || yShop == null) return;

      if (event.key === "PageDown") {
        if (y < yRack - 90) { event.preventDefault(); glideTo("drop-rack"); }
        else if (y < yShop - 90) { event.preventDefault(); glideTo("drop-shop"); }
      } else {
        if (y >= yShop - 90 && y <= yShop + 24) { event.preventDefault(); glideTo("drop-rack"); }
        else if (y >= yRack - 90 && y < yShop - 90) { event.preventDefault(); glideTo("drop-looks"); }
      }
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [ready, glideTo]);

  return (
    <div className="tr-home tr-home-slides" data-active-slide={activeSlide}>
      <main id="store-main">
        {rackCatalog ? (
          <RackProvider catalog={rackCatalog}>
            <HomeCollection onNext={() => glideTo("drop-shop")} />
          </RackProvider>
        ) : (
          <>
            <RackLookbook />
            <HomeRack unavailable={!!rackError} />
          </>
        )}
      </main>
    </div>
  );
}

function CrossMarquee() {
  const rowA = ["BLACK FRIDAY DROP", "UP TO 30% OFF", "LIMITED EDITION ARCHIVE", "FLASH SALE LIVE NOW"];
  const rowB = ["WEAR YOUR AESTHETIC", "SEASONAL SALE", "NEW DROP 01 OUT NOW", "EXCLUSIVE GRAPHIC TEES"];
  const renderTrack = (items: string[]) => (
    <div className="tr-ribbon-track" aria-hidden="true">
      {[0, 1, 2, 3].map((dup) => (
        <span key={dup} className="tr-ribbon-group">
          {items.map((text) => (
            <span key={text} className="tr-ribbon-item">
              <span>{text}</span>
              <span className="tr-ribbon-star">✦</span>
            </span>
          ))}
        </span>
      ))}
    </div>
  );
  return (
    <div className="tr-cross-marquee" aria-label="Drop highlights">
      <div className="tr-ribbon tr-ribbon-back">{renderTrack(rowA)}</div>
      <div className="tr-ribbon tr-ribbon-front">{renderTrack(rowB)}</div>
    </div>
  );
}

function HomeCollection({ onNext }: { onNext: () => void }) {
  const { catalog, colors } = useRack();
  return (
    <>
      <RackLookbook />
      <HomeRack catalog={catalog} colors={colors} unavailable={false} onScrollDown={onNext} footer={<CrossMarquee />} />
      <Suspense fallback={<section id="drop-shop" className="rk-shop" aria-busy="true" />}>
        <RackShop />
      </Suspense>
    </>
  );
}
