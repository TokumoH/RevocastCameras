import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ListasDoAoVivo } from '../../domains/aovivo/comandos'
import type { EstadoNoAr, MotivoDoResultado, PedidoDeComando } from '../../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { EstadoDoCanal, RespostaDoEnvio } from '../../domains/aovivo/portas'
import { ACOES, GESTOS } from '../../domains/preparacao/gestos'
import { Mensagem } from './Mensagem'

/** Frases fixas dos comandos: a resposta do envio (D15, N3) e os motivos de recusa ou falha do palco (lista fechada, D9). */
export const TEXTO_DOS_COMANDOS = Object.freeze({
  aoVivo: 'AO VIVO',
  teste: 'TESTE',
  estado: 'Estado',
  cena: 'Cena',
  noAr: 'No ar',
  nenhumAviso: 'nenhum aviso',
  semCena: '—',
  ultimo: 'Último',
  avisos: 'Avisos',
  sons: 'Sons',
  cenas: 'Cenas',
  proximoAviso: 'Próximo aviso',
  ocultarAviso: 'Ocultar aviso',
  clipe: '✂️ CLIPE',
  marcar: '🔖 MARCAR',
  semAvisos: 'Nenhum aviso neste episódio.',
  semSons: 'Nenhum som na Biblioteca.',
  semCenas: 'Nenhuma cena cadastrada.',
  semResposta: 'O comando não chegou (rede ou acesso). Tente de novo.',
  falhou: 'O comando não foi enviado. Tente de novo.',
  recusado: 'O palco recusou o comando.',
  falhaNoPalco: 'O palco não conseguiu executar o comando.',
} as const)

/**
 * Frases fixas do interruptor e da confirmação dos gestos (PLA-006, D6, D7), as mesmas no `/controle` e na aba Ao vivo.
 * Nenhuma vem do servidor: cada motivo de erro da porta vira uma delas. `limite` diz que só o ligar espera (o banco nunca
 * nega o desligar; D4, revisão 2, I10). `naoMudou` cobre o resto (rede, sessão vencida, resposta fora da forma).
 */
export const TEXTO_DOS_GESTOS = Object.freeze({
  interruptor: 'Gestos',
  ligados: 'ligados',
  desligados: 'desligados',
  mudando: 'Mudando…',
  semConfirmacao: 'O palco não confirmou a mudança.',
  negado: 'Sem permissão para mudar os gestos.',
  estadoInvalido: 'Só o episódio no ar ou em teste muda os gestos.',
  limite: 'Muitas mudanças seguidas; espere um pouco para ligar de novo (desligar sempre funciona).',
  ultimoGesto: 'Último gesto',
  gestoSemAcao: 'gesto sem ação no mapa',
  naoMudou: 'A mudança dos gestos não foi enviada. Tente de novo.',
} as const)

/**
 * Quanto a tela espera o estado no ar confirmar o valor pedido no interruptor (D7): sem a confirmação, "O palco não
 * confirmou a mudança." e o switch volta a habilitar, com o valor do estado no ar. Conta a partir da resposta do banco;
 * antes dela, a chamada tem o tempo-limite de 15 s do cliente (VER-021), que termina em erro (`rede`) e na frase fixa.
 */
export const ESPERA_DO_INTERRUPTOR_MS = 10_000

/** O erro de `mudarGestos` → a frase fixa; nunca a mensagem do erro (que pode trazer texto do servidor). */
function fraseDoErroDosGestos(erro: unknown): string {
  if (!(erro instanceof ErroDoAoVivo)) return TEXTO_DOS_GESTOS.naoMudou
  if (erro.motivo === 'negado') return TEXTO_DOS_GESTOS.negado
  if (erro.motivo === 'estado_invalido') return TEXTO_DOS_GESTOS.estadoInvalido
  if (erro.motivo === 'limite') return TEXTO_DOS_GESTOS.limite
  return TEXTO_DOS_GESTOS.naoMudou
}

/** Frases fixas do estado do canal (D15, N3), as mesmas no `/controle` e na aba Ao vivo do painel. */
export const TEXTO_DO_CANAL = Object.freeze({
  conectando: 'Conectando…',
  reconectando: 'Reconectando…',
  semAcesso: 'Sem acesso ao canal; conferindo o seu acesso.',
} as const)

