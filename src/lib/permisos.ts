import type { UserRole } from '@/types'

/**
 * Quién puede hacer qué, en UN solo lugar.
 *
 * Antes cada pantalla comparaba el rol a mano, y la misma variable `isAdmin`
 * significaba tres cosas distintas: "admin o comunicaciones" en Comunicaciones
 * y Calendario, "admin o rrhh" en Solicitudes y la ficha del empleado, y "sólo
 * admin" en Recibos. Así es como, con el tiempo, una pantalla nueva o un cambio
 * apurado termina dándole a un rol algo que no le corresponde. Ahora cada regla
 * tiene nombre propio y las pantallas, el menú lateral y el servidor
 * (src/lib/serverAuth.ts) usan estas mismas funciones.
 *
 * OJO: esto decide qué se MUESTRA. La barrera real está en el servidor y en las
 * reglas de la base (RLS); estas funciones tienen que coincidir con ellas, no
 * reemplazarlas.
 */
// string además de UserRole: del lado del servidor el rol llega como texto de
// la base. Cualquier valor desconocido simplemente no tiene permisos.
type Rol = UserRole | string | null | undefined

/** Administrador: todo, incluidos recibos de sueldo, roles y emails de cuenta. */
export function esAdmin(rol: Rol): boolean {
  return rol === 'admin'
}

/**
 * Gestión de personal: legajos, solicitudes, accesos pendientes, estadísticas.
 * admin y rrhh. NO incluye recibos de sueldo (ver puedeVerRecibosDeTodos).
 */
export function puedeGestionarPersonal(rol: Rol): boolean {
  return rol === 'admin' || rol === 'rrhh'
}

/** Publicar y editar comunicaciones y eventos del calendario. */
export function puedePublicar(rol: Rol): boolean {
  return rol === 'admin' || rol === 'comunicaciones'
}

/**
 * Ver, cargar y borrar recibos de sueldo de todo el personal. Sólo admin:
 * Gestión de Personal no maneja sueldos.
 */
export function puedeVerRecibosDeTodos(rol: Rol): boolean {
  return rol === 'admin'
}

/** La bitácora interna (Novedades Internas). */
export function puedeNovedadesInternas(rol: Rol): boolean {
  return rol === 'admin' || rol === 'rrhh' || rol === 'novedades'
}

/** Cómo se muestra cada rol. */
export const ETIQUETA_ROL: Record<UserRole, string> = {
  admin: '⭐ Administrador',
  rrhh: '👥 Gestión de Personal',
  comunicaciones: '📢 Comunicaciones',
  novedades: '📋 Novedades Internas',
  employee: '👤 Empleado',
}

/** Los roles que existen. Cualquier otro texto se rechaza. */
export const ROLES: readonly UserRole[] = ['admin', 'rrhh', 'comunicaciones', 'novedades', 'employee']

export function esRolValido(rol: unknown): rol is UserRole {
  return typeof rol === 'string' && (ROLES as readonly string[]).includes(rol)
}

/**
 * ¿Puede `quienOtorga` darle el rol `rol` a una cuenta nueva?
 *
 * Admin, cualquiera. Gestión de Personal, sólo los que no le dan más poder que
 * el propio: nunca admin ni rrhh. Si pudiera, se crearía una cuenta de admin y
 * entraría con ella, salteando justo lo que su rol no puede hacer (recibos de
 * sueldo, cambiar roles, cambiar emails). Nadie más da roles.
 *
 * Cambiar el rol de una cuenta que YA existe es otra cosa: eso es sólo de admin
 * (/api/admin/set-role).
 */
export function puedeOtorgarRol(quienOtorga: Rol, rol: unknown): boolean {
  if (!esRolValido(rol)) return false
  if (esAdmin(quienOtorga)) return true
  if (quienOtorga === 'rrhh') return rol === 'employee' || rol === 'comunicaciones' || rol === 'novedades'
  return false
}
