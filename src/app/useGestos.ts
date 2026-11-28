import type { EstadoDoCanal } from '../domains/aovivo/portas'
import type { RespostaDoGesto, SituacaoDosGestos } from '../domains/captura/gestos'
import type { CanalDeGestos, FabricaDeReconhecedores, FonteDeQuadros, RepositorioDosGestos } from '../domains/captura/portas'
import { criarReconhecimento } from '../domains/captura/reconhecimento'
import type { Gesto } from '../domains/preparacao/gestos'

/** O que uma rota de dispositivo dá ao reconhecimento dos gestos (PLA-006, Tarefa 8). */
export interface DependenciasDosGestos {
  /** O canal de gestos da rota (o comutável abaixo: a rota liga o real só com episódio, junto com o de vídeo). */
  canal: CanalDeGestos
  repo: RepositorioDosGestos
  reconhecedores: FabricaDeReconhecedores
  /** Os quadros do vídeo que a rota já tem (a faixa da câmera; o vídeo recebido no OBS); `null` = sem vídeo agora. */
  fonte: () => FonteDeQuadros | null
  /** O que a rota sabe agora (lido a cada reavaliação): episódio ativo, vídeo disponível e página visível. */
  condicoes: () => { episodio: boolean; video: boolean; visivel: boolean }
  /** O relógio do laço: o monotônico `relogioDosGestos` nas duas rotas (VER-067, N1), nunca o de parede. */
  agora(): number
  agendar(f: () => void, ms: number): () => void
  novoId(): string
  aoMudarSituacao(s: SituacaoDosGestos): void
  aoGesto(g: { gesto: Gesto; resposta: RespostaDoGesto; em: number }): void
}

/**
 * O relógio do laço dos gestos nas rotas (VER-067, N1): `performance.now()`, monotônico. O mesmo instante vai ao
 * confirmador (segurar 1 s, intervalo 3 s) e ao `recognizeForVideo`, que exige tempos crescentes (F8); um ajuste do
 * relógio de parede (NTP, rede do celular) não pode travar nenhum dos dois. Hora de exibição e `Revogados` continuam no
 * relógio de parede da rota.
 */
export function relogioDosGestos(): number {
  return performance.now()
}

/** O banco sem resposta (ou sem episódio): gestos desligados, ninguém reconhece. */
const DESLIGADOS = Object.freeze({ ligados: false, reconhecerAqui: false })

/**
 * A resposta de `situacao()` lida com defesa (VER-065, rodada 1, N4): fora da forma (`null`, outro tipo, um getter que
 * lança) vale desligados, sem lançar dentro do `then` (o que deixaria a consulta "em curso" para sempre). O adaptador
 * real não devolve isso; a proteção é a mesma do `situacao()` que lança de forma síncrona.
 */
function lerSituacao(s: unknown): { ligados: boolean; reconhecerAqui: boolean } {
  try {
    if (typeof s !== 'object' || s === null) return DESLIGADOS
    const o = s as { ligados?: unknown; reconhecerAqui?: unknown }
    return { ligados: o.ligados === true, reconhecerAqui: o.reconhecerAqui === true }
  } catch {
    return DESLIGADOS
  }
}

/**
 * Composição do reconhecimento numa rota de dispositivo (PLA-006, D5, D11; fabricação pura da camada `app`), uma por rota:
 * junta o laço do domínio (`criarReconhecimento`), a situação do banco (`situacao_dos_gestos()`) e o que a rota sabe.
 *
 * - `reavaliar(tentarDeNovo?)` consulta `repo.situacao()` **uma por vez**: o que chegar com uma consulta em curso espera
 *   ela voltar, a resposta antiga é descartada e sai **uma** consulta nova (a resposta mais nova vence). A rota a chama
 *   no `episodio_ativo_mudou`, no `dispositivo_mudou`, na volta a `conectado`, ao voltar a ver a página, com a câmera ligada
 *   ou desligada e com o vídeo entrando em `conectado` ou saindo dele; o canal de gestos conectado e o `gestos_mudaram`
 *   chegam por aqui mesmo (pelo `canal`).
 * - `tentarDeNovo` (o `gestos_mudaram`, e na rota o toque, o `dispositivo_mudou` e o episódio novo) solta `lento`,
 *   `sem_suporte` e `falhou` (D11: nunca sozinho; voltar a ver ou a câmera não contam).
 * - Sem episódio, nenhuma consulta (a função diria `ligados: false`): desligados na hora, e a consulta em curso não vale.
 * - Vídeo fora ou página escondida param **na hora**, sem esperar o banco; a consulta só confirma a situação.
 * - `situacao()` que rejeita → desligados (para o lado seguro), sem tentar de novo sozinha: o próximo evento consulta.
 * - Gesto com resposta `negado` ou `desligados`: o laço já parou (revisão 1, N3; revisão 2, N14) e aqui sai uma consulta nova.
 * - `parar()` fecha o worker e solta o canal; respostas atrasadas são ignoradas. O canal é da rota (ela o fecha).
 */
