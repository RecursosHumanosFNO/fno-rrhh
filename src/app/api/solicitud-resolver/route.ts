import { NextRequest, NextResponse } from 'next/server'
import { serviceClient, getRequester, esGestionPersonal } from '@/lib/serverAuth'
import { hoyAR } from '@/lib/utils'

export const runtime = 'nodejs'

const MAX_COMENTARIO = 2000

// POST /api/solicitud-resolver
// Body: { solicitudId, estado: 'aprobado' | 'rechazado', comentario? }
//
// Aprobar, rechazar o corregir la resolución de una solicitud.
//
// Antes esto lo hacía el navegador directo contra la base, sin mirar el
// resultado. Pero la política de UPDATE de fno_solicitudes es sólo de admin
// (es la que impide que alguien se auto-apruebe una licencia), así que cuando
// resolvía alguien de Gestión de Personal la base lo rechazaba en silencio: la
// pantalla decía "aprobada", al empleado le llegaba el mail, y a los diez
// minutos la solicitud volvía a "pendiente" sin que nadie se enterara.
//
// Por el servidor se valida el rol de verdad —admin y Gestión de Personal, que
// es a quien CLAUDE.md le asigna las solicitudes— sin abrir esa política.
export async function POST(req: NextRequest) {
  try {
    const { solicitudId, estado, comentario } = await req.json().catch(() => ({}))

    if (!solicitudId) return NextResponse.json({ error: 'Falta la solicitud' }, { status: 400 })
    if (estado !== 'aprobado' && estado !== 'rechazado') {
      return NextResponse.json({ error: 'Estado inválido' }, { status: 400 })
    }

    const sb = serviceClient()
    if (!sb) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 })

    const requester = await getRequester(req, sb)
    if (!requester) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    if (!esGestionPersonal(requester)) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 })

    const { data: sol } = await sb
      .from('fno_solicitudes')
      .select('id, empleado_id')
      .eq('id', solicitudId)
      .maybeSingle()
    if (!sol) return NextResponse.json({ error: 'La solicitud no existe' }, { status: 404 })

    // Mismo control que tiene la pantalla, ahora donde no se lo puede saltear.
    if (estado === 'aprobado') {
      const { data: emp } = await sb
        .from('fno_empleados')
        .select('estado')
        .eq('id', sol.empleado_id)
        .maybeSingle()
      if (emp?.estado === 'inactivo') {
        return NextResponse.json({ error: 'No se puede aprobar: el empleado está dado de baja.' }, { status: 409 })
      }
    }

    const fechaResolucion = hoyAR()
    const comentarioAdmin = typeof comentario === 'string' ? comentario.trim().slice(0, MAX_COMENTARIO) : ''

    const { error } = await sb
      .from('fno_solicitudes')
      .update({ estado, fecha_resolucion: fechaResolucion, comentario_admin: comentarioAdmin })
      .eq('id', solicitudId)
    if (error) {
      console.error('[solicitud-resolver]', error.message)
      return NextResponse.json({ error: 'No se pudo guardar la resolución' }, { status: 500 })
    }

    return NextResponse.json({ ok: true, estado, fechaResolucion, comentarioAdmin })
  } catch (err) {
    console.error('[solicitud-resolver]', err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
