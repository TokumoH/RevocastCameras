import { describe, test, expect, vi } from 'vitest'
import {
  BATERIA_MINIMA,
  CONSULTA_DO_PROJETO_MS,
  FRESCOR_DO_PROJETO_MS,
  TEXTO_DO_CHECKLIST_NOVO,
  TIQUE_DO_CHECKLIST_MS,
  itemDaBateria,
  itemDasCenas,
  itemDaVersao,
  itemDoProjeto,
  lerVersao,
  lerVersaoDaMensagem,
  resumoDoChecklist,
  resumoDoEnsaio,
  type DadosDoEnsaio,
  type ItemDoChecklistNovo,
} from './checklist'
import { lerEstadoNoAr, lerPresenca } from './mensagens'
import type { EntradaDoRegistro } from './registro'

const T = TEXTO_DO_CHECKLIST_NOVO
const pronto = (texto: string): ItemDoChecklistNovo => ({ texto, situacao: 'pronto' })
const pendente = (texto: string): ItemDoChecklistNovo => ({ texto, situacao: 'pendente' })

describe('constantes do checklist (PLA-007, D8, D15)', () => {
  test('valores do plano', () => {
    expect(FRESCOR_DO_PROJETO_MS).toBe(30_000)
    expect(CONSULTA_DO_PROJETO_MS).toBe(20_000)
    expect(TIQUE_DO_CHECKLIST_MS).toBe(5_000)
    expect(BATERIA_MINIMA).toBe(0.2)
    // a consulta e o tique cabem no frescor: uma consulta perdida não deixa o item pendente
    expect(CONSULTA_DO_PROJETO_MS + TIQUE_DO_CHECKLIST_MS).toBeLessThanOrEqual(FRESCOR_DO_PROJETO_MS)
    expect(Object.isFrozen(T)).toBe(true)
  })
})

describe('projeto-sem-resposta-recente', () => {
  const AGORA = 1_800_000_000_000
  test('nulo → pendente; até 30 000 ms → pronto; depois → pendente', () => {
    expect(itemDoProjeto(null, AGORA)).toEqual(pendente(T.projetoSemResposta))
    expect(itemDoProjeto(AGORA, AGORA)).toEqual(pronto(T.projeto))
    expect(itemDoProjeto(AGORA - 29_999, AGORA)).toEqual(pronto(T.projeto))
    // o limite é "no máximo 30 000": exatamente 30 000 ainda vale
    expect(itemDoProjeto(AGORA - 30_000, AGORA)).toEqual(pronto(T.projeto))
    expect(itemDoProjeto(AGORA - 30_001, AGORA)).toEqual(pendente(T.projetoSemResposta))
  })

  test('resposta "no futuro" (relógio voltou) ou instante fora de número finito → pendente', () => {
    expect(itemDoProjeto(AGORA + 1, AGORA)).toEqual(pendente(T.projetoSemResposta))
    expect(itemDoProjeto(Number.NaN, AGORA)).toEqual(pendente(T.projetoSemResposta))
    expect(itemDoProjeto(AGORA, Number.NaN)).toEqual(pendente(T.projetoSemResposta))
    expect(itemDoProjeto(-Infinity, AGORA)).toEqual(pendente(T.projetoSemResposta))
  })
})

describe('cenas-ausentes', () => {
  test('palco fora (undefined) e desconhecido (null) → pendente; 2 → pendente com o número; 0 → pronto', () => {
    expect(itemDasCenas(undefined)).toEqual(pendente(T.cenasSemPalco))
    expect(itemDasCenas(null)).toEqual(pendente(T.cenasDesconhecidas))
    const duas = itemDasCenas(2)
    expect(duas.situacao).toBe('pendente')
    expect(duas.texto).toBe(T.cenasAusentes(2))
    expect(duas.texto).toContain('2')
    expect(itemDasCenas(1)).toEqual(pendente(T.cenasAusentes(1)))
    expect(T.cenasAusentes(1)).not.toBe(T.cenasAusentes(2).replace('2', '1'))
    expect(itemDasCenas(0)).toEqual(pronto(T.cenas))
  })

  test.each([[-1], [1.5], [Number.NaN], [Infinity]])('%s (fora da forma) → desconhecido, pendente', (n) => {
    expect(itemDasCenas(n)).toEqual(pendente(T.cenasDesconhecidas))
  })
})

