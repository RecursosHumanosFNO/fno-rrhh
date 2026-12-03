// Conversiones entre las filas de Supabase (snake_case) y los tipos del
// dominio (camelCase). Son funciones puras: viven fuera del contexto para poder
// probarlas y para no seguir engordando DataContext.
import type {
  Canal,
  MensajeSolicitud,
  Empleado, Solicitud, Recibo, Novedad, Ticket, AppNotification, Evento,
  RegistroNovedad, EmpleadoEstado, DesvinculacionInfo, SolicitudTipo,
  SolicitudEstado, NovedadCategoria, TicketTipo, TicketEstado,
  RegistroNovedadCategoria, User, UserRole, PendingRegistration, ReciboFirma,
} from '@/types'

// ── Mappers de las tablas chicas ─────────────────────────────────────────────
// Estas tres se mapeaban a mano, y por duplicado: una vez en el sync completo y
// otra en el handler de Realtime. Duplicar el mapeo es justo el lugar donde una
// columna nueva entra por una vía y no por la otra.
export function mapSupabaseToUser(row: Record<string, string>): User {
  return { id: row.id, email: row.email, role: row.role as UserRole, empleadoId: row.empleado_id }
}

export function mapSupabaseToPending(row: Record<string, string>): PendingRegistration {
  return {
    id: row.id, nombre: row.nombre, apellido: row.apellido, dni: row.dni,
    email: row.email, sector: row.sector,
    cargo: row.cargo, telefono: row.telefono ?? '', fechaSolicitud: row.fecha_solicitud,
  }
}

export function mapSupabaseToFirma(row: Record<string, string>): ReciboFirma {
  return {
    id: row.id, reciboId: row.recibo_id, empleadoId: row.empleado_id,
    firmadoEn: row.firmado_en, userAgent: row.user_agent ?? undefined,
  }
}

// ── Mappers Supabase ↔ Empleado ──────────────────────────────────────────────
export function mapSupabaseToEmpleado(row: Record<string, unknown>): Empleado {
  const ce = (row.contacto_emergencia as Record<string, string>) ?? {}
  return {
    id: row.id as string,
    nombre: (row.nombre as string) ?? '',
    apellido: (row.apellido as string) ?? '',
    dni: (row.dni as string) ?? '',
    fechaNacimiento: (row.fecha_nacimiento as string) ?? '',
    email: (row.email as string) ?? '',
    telefono: (row.telefono as string) ?? '',
    direccion: (row.direccion as string) ?? '',
    foto: (row.foto as string) ?? '',
    fotoCover: (row.foto_cover as string) ?? '',
    cuil: (row.cuil as string) ?? '',
    contactoEmergencia: { nombre: ce.nombre ?? '', telefono: ce.telefono ?? '', relacion: ce.relacion ?? '' },
    sector: (row.sector as string) ?? '',
    cargo: (row.cargo as string) ?? '',
    cargosExtra: (row.cargos_extra as string[]) ?? [],
    fechaIngreso: (row.fecha_ingreso as string) ?? '',
    tipoContrato: (row.tipo_contrato as Empleado['tipoContrato']) ?? 'Contrato',
    jornada: (row.jornada as Empleado['jornada']) ?? 'Full Time',
    supervisor: (row.supervisor as string) ?? '',
    estado: ((row.estado as EmpleadoEstado) ?? 'activo'),
    cbu: (row.cbu as string) ?? '',
    banco: (row.banco as string) ?? '',
    credencialArt: (row.credencial_art as string) ?? undefined,
    credencialArtNombre: (row.credencial_art_nombre as string) ?? undefined,
    credencialArtSubidaEn: (row.credencial_art_subida_en as string) ?? undefined,
    desvinculacion: (row.desvinculacion as DesvinculacionInfo) ?? undefined,
    historialDesvinculaciones: (row.historial_desvinculaciones as DesvinculacionInfo[]) ?? undefined,
  }
}
export function mapEmpleadoToSupabase(e: Empleado) {
  const row: Record<string, unknown> = {
    id: e.id, nombre: e.nombre, apellido: e.apellido, dni: e.dni,
    fecha_nacimiento: e.fechaNacimiento, email: e.email, telefono: e.telefono,
    direccion: e.direccion, cuil: e.cuil,
    contacto_emergencia: e.contactoEmergencia,
    sector: e.sector, cargo: e.cargo, cargos_extra: e.cargosExtra ?? [], fecha_ingreso: e.fechaIngreso,
    tipo_contrato: e.tipoContrato, jornada: e.jornada, supervisor: e.supervisor,
    estado: e.estado,
    cbu: e.cbu ?? '', banco: e.banco ?? '',
  }
  // Solo incluir foto/fotoCover si tienen valor — el sync masivo no las carga,
  // así un upsert sin fotos no pisa las existentes en la DB.
  if (e.foto) row.foto = e.foto
  if (e.fotoCover) row.foto_cover = e.fotoCover
  // Solo incluir desvinculacion si tiene valor para no romper inserts
  // cuando la columna aún no existe en la tabla de Supabase
  if (e.credencialArt !== undefined) row.credencial_art = e.credencialArt || null
  if (e.credencialArtNombre !== undefined) row.credencial_art_nombre = e.credencialArtNombre || null
  if (e.credencialArtSubidaEn !== undefined) row.credencial_art_subida_en = e.credencialArtSubidaEn || null
  if (e.desvinculacion !== undefined) row.desvinculacion = e.desvinculacion
  if (e.historialDesvinculaciones !== undefined) row.historial_desvinculaciones = e.historialDesvinculaciones
  return row
}

