import type { User, Empleado, Recibo, Solicitud, Novedad, Evento, Ticket } from '@/types'

export const SECTORES = [
  'Dirección General',
  'Administración',
  'Instituto ISEI',
  'Colegio Primario',
  'Secundario',
  'Secundario Adultos',
  'Kinesiología',
  'Estudio de Medios Vértice',
  'CPREM',
  'Espacio Cultural',
  'Área de Deportes',
  'Buffet',
  'Hidroponía',
  'Mantenimiento',
  'Auxiliares',
]

export const CARGOS_POR_SECTOR: Record<string, string[]> = {
  'Dirección General': [
    'Presidente de la Fundación',
    'Representante Legal y Rector',
    'Secretario/a de la Fundación',
    'Director/a General',
    'Coordinador/a General',
    'Asistente de Dirección',
  ],
  'Administración': [
    'Comunicación / Redes Sociales',
    'Recursos Humanos',
    'Gestión de Cobranzas',
    'Contable',
    'Administrativo/a',
    'Contador/a',
    'Tesorero/a',
    'Secretario/a',
    'Recepcionista',
    'Auxiliar Administrativo/a',
  ],
  'Instituto ISEI': [
    'Coordinador/a Académico/a',
    'Administrativo/a',
    'Gestión de Alumnos',
    'Profesor/a',
    'Docente',
  ],
  'Colegio Primario': [
    'Maestro/a de Grado',
    'Docente',
    'Coordinador/a Pedagógico/a',
    'Preceptor/a',
    'Auxiliar Docente',
    'Psicopedagogo/a',
  ],
  'Secundario': [
    'Profesor/a',
    'Preceptor/a',
    'Coordinador/a Pedagógico/a',
    'Auxiliar Docente',
    'Orientador/a Escolar',
  ],
  'Secundario Adultos': [
    'Profesor/a',
    'Preceptor/a',
    'Coordinador/a',
    'Auxiliar Docente',
  ],
  'Kinesiología': [
    'Kinesiólogo/a',
    'Asistente de Kinesiología',
    'Coordinador/a de Salud',
  ],
  'Estudio de Medios Vértice': [
    'Locutor/a',
    'Operador/a Técnico/a',
    'Productor/a',
    'Periodista',
    'Coordinador/a de Medios',
  ],
  'CPREM': [
    'Coordinador/a',
    'Técnico/a en Comunicación',
    'Facilitador/a',
    'Operador/a Multimedia',
  ],
  'Espacio Cultural': [
    'Coordinador/a Cultural',
    'Tallerista',
    'Animador/a Sociocultural',
    'Instructor/a',
  ],
  'Área de Deportes': [
    'Profesor/a de Educación Física',
    'Entrenador/a',
    'Coordinador/a Deportivo/a',
    'Auxiliar Deportivo/a',
  ],
  'Buffet': [
    'Encargado/a de Buffet',
    'Cocinero/a',
    'Ayudante de Cocina',
    'Cajero/a',
  ],
  'Hidroponía': [
    'Técnico/a en Hidroponía',
    'Operario/a',
    'Coordinador/a de Huerta',
  ],
  'Mantenimiento': [
    'Personal de Mantenimiento',
    'Encargado/a de Mantenimiento',
    'Electricista',
    'Plomero/a',
    'Jardinero/a',
  ],
  'Auxiliares': [
    'Coordinador/a Auxiliares',
    'Auxiliar de Servicio',
  ],
}

// Fallbacks vacíos — los datos reales vienen de Supabase
export const empleados: Empleado[] = []

export const users: User[] = []

export const recibos: Recibo[] = []

export const solicitudes: Solicitud[] = []

// Las novedades viven en Supabase (las crea el admin). Sin seed local.
export const novedades: Novedad[] = []

export const tickets: Ticket[] = []

// ─── Feriados nacionales Argentina 2026 ───────────────────────────────────
export const feriados2026: Evento[] = [
  { id: 'f1',  titulo: 'Año Nuevo',                                fecha: '2026-01-01', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f2',  titulo: 'Carnaval',                                 fecha: '2026-02-16', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f3',  titulo: 'Carnaval',                                 fecha: '2026-02-17', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f4',  titulo: 'Día de la Memoria',                        fecha: '2026-03-24', tipo: 'feriado', descripcion: 'Por la Verdad y la Justicia' },
  { id: 'f5',  titulo: 'Día del Veterano — Malvinas',              fecha: '2026-04-02', tipo: 'feriado', descripcion: 'Feriado inamovible' },
  { id: 'f6',  titulo: 'Viernes Santo',                            fecha: '2026-04-03', tipo: 'feriado', descripcion: 'Semana Santa' },
  { id: 'f7',  titulo: 'Día del Trabajador',                       fecha: '2026-05-01', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f8',  titulo: 'Revolución de Mayo',                       fecha: '2026-05-25', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f9',  titulo: 'Paso a la Inmortalidad — Gral. Güemes',    fecha: '2026-06-15', tipo: 'feriado', descripcion: 'Trasladado al lunes' },
  { id: 'f10', titulo: 'Día de la Bandera — Paso Gral. Belgrano',  fecha: '2026-06-20', tipo: 'feriado', descripcion: 'Feriado inamovible' },
  { id: 'f11', titulo: 'Día de la Independencia',                  fecha: '2026-07-09', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f12', titulo: 'Paso a la Inmortalidad — Gral. San Martín',fecha: '2026-08-17', tipo: 'feriado', descripcion: 'Trasladado al lunes' },
  { id: 'f13', titulo: 'Día del Respeto a la Diversidad Cultural', fecha: '2026-10-12', tipo: 'feriado', descripcion: 'Trasladado al lunes' },
  { id: 'f14', titulo: 'Día de la Soberanía Nacional',             fecha: '2026-11-20', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f15', titulo: 'Inmaculada Concepción de la Virgen',       fecha: '2026-12-08', tipo: 'feriado', descripcion: 'Feriado nacional' },
  { id: 'f16', titulo: 'Navidad',                                  fecha: '2026-12-25', tipo: 'feriado', descripcion: 'Feriado nacional' },
]

// Antes acá también estaban las jornadas institucionales, los actos escolares,
// las semanas de proyectos y el receso de invierno de 2026. Al estar en el
// código y no en la base, el calendario no dejaba editarlos ni borrarlos: no
// tenían los botones, y cualquier cambio había que pedirlo como un cambio de
// programa. Se mudaron a fno_eventos (migrations/2026-12-04-eventos-escuela-a-la-base.sql)
// con los mismos ids, y ahora se manejan como cualquier evento cargado a mano.
//
// Quedan fijos sólo los feriados nacionales: son oficiales, no los decide la
// fundación y no tiene sentido que se puedan borrar por error.
export const eventos: Evento[] = [
  ...feriados2026,
]

export const estadisticasMensuales = [
  { mes: 'Ene', empleados: 0, ausencias: 0, solicitudes: 0 },
  { mes: 'Feb', empleados: 0, ausencias: 0, solicitudes: 0 },
  { mes: 'Mar', empleados: 0, ausencias: 0, solicitudes: 0 },
  { mes: 'Abr', empleados: 0, ausencias: 0, solicitudes: 0 },
  { mes: 'May', empleados: 0, ausencias: 0, solicitudes: 0 },
]

export const empleadosPorSector = SECTORES.map(sector => ({
  sector: sector.split(' ')[0],
  cantidad: empleados.filter(e => e.sector === sector).length,
})).filter(s => s.cantidad > 0)
