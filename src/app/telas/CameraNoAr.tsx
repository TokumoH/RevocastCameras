import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { fraseDaVersao } from '../../domains/aovivo/checklist'
import { Revogados } from '../../domains/aovivo/mensagens'
import type { EstadoDoCanal } from '../../domains/aovivo/portas'
import { criarEmissorDeVideo } from '../../domains/captura/emissor'
import type { EstadoDosGestos, RespostaDoGesto, SituacaoDosGestos } from '../../domains/captura/gestos'
import type { CanalDeVideo, FluxoDeVideo } from '../../domains/captura/portas'
import type { EstadoDoVideo, SinalDaCamera, SinalDaObs, SituacaoDoVideo } from '../../domains/captura/sinais'
import { GESTOS, type Gesto } from '../../domains/preparacao/gestos'
import { criarCanalComutavel } from '../canalDeVideoComutavel'
import { REABRIR_CANAIS_MS } from '../canais'
import type { Dependencias } from '../dependencias'
import type { ServicosDoDispositivo } from '../servicos'
import { acompanharEstudio, gestosNaPresenca } from '../useDispositivo'
import type { DispositivoPareado } from '../useDispositivo'
import { acompanharGestos, criarCanalDeGestosComutavel, relogioDosGestos } from '../useGestos'
import { VERSAO_DO_APP } from '../versao'
import { FRASE_SEM_CONEXAO_DIRETA, TEXTO_SEM_TRAVA } from './textosDoVideo'
import { VideoDoFluxo } from './VideoDoFluxo'

/** Depois de um toque, o status (situação, tela ligada, bateria) fica na tela por 3 s (D7, DES-001 §9). */
export const STATUS_VISIVEL_MS = 3000
/** A prévia (a imagem da câmera no próprio celular, para enquadrar) some sozinha em 15 s (D7). */
export const PREVIA_MS = 15_000

/**
 * Frases fixas do `/camera` (D6, D7; DES-001 §10.4, item 3). Nenhuma vem do navegador, do servidor ou do WebRTC, e nenhuma
 * leva dado recebido; a bateria é o único número, lido do aparelho. As duas que a aba Ao vivo também mostra (sem conexão
 * direta e sem a trava de tela) moram em `textosDoVideo.ts` desde o VER-056 (N4): a aba não importa mais esta rota.
 */
export const TEXTO_DA_CAMERA = Object.freeze({
  aguardando_toque: 'Toque para ligar a câmera.',
  aguardando_episodio: 'Câmera desligada: nenhum episódio no ar nem em teste.',
  aguardando_par: 'Procurando o computador do OBS…',
  conectando: 'Conectando ao OBS…',
  conectado: 'Vídeo chegando ao OBS.',
  sem_conexao_direta: FRASE_SEM_CONEXAO_DIRETA,
  sem_permissao: 'Permita o uso da câmera para este site e toque de novo.',
  sem_camera: 'Nenhuma câmera traseira encontrada neste aparelho.',
  inseguro: 'A câmera só funciona pelo endereço https do app.',
  sinal_grande: 'O vídeo deste aparelho gera um sinal grande demais para o canal. Anote o modelo do aparelho e o navegador.',
  /** Navegador sem `RTCPeerConnection` (VER-052; Riscos do VER-051; rodada 1, I2): a câmera não liga; a rota publica a situação. */
  sem_video_direto: 'Este navegador não faz vídeo direto (WebRTC). Abra o link num navegador atualizado.',
  semTrava: TEXTO_SEM_TRAVA,
  bateria: (porcento: number): string => `Bateria: ${porcento}%`,
  previa: 'Prévia',
  esconder: 'Esconder',
  /** Rótulos (leitor de tela) da área de toque do tamanho da tela. */
  ligar: 'Ligar a câmera',
  mostrar: 'Mostrar a situação da câmera',
  /**
   * Situação dos gestos no status do toque (PLA-006, D11, D12): `lento` e `sem_suporte` sugerem reconhecer no computador
   * (DES-001 §4.2); `falhou` lembra que o toque tenta de novo. Fixas: os números de quadros não aparecem aqui.
   */
  gestos: Object.freeze({
    desligados: 'Gestos: desligados',
    outro_aparelho: 'Gestos: reconhecidos no computador',
    aguardando_video: 'Gestos: aguardando a câmera',
    carregando: 'Gestos: carregando o reconhecedor',
    reconhecendo: 'Gestos: reconhecendo',
    lento: 'Gestos: o aparelho não aguenta reconhecer gestos. Escolha reconhecer no computador.',
    sem_suporte: 'Gestos: este aparelho não reconhece gestos. Escolha reconhecer no computador.',
    falhou: 'Gestos: o reconhecedor falhou. Toque para tentar de novo.',
  } satisfies Record<EstadoDosGestos, string>),
  /** O último gesto confirmado (DES-001 §9: "último gesto"): o emoji, há quanto tempo e a resposta da função traduzida. */
  ultimoGesto: (emoji: string, segundos: number, resposta: string): string => `Último gesto: ${emoji} (há ${segundos} s) · ${resposta}`,
  respostaDoGesto: Object.freeze({
    enviado: 'enviado',
    intervalo: 'aguardando o intervalo',
    desligados: 'gestos desligados',
    sem_palco: 'palco ausente',
    limite: 'limite de gestos atingido',
    negado: 'recusado',
    falhou: 'não enviado',
  } satisfies Record<RespostaDoGesto, string>),
})