describe('versao-diferente', () => {
  test('todas iguais → pronto; nenhuma outra → pronto; uma diferente ou null → pendente com a contagem', () => {
    expect(itemDaVersao('a1b2c3d', ['a1b2c3d', 'a1b2c3d'])).toEqual(pronto(T.versao))
    expect(itemDaVersao('a1b2c3d', [])).toEqual(pronto(T.versao))
    expect(itemDaVersao('local', ['local'])).toEqual(pronto(T.versao))
    expect(itemDaVersao('a1b2c3d', ['a1b2c3d', 'b1b2c3d'])).toEqual(pendente(T.versaoDiferente(1)))
    expect(itemDaVersao('a1b2c3d', ['a1b2c3d', null])).toEqual(pendente(T.versaoDiferente(1)))
    expect(itemDaVersao('a1b2c3d', [null, 'local', 'a1b2c3d'])).toEqual(pendente(T.versaoDiferente(2)))
    expect(T.versaoDiferente(2)).toContain('2')
  })
})

describe('bateria', () => {
  test('abaixo de 0,2 → pendente; 0,2 → pronto; null → pronto "o navegador não informa"; undefined → pendente "não conectado"', () => {
    expect(itemDaBateria(0.19)).toEqual(pendente(T.bateriaBaixa(19)))
    expect(itemDaBateria(0.2)).toEqual(pronto(T.bateria(20)))
    expect(itemDaBateria(1)).toEqual(pronto(T.bateria(100)))
    expect(itemDaBateria(0)).toEqual(pendente(T.bateriaBaixa(0)))
    // a porcentagem nunca arredonda para cima da situação: 0,199 é pendente e mostra 19 %
    expect(itemDaBateria(0.199)).toEqual(pendente(T.bateriaBaixa(19)))
    expect(itemDaBateria(0.29)).toEqual(pronto(T.bateria(29)))
    // revisão N1: a situação sai da porcentagem mostrada; 0,19999999999 mostra 20 % e é pronto (nunca "20 %: ligue o carregador")
    expect(itemDaBateria(0.19999999999)).toEqual(pronto(T.bateria(20)))
    expect(itemDaBateria(0.1999)).toEqual(pendente(T.bateriaBaixa(19)))
    const semInformacao = itemDaBateria(null)
    expect(semInformacao).toEqual(pronto(T.bateriaSemInformacao))
    expect(semInformacao.texto).toContain('o navegador não informa')
    const ausente = itemDaBateria(undefined)
    expect(ausente).toEqual(pendente(T.bateriaSemCelular))
    expect(ausente.texto).toContain('celular de gravação não está conectado')
  })

  test.each([[Number.NaN], [-0.1], [1.2], [Infinity]])('%s (fora de 0..1) → desconhecida, pendente', (b) => {
    expect(itemDaBateria(b)).toEqual(pendente(T.bateriaDesconhecida))
  })
})

