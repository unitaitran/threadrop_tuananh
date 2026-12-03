import './banner.css';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import type { PublicSettings } from '../../lib/types';
import { ErrorState, Loading } from '../../components/ui';
import { useDocumentVisible, useMedia } from '../../rack/rackSceneMode';
import { Arrow } from './HomeChrome';
import { useHomeBanners, type HomeBanner } from './useStoreContent';

export default function HomeCampaign() {
  const banners = useHomeBanners();
  const settings = useQuery({ queryKey: ['settings-public'], queryFn: () => api<PublicSettings>('/api/settings/public'), staleTime: 0 });
  const [position, setPosition] = useState({ signature: '', index: 0 });
  const [paused, setPaused] = useState(false);
  const [manualPlay, setManualPlay] = useState<boolean>();
  const [visible, setVisible] = useState(false);
  const section = useRef<HTMLElement>(null);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const documentVisible = useDocumentVisible();
  const slides = banners.data?.banners ?? [];
  const signature = slides.map(b => b.id).join(',');
  const index = position.signature === signature ? position.index : 0;
  const playing = manualPlay ?? !reduced;
  useEffect(() => {
    const element = section.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, [signature]);
  useEffect(() => {
    if (slides.length < 2 || paused || !playing || !visible || !documentVisible) return;
    const timer = window.setInterval(() => setPosition(p => ({ signature, index: ((p.signature === signature ? p.index : 0) + 1) % slides.length })), 6000);
    return () => window.clearInterval(timer);
  }, [slides.length, paused, playing, visible, documentVisible, signature]);
  if (banners.isPending || (slides.length === 0 && settings.isPending)) return <div className="tr-state"><Loading label="Loading banners"/></div>;
  if (banners.isError) return <div className="tr-state"><ErrorState error={banners.error} retry={() => banners.refetch()}/></div>;
  if (slides.length === 0 && settings.isError) return <div className="tr-state"><ErrorState error={settings.error} retry={() => settings.refetch()}/></div>;
  const s = settings.data;
  const banner: HomeBanner = slides[index % slides.length] ?? {
    id: 0, title: s?.heroTitle ?? '', text: s?.heroText ?? '', tag: s?.heroTag ?? '', kicker: s?.heroKicker ?? '',
    imageUrl: s?.heroImageUrl, ctaText: s?.heroCta ?? '', ctaLink: '/shop',
  };
  if (!banner.title && !banner.text && !banner.imageUrl && !banner.mobileImageUrl && !banner.ctaText) return null;
  return <section className="tr-hero tr-config-hero" ref={section} aria-label="Store highlights" aria-roledescription={slides.length > 1 ? 'carousel' : undefined}
    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false); }}>
    {(banner.imageUrl || banner.mobileImageUrl) && <picture key={banner.id} className={!banner.imageUrl ? 'tr-banner-mobile-only' : undefined}>
      {banner.mobileImageUrl && <source media="(max-width: 600px)" srcSet={banner.mobileImageUrl}/>}
      <img className="tr-hero-photo" src={banner.imageUrl || banner.mobileImageUrl || undefined} alt={banner.title || banner.kicker || 'Store collection'} loading="lazy" decoding="async"/>
    </picture>}
    <div className="tr-hero-shade"/>
    <div className="tr-hero-copy" key={`copy-${banner.id}`}>
      {banner.tag && <p className="tr-kicker">{banner.tag}</p>}
      {banner.title && <h2>{banner.title}</h2>}
      {banner.text && <p className="tr-hero-note">{banner.text}</p>}
      {banner.kicker && <p className="tr-kicker">{banner.kicker}</p>}
      {banner.ctaText && banner.ctaLink && <Link className="tr-button" to={banner.ctaLink}>{banner.ctaText} <Arrow/></Link>}
    </div>
    {slides.length > 1 && <div className="tr-banner-controls" aria-label="Banner controls">
      {slides.map((slide, i) => <button key={slide.id} type="button" className="tr-banner-dot" aria-label={`Go to banner ${i + 1}`} aria-current={index === i ? 'true' : undefined} onClick={() => setPosition({ signature, index: i })}><span/></button>)}
      <button type="button" className="tr-banner-pause" aria-label={playing ? 'Pause banners' : 'Play banners'} onClick={() => setManualPlay(!playing)}>{playing ? 'Pause' : 'Play'}</button>
    </div>}
  </section>;
}
