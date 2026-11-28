import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { fraseDaVersao } from '../../domains/aovivo/checklist'
import { Revogados } from '../../domains/aovivo/mensagens'
import type { EstadoDoCanal } from '../../domains/aovivo/portas'
import type { EstadoDosGestos, SituacaoDosGestos } from '../../domains/captura/gestos'
import type { CanalDeVideo, FluxoDeVideo } from '../../domains/captura/portas'
import { criarReceptorDeVideo } from '../../domains/captura/receptor'
import type { EstadoDoVideo, SinalDaCamera, SinalDaObs, SituacaoDoVideo } from '../../domains/captura/sinais'
import { SELO_VISIVEL_MS } from '../../domains/obs/saida'
import { criarCanalComutavel } from '../canalDeVideoComutavel'
import { REABRIR_CANAIS_MS, esperaDaReabertura } from '../canais'
import type { ServicosDoDispositivo } from '../servicos'
import { acompanharEstudio, gestosNaPresenca } from '../useDispositivo'
import type { DispositivoPareado } from '../useDispositivo'
import { acompanharGestos, criarCanalDeGestosComutavel, relogioDosGestos } from '../useGestos'
import { VERSAO_DO_APP } from '../versao'
import type { GuardaDaRota } from './TelaDeDispositivo'
import { VideoDoFluxo } from './VideoDoFluxo'

/** As situações que o `/obs/camera` pode ter: as do receptor e a da Fonte sem WebRTC (publicada pela rota, VER-052). */
type EstadoDaObsCamera = 'aguardando_episodio' | 'aguardando_par' | 'conectando' | 'conectado' | 'sem_conexao_direta' | 'sinal_grande' | 'sem_video_direto'

/** A situação no selo; nenhuma frase vem do navegador, do servidor, do OBS ou do WebRTC. */
const FRASES_DO_SELO: Readonly<Record<EstadoDaObsCamera, string>> = Object.freeze({
  aguardando_episodio: 'Câmera do OBS · aguardando episódio',
  aguardando_par: 'Câmera do OBS · aguardando a câmera',
  conectando: 'Câmera do OBS · conectando',
  conectado: 'Câmera do OBS · vídeo chegando',
  sem_conexao_direta: 'Câmera do OBS · sem conexão direta',
  sinal_grande: 'Câmera do OBS · sinal grande demais para o canal',
  // a Fonte sem `RTCPeerConnection` (pendência do VER-052; F10: o OBS 30.2+ deveria ter): a rota publica a situação
  sem_video_direto: 'Câmera do OBS · esta Fonte não faz vídeo direto (WebRTC)',
})

/** A situação dos gestos no selo (PLA-006, D12; Tarefa 8): só aqui, nunca na Fonte fora do selo. */
const FRASES_DOS_GESTOS: Readonly<Record<EstadoDosGestos, string>> = Object.freeze({
  desligados: 'Gestos · desligados',
  outro_aparelho: 'Gestos · reconhecidos no celular',
  aguardando_video: 'Gestos · aguardando o vídeo',
  carregando: 'Gestos · carregando o reconhecedor',
  reconhecendo: 'Gestos · reconhecendo',
  lento: 'Gestos · lento neste computador',
  sem_suporte: 'Gestos · sem suporte nesta Fonte',
  falhou: 'Gestos · o reconhecedor falhou',
})

/** Frases fixas do selo do `/obs/camera` (tecla `s`, 5 s; D8); o rótulo do dispositivo vai como texto do React. */
export const TEXTO_DA_OBS_CAMERA = Object.freeze({
  ...FRASES_DO_SELO,
  pareado: (rotulo: string): string => `Pareado como ${rotulo}`,
  gestos: FRASES_DOS_GESTOS,
})

/** A frase do selo para a situação; as do lado da câmera (toque, permissão...) nunca chegam aqui e valem "aguardando a câmera". */
function fraseDoSelo(e: EstadoDoVideo): string {
  return Object.hasOwn(FRASES_DO_SELO, e) ? FRASES_DO_SELO[e as EstadoDaObsCamera] : FRASES_DO_SELO.aguardando_par
}

interface Vista {
  estado: EstadoDoVideo
  /** O fluxo recebido, só com a conexão em `conectado` (o receptor o retira ao sair dele; D3, D8). */
  fluxo: FluxoDeVideo | null
  selo: boolean
  /** A situação dos gestos neste computador (só no selo); `null` antes da primeira. */
  gestos: SituacaoDosGestos | null
}

