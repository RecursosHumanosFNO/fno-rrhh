// Sentry del lado del cliente.
//
// Antes esto era sentry.client.config.ts. Next lo reemplazó por este archivo, y
// el nombre viejo deja de funcionar con Turbopack — que es el compilador por
// defecto desde Next 16. Acá el build todavía usa webpack por next-pwa, así que
// el rename es para no quedar atados a esa dependencia.
import * as Sentry from '@sentry/nextjs'

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate: 0.1,
  replaysOnErrorSampleRate: 1.0,
  replaysSessionSampleRate: 0.0,
  integrations: [
    // Ante un error Sentry guarda una grabación de la pantalla. Estaba con el
    // texto y las imágenes a la vista, así que se subían a un servicio externo
    // DNI, CBU, recibos, licencias médicas y fotos de quien estuviera usando el
    // portal. La grabación sigue sirviendo para ver qué se tocó y dónde se
    // rompió; los datos quedan tapados.
    Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true }),
  ],
})

// Instrumenta las navegaciones del App Router: sin esto Sentry no puede medir
// los cambios de pantalla, que en una SPA son la mayoría de la navegación.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart
