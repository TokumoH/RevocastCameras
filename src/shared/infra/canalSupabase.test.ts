import { describe, expect, test, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EstadoNoAr } from '../../domains/aovivo/mensagens'
import { criarFabricaDeCanais } from './canalSupabase'
import { criarRealtimeFalso } from './realtimeFalso'

const EU = '5a1c9e2b-7d3f-4b6a-8c1d-2e3f4a5b6c7d'
const OUTRO = '7b2d0f3c-8e4a-4c7b-9d2e-3f4a5b6c7d8e'
const EP = '0b6f3c1e-2a4d-4f8b-9c7e-1d2e3f4a5b6c'
const EP2 = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const DISP = '9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b'
const CMD = '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a'
const TOPICO_CONTROLE = `episodio:${EP}:controle`
const TOPICO_ESTADO = `episodio:${EP}:estado`

const OBS = { navegador: true, versaoDoPlugin: '2.24.0', nivel: 4, websocket: 'desligado', versaoObs: null, replayBuffer: null, gravando: null, cenasAusentes: null } as const
const ESTADO: EstadoNoAr = { episodioId: EP, modo: 'teste', cenaObs: 'Cena Abertura', avisoId: null, avisoAte: null, ultimo: null, obs: { ...OBS }, gestosLigados: false, versao: 'local' }

/** Fila de agendamento manual: nenhum ouvinte roda até `rodar()` (prova que nada roda dentro do callback). */
function montar() {
  const fila: (() => void)[] = []
  const rt = criarRealtimeFalso()
  const fabrica = criarFabricaDeCanais(rt.cliente as unknown as SupabaseClient, EU, (f) => fila.push(f))
  return {
    rt,
    fabrica,
    fila,
    rodar() {
      while (fila.length > 0) fila.shift()!()
    },
  }
}

