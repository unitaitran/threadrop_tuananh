import { useEffect, useState } from 'react'

export type Mode = { kind: '3d'; checkFps: boolean } | { kind: '2d'; reason: 'forced' | 'reduced-motion' | 'webgl' | 'slow' | 'error' }

export function initialMode(respectMotion = false): Mode {
  const q = new URLSearchParams(window.location.search).get('rack')
  if (q === '2d') return { kind: '2d', reason: 'forced' }
  if ((respectMotion || q !== '3d') && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return { kind: '2d', reason: 'reduced-motion' }
  try {
    const c = document.createElement('canvas')
    if (!(c.getContext('webgl2') || c.getContext('webgl'))) return { kind: '2d', reason: 'webgl' }
  } catch {
    return { kind: '2d', reason: 'webgl' }
  }
  return { kind: '3d', checkFps: q !== '3d' }
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}

export function useDocumentVisible() {
  const [visible, setVisible] = useState(() => !document.hidden)
  useEffect(() => {
    const onVisibility = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
  return visible
}

