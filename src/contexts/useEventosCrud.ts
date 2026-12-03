import { useCallback } from 'react'
import type { Evento } from '@/types'
import { uid, formatFecha } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { borrarImagenMedia } from './storage'
import * as initial from '@/lib/mockData'
import { mapEventoToSupabase } from './mappers'
import type { Canal } from './useAviso'
import { recortar } from './texto'
import { estaProgramada } from './programado'

type Aviso = ReturnType<typeof import('./useAviso').useAviso>

// IDs de los eventos institucionales fijos (feriados, actos, jornadas) que viven
// en el código (mockData) y NO en la base. Sirve para no persistirlos ni
// duplicarlos al sincronizar.
export const EVENTOS_FIJOS_IDS = new Set(initial.eventos.map(e => e.id))

// Guarda el evento y devuelve null si salió bien, o el motivo.
//
// Antes, si el guardado completo fallaba, reintentaba en silencio con una
// versión recortada que dejaba afuera la fecha de publicación programada, los
// destinatarios, la hora y la repetición: un evento programado salía publicado
// al instante y sin avisar a nadie, y uno privado quedaba a la vista de todos.
// Fue exactamente lo que se vio: "lo programo y a los segundos se publica".
async function persistir(ev: Evento, modo: 'insert' | 'upsert'): Promise<string | null> {
  if (!supabase) return 'No hay conexión con el servidor.'
  const fila = mapEventoToSupabase(ev)
  const { error } = modo === 'insert'
    ? await supabase.from('fno_eventos').insert(fila)
    : await supabase.from('fno_eventos').upsert(fila)
  if (!error) return null
  console.error(`[supabase] ${modo} fno_eventos:`, error.message, error.code)
  return `No se pudo guardar el evento (${error.message}).`
}

const porFecha = (a: Evento, b: Evento) => a.fecha.localeCompare(b.fecha)

export function useEventosCrud({ setEventos, eventosRef, aviso }: {
  setEventos: React.Dispatch<React.SetStateAction<Evento[]>>
  eventosRef: React.MutableRefObject<Evento[]>
  aviso: Aviso
}) {
  const avisar = useCallback((ev: Evento, canales: Canal[], esEdicion = false) => {
    const verbo = esEdicion ? 'Evento actualizado' : 'Nuevo evento'
    aviso({
      titulo: ev.titulo,
      destinatarios: ev.destinatarios,
      canales,
      // La fecha va formateada: en la campanita se leía "2026-09-10" pegado al
      // título, y un aviso que hay que descifrar no sirve de aviso.
      textoApp: `📅 ${verbo}: ${ev.titulo} · ${formatFecha(ev.fecha)}${ev.hora ? `, ${ev.hora}` : ''}`,
      push: {
        titulo: esEdicion ? `${ev.titulo} (actualizado)` : ev.titulo,
        cuerpo: recortar([
          `📅 ${formatFecha(ev.fecha)}${ev.hora ? `, ${ev.hora}` : ''}`,
          ev.descripcion,
        ].filter(Boolean).join(' — ')),
        // Al evento, no a Comunicaciones: es un evento del calendario. Con el id
        // la app abre esa ficha directamente en vez de dejarte en el mes.
        url: `/dashboard/eventos?ev=${ev.id}`,
      },
      emailType: 'evento_notificacion',
      emailData: emails => ({
        emails: emails.join(','),
        titulo: ev.titulo, descripcion: ev.descripcion ?? '',
        fecha: formatFecha(ev.fecha), hora: ev.hora ?? '', imagen: ev.imagen ?? '',
        // La repetición NO viaja: cada cuánto se repite un evento es
        // configuración interna del calendario, no información para quien lo
        // recibe. Al empleado le importa la fecha de ESTE evento.
        eventoId: ev.id,
        esEdicion: esEdicion ? '1' : '',
      }),
    })
  }, [aviso])

  // Devuelven null si se guardó, o el motivo. El aviso sale recién después de
  // guardar: si no, se avisaba de algo que después no existía.
  const addEvento = useCallback(async (e: Omit<Evento, 'id'>, canales: Canal[] = []): Promise<string | null> => {
    // Igual que en novedades: si está programado, el aviso lo manda el cron.
    const programado = estaProgramada(e)
    const nuevo: Evento = {
      ...e,
      id: uid(),
      avisoCanales: programado ? canales : undefined,
    }
    setEventos(prev => [...prev, nuevo].sort(porFecha))
    const error = await persistir(nuevo, 'insert')
    if (error) {
      setEventos(prev => prev.filter(x => x.id !== nuevo.id))
      return error
    }
    if (!programado) avisar(nuevo, canales)
    return null
  }, [setEventos, avisar])

  const updateEvento = useCallback(async (id: string, data: Partial<Omit<Evento, 'id'>>, canales: Canal[] = []): Promise<string | null> => {
    const existente = eventosRef.current.find(e => e.id === id)
    if (!existente) return 'No se encontró el evento. Recargá la página.'
    // Los fijos viven en mockData, no en la base: editarlos no se puede
    // persistir y el siguiente sync los devuelve como estaban.
    if (EVENTOS_FIJOS_IDS.has(id)) {
      return 'Los feriados y actos institucionales están fijados en el sistema y no se pueden editar.'
    }
    setEventos(prev => prev.map(e => e.id === id ? { ...e, ...data } : e).sort(porFecha))
    const full: Evento = { ...existente, ...data }
    const programado = estaProgramada(full)
    if (programado) full.avisoCanales = canales
    const error = await persistir(full, 'upsert')
    if (error) {
      setEventos(prev => prev.map(e => e.id === id ? existente : e).sort(porFecha))
      return error
    }
    if (!programado) avisar(full, canales, true)
    return null
  }, [setEventos, eventosRef, avisar])

  const deleteEvento = useCallback((id: string) => {
    if (EVENTOS_FIJOS_IDS.has(id)) {
      alert('Los feriados y actos institucionales están fijados en el sistema y no se pueden eliminar.')
      return
    }
    borrarImagenMedia(eventosRef.current.find(e => e.id === id)?.imagen)
    setEventos(prev => prev.filter(e => e.id !== id))
    if (supabase) {
      supabase.from('fno_eventos').delete().eq('id', id).then(({ error }) => {
        if (error) {
          console.error('[supabase] delete fno_eventos:', error.message, error.code)
          alert(`No se pudo eliminar el evento de la base de datos: ${error.message}`)
        }
      })
    }
  }, [setEventos])

  return { addEvento, updateEvento, deleteEvento }
}
