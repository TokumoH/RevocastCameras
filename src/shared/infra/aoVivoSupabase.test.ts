import { describe, expect, test } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import { criarLeitorDoRegistro, criarRepositorioDoAoVivo, criarRepositorioDoPalco, traduzirErroDoAoVivo, VALIDADE_NO_PALCO_S } from './aoVivoSupabase'

interface Resposta {
  data?: unknown
  error?: unknown
  status?: number
}

const EP = '0b6f3c1e-2a4d-4f8b-9c7e-1d2e3f4a5b6c'
const DISP = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'
const UID = '5a1c9e2b-7d3f-4b6a-8c1d-2e3f4a5b6c7d'
const MIDIA = '9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b'
/** Código de pareamento de teste (43 caracteres), sem nada de real. */
const CODIGO = 'Codigo_de_teste-0123456789abcdefghijKLMNOPQ'

/**
 * Cliente falso no padrão de `preparacaoSupabase.test.ts`: registra a cadeia do PostgREST (`from`,
 * `select`, `insert`, `eq`, `order`), o `rpc` e o `storage`. As respostas saem de uma fila por
 * tabela/função (`responder('episodios', ...)`); sem resposta na fila, `{ data: null }`.
 */
function criarFalso() {
  let chamadas: unknown[][] = []
  const filas = new Map<string, Resposta[]>()
  function proxima(chave: string): Resposta {
    return filas.get(chave)?.shift() ?? {}
  }
  function construtor(chave: string) {
    const c: Record<string, unknown> = {}
    for (const metodo of ['select', 'insert', 'update', 'delete', 'eq', 'order', 'in']) {
      c[metodo] = (...args: unknown[]) => {
        chamadas.push([metodo, ...args])
        return c
      }
    }
    c.then = (ok: (v: unknown) => unknown, falha: (e: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, status: 200, ...proxima(chave) }).then(ok, falha)
    return c
  }
  let assinada: () => Promise<unknown> = async () => ({ data: { signedUrl: 'https://armazenamento.revocast.test/assinada?token=teste' }, error: null })
  const cliente = {
    from: (tabela: string) => {
      chamadas.push(['from', tabela])
      return construtor(tabela)
    },
    rpc: (funcao: string, ...args: unknown[]) => {
      chamadas.push(['rpc', funcao, ...args])
      return Promise.resolve({ data: null, error: null, status: 200, ...proxima(funcao) })
    },
    storage: {
      from: (bucket: string) => {
        chamadas.push(['storage.from', bucket])
        return {
          createSignedUrl: (...args: unknown[]) => {
            chamadas.push(['createSignedUrl', ...args])
            return assinada()
          },
        }
      },
    },
  } as unknown as SupabaseClient
  return {
    repo: criarRepositorioDoAoVivo(cliente),
    palco: criarRepositorioDoPalco(cliente), registro: criarLeitorDoRegistro(cliente), // `registro`: E6 (Tarefa 4)
    tirar(): unknown[][] {
      const feitas = chamadas
      chamadas = []
      return feitas
    },
    responder(chave: string, ...respostas: Resposta[]) {
      filas.set(chave, [...(filas.get(chave) ?? []), ...respostas])
    },
    assinada(f: () => Promise<unknown>) {
      assinada = f
    },
  }
}

async function motivoDe(promessa: Promise<unknown>): Promise<string> {
  try {
    await promessa
  } catch (e) {
    if (e instanceof ErroDoAoVivo) return e.motivo
    throw e
  }
  throw new Error('esperava ErroDoAoVivo')
}