/**
 * O aviso de uma tela de comandos para o estado do canal: `fechado`/`negado` → "Sem acesso…" (erro; quem usa
 * o `useAoVivo` já chamou `reavaliar()`), `reconectando` e `conectando` (info); `conectado` → nenhum.
 * Usado pelo `/controle` e pela aba Ao vivo (Tarefa 9, rodada 1, N2).
 */
export function avisoDoCanal(canal: EstadoDoCanal): { tom: 'info' | 'erro'; texto: string } | null {
  if (canal === 'fechado' || canal === 'negado') return { tom: 'erro', texto: TEXTO_DO_CANAL.semAcesso }
  if (canal === 'reconectando') return { tom: 'info', texto: TEXTO_DO_CANAL.reconectando }
  if (canal === 'conectando') return { tom: 'info', texto: TEXTO_DO_CANAL.conectando }
  return null
}

/** Um motivo da lista fechada → uma frase fixa; nunca texto do OBS nem do servidor. */
export const TEXTO_DO_MOTIVO: Readonly<Record<MotivoDoResultado, string>> = Object.freeze({
  cena_inexistente: 'Cena não está na lista do palco',
  som_inexistente: 'Som não está na lista do palco',
  aviso_inexistente: 'Aviso não está na lista do palco',
  sem_cenas: 'Nenhuma cena cadastrada',
  fim_dos_avisos: 'Não há próximo aviso',
  sem_aviso_no_ar: 'Nenhum aviso no ar',
  cena_inexistente_no_obs: 'Cena não existe no OBS',
  sem_permissao: 'O OBS não deu acesso Avançado à Fonte do palco',
  replay_desligado: 'Replay Buffer desligado no OBS',
  sem_websocket: 'obs-websocket não conectado no palco',
  sem_gravacao: 'Gravação parada no OBS',
  obs_ausente: 'OBS não detectado no palco',
  gesto_sem_acao: 'Gesto sem ação no mapa',
})

/** Ícone e nome de cada ação no "Último" (o alvo, quando a tela sabe qual foi, vem das listas). */
const NOME_DA_ACAO: Readonly<Record<PedidoDeComando['acao'], string>> = Object.freeze({
  cena: '🎬 Cena',
  proxima_cena: '🎬 Próxima cena',
  som: '🎵 Som',
  aviso: '📢 Aviso',
  proximo_aviso: '📢 Próximo aviso',
  ocultar_aviso: '📢 Aviso oculto',
  clipe: '✂️ Clipe',
  marcador: '🔖 Marcador',
})

/** "🎵 aplauso", "🎬 Close", "📢 Inscrições JIF"; sem o pedido (comando de outra pessoa) ou alvo fora da lista, só a ação. */
function descreverAcao(acao: PedidoDeComando['acao'], pedido: PedidoDeComando | null, listas: ListasDoAoVivo): string {
  if (pedido !== null && pedido.acao === acao) {
    if (pedido.acao === 'som') {
      const som = listas.sons.find((s) => s.id === pedido.somId)
      if (som) return `🎵 ${som.rotulo}`
    } else if (pedido.acao === 'cena') {
      const cena = listas.cenas.find((c) => c.id === pedido.cenaId)
      if (cena) return `🎬 ${cena.nomeExibicao}`
    } else if (pedido.acao === 'aviso') {
      const aviso = listas.avisos.find((a) => a.id === pedido.avisoId)
      if (aviso) return `📢 ${aviso.titulo}`
    }
  }
  return NOME_DA_ACAO[acao]
}

