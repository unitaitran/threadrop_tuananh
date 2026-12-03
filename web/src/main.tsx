import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import './product-media.css'
// Ops design system: tokens + primitive. Phải sau index.css để thắng cascade.
import './ops/tokens.css'
import './ops/design-system.css'
import { AuthProvider } from './lib/auth'
import { CartProvider } from './lib/cart'
import { ToastProvider } from './components/ui'
import { ApiError } from './lib/api'

import StoreLayout from './store/Layout'
import Home from './store/HomePage'
import { RouteLoading } from './store/experience'
import { legacyRackDestination } from './rack/rackLinks'

// Storefront routes loaded lazily for fast initial paint
const Shop = lazy(() => import('./store/ShopPage'))
const ProductPage = lazy(() => import('./store/Product'))
const Bag = lazy(() => import('./store/Bag'))
const Checkout = lazy(() => import('./store/Checkout'))
const CheckoutReturn = lazy(() => import('./store/CheckoutReturn'))
const Track = lazy(() => import('./store/Track'))
const NotFound = lazy(() => import('./store/NotFound'))

function LegacyRackRedirect() {
  const { pathname, search, hash } = useLocation()
  return <Navigate replace to={legacyRackDestination(pathname, search, hash)} />
}

// Backend vận hành tải riêng, không làm nặng storefront
const Orders = lazy(() => import('./ops/Orders'))
const Shipments = lazy(() => import('./ops/Shipments'))
const OrderDetail = lazy(() => import('./ops/OrderDetail'))
const Exceptions = lazy(() => import('./ops/Exceptions'))
const Products = lazy(() => import('./ops/Products'))
const ProductEdit = lazy(() => import('./ops/ProductEdit'))
const Suppliers = lazy(() => import('./ops/Suppliers'))
const Reports = lazy(() => import('./ops/Reports'))
const Settings = lazy(() => import('./ops/Settings'))
const StorefrontAdmin = lazy(() => import('./ops/Storefront'))
const OpsLayoutRoute = lazy(() => import('./ops/Layout').then((m) => ({ default: m.default })))
const OpsLoginRoute = lazy(() => import('./ops/Login').then((m) => ({ default: m.default })))

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/rack/*" element={<LegacyRackRedirect />} />
            <Route element={<AuthProvider scope="staff"><Suspense fallback={null}><Outlet /></Suspense></AuthProvider>}>
              <Route path="/threadropadmin" element={<OpsLoginRoute />} />
              <Route path="/ops/login" element={<Navigate to="/threadropadmin" replace />} />
              <Route path="/ops" element={<OpsLayoutRoute />}>
                <Route index element={<Navigate to="orders" replace />} />
                <Route path="orders" element={<Orders />} />
                <Route path="shipments" element={<Shipments />} />
                <Route path="orders/:id" element={<OrderDetail />} />
                <Route path="exceptions" element={<Exceptions />} />
                <Route path="products" element={<Products />} />
                <Route path="products/:id" element={<ProductEdit />} />
                <Route path="suppliers" element={<Suppliers />} />
                <Route path="reports" element={<Reports />} />
                <Route path="settings" element={<Settings />} />
                <Route path="storefront" element={<StorefrontAdmin />} />
              </Route>
            </Route>
            <Route element={<AuthProvider scope="customer"><CartProvider><Outlet /></CartProvider></AuthProvider>}>
              {/* Checkout có header riêng */}
              <Route path="/checkout" element={<Suspense fallback={<div className="storefront-root min-h-screen"><RouteLoading /></div>}><Checkout /></Suspense>} />
              <Route path="/checkout/return" element={<Suspense fallback={<div className="storefront-root min-h-screen"><RouteLoading /></div>}><CheckoutReturn /></Suspense>} />
              <Route element={<StoreLayout />}>
                <Route path="/" element={<Home />} />
                <Route path="/shop" element={<Suspense fallback={<RouteLoading />}><Shop /></Suspense>} />
                <Route path="/p/:slug" element={<Suspense fallback={<RouteLoading />}><ProductPage /></Suspense>} />
                <Route path="/bag" element={<Suspense fallback={<RouteLoading />}><Bag /></Suspense>} />
                <Route path="/track" element={<Suspense fallback={<RouteLoading />}><Track /></Suspense>} />
                <Route path="*" element={<Suspense fallback={<RouteLoading />}><NotFound /></Suspense>} />
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
)
