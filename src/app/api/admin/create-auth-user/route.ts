import { NextRequest, NextResponse } from 'next/server'
import { serviceClient, getRequester, esGestionPersonal } from '@/lib/serverAuth'
import { enviarInvitacionAcceso } from '@/lib/invitacionAcceso'

export const runtime = 'nodejs'

// Roles que puede otorgar cada quien al crear una cuenta.
//
// El rol venía en el body y se insertaba tal cual, sin validar, detrás de un
// permiso que incluye a 'rrhh'. Es decir: un usuario de Gestión de Personal
// podía crear un empleado, después crearle la cuenta con role: 'admin' y una
// contraseña elegida por él, y entrar con ella. Eso saltea justamente lo que
// 'rrhh' no puede hacer (set-role, recibos de sueldo, borrado de cuentas).
//
// Otorgar 'admin' o 'rrhh' queda sólo para un admin, igual que en set-role.
const ROLES_VALIDOS = ['admin', 'employee', 'comunicaciones', 'rrhh', 'novedades'] as const
const ROLES_QUE_PUEDE_DAR_RRHH = ['employee', 'comunicaciones', 'novedades']

// POST /api/admin/create-auth-user
// Crea un usuario en Supabase Auth y su registro en fno_users.
// El requester se valida por JWT.

/**
 * Busca un usuario de Supabase Auth por email.
 *
 * La API de admin no tiene un "traeme el de este email", así que hay que
 * recorrer la lista. Con ~160 cuentas entra en la primera página; el tope de
 * páginas está por si alguna vez crece, para no quedarse recorriendo de más.
 */
async function buscarAuthUserPorEmail(
  sb: NonNullable<ReturnType<typeof serviceClient>>,
  email: string,
): Promise<{ id: string } | null> {
  const PAGINAS_MAX = 10
  for (let page = 1; page <= PAGINAS_MAX; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 })
    if (error || !data?.users?.length) return null
    const encontrado = data.users.find(u => (u.email ?? '').toLowerCase() === email)
    if (encontrado) return encontrado
    if (data.users.length < 200) return null
  }
  return null
}

