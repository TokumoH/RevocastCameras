import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ResultadoDoComando } from '../../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { EstadoDoCanal, LeitorDoRegistro, PaginaDoRegistro } from '../../domains/aovivo/portas'
import { MAXIMO_NA_TELA, juntarEntradas } from '../../domains/aovivo/registro'
import type { CursorDoRegistro, EntradaDoRegistro } from '../../domains/aovivo/registro'

/** Frases fixas do registro de ações (PLA-007, Tarefa 5). Nada do banco vira HTML: nomes e títulos entram como texto. */
export const TEXTO_DO_REGISTRO = Object.freeze({
  titulo: 'Registro de ações',
  vazio: 'Nenhuma ação registrada neste episódio.',
  atualizar: 'Atualizar',
  maisAntigas: 'Mostrar mais antigas',
  carregando: 'Carregando…',
  falhou: 'Não foi possível ler o registro.',
  negado: 'Sem permissão para ler o registro.',
  teste: 'TESTE',
  toque: 'toque',
  gesto: 'gesto',
  autorDesconhecido: 'membro',
  dispositivoDesconhecido: 'aparelho',
  /** Aos `MAXIMO_NA_TELA`, "Mostrar mais antigas" fica desativado (decisão do controlador; revisão da T2, N3). */
  noMaximo: `A tela mostra as ${MAXIMO_NA_TELA} ações mais recentes; as mais antigas continuam guardadas no banco.`,
  /** A página veio cheia, mas sem cursor legível (revisão da T4): pedir de novo repetiria a primeira página. */
  semCursor: 'Não foi possível continuar a leitura das ações mais antigas.',
} as const)

/** Espera entre o estado no ar com `ok` e a releitura: o palco grava depois de publicar o estado (D6). */
export const ESPERA_DO_REGISTRO_MS = 1500

/** No máximo uma releitura automática a cada este intervalo, e uma por vez (D6). */
export const RELEITURA_DO_REGISTRO_MS = 1500

/** Pares (`comandoId`, `resultado`) lembrados para não reler duas vezes pela mesma ação (D6). */
const PARES_LEMBRADOS = 200

/** Ação gravada → emoji e nome na linha. `proximo_aviso` guarda também o toque "mostrar aviso": aparece como "aviso no ar" (revisão 1, N9). */
export const ROTULO_DA_ACAO_NO_REGISTRO: Readonly<Record<EntradaDoRegistro['acao'], { emoji: string; nome: string }>> = Object.freeze({
  clipe: { emoji: '✂️', nome: 'clipe' },
  marcador: { emoji: '🔖', nome: 'marcador' },
  cena: { emoji: '🎬', nome: 'cena' },
  proxima_cena: { emoji: '🎬', nome: 'próxima cena' },
  som: { emoji: '🎵', nome: 'som' },
  proximo_aviso: { emoji: '📢', nome: 'aviso no ar' },
  ocultar_aviso: { emoji: '📢', nome: 'aviso oculto' },
})

type Agendar = (f: () => void, ms: number) => () => void

const agendarPadrao: Agendar = (f, ms) => {
  const t = setTimeout(f, ms)
  return () => clearTimeout(t)
}

export interface PropsDoRegistro {
  leitor: LeitorDoRegistro
  episodioId: string
  /** Aba Ao vivo: relê pelos eventos (D6) e anuncia as linhas novas (`aria-live`). Aba Episódios: histórico, sem releitura automática. */
  aoVivo: boolean
  /** O `ultimo` do estado no ar deste episódio; só o par (`comandoId`, `ok`) ainda não visto relê. */
  ultimo: { comandoId: string; resultado: ResultadoDoComando } | null
  /** O estado do canal; a volta a `conectado` relê. */
  canal: EstadoDoCanal | null
  /** Agenda a leitura (padrão: `setTimeout`); a leitura nunca sai dentro da mudança de prop (D6). */
  agendar?: Agendar
  /** Chamado a cada leitura com sucesso: renova o frescor do projeto (D15; revisão 2, R1-I1). */
  aoResponder?: () => void
  /** Nível do título (padrão 2: seção da aba Ao vivo; 3 dentro da lista da aba Episódios). */
  nivelDoTitulo?: 2 | 3
  /** As ações carregadas na tela, a cada mudança da lista: a aba Ao vivo conta-as no resumo do ensaio (D9; Tarefa 6). */
  aoMudarEntradas?: (entradas: readonly EntradaDoRegistro[]) => void
}

