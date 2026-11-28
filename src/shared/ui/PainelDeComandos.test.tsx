// @vitest-environment jsdom
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ListasDoAoVivo } from '../../domains/aovivo/comandos'
import type { EstadoNoAr } from '../../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { RespostaDoEnvio } from '../../domains/aovivo/portas'
import { PainelDeComandos, TEXTO_DOS_COMANDOS, TEXTO_DOS_GESTOS } from './PainelDeComandos'

/*
 * O `PainelDeComandos` sozinho (PLA-007, Tarefa 6; D11; VER-064, N1): uma região de aviso só, para o envio e para o
 * interruptor dos gestos, que avisa por `aoAviso` em vez de desenhar `Mensagem` própria. Os testes com as telas inteiras
 * estão em `AbaAoVivo.test.tsx` e `Controle.test.tsx` (`um-aviso-por-vez`). Esperas por condição (VER-068).
 */

const LISTAS: ListasDoAoVivo = { cenas: [], sons: [], avisos: [] }
const OBS = { navegador: true, versaoDoPlugin: '2.24.0', nivel: 4, websocket: 'conectado' as const, versaoObs: '31.0.1', replayBuffer: true, gravando: true, cenasAusentes: 0 }
const ESTADO: EstadoNoAr = { episodioId: 'e0000000-0000-4000-8000-000000000001', modo: 'teste', cenaObs: null, avisoId: null, avisoAte: null, ultimo: null, obs: OBS, gestosLigados: false, versao: 'local' }

function montar() {
  let resposta: RespostaDoEnvio = 'ok'
  const enviar = vi.fn(async () => resposta)
  const mudarGestos = vi.fn(async (_ligado: boolean) => {})
  const props = { episodio: { modo: 'teste' as const, titulo: 'Ensaio' }, listas: LISTAS, habilitado: true, enviar, mudarGestos, mudandoGestos: false }
  const r = render(<PainelDeComandos {...props} estadoNoAr={ESTADO} gestosLigados={false} />)
  return {
    r,
    enviar,
    mudarGestos,
    responder(x: RespostaDoEnvio) {
      resposta = x
    },
    /** O estado no ar novo do palco com `gestosLigados`. */
    gestos(ligado: boolean) {
      r.rerender(<PainelDeComandos {...props} estadoNoAr={{ ...ESTADO, gestosLigados: ligado }} gestosLigados={ligado} />)
    },
  }
}

const alertas = () => screen.queryAllByRole('alert').map((a) => a.textContent)
const interruptor = () => screen.getByRole('switch', { name: TEXTO_DOS_GESTOS.interruptor })
async function ateQue(condicao: () => boolean) {
  for (let i = 0; !condicao(); i++) {
    if (i > 500) throw new Error('a condição não chegou')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('PainelDeComandos: um aviso por vez (PLA-007, D11)', () => {
  test('um-aviso-por-vez: a ação mais recente substitui o texto da anterior, numa região só', async () => {
    const m = montar()
    m.mudarGestos.mockRejectedValueOnce(new ErroDoAoVivo('limite'))
    fireEvent.click(interruptor())
    await ateQue(() => alertas().length > 0)
    expect(alertas()).toEqual([TEXTO_DOS_GESTOS.limite])
    m.responder('sem_resposta')
    fireEvent.click(screen.getByRole('button', { name: TEXTO_DOS_COMANDOS.clipe }))
    await ateQue(() => alertas()[0] === TEXTO_DOS_COMANDOS.semResposta)
    expect(alertas()).toEqual([TEXTO_DOS_COMANDOS.semResposta])
    m.mudarGestos.mockRejectedValueOnce(new ErroDoAoVivo('negado'))
    fireEvent.click(interruptor())
    await ateQue(() => alertas()[0] === TEXTO_DOS_GESTOS.negado)
    expect(alertas()).toHaveLength(1)
    // um envio que dá certo limpa a região (é a ação mais recente)
    m.responder('ok')
    fireEvent.click(screen.getByRole('button', { name: TEXTO_DOS_COMANDOS.marcar }))
    await ateQue(() => alertas().length === 0)
    // o interruptor não desenha `Mensagem` própria
    expect(m.r.container.querySelector('.interruptor-dos-gestos .mensagem, .interruptor-dos-gestos [role="alert"]')).toBeNull()
  })

  test('aoAviso(null) do interruptor apaga só a frase dele: "não confirmou" some com o estado novo; o erro do envio fica', async () => {
    const m = montar()
    fireEvent.click(interruptor())
    await ateQue(() => m.mudarGestos.mock.calls.length === 1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(alertas()).toEqual([TEXTO_DOS_GESTOS.semConfirmacao])
    // o estado novo do palco torna velha a frase do interruptor: ela sai
    m.gestos(true)
    await ateQue(() => alertas().length === 0)
    // agora o erro é do envio; um estado novo dos gestos não o apaga
    m.responder('falhou')
    fireEvent.click(screen.getByRole('button', { name: TEXTO_DOS_COMANDOS.clipe }))
    await ateQue(() => alertas()[0] === TEXTO_DOS_COMANDOS.falhou)
    m.gestos(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(alertas()).toEqual([TEXTO_DOS_COMANDOS.falhou])
  })
})