/** Situações que pedem ação de quem está com o celular: a frase fica na tela, e o toque tenta ligar a câmera de novo. */
const PEDEM_TOQUE: ReadonlySet<EstadoDoVideo> = new Set(['aguardando_toque', 'sem_permissao', 'sem_camera', 'inseguro', 'sinal_grande'])
/** Situações escritas na tela sem toque: as que pedem ação e a do navegador sem WebRTC (que nenhum toque resolve). */
const PERMANENTES: ReadonlySet<EstadoDoVideo> = new Set([...PEDEM_TOQUE, 'sem_video_direto'])
/** Situações de problema (ponto rosa); `conectado` é ciano; o resto (esperas), cinza. */
const PROBLEMAS: ReadonlySet<EstadoDoVideo> = new Set(['sem_conexao_direta', 'sem_permissao', 'sem_camera', 'inseguro', 'sinal_grande', 'sem_video_direto'])

interface Vista extends SituacaoDoVideo {
  /** A câmera tem fluxo ligado (a prévia pode aparecer). */
  temFluxo: boolean
}

const VISTA_INICIAL: Vista = { estado: 'aguardando_toque', telaLigada: null, bateria: null, temFluxo: false }

/** O último gesto confirmado e a resposta da função (PLA-006, D12); `em` no relógio da rota. */
interface UltimoGesto {
  gesto: Gesto
  resposta: RespostaDoGesto
  em: number
}

/** O emoji do gesto, da lista dos 7 (`GESTOS`); nada que venha do servidor. */
function emojiDoGesto(g: Gesto): string {
  return GESTOS.find((x) => x.gesto === g)?.emoji ?? ''
}

