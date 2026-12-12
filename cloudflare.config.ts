import { bindings, defineConfig, triggers } from 'cf/config'

const hostname = process.env.MMRV_HOSTNAME

export default defineConfig({
  worker: {
    name: 'mmrv-garage',
    entrypoint: './src/index.js',
    compatibilityDate: '2026-12-08',
    workersDev: false,
    previewUrls: false,
    domains: hostname ? [hostname] : [],
    assets: { runWorkerFirst: true, htmlHandling: 'none', notFoundHandling: 'none' },
    triggers: [triggers.scheduled({ schedule: '* * * * *' })],
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { invocationLogs: false },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: 'mmrv-garage', id: process.env.MMRV_D1_ID }),
      MEDIA: bindings.r2({ name: 'mmrv-media' }),
      GARAGE_KEY: bindings.secret(),
      QUOTEIQ_MCP_URL: bindings.secret(),
      QUOTEIQ_TOKEN: bindings.secret(),
      FEED_TOKEN: bindings.secret(),
      ACCESS_TEAM: bindings.secret(),
      ACCESS_AUD: bindings.secret(),
      OWNER_EMAIL: bindings.secret(),
      PORTAL_ORIGIN: bindings.secret(),
      QUEUE_TOKEN: bindings.secret(),
      QUEUE_CLIENT_ID: bindings.secret(),
      QUEUE_CLIENT_SECRET: bindings.secret(),
    },
  },
})
