'use client'

import { puedePublicar } from '@/lib/permisos'
import { useDialogos } from '@/components/Dialogos'
import { useEscape } from '@/lib/useEscape'
import { useState, useMemo, useRef, useEffect } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { useData } from '@/contexts/DataContext'
import { EVENTOS_FIJOS_IDS } from '@/contexts/useEventosCrud'
import { supabase } from '@/lib/supabase'
import ImageLightbox from '@/components/ImageLightbox'
import Linkify from '@/components/Linkify'
import { comprimirImagen } from '@/lib/comprimirImagen'
import { BotonCopiar } from '@/components/BotonCopiar'
import { textoEventoWhatsapp } from '@/lib/compartir'
import { estaProgramada, publicarEnISO, isoAInputLocal, textoProgramada, manianaALasOcho } from '@/contexts/programado'
import { parseLocalDate, EVENTO_TIPO_LABEL, EVENTO_TIPO_COLOR, formatFecha, hoyAR } from '@/lib/utils'
import { expandirEventos, ocurrenciasEnRango, textoRepeticion, REPETICION_LABEL } from '@/lib/recurrencia'
import type { EventoTipo, Evento, EventoRepeticion, NovedadCategoria } from '@/types'
import {
  Calendar, PartyPopper, Plus, ChevronLeft, ChevronRight,
  Edit2, Trash2, X, Save, Image as ImageIcon, Loader2,
  Paperclip, Download, Pin, Bell, Mail, Lock, Users, Megaphone, Repeat, Clock,
} from 'lucide-react'

type NotifyChannel = 'app' | 'email'
type EventoForm = Omit<Evento, 'id'> & {
  notifyChannels: NotifyChannel[]
  addToComunicaciones: boolean
  // Lo que entrega el <input type="datetime-local">; se convierte a ISO recién
  // al guardar (ver publicarEnISO).
  publicarEnLocal: string
}

// Agrupados para que el select no sea una lista de veinte cosas sueltas.
const GRUPOS_TIPO_EVENTO: { grupo: string; tipos: EventoTipo[] }[] = [
  { grupo: 'Fechas especiales', tipos: ['conmemoracion', 'efemeride', 'feriado', 'religioso', 'acto'] },
  { grupo: 'Vida escolar', tipos: ['jornada', 'proyecto', 'examen', 'boletines', 'inscripciones', 'graduacion', 'salida'] },
  { grupo: 'Encuentros', tipos: ['reunion', 'reunion_padres', 'capacitacion', 'institucional'] },
  { grupo: 'Actividades', tipos: ['deportivo', 'cultural', 'campana'] },
  { grupo: 'Operativos', tipos: ['administrativo', 'mantenimiento', 'simulacro', 'gremial', 'receso', 'otro'] },
]

// Fondo de celda del calendario (más saturado que el badge para que se vea bien)
const EVENTO_TIPO_CELL_BG: Record<EventoTipo, string> = {
  feriado:       'bg-blue-200 dark:bg-blue-900/60',
  jornada:       'bg-purple-200 dark:bg-purple-900/60',
  acto:          'bg-amber-200 dark:bg-amber-900/60',
  capacitacion:  'bg-emerald-200 dark:bg-emerald-900/60',
  reunion:       'bg-orange-200 dark:bg-orange-900/60',
  receso:        'bg-cyan-200 dark:bg-cyan-900/60',
  proyecto:      'bg-green-200 dark:bg-green-900/60',
  institucional: 'bg-indigo-200 dark:bg-indigo-900/60',
  reunion_padres:'bg-rose-200 dark:bg-rose-900/60',
  examen:        'bg-red-200 dark:bg-red-900/60',
  inscripciones: 'bg-teal-200 dark:bg-teal-900/60',
  salida:        'bg-lime-200 dark:bg-lime-900/60',
  religioso:     'bg-violet-200 dark:bg-violet-900/60',
  conmemoracion: 'bg-fuchsia-200 dark:bg-fuchsia-900/60',
  efemeride:     'bg-sky-200 dark:bg-sky-900/60',
  boletines:     'bg-yellow-200 dark:bg-yellow-900/60',
  graduacion:    'bg-amber-300 dark:bg-amber-900/60',
  deportivo:     'bg-green-300 dark:bg-green-900/60',
  cultural:      'bg-pink-200 dark:bg-pink-900/60',
  campana:       'bg-orange-300 dark:bg-orange-900/60',
  administrativo:'bg-stone-200 dark:bg-stone-800/80',
  mantenimiento: 'bg-zinc-200 dark:bg-zinc-800/80',
  simulacro:     'bg-red-300 dark:bg-red-900/60',
  gremial:       'bg-neutral-300 dark:bg-neutral-700/80',
  otro:          'bg-slate-200 dark:bg-slate-700/80',
}

const PORTAL_LAUNCH = '2026-06-09'
const PORTAL_LAUNCH_YEAR = 2026
const ANIVERSARIO_ID = '__aniversario_portal__'

// Feriados, actos y el aniversario viven en el código, no en la base: no tiene
// sentido ofrecer editar ni eliminar, porque el siguiente sync los restaura.
const esEventoFijo = (id: string) => id === ANIVERSARIO_ID || EVENTOS_FIJOS_IDS.has(id)

function makeAniversario(year: number): Evento {
  const years = year - PORTAL_LAUNCH_YEAR
  const titulo = years <= 0
    ? '🎉 ¡Lanzamiento del Portal RRHH!'
    : `🎉 ${years} ${years === 1 ? 'año' : 'años'} del Portal RRHH`
  const descripcion = years <= 0
    ? '¡Hoy ponemos en marcha el Portal de Empleados de la Fundación Neuquén Oeste!'
    : `¡Hace ${years} ${years === 1 ? 'año' : 'años'} lanzamos el Portal RRHH! Gracias al equipo por acompañarnos.`
  return { id: ANIVERSARIO_ID, titulo, fecha: `${year}-06-09`, tipo: 'institucional', descripcion }
}

const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const MESES_NOMBRE = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
]

function emptyForm(): EventoForm {
  return {
    titulo: '', fecha: '', tipo: 'jornada', descripcion: '',
    importante: false, fijado: false, destinatarios: [],
    notifyChannels: [], addToComunicaciones: false,
    publicarEnLocal: '',
  }
}

