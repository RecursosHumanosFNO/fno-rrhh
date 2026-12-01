import { useCallback } from 'react'
import type { Empleado, Solicitud, AppNotification } from '@/types'
import { uid, hoyAR, SOLICITUD_TIPO_LABEL } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { mapSolicitudToSupabase } from './mappers'
import { sendEmail } from './email'
import { authFetch } from '@/lib/authFetch'

type AddNotification = (n: Omit<AppNotification, 'id' | 'fecha' | 'leida'>) => void

function label(tipo: string): string {
  return SOLICITUD_TIPO_LABEL[tipo as keyof typeof SOLICITUD_TIPO_LABEL] ?? tipo
}

/**
 * CRUD de solicitudes.
 *
 * `empleadosRef` en vez del array: aprobar o rechazar necesita los datos del
 * empleado para el email, y leerlos del estado capturado dejaría el callback
 * atado a una versión vieja de la lista. Antes esto se resolvía llamando a
 * setEmpleados con un updater que no modificaba nada y sólo servía para espiar
 * el valor actual — un setter usado como lector, con el envío del mail metido
 * adentro. React puede invocar esos updaters más de una vez, así que los
 * efectos no tienen nada que hacer ahí.
 */
export function useSolicitudesCrud({ solicitudes, setSolicitudes, empleadosRef, addNotification }: {
  solicitudes: Solicitud[]
  setSolicitudes: React.Dispatch<React.SetStateAction<Solicitud[]>>
  empleadosRef: React.MutableRefObject<Empleado[]>
  addNotification: AddNotification
}) {
  // Devuelve null si se guardó, o el texto del problema.
  //
  // Antes mostraba la solicitud, avisaba al empleado y a RRHH y mandaba el mail
  // ANTES de saber si la base la había guardado, sin esperar la respuesta. Si
  // el guardado fallaba, RRHH recibía el aviso de una solicitud que no existía,
  // el empleado veía "enviada", y a los diez minutos desaparecía. Ahora primero
  // se guarda; el aviso y el mail salen recién después.
  const addSolicitud = useCallback(async (s: Omit<Solicitud, 'id' | 'fechaCreacion' | 'estado'>): Promise<string | null> => {
    const nueva: Solicitud = { ...s, id: uid(), estado: 'pendiente', fechaCreacion: hoyAR() }
    const tipoLabel = label(s.tipo)

    if (!supabase) return 'No hay conexión con el servidor.'
    let { error } = await supabase.from('fno_solicitudes').insert(mapSolicitudToSupabase(nueva))
    if (error) {
      console.warn('[supabase] insert fno_solicitudes (full):', error.message, error.code)
      // Reintento sin las columnas de horario, por si falta la migración.
      ;({ error } = await supabase.from('fno_solicitudes').insert(mapSolicitudToSupabase(nueva, true)))
    }
    if (error) {
      console.error('[supabase] insert fno_solicitudes (base):', error.message, error.code)
      return 'No se pudo enviar la solicitud. Intentá de nuevo en un momento.'
    }

    // El realtime puede haberla traído ya: se agrega sólo si no está.
    setSolicitudes(prev => prev.some(x => x.id === nueva.id) ? prev : [nueva, ...prev])

    // Confirmación al empleado
    addNotification({
      texto: `Tu solicitud de ${tipoLabel} fue enviada y está pendiente de revisión`,
      tipo: 'solicitud', empleadoId: s.empleadoId, soloEmpleado: true,
    })

    // Alerta al admin + email
    const emp = empleadosRef.current.find(e => e.id === s.empleadoId)
    const nombreEmp = emp ? `${emp.nombre} ${emp.apellido}` : 'Empleado'
    addNotification({ texto: `Nueva solicitud de ${nombreEmp}: ${tipoLabel}`, tipo: 'solicitud', soloAdmin: true })
    sendEmail('new_solicitud', {
      nombre: nombreEmp,
      cargo: emp?.cargo ?? '',
      sector: emp?.sector ?? '',
      tipo: tipoLabel,
      fechaInicio: s.fechaInicio,
      fechaFin: s.fechaFin ?? '',
      horarioDesde: s.horarioDesde ?? '',
      horarioHasta: s.horarioHasta ?? '',
      descripcion: s.descripcion,
    })
    return null
  }, [setSolicitudes, addNotification, empleadosRef])

  /**
   * Resolver una solicitud: aprobar, rechazar y editar hacían exactamente lo
   * mismo salvo el texto que ve el empleado y si se avisa o no al admin.
   *
   * Va por /api/solicitud-resolver y espera la respuesta. Antes actualizaba la
   * base desde el navegador sin mirar el resultado, y para Gestión de Personal
   * la base lo rechazaba en silencio (la política de UPDATE es sólo de admin):
   * la pantalla y el mail decían "aprobada" y la solicitud seguía pendiente.
   * Ahora el aviso y el mail salen recién cuando el servidor confirma; si no,
   * la pantalla vuelve a como estaba y devuelve el motivo.
   *
   * Devuelve null si salió bien, o el texto del problema.
   */
  const resolver = useCallback(async (
    id: string,
    estado: 'aprobado' | 'rechazado',
    comment: string,
    opciones: { textoEmpleado: string; avisoAdmin?: (nombre: string) => string },
  ): Promise<string | null> => {
    const anterior = solicitudes.find(s => s.id === id)
    setSolicitudes(prev => prev.map(s => s.id === id
      ? { ...s, estado, fechaResolucion: hoyAR(), comentarioAdmin: comment }
      : s
    ))

    let error: string | null = null
    try {
      const res = await authFetch('/api/solicitud-resolver', {
        method: 'POST',
        body: JSON.stringify({ solicitudId: id, estado, comentario: comment }),
      })
      const cuerpo = await res.json().catch(() => ({}))
      if (!res.ok || !cuerpo.ok) error = String(cuerpo.error ?? 'No se pudo guardar la resolución.')
    } catch {
      error = 'Error de conexión. Intentá de nuevo.'
    }

    if (error) {
      if (anterior) setSolicitudes(prev => prev.map(s => s.id === id ? anterior : s))
      return error
    }

    const sol = anterior
    if (!sol) return null

    addNotification({ texto: opciones.textoEmpleado, tipo: 'solicitud', empleadoId: sol.empleadoId, soloEmpleado: true })

    const emp = empleadosRef.current.find(e => e.id === sol.empleadoId)
    const nombreEmp = emp ? `${emp.nombre} ${emp.apellido}` : 'el empleado'
    if (opciones.avisoAdmin) {
      addNotification({ texto: opciones.avisoAdmin(nombreEmp), tipo: 'solicitud', soloAdmin: true })
    }
    if (emp?.email) {
      sendEmail('solicitud_resuelta', {
        email: emp.email, nombre: nombreEmp, tipo: label(sol.tipo), estado, comentario: comment,
      })
    }
    return null
  }, [solicitudes, setSolicitudes, addNotification, empleadosRef])

  const approveSolicitud = useCallback((id: string, comment: string) =>
    resolver(id, 'aprobado', comment, {
      textoEmpleado: 'Tu solicitud fue aprobada ✓',
      avisoAdmin: nombre => `Solicitud de ${nombre} aprobada y notificada`,
    }), [resolver])

  const rejectSolicitud = useCallback((id: string, comment: string) =>
    resolver(id, 'rechazado', comment, {
      textoEmpleado: 'Tu solicitud fue rechazada',
      avisoAdmin: nombre => `Solicitud de ${nombre} rechazada y notificada`,
    }), [resolver])

  // Editar una resolución ya tomada: al admin no se le avisa, porque es él
  // mismo quien la está cambiando.
  const editSolicitud = useCallback((id: string, estado: 'aprobado' | 'rechazado', comment: string) =>
    resolver(id, estado, comment, {
      textoEmpleado: estado === 'aprobado'
        ? 'Tu solicitud fue actualizada: aprobada ✓'
        : 'Tu solicitud fue actualizada: rechazada',
    }), [resolver])

  /**
   * Mensaje dentro de una solicitud abierta. Lo guarda el servidor
   * (/api/solicitud-mensaje): la policy de UPDATE es sólo para admin, así que
   * sin eso el empleado no podría contestar, y abrirle el UPDATE por RLS sería
   * peor — es la misma regla que impide auto-aprobarse una licencia.
   */
  const responderSolicitud = useCallback(async (
    id: string,
    texto: string,
    cerrarComo?: 'aprobado' | 'rechazado',
  ): Promise<boolean> => {
    const res = await authFetch('/api/solicitud-mensaje', {
      method: 'POST',
      body: JSON.stringify({ solicitudId: id, texto, cerrarComo }),
    }).catch(() => null)
    if (!res?.ok) return false
    const { mensaje, estado } = await res.json()

    setSolicitudes(prev => prev.map(s => s.id === id
      ? {
          ...s,
          estado,
          conversacion: [...(s.conversacion ?? []), mensaje],
          ...(cerrarComo ? { comentarioAdmin: mensaje.texto, fechaResolucion: hoyAR() } : {}),
        }
      : s
    ))

    const sol = solicitudes.find(s => s.id === id)
    if (!sol) return true
    const emp = empleadosRef.current.find(e => e.id === sol.empleadoId)
    const nombreEmp = emp ? `${emp.nombre} ${emp.apellido}` : 'el empleado'

    if (mensaje.de === 'rrhh') {
      addNotification({
        texto: cerrarComo
          ? `Tu solicitud fue ${cerrarComo === 'aprobado' ? 'aprobada ✓' : 'rechazada'}`
          : 'RRHH respondió tu solicitud y necesita más información',
        tipo: 'solicitud', empleadoId: sol.empleadoId, soloEmpleado: true,
        url: '/dashboard/solicitudes',
      })
      if (emp?.email && cerrarComo) {
        sendEmail('solicitud_resuelta', {
          email: emp.email, nombre: nombreEmp, tipo: label(sol.tipo),
          estado: cerrarComo, comentario: mensaje.texto,
        })
      }
    } else {
      addNotification({
        texto: `${nombreEmp} respondió en su solicitud de ${label(sol.tipo)}`,
        tipo: 'solicitud', soloAdmin: true, url: '/dashboard/solicitudes',
      })
    }
    return true
  }, [solicitudes, setSolicitudes, addNotification, empleadosRef])

  const cancelSolicitud = useCallback((id: string) => {
    setSolicitudes(prev => prev.filter(s => s.id !== id))
    if (supabase) supabase.from('fno_solicitudes').delete().eq('id', id).then()
  }, [setSolicitudes])

  return { addSolicitud, approveSolicitud, rejectSolicitud, editSolicitud, cancelSolicitud, responderSolicitud }
}
