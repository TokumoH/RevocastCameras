// @vitest-environment jsdom
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PRESENCA_MINIMA_MS, PRONTO_A_CADA_MS } from '../../domains/captura/sinais'
import type { EstadoDoVideo } from '../../domains/captura/sinais'
import { SELO_VISIVEL_MS, SITUACAO_A_CADA_MS } from '../../domains/obs/saida'
import { EVENTOS_DE_SAIDA, criarObsNoNavegador } from '../../shared/infra/obsNavegador'
import { lerArquivoDoRepositorio } from '../lerArquivoDoRepositorio'
import { criarFalsos, criarFalsosDeDispositivo } from '../servicosFalsos'
import { ObsCamera } from './ObsCamera'
import { TEXTO_DA_OBS_CAMERA } from './ObsCameraNoAr'
import { TEXTO_DO_DISPOSITIVO } from './TelaDeDispositivo'

const EP = 'e0000000-0000-4000-8000-000000000001'
const EU = 'b0000000-0000-4000-8000-0000000000bb'
/** A sessão da câmera pareada (o remetente que o banco põe nos sinais dela). */
const CAMERA = 'c0000000-0000-4000-8000-0000000000cc'
const MEMBRO = 'a0000000-0000-4000-8000-000000000001'
const DISPOSITIVO = 'd0000000-0000-4000-8000-0000000000dd'
const VIDEO = `video:${EU}`
/** O tópico de gestos da própria sessão (PLA-006, D2): desde a Tarefa 8, abre e fecha junto com o de vídeo. */
const GESTOS = `gestos:${EU}`

let sequencia = 0
/** Sessão de vídeo nova (uuid minúsculo, como a câmera gera). */
const novaSessao = () => `90000000-0000-4000-8000-${String(++sequencia).padStart(12, '0')}`

type StatusDoObs = { recording: boolean; replaybuffer: boolean; streaming: boolean; virtualcam: boolean }
const PARADO: StatusDoObs = { recording: false, replaybuffer: false, streaming: false, virtualcam: false }