describe('criarRepositorioDoAoVivo', () => {
  test('rpcs-e-parametros', async () => {
    const f = criarFalso()
    f.responder('episodio_ativo', { data: [{ id: EP, modo: 'ao_vivo' }] }, { data: [{ id: EP, modo: 'teste' }] }, { data: [] }, { data: [{ id: EP, modo: 'outro' }] }, { data: [{ id: 'EP', modo: 'teste' }] })
    expect(await f.repo.episodioAtivo()).toEqual({ id: EP, modo: 'ao_vivo' })
    expect(await f.repo.episodioAtivo()).toEqual({ id: EP, modo: 'teste' })
    expect(await f.repo.episodioAtivo()).toBeNull()
    expect(await f.repo.episodioAtivo()).toBeNull() // modo fora da lista
    expect(await f.repo.episodioAtivo()).toBeNull() // id fora da forma
    expect(f.tirar()).toEqual(Array.from({ length: 5 }, () => ['rpc', 'episodio_ativo']))

    await f.repo.iniciar(EP)
    await f.repo.encerrar(EP)
    await f.repo.definirModoTeste(EP)
    await f.repo.definirModoTeste(null)
    expect(f.tirar()).toEqual([
      ['rpc', 'iniciar_ao_vivo', { p_episodio: EP }],
      ['rpc', 'encerrar_ao_vivo', { p_episodio: EP }],
      ['rpc', 'definir_modo_teste', { p_episodio: EP }],
      ['rpc', 'definir_modo_teste', { p_episodio: null }],
    ])

    f.responder('criar_codigo_pareamento', { data: [{ dispositivo: DISP, codigo: CODIGO, expira: '2026-11-27T12:02:00+00:00' }] })
    expect(await f.repo.criarCodigo({ tipo: 'obs_camera', rotulo: 'OBS da câmera', dispositivoId: null, cameraId: UID })).toEqual({
      dispositivoId: DISP,
      codigo: CODIGO,
      expiraEm: '2026-11-27T12:02:00+00:00',
    })
    expect(f.tirar()).toEqual([['rpc', 'criar_codigo_pareamento', { p_tipo: 'obs_camera', p_rotulo: 'OBS da câmera', p_dispositivo: null, p_camera: UID }]])
    // rótulo fora do limite do domínio (conferirRotulo, VER-046 I5): invalido, sem chamar o banco
    for (const rotulo of ['', '   ', 'a'.repeat(61), '📷'.repeat(61)]) {
      expect(await motivoDe(f.repo.criarCodigo({ tipo: 'camera', rotulo, dispositivoId: null, cameraId: null }))).toBe('invalido')
    }
    expect(f.tirar()).toEqual([])
    // linha ausente ou incompleta: nunca devolve um código vazio
    f.responder('criar_codigo_pareamento', { data: [] }, { data: [{ dispositivo: DISP, codigo: null, expira: 'x' }] })
    expect(await motivoDe(f.repo.criarCodigo({ tipo: 'camera', rotulo: 'x', dispositivoId: DISP, cameraId: null }))).toBe('outro')
    expect(await motivoDe(f.repo.criarCodigo({ tipo: 'camera', rotulo: 'x', dispositivoId: DISP, cameraId: null }))).toBe('outro')
    f.tirar()

    f.responder('revogar_dispositivo', { data: UID }, { data: null })
    expect(await f.repo.revogar(DISP)).toEqual({ usuario: UID })
    expect(await f.repo.revogar(DISP)).toEqual({ usuario: null }) // nunca pareado
    expect(f.tirar()).toEqual([
      ['rpc', 'revogar_dispositivo', { p_dispositivo: DISP }],
      ['rpc', 'revogar_dispositivo', { p_dispositivo: DISP }],
    ])
    // retorno fora da forma de uuid (texto, maiúsculas, número) → invalido, nunca um "usuário" para o aviso
    f.responder('revogar_dispositivo', { data: 'nao-e-uuid' }, { data: UID.toUpperCase() }, { data: 7 })
    for (let i = 0; i < 3; i++) expect(await motivoDe(f.repo.revogar(DISP))).toBe('invalido')
    f.tirar()
  })

  test('listar-dispositivos', async () => {
    const CAMERA_2 = 'd0000000-0000-4000-8000-0000000000c2'
    const f = criarFalso()
    f.responder('dispositivos', {
      data: [
        { id: DISP, tipo: 'camera', rotulo: 'Celular', camera_id: null, usuario_anonimo_id: UID, pareado_em: '2026-11-27T12:00:00+00:00', revogado_em: null, reconhecer_no: 'computador' },
        { id: EP, tipo: 'tablet', rotulo: 'Novo tipo', camera_id: null, usuario_anonimo_id: null, pareado_em: null, revogado_em: null, reconhecer_no: null },
        { id: MIDIA, tipo: 'obs_camera', rotulo: 'OBS', camera_id: DISP, usuario_anonimo_id: null, pareado_em: null, revogado_em: '2026-11-27T13:00:00+00:00', reconhecer_no: null },
        // E5 (Tarefa 7; PLA-006, D5): nulo = celular (o padrão do app); um valor que o app não conhece também cai no padrão
        { id: CAMERA_2, tipo: 'camera', rotulo: 'Reserva', camera_id: null, usuario_anonimo_id: null, pareado_em: null, revogado_em: null, reconhecer_no: 'nuvem' },
      ],
    })
    expect(await f.repo.listarDispositivos()).toEqual([
      { id: DISP, tipo: 'camera', rotulo: 'Celular', cameraId: null, usuarioAnonimoId: UID, pareadoEm: '2026-11-27T12:00:00+00:00', revogadoEm: null, reconhecerNo: 'computador' },
      { id: MIDIA, tipo: 'obs_camera', rotulo: 'OBS', cameraId: DISP, usuarioAnonimoId: null, pareadoEm: null, revogadoEm: '2026-11-27T13:00:00+00:00', reconhecerNo: 'celular' },
      { id: CAMERA_2, tipo: 'camera', rotulo: 'Reserva', cameraId: null, usuarioAnonimoId: null, pareadoEm: null, revogadoEm: null, reconhecerNo: 'celular' },
    ])
    expect(f.tirar()).toEqual([
      ['from', 'dispositivos'],
      ['select', 'id, tipo, rotulo, camera_id, usuario_anonimo_id, pareado_em, revogado_em, reconhecer_no'],
      ['order', 'tipo'],
    ])
    f.responder('dispositivos', { error: { code: '42501' }, status: 403 })
    expect(await motivoDe(f.repo.listarDispositivos())).toBe('negado')
  })

  test('erros-do-ao-vivo', async () => {
    expect(traduzirErroDoAoVivo({ code: '55000', message: 'só rascunho inicia' })).toBe('estado_invalido')
    expect(traduzirErroDoAoVivo({ code: '22023', message: 'episódio' })).toBe('invalido')
    expect(traduzirErroDoAoVivo({ code: '23505', message: 'episodios_um_ao_vivo' })).toBe('duplicado')
    expect(traduzirErroDoAoVivo({ code: '42501', message: 'sem permissão' }, 403)).toBe('negado')
    expect(traduzirErroDoAoVivo({ code: '42501', message: 'x' }, 401)).toBe('sessao_expirada')
    expect(traduzirErroDoAoVivo({ code: '55000' }, 401)).toBe('sessao_expirada')
    expect(traduzirErroDoAoVivo({ code: 'PGRST303' })).toBe('sessao_expirada')
    expect(traduzirErroDoAoVivo({ code: '', message: 'TypeError: Failed to fetch' }, 0)).toBe('rede')
    expect(traduzirErroDoAoVivo({ code: '23514' })).toBe('invalido')
    expect(traduzirErroDoAoVivo({ code: '23503' })).toBe('outro') // em_uso não existe no ao vivo
    expect(traduzirErroDoAoVivo({ code: 'XX000' }, 500)).toBe('outro')
    expect(traduzirErroDoAoVivo(null)).toBe('outro')

    // o motivo chega a quem chama, pelas funções do repositório
    const f = criarFalso()
    f.responder('iniciar_ao_vivo', { error: { code: '23505', message: 'x' }, status: 409 })
    expect(await motivoDe(f.repo.iniciar(EP))).toBe('duplicado')
    f.responder('encerrar_ao_vivo', { error: { code: '55000', message: 'x' }, status: 400 })
    expect(await motivoDe(f.repo.encerrar(EP))).toBe('estado_invalido')
    f.responder('definir_modo_teste', { error: { code: '22023', message: 'x' }, status: 400 })
    expect(await motivoDe(f.repo.definirModoTeste(EP))).toBe('invalido')
    f.responder('revogar_dispositivo', { error: { code: '', message: 'x' }, status: 0 })
    expect(await motivoDe(f.repo.revogar(DISP))).toBe('rede')
    f.responder('episodio_ativo', { error: { code: '42501', message: 'x' }, status: 401 })
    expect(await motivoDe(f.repo.episodioAtivo())).toBe('sessao_expirada')
    // a mensagem do servidor nunca vai para o erro
    f.responder('criar_codigo_pareamento', { error: { code: '22023', message: 'rótulo secreto' }, status: 400 })
    const e = await f.repo.criarCodigo({ tipo: 'camera', rotulo: 'x', dispositivoId: null, cameraId: null }).catch((x: unknown) => x)
    expect((e as Error).message).toBe('Erro do ao vivo: invalido')
  })

  test('definir-gestos-ligados (PLA-006, D4; Tarefa 4)', async () => {
    const f = criarFalso()
    f.responder('definir_gestos_ligados', { data: true }, { data: false })
    expect(await f.repo.definirGestosLigados(EP, true)).toBe(true)
    // a função devolve o valor gravado (o mesmo, quando já era esse: nada gravado nem avisado, revisão 2, I10)
    expect(await f.repo.definirGestosLigados(EP, false)).toBe(false)
    expect(f.tirar()).toEqual([
      ['rpc', 'definir_gestos_ligados', { p_episodio: EP, p_ligado: true }],
      ['rpc', 'definir_gestos_ligados', { p_episodio: EP, p_ligado: false }],
    ])
    // os códigos da função traduzidos; resposta fora da forma → outro (nunca um "ligado" inventado)
    const casos: [Resposta, string][] = [
      [{ error: { code: '42501', message: 'sem permissão' }, status: 403 }, 'negado'],
      [{ error: { code: '55000', message: 'não é o episódio ativo' }, status: 400 }, 'estado_invalido'],
      [{ error: { code: '22023', message: 'parâmetro inválido' }, status: 400 }, 'invalido'],
      [{ error: { code: '54000', message: 'limite do interruptor' }, status: 400 }, 'limite'],
      [{ error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 }, 'rede'],
      [{ error: { code: '42501', message: 'x' }, status: 401 }, 'sessao_expirada'],
      [{ data: null }, 'outro'],
      [{ data: 'true' }, 'outro'],
      [{ data: [true] }, 'outro'],
    ]
    for (const [resposta, motivo] of casos) {
      f.responder('definir_gestos_ligados', resposta)
      expect(await motivoDe(f.repo.definirGestosLigados(EP, true))).toBe(motivo)
    }
  })

  test('definir-reconhecimento (PLA-006, D5; Tarefa 4)', async () => {
    const f = criarFalso()
    await f.repo.definirReconhecimento(DISP, 'computador')
    await f.repo.definirReconhecimento(DISP, 'celular')
    expect(f.tirar()).toEqual([
      ['rpc', 'definir_reconhecimento', { p_dispositivo: DISP, p_local: 'computador' }],
      ['rpc', 'definir_reconhecimento', { p_dispositivo: DISP, p_local: 'celular' }],
    ])
    const casos: [Resposta, string][] = [
      [{ error: { code: '42501', message: 'sem permissão' }, status: 403 }, 'negado'],
      [{ error: { code: '22023', message: 'parâmetro inválido' }, status: 400 }, 'invalido'],
      [{ error: { code: '', message: 'x' }, status: 0 }, 'rede'],
    ]
    for (const [resposta, motivo] of casos) {
      f.responder('definir_reconhecimento', resposta)
      expect(await motivoDe(f.repo.definirReconhecimento(DISP, 'computador'))).toBe(motivo)
    }
    // limite (54000) é motivo novo do ao vivo: traduzido para qualquer função
    expect(traduzirErroDoAoVivo({ code: '54000', message: 'limite' }, 400)).toBe('limite')
    expect(traduzirErroDoAoVivo({ code: '54000' }, 401)).toBe('sessao_expirada')
  })
})

