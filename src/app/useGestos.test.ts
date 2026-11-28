import { describe, test, expect } from 'vitest'
import type { EstadoDoCanal } from '../domains/aovivo/portas'
import { criarFonteFalsa, criarReconhecedoresFalsos, criarRelogioFalso } from '../domains/captura/falsos'
import type { RespostaDoGesto, SituacaoDosGestos } from '../domains/captura/gestos'
import type { CanalDeGestos, RepositorioDosGestos } from '../domains/captura/portas'
import type { Gesto } from '../domains/preparacao/gestos'
import { acompanharGestos, criarCanalDeGestosComutavel } from './useGestos'

const IDS = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
const LIGADOS = { ligados: true, reconhecerAqui: true }

/** Canal de gestos real mínimo: `aviso()` e `estado(e)` disparam os ouvintes; conta os fechamentos. */
function canalReal() {
  const avisos = new Set<() => void>()
  const estados = new Set<(e: EstadoDoCanal) => void>()
  const registro = { fechado: 0 }
  const canal: CanalDeGestos = {
    aoAviso(f) {
      avisos.add(f)
      return () => avisos.delete(f)
    },
    aoMudarEstado(f) {
      estados.add(f)
      return () => estados.delete(f)
    },
    async fechar() {
      registro.fechado += 1
    },
  }
  return {
    canal,
    registro,
    aviso: () => {
      for (const f of [...avisos]) f()
    },
    estado: (e: EstadoDoCanal) => {
      for (const f of [...estados]) f(e)
    },
    ouvintes: () => avisos.size + estados.size,
  }
}

/** `situacao()` que só responde quando o teste manda (uma promessa por chamada, na ordem). */
function repoControlado() {
  const pedidos: { responder(s: { ligados: boolean; reconhecerAqui: boolean }): void; falhar(): void }[] = []
  const enviados: { id: string; gesto: Gesto }[] = []
  let resposta: RespostaDoGesto = 'enviado'
  const repo: RepositorioDosGestos = {
    situacao: () =>
      new Promise((resolve, reject) => {
        pedidos.push({ responder: resolve, falhar: () => reject(new Error('rede')) })
      }),
    async enviar(g) {
      enviados.push({ id: g.id, gesto: g.gesto })
      return resposta
    },
  }
  return {
    repo,
    pedidos,
    enviados,
    responderEnvioCom(r: RespostaDoGesto): void {
      resposta = r
    },
  }
}

function montar() {
  const relogio = criarRelogioFalso()
  const rec = criarReconhecedoresFalsos(relogio.agendar)
  const fontes = criarFonteFalsa()
  const repo = repoControlado()
  const real = canalReal()
  const comutavel = criarCanalDeGestosComutavel()
  comutavel.ligar(real.canal)
  const condicoes = { episodio: true, video: true, visivel: true }
  const situacoes: SituacaoDosGestos[] = []
  const gestos: { gesto: Gesto; resposta: RespostaDoGesto; em: number }[] = []
  let proximo = 0
  const g = acompanharGestos({
    canal: comutavel.canal,
    repo: repo.repo,
    reconhecedores: rec.fabrica,
    fonte: fontes.fonte,
    condicoes: () => ({ ...condicoes }),
    agora: relogio.agora,
    agendar: relogio.agendar,
    novoId: () => IDS[proximo++ % IDS.length],
    aoMudarSituacao: (s) => situacoes.push(s),
    aoGesto: (x) => gestos.push(x),
  })
  /** Responde o pedido `i` de `situacao()` e deixa o laço andar. */
  async function responder(i: number, s: { ligados: boolean; reconhecerAqui: boolean } | 'falha') {
    const p = repo.pedidos[i]
    if (p === undefined) throw new Error(`sem o pedido ${i}`)
    if (s === 'falha') p.falhar()
    else p.responder(s)
    await relogio.avancar(0)
  }
  return {
    relogio,
    rec,
    fontes,
    repo,
    real,
    comutavel,
    condicoes,
    situacoes,
    gestos,
    g,
    responder,
    estado: () => situacoes.at(-1)?.estado,
    vivos: () => rec.criados.filter((r) => !r.fechado()).length,
  }
}

/** Liga o reconhecimento (uma `situacao()` respondida com os gestos ligados) e anda até o worker iniciar. */
async function ligar(m: ReturnType<typeof montar>) {
  m.g.reavaliar()
  await m.responder(m.repo.pedidos.length - 1, LIGADOS)
  await m.relogio.avancar(500)
}

describe('acompanharGestos (PLA-006, D5, D11; Tarefa 8)', () => {
  // os eventos da rota (episódio, dispositivo, volta a conectado, voltar a ver, câmera, vídeo) chamam `reavaliar()`;
  // o canal de gestos conectado e o `gestos_mudaram` chegam pelo próprio canal
  test.each([
    ['canal de gestos conectado', (m: ReturnType<typeof montar>) => m.real.estado('conectado')],
    ['gestos_mudaram', (m: ReturnType<typeof montar>) => m.real.aviso()],
    ['episodio_ativo_mudou', (m: ReturnType<typeof montar>) => m.g.reavaliar(true)],
    ['dispositivo_mudou', (m: ReturnType<typeof montar>) => m.g.reavaliar(true)],
    ['volta a conectado', (m: ReturnType<typeof montar>) => m.g.reavaliar()],
    ['voltar a ver', (m: ReturnType<typeof montar>) => m.g.reavaliar()],
    ['câmera ligada ou desligada', (m: ReturnType<typeof montar>) => m.g.reavaliar()],
    ['vídeo conectado ou fora', (m: ReturnType<typeof montar>) => m.g.reavaliar()],
  ])('reavalia-nos-eventos (%s): uma situacao()', async (_nome, evento) => {
    const m = montar()
    expect(m.repo.pedidos).toHaveLength(0)
    evento(m)
    await m.relogio.avancar(0)
    expect(m.repo.pedidos).toHaveLength(1)
    await m.responder(0, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.rec.criados).toHaveLength(1)
    expect(m.estado()).toBe('reconhecendo')
  })

  test('reavalia-nos-eventos: os outros estados do canal não consultam', async () => {
    const m = montar()
    for (const e of ['conectando', 'reconectando', 'fechado', 'negado'] as const) m.real.estado(e)
    await m.relogio.avancar(0)
    expect(m.repo.pedidos).toHaveLength(0)
  })

  test('reavalia-nos-eventos: duas seguidas → uma por vez, e a resposta mais nova vence', async () => {
    const m = montar()
    m.g.reavaliar()
    m.real.aviso()
    m.g.reavaliar() // a terceira se junta à segunda (uma consulta só depois da que está em curso)
    await m.relogio.avancar(0)
    expect(m.repo.pedidos).toHaveLength(1) // uma por vez
    await m.responder(0, LIGADOS) // a antiga chega: descartada, e a nova sai
    expect(m.repo.pedidos).toHaveLength(2)
    expect(m.rec.criados).toHaveLength(0)
    expect(m.situacoes).toEqual([])
    await m.responder(1, { ligados: false, reconhecerAqui: true })
    await m.relogio.avancar(5000)
    expect(m.repo.pedidos).toHaveLength(2)
    expect(m.rec.criados).toHaveLength(0) // a resposta antiga (ligados) nunca valeu
    expect(m.estado()).toBe('desligados')
  })

  test('reavalia-nos-eventos: sem episódio, nenhuma consulta (a função diria desligados) e a consulta em curso não vale', async () => {
    const m = montar()
    m.condicoes.episodio = false
    m.g.reavaliar()
    await m.relogio.avancar(0)
    expect(m.repo.pedidos).toHaveLength(0)
    expect(m.estado()).toBe('desligados')
    // consulta em curso quando o episódio acaba: a resposta atrasada não liga nada
    m.condicoes.episodio = true
    m.g.reavaliar()
    m.condicoes.episodio = false
    m.g.reavaliar()
    await m.responder(0, LIGADOS)
    await m.relogio.avancar(5000)
    expect(m.rec.criados).toHaveLength(0)
    expect(m.estado()).toBe('desligados')
  })

  test('situacao-falhou-desliga: situacao() rejeitada → reconhecimento parado, situação desligados', async () => {
    const m = montar()
    await ligar(m)
    expect(m.vivos()).toBe(1)
    m.real.aviso()
    await m.responder(1, 'falha')
    expect(m.vivos()).toBe(0)
    expect(m.rec.registro.at(-1)).toBe('fechar#0')
    expect(m.estado()).toBe('desligados')
    // nada tenta de novo sozinho (o próximo evento consulta)
    await m.relogio.avancar(60_000)
    expect(m.repo.pedidos).toHaveLength(2)
    expect(m.rec.criados).toHaveLength(1)
  })

  test.each<RespostaDoGesto>(['negado', 'desligados'])('negado-reavalia-na-rota (%s): o gesto recusado pede uma situacao() nova', async (resposta) => {
    const m = montar()
    m.repo.responderEnvioCom(resposta)
    await ligar(m)
    m.rec.config.gesto = 'Victory'
    await m.relogio.avancar(1500)
    expect(m.gestos.map((x) => [x.gesto, x.resposta])).toEqual([['Victory', resposta]])
    expect(m.vivos()).toBe(0) // o laço parou (revisão 1, N3; revisão 2, N14)
    expect(m.repo.pedidos).toHaveLength(2) // e a rota consultou o banco de novo
    expect(m.estado()).toBe('desligados')
    await m.responder(1, { ligados: false, reconhecerAqui: true })
    await m.relogio.avancar(5000)
    expect(m.rec.criados).toHaveLength(1)
    expect(m.repo.pedidos).toHaveLength(2)
  })

  test('negado-reavalia-na-rota: com o banco ainda ligado, o laço volta (a próxima definir solta o negado)', async () => {
    const m = montar()
    m.repo.responderEnvioCom('negado')
    await ligar(m)
    m.rec.config.gesto = 'Victory'
    await m.relogio.avancar(1500)
    m.repo.responderEnvioCom('enviado')
    m.rec.config.gesto = null
    await m.responder(1, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.rec.criados).toHaveLength(2)
    expect(m.vivos()).toBe(1)
  })

  test('tentar-de-novo-so-em-evento-novo: sem_suporte fica até o gestos_mudaram ou um reavaliar(true)', async () => {
    const m = montar()
    m.rec.config.iniciar = 'sem_suporte'
    await ligar(m)
    expect(m.estado()).toBe('sem_suporte')
    m.rec.config.iniciar = 'ok'
    // voltar a ver (sem tentar de novo): continua sem_suporte
    m.g.reavaliar()
    await m.responder(1, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.rec.criados).toHaveLength(1)
    expect(m.estado()).toBe('sem_suporte')
    // gestos_mudaram é evento novo
    m.real.aviso()
    await m.responder(2, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.rec.criados).toHaveLength(2)
    expect(m.estado()).toBe('reconhecendo')
  })

  test('pagina-escondida-para-na-hora: condição local falsa fecha antes da resposta do banco', async () => {
    const m = montar()
    await ligar(m)
    expect(m.vivos()).toBe(1)
    m.condicoes.visivel = false
    m.g.reavaliar()
    expect(m.vivos()).toBe(0) // na hora, sem esperar a situacao()
    expect(m.estado()).toBe('aguardando_video')
    await m.responder(1, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.vivos()).toBe(0)
    m.condicoes.visivel = true
    m.g.reavaliar()
    await m.responder(2, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.vivos()).toBe(1)
  })

  test('parar: fecha o worker, solta o canal e ignora as respostas atrasadas', async () => {
    const m = montar()
    await ligar(m)
    m.g.reavaliar()
    m.g.parar()
    expect(m.vivos()).toBe(0)
    const antes = m.situacoes.length
    await m.responder(1, LIGADOS)
    await m.relogio.avancar(5000)
    m.real.aviso()
    m.real.estado('conectado')
    m.g.reavaliar()
    await m.relogio.avancar(0)
    expect(m.repo.pedidos).toHaveLength(2)
    expect(m.rec.criados).toHaveLength(1)
    expect(m.situacoes).toHaveLength(antes)
    expect(m.relogio.pendentes()).toBe(0)
    m.comutavel.desligar()
    expect(m.real.ouvintes()).toBe(0)
  })
})