/**
 * `/obs/camera` pareado (PLA-005, D3, D5, D8, D10, D13), dentro da Fonte de navegador do OBS, que vai ao ar:
 * - **Só o vídeo (D8):** um `<video autoplay muted playsinline>` em tela cheia **só** enquanto a conexão está em
 *   `conectado`; sem vídeo, nada (a Fonte fica transparente), em qualquer situação. Nenhuma frase fica na tela.
 * - **Selo (D8):** a tecla `s` mostra, por `SELO_VISIVEL_MS` (5 s), o rótulo e a situação ("Câmera do OBS · aguardando a
 *   câmera"...), só com a saída parada e o status conhecido, pela guarda da rota (`GuardaDaRota`, a mesma da
 *   `SoComSaidaParada` desde o VER-056, N2; a regra de `criarGuardaDaSaida`, a do palco); qualquer evento de saída fecha na
 *   hora, e a releitura a cada `SITUACAO_A_CADA_MS` (contada pela guarda) fecha se um evento faltar.
 * - **Episódio (D5):** `episodioAtivo()` ao conectar o `estudio` e no `episodio_ativo_mudou`; com episódio, abre o tópico
 *   da própria sessão (`video:<uid>`, `videoDaObs()`) por baixo do receptor (`criarCanalComutavel`); sem episódio, o
 *   receptor fecha e limpa o vídeo, e o canal fecha. Um `fechado` do canal de vídeo consulta de novo: sem episódio, fica
 *   fechado; com episódio, é o `canalPerdido` do `estudio`.
 * - **Vídeo negado (VER-056, I1):** um `negado` do canal de vídeo é o banco dizendo que o par deixou de valer (a câmera do
 *   par revogada; o próprio `obs_camera` revogado cai também pelo `estudio`): o receptor fecha a sessão **na hora**
 *   (`perderPar`, vídeo fora da Fonte) e o canal fecha. Sem episódio, fica fechado; com episódio, o `estudio` não é
 *   fechado nem o dispositivo reavaliado por isso: o tópico reabre pela espera crescente (`esperaDaReabertura`: 5, 10,
 *   20, 40, 60 s), ou na hora num `dispositivo_mudou`, `episodio_ativo_mudou` ou `revogacao` de outro (o repareamento);
 *   a contagem zera quando o vídeo volta (`conectado`) ou o episódio acaba.
 * - **Presença (D13):** `video` com a situação, coalescida pelo `acompanharEstudio` (no máximo a cada 10 s).
 * - **Revogação:** a própria → para tudo antes da tela de revogado (que só aparece com a saída parada); a do par (a
 *   câmera) → o receptor fecha a conexão com ela, e os sinais dela são descartados por 15 min (`Revogados`).
 * - **Sem WebRTC:** a situação fica em `sem_video_direto` (selo e presença), e o canal de vídeo não abre.
 * - **Gestos no computador (PLA-006, D5, D8, D11, D12; Tarefa 8):** com `reconhecer_no = 'computador'` (o
 *   `reconhecer_aqui` da `situacao_dos_gestos()`), o `acompanharGestos` reconhece sobre o fluxo **recebido**, só com o vídeo
 *   em `conectado`, episódio, o `estudio` aberto e a Fonte visível (`visibilitychange`; o comportamento real do CEF fora da
 *   cena no ar fica para o responsável, F18). O `<video>` que lê os quadros fica fora do DOM e nada é desenhado: a
 *   situação só aparece no selo da tecla `s`, pela **mesma** guarda da rota. O tópico `gestos:<uid>` abre e fecha junto
 *   com o de vídeo (a mesma regra do banco), e a queda dele é tratada como a do vídeo. A presença leva `gestos`.
 */