/**
 * O registro de ações de um episódio (PLA-007, Tarefa 5; D5, D6, D15). Uma instância por episódio (`key`): trocar o
 * episódio descarta a lista, o cursor, os pares vistos e a leitura em voo do anterior.
 */
export function RegistroDeAcoes(p: PropsDoRegistro): ReactNode {
  return <RegistroDoEpisodio key={p.episodioId} {...p} />
}

/** A lista na tela: `cursor` e `cheia` vêm da porta (nunca da última entrada); `geracao` muda quando a lista recomeça. */
interface Lista {
  carregada: boolean
  entradas: EntradaDoRegistro[]
  cursor: CursorDoRegistro | null
  cheia: boolean
  geracao: number
}

const LISTA_VAZIA: Lista = { carregada: false, entradas: [], cursor: null, cheia: false, geracao: 0 }

/**
 * A primeira página relida (D6): junta no topo sem repetir `id`. Se a lista ainda está vazia, ou se a página veio cheia
 * sem nenhuma entrada já vista (pode haver linhas não lidas entre ela e a lista), a lista recomeça nela, com o cursor e o
 * `cheia` dela; senão o cursor das mais antigas continua o que estava.
 */
function aplicarTopo(s: Lista, p: PaginaDoRegistro): Lista {
  const vistas = new Set(s.entradas.map((e) => e.id))
  const sobrepoe = p.entradas.some((e) => vistas.has(e.id))
  if (!s.carregada || s.entradas.length === 0 || (p.cheia && !sobrepoe)) {
    return { carregada: true, entradas: juntarEntradas([], p.entradas, 'topo'), cursor: p.cursor, cheia: p.cheia, geracao: s.geracao + 1 }
  }
  return { ...s, entradas: juntarEntradas(s.entradas, p.entradas, 'topo') }
}

function motivoDaFalha(erro: unknown): 'negado' | 'falhou' {
  return erro instanceof ErroDoAoVivo && erro.motivo === 'negado' ? 'negado' : 'falhou'
}

/** Chama a porta sem deixar um erro síncrono escapar do agendado. */
function lerPagina(leitor: LeitorDoRegistro, episodioId: string, cursor: CursorDoRegistro | null): Promise<PaginaDoRegistro> {
  try {
    return leitor.pagina(episodioId, cursor)
  } catch (erro) {
    return Promise.reject(erro)
  }
}

const doisDigitos = (n: number) => String(n).padStart(2, '0')

/** `HH:MM:SS` na hora local do aparelho (o `Date` lê o instante ISO do PostgREST; os microssegundos não aparecem). */
export function horaDoRegistro(criadoEm: string): string {
  const d = new Date(criadoEm)
  return `${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}:${doisDigitos(d.getSeconds())}`
}

/** "cena: Close", "som: 👏 aplauso", "aviso no ar: Inscrições"; sem alvo (ou o item apagado depois), só o nome da ação. */
export function descricaoDaAcao(e: EntradaDoRegistro): string {
  const { nome } = ROTULO_DA_ACAO_NO_REGISTRO[e.acao]
  const alvo = e.cena?.nome ?? (e.som === null ? null : [e.som.emoji, e.som.rotulo].filter((t) => t !== null && t !== '').join(' ') || null) ?? e.aviso?.titulo ?? null
  return alvo === null ? nome : `${nome}: ${alvo}`
}

/** O nome que a função devolveu (só para `equipe`/`admin`, D5); nulo → "membro" ou "aparelho". */
function autorDaEntrada(e: EntradaDoRegistro): string {
  if (e.autor.tipo === 'membro') return e.autor.nome ?? TEXTO_DO_REGISTRO.autorDesconhecido
  return e.autor.rotulo ?? TEXTO_DO_REGISTRO.dispositivoDesconhecido
}