describe('acompanharGestos: rodada de revisão 1 (VER-065)', () => {
  test('tentar-de-novo-na-coalescencia: o "tentar de novo" de uma consulta descartada vai na consulta nova', async () => {
    const m = montar()
    m.rec.config.iniciar = 'sem_suporte'
    await ligar(m)
    expect(m.estado()).toBe('sem_suporte')
    m.rec.config.iniciar = 'ok'
    // o toque (tentar de novo) consulta com a câmera ainda fora; a câmera liga no meio (reavaliação sem tentar de novo)
    m.condicoes.video = false
    m.g.reavaliar(true)
    m.condicoes.video = true
    m.g.reavaliar()
    expect(m.repo.pedidos).toHaveLength(2) // uma por vez: a segunda espera
    await m.responder(1, LIGADOS) // descartada; sai a consulta nova, que leva o "tentar de novo"
    expect(m.repo.pedidos).toHaveLength(3)
    await m.responder(2, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.rec.criados).toHaveLength(2)
    expect(m.estado()).toBe('reconhecendo')
  })

  test('parar-solta-os-ouvintes: nenhum ouvinte fica no canal depois do parar', () => {
    const relogio = criarRelogioFalso()
    const real = canalReal()
    const g = acompanharGestos({
      canal: real.canal,
      repo: repoControlado().repo,
      reconhecedores: criarReconhecedoresFalsos(relogio.agendar).fabrica,
      fonte: criarFonteFalsa().fonte,
      condicoes: () => ({ episodio: true, video: true, visivel: true }),
      agora: relogio.agora,
      agendar: relogio.agendar,
      novoId: () => IDS[0],
      aoMudarSituacao: () => {},
      aoGesto: () => {},
    })
    expect(real.ouvintes()).toBe(2) // o aviso e o estado
    g.parar()
    expect(real.ouvintes()).toBe(0)
    g.parar() // idempotente
    expect(real.ouvintes()).toBe(0)
  })

  test.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['texto', 'ligados'],
    ['getter que lança', Object.defineProperty({}, 'ligados', { get: () => { throw new Error('x') } })],
  ])('situacao-fora-da-forma (%s): desligados, a consulta sai de "em curso" e a próxima consulta sai', async (_nome, resposta) => {
    const m = montar()
    await ligar(m)
    expect(m.vivos()).toBe(1)
    m.g.reavaliar()
    await m.responder(1, resposta as { ligados: boolean; reconhecerAqui: boolean })
    expect(m.vivos()).toBe(0)
    expect(m.estado()).toBe('desligados')
    m.g.reavaliar()
    await m.relogio.avancar(0)
    expect(m.repo.pedidos).toHaveLength(3)
    await m.responder(2, LIGADOS)
    await m.relogio.avancar(500)
    expect(m.vivos()).toBe(1)
  })
})