export default function EventosPage() {
  const { user, empleado } = useAuth()
  const { empleados, eventos, addEvento, updateEvento, deleteEvento, addNovedad } = useData()
  const { avisar } = useDialogos()
  const publica = puedePublicar(user?.role)

  const hoy = new Date()
  const [viewAnio, setViewAnio] = useState(hoy.getFullYear())
  const [viewMes, setViewMes] = useState(hoy.getMonth()) // 0-based

  const [modal, setModal] = useState<{ mode: 'add' | 'edit'; evento?: Evento; fechaDefault?: string } | null>(null)
  const [form, setForm] = useState<EventoForm>(emptyForm())
  const [destSearch, setDestSearch] = useState('')
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null)
  const [uploadingImg, setUploadingImg] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const imgRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleImageUpload(file: File) {
    if (!supabase) return
    setUploadingImg(true)
    try {
      // Ver el mismo comentario en comunicaciones/page.tsx: una foto de la
      // cámara puede pesar varios MB a resolución completa, de sobra para
      // superar el límite del bucket. Se comprime antes de subir, salvo GIF.
      const esGif = file.type === 'image/gif'
      if (esGif && file.size > 8 * 1024 * 1024) {
        avisar('El GIF no puede superar los 8 MB.')
        return
      }
      const subida = esGif ? file : await comprimirImagen(file, 1600)
      const ext = esGif ? 'gif' : 'jpg'
      const path = `eventos/${Date.now()}.${ext}`
      const { error } = await supabase.storage.from('fno-media').upload(path, subida, {
        upsert: false, contentType: esGif ? file.type : 'image/jpeg',
      })
      if (!error) {
        const { data } = supabase.storage.from('fno-media').getPublicUrl(path)
        setForm(f => ({ ...f, imagen: data.publicUrl }))
      } else {
        avisar('No se pudo subir la imagen: ' + error.message)
      }
    } catch (e) {
      avisar('No se pudo procesar la imagen: ' + (e instanceof Error ? e.message : 'error desconocido'))
    } finally {
      setUploadingImg(false)
    }
  }

  async function handleFileUpload(file: File) {
    if (!supabase) return
    if (file.size > 15 * 1024 * 1024) { avisar('El archivo no puede superar los 15 MB.'); return }
    setUploadingFile(true)
    try {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
      const path = `eventos/adjuntos/${Date.now()}_${safe}`
      const { error } = await supabase.storage.from('fno-media').upload(path, file, { upsert: false, contentType: file.type })
      if (!error) {
        const { data } = supabase.storage.from('fno-media').getPublicUrl(path)
        setForm(f => ({ ...f, adjuntoUrl: data.publicUrl, adjuntoNombre: file.name }))
      } else {
        avisar('No se pudo subir el archivo: ' + error.message)
      }
    } finally {
      setUploadingFile(false)
    }
  }

  // ── Eventos visibles según destinatarios ─────────────────────────────────
  const eventosVisibles = useMemo(() => {
    return eventos.filter(ev => {
      // Programado: lo ve sólo quien publica, para poder revisarlo antes de que
      // salga. La misma regla está en la base (migración de publicación
      // programada); acá es para que la pantalla acompañe.
      if (estaProgramada(ev) && !publica) return false
      if (!ev.destinatarios || ev.destinatarios.length === 0) return true
      if (publica) return true
      return ev.destinatarios.includes(empleado?.id ?? '')
    })
  }, [eventos, publica, empleado?.id])

  // ── Cumpleaños del mes actual ─────────────────────────────────────────────
  const cumpleaniosMes = useMemo(() => empleados.filter(e => {
    // Un empleado desvinculado seguía cumpliendo años en el calendario, con
    // foto y todo, aunque el aviso automático de cumpleaños ya no lo saluda.
    if (e.estado === 'inactivo') return false
    if (!e.fechaNacimiento) return false
    const nac = parseLocalDate(e.fechaNacimiento)
    return nac.getMonth() === viewMes
  }).sort((a, b) => {
    const da = parseLocalDate(a.fechaNacimiento).getDate()
    const db = parseLocalDate(b.fechaNacimiento).getDate()
    return da - db
  }), [empleados, viewMes])

  // ── Aniversario del portal (virtual, recurrente cada 9 de junio) ─────────
  const aniversarioPortal = useMemo(() => makeAniversario(viewAnio), [viewAnio])

  // ── Eventos del mes visible (incluyendo aniversario si es junio) ──────────
  // Los eventos que se repiten se expanden al rango del mes que se está viendo:
  // en la base hay una sola fila (ver src/lib/recurrencia.ts).
  const eventosMes = useMemo(() => {
    const ultimo = new Date(viewAnio, viewMes + 1, 0).getDate()
    const mm = String(viewMes + 1).padStart(2, '0')
    const base = expandirEventos(
      eventosVisibles,
      `${viewAnio}-${mm}-01`,
      `${viewAnio}-${mm}-${String(ultimo).padStart(2, '0')}`,
    )
    return viewMes === 5 ? [...base, aniversarioPortal] : base
  }, [eventosVisibles, viewAnio, viewMes, aniversarioPortal])

  // ── Eventos del día seleccionado ──────────────────────────────────────────
  const eventosDia = useMemo(() => {
    if (!selectedDay) return []
    const base = expandirEventos(eventosVisibles, selectedDay, selectedDay)
    return selectedDay === `${viewAnio}-06-09` ? [...base, aniversarioPortal] : base
  }, [eventosVisibles, selectedDay, viewAnio, aniversarioPortal])

  // ── Deep link: /dashboard/eventos?ev=<id> ────────────────────────────────
  //
  // Es a donde llevan la push, la campanita y el botón del mail. Se lee de
  // window.location y no con useSearchParams a propósito: esta pantalla es
  // estática y useSearchParams la obligaría a envolverse en un Suspense.
  //
  // Espera a que el sync traiga los eventos: al abrir desde una notificación la
  // lista todavía está vacía.
  const deepLinkAplicado = useRef(false)
  useEffect(() => {
    if (deepLinkAplicado.current || typeof window === 'undefined') return
    const id = new URLSearchParams(window.location.search).get('ev')
    if (!id) { deepLinkAplicado.current = true; return }

    const ev = eventos.find(e => e.id === id)
    if (!ev) return // todavía no sincronizó; se reintenta cuando lleguen

    // Si se repite, se abre en la ocurrencia que viene, no en la del año en que
    // se cargó: es lo que la persona espera al tocar el aviso de hoy.
    const hoyTxt = hoyAR()
    const proxima = ev.fecha >= hoyTxt
      ? ev.fecha
      : ocurrenciasEnRango(ev, hoyTxt, `${Number(hoyTxt.slice(0, 4)) + 5}-12-31`)[0] ?? ev.fecha

    const d = parseLocalDate(proxima)
    setViewAnio(d.getFullYear())
    setViewMes(d.getMonth())
    setSelectedDay(proxima)
    deepLinkAplicado.current = true

    // Se limpia la query para que recargar no vuelva a arrastrar al mismo día.
    window.history.replaceState({}, '', '/dashboard/eventos')
  }, [eventos])

  // ── Navegar meses ─────────────────────────────────────────────────────────
  function prevMes() {
    if (viewMes === 0) { setViewMes(11); setViewAnio(y => y - 1) }
    else setViewMes(m => m - 1)
    setSelectedDay(null)
  }
  function nextMes() {
    if (viewMes === 11) { setViewMes(0); setViewAnio(y => y + 1) }
    else setViewMes(m => m + 1)
    setSelectedDay(null)
  }

  // ── Abrir modal ───────────────────────────────────────────────────────────
  function openAdd(fechaDefault?: string) {
    setForm({ ...emptyForm(), fecha: fechaDefault ?? '' })
    setDestSearch('')
    setModal({ mode: 'add', fechaDefault })
  }
  function openEdit(evClickeado: Evento) {
    // Si lo que se tocó es una repetición, hay que editar el evento original:
    // la copia expandida trae la fecha de ESA ocurrencia, y guardarla movería
    // el arranque de toda la serie al año que se estaba mirando.
    const ev = eventos.find(e => e.id === evClickeado.id) ?? evClickeado
    setForm({
      titulo: ev.titulo, fecha: ev.fecha, hora: ev.hora, tipo: ev.tipo,
      descripcion: ev.descripcion ?? '', imagen: ev.imagen,
      adjuntoUrl: ev.adjuntoUrl, adjuntoNombre: ev.adjuntoNombre,
      importante: ev.importante ?? false, fijado: ev.fijado ?? false,
      destinatarios: ev.destinatarios ?? [],
      repeticion: ev.repeticion, repeticionCada: ev.repeticionCada,
      repeticionHasta: ev.repeticionHasta,
      // Faltaba, y el formulario manda todo lo que tiene: abrir un "todos los
      // martes y jueves" y guardar sin tocar nada le borraba los días y lo
      // dejaba cayendo sólo el día de su fecha.
      repeticionDias: ev.repeticionDias,
      notifyChannels: [], addToComunicaciones: false,
      publicarEnLocal: isoAInputLocal(ev.publicarEn),
    })
    setDestSearch('')
    setModal({ mode: 'edit', evento: ev })
  }

  function toggleDest(id: string) {
    setForm(f => ({
      ...f,
      destinatarios: (f.destinatarios ?? []).includes(id)
        ? (f.destinatarios ?? []).filter(d => d !== id)
        : [...(f.destinatarios ?? []), id],
    }))
  }

  function toggleNotify(ch: NotifyChannel) {
    setForm(f => ({
      ...f,
      notifyChannels: f.notifyChannels.includes(ch)
        ? f.notifyChannels.filter(c => c !== ch)
        : [...f.notifyChannels, ch],
    }))
  }

  async function handleSave() {
    if (guardando) return // ya se está guardando (anti doble-click)
    if (!form.titulo.trim() || !form.fecha) return
    const { notifyChannels, addToComunicaciones, publicarEnLocal, ...resto } = form
    const publicarEn = publicarEnISO(publicarEnLocal)
    // Programado para una hora que ya pasó: publicarEnISO lo descarta y el
    // evento salía publicado en el acto, sin que nadie lo pidiera. Se frena acá.
    if (publicarEnLocal && !publicarEn) {
      avisar('La fecha y hora de publicación ya pasaron. Elegí una futura, o marcá "Ahora, al guardar".', 'error')
      return
    }
    const eventoData = { ...resto, publicarEn }
    setGuardando(true)
    // Se espera al servidor. Si no se guardó, la ventana queda abierta con lo
    // cargado y el motivo, y no sale ningún aviso.
    const error = modal?.mode === 'edit' && modal.evento
      ? await updateEvento(modal.evento.id, eventoData, notifyChannels)
      : await addEvento(eventoData, notifyChannels)
    if (error) {
      setGuardando(false)
      avisar(error, 'error')
      return
    }
    if (addToComunicaciones) {
      const errorNovedad = await addNovedad({
        titulo: form.titulo,
        contenido: form.descripcion ?? '',
        categoria: 'evento' as NovedadCategoria,
        fechaPublicacion: hoyAR(),
        autor: 'RRHH',
        importante: form.importante ?? false,
        fijado: form.fijado ?? false,
        // Lo mismo que el evento, y no menos: antes la copia en Comunicaciones
        // salía sin el flyer ni el adjunto, y sobre todo se publicaba al
        // instante aunque el evento estuviera programado para el martes.
        imagen: form.imagen,
        adjuntoUrl: form.adjuntoUrl,
        adjuntoNombre: form.adjuntoNombre,
        destinatarios: form.destinatarios ?? [],
        publicarEn,
      }, notifyChannels)
      if (errorNovedad) avisar(`El evento se guardó, pero no la copia en Comunicaciones: ${errorNovedad}`, 'error')
    }
    setGuardando(false)
    setModal(null)
  }

  function handleDelete(id: string) {
    deleteEvento(id)
    setConfirmDelete(null)
    setSelectedDay(null)
  }

  // ── Construir grilla del mes ──────────────────────────────────────────────
  const primerDia = new Date(viewAnio, viewMes, 1).getDay() // 0=Dom
  const diasEnMes = new Date(viewAnio, viewMes + 1, 0).getDate()
  const celdas: (number | null)[] = [
    ...Array(primerDia).fill(null),
    ...Array.from({ length: diasEnMes }, (_, i) => i + 1),
  ]
  // Rellenar hasta múltiplo de 7
  while (celdas.length % 7 !== 0) celdas.push(null)

  // Map de día → eventos (sin cumpleaños, se renderizan por separado)
  const eventosPorDia = useMemo(() => {
    const map: Record<number, { tipo: EventoTipo; titulo: string; hora?: string }[]> = {}
    eventosMes.forEach(ev => {
      const d = parseLocalDate(ev.fecha).getDate()
      if (!map[d]) map[d] = []
      map[d].push({ tipo: ev.tipo, titulo: ev.titulo, hora: ev.hora })
    })
    return map
  }, [eventosMes])

  // Map de día → cantidad de cumpleaños
  const cumplesPorDia = useMemo(() => {
    const map: Record<number, number> = {}
    cumpleaniosMes.forEach(emp => {
      const d = parseLocalDate(emp.fechaNacimiento).getDate()
      map[d] = (map[d] ?? 0) + 1
    })
    return map
  }, [cumpleaniosMes])

  const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`

  useEscape(!!selectedDay, () => setSelectedDay(null))
  useEscape(!!modal, () => setModal(null))
  useEscape(!!confirmDelete, () => setConfirmDelete(null))

  return (
    <div className="page-container">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 dark:text-slate-100">Calendario</h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            Calendario institucional, actos escolares y cumpleaños del equipo
          </p>
        </div>
        {publica && (
          <button onClick={() => openAdd()} className="btn-primary">
            <Plus className="w-4 h-4" /> Agregar evento
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Columna principal: calendario ────────────────────────────────── */}
        <div className="lg:col-span-2 space-y-4">

          {/* Calendario mensual */}
          <div className="card p-5">
            {/* Header del mes */}
            <div className="flex items-center justify-between mb-5">
              <button onClick={prevMes} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 transition-colors">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <h2 className="text-lg font-bold text-slate-800 dark:text-slate-100">
                {MESES_NOMBRE[viewMes]} {viewAnio}
              </h2>
              <button onClick={nextMes} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 transition-colors">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Días de la semana */}
            <div className="grid grid-cols-7 mb-2">
              {DIAS_SEMANA.map(d => (
                <div key={d} className="text-center text-xs font-semibold text-slate-400 dark:text-slate-500 py-1">{d}</div>
              ))}
            </div>

            {/* Celdas del calendario — con el texto del evento adentro, como
                en Google Calendar. Antes la celda era un cuadrado de color y
                había que tocarla para saber qué había ese día. */}
            <div className="grid grid-cols-7 gap-0.5">
              {celdas.map((dia, i) => {
                if (dia === null) {
                  return <div key={`empty-${i}`} className="min-h-[64px] sm:min-h-[92px]" />
                }
                const fechaStr = `${viewAnio}-${String(viewMes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
                const evs = eventosPorDia[dia] ?? []
                const cumpleCount = cumplesPorDia[dia] ?? 0
                const esHoy = fechaStr === hoyStr
                const esSelected = fechaStr === selectedDay
                const esFinDeSemana = [0, 6].includes((primerDia + (dia - 1)) % 7)

                // En pantalla chica entran menos chips; el resto se cuenta.
                const VISIBLES = 2
                const extra = evs.length + (cumpleCount > 0 ? 1 : 0) - VISIBLES

                return (
                  <button
                    key={fechaStr}
                    onClick={() => setSelectedDay(esSelected ? null : fechaStr)}
                    className={`min-h-[64px] sm:min-h-[92px] rounded-lg p-1 flex flex-col gap-0.5 text-left transition-all border
                      ${esSelected
                        ? 'border-brand-600 ring-2 ring-brand-600/40 bg-brand-50 dark:bg-brand-900/30'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'}
                    `}
                  >
                    {/* Número del día — círculo azul si es hoy */}
                    <span className={`text-xs font-semibold w-5 h-5 flex items-center justify-center shrink-0
                      ${esHoy
                        ? 'rounded-full bg-sky-500 text-white'
                        : esFinDeSemana
                          ? 'text-slate-400 dark:text-slate-500'
                          : 'text-slate-700 dark:text-slate-200'}
                    `}>
                      {dia}
                    </span>

                    {/* Chips de eventos: el título entra acá */}
                    <span className="flex flex-col gap-0.5 min-w-0">
                      {evs.slice(0, VISIBLES).map((ev, j) => (
                        <span
                          key={`${ev.titulo}-${j}`}
                          title={ev.hora ? `${ev.hora} · ${ev.titulo}` : ev.titulo}
                          className={`text-[10px] leading-tight rounded px-1 py-0.5 truncate ${EVENTO_TIPO_CELL_BG[ev.tipo]} text-slate-900 dark:text-white`}
                        >
                          {ev.hora ? `${ev.hora} ` : ''}{ev.titulo}
                        </span>
                      ))}
                      {cumpleCount > 0 && evs.length < VISIBLES && (
                        <span className="text-[10px] leading-tight rounded px-1 py-0.5 truncate bg-pink-200 dark:bg-pink-900/60 text-slate-900 dark:text-white">
                          🎂 {cumpleCount} cumple{cumpleCount > 1 ? 's' : ''}
                        </span>
                      )}
                      {extra > 0 && (
                        <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400 px-1">
                          +{extra} más
                        </span>
                      )}
                    </span>
                  </button>
                )
              })}
            </div>

          </div>

          {/* Próximos eventos (30 días) */}
          <div className="card p-5">
            <p className="section-title text-base mb-4 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-brand-600 dark:text-brand-400" /> Próximos 30 días
            </p>
            {(() => {
              const desde = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
              const hasta = new Date(desde.getTime() + 30 * 24 * 60 * 60 * 1000)
              const txt = (d: Date) =>
                `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
              const anivActual = makeAniversario(hoy.getFullYear())
              // Expandido igual que el mes: si no, un evento que se repite no
              // aparecería acá hasta el año de su fecha original.
              const proximos = [...expandirEventos(eventosVisibles, txt(desde), txt(hasta)), anivActual]
                .filter(ev => ev.fecha >= txt(desde) && ev.fecha <= txt(hasta))
                .sort((a, b) => a.fecha.localeCompare(b.fecha))

              if (proximos.length === 0) return (
                <p className="text-slate-400 text-sm text-center py-4">Sin eventos en los próximos 30 días</p>
              )
              return (
                <div className="space-y-3">
                  {proximos.slice(0, 8).map(ev => {
                    const f = parseLocalDate(ev.fecha)
                    const diff = Math.round((f.getTime() - desde.getTime()) / (1000 * 60 * 60 * 24))
                    return (
                      <div key={ev.id} className="flex items-start gap-2.5">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${EVENTO_TIPO_COLOR[ev.tipo]}`}>
                          {diff === 0 ? 'HOY' : `${diff}d`}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{ev.titulo}</p>
                          <p className="text-xs text-slate-400">{formatFecha(ev.fecha)}</p>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </div>

          {/* Lista completa del mes */}
          {(eventosMes.length > 0 || cumpleaniosMes.length > 0) && (
            <div className="card p-5">
              <p className="section-title mb-4 flex items-center gap-2">
                <Calendar className="w-4 h-4" /> Eventos de {MESES_NOMBRE[viewMes]}
              </p>
              <div className="space-y-2">
                {[
                  ...eventosMes.map(ev => ({
                    fecha: ev.fecha,
                    content: (
                      <div key={ev.id} className="flex items-start gap-3">
                        <div className="text-center shrink-0 w-10">
                          <p className="text-base font-bold text-slate-800 dark:text-slate-100">
                            {parseLocalDate(ev.fecha).getDate()}
                          </p>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                            {ev.titulo}{ev.hora && <span className="font-normal text-slate-400"> · {ev.hora}</span>}
                          </p>
                          {ev.descripcion && <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{ev.descripcion}</p>}
                        </div>
                        <span className={`badge text-xs shrink-0 ${EVENTO_TIPO_COLOR[ev.tipo]}`}>
                          {EVENTO_TIPO_LABEL[ev.tipo]}
                        </span>
                        {publica && !esEventoFijo(ev.id) && (
                          <div className="flex gap-1 shrink-0">
                            <button onClick={() => openEdit(ev)} className="p-1.5 rounded hover:bg-sky-100 dark:hover:bg-sky-900/20 text-slate-400 hover:text-sky-600 transition-colors">
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setConfirmDelete(ev.id)} className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-slate-400 hover:text-red-500 transition-colors">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ),
                  })),
                ].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((item, i) => (
                  <div key={i} className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    {item.content}
                  </div>
                ))}

                {cumpleaniosMes.map(e => {
                  const d = String(parseLocalDate(e.fechaNacimiento).getDate()).padStart(2, '0')
                  return (
                    <div key={`c${e.id}`} className="p-3 rounded-xl border border-pink-100 dark:border-pink-900/20 bg-pink-50/50 dark:bg-pink-900/10">
                      <div className="flex items-center gap-3">
                        <div className="text-center shrink-0 w-10">
                          <p className="text-base font-bold text-pink-600 dark:text-pink-400">{parseInt(d)}</p>
                        </div>
                        <div className="w-7 h-7 rounded-full bg-pink-100 dark:bg-pink-900/30 flex items-center justify-center text-pink-600 text-xs font-bold overflow-hidden shrink-0">
                          {e.foto ? <img loading="lazy" width={28} height={28} src={e.foto} alt="" className="w-7 h-7 object-cover" /> : `${e.nombre.charAt(0)}${e.apellido.charAt(0)}`}
                        </div>
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 flex-1">
                          🎂 Cumpleaños de {e.nombre} {e.apellido}
                        </p>
                        <span className="badge text-xs bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-300">Cumpleaños</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* ── Sidebar ──────────────────────────────────────────────────────── */}
        <div className="space-y-4">
          {/* Cumpleaños del mes */}
          <div className="card p-5">
            <p className="section-title text-base mb-4 flex items-center gap-2">
              <PartyPopper className="w-4 h-4 text-pink-500" /> Cumpleaños de {MESES_NOMBRE[viewMes]}
            </p>
            {cumpleaniosMes.length === 0 ? (
              <p className="text-slate-400 text-sm text-center py-4">Sin cumpleaños este mes</p>
            ) : (
              <div className="space-y-3">
                {cumpleaniosMes.map(e => {
                  const nac = parseLocalDate(e.fechaNacimiento)
                  const esHoyBirth = nac.getDate() === hoy.getDate() && viewMes === hoy.getMonth()
                  return (
                    <div key={e.id} className={`flex items-center gap-2.5 p-2.5 rounded-xl transition-colors ${esHoyBirth ? 'bg-pink-50 dark:bg-pink-900/20' : ''}`}>
                      <div className="w-9 h-9 rounded-full bg-pink-100 dark:bg-pink-900/30 flex items-center justify-center text-pink-600 text-xs font-bold overflow-hidden shrink-0">
                        {e.foto ? <img loading="lazy" width={36} height={36} src={e.foto} alt="" className="w-9 h-9 object-cover" /> : `${e.nombre.charAt(0)}${e.apellido.charAt(0)}`}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">{e.nombre} {e.apellido}</p>
                        <p className="text-xs text-slate-400">{nac.getDate()}/{viewMes + 1} · {e.cargo}</p>
                      </div>
                      {esHoyBirth && <span className="text-lg shrink-0">🎂</span>}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Detalle del día — ventana emergente ───────────────────────────────
          Antes vivía en la columna derecha: en el celular quedaba debajo del
          calendario (al tocar un día no se veía nada) y en la computadora era
          tan angosta que la fecha se cortaba en "10..." y la foto salía
          recortada. Como ventana, se comporta igual en los dos lados. */}
      {selectedDay && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setSelectedDay(null)}
        >
          <div
            className="card w-full sm:max-w-2xl animate-scale-in max-h-[85dvh] overflow-y-auto rounded-b-none sm:rounded-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 sticky top-0 bg-[#eef8fc] dark:bg-slate-900 z-10">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {formatFecha(selectedDay)}
              </p>
              <div className="flex gap-2 shrink-0">
                {publica && (
                  <button onClick={() => openAdd(selectedDay)} className="btn-primary text-sm py-1.5">
                    <Plus className="w-3.5 h-3.5" /> Agregar
                  </button>
                )}
                <button onClick={() => setSelectedDay(null)} className="btn-secondary text-sm py-1.5" aria-label="Cerrar">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="p-5">
              {/* Eventos del día */}
              {eventosDia.length === 0 ? (
                <p className="text-slate-400 text-sm text-center py-4">
                  Sin eventos institucionales este día.
                  {publica && <span className="block text-xs mt-1">Podés agregar uno con el botón de arriba.</span>}
                </p>
              ) : (
                <div className="space-y-2">
                  {eventosDia.map(ev => (
                    <div key={ev.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className={`badge text-xs ${EVENTO_TIPO_COLOR[ev.tipo]}`}>
                          {EVENTO_TIPO_LABEL[ev.tipo]}
                        </span>
                        {publica && !esEventoFijo(ev.id) && (
                          <div className="flex gap-1 shrink-0">
                            <button onClick={() => openEdit(ev)} className="p-1.5 rounded-lg hover:bg-sky-100 dark:hover:bg-sky-900/20 text-slate-400 hover:text-sky-600 transition-colors">
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => setConfirmDelete(ev.id)} className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 text-slate-400 hover:text-red-500 transition-colors">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <p className="text-base font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                        {ev.titulo}
                      </p>
                      {ev.hora && (
                        <p className="text-xs text-slate-400 mt-1">🕒 {ev.hora} hs</p>
                      )}
                      {textoRepeticion(ev) && (
                        <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1">
                          <Repeat className="w-3 h-3" /> {textoRepeticion(ev)}
                        </p>
                      )}
                      {estaProgramada(ev) && (
                        <p className="text-xs text-sky-600 dark:text-sky-400 mt-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Todavía no publicado — sale el {textoProgramada(ev.publicarEn)}
                        </p>
                      )}
                      {ev.descripcion && (
                        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            <Linkify text={ev.descripcion} />
                          </p>
                        </div>
                      )}
                      {ev.imagen && (
                        // object-contain y no cover: los flyers suelen ser
                        // verticales y con cover se les comía la mitad. El fondo
                        // rellena lo que sobra a los costados.
                        <img loading="lazy"
                          src={ev.imagen} alt=""
                          onClick={() => setLightbox(ev.imagen!)}
                          className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 w-full max-h-[60dvh] object-contain bg-slate-100 dark:bg-slate-800 cursor-zoom-in hover:opacity-90 transition-opacity"
                          title="Ver imagen completa"
                        />
                      )}
                      {ev.adjuntoUrl && (
                        <a href={ev.adjuntoUrl} target="_blank" rel="noopener noreferrer" download={ev.adjuntoNombre}
                          className="inline-flex items-center gap-1.5 mt-3 text-xs font-medium text-brand-700 dark:text-brand-400 bg-brand-50 dark:bg-brand-900/20 hover:bg-brand-100 dark:hover:bg-brand-900/40 rounded-lg px-2.5 py-1.5 transition-colors w-fit">
                          <Download className="w-3.5 h-3.5" /> {ev.adjuntoNombre || 'Descargar adjunto'}
                        </a>
                      )}
                      {/* Último y a lo ancho: es la acción de la ficha, no un
                          detalle más metido entre la foto y el adjunto. (Arriba
                          había quedado un segundo par de botones igual, así que
                          se veían los de copiar dos veces.) */}
                      {publica && (
                        <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-700">
                          <BotonCopiar
                            texto={textoEventoWhatsapp(ev)}
                            imagenUrl={ev.imagen || undefined}
                            className="w-full justify-center"
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Cumpleaños del día */}
              {(() => {
                const [, , d] = selectedDay.split('-').map(Number)
                const cumples = empleados.filter(e => {
                  if (e.estado === 'inactivo') return false
                  if (!e.fechaNacimiento) return false
                  const nac = parseLocalDate(e.fechaNacimiento)
                  return nac.getMonth() === viewMes && nac.getDate() === d
                })
                if (cumples.length === 0) return null
                return (
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                    {cumples.map(e => (
                      <div key={e.id} className="flex items-center gap-2.5 p-2.5 rounded-xl bg-pink-50 dark:bg-pink-900/10 border border-pink-100 dark:border-pink-900/20">
                        <div className="w-8 h-8 rounded-full bg-pink-100 dark:bg-pink-900/30 flex items-center justify-center text-pink-600 text-xs font-bold overflow-hidden shrink-0">
                          {e.foto ? <img loading="lazy" width={32} height={32} src={e.foto} alt="" className="w-8 h-8 object-cover" /> : `${e.nombre.charAt(0)}${e.apellido.charAt(0)}`}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">🎂 Cumpleaños de {e.nombre} {e.apellido}</p>
                          <p className="text-xs text-slate-400">{e.cargo}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ── Modal agregar/editar evento ──────────────────────────────────────── */}
      {modal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="card w-full max-w-lg animate-scale-in max-h-[90dvh] overflow-y-auto">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-[#eef8fc] dark:bg-slate-900 z-10">
              <p className="section-title">
                {modal.mode === 'edit' ? 'Editar evento' : 'Nuevo evento'}
              </p>
              <button onClick={() => setModal(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="p-5 space-y-4">
              {/* Título */}
              <div>
                <label className="form-label">Título *</label>
                <input className="form-input" placeholder="Ej: Acto por el Día de la Bandera"
                  value={form.titulo} onChange={e => setForm(f => ({ ...f, titulo: e.target.value }))} autoFocus />
              </div>
              {/* Fecha + Hora + Tipo */}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="form-label">Fecha *</label>
                  <input className="form-input" type="date" value={form.fecha}
                    onChange={e => setForm(f => ({ ...f, fecha: e.target.value }))} />
                </div>
                <div>
                  <label className="form-label">Hora <span className="text-slate-400 font-normal">(opcional)</span></label>
                  <input className="form-input" type="time" value={form.hora ?? ''}
                    onChange={e => setForm(f => ({ ...f, hora: e.target.value || undefined }))} />
                </div>
                <div>
                  <label className="form-label">Tipo *</label>
                  <select className="form-select" value={form.tipo}
                    onChange={e => setForm(f => ({ ...f, tipo: e.target.value as EventoTipo }))}>
                    {GRUPOS_TIPO_EVENTO.map(g => (
                      <optgroup key={g.grupo} label={g.grupo}>
                        {g.tipos.map(t => <option key={t} value={t}>{EVENTO_TIPO_LABEL[t]}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>
              {/* Repetición */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="form-label mb-0 shrink-0">Se repite</label>
                  <select
                    className="form-select w-auto text-sm"
                    value={form.repeticion ?? ''}
                    onChange={e => {
                      const v = e.target.value as EventoRepeticion | ''
                      setForm(f => ({
                        ...f,
                        repeticion: v || undefined,
                        // Al apagar la repetición se limpia todo lo demás, para
                        // no dejar un "hasta" colgado de una serie que ya no existe.
                        repeticionCada: v ? (f.repeticionCada ?? 1) : undefined,
                        repeticionHasta: v ? f.repeticionHasta : undefined,
                        // Los días sólo existen en la semanal.
                        repeticionDias: v === 'semanal' ? f.repeticionDias : undefined,
                      }))
                    }}
                  >
                    <option value="">No se repite</option>
                    {(['semanal', 'mensual', 'anual'] as EventoRepeticion[]).map(r => (
                      <option key={r} value={r}>{REPETICION_LABEL[r]}</option>
                    ))}
                  </select>

                  {form.repeticion && (
                    <>
                      <span className="text-sm text-slate-500 dark:text-slate-400">cada</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        className="form-input w-20 text-sm"
                        value={form.repeticionCada ?? 1}
                        onChange={e => setForm(f => ({ ...f, repeticionCada: Math.max(1, Number(e.target.value) || 1) }))}
                      />
                      <span className="text-sm text-slate-500 dark:text-slate-400">
                        {form.repeticion === 'semanal' ? 'semana(s)' : form.repeticion === 'mensual' ? 'mes(es)' : 'año(s)'}
                      </span>
                    </>
                  )}
                </div>

                {form.repeticion === 'semanal' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="form-label mb-0 shrink-0">
                      Días <span className="text-slate-400 font-normal">(opcional)</span>
                    </label>
                    {DIAS_SEMANA.map((nombre, dia) => {
                      const elegido = form.repeticionDias?.includes(dia) ?? false
                      return (
                        <button
                          key={dia}
                          type="button"
                          onClick={() => setForm(f => {
                            const actuales = f.repeticionDias ?? []
                            const nuevos = actuales.includes(dia)
                              ? actuales.filter(d => d !== dia)
                              : [...actuales, dia].sort((a, b) => a - b)
                            // Sin ninguno marcado vuelve a "el mismo día que la
                            // fecha", que es el comportamiento de siempre.
                            return { ...f, repeticionDias: nuevos.length ? nuevos : undefined }
                          })}
                          aria-pressed={elegido}
                          className={`w-11 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            elegido
                              ? 'bg-brand-700 border-brand-700 text-white dark:bg-teal-600 dark:border-teal-600'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          {nombre}
                        </button>
                      )
                    })}
                    {form.repeticionDias?.length ? (
                      <button
                        type="button"
                        onClick={() => setForm(f => ({ ...f, repeticionDias: undefined }))}
                        className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                      >
                        Limpiar
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">
                        Sin marcar, cae el mismo día de la semana que la fecha.
                      </span>
                    )}
                  </div>
                )}

                {form.repeticion && (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="form-label mb-0 shrink-0">Hasta <span className="text-slate-400 font-normal">(opcional)</span></label>
                    <input
                      type="date"
                      className="form-input w-auto text-sm"
                      value={form.repeticionHasta ?? ''}
                      onChange={e => setForm(f => ({ ...f, repeticionHasta: e.target.value || undefined }))}
                    />
                    {form.repeticionHasta && (
                      <button
                        type="button"
                        onClick={() => setForm(f => ({ ...f, repeticionHasta: undefined }))}
                        className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                      >
                        Sin fecha de fin
                      </button>
                    )}
                  </div>
                )}

                {form.repeticion && (
                  <p className="text-xs text-slate-400">
                    Se guarda un solo evento: las repeticiones se calculan solas. Editarlo o
                    borrarlo afecta a todas.
                    {form.repeticion === 'mensual' && form.fecha && Number(form.fecha.slice(8, 10)) > 28 &&
                      ' Ojo: los meses que no tengan ese día se saltean.'}
                  </p>
                )}
              </div>

              {/* Descripción */}
              <div>
                <label className="form-label">Descripción (opcional)</label>
                <textarea className="form-input resize-y min-h-[160px]" rows={7} placeholder="Detalles adicionales..."
                  value={form.descripcion} onChange={e => setForm(f => ({ ...f, descripcion: e.target.value }))} />
              </div>

              {/* Imagen */}
              <div>
                <label className="form-label">Imagen o GIF <span className="text-slate-400 font-normal">(opcional)</span></label>
                {form.imagen ? (
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={form.imagen} alt="" className="max-h-40 rounded-xl border border-slate-200 dark:border-slate-700" />
                    <button type="button" onClick={() => setForm(f => ({ ...f, imagen: undefined }))}
                      className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center shadow"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ) : (
                  <button type="button" onClick={() => imgRef.current?.click()} disabled={uploadingImg}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-sm text-slate-500 dark:text-slate-400 hover:border-brand-400 hover:text-brand-600 transition-colors disabled:opacity-60">
                    {uploadingImg ? <><Loader2 className="w-4 h-4 animate-spin" /> Subiendo...</> : <><ImageIcon className="w-4 h-4" /> Subir imagen o GIF</>}
                  </button>
                )}
                <input ref={imgRef} type="file" accept="image/*,image/gif" className="hidden"
                  onChange={e => e.target.files?.[0] && handleImageUpload(e.target.files[0])} />
              </div>

              {/* Adjunto */}
              <div>
                <label className="form-label">Archivo adjunto <span className="text-slate-400 font-normal">(PDF, Word, Excel... opcional)</span></label>
                {form.adjuntoUrl ? (
                  <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2">
                    <Paperclip className="w-4 h-4 text-brand-600 dark:text-brand-400 shrink-0" />
                    <span className="text-sm text-slate-700 dark:text-slate-300 truncate flex-1">{form.adjuntoNombre}</span>
                    <button type="button" onClick={() => setForm(f => ({ ...f, adjuntoUrl: undefined, adjuntoNombre: undefined }))} className="text-slate-400 hover:text-red-500"><X className="w-4 h-4" /></button>
                  </div>
                ) : (
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploadingFile}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-sm text-slate-500 dark:text-slate-400 hover:border-brand-400 hover:text-brand-600 transition-colors disabled:opacity-60">
                    {uploadingFile ? <><Loader2 className="w-4 h-4 animate-spin" /> Subiendo...</> : <><Paperclip className="w-4 h-4" /> Adjuntar archivo</>}
                  </button>
                )}
                <input ref={fileRef} type="file" className="hidden"
                  onChange={e => e.target.files?.[0] && handleFileUpload(e.target.files[0])} />
              </div>

              {/* Opciones: importante + fijado */}
              <div className="space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.importante ?? false}
                    onChange={e => setForm(f => ({ ...f, importante: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                  <span className="text-sm text-slate-600 dark:text-slate-400">Marcar como importante</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.fijado ?? false}
                    onChange={e => setForm(f => ({ ...f, fijado: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-amber-500 focus:ring-amber-400" />
                  <span className="text-sm text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Pin className="w-3.5 h-3.5 text-amber-500" /> Fijar en Comunicaciones
                  </span>
                </label>
              </div>

              {/* Destinatarios (privado) */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-slate-500" />
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Visibilidad</p>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">Sin selección = visible para todos los empleados</p>
                </div>
                <div className="p-3 space-y-2">
                  {(form.destinatarios ?? []).length > 0 && (
                    <div className="flex items-center gap-2 mb-1">
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                      <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                        Evento privado — solo {(form.destinatarios ?? []).length} {(form.destinatarios ?? []).length === 1 ? 'persona' : 'personas'}
                      </span>
                      <button type="button" onClick={() => setForm(f => ({ ...f, destinatarios: [] }))}
                        className="ml-auto text-xs text-slate-400 hover:text-red-500 underline">Limpiar</button>
                    </div>
                  )}
                  <input type="text" placeholder="Buscar empleado..." value={destSearch}
                    onChange={e => setDestSearch(e.target.value)}
                    className="form-input py-1.5 text-sm" />
                  <div className="max-h-36 overflow-y-auto space-y-1">
                    {empleados
                      .filter(e => e.estado !== 'inactivo')
                      .filter(e => destSearch === '' || `${e.nombre} ${e.apellido}`.toLowerCase().includes(destSearch.toLowerCase()))
                      .map(e => (
                        <label key={e.id} className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                          <input type="checkbox"
                            checked={(form.destinatarios ?? []).includes(e.id)}
                            onChange={() => toggleDest(e.id)}
                            className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                          <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-bold overflow-hidden shrink-0">
                            {e.foto ? <img loading="lazy" width={24} height={24} src={e.foto} alt="" className="w-6 h-6 object-cover" /> : `${e.nombre[0]}${e.apellido[0]}`}
                          </div>
                          <span className="text-sm text-slate-700 dark:text-slate-200">{e.nombre} {e.apellido}</span>
                          <span className="text-xs text-slate-400 ml-auto">{e.cargo}</span>
                        </label>
                      ))}
                  </div>
                </div>
              </div>

              {/* Publicar ahora o programar */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">¿Cuándo se publica?</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    No es la fecha del evento, es cuándo aparece en el portal
                  </p>
                </div>
                <div className="p-3 space-y-2">
                  <label className="flex items-center gap-3 cursor-pointer p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <input
                      type="radio"
                      checked={!form.publicarEnLocal}
                      onChange={() => setForm(f => ({ ...f, publicarEnLocal: '' }))}
                      className="w-4 h-4 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-sm text-slate-700 dark:text-slate-200">Ahora, al guardar</span>
                  </label>
                  <label className="flex items-start gap-3 cursor-pointer p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <input
                      type="radio"
                      checked={!!form.publicarEnLocal}
                      onChange={() => setForm(f => ({
                        ...f,
                        publicarEnLocal: f.publicarEnLocal || isoAInputLocal(manianaALasOcho()),
                      }))}
                      className="w-4 h-4 mt-0.5 text-brand-600 focus:ring-brand-500"
                    />
                    <div className="min-w-0">
                      <span className="text-sm text-slate-700 dark:text-slate-200">Programar para más adelante</span>
                      {form.publicarEnLocal && (
                        <>
                          <input
                            type="datetime-local"
                            className="form-input text-sm mt-2 w-auto"
                            value={form.publicarEnLocal}
                            min={isoAInputLocal(new Date().toISOString())}
                            onChange={e => setForm(f => ({ ...f, publicarEnLocal: e.target.value }))}
                          />
                          <p className="text-xs text-slate-400 mt-1.5">
                            Hasta ese momento el evento no aparece en el calendario de nadie más que
                            el tuyo, y los avisos salen recién ahí. Se publica solo, con hasta 15
                            minutos de demora.
                          </p>
                        </>
                      )}
                    </div>
                  </label>
                </div>
              </div>

              {/* Notificaciones */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="bg-slate-50 dark:bg-slate-800/60 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    {form.publicarEnLocal ? 'Notificaciones al publicarse' : 'Notificaciones al guardar'}
                  </p>
                  <p className="text-xs text-slate-400 mt-0.5">Podés marcar más de una</p>
                </div>
                <div className="p-3 space-y-2">
                  <label className="flex items-center gap-3 cursor-pointer p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <input type="checkbox" checked={form.notifyChannels.includes('app')}
                      onChange={() => toggleNotify('app')}
                      className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                    <Bell className="w-4 h-4 text-brand-600 dark:text-brand-400" />
                    <div>
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Notificación en la app</p>
                      <p className="text-xs text-slate-400">Aparece en el ícono de campana del portal</p>
                    </div>
                  </label>
                  <label className="flex items-center gap-3 cursor-pointer p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <input type="checkbox" checked={form.notifyChannels.includes('email')}
                      onChange={() => toggleNotify('email')}
                      className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500" />
                    <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <div>
                      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Notificar por email</p>
                      <p className="text-xs text-slate-400">Envía aviso al correo institucional</p>
                    </div>
                  </label>
                  {form.notifyChannels.length === 0 && (
                    <p className="text-xs text-slate-400 px-2 italic">Sin aviso — el evento se guarda sin notificar.</p>
                  )}
                </div>
              </div>

              {/* Cross-post a Comunicaciones (solo al crear) */}
              {modal.mode === 'add' && (
                <label className="flex items-center gap-2 cursor-pointer bg-purple-50 dark:bg-purple-900/20 rounded-xl p-3 border border-purple-100 dark:border-purple-800">
                  <input type="checkbox" checked={form.addToComunicaciones}
                    onChange={e => setForm(f => ({ ...f, addToComunicaciones: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-purple-600 focus:ring-purple-400" />
                  <div className="flex items-center gap-1.5">
                    <Megaphone className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <div>
                      <p className="text-sm font-medium text-purple-700 dark:text-purple-300">Agregar también a Comunicaciones</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Aparecerá como comunicado en esa sección</p>
                    </div>
                  </div>
                </label>
              )}

              <div className="flex gap-2 justify-end pt-1">
                <button onClick={() => setModal(null)} className="btn-secondary">Cancelar</button>
                <button onClick={handleSave} disabled={guardando || !form.titulo.trim() || !form.fecha} className="btn-primary disabled:opacity-50">
                  <Save className="w-4 h-4" />
                  {guardando ? 'Guardando...' : modal.mode === 'edit' ? 'Guardar cambios' : 'Crear evento'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmar eliminación ─────────────────────────────────────────── */}
      {confirmDelete && (() => {
        // El cartel decía sólo "¿Eliminar evento?": no nombraba cuál, y en una
        // serie no avisaba que se van todas las repeticiones de una vez.
        const evBorrar = eventos.find(e => e.id === confirmDelete)
        const repite = evBorrar ? textoRepeticion(evBorrar) : ''
        return (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setConfirmDelete(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 max-w-sm w-full" onClick={e => e.stopPropagation()}>
            <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6 text-red-500" />
            </div>
            <h3 className="text-center font-semibold text-slate-800 dark:text-white text-lg mb-2">¿Eliminar evento?</h3>
            <p className="text-center text-sm text-slate-500 dark:text-slate-400 mb-6">
              {evBorrar && <strong className="block text-slate-700 dark:text-slate-200 mb-1">{evBorrar.titulo}</strong>}
              {repite && <span className="block text-amber-600 dark:text-amber-400 mb-1">Se repite ({repite.toLowerCase()}): se borran todas las repeticiones.</span>}
              Esta acción no se puede deshacer.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setConfirmDelete(null)} className="btn-secondary flex-1 justify-center">Cancelar</button>
              <button onClick={() => handleDelete(confirmDelete)} className="flex-1 bg-red-500 hover:bg-red-600 text-white py-2.5 px-4 rounded-xl font-semibold text-sm transition-colors flex items-center justify-center gap-2">
                <Trash2 className="w-4 h-4" /> Eliminar
              </button>
            </div>
          </div>
        </div>
        )
      })()}

      {/* Visor de imagen */}
      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}
    </div>
  )
}