// ── Mappers Supabase ↔ Solicitud ─────────────────────────────────────────────
export function mapSupabaseToSolicitud(row: Record<string, unknown>): Solicitud {
  return {
    id: row.id as string,
    empleadoId: row.empleado_id as string,
    tipo: row.tipo as SolicitudTipo,
    fechaInicio: row.fecha_inicio as string,
    fechaFin: (row.fecha_fin as string) || undefined,
    descripcion: (row.descripcion as string) ?? '',
    estado: row.estado as SolicitudEstado,
    fechaCreacion: row.fecha_creacion as string,
    fechaResolucion: (row.fecha_resolucion as string) || undefined,
    comentarioAdmin: (row.comentario_admin as string) || undefined,
    adjunto: (row.adjunto as string) || undefined,
    horarioDesde: (row.horario_desde as string) || undefined,
    horarioHasta: (row.horario_hasta as string) || undefined,
    conversacion: (row.conversacion as MensajeSolicitud[]) ?? undefined,
  }
}
export function mapSolicitudToSupabase(s: Solicitud) {
  const base = {
    id: s.id, empleado_id: s.empleadoId, tipo: s.tipo,
    // Fechas opcionales: null (no ''), porque una columna date rechaza el string vacío
    // y haría fallar todo el insert en silencio.
    fecha_inicio: s.fechaInicio || null, fecha_fin: s.fechaFin || null,
    descripcion: s.descripcion, estado: s.estado,
    fecha_creacion: s.fechaCreacion, fecha_resolucion: s.fechaResolucion || null,
    comentario_admin: s.comentarioAdmin ?? '', adjunto: s.adjunto ?? '',
  }
  // Faltaban en ambas direcciones: el formulario los pedía, el mail y el PDF los
  // mostraban, pero nunca llegaban a la base. Un "permiso de 14 a 16" se veía
  // bien hasta el siguiente sync y ahí perdía el horario para siempre.
  //
  // Ya no hay versión recortada ("por si la migración no se corrió"): ese
  // reintento guardaba en silencio sin el horario. En eventos y novedades el
  // mismo patrón publicaba lo programado al instante.
  return {
    ...base,
    horario_desde: s.horarioDesde || null,
    horario_hasta: s.horarioHasta || null,
    conversacion: s.conversacion ?? [],
  }
}

// ── Mappers Supabase ↔ Recibo ─────────────────────────────────────────────────
export function mapSupabaseToRecibo(row: Record<string, unknown>): Recibo {
  return {
    id: row.id as string, empleadoId: row.empleado_id as string,
    mes: row.mes as number, anio: row.anio as number,
    archivo: (row.archivo as string) ?? '', fechaSubida: row.fecha_subida as string,
    monto: row.monto as number,
    archivoUrl: (row.archivo_url as string) ?? undefined,
    concepto: (row.concepto as string) || undefined,
  }
}
export function mapReciboToSupabase(r: Recibo) {
  return {
    id: r.id, empleado_id: r.empleadoId, mes: r.mes, anio: r.anio,
    archivo: r.archivo, fecha_subida: r.fechaSubida, monto: r.monto,
    archivo_url: r.archivoUrl ?? null,
    concepto: r.concepto ?? 'Recibo mensual',
  }
}