/**
 * `/camera` pareado (PLA-005, D5–D7, D10, D13): tela preta com um ponto discreto; o celular é a lente, não a tela.
 * - **Consentimento (D7):** a câmera só liga depois de um toque na área do tamanho da tela; o Wake Lock é pedido no
 *   mesmo toque e de novo ao voltar a ver a página; sem ele, as instruções do DES-001 §10.4 ficam na tela.
 * - **Episódio (D5):** `episodioAtivo()` ao conectar o `estudio`, no `episodio_ativo_mudou` e ao voltar a ver; com
 *   episódio, abre o tópico da própria sessão (`video:<uid>`) por baixo do emissor (`criarCanalComutavel`) e o emissor
 *   liga e oferece; sem episódio, o emissor manda o `encerrar`, fecha a conexão e desliga a câmera, e só depois o canal
 *   fecha. Um `fechado`/`negado` do canal de vídeo consulta o episódio de novo: sem episódio, fica fechado; com episódio,
 *   é o `canalPerdido` do `estudio` (reavalia e reabre em 5 s). Aqui o `negado` com episódio fica assim de propósito
 *   (VER-056, I1): o tópico da câmera só depende dela mesma (a migração da E4 confere a própria câmera, não revogada, e não
 *   o `obs_camera`), então a negação quer dizer que este aparelho foi revogado ou trocado, e a reavaliação leva à tela de
 *   revogado, sem laço. O laço do I1 era só do `/obs/camera`, cujo tópico depende da câmera do par.
 * - **Tela (D7, D10):** nenhuma imagem fora da prévia pedida, que some em 15 s; o toque mostra o status por 3 s; as
 *   situações que pedem ação ficam escritas; nada vem do servidor (frases fixas, texto do React).
 * - **Presença (D13):** `video` com a situação, coalescida pelo `acompanharEstudio` (no máximo a cada 10 s).
 * - **Revogação:** a própria → desliga tudo antes da tela de revogado; a do par → o emissor fecha a conexão com ele, e
 *   os sinais dele são descartados por 15 min (`Revogados`).
 * - **Saída:** desmontar e `pagehide` desligam tudo (com o `encerrar`); a página restaurada do cache de navegação
 *   (`pageshow` com `persisted`) recomeça do zero e pede o toque de novo.
 * - **Gestos (PLA-006, D5, D8, D10–D12; Tarefa 8):** o `acompanharGestos` reconhece sobre o **mesmo** fluxo da câmera
 *   (`fluxoDaPrevia`, nenhum segundo `getUserMedia`), só com a câmera ligada pelo toque, episódio, o `estudio` aberto e a
 *   página visível; o `<video>` que lê os quadros fica fora do DOM. O tópico `gestos:<uid>` abre e fecha junto com o de
 *   vídeo (a mesma regra do banco) e a queda dele é tratada como a do vídeo. A situação é relida no banco a cada
 *   `gestos_mudaram`, `episodio_ativo_mudou`, `dispositivo_mudou`, volta a `conectado`, volta a ver, toque e câmera ligada
 *   ou desligada; a página escondida para na hora. A presença leva `gestos` (`gestosNaPresenca`); o toque mostra, por 3 s,
 *   a situação **do momento do toque** (o toque também tenta de novo, D11) e o último gesto com a resposta da função.
 */
