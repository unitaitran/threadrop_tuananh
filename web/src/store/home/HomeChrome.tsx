import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useCart } from "../../lib/cart";
import { api } from "../../lib/api";
import type { PublicSettings } from "../../lib/types";
import type { StoreCollection } from "./useStoreContent";

const COPYRIGHT_YEAR = new Date().getFullYear();
type Aesthetics = { slug: string; name: string; href: string }[];

function keepDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab") return;
  const controls = event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled)");
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

export function Arrow() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
}

function SearchIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>;
}

export function HomeHeader({
  aesthetics,
  collections,
  announcement,
  bump = false,
  minimal = false,
  hideCollectionNav = false,
  productChat = false,
}: {
  aesthetics: Aesthetics;
  collections: StoreCollection[];
  announcement?: string;
  bump?: boolean;
  minimal?: boolean;
  hideCollectionNav?: boolean;
  productChat?: boolean;
}) {
  const { count } = useCart();
  const navigate = useNavigate();
  const loc = useLocation();
  const params = new URLSearchParams(loc.search);
  const isNewActive = loc.pathname === "/shop" && params.get("isNew") === "true";
  const isAestheticActive = (loc.pathname === "/" && loc.hash === "#aesthetics") || (loc.pathname === "/shop" && params.has("aesthetic"));
  const isTrackActive = loc.pathname === "/track";
  const isBagActive = loc.pathname === "/bag";
  const isShopAllActive = loc.pathname === "/shop" && !params.has("isNew") && !params.has("collection") && !params.has("aesthetic");
  const activeAesthetic = loc.pathname === "/shop" ? params.get("aesthetic") : null;
  const [panel, setPanel] = useState<"search" | "menu" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  // Collapse the collection row once the page is scrolled; hysteresis (120 ↓ / 40 ↑)
  // stops it flickering when the header height change nudges the scroll position.
  const [condensed, setCondensed] = useState(false);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      setCondensed((was) => (was ? y > 40 : y > 120));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    if (!panel) return;
    const el = dialog.current;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el?.showModal();
    if (panel === "search") el?.querySelector<HTMLInputElement>("input")?.focus();
    return () => { el?.close(); document.body.style.overflow = previous; };
  }, [panel]);
  return <>
    <div id="store-top" />
    {announcement && (
      <div className="tr-announcement">
        <div className="tr-announcement-track">
          <div className="tr-announcement-group">
            <span>{announcement}</span>
            {Array.from({ length: 5 }, (_, i) => (
              <span key={i} aria-hidden="true">{announcement}</span>
            ))}
          </div>
          <div className="tr-announcement-group" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i}>{announcement}</span>
            ))}
          </div>
        </div>
      </div>
    )}
    <a className="tr-skip" href="#store-main">Skip to content</a>
    <header className={`tr-header${minimal ? " is-minimal" : ""}${productChat ? " has-product-chat" : ""}${condensed ? " is-condensed" : ""}`}>
      <div className="tr-header-main">
        <nav className="tr-header-left" aria-label="Main navigation">
          {minimal ? (
            <>
              <Link to="/shop" className={loc.pathname === "/shop" ? "tr-nav-active" : undefined}>Shop all</Link>
              <Link to="/track" className={isTrackActive ? "tr-nav-active" : undefined}>Track order</Link>
            </>
          ) : (
            <>
              <Link to="/shop?isNew=true" className={isNewActive ? "tr-nav-active" : undefined}>New arrivals</Link>
              <Link to="/#aesthetics" className={isAestheticActive ? "tr-nav-active" : undefined}>Shop by aesthetic</Link>
              <Link to="/track" className={isTrackActive ? "tr-nav-active" : undefined}>Track order</Link>
            </>
          )}
        </nav>
        <button className="tr-menu-button" onClick={() => setPanel("menu")} aria-label="Open menu" aria-haspopup="dialog">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 7h18M3 12h18M3 17h18" /></svg>
        </button>
        <Link className="tr-wordmark" to="/" aria-label="Threadrop home">Threadrop</Link>
        <div className="tr-header-right">
          <button onClick={() => setPanel("search")} aria-label="Search" aria-haspopup="dialog"><SearchIcon/><span>Search</span></button>
          <Link to="/bag" className={`tr-bag-link${bump ? " is-bumped" : ""}${isBagActive ? " tr-nav-active" : ""}`} aria-label={`Bag (${count})`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M5 7h14l1 14H4L5 7Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>
            <span className="tr-bag-label">Bag</span> ({count})
          </Link>
        </div>
      </div>
      {!minimal && !hideCollectionNav && (
        <nav className="tr-collection-nav" aria-label="Shop aesthetics">
          {aesthetics.map((a) => <Link key={a.slug} to={a.href} className={activeAesthetic === a.slug ? "tr-nav-active" : undefined}>{a.name}</Link>)}
          <Link to="/shop" className={isShopAllActive ? "tr-nav-active" : undefined}>Shop all <span aria-hidden="true">↗</span></Link>
        </nav>
      )}
    </header>
    <dialog ref={dialog} className="tr-home-dialog" aria-labelledby="home-dialog-title" onKeyDown={keepDialogFocus} onClose={() => setPanel(null)} onClick={(e) => { if (e.target === e.currentTarget) setPanel(null); }}>
      <div className="tr-dialog-content">
        <div className="tr-dialog-heading">
          <h2 id="home-dialog-title">{panel === "search" ? "Find your next obsession" : "Find your aesthetic"}</h2>
          <button autoFocus={panel === "menu"} onClick={() => setPanel(null)} aria-label="Close dialog">×</button>
        </div>
        {panel === "search" ? (
          <form role="search" onSubmit={(e) => {
            e.preventDefault();
            const value = String(new FormData(e.currentTarget).get("q") ?? "").trim();
            if (value) { setPanel(null); navigate(`/shop?q=${encodeURIComponent(value)}`); }
          }}>
            <label htmlFor="home-search">Search pieces, collections or aesthetics</label>
            <div className="tr-input-row">
              <input id="home-search" name="q" type="search" required autoFocus placeholder="Try dark, grunge, hoodie…"/>
              <button className="tr-button" type="submit">Search <Arrow/></button>
            </div>
          </form>
        ) : (
          <nav aria-label="Mobile navigation">
            {collections.map(c => <Link key={c.slug} to={`/shop?collection=${encodeURIComponent(c.slug)}`} onClick={() => setPanel(null)}>{c.name}<Arrow/></Link>)}
            <Link to="/shop?isNew=true" onClick={() => setPanel(null)}>New arrivals <Arrow/></Link>
            {aesthetics.map((a) => <Link key={a.slug} to={a.href} onClick={() => setPanel(null)}>{a.name}<Arrow/></Link>)}
            <Link to="/shop" onClick={() => setPanel(null)}>Shop all <Arrow/></Link>
            <Link to="/bag" onClick={() => setPanel(null)}>Your bag ({count}) <Arrow/></Link>
            <Link to="/track" onClick={() => setPanel(null)}>Track your order <Arrow/></Link>
          </nav>
        )}
      </div>
    </dialog>
  </>;
}

