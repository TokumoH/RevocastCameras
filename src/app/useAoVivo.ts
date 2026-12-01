import { useCallback, useEffect, useRef, useState } from 'react'
import type { Papel } from '../domains/acesso/papeis'
import type { UsuarioDaSessao } from '../domains/acesso/sessao'
import type { ListasDoAoVivo } from '../domains/aovivo/comandos'
import { CONSULTA_DO_PROJETO_MS, type Versao } from '../domains/aovivo/checklist'
import { Revogados } from '../domains/aovivo/mensagens'
import type { Comando, EstadoNoAr, PedidoDeComando } from '../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../domains/aovivo/portas'
import type { CanalDoControle, CanalDoEstado, CanalDoEstudio, EstadoDoCanal, FabricaDeCanais, RepositorioDoAoVivo, RespostaDoEnvio } from '../domains/aovivo/portas'
import { ErroDePreparacao } from '../domains/preparacao/portas'
import type { ServicosDePreparacao } from '../domains/preparacao/portas'
import type { Dependencias } from './dependencias'
import { ESPERA_MAXIMA_DA_REABERTURA_MS, esperaDaReabertura } from './canais'
import { useCanalReaberto, useEstudio, useUmaReavaliacaoPorPerda } from './useEstudio'

/** Numa sequência de leituras negadas (ou com sessão vencida) seguidas, no máximo 3 `reavaliar()`; depois só a frase de falha e as novas tentativas. */
export const REAVALIACOES_DA_LEITURA = 3
/** A nova consulta depois de uma falha espera 5 s, 10 s, 20 s… até este teto (1 min). */
export const ESPERA_MAXIMA_DA_CONSULTA_MS = ESPERA_MAXIMA_DA_REABERTURA_MS

/** Quantos pedidos desta tela ficam lembrados para dizer o alvo do "Último" ("🎵 aplauso ✓"). */
const PEDIDOS_LEMBRADOS = 50

/** O episódio ativo como a tela o mostra: o de `episodio_ativo()` e o título da lista de episódios. */
export interface EpisodioDoAoVivo {
  id: string
  modo: 'ao_vivo' | 'teste'
  titulo: string
}

export interface AoVivo {
  /** `false` até a primeira consulta do episódio ativo responder (a tela não diz "nenhum episódio" antes). */
  carregado: boolean
  /** A última consulta falhou (rede); a tela avisa e uma nova consulta sai em 5 s. */
  falhaAoCarregar: boolean
  episodio: EpisodioDoAoVivo | null
  /** O último estado publicado pelo palco **deste** episódio (validado no adaptador; outro episódio é ignorado). */
  estadoNoAr: EstadoNoAr | null
  /** Pior estado entre `estudio`, o `:controle` e o `:estado` do episódio (sem episódio, só o de `estudio`; VER-047). */
  canal: EstadoDoCanal
  /** Um `obs_palco` na presença de `estudio` (D14). */
  palcoPresente: boolean
  listas: ListasDoAoVivo
  estudio: CanalDoEstudio | null
  /** O pedido desta tela que gerou o `ultimo` do estado no ar, se foi daqui. */
  pedidoDoUltimo: PedidoDeComando | null
  /**
   * Os comandos podem sair: canal `conectado` **e** a última consulta do episódio ativo deu certo. Depois de
   * uma falha, o episódio na tela pode ser o anterior (outro painel trocou e a consulta caiu), e um toque iria
   * ao `:controle` errado (Tarefa 9, rodada 2). A regra é a mesma no `/controle` e na aba Ao vivo.
   */
  podeComandar: boolean
  /** Envia com `id` de `crypto.randomUUID()`; nada é reenviado sozinho (D15); sem `podeComandar`, `falhou`. */
  enviar(c: PedidoDeComando): Promise<RespostaDoEnvio>
  /** Consulta o episódio ativo de novo agora (a aba Ao vivo, depois de mudar o episódio; Tarefa 9). */
  recarregar(): Promise<void>
  /** O interruptor dos gestos do estado no ar deste episódio (PLA-006, D7); `null` sem estado no ar. */
  gestosLigados: boolean | null
  /** Uma chamada de `definir_gestos_ligados` desta tela está em curso. */
  mudandoGestos: boolean
  /**
   * `definir_gestos_ligados(episodio, ligado)` (D4): resolve quando o banco aceita (a confirmação vem pelo estado no ar,
   * que o `PainelDeComandos` espera); rejeita com o erro da porta. Sem episódio → `estado_invalido`, sem chamar o banco.
   * `negado` ou sessão vencida → `reavaliar()` (como as leituras do ao vivo).
   */
  mudarGestos(ligado: boolean): Promise<void>
  /**
   * Instante (`Date.now()`) da última resposta com sucesso de uma consulta da aba (PLA-007, D8, D15): a `consultar()`, a
   * sonda do projeto e a leitura do registro (`marcarResposta`). `null` antes da primeira. Fonte do item "Projeto do
   * Supabase acordado".
   */
  ultimaRespostaEm: number | null
  /** Renova o frescor sem consultar: só para uma leitura que **respondeu** (o `aoResponder` do `RegistroDeAcoes`; D15). */
  marcarResposta(): void
  /** "Conferir agora" (D15; revisão 3, R2-N1): a mesma sonda, na hora; com uma sonda pendente, reaproveita a pendente. */
  conferirProjeto(): void
  /**
   * A `versao` do último estado do palco **deste** episódio que chegou pelo `:estado` (PLA-007, D7; revisão 3, R2-N2), lida
   * pela alça `aoVersaoDoEstado` (inclusive a de um estado que o leitor estrito recusou); `null` sem nenhum e zerada na
   * troca de episódio, como o `estadoNoAr`. A de um remetente revogado não entra (VER-078, I1).
   */
  versaoDoPalco: Versao | null
}