/** Deixa os microtasks (criação do canal depois de `abrir`, remoções) andarem. */
const tique = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('criarFabricaDeCanais', () => {
  test('canal-privado', async () => {
    const m = montar()
    m.fabrica.estudio()
    m.fabrica.controle(EP)
    m.fabrica.estado(EP)
    await tique()
    const config = { private: true, broadcast: { ack: true, self: false }, presence: { key: EU } }
    expect(m.rt.canal('estudio').config).toEqual(config)
    expect(m.rt.canal(TOPICO_CONTROLE).config).toEqual(config)
    expect(m.rt.canal(TOPICO_ESTADO).config).toEqual(config)
    expect(m.rt.criados.map((c) => c.topico)).toEqual(['estudio', TOPICO_CONTROLE, TOPICO_ESTADO])
  })

  test('envia-com-remetente', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const controle = m.fabrica.controle(EP)
    const estado = m.fabrica.estado(EP)
    await tique()
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    m.rt.emitirStatus(m.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    m.rt.emitirStatus(m.rt.canal(TOPICO_ESTADO), 'SUBSCRIBED')

    expect(await estudio.enviar({ evento: 'episodio_ativo_mudou' })).toBe('ok')
    expect(await estudio.enviar({ evento: 'dispositivo_mudou', dispositivoId: DISP })).toBe('ok')
    expect(await estudio.enviar({ evento: 'revogacao', usuario: OUTRO })).toBe('ok')
    expect(m.rt.canal('estudio').enviados).toEqual([
      { type: 'broadcast', event: 'episodio_ativo_mudou', payload: { remetente: EU } },
      { type: 'broadcast', event: 'dispositivo_mudou', payload: { dispositivoId: DISP, remetente: EU } },
      { type: 'broadcast', event: 'revogacao', payload: { usuario: OUTRO, remetente: EU } },
    ])

    expect(await controle.enviarComando({ id: CMD, acao: 'som', somId: DISP })).toBe('ok')
    expect(await estado.publicarEstado(ESTADO)).toBe('ok')
    // VER-047: o comando vai a `:controle` e o estado a `:estado`, cada um no seu tópico
    expect(m.rt.canal(TOPICO_CONTROLE).enviados).toEqual([
      { type: 'broadcast', event: 'comando', payload: { id: CMD, acao: 'som', somId: DISP, remetente: EU } },
    ])
    expect(m.rt.canal(TOPICO_ESTADO).enviados).toEqual([{ type: 'broadcast', event: 'estado', payload: { ...ESTADO, remetente: EU } }])
  })

  test('recebe-valida', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const controle = m.fabrica.controle(EP)
    const estadoNoAr = m.fabrica.estado(EP)
    const mensagens = vi.fn()
    const comandos = vi.fn()
    const estados = vi.fn()
    estudio.aoReceber(mensagens)
    controle.aoComando(comandos)
    estadoNoAr.aoEstado(estados)
    await tique()
    const e = m.rt.canal('estudio')
    const c = m.rt.canal(TOPICO_CONTROLE)
    const t = m.rt.canal(TOPICO_ESTADO)

    m.rt.emitirBroadcast(e, 'revogacao', { usuario: OUTRO.toUpperCase(), remetente: OUTRO }) // uuid em maiúsculas
    m.rt.emitirBroadcast(e, 'revogacao', { usuario: DISP }) // sem remetente
    m.rt.emitirBroadcast(e, 'revogacao', { usuario: DISP, remetente: OUTRO.toUpperCase() }) // remetente em maiúsculas
    m.rt.emitirBroadcast(e, 'revogacao', { usuario: DISP, remetente: OUTRO, extra: 1 }) // chave a mais
    m.rt.emitirBroadcast(e, 'comando', { id: CMD, acao: 'clipe', remetente: OUTRO }) // evento de outro tópico
    m.rt.emitirBroadcast(c, 'comando', { id: CMD, acao: 'cena', remetente: OUTRO }) // cena sem alvo
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, cenaObs: 'x'.repeat(201), remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO }) // sem remetente
    m.rt.emitirBroadcast(c, 'outro', { id: CMD, acao: 'clipe', remetente: OUTRO })
    // VER-047: estado válido vindo de `:controle` e comando válido vindo de `:estado` (tópicos trocados) são descartados
    m.rt.emitirBroadcast(c, 'estado', { ...ESTADO, remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'comando', { id: CMD, acao: 'clipe', remetente: OUTRO })
    // rodada 1: no `:estado`, um evento que não é `estado` com payload de estado válido também é descartado
    m.rt.emitirBroadcast(t, 'outro', { ...ESTADO, remetente: OUTRO })
    m.rodar()
    expect(mensagens).not.toHaveBeenCalled()
    expect(comandos).not.toHaveBeenCalled()
    expect(estados).not.toHaveBeenCalled()

    m.rt.emitirBroadcast(e, 'revogacao', { usuario: DISP, remetente: OUTRO })
    m.rt.emitirBroadcast(c, 'comando', { id: CMD, acao: 'clipe', remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, remetente: OUTRO })
    m.rodar()
    expect(mensagens.mock.calls).toEqual([[{ evento: 'revogacao', usuario: DISP }, OUTRO]])
    expect(comandos.mock.calls).toEqual([[{ id: CMD, acao: 'clipe' }, OUTRO]])
    expect(estados.mock.calls).toEqual([[ESTADO, OUTRO]])
  })

  test('estados-do-canal', async () => {
    const m = montar()
    const estados = vi.fn()
    m.fabrica.estudio().aoMudarEstado(estados)
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirStatus(canal, 'TIMED_OUT')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirStatus(canal, 'CHANNEL_ERROR', new Error('channel error: transport failure'))
    m.rt.emitirStatus(canal, 'CHANNEL_ERROR') // sem erro
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirStatus(canal, 'CHANNEL_ERROR', new Error('Unauthorized: You do not have permissions to read from this Channel topic: estudio'))
    m.rodar()
    expect(estados.mock.calls.map((c) => c[0])).toEqual(['conectando', 'conectado', 'reconectando', 'conectado', 'reconectando', 'reconectando', 'conectado', 'negado'])

    const m2 = montar()
    const estados2 = vi.fn()
    const estados3 = vi.fn()
    m2.fabrica.controle(EP).aoMudarEstado(estados2)
    m2.fabrica.estado(EP).aoMudarEstado(estados3)
    await tique()
    m2.rt.emitirStatus(m2.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    m2.rt.emitirStatus(m2.rt.canal(TOPICO_CONTROLE), 'CLOSED')
    m2.rt.emitirStatus(m2.rt.canal(TOPICO_ESTADO), 'SUBSCRIBED')
    m2.rt.emitirStatus(m2.rt.canal(TOPICO_ESTADO), 'CHANNEL_ERROR', new Error('Unauthorized: You do not have permissions to write to this Channel topic'))
    m2.rodar()
    expect(estados2.mock.calls.map((c) => c[0])).toEqual(['conectando', 'conectado', 'fechado'])
    expect(estados3.mock.calls.map((c) => c[0])).toEqual(['conectando', 'conectado', 'negado'])
  })

  test('ack', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const controle = m.fabrica.controle(EP)
    const estado = m.fabrica.estado(EP)
    await tique()
    // não conectado: falhou, sem chamar send (o realtime-js cairia para o REST)
    expect(await controle.enviarComando({ id: CMD, acao: 'clipe' })).toBe('falhou')
    expect(m.rt.contar('send')).toBe(0)

    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    m.rt.emitirStatus(m.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    m.rt.emitirStatus(m.rt.canal(TOPICO_ESTADO), 'SUBSCRIBED')
    m.rt.responderSend('ok')
    expect(await controle.enviarComando({ id: CMD, acao: 'clipe' })).toBe('ok')
    m.rt.responderSend('timed out')
    expect(await controle.enviarComando({ id: CMD, acao: 'clipe' })).toBe('sem_resposta')
    expect(await estudio.enviar({ evento: 'episodio_ativo_mudou' })).toBe('sem_resposta')
    m.rt.responderSend('error')
    expect(await estado.publicarEstado(ESTADO)).toBe('falhou')
    expect(m.rt.contar('send')).toBe(4)

    m.rt.emitirStatus(m.rt.canal(TOPICO_CONTROLE), 'TIMED_OUT')
    expect(await controle.enviarComando({ id: CMD, acao: 'clipe' })).toBe('falhou')
    expect(m.rt.contar('send')).toBe(4)
  })

  test('presenca', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const presentes = vi.fn()
    estudio.aoMudarPresenca(presentes)
    await estudio.marcarPresenca({ tipo: 'membro', papel: 'equipe' }) // antes de conectar: guardada
    await tique()
    const canal = m.rt.canal('estudio')
    expect(canal.presencas).toEqual([])
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    await tique()
    expect(canal.presencas).toEqual([{ tipo: 'membro', papel: 'equipe' }])
    await estudio.marcarPresenca({ tipo: 'membro', papel: 'admin' })
    expect(canal.presencas).toEqual([{ tipo: 'membro', papel: 'equipe' }, { tipo: 'membro', papel: 'admin' }])
    // a reconexão entra de novo no canal: a presença é marcada de novo
    m.rt.emitirStatus(canal, 'TIMED_OUT')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    await tique()
    expect(canal.presencas.at(-1)).toEqual({ tipo: 'membro', papel: 'admin' })
    expect(canal.presencas).toHaveLength(3)

    m.rt.emitirPresenca(canal, 'sync', {
      [OUTRO]: [{ tipo: 'obs_palco', dispositivoId: DISP, versao: 'local', obs: { ...OBS }, presence_ref: 'r1' }],
      [EU]: [{ tipo: 'membro', papel: 'admin', presence_ref: 'r2' }, { tipo: 'membro', papel: 'dono', presence_ref: 'r3' }],
      'nao-e-uuid': [{ tipo: 'membro', papel: 'equipe' }],
      [DISP.toUpperCase()]: [{ tipo: 'membro', papel: 'equipe' }],
    })
    m.rodar()
    expect(presentes.mock.calls).toEqual([
      [
        [
          { usuario: OUTRO, presenca: { tipo: 'obs_palco', dispositivoId: DISP, versao: 'local', obs: { ...OBS } } },
          { usuario: EU, presenca: { tipo: 'membro', papel: 'admin' } },
        ],
      ],
    ])

    // em :controle, só membros marcam presença, com o corpo vazio
    const controle = m.fabrica.controle(EP)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    await controle.marcarPresenca()
    expect(m.rt.canal(TOPICO_CONTROLE).presencas).toEqual([{}])
  })

  test('entrar-alguem', async () => {
    const m = montar()
    const controle = m.fabrica.controle(EP)
    const entrou = vi.fn()
    const cancelar = controle.aoEntrarAlguem(entrou)
    await tique()
    m.rt.emitirPresenca(m.rt.canal(TOPICO_CONTROLE), 'join')
    m.rodar()
    expect(entrou).toHaveBeenCalledTimes(1)
    cancelar()
    m.rt.emitirPresenca(m.rt.canal(TOPICO_CONTROLE), 'join')
    m.rodar()
    expect(entrou).toHaveBeenCalledTimes(1)
  })

  test('presentes-no-controle (VER-046, I4)', async () => {
    const m = montar()
    const controle = m.fabrica.controle(EP)
    const presentes = vi.fn()
    const cancelar = controle.aoMudarPresentes(presentes)
    await tique()
    const canal = m.rt.canal(TOPICO_CONTROLE)
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirPresenca(canal, 'sync', {
      [EU]: [{ presence_ref: 'r1' }],
      [OUTRO]: [],
      'nao-e-uuid': [{}],
      [DISP.toUpperCase()]: [{}],
    })
    expect(presentes).not.toHaveBeenCalled() // adiado: nunca dentro do callback do realtime-js
    m.rodar()
    // só chaves uuid com ao menos um registro
    expect(presentes.mock.calls).toEqual([[[EU]]])
    // quem se inscreve com o canal já conectado recebe a lista atual
    const tarde = vi.fn()
    controle.aoMudarPresentes(tarde)
    m.rodar()
    expect(tarde.mock.calls).toEqual([[[EU]]])
    cancelar()
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{}] })
    m.rodar()
    expect(presentes).toHaveBeenCalledTimes(1)
    expect(tarde.mock.calls.at(-1)).toEqual([[OUTRO]])
  })

  test('ouvinte-adiado', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const controle = m.fabrica.controle(EP)
    const estadoNoAr = m.fabrica.estado(EP)
    const chamados: string[] = []
    estudio.aoReceber(() => chamados.push('mensagem'))
    estudio.aoMudarPresenca(() => chamados.push('presenca'))
    estudio.aoMudarEstado((e) => chamados.push(`estado:${e}`))
    controle.aoComando(() => chamados.push('comando'))
    estadoNoAr.aoEstado(() => chamados.push('estado-no-ar'))
    controle.aoEntrarAlguem(() => chamados.push('entrou'))
    await tique()
    const e = m.rt.canal('estudio')
    const c = m.rt.canal(TOPICO_CONTROLE)
    const t = m.rt.canal(TOPICO_ESTADO)
    m.rt.emitirStatus(e, 'SUBSCRIBED')
    m.rt.emitirBroadcast(e, 'episodio_ativo_mudou', { remetente: OUTRO })
    m.rt.emitirPresenca(e, 'sync', { [OUTRO]: [{ tipo: 'membro', papel: 'equipe' }] })
    m.rt.emitirBroadcast(c, 'comando', { id: CMD, acao: 'clipe', remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, remetente: OUTRO })
    m.rt.emitirPresenca(c, 'join')
    // nada rodou dentro dos callbacks do realtime-js
    expect(chamados).toEqual([])
    m.rodar()
    expect(chamados.sort()).toEqual(['comando', 'entrou', 'estado-no-ar', 'estado:conectado', 'estado:conectando', 'mensagem', 'presenca'].sort())

    // agendado e cancelado antes de rodar: não chama
    const tarde = vi.fn()
    const cancelar = estudio.aoReceber(tarde)
    m.rt.emitirBroadcast(e, 'episodio_ativo_mudou', { remetente: OUTRO })
    cancelar()
    m.rodar()
    expect(tarde).not.toHaveBeenCalled()
  })

  test('fechar-remove-canal', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const mensagens = vi.fn()
    const estados = vi.fn()
    estudio.aoReceber(mensagens)
    estudio.aoMudarEstado(estados)
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rodar()
    estados.mockClear()
    m.rt.emitirBroadcast(canal, 'episodio_ativo_mudou', { remetente: OUTRO }) // agendado antes de fechar
    await estudio.fechar()
    await estudio.fechar() // idempotente
    m.rt.emitirBroadcast(canal, 'episodio_ativo_mudou', { remetente: OUTRO })
    m.rodar()
    expect(m.rt.contar('removeChannel', 'estudio')).toBe(1)
    expect(mensagens).not.toHaveBeenCalled()
    expect(estados).not.toHaveBeenCalled() // o CLOSED da própria remoção não chega a ninguém
    expect(m.rt.canais()).toEqual([])
    expect(await estudio.enviar({ evento: 'episodio_ativo_mudou' })).toBe('falhou')

    // alça fechada antes de o canal nascer: nenhum canal é criado
    const cedo = m.fabrica.controle(EP)
    await cedo.fechar()
    await tique()
    expect(m.rt.contar('channel', TOPICO_CONTROLE)).toBe(0)
  })

  test('um-canal-por-topico', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const b = m.fabrica.estudio()
    const ma = vi.fn()
    const mb = vi.fn()
    const eb = vi.fn()
    a.aoReceber(ma)
    b.aoReceber(mb)
    await tique()
    expect(m.rt.contar('channel', 'estudio')).toBe(1)
    expect(m.rt.contar('subscribe', 'estudio')).toBe(1)
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    // uma alça aberta depois de conectado fica sabendo do estado atual
    const c = m.fabrica.estudio()
    c.aoMudarEstado(eb)
    await tique()
    expect(m.rt.contar('channel', 'estudio')).toBe(1)
    m.rt.emitirBroadcast(m.rt.canal('estudio'), 'revogacao', { usuario: DISP, remetente: OUTRO })
    m.rodar()
    expect(ma).toHaveBeenCalledTimes(1)
    expect(mb).toHaveBeenCalledTimes(1)
    expect(eb.mock.calls).toEqual([['conectado']])

    m.fabrica.controle(EP)
    m.fabrica.controle(EP2)
    await tique()
    expect(m.rt.criados.map((x) => x.topico)).toEqual(['estudio', TOPICO_CONTROLE, `episodio:${EP2}:controle`])
  })

  test('estado-em-topico-proprio (VER-047)', async () => {
    const m = montar()
    const controle = m.fabrica.controle(EP)
    const a = m.fabrica.estado(EP)
    const b = m.fabrica.estado(EP)
    await tique()
    // um canal por tópico: `:controle` e `:estado` são dois canais; as duas alças de `:estado` dividem um
    expect(m.rt.contar('channel', TOPICO_ESTADO)).toBe(1)
    expect(m.rt.criados.map((x) => x.topico)).toEqual([TOPICO_CONTROLE, TOPICO_ESTADO])
    m.rt.emitirStatus(m.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    m.rt.emitirStatus(m.rt.canal(TOPICO_ESTADO), 'SUBSCRIBED')
    // fechar a primeira alça não derruba o canal; a última o remove (sem untrack: ninguém marca presença em `:estado`)
    await a.fechar()
    expect(m.rt.contar('removeChannel', TOPICO_ESTADO)).toBe(0)
    await b.fechar()
    expect(m.rt.contar('removeChannel', TOPICO_ESTADO)).toBe(1)
    expect(m.rt.contar('untrack', TOPICO_ESTADO)).toBe(0)
    expect(m.rt.canais().map((x) => x.topico)).toEqual([TOPICO_CONTROLE]) // o `:controle` continua
    expect(await controle.enviarComando({ id: CMD, acao: 'clipe' })).toBe('ok')
    // negado em `:estado` sai do mapa: o próximo `estado(EP)` cria um canal novo
    const c = m.fabrica.estado(EP)
    const estados = vi.fn()
    c.aoMudarEstado(estados)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_ESTADO), 'CHANNEL_ERROR', new Error('Unauthorized: You do not have permissions to read from this Channel topic'))
    m.rodar()
    expect(estados.mock.calls.map((x) => x[0])).toEqual(['conectando', 'negado'])
    m.fabrica.estado(EP)
    await tique()
    expect(m.rt.contar('channel', TOPICO_ESTADO)).toBe(3)
  })

  test('fechar-um-nao-derruba-o-outro', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const b = m.fabrica.estudio()
    const mb = vi.fn()
    b.aoReceber(mb)
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    await a.marcarPresenca({ tipo: 'membro', papel: 'equipe' })
    await a.fechar()
    await a.fechar() // fechar a mesma alça de novo não conta como a saída de outra
    expect(m.rt.contar('removeChannel')).toBe(0)
    expect(m.rt.contar('untrack')).toBe(0)
    m.rt.emitirBroadcast(canal, 'episodio_ativo_mudou', { remetente: OUTRO })
    m.rodar()
    expect(mb).toHaveBeenCalledTimes(1)
    expect(await b.enviar({ evento: 'episodio_ativo_mudou' })).toBe('ok')
    // a alça fechada não troca mais a presença do canal: a reconexão remarca a última presença válida
    await a.marcarPresenca({ tipo: 'membro', papel: 'admin' })
    m.rt.emitirStatus(canal, 'TIMED_OUT')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    await tique()
    expect(canal.presencas.at(-1)).toEqual({ tipo: 'membro', papel: 'equipe' })
    expect(canal.presencas).not.toContainEqual({ tipo: 'membro', papel: 'admin' })
    await b.fechar()
    expect(m.rt.contar('untrack', 'estudio')).toBe(1)
    expect(m.rt.contar('removeChannel', 'estudio')).toBe(1)
    // untrack antes do removeChannel
    const ordem = m.rt.registro.filter((r) => r[0] === 'untrack' || r[0] === 'removeChannel').map((r) => r[0])
    expect(ordem).toEqual(['untrack', 'removeChannel'])
  })

  test('presence-antes-do-subscribe', async () => {
    const m = montar()
    m.fabrica.estudio()
    m.fabrica.controle(EP)
    await tique()
    for (const topico of ['estudio', TOPICO_CONTROLE]) {
      const doTopico = m.rt.registro.filter((r) => r[1] === topico)
      const iSubscribe = doTopico.findIndex((r) => r[0] === 'subscribe')
      const ons = doTopico.map((r, i) => [r, i] as const).filter(([r]) => r[0] === 'on')
      expect(ons.map(([r]) => [r[2], r[3]])).toEqual([
        ['broadcast', '*'],
        ['presence', 'sync'],
        ['presence', 'join'],
      ])
      expect(ons.every(([, i]) => i < iSubscribe)).toBe(true)
    }
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    const antes = m.rt.contar('on')
    m.fabrica.estudio()
    await tique()
    expect(m.rt.contar('on')).toBe(antes)
  })

  test('canal-fechado-sai-do-registro', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const b = m.fabrica.estudio()
    const ea = vi.fn()
    const eb = vi.fn()
    a.aoMudarEstado(ea)
    b.aoMudarEstado(eb)
    await tique()
    const velho = m.rt.canal('estudio')
    m.rt.emitirStatus(velho, 'SUBSCRIBED')
    m.rt.emitirStatus(velho, 'CLOSED') // o servidor fecha (por exemplo, na renovação do token depois de uma revogação)
    m.rodar()
    expect(ea.mock.calls.at(-1)).toEqual(['fechado'])
    expect(eb.mock.calls.at(-1)).toEqual(['fechado'])
    // com a e b ainda abertas, um abrir() novo cria outro canal
    const c = m.fabrica.estudio()
    const ec = vi.fn()
    c.aoMudarEstado(ec)
    await tique()
    expect(m.rt.contar('channel', 'estudio')).toBe(2)
    expect(m.rt.contar('subscribe', 'estudio')).toBe(2)
    expect(m.rt.canal('estudio')).not.toBe(velho)
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    m.rodar()
    expect(ec.mock.calls.map((x) => x[0])).toEqual(['conectando', 'conectado'])
    expect(ea.mock.calls.at(-1)).toEqual(['fechado']) // as alças velhas não voltam a conectado
    expect(await a.enviar({ evento: 'episodio_ativo_mudou' })).toBe('falhou')
  })

  test('reabrir-depois-de-fechado', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const b = m.fabrica.estudio()
    await tique()
    const velho = m.rt.canal('estudio')
    m.rt.emitirStatus(velho, 'SUBSCRIBED')
    m.rt.emitirStatus(velho, 'CLOSED')
    // a alça que recebeu fechado se fecha e abre de novo
    await a.fechar()
    const a2 = m.fabrica.estudio()
    const ea2 = vi.fn()
    const ma2 = vi.fn()
    a2.aoMudarEstado(ea2)
    a2.aoReceber(ma2)
    await tique()
    const novo = m.rt.canal('estudio')
    expect(novo).not.toBe(velho)
    m.rt.emitirStatus(novo, 'SUBSCRIBED')
    m.rodar()
    expect(ea2.mock.calls.at(-1)).toEqual(['conectado'])
    // fechar depois a outra alça antiga não remove o canal novo (nem chama removeChannel do velho, já fechado)
    await b.fechar()
    await tique()
    expect(m.rt.contar('removeChannel')).toBe(0)
    expect(m.rt.canais()).toEqual([novo])
    m.rt.emitirBroadcast(novo, 'episodio_ativo_mudou', { remetente: OUTRO })
    m.rodar()
    expect(ma2).toHaveBeenCalledTimes(1)
    expect(await a2.enviar({ evento: 'episodio_ativo_mudou' })).toBe('ok')
  })

  test('abrir-durante-remocao', async () => {
    // a janela real da remoção pendente é o untrack: o canal continua inscrito na lista até o servidor responder
    const m = montar()
    m.rt.segurarUntrack()
    const a = m.fabrica.estudio()
    await tique()
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    await a.marcarPresenca({ tipo: 'membro', papel: 'equipe' })
    const fechando = a.fechar()
    expect(m.rt.canais()).toHaveLength(1) // ainda inscrito, esperando o untrack
    const b = m.fabrica.estudio()
    const eb = vi.fn()
    b.aoMudarEstado(eb)
    await tique()
    m.rodar()
    expect(eb.mock.calls).toEqual([['conectando']])
    expect(m.rt.contar('channel', 'estudio')).toBe(1) // nenhum canal novo enquanto o velho está saindo
    expect(m.rt.contar('removeChannel')).toBe(0)
    m.rt.liberarUntracks()
    await fechando
    await tique()
    expect(m.rt.contar('channel', 'estudio')).toBe(2)
    expect(m.rt.contar('subscribe', 'estudio')).toBe(2)
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    m.rodar()
    expect(eb.mock.calls.map((x) => x[0])).toEqual(['conectando', 'conectado'])
  })

  test('negado-remove-o-canal', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const ea = vi.fn()
    a.aoMudarEstado(ea)
    await tique()
    const velho = m.rt.canal('estudio')
    m.rt.emitirStatus(velho, 'CHANNEL_ERROR', new Error('Unauthorized: You do not have permissions to read from this Channel topic: estudio'))
    m.rodar()
    expect(ea.mock.calls.at(-1)).toEqual(['negado'])
    // o canal com erro continua na lista do cliente (e tentaria de novo): é removido aqui
    expect(m.rt.contar('removeChannel', 'estudio')).toBe(1)
    expect(m.rt.canais()).toEqual([]) // o removeChannel fecha na hora
    const b = m.fabrica.estudio()
    await tique()
    await tique()
    expect(m.rt.contar('channel', 'estudio')).toBe(2)
    expect(m.rt.canal('estudio')).not.toBe(velho)
    // fechar a alça negada depois não remove de novo; o CLOSED da remoção não muda o estado dela
    await a.fechar()
    m.rodar()
    expect(m.rt.contar('removeChannel')).toBe(1)
    expect(ea.mock.calls.at(-1)).toEqual(['negado'])
    await b.fechar()
  })

  test('eco-local', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const b = m.fabrica.estudio()
    const ma = vi.fn()
    const mb = vi.fn()
    a.aoReceber(ma)
    b.aoReceber(mb)
    await tique()
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    expect(await a.enviar({ evento: 'episodio_ativo_mudou' })).toBe('ok')
    m.rodar()
    expect(mb.mock.calls).toEqual([[{ evento: 'episodio_ativo_mudou' }, EU]])
    expect(ma).not.toHaveBeenCalled()
    // com o ack sem resposta, a outra alça recebe do mesmo jeito (a mudança no banco já aconteceu)
    m.rt.responderSend('timed out')
    expect(await a.enviar({ evento: 'revogacao', usuario: OUTRO })).toBe('sem_resposta')
    m.rodar()
    expect(mb.mock.calls).toEqual([
      [{ evento: 'episodio_ativo_mudou' }, EU],
      [{ evento: 'revogacao', usuario: OUTRO }, EU],
    ])
    expect(ma).not.toHaveBeenCalled()

    // também em :estado (VER-047): o estado publicado por uma alça chega às outras do mesmo cliente
    const p = m.fabrica.estado(EP)
    const q = m.fabrica.estado(EP)
    const eq = vi.fn()
    const ep = vi.fn()
    p.aoEstado(ep)
    q.aoEstado(eq)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_ESTADO), 'SUBSCRIBED')
    m.rt.responderSend('ok')
    await p.publicarEstado(ESTADO)
    m.rodar()
    expect(eq.mock.calls).toEqual([[ESTADO, EU]])
    expect(ep).not.toHaveBeenCalled()
  })

  test('untrack-so-conectado-com-presenca', async () => {
    // presença marcada, mas o canal nunca entrou: sem untrack (ficaria até 10 s na fila do phoenix)
    const m = montar()
    const a = m.fabrica.estudio()
    await tique()
    await a.marcarPresenca({ tipo: 'membro', papel: 'equipe' })
    await a.fechar()
    expect(m.rt.contar('untrack')).toBe(0)
    expect(m.rt.contar('removeChannel')).toBe(1)
    // conectado, mas sem presença marcada: sem untrack
    const b = m.fabrica.controle(EP)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    await b.fechar()
    expect(m.rt.contar('untrack')).toBe(0)
    expect(m.rt.contar('removeChannel')).toBe(2)
    // conectado e com presença: untrack antes da remoção
    const c = m.fabrica.estudio()
    await tique()
    m.rt.emitirStatus(m.rt.canal('estudio'), 'SUBSCRIBED')
    await c.marcarPresenca({ tipo: 'membro', papel: 'equipe' })
    await c.fechar()
    expect(m.rt.contar('untrack')).toBe(1)
  })

  test('presenca-para-quem-chega-depois', async () => {
    const m = montar()
    const a = m.fabrica.estudio()
    const pa = vi.fn()
    a.aoMudarPresenca(pa)
    await tique()
    m.rodar()
    expect(pa).not.toHaveBeenCalled() // antes de conectar, nada a entregar
    const canal = m.rt.canal('estudio')
    // canal já criado, mas ainda conectando: quem se inscreve agora não recebe nada até o sync
    const cedo = vi.fn()
    m.fabrica.estudio().aoMudarPresenca(cedo)
    m.rodar()
    expect(cedo).not.toHaveBeenCalled()
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ tipo: 'obs_palco', dispositivoId: DISP, versao: 'local', obs: null, presence_ref: 'r1' }] })
    m.rodar()
    expect(pa).toHaveBeenCalledTimes(1)
    // a alça aberta depois do sync (o painel depois do useAoVivo) recebe logo a presença atual, adiada
    const b = m.fabrica.estudio()
    const pb = vi.fn()
    b.aoMudarPresenca(pb)
    expect(pb).not.toHaveBeenCalled()
    m.rodar()
    expect(pb.mock.calls).toEqual([[[{ usuario: OUTRO, presenca: { tipo: 'obs_palco', dispositivoId: DISP, versao: 'local', obs: null } }]]])
    expect(pa).toHaveBeenCalledTimes(1) // a primeira alça não recebe de novo
    // reconectando: a presença guardada pode estar velha; nada é entregue até o próximo sync
    m.rt.emitirStatus(canal, 'TIMED_OUT')
    const tarde = vi.fn()
    m.fabrica.estudio().aoMudarPresenca(tarde)
    m.rodar()
    expect(tarde).not.toHaveBeenCalled()
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirPresenca(canal, 'sync')
    m.rodar()
    expect(tarde).toHaveBeenCalledTimes(1)
    expect(cedo).toHaveBeenCalledTimes(2) // o sync depois de conectar e este
  })

  test('criar-canal-que-falha-vira-fechado', async () => {
    // outro código do mesmo cliente já inscreveu o tópico: o channel() devolve esse canal
    const m = montar()
    const alheio = m.rt.cliente.channel('estudio')
    alheio.subscribe()
    const a = m.fabrica.estudio()
    const ea = vi.fn()
    a.aoMudarEstado(ea)
    await tique()
    m.rodar()
    expect(ea.mock.calls.map((c) => c[0])).toEqual(['conectando', 'fechado'])
    expect(m.rt.contar('on')).toBe(0) // nada registrado no canal alheio
    expect(m.rt.contar('removeChannel')).toBe(0) // nem removido daqui
    expect(m.rt.contar('subscribe', 'estudio')).toBe(1)
    await a.fechar()
    expect(m.rt.contar('removeChannel')).toBe(0)

    // channel() que lança: também fechado, sem rejeição solta
    const m2 = montar()
    vi.spyOn(m2.rt.cliente, 'channel').mockImplementationOnce(() => {
      throw new Error('falhou')
    })
    const b = m2.fabrica.controle(EP)
    const eb = vi.fn()
    b.aoMudarEstado(eb)
    await tique()
    m2.rodar()
    expect(eb.mock.calls.map((c) => c[0])).toEqual(['conectando', 'fechado'])
    // a reabertura cria um canal novo
    await b.fechar()
    const c = m2.fabrica.controle(EP)
    await tique()
    m2.rt.emitirStatus(m2.rt.canal(TOPICO_CONTROLE), 'SUBSCRIBED')
    const ec = vi.fn()
    c.aoMudarEstado(ec)
    m2.rodar()
    expect(ec.mock.calls).toEqual([['conectado']])
  })

  test('outra-fabrica-espera-a-remocao', async () => {
    const fila: (() => void)[] = []
    const rt = criarRealtimeFalso()
    rt.segurarUntrack()
    const cliente = rt.cliente as unknown as SupabaseClient
    const fab1 = criarFabricaDeCanais(cliente, EU, (f) => fila.push(f))
    const a = fab1.estudio()
    await tique()
    rt.emitirStatus(rt.canal('estudio'), 'SUBSCRIBED')
    await a.marcarPresenca({ tipo: 'membro', papel: 'equipe' })
    const fechando = a.fechar() // remoção pendente: o untrack espera o servidor, com o canal ainda inscrito
    // outro usuário no mesmo cliente (canaisPorUsuario): outra fábrica, mesma remoção a esperar
    const fab2 = criarFabricaDeCanais(cliente, OUTRO, (f) => fila.push(f))
    const b = fab2.estudio()
    const eb = vi.fn()
    b.aoMudarEstado(eb)
    await tique()
    while (fila.length > 0) fila.shift()!()
    expect(eb.mock.calls).toEqual([['conectando']]) // sem esperar, o channel() devolveria o canal inscrito → fechado
    expect(rt.contar('channel', 'estudio')).toBe(1)
    rt.liberarUntracks()
    await fechando
    await tique()
    expect(rt.contar('channel', 'estudio')).toBe(2)
    rt.emitirStatus(rt.canal('estudio'), 'SUBSCRIBED')
    while (fila.length > 0) fila.shift()!()
    expect(eb.mock.calls.map((x) => x[0])).toEqual(['conectando', 'conectado'])
    expect((rt.canal('estudio').config as { presence: { key: string } }).presence.key).toBe(OUTRO)
  })
})

