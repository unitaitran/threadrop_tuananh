import { lazy, Suspense } from 'react'
import { RouteLoading } from './experience'

const HomePage = lazy(() => import('./HomePage'))

export default function Home() {
  return <Suspense fallback={<RouteLoading />}><HomePage /></Suspense>
}
