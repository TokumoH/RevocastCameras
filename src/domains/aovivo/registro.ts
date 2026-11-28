import type { TipoDeDispositivo } from '../acesso/dispositivos'
import type { AcaoDoGesto } from '../preparacao/gestos'
import { UUID } from '../preparacao/midia'

/*
 * Entrada do registro de ações (PLA-007, D2, D5, D6). A escrita é só do banco (`registrar_acao`, que põe origem, modo e
 * hora); a leitura é a função paginada `registro_do_episodio`, que devolve no máximo `LIMITE_DO_REGISTRO` linhas por
 * chamada, em `criado_em desc, id desc`, com os nomes de membro e dispositivo só para `equipe`/`admin` (D5). Mesmo vindo
 * do banco, cada linha é conferida aqui antes de ir à tela (como os leitores de `mensagens.ts`): objeto simples, exatamente
 * as 17 colunas da função (nunca `__proto__`), cada campo conferido e o objeto **novo** montado campo a campo. Fora da
 * forma → `null`.
 */

/** Linhas pedidas pela tela a cada página (D5). */
export const TAMANHO_DA_PAGINA = 50

/** Teto de `p_limite` em `registro_do_episodio` (D5); o teste cruzado `e6-limite-igual-ao-do-dominio` prende os dois. */
export const LIMITE_DO_REGISTRO = 100

/** Linhas que a tela guarda; acima disso as mais antigas saem (D6). */
export const MAXIMO_NA_TELA = 500

/**
 * Cursor da página seguinte (D5): o `criado_em` **em texto, como o PostgREST o devolveu** (com microssegundos; um `Date`
 * perderia os microssegundos e a página repetiria ou pularia linhas) e o `id` da última linha lida.
 */
export interface CursorDoRegistro {
  antesEm: string
  antesId: string
}

/** Quem fez: o membro (toque; nome nulo para `apresentadora`, D5) ou o dispositivo (gesto; tipo e rótulo nulos idem). */
export type AutorNaEntrada = { tipo: 'membro'; nome: string | null } | { tipo: 'dispositivo'; dispositivo: TipoDeDispositivo | null; rotulo: string | null }

/** Uma linha do registro na tela. O alvo é nulo sem alvo ou com o item apagado depois (`on delete set null`). */
export interface EntradaDoRegistro {
  id: string
  /** O texto do PostgREST, sem conversão (é ele que vai no cursor). */
  criadoEm: string
  origem: 'toque' | 'gesto'
  acao: Exclude<AcaoDoGesto, 'nenhuma'>
  teste: boolean
  cena: { id: string; nome: string | null } | null
  som: { id: string; rotulo: string | null; emoji: string | null } | null
  aviso: { id: string; titulo: string | null } | null
  autor: AutorNaEntrada
}

/** As colunas de `registro_do_episodio` (D5), na ordem da função. */
const COLUNAS: readonly string[] = Object.freeze([
  'id',
  'criado_em',
  'origem',
  'acao',
  'teste',
  'cena_id',
  'cena_nome',
  'som_id',
  'som_rotulo',
  'som_emoji',
  'aviso_id',
  'aviso_titulo',
  'membro_id',
  'membro_nome',
  'dispositivo_id',
  'dispositivo_tipo',
  'dispositivo_rotulo',
])

export const ACOES: readonly Exclude<AcaoDoGesto, 'nenhuma'>[] = Object.freeze(['clipe', 'marcador', 'cena', 'som', 'proximo_aviso', 'ocultar_aviso', 'proxima_cena'] as const)
const TIPOS: readonly TipoDeDispositivo[] = Object.freeze(['camera', 'obs_palco', 'obs_camera'] as const)

/** `timestamptz` em ISO 8601 como o PostgREST devolve: até 6 casas de fração e fuso `Z` ou `±HH:MM`. */
const INSTANTE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2}):(\d{2}))$/

/**
 * O instante do texto como `[milissegundos desde 1970 em UTC, microssegundos dentro do milissegundo]`, ou `null` se o texto
 * não é um instante ISO válido (dia 30 de fevereiro, hora 24, fuso além de ±23:59). Os microssegundos ficam à parte para a
 * ordem da tela seguir a do banco mesmo com duas linhas no mesmo milissegundo.
 */