/*
 * Canal de vídeo (PLA-005, D1, D2): só recebe no tópico da própria sessão (`video:<usuarioId da fábrica>`) e envia pela
 * `rpc('enviar_sinal_de_video')`, nunca pelo Broadcast. O cliente falso junta o Realtime falso a uma `rpc` falsa.
 */
const SESSAO = '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a6b'
const ID_DA_MENSAGEM = '4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c'
const TOPICO_VIDEO = `video:${EU}`
const SDP = 'v=0\r\no=- 1 2 IN IP4 192.0.2.1\r\ns=-\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'

type RespostaDaRpc = { data: unknown; error: { code?: string; message?: string } | null; status?: number }

function montarVideo() {
  const fila: (() => void)[] = []
  const rt = criarRealtimeFalso()
  const rpc = vi.fn(async (_fn: string, _args: Record<string, unknown>): Promise<RespostaDaRpc> => ({ data: 'enviado', error: null, status: 200 }))
  const cliente = { channel: rt.cliente.channel, removeChannel: rt.cliente.removeChannel, rpc }
  const fabrica = criarFabricaDeCanais(cliente as unknown as SupabaseClient, EU, (f) => fila.push(f))
  return {
    rt,
    rpc,
    fabrica,
    rodar() {
      while (fila.length > 0) fila.shift()!()
    },
  }
}

