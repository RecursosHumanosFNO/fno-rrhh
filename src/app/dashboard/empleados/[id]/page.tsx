'use client'

import { useDialogos } from '@/components/Dialogos'
import { useState, useRef, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/contexts/DataContext'
import { supabase } from '@/lib/supabase'
import { authFetch } from '@/lib/authFetch'
import { SECTORES, CARGOS_POR_SECTOR } from '@/lib/mockData'
import {
  EMPLEADO_ESTADO_COLOR, EMPLEADO_ESTADO_LABEL, SOLICITUD_TIPO_LABEL,
  SOLICITUD_ESTADO_COLOR, SOLICITUD_ESTADO_LABEL, formatFecha, formatMes,
  calcularAntiguedad, calcularEdad, uid,
  hoyAR,
} from '@/lib/utils'
import type { EmpleadoEstado, Empleado, DesvinculacionInfo, DesvinculacionMotivo } from '@/types'
import {
  ArrowLeft, Edit2, Mail, Phone, MapPin, Calendar, Building2,
  FileText, ClipboardList, Clock, Download, User, Save, X, Plus,
  Shield, CheckCircle2, AlertTriangle, Lock, Eye, EyeOff,
  Camera, AlertCircle, Loader2, Trash2, UserX, UserCheck,
} from 'lucide-react'
import Link from 'next/link'
import { EditField } from './components/EditField'
import { PdfViewerOverlay } from '@/components/PdfViewerOverlay'
import { CredencialArt } from '@/components/CredencialArt'
import { DesactivarModal } from './components/DesactivarModal'
import { ReactivarModal, EliminarModal, ConfirmarRolModal } from './components/ConfirmModals'
import { HistorialTab } from './components/HistorialTab'

const TABS = ['Personal', 'Laboral', 'Documentos', 'Credencial ART', 'Solicitudes', 'Historial']

export default function EmpleadoDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const router = useRouter()
  const { empleados, solicitudes, recibos, users, updateEmpleado, deleteEmpleado, setUserRole, desactivarEmpleado, actualizarDesvinculacion, reactivarEmpleado, forceSync } = useData()
  const { avisar, confirmar } = useDialogos()

  const [tab, setTab] = useState(0)
  const [editMode, setEditMode] = useState(false)
  const [downloadingReciboId, setDownloadingReciboId] = useState<string | null>(null)
  const [pdfViewer, setPdfViewer] = useState<{ url: string; label: string } | null>(null)
  const [resetStatus, setResetStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [resetError, setResetError] = useState('')
  const [createAcctStatus, setCreateAcctStatus] = useState<'idle' | 'creating' | 'done' | 'error'>('idle')
  const [createAcctErr, setCreateAcctErr] = useState('')
  const [roleStatus, setRoleStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle')
  const [confirmRole, setConfirmRole] = useState<'admin' | 'employee' | 'comunicaciones' | 'rrhh' | 'novedades' | null>(null)
  const [showDelete, setShowDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteErr, setDeleteErr] = useState('')
  // ── Desactivar / Reactivar ─────────────────────────────────────────────────
  const [showDesactivar, setShowDesactivar] = useState(false)
  const [showReactivar, setShowReactivar] = useState(false)
  const [desactivarForm, setDesactivarForm] = useState({
    fecha: hoyAR(),
    motivo: 'renuncia_voluntaria' as DesvinculacionMotivo,
    motivoDetalle: '',
    telegramaEntregado: false,
    fechaTelegrama: '',
    preaviso: 'no_aplica' as 'cumplido' | 'no_cumplido' | 'no_aplica',
    liquidacionFinal: 'pendiente' as 'pendiente' | 'entregada',
    observaciones: '',
  })
  const fotoRef = useRef<HTMLInputElement>(null)
  // Fotos cargadas on-demand (no vienen en el fetch masivo para ahorrar bandwidth)
  // Las fotos se piden aparte (no vienen en el sync del directorio) y se guardan
  // junto al id al que pertenecen. Antes eran dos estados que el efecto ponía en
  // null de entrada para no mostrar la foto del empleado anterior; guardando el
  // id no hace falta ese reset sincrónico: si no coincide, no se muestra.
  const [fotosDe, setFotosDe] = useState<{ id: string; foto: string; cover: string } | null>(null)
  const profileFoto = fotosDe?.id === id ? fotosDe.foto : null
  const profileFotoCover = fotosDe?.id === id ? fotosDe.cover : null

  useEffect(() => {
    if (!id) return
    supabase?.from('fno_empleados')
      .select('foto, foto_cover')
      .eq('id', id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setFotosDe({
            id,
            foto: (data.foto as string) ?? '',
            cover: (data.foto_cover as string) ?? '',
          })
        }
      })
  }, [id])

  const isAdmin = user?.role === 'admin' || user?.role === 'rrhh'
  const emp = empleados.find(e => e.id === id)
  // Foto: prioridad a cambios locales (handlePhotoUpload), luego la cargada on-demand
  const fotoDisplay = emp?.foto || profileFoto || ''
  const fotoCoverDisplay = emp?.fotoCover || profileFotoCover || ''
  const accesoDenegado = !!user && !isAdmin && user?.empleadoId !== id

  useEffect(() => {
    if (accesoDenegado) router.replace('/dashboard')
  }, [accesoDenegado, router])

  // Editable form state — debe estar ANTES de cualquier early return (Rules of Hooks)
  const [form, setForm] = useState(() => formDesde(emp))

  // El formulario sigue al legajo mientras no se está editando.
  //
  // Antes se llenaba una sola vez, al abrir la ficha, y nunca más: si el
  // legajo cambiaba después (otro usuario, la sincronización, o los datos
  // sensibles que llegan aparte) la ficha mostraba lo viejo, y al tocar Editar
  // y Guardar se escribía lo viejo —o vacío— encima de lo nuevo. Mientras se
  // edita no se toca, para no pisar lo que la persona está escribiendo.
  useEffect(() => {
    if (!editMode && emp) setForm(formDesde(emp))
  }, [emp, editMode])
  const [savingEmail, setSavingEmail] = useState(false)
  const [saveError, setSaveError] = useState('')

  // Persiste cambios en fno_empleados vía service role (bypasea RLS).
  // Los upserts client-side con anon key se bloquean silenciosamente por RLS,
  // así que toda escritura va por /api/perfil (igual que el perfil propio).
  async function persistEmpleado(data: Record<string, unknown>): Promise<boolean> {
    try {
      const { data: { user: authUser } } = await supabase!.auth.getUser()
      const res = await authFetch('/api/perfil', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authId: authUser?.id, empleadoId: emp!.id, data }),
      })
      return res.ok
    } catch {
      return false
    }
  }

  if (!emp) {
    return (
      <div className="page-container text-center py-20">
        <p className="text-slate-500">Empleado no encontrado.</p>
        <Link href="/dashboard/empleados" className="btn-primary mt-4 inline-flex">Volver</Link>
      </div>
    )
  }

  if (accesoDenegado) return null

  const misRecibos = recibos.filter(r => r.empleadoId === id).sort((a, b) => b.anio - a.anio || b.mes - a.mes)
  const misSolicitudes = solicitudes.filter(s => s.empleadoId === id)
  const edad = emp.fechaNacimiento ? calcularEdad(emp.fechaNacimiento) : null
  const antiguedad = calcularAntiguedad(emp.fechaIngreso)
  const empUser = users.find(u => u.empleadoId === id)

  // Missing fields detection
  const missingFields: string[] = [
    ...(!emp.fechaNacimiento ? ['Fecha de nacimiento'] : []),
    ...(!emp.cuil ? ['CUIL'] : []),
    ...(!emp.telefono ? ['Teléfono'] : []),
    ...(!emp.direccion ? ['Dirección'] : []),
    ...(!emp.cbu ? ['CBU'] : []),
    ...(!emp.banco ? ['Banco'] : []),
    ...(!emp.contactoEmergencia?.nombre ? ['Contacto emergencia — nombre'] : []),
    ...(!emp.contactoEmergencia?.telefono ? ['Contacto emergencia — teléfono'] : []),
    ...(!emp.contactoEmergencia?.relacion ? ['Contacto emergencia — relación'] : []),
    ...(!fotoDisplay ? ['Foto de perfil'] : []),
  ]

  async function handleSave() {
    setSaveError('')
    const nuevoEmail = form.email.toLowerCase().trim()
    const emailCambio = nuevoEmail !== emp!.email.toLowerCase().trim()

    // 1. Persistir primero los campos del perfil (no dependen del email).
    //    Así, aunque el cambio de email falle (email duplicado/ inválido en Auth),
    //    el resto de los datos sí se guardan y no queda todo bloqueado.
    setSavingEmail(true)
    // Sólo lo que cambió respecto del legajo. Mandar la ficha entera escribía
    // también los campos que no se tocaron, y si alguno no había terminado de
    // cargar (los sensibles llegan aparte) se guardaba vacío.
    const original = formDesde(emp!)
    const columnas: Record<string, unknown> = {
      nombre: form.nombre, apellido: form.apellido, dni: form.dni, cuil: form.cuil,
      fecha_nacimiento: form.fechaNacimiento, telefono: form.telefono, direccion: form.direccion,
      sector: form.sector, cargo: form.cargo, cargos_extra: form.cargosExtra,
      jornada: form.jornada, supervisor: form.supervisor,
      estado: form.estado, fecha_ingreso: form.fechaIngreso,
      contacto_emergencia: {
        nombre: form.contactoNombre,
        telefono: form.contactoTelefono,
        relacion: form.contactoRelacion,
      },
      cbu: form.cbu, banco: form.banco,
    }
    const columnasOriginales: Record<string, unknown> = {
      nombre: original.nombre, apellido: original.apellido, dni: original.dni, cuil: original.cuil,
      fecha_nacimiento: original.fechaNacimiento, telefono: original.telefono, direccion: original.direccion,
      sector: original.sector, cargo: original.cargo, cargos_extra: original.cargosExtra,
      jornada: original.jornada, supervisor: original.supervisor,
      estado: original.estado, fecha_ingreso: original.fechaIngreso,
      contacto_emergencia: {
        nombre: original.contactoNombre,
        telefono: original.contactoTelefono,
        relacion: original.contactoRelacion,
      },
      cbu: original.cbu, banco: original.banco,
    }
    const cambios = Object.fromEntries(
      Object.entries(columnas).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(columnasOriginales[k])),
    )
    const ok = Object.keys(cambios).length === 0 ? true : await persistEmpleado(cambios)
    if (!ok) {
      setSavingEmail(false)
      setSaveError('No se pudieron guardar los cambios. Intentá de nuevo.')
      return
    }

    // 2. Intentar cambiar el email de login (si cambió). Independiente del guardado anterior.
    let emailOk = true
    let emailErrMsg = ''
    if (emailCambio) {
      if (!empUser) {
        emailOk = false
        emailErrMsg = 'Este empleado no tiene cuenta de acceso, no se pudo cambiar el email de login.'
      } else {
        try {
          const res = await authFetch('/api/admin/set-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ empleadoId: emp!.id, newEmail: nuevoEmail, requesterId: user?.empleadoId }),
          })
          const data = await res.json()
          if (!data.ok) { emailOk = false; emailErrMsg = data.error ?? 'No se pudo actualizar el email.' }
        } catch {
          emailOk = false
          emailErrMsg = 'Error de conexión al actualizar el email.'
        }
      }
    }
    setSavingEmail(false)

    // 3. Estado local: aplicar el email nuevo solo si el cambio funcionó
    updateEmpleado(emp!.id, {
      nombre: form.nombre, apellido: form.apellido, dni: form.dni, cuil: form.cuil,
      email: emailOk && emailCambio ? nuevoEmail : emp!.email,
      fechaNacimiento: form.fechaNacimiento, telefono: form.telefono, direccion: form.direccion,
      sector: form.sector, cargo: form.cargo, cargosExtra: form.cargosExtra,
      jornada: form.jornada as Empleado['jornada'], supervisor: form.supervisor,
      estado: form.estado as EmpleadoEstado, fechaIngreso: form.fechaIngreso,
      contactoEmergencia: {
        nombre: form.contactoNombre,
        telefono: form.contactoTelefono,
        relacion: form.contactoRelacion,
      },
      cbu: form.cbu, banco: form.banco,
    })

    if (!emailOk) {
      // Los demás datos ya se guardaron; solo avisamos del problema de email
      setForm(f => ({ ...f, email: emp!.email }))
      setSaveError(`Los datos se guardaron, pero el email no se pudo cambiar: ${emailErrMsg}`)
      return
    }
    setEditMode(false)
  }

  // Elimina la foto del empleado — también borra de Storage si aplica
  async function handleDeletePhoto() {
    const ok = await confirmar({
      titulo: '¿Eliminar la foto de perfil?',
      mensaje: 'Esta acción no se puede deshacer.',
      confirmar: 'Eliminar',
      tono: 'peligro',
    })
    if (!ok) return
    const current = profileFoto
    if (current?.includes('fno-media')) {
      supabase?.storage.from('fno-media').remove([`fotos/${emp!.id}/perfil.jpg`]).catch(() => {})
    }
    updateEmpleado(emp!.id, { foto: '' })
    setFotosDe(prev => prev && prev.id === emp!.id ? { ...prev, foto: '' } : prev)
    persistEmpleado({ foto: '' })
  }

  // Comprime/redimensiona y sube a Supabase Storage (fno-media/fotos/).
  // Fallback a base64 si Storage falla.
  function handlePhotoUpload(file: File) {
    const reader = new FileReader()
    reader.onload = e => {
      const img = new Image()
      img.onload = async () => {
        const scale = Math.min(1, 400 / Math.max(img.width, img.height))
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, w, h)

        let fotoValue: string
        try {
          const blob = await new Promise<Blob>((res, rej) => {
            canvas.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/jpeg', 0.80)
          })
          const storagePath = `fotos/${emp!.id}/perfil.jpg`
          const { error } = await supabase!.storage
            .from('fno-media').upload(storagePath, blob, { contentType: 'image/jpeg', upsert: true })
          if (error) throw error
          const { data: urlData } = supabase!.storage.from('fno-media').getPublicUrl(storagePath)
          fotoValue = `${urlData.publicUrl}?v=${Date.now()}`
        } catch {
          fotoValue = canvas.toDataURL('image/jpeg', 0.80)
        }

        updateEmpleado(emp!.id, { foto: fotoValue })
        setFotosDe(prev => prev && prev.id === emp!.id ? { ...prev, foto: fotoValue } : prev)
        persistEmpleado({ foto: fotoValue })
      }
      img.src = e.target?.result as string
    }
    reader.readAsDataURL(file)
  }


  async function handleVerRecibo(r: { id: string; archivo: string; archivoUrl?: string; empleadoId: string }) {
    if (!r.archivoUrl) return
    setDownloadingReciboId(r.id)
    try {
      const res = await authFetch('/api/recibo-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: r.archivoUrl, empleadoId: user?.empleadoId ?? '' }),
      })
      const data = await res.json()
      if (data.url) setPdfViewer({ url: data.url, label: `Recibo — ${r.archivo}` })
      else avisar('No se pudo obtener el link del recibo.')
    } catch {
      avisar('Error de conexión.')
    } finally {
      setDownloadingReciboId(null)
    }
  }

  // Manda la invitación de siete días, no el reset de treinta minutos.
  //
  // Antes iba por /api/reset-password: un link que vencía en media hora y que
  // en el mail habla de "restablecer" una contraseña que, en el caso más común
  // —alguien a quien se le aprobó el acceso y nunca entró—, nunca existió. Y la
  // pantalla decía "Vale por 7 días", así que RRHH le prometía una semana a la
  // persona y el link se moría esa misma tarde.
  async function handleSendResetEmail() {
    if (!emp?.id) return
    setResetStatus('sending')
    setResetError('')
    try {
      const res = await authFetch('/api/admin/reenviar-invitacion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empleadoId: emp.id }),
      })
      const d = await res.json().catch(() => ({}))
      if (res.ok && d.ok) {
        setResetStatus('sent')
      } else {
        setResetError(d.error ?? '')
        setResetStatus('error')
      }
    } catch {
      setResetError('')
      setResetStatus('error')
    }
    setTimeout(() => setResetStatus('idle'), 6000)
  }

  // Crea la cuenta de login para un empleado que no la tenía (Supabase Auth +
  // fno_users). El mail con el link para crear la contraseña lo manda la propia
  // ruta: así sale igual desde acá, desde el listado y al aprobar un registro.
  async function handleCreateAccount() {
    if (!emp?.email || !user?.empleadoId) return
    setCreateAcctErr('')
    setCreateAcctStatus('creating')
    try {
      const { data: { user: authUser } } = await supabase!.auth.getUser()
      const res = await authFetch('/api/admin/create-auth-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emp.email,
          userId: uid(),
          empleadoId: id,
          role: 'employee',
          requesterId: authUser?.id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!data.ok) {
        setCreateAcctErr(data.error ?? 'No se pudo crear la cuenta de acceso.')
        setCreateAcctStatus('error')
        return
      }
      // Antes acá se pedía además un reset. Ya no: create-auth-user manda la
      // invitación, y este pedido extra le pisaba el token de una semana por
      // uno de media hora.
      if (data.invitacionEnviada === false) {
        setCreateAcctErr('La cuenta se creó, pero no se pudo enviar el aviso por mail. Decile que ya puede entrar con su cuenta de Google.')
      }
      await forceSync() // recargar la lista de usuarios para que aparezca la cuenta
      setCreateAcctStatus('done')
    } catch {
      setCreateAcctErr('Error de conexión. Intentá de nuevo.')
      setCreateAcctStatus('error')
    }
  }

  async function handleSetRole(newRole: 'admin' | 'employee' | 'comunicaciones' | 'rrhh' | 'novedades') {
    if (!user?.empleadoId) return
    setConfirmRole(null)
    setRoleStatus('loading')
    try {
      const res = await authFetch('/api/admin/set-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empleadoId: id, role: newRole, requesterId: user.empleadoId }),
      })
      const data = await res.json()
      if (data.ok) {
        setUserRole(id, newRole)
        setRoleStatus('ok')
        setTimeout(() => setRoleStatus('idle'), 3000)
      } else {
        setRoleStatus('error')
        setTimeout(() => setRoleStatus('idle'), 4000)
      }
    } catch {
      setRoleStatus('error')
      setTimeout(() => setRoleStatus('idle'), 4000)
    }
  }

  function handleDesactivar() {
    const registrador = empleados.find(e => e.id === user?.empleadoId)
    const info: DesvinculacionInfo = {
      fecha: desactivarForm.fecha,
      motivo: desactivarForm.motivo,
      motivoDetalle: desactivarForm.motivoDetalle || undefined,
      telegramaEntregado: desactivarForm.telegramaEntregado,
      fechaTelegrama: desactivarForm.fechaTelegrama || undefined,
      preaviso: desactivarForm.preaviso,
      liquidacionFinal: desactivarForm.liquidacionFinal,
      observaciones: desactivarForm.observaciones || undefined,
      registradoPor: `${registrador?.nombre ?? ''} ${registrador?.apellido ?? ''}`.trim() || undefined,
      fechaRegistro: hoyAR(),
    }
    desactivarEmpleado(id, info)
    setShowDesactivar(false)
  }

  async function handleDelete() {
    if (!user?.empleadoId) return
    if (misRecibos.length > 0) {
      setDeleteErr(`No se puede eliminar: este empleado tiene ${misRecibos.length} recibo${misRecibos.length !== 1 ? 's' : ''} registrado${misRecibos.length !== 1 ? 's' : ''}. Desactivar en su lugar.`)
      return
    }
    setDeleting(true)
    setDeleteErr('')
    try {
      const res = await authFetch('/api/admin/delete-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empleadoId: id, requesterId: user.empleadoId }),
      })
      const data = await res.json()
      if (data.ok) {
        deleteEmpleado(id)
        router.replace('/dashboard/empleados')
      } else {
        setDeleting(false)
        setDeleteErr(data.error ?? 'No se pudo eliminar.')
      }
    } catch {
      setDeleting(false)
      setDeleteErr('Error de conexión. Intentá de nuevo.')
    }
  }

  return (
    <div className="page-container">
      {/* Back */}
      {isAdmin && (
        <Link href="/dashboard/empleados" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 mb-2">
          <ArrowLeft className="w-4 h-4" /> Volver a empleados
        </Link>
      )}

      {/* Profile header */}
      <div className="card overflow-hidden">
        <div className="relative">
          {/* Blurred cover background */}
          <div className="absolute inset-0">
            {fotoCoverDisplay
              ? <img src={fotoCoverDisplay} alt="" className="w-full h-full object-cover scale-105 blur-sm" />
              : null
            }
            <div className={`absolute inset-0 ${fotoCoverDisplay ? 'bg-gradient-to-b from-slate-900/60 via-slate-900/65 to-slate-900/80' : 'bg-gradient-to-r from-brand-700 to-brand-500'}`} />
          </div>

          {/* Content overlay */}
          <div className="relative z-10 px-6 pt-5 pb-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                {/* Photo */}
                <div className="relative group shrink-0">
                  <div className="w-20 h-20 rounded-2xl bg-brand-700 border-[3px] border-white/50 flex items-center justify-center text-white text-2xl font-bold shadow-xl overflow-hidden">
                    {fotoDisplay
                      ? <img src={fotoDisplay} alt="" className="w-full h-full object-cover" />
                      : `${emp.nombre.charAt(0)}${emp.apellido.charAt(0)}`
                    }
                  </div>
                  {isAdmin && (
                    <>
                      <button
                        onClick={() => fotoRef.current?.click()}
                        className="absolute inset-0 rounded-2xl flex items-center justify-center bg-black/0 group-hover:bg-black/40 transition-colors opacity-0 group-hover:opacity-100"
                      >
                        <Camera className="w-5 h-5 text-white" />
                      </button>
                      {fotoDisplay && (
                        <button
                          onClick={handleDeletePhoto}
                          title="Eliminar foto"
                          className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 hover:bg-red-600 rounded-full flex items-center justify-center shadow-md opacity-0 group-hover:opacity-100 transition-opacity z-10"
                        >
                          <X className="w-3 h-3 text-white" />
                        </button>
                      )}
                      <input
                        ref={fotoRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={e => e.target.files?.[0] && handlePhotoUpload(e.target.files[0])}
                      />
                    </>
                  )}
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white">{emp.nombre} {emp.apellido}</h1>
                  <p className="text-white/80 text-sm">
                    {emp.cargo}{emp.cargosExtra?.filter(Boolean).map(c => ` · ${c}`).join('')} · {emp.sector}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`badge text-sm py-1 px-3 ${EMPLEADO_ESTADO_COLOR[emp.estado]}`}>
                  {EMPLEADO_ESTADO_LABEL[emp.estado]}
                </span>
                {isAdmin && !editMode && (
                  <button onClick={() => { setForm(formDesde(emp)); setEditMode(true) }} className="btn-secondary bg-white/15 border-white/25 text-white hover:bg-white/25">
                    <Edit2 className="w-4 h-4" /> Editar
                  </button>
                )}
                {isAdmin && !editMode && id !== user?.empleadoId && (
                  <>
                    {emp.estado === 'inactivo' ? (
                      <button
                        onClick={() => setShowReactivar(true)}
                        title="Reactivar empleado"
                        className="btn-secondary bg-emerald-500/20 border-emerald-300/40 text-white hover:bg-emerald-500/40 flex items-center gap-1.5"
                      >
                        <UserCheck className="w-4 h-4" /> Reactivar
                      </button>
                    ) : (
                      <button
                        onClick={() => setShowDesactivar(true)}
                        title="Desactivar empleado"
                        className="btn-secondary bg-amber-500/20 border-amber-300/40 text-white hover:bg-amber-500/40 flex items-center gap-1.5"
                      >
                        <UserX className="w-4 h-4" /> Desactivar
                      </button>
                    )}
                    {user?.role === 'admin' && (
                      <button onClick={() => { setShowDelete(true); setDeleteErr('') }} title="Eliminar empleado"
                        className="btn-secondary bg-red-500/20 border-red-300/40 text-white hover:bg-red-500/40">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </>
                )}
                {isAdmin && editMode && (
                  <>
                    <button onClick={() => { setEditMode(false); setSaveError('') }} disabled={savingEmail} className="btn-secondary bg-white/15 border-white/25 text-white hover:bg-white/25 disabled:opacity-50">
                      <X className="w-4 h-4" /> Cancelar
                    </button>
                    <button onClick={handleSave} disabled={savingEmail} className="btn-primary disabled:opacity-50">
                      {savingEmail
                        ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Guardando...</>
                        : <><Save className="w-4 h-4" /> Guardar</>}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Quick stats */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-5">
              {[
                { label: 'Antigüedad', value: antiguedad, icon: Calendar },
                { label: 'Edad', value: edad ? `${edad} años` : '—', icon: User },
                { label: 'Jornada', value: emp.jornada, icon: Clock },
              ].map(({ label, value, icon: Icon }) => (
                <div key={label} className="bg-white/15 backdrop-blur-sm rounded-xl p-3 border border-white/20">
                  <div className="flex items-center gap-1.5 mb-1">
                    <Icon className="w-3.5 h-3.5 text-white/70" />
                    <p className="text-xs text-white/70">{label}</p>
                  </div>
                  <p className="text-sm font-semibold text-white">{value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Error al guardar (ej: email duplicado) */}
      {saveError && (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20 p-4 flex gap-3">
          <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          <p className="text-sm text-red-700 dark:text-red-400">{saveError}</p>
        </div>
      )}

      {/* Missing data warning */}
      {missingFields.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:border-amber-700/30 dark:bg-amber-900/10 p-4 flex gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              Perfil incompleto · {missingFields.length} dato{missingFields.length > 1 ? 's' : ''} faltante{missingFields.length > 1 ? 's' : ''}
            </p>
            <p className="text-xs text-amber-700/80 dark:text-amber-400/80 mt-0.5">
              {isAdmin
                ? 'Completá los datos del empleado en la pestaña Personal para desactivar este aviso.'
                : 'Comunicáte con RRHH para completar tu perfil. Faltan los siguientes datos:'}
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {missingFields.map(f => (
                <span key={f} className="inline-flex items-center gap-1 text-xs bg-amber-100 dark:bg-amber-800/25 text-amber-700 dark:text-amber-300 rounded-full px-2.5 py-0.5 border border-amber-200 dark:border-amber-700/30 font-medium">
                  <AlertCircle className="w-3 h-3 shrink-0" />{f}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="desliza gap-1 border-b border-slate-200 dark:border-slate-800">
        {TABS.map((t, i) => (
          <button
            key={t}
            onClick={() => setTab(i)}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              tab === i
                ? 'border-brand-700 text-brand-700 dark:border-brand-400 dark:text-brand-400'
                : 'border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Tab: Personal */}
      {tab === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="card p-5">
            <p className="section-title mb-4 flex items-center gap-2"><User className="w-4 h-4" /> Datos Personales</p>
            <div className="space-y-3">
              {[
                { label: 'Nombre', key: 'nombre', value: form.nombre },
                { label: 'Apellido', key: 'apellido', value: form.apellido },
                { label: 'DNI', key: 'dni', value: form.dni },
                { label: 'CUIL', key: 'cuil', value: form.cuil },
              ].map(({ label, key, value }) => (
                <div key={label} className="flex flex-col sm:flex-row sm:items-center gap-1 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 sm:w-40 shrink-0">{label}</span>
                  {isAdmin && editMode
                    ? <input className="form-input text-sm flex-1" value={value} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />
                    : <span className="text-sm text-slate-700 dark:text-slate-300 min-w-0">{value || '—'}</span>
                  }
                </div>
              ))}
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 sm:w-40 shrink-0">Fecha de nacimiento</span>
                {isAdmin && editMode
                  ? <input className="form-input text-sm flex-1" type="date" value={form.fechaNacimiento} onChange={e => setForm(f => ({ ...f, fechaNacimiento: e.target.value }))} />
                  : <span className="text-sm text-slate-700 dark:text-slate-300 min-w-0">{emp.fechaNacimiento ? `${formatFecha(emp.fechaNacimiento)}${edad ? ` (${edad} años)` : ''}` : '—'}</span>
                }
              </div>
              <div className="flex flex-col sm:flex-row sm:items-start gap-1 py-2 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 sm:w-40 shrink-0 sm:pt-2">Email</span>
                {isAdmin && editMode ? (
                  <div className="flex-1">
                    <input
                      className="form-input text-sm w-full"
                      type="email"
                      value={form.email}
                      onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                    />
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                      ⚠️ Cambiar el email también cambia el usuario de inicio de sesión del empleado.
                    </p>
                  </div>
                ) : (
                  <span className="text-sm text-slate-700 dark:text-slate-300 min-w-0">{emp.email}</span>
                )}
              </div>
              {[
                { label: 'Teléfono', key: 'telefono', value: form.telefono },
                { label: 'Dirección', key: 'direccion', value: form.direccion },
                { label: 'CBU', key: 'cbu', value: form.cbu },
                { label: 'Banco', key: 'banco', value: form.banco },
              ].map(({ label, key, value }) => (
                <div key={label} className="flex flex-col sm:flex-row sm:items-center gap-1 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 sm:w-40 shrink-0">{label}</span>
                  {isAdmin && editMode
                    ? <input className="form-input text-sm flex-1" value={value} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />
                    : <span className="text-sm text-slate-700 dark:text-slate-300 min-w-0">{value || '—'}</span>
                  }
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-6">
            <div className="card p-5">
              <p className="section-title mb-4 flex items-center gap-2"><Phone className="w-4 h-4" /> Contacto de Emergencia</p>
              <div className="space-y-3">
                {[
                  { label: 'Nombre', key: 'contactoNombre', value: form.contactoNombre },
                  { label: 'Teléfono', key: 'contactoTelefono', value: form.contactoTelefono },
                  { label: 'Relación', key: 'contactoRelacion', value: form.contactoRelacion },
                ].map(({ label, key, value }) => (
                  <div key={label} className="flex flex-col sm:flex-row sm:items-center gap-1 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 sm:w-28 shrink-0">{label}</span>
                    {isAdmin && editMode
                      ? <input className="form-input text-sm flex-1" value={value} onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))} />
                      : <span className="text-sm text-slate-700 dark:text-slate-300 min-w-0">{value || '—'}</span>
                    }
                  </div>
                ))}
              </div>
            </div>

            {/* Password management (admin only) */}
            {isAdmin && (
              <div className="card p-5">
                <p className="section-title mb-4 flex items-center gap-2"><Lock className="w-4 h-4" /> Gestión de Contraseña</p>
                {empUser ? (
                  <div className="space-y-4">

                    {/* ── Rol de acceso ─────────────────────────────────── */}
                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4 border border-slate-200 dark:border-slate-700">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200 mb-3 flex items-center gap-2">
                        <Shield className="w-4 h-4" /> Rol de acceso
                      </p>
                      <div className="flex items-center justify-between gap-3">
                        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                          empUser.role === 'admin'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                            : empUser.role === 'comunicaciones'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                              : empUser.role === 'rrhh'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : empUser.role === 'novedades'
                                  ? 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                        }`}>
                          {empUser.role === 'admin' ? '⭐ Administrador'
                            : empUser.role === 'comunicaciones' ? '📢 Comunicaciones'
                            : empUser.role === 'rrhh' ? '👥 Gestión de Personal'
                            : empUser.role === 'novedades' ? '📋 Novedades Internas'
                            : '👤 Empleado'}
                        </span>

                        {id !== user?.empleadoId && user?.role === 'admin' ? (
                          roleStatus === 'loading' ? (
                            <span className="text-xs text-slate-400 flex items-center gap-1">
                              <Loader2 className="w-3 h-3 animate-spin" /> Guardando...
                            </span>
                          ) : (
                            <select
                              value={empUser.role}
                              onChange={e => {
                                const nuevo = e.target.value as 'admin' | 'employee' | 'comunicaciones' | 'rrhh' | 'novedades'
                                if (nuevo !== empUser.role) setConfirmRole(nuevo)
                              }}
                              className="form-select text-xs py-1 w-auto"
                            >
                              <option value="employee">👤 Empleado</option>
                              <option value="rrhh">👥 Gestión de Personal</option>
                              <option value="comunicaciones">📢 Comunicaciones</option>
                              <option value="novedades">📋 Novedades Internas</option>
                              <option value="admin">⭐ Administrador</option>
                            </select>
                          )
                        ) : (
                          <span className="text-xs text-slate-400 italic">Tu cuenta</span>
                        )}
                      </div>

                      {roleStatus === 'ok' && (
                        <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-2 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Rol actualizado correctamente.
                        </p>
                      )}
                      {roleStatus === 'error' && (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5" /> No se pudo actualizar el rol.
                        </p>
                      )}
                    </div>

                    {/* Secure reset via email */}
                    <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl p-4 border border-blue-100 dark:border-blue-800">
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">Reenviar aviso de acceso</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                        Se le avisa por mail a <strong>{empUser.email}</strong> que ya puede entrar. Al portal se entra con la cuenta de Google de ese mismo correo.
                      </p>
                      {resetStatus === 'sent' && (
                        <div className="bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 rounded-lg px-3 py-2 text-xs flex items-center gap-2 mb-2">
                          <CheckCircle2 className="w-4 h-4 shrink-0" /> Aviso enviado correctamente al email del empleado.
                        </div>
                      )}
                      {resetStatus === 'error' && (
                        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-400 rounded-lg px-3 py-2 text-xs flex items-center gap-2 mb-2">
                          <AlertCircle className="w-4 h-4 shrink-0" /> {resetError || 'No se pudo enviar. Verificá que el email esté configurado.'}
                        </div>
                      )}
                      <button
                        onClick={handleSendResetEmail}
                        disabled={resetStatus === 'sending' || resetStatus === 'sent'}
                        className="btn-primary text-sm disabled:opacity-50"
                      >
                        {resetStatus === 'sending' ? (
                          <><Shield className="w-4 h-4 animate-pulse" /> Enviando...</>
                        ) : resetStatus === 'sent' ? (
                          <><CheckCircle2 className="w-4 h-4" /> Enviado</>
                        ) : (
                          <><Mail className="w-4 h-4" /> Reenviar aviso de acceso</>
                        )}
                      </button>
                    </div>

                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-400">Este empleado no tiene cuenta de acceso creada.</p>
                    {createAcctStatus === 'done' ? (
                      <p className="text-sm text-emerald-600 dark:text-emerald-400">
                        ✓ Cuenta creada. Se le avisó por mail a <strong>{emp.email}</strong> que ya puede entrar con su cuenta de Google.
                      </p>
                    ) : (
                      <>
                        <button
                          onClick={handleCreateAccount}
                          disabled={createAcctStatus === 'creating' || !emp.email}
                          className="btn-primary text-sm py-2 px-4 flex items-center gap-2 disabled:opacity-60"
                        >
                          {createAcctStatus === 'creating'
                            ? <><Loader2 className="w-4 h-4 animate-spin" /> Creando cuenta...</>
                            : <><Mail className="w-4 h-4" /> Crear cuenta de acceso y avisarle</>}
                        </button>
                        {createAcctStatus === 'error' && (
                          <p className="text-sm text-red-500 dark:text-red-400">{createAcctErr}</p>
                        )}
                        <p className="text-xs text-slate-400">
                          Se creará la cuenta con el email <strong>{emp.email || '(sin email)'}</strong> y se le avisará que ya puede entrar. Tiene que usar la cuenta de Google de ese correo.
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab: Laboral */}
      {tab === 1 && (
        <div className="card p-5">
          <p className="section-title mb-4 flex items-center gap-2"><Building2 className="w-4 h-4" /> Datos Laborales</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2">
            <EditField label="Sector" value={form.sector} editMode={isAdmin && editMode}
              editor={<select className="form-select text-sm" value={form.sector} onChange={e => setForm(f => ({ ...f, sector: e.target.value, cargo: '' }))}>{SECTORES.map(s => <option key={s}>{s}</option>)}</select>} />
            <EditField label="Cargo principal" value={form.cargo} editMode={isAdmin && editMode}
              editor={<select className="form-select text-sm" value={form.cargo} onChange={e => setForm(f => ({ ...f, cargo: e.target.value }))}>
                <option value="">Seleccionar</option>
                {(CARGOS_POR_SECTOR[form.sector] ?? []).map(c => <option key={c}>{c}</option>)}
              </select>} />

            {/* Puestos adicionales */}
            <div className="py-2.5 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block mb-2">Puestos adicionales</span>
              {isAdmin && editMode ? (
                <div className="space-y-2">
                  {form.cargosExtra.map((c, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        className="form-input text-sm flex-1"
                        value={c}
                        onChange={e => setForm(f => ({ ...f, cargosExtra: f.cargosExtra.map((x, j) => j === i ? e.target.value : x) }))}
                        placeholder="Ej: Secretario/a de la Fundación"
                      />
                      <button
                        type="button"
                        onClick={() => setForm(f => ({ ...f, cargosExtra: f.cargosExtra.filter((_, j) => j !== i) }))}
                        className="text-red-400 hover:text-red-600 shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setForm(f => ({ ...f, cargosExtra: [...f.cargosExtra, ''] }))}
                    className="text-sm text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1 mt-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Agregar puesto
                  </button>
                </div>
              ) : form.cargosExtra.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {form.cargosExtra.filter(Boolean).map((c, i) => (
                    <span key={i} className="text-xs bg-brand-50 dark:bg-brand-900/20 text-brand-700 dark:text-brand-400 px-2.5 py-1 rounded-full border border-brand-200 dark:border-brand-800 font-medium">
                      {c}
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-sm text-slate-400 dark:text-slate-500">—</span>
              )}
            </div>

            <EditField label="Fecha de ingreso" value={formatFecha(emp.fechaIngreso)} editMode={isAdmin && editMode}
              editor={<input className="form-input text-sm" type="date" value={form.fechaIngreso} onChange={e => setForm(f => ({ ...f, fechaIngreso: e.target.value }))} />} />
            <EditField label="Antigüedad" value={antiguedad} editMode={false} editor={null} />
            <EditField label="Jornada" value={form.jornada} editMode={isAdmin && editMode}
              editor={<select className="form-select text-sm" value={form.jornada} onChange={e => setForm(f => ({ ...f, jornada: e.target.value as typeof form.jornada }))}>
                <option>Full Time</option><option>Part Time</option><option>6 horas diarias</option>
              </select>} />
            <EditField label="Supervisor" value={form.supervisor || '—'} editMode={isAdmin && editMode}
              editor={<input className="form-input text-sm" value={form.supervisor} onChange={e => setForm(f => ({ ...f, supervisor: e.target.value }))} />} />
            <EditField label="Estado" value={EMPLEADO_ESTADO_LABEL[form.estado as EmpleadoEstado] || form.estado} editMode={isAdmin && editMode}
              editor={<select className="form-select text-sm" value={form.estado} onChange={e => setForm(f => ({ ...f, estado: e.target.value as EmpleadoEstado }))}>
                <option value="activo">Activo</option><option value="inactivo">Inactivo</option>
                <option value="licencia">En Licencia</option>
              </select>} />
          </div>
        </div>
      )}

      {/* Tab: Documentos (Recibos) */}
      {tab === 2 && (
        <div className="card overflow-hidden">
          <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <p className="section-title">Recibos de Sueldo</p>
            {isAdmin && (
              <Link href="/dashboard/recibos" className="btn-primary text-sm">
                <FileText className="w-4 h-4" /> Subir recibo
              </Link>
            )}
          </div>
          {misRecibos.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-slate-500 text-sm">No hay recibos disponibles.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {misRecibos.map(r => (
                <div key={r.id} className="px-5 py-3.5 flex items-center gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                  <div className="w-10 h-10 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5 text-brand-700 dark:text-brand-400" />
                  </div>
                  <div className="flex-1">
                    <p className="font-medium text-slate-700 dark:text-slate-200">{formatMes(r.mes, r.anio)}</p>
                    <p className="text-xs text-slate-400">Subido: {formatFecha(r.fechaSubida)}</p>
                  </div>
                  {r.archivoUrl ? (
                    <button
                      onClick={() => handleVerRecibo(r)}
                      disabled={downloadingReciboId === r.id}
                      className="btn-secondary text-sm py-1.5 inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {downloadingReciboId === r.id
                        ? <><Loader2 className="w-4 h-4 animate-spin" /> Cargando...</>
                        : <><Download className="w-4 h-4" /> Ver PDF</>
                      }
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400 px-2">Sin archivo</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab: Credencial ART */}
      {tab === 3 && (
        <CredencialArt
          empleadoId={emp.id}
          credencial={emp}
          puedeEditar={isAdmin}
          onCambio={c => updateEmpleado(emp.id, c)}
        />
      )}

      {/* Tab: Solicitudes */}
      {tab === 4 && (
        <div className="card overflow-hidden">
          <div className="p-5 border-b border-slate-100 dark:border-slate-800">
            <p className="section-title">Solicitudes</p>
            <p className="section-subtitle">{misSolicitudes.length} solicitudes registradas</p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {misSolicitudes.length === 0 ? (
              <div className="p-10 text-center">
                <ClipboardList className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-slate-500 text-sm">Sin solicitudes registradas.</p>
              </div>
            ) : misSolicitudes.map(sol => (
              <div key={sol.id} className="p-4 flex items-start gap-3">
                <span className={`badge ${SOLICITUD_ESTADO_COLOR[sol.estado]} mt-0.5`}>
                  {SOLICITUD_ESTADO_LABEL[sol.estado]}
                </span>
                <div className="flex-1">
                  <p className="font-medium text-slate-700 dark:text-slate-200">{SOLICITUD_TIPO_LABEL[sol.tipo]}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{sol.descripcion}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {formatFecha(sol.fechaInicio)}{sol.fechaFin ? ` al ${formatFecha(sol.fechaFin)}` : ''}
                    · Creada: {formatFecha(sol.fechaCreacion)}
                  </p>
                  {sol.comentarioAdmin && (
                    <p className="text-xs text-brand-600 dark:text-brand-400 mt-1 italic">RRHH: {sol.comentarioAdmin}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab: Historial */}
      {tab === 5 && (
        <HistorialTab
          empleado={emp}
          isAdmin={isAdmin}
          misSolicitudes={misSolicitudes}
          misRecibos={misRecibos}
          onGuardarDesvinculacion={cambios => actualizarDesvinculacion(emp.id, cambios)}
          avisar={avisar}
        />
      )}

      {pdfViewer && (
        <PdfViewerOverlay viewer={pdfViewer} onClose={() => setPdfViewer(null)} />
      )}

      {showDesactivar && (
        <DesactivarModal
          nombreCompleto={`${emp.nombre} ${emp.apellido}`}
          form={desactivarForm}
          setForm={setDesactivarForm}
          onClose={() => setShowDesactivar(false)}
          onConfirm={handleDesactivar}
        />
      )}

      {showReactivar && (
        <ReactivarModal
          nombreCompleto={`${emp.nombre} ${emp.apellido}`}
          onClose={() => setShowReactivar(false)}
          onConfirm={() => { reactivarEmpleado(id); setShowReactivar(false) }}
        />
      )}

      {showDelete && (
        <EliminarModal
          nombreCompleto={`${emp.nombre} ${emp.apellido}`}
          deleting={deleting}
          error={deleteErr}
          onClose={() => setShowDelete(false)}
          onConfirm={handleDelete}
        />
      )}

      {confirmRole && (
        <ConfirmarRolModal
          rol={confirmRole}
          nombre={emp.nombre}
          onClose={() => setConfirmRole(null)}
          onConfirm={() => handleSetRole(confirmRole)}
        />
      )}

    </div>
  )
}

// Los valores del formulario de la ficha, a partir del legajo.
function formDesde(emp: Empleado | undefined) {
  return {
    nombre: emp?.nombre ?? '', apellido: emp?.apellido ?? '', dni: emp?.dni ?? '',
    cuil: emp?.cuil ?? '', email: emp?.email ?? '',
    fechaNacimiento: emp?.fechaNacimiento ?? '', telefono: emp?.telefono ?? '',
    direccion: emp?.direccion ?? '', sector: emp?.sector ?? '', cargo: emp?.cargo ?? '',
    cargosExtra: emp?.cargosExtra ?? [] as string[],
    jornada: (emp?.jornada ?? 'Full Time') as string,
    supervisor: emp?.supervisor ?? '', estado: (emp?.estado ?? 'activo') as string,
    fechaIngreso: emp?.fechaIngreso ?? '',
    contactoNombre: emp?.contactoEmergencia?.nombre ?? '',
    contactoTelefono: emp?.contactoEmergencia?.telefono ?? '',
    contactoRelacion: emp?.contactoEmergencia?.relacion ?? '',
    cbu: emp?.cbu ?? '', banco: emp?.banco ?? '',
  }
}