export function CameraNoAr({
  dispositivo,
  servicos,
  marcarRevogado,
  aoVoltarAVer,
  agora,
}: {
  dispositivo: DispositivoPareado
  servicos: ServicosDoDispositivo
  marcarRevogado(): void
  aoVoltarAVer: Dependencias['aoVoltarAVer']
  agora?: () => number
}): ReactNode {
  const [vista, setVista] = useState<Vista>(VISTA_INICIAL)
  const [statusVisivel, setStatusVisivel] = useState(false)
  const [previa, setPrevia] = useState<FluxoDeVideo | null>(null)
  const [geracao, setGeracao] = useState(0)
  /** A situação dos gestos no momento do toque (fica a mesma nos 3 s do status). */
  const [gestosNoToque, setGestosNoToque] = useState<SituacaoDosGestos | null>(null)
  const [ultimoGesto, setUltimoGesto] = useState<UltimoGesto | null>(null)
  /** O instante do toque, no relógio da rota (o "há N s" do último gesto). */
  const [instanteDoToque, setInstanteDoToque] = useState(0)
  const controle = useRef<{ tocar(): void; abrirPrevia(): void; esconderPrevia(): void } | null>(null)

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

    const relogio = agora ?? (() => Date.now())
    const revogados = new Revogados(relogio)
    const camera = servicos.aparelho.camera()
    const tela = servicos.aparelho.tela()
    const videoDireto = servicos.aparelho.videoDireto()
    const comutavel = criarCanalComutavel<SinalDaCamera, SinalDaObs>()
    // sem WebRTC, a situação fica em `sem_video_direto` para sempre (a tela e a presença mostram a causa; rodada 1, I2)
    const situacao: SituacaoDoVideo = { estado: videoDireto ? 'aguardando_toque' : 'sem_video_direto', telaLigada: null, bateria: null }
    let estudio: ReturnType<typeof acompanharEstudio> | null = null
    /** O `estudio` conectou e não caiu desde então: o canal de vídeo só abre com ele (a reabertura consulta de novo). */
    let estudioAberto = false
    let toqueDado = false
    /** O último `episodioAtivo()` respondeu com episódio (os gestos só reconhecem com ele e com o `estudio` aberto). */
    let temEpisodio = false
    /** A câmera tinha fluxo na última publicação (ligar ou desligar a câmera relê a situação dos gestos). */
    let tinhaFluxo = false
    let situacaoDosGestos: SituacaoDosGestos | null = null

    setVista({ ...VISTA_INICIAL, estado: situacao.estado })
    setStatusVisivel(false)
    setPrevia(null)
    setGestosNoToque(null)
    setUltimoGesto(null)

    // --- gestos (PLA-006, Tarefa 8): o tópico de gestos é ligado por baixo, junto com o de vídeo ---
    const canalDosGestos = criarCanalDeGestosComutavel()
    const gestos = acompanharGestos({
      canal: canalDosGestos.canal,
      repo: servicos.gestos,
      reconhecedores: servicos.reconhecedores,
      fonte: () => {
        const fluxo = camera.fluxoDaPrevia() // o fluxo já ligado pelo toque: nenhum `getUserMedia` novo (D7 do PLA-005)
        return fluxo === null ? null : servicos.quadros(fluxo)
      },
      condicoes: () => ({
        episodio: temEpisodio && estudioAberto,
        video: camera.fluxoDaPrevia() !== null,
        visivel: document.visibilityState !== 'hidden',
      }),
      agora: relogioDosGestos, // monotônico (VER-067, N1); o `relogio` de parede fica para o "há N s" e os revogados
      agendar,
      novoId: () => crypto.randomUUID(),
      aoMudarSituacao: (s) => {
        situacaoDosGestos = s
        estudio?.atualizarPresenca()
      },
      aoGesto: (g) => {
        // o `em` vem no relógio do laço: o "há N s" é medido no de parede, então o instante é levado para ele
        if (vivo) setUltimoGesto({ gesto: g.gesto, resposta: g.resposta, em: relogio() - Math.max(0, relogioDosGestos() - g.em) })
      },
    })

    /** Leva a situação à tela e à presença (que só remarca o que mudou, no máximo a cada 10 s). */
    function publicar(): void {
      if (!vivo) return
      const fluxo = camera.fluxoDaPrevia()
      setVista({ ...situacao, temFluxo: fluxo !== null })
      // a prévia acompanha o fluxo: some com a câmera desligada
      setPrevia((p) => (p === null ? null : fluxo))
      estudio?.atualizarPresenca()
      if ((fluxo !== null) !== tinhaFluxo) {
        tinhaFluxo = fluxo !== null
        gestos.reavaliar() // câmera ligada ou desligada
      }
    }

    const emissor = criarEmissorDeVideo({
      canal: comutavel.canal,
      conexoes: servicos.conexoes,
      camera,
      revogado: (u) => revogados.contem(u),
      novaSessao: () => crypto.randomUUID(),
      agendar,
      aoMudarSituacao: (e) => {
        if (!videoDireto) return // o emissor nunca liga sem WebRTC; a causa fica na situação
        situacao.estado = e
        publicar()
      },
    })

    // --- canal de vídeo (D5): só com episódio ativo ---
    let videoAberto: CanalDeVideo<SinalDaCamera, SinalDaObs> | null = null
    let soltarVideo: (() => void) | null = null
    let consulta = 0
    let cancelarNovaConsulta: (() => void) | null = null

    function abrirVideo(): void {
      if (videoAberto !== null || encerrado) return
      const canais = servicos.canais(dispositivo.usuarioId)
      const c = canais.videoDaCamera()
      const g = canais.gestos() // a mesma regra do banco que o de vídeo: abre, cai e fecha junto com ele
      videoAberto = c
      comutavel.ligar(c)
      canalDosGestos.ligar(g)
      const aoMudar = (e: EstadoDoCanal) => {
        if (!vivo || videoAberto !== c) return
        if (e === 'fechado' || e === 'negado') void consultarEpisodio(true)
      }
      const soltar = [c.aoMudarEstado(aoMudar), g.aoMudarEstado(aoMudar)]
      soltarVideo = () => {
        for (const f of soltar) f()
      }
    }

    /** Fecha o canal de vídeo **depois** de o emissor ter mandado o que precisava (o `encerrar`), e o de gestos junto. */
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
     * `perdido`: o canal de vídeo (ou o de gestos) caiu (`fechado`/`negado`); com episódio, é perda de canal como a do
     * `estudio`. `tentarDeNovo`: o episódio mudou (evento novo para os gestos parados, D11).
     */
    async function consultarEpisodio(perdido = false, tentarDeNovo = false): Promise<void> {
      const minha = ++consulta
      cancelarNovaConsulta?.()
      cancelarNovaConsulta = null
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
        emissor.definirEpisodio(false) // o `encerrar` sai pelo canal ainda ligado
        fecharVideo()
        gestos.reavaliar() // sem episódio: desligados na hora, sem consulta
        return
      }
      if (perdido) {
        fecharVideo()
        estudio?.canalPerdido()
        return
      }
      if (!videoDireto) return // nunca haverá oferta: nenhum canal de vídeo à toa (rodada 1, N2)
      if (!estudioAberto) return // `estudio` reabrindo (ou o dispositivo em reavaliação): a volta a `conectado` consulta de novo
      abrirVideo()
      emissor.definirEpisodio(true)
      gestos.reavaliar(tentarDeNovo)
    }

    // --- tela ligada e bateria ---
    async function travar(): Promise<void> {
      let r: 'travada' | 'sem_trava'
      try {
        r = await tela.travar()
      } catch {
        r = 'sem_trava'
      }
      if (encerrado) return
      situacao.telaLigada = r
      publicar()
    }

    async function lerBateria(): Promise<void> {
      let b: number | null
      try {
        b = await servicos.aparelho.bateria()
      } catch {
        b = null
      }
      if (encerrado) return
      situacao.bateria = b
      publicar()
    }

    // --- fim de tudo (desmontagem, `pagehide`, revogação) ---
    function encerrarTudo(): void {
      if (encerrado) return
      encerrado = true
      consulta++
      cancelarNovaConsulta?.()
      gestos.parar() // o worker encerra antes da câmera
      emissor.parar() // `encerrar` pelo canal ainda ligado, conexão fechada, câmera desligada
      fecharVideo()
      estudio?.parar()
      tela.soltar()
      setStatusVisivel(false)
      setPrevia(null)
    }

    estudio = acompanharEstudio({
      tipo: 'camera',
      dispositivo,
      servicos,
      presenca: () => ({ tipo: 'camera', dispositivoId: dispositivo.id, versao: 'local' /* trocada pela versão do build em acompanharEstudio (comVersaoDoApp, PLA-007 D7) */, obs: null, video: { ...situacao }, ...gestosNaPresenca(situacaoDosGestos) }),
      marcarRevogado: () => {
        encerrarTudo()
        marcarRevogado()
      },
      agendar,
      aoConectar: () => {
        estudioAberto = true
        void consultarEpisodio()
      },
      aoEpisodioMudar: () => void consultarEpisodio(false, true),
      aoDispositivoMudar: () => gestos.reavaliar(true), // onde reconhecer pode ter mudado (D5)
      aoRevogarOutro: (usuario) => {
        revogados.revogar(usuario)
        emissor.revogarPar(usuario)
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

    // --- toque, status e prévia ---
    let cancelarStatus: (() => void) | null = null
    let cancelarPrevia: (() => void) | null = null

    controle.current = {
      tocar() {
        if (encerrado) return
        cancelarStatus?.()
        setStatusVisivel(true)
        setGestosNoToque(situacaoDosGestos)
        setInstanteDoToque(relogio())
        cancelarStatus = agendar(() => {
          cancelarStatus = null
          setStatusVisivel(false)
        }, STATUS_VISIVEL_MS)
        void lerBateria()
        if (!videoDireto) return
        toqueDado = true
        if (situacao.telaLigada !== 'travada') void travar()
        if (PEDEM_TOQUE.has(situacao.estado)) void emissor.ligarPeloToque().then(publicar)
        else publicar()
        gestos.reavaliar(true) // o toque é evento novo para os gestos parados (D11)
      },
      abrirPrevia() {
        const fluxo = camera.fluxoDaPrevia()
        if (encerrado || fluxo === null) return
        setPrevia(fluxo)
        cancelarPrevia?.()
        cancelarPrevia = agendar(() => {
          cancelarPrevia = null
          setPrevia(null)
        }, PREVIA_MS)
      },
      esconderPrevia() {
        cancelarPrevia?.()
        cancelarPrevia = null
        setPrevia(null)
      },
    }

    const soltarVolta = aoVoltarAVer(() => {
      if (!vivo || encerrado) return
      if (toqueDado) void travar() // o navegador solta o Wake Lock com a página escondida (F7)
      emissor.voltarAVer()
      void consultarEpisodio()
    })
    const aoEsconder = () => encerrarTudo()
    const aoMostrar = (ev: Event) => {
      if ((ev as PageTransitionEvent).persisted && encerrado) setGeracao((g) => g + 1)
    }
    // a página escondida para os gestos na hora (D11); a volta passa pelo `aoVoltarAVer` (que consulta o episódio)
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'hidden') gestos.reavaliar()
    }
    window.addEventListener('pagehide', aoEsconder)
    window.addEventListener('pageshow', aoMostrar)
    document.addEventListener('visibilitychange', aoMudarVisibilidade)

    return () => {
      encerrarTudo()
      vivo = false
      controle.current = null
      soltarVolta()
      window.removeEventListener('pagehide', aoEsconder)
      window.removeEventListener('pageshow', aoMostrar)
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
      for (const c of [...cancelamentos]) c()
    }
  }, [dispositivo, servicos, marcarRevogado, aoVoltarAVer, agora, geracao])

  const frase = TEXTO_DA_CAMERA[vista.estado]
  const pedeToque = PEDEM_TOQUE.has(vista.estado)
  const cor = PROBLEMAS.has(vista.estado) ? 'rosa' : vista.estado === 'conectado' ? 'ciano' : 'cinza'
  const fraseVisivel = PERMANENTES.has(vista.estado) || statusVisivel || previa !== null
  const comStatus = statusVisivel || previa !== null
  // gestos no status: a situação do toque, menos `desligados` sem gesto nenhum (a tela preta fica como na E4)
  const comGestos = comStatus && gestosNoToque !== null && (gestosNoToque.estado !== 'desligados' || ultimoGesto !== null)

  return (
    <main className="tela-preta">
      <button
        type="button"
        className="toque-da-camera"
        aria-label={pedeToque ? TEXTO_DA_CAMERA.ligar : TEXTO_DA_CAMERA.mostrar}
        onClick={() => controle.current?.tocar()}
      />
      {/* a coluna rola quando não cabe (celular deitado com as barras do navegador) e, por isso, fica por cima da área de
          toque: o toque nela, fora dos botões, vale como toque na tela (VER-052, rodada 2, R2-N1); o botão de baixo segue
          para o teclado e o leitor de tela */}
      <div
        className="camera-no-ar"
        onClick={(ev) => {
          if (!(ev.target instanceof Element && ev.target.closest('button') !== null)) controle.current?.tocar()
        }}
      >
        <span className={`ponto-da-camera ponto-da-camera--${cor}`} role="img" aria-label={frase} />
        {fraseVisivel && (
          <p className="status-da-camera" role="status">
            {frase}
          </p>
        )}
        {comStatus && vista.bateria !== null && <p className="status-da-camera">{TEXTO_DA_CAMERA.bateria(Math.round(vista.bateria * 100))}</p>}
        {comGestos && <p className="status-dos-gestos">{TEXTO_DA_CAMERA.gestos[gestosNoToque.estado]}</p>}
        {comStatus && ultimoGesto !== null && (
          <p className="status-dos-gestos">
            {TEXTO_DA_CAMERA.ultimoGesto(
              emojiDoGesto(ultimoGesto.gesto),
              Math.max(0, Math.round((instanteDoToque - ultimoGesto.em) / 1000)),
              TEXTO_DA_CAMERA.respostaDoGesto[ultimoGesto.resposta],
            )}
          </p>
        )}
        {vista.telaLigada === 'sem_trava' && previa === null && (
          <div className="status-da-camera status-da-camera--instrucoes">
            <p>{TEXTO_DA_CAMERA.semTrava.titulo}</p>
            <p>{TEXTO_DA_CAMERA.semTrava.iphone}</p>
            <p>{TEXTO_DA_CAMERA.semTrava.android}</p>
          </div>
        )}
        {previa !== null ? (
          <>
            <VideoDoFluxo fluxo={previa} className="previa-da-camera" />
            <button type="button" className="botao-da-camera" onClick={() => controle.current?.esconderPrevia()}>
              {TEXTO_DA_CAMERA.esconder}
            </button>
          </>
        ) : (
          statusVisivel &&
          vista.temFluxo && (
            <button type="button" className="botao-da-camera" onClick={() => controle.current?.abrirPrevia()}>
              {TEXTO_DA_CAMERA.previa}
            </button>
          )
        )}
        {/* PLA-007, D7: a versão do app com o status do toque (3 s) e com a prévia, nunca sozinha na tela preta */}
        {comStatus && <p className="status-da-camera">{fraseDaVersao(VERSAO_DO_APP)}</p>}
      </div>
    </main>
  )
}
