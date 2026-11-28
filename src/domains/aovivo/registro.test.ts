import { describe, test, expect } from 'vitest'
import { LIMITE_DO_REGISTRO, MAXIMO_NA_TELA, TAMANHO_DA_PAGINA, cursorDaLinha, cursorDepois, juntarEntradas, lerEntradaDoRegistro, type EntradaDoRegistro } from './registro'

const ID = 'aa000000-0000-4000-8000-000000000001'
const CENA = 'c0000000-0000-4000-8000-00000000000a'
const SOM = '50000000-0000-4000-8000-000000000001'
const AVISO = 'f0000000-0000-4000-8000-000000000001'
const MEMBRO = 'a0000000-0000-4000-8000-000000000001'
const DISPOSITIVO = '0d000000-0000-4000-8000-0000000000d1'
/** O texto que o PostgREST devolve para `timestamptz` (com microssegundos): é ele que volta ao banco no cursor. */
const CRIADO_EM = '2026-11-28T19:00:00.123456+00:00'

/** Uma linha de `registro_do_episodio` como o PostgREST a devolve (D5): toque de cena da Ana, lido por `equipe`. */
const toque = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: ID,
  criado_em: CRIADO_EM,
  origem: 'toque',
  acao: 'cena',
  teste: false,
  cena_id: CENA,
  cena_nome: 'Abertura',
  som_id: null,
  som_rotulo: null,
  som_emoji: null,
  aviso_id: null,
  aviso_titulo: null,
  membro_id: MEMBRO,
  membro_nome: 'Ana',
  dispositivo_id: null,
  dispositivo_tipo: null,
  dispositivo_rotulo: null,
  ...extra,
})

/** Gesto de som da câmera, lido por `equipe`. */
const gesto = (extra: Record<string, unknown> = {}): Record<string, unknown> =>
  toque({
    origem: 'gesto',
    acao: 'som',
    teste: true,
    cena_id: null,
    cena_nome: null,
    som_id: SOM,
    som_rotulo: 'Aplauso',
    som_emoji: '👏',
    membro_id: null,
    membro_nome: null,
    dispositivo_id: DISPOSITIVO,
    dispositivo_tipo: 'camera',
    dispositivo_rotulo: 'Celular 1',
    ...extra,
  })

const base = { id: ID, criadoEm: CRIADO_EM, cena: null, som: null, aviso: null }