/** `window.obsstudio` falso (obs-browser), como no `PalcoNoAr.test.tsx`; a rota usa o adaptador real sobre ele. */
function instalarObs(o: { nivel?: number; status?: Partial<StatusDoObs> | null } = {}) {
  const obsstudio = {
    pluginVersion: '2.24.0',
    getControlLevel: (cb: (v: unknown) => void) => cb(o.nivel ?? 1),
    getStatus: (cb: (v: unknown) => void) => cb(o.status === null ? null : { ...PARADO, recordingPaused: false, ...o.status }),
  }
  Object.defineProperty(window, 'obsstudio', { value: obsstudio, configurable: true, writable: true })
  return {
    mudarStatus(s: Partial<StatusDoObs> | null) {
      o.status = s
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (window as { obsstudio?: unknown }).obsstudio
})

type Falsos = ReturnType<typeof criarFalsosDeDispositivo>
type Episodio = { id: string; modo: 'ao_vivo' | 'teste' } | null

/** Esvazia as promessas e os `setTimeout(..., 0)` que o receptor agenda, e anda `ms` no relógio falso. */
async function esperar(ms = 0) {
  await act(async () => {
    for (let r = 0; r < 6; r++) {
      for (let i = 0; i < 20; i++) await Promise.resolve()
      await vi.advanceTimersByTimeAsync(1)
    }
    if (ms > 0) await vi.advanceTimersByTimeAsync(ms)
    for (let r = 0; r < 6; r++) {
      for (let i = 0; i < 20; i++) await Promise.resolve()
      await vi.advanceTimersByTimeAsync(1)
    }
  })
}

function montar(o: { episodio?: Episodio; pareado?: boolean; rotulo?: string; antes?: (d: Falsos) => void } = {}) {
  const episodio = o.episodio === undefined ? { id: EP, modo: 'teste' as const } : o.episodio
  const d =
    o.pareado === false
      ? criarFalsosDeDispositivo({ episodioAtivo: episodio })
      : criarFalsosDeDispositivo({
          sessao: { usuarioId: EU, anonima: true },
          dispositivo: { id: DISPOSITIVO, tipo: 'obs_camera', rotulo: o.rotulo ?? 'OBS do estúdio', cameraId: null },
          episodioAtivo: episodio,
        })
  o.antes?.(d)
  const dep = criarFalsos().dependencias({ obterDispositivo: () => d.servicos, fragmento: '' })
  const r = render(<ObsCamera titulo="Câmera do OBS" dependencias={dep} obs={criarObsNoNavegador()} />)
  return {
    d,
    r,
    video: () => r.container.querySelector('video'),
    tipos: () => d.canal.sinaisDeVideo().map((s) => s.p_tipo),
    /** Último estado do vídeo marcado na presença. */
    estadoNaPresenca: () => (d.canal.presencas('estudio').at(-1) as { video?: { estado: EstadoDoVideo } } | undefined)?.video?.estado,
  }
}
type Montado = ReturnType<typeof montar>

/** A câmera oferece (pelo tópico da própria sessão do `obs_camera`, com o remetente posto pelo "banco"). */
function oferecer(m: Montado, sessao = novaSessao(), remetente = CAMERA): string {
  act(() => m.d.canal.entregar(VIDEO, 'sinal', { tipo: 'oferta', sessao, sdp: m.d.video.sdpDaOferta, remetente }))
  return sessao
}

async function conectar(m: Montado) {
  await esperar()
  oferecer(m)
  await esperar()
}

function avisarEstudio(m: Montado, evento: string, payload: Record<string, unknown>) {
  act(() => m.d.canal.entregar('estudio', evento, { ...payload, remetente: MEMBRO }))
}

async function mudarEpisodio(m: Montado, ep: Episodio) {
  m.d.definirEpisodioAtivo(ep)
  avisarEstudio(m, 'episodio_ativo_mudou', {})
  await esperar()
}

function tecla(key: string) {
  act(() => {
    fireEvent.keyDown(window, { key })
  })
}

/** Duas falhas seguidas depois de responder (D6): `sem_conexao_direta`. */
async function falharDuasVezes(m: Montado) {
  for (let i = 0; i < 2; i++) {
    oferecer(m)
    await esperar()
    m.d.video.conexoesCriadas.at(-1)?.falhar()
    await esperar()
  }
}

describe('/obs/camera: só o vídeo na Fonte do OBS (PLA-005, D5, D8, D10)', () => {
  test.each<[EstadoDoVideo, (m: Montado) => Promise<void>, boolean]>([
    ['aguardando_par', async () => {}, false],
    ['conectando', async (m) => void oferecer(m), false],
    ['sem_conexao_direta', falharDuasVezes, false],
    ['conectado', async (m) => void oferecer(m), true],
  ])('obs-camera-so-o-video (%s)', async (estado, agir, comVideo) => {
    instalarObs() // saída parada: nem assim aparece texto sem a tecla
    const m = montar({ antes: (d) => (d.video.config.conectarSozinha = estado === 'conectado') })
    await esperar()
    await agir(m)
    await esperar()
    await esperar(PRESENCA_MINIMA_MS)
    expect(m.estadoNaPresenca()).toBe(estado)
    expect(m.r.container.textContent).toBe('')
    expect(m.video() !== null).toBe(comVideo)
    expect(m.r.container.querySelectorAll('video')).toHaveLength(comVideo ? 1 : 0)
    expect(m.r.container.querySelector('.selo-do-palco, .cartao, p, h1')).toBeNull()
  })

  test('video-com-srcobject', async () => {
    const m = montar()
    await conectar(m)
    const video = m.video()
    expect(video).not.toBeNull()
    expect(video?.muted).toBe(true)
    expect(video?.hasAttribute('autoplay')).toBe(true)
    expect(video?.hasAttribute('playsinline')).toBe(true)
    expect(video?.hasAttribute('controls')).toBe(false) // os controles do navegador iriam ao ar na Fonte
    expect(video?.srcObject).toBe(m.d.video.fluxoRecebido)
    expect(video?.hasAttribute('src')).toBe(false) // o fluxo vai por `srcObject`, nunca por URL
    expect(video?.getAttribute('src')).toBeNull()
    // a queda tira o vídeo da Fonte (D3: sem vídeo é conexão fora de `conectado`) e a volta o devolve
    m.d.video.conexoesCriadas[0].cair()
    await esperar()
    expect(m.video()).toBeNull()
    m.d.video.conexoesCriadas[0].conectar()
    await esperar()
    expect(m.video()?.srcObject).toBe(m.d.video.fluxoRecebido)
  })

  test('obs-camera-abre-o-topico-da-sua-sessao', async () => {
    const m = montar()
    await esperar()
    // os efeitos da tela pareada só rodam no fim do `act` do primeiro `esperar()`; o canal de vídeo, o `pronto` e a `rpc`
    // vêm na volta seguinte (falha também com o arquivo rodando sozinho, sem esta linha)
    await esperar()
    const topicosDeVideo = m.d.canal.realtime.criados.map((c) => c.topico).filter((t) => t.startsWith('video:'))
    expect(topicosDeVideo).toEqual([VIDEO])
    expect(m.d.canal.abertos()).toEqual(['estudio', VIDEO, GESTOS])
    expect(VIDEO).not.toContain(DISPOSITIVO)
    // o `pronto` sai pela função (nunca pelo Broadcast do tópico)
    expect(m.tipos()).toEqual(['pronto'])
    expect(m.d.canal.enviados(VIDEO)).toEqual([])
    await esperar(PRONTO_A_CADA_MS)
    expect(m.tipos()).toEqual(['pronto', 'pronto'])
    // conectado: o `pronto` para; a resposta vai com a sessão da oferta
    const sessao = oferecer(m)
    await esperar()
    expect(m.tipos()).toEqual(['pronto', 'pronto', 'resposta'])
    expect(m.d.canal.sinaisDeVideo().at(-1)).toMatchObject({ p_tipo: 'resposta', p_sessao: sessao, p_sdp: m.d.video.sdpDaResposta })
    await esperar(PRONTO_A_CADA_MS * 3)
    expect(m.tipos()).toHaveLength(3)
  })

  test('selo-por-tecla', async () => {
    instalarObs()
    const m = montar()
    await esperar()
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.aguardando_par)).toBeTruthy()
    expect(screen.getByText('Câmera do OBS · aguardando a câmera')).toBeTruthy()
    expect(screen.getByText('Pareado como OBS do estúdio')).toBeTruthy()
    expect(m.video()).toBeNull()
    // `esperar` anda 12 ms a cada chamada (os `setTimeout(..., 0)` do receptor): a margem fica em 100 ms
    await esperar(SELO_VISIVEL_MS - 100)
    expect(screen.queryByText(TEXTO_DA_OBS_CAMERA.aguardando_par)).not.toBeNull()
    await esperar(100)
    expect(m.r.container.textContent).toBe('')
    // outra tecla, com modificador ou repetida, não abre
    tecla('x')
    act(() => {
      fireEvent.keyDown(window, { key: 's', ctrlKey: true })
      fireEvent.keyDown(window, { key: 's', repeat: true })
    })
    await esperar()
    expect(m.r.container.textContent).toBe('')
  })

  test('selo-literal: o rótulo vai como texto, nunca como HTML', async () => {
    instalarObs()
    const rotulo = '<img src=x onerror=alert(1)> OBS'
    const m = montar({ rotulo })
    await esperar()
    tecla('s')
    await esperar()
    expect(screen.getByText(`Pareado como ${rotulo}`)).toBeTruthy()
    expect(m.r.container.querySelector('img')).toBeNull()
  })

  test('selo-por-tecla: sem conexão direta e com o vídeo na Fonte', async () => {
    instalarObs()
    const m = montar({ antes: (d) => (d.video.config.conectarSozinha = false) })
    await esperar()
    await falharDuasVezes(m)
    tecla('s')
    await esperar()
    expect(screen.getByText('Câmera do OBS · sem conexão direta')).toBeTruthy()
    await esperar(SELO_VISIVEL_MS)
    // conectado: o selo aparece junto do vídeo e some sozinho, o vídeo fica
    m.d.video.config.conectarSozinha = true
    oferecer(m)
    await esperar()
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.conectado)).toBeTruthy()
    expect(m.video()).not.toBeNull()
    await esperar(SELO_VISIVEL_MS)
    expect(m.r.container.textContent).toBe('')
    expect(m.video()).not.toBeNull()
  })

  test.each([
    ['transmitindo', { status: { streaming: true } }],
    ['gravando', { status: { recording: true } }],
    ['Replay Buffer', { status: { replaybuffer: true } }],
    ['câmera virtual', { status: { virtualcam: true } }],
    ['status null', { status: null }],
    ['nível 0', { nivel: 0, status: {} }],
  ])('selo-recusado-no-ar (%s)', async (_nome, obs) => {
    instalarObs(obs)
    const m = montar()
    await esperar()
    tecla('s')
    await esperar(4000) // o adaptador desiste em 3 s se o OBS não responde
    expect(m.r.container.textContent).toBe('')
    await esperar(SELO_VISIVEL_MS)
    expect(m.r.container.textContent).toBe('')
  })

  test('selo-recusado-no-ar: sem window.obsstudio também não abre', async () => {
    const m = montar()
    await esperar()
    tecla('s')
    await esperar(4000)
    expect(m.r.container.textContent).toBe('')
  })

  test('selo-recusado-no-ar: obsStreamingStarting com o selo aberto fecha na hora, e a tecla fica recusada até o Stopped', async () => {
    instalarObs() // o getStatus continua "parado" (como no obs-browser antes do `Started`)
    const m = montar()
    await esperar()
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.aguardando_par)).toBeTruthy()
    act(() => {
      window.dispatchEvent(new Event('obsStreamingStarting'))
    })
    // na hora: sem esperar promessa nem relógio
    expect(m.r.container.textContent).toBe('')
    tecla('s')
    await esperar()
    expect(m.r.container.textContent).toBe('')
    act(() => {
      window.dispatchEvent(new Event('obsStreamingStopped'))
    })
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.aguardando_par)).toBeTruthy()
  })

  test('selo-recusado-no-ar: Starting sem Stopped libera o selo depois de duas releituras com a saída parada (VER-046)', async () => {
    instalarObs() // o getStatus continua "parado": um início que falhou e nunca teve fim
    const m = montar()
    await esperar()
    act(() => {
      window.dispatchEvent(new Event('obsRecordingStarting'))
    })
    tecla('s')
    await esperar()
    expect(m.r.container.textContent).toBe('')
    // uma releitura periódica com a saída parada ainda não libera
    await esperar(SITUACAO_A_CADA_MS)
    tecla('s')
    await esperar()
    expect(m.r.container.textContent).toBe('')
    // a segunda libera
    await esperar(SITUACAO_A_CADA_MS)
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.aguardando_par)).toBeTruthy()
  })

  test('selo-recusado-no-ar: a releitura periódica fecha o selo se um evento faltar', async () => {
    const obs = instalarObs()
    const m = montar()
    await esperar()
    // o selo abre 2 s antes da releitura periódica (a cada 15 s desde a montagem); venceria sozinho 3 s depois dela
    await esperar(SITUACAO_A_CADA_MS - 2000)
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.aguardando_par)).toBeTruthy()
    // a transmissão começou sem o evento chegar: a releitura acha a saída no ar e fecha o selo antes do prazo dele
    obs.mudarStatus({ streaming: true })
    await esperar(2500)
    expect(m.r.container.textContent).toBe('')
  })

  test.each([
    ['sem window.obsstudio', null, true],
    ['saída parada', {}, true],
    ['transmitindo', { status: { streaming: true } }, false],
    ['status desconhecido', { status: null }, false],
    ['nível 0', { nivel: 0, status: {} }, false],
  ] as const)('telas-de-erro-so-com-saida-parada: sem pareamento (%s)', async (_nome, obs, mostra) => {
    if (obs !== null) instalarObs(obs)
    const m = montar({ pareado: false })
    await esperar(4000)
    if (mostra) expect(screen.getByText(TEXTO_DO_DISPOSITIVO.sem_link)).toBeTruthy()
    else expect(m.r.container.textContent).toBe('')
    expect(m.d.chamadas.ordem).not.toContain('entrarAnonimo')
  })

  test('telas-de-erro-so-com-saida-parada: o cartão some no Starting e volta no Stopped', async () => {
    instalarObs()
    const m = montar({ pareado: false })
    await esperar()
    expect(screen.getByText(TEXTO_DO_DISPOSITIVO.sem_link)).toBeTruthy()
    act(() => {
      window.dispatchEvent(new Event('obsRecordingStarting'))
    })
    expect(m.r.container.textContent).toBe('')
    act(() => {
      window.dispatchEvent(new Event('obsRecordingStopped'))
    })
    await esperar()
    expect(screen.getByText(TEXTO_DO_DISPOSITIVO.sem_link)).toBeTruthy()
  })

  test('telas-de-erro-so-com-saida-parada: um Starting visto com a rota pareada vale para a tela de revogado (VER-056, N2)', async () => {
    instalarObs() // o getStatus ainda diz "parado" entre o `Starting` e o `Started`
    const m = montar()
    await conectar(m)
    act(() => {
      window.dispatchEvent(new Event('obsStreamingStarting'))
    })
    await esperar()
    avisarEstudio(m, 'revogacao', { usuario: EU })
    await esperar()
    expect(m.d.chamadas.sair).toBe(1)
    expect(m.r.container.textContent).toBe('') // antes, o cartão aparecia até o `Started` (a guarda nova não vira o início)
    await esperar(1000)
    expect(m.r.container.textContent).toBe('')
    act(() => {
      window.dispatchEvent(new Event('obsStreamingStopped'))
    })
    await esperar()
    expect(screen.getByText(TEXTO_DO_DISPOSITIVO.revogado)).toBeTruthy()
  })

  test('revogacao-da-camera-corta-o-video', async () => {
    instalarObs()
    const m = montar()
    await conectar(m)
    expect(m.video()).not.toBeNull()
    avisarEstudio(m, 'revogacao', { usuario: CAMERA })
    await esperar()
    expect(m.video()).toBeNull()
    expect(m.d.video.conexoesCriadas[0].fechada()).toBe(true)
    // a oferta seguinte do remetente revogado é ignorada (15 min)
    oferecer(m)
    await esperar()
    expect(m.d.video.conexoesCriadas).toHaveLength(1)
    expect(m.video()).toBeNull()
    expect(m.tipos().filter((t) => t === 'resposta')).toHaveLength(1)
    // a rota segue pareada, sem nada na Fonte
    expect(m.r.container.textContent).toBe('')
    expect(m.d.chamadas.sair).toBe(0)
    expect(m.d.canal.abertos()).toEqual(['estudio', VIDEO, GESTOS])
  })

  test.each([
    ['saída parada', {}, true],
    ['transmitindo', { streaming: true }, false],
  ] as const)('revogado-na-hora (%s)', async (_nome, status, mostra) => {
    instalarObs({ status })
    // a conexão fecha na própria revogação, antes da troca de tela (não só na desmontagem que vem depois)
    const comATelaPareada: boolean[] = []
    const m = montar({
      antes: (d) => {
        const criar = d.video.conexoes.criar
        d.video.conexoes.criar = () => {
          const c = criar()
          const fechar = c.fechar.bind(c)
          c.fechar = () => {
            comATelaPareada.push(document.querySelector('.obs-camera-no-ar') !== null)
            fechar()
          }
          return c
        }
      },
    })
    await conectar(m)
    expect(m.video()).not.toBeNull()
    const antes = m.tipos().length
    avisarEstudio(m, 'revogacao', { usuario: EU })
    await esperar()
    expect(m.d.video.conexoesCriadas[0].fechada()).toBe(true)
    expect(m.d.canal.abertos()).toEqual([])
    expect(m.d.chamadas.sair).toBe(1)
    expect(m.video()).toBeNull()
    expect(comATelaPareada).toEqual([true])
    // a sessão revogada não chama mais a função (nem o `encerrar`, que o banco recusaria)
    expect(m.tipos()).toHaveLength(antes)
    if (mostra) expect(screen.getByText(TEXTO_DO_DISPOSITIVO.revogado)).toBeTruthy()
    else expect(m.r.container.textContent).toBe('')
    await esperar(15_000)
    if (!mostra) expect(m.r.container.textContent).toBe('')
  })

  test('sem-episodio-limpa', async () => {
    const m = montar()
    await conectar(m)
    expect(m.video()).not.toBeNull()
    await mudarEpisodio(m, null)
    expect(m.video()).toBeNull()
    expect(m.d.video.conexoesCriadas[0].fechada()).toBe(true)
    expect(m.d.canal.abertos()).toEqual(['estudio'])
    const antes = m.tipos().length
    await esperar(PRONTO_A_CADA_MS * 3)
    expect(m.tipos()).toHaveLength(antes) // sem `pronto` sem episódio
    await esperar(PRESENCA_MINIMA_MS)
    expect(m.estadoNaPresenca()).toBe('aguardando_episodio')
    // `negado` do canal de vídeo sem episódio não reavalia o dispositivo
    await mudarEpisodio(m, { id: EP, modo: 'teste' })
    expect(m.d.canal.abertos()).toEqual(['estudio', VIDEO, GESTOS])
    const avaliacoes = m.d.chamadas.ordem.filter((x) => x === 'dispositivoAtual').length
    m.d.definirEpisodioAtivo(null)
    act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
    await esperar(60_000)
    expect(m.d.chamadas.ordem.filter((x) => x === 'dispositivoAtual')).toHaveLength(avaliacoes)
    expect(m.d.canal.abertos()).toEqual(['estudio'])
  })

  // VER-056, I1: a câmera do par revogada (o banco nega `video:<uid>` com episódio ativo e o `obs_camera` válido)
  const avaliacoes = (m: Montado) => m.d.chamadas.ordem.filter((x) => x === 'dispositivoAtual').length
  const criados = (m: Montado, topico: string) => m.d.canal.realtime.criados.filter((c) => c.topico === topico).length

  test('video-negado-com-episodio (sonda I1): em 6 ciclos de 5 s, sem reavaliação, sem reabrir o estudio, sem laço de presença; o vídeo sai da Fonte', async () => {
    instalarObs()
    const m = montar()
    await conectar(m)
    expect(m.video()).not.toBeNull()
    const antes = { avaliacoes: avaliacoes(m), presencas: m.d.canal.presencas('estudio').length }
    for (let i = 0; i < 6; i++) {
      if (m.d.canal.abertos().includes(VIDEO)) act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
      await esperar(5_000)
    }
    expect(m.video()).toBeNull()
    expect(m.d.video.conexoesCriadas[0].fechada()).toBe(true)
    expect(avaliacoes(m)).toBe(antes.avaliacoes)
    expect(criados(m, 'estudio')).toBe(1)
    expect(m.d.canal.abertos()).toContain('estudio')
    // presença: só a mudança para `aguardando_par` (a janela de 10 s da D13 continua valendo)
    expect(m.d.canal.presencas('estudio').length - antes.presencas).toBeLessThanOrEqual(1)
    // o tópico de vídeo reabre pela espera crescente (5 s, 10 s, 20 s…), não a cada 5 s: em ~30 s, a abertura do começo e
    // as reaberturas de 5 s e de 15 s (antes da correção, 7)
    expect(criados(m, VIDEO)).toBe(3)
    await esperar(PRESENCA_MINIMA_MS)
    expect(m.estadoNaPresenca()).toBe('aguardando_par')
    expect(m.r.container.textContent).toBe('')
  })

  test('video-negado-com-episodio: reabre por 5, 10, 20, 40, 60, 60 s; um dispositivo_mudou reabre na hora; com o par de novo, o vídeo volta', async () => {
    const m = montar()
    await conectar(m)
    const antes = avaliacoes(m)
    let abertos = criados(m, VIDEO)
    for (const ms of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
      act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
      await esperar()
      expect(m.d.canal.abertos()).toEqual(['estudio'])
      await esperar(ms - 200)
      expect(criados(m, VIDEO), `antes de ${ms} ms`).toBe(abertos)
      await esperar(400)
      expect(criados(m, VIDEO), `em ${ms} ms`).toBe(abertos + 1)
      abertos += 1
    }
    expect(avaliacoes(m)).toBe(antes)
    // negado de novo, e a câmera pareada de novo: o aviso da aba reabre na hora, sem esperar os 60 s
    act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
    await esperar()
    avisarEstudio(m, 'dispositivo_mudou', { dispositivoId: DISPOSITIVO })
    await esperar()
    expect(criados(m, VIDEO)).toBe(abertos + 1)
    expect(m.d.canal.abertos()).toEqual(['estudio', VIDEO, GESTOS])
    // o tópico autorizado: o `pronto` sai, a câmera nova oferece, e o vídeo volta à Fonte
    expect(m.tipos().at(-1)).toBe('pronto')
    oferecer(m, novaSessao(), 'c0000000-0000-4000-8000-0000000000c2')
    await esperar()
    expect(m.video()).not.toBeNull()
    expect(avaliacoes(m)).toBe(antes)
  })

  test('video-negado-com-episodio: a espera recomeça de 5 s depois de o vídeo voltar; revogacao de outro também reabre na hora', async () => {
    const m = montar()
    await conectar(m)
    for (let i = 0; i < 3; i++) {
      act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
      await esperar(5_000 * 2 ** i + 200)
    }
    // o vídeo volta (a câmera oferece no tópico reaberto): a contagem zera
    oferecer(m)
    await esperar()
    expect(m.video()).not.toBeNull()
    const abertos = criados(m, VIDEO)
    act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
    await esperar(5_200)
    expect(criados(m, VIDEO)).toBe(abertos + 1)
    // negado, e a aba avisa a revogação da sessão antiga da câmera (repareamento): reabre na hora
    act(() => m.d.canal.definirEstado(VIDEO, 'negado'))
    await esperar()
    avisarEstudio(m, 'revogacao', { usuario: CAMERA })
    await esperar()
    expect(criados(m, VIDEO)).toBe(abertos + 2)
  })

  test('video fechado (não negado) com episódio continua sendo perda do estudio (reavalia e reabre em 5 s)', async () => {
    const m = montar()
    await conectar(m)
    const antes = avaliacoes(m)
    act(() => m.d.canal.definirEstado(VIDEO, 'fechado'))
    await esperar()
    expect(avaliacoes(m)).toBe(antes + 1)
    await esperar(5_000)
    expect(m.d.canal.abertos()).toEqual(['estudio', VIDEO, GESTOS])
  })

  test('presenca-obs-camera', async () => {
    const m = montar()
    await esperar()
    const presenca = (estado: EstadoDoVideo) => ({ tipo: 'obs_camera', dispositivoId: DISPOSITIVO, versao: 'abc1234', obs: null, video: { estado, telaLigada: null, bateria: null } })
    expect(m.d.canal.presencas('estudio')).toEqual([presenca('aguardando_episodio')])
    await esperar(PRESENCA_MINIMA_MS)
    expect(m.d.canal.presencas('estudio')).toEqual([presenca('aguardando_episodio'), presenca('aguardando_par')])
    oferecer(m)
    await esperar()
    await esperar(PRESENCA_MINIMA_MS)
    expect(m.d.canal.presencas('estudio').at(-1)).toEqual(presenca('conectado'))
    expect(m.d.canal.presencas('estudio')).toHaveLength(3)
  })

  test('sem-webrtc-no-obs-camera (pendência do VER-052): situação na presença e no selo; nenhum canal de vídeo', async () => {
    instalarObs()
    const m = montar({ antes: (d) => (d.video.config.videoDireto = false) })
    await esperar()
    expect(m.estadoNaPresenca()).toBe('sem_video_direto')
    expect(m.d.canal.abertos()).toEqual(['estudio'])
    expect(m.tipos()).toEqual([])
    expect(m.r.container.textContent).toBe('')
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.sem_video_direto)).toBeTruthy()
  })

  test('obs-camera-desmonta-limpo', async () => {
    const adicionados = vi.spyOn(window, 'addEventListener')
    const removidos = vi.spyOn(window, 'removeEventListener')
    const m = montar()
    await conectar(m)
    m.r.unmount()
    await esperar()
    expect(m.d.video.conexoesCriadas[0].fechada()).toBe(true)
    expect(m.d.canal.abertos()).toEqual([])
    expect(m.tipos().at(-1)).toBe('encerrar') // o `encerrar` sai pelo canal ainda ligado
    expect(vi.getTimerCount()).toBe(0)
    // os ouvintes da tecla e dos eventos de saída do obs-browser saem com a tela
    const vigiados = new Set<string>(['keydown', ...EVENTOS_DE_SAIDA])
    const pares = (c: unknown[][]) => c.filter(([tipo]) => vigiados.has(String(tipo))).map(([tipo, f]) => [tipo, f])
    const postos = pares(adicionados.mock.calls)
    // a tecla é da `ObsCameraNoAr`; os de saída, desde o VER-056 (N2), só da guarda da rota (`useGuardaDaRota`, 11)
    expect(postos.filter(([tipo]) => tipo === 'keydown')).toHaveLength(1)
    expect(postos.filter(([tipo]) => tipo !== 'keydown').length).toBeGreaterThanOrEqual(EVENTOS_DE_SAIDA.length)
    const tirados = pares(removidos.mock.calls)
    for (const [tipo, f] of postos) expect(tirados.some(([t, g]) => t === tipo && g === f), String(tipo)).toBe(true)
  })

  test('sdp-nunca-no-console', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((n) => vi.spyOn(console, n).mockImplementation(() => {}))
    const m = montar({ antes: (d) => (d.video.config.conectarSozinha = false) })
    await esperar()
    await falharDuasVezes(m)
    oferecer(m)
    await esperar()
    m.d.video.conexoesCriadas.at(-1)?.conectar()
    await esperar()
    tecla('s')
    await esperar()
    await mudarEpisodio(m, null)
    m.r.unmount()
    await esperar()
    expect(m.tipos()).toContain('resposta')
    const tudo = JSON.stringify(consoles.map((c) => c.mock.calls))
    expect(tudo).not.toContain(m.d.video.sdpDaOferta)
    expect(tudo).not.toContain(m.d.video.sdpDaResposta)
    expect(tudo).not.toContain('v=0')
    expect(localStorage.length + sessionStorage.length).toBe(0)
    expect(JSON.stringify(m.d.canal.presencas('estudio'))).not.toContain('v=0')
  })
})

