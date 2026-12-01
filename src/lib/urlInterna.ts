/**
 * Un link que se puede guardar en una notificación: sólo pantallas del propio
 * portal. Cualquier otra cosa devuelve null y la notificación queda sin link.
 *
 * Como cualquier empleado puede dejarle una notificación a RRHH, si el link se
 * guardara tal cual alcanzaba con mandar una que dijera "Nueva solicitud…"
 * apuntando a una página falsa de login: RRHH la tocaba en la campanita y
 * salía del portal sin darse cuenta.
 */
export function urlInterna(url: unknown): string | null {
  if (typeof url !== 'string') return null
  const limpia = url.trim()
  if (!limpia.startsWith('/dashboard')) return null
  // "//otro-sitio" o "/\otro-sitio" el navegador los toma como otro dominio.
  if (limpia.startsWith('//') || limpia.includes('\\')) return null
  return limpia.slice(0, 300)
}
