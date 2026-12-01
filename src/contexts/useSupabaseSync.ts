import { useCallback, useEffect, useState } from 'react'
import * as initial from '@/lib/mockData'
import { supabase } from '@/lib/supabase'
import {
  mapSupabaseToEmpleado,
  mapSupabaseToEvento,
  mapSupabaseToFirma,
  mapSupabaseToNotif,
  mapSupabaseToNovedad,
  mapSupabaseToPending,
  mapSupabaseToRecibo,
  mapSupabaseToRegistroNovedad,
  mapSupabaseToSolicitud,
  mapSupabaseToTicket,
  mapSupabaseToUser,
} from './mappers'
import { EVENTOS_FIJOS_IDS } from './useEventosCrud'
import { useRefEspejo } from './useRefEspejo'
import type { Setters } from './setters'
import { authFetch } from '@/lib/authFetch'
import { fusionarDetalle, conservarSensibles, type DetalleEmpleado } from './detalleEmpleados'

// Fallback lento. OJO: NO bajar este intervalo — un polling de 30s descargaba
// toda la base ~120 veces/hora por pestaña y reventó la cuota de egress de
// Supabase. Los cambios en vivo ya llegan por Realtime; esto es red de seguridad.
const INTERVALO_SYNC_MS = 600_000

// Tope por tabla para el sync completo.
//
// Antes seis tablas se traian con select('*') sin limite. Todas son append-only:
// recibos crece a empleados x 12 por año, y solicitudes, tickets, firmas y
// registros al ritmo de uso. Sin techo, el sync —que corre cada diez minutos por
// pestaña— iba a repetir en cámara lenta el incidente de egress de 2026.
//
// 2000 está muy por encima del volumen actual justamente para que el tope no le
// esconda datos a nadie hoy. El día que una tabla lo alcance hay que paginar de
// verdad (traer el último año y cargar el histórico bajo demanda), y para eso
// está el aviso.
const TOPE = 2000

/**
 * authFetch, pero sin salir a pedir nada cuando no hay sesión.
 *
 * Este sync corre también en /login y /registro, donde todavía no hay con qué
 * autenticarse. Las rutas privadas contestaban 401 y el resultado se descartaba
 * igual, así que el pedido no servía para nada: sólo gastaba una ida y vuelta
 * por visita y dejaba un error rojo en la consola que parecía —y nos hizo
 * perseguir— una falla del portal.
 *
 * El resultado es el mismo que antes (null), por eso no cambia lo que se ve.
 */
async function fetchPrivado(url: string): Promise<unknown | null> {
  if (!supabase) return null
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) return null
    const r = await authFetch(url)
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}

function avisaMax(nombre: string, filas: unknown[] | null) {
  if (filas && filas.length >= TOPE) {
    console.warn(`[sync] ${nombre} llegó al tope de ${TOPE} filas: el sync está recortando datos. Hay que paginar.`)
  }
}

/**
 * Trae todas las tablas de Supabase y las vuelca en el estado del contexto.
 *
 * Corre al montar, al volver a la pestaña y cada diez minutos.
 *
 * `syncFromSupabase` mantiene identidad estable a propósito: el efecto de
 * Realtime lo tiene como dependencia, así que si cambiara en cada render el
 * canal se desarmaría y rearmaría sin parar. Por eso los setters entran por un
 * ref en vez de por el array de dependencias.
 */