describe('criarRepositorioDoPalco', () => {
  test('palco-carrega', async () => {
    const f = criarFalso()
    f.responder('episodios', { data: [{ id: EP, titulo: 'Episódio 1', data: '2026-11-27', estado: 'rascunho', gestos_ligados: false }] })
    f.responder('cenas', { data: [{ id: 'c1', nome_exibicao: 'Abertura', nome_obs: 'Cena Abertura', ordem: 0 }] })
    f.responder('sons', {
      data: [
        { id: 's1', midia_id: MIDIA, rotulo: 'aplauso', emoji: '👏', volume: 0.5, ordem: 1, midias: { caminho: `som/${MIDIA}.mp3` } },
        { id: 's2', midia_id: 'm2', rotulo: 'sem mídia legível', emoji: null, volume: 1, ordem: 2, midias: null },
      ],
    })
    f.responder('avisos', {
      data: [
        { id: 'a1', episodio_id: EP, titulo: 'Inscreva-se', texto: 'texto', link: null, imagem_midia_id: MIDIA, duracao_s: 10, ordem: 0, midias: { caminho: `imagem/${MIDIA}.png` } },
        { id: 'a2', episodio_id: EP, titulo: 'Sem imagem', texto: 't', link: 'https://revocast.test', imagem_midia_id: null, duracao_s: 8, ordem: 1, midias: null },
      ],
    })
    expect(await f.palco.carregar(EP)).toEqual({
      episodio: { id: EP, titulo: 'Episódio 1', data: '2026-11-27', estado: 'rascunho', gestosLigados: false },
      cenas: [{ id: 'c1', nomeExibicao: 'Abertura', nomeObs: 'Cena Abertura', ordem: 0 }],
      sons: [{ id: 's1', midiaId: MIDIA, rotulo: 'aplauso', emoji: '👏', volume: 0.5, ordem: 1, caminho: `som/${MIDIA}.mp3` }],
      avisos: [
        { id: 'a1', episodioId: EP, titulo: 'Inscreva-se', texto: 'texto', link: null, imagemMidiaId: MIDIA, duracaoS: 10, ordem: 0, caminhoDaImagem: `imagem/${MIDIA}.png` },
        { id: 'a2', episodioId: EP, titulo: 'Sem imagem', texto: 't', link: 'https://revocast.test', imagemMidiaId: null, duracaoS: 8, ordem: 1, caminhoDaImagem: null },
      ],
      mapa: [],
    })
    const feitas = f.tirar()
    const porTabela = (tabela: string) => {
      const i = feitas.findIndex((c) => c[0] === 'from' && c[1] === tabela)
      const fim = feitas.findIndex((c, j) => j > i && c[0] === 'from')
      return feitas.slice(i, fim < 0 ? undefined : fim)
    }
    expect(porTabela('episodios')).toEqual([['from', 'episodios'], ['select', 'id, titulo, data, estado, gestos_ligados'], ['eq', 'id', EP]])
    expect(porTabela('cenas')).toEqual([['from', 'cenas'], ['select', 'id, nome_exibicao, nome_obs, ordem'], ['order', 'ordem']])
    expect(porTabela('sons')).toEqual([['from', 'sons'], ['select', 'id, midia_id, rotulo, emoji, volume, ordem, midias(caminho)'], ['order', 'ordem']])
    expect(porTabela('avisos')).toEqual([
      ['from', 'avisos'],
      ['select', 'id, episodio_id, titulo, texto, link, imagem_midia_id, duracao_s, ordem, midias(caminho)'],
      ['eq', 'episodio_id', EP],
      ['order', 'ordem'],
    ])

    // episódio que não aparece (RLS ou apagado) ou com estado desconhecido → invalido; erro de uma lista → o motivo dela
    f.responder('episodios', { data: [] })
    expect(await motivoDe(f.palco.carregar(EP))).toBe('invalido')
    f.responder('episodios', { data: [{ id: EP, titulo: 't', data: '2026-11-27', estado: 'arquivado', gestos_ligados: false }] })
    expect(await motivoDe(f.palco.carregar(EP))).toBe('invalido')
    f.responder('episodios', { data: [{ id: EP, titulo: 't', data: '2026-11-27', estado: 'ao_vivo', gestos_ligados: false }] })
    f.responder('sons', { error: { code: '', message: 'x' }, status: 0 })
    expect(await motivoDe(f.palco.carregar(EP))).toBe('rede')

    f.responder('episodio_ativo', { data: [{ id: EP, modo: 'teste' }] })
    expect(await f.palco.episodioAtivo()).toEqual({ id: EP, modo: 'teste' })
  })

  test('palco-url-de-arquivo', async () => {
    expect(VALIDADE_NO_PALCO_S).toBe(3600)
    const f = criarFalso()
    expect(await f.palco.urlDoArquivo(`som/${MIDIA}.mp3`)).toBe('https://armazenamento.revocast.test/assinada?token=teste')
    expect(f.tirar()).toEqual([['storage.from', 'midias'], ['createSignedUrl', `som/${MIDIA}.mp3`, 3600]])

    f.assinada(async () => ({ data: null, error: { name: 'StorageUnknownError', message: 'Failed to fetch' } }))
    expect(await motivoDe(f.palco.urlDoArquivo(`som/${MIDIA}.mp3`))).toBe('rede')
    f.assinada(async () => ({ data: null, error: { name: 'StorageApiError', status: 400, statusCode: '404', message: 'Object not found' } }))
    expect(await motivoDe(f.palco.urlDoArquivo(`som/${MIDIA}.mp3`))).toBe('outro')
    f.assinada(async () => {
      throw new Error('lançado')
    })
    expect(await motivoDe(f.palco.urlDoArquivo(`som/${MIDIA}.mp3`))).toBe('outro')
    f.assinada(async () => ({ data: { signedUrl: '' }, error: null }))
    expect(await motivoDe(f.palco.urlDoArquivo(`som/${MIDIA}.mp3`))).toBe('outro')
  })

  test('registrar-por-rpc (PLA-007, D2; revisão 2, R1-I4): toque pela função, sem insert direto e sem teste', async () => {
    const f = criarFalso()
    await f.palco.registrar({ episodioId: EP, comandoId: CMD, origem: 'toque', acao: 'proximo_aviso', cenaId: null, somId: null, avisoId: MIDIA, membroId: UID })
    const feitas = f.tirar()
    expect(feitas).toEqual([['rpc', 'registrar_acao', { p_episodio: EP, p_comando: CMD, p_acao: 'proximo_aviso', p_cena: null, p_som: null, p_aviso: MIDIA, p_membro: UID, p_dispositivo: null }]])
    // exatamente as 8 chaves da função; nenhum `from('registro_acoes')`, nenhum `teste` (o servidor decide pelo modo)
    expect(Object.keys(feitas[0][2] as object).sort()).toEqual(['p_acao', 'p_aviso', 'p_cena', 'p_comando', 'p_dispositivo', 'p_episodio', 'p_membro', 'p_som'])
    expect(JSON.stringify(feitas)).not.toMatch(/registro_acoes|teste|insert/)
  })

  test('registrar-por-rpc (PLA-006, D6; PLA-007, D2): gesto com um autor só, o dispositivo do servidor', async () => {
    const f = criarFalso()
    const DISPOSITIVO = '0d000000-0000-4000-8000-0000000000d1'
    await f.palco.registrar({ episodioId: EP, comandoId: CMD, origem: 'gesto', acao: 'clipe', cenaId: null, somId: null, avisoId: null, dispositivoId: DISPOSITIVO })
    // um objeto com as duas chaves de autor (programação errada) nunca passa as duas: o adaptador lê pela origem
    await f.palco.registrar({ episodioId: EP, comandoId: CMD, origem: 'gesto', acao: 'clipe', cenaId: null, somId: null, avisoId: null, dispositivoId: DISPOSITIVO, membroId: UID } as never)
    const args = { p_episodio: EP, p_comando: CMD, p_acao: 'clipe', p_cena: null, p_som: null, p_aviso: null, p_membro: null, p_dispositivo: DISPOSITIVO }
    expect(f.tirar()).toEqual([['rpc', 'registrar_acao', args], ['rpc', 'registrar_acao', args]])
    expect(f.tirar()).toEqual([])
  })

  test('carregar-com-mapa-e-interruptor (PLA-006, D6; Tarefa 4)', async () => {
    const f = criarFalso()
    const CENA = '2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e'
    f.responder('episodios', { data: [{ id: EP, titulo: 'Episódio 1', data: '2026-11-27', estado: 'ao_vivo', gestos_ligados: true }] })
    f.responder('mapa_gestos', {
      data: [
        { gesto: 'ILoveYou', acao: 'clipe', cena_id: null, som_id: null },
        { gesto: 'Victory', acao: 'cena', cena_id: CENA, som_id: null },
        { gesto: 'Thumb_Up', acao: 'som', cena_id: null, som_id: MIDIA },
        { gesto: 'Open_Palm', acao: 'nenhuma', cena_id: null, som_id: null },
        { gesto: 'None', acao: 'clipe', cena_id: null, som_id: null }, // gesto desconhecido: descartado
        { gesto: 'Closed_Fist', acao: 'teletransporte', cena_id: null, som_id: null }, // ação desconhecida: descartada
        null, // linha fora da forma: descartada
      ],
    })
    const carga = await f.palco.carregar(EP)
    expect(carga.episodio).toEqual({ id: EP, titulo: 'Episódio 1', data: '2026-11-27', estado: 'ao_vivo', gestosLigados: true })
    expect(carga.mapa).toEqual([
      { gesto: 'ILoveYou', acao: 'clipe', cenaId: null, somId: null },
      { gesto: 'Victory', acao: 'cena', cenaId: CENA, somId: null },
      { gesto: 'Thumb_Up', acao: 'som', cenaId: null, somId: MIDIA },
      { gesto: 'Open_Palm', acao: 'nenhuma', cenaId: null, somId: null },
    ])
    const feitas = f.tirar()
    const i = feitas.findIndex((c) => c[0] === 'from' && c[1] === 'mapa_gestos')
    expect(feitas.slice(i, i + 3)).toEqual([['from', 'mapa_gestos'], ['select', 'gesto, acao, cena_id, som_id'], ['order', 'gesto']])
    // a mesma leitura do mapa da Preparação (um leitor só, `lerMapaDeGestos`)
    expect(feitas.filter((c) => c[0] === 'from').map((c) => c[1]).sort()).toEqual(['avisos', 'cenas', 'episodios', 'mapa_gestos', 'sons'])

    // interruptor fora da forma (coluna nova no banco antes do app) → invalido, nunca "ligado"; erro do mapa → o motivo dele
    f.responder('episodios', { data: [{ id: EP, titulo: 't', data: '2026-11-27', estado: 'ao_vivo', gestos_ligados: 'sim' }] })
    expect(await motivoDe(f.palco.carregar(EP))).toBe('invalido')
    f.responder('episodios', { data: [{ id: EP, titulo: 't', data: '2026-11-27', estado: 'ao_vivo' }] })
    expect(await motivoDe(f.palco.carregar(EP))).toBe('invalido')
    f.responder('episodios', { data: [{ id: EP, titulo: 't', data: '2026-11-27', estado: 'ao_vivo', gestos_ligados: false }] })
    f.responder('mapa_gestos', { error: { code: '42501', message: 'x' }, status: 403 })
    expect(await motivoDe(f.palco.carregar(EP))).toBe('negado')
  })

  test('gestos-ligados (PLA-006, D4; Tarefa 4): só a coluna, do episódio dado', async () => {
    const f = criarFalso()
    f.responder('episodios', { data: [{ gestos_ligados: true }] }, { data: [{ gestos_ligados: false }] })
    expect(await f.palco.gestosLigados(EP)).toBe(true)
    expect(await f.palco.gestosLigados(EP)).toBe(false)
    expect(f.tirar()).toEqual([
      ['from', 'episodios'],
      ['select', 'gestos_ligados'],
      ['eq', 'id', EP],
      ['from', 'episodios'],
      ['select', 'gestos_ligados'],
      ['eq', 'id', EP],
    ])
    // sem linha (episódio apagado ou a RLS não deixa) ou fora da forma → invalido; nunca "falha = desligado" (VER-059):
    // quem decide o que fazer com a falha é o palco, que tenta de novo
    f.responder('episodios', { data: [] }, { data: [{ gestos_ligados: null }] }, { data: [{ gestos_ligados: 'true' }] })
    expect(await motivoDe(f.palco.gestosLigados(EP))).toBe('invalido')
    expect(await motivoDe(f.palco.gestosLigados(EP))).toBe('invalido')
    expect(await motivoDe(f.palco.gestosLigados(EP))).toBe('invalido')
    // rede e o tempo-limite de 15 s do fetch (VER-021: o postgrest-js devolve status 0 sem código) → rede; 401 → sessão
    f.responder('episodios', { error: { code: '', message: 'TimeoutError' }, status: 0 }, { error: { code: 'PGRST303', message: 'x' }, status: 401 })
    expect(await motivoDe(f.palco.gestosLigados(EP))).toBe('rede')
    expect(await motivoDe(f.palco.gestosLigados(EP))).toBe('sessao_expirada')
  })
})

