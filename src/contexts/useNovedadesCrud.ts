import { useCallback } from 'react'
import type { Novedad } from '@/types'
import { uid } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { borrarImagenMedia } from './storage'
import { mapNovedadToSupabase } from './mappers'
import type { Canal } from './useAviso'
import { recortar } from './texto'
import { estaProgramada } from './programado'

type Aviso = ReturnType<typeof import('./useAviso').useAviso>

// Guarda la novedad y devuelve null si salió bien, o el motivo.
//
// Antes, si el guardado completo fallaba, reintentaba en silencio con una
// versión recortada (la de "por si la migración no se corrió") que dejaba
// afuera, entre otras cosas, la fecha de publicación programada y los
// destinatarios. Resultado: una novedad programada salía publicada al instante
// —y sin avisar a nadie, porque estaba programada—, y una dirigida a pocas
// personas quedaba visible para todos. Las migraciones están corridas hace
// rato; si algo falla hay que verlo, no esconderlo.
async function persistir(nov: Novedad, modo: 'insert' | 'upsert'): Promise<string | null> {
  if (!supabase) return 'No hay conexión con el servidor.'
  const fila = mapNovedadToSupabase(nov)
  const { error } = modo === 'insert'
    ? await supabase.from('fno_novedades').insert(fila)
    : await supabase.from('fno_novedades').upsert(fila)
  if (!error) return null
  console.error(`[supabase] ${modo} fno_novedades:`, error.message, error.code)
  return `No se pudo guardar la novedad (${error.message}).`
}

export function useNovedadesCrud({ setNovedades, novedadesRef, aviso }: {
  setNovedades: React.Dispatch<React.SetStateAction<Novedad[]>>
  novedadesRef: React.MutableRefObject<Novedad[]>
  aviso: Aviso
}) {
  const avisar = useCallback((n: Novedad, canales: Canal[], esEdicion = false) => {
    const verbo = esEdicion ? 'Novedad actualizada' : 'Nueva novedad publicada'
    aviso({
      titulo: n.titulo,
      destinatarios: n.destinatarios,
      canales,
      textoApp: `${verbo}: ${n.titulo}`,
      // En el push el título va como título del aviso y el contenido como
      // cuerpo: es lo que se lee en la pantalla bloqueada.
      push: {
        titulo: esEdicion ? `${n.titulo} (actualizada)` : n.titulo,
        cuerpo: recortar(n.contenido),
        url: '/dashboard/comunicaciones',
      },
      emailType: 'novedad_publicada',
      emailData: emails => ({
        titulo: n.titulo, contenido: n.contenido, autor: n.autor,
        imagen: n.imagen ?? '', emails: emails.join(','),
      }),
    })
  }, [aviso])

  // Devuelven null si se guardó, o el motivo. El aviso sale recién después de
  // guardar: si no, se avisaba de algo que después no existía.
  const addNovedad = useCallback(async (n: Omit<Novedad, 'id'>, canales: Canal[] = []): Promise<string | null> => {
    // Programada: los canales se guardan en la fila y el aviso lo manda el cron
    // cuando llegue la hora. Avisar ahora sería contar lo que todavía no se ve.
    const programada = estaProgramada(n)
    const nueva: Novedad = {
      ...n,
      id: uid(),
      avisoCanales: programada ? canales : undefined,
    }
    setNovedades(prev => [nueva, ...prev])
    const error = await persistir(nueva, 'insert')
    if (error) {
      setNovedades(prev => prev.filter(x => x.id !== nueva.id))
      return error
    }
    if (!programada) avisar(nueva, canales)
    return null
  }, [setNovedades, avisar])

  const updateNovedad = useCallback(async (id: string, data: Partial<Omit<Novedad, 'id'>>, canales: Canal[] = []): Promise<string | null> => {
    const existente = novedadesRef.current.find(n => n.id === id)
    if (!existente) return 'No se encontró la novedad. Recargá la página.'
    setNovedades(prev => prev.map(n => n.id === id ? { ...n, ...data } : n))
    const full: Novedad = { ...existente, ...data }
    const programada = estaProgramada(full)
    if (programada) full.avisoCanales = canales
    const error = await persistir(full, 'upsert')
    if (error) {
      setNovedades(prev => prev.map(n => n.id === id ? existente : n))
      return error
    }
    if (!programada) avisar(full, canales, true)
    return null
  }, [setNovedades, novedadesRef, avisar])

  const deleteNovedad = useCallback((id: string) => {
    // La imagen se borra junto con la fila: antes quedaba en el bucket para
    // siempre, sin nada que la referenciara.
    borrarImagenMedia(novedadesRef.current.find(n => n.id === id)?.imagen)
    setNovedades(prev => prev.filter(n => n.id !== id))
    if (supabase) supabase.from('fno_novedades').delete().eq('id', id).then(({ error }) => {
      if (error) console.error('[supabase] delete fno_novedades:', error.message)
    })
  }, [setNovedades, novedadesRef])

  return { addNovedad, updateNovedad, deleteNovedad }
}