function instante(texto: string): [number, number] | null {
  const p = INSTANTE.exec(texto)
  if (p === null) return null
  const [ano, mes, dia, hora, minuto, segundo] = p.slice(1, 7).map(Number)
  const fracao = (p[7] ?? '').padEnd(6, '0')
  const utc = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo)
  const d = new Date(utc)
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia || d.getUTCHours() !== hora || d.getUTCMinutes() !== minuto || d.getUTCSeconds() !== segundo) {
    return null
  }
  let fuso = 0
  if (p[8] !== 'Z') {
    const [h, m] = [Number(p[10]), Number(p[11])]
    if (h > 23 || m > 59) return null
    fuso = (p[9] === '-' ? -1 : 1) * (h * 60 + m) * 60_000
  }
  return [utc - fuso + Number(fracao.slice(0, 3)), Number(fracao.slice(3))]
}

const ehUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)
const uuidOuNulo = (v: unknown): v is string | null => v === null || ehUuid(v)
const textoOuNulo = (v: unknown): v is string | null => v === null || typeof v === 'string'

/**
 * Lê uma linha de `registro_do_episodio` (D5), campo a campo, na forma exata da função: objeto simples (protótipo
 * `Object.prototype` ou nulo), exatamente as 17 colunas como chaves próprias (nenhuma a mais, nenhum `__proto__` ou
 * símbolo); `id` e os `*_id` em uuid minúsculo; `criado_em` instante ISO (guardado como veio); `origem` `toque` ou
 * `gesto`; ação entre as 7 (nunca `nenhuma`); `teste` booleano; nomes texto ou nulo, e nulos quando o id do alvo é nulo
 * (o `left join`); toque com membro e sem dispositivo, gesto com dispositivo e sem membro (nem nome de membro); tipo do
 * dispositivo entre os 3 ou nulo. Devolve objeto novo; fora da forma → `null`.
 */
export function lerEntradaDoRegistro(linha: unknown): EntradaDoRegistro | null {
  if (typeof linha !== 'object' || linha === null || Array.isArray(linha)) return null
  const prototipo: unknown = Object.getPrototypeOf(linha)
  if (prototipo !== Object.prototype && prototipo !== null) return null
  const chaves = Reflect.ownKeys(linha)
  if (chaves.length !== COLUNAS.length || !chaves.every((c) => typeof c === 'string' && COLUNAS.includes(c))) return null
  const l = linha as Record<string, unknown>
  const { id, criado_em, origem, acao, teste } = l
  if (!ehUuid(id) || typeof criado_em !== 'string' || instante(criado_em) === null) return null
  if ((origem !== 'toque' && origem !== 'gesto') || !ACOES.includes(acao as never) || typeof teste !== 'boolean') return null
  const { cena_id, cena_nome, som_id, som_rotulo, som_emoji, aviso_id, aviso_titulo } = l
  if (!uuidOuNulo(cena_id) || !textoOuNulo(cena_nome) || (cena_id === null && cena_nome !== null)) return null
  if (!uuidOuNulo(som_id) || !textoOuNulo(som_rotulo) || !textoOuNulo(som_emoji) || (som_id === null && (som_rotulo !== null || som_emoji !== null))) return null
  if (!uuidOuNulo(aviso_id) || !textoOuNulo(aviso_titulo) || (aviso_id === null && aviso_titulo !== null)) return null
  const { membro_id, membro_nome, dispositivo_id, dispositivo_tipo, dispositivo_rotulo } = l
  if (!textoOuNulo(membro_nome) || !textoOuNulo(dispositivo_rotulo) || (dispositivo_tipo !== null && !TIPOS.includes(dispositivo_tipo as never))) return null
  let autor: AutorNaEntrada
  if (origem === 'toque') {
    if (!ehUuid(membro_id) || dispositivo_id !== null || dispositivo_tipo !== null || dispositivo_rotulo !== null) return null
    autor = { tipo: 'membro', nome: membro_nome }
  } else {
    if (!ehUuid(dispositivo_id) || membro_id !== null || membro_nome !== null) return null
    autor = { tipo: 'dispositivo', dispositivo: dispositivo_tipo as TipoDeDispositivo | null, rotulo: dispositivo_rotulo }
  }
  return {
    id,
    criadoEm: criado_em,
    origem,
    acao: acao as Exclude<AcaoDoGesto, 'nenhuma'>,
    teste,
    cena: cena_id === null ? null : { id: cena_id, nome: cena_nome },
    som: som_id === null ? null : { id: som_id, rotulo: som_rotulo, emoji: som_emoji },
    aviso: aviso_id === null ? null : { id: aviso_id, titulo: aviso_titulo },
    autor,
  }
}