/** Sem episódio: listas vazias (nunca alteradas; cada carga troca o objeto inteiro). */
const LISTAS_VAZIAS: ListasDoAoVivo = { cenas: [], sons: [], avisos: [] }

/** Ordem de gravidade: perda do canal (`fechado`/`negado`) > `reconectando` > `conectando` > `conectado`. */
const GRAVIDADE: Readonly<Record<EstadoDoCanal, number>> = { conectado: 0, conectando: 1, reconectando: 2, fechado: 3, negado: 3 }

function pior(a: EstadoDoCanal, b: EstadoDoCanal): EstadoDoCanal {
  return GRAVIDADE[b] > GRAVIDADE[a] ? b : a
}

/** Acesso negado ou sessão vencida numa leitura → reavaliar o acesso (como as abas do painel). */
function pedeReavaliacao(erro: unknown): boolean {
  return (erro instanceof ErroDoAoVivo || erro instanceof ErroDePreparacao) && (erro.motivo === 'negado' || erro.motivo === 'sessao_expirada')
}

interface Carga {
  carregado: boolean
  falhou: boolean
  episodio: EpisodioDoAoVivo | null
  listas: ListasDoAoVivo
}

/**
 * O ao vivo de uma tela de membro (`/controle`; na Tarefa 9, a aba Ao vivo), sobre o cliente de membro
 * (D5, D9, D14, D15, N3):
 * - consulta `episodio_ativo()` ao montar, no aviso `episodio_ativo_mudou` de `estudio`, a cada volta do
 *   `estudio` a `conectado` e a cada volta à aba (`aoVoltarAVer`, Safari do iPhone); com episódio, lê o
 *   título, as cenas, os sons e os avisos dele; falha → avisa e tenta de novo (5 s, dobrando até 1 min);
 *   acesso negado ou sessão vencida → `reavaliar()`, no máximo 3 vezes seguidas (a guarda decide; se ela
 *   mantém a pessoa e a leitura continua negada, a tela não reavalia sem fim); um sucesso zera as contagens;
 * - `estudio` de fora (opcional): quem já tem o `estudio` (o painel, Tarefas 8 e 9) o passa, e o hook não
 *   abre outra alça nem cuida da perda dele (a presença e o `reavaliar()` do `estudio` são de quem o abriu);
 * - `estudio` por `useEstudio` (presença `{ tipo: 'membro', papel }`), o `:controle` do episódio (os comandos)
 *   e o `:estado` (o estado no ar, que só o palco publica; VER-047) por `useCanalReaberto`; a presença no
 *   `:controle` é marcada quando o `:estado` está conectado (a entrada faz o palco republicar, e o estado
 *   chega ao canal já aberto); trocar de episódio fecha os dois tópicos antigos e abre os novos;
 *   `fechado`/`negado` em qualquer um → um `reavaliar()` só (todos juntos, numa renovação de token,
 *   contam uma vez) e reabertura em 5 s se a tela continuar montada;
 * - `revogacao` do próprio `usuario.id` → `reavaliar()` (D5); de outro, o `estado` publicado por esse remetente
 *   passa a ser descartado por 15 min (`Revogados`, como no palco; D5, VER-046 N3), com ou sem `estudio` de fora.
 *   Com o `estudio` de fora, quem reavalia na revogação própria é quem o abriu (o painel, Tarefa 9, rodada 1): o
 *   hook não reavalia, para sair um `reavaliar()` só;
 * - `enviar`: duas respostas `sem_resposta` seguidas com o canal `conectado` → `reavaliar()` (um envio sem
 *   permissão volta como `timed out`, igual a rede ruim, N3); um `ok`, a troca de episódio e a volta do
 *   canal a `conectado` depois de uma queda zeram a contagem (a contagem é de respostas seguidas no mesmo
 *   canal e no mesmo episódio);
 * - trocar de episódio limpa o estado no ar (o do episódio anterior não volta a aparecer);
 * - `recarregar()`: quem mudou o episódio nesta tela (a aba Ao vivo, Tarefa 9) consulta na hora, sem
 *   depender do aviso em `estudio` (que não volta à alça que o enviou, nem sai com o canal fora);
 * - desde a E5 (PLA-006, D4, D7): `gestosLigados` é o do estado no ar deste episódio (nunca o do toque) e `mudarGestos`
 *   chama `definir_gestos_ligados` para o episódio da tela, com `mudandoGestos` enquanto a chamada dura; a espera pela
 *   confirmação (o estado no ar com o valor pedido) e as frases ficam no `PainelDeComandos`.
 */
