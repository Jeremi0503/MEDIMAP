import { hash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))

export default defineConfig(({ mode }) => {
  const { API_PROXY_TARGET = 'http://127.0.0.1:8000' } = loadEnv(
    mode,
    root,
    'API_PROXY_TARGET',
  )
  const proxy = { '/api': { target: API_PROXY_TARGET } }

  return {
    envDir: root,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'medicine-release',
        apply: 'build',
        writeBundle(options, bundle) {
          // A release with new assets must update the worker even if its logic is unchanged.
          if (!options.dir) return
          const dir = options.dir
          const publicFiles = [
            'offline.html',
            'medicine-192.png',
            'medicine-512.png',
            'medicine-mask.png',
            'appearance.js',
            'push.js',
            'app.webmanifest',
          ]
          const version = hash(
            'sha256',
            Object.keys(bundle).sort().join('|') +
              publicFiles
                .map((name) => hash('sha256', readFileSync(join(dir, name))))
                .join(''),
          ).slice(0, 16)
          const worker = join(dir, 'push.js')
          writeFileSync(
            worker,
            readFileSync(worker, 'utf8').replace(
              'medicinemap-shell-1',
              'medicinemap-shell-' + version,
            ),
          )
        },
      },
    ],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: { host: '127.0.0.1', proxy },
    preview: { host: '127.0.0.1', proxy },
  }
})