/** O último resultado do palco: `ok` → "… ✓"; `pendente` → "… …"; recusa ou falha → a frase do motivo. */
function descreverUltimo(ultimo: NonNullable<EstadoNoAr['ultimo']>, pedido: PedidoDeComando | null, listas: ListasDoAoVivo): string {
  if (ultimo.motivo !== null) return TEXTO_DO_MOTIVO[ultimo.motivo]
  if (ultimo.resultado === 'recusado') return TEXTO_DOS_COMANDOS.recusado
  if (ultimo.resultado === 'falhou') return TEXTO_DOS_COMANDOS.falhaNoPalco
  // `nenhuma` só vem com `gesto_sem_acao` (o leitor confere), já tratado acima; o gesto tem descrição própria (`descreverGesto`)
  if (ultimo.acao === 'nenhuma') return TEXTO_DO_MOTIVO.gesto_sem_acao
  const descricao = descreverAcao(ultimo.acao, pedido, listas)
  return ultimo.resultado === 'ok' ? `${descricao} ✓` : `${descricao} …`
}

/**
 * O último resultado de um gesto (PLA-006, D6; DES-001 §10.1): o emoji do gesto (`GESTOS`) e o nome da ação do mapa
 * (`ACOES`: "🤟 Clipe …" e depois "🤟 Clipe ✓"); `gesto_sem_acao` → "🤟 gesto sem ação no mapa"; outra recusa ou falha →
 * o emoji e a frase fixa do motivo. O alvo (qual cena, qual som) não aparece: a tela não tem o mapa.
 */
function descreverGesto(ultimo: NonNullable<EstadoNoAr['ultimo']>): string {
  const emoji = GESTOS.find((g) => g.gesto === ultimo.gesto)?.emoji ?? ''
  if (ultimo.acao === 'nenhuma' || ultimo.motivo === 'gesto_sem_acao') return `${emoji} ${TEXTO_DOS_GESTOS.gestoSemAcao}`
  if (ultimo.motivo !== null) return `${emoji} ${TEXTO_DO_MOTIVO[ultimo.motivo]}`
  if (ultimo.resultado === 'recusado') return `${emoji} ${TEXTO_DOS_COMANDOS.recusado}`
  if (ultimo.resultado === 'falhou') return `${emoji} ${TEXTO_DOS_COMANDOS.falhaNoPalco}`
  const acao = ultimo.acao
  const nome = ACOES.find((a) => a.acao === acao)?.rotulo ?? NOME_DA_ACAO[acao]
  return ultimo.resultado === 'ok' ? `${emoji} ${nome} ✓` : `${emoji} ${nome} …`
}

/**
 * O interruptor dos gestos (PLA-006, D7): um `role="switch"` "Gestos" com `aria-checked` igual ao `gestosLigados` do
 * estado no ar (nunca o do toque). O toque pede o contrário do valor do estado e mostra "Mudando…" até o estado chegar com
 * o valor pedido; sem a confirmação em `ESPERA_DO_INTERRUPTOR_MS` depois da resposta do banco, a frase e o switch de volta
 * (o banco não avisa quando o valor pedido já era o gravado, VER-059). Desabilitado sem estado no ar (valor desconhecido)
 * e enquanto muda. Ligar pede `habilitado` (canal `conectado`, consulta sem falha, sem ação no episódio em curso);
 * desligar, com o último estado conhecido = ligados, não depende do canal (a função vai por HTTP e o banco nunca nega o
 * desligar, PLA-006 I10; desvio consciente da letra da D7, VER-064), salvo com `podeDesligar` falso. Erros →
 * frases fixas, avisadas por `aoAviso` à região única do `PainelDeComandos` (PLA-007, D11; VER-064, N1): o interruptor não
 * desenha `Mensagem` própria; `aoAviso(null)` apaga só a frase que ele mesmo deu.
 */