/*
 * E6 (PLA-007, Tarefa 4): o registro pelas duas funções do banco. As constantes ficam aqui, no fim, para nenhuma âncora
 * de registro antigo neste arquivo se deslocar; os testes de cima (`registrar-por-rpc`) só as leem quando rodam.
 */
import { TAMANHO_DA_PAGINA, lerEntradaDoRegistro } from '../../domains/aovivo/registro'

const CMD = '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a'
const LINHA_ID = 'aa000000-0000-4000-8000-000000000001'
/** O texto do PostgREST para `timestamptz`, com microssegundos: é ele (nunca um `Date`) que volta ao banco no cursor. */
const CRIADO_EM = '2026-11-28T19:00:00.123456+00:00'

/** Uma linha de `registro_do_episodio` (D5) como o PostgREST a devolve: toque de clipe da Ana, lido por `equipe`. */
const linhaCrua = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: LINHA_ID,
  criado_em: CRIADO_EM,
  origem: 'toque',
  acao: 'clipe',
  teste: false,
  cena_id: null,
  cena_nome: null,
  som_id: null,
  som_rotulo: null,
  som_emoji: null,
  aviso_id: null,
  aviso_titulo: null,
  membro_id: UID,
  membro_nome: 'Ana',
  dispositivo_id: null,
  dispositivo_tipo: null,
  dispositivo_rotulo: null,
  ...extra,
})