export function acompanharGestos(d: DependenciasDosGestos): { reavaliar(tentarDeNovo?: boolean): void; parar(): void } {
  let parado = false
  let banco: { ligados: boolean; reconhecerAqui: boolean } = DESLIGADOS
  /** Cada reavaliação conta; a resposta de uma consulta só vale se nenhuma reavaliação local veio depois dela. */
  let geracao = 0
  let emCurso = false
  let pendente = false
  let tentar = false

  const reconhecimento = criarReconhecimento({
    fabrica: d.reconhecedores,
    fonte: d.fonte,
    repo: d.repo,
    novoId: d.novoId,
    agora: d.agora,
    agendar: d.agendar,
    aoMudarSituacao: (s) => {
      if (!parado) d.aoMudarSituacao(s)
    },
    aoGesto: (g) => {
      if (parado) return
      d.aoGesto(g)
      if (g.resposta === 'negado' || g.resposta === 'desligados') reavaliar()
    },
  })

  function aplicar(tentarAgora: boolean): void {
    const c = d.condicoes()
    reconhecimento.definir({ ligados: banco.ligados, reconhecerAqui: banco.reconhecerAqui, episodio: c.episodio, video: c.video, visivel: c.visivel })
    if (tentarAgora) reconhecimento.tentarDeNovo()
  }

  function consultar(): void {
    emCurso = true
    pendente = false
    const minha = geracao
    const tentarEsta = tentar
    tentar = false
    let pedido: Promise<{ ligados: boolean; reconhecerAqui: boolean }>
    try {
      pedido = d.repo.situacao()
    } catch {
      pedido = Promise.reject(new Error('situacao lançou'))
    }
    void pedido
      .then(
        (s) => lerSituacao(s),
        () => DESLIGADOS,
      )
      .then((s) => {
        emCurso = false
        if (parado) return
        if (pendente) {
          // chegou outra reavaliação: esta resposta é velha; sai uma consulta nova (que leva o "tentar de novo" das duas)
          tentar = tentar || tentarEsta
          consultar()
          return
        }
        // sem episódio depois dela: a reavaliação local já valeu (defesa extra: as condições são lidas ao vivo no `aplicar`,
        // e a função diria `ligados: false`; VER-065, rodada 1, N5)
        if (minha !== geracao) return
        banco = s
        aplicar(tentarEsta)
      })
  }

  function reavaliar(tentarDeNovo = false): void {
    if (parado) return
    geracao += 1
    if (tentarDeNovo) tentar = true
    const c = d.condicoes()
    if (!c.episodio) {
      banco = DESLIGADOS
      tentar = false
      pendente = false // defesa extra (N5): a resposta em curso já é descartada pela geração
      aplicar(false)
      return
    }
    if (!c.video || !c.visivel) aplicar(false) // para já; a consulta confirma
    if (emCurso) {
      pendente = true
      return
    }
    consultar()
  }

  const soltar = [
    d.canal.aoAviso(() => reavaliar(true)),
    d.canal.aoMudarEstado((e: EstadoDoCanal) => {
      if (e === 'conectado') reavaliar()
    }),
  ]

  return {
    reavaliar,
    parar() {
      if (parado) return
      parado = true
      for (const s of soltar) s()
      reconhecimento.parar()
    },
  }
}

/**
 * Canal de gestos que a rota liga e desliga por baixo do `acompanharGestos`, que vive a rota inteira (como o
 * `criarCanalComutavel` do vídeo, PLA-005, D5): a rota abre o real (`gestos:<seu uid>`) junto com o de vídeo, só com
 * episódio ativo (o banco autoriza os dois pela mesma regra), e o fecha com ele.
 * - `ligar(real)`: repassa o aviso e os estados do real (o estado atual chega pelo próprio adaptador); ligar outro fecha o anterior;
 * - `desligar()`: para de repassar e devolve o real **sem fechá-lo** (a rota fecha); nenhum estado é inventado;
 * - `canal.fechar()` desliga e fecha o real.
 */
export function criarCanalDeGestosComutavel(): { canal: CanalDeGestos; ligar(real: CanalDeGestos): void; desligar(): CanalDeGestos | null } {
  const ouvintesDoAviso = new Set<() => void>()
  const ouvintesDoEstado = new Set<(e: EstadoDoCanal) => void>()
  let real: CanalDeGestos | null = null
  let soltar: (() => void)[] = []

  function desligar(): CanalDeGestos | null {
    const r = real
    if (r === null) return null
    real = null
    for (const s of soltar) s()
    soltar = []
    return r
  }

  return {
    canal: {
      aoAviso(f) {
        ouvintesDoAviso.add(f)
        return () => {
          ouvintesDoAviso.delete(f)
        }
      },
      aoMudarEstado(f) {
        ouvintesDoEstado.add(f)
        return () => {
          ouvintesDoEstado.delete(f)
        }
      },
      async fechar() {
        await desligar()?.fechar()
      },
    },
    ligar(r) {
      if (real === r) return
      void desligar()
        ?.fechar()
        .catch(() => {})
      real = r
      soltar = [
        r.aoAviso(() => {
          if (real === r) for (const f of [...ouvintesDoAviso]) f()
        }),
        r.aoMudarEstado((e) => {
          if (real === r) for (const f of [...ouvintesDoEstado]) f(e)
        }),
      ]
    },
    desligar,
  }
}