export async function POST(req: NextRequest) {
  try {
    // Del pedido sólo se toman el legajo y el rol. El email y el id de la fila
    // NO: antes venían del cliente y se usaban tal cual, sin chequear que el
    // email fuera el de ese legajo. Con eso alguien de Gestión de Personal
    // podía atar su propio Gmail al legajo de cualquier otro —un admin
    // incluido—, entrar con Google como esa persona y ver sus recibos de
    // sueldo, que es justo lo que ese rol no puede ver. Y como la cuenta
    // existente se actualizaba con lo que llegaba, también podía cambiarle el
    // rol a cualquiera, por ejemplo bajar a un administrador a empleado.
    //
    // Tampoco se acepta una contraseña elegida a mano: al portal se entra con
    // Google, y una contraseña conocida sería una segunda puerta (Supabase la
    // acepta por su propia API aunque la pantalla de login no la ofrezca).
    const { empleadoId, role } = await req.json().catch(() => ({}))

    if (!empleadoId || !role) {
      return NextResponse.json({ error: 'Faltan parámetros' }, { status: 400 })
    }
    if (!ROLES_VALIDOS.includes(role)) {
      return NextResponse.json({ error: 'Rol inválido' }, { status: 400 })
    }

    const sb = serviceClient()
    if (!sb) return NextResponse.json({ error: 'Servidor no configurado' }, { status: 503 })

    const requester = await getRequester(req, sb)
    if (!requester) return NextResponse.json({ error: 'No autenticado' }, { status: 401 })
    if (!esGestionPersonal(requester)) return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 })
    if (requester.role !== 'admin' && !ROLES_QUE_PUEDE_DAR_RRHH.includes(role)) {
      return NextResponse.json({ error: 'Solo un administrador puede otorgar ese rol' }, { status: 403 })
    }

    // El email sale del legajo, que es lo que RRHH cargó o aprobó.
    const { data: legajo } = await sb
      .from('fno_empleados')
      .select('id, email')
      .eq('id', empleadoId)
      .maybeSingle()
    if (!legajo) return NextResponse.json({ error: 'No existe ese legajo' }, { status: 404 })

    const emailNorm = String(legajo.email ?? '').toLowerCase().trim()
    if (!emailNorm) {
      return NextResponse.json({ error: 'El legajo no tiene email: cargalo antes de crear la cuenta' }, { status: 400 })
    }

    // ¿Ya hay una cuenta con ese email? Si es de OTRO legajo no se toca: dos
    // legajos con el mismo correo los tiene que resolver una persona, no esta
    // ruta pisando uno con el otro.
    const patron = emailNorm.replace(/[\\%_]/g, (c: string) => `\\${c}`)
    const { data: cuentaExistente } = await sb
      .from('fno_users')
      .select('id, empleado_id')
      .ilike('email', patron)
      // limit(1): con dos filas para el mismo email, maybeSingle devuelve
      // error en vez de fila, y acá se leía como "no hay cuenta".
      .limit(1)
      .maybeSingle()

    if (cuentaExistente && cuentaExistente.empleado_id && cuentaExistente.empleado_id !== empleadoId) {
      return NextResponse.json(
        { error: 'Ese email ya tiene una cuenta atada a otro legajo. Revisá si hay dos legajos con el mismo correo.' },
        { status: 409 },
      )
    }

    // 1. El usuario de Supabase Auth.
    //
    // OJO con el orden de las cosas desde que se entra con Google: la persona
    // ya inició sesión con Google ANTES de que RRHH la apruebe —es el paso en
    // el que carga sus datos—, y ese primer inicio de sesión ya le creó el
    // usuario de Auth. Así que acá createUser falla casi siempre con "ya existe
    // un usuario con ese email", y antes eso cortaba todo. Si ya existe, se
    // reusa: entrar con Google no crea el acceso —eso lo decide RRHH acá—, pero
    // sí crea el usuario de Auth, y ese es el mismo que hay que vincular.
    let authUser = null as { id: string } | null
    let loCreamosNosotros = false

    const { data: authData, error: authErr } = await sb.auth.admin.createUser({
      email: emailNorm,
      // Una contraseña al azar que nadie conoce: Auth exige una, pero no se usa.
      password: crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, ''),
      email_confirm: true, // No requiere confirmación por email — RRHH ya aprobó
    })

    if (authData?.user) {
      authUser = authData.user
      loCreamosNosotros = true
    } else {
      const existente = await buscarAuthUserPorEmail(sb, emailNorm)
      if (!existente) {
        console.error('[create-auth-user] auth error:', authErr?.message)
        return NextResponse.json({ error: authErr?.message ?? 'Error al crear usuario' }, { status: 400 })
      }
      authUser = existente
    }

    // 2. La fila de fno_users, que es la que el portal mira para saber quién es
    //    cada uno.
    //
    //    Si ya existía para este mismo legajo (una cuenta a medio crear de un
    //    intento anterior), se completa: se ata al usuario de Auth y nada más.
    //    El rol NO se toca: cambiar el rol de una cuenta que ya existe es cosa
    //    de /api/admin/set-role, que es sólo de admin.
    const dbErr = cuentaExistente
      ? (await sb.from('fno_users')
          .update({ email: emailNorm, empleado_id: empleadoId, auth_id: authUser.id })
          .eq('id', cuentaExistente.id)).error
      : (await sb.from('fno_users').insert({
          id: crypto.randomUUID(),
          email: emailNorm,
          role,
          empleado_id: empleadoId,
          auth_id: authUser.id,
          // Acá antes iba `password: ''`. La columna se borró de fno_users
          // (las contraseñas viven en Supabase Auth, nunca acá), y desde ese
          // día este insert fallaba siempre.
        })).error

    if (dbErr) {
      console.error('[create-auth-user] db error:', dbErr.message)
      // Revertir sólo si el usuario de Auth lo creamos en este pedido. Borrar
      // uno que ya existía dejaría a la persona sin la cuenta con la que venía
      // entrando por un error nuestro al guardar la fila.
      if (loCreamosNosotros) await sb.auth.admin.deleteUser(authUser.id)
      return NextResponse.json({ error: `No se pudo guardar la cuenta: ${dbErr.message}` }, { status: 500 })
    }

    // Ya aprobada, la solicitud pendiente no tiene por qué seguir ahí. Si
    // quedara, /vincular la lee y contesta "pendiente": la persona vuelve a ver
    // la pantalla de "esperá la aprobación" con el acceso ya dado.
    await sb.from('fno_pending').delete().ilike('email', patron)

    // 3. Invitación para que defina su contraseña.
    //
    // Se manda desde acá y no desde cada pantalla porque las cuentas se crean
    // en tres lugares distintos (aprobar un registro, la ficha del empleado y
    // el listado): puesto en el server, ninguno se lo puede olvidar.
    //
    const { data: emp } = await sb
      .from('fno_empleados')
      .select('nombre')
      .eq('id', empleadoId)
      .maybeSingle()

    const invitacionEnviada = await enviarInvitacionAcceso(sb, {
      email: emailNorm,
      nombre: (emp?.nombre as string) ?? 'Hola',
    })

    return NextResponse.json({ ok: true, authId: authUser.id, invitacionEnviada })
  } catch (err) {
    console.error('[create-auth-user] error:', err)
    return NextResponse.json({ error: 'Error interno' }, { status: 500 })
  }
}