describe('/obs/camera sem piscar (D8; revisão 1, I5)', () => {
  /** Roda o script clássico do `<head>` num documento novo do jsdom, com `location.pathname` = `caminho`. */
  function rodar(script: string, caminho: string) {
    const doc = document.implementation.createHTMLDocument('fonte')
    new Function('location', 'document', script)({ pathname: caminho }, doc)
    const html = doc.documentElement
    return { obsCamera: html.classList.contains('obs-camera'), palco: html.classList.contains('palco'), esquema: html.style.colorScheme }
  }

  test('obs-camera-sem-piscar', async () => {
    const html = await lerArquivoDoRepositorio('index.html')
    const css = await lerArquivoDoRepositorio('src/shared/styles/base.css')
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const head = [...doc.head.children]
    const classicos = head.filter((e) => e.tagName === 'SCRIPT' && !e.hasAttribute('src'))
    expect(classicos).toHaveLength(1) // o mesmo script do palco, sem um segundo depois da folha
    const classico = classicos[0]
    expect(classico.hasAttribute('type')).toBe(false)
    const folha = head.findIndex((e) => e.tagName === 'LINK' && e.getAttribute('rel') === 'stylesheet')
    expect(head.indexOf(classico)).toBeLessThan(folha)
    const script = classico.textContent ?? ''

    for (const caminho of ['/obs/camera', '/obs/camera/', '/obs/camera//']) {
      expect(rodar(script, caminho), caminho).toEqual({ obsCamera: true, palco: false, esquema: 'light' })
    }
    for (const caminho of ['/obs/camerax', '/obs/camera/x', '/camera', '/obs']) {
      expect(rodar(script, caminho), caminho).toEqual({ obsCamera: false, palco: false, esquema: '' })
    }
    // o palco continua com a classe dele, e só ele
    expect(rodar(script, '/obs/palco')).toEqual({ obsCamera: false, palco: true, esquema: 'light' })

    expect(css).toMatch(/html\.obs-camera,\s*html\.obs-camera body\s*\{[^}]*background:\s*transparent/)
    expect(css).toMatch(/html\.obs-camera\s*\{[^}]*color-scheme:\s*light/)
    // o vídeo ocupa a Fonte sem cortar (object-fit: contain) e sem fundo próprio
    expect(css).toMatch(/\.video-da-obs-camera\s*\{[^}]*object-fit:\s*contain/)
    expect(css).toMatch(/\.video-da-obs-camera\s*\{[^}]*background:\s*transparent/)
  })
})