// ── Mappers Supabase ↔ Novedad ────────────────────────────────────────────────
export function mapSupabaseToNovedad(row: Record<string, unknown>): Novedad {
  return {
    id: row.id as string, titulo: row.titulo as string,
    contenido: (row.contenido as string) ?? '',
    categoria: row.categoria as NovedadCategoria,
    fechaPublicacion: row.fecha_publicacion as string,
    autor: (row.autor as string) ?? '',
    importante: (row.importante as boolean) ?? false,
    fijado: (row.fijado as boolean) ?? false,
    imagen: (row.imagen as string) || undefined,
    adjuntoUrl: (row.adjunto_url as string) || undefined,
    adjuntoNombre: (row.adjunto_nombre as string) || undefined,
    linkUrl: (row.link_url as string) || undefined,
    destinatarios: (row.destinatarios as string[]) ?? [],
    publicarEn: (row.publicar_en as string) || undefined,
    avisoCanales: (row.aviso_canales as Canal[]) ?? undefined,
  }
}
export function mapNovedadToSupabase(n: Novedad) {
  const base = {
    id: n.id, titulo: n.titulo, contenido: n.contenido,
    categoria: n.categoria, fecha_publicacion: n.fechaPublicacion,
    autor: n.autor, importante: n.importante, fijado: n.fijado ?? false,
    imagen: n.imagen ?? '',
    adjunto_url: n.adjuntoUrl ?? null, adjunto_nombre: n.adjuntoNombre ?? null,
    link_url: n.linkUrl ?? null,
  }
  return {
    ...base,
    destinatarios: n.destinatarios ?? [],
    publicar_en: n.publicarEn || null,
    aviso_canales: n.publicarEn ? (n.avisoCanales ?? []) : null,
  }
}

// ── Mappers Supabase ↔ Ticket ─────────────────────────────────────────────────
export function mapSupabaseToTicket(row: Record<string, unknown>): Ticket {
  return {
    id: row.id as string, empleadoId: row.empleado_id as string,
    tipo: row.tipo as TicketTipo, asunto: row.asunto as string,
    descripcion: (row.descripcion as string) ?? '',
    estado: row.estado as TicketEstado,
    fechaCreacion: row.fecha_creacion as string,
    fechaActualizacion: row.fecha_actualizacion as string,
    respuesta: (row.respuesta as string) || undefined,
  }
}
export function mapTicketToSupabase(t: Ticket) {
  return {
    id: t.id, empleado_id: t.empleadoId, tipo: t.tipo, asunto: t.asunto,
    descripcion: t.descripcion, estado: t.estado,
    fecha_creacion: t.fechaCreacion, fecha_actualizacion: t.fechaActualizacion,
    respuesta: t.respuesta ?? '',
  }
}

