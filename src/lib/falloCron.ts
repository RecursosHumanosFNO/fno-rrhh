import * as Sentry from '@sentry/nextjs'

/**
 * Registra que una tarea automática (cron) falló, donde alguien lo vea.
 *
 * Hasta ahora los crons sólo hacían console.error: queda en los logs de Vercel,
 * que nadie mira, y en el plan Hobby Vercel no avisa nada. Así, un día sin
 * saludos de cumpleaños o un lunes sin reporte pasaban sin que nadie supiera.
 * Sentry sí manda un mail cuando aparece un error nuevo.
 *
 * Al mensaje va sólo el texto del error, nunca datos de empleados: Sentry es un
 * servicio externo.
 */
export function falloCron(cron: string, que: string, error?: unknown) {
  const motivo = error instanceof Error
    ? error.message
    : typeof error === 'object' && error && 'message' in error
      ? String((error as { message: unknown }).message)
      : error !== undefined ? String(error) : ''
  console.error(`[cron/${cron}] ${que}`, motivo)
  Sentry.captureMessage(`Cron ${cron}: ${que}${motivo ? ` — ${motivo}` : ''}`, {
    level: 'error',
    tags: { cron },
  })
}
