import type { TipoDeDispositivo } from '../acesso/dispositivos'
import { lerSituacaoDosGestos, type SituacaoDosGestos } from '../captura/gestos'
import { lerSituacaoDoVideo, type SituacaoDoVideo } from '../captura/sinais'
import { ACOES, ORIGENS, type EntradaDoRegistro } from './registro'

/*
 * Regras novas do checklist do episódio (PLA-007, D8; DES-001 §10.4), a versão do app (D7) e o resumo do ensaio (D9).
 * Tudo puro: a tela (Tarefa 6) junta os dados e mostra. As regras que já existiam (`itensDoChecklist`, `itensDoVideo`,
 * `itemDosGestos`) ficam em `src/app/telas/AbaAoVivo.tsx` (restrição das âncoras do PLA-007). Regra geral: o que não se
 * sabe é **pendente** (um item desconhecido nunca diz "pronto"); a única exceção é a bateria que o navegador não informa
 * (nada a conferir, e a frase diz isso).
 */

/** Idade máxima da última resposta do projeto para o item "Projeto do Supabase acordado" ficar pronto (D8). */
export const FRESCOR_DO_PROJETO_MS = 30_000
/** Intervalo da sonda leve do projeto, só na aba Ao vivo e com a página visível (D15; revisão 1, I5). */
export const CONSULTA_DO_PROJETO_MS = 20_000
/** Tique que reavalia o item do projeto na tela (D8). */
export const TIQUE_DO_CHECKLIST_MS = 5_000
/** Bateria mínima do celular de gravação. **Provisório**: espera o ensaio real (D8). */
export const BATERIA_MINIMA = 0.2

/** Versão do app (D7): `local` (fora da Vercel) ou os 7 primeiros caracteres hexadecimais minúsculos do commit. */
export type Versao = string

const VERSAO = /^(?:[0-9a-f]{7}|local)$/

/** A versão na forma fechada (`local` ou 7 hexadecimais minúsculos); qualquer outra coisa → `null`. */
export function lerVersao(x: unknown): Versao | null {
  return typeof x === 'string' && VERSAO.test(x) ? x : null
}

/**
 * Leitor **tolerante** da versão (D7; revisão 1, I7): lê só a chave `versao` de um objeto simples (protótipo
 * `Object.prototype` ou nulo), sem exigir a forma do resto, para avisar "outra versão do app" mesmo quando o leitor estrito
 * (`lerPresenca`, `lerEstadoNoAr`) recusa a mensagem de um deploy com forma nova. Só propriedade **própria de dados** (um
 * getter não é chamado; herdada não vale); a versão passa por `lerVersao`. Nunca lança (um `Proxy` hostil ou revogado →
 * `null`). Serve só ao aviso: não marca presença, não executa e não publica nada.
 */
export function lerVersaoDaMensagem(payload: unknown): Versao | null {
  try {
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null
    const prototipo: unknown = Object.getPrototypeOf(payload)
    if (prototipo !== Object.prototype && prototipo !== null) return null
    const descritor = Object.getOwnPropertyDescriptor(payload, 'versao')
    if (descritor === undefined || !Object.hasOwn(descritor, 'value')) return null
    return lerVersao(descritor.value)
  } catch {
    return null
  }
}

/** Um item automático do checklist: a mesma forma do `ItemDoChecklist` da aba Ao vivo. */
export interface ItemDoChecklistNovo {
  texto: string
  situacao: 'pronto' | 'pendente'
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios)