// ── Mappers Supabase ↔ AppNotification ────────────────────────────────────────
export function mapSupabaseToNotif(row: Record<string, unknown>): AppNotification {
  return {
    id: row.id as string, texto: row.texto as string,
    leida: (row.leida as boolean) ?? false,
    fecha: row.fecha as string,
    tipo: row.tipo as AppNotification['tipo'],
    empleadoId: (row.empleado_id as string) || undefined,
    soloAdmin: (row.solo_admin as boolean) ?? false,
    soloEmpleado: (row.solo_empleado as boolean) ?? false,
    url: (row.url as string) || undefined,
  }
}
// ── Mappers Supabase ↔ Evento ─────────────────────────────────────────────────
export function mapSupabaseToEvento(row: Record<string, unknown>): Evento {
  return {
    id: row.id as string,
    titulo: row.titulo as string,
    fecha: row.fecha as string,
    hora: (row.hora as string) || undefined,
    tipo: row.tipo as Evento['tipo'],
    descripcion: (row.descripcion as string) || undefined,
    empleadoId: (row.empleado_id as string) || undefined,
    imagen: (row.imagen as string) || undefined,
    adjuntoUrl: (row.adjunto_url as string) || undefined,
    adjuntoNombre: (row.adjunto_nombre as string) || undefined,
    importante: (row.importante as boolean) ?? false,
    fijado: (row.fijado as boolean) ?? false,
    destinatarios: (row.destinatarios as string[]) ?? [],
    publicarEn: (row.publicar_en as string) || undefined,
    avisoCanales: (row.aviso_canales as Canal[]) ?? undefined,
    repeticion: (row.repeticion as Evento['repeticion']) || undefined,
    repeticionCada: (row.repeticion_cada as number) || undefined,
    repeticionHasta: (row.repeticion_hasta as string) || undefined,
    repeticionDias: Array.isArray(row.repeticion_dias) ? (row.repeticion_dias as number[]) : undefined,
  }
}
export function mapEventoToSupabase(e: Evento) {
  const base = {
    id: e.id, titulo: e.titulo, fecha: e.fecha, tipo: e.tipo,
    descripcion: e.descripcion ?? '', empleado_id: e.empleadoId ?? null,
    imagen: e.imagen ?? null,
    adjunto_url: e.adjuntoUrl ?? null, adjunto_nombre: e.adjuntoNombre ?? null,
  }
  // Sin versión recortada: el reintento "sin las columnas nuevas" dejaba afuera
  // la programación y los destinatarios (ver persistir en useEventosCrud).
  return {
    ...base,
    importante: e.importante ?? false,
    fijado: e.fijado ?? false,
    destinatarios: e.destinatarios ?? [],
    // Opcional a propósito: la mayoría de los eventos (feriados, recesos) no
    // tienen un horario puntual. null y no '', porque una columna time
    // rechazaría el string vacío y haría fallar todo el insert en silencio
    // (mismo criterio que las fechas opcionales de Solicitud).
    hora: e.hora || null,
    // Repetición: null y no '' por el mismo motivo que la hora — la columna de
    // fecha rechaza el string vacío.
    repeticion: e.repeticion ?? null,
    repeticion_cada: e.repeticion ? (e.repeticionCada ?? 1) : null,
    repeticion_hasta: e.repeticionHasta || null,
    // Sólo tiene sentido en la semanal; en las otras se guarda vacío para que no
    // quede un resto de cuando la serie era semanal.
    repeticion_dias: e.repeticion === 'semanal' && e.repeticionDias?.length ? e.repeticionDias : null,
    publicar_en: e.publicarEn || null,
    aviso_canales: e.publicarEn ? (e.avisoCanales ?? []) : null,
  }
}

// ── Mappers Supabase ↔ RegistroNovedad ───────────────────────────────────────
export function mapSupabaseToRegistroNovedad(row: Record<string, unknown>): RegistroNovedad {
  return {
    id: row.id as string,
    empleadoId: (row.empleado_id as string) || undefined,
    empleadoNombre: (row.empleado_nombre as string) ?? '',
    sector: (row.sector as string) ?? '',
    cargo: (row.cargo as string) ?? '',
    fecha: (row.fecha as string) ?? '',
    horaTipo: (row.hora_tipo as RegistroNovedad['horaTipo']) ?? 'sin_hora',
    hora: (row.hora as string) || undefined,
    horaDesde: (row.hora_desde as string) || undefined,
    horaHasta: (row.hora_hasta as string) || undefined,
    descripcion: (row.descripcion as string) ?? '',
    categoria: (row.categoria as RegistroNovedadCategoria) ?? 'otro',
    edificio: (row.edificio as string) || undefined,
    fotoUrl: (row.foto_url as string) || undefined,
    creadoEn: (row.creado_en as string) ?? new Date().toISOString(),
  }
}
export function mapRegistroNovedadToSupabase(r: RegistroNovedad) {
  return {
    id: r.id,
    empleado_id: r.empleadoId ?? null,
    empleado_nombre: r.empleadoNombre,
    sector: r.sector,
    cargo: r.cargo,
    fecha: r.fecha,
    hora_tipo: r.horaTipo,
    hora: r.hora ?? null,
    hora_desde: r.horaDesde ?? null,
    hora_hasta: r.horaHasta ?? null,
    descripcion: r.descripcion,
    categoria: r.categoria,
    edificio: r.edificio ?? null,
    foto_url: r.fotoUrl ?? null,
    creado_en: r.creadoEn,
  }
}