describe('entrada do registro (PLA-007, D2, D5)', () => {
  test.each<[string, Record<string, unknown>, EntradaDoRegistro]>([
    [
      'toque com nome (equipe/admin)',
      toque(),
      { ...base, origem: 'toque', acao: 'cena', teste: false, cena: { id: CENA, nome: 'Abertura' }, autor: { tipo: 'membro', nome: 'Ana' } },
    ],
    [
      'toque sem nome (apresentadora, D5)',
      toque({ membro_nome: null, acao: 'proximo_aviso', cena_id: null, cena_nome: null, aviso_id: AVISO, aviso_titulo: 'Inscreva-se' }),
      { ...base, origem: 'toque', acao: 'proximo_aviso', teste: false, aviso: { id: AVISO, titulo: 'Inscreva-se' }, autor: { tipo: 'membro', nome: null } },
    ],
    [
      'gesto com rótulo',
      gesto(),
      {
        ...base,
        origem: 'gesto',
        acao: 'som',
        teste: true,
        som: { id: SOM, rotulo: 'Aplauso', emoji: '👏' },
        autor: { tipo: 'dispositivo', dispositivo: 'camera', rotulo: 'Celular 1' },
      },
    ],
    [
      'gesto sem rótulo (apresentadora) e sem alvo, com o item apagado depois (alvo nulo)',
      gesto({ acao: 'clipe', som_id: null, som_rotulo: null, som_emoji: null, dispositivo_tipo: null, dispositivo_rotulo: null }),
      { ...base, origem: 'gesto', acao: 'clipe', teste: true, autor: { tipo: 'dispositivo', dispositivo: null, rotulo: null } },
    ],
    [
      'criado_em sem fração e em Z; cena sem nome',
      toque({ criado_em: '2026-11-28T19:00:00Z', cena_nome: null }),
      { ...base, criadoEm: '2026-11-28T19:00:00Z', origem: 'toque', acao: 'cena', teste: false, cena: { id: CENA, nome: null }, autor: { tipo: 'membro', nome: 'Ana' } },
    ],
  ])('le-entrada-do-registro aceita: %s', (_caso, linha, esperado) => {
    expect(lerEntradaDoRegistro(linha)).toEqual(esperado)
  })

  class LinhaDeClasse {
    constructor() {
      Object.assign(this, toque())
    }
  }
  const semChave = (chave: string) => {
    const l = toque()
    delete l[chave]
    return l
  }

  test.each<[string, unknown]>([
    ['nulo', null],
    ['lista', [toque()]],
    ['texto', 'linha'],
    ['chave extra', toque({ gesto_id: ID })],
    ['chave faltando', semChave('dispositivo_rotulo')],
    ['__proto__ como chave própria (JSON.parse)', JSON.parse(JSON.stringify(toque()).replace('{', '{"__proto__":{"teste":true},'))],
    ['objeto com protótipo de classe', new LinhaDeClasse()],
    ['chave símbolo', Object.assign(toque(), { [Symbol('x')]: 1 })],
    ['id fora da forma (maiúsculas)', toque({ id: ID.toUpperCase() })],
    ['id que não é uuid', toque({ id: 'x' })],
    ['cena_id fora da forma', toque({ cena_id: `${CENA}0` })],
    ['membro_id fora da forma', toque({ membro_id: 'ana' })],
    ['dispositivo_id fora da forma', gesto({ dispositivo_id: 42 })],
    ['criado_em que não é data ISO', toque({ criado_em: '28/11/2026 19:00' })],
    ['criado_em infinity', toque({ criado_em: 'infinity' })],
    ['criado_em com dia inexistente', toque({ criado_em: '2026-02-30T19:00:00+00:00' })],
    ['criado_em com hora 24', toque({ criado_em: '2026-11-28T24:00:00+00:00' })],
    ['criado_em sem fuso', toque({ criado_em: '2026-11-28T19:00:00.123456' })],
    ['criado_em com fuso +24:00', toque({ criado_em: '2026-11-28T19:00:00+24:00' })],
    ['criado_em com fuso +23:60', toque({ criado_em: '2026-11-28T19:00:00+23:60' })],
    ['criado_em com fração de 7 dígitos', toque({ criado_em: '2026-11-28T19:00:00.1234567+00:00' })],
    ['criado_em Date', toque({ criado_em: new Date('2026-11-28T19:00:00Z') })],
    ['origem fora de toque/gesto', toque({ origem: 'painel' })],
    ['ação nenhuma', toque({ acao: 'nenhuma', cena_id: null, cena_nome: null })],
    ['ação fora da lista', toque({ acao: 'aviso' })],
    ['teste que não é booleano', toque({ teste: 'false' })],
    ['toque com dispositivo_id', toque({ dispositivo_id: DISPOSITIVO })],
    ['toque sem membro_id', toque({ membro_id: null })],
    ['toque com dispositivo_tipo', toque({ dispositivo_tipo: 'camera' })],
    ['toque com dispositivo_rotulo', toque({ dispositivo_rotulo: 'x' })],
    ['gesto com membro_id', gesto({ membro_id: MEMBRO })],
    ['gesto sem dispositivo_id', gesto({ dispositivo_id: null })],
    ['gesto com membro_nome', gesto({ membro_nome: 'Ana' })],
    ['dispositivo_tipo fora da lista', gesto({ dispositivo_tipo: 'painel' })],
    ['som_emoji que não é texto nem nulo', gesto({ som_emoji: 1 })],
    ['som_rotulo que não é texto nem nulo', gesto({ som_rotulo: ['Aplauso'] })],
    ['membro_nome que não é texto nem nulo', toque({ membro_nome: { nome: 'Ana' } })],
    ['cena_nome sem cena_id', toque({ cena_id: null })],
    ['som_emoji sem som_id', gesto({ som_id: null, som_rotulo: null })],
    ['aviso_titulo sem aviso_id', toque({ aviso_titulo: 'x' })],
  ])('le-entrada-do-registro recusa: %s', (_caso, linha) => {
    expect(lerEntradaDoRegistro(linha)).toBeNull()
  })

  test('le-entrada-do-registro devolve objeto novo, campo a campo', () => {
    const linha = gesto()
    const lida = lerEntradaDoRegistro(linha)
    expect(lida).not.toBeNull()
    expect(lida).not.toBe(linha)
    expect(Object.keys(lida!).sort()).toEqual(['acao', 'autor', 'aviso', 'cena', 'criadoEm', 'id', 'origem', 'som', 'teste'])
    expect(Object.getPrototypeOf(lida)).toBe(Object.prototype)
    // mudar a linha depois não muda a entrada
    linha.som_rotulo = 'outro'
    linha.dispositivo_rotulo = 'outro'
    expect(lida!.som).toEqual({ id: SOM, rotulo: 'Aplauso', emoji: '👏' })
    expect(lida!.autor).toEqual({ tipo: 'dispositivo', dispositivo: 'camera', rotulo: 'Celular 1' })
  })
})

