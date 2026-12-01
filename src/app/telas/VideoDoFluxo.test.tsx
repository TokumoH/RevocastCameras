// @vitest-environment jsdom
import { afterEach, describe, test, expect } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type { FluxoDeVideo } from '../../domains/captura/portas'
import { VideoDoFluxo } from './VideoDoFluxo'

afterEach(() => {
  cleanup()
})

/** Fluxos opacos de teste (o adaptador guarda o `MediaStream` atrás do tipo, D1 do PLA-005). */
const FLUXO_A = { fluxo: 'a' } as unknown as FluxoDeVideo
const FLUXO_B = { fluxo: 'b' } as unknown as FluxoDeVideo

describe('VideoDoFluxo (N3 do VER-056; PLA-006, D13)', () => {
  test('video-por-srcobject: sem src; muted, playsinline e autoplay; sem controles; a classe de quem usa', () => {
    const r = render(<VideoDoFluxo fluxo={FLUXO_A} className="previa-da-camera" />)
    const video = r.container.querySelector('video')
    expect(video).not.toBeNull()
    expect(r.container.children).toHaveLength(1)
    expect(video?.srcObject).toBe(FLUXO_A)
    expect(video?.hasAttribute('src')).toBe(false) // o fluxo vai por `srcObject`, nunca por URL
    expect(video?.muted).toBe(true)
    expect(video?.hasAttribute('playsinline')).toBe(true)
    expect(video?.hasAttribute('autoplay')).toBe(true)
    expect(video?.hasAttribute('controls')).toBe(false)
    expect(video?.className).toBe('previa-da-camera')
  })

  test('video-por-srcobject: outro fluxo troca o srcObject; desmontar o solta', () => {
    const r = render(<VideoDoFluxo fluxo={FLUXO_A} className="video-da-obs-camera" />)
    const video = r.container.querySelector('video')
    r.rerender(<VideoDoFluxo fluxo={FLUXO_B} className="video-da-obs-camera" />)
    expect(r.container.querySelector('video')).toBe(video) // o mesmo elemento: só a fonte muda
    expect(video?.srcObject).toBe(FLUXO_B)
    expect(video?.hasAttribute('src')).toBe(false)
    r.unmount()
    expect(video?.srcObject).toBeNull()
  })
})
