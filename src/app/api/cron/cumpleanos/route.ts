import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import nodemailer from 'nodemailer'
import { falloCron } from '@/lib/falloCron'
import { esc } from '@/lib/htmlMail'

export const runtime = 'nodejs'

const PORTAL_URL = process.env.NEXT_PUBLIC_PORTAL_URL ?? 'https://portalfno.com'
const BRAND = '#23597e'

function base(content: string) {
  return `
  <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:${BRAND};padding:24px 32px;">
      <h2 style="color:#fff;margin:0;font-size:20px;">Fundación Neuquén Oeste</h2>
      <p style="color:#93c5fd;margin:4px 0 0 0;font-size:13px;">Portal de Recursos Humanos</p>
    </div>
    <div style="padding:32px;">${content}</div>
    <div style="background:#f8fafc;padding:16px 32px;border-top:1px solid #e2e8f0;">
      <p style="color:#94a3b8;font-size:11px;margin:0;text-align:center;">
        Portal RRHH — Fundación Neuquén Oeste · <a href="${PORTAL_URL}" style="color:#3078ac;">${PORTAL_URL.replace('https://', '')}</a>
      </p>
    </div>
  </div>`
}

function btn(text: string, url: string) {
  return `<a href="${url}" style="display:inline-block;background:${BRAND};color:#fff;padding:12px 28px;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;margin-top:20px;">${text} →</a>`
}

