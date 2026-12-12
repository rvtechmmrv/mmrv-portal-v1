import { startLocal } from './local.js'
const port = Number(process.env.PORT || 3000)
const origin = process.env.PREVIEW_ORIGIN || 'http://localhost:' + port
const app = await startLocal({ port, origin })
console.log(
  'Sample guest garage at ' +
    origin +
    ' and truck mode at ' +
    origin +
    '/owner. Local only, no real queue or payment links.'
)
for (const event of ['SIGINT', 'SIGTERM'])
  process.once(event, async () => {
    await app.dispose()
    process.exit()
  })
