import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// Dev: proxy /api và /uploads sang .NET API (mặc định http://localhost:5080)
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.VITE_API_PROXY || 'http://localhost:5080'
  const r2Target = (env.VITE_R2_PUBLIC_BASE_URL || 'https://pub-d942661f61d5453db47c9eac8ae33117.r2.dev').replace(/\/+$/, '')
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5180,
      strictPort: true,
      proxy: {
        '/api': target,
        '/uploads': target,
        '/r2': { target: r2Target, changeOrigin: true, rewrite: (p) => p.replace(/^\/r2/, '') },
      },
    },
  }
})