export function useAoVivo(d: {
  repo: RepositorioDoAoVivo
  preparacao: ServicosDePreparacao
  canais: FabricaDeCanais
  usuario: UsuarioDaSessao
  papel: Papel
  reavaliar: () => void
  aoVoltarAVer: Dependencias['aoVoltarAVer']
  /** O `estudio` de quem já o abriu (o `useEstudio` do painel); sem ele, o hook abre o próprio. */
  estudio?: { estudio: CanalDoEstudio | null; estado: EstadoDoCanal }
  /**
   * A janela de perda de quem abriu o `estudio` (`useUmaReavaliacaoPorPerda` do painel): a perda do
   * `:controle` deste hook e a do `estudio` de fora contam juntas, um `reavaliar()` só. Sem ela, o hook
   * usa uma janela própria.
   */
  aoPerderCanal?: () => void
  /**
   * Liga a sonda do projeto (PLA-007, D15): `episodio_ativo()` a cada `CONSULTA_DO_PROJETO_MS`, só com a página visível.
   * **Só a aba Ao vivo passa** `true`; o `/controle` não consulta de tempos em tempos (DES-001 §3).
   */
  sondarProjeto?: boolean
}): AoVivo {
  const { repo, preparacao, canais, papel, aoVoltarAVer } = d
  const usuarioId = d.usuario.id
  const reavaliar = useRef(d.reavaliar)
  useEffect(() => {
    reavaliar.current = d.reavaliar
  })

  const [carga, setCarga] = useState<Carga>({ carregado: false, falhou: false, episodio: null, listas: LISTAS_VAZIAS })
  const [estadoNoAr, setEstadoNoAr] = useState<EstadoNoAr | null>(null)
  const [presenca, setPresenca] = useState<{ alca: CanalDoEstudio | null; palco: boolean }>({ alca: null, palco: false })
  const [pedidos, setPedidos] = useState<ReadonlyMap<string, PedidoDeComando>>(() => new Map())
  const [ultimaRespostaEm, setUltimaRespostaEm] = useState<number | null>(null)
  const [versaoDoPalco, setVersaoDoPalco] = useState<Versao | null>(null)

  const semRespostaSeguidas = useRef(0)
  // Remetentes revogados avisados em `estudio`: o `estado` deles é descartado por 15 min (D5, VER-046 N3).
  const [revogados] = useState(() => new Revogados(() => Date.now()))

  // --- perda de canal: um reavaliar() por janela de 5 s, para `estudio` e `:controle` caírem juntos;
  // com `aoPerderCanal` (o painel), a janela é a de quem abriu o `estudio`, dividida com ele ---
  const janelaPropria = useUmaReavaliacaoPorPerda(d.reavaliar)
  const deFora = d.aoPerderCanal
  const perdeuCanal = useCallback(() => (deFora ?? janelaPropria)(), [deFora, janelaPropria])

  // --- consulta do episódio ativo ---
  const vivo = useRef(false)
  const consulta = useRef(0)
  const novaTentativa = useRef<ReturnType<typeof setTimeout> | null>(null)
  const falhasSeguidas = useRef(0)
  const reavaliacoesDaLeitura = useRef(0)
  const consultar = useCallback(async (): Promise<void> => {
    const minha = ++consulta.current
    if (novaTentativa.current !== null) clearTimeout(novaTentativa.current)
    novaTentativa.current = null
    const atual = () => vivo.current && minha === consulta.current
    try {
      const ativo = await repo.episodioAtivo()
      if (vivo.current) setUltimaRespostaEm(Date.now()) // o projeto respondeu (D8), mesmo que outra consulta já a substitua
      if (!atual()) return
      if (ativo === null) {
        falhasSeguidas.current = 0
        reavaliacoesDaLeitura.current = 0
        setCarga({ carregado: true, falhou: false, episodio: null, listas: LISTAS_VAZIAS })
        return
      }
      const [episodios, cenas, sons, avisos] = await Promise.all([
        preparacao.episodios.listar(),
        preparacao.cenas.listar(),
        preparacao.sons.listar(),
        preparacao.episodios.listarAvisos(ativo.id),
      ])
      if (!atual()) return
      const titulo = episodios.find((e) => e.id === ativo.id)?.titulo ?? ''
      falhasSeguidas.current = 0
      reavaliacoesDaLeitura.current = 0
      setCarga({ carregado: true, falhou: false, episodio: { id: ativo.id, modo: ativo.modo, titulo }, listas: { cenas, sons, avisos } })
    } catch (erro) {
      if (!atual()) return
      if (pedeReavaliacao(erro) && reavaliacoesDaLeitura.current < REAVALIACOES_DA_LEITURA) {
        reavaliacoesDaLeitura.current += 1
        reavaliar.current()
      }
      setCarga((c) => ({ ...c, carregado: true, falhou: true }))
      const espera = esperaDaReabertura(falhasSeguidas.current)
      falhasSeguidas.current += 1
      novaTentativa.current = setTimeout(() => {
        novaTentativa.current = null
        if (vivo.current) void consultar()
      }, espera)
    }
  }, [repo, preparacao])

  useEffect(() => {
    vivo.current = true
    void consultar()
    const cancelarVolta = aoVoltarAVer(() => void consultar())
    return () => {
      vivo.current = false
      consulta.current++
      if (novaTentativa.current !== null) clearTimeout(novaTentativa.current)
      novaTentativa.current = null
      cancelarVolta()
    }
  }, [consultar, aoVoltarAVer])

  // --- estudio ---
  const estudioDeFora = d.estudio
  const proprio = useEstudio({ canais: estudioDeFora === undefined ? canais : null, papel, reavaliar: perdeuCanal })
  const { estudio, estado: estadoDoEstudio } = estudioDeFora ?? proprio

  const ouveRevogacao = estudioDeFora === undefined
  useEffect(() => {
    if (estudio === null) return
    const soltarMensagens = estudio.aoReceber((m) => {
      if (m.evento === 'episodio_ativo_mudou') void consultar()
      else if (m.evento === 'revogacao' && m.usuario !== usuarioId) revogados.revogar(m.usuario)
      else if (ouveRevogacao && m.evento === 'revogacao') reavaliar.current()
    })
    const soltarPresenca = estudio.aoMudarPresenca((presentes) => {
      setPresenca({ alca: estudio, palco: presentes.some((p) => p.presenca.tipo === 'obs_palco') })
    })
    return () => {
      soltarMensagens()
      soltarPresenca()
    }
  }, [estudio, usuarioId, consultar, ouveRevogacao, revogados])

  // Cada volta do `estudio` a `conectado` (depois da primeira) consulta de novo (D15).
  const jaConectou = useRef(false)
  useEffect(() => {
    if (estadoDoEstudio !== 'conectado') return
    if (jaConectou.current) void consultar()
    jaConectou.current = true
  }, [estadoDoEstudio, consultar])

  // --- :controle do episódio ---
  const episodioId = carga.episodio?.id ?? null
  const abrirControle = useCallback((): CanalDoControle => canais.controle(episodioId as string), [canais, episodioId])
  const { canal: controle, estado: estadoDoControle } = useCanalReaberto(episodioId === null ? null : abrirControle, perdeuCanal)

  // Trocar de episódio limpa o estado no ar (a contagem de `sem_resposta` zera pela volta a `conectado`, abaixo).
  useEffect(() => {
    setEstadoNoAr(null)
    setVersaoDoPalco(null) // PLA-007, D7 (revisão 3, R2-N2): a versão do palco do episódio anterior não vale para o novo
  }, [episodioId])

  // --- :estado do episódio (VER-047): o estado no ar, que só o palco publica (RLS) ---
  const abrirEstado = useCallback((): CanalDoEstado => canais.estado(episodioId as string), [canais, episodioId])
  const { canal: topicoDoEstado, estado: estadoDoTopicoDoEstado } = useCanalReaberto(episodioId === null ? null : abrirEstado, perdeuCanal)

  // A presença no `:controle` sai com o `:estado` conectado: o palco republica na entrada, e o estado chega aqui.
  useEffect(() => {
    if (controle === null || episodioId === null || estadoDoTopicoDoEstado !== 'conectado') return
    void controle.marcarPresenca().catch(() => {})
  }, [controle, episodioId, estadoDoTopicoDoEstado])

  useEffect(() => {
    if (topicoDoEstado === null || episodioId === null) return
    return topicoDoEstado.aoEstado((e, remetente) => {
      if (revogados.contem(remetente)) return
      if (e.episodioId === episodioId) setEstadoNoAr(e)
    })
  }, [topicoDoEstado, episodioId, revogados])

  // PLA-007, D7: só a versão de cada estado deste tópico, inclusive a de um estado recusado pelo leitor estrito (o adaptador
  // já leu pelo leitor tolerante); nada mais passa por aqui (nem estado no ar, nem comando). A versão de um remetente revogado
  // é descartada como o estado dele, ao lado (VER-078, I1; DES-001 §8): o palco antigo não acende o aviso de versão
  useEffect(() => {
    if (topicoDoEstado === null || episodioId === null) return
    return topicoDoEstado.aoVersaoDoEstado((v, remetente) => {
      if (!revogados.contem(remetente)) setVersaoDoPalco(v)
    })
  }, [topicoDoEstado, episodioId, revogados])

  // --- envio ---
  const canal = episodioId === null ? estadoDoEstudio : pior(pior(estadoDoEstudio, estadoDoControle), estadoDoTopicoDoEstado)
  const podeComandar = canal === 'conectado' && !carga.falhou
  const vistaDoEnvio = useRef<{ controle: CanalDoControle | null; podeComandar: boolean }>({ controle: null, podeComandar: false })
  useEffect(() => {
    vistaDoEnvio.current = { controle, podeComandar }
  })

  // A volta do canal a `conectado` depois de uma queda zera a contagem (`canal` só é `conectado` com tudo conectado).
  // Cobre também a troca de episódio: o `:controle` novo nasce em `conectando`, então `canal` sai de `conectado` e volta.
  useEffect(() => {
    if (canal === 'conectado') semRespostaSeguidas.current = 0
  }, [canal])

  const enviar = useCallback(async (pedido: PedidoDeComando): Promise<RespostaDoEnvio> => {
    const { controle: alca, podeComandar: pode } = vistaDoEnvio.current
    if (alca === null || !pode) return 'falhou'
    const comando: Comando = { ...pedido, id: crypto.randomUUID() }
    setPedidos((antes) => {
      const depois = new Map(antes)
      depois.set(comando.id, pedido)
      while (depois.size > PEDIDOS_LEMBRADOS) depois.delete(depois.keys().next().value as string)
      return depois
    })
    const resposta = await alca.enviarComando(comando)
    if (resposta === 'ok') semRespostaSeguidas.current = 0
    else if (resposta === 'sem_resposta') {
      semRespostaSeguidas.current += 1
      if (semRespostaSeguidas.current >= 2) {
        semRespostaSeguidas.current = 0
        reavaliar.current()
      }
    }
    return resposta
  }, [])

  // --- interruptor dos gestos (PLA-006, D4, D7): só a função do banco; quem confirma é o estado no ar do palco ---
  const [mudandoGestos, setMudandoGestos] = useState(0)
  const episodioDoInterruptor = useRef<string | null>(null)
  useEffect(() => {
    episodioDoInterruptor.current = episodioId
  })
  const mudarGestos = useCallback(
    async (ligado: boolean): Promise<void> => {
      const id = episodioDoInterruptor.current
      if (id === null) throw new ErroDoAoVivo('estado_invalido')
      setMudandoGestos((n) => n + 1)
      try {
        await repo.definirGestosLigados(id, ligado)
      } catch (erro) {
        if (vivo.current && pedeReavaliacao(erro)) reavaliar.current()
        throw erro
      } finally {
        if (vivo.current) setMudandoGestos((n) => n - 1)
      }
    },
    [repo],
  )

  // --- sonda do projeto (PLA-007, D8, D15; revisão 1, I5; revisão 2, R1-I1) ---
  // Lê só `episodio_ativo()`, uma por vez; com sucesso, só renova `ultimaRespostaEm`: nada de `setCarga`, de cancelar ou
  // disparar a `consultar()`, de `reavaliar()` nem de recuo; com falha, nada (o item fica pendente pelo frescor).
  const marcarResposta = useCallback(() => {
    if (vivo.current) setUltimaRespostaEm(Date.now())
  }, [])
  const sondaPendente = useRef<Promise<void> | null>(null)
  const sondar = useCallback((): Promise<void> => {
    if (sondaPendente.current !== null) return sondaPendente.current
    let resposta: Promise<unknown>
    try {
      resposta = Promise.resolve(repo.episodioAtivo())
    } catch (erro) {
      resposta = Promise.reject(erro)
    }
    const sonda = resposta.then(marcarResposta, () => {}).finally(() => {
      if (sondaPendente.current === sonda) sondaPendente.current = null
    })
    sondaPendente.current = sonda
    return sonda
  }, [repo, marcarResposta])
  const conferirProjeto = useCallback(() => void sondar(), [sondar])

  const sondarProjeto = d.sondarProjeto === true
  useEffect(() => {
    if (!sondarProjeto) return
    let ligada = true
    let agendada: ReturnType<typeof setTimeout> | null = null
    const visivel = () => document.visibilityState === 'visible'
    const parar = () => {
      if (agendada !== null) clearTimeout(agendada)
      agendada = null
    }
    // a próxima sonda só depois da resposta da anterior (uma por vez) e só com a página visível
    const agendar = () => {
      parar()
      if (!ligada || !visivel()) return
      agendada = setTimeout(() => {
        agendada = null
        if (ligada && visivel()) void sondar().then(agendar)
      }, CONSULTA_DO_PROJETO_MS)
    }
    // de volta à página com uma sonda pendente ("Conferir agora", ou a do timer): a próxima sai depois da resposta dela
    // (VER-078, I2); sem isso, a de "Conferir agora" não encadeava o agendamento e a sonda periódica parava de vez
    const aoMudarVisibilidade = () => {
      if (!visivel()) parar()
      else if (agendada === null) {
        const pendente = sondaPendente.current
        if (pendente === null) agendar()
        else void pendente.then(agendar)
      }
    }
    document.addEventListener('visibilitychange', aoMudarVisibilidade)
    agendar()
    return () => {
      ligada = false
      parar()
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
    }
  }, [sondarProjeto, sondar])

  const estadoDoEpisodio = estadoNoAr !== null && estadoNoAr.episodioId === episodioId ? estadoNoAr : null
  const ultimoId = estadoDoEpisodio?.ultimo?.comandoId
  return {
    carregado: carga.carregado,
    falhaAoCarregar: carga.falhou,
    episodio: carga.episodio,
    estadoNoAr: estadoDoEpisodio,
    canal,
    podeComandar,
    palcoPresente: presenca.alca !== null && presenca.alca === estudio && presenca.palco,
    listas: carga.listas,
    estudio,
    pedidoDoUltimo: ultimoId === undefined ? null : (pedidos.get(ultimoId) ?? null),
    enviar,
    recarregar: consultar,
    gestosLigados: estadoDoEpisodio?.gestosLigados ?? null,
    mudandoGestos: mudandoGestos > 0,
    mudarGestos,
    ultimaRespostaEm,
    marcarResposta,
    conferirProjeto,
    versaoDoPalco,
  }
}