describe('resumo-so-com-tudo', () => {
  const todos = [pronto('a'), pronto('b'), pronto('c')]
  test('todos prontos e 4 de 4 marcados → pronto; 3 de 4 → pendente com 1; um automático pendente → pendente', () => {
    expect(resumoDoChecklist(todos, 4, 4)).toEqual({ situacao: 'pronto', pendentes: 0 })
    expect(resumoDoChecklist(todos, 3, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist(todos, 0, 4)).toEqual({ situacao: 'pendente', pendentes: 4 })
    expect(resumoDoChecklist([...todos, pendente('d')], 4, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist([pendente('x'), ...todos, pendente('d')], 2, 4)).toEqual({ situacao: 'pendente', pendentes: 4 })
  })

  test('marcações fora da forma (negativa, fração, mais que o total) → uma pendência desconhecida, nunca pronto', () => {
    expect(resumoDoChecklist(todos, 5, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist(todos, -1, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist(todos, 3.5, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist(todos, Number.NaN, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist(todos, 0, -1)).toEqual({ situacao: 'pendente', pendentes: 1 })
  })
})

describe('desconhecido-e-pendente', () => {
  test('lista vazia de automáticos (sem episódio) → pendente, mesmo com tudo marcado; conta uma pendência', () => {
    expect(resumoDoChecklist([], 4, 4)).toEqual({ situacao: 'pendente', pendentes: 1 })
    expect(resumoDoChecklist([], 2, 4)).toEqual({ situacao: 'pendente', pendentes: 3 })
  })
})

describe('le-versao', () => {
  test('aceita local e 7 hexadecimais minúsculos; recusa o resto', () => {
    expect(lerVersao('local')).toBe('local')
    expect(lerVersao('a1b2c3d')).toBe('a1b2c3d')
    expect(lerVersao('0000000')).toBe('0000000')
    for (const x of ['A1B2C3D', 'a1b2C3d', 'a1b2c3d4', 'a1b2c3', 'g1b2c3d', 'LOCAL', 'local ', ' a1b2c3d', 'a1b2c3d\n', '', '__proto__', 'toString']) {
      expect(lerVersao(x)).toBeNull()
    }
    for (const x of [1234567, null, undefined, {}, ['a1b2c3d'], new String('local')]) {
      expect(lerVersao(x)).toBeNull()
    }
  })
})

describe('versao-tolerante-a-forma-nova (revisão 1, I7)', () => {
  const DISPOSITIVO = '0d000000-0000-4000-8000-0000000000d1'
  const EPISODIO = 'e0000000-0000-4000-8000-000000000001'
  const OBS = { navegador: true, versaoDoPlugin: null, nivel: 4, websocket: 'conectado', versaoObs: '31.0.1', replayBuffer: true, gravando: false, cenasAusentes: 0 }
  const PRESENCA = { tipo: 'camera', dispositivoId: DISPOSITIVO, obs: null, versao: 'b1b2c3d', presence_ref: 'r' }
  const ESTADO = { episodioId: EPISODIO, modo: 'teste', cenaObs: null, avisoId: null, avisoAte: null, ultimo: null, obs: OBS, gestosLigados: false, versao: 'b1b2c3d' }
  const sem = (o: Record<string, unknown>, chave: string) => {
    const copia = { ...o }
    delete copia[chave]
    return copia
  }

  test('a forma de hoje passa nos dois leitores', () => {
    expect(lerPresenca(PRESENCA)).not.toBeNull()
    expect(lerEstadoNoAr(ESTADO)).not.toBeNull()
    expect(lerVersaoDaMensagem(PRESENCA)).toBe('b1b2c3d')
    expect(lerVersaoDaMensagem(ESTADO)).toBe('b1b2c3d')
  })

  test.each<[string, Record<string, unknown>]>([
    ['presença com chave nova', { ...PRESENCA, bateriaDoPainel: 0.5 }],
    ['presença sem dispositivoId', sem(PRESENCA, 'dispositivoId')],
    ['estado com chave nova', { ...ESTADO, microfone: 'ligado' }],
    ['estado sem gestosLigados', sem(ESTADO, 'gestosLigados')],
    ['estado com obs de forma nova', { ...ESTADO, obs: { ...OBS, temperatura: 40 } }],
  ])('%s: o leitor estrito recusa e o tolerante ainda lê a versão', (_nome, payload) => {
    expect(lerPresenca(payload)).toBeNull()
    expect(lerEstadoNoAr(payload)).toBeNull()
    expect(lerVersaoDaMensagem(payload)).toBe('b1b2c3d')
  })

  test('objeto com protótipo nulo (forma do JSON.parse sem protótipo) → lê', () => {
    const semPrototipo = Object.assign(Object.create(null) as object, { versao: 'local', outra: 1 })
    expect(lerVersaoDaMensagem(semPrototipo)).toBe('local')
  })

  class Mensagem {
    versao = 'a1b2c3d'
  }

  test.each<[string, unknown]>([
    ['nulo', null],
    ['indefinido', undefined],
    ['texto', 'a1b2c3d'],
    ['número', 1234567],
    ['lista', ['a1b2c3d']],
    ['lista com chave versao', Object.assign(['x'], { versao: 'a1b2c3d' })],
    ['protótipo de classe', new Mensagem()],
    ['data', Object.assign(new Date(), { versao: 'a1b2c3d' })],
    ['sem versao', { tipo: 'camera' }],
    ['versao em maiúsculas', { versao: 'A1B2C3D' }],
    ['versao com 8 caracteres', { versao: 'a1b2c3d4' }],
    ['versao numérica', { versao: 1234567 }],
    ['versao nula', { versao: null }],
    ['versao como objeto', { versao: { valor: 'a1b2c3d' } }],
    ['versao herdada do protótipo', Object.create({ versao: 'a1b2c3d' }) as unknown],
    ['__proto__ com versao (JSON.parse)', JSON.parse('{"__proto__":{"versao":"a1b2c3d"}}') as unknown],
  ])('%s → null', (_nome, payload) => {
    expect(lerVersaoDaMensagem(payload)).toBeNull()
  })

  test('um getter em versao não é chamado (só propriedade própria de dados)', () => {
    let chamadas = 0
    const comGetter = Object.defineProperty({}, 'versao', {
      enumerable: true,
      get() {
        chamadas += 1
        return 'a1b2c3d'
      },
    })
    expect(lerVersaoDaMensagem(comGetter)).toBeNull()
    expect(chamadas).toBe(0)
  })

  test('nunca lança (proxy que lança em toda armadilha, proxy revogado)', () => {
    const armadilha = () => {
      throw new Error('armadilha')
    }
    const hostil = new Proxy({}, { getPrototypeOf: armadilha, getOwnPropertyDescriptor: armadilha, get: armadilha, has: armadilha, ownKeys: armadilha })
    expect(() => lerVersaoDaMensagem(hostil)).not.toThrow()
    expect(lerVersaoDaMensagem(hostil)).toBeNull()
    const { proxy, revoke } = Proxy.revocable({ versao: 'a1b2c3d' }, {})
    revoke()
    expect(() => lerVersaoDaMensagem(proxy)).not.toThrow()
    expect(lerVersaoDaMensagem(proxy)).toBeNull()
  })
})

describe('resumo do ensaio (PLA-007, D9)', () => {
  const QUANDO = new Date(2026, 10, 28, 9, 5)
  const NOME = 'Ana Teste'
  const ROTULO = 'Celular da Bia'
  const TITULO = 'Aviso Sentinela'
  const CENA_NOME = 'Cena Sentinela'
  const SOM_ROTULO = 'Som Sentinela'
  const IDS = {
    entrada: 'aa000000-0000-4000-8000-000000000001',
    cena: 'c0000000-0000-4000-8000-00000000000a',
    som: '50000000-0000-4000-8000-000000000001',
    aviso: 'f0000000-0000-4000-8000-000000000001',
    dispositivo: '0d000000-0000-4000-8000-0000000000d1',
    usuario: 'c0ffee00-1111-4111-8111-11111111abcd',
  }
  const EMAIL = 'ana@revocast.test'

  const entrada = (e: Partial<EntradaDoRegistro>): EntradaDoRegistro => ({
    id: IDS.entrada,
    criadoEm: '2026-11-28T19:00:00.123456+00:00',
    origem: 'toque',
    acao: 'cena',
    teste: true,
    cena: { id: IDS.cena, nome: CENA_NOME },
    som: null,
    aviso: null,
    autor: { tipo: 'membro', nome: NOME },
    ...e,
  })
  const gesto = (acao: EntradaDoRegistro['acao']): EntradaDoRegistro =>
    entrada({ origem: 'gesto', acao, cena: null, som: { id: IDS.som, rotulo: SOM_ROTULO, emoji: '👏' }, autor: { tipo: 'dispositivo', dispositivo: 'camera', rotulo: ROTULO } })

  const ITENS = [pronto('Palco conectado'), pendente(T.cenasAusentes(2)), pronto(T.bateria(80))]

  // objetos com campos a mais (nome, rótulo, id, uid, e-mail), como uma tela descuidada poderia passar: o resumo só lê os campos do tipo
  const dispositivos = [
    {
      tipo: 'camera',
      conectado: true,
      versaoIgual: true,
      video: { estado: 'conectado', telaLigada: 'travada', bateria: 0.8 },
      gestos: { estado: 'reconhecendo', quadrosPorSegundo: 10, msPorQuadro: 42 },
      rotulo: ROTULO,
      dispositivoId: IDS.dispositivo,
      usuario: IDS.usuario,
      email: EMAIL,
    },
    { tipo: 'obs_palco', conectado: true, versaoIgual: false, video: null, gestos: null, rotulo: 'Palco da Ana', dispositivoId: IDS.dispositivo },
    { tipo: 'obs_camera', conectado: false, versaoIgual: null, video: null, gestos: null, rotulo: NOME },
  ] as unknown as DadosDoEnsaio['dispositivos']

  const DADOS: DadosDoEnsaio = {
    quando: QUANDO,
    versao: 'a1b2c3d',
    modo: 'teste',
    itens: ITENS,
    dispositivos,
    acoes: [
      gesto('clipe'),
      { ...gesto('clipe'), id: 'aa000000-0000-4000-8000-000000000002' },
      entrada({ aviso: { id: IDS.aviso, titulo: TITULO }, acao: 'proximo_aviso', cena: null }),
      entrada({}),
    ],
  }

  test('resumo-do-ensaio: data e hora local, versão, modo, cada item, cada dispositivo por tipo e a contagem das ações', () => {
    const texto = resumoDoEnsaio(DADOS)
    expect(texto).toContain('28/11/2026 09:05')
    expect(texto).toContain('a1b2c3d')
    expect(texto).toContain('teste')
    for (const item of ITENS) expect(texto).toContain(`${item.situacao}: ${item.texto}`)
    expect(texto).toContain('gesto/clipe: 2')
    expect(texto).toContain('toque/proximo_aviso: 1')
    expect(texto).toContain('toque/cena: 1')
    expect(texto).toContain('camera: conectado; versão igual à do painel; vídeo conectado, tela travada, bateria 80%; gestos reconhecendo, 10 quadros/s, 42 ms por quadro')
    expect(texto).toContain('obs_palco: conectado; versão diferente da do painel')
    expect(texto).toContain('obs_camera: não conectado')
    expect(texto).toContain('4 ações carregadas na tela')
    // os números dos gestos saem arredondados, como na lista da aba
    const fracionado = [{ ...dispositivos[0], gestos: { estado: 'lento' as const, quadrosPorSegundo: 9.6, msPorQuadro: 41.4 } }]
    expect(resumoDoEnsaio({ ...DADOS, dispositivos: fracionado })).toContain('gestos lento, 10 quadros/s, 41 ms por quadro')
  })

  test('modo ao vivo, sem episódio, versão fora da forma e situações fora da forma viram textos fixos', () => {
    expect(resumoDoEnsaio({ ...DADOS, modo: 'ao_vivo' })).toContain('Modo: ao vivo')
    expect(resumoDoEnsaio({ ...DADOS, modo: null })).toContain('Modo: sem episódio ativo')
    expect(resumoDoEnsaio({ ...DADOS, versao: IDS.usuario })).toContain('Versão do painel: desconhecida')
    const torto = [{ tipo: 'camera', conectado: true, versaoIgual: true, video: { estado: NOME, telaLigada: null, bateria: null }, gestos: { estado: 'reconhecendo', quadrosPorSegundo: null, msPorQuadro: null } }]
    const texto = resumoDoEnsaio({ ...DADOS, dispositivos: torto as unknown as DadosDoEnsaio['dispositivos'], acoes: [] })
    expect(texto).toContain('camera: conectado; versão igual à do painel; vídeo em situação desconhecida; gestos reconhecendo')
    expect(texto).not.toContain(NOME)
    expect(texto).toContain('0 ações carregadas na tela')
    const tipoTorto = [{ tipo: ROTULO, conectado: true, versaoIgual: true, video: null, gestos: null }] as unknown as DadosDoEnsaio['dispositivos']
    expect(resumoDoEnsaio({ ...DADOS, dispositivos: tipoTorto })).not.toContain(ROTULO)
  })

  test('resumo-em-ordem-fixa (revisão N2): as ações em outra ordem dão o mesmo texto inteiro', () => {
    const invertido = resumoDoEnsaio({ ...DADOS, acoes: [...DADOS.acoes].reverse() })
    expect(invertido).toBe(resumoDoEnsaio(DADOS))
    const linhas = invertido.split('\n')
    const inicio = linhas.findIndex((l) => l.startsWith('Ações:'))
    expect(linhas.slice(inicio + 1)).toEqual(['- gesto/clipe: 2', '- toque/cena: 1', '- toque/proximo_aviso: 1'])
  })

  test('resumo-na-hora-local (revisão N2): com o fuso de São Paulo, o instante 01:30 UTC sai 22:30 do dia anterior', () => {
    // o Node relê o fuso quando `TZ` muda no ambiente; `vi.stubEnv` muda e `vi.unstubAllEnvs` devolve o anterior
    vi.stubEnv('TZ', 'America/Sao_Paulo')
    try {
      const texto = resumoDoEnsaio({ ...DADOS, quando: new Date(Date.UTC(2026, 10, 28, 1, 30)) })
      expect(texto).toContain('Data: 27/11/2026 22:30')
    } finally {
      vi.unstubAllEnvs()
    }
    // de volta ao fuso do processo, o mesmo instante não é mais 22:30 do dia 27 (a não ser que o processo já esteja em São Paulo)
    expect(resumoDoEnsaio({ ...DADOS, quando: new Date(Date.UTC(2026, 10, 28, 1, 30)) }).includes('Data: 27/11/2026 22:30')).toBe(new Date(Date.UTC(2026, 10, 28, 1, 30)).getHours() === 22)
  })

  test('resumo-sem-dado-pessoal: nenhum nome, rótulo, título, id, uid ou e-mail; nada com forma de uuid ou de e-mail', () => {
    // até um item com id ou e-mail no texto (programação errada) sai sem eles
    const itens = [...ITENS, pendente(`Dispositivo ${IDS.dispositivo} de ${EMAIL}`)]
    const texto = resumoDoEnsaio({ ...DADOS, itens })
    for (const proibido of [NOME, 'Ana', 'Bia', ROTULO, 'Palco da Ana', TITULO, CENA_NOME, SOM_ROTULO, '👏', EMAIL, ...Object.values(IDS), 'aa000000-0000-4000-8000-000000000002']) {
      expect(texto).not.toContain(proibido)
    }
    expect(texto).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
    expect(texto).not.toMatch(/[^\s@]+@[^\s@]+\.[^\s@]+/)
  })
})