/** `n` linhas cruas válidas, da mais nova para a mais antiga (ids e instantes distintos, como o banco ordena). */
const linhasCruas = (n: number): Record<string, unknown>[] =>
  Array.from({ length: n }, (_, i) =>
    linhaCrua({ id: `aa000000-0000-4000-8000-${String(n - i).padStart(12, '0')}`, criado_em: `2026-11-28T19:${String(59 - (i % 60)).padStart(2, '0')}:00.${String(100000 + i)}+00:00` }),
  )

describe('registro pelas funções do banco (PLA-007, D2, D5; Tarefa 4)', () => {
  test.each([
    ['42501', 'negado', 403],
    ['55000', 'estado_invalido', 400],
    ['22023', 'invalido', 400],
    ['54000', 'limite', 400],
  ])('registrar-erros: %s → %s, sem a mensagem do servidor', async (code, motivo, status) => {
    const f = criarFalso()
    const SEGREDO = 'detalhe interno do servidor: p_membro=a0000000 linha 42'
    f.responder('registrar_acao', { error: { code, message: SEGREDO, details: SEGREDO, hint: SEGREDO }, status })
    let erro: unknown = null
    try {
      await f.palco.registrar({ episodioId: EP, comandoId: CMD, origem: 'toque', acao: 'clipe', cenaId: null, somId: null, avisoId: null, membroId: UID })
    } catch (e) {
      erro = e
    }
    expect(erro).toBeInstanceOf(ErroDoAoVivo)
    expect((erro as ErroDoAoVivo).motivo).toBe(motivo)
    // a mensagem leva só o motivo fixo: nada do texto do servidor sai do adaptador
    expect((erro as ErroDoAoVivo).message).toBe(`Erro do ao vivo: ${motivo}`)
    expect(JSON.stringify(erro, Object.getOwnPropertyNames(erro))).not.toContain('detalhe interno')
  })

  test('registrar-por-rpc: toque com as duas chaves de autor manda só o membro (revisão da T4, N1)', async () => {
    const f = criarFalso()
    const DISPOSITIVO = '0d000000-0000-4000-8000-0000000000d1'
    await f.palco.registrar({ episodioId: EP, comandoId: CMD, origem: 'toque', acao: 'clipe', cenaId: null, somId: null, avisoId: null, membroId: UID, dispositivoId: DISPOSITIVO } as never)
    expect(f.tirar()).toEqual([['rpc', 'registrar_acao', { p_episodio: EP, p_comando: CMD, p_acao: 'clipe', p_cena: null, p_som: null, p_aviso: null, p_membro: UID, p_dispositivo: null }]])
  })

  test('registrar-erros: rede (status 0, sem código) → rede', async () => {
    const f = criarFalso()
    f.responder('registrar_acao', { error: { code: '', message: 'TypeError: Failed to fetch' }, status: 0 })
    expect(await motivoDe(f.palco.registrar({ episodioId: EP, comandoId: CMD, origem: 'toque', acao: 'clipe', cenaId: null, somId: null, avisoId: null, membroId: UID }))).toBe('rede')
  })

  test('pagina-do-registro: a função com o cursor em texto e as linhas pelo leitor do domínio', async () => {
    const f = criarFalso()
    const outra = linhaCrua({ id: 'aa000000-0000-4000-8000-000000000000', criado_em: '2026-11-28T18:59:59.999999+00:00' })
    f.responder('registro_do_episodio', { data: [linhaCrua(), outra] })
    const primeira = await f.registro.pagina(EP, null)
    expect(f.tirar()).toEqual([['rpc', 'registro_do_episodio', { p_episodio: EP, p_antes_em: null, p_antes_id: null, p_limite: TAMANHO_DA_PAGINA }]])
    expect(primeira.entradas).toEqual([lerEntradaDoRegistro(linhaCrua()), lerEntradaDoRegistro(outra)])
    expect(primeira.entradas.map((e) => e.autor)).toEqual([{ tipo: 'membro', nome: 'Ana' }, { tipo: 'membro', nome: 'Ana' }])
    // o cursor é o texto que o PostgREST devolveu, com os microssegundos (nunca um Date); 2 de 50 → não cheia
    expect(primeira.cursor).toEqual({ antesEm: '2026-11-28T18:59:59.999999+00:00', antesId: 'aa000000-0000-4000-8000-000000000000' })
    expect(primeira.cheia).toBe(false)

    // a página seguinte manda o cursor exatamente como veio
    f.responder('registro_do_episodio', { data: [] })
    const fim = await f.registro.pagina(EP, primeira.cursor)
    expect(f.tirar()).toEqual([
      ['rpc', 'registro_do_episodio', { p_episodio: EP, p_antes_em: '2026-11-28T18:59:59.999999+00:00', p_antes_id: 'aa000000-0000-4000-8000-000000000000', p_limite: TAMANHO_DA_PAGINA }],
    ])
    expect(fim).toEqual({ entradas: [], cursor: null, cheia: false })

    // linha inválida descartada, as outras ficam (a ordem do banco é mantida)
    f.responder('registro_do_episodio', { data: [linhaCrua({ origem: 'gesto' }), linhaCrua(), linhaCrua({ extra: 1 }), outra] })
    expect((await f.registro.pagina(EP, null)).entradas).toEqual([lerEntradaDoRegistro(linhaCrua()), lerEntradaDoRegistro(outra)])

    // resposta que não é lista → outro (nunca "vazio"); erros pelo motivo fixo
    for (const data of [null, {}, 'linhas', 7]) {
      f.responder('registro_do_episodio', { data })
      expect(await motivoDe(f.registro.pagina(EP, null))).toBe('outro')
    }
    f.responder('registro_do_episodio', { error: { code: '42501', message: 'x' }, status: 403 }, { error: { code: '22023', message: 'x' }, status: 400 }, { error: { code: '', message: 'x' }, status: 0 })
    expect(await motivoDe(f.registro.pagina(EP, null))).toBe('negado')
    expect(await motivoDe(f.registro.pagina(EP, null))).toBe('invalido')
    expect(await motivoDe(f.registro.pagina(EP, null))).toBe('rede')
  })

  test('pagina-com-linha-descartada (revisão da T2, I1): o cursor sai da última linha crua e cheia conta as cruas', async () => {
    const f = criarFalso()
    const cruas = linhasCruas(TAMANHO_DA_PAGINA)
    const ultima = cruas[TAMANHO_DA_PAGINA - 1]
    // a 50ª fora da forma (origem trocada): é descartada, mas o cursor avança até ela e a página continua cheia
    cruas[TAMANHO_DA_PAGINA - 1] = { ...ultima, origem: 'gesto' }
    f.responder('registro_do_episodio', { data: cruas })
    const p = await f.registro.pagina(EP, null)
    expect(p.entradas).toHaveLength(TAMANHO_DA_PAGINA - 1)
    expect(p.cursor).toEqual({ antesEm: ultima.criado_em, antesId: ultima.id })
    expect(p.cheia).toBe(true)

    // a página inteira fora da forma: nenhuma entrada, mas o cursor e o "cheia" continuam (nada escondido)
    f.responder('registro_do_episodio', { data: linhasCruas(TAMANHO_DA_PAGINA).map((l) => ({ ...l, acao: 'nenhuma' })) })
    const toda = await f.registro.pagina(EP, null)
    expect(toda.entradas).toEqual([])
    expect(toda.cheia).toBe(true)
    expect(toda.cursor).not.toBeNull()

    // a última crua sem id ou instante legível: o cursor volta para a última que tem os dois (nunca pula linhas)
    const semCursor = linhasCruas(3)
    semCursor[2] = { ...semCursor[2], criado_em: '28/11/2026' }
    f.responder('registro_do_episodio', { data: [...semCursor, null, { id: 'x' }] })
    const recuada = await f.registro.pagina(EP, null)
    expect(recuada.entradas).toHaveLength(2)
    expect(recuada.cursor).toEqual({ antesEm: semCursor[1].criado_em, antesId: semCursor[1].id })
    expect(recuada.cheia).toBe(false)
    // só linhas sem cursor → null
    f.responder('registro_do_episodio', { data: [null, { id: LINHA_ID }] })
    expect(await f.registro.pagina(EP, null)).toEqual({ entradas: [], cursor: null, cheia: false })
  })
})