function InterruptorDosGestos({
  gestosLigados,
  habilitado,
  podeDesligar,
  mudandoGestos,
  mudarGestos,
  aoAviso,
}: {
  gestosLigados: boolean | null
  habilitado: boolean
  podeDesligar: boolean
  mudandoGestos: boolean
  mudarGestos(ligado: boolean): Promise<void>
  /** A frase do interruptor (ou `null` para apagar a dele) vai à região única de aviso do painel (D11). */
  aoAviso(texto: string | null): void
}): ReactNode {
  const idDoRotulo = `${useId()}-rotulo`
  /** O valor pedido que ainda espera a confirmação pelo estado no ar (o ref é o que o prazo e as respostas leem). */
  const [esperando, setEsperando] = useState<boolean | null>(null)
  const esperandoAtual = useRef<boolean | null>(null)
  /** A última frase que este interruptor deu (a região é do painel, D11): a "não confirmou" sai só se ainda for a dele. */
  const meuAviso = useRef<string | null>(null)
  const avisar = useRef(aoAviso)
  useEffect(() => {
    avisar.current = aoAviso
  })
  function setAviso(texto: string | null): void {
    meuAviso.current = texto
    avisar.current(texto)
  }
  const prazo = useRef<ReturnType<typeof setTimeout> | null>(null)
  const montado = useRef(true)

  function esperar(valor: boolean | null): void {
    esperandoAtual.current = valor
    setEsperando(valor)
    if (valor === null && prazo.current !== null) {
      clearTimeout(prazo.current)
      prazo.current = null
    }
  }

  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
      if (prazo.current !== null) clearTimeout(prazo.current)
      prazo.current = null
    }
  }, [])

  // o estado no ar com o valor pedido confirma; com o valor antigo (a republicação de 30 s), nada muda
  useEffect(() => {
    if (gestosLigados !== null && esperandoAtual.current === gestosLigados) esperar(null)
    // um valor novo do estado no ar torna velha a frase de "não confirmou"
    if (esperandoAtual.current === null && meuAviso.current === TEXTO_DOS_GESTOS.semConfirmacao) setAviso(null)
  }, [gestosLigados])

  // ligar pede o canal (`habilitado`); desligar, com o último estado conhecido = ligados, vale também sem ele (I10)
  const podeTocar = gestosLigados === true ? habilitado || podeDesligar : gestosLigados === false && habilitado

  function alternar(): void {
    if (gestosLigados === null || !podeTocar) return
    const alvo = !gestosLigados
    setAviso(null)
    esperar(alvo)
    mudarGestos(alvo).then(
      () => {
        // o banco aceitou: daqui conta a espera pela confirmação (o estado no ar com o valor pedido)
        if (!montado.current || esperandoAtual.current !== alvo) return
        if (prazo.current !== null) clearTimeout(prazo.current)
        prazo.current = setTimeout(() => {
          prazo.current = null
          if (!montado.current || esperandoAtual.current !== alvo) return
          esperar(null)
          setAviso(TEXTO_DOS_GESTOS.semConfirmacao)
        }, ESPERA_DO_INTERRUPTOR_MS)
      },
      (erro: unknown) => {
        if (!montado.current || esperandoAtual.current !== alvo) return
        esperar(null)
        setAviso(fraseDoErroDosGestos(erro))
      },
    )
  }

  const mudando = mudandoGestos || esperando !== null
  const valor = mudando ? TEXTO_DOS_GESTOS.mudando : gestosLigados === null ? '' : gestosLigados ? TEXTO_DOS_GESTOS.ligados : TEXTO_DOS_GESTOS.desligados
  return (
    <div className="interruptor-dos-gestos">
      <span id={idDoRotulo} className="interruptor-dos-gestos__rotulo">
        {TEXTO_DOS_GESTOS.interruptor}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={gestosLigados === true}
        aria-labelledby={idDoRotulo}
        className="interruptor-dos-gestos__botao botao-grande"
        disabled={!podeTocar || mudando}
        onClick={alternar}
      >
        <span className="interruptor-dos-gestos__trilho" aria-hidden="true" />
        <span className="interruptor-dos-gestos__valor" aria-live="polite">
          {valor}
        </span>
      </button>
    </div>
  )
}

/**
 * Os comandos por toque do `/controle` (e, na Tarefa 9, da aba Ao vivo), no esboço do DES-001 §9 (desde a E5, PLA-006 D6
 * e D7: o "Último gesto" com o emoji e, acima dos avisos, o interruptor dos gestos):
 * estado (selo "AO VIVO" ou "TESTE", título, cena no OBS pelo nome de exibição da lista, aviso no ar pelo
 * título da lista, último resultado), avisos (▶ por aviso, "Próximo aviso", "Ocultar aviso"), sons (emoji
 * e rótulo), cenas (nome de exibição) e os botões CLIPE e MARCAR. Escolhe o que mostrar; quem decide se o
 * comando chega é a RLS do canal. Todo texto de fora (títulos, rótulos, nome de cena do OBS) é texto React,
 * nunca HTML. Botões de pelo menos 44 px, sem depender de `hover` (`botao-grande`).
 */