describe('/obs/camera: gestos no computador (PLA-006, D5, D8, D11, D12; Tarefa 8)', () => {
  // o laço confirma e mede pelo relógio monotônico (`performance.now`, VER-067); os revogados, pelo de parede (`Date.now`):
  // aqui os dois relógios falsos andam junto com os `setTimeout`
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
  })
  /** Gestos ligados e reconhecidos no computador (`reconhecer_no = 'computador'`), a menos que `aqui` diga outra coisa. */
  const comGestos =
    (aqui = true, mais?: (d: Falsos) => void) =>
    (d: Falsos) => {
      d.gestos.situacao.ligados = true
      d.gestos.situacao.reconhecerAqui = aqui
      mais?.(d)
    }
  const vivos = (m: Montado) => m.d.reconhecedores.criados.filter((r) => !r.fechado()).length

  function visibilidade(estado: 'hidden' | 'visible') {
    Object.defineProperty(document, 'visibilityState', { value: estado, configurable: true })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }

  afterEach(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  })

  test('obs-camera-so-com-computador', async () => {
    const m = montar({ antes: comGestos(false) })
    await conectar(m)
    await esperar(5000)
    expect(m.video()).not.toBeNull()
    // reconhecer no celular (`reconhecerAqui: false` aqui): nada
    expect(m.d.reconhecedores.criados).toHaveLength(0)
    expect(m.d.quadros.fluxos).toHaveLength(0)
    // a aba troca para "no computador" e manda `dispositivo_mudou`: com o vídeo em `conectado`, o reconhecedor nasce
    m.d.gestos.situacao.reconhecerAqui = true
    avisarEstudio(m, 'dispositivo_mudou', { dispositivoId: DISPOSITIVO })
    await esperar(500)
    expect(m.d.reconhecedores.criados).toHaveLength(1)
    expect(vivos(m)).toBe(1)
    expect(m.d.quadros.fluxos.length).toBeGreaterThan(0)
    for (const f of m.d.quadros.fluxos) expect(f).toBe(m.d.video.fluxoRecebido)
    // o vídeo sai de `conectado` → fechar; volta → recomeça
    m.d.video.conexoesCriadas[0].cair()
    await esperar()
    expect(vivos(m)).toBe(0)
    m.d.video.conexoesCriadas[0].conectar()
    await esperar(500)
    expect(m.d.reconhecedores.criados).toHaveLength(2)
    expect(vivos(m)).toBe(1)
    // `visibilitychange` para `hidden` na Fonte → fechar; para `visible` → recomeça (o CEF real fica para o responsável, F18)
    visibilidade('hidden')
    await esperar()
    expect(vivos(m)).toBe(0)
    await esperar(10_000)
    expect(m.d.reconhecedores.criados).toHaveLength(2)
    visibilidade('visible')
    await esperar(500)
    expect(m.d.reconhecedores.criados).toHaveLength(3)
    expect(vivos(m)).toBe(1)
  })

  test('obs-camera-so-com-computador: sem episódio, nenhum canal de gestos nem reconhecedor', async () => {
    const m = montar({ episodio: null, antes: comGestos() })
    await esperar()
    await esperar(5000)
    expect(m.d.canal.abertos()).toEqual(['estudio'])
    expect(m.d.reconhecedores.criados).toHaveLength(0)
    await mudarEpisodio(m, { id: EP, modo: 'teste' })
    expect(m.d.canal.abertos()).toEqual(['estudio', VIDEO, GESTOS])
    await mudarEpisodio(m, null)
    expect(m.d.canal.abertos()).toEqual(['estudio'])
  })

  test('obs-camera-interruptor: gestos_mudaram com ligados: false → fechar', async () => {
    const m = montar({ antes: comGestos() })
    await conectar(m)
    await esperar(500)
    expect(vivos(m)).toBe(1)
    m.d.gestos.situacao.ligados = false
    act(() => m.d.canal.entregar(GESTOS, 'gestos_mudaram', { tipo: 'gestos_mudaram', remetente: MEMBRO }))
    await esperar()
    expect(vivos(m)).toBe(0)
  })

  test('obs-camera-nada-na-tela: com o reconhecimento ligado, nenhum texto em nenhum estado', async () => {
    instalarObs() // saída parada: nem assim aparece texto sem a tecla
    const m = montar({
      antes: comGestos(true, (d) => {
        d.reconhecedores.config.gesto = 'Victory'
      }),
    })
    await esperar()
    expect(m.r.container.textContent).toBe('')
    oferecer(m)
    await esperar(1500)
    expect(vivos(m)).toBe(1)
    expect(m.d.gestos.enviados.map((g) => g.gesto)).toContain('Victory')
    expect(m.r.container.textContent).toBe('')
    expect(m.r.container.querySelectorAll('video')).toHaveLength(1) // só o vídeo recebido; o de ler quadros fica fora do DOM
    await esperar(PRESENCA_MINIMA_MS)
    expect(m.r.container.textContent).toBe('')
    m.d.video.conexoesCriadas[0].cair()
    await esperar()
    expect(m.r.container.textContent).toBe('')
    m.d.reconhecedores.config.iniciar = 'sem_suporte'
    m.d.video.conexoesCriadas[0].conectar()
    await esperar(500)
    expect(m.r.container.textContent).toBe('')
    await mudarEpisodio(m, null)
    expect(m.r.container.textContent).toBe('')
  })

  test('selo-com-gestos: tecla s com a saída parada → selo com a situação dos gestos; no ar → nada; uma guarda só', async () => {
    const adicionados = vi.spyOn(window, 'addEventListener')
    const obs = instalarObs()
    const m = montar({ antes: comGestos() })
    await conectar(m)
    await esperar(500)
    expect(vivos(m)).toBe(1)
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.gestos.reconhecendo)).toBeTruthy()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.conectado)).toBeTruthy()
    await esperar(SELO_VISIVEL_MS)
    expect(m.r.container.textContent).toBe('')
    // no ar: nada (nem o selo, nem a situação dos gestos)
    obs.mudarStatus({ streaming: true })
    tecla('s')
    await esperar(4000)
    expect(m.r.container.textContent).toBe('')
    // a situação muda e o selo acompanha
    obs.mudarStatus({})
    m.d.gestos.situacao.reconhecerAqui = false
    avisarEstudio(m, 'dispositivo_mudou', { dispositivoId: DISPOSITIVO })
    await esperar()
    tecla('s')
    await esperar()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.gestos.outro_aparelho)).toBeTruthy()
    // uma guarda de saída por rota (VER-056): os eventos de saída do obs-browser têm um ouvinte cada
    const saidas = adicionados.mock.calls.filter(([tipo]) => (EVENTOS_DE_SAIDA as readonly string[]).includes(String(tipo)))
    expect(saidas).toHaveLength(EVENTOS_DE_SAIDA.length)
    // e as frases dos gestos no selo são fixas, uma por situação
    expect(Object.keys(TEXTO_DA_OBS_CAMERA.gestos).sort()).toEqual(
      ['aguardando_video', 'carregando', 'desligados', 'falhou', 'lento', 'outro_aparelho', 'reconhecendo', 'sem_suporte'],
    )
  })

  // revisão final da E5 (VER-067, N1): o laço não usa o relógio de parede
  test('obs-camera-relogio-do-laco-monotonico: o relógio de parede voltando 60 s não bloqueia a próxima confirmação', async () => {
    const m = montar({ antes: comGestos(true, (d) => (d.reconhecedores.config.gesto = 'Victory')) })
    await conectar(m)
    await esperar(1500)
    expect(m.d.gestos.enviados.map((g) => g.gesto)).toEqual(['Victory'])
    m.d.reconhecedores.config.gesto = null
    await esperar(1000)
    vi.setSystemTime(Date.now() - 60_000)
    m.d.reconhecedores.config.gesto = 'Thumb_Up'
    await esperar(3000)
    expect(m.d.gestos.enviados.map((g) => g.gesto)).toEqual(['Victory', 'Thumb_Up'])
    const tempos = m.d.reconhecedores.criados.flatMap((r) => r.reconhecidos)
    expect(tempos.every((t, i) => i === 0 || t > tempos[i - 1])).toBe(true)
  })

  test('obs-camera-desmonta-os-gestos: fechar, canal de gestos fechado, nenhum ouvinte nem agendamento', async () => {
    const adicionados = vi.spyOn(document, 'addEventListener')
    const removidos = vi.spyOn(document, 'removeEventListener')
    const m = montar({ antes: comGestos() })
    await conectar(m)
    await esperar(500)
    expect(vivos(m)).toBe(1)
    m.r.unmount()
    await esperar()
    expect(vivos(m)).toBe(0)
    expect(m.d.canal.abertos()).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    const postos = adicionados.mock.calls.filter(([tipo]) => tipo === 'visibilitychange')
    expect(postos.length).toBeGreaterThan(0)
    for (const [, f] of postos) expect(removidos.mock.calls.some(([t, g]) => t === 'visibilitychange' && g === f)).toBe(true)
  })

  // rodada de revisão 1 (VER-065): I1 no /obs/camera
  test('obs-camera-estudio-caido-fecha-o-worker', async () => {
    const m = montar({ antes: comGestos() })
    await conectar(m)
    await esperar(500)
    expect(vivos(m)).toBe(1)
    act(() => m.d.canal.definirEstado('estudio', 'fechado'))
    await esperar()
    expect(vivos(m)).toBe(0)
    expect(m.d.canal.abertos()).toEqual([])
  })

  test('obs-camera-topico-de-gestos-caido: a queda de gestos:<uid> é tratada como a do vídeo', async () => {
    const m = montar({ antes: comGestos() })
    await conectar(m)
    await esperar(500)
    expect(vivos(m)).toBe(1)
    act(() => m.d.canal.definirEstado(GESTOS, 'fechado'))
    await esperar()
    expect(m.d.canal.abertos()).not.toContain(VIDEO)
    expect(vivos(m)).toBe(0)
  })

  test('obs-camera-episodio-novo-tenta-de-novo: sem_suporte fica até o episódio novo (D11)', async () => {
    const m = montar({ antes: comGestos(true, (d) => (d.reconhecedores.config.iniciar = 'sem_suporte')) })
    await conectar(m)
    await esperar(500)
    expect(m.d.reconhecedores.criados).toHaveLength(1)
    m.d.reconhecedores.config.iniciar = 'ok'
    visibilidade('visible') // voltar a ver não é evento novo
    await esperar(500)
    expect(m.d.reconhecedores.criados).toHaveLength(1)
    m.d.definirEpisodioAtivo({ id: 'e0000000-0000-4000-8000-000000000002', modo: 'ao_vivo' })
    avisarEstudio(m, 'episodio_ativo_mudou', {})
    await esperar(500)
    expect(m.d.reconhecedores.criados).toHaveLength(2)
    expect(vivos(m)).toBe(1)
  })
})