describe('canal de vídeo', () => {
  test('video-topico-da-sessao', async () => {
    const m = montarVideo()
    m.fabrica.videoDaCamera()
    await tique()
    expect(m.rt.criados.map((c) => c.topico)).toEqual([TOPICO_VIDEO])
    expect(m.rt.canal(TOPICO_VIDEO).config).toEqual({ private: true, broadcast: { ack: true, self: false }, presence: { key: EU } })
    const m2 = montarVideo()
    m2.fabrica.videoDaObs()
    await tique()
    expect(m2.rt.criados.map((c) => c.topico)).toEqual([TOPICO_VIDEO])
    // usuário fora do formato uuid: lança (o tópico nunca sai do texto exato)
    const rt = criarRealtimeFalso()
    expect(() => criarFabricaDeCanais(rt.cliente as unknown as SupabaseClient, DISP.toUpperCase()).videoDaCamera()).toThrow()
    expect(rt.criados).toHaveLength(0)
  })

  test('video-envia-pela-rpc', async () => {
    const m = montarVideo()
    const camera = m.fabrica.videoDaCamera()
    const obs = m.fabrica.videoDaObs()
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_VIDEO), 'SUBSCRIBED')
    expect(await camera.enviar({ tipo: 'oferta', sessao: SESSAO, sdp: SDP })).toBe('ok')
    expect(await camera.enviar({ tipo: 'encerrar', sessao: SESSAO })).toBe('ok')
    expect(await obs.enviar({ tipo: 'pronto', sessao: SESSAO })).toBe('ok')
    expect(await obs.enviar({ tipo: 'resposta', sessao: SESSAO, sdp: SDP })).toBe('ok')
    expect(m.rpc.mock.calls).toEqual([
      ['enviar_sinal_de_video', { p_tipo: 'oferta', p_sessao: SESSAO, p_sdp: SDP }],
      ['enviar_sinal_de_video', { p_tipo: 'encerrar', p_sessao: SESSAO, p_sdp: null }],
      ['enviar_sinal_de_video', { p_tipo: 'pronto', p_sessao: SESSAO, p_sdp: null }],
      ['enviar_sinal_de_video', { p_tipo: 'resposta', p_sessao: SESSAO, p_sdp: SDP }],
    ])
    // nunca pelo Broadcast, nem com o canal conectado
    expect(m.rt.canal(TOPICO_VIDEO).enviados).toEqual([])
    expect(m.rt.contar('send')).toBe(0)

    // respostas da função
    const respostas: [RespostaDaRpc, string][] = [
      [{ data: 'sem_par', error: null, status: 200 }, 'sem_par'],
      [{ data: null, error: { code: '54000', message: 'limite de sinais' }, status: 400 }, 'limite'],
      [{ data: null, error: { code: '42501', message: 'sem permissão' }, status: 403 }, 'falhou'],
      [{ data: null, error: { code: '55000', message: 'sem episódio ativo' }, status: 400 }, 'falhou'],
      [{ data: null, error: { code: '22023', message: 'sinal inválido' }, status: 400 }, 'falhou'],
      [{ data: null, error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 }, 'falhou'], // rede ou tempo-limite
      [{ data: 'outra coisa', error: null, status: 200 }, 'falhou'],
      [{ data: null, error: null, status: 204 }, 'falhou'],
    ]
    for (const [resposta, esperado] of respostas) {
      m.rpc.mockResolvedValueOnce(resposta)
      expect(await camera.enviar({ tipo: 'encerrar', sessao: SESSAO })).toBe(esperado)
    }
    m.rpc.mockRejectedValueOnce(new Error('rede'))
    expect(await obs.enviar({ tipo: 'pronto', sessao: SESSAO })).toBe('falhou')
    expect(m.rt.contar('send')).toBe(0)
  })

  test('video-recebe-valida', async () => {
    const m = montarVideo()
    const camera = m.fabrica.videoDaCamera()
    const recebidos = vi.fn()
    camera.aoSinal(recebidos)
    await tique()
    const c = m.rt.canal(TOPICO_VIDEO)
    // na câmera, só os sinais do obs_camera: oferta e encerrar com outro tipo... do lado errado, descartados
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'oferta', sessao: SESSAO, sdp: SDP, remetente: OUTRO, id: ID_DA_MENSAGEM })
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'resposta', sessao: SESSAO, sdp: SDP, id: ID_DA_MENSAGEM }) // sem remetente
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'resposta', sessao: SESSAO, sdp: SDP, remetente: OUTRO.toUpperCase() })
    m.rt.emitirBroadcast(c, 'outro', { tipo: 'resposta', sessao: SESSAO, sdp: SDP, remetente: OUTRO }) // evento diferente
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'resposta', sessao: SESSAO, sdp: 'x', remetente: OUTRO }) // SDP fora da regra
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'pronto', sessao: SESSAO, remetente: OUTRO, extra: 1 }) // chave a mais
    m.rodar()
    expect(recebidos).not.toHaveBeenCalled()
    // válidos, com remetente e id: chegam com o remetente, sem o id
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'resposta', sessao: SESSAO, sdp: SDP, remetente: OUTRO, id: ID_DA_MENSAGEM })
    m.rt.emitirBroadcast(c, 'sinal', { tipo: 'pronto', sessao: SESSAO, remetente: OUTRO })
    expect(recebidos).not.toHaveBeenCalled() // nunca dentro do callback do realtime-js
    m.rodar()
    expect(recebidos.mock.calls).toEqual([
      [{ tipo: 'resposta', sessao: SESSAO, sdp: SDP }, OUTRO],
      [{ tipo: 'pronto', sessao: SESSAO }, OUTRO],
    ])

    // no obs_camera, só os da câmera
    const m2 = montarVideo()
    const obs = m2.fabrica.videoDaObs()
    const r2 = vi.fn()
    obs.aoSinal(r2)
    await tique()
    const c2 = m2.rt.canal(TOPICO_VIDEO)
    m2.rt.emitirBroadcast(c2, 'sinal', { tipo: 'resposta', sessao: SESSAO, sdp: SDP, remetente: OUTRO })
    m2.rt.emitirBroadcast(c2, 'sinal', { tipo: 'pronto', sessao: SESSAO, remetente: OUTRO })
    m2.rodar()
    expect(r2).not.toHaveBeenCalled()
    m2.rt.emitirBroadcast(c2, 'sinal', { tipo: 'oferta', sessao: SESSAO, sdp: SDP, remetente: OUTRO, id: ID_DA_MENSAGEM })
    m2.rt.emitirBroadcast(c2, 'sinal', { tipo: 'encerrar', sessao: SESSAO, remetente: OUTRO })
    m2.rodar()
    expect(r2.mock.calls).toEqual([
      [{ tipo: 'oferta', sessao: SESSAO, sdp: SDP }, OUTRO],
      [{ tipo: 'encerrar', sessao: SESSAO }, OUTRO],
    ])
  })

  test('video-um-canal-por-topico', async () => {
    const m = montarVideo()
    const a = m.fabrica.videoDaCamera()
    const b = m.fabrica.videoDaCamera()
    const ra = vi.fn()
    const rb = vi.fn()
    a.aoSinal(ra)
    b.aoSinal(rb)
    await tique()
    expect(m.rt.contar('channel', TOPICO_VIDEO)).toBe(1)
    m.rt.emitirBroadcast(m.rt.canal(TOPICO_VIDEO), 'sinal', { tipo: 'pronto', sessao: SESSAO, remetente: OUTRO })
    m.rodar()
    expect(ra).toHaveBeenCalledTimes(1)
    expect(rb).toHaveBeenCalledTimes(1)
    // o envio de uma alça não ecoa nas outras (nada passa pelo Broadcast)
    await a.enviar({ tipo: 'encerrar', sessao: SESSAO })
    m.rodar()
    expect(rb).toHaveBeenCalledTimes(1)
  })

  test('video-fechar', async () => {
    const m = montarVideo()
    const a = m.fabrica.videoDaCamera()
    const b = m.fabrica.videoDaCamera()
    const estados = vi.fn()
    b.aoMudarEstado(estados)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_VIDEO), 'SUBSCRIBED')
    m.rodar()
    expect(estados.mock.calls.map((x) => x[0])).toEqual(['conectando', 'conectado'])
    await a.fechar()
    expect(m.rt.contar('removeChannel')).toBe(0)
    await b.fechar()
    await b.fechar()
    expect(m.rt.contar('removeChannel', TOPICO_VIDEO)).toBe(1)
    expect(m.rt.contar('untrack')).toBe(0)
    // negado (sem episódio ou sessão revogada): sai do mapa; a próxima abertura cria um canal novo
    const c = m.fabrica.videoDaObs()
    const ec = vi.fn()
    c.aoMudarEstado(ec)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_VIDEO), 'CHANNEL_ERROR', new Error(`Unauthorized: You do not have permissions to read from this Channel topic: ${TOPICO_VIDEO}`))
    m.rodar()
    expect(ec.mock.calls.map((x) => x[0])).toEqual(['conectando', 'negado'])
    m.fabrica.videoDaObs()
    await tique()
    expect(m.rt.contar('channel', TOPICO_VIDEO)).toBe(3)
  })

  test('video-enviar-depois-de-fechar', async () => {
    // VER-051, rodada 1 (N1): a alça fechada não chama a rpc (como as outras alças); antes de fechar, chama mesmo sem canal conectado
    const m = montarVideo()
    const a = m.fabrica.videoDaCamera()
    expect(await a.enviar({ tipo: 'encerrar', sessao: SESSAO })).toBe('ok') // canal ainda conectando: a rpc não depende dele
    expect(m.rpc).toHaveBeenCalledTimes(1)
    await a.fechar()
    expect(await a.enviar({ tipo: 'encerrar', sessao: SESSAO })).toBe('falhou')
    expect(m.rpc).toHaveBeenCalledTimes(1)
    // outra alça do mesmo tópico, ainda aberta, continua enviando
    const b = m.fabrica.videoDaObs()
    const c = m.fabrica.videoDaObs()
    await c.fechar()
    expect(await b.enviar({ tipo: 'pronto', sessao: SESSAO })).toBe('ok')
    expect(await c.enviar({ tipo: 'pronto', sessao: SESSAO })).toBe('falhou')
    expect(m.rpc).toHaveBeenCalledTimes(2)
  })

  test('video-sem-presenca', async () => {
    const m = montarVideo()
    const a = m.fabrica.videoDaCamera()
    await tique()
    const canal = m.rt.canal(TOPICO_VIDEO)
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirStatus(canal, 'TIMED_OUT')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    await a.enviar({ tipo: 'encerrar', sessao: SESSAO })
    await a.fechar()
    expect(m.rt.contar('track')).toBe(0)
    expect(m.rt.contar('untrack')).toBe(0)
    expect(canal.presencas).toEqual([])
    // a alça de vídeo não oferece marcarPresenca nem enviar pelo Broadcast
    expect(Object.keys(a).sort()).toEqual(['aoMudarEstado', 'aoSinal', 'enviar', 'fechar'])
  })
})