/** Frases fixas dos itens novos (a tela não monta frase própria; números entram só pelas funções). */
export const TEXTO_DO_CHECKLIST_NOVO = Object.freeze({
  projeto: 'Projeto do Supabase acordado',
  projetoSemResposta: 'Projeto do Supabase sem resposta recente: se estiver pausado, acorde-o no painel do Supabase.',
  cenas: 'Cenas cadastradas existem no OBS',
  cenasSemPalco: 'Cenas no OBS: o palco não está conectado',
  cenasDesconhecidas: 'Cenas no OBS: situação desconhecida',
  cenasAusentes: (n: number): string => `${n} ${plural(n, 'cena cadastrada não existe', 'cenas cadastradas não existem')} no OBS: confira o nome no OBS e na Biblioteca.`,
  versao: 'Todos os aparelhos na versão do painel',
  versaoDiferente: (n: number): string => `${n} ${plural(n, 'aparelho está', 'aparelhos estão')} em outra versão do app: ${plural(n, 'recarregue-o', 'recarregue-os')}.`,
  bateria: (porcentagem: number): string => `Bateria do celular de gravação em ${porcentagem}%`,
  bateriaBaixa: (porcentagem: number): string => `Bateria do celular de gravação em ${porcentagem}%: ligue o carregador.`,
  bateriaSemInformacao: 'Bateria do celular de gravação: o navegador não informa',
  bateriaSemCelular: 'Bateria do celular de gravação: o celular de gravação não está conectado',
  bateriaDesconhecida: 'Bateria do celular de gravação: situação desconhecida',
})

const T = TEXTO_DO_CHECKLIST_NOVO
const pronto = (texto: string): ItemDoChecklistNovo => ({ texto, situacao: 'pronto' })
const pendente = (texto: string): ItemDoChecklistNovo => ({ texto, situacao: 'pendente' })

/**
 * "Projeto do Supabase acordado" (D8; revisão 1, I5): pronto se a última resposta com sucesso de uma consulta da aba tem
 * **no máximo** `FRESCOR_DO_PROJETO_MS`. Nenhuma resposta, instante não finito ou resposta "no futuro" (o relógio voltou)
 * → pendente.
 */
export function itemDoProjeto(ultimaRespostaEm: number | null, agora: number): ItemDoChecklistNovo {
  if (ultimaRespostaEm === null) return pendente(T.projetoSemResposta)
  const idade = agora - ultimaRespostaEm
  return Number.isFinite(idade) && idade >= 0 && idade <= FRESCOR_DO_PROJETO_MS ? pronto(T.projeto) : pendente(T.projetoSemResposta)
}

/**
 * "Cenas cadastradas existem no OBS" (D8): o `cenasAusentes` da situação do OBS do palco. `undefined` = palco fora;
 * `null` (ou fora de inteiro não negativo) = desconhecido; os dois pendentes. Pronto só com `0`.
 */
export function itemDasCenas(cenasAusentes: number | null | undefined): ItemDoChecklistNovo {
  if (cenasAusentes === undefined) return pendente(T.cenasSemPalco)
  if (cenasAusentes === null || !Number.isSafeInteger(cenasAusentes) || cenasAusentes < 0) return pendente(T.cenasDesconhecidas)
  return cenasAusentes === 0 ? pronto(T.cenas) : pendente(T.cenasAusentes(cenasAusentes))
}

/**
 * "Todos os aparelhos na versão do painel" (D7): pronto se toda versão dos outros é igual à `minha` (nenhum outro aparelho
 * também é pronto: nada a recarregar); `null` (aparelho sem versão, como uma página da E5) conta como diferente.
 */
export function itemDaVersao(minha: Versao, outras: readonly (Versao | null)[]): ItemDoChecklistNovo {
  const diferentes = outras.filter((v) => v !== minha).length
  return diferentes === 0 ? pronto(T.versao) : pendente(T.versaoDiferente(diferentes))
}

/** Porcentagem inteira **para baixo** (0,199 → 19): o número mostrado nunca contradiz a situação do item. */
function porcentagem(bateria: number): number {
  return Math.floor(bateria * 100 + 1e-9)
}

const bateriaValida = (b: number): boolean => Number.isFinite(b) && b >= 0 && b <= 1