// E6 (Tarefa 4, revisão I1): a versão do build simulada (o `vi.mock` sobe para o topo), para o teste não depender de
// `VERCEL_GIT_COMMIT_SHA` no ambiente e provar que a rota leva a versão da página, não a que ela escreve na presença
vi.mock('../versao', () => ({ VERSAO_DO_APP: 'abc1234' }))

describe('/obs/camera: a versão no selo (PLA-007, Tarefa 6; D7)', () => {
  /** Espera a condição (VER-068): 1 ms do relógio falso por vez, com teto. */
  const ateQue = async (condicao: () => boolean) => {
    for (let i = 0; !condicao(); i++) {
      if (i > 5000) throw new Error('a condição não chegou')
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
    }
  }
  const VERSAO = 'Versão do app: abc1234'

  test('versao-no-selo: tecla s com a saída parada → a versão no selo; no ar → nada; uma guarda por rota', async () => {
    const adicionados = vi.spyOn(window, 'addEventListener')
    const obs = instalarObs()
    const m = montar()
    await conectar(m)
    expect(m.r.container.textContent).toBe('')
    tecla('s')
    await ateQue(() => screen.queryByText(VERSAO) !== null)
    expect(screen.getByText(VERSAO).closest('.selo-do-palco')).not.toBeNull()
    expect(screen.getByText(TEXTO_DA_OBS_CAMERA.conectado)).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SELO_VISIVEL_MS)
    })
    expect(screen.queryByText(VERSAO)).toBeNull()
    obs.mudarStatus({ streaming: true })
    tecla('s')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000)
    })
    expect(screen.queryByText(VERSAO)).toBeNull()
    expect(m.r.container.querySelector('.selo-do-palco')).toBeNull()
    const saidas = adicionados.mock.calls.filter(([tipo]) => (EVENTOS_DE_SAIDA as readonly string[]).includes(String(tipo)))
    expect(saidas).toHaveLength(EVENTOS_DE_SAIDA.length)
  })
})