function RegistroDoEpisodio({ leitor, episodioId, aoVivo, ultimo, canal, agendar = agendarPadrao, aoResponder, nivelDoTitulo = 2, aoMudarEntradas }: PropsDoRegistro): ReactNode {
  const [lista, setLista] = useState<Lista>(LISTA_VAZIA)
  const [falha, setFalha] = useState<'negado' | 'falhou' | null>(null)
  const [lendo, setLendo] = useState(false)
  const [lendoMais, setLendoMais] = useState(false)
  const prefixo = useId()

  const vivo = useRef(true)
  const emVoo = useRef(false)
  const maisEmVoo = useRef(false)
  /** Pediram outra releitura enquanto uma estava em voo, ou para depois da agendada: sai ao fim desta (D6). */
  const pendente = useRef(false)
  const cancelarAgendada = useRef<(() => void) | null>(null)
  const alvoAgendado = useRef(0)
  const ultimaLeituraEm = useRef(-Infinity)
  const vistos = useRef<string[]>([])
  const atuais = useRef({ leitor, agendar, aoResponder, aoMudarEntradas })
  useEffect(() => {
    atuais.current = { leitor, agendar, aoResponder, aoMudarEntradas }
  })
  // a lista que está na tela vai a quem conta as ações (só contagem; D9, Tarefa 6)
  useEffect(() => {
    atuais.current.aoMudarEntradas?.(lista.entradas)
  }, [lista.entradas])

  /** Lê a primeira página agora; com uma leitura em voo, só marca a seguinte (uma por vez; a mais nova vence). */
  const lerTopo = useCallback(() => {
    if (!vivo.current) return
    if (emVoo.current) {
      pendente.current = true
      return
    }
    emVoo.current = true
    ultimaLeituraEm.current = Date.now()
    setLendo(true)
    lerPagina(atuais.current.leitor, episodioId, null)
      .then(
        (p) => {
          if (!vivo.current) return
          setLista((s) => aplicarTopo(s, p))
          setFalha(null)
          atuais.current.aoResponder?.()
        },
        (erro: unknown) => {
          if (vivo.current) setFalha(motivoDaFalha(erro))
        },
      )
      .finally(() => {
        if (!vivo.current) return
        emVoo.current = false
        setLendo(false)
        if (pendente.current) {
          pendente.current = false
          pedirReleitura(0)
        }
      })
  }, [episodioId])

  /**
   * Agenda uma releitura para daqui a `espera` ms, nunca antes de `RELEITURA_DO_REGISTRO_MS` depois da última (D6). Com uma
   * já agendada, não agenda outra: se o pedido novo precisa sair depois da agendada, fica `pendente` para o fim dela.
   */
  const pedirReleitura = useCallback(
    (espera: number) => {
      if (!vivo.current) return
      const agora = Date.now()
      const atraso = Math.max(espera, ultimaLeituraEm.current + RELEITURA_DO_REGISTRO_MS - agora, 0)
      if (cancelarAgendada.current !== null) {
        if (agora + atraso > alvoAgendado.current) pendente.current = true
        return
      }
      alvoAgendado.current = agora + atraso
      cancelarAgendada.current = atuais.current.agendar(() => {
        cancelarAgendada.current = null
        lerTopo()
      }, atraso)
    },
    [lerTopo],
  )

  // abre: a primeira leitura, agendada como as outras
  useEffect(() => {
    vivo.current = true
    pedirReleitura(0)
    return () => {
      vivo.current = false
      cancelarAgendada.current?.()
      cancelarAgendada.current = null
    }
  }, [pedirReleitura])

  // o estado no ar: só o par (`comandoId`, `ok`) ainda não visto relê (o clipe chega `pendente` e depois `ok`; revisão 1, I4)
  const comandoId = ultimo?.comandoId ?? null
  const resultado = ultimo?.resultado ?? null
  useEffect(() => {
    if (!aoVivo || comandoId === null || resultado === null) return
    const par = `${comandoId} ${resultado}`
    if (vistos.current.includes(par)) return
    vistos.current = [...vistos.current, par].slice(-PARES_LEMBRADOS)
    if (resultado === 'ok') pedirReleitura(ESPERA_DO_REGISTRO_MS)
  }, [aoVivo, comandoId, resultado, pedirReleitura])

  // o canal que volta a `conectado` relê (as ações do intervalo não chegaram pelo estado)
  const canalAnterior = useRef(canal)
  useEffect(() => {
    const antes = canalAnterior.current
    canalAnterior.current = canal
    if (aoVivo && antes !== null && antes !== 'conectado' && canal === 'conectado') pedirReleitura(0)
  }, [aoVivo, canal, pedirReleitura])

  const noMaximo = lista.entradas.length >= MAXIMO_NA_TELA
  const semCursor = lista.cursor === null

  function maisAntigas() {
    const { cursor, cheia, geracao } = lista
    // `cheia` com cursor nulo repetiria a primeira página em laço (revisões da T2 e da T4)
    if (maisEmVoo.current || !cheia || cursor === null || noMaximo) return
    maisEmVoo.current = true
    // uma frase de cada vez (revisão da T5, N4): a falha anterior sai quando a nova tentativa começa
    setFalha(null)
    setLendoMais(true)
    lerPagina(atuais.current.leitor, episodioId, cursor)
      .then(
        (p) => {
          if (!vivo.current) return
          // a lista recomeçou enquanto esta página vinha: o cursor dela não vale mais
          setLista((s) => (s.geracao !== geracao ? s : { ...s, entradas: juntarEntradas(s.entradas, p.entradas, 'fim'), cursor: p.cursor, cheia: p.cheia }))
          setFalha(null)
          atuais.current.aoResponder?.()
        },
        (erro: unknown) => {
          if (vivo.current) setFalha(motivoDaFalha(erro))
        },
      )
      .finally(() => {
        maisEmVoo.current = false
        if (vivo.current) setLendoMais(false)
      })
  }

  const Titulo = nivelDoTitulo === 3 ? 'h3' : 'h2'
  const idDaDica = `${prefixo}-dica`
  return (
    <section className="registro" aria-labelledby={`${prefixo}-titulo`}>
      <div className="registro__cabeca">
        <Titulo id={`${prefixo}-titulo`}>{TEXTO_DO_REGISTRO.titulo}</Titulo>
        <button type="button" className="botao botao--pequeno botao--contorno botao--registro" disabled={lendo} onClick={lerTopo}>
          {TEXTO_DO_REGISTRO.atualizar}
        </button>
      </div>
      {/* uma leitura que falha não é urgente: `status`, nunca `alert` (o painel já tem a sua região de aviso, D11) */}
      {falha !== null && (
        <p className="mensagem mensagem--erro" role="status">
          {falha === 'negado' ? TEXTO_DO_REGISTRO.negado : TEXTO_DO_REGISTRO.falhou}
        </p>
      )}
      {!lista.carregada && falha === null && <p role="status">{TEXTO_DO_REGISTRO.carregando}</p>}
      {lista.carregada && lista.entradas.length === 0 && <p className="registro__vazio">{TEXTO_DO_REGISTRO.vazio}</p>}
      {lista.entradas.length > 0 && (
        <ol className="registro__lista" aria-labelledby={`${prefixo}-titulo`} aria-live={aoVivo ? 'polite' : undefined}>
          {lista.entradas.map((e) => {
            const { emoji } = ROTULO_DA_ACAO_NO_REGISTRO[e.acao]
            return (
              <li key={e.id} className="registro__linha">
                <time className="registro__hora" dateTime={e.criadoEm}>
                  {horaDoRegistro(e.criadoEm)}
                </time>
                <span className="registro__origem">{e.origem === 'toque' ? TEXTO_DO_REGISTRO.toque : TEXTO_DO_REGISTRO.gesto}</span>
                <span className="registro__acao">
                  <span aria-hidden="true">{emoji}</span> {descricaoDaAcao(e)}
                </span>
                <span className="registro__autor">{autorDaEntrada(e)}</span>
                {e.teste && <span className="registro__teste">{TEXTO_DO_REGISTRO.teste}</span>}
              </li>
            )
          })}
        </ol>
      )}
      {lista.carregada && lista.cheia && (
        <div className="registro__mais">
          <button
            type="button"
            className="botao botao--pequeno botao--contorno botao--registro"
            disabled={lendoMais || noMaximo || semCursor}
            aria-describedby={noMaximo || semCursor ? idDaDica : undefined}
            onClick={maisAntigas}
          >
            {TEXTO_DO_REGISTRO.maisAntigas}
          </button>
          {(noMaximo || semCursor) && (
            <span id={idDaDica} className="registro__dica">
              {noMaximo ? TEXTO_DO_REGISTRO.noMaximo : TEXTO_DO_REGISTRO.semCursor}
            </span>
          )}
          {lendoMais && <span role="status">{TEXTO_DO_REGISTRO.carregando}</span>}
        </div>
      )}
    </section>
  )
}