export function useSupabaseSync(setters: Setters) {
  const [synced, setSynced] = useState(false)
  const settersRef = useRefEspejo(setters)

  const syncFromSupabase = useCallback(async () => {
    if (!supabase) return
    const s = settersRef.current
    try {
      const [usersRes, pendingRes, empRes, solRes, recRes, novRes, tickRes, notifRes, evtRes, firmasRes, regNovRes, detalleRes] = await Promise.all([
        supabase.from('fno_users').select('id, email, role, empleado_id'),
        // Los registros pendientes traen DNI y teléfono, y este sync corre
        // también en /login y /registro, sin sesión: por eso ya no salen por la
        // anon key sino por una ruta que mira el rol en el JWT y le devuelve
        // una lista vacía a quien no maneja RRHH.
        fetchPrivado('/api/pendientes'),
        // Sólo el directorio: lo que cualquier compañero legítimamente
        // necesita (nombre, sector, cargo, foto, cumpleaños). El DNI, el CBU,
        // la dirección y la desvinculación salieron de acá y llegan por
        // /api/empleados-detalle, que mira el rol real en el JWT — antes venían
        // todos en este select y la separación existía sólo en la pantalla.
        //
        // Tiene que ser un literal: Supabase infiere el tipo de la fila a
        // partir del string, y con una constante devuelve GenericStringError.
        supabase.from('fno_empleados').select('id, nombre, apellido, email, fecha_nacimiento, sector, cargo, cargos_extra, estado, foto, foto_cover'),
        // Estas tablas son append-only y crecen para siempre. El tope es una
        // red contra el crecimiento sin fin, no un recorte de lo que se ve: los
        // números están holgados respecto del volumen actual a propósito, para
        // no esconderle a nadie un recibo viejo. Si alguno se alcanza, avisaMax
        // lo grita por consola — un recorte silencioso se lee como "está todo".
        supabase.from('fno_solicitudes').select('*').order('fecha_creacion', { ascending: false }).limit(TOPE),
        supabase.from('fno_recibos').select('*').order('fecha_subida', { ascending: false }).limit(TOPE),
        supabase.from('fno_novedades').select('*').order('fecha_publicacion', { ascending: false }).limit(TOPE),
        supabase.from('fno_tickets').select('*').order('fecha_creacion', { ascending: false }).limit(TOPE),
        supabase.from('fno_notifs').select('*').order('fecha', { ascending: false }).limit(200),
        supabase.from('fno_eventos').select('*'),
        supabase.from('fno_recibo_firmas').select('*').order('firmado_en', { ascending: false }).limit(TOPE),
        supabase.from('fno_registros_novedad').select('*').order('creado_en', { ascending: false }).limit(TOPE),
        // Fuera del Promise.all no: se pide en paralelo con el resto para no
        // sumarle otra vuelta al sync. Si falla, el directorio igual se muestra
        // y lo sensible queda vacío — degradado, no roto.
        fetchPrivado('/api/empleados-detalle'),
      ])

      // Supabase es siempre la fuente de verdad — actualizar aunque el array
      // venga vacío, porque así se reflejan también los borrados.
      if (usersRes.data) s.setUsers(usersRes.data.map(mapSupabaseToUser))
      if (Array.isArray(pendingRes)) s.setPending(pendingRes.map(mapSupabaseToPending))
      if (empRes.data) {
        const directorio = empRes.data.map(r => mapSupabaseToEmpleado(r as Record<string, unknown>))
        const detalle = (detalleRes as { empleados?: DetalleEmpleado[] } | null)?.empleados
        // Si el detalle no llegó (un corte, un error del servidor), se conservan
        // los datos sensibles que ya estaban en memoria. Antes se reemplazaba
        // todo por el directorio solo, y DNI, CBU y contacto quedaban vacíos en
        // pantalla —con el cartel de "datos faltantes"— hasta el próximo sync.
        if (detalle) s.setEmpleados(fusionarDetalle(directorio, detalle))
        else s.setEmpleados(prev => {
          const porId = new Map(prev.map(e => [e.id, e]))
          return directorio.map(e => conservarSensibles(e, porId.get(e.id)))
        })
      }
      avisaMax('fno_solicitudes', solRes.data)
      avisaMax('fno_recibos', recRes.data)
      avisaMax('fno_tickets', tickRes.data)
      avisaMax('fno_recibo_firmas', firmasRes.data)
      avisaMax('fno_registros_novedad', regNovRes.data)
      avisaMax('fno_novedades', novRes.data)

      if (solRes.data) s.setSolicitudes(solRes.data.map(mapSupabaseToSolicitud))
      if (recRes.data) s.setRecibos(recRes.data.map(mapSupabaseToRecibo))
      if (novRes.data) s.setNovedades(novRes.data.map(mapSupabaseToNovedad))
      if (tickRes.data) s.setTickets(tickRes.data.map(mapSupabaseToTicket))
      if (notifRes.data) s.setNotifications(notifRes.data.map(mapSupabaseToNotif))
      if (firmasRes.data) s.setFirmas(firmasRes.data.map(mapSupabaseToFirma))
      if (regNovRes.data) s.setRegistrosNovedad(regNovRes.data.map(mapSupabaseToRegistroNovedad))

      // Eventos: los feriados y actos viven en el código; de la base salen sólo
      // los custom, filtrando cualquier fijo que se haya colado como fila.
      if (evtRes.data) {
        const custom = evtRes.data
          .filter(r => !EVENTOS_FIJOS_IDS.has(r.id as string))
          .map(mapSupabaseToEvento)
        s.setEventos([...initial.eventos, ...custom].sort((a, b) => a.fecha.localeCompare(b.fecha)))
      }
    } catch (e) {
      console.error('[sync] Supabase sync error:', e)
    } finally {
      setSynced(true)
    }
    // settersRef es un ref: su identidad no cambia nunca.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    syncFromSupabase()

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      syncFromSupabase()
      // Pedirle al canal de Realtime que se rearme: el WebSocket se cae al
      // pasar a background, cosa habitual en iOS Safari y dentro de la PWA.
      window.dispatchEvent(new Event('fno:reconnect-realtime'))
    }
    document.addEventListener('visibilitychange', onVisible)

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') syncFromSupabase()
    }, INTERVALO_SYNC_MS)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(interval)
    }
  }, [syncFromSupabase])

  return { synced, syncFromSupabase }
}