export function HomeFooter({ aesthetics, collections = [], settings, minimal = false }: { aesthetics: Aesthetics; collections?: StoreCollection[]; settings?: PublicSettings; minimal?: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const busy = useRef(false);
  return <footer className="tr-footer">
    {!minimal && (
      <section className="tr-newsletter" aria-labelledby="home-newsletter-title">
        <div>
          <p className="tr-kicker">Never miss a drop</p>
          <h2 id="home-newsletter-title">Get on the list.</h2>
          <p>New drops. Underground favorites. Straight to your inbox.</p>
        </div>
        <form onSubmit={async (e) => {
          e.preventDefault();
          if (busy.current || state === "done") return;
          const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
          busy.current = true;
          setState("busy");
          try { await api("/api/subscribe", { body: { email } }); setState("done"); }
          catch { setState("error"); }
          finally { busy.current = false; }
        }}>
          <label htmlFor="home-email">Your email address</label>
          <div className="tr-input-row">
            <input id="home-email" name="email" type="email" autoComplete="email" placeholder="you@email.com" required disabled={state === "done"}/>
            <button type="submit" className="tr-button" disabled={state === "busy" || state === "done"}>
              {state === "busy" ? "Joining…" : state === "done" ? "You’re in" : "Sign me up"}<Arrow/>
            </button>
          </div>
          <p className="tr-newsletter-note">By signing up, you agree to receive Threadrop marketing emails. Unsubscribe anytime.</p>
          {state === "done" && <p role="status">You’re on the list. See you after hours.</p>}
          {state === "error" && <p role="alert">Couldn’t sign you up. Please try again.</p>}
        </form>
      </section>
    )}
    <div className="tr-footer-main">
      <div className="tr-footer-brand">
        <Link className="tr-wordmark" to="/">Threadrop</Link>
        <p>Wear your aesthetic.</p>
        <p>Graphic tees, hoodies and layers.<br/>For your own kind of world.</p>
      </div>
      <div>
        <h3>Shop</h3>
        <Link to="/shop?isNew=true">New arrivals</Link>
        <Link to="/shop?type=Tee">Graphic tees</Link>
        <Link to="/shop?type=Longsleeve">Longsleeves</Link>
        <Link to="/shop?type=Hoodie">Hoodies</Link>
        <Link to="/shop">Shop everything</Link>
      </div>
      <div>
        {(aesthetics.length > 0 || collections.length > 0) && <h3>{aesthetics.length > 0 ? 'Find your aesthetic' : 'Shop collections'}</h3>}
        {aesthetics.length > 0 ? aesthetics.map((a) => <Link key={a.slug} to={a.href}>{a.name}</Link>) : collections.map(c => <Link key={c.slug} to={`/shop?collection=${encodeURIComponent(c.slug)}`}>{c.name}</Link>)}
      </div>
      <div>
        <h3>Need a hand?</h3>
        <Link to="/track">Track your order</Link>
        <Link to="/bag">Your bag</Link>
        <Link to="/#home-order-info">Shipping &amp; made to order</Link>
        <a href={`mailto:${settings?.contactEmail || "hello@threadrop.com"}`}>Contact us</a>
      </div>
    </div>
    <div className="tr-footer-bottom">
      <span>© {COPYRIGHT_YEAR} Threadrop</span>
      <span>United States · USD $</span>
      <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Back to top ↑</button>
    </div>
  </footer>;
}
