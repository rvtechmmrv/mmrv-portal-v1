import { existsSync } from 'node:fs'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

// Vite would otherwise bundle the old portal's root index alongside Workers Assets.
if (existsSync('index.html')) throw new Error('Remove legacy root index.html before building.')
if (!existsSync('dist/public/index.html')) throw new Error('Run npm run build first.')

export default defineConfig({
  plugins: [cloudflare()],
  publicDir: 'dist/public',
})