export function ObsCameraNoAr({
  dispositivo,
  servicos,
  marcarRevogado,
  guarda,
}: {
  dispositivo: DispositivoPareado
  servicos: ServicosDoDispositivo
  marcarRevogado(): void
  /** A guarda da saída da rota, a mesma da `SoComSaidaParada` (VER-056, N2): os eventos de saída e as releituras vêm dela. */
  guarda: GuardaDaRota
}): ReactNode {
  const [vista, setVista] = useState<Vista>({ estado: 'aguardando_episodio', fluxo: null, selo: false, gestos: null })

  useEffect(() => {
    let vivo = true
    let encerrado = false
    const cancelamentos = new Set<() => void>()
    function agendar(f: () => void, ms: number): () => void {
      const t = setTimeout(() => {
        cancelamentos.delete(cancelar)
        if (vivo) f()
      }, ms)
      const cancelar = () => {
        clearTimeout(t)
        cancelamentos.delete(cancelar)
      }
      cancelamentos.add(cancelar)
      return cancelar
    }

    const revogados = new Revogados(() => Date.now())
    const videoDireto = servicos.aparelho.videoDireto()
    const comutavel = criarCanalComutavel<SinalDaObs, SinalDaCamera>()
    const situacao: SituacaoDoVideo = { estado: videoDireto ? 'aguardando_episodio' : 'sem_video_direto', telaLigada: null, bateria: null }
    let estudio: ReturnType<typeof acompanharEstudio> | null = null
    /** O `estudio` conectou e não caiu desde então: o canal de vídeo só abre com ele (a reabertura consulta de novo). */
    let estudioAberto = false
    /** Negações seguidas do tópico de vídeo com episódio (a espera da reabertura cresce com elas; VER-056, I1). */
    let negacoes = 0
    /** O tópico foi negado com episódio e espera a reabertura (um evento reabre na hora). */
    let videoNegado = false
    /** O último `episodioAtivo()` respondeu com episódio; o fluxo recebido (só em `conectado`) é a fonte dos quadros. */
    let temEpisodio = false
    let fluxoRecebido: FluxoDeVideo | null = null
    let situacaoDosGestos: SituacaoDosGestos | null = null

    setVista({ estado: situacao.estado, fluxo: null, selo: false, gestos: null })

    // --- gestos (PLA-006, Tarefa 8): o tópico de gestos é ligado por baixo, junto com o de vídeo ---
    const canalDosGestos = criarCanalDeGestosComutavel()
    const gestos = acompanharGestos({
      canal: canalDosGestos.canal,
      repo: servicos.gestos,
      reconhecedores: servicos.reconhecedores,
      fonte: () => (fluxoRecebido === null ? null : servicos.quadros(fluxoRecebido)),
      condicoes: () => ({
        episodio: temEpisodio && estudioAberto,
        video: situacao.estado === 'conectado' && fluxoRecebido !== null,
        visivel: document.visibilityState !== 'hidden',
      }),
      agora: relogioDosGestos, // monotônico (VER-067, N1); os revogados continuam no relógio de parede
      agendar,
      novoId: () => crypto.randomUUID(),
      aoMudarSituacao: (s) => {
        situacaoDosGestos = s
        if (vivo) setVista((v) => ({ ...v, gestos: s }))
        estudio?.atualizarPresenca()
      },
      aoGesto: () => {}, // no computador nada é mostrado: a confirmação aparece no `/controle` e no painel (D6)
    })

    /** Leva a situação ao selo e à presença (que só remarca o que mudou, no máximo a cada 10 s). */
    function publicar(): void {
      if (!vivo) return
      setVista((v) => (v.estado === situacao.estado ? v : { ...v, estado: situacao.estado }))
      estudio?.atualizarPresenca()
    }

    const receptor = criarReceptorDeVideo({
      canal: comutavel.canal,
      conexoes: servicos.conexoes,
      revogado: (u) => revogados.contem(u),
      novaSessao: () => crypto.randomUUID(),
      agendar,
      aoMudarSituacao: (e) => {
        if (!videoDireto) return // o receptor nunca recebe oferta sem WebRTC; a causa fica na situação
        if (e === 'conectado') negacoes = 0 // o par valeu: a próxima negação recomeça a espera de 5 s
        const mudouOVideo = (situacao.estado === 'conectado') !== (e === 'conectado')
        situacao.estado = e
        publicar()
        if (mudouOVideo) gestos.reavaliar() // vídeo entrou em `conectado` ou saiu dele
      },
      aoVideo: (fluxo) => {
        fluxoRecebido = fluxo
        if (vivo) setVista((v) => ({ ...v, fluxo }))
        gestos.reavaliar()
      },
    })

    // --- canal de vídeo (D5): só com episódio ativo ---
    let videoAberto: CanalDeVideo<SinalDaObs, SinalDaCamera> | null = null
    let soltarVideo: (() => void) | null = null
    let consulta = 0
    let cancelarNovaConsulta: (() => void) | null = null

    function abrirVideo(): void {
      if (videoAberto !== null || encerrado) return
      const canais = servicos.canais(dispositivo.usuarioId)
      const c = canais.videoDaObs()
      const g = canais.gestos() // a mesma regra do banco que o de vídeo (o par não revogado): abre, cai e fecha junto
      videoAberto = c
      comutavel.ligar(c)
      canalDosGestos.ligar(g)
      const aoMudar = (e: EstadoDoCanal) => {
        if (!vivo || videoAberto !== c) return
        if (e === 'negado') {
          // o par deixou de valer: o vídeo sai da Fonte antes de qualquer consulta (VER-056, I1)
          receptor.perderPar()
          fecharVideo()
          void consultarEpisodio('negado')
        } else if (e === 'fechado') void consultarEpisodio('fechado')
      }
      const soltar = [c.aoMudarEstado(aoMudar), g.aoMudarEstado(aoMudar)]
      soltarVideo = () => {
        for (const f of soltar) f()
      }
    }

    /** Fecha o canal de vídeo **depois** de o receptor ter mandado o que precisava (o `encerrar` do `parar`), e o de gestos junto. */
    function fecharVideo(): void {
      soltarVideo?.()
      soltarVideo = null
      videoAberto = null
      void comutavel
        .desligar()
        ?.fechar()
        .catch(() => {})
      void canalDosGestos
        .desligar()
        ?.fechar()
        .catch(() => {})
    }

    /**
     * `perdido`: o canal de vídeo caiu. `fechado` com episódio é perda de canal como a do `estudio`; `negado` com episódio
     * espera a reabertura crescente, sem tocar no `estudio` (VER-056, I1). `tentarDeNovo`: o episódio mudou (evento novo
     * para os gestos parados, D11).
     */
    async function consultarEpisodio(perdido: 'fechado' | 'negado' | null = null, tentarDeNovo = false): Promise<void> {
      const minha = ++consulta
      cancelarNovaConsulta?.()
      cancelarNovaConsulta = null
      if (perdido === null) videoNegado = false
      let ep: { id: string } | null
      try {
        ep = await servicos.palco.episodioAtivo()
      } catch {
        if (minha === consulta) cancelarNovaConsulta = agendar(() => void consultarEpisodio(perdido, tentarDeNovo), REABRIR_CANAIS_MS)
        return
      }
      if (!vivo || encerrado || minha !== consulta) return
      temEpisodio = ep !== null
      if (ep === null) {
        receptor.definirEpisodio(false) // fecha a conexão e limpa o vídeo
        fecharVideo()
        negacoes = 0
        videoNegado = false
        gestos.reavaliar() // sem episódio: desligados na hora, sem consulta
        return
      }
      if (perdido === 'negado') {
        videoNegado = true
        cancelarNovaConsulta = agendar(() => void consultarEpisodio(), esperaDaReabertura(negacoes))
        negacoes += 1
        return
      }
      if (perdido === 'fechado') {
        fecharVideo()
        estudio?.canalPerdido()
        return
      }
      if (!videoDireto) return // nunca haverá conexão: nenhum canal de vídeo à toa
      if (!estudioAberto) return // `estudio` reabrindo: a volta a `conectado` consulta de novo
      abrirVideo()
      receptor.definirEpisodio(true)
      gestos.reavaliar(tentarDeNovo)
    }

    // --- selo (D8): tecla `s`, 5 s, só com a saída parada e o status conhecido ---
    let geracaoDaSaida = 0
    let cancelarSelo: (() => void) | null = null
    let seloAberto = false

    function fecharSelo(): void {
      cancelarSelo?.()
      cancelarSelo = null
      seloAberto = false
      if (vivo) setVista((v) => (v.selo ? { ...v, selo: false } : v))
    }

    async function pedirSelo(): Promise<void> {
      const g = geracaoDaSaida
      const livre = await guarda.livre()
      if (!vivo || encerrado || !livre || g !== geracaoDaSaida) return
      cancelarSelo?.()
      cancelarSelo = agendar(() => {
        cancelarSelo = null
        seloAberto = false
        setVista((v) => ({ ...v, selo: false }))
      }, SELO_VISIVEL_MS)
      seloAberto = true
      setVista((v) => ({ ...v, selo: true }))
    }

    /** Defesa a mais (se um evento de saída do obs-browser faltar): a releitura periódica fecha o selo com a saída no ar ou o status desconhecido. */
    async function conferirSaidaComSelo(): Promise<void> {
      if (!seloAberto) return
      const livre = await guarda.livre()
      if (vivo && !livre) fecharSelo()
    }

    function aoTeclar(ev: KeyboardEvent): void {
      if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return
      if (ev.target instanceof Element && ev.target.closest('input, textarea, select, button') !== null) return
      if (ev.key.toLowerCase() === 's') void pedirSelo()
    }

    // --- fim de tudo (desmontagem, revogação) ---
    function encerrarTudo(): void {
      if (encerrado) return
      encerrado = true
      consulta++
      cancelarNovaConsulta?.()
      gestos.parar() // o worker encerra antes do vídeo
      receptor.parar() // `encerrar` pelo canal ainda ligado (se ligado), conexão fechada, vídeo limpo
      fecharVideo()
      estudio?.parar()
      fecharSelo()
    }

    estudio = acompanharEstudio({
      tipo: 'obs_camera',
      dispositivo,
      servicos,
      presenca: () => ({ tipo: 'obs_camera', dispositivoId: dispositivo.id, versao: 'local' /* trocada pela versão do build em acompanharEstudio (comVersaoDoApp, PLA-007 D7) */, obs: null, video: { ...situacao }, ...gestosNaPresenca(situacaoDosGestos) }),
      marcarRevogado: () => {
        encerrarTudo()
        marcarRevogado()
      },
      agendar,
      aoConectar: () => {
        estudioAberto = true
        void consultarEpisodio()
      },
      aoEpisodioMudar: () => void consultarEpisodio(null, true),
      aoDispositivoMudar: () => {
        if (videoNegado) void consultarEpisodio() // a câmera pode ter sido pareada de novo: reabre já
        gestos.reavaliar(true) // onde reconhecer pode ter mudado (D5)
      },
      aoRevogarOutro: (usuario) => {
        revogados.revogar(usuario)
        receptor.revogarPar(usuario)
        if (videoNegado) void consultarEpisodio() // o repareamento avisa a sessão antiga da câmera: reabre já
      },
      aoFecharCanais: () => {
        estudioAberto = false
        consulta++ // uma consulta em curso não reabre o canal de vídeo
        cancelarNovaConsulta?.()
        cancelarNovaConsulta = null
        fecharVideo()
        gestos.reavaliar() // sem o `estudio`, os gestos param (para o lado seguro) até a reabertura
      },
    })

    const soltarSaida = guarda.aoMudarSaida(() => {
      geracaoDaSaida++
      fecharSelo()
    })
    const soltarReleitura = guarda.aoReler(() => {
      if (vivo) void conferirSaidaComSelo() // depois de a guarda contar a releitura
    })
    // a Fonte escondida para os gestos e a volta recomeça (D11; o CEF real, F18); o `/obs/camera` não tem `aoVoltarAVer`
    const aoMudarVisibilidade = () => gestos.reavaliar()
    window.addEventListener('keydown', aoTeclar)
    document.addEventListener('visibilitychange', aoMudarVisibilidade)

    return () => {
      encerrarTudo()
      vivo = false
      window.removeEventListener('keydown', aoTeclar)
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
      soltarSaida()
      soltarReleitura()
      for (const c of [...cancelamentos]) c()
    }
  }, [dispositivo, servicos, marcarRevogado, guarda])

  return (
    <div className="obs-camera-no-ar">
      {vista.fluxo !== null && <VideoDoFluxo fluxo={vista.fluxo} className="video-da-obs-camera" />}
      {vista.selo && (
        <p className="selo-do-palco" role="status">
          <span>{TEXTO_DA_OBS_CAMERA.pareado(dispositivo.rotulo)}</span>
          <span>{fraseDoSelo(vista.estado)}</span>
          {vista.gestos !== null && <span>{FRASES_DOS_GESTOS[vista.gestos.estado]}</span>}
          {/* PLA-007, D7: a versão só no selo (saída parada, a guarda da rota); nunca na Fonte no ar */}
          <span>{fraseDaVersao(VERSAO_DO_APP)}</span>
        </p>
      )}
    </div>
  )
}
