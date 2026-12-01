import { describe, expect, test, vi } from 'vitest'
import type { PresencaNoEstudio } from '../domains/aovivo/mensagens'
import { criarFalsosDeDispositivo } from './servicosFalsos'
import { acompanharEstudio, comVersaoDoApp } from './useDispositivo'

// Uma versão de build diferente de `local` (a dos testes), para provar que a presença leva a da página e não a da rota.
vi.mock('./versao', () => ({ VERSAO_DO_APP: 'abc1234' }))

const DISP = '0b6f3c1e-2a4d-4f8b-9c7e-1d2e3f4a5b6c'
const EU = '5a1c9e2b-7d3f-4b6a-8c1d-000000000001'

describe('versão do app na presença (PLA-007, D7; Tarefa 4)', () => {
  test('presenca-com-a-versao-do-build: o canal estudio recebe a versão da página, qualquer que seja a da rota', async () => {
    const d = criarFalsosDeDispositivo()
    const presenca: PresencaNoEstudio = { tipo: 'camera', dispositivoId: DISP, versao: 'local', obs: null }
    const e = acompanharEstudio({
      tipo: 'camera',
      dispositivo: { id: DISP, tipo: 'camera', rotulo: 'Dispositivo de teste', cameraId: null, usuarioId: EU } as never,
      servicos: d.servicos,
      presenca: () => presenca,
      presencaMinimaMs: 0,
      marcarRevogado: () => {},
      agendar: (f, ms) => {
        const t = setTimeout(f, ms)
        return () => clearTimeout(t)
      },
    })
    await vi.waitFor(() => expect(d.canal.presencas('estudio')).toEqual([{ ...presenca, versao: 'abc1234' }]))
    e.parar()
  })

  test('com-versao-do-app: só a presença de aparelho ganha a versão; a de membro fica como está; objeto novo', () => {
    const camera: PresencaNoEstudio = { tipo: 'obs_palco', dispositivoId: DISP, versao: 'local', obs: null }
    const marcada = comVersaoDoApp(camera)
    expect(marcada).toEqual({ ...camera, versao: 'abc1234' })
    expect(marcada).not.toBe(camera)
    expect(camera.versao).toBe('local')
    const membro: PresencaNoEstudio = { tipo: 'membro', papel: 'equipe' }
    expect(comVersaoDoApp(membro)).toEqual({ tipo: 'membro', papel: 'equipe' })
  })
})