export function PainelDeComandos({
  episodio,
  listas,
  estadoNoAr,
  pedidoDoUltimo = null,
  habilitado,
  enviar,
  gestosLigados,
  mudarGestos,
  mudandoGestos,
  podeDesligarGestos = true,
  nivelDoTitulo = 2,
}: {
  episodio: { modo: 'ao_vivo' | 'teste'; titulo: string }
  listas: ListasDoAoVivo
  estadoNoAr: EstadoNoAr | null
  /** O pedido que gerou o `ultimo` do estado, quando foi desta tela (para dizer o alvo: "🎵 aplauso ✓"). */
  pedidoDoUltimo?: PedidoDeComando | null
  habilitado: boolean
  enviar: (c: PedidoDeComando) => Promise<RespostaDoEnvio>
  /** O interruptor dos gestos do estado no ar (`null` = sem estado no ar; PLA-006, D7). */
  gestosLigados: boolean | null
  /** Pede `definir_gestos_ligados` para o episódio da tela; rejeita com o erro da porta (a tela mostra a frase fixa). */
  mudarGestos(ligado: boolean): Promise<void>
  /** A chamada de `definir_gestos_ligados` está em curso. */
  mudandoGestos: boolean
  /**
   * Desligar os gestos sem `habilitado` (canal fora de `conectado`); padrão `true`. A aba Ao vivo passa `false` durante uma
   * ação no episódio em curso (a mesma janela em que nenhum comando sai).
   */
  podeDesligarGestos?: boolean
  /** Nível dos títulos dos grupos: `h2` no `/controle` (abaixo do `h1`), `h3` dentro de uma seção com `h2` (aba Ao vivo; rodada 1, N1). */
  nivelDoTitulo?: 2 | 3
}): ReactNode {
  const Titulo = nivelDoTitulo === 3 ? 'h3' : 'h2'
  // Uma região de aviso só (PLA-007, D11; VER-064, N1): o envio e o interruptor escrevem nela, e a ação mais recente
  // substitui o texto da anterior; o `null` do interruptor apaga só a frase dele (um envio com erro continua na tela).
  const [aviso, setAvisoComOrigem] = useState<{ texto: string; de: 'envio' | 'gestos' } | null>(null)
  const setAviso = (texto: string | null): void => setAvisoComOrigem(texto === null ? null : { texto, de: 'envio' })
  const avisoDosGestos = useCallback((texto: string | null): void => {
    setAvisoComOrigem((a) => (texto !== null ? { texto, de: 'gestos' } : a !== null && a.de === 'gestos' ? null : a))
  }, [])
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  function tocar(pedido: PedidoDeComando): void {
    void enviar(pedido).then(
      (r) => {
        if (montado.current) setAviso(r === 'ok' ? null : r === 'sem_resposta' ? TEXTO_DOS_COMANDOS.semResposta : TEXTO_DOS_COMANDOS.falhou)
      },
      () => {
        if (montado.current) setAviso(TEXTO_DOS_COMANDOS.falhou)
      },
    )
  }

  const cenaObs = estadoNoAr?.cenaObs ?? null
  const cena = cenaObs === null ? TEXTO_DOS_COMANDOS.semCena : (listas.cenas.find((c) => c.nomeObs === cenaObs)?.nomeExibicao ?? cenaObs)
  const avisoNoAr = estadoNoAr?.avisoId == null ? null : (listas.avisos.find((a) => a.id === estadoNoAr.avisoId) ?? null)
  const ultimo = estadoNoAr?.ultimo ?? null

  const botao = (chave: string, rotulo: ReactNode, pedido: PedidoDeComando, extra = '') => (
    <button key={chave} type="button" className={`botao botao-grande ${extra}`.trim()} disabled={!habilitado} onClick={() => tocar(pedido)}>
      {rotulo}
    </button>
  )

  return (
    <div className="comandos">
      <section className="comandos__estado" aria-label={TEXTO_DOS_COMANDOS.estado}>
        <p className="comandos__cabeca">
          <span className={episodio.modo === 'ao_vivo' ? 'selo-no-ar selo-no-ar--ao-vivo' : 'selo-no-ar'}>{episodio.modo === 'ao_vivo' ? TEXTO_DOS_COMANDOS.aoVivo : TEXTO_DOS_COMANDOS.teste}</span>{' '}
          <span className="comandos__titulo">{episodio.titulo}</span>
        </p>
        <p>
          {TEXTO_DOS_COMANDOS.cena}: <strong>{cena}</strong> · {TEXTO_DOS_COMANDOS.noAr}: <strong>{avisoNoAr === null ? TEXTO_DOS_COMANDOS.nenhumAviso : avisoNoAr.titulo}</strong>
        </p>
        {ultimo !== null &&
          (ultimo.origem === 'gesto' ? (
            <p className="ultimo-gesto">
              {TEXTO_DOS_GESTOS.ultimoGesto}: <strong>{descreverGesto(ultimo)}</strong>
            </p>
          ) : (
            <p>
              {TEXTO_DOS_COMANDOS.ultimo}: <strong>{descreverUltimo(ultimo, pedidoDoUltimo, listas)}</strong>
            </p>
          ))}
      </section>
      {aviso !== null && <Mensagem tom="erro">{aviso.texto}</Mensagem>}
      <InterruptorDosGestos
        gestosLigados={gestosLigados}
        habilitado={habilitado}
        podeDesligar={podeDesligarGestos}
        mudandoGestos={mudandoGestos}
        mudarGestos={mudarGestos}
        aoAviso={avisoDosGestos}
      />
      <section className="comandos__grupo" aria-label={TEXTO_DOS_COMANDOS.avisos}>
        <Titulo>{TEXTO_DOS_COMANDOS.avisos}</Titulo>
        {listas.avisos.length === 0 ? (
          <p>{TEXTO_DOS_COMANDOS.semAvisos}</p>
        ) : (
          <div className="comandos__lista comandos__lista--coluna">{listas.avisos.map((a) => botao(a.id, <>{a.titulo} ▶</>, { acao: 'aviso', avisoId: a.id }))}</div>
        )}
        <div className="comandos__lista">
          {botao('proximo', TEXTO_DOS_COMANDOS.proximoAviso, { acao: 'proximo_aviso' }, 'botao--contorno')}
          {botao('ocultar', TEXTO_DOS_COMANDOS.ocultarAviso, { acao: 'ocultar_aviso' }, 'botao--contorno')}
        </div>
      </section>
      <section className="comandos__grupo" aria-label={TEXTO_DOS_COMANDOS.sons}>
        <Titulo>{TEXTO_DOS_COMANDOS.sons}</Titulo>
        {listas.sons.length === 0 ? (
          <p>{TEXTO_DOS_COMANDOS.semSons}</p>
        ) : (
          <div className="comandos__lista">{listas.sons.map((s) => botao(s.id, `${s.emoji ?? '🎵'} ${s.rotulo}`, { acao: 'som', somId: s.id }, 'botao--ciano'))}</div>
        )}
      </section>
      <section className="comandos__grupo" aria-label={TEXTO_DOS_COMANDOS.cenas}>
        <Titulo>{TEXTO_DOS_COMANDOS.cenas}</Titulo>
        {listas.cenas.length === 0 ? (
          <p>{TEXTO_DOS_COMANDOS.semCenas}</p>
        ) : (
          <div className="comandos__lista">{listas.cenas.map((c) => botao(c.id, c.nomeExibicao, { acao: 'cena', cenaId: c.id }, 'botao--contorno'))}</div>
        )}
      </section>
      <div className="comandos__lista comandos__lista--coluna">
        {botao('clipe', TEXTO_DOS_COMANDOS.clipe, { acao: 'clipe' })}
        {botao('marcar', TEXTO_DOS_COMANDOS.marcar, { acao: 'marcador' })}
      </div>
    </div>
  )
}