/*
 * Canal de gestos (PLA-006, D2, D4; Tarefa 4): o palco e o aparelho que reconhece só **recebem** no tópico da própria sessão
 * (`gestos:<usuarioId da fábrica>`); o banco publica com `realtime.send` (`enviar_gesto` e `definir_gestos_ligados`) e
 * nenhum cliente envia nem marca presença nesses tópicos. Toda mensagem passa pelo remetente e pelo leitor do domínio.
 */
const TOPICO_GESTOS = `gestos:${EU}`
const GESTO_ID = '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e'
const DISPOSITIVO_DO_GESTO = '8d9e0f1a-2b3c-4d4e-9f5a-6b7c8d9e0f1a'
const GESTO_NO_FIO = { tipo: 'gesto', gesto_id: GESTO_ID, gesto: 'ILoveYou', dispositivo: DISPOSITIVO_DO_GESTO, remetente: OUTRO, id: ID_DA_MENSAGEM }
const AVISO_NO_FIO = { tipo: 'gestos_mudaram', remetente: OUTRO, id: ID_DA_MENSAGEM }

describe('canal de gestos', () => {
  test('gestos-topico-da-sessao', async () => {
    const m = montar()
    m.fabrica.gestosDoPalco()
    await tique()
    expect(m.rt.criados.map((c) => c.topico)).toEqual([TOPICO_GESTOS])
    expect(m.rt.canal(TOPICO_GESTOS).config).toEqual({ private: true, broadcast: { ack: true, self: false }, presence: { key: EU } })
    const m2 = montar()
    m2.fabrica.gestos()
    await tique()
    expect(m2.rt.criados.map((c) => c.topico)).toEqual([TOPICO_GESTOS])
    expect(m2.rt.canal(TOPICO_GESTOS).config).toEqual({ private: true, broadcast: { ack: true, self: false }, presence: { key: EU } })
    // usuário fora do formato uuid (inclusive em maiúsculas): lança, nenhum canal (o tópico nunca sai do texto exato)
    const rt = criarRealtimeFalso()
    expect(() => criarFabricaDeCanais(rt.cliente as unknown as SupabaseClient, EU.toUpperCase()).gestosDoPalco()).toThrow()
    expect(() => criarFabricaDeCanais(rt.cliente as unknown as SupabaseClient, `${EU} `).gestos()).toThrow()
    await tique()
    expect(rt.criados).toHaveLength(0)
  })

  test('gestos-sem-envio-pelo-canal', async () => {
    const m = montar()
    const palco = m.fabrica.gestosDoPalco()
    const disp = m.fabrica.gestos()
    palco.aoGesto(() => {})
    palco.aoAviso(() => {})
    disp.aoAviso(() => {})
    await tique()
    const canal = m.rt.canal(TOPICO_GESTOS)
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirStatus(canal, 'TIMED_OUT')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirBroadcast(canal, 'gesto', GESTO_NO_FIO)
    m.rt.emitirBroadcast(canal, 'gestos_mudaram', AVISO_NO_FIO)
    m.rodar()
    await palco.fechar()
    await disp.fechar()
    // nenhum envio pelo Broadcast, nenhuma presença, nenhum untrack (nunca houve track)
    expect(m.rt.contar('send')).toBe(0)
    expect(m.rt.contar('track')).toBe(0)
    expect(m.rt.contar('untrack')).toBe(0)
    expect(canal.enviados).toEqual([])
    expect(canal.presencas).toEqual([])
    // as alças não oferecem envio nem presença
    expect(Object.keys(palco).sort()).toEqual(['aoAviso', 'aoGesto', 'aoMudarEstado', 'fechar'])
    expect(Object.keys(disp).sort()).toEqual(['aoAviso', 'aoMudarEstado', 'fechar'])
  })

  test('gestos-recebe-valida', async () => {
    const m = montar()
    const palco = m.fabrica.gestosDoPalco()
    const gestos = vi.fn()
    const avisos = vi.fn()
    palco.aoGesto(gestos)
    palco.aoAviso(avisos)
    await tique()
    const c = m.rt.canal(TOPICO_GESTOS)
    // no palco: comando no tópico de gestos, gesto sem remetente, remetente em maiúsculas, None, chave a mais, evento
    // trocado e aviso com valor: descartados
    m.rt.emitirBroadcast(c, 'comando', { id: CMD, acao: 'clipe', remetente: OUTRO })
    m.rt.emitirBroadcast(c, 'gesto', { id: CMD, acao: 'clipe', remetente: OUTRO })
    const { remetente: _r, ...semRemetente } = GESTO_NO_FIO
    m.rt.emitirBroadcast(c, 'gesto', semRemetente)
    m.rt.emitirBroadcast(c, 'gesto', { ...GESTO_NO_FIO, remetente: OUTRO.toUpperCase() })
    m.rt.emitirBroadcast(c, 'gesto', { ...GESTO_NO_FIO, gesto: 'None' })
    m.rt.emitirBroadcast(c, 'gesto', { ...GESTO_NO_FIO, extra: 1 })
    m.rt.emitirBroadcast(c, 'gestos_mudaram', GESTO_NO_FIO)
    m.rt.emitirBroadcast(c, 'gesto', AVISO_NO_FIO)
    m.rt.emitirBroadcast(c, 'gestos_mudaram', { ...AVISO_NO_FIO, ligados: true })
    m.rt.emitirBroadcast(c, 'gestos_mudaram', { tipo: 'gestos_mudaram' }) // sem remetente
    m.rodar()
    expect(gestos).not.toHaveBeenCalled()
    expect(avisos).not.toHaveBeenCalled()
    // válidos: o gesto chega com o remetente e o dispositivo postos pelo banco, sem o id da mensagem; o aviso, sem valor
    m.rt.emitirBroadcast(c, 'gesto', GESTO_NO_FIO)
    m.rt.emitirBroadcast(c, 'gestos_mudaram', AVISO_NO_FIO)
    expect(gestos).not.toHaveBeenCalled() // nunca dentro do callback do realtime-js
    expect(avisos).not.toHaveBeenCalled()
    m.rodar()
    expect(gestos.mock.calls).toEqual([[{ id: GESTO_ID, gesto: 'ILoveYou', dispositivoId: DISPOSITIVO_DO_GESTO }, OUTRO]])
    expect(avisos.mock.calls).toEqual([[]])

    // no aparelho que reconhece: só o aviso; um gesto aqui é descartado
    const m2 = montar()
    const disp = m2.fabrica.gestos()
    const avisosDoAparelho = vi.fn()
    disp.aoAviso(avisosDoAparelho)
    await tique()
    const c2 = m2.rt.canal(TOPICO_GESTOS)
    m2.rt.emitirBroadcast(c2, 'gesto', GESTO_NO_FIO)
    m2.rt.emitirBroadcast(c2, 'comando', { id: CMD, acao: 'clipe', remetente: OUTRO })
    m2.rt.emitirBroadcast(c2, 'gestos_mudaram', { tipo: 'gestos_mudaram', id: ID_DA_MENSAGEM }) // sem remetente
    m2.rt.emitirBroadcast(c2, 'gestos_mudaram', { ...AVISO_NO_FIO, ligados: false })
    m2.rodar()
    expect(avisosDoAparelho).not.toHaveBeenCalled()
    m2.rt.emitirBroadcast(c2, 'gestos_mudaram', AVISO_NO_FIO)
    m2.rodar()
    expect(avisosDoAparelho.mock.calls).toEqual([[]])
  })

  test('gestos-um-canal-por-topico', async () => {
    const m = montar()
    const a = m.fabrica.gestosDoPalco()
    const b = m.fabrica.gestosDoPalco()
    const d = m.fabrica.gestos()
    const ga = vi.fn()
    const gb = vi.fn()
    const ad = vi.fn()
    a.aoGesto(ga)
    b.aoGesto(gb)
    d.aoAviso(ad)
    await tique()
    expect(m.rt.contar('channel', TOPICO_GESTOS)).toBe(1)
    m.rt.emitirBroadcast(m.rt.canal(TOPICO_GESTOS), 'gesto', GESTO_NO_FIO)
    m.rt.emitirBroadcast(m.rt.canal(TOPICO_GESTOS), 'gestos_mudaram', AVISO_NO_FIO)
    m.rodar()
    expect(ga).toHaveBeenCalledTimes(1)
    expect(gb).toHaveBeenCalledTimes(1)
    expect(ad).toHaveBeenCalledTimes(1)
    // um ouvinte cancelado não recebe mais
    const cancelar = a.aoAviso(ad)
    cancelar()
    m.rt.emitirBroadcast(m.rt.canal(TOPICO_GESTOS), 'gestos_mudaram', AVISO_NO_FIO)
    m.rodar()
    expect(ad).toHaveBeenCalledTimes(2)
  })

  test('gestos-fechar', async () => {
    const m = montar()
    const a = m.fabrica.gestosDoPalco()
    const b = m.fabrica.gestos()
    const estados = vi.fn()
    const gestos = vi.fn()
    b.aoMudarEstado(estados)
    a.aoGesto(gestos)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_GESTOS), 'SUBSCRIBED')
    m.rodar()
    expect(estados.mock.calls.map((x) => x[0])).toEqual(['conectando', 'conectado'])
    await a.fechar()
    // fechada, a alça não recebe mais (e ganhar ouvinte depois não faz nada)
    m.rt.emitirBroadcast(m.rt.canal(TOPICO_GESTOS), 'gesto', GESTO_NO_FIO)
    a.aoGesto(gestos)
    m.rodar()
    expect(gestos).not.toHaveBeenCalled()
    expect(m.rt.contar('removeChannel')).toBe(0)
    await b.fechar()
    await b.fechar()
    expect(m.rt.contar('removeChannel', TOPICO_GESTOS)).toBe(1)
    expect(m.rt.contar('untrack')).toBe(0)
    // negado (sem episódio ativo ou sessão revogada): sai do mapa; a próxima abertura cria um canal novo
    const c = m.fabrica.gestos()
    const ec = vi.fn()
    c.aoMudarEstado(ec)
    await tique()
    m.rt.emitirStatus(m.rt.canal(TOPICO_GESTOS), 'CHANNEL_ERROR', new Error(`Unauthorized: You do not have permissions to read from this Channel topic: ${TOPICO_GESTOS}`))
    m.rodar()
    expect(ec.mock.calls.map((x) => x[0])).toEqual(['conectando', 'negado'])
    m.fabrica.gestosDoPalco()
    await tique()
    expect(m.rt.contar('channel', TOPICO_GESTOS)).toBe(3)
  })
})