describe('criarCanalDeGestosComutavel (Tarefa 8)', () => {
  test('repassa o aviso e o estado do canal ligado; desligar devolve o real sem fechá-lo', async () => {
    const c = criarCanalDeGestosComutavel()
    const avisos: number[] = []
    const estados: EstadoDoCanal[] = []
    c.canal.aoAviso(() => avisos.push(1))
    c.canal.aoMudarEstado((e) => estados.push(e))
    expect(c.desligar()).toBeNull()
    const a = canalReal()
    c.ligar(a.canal)
    a.estado('conectado')
    a.aviso()
    expect(estados).toEqual(['conectado'])
    expect(avisos).toHaveLength(1)
    expect(c.desligar()).toBe(a.canal)
    expect(a.registro.fechado).toBe(0)
    expect(a.ouvintes()).toBe(0)
    a.aviso()
    expect(avisos).toHaveLength(1)
  })

  test('ligar outro fecha o anterior; fechar desliga e fecha o real', async () => {
    const c = criarCanalDeGestosComutavel()
    const avisos: string[] = []
    c.canal.aoAviso(() => avisos.push('aviso'))
    const a = canalReal()
    const b = canalReal()
    c.ligar(a.canal)
    c.ligar(a.canal) // o mesmo: nada muda
    expect(a.registro.fechado).toBe(0)
    c.ligar(b.canal)
    await Promise.resolve()
    expect(a.registro.fechado).toBe(1)
    a.aviso()
    b.aviso()
    expect(avisos).toEqual(['aviso'])
    await c.canal.fechar()
    expect(b.registro.fechado).toBe(1)
    expect(c.desligar()).toBeNull()
  })
})