// Argentina es UTC-3 sin DST — devuelve "MM-DD" del día actual en Argentina
function hoyAR(): string {
  const now = new Date()
  const ar = new Date(now.getTime() - 3 * 60 * 60 * 1000)
  const mm = String(ar.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(ar.getUTCDate()).padStart(2, '0')
  return `${mm}-${dd}`
}

// GET /api/cron/cumpleanos — lo invoca Vercel Cron todos los días a las 7am (ARG)
export async function GET(req: NextRequest) {
  // Vercel envía Authorization: Bearer {CRON_SECRET} — requerido siempre
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) {
    return NextResponse.json({ error: 'CRON_SECRET no configurado' }, { status: 401 })
  }
  const auth = req.headers.get('authorization')
  if (auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  // Sólo la service role. Antes caía a la anon key si faltaba, y con ésa RLS
  // devuelve la lista vacía: el cron decía "No hay cumpleaños hoy" y nadie se
  // enteraba de que en realidad no había podido leer nada.
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const gmailUser = process.env.GMAIL_USER
  const gmailPass = process.env.GMAIL_PASS

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: 'Supabase no configurado' }, { status: 500 })
  }

  const sb = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const hoy = hoyAR() // "MM-DD"

  // Todos los que siguen en la fundación, con email y fecha de nacimiento.
  //
  // neq('inactivo') y no eq('activo'): estar de licencia o de vacaciones no es
  // dejar de cumplir años, y antes a esa gente no le llegaba el saludo. El
  // único que no se saluda es el desvinculado. Es el mismo criterio que usa el
  // calendario para mostrar los cumpleaños del mes.
  const { data: empleados, error } = await sb
    .from('fno_empleados')
    .select('id, nombre, apellido, email, fecha_nacimiento')
    .neq('estado', 'inactivo')

  if (error || !empleados) {
    falloCron('cumpleanos', 'no se pudo leer la lista de empleados', error)
    return NextResponse.json({ error: 'Error al traer empleados' }, { status: 500 })
  }

  // Filtrar cumpleañeros de hoy
  const cumpleaneros = empleados.filter(e => {
    if (!e.fecha_nacimiento) return false
    const partes = (e.fecha_nacimiento as string).split('-') // YYYY-MM-DD
    return `${partes[1]}-${partes[2]}` === hoy
  })

  if (cumpleaneros.length === 0) {
    return NextResponse.json({ ok: true, mensaje: 'No hay cumpleaños hoy', hoy })
  }

  const transporter = (gmailUser && gmailPass)
    ? nodemailer.createTransport({ service: 'gmail', auth: { user: gmailUser, pass: gmailPass } })
    : null
  const from = `"RRHH — Fundación Neuquén Oeste" <${gmailUser}>`

  const enviados: string[] = []
  // Fecha completa YYYY-MM-DD en Argentina (hoyAR() local devuelve solo MM-DD)
  const fechaNotif = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10)

  // IDs de los admins: en vez de la notif personal de "felicitá a X", reciben un
  // único aviso resumen (soloAdmin). Evita que el panel de notif se llene.
  const { data: adminUsers } = await sb
    .from('fno_users').select('empleado_id').eq('role', 'admin')
  const adminIds = new Set((adminUsers ?? []).map(u => u.empleado_id as string))

  for (const cumpleanero of cumpleaneros) {
    // Los nombres van escapados: los edita cada empleado desde su perfil, y
    // así como estaban, un nombre con HTML se metía en el mail.
    const nombre = cumpleanero.nombre as string
    const apellido = cumpleanero.apellido as string
    const nombreHtml = esc(nombre)
    const email = cumpleanero.email as string | null
    const id = cumpleanero.id as string
    const textoSaludo = `🎂 ¡Feliz cumpleaños, ${nombre}! Toda la Fundación Neuquén Oeste te desea un día muy especial. ¡Que lo disfrutes!`

    // ── 0. ¿Ya se saludó hoy? ────────────────────────────────────────────────
    // Si el cron corre dos veces el mismo día (un reintento de Vercel, o una
    // corrida a mano) no se repite nada. La marca es la propia
    // notificación de saludo, que se guarda antes que todo lo demás.
    const { data: yaSaludado } = await sb
      .from('fno_notifs')
      .select('id')
      .eq('empleado_id', id)
      .eq('fecha', fechaNotif)
      .eq('texto', textoSaludo)
      .limit(1)
      .maybeSingle()
    if (yaSaludado) continue

    // ── 1. Notificación in-app al cumpleañero ────────────────────────────────
    await sb.from('fno_notifs').insert({
      id: crypto.randomUUID(),
      texto: textoSaludo,
      tipo: 'novedad',
      leida: false,
      fecha: fechaNotif,
      empleado_id: id,
    }).then(({ error: e }) => {
      if (e) falloCron('cumpleanos', 'no se guardó la notificación de saludo', e)
    })

    // ── 2. Email al cumpleañero ──────────────────────────────────────────────
    if (transporter && email) {
      await transporter.sendMail({
        from,
        to: email,
        subject: `🎂 ¡Feliz cumpleaños, ${nombre}!`,
        html: base(`
          <h3 style="color:${BRAND};margin-top:0;font-size:22px;">🎂 ¡Feliz cumpleaños, ${nombreHtml}!</h3>
          <p>Hola <strong>${nombreHtml}</strong>,</p>
          <p style="color:#64748b;line-height:1.7;">¡Hoy es tu día especial! Todo el equipo de la <strong>Fundación Neuquén Oeste</strong> te desea un feliz cumpleaños lleno de alegría.</p>
          <p style="color:#64748b;line-height:1.7;">¡Que lo pases genial! 🎉</p>
          ${btn('Ir al Portal', PORTAL_URL)}
        `),
      }).catch(e => falloCron('cumpleanos', 'no salió el mail de saludo', e))
    }

    // ── 3. Aviso al resto del equipo: sólo en la campanita ───────────────────
    //
    // Acá antes salía además un MAIL a cada empleado ("hoy cumple X"), uno por
    // uno: unos 160 por cumpleaños. Gmail permite unos 500 destinatarios por
    // día a una cuenta común, así que con dos cumpleaños el mismo día —más
    // cualquier otro aviso— se agotaba el cupo, y Gmail puede bloquear la
    // cuenta 24 horas, llevándose puestos todos los mails del portal
    // (invitaciones, avisos de solicitudes, recibos). Además, mandarlos de a
    // uno podía pasarse del tiempo que Vercel le da a la función.
    //
    // La notificación in-app ya le avisa a todos; y se carga de una sola vez,
    // no una por empleado. Los admins no la reciben: les llega el resumen.
    const avisos = empleados
      .filter(e => e.id !== id && !adminIds.has(e.id as string))
      .map(otro => ({
        id: crypto.randomUUID(),
        texto: `🎂 ¡Hoy es el cumpleaños de ${nombre} ${apellido}! Aprovechá para felicitarlo/a.`,
        tipo: 'novedad',
        leida: false,
        fecha: fechaNotif,
        empleado_id: otro.id as string,
      }))
    if (avisos.length) {
      const { error: e } = await sb.from('fno_notifs').insert(avisos)
      if (e) falloCron('cumpleanos', 'no se guardaron los avisos al equipo', e)
    }

    // ── 4. Aviso resumen para los admins (una sola notif, no una por empleado) ──
    await sb.from('fno_notifs').insert({
      id: crypto.randomUUID(),
      texto: `🎂 Hoy cumple ${nombre} ${apellido}. Se le mandó el saludo y se avisó al equipo en el portal.`,
      tipo: 'sistema',
      leida: false,
      fecha: fechaNotif,
      empleado_id: '',
      solo_admin: true,
    }).then(({ error: e }) => {
      if (e) falloCron('cumpleanos', 'no se guardó el resumen para admins', e)
    })

    enviados.push(`${nombre} ${apellido}`)
  }

  return NextResponse.json({ ok: true, cumpleaneros: enviados, hoy })
}
