import { describe, it, expect } from 'vitest'
import {
  esAdmin, puedeGestionarPersonal, puedePublicar, puedeVerRecibosDeTodos,
  puedeNovedadesInternas, puedeOtorgarRol, esRolValido, ROLES,
} from './permisos'

// La tabla completa: cada regla contra cada rol. Si alguien cambia una regla,
// el test que falla dice exactamente qué rol ganó o perdió qué.
const TABLA: Record<string, Record<string, boolean>> = {
  //                         admin  rrhh   comun  noved  employee
  esAdmin:                { admin: true,  rrhh: false, comunicaciones: false, novedades: false, employee: false },
  puedeGestionarPersonal: { admin: true,  rrhh: true,  comunicaciones: false, novedades: false, employee: false },
  puedePublicar:          { admin: true,  rrhh: false, comunicaciones: true,  novedades: false, employee: false },
  puedeVerRecibosDeTodos: { admin: true,  rrhh: false, comunicaciones: false, novedades: false, employee: false },
  puedeNovedadesInternas: { admin: true,  rrhh: true,  comunicaciones: false, novedades: true,  employee: false },
}

const FUNCIONES: Record<string, (r: string | null | undefined) => boolean> = {
  esAdmin, puedeGestionarPersonal, puedePublicar, puedeVerRecibosDeTodos, puedeNovedadesInternas,
}

describe('permisos por rol', () => {
  for (const [nombre, esperado] of Object.entries(TABLA)) {
    for (const rol of ROLES) {
      it(`${nombre}(${rol}) = ${esperado[rol]}`, () => {
        expect(FUNCIONES[nombre](rol)).toBe(esperado[rol])
      })
    }
  }

  it('sin sesión o con un rol desconocido no hay ningún permiso', () => {
    for (const f of Object.values(FUNCIONES)) {
      expect(f(undefined)).toBe(false)
      expect(f(null)).toBe(false)
      expect(f('')).toBe(false)
      expect(f('ADMIN')).toBe(false)
      expect(f('superadmin')).toBe(false)
    }
  })

  it('Gestión de Personal no ve recibos de sueldo', () => {
    expect(puedeGestionarPersonal('rrhh')).toBe(true)
    expect(puedeVerRecibosDeTodos('rrhh')).toBe(false)
  })

  it("el rol 'novedades' no es gestión de personal", () => {
    expect(puedeNovedadesInternas('novedades')).toBe(true)
    expect(puedeGestionarPersonal('novedades')).toBe(false)
  })
})

describe('esRolValido', () => {
  it('acepta los cinco roles y nada más', () => {
    for (const r of ROLES) expect(esRolValido(r)).toBe(true)
    for (const r of ['', 'Admin', 'root', 'gestion', null, undefined, 1, {}]) expect(esRolValido(r)).toBe(false)
  })
})

describe('puedeOtorgarRol', () => {
  it('admin puede dar cualquier rol', () => {
    for (const r of ROLES) expect(puedeOtorgarRol('admin', r)).toBe(true)
  })

  it('Gestión de Personal nunca da admin ni rrhh', () => {
    expect(puedeOtorgarRol('rrhh', 'admin')).toBe(false)
    expect(puedeOtorgarRol('rrhh', 'rrhh')).toBe(false)
  })

  it('Gestión de Personal sí da empleado, comunicaciones y novedades', () => {
    expect(puedeOtorgarRol('rrhh', 'employee')).toBe(true)
    expect(puedeOtorgarRol('rrhh', 'comunicaciones')).toBe(true)
    expect(puedeOtorgarRol('rrhh', 'novedades')).toBe(true)
  })

  it('nadie más da roles', () => {
    for (const quien of ['comunicaciones', 'novedades', 'employee', undefined, null]) {
      for (const r of ROLES) expect(puedeOtorgarRol(quien, r)).toBe(false)
    }
  })

  it('un rol inventado no se da, ni siquiera un admin', () => {
    expect(puedeOtorgarRol('admin', 'superadmin')).toBe(false)
    expect(puedeOtorgarRol('admin', '')).toBe(false)
  })
})