/*
 * E6 (PLA-007, D7; revisão 2, R1-I2; Tarefa 4): a versão das mensagens que o leitor estrito recusa. O adaptador lê a
 * `versao` no corpo cru de cada presença de aparelho e de cada estado **antes** do leitor estrito e a entrega só por
 * `aoVersoes`/`aoVersaoDoEstado`; a mensagem recusada continua fora de `aoMudarPresenca` e de `aoEstado`.
 */
describe('versão das mensagens recusadas (PLA-007, D7)', () => {
  const PRESENCA = { tipo: 'camera', dispositivoId: DISP, versao: 'b1b2c3d', obs: null }

  test('presenca-recusada-ainda-da-versao', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const presentes = vi.fn()
    const versoes = vi.fn()
    estudio.aoMudarPresenca(presentes)
    estudio.aoVersoes(versoes)
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    // uma presença de um deploy futuro: chave nova desconhecida; o leitor estrito recusa, a versão ainda passa
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ ...PRESENCA, bateriaNova: 0.5, presence_ref: 'r1' }] })
    expect(versoes).not.toHaveBeenCalled() // adiado: nunca dentro do callback do realtime-js
    m.rodar()
    expect(presentes.mock.calls.at(-1)).toEqual([[]])
    expect(versoes.mock.calls.at(-1)).toEqual([[{ usuario: OUTRO, versao: 'b1b2c3d' }]])
    // a mesma presença com a forma atual chega às duas
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ ...PRESENCA, presence_ref: 'r1' }] })
    m.rodar()
    expect(presentes.mock.calls.at(-1)).toEqual([[{ usuario: OUTRO, presenca: { ...PRESENCA } }]])
    expect(versoes.mock.calls.at(-1)).toEqual([[{ usuario: OUTRO, versao: 'b1b2c3d' }]])
  })

  test('estado-recusado-ainda-da-versao', async () => {
    const m = montar()
    const estado = m.fabrica.estado(EP)
    const estados = vi.fn()
    const versoes = vi.fn()
    estado.aoEstado(estados)
    estado.aoVersaoDoEstado(versoes)
    await tique()
    const t = m.rt.canal(TOPICO_ESTADO)
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, versao: 'c0ffee1', campoNovo: true, remetente: OUTRO })
    expect(versoes).not.toHaveBeenCalled()
    m.rodar()
    expect(estados).not.toHaveBeenCalled()
    expect(versoes.mock.calls).toEqual([['c0ffee1', OUTRO]]) // com o remetente (VER-078, I1)
    // o estado válido chega às duas
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, remetente: OUTRO })
    m.rodar()
    expect(estados.mock.calls).toEqual([[ESTADO, OUTRO]])
    expect(versoes.mock.calls).toEqual([['c0ffee1', OUTRO], ['local', OUTRO]])
    // a versão só vem do evento `estado` com remetente: outro evento, sem remetente ou de outro tópico não passa
    m.rt.emitirBroadcast(t, 'comando', { ...ESTADO, versao: 'ddddddd', remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, versao: 'ddddddd' })
    const controle = m.fabrica.controle(EP)
    await tique()
    m.rt.emitirBroadcast(m.rt.canal(TOPICO_CONTROLE), 'estado', { ...ESTADO, versao: 'eeeeeee', remetente: OUTRO })
    void controle
    m.rodar()
    expect(versoes.mock.calls).toEqual([['c0ffee1', OUTRO], ['local', OUTRO]])
  })

  test('versao-so-o-campo', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const estado = m.fabrica.estado(EP)
    const presentes = vi.fn()
    const versoes = vi.fn()
    const doEstado = vi.fn()
    estudio.aoMudarPresenca(presentes)
    estudio.aoVersoes(versoes)
    estado.aoVersaoDoEstado(doEstado)
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirPresenca(canal, 'sync', {
      // recusada pelo estrito (chave nova), com campos que nunca podem vazar para a alça da versão
      [OUTRO]: [{ ...PRESENCA, video: { estado: 'transmitindo' }, segredo: 'nao-vaza', presence_ref: 'r1' }],
      // membro (painel, apresentadoras): sem versão, ou mesmo com uma versão válida, nunca é "aparelho" (VER-072, N5)
      [EU]: [{ tipo: 'membro', papel: 'admin', presence_ref: 'r2' }, { tipo: 'membro', papel: 'equipe', versao: 'aaaaaaa', presence_ref: 'r3' }],
      // versão fora da forma, payload que não é objeto, getter (nunca chamado) e chave que não é uuid
      [EP]: [{ ...PRESENCA, versao: 'B1B2C3D' }, 'b1b2c3d', null, 7, ['b1b2c3d'], Object.defineProperty({ tipo: 'camera' }, 'versao', { get: () => 'abcdef0', enumerable: true })],
      'nao-e-uuid': [{ ...PRESENCA }],
      [EP2]: 'nao-e-lista',
      // válida: chega às duas
      [DISP]: [{ ...PRESENCA, versao: 'local', presence_ref: 'r4' }],
    } as unknown as Record<string, unknown[]>)
    m.rodar()
    const entregue = versoes.mock.calls.at(-1)![0] as { usuario: string; versao: string }[]
    expect(entregue).toEqual([
      { usuario: OUTRO, versao: 'b1b2c3d' },
      { usuario: DISP, versao: 'local' },
    ])
    // só os dois campos, objetos novos (nada do corpo cru)
    for (const v of entregue) expect(Object.keys(v).sort()).toEqual(['usuario', 'versao'])
    expect(JSON.stringify(versoes.mock.calls)).not.toMatch(/nao-vaza|transmitindo|membro|camera|presence_ref/)
    expect(presentes.mock.calls.at(-1)).toEqual([
      [
        { usuario: EU, presenca: { tipo: 'membro', papel: 'admin' } },
        { usuario: DISP, presenca: { ...PRESENCA, versao: 'local' } },
      ],
    ])
    // no estado: versão fora da forma e payload que não é objeto não chegam
    const t = m.rt.canal(TOPICO_ESTADO)
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, versao: 'abc', remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, versao: 1234567, remetente: OUTRO })
    m.rt.emitirBroadcast(t, 'estado', 'local')
    m.rodar()
    expect(doEstado).not.toHaveBeenCalled()
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, versao: 'abcdef0', segredo: 'nao-vaza', remetente: OUTRO })
    m.rodar()
    expect(doEstado.mock.calls).toEqual([['abcdef0', OUTRO]]) // só a versão e o remetente
  })

  test('versoes-na-inscricao: quem se inscreve com o canal conectado recebe as versões atuais', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ ...PRESENCA, novo: 1, presence_ref: 'r1' }] })
    m.rodar()
    const tarde = vi.fn()
    estudio.aoVersoes(tarde)
    m.rodar()
    expect(tarde.mock.calls).toEqual([[[{ usuario: OUTRO, versao: 'b1b2c3d' }]]])
  })

  test('alcas-soltas-ao-fechar', async () => {
    const m = montar()
    const estudio = m.fabrica.estudio()
    const outraAlca = m.fabrica.estudio()
    const estado = m.fabrica.estado(EP)
    const versoes = vi.fn()
    const outras = vi.fn()
    const doEstado = vi.fn()
    const soltarVersoes = estudio.aoVersoes(versoes)
    outraAlca.aoVersoes(outras)
    estado.aoVersaoDoEstado(doEstado)
    await tique()
    const canal = m.rt.canal('estudio')
    m.rt.emitirStatus(canal, 'SUBSCRIBED')
    // o retorno solta só aquele ouvinte
    soltarVersoes()
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ ...PRESENCA }] })
    m.rodar()
    expect(versoes).not.toHaveBeenCalled()
    expect(outras).toHaveBeenCalledTimes(1)
    // o fechar solta tudo da alça; agendado antes do fechar também não chega
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ ...PRESENCA }] })
    await outraAlca.fechar()
    m.rodar()
    expect(outras).toHaveBeenCalledTimes(1)
    outraAlca.aoVersoes(outras)
    m.rt.emitirPresenca(canal, 'sync', { [OUTRO]: [{ ...PRESENCA }] })
    m.rodar()
    expect(outras).toHaveBeenCalledTimes(1)
    const t = m.rt.canal(TOPICO_ESTADO)
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, remetente: OUTRO })
    await estado.fechar()
    m.rodar()
    estado.aoVersaoDoEstado(doEstado)
    m.rt.emitirBroadcast(t, 'estado', { ...ESTADO, remetente: OUTRO })
    m.rodar()
    expect(doEstado).not.toHaveBeenCalled()
  })
})