/**
 * "Bateria do celular de gravação" (D8): pendente abaixo de `BATERIA_MINIMA` (decidido pela porcentagem inteira mostrada); `null` (o navegador não informa) → **pronto**
 * com a frase (nada a conferir); `undefined` (celular fora) → pendente; fora de 0..1 → desconhecida, pendente.
 */
export function itemDaBateria(bateria: number | null | undefined): ItemDoChecklistNovo {
  if (bateria === undefined) return pendente(T.bateriaSemCelular)
  if (bateria === null) return pronto(T.bateriaSemInformacao)
  if (!bateriaValida(bateria)) return pendente(T.bateriaDesconhecida)
  // a situação sai da própria porcentagem mostrada (revisão N1): texto e situação nunca se contradizem
  const pct = porcentagem(bateria)
  return pct < Math.round(BATERIA_MINIMA * 100) ? pendente(T.bateriaBaixa(pct)) : pronto(T.bateria(pct))
}

/**
 * Resumo do topo do checklist (D8): **pronto só se todo automático estiver pronto e todo fixo marcado**. `pendentes` =
 * automáticos pendentes + fixos não marcados. A lista vazia de automáticos (sem episódio) é desconhecida e conta como
 * uma pendência; marcações fora da forma (negativa, fração, acima do total) também (nunca "pronto").
 */
export function resumoDoChecklist(automaticos: readonly ItemDoChecklistNovo[], marcados: number, totalFixos: number): { situacao: 'pronto' | 'pendente'; pendentes: number } {
  const marcacoesValidas = Number.isSafeInteger(marcados) && Number.isSafeInteger(totalFixos) && marcados >= 0 && totalFixos >= 0 && marcados <= totalFixos
  const fixos = marcacoesValidas ? totalFixos - marcados : 1
  const automaticosPendentes = automaticos.length === 0 ? 1 : automaticos.filter((i) => i.situacao !== 'pronto').length
  const pendentes = fixos + automaticosPendentes
  return { situacao: pendentes === 0 ? 'pronto' : 'pendente', pendentes }
}

/** Os dados que a aba junta para o resumo do ensaio (D9). Só tipos e situações: nenhum nome, rótulo, id ou título. */
export interface DadosDoEnsaio {
  quando: Date
  versao: Versao
  modo: 'ao_vivo' | 'teste' | null
  itens: readonly ItemDoChecklistNovo[]
  dispositivos: readonly {
    tipo: TipoDeDispositivo
    conectado: boolean
    versaoIgual: boolean | null
    video: SituacaoDoVideo | null
    gestos: SituacaoDosGestos | null
  }[]
  acoes: readonly EntradaDoRegistro[]
}

const TIPOS: readonly TipoDeDispositivo[] = Object.freeze(['camera', 'obs_palco', 'obs_camera'] as const)
const daLista = <V extends string>(v: unknown, lista: readonly V[]): v is V => typeof v === 'string' && (lista as readonly string[]).includes(v)

/** uuid (qualquer caixa) e e-mail: tirados do texto dos itens, a única parte livre do resumo (defesa em profundidade). */
const PARECE_UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
const PARECE_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g
const semIdentificador = (texto: string): string => texto.replace(PARECE_EMAIL, '[omitido]').replace(PARECE_UUID, '[omitido]')

const doisDigitos = (n: number): string => String(n).padStart(2, '0')

