import { describe, it, expect } from 'vitest'
import { urlInterna } from './urlInterna'

describe('urlInterna', () => {
  it('deja pasar las pantallas del portal', () => {
    expect(urlInterna('/dashboard')).toBe('/dashboard')
    expect(urlInterna('/dashboard/solicitudes')).toBe('/dashboard/solicitudes')
    expect(urlInterna('/dashboard/eventos?ev=abc123')).toBe('/dashboard/eventos?ev=abc123')
    expect(urlInterna('  /dashboard/recibos  ')).toBe('/dashboard/recibos')
  })

  it('rechaza sitios de afuera, por cualquier camino', () => {
    for (const malo of [
      'https://evil.example/login',
      'http://portalfno.com.evil.example',
      '//evil.example/dashboard',
      '/\\evil.example',
      '/dashboard\\..\\evil',
      'javascript:alert(1)',
      'data:text/html,hola',
      '/login',
      'dashboard/solicitudes',
      '',
    ]) {
      expect(urlInterna(malo), malo).toBeNull()
    }
  })

  it('rechaza lo que no es texto', () => {
    expect(urlInterna(undefined)).toBeNull()
    expect(urlInterna(null)).toBeNull()
    expect(urlInterna(42)).toBeNull()
    expect(urlInterna({ href: '/dashboard' })).toBeNull()
  })

  it('corta los links absurdamente largos', () => {
    expect(urlInterna('/dashboard/' + 'a'.repeat(1000))?.length).toBe(300)
  })
})