/** Entrada mínima com o instante e o id dados (o id `n` em hexadecimal no fim, para a ordem por id). */
function entrada(n: number, criadoEm: string): EntradaDoRegistro {
  return {
    id: `aa000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`,
    criadoEm,
    origem: 'toque',
    acao: 'clipe',
    teste: false,
    cena: null,
    som: null,
    aviso: null,
    autor: { tipo: 'membro', nome: 'Ana' },
  }
}
/** A entrada `n` a `n` segundos depois de um instante fixo (n maior = mais nova). */
const nova = (n: number) => entrada(n, new Date(Date.UTC(2026, 10, 28, 19, 0, 0) + n * 1000).toISOString().replace('Z', '+00:00'))
const ids = (es: readonly EntradaDoRegistro[]) => es.map((e) => e.id)
const lista = (...ns: number[]) => ns.map(nova)

describe('cursor e junção do registro (PLA-007, D5, D6)', () => {
  test('cursor-da-ultima: o criado_em em texto (com microssegundos) e o id da última; vazia → null', () => {
    const ultima = entrada(1, CRIADO_EM)
    expect(cursorDepois([nova(3), nova(2), ultima])).toEqual({ antesEm: CRIADO_EM, antesId: ultima.id })
    expect(cursorDepois([])).toBeNull()
    // um objeto novo, só com os dois campos
    expect(Object.keys(cursorDepois([ultima])!).sort()).toEqual(['antesEm', 'antesId'])
  })

  test('juntar-sem-repetir: topo e fim, com uma entrada repetida', () => {
    // topo: a página nova (5, 4, 3) sobre as atuais (3, 2, 1); a 3 aparece uma vez
    const topo = juntarEntradas(lista(3, 2, 1), lista(5, 4, 3), 'topo')
    expect(ids(topo)).toEqual(ids(lista(5, 4, 3, 2, 1)))
    // fim: a página seguinte (3, 2, 1) depois das atuais (5, 4, 3)
    const fim = juntarEntradas(lista(5, 4, 3), lista(3, 2, 1), 'fim')
    expect(ids(fim)).toEqual(ids(lista(5, 4, 3, 2, 1)))
    // na repetição fica a cópia que vem primeiro na junção: no topo, a lida agora; no fim, a que já estava na tela
    const relida = { ...nova(3), cena: { id: CENA, nome: 'Renomeada' } }
    expect(juntarEntradas(lista(3, 2), [relida], 'topo').find((e) => e.id === relida.id)?.cena).toEqual({ id: CENA, nome: 'Renomeada' })
    expect(juntarEntradas(lista(3, 2), [relida], 'fim').find((e) => e.id === relida.id)?.cena).toBeNull()
    // as listas de entrada não mudam
    const atuais = lista(2, 1)
    juntarEntradas(atuais, lista(4, 3), 'topo')
    expect(ids(atuais)).toEqual(ids(lista(2, 1)))
  })

  test('juntar-na-ordem-do-banco: criado_em desc pelo instante (microssegundos e fuso), empate por id desc', () => {
    // o id de `a` é o maior: só os microssegundos a põem depois de `b` e `d1` (sem eles, o empate por id a poria antes)
    const a = entrada(5, '2026-11-28T19:00:00.000001+00:00')
    const b = entrada(2, '2026-11-28T19:00:00.000002+00:00') // mesmo milissegundo, 1 µs depois
    const c = entrada(3, '2026-11-28T16:00:00.5-03:00') // = 19:00:00.5 em UTC
    const d1 = entrada(4, '2026-11-28T19:00:00.000002+00:00') // mesmo instante de b, id maior
    expect(ids(juntarEntradas([a, b], [c, d1], 'fim'))).toEqual(ids([c, d1, b, a]))
  })

  test('juntar-respeita-o-maximo: 520 entradas → 500, as mais antigas saem', () => {
    const atuais = Array.from({ length: MAXIMO_NA_TELA }, (_, i) => nova(MAXIMO_NA_TELA - i)) // 500 … 1
    const maisNovas = Array.from({ length: 20 }, (_, i) => nova(MAXIMO_NA_TELA + 20 - i)) // 520 … 501
    const topo = juntarEntradas(atuais, maisNovas, 'topo')
    expect(topo).toHaveLength(MAXIMO_NA_TELA)
    expect(topo[0].id).toBe(nova(520).id)
    expect(topo.at(-1)?.id).toBe(nova(21).id) // 1 … 20 saíram
    // no fim também é a mais antiga que sai (D6: o botão continua pedindo pelo cursor guardado)
    const maisAntigas = Array.from({ length: 20 }, (_, i) => entrada(1000 + i, '2026-11-28T18:00:00+00:00'))
    const fim = juntarEntradas(atuais, maisAntigas, 'fim')
    expect(ids(fim)).toEqual(ids(atuais))
  })

  test('pagina-cabe-no-limite: TAMANHO_DA_PAGINA <= LIMITE_DO_REGISTRO; valores da D5/D6', () => {
    expect(TAMANHO_DA_PAGINA).toBeLessThanOrEqual(LIMITE_DO_REGISTRO)
    expect([TAMANHO_DA_PAGINA, LIMITE_DO_REGISTRO, MAXIMO_NA_TELA]).toEqual([50, 100, 500])
  })
})