/** O cursor da página seguinte: o `criadoEm` (texto do PostgREST) e o `id` da última entrada; lista vazia → `null`. */
export function cursorDepois(entradas: readonly EntradaDoRegistro[]): CursorDoRegistro | null {
  const ultima = entradas.at(-1)
  return ultima === undefined ? null : { antesEm: ultima.criadoEm, antesId: ultima.id }
}

/** Ordem do banco (D5): `criado_em desc`, pelo instante com microssegundos; empate por `id desc` (uuid minúsculo: a ordem do texto é a do Postgres). */
function maisNovaPrimeiro(a: EntradaDoRegistro, b: EntradaDoRegistro): number {
  // entradas lidas por `lerEntradaDoRegistro` sempre têm instante válido; outra (programação errada) vai para o fim
  const [ia, ib] = [instante(a.criadoEm) ?? [-Infinity, 0], instante(b.criadoEm) ?? [-Infinity, 0]]
  if (ia[0] !== ib[0]) return ib[0] > ia[0] ? 1 : -1
  if (ia[1] !== ib[1]) return ib[1] - ia[1]
  return a.id === b.id ? 0 : a.id < b.id ? 1 : -1
}

/**
 * Junta uma página nova às entradas da tela (D6): `topo` (releitura da primeira página) ou `fim` ("Mostrar mais antigas").
 * Sem `id` repetido (fica a cópia que vem primeiro na junção: no topo, a lida agora; no fim, a que já estava), em
 * `criado_em desc, id desc`, e no máximo `MAXIMO_NA_TELA` (saem as mais antigas, também no `fim`). Lista nova; as de
 * entrada não mudam.
 */
export function juntarEntradas(atuais: readonly EntradaDoRegistro[], novas: readonly EntradaDoRegistro[], onde: 'topo' | 'fim'): EntradaDoRegistro[] {
  const vistas = new Set<string>()
  const juntas: EntradaDoRegistro[] = []
  for (const e of onde === 'topo' ? [...novas, ...atuais] : [...atuais, ...novas]) {
    if (vistas.has(e.id)) continue
    vistas.add(e.id)
    juntas.push(e)
  }
  return juntas.sort(maisNovaPrimeiro).slice(0, MAXIMO_NA_TELA)
}

/**
 * As origens de uma entrada (D2), lista fechada. Com `ACOES` (as 7 ações gravadas, nunca `nenhuma`), é a única fonte das
 * listas que o resumo do ensaio usa para contar as ações (`checklist.ts`, VER-072, revisão N4).
 */
export const ORIGENS: readonly EntradaDoRegistro['origem'][] = Object.freeze(['toque', 'gesto'] as const)

/**
 * O cursor de uma linha **crua** de `registro_do_episodio` (PLA-007, Tarefa 4; revisão da T2, I1): só o `id` (uuid
 * minúsculo) e o `criado_em` (instante ISO, o texto do PostgREST, sem conversão), sem conferir o resto da forma. O adaptador
 * tira o cursor da última linha crua da página **antes** do leitor estrito, para uma linha descartada não fazer o cursor
 * recuar nem esconder as linhas mais antigas. Objeto que não é simples, getter ou campo fora da forma → `null`; nunca lança.
 */
export function cursorDaLinha(linha: unknown): CursorDoRegistro | null {
  try {
    if (typeof linha !== 'object' || linha === null || Array.isArray(linha)) return null
    const prototipo: unknown = Object.getPrototypeOf(linha)
    if (prototipo !== Object.prototype && prototipo !== null) return null
    const [id, criadoEm] = ['id', 'criado_em'].map((c) => Object.getOwnPropertyDescriptor(linha, c))
    if (id === undefined || criadoEm === undefined || !Object.hasOwn(id, 'value') || !Object.hasOwn(criadoEm, 'value')) return null
    if (!ehUuid(id.value) || typeof criadoEm.value !== 'string' || instante(criadoEm.value) === null) return null
    return { antesEm: criadoEm.value, antesId: id.value }
  } catch {
    return null
  }
}