function dataLocal(d: Date): string {
  if (Number.isNaN(d.getTime())) return 'desconhecida'
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`
}

function frasesDoVideo(video: unknown): string {
  if (video === null) return ''
  const v = lerSituacaoDoVideo(video)
  if (v === null) return '; vídeo em situação desconhecida'
  const tela = v.telaLigada === null ? 'tela desconhecida' : v.telaLigada === 'travada' ? 'tela travada' : 'tela sem trava'
  const bateria = v.bateria === null ? 'bateria não informada' : `bateria ${porcentagem(v.bateria)}%`
  return `; vídeo ${v.estado}, ${tela}, ${bateria}`
}

function frasesDosGestos(gestos: unknown): string {
  if (gestos === null) return ''
  const g = lerSituacaoDosGestos(gestos)
  if (g === null) return '; gestos em situação desconhecida'
  // arredondados como na lista de dispositivos da aba (`numeroDosGestos`, VER-067)
  const numeros = [g.quadrosPorSegundo === null ? null : `${Math.round(g.quadrosPorSegundo)} quadros/s`, g.msPorQuadro === null ? null : `${Math.round(g.msPorQuadro)} ms por quadro`].filter((x) => x !== null)
  return `; gestos ${[g.estado, ...numeros].join(', ')}`
}

function linhaDoDispositivo(d: DadosDoEnsaio['dispositivos'][number]): string {
  const tipo = daLista(d.tipo, TIPOS) ? d.tipo : 'tipo desconhecido'
  if (d.conectado !== true) return `- ${tipo}: não conectado`
  const versao = d.versaoIgual === true ? 'versão igual à do painel' : d.versaoIgual === false ? 'versão diferente da do painel' : 'versão desconhecida'
  return `- ${tipo}: conectado; ${versao}${frasesDoVideo(d.video)}${frasesDosGestos(d.gestos)}`
}

/**
 * Texto do "Copiar resumo do ensaio" (D9), puro: data e hora local, versão do painel, modo, cada item com a situação, cada
 * dispositivo **por tipo** (conectado, versão igual ou não, situação do vídeo com a bateria arredondada para baixo, situação
 * dos gestos com quadros/s e ms por quadro) e a **contagem** das ações carregadas por origem e ação ("gesto/clipe: 2").
 * Nenhum nome, e-mail, rótulo, uid, id ou título: dos dispositivos e das ações só se leem campos de lista fechada (relidos
 * por `lerSituacaoDoVideo`, `lerSituacaoDosGestos` e as listas de tipo, origem e ação), a versão passa por `lerVersao` e o
 * texto dos itens (frases fixas da aba) sai sem nada com forma de uuid ou de e-mail.
 */
export function resumoDoEnsaio(d: DadosDoEnsaio): string {
  const contagem = new Map<string, number>()
  for (const a of d.acoes) {
    const chave = `${daLista(a.origem, ORIGENS) ? a.origem : 'outra'}/${daLista(a.acao, ACOES) ? a.acao : 'outra'}`
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1)
  }
  const modo = d.modo === 'ao_vivo' ? 'ao vivo' : d.modo === 'teste' ? 'teste' : 'sem episódio ativo'
  return [
    'Resumo do ensaio (RevoCast Câmeras)',
    `Data: ${dataLocal(d.quando)}`,
    `Versão do painel: ${lerVersao(d.versao) ?? 'desconhecida'}`,
    `Modo: ${modo}`,
    'Checklist:',
    ...d.itens.map((i) => `- ${i.situacao === 'pronto' ? 'pronto' : 'pendente'}: ${semIdentificador(String(i.texto))}`),
    'Dispositivos:',
    ...d.dispositivos.map(linhaDoDispositivo),
    `Ações: ${d.acoes.length} ${plural(d.acoes.length, 'ação carregada', 'ações carregadas')} na tela`,
    ...[...contagem].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([chave, n]) => `- ${chave}: ${n}`),
  ].join('\n')
}

/**
 * A versão como as telas a mostram (PLA-007, D7; Tarefa 6): no selo da tecla `s` das Fontes do OBS (só com a saída
 * parada, a guarda da rota), no status de 3 s do toque no `/camera` e no rodapé do checklist da aba Ao vivo. Frase fixa;
 * a versão passa por `lerVersao` (fora da forma → "desconhecida").
 */
export function fraseDaVersao(versao: unknown): string {
  return `Versão do app: ${lerVersao(versao) ?? 'desconhecida'}`
}