describe('cursor da linha crua (PLA-007, Tarefa 4; revisão da T2, I1)', () => {
  test('cursor-da-linha-crua: só id e criado_em, mesmo com o resto fora da forma; o texto como veio', () => {
    expect(cursorDaLinha(toque())).toEqual({ antesEm: CRIADO_EM, antesId: ID })
    // o resto fora da forma (a linha que o leitor estrito descarta) não impede o cursor
    expect(lerEntradaDoRegistro(toque({ origem: 'gesto', extra: 1 }))).toBeNull()
    expect(cursorDaLinha(toque({ origem: 'gesto', extra: 1 }))).toEqual({ antesEm: CRIADO_EM, antesId: ID })
    expect(cursorDaLinha({ id: ID, criado_em: '2026-11-28T19:00:00Z' })).toEqual({ antesEm: '2026-11-28T19:00:00Z', antesId: ID })
  })

  test.each<[string, unknown]>([
    ['nulo', null],
    ['texto', 'linha'],
    ['lista', [ID, CRIADO_EM]],
    ['sem id', { criado_em: CRIADO_EM }],
    ['sem criado_em', { id: ID }],
    ['id em maiúsculas', { id: ID.toUpperCase(), criado_em: CRIADO_EM }],
    ['criado_em fora do ISO', { id: ID, criado_em: '28/11/2026 19:00' }],
    ['criado_em impossível', { id: ID, criado_em: '2026-02-30T19:00:00Z' }],
    ['criado_em número', { id: ID, criado_em: 1_764_356_400_000 }],
    ['protótipo de classe', Object.assign(Object.create({ x: 1 }), { id: ID, criado_em: CRIADO_EM })],
    ['herdado', Object.create({ id: ID, criado_em: CRIADO_EM })],
    ['getter (nunca chamado)', Object.defineProperty({ criado_em: CRIADO_EM }, 'id', { get: () => ID, enumerable: true })],
    ['Proxy que lança', new Proxy({}, { getOwnPropertyDescriptor: () => { throw new Error('x') } })],
  ])('cursor-da-linha-crua: %s → null', (_nome, linha) => {
    expect(cursorDaLinha(linha)).toBeNull()
  })
})
