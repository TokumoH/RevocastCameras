// Testes de acesso (RLS, funções auxiliares e gatilho) sobre a migração inicial.
// Todo teste roda sobre semearDados(), dentro de uma transação desfeita no fim.
// "Lê" = exatamente as linhas que a sessão deve ver (a linha semeada, ou todas as linhas da tabela,
// contadas como superusuário, nos controles de lote); todo teste de 0 linhas tem um controle positivo
// com a sessão autorizada.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import {
  type Claims,
  DONO_MIGRACAO,
  MIGRACOES,
  EMAIL_ADM,
  EMAIL_ANA,
  EMAIL_BIA,
  EMAIL_ESTRANHO,
  ID_AVISO,
  ID_CAMERA,
  ID_CENA,
  ID_EPISODIO,
  ID_OBS_CAMERA,
  ID_PALCO,
  UID_ADM,
  UID_ANA,
  UID_BIA,
  UID_ESTRANHO,
  UID_SESSAO_CAMERA,
  UID_SESSAO_OBS_CAMERA,
  UID_SESSAO_PALCO,
  cadastrarUsuario,
  comoCanal,
  comoSessao,
  criarBanco,
  membroGoogle,
  mensagensPublicadas,
  semearAcao,
  semearDados,
  sessaoAnonima,
  TEMPO_LIMITE_HOOK_MS,
  type ExtensaoDoCanal,
} from './banco'
import { COLUNAS_DE_MEU_DISPOSITIVO, FORMA_DO_CODIGO } from '../../src/domains/acesso/dispositivos'
import { INTERVALO_DO_SERVIDOR_MS } from '../../src/domains/captura/gestos'
import { LIMITE_DO_REGISTRO } from '../../src/domains/aovivo/registro'

let db: PGlite

beforeAll(async () => {
  db = await criarBanco()
  await semearDados(db)
}, TEMPO_LIMITE_HOOK_MS)
afterAll(() => db.close(), TEMPO_LIMITE_HOOK_MS)
beforeEach(async () => {
  await db.exec('begin')
})
afterEach(async () => {
  await db.exec('rollback')
})

const ana = membroGoogle(EMAIL_ANA, UID_ANA)
const bia = membroGoogle(EMAIL_BIA, UID_BIA)
const adm = membroGoogle(EMAIL_ADM, UID_ADM)
const estranho = membroGoogle(EMAIL_ESTRANHO, UID_ESTRANHO)
const camera = sessaoAnonima(UID_SESSAO_CAMERA)
const palco = sessaoAnonima(UID_SESSAO_PALCO)
const obsCamera = sessaoAnonima(UID_SESSAO_OBS_CAMERA)

/** Linhas de um resultado que não pode ser erro. */
function linhas<T>(r: T[] | Error): T[] {
  if (r instanceof Error) throw new Error(`erro inesperado: ${r.message}`)
  return r
}

/** Erro de um resultado que tem de ser erro. */
function erro(r: unknown[] | Error): Error {
  if (!(r instanceof Error)) throw new Error(`esperava erro, veio ${JSON.stringify(r)}`)
  return r
}

const violaRls = (tabela: string) => `new row violates row-level security policy for table "${tabela}"`
const negado = (tabela: string) => `permission denied for table ${tabela}`
/** SQLSTATE de um erro do PGlite. */
const codigoDoErro = (e: Error) => (e as Error & { code?: string }).code

/**
 * Privilégios de tabela que a migração dá a authenticated (Correção 13): só as operações que alguma política
 * permite (DES-001 §8). anon e service_role não recebem nenhum; codigos_pareamento e tentativas_pareamento, nada. Desde
 * 2026-10-30 o Supabase não dá mais select/insert/update/delete automáticos em tabelas novas (simulacao-supabase.sql),
 * então sem esses GRANT nenhum acesso funciona; e onde o privilégio falta, o Postgres recusa antes da RLS ("permission
 * denied"). E3 (PLA-004, D7): episodios perde o insert e o update de tabela (ficam os de coluna, abaixo) e estudio_estado
 * perde o update (a escrita é por função).
 */
const PRIVILEGIOS_AUTHENTICATED: Record<string, string[]> = {
  avisos: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  cenas: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  codigos_pareamento: [],
  dispositivos: ['SELECT'],
  episodios: ['DELETE', 'SELECT'],
  estudio_estado: ['SELECT'],
  mapa_gestos: ['SELECT', 'UPDATE'],
  membros: ['SELECT'],
  membros_permitidos: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  midias: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  registro_acoes: ['SELECT'], // E6 (PLA-007, D2): o insert saiu; a escrita é só por public.registrar_acao
  sons: ['DELETE', 'INSERT', 'SELECT', 'UPDATE'],
  tentativas_pareamento: [],
}
/**
 * Privilégios de coluna que a migração dá a authenticated (PLA-004, D7): em episodios, o insert e o update só das colunas
 * que o adaptador da E2 manda; estado e gestos_ligados mudam só pelas funções iniciar_ao_vivo, encerrar_ao_vivo (e, na
 * E5, definir_gestos_ligados). Colunas em ordem alfabética, como o catálogo as agrupa em acl-de-tabelas-e-sequencias.
 */
const PRIVILEGIOS_POR_COLUNA: Record<string, Record<string, string[]>> = {
  episodios: { INSERT: ['criado_por', 'data', 'titulo'], UPDATE: ['data', 'titulo'] },
}
/**
 * A sessão (null = anon) tem o privilégio? De tabela (a operação está em PRIVILEGIOS_AUTHENTICATED) ou, quando o comando
 * cita colunas, de coluna (todas elas em PRIVILEGIOS_POR_COLUNA da operação). Sem colunas, só o de tabela conta.
 */
const temPrivilegio = (sessao: Claims | null, tabela: string, operacao: string, colunas: readonly string[] = []) => {
  if (sessao === null) return false
  const op = operacao.toUpperCase()
  if (PRIVILEGIOS_AUTHENTICATED[tabela].includes(op)) return true
  const daColuna = PRIVILEGIOS_POR_COLUNA[tabela]?.[op] ?? []
  return colunas.length > 0 && colunas.every((c) => daColuna.includes(c))
}
/** Colunas de um update (as do set) ou de um insert (a lista entre parênteses); vazio nos demais comandos. */
function colunasDoComando(sql: string): string[] {
  const insert = /^insert into public\.\w+\s*\(([^)]*)\)/i.exec(sql)
  if (insert) return insert[1].split(',').map((c) => c.trim())
  const set = /\bset\s+(.+?)(?:\s+where\b|\s+returning\b|$)/is.exec(sql)
  if (set) return [...set[1].matchAll(/(?:^|,)\s*(\w+)\s*=/g)].map((m) => m[1])
  return []
}

/**
 * Onde a sessão não tem o privilégio, confere o "permission denied" e depois dá, como superusuário, os
 * privilégios de tabela que faltam ao papel do Postgres da sessão, roda `comRls` (a RLS tem de negar sozinha: defesa em
 * profundidade) e os revoga de novo. No Postgres, revogar o privilégio de tabela também revoga o das colunas: por isso,
 * depois do revoke, PRIVILEGIOS_POR_COLUNA é reaplicado (senão o comando seguinte, de outra sessão, cairia no "permission
 * denied" no lugar da RLS). Com o privilégio, só roda `comRls`.
 */
async function semPrivilegioERls(sessao: Claims | null, tabela: string, operacao: string, sql: string, params: unknown[], rotulo: string, comRls: () => Promise<void>): Promise<void> {
  if (temPrivilegio(sessao, tabela, operacao, colunasDoComando(sql))) return comRls()
  expect(erro(await comoSessao(db, sessao, sql, params)).message, rotulo).toBe(negado(tabela))
  const papelPg = sessao === null ? 'anon' : 'authenticated'
  const faltam = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].filter((p) => !temPrivilegio(sessao, tabela, p)).join(', ')
  await db.query(`grant ${faltam} on public.${tabela} to ${papelPg}`)
  try {
    await comRls()
  } finally {
    await db.query(`revoke ${faltam} on public.${tabela} from ${papelPg}`)
    for (const [op, colunas] of Object.entries(PRIVILEGIOS_POR_COLUNA[tabela] ?? {})) {
      await db.query(`grant ${op} (${colunas.join(', ')}) on public.${tabela} to authenticated`)
    }
  }
}

/** Update/delete que não pode ter efeito: sem o privilégio, "permission denied"; e a RLS filtra tudo (0 linhas). */
async function semEfeito(sessao: Claims | null, sql: string, params: unknown[] = []): Promise<void> {
  const [, operacao, tabela] = /^(update|delete from) public\.(\w+)/.exec(sql)!
  await semPrivilegioERls(sessao, tabela, operacao.split(' ')[0], sql, params, sql, async () => {
    expect(linhas(await comoSessao(db, sessao, sql, params)), sql).toEqual([])
  })
}

/** Insert recusado: sem o privilégio, "permission denied"; e a RLS recusa (violação de RLS). */
async function insercaoRecusada(sessao: Claims | null, tabela: string, sql: string, params: unknown[] = [], rotulo = sql): Promise<void> {
  await semPrivilegioERls(sessao, tabela, 'insert', sql, params, rotulo, async () => {
    expect(erro(await comoSessao(db, sessao, sql, params)).message, rotulo).toBe(violaRls(tabela))
  })
}

async function ids(claims: Claims, tabela: string): Promise<string[]> {
  return linhas(await comoSessao<{ id: string }>(db, claims, `select id from public.${tabela} order by id`)).map((l) => l.id)
}

async function papel(claims: Claims): Promise<string | null> {
  const [l] = linhas(await comoSessao<{ papel: string | null }>(db, claims, 'select public.papel_atual() as papel'))
  return l.papel
}

async function contar(tabela: string): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.${tabela}`)
  return r.rows[0].n
}

async function cadastrarEstranho(): Promise<void> {
  await cadastrarUsuario(db, { uid: UID_ESTRANHO, email: EMAIL_ESTRANHO, anonimo: false, provedor: 'google', confirmado: true })
}

// Mesmas cargas para quem pode e para quem não pode escrever na preparação.
const INSERE_CENA = `insert into public.cenas (nome_exibicao, nome_obs) values ('Entrevista', 'Cena Entrevista')`
const INSERE_EPISODIO = `insert into public.episodios (titulo) values ('Episódio novo')`
const INSERE_AVISO = `insert into public.avisos (episodio_id, titulo) values ($1, 'Aviso novo')`

// Mesma carga de registro_acoes para palco, câmera e estranho (sem RETURNING). Desde a E6 (PLA-007, D2) é o insert direto
// que ninguém faz mais (permission denied): a linha existente dos testes vem de semearAcao (superusuário).
const INSERE_ACAO = `insert into public.registro_acoes (episodio_id, origem, acao, dispositivo_id) values ($1, 'toque', 'clipe', $2)`
// E6 (PLA-007, D2): a escrita do registro só por public.registrar_acao, no episódio ativo (o semeado, posto no modo teste).
const REGISTRA_ACAO = 'select public.registrar_acao($1, $2, $3, $4, $5, $6, $7, $8)'
/** Parâmetros de registrar_acao para um toque de clipe declarado pelo membro dado (padrão: a bia), com um comando novo. */
const toqueDe = (membro: string = UID_BIA) => [ID_EPISODIO, crypto.randomUUID(), 'clipe', null, null, null, membro, null]
/** Liga o modo teste no episódio semeado (o episódio ativo de que registrar_acao precisa). */
const ativarEpisodioSemeado = () => db.query('update public.estudio_estado set episodio_teste_id = $1', [ID_EPISODIO])

describe('membros e papéis', () => {
  test('estranho-nao-le', async () => {
    await cadastrarEstranho()
    expect(await ids(estranho, 'cenas')).toEqual([])
    expect(await ids(ana, 'cenas')).toEqual([ID_CENA]) // controle
  })

  test('apresentadora-le-nao-escreve', async () => {
    expect(await ids(bia, 'cenas')).toEqual([ID_CENA])
    expect(erro(await comoSessao(db, bia, INSERE_CENA)).message).toBe(violaRls('cenas'))
    expect(erro(await comoSessao(db, bia, INSERE_EPISODIO)).message).toBe(violaRls('episodios'))
    expect(erro(await comoSessao(db, bia, INSERE_AVISO, [ID_EPISODIO])).message).toBe(violaRls('avisos'))
    expect([await contar('cenas'), await contar('episodios'), await contar('avisos')]).toEqual([1, 1, 1])
  })

  test('equipe-escreve-preparacao', async () => {
    linhas(await comoSessao(db, ana, INSERE_CENA))
    linhas(await comoSessao(db, ana, INSERE_EPISODIO))
    linhas(await comoSessao(db, ana, INSERE_AVISO, [ID_EPISODIO]))
    expect([await contar('cenas'), await contar('episodios'), await contar('avisos')]).toEqual([2, 2, 2])
    // O admin também escreve a preparação.
    linhas(await comoSessao(db, adm, `insert into public.cenas (nome_exibicao, nome_obs) values ('Debate', 'Cena Debate')`))
    expect(await contar('cenas')).toBe(3)
  })

  test('anonimo-com-email-de-membro', async () => {
    const anonimaComEmailDaAna: Claims = { ...ana, is_anonymous: true }
    expect(await ids(anonimaComEmailDaAna, 'cenas')).toEqual([])
    expect(await papel(anonimaComEmailDaAna)).toBeNull()
    expect(await ids(ana, 'cenas')).toEqual([ID_CENA]) // controle
  })

  test('email-com-maiusculas', async () => {
    expect(await papel(membroGoogle('Ana@Revocast.TEST', UID_ANA))).toBe('equipe')
  })

  test('email-nao-confirmado', async () => {
    expect(await papel(ana)).toBe('equipe') // controle
    await db.query('update auth.users set email_confirmed_at = null where id = $1', [UID_ANA])
    expect(await papel(ana)).toBeNull()
    // user_metadata.email_verified é editável pelo próprio usuário: não substitui a confirmação.
    expect(await papel({ ...ana, user_metadata: { email_verified: true } })).toBeNull()
  })

  test('papel-segue-email-do-jwt', async () => {
    // O plano manda ler o e-mail das claims (assinadas pelo Supabase), não de auth.users.
    expect(await papel(membroGoogle(EMAIL_BIA, UID_ANA))).toBe('apresentadora')
    expect(await papel(ana)).toBe('equipe') // controle
  })

  test('provedor-nao-google', async () => {
    expect(await papel(ana)).toBe('equipe') // controle
    expect(await papel({ ...ana, app_metadata: { provider: 'email' } })).toBeNull()
  })

  test('claims-incompletas-negam', async () => {
    // Falha fechada: sem is_anonymous ou sem provider, nem papel nem dispositivo.
    const { is_anonymous: _a, ...anaSemAnonimo } = ana
    const { is_anonymous: _p, ...palcoSemAnonimo } = palco
    expect(await papel(ana)).toBe('equipe') // controle
    expect(await papel(anaSemAnonimo as Claims)).toBeNull()
    expect(await papel({ ...ana, app_metadata: {} })).toBeNull()
    const disp = (c: Claims) => comoSessao<{ id: string }>(db, c, 'select id from public.dispositivo_atual()')
    expect(linhas(await disp(palco))).toEqual([{ id: ID_PALCO }]) // controle
    expect(linhas(await disp(palcoSemAnonimo as Claims))).toEqual([])
    // Sem sub: auth.uid() é nulo e não pode casar com um dispositivo ainda não pareado (usuario_anonimo_id nulo).
    await db.query(`insert into public.dispositivos (tipo, rotulo) values ('camera', 'Celular sem sessão')`)
    const { sub: _s, ...anonimaSemSub } = palco
    expect(linhas(await disp(anonimaSemSub as Claims))).toEqual([])
    expect(await ids(anonimaSemSub as Claims, 'avisos')).toEqual([])
  })

  test('confirmacao-pelo-proprio-uid', async () => {
    // email_confirmed_at vem da linha de auth.users do próprio sub, não de quem tem o e-mail das claims.
    await cadastrarUsuario(db, { uid: UID_ESTRANHO, email: EMAIL_ESTRANHO, anonimo: false, provedor: 'google', confirmado: false })
    expect(await papel(membroGoogle(EMAIL_ANA, UID_ESTRANHO))).toBeNull()
    expect(await papel(ana)).toBe('equipe') // controle
  })

  test('membros-nao-registram-acao', async () => {
    // E6 (PLA-007, D2): sem o privilégio de insert (permission denied antes da RLS) e com registrar_acao só para o palco.
    await ativarEpisodioSemeado()
    for (const sessao of [ana, adm]) {
      expect(erro(await comoSessao(db, sessao, INSERE_ACAO, [ID_EPISODIO, ID_PALCO])).message).toBe(negado('registro_acoes'))
    }
    // Também com a autoria de membro declarada como a própria sessão (inclusive o estranho, fora da lista).
    await cadastrarEstranho()
    const comoMembro = `insert into public.registro_acoes (episodio_id, origem, acao, membro_id) values ($1, 'toque', 'clipe', $2)`
    for (const [sessao, uid] of [[ana, UID_ANA], [adm, UID_ADM], [bia, UID_BIA], [estranho, UID_ESTRANHO]] as const) {
      expect(erro(await comoSessao(db, sessao, comoMembro, [ID_EPISODIO, uid])).message).toBe(negado('registro_acoes'))
      expect(codigoDoErro(erro(await comoSessao(db, sessao, REGISTRA_ACAO, toqueDe(uid))))).toBe('42501')
    }
    // Controle: o palco grava pela função o toque de um membro com papel (a autoria declarada de membro: e6-registrar-toque).
    linhas(await comoSessao(db, palco, REGISTRA_ACAO, toqueDe(UID_BIA)))
    expect(await contar('registro_acoes')).toBe(1)
  })

  test('so-admin-le-lista', async () => {
    const lista = (c: Claims) => comoSessao<{ email: string }>(db, c, 'select email from public.membros_permitidos order by email')
    expect(linhas(await lista(ana))).toEqual([])
    expect(linhas(await lista(adm)).map((l) => l.email)).toEqual([EMAIL_ADM, EMAIL_ANA, EMAIL_BIA])
  })

  test('ninguem-se-promove', async () => {
    const papelDaAna = async () =>
      (await db.query<{ papel: string }>('select papel from public.membros_permitidos where email = $1', [EMAIL_ANA])).rows[0].papel
    const insereNovo = `insert into public.membros_permitidos (email, papel) values ('nova@revocast.test', 'equipe')`
    const promoveAna = `update public.membros_permitidos set papel = 'admin' where email = $1`

    expect(erro(await comoSessao(db, ana, insereNovo)).message).toBe(violaRls('membros_permitidos'))
    expect(linhas(await comoSessao(db, ana, promoveAna, [EMAIL_ANA]))).toEqual([])
    expect(await papelDaAna()).toBe('equipe')
    // Sem where: só a política de update barra (a de leitura não entra), então este pega um update afrouxado.
    linhas(await comoSessao(db, ana, `update public.membros_permitidos set papel = 'admin'`))
    const papeis = await db.query<{ email: string; papel: string }>('select email, papel from public.membros_permitidos order by email')
    expect(papeis.rows).toEqual([
      { email: EMAIL_ADM, papel: 'admin' },
      { email: EMAIL_ANA, papel: 'equipe' },
      { email: EMAIL_BIA, papel: 'apresentadora' },
    ])

    // Ninguém se põe na lista com o próprio e-mail.
    await cadastrarEstranho()
    expect(erro(await comoSessao(db, estranho, `insert into public.membros_permitidos (email, papel) values ($1, 'admin')`, [EMAIL_ESTRANHO])).message).toBe(
      violaRls('membros_permitidos'),
    )
    linhas(await comoSessao(db, adm, insereNovo))
    expect(await contar('membros_permitidos')).toBe(4)
    linhas(await comoSessao(db, adm, promoveAna, [EMAIL_ANA])) // controle do update
    expect(await papelDaAna()).toBe('admin')
  })

  test('apresentadora-nao-altera-preparacao', async () => {
    const altera = `update public.cenas set nome_exibicao = 'Alterada' where id = $1 returning nome_exibicao`
    expect(linhas(await comoSessao(db, bia, altera, [ID_CENA]))).toEqual([])
    expect(linhas(await comoSessao(db, bia, 'delete from public.cenas where id = $1 returning id', [ID_CENA]))).toEqual([])
    const cena = await db.query('select nome_exibicao from public.cenas where id = $1', [ID_CENA])
    expect(cena.rows).toEqual([{ nome_exibicao: 'Abertura' }])
    expect(linhas(await comoSessao(db, ana, altera, [ID_CENA]))).toEqual([{ nome_exibicao: 'Alterada' }]) // controle
  })

  test('apresentadora-nao-le-membros', async () => {
    expect(await ids(bia, 'membros')).toEqual([])
    expect(await ids(ana, 'membros')).toEqual([UID_ANA, UID_BIA, UID_ADM].sort())
  })

  test('codigos-fechados', async () => {
    expect(await papel(adm)).toBe('admin')
    expect(erro(await comoSessao(db, adm, 'select * from public.codigos_pareamento')).message).toBe(
      'permission denied for table codigos_pareamento',
    )
  })

  test('anon-nao-executa', async () => {
    expect(erro(await comoSessao(db, null, 'select public.papel_atual()')).message).toBe(
      'permission denied for function papel_atual',
    )
  })
})

describe('dispositivos', () => {
  test('equipe-le-dispositivos', async () => {
    expect(await ids(ana, 'dispositivos')).toEqual([ID_CAMERA, ID_PALCO, ID_OBS_CAMERA].sort())
    expect(await ids(bia, 'dispositivos')).toEqual([])
  })

  test('palco-nao-le-dispositivos', async () => {
    expect(await ids(palco, 'dispositivos')).toEqual([])
    expect((await ids(obsCamera, 'dispositivos')).sort()).toEqual([ID_CAMERA, ID_OBS_CAMERA].sort()) // controle
  })

  test('obs-camera-le-camera', async () => {
    expect(await ids(obsCamera, 'dispositivos')).toEqual([ID_CAMERA, ID_OBS_CAMERA].sort())
    expect(await ids(camera, 'dispositivos')).toEqual([ID_CAMERA])
  })

  test('palco-le-avisos', async () => {
    expect(await ids(palco, 'avisos')).toEqual([ID_AVISO])
  })

  test('camera-nao-le-avisos', async () => {
    expect(await ids(camera, 'avisos')).toEqual([])
    expect(await ids(palco, 'avisos')).toEqual([ID_AVISO]) // controle
  })

  test('revogado-perde-acesso', async () => {
    expect(await ids(palco, 'avisos')).toEqual([ID_AVISO]) // controle
    await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_PALCO])
    expect(await ids(palco, 'avisos')).toEqual([])
    // Revogado continua revogado mesmo com revogado_em anterior a pareado_em: só limpar revogado_em
    // (o novo pareamento da E3) devolve o acesso.
    await db.query(`update public.dispositivos set pareado_em = now(), revogado_em = now() - interval '1 day' where id = $1`, [ID_PALCO])
    expect(await ids(palco, 'avisos')).toEqual([])
  })

  test('palco-registra-acao', async () => {
    // E6 (PLA-007, D2): o palco grava por registrar_acao; o insert direto dá permission denied.
    await ativarEpisodioSemeado()
    const antes = await contar('registro_acoes')
    linhas(await comoSessao(db, palco, REGISTRA_ACAO, toqueDe()))
    expect(await contar('registro_acoes')).toBe(antes + 1)
    expect(erro(await comoSessao(db, palco, INSERE_ACAO, [ID_EPISODIO, ID_PALCO])).message).toBe(negado('registro_acoes'))
    expect(await contar('registro_acoes')).toBe(antes + 1)
  })

  test('camera-nao-registra-acao', async () => {
    await ativarEpisodioSemeado()
    expect(erro(await comoSessao(db, camera, INSERE_ACAO, [ID_EPISODIO, ID_CAMERA])).message).toBe(
      negado('registro_acoes'),
    )
    expect(erro(await comoSessao(db, obsCamera, INSERE_ACAO, [ID_EPISODIO, ID_OBS_CAMERA])).message).toBe(
      negado('registro_acoes'),
    )
    for (const sessao of [camera, obsCamera]) expect(codigoDoErro(erro(await comoSessao(db, sessao, REGISTRA_ACAO, toqueDe())))).toBe('42501')
    expect(await contar('registro_acoes')).toBe(0)
  })

  test('estranho-nao-registra-acao', async () => {
    await cadastrarEstranho()
    await ativarEpisodioSemeado()
    expect(erro(await comoSessao(db, estranho, INSERE_ACAO, [ID_EPISODIO, ID_PALCO])).message).toBe(
      negado('registro_acoes'),
    )
    expect(codigoDoErro(erro(await comoSessao(db, estranho, REGISTRA_ACAO, toqueDe())))).toBe('42501')
    expect(await contar('registro_acoes')).toBe(0)
  })

  test('dispositivo-exige-anonima', async () => {
    await cadastrarEstranho()
    await db.query('update public.dispositivos set usuario_anonimo_id = $1 where id = $2', [UID_ESTRANHO, ID_PALCO])
    expect(await ids(estranho, 'avisos')).toEqual([])
    // Controle: a mesma sessão, se fosse anônima, seria o palco e leria o aviso.
    expect(await ids(sessaoAnonima(UID_ESTRANHO), 'avisos')).toEqual([ID_AVISO])
  })
})

describe('gatilho criar_perfil_membro', () => {
  const perfil = async (uid: string) =>
    (await db.query<{ nome: string }>('select nome from public.membros where id = $1', [uid])).rows

  test('gatilho-cria-perfil', async () => {
    const antes = await contar('membros')
    const casos: [string, string, Record<string, unknown>, string][] = [
      ['00000000-0000-4000-8000-00000000e001', 'carla@revocast.test', { full_name: 'Carla Souza', name: 'Carla' }, 'Carla Souza'],
      ['00000000-0000-4000-8000-00000000e002', 'dani@revocast.test', { name: 'Dani' }, 'Dani'],
      ['00000000-0000-4000-8000-00000000e003', 'edu.lima@revocast.test', {}, 'edu.lima'],
      ['00000000-0000-4000-8000-00000000e008', 'hana@revocast.test', { full_name: '', name: 'Hana' }, 'Hana'],
    ]
    for (const [i, [uid, email, metadados, nome]] of casos.entries()) {
      await cadastrarUsuario(db, { uid, email, anonimo: false, provedor: 'google', confirmado: true, metadados })
      expect(await contar('membros')).toBe(antes + i + 1)
      expect(await perfil(uid)).toEqual([{ nome }])
    }
  })

  test('gatilho-email-minusculo', async () => {
    await cadastrarUsuario(db, { uid: '00000000-0000-4000-8000-00000000e007', email: 'Gabi.Rocha@Revocast.TEST', anonimo: false, provedor: 'google', confirmado: true })
    const r = await db.query('select email from public.membros where id = $1', ['00000000-0000-4000-8000-00000000e007'])
    expect(r.rows).toEqual([{ email: 'gabi.rocha@revocast.test' }])
  })

  test('gatilho-so-no-cadastro', async () => {
    // O gatilho é só "after insert" (primeiro login, DES-001 §7): um update em auth.users, como o Auth faz ao
    // trocar o e-mail, não cria outro perfil. Disparado também no update, o insert bateria em membros_pkey e a
    // troca de e-mail falharia (revisão 12, N3). O perfil fica com o e-mail antigo (Riscos da migração).
    await db.exec('set local role supabase_auth_admin')
    await db.query(`update auth.users set email = 'ana.nova@revocast.test' where id = $1`, [UID_ANA])
    await db.exec('reset role')
    const r = await db.query('select email from public.membros where id = $1', [UID_ANA])
    expect(r.rows).toEqual([{ email: EMAIL_ANA }])
    // Controle: o update chegou a auth.users.
    const u = await db.query('select email from auth.users where id = $1', [UID_ANA])
    expect(u.rows).toEqual([{ email: 'ana.nova@revocast.test' }])
  })

  test('gatilho-ignora-anonimo', async () => {
    const antes = await contar('membros')
    // Sessão anônima com e-mail (o usuário anônimo pode pedir um e-mail antes de deixar de ser anônimo):
    // só a condição "não anônimo" do gatilho impede o perfil.
    await cadastrarUsuario(db, { uid: '00000000-0000-4000-8000-00000000e004', email: 'anonimo@revocast.test', anonimo: true, provedor: null, confirmado: false })
    expect(await contar('membros')).toBe(antes)
    // Controle positivo no mesmo teste: cadastro não anônimo cria o perfil.
    await cadastrarUsuario(db, { uid: '00000000-0000-4000-8000-00000000e005', email: 'fabi@revocast.test', anonimo: false, provedor: 'google', confirmado: true })
    expect(await contar('membros')).toBe(antes + 1)
  })

  test('gatilho-ignora-sem-email', async () => {
    const antes = await contar('membros')
    await cadastrarUsuario(db, { uid: '00000000-0000-4000-8000-00000000e006', email: null, anonimo: false, provedor: 'google', confirmado: false })
    expect(await contar('membros')).toBe(antes)
    expect((await db.query('select id from auth.users where id = $1', ['00000000-0000-4000-8000-00000000e006'])).rows).toHaveLength(1)
  })
})

describe('preparação, lista e registro (Correção 1)', () => {
  /** Cria, como superusuário, uma mídia do tipo som e o som; devolve os ids. */
  async function criarMidiaESom(): Promise<{ midia: string; som: string }> {
    const m = await db.query<{ id: string }>(
      `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('som', 'aplauso', 'sons/aplauso.mp3', 'audio/mpeg', 1000) returning id`,
    )
    const s = await db.query<{ id: string }>(`insert into public.sons (midia_id, rotulo) values ($1, 'aplauso') returning id`, [m.rows[0].id])
    return { midia: m.rows[0].id, som: s.rows[0].id }
  }

  test('apresentadora-nao-altera-episodio', async () => {
    const altera = `update public.episodios set titulo = 'Alterado' where id = $1 returning titulo`
    expect(linhas(await comoSessao(db, bia, altera, [ID_EPISODIO]))).toEqual([])
    const ep = await db.query('select titulo from public.episodios where id = $1', [ID_EPISODIO])
    expect(ep.rows).toEqual([{ titulo: 'Episódio de teste' }])
    expect(linhas(await comoSessao(db, ana, altera, [ID_EPISODIO]))).toEqual([{ titulo: 'Alterado' }]) // controle
  })

  test('so-admin-apaga-lista', async () => {
    // Com where (a política de leitura também barra) e sem where (só a política de delete barra).
    expect(linhas(await comoSessao(db, ana, 'delete from public.membros_permitidos where email = $1', [EMAIL_ADM]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, 'delete from public.membros_permitidos'))).toEqual([])
    expect(await contar('membros_permitidos')).toBe(3)
    // Controle: o adm apaga uma linha nova.
    await db.query(`insert into public.membros_permitidos (email, papel) values ('nova@revocast.test', 'equipe')`)
    linhas(await comoSessao(db, adm, `delete from public.membros_permitidos where email = 'nova@revocast.test'`))
    expect(await contar('membros_permitidos')).toBe(3)
  })

  test('estranho-nao-le-registro', async () => {
    await cadastrarEstranho()
    await semearAcao(db) // E6: a linha existente vem do superusuário (o insert direto do palco saiu)
    expect(await ids(estranho, 'registro_acoes')).toEqual([])
    expect(await ids(camera, 'registro_acoes')).toEqual([])
    expect(await ids(palco, 'registro_acoes')).toEqual([]) // o palco não lê (só grava, por registrar_acao)
    expect(await ids(bia, 'registro_acoes')).toHaveLength(1) // controle
  })

  test('camera-e-estranho-nao-leem-preparacao', async () => {
    await cadastrarEstranho()
    const { midia, som } = await criarMidiaESom()
    const consultas: [string, string][] = [
      ['estudio_estado', 'select id::text as id from public.estudio_estado'],
      ['midias', 'select id from public.midias'],
      ['sons', 'select id from public.sons'],
      ['mapa_gestos', 'select gesto::text as id from public.mapa_gestos'],
      ['cenas', 'select id from public.cenas'],
      ['episodios', 'select id from public.episodios'],
    ]
    for (const [tabela, sql] of consultas) {
      for (const sessao of [camera, estranho, obsCamera]) {
        expect(linhas(await comoSessao(db, sessao, sql)), tabela).toEqual([])
      }
      expect(linhas(await comoSessao(db, bia, sql)).length, `controle ${tabela}`).toBe(await contar(tabela))
    }
    // Controles exatos: o palco lê mídias, sons e o mapa, mas não o estúdio.
    expect(await ids(palco, 'midias')).toEqual([midia])
    expect(await ids(palco, 'sons')).toEqual([som])
    expect(linhas(await comoSessao(db, palco, 'select gesto from public.mapa_gestos'))).toHaveLength(7)
    expect(await ids(palco, 'cenas')).toEqual([ID_CENA])
    expect(await ids(palco, 'episodios')).toEqual([ID_EPISODIO])
    expect(linhas(await comoSessao(db, palco, 'select id from public.estudio_estado'))).toEqual([])
  })

  test('dispositivos-nao-leem-membros-avisos-registro', async () => {
    // DES-001 §8: câmera e obs_camera não acessam avisos nem membros; registro_acoes é lido só por membros.
    await cadastrarEstranho()
    await semearAcao(db) // E6: a linha existente vem do superusuário (o insert direto do palco saiu)
    for (const tabela of ['avisos', 'membros', 'registro_acoes']) {
      for (const sessao of [camera, estranho, obsCamera]) expect(await ids(sessao, tabela), tabela).toEqual([])
    }
    // Controles: a apresentadora e o palco leem avisos; a equipe lê membros; a apresentadora lê o registro.
    expect(await ids(bia, 'avisos')).toEqual([ID_AVISO])
    expect(await ids(palco, 'avisos')).toEqual([ID_AVISO])
    expect(await ids(ana, 'membros')).toHaveLength(4) // os 3 semeados + o estranho cadastrado neste teste
    expect(await ids(bia, 'registro_acoes')).toHaveLength(1)
  })

  test('admin-escreve-preparacao', async () => {
    const midia = linhas(await comoSessao<{ id: string }>(db, adm,
      `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('som', 'vinheta', 'sons/vinheta.mp3', 'audio/mpeg', 10) returning id`))[0].id
    linhas(await comoSessao(db, adm, `insert into public.sons (midia_id, rotulo) values ($1, 'vinheta')`, [midia]))
    linhas(await comoSessao(db, adm, INSERE_EPISODIO))
    linhas(await comoSessao(db, adm, INSERE_AVISO, [ID_EPISODIO]))
    expect([await contar('midias'), await contar('sons'), await contar('episodios'), await contar('avisos')]).toEqual([1, 1, 2, 2])
    expect(linhas(await comoSessao(db, adm, `update public.sons set volume = 0.5 where midia_id = $1 returning volume`, [midia]))).toEqual([{ volume: 0.5 }])
    expect(linhas(await comoSessao(db, adm, `update public.mapa_gestos set acao = 'clipe' where gesto = 'Thumb_Up' returning acao`))).toEqual([{ acao: 'clipe' }])
    // E3 (PLA-004, D7): o modo teste só muda pela função; o update direto em estudio_estado perdeu o privilégio.
    linhas(await comoSessao(db, adm, 'select public.definir_modo_teste($1)', [ID_EPISODIO]))
    expect((await db.query('select episodio_teste_id from public.estudio_estado')).rows).toEqual([{ episodio_teste_id: ID_EPISODIO }])
    expect(erro(await comoSessao(db, adm, 'update public.estudio_estado set episodio_teste_id = null where id = 1 returning episodio_teste_id')).message).toBe(
      negado('estudio_estado'),
    )
    expect(linhas(await comoSessao(db, adm, 'delete from public.avisos where id = $1 returning id', [ID_AVISO]))).toEqual([{ id: ID_AVISO }])
  })

  test('apresentadora-nao-altera-mapa-e-avisos', async () => {
    const mapa = `update public.mapa_gestos set acao = 'clipe' where gesto = 'Thumb_Up' returning acao`
    const aviso = `update public.avisos set titulo = 'Alterado' where id = $1 returning titulo`
    expect(linhas(await comoSessao(db, bia, mapa))).toEqual([])
    expect(linhas(await comoSessao(db, bia, aviso, [ID_AVISO]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, mapa))).toEqual([{ acao: 'clipe' }]) // controle
    expect(linhas(await comoSessao(db, ana, aviso, [ID_AVISO]))).toEqual([{ titulo: 'Alterado' }]) // controle
  })

  test('service-role-nao-executa-funcoes', async () => {
    // Os privilégios padrão do Supabase dão EXECUTE em funções novas também a service_role; a migração o revoga
    // (Correção 14): só authenticated executa as 3 funções. service_role passa por cima da RLS e não avalia
    // políticas, então não precisa delas. Um uso futuro pede decisão própria, com o GRANT explícito e, a partir do
    // VER-011, o ajuste do rpc:grants-check, que acusa EXECUTE de service_role.
    const executa = async (papelPg: string, funcao: string) =>
      (await db.query<{ t: boolean }>('select has_function_privilege($1, $2, $3) as t', [papelPg, funcao, 'EXECUTE'])).rows[0].t
    for (const funcao of ['public.papel_atual()', 'public.dispositivo_atual()', 'public.criar_perfil_membro()']) {
      expect([funcao, await executa('service_role', funcao), await executa('authenticated', funcao)]).toEqual([funcao, false, true])
    }
  })

  test('anon-nao-executa-funcoes', async () => {
    expect(erro(await comoSessao(db, null, 'select * from public.dispositivo_atual()')).message).toBe(
      'permission denied for function dispositivo_atual',
    )
    expect(erro(await comoSessao(db, null, 'select public.criar_perfil_membro()')).message).toBe(
      'permission denied for function criar_perfil_membro',
    )
    // Controles: authenticated executa as duas (a de gatilho recusa por ser de gatilho, não por permissão).
    expect(linhas(await comoSessao<{ id: string }>(db, palco, 'select id from public.dispositivo_atual()'))).toEqual([{ id: ID_PALCO }])
    expect(erro(await comoSessao(db, ana, 'select public.criar_perfil_membro()')).message).toBe(
      'trigger functions can only be called as triggers',
    )
  })

  test('apresentadora-nao-escreve-midias-e-sons', async () => {
    const { midia, som } = await criarMidiaESom()
    const insereMidia = `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('imagem', 'foto', 'imagens/foto.png', 'image/png', 10)`
    expect(erro(await comoSessao(db, bia, insereMidia)).message).toBe(violaRls('midias'))
    linhas(await comoSessao(db, ana, insereMidia)) // controle

    const outra = (await db.query<{ id: string }>(
      `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('som', 'buuu', 'sons/buuu.mp3', 'audio/mpeg', 10) returning id`,
    )).rows[0].id
    const insereSom = `insert into public.sons (midia_id, rotulo) values ($1, 'buuu')`
    expect(erro(await comoSessao(db, bia, insereSom, [outra])).message).toBe(violaRls('sons'))
    linhas(await comoSessao(db, ana, insereSom, [outra])) // controle

    const alteraMidia = `update public.midias set nome = 'novo' where id = $1 returning nome`
    const alteraSom = `update public.sons set rotulo = 'novo' where id = $1 returning rotulo`
    expect(linhas(await comoSessao(db, bia, alteraMidia, [midia]))).toEqual([])
    expect(linhas(await comoSessao(db, bia, alteraSom, [som]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, alteraMidia, [midia]))).toEqual([{ nome: 'novo' }]) // controle
    expect(linhas(await comoSessao(db, ana, alteraSom, [som]))).toEqual([{ rotulo: 'novo' }]) // controle

    const apagaSom = 'delete from public.sons where id = $1 returning id'
    const apagaMidia = 'delete from public.midias where id = $1 returning id'
    expect(linhas(await comoSessao(db, bia, apagaSom, [som]))).toEqual([])
    expect(linhas(await comoSessao(db, bia, apagaMidia, [midia]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, apagaSom, [som]))).toEqual([{ id: som }]) // controle
    expect(linhas(await comoSessao(db, ana, apagaMidia, [midia]))).toEqual([{ id: midia }]) // controle
  })

  test('apresentadora-nao-apaga-nem-altera-estudio', async () => {
    const apagaAviso = 'delete from public.avisos where id = $1 returning id'
    const apagaEpisodio = 'delete from public.episodios where id = $1 returning id'
    const apagaCena = 'delete from public.cenas where id = $1 returning id'
    const alteraEstudio = 'update public.estudio_estado set episodio_teste_id = $1 where id = 1 returning episodio_teste_id'
    expect(linhas(await comoSessao(db, bia, apagaAviso, [ID_AVISO]))).toEqual([])
    expect(linhas(await comoSessao(db, bia, apagaEpisodio, [ID_EPISODIO]))).toEqual([])
    expect(linhas(await comoSessao(db, bia, apagaCena, [ID_CENA]))).toEqual([])
    // E3 (PLA-004, D7): sem o update de estudio_estado, a recusa vem do privilégio (antes da RLS), e a função também recusa.
    expect(erro(await comoSessao(db, bia, alteraEstudio, [ID_EPISODIO])).message).toBe(negado('estudio_estado'))
    expect(codigoDoErro(erro(await comoSessao(db, bia, 'select public.definir_modo_teste($1)', [ID_EPISODIO])))).toBe('42501')
    expect([await contar('avisos'), await contar('episodios'), await contar('cenas')]).toEqual([1, 1, 1])
    expect((await db.query('select episodio_teste_id from public.estudio_estado')).rows).toEqual([{ episodio_teste_id: null }])
    // Controles: a equipe faz os mesmos comandos (o modo teste, pela função).
    linhas(await comoSessao(db, ana, 'select public.definir_modo_teste($1)', [ID_EPISODIO]))
    expect((await db.query('select episodio_teste_id from public.estudio_estado')).rows).toEqual([{ episodio_teste_id: ID_EPISODIO }])
    expect(linhas(await comoSessao(db, ana, apagaAviso, [ID_AVISO]))).toEqual([{ id: ID_AVISO }])
    // VER-046 (I3): o episódio do modo teste não se apaga; a equipe sai do teste pela função antes de apagar.
    linhas(await comoSessao(db, ana, 'select public.definir_modo_teste($1)', [null]))
    expect(linhas(await comoSessao(db, ana, apagaEpisodio, [ID_EPISODIO]))).toEqual([{ id: ID_EPISODIO }])
    expect(linhas(await comoSessao(db, ana, apagaCena, [ID_CENA]))).toEqual([{ id: ID_CENA }])
  })

  test('sem-escrita-direta', async () => {
    // Tabelas que o cliente não escreve direto (só gatilho, funções da E3 ou, desde a E6, registrar_acao):
    // nenhuma sessão, nem o admin, consegue inserir, alterar ou apagar.
    await semearAcao(db) // E6: a linha existente vem do superusuário (o insert direto do palco saiu)
    // A sessão tenta se ligar ao dispositivo novo (forma de um auto-pareamento sem código).
    const insereDispositivo = `insert into public.dispositivos (tipo, rotulo, usuario_anonimo_id) values ('obs_palco', 'PC 2', auth.uid())`
    const insereMembro = `insert into public.membros (id, email, nome) values ($1, 'nova@revocast.test', 'Nova')`
    await insercaoRecusada(adm, 'dispositivos', insereDispositivo)
    await insercaoRecusada(adm, 'membros', insereMembro, [UID_SESSAO_CAMERA])
    const semEfeitoLista: [Claims, string, unknown[]][] = [
      [adm, `update public.dispositivos set rotulo = 'x' returning id`, []],
      [adm, `delete from public.dispositivos returning id`, []],
      [adm, `update public.membros set nome = 'x' returning id`, []],
      [adm, `delete from public.membros returning id`, []],
      [adm, `update public.registro_acoes set teste = true returning id`, []],
      [adm, `delete from public.registro_acoes returning id`, []],
      [ana, `delete from public.estudio_estado returning id`, []],
      [ana, `delete from public.mapa_gestos returning gesto`, []],
      // Dispositivos não alteram nem apagam o próprio registro (a câmera não pode virar obs_palco).
      [camera, `update public.dispositivos set tipo = 'obs_palco', reconhecer_no = null where id = $1 returning id`, [ID_CAMERA]],
      [camera, `delete from public.dispositivos where id = $1 returning id`, [ID_CAMERA]],
      [obsCamera, `update public.dispositivos set rotulo = 'x' where id = $1 returning id`, [ID_OBS_CAMERA]],
      [obsCamera, `delete from public.dispositivos where id = $1 returning id`, [ID_OBS_CAMERA]],
    ]
    for (const [sessao, sql, params] of semEfeitoLista) await semEfeito(sessao, sql, params)
    for (const sessao of [camera, obsCamera, palco]) await insercaoRecusada(sessao, 'dispositivos', insereDispositivo)
    // O palco não lê dispositivos nem registro_acoes: sem where, só o privilégio (ou as políticas de update/delete) barraria.
    await semEfeito(palco, `update public.dispositivos set rotulo = 'x', revogado_em = null`)
    await semEfeito(palco, 'delete from public.dispositivos')
    await semEfeito(palco, 'update public.registro_acoes set teste = true')
    await semEfeito(palco, 'delete from public.registro_acoes')
    const rotulos = await db.query<{ rotulo: string }>(`select rotulo from public.dispositivos where rotulo = 'x'`)
    expect(rotulos.rows).toEqual([])
    const testes = await db.query<{ n: number }>('select count(*)::int as n from public.registro_acoes where teste')
    expect(testes.rows[0].n).toBe(0)
    expect(await ids(camera, 'avisos')).toEqual([]) // a câmera continua câmera
    // Controle: as linhas existem e o admin as enxerga (o 0 acima não é tabela vazia nem falta de leitura).
    const vistas = async (tabela: string) => (await comoSessao<{ n: number }>(db, adm, `select count(*)::int as n from public.${tabela}`))
    expect(linhas(await vistas('dispositivos'))[0].n).toBe(3)
    expect(linhas(await vistas('membros'))[0].n).toBe(3)
    expect(linhas(await vistas('registro_acoes'))[0].n).toBe(1)
    expect(linhas(await vistas('estudio_estado'))[0].n).toBe(1)
    expect(linhas(await vistas('mapa_gestos'))[0].n).toBe(7)
  })

  test('acl-de-tabelas-e-sequencias', async () => {
    // Catálogo: os privilégios de tabela de public dados a outros papéis que não o dono (aclexplode de relacl),
    // comparados com PRIVILEGIOS_AUTHENTICATED. Um GRANT a mais (para anon, para service_role, em
    // codigos_pareamento, a PUBLIC, com grant option ou numa operação que nenhuma política usa) ou a menos muda a
    // lista; service_role, que o padrão do Supabase ainda deixaria com truncate/references/trigger/maintain, não
    // aparece em nenhuma linha.
    const r = await db.query<{ l: string }>(
      `select c.relname || ' ' || case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end || ' '
            || string_agg(a.privilege_type || case when a.is_grantable then '*' else '' end, ',' order by a.privilege_type) as l
       from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join lateral aclexplode(c.relacl) a
       where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and a.grantee <> c.relowner
       group by c.relname, a.grantee order by 1`,
    )
    const esperado = Object.entries(PRIVILEGIOS_AUTHENTICATED)
      .filter(([, privs]) => privs.length > 0)
      .map(([tabela, privs]) => `${tabela} authenticated ${privs.join(',')}`)
      .sort()
    expect(r.rows.map((l) => l.l)).toEqual(esperado)
    // Privilégios de coluna: exatamente os de PRIVILEGIOS_POR_COLUNA (PLA-004, D7), só para authenticated e sem grant
    // option (um GRANT por coluna a mais, a outro papel ou com grant option escaparia da lista acima e cai aqui).
    const colunas = await db.query<{ l: string }>(
      `select c.relname || ' ' || case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end || ' '
            || a.privilege_type || case when a.is_grantable then '*' else '' end || ' ' || string_agg(att.attname, ',' order by att.attname) as l
       from pg_attribute att join pg_class c on c.oid = att.attrelid join pg_namespace n on n.oid = c.relnamespace
         cross join lateral aclexplode(att.attacl) a
       where n.nspname = 'public' and att.attacl is not null and a.grantee <> c.relowner
       group by c.relname, a.grantee, a.privilege_type, a.is_grantable order by 1`,
    )
    const esperadoPorColuna = Object.entries(PRIVILEGIOS_POR_COLUNA)
      .flatMap(([tabela, ops]) => Object.entries(ops).map(([op, cols]) => `${tabela} authenticated ${op} ${cols.join(',')}`))
      .sort()
    expect(colunas.rows.map((l) => l.l)).toEqual(esperadoPorColuna)
    // A migração não cria sequências (chaves uuid e estudio_estado.id fixo): o revoke de sequências vale para as futuras.
    const seqs = await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'S'`)
    expect(seqs.rows).toEqual([])
    // Controle: as 13 tabelas existem e cada uma tem ACL (o resultado acima não veio de relacl nulo).
    const acls = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relacl is not null`,
    )
    expect(acls.rows[0].n).toBe(13)
  })

  test('mesmo-catalogo-com-tabelas-expostas', async () => {
    // Com "Automatically expose new tables" ligado (ou no padrão anterior a 2026-10-30), tabelas e sequências novas
    // recebem "grant all" para anon, authenticated e service_role. A migração começa com revoke all dos três, então
    // o catálogo de privilégios (ACL das relações de public e privilégios padrão do dono) tem de sair igual.
    const catalogo = async (d: PGlite) => ({
      acl: (await d.query(`select c.relname, c.relacl::text as acl from pg_class c where c.relnamespace = 'public'::regnamespace
        and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') order by 1`)).rows,
      padrao: (await d.query(`select d.defaclobjtype, d.defaclacl::text as acl from pg_default_acl d
        where d.defaclnamespace = 'public'::regnamespace and d.defaclrole = 'postgres_sim'::regrole order by 1`)).rows,
    })
    const exposto = await criarBanco({ exporTabelasNovas: true })
    try {
      expect(await catalogo(exposto)).toEqual(await catalogo(db))
    } finally {
      await exposto.close()
    }
    // Controle: as duas variantes da simulação diferem de fato antes da migração (tabela nova do dono).
    const tem = async (d: PGlite, papelPg: string, priv: string) =>
      (await d.query<{ t: boolean }>('select has_table_privilege($1, $2, $3) as t', [papelPg, 'public.nova', priv])).rows[0].t
    for (const [expor, select] of [[false, false], [true, true]] as const) {
      const d = await criarBanco({ exporTabelasNovas: expor, aplicarMigracao: false })
      try {
        await d.exec(`set role ${DONO_MIGRACAO}`)
        await d.exec('create table public.nova (id int)')
        await d.exec('reset role')
        for (const papelPg of ['anon', 'authenticated', 'service_role']) {
          expect([expor, papelPg, await tem(d, papelPg, 'SELECT'), await tem(d, papelPg, 'TRUNCATE')]).toEqual([expor, papelPg, select, true])
        }
      } finally {
        await d.close()
      }
    }
  }, 2 * TEMPO_LIMITE_HOOK_MS) // cria 3 bancos a mais: cerca de 2 vezes o tempo do beforeAll

  test('privilegios-de-tabela', async () => {
    const tabelas = ['membros_permitidos', 'membros', 'midias', 'sons', 'cenas', 'episodios', 'avisos', 'mapa_gestos',
      'estudio_estado', 'dispositivos', 'codigos_pareamento', 'registro_acoes', 'tentativas_pareamento']
    const tem = async (papelPg: string, tabela: string, priv: string) =>
      (await db.query<{ t: boolean }>('select has_table_privilege($1, $2, $3) as t', [papelPg, `public.${tabela}`, priv])).rows[0].t
    // service_role: nenhum privilégio em nenhuma tabela, inclusive codigos_pareamento (BYPASSRLS não supre a falta de GRANT).
    for (const tabela of tabelas) {
      for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) {
        expect(await tem('service_role', tabela, priv), `service_role ${tabela} ${priv}`).toBe(false)
      }
    }
    for (const papelPg of ['anon', 'authenticated']) {
      for (const tabela of tabelas) {
        // O padrão de 2026-10-30 ainda daria truncate, references, trigger e maintain; a migração os revoga.
        for (const priv of ['TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) expect(await tem(papelPg, tabela, priv), `${papelPg} ${tabela} ${priv}`).toBe(false)
      }
      for (const tabela of ['codigos_pareamento', 'tentativas_pareamento']) {
        for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          expect(await tem(papelPg, tabela, priv), `${papelPg} ${tabela} ${priv}`).toBe(false)
        }
      }
    }
    // Controle: o GRANT explícito da migração existe (authenticated lê e escreve cenas; anon, não).
    expect(await tem('authenticated', 'cenas', 'SELECT')).toBe(true)
    expect(await tem('authenticated', 'cenas', 'INSERT')).toBe(true)
    expect(await tem('anon', 'cenas', 'SELECT')).toBe(false)
    // Tabela futura criada pelo mesmo dono das migrações (postgres_sim): nasce sem nenhum privilégio para anon,
    // authenticated e service_role (os privilégios padrão de 2026-10-30 dariam truncate, references, trigger e
    // maintain; a migração os revoga para o futuro também).
    await db.exec(`set local role ${DONO_MIGRACAO}`)
    await db.exec('create table public.tabela_futura (id int)')
    await db.exec('reset role')
    for (const papelPg of ['anon', 'authenticated', 'service_role']) {
      for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) {
        expect(await tem(papelPg, 'tabela_futura', priv), `${papelPg} futura ${priv}`).toBe(false)
      }
    }
    expect(await tem(DONO_MIGRACAO, 'tabela_futura', 'SELECT')).toBe(true) // controle: a tabela existe e o dono a lê
    // Sequência futura do mesmo dono: nasce sem privilégio para os três papéis (o padrão de hoje daria update; o
    // antigo, tudo).
    await db.exec(`set local role ${DONO_MIGRACAO}`)
    await db.exec('create sequence public.sequencia_futura')
    await db.exec('reset role')
    const temSeq = async (papelPg: string, priv: string) =>
      (await db.query<{ t: boolean }>('select has_sequence_privilege($1, $2, $3) as t', [papelPg, 'public.sequencia_futura', priv])).rows[0].t
    for (const papelPg of ['anon', 'authenticated', 'service_role']) {
      for (const priv of ['USAGE', 'SELECT', 'UPDATE']) expect(await temSeq(papelPg, priv), `${papelPg} sequência futura ${priv}`).toBe(false)
    }
    expect(await temSeq(DONO_MIGRACAO, 'USAGE')).toBe(true) // controle
  })

  test('dono-da-migracao-sem-superusuario', async () => {
    // A migração roda como no Supabase, com um dono que não é superusuário (banco.ts): se voltasse a rodar como
    // superusuário, regressões como FORCE ROW LEVEL SECURITY em dispositivos deixariam de quebrar os testes.
    // Atributos do postgres do Supabase (NOSUPERUSER CREATEDB CREATEROLE LOGIN REPLICATION), menos BYPASSRLS
    // (dono-migracao.sql).
    const papel = await db.query(
      'select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin, rolreplication from pg_roles where rolname = $1',
      [DONO_MIGRACAO],
    )
    expect(papel.rows).toEqual([
      { rolsuper: false, rolbypassrls: false, rolcreaterole: true, rolcreatedb: true, rolcanlogin: true, rolreplication: true },
    ])
    // Todas as tabelas, tipos e funções da migração são dele (nenhum objeto ficou com o superusuário).
    const donos = await db.query<{ dono: string }>(
      `select distinct pg_get_userbyid(relowner) as dono from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind in ('r', 'i', 'S')
       union select distinct pg_get_userbyid(proowner) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
       union select distinct pg_get_userbyid(typowner) from pg_type t join pg_namespace n on n.oid = t.typnamespace
         where n.nspname = 'public'`,
    )
    expect(donos.rows).toEqual([{ dono: DONO_MIGRACAO }])
    // Controle: há as 13 tabelas (12 da E0 e tentativas_pareamento, da E3) e as 13 funções em public (a lista acima não
    // veio de um schema vazio): as 3 da E0 (papel_atual, dispositivo_atual, criar_perfil_membro), as 9 da E3
    // (criar_codigo_pareamento, parear_dispositivo, meu_dispositivo, revogar_dispositivo, episodio_ativo, iniciar_ao_vivo,
    // encerrar_ao_vivo, definir_modo_teste, pode_usar_canal), a da E4 (enviar_sinal_de_video, VER-050), as 4 da E5
    // (definir_gestos_ligados, definir_reconhecimento, situacao_dos_gestos e enviar_gesto, VER-060) e as 2 da E6
    // (registrar_acao e registro_do_episodio, VER-070): 19 funções.
    const n = await db.query<{ n: number }>(
      `select (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r')
            + (select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public') as n`,
    )
    expect(Number(n.rows[0].n)).toBe(13 + 19)
  })

  test('anon-nao-le-nem-escreve', async () => {
    const { midia } = await criarMidiaESom()
    await semearAcao(db) // E6: a linha existente vem do superusuário (o insert direto do palco saiu)
    // Sessão anônima cadastrada, mas não pareada a nenhum dispositivo.
    const UID_SOLTA = '00000000-0000-4000-8000-00000000b009'
    await cadastrarUsuario(db, { uid: UID_SOLTA, email: null, anonimo: true, provedor: null, confirmado: false })
    const solta = sessaoAnonima(UID_SOLTA)
    const tabelas = ['membros_permitidos', 'membros', 'midias', 'sons', 'cenas', 'episodios', 'avisos', 'mapa_gestos',
      'estudio_estado', 'dispositivos', 'registro_acoes']
    for (const tabela of tabelas) {
      // anon não tem privilégio em nenhuma tabela; a sessão solta (authenticated) passa no privilégio e a RLS não devolve nada.
      const leAnon = `select * from public.${tabela}`
      await semPrivilegioERls(null, tabela, 'select', leAnon, [], `${tabela} anon`, async () => {
        expect(linhas(await comoSessao(db, null, leAnon)), `${tabela} anon (com o grant)`).toEqual([])
      })
      expect(linhas(await comoSessao(db, solta, `select * from public.${tabela}`)), `${tabela} solta`).toEqual([])
    }
    for (const sessao of [null, solta]) {
      expect(erro(await comoSessao(db, sessao, 'select * from public.codigos_pareamento')).message).toBe(
        'permission denied for table codigos_pareamento',
      )
    }
    // anon não insere em nenhuma tabela.
    const insercoes: [string, string, unknown[]][] = [
      ['membros_permitidos', `insert into public.membros_permitidos (email, papel) values ('nova@revocast.test', 'admin')`, []],
      ['membros', `insert into public.membros (id, email, nome) values ($1, 'solta@revocast.test', 'Solta')`, [UID_SOLTA]],
      ['midias', `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('imagem', 'f', 'imagens/f.png', 'image/png', 1)`, []],
      ['sons', `insert into public.sons (midia_id, rotulo) values ($1, 'x')`, [midia]],
      ['cenas', INSERE_CENA, []],
      ['episodios', INSERE_EPISODIO, []],
      ['avisos', INSERE_AVISO, [ID_EPISODIO]],
      ['mapa_gestos', `insert into public.mapa_gestos (gesto, acao) values ('Victory', 'clipe')`, []],
      ['estudio_estado', `insert into public.estudio_estado (id) values (1)`, []],
      ['dispositivos', `insert into public.dispositivos (tipo, rotulo) values ('obs_palco', 'PC 2')`, []],
      // E6: authenticated também sem o privilégio de insert (permission denied), e a RLS nega com o privilégio dado.
      ['registro_acoes', INSERE_ACAO, [ID_EPISODIO, ID_PALCO]],
    ]
    for (const [tabela, sql, params] of insercoes) {
      for (const sessao of [null, solta]) await insercaoRecusada(sessao, tabela, sql, params, `${tabela} ${sessao ? 'solta' : 'anon'}`)
    }
    for (const sessao of [null, solta]) {
      expect(erro(await comoSessao(db, sessao, `insert into public.codigos_pareamento (dispositivo_id, codigo_hash) values ($1, 'h')`, [ID_CAMERA])).message).toBe(
        'permission denied for table codigos_pareamento',
      )
    }
    // anon também não altera nem apaga: update e delete sem where nas 11 tabelas com política não mudam nada.
    const retrato = async () => {
      const r: Record<string, string> = {}
      for (const t of tabelas) {
        r[t] = (await db.query<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${t} x`)).rows[0].h
      }
      return r
    }
    const alteracoes = [
      `update public.membros_permitidos set papel = 'admin'`, `update public.membros set nome = 'x'`,
      `update public.midias set nome = 'x'`, `update public.sons set rotulo = 'x'`, `update public.cenas set nome_exibicao = 'x'`,
      `update public.episodios set titulo = 'x'`, `update public.avisos set titulo = 'x'`, `update public.mapa_gestos set acao = 'clipe'`,
      `update public.estudio_estado set episodio_teste_id = '${ID_EPISODIO}'`, `update public.dispositivos set rotulo = 'x'`,
      `update public.registro_acoes set teste = true`,
      ...['registro_acoes', 'avisos', 'mapa_gestos', 'estudio_estado', 'dispositivos', 'membros_permitidos', 'membros', 'sons', 'midias', 'episodios', 'cenas']
        .map((t) => `delete from public.${t}`),
    ]
    const antes = await retrato()
    for (const sql of alteracoes) await semEfeito(null, sql)
    expect(await retrato()).toEqual(antes)
    // Controle do retrato: uma alteração do admin o muda.
    linhas(await comoSessao(db, adm, `update public.cenas set nome_exibicao = 'x'`))
    expect((await retrato()).cenas).not.toBe(antes.cenas)
    // Controle: a apresentadora lê o que lhe cabe (preparação, estúdio e registro).
    for (const tabela of ['midias', 'sons', 'cenas', 'episodios', 'avisos', 'mapa_gestos', 'estudio_estado', 'registro_acoes']) {
      expect(linhas(await comoSessao(db, bia, `select * from public.${tabela}`)).length, `controle ${tabela}`).toBe(await contar(tabela))
    }
  })

  test('dispositivos-nao-escrevem-preparacao', async () => {
    // DES-001 §8: o palco lê a preparação, mas não a escreve; câmera, obs_camera e sessão solta, nem isso.
    const { midia } = await criarMidiaESom()
    const UID_SOLTA = '00000000-0000-4000-8000-00000000b009'
    await cadastrarUsuario(db, { uid: UID_SOLTA, email: null, anonimo: true, provedor: null, confirmado: false })
    const sessoes: [string, Claims][] = [['palco', palco], ['camera', camera], ['obs_camera', obsCamera], ['solta', sessaoAnonima(UID_SOLTA)]]
    const insercoes: [string, string, unknown[]][] = [
      ['midias', `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('imagem', 'f', 'imagens/f.png', 'image/png', 1)`, []],
      ['sons', `insert into public.sons (midia_id, rotulo) values ($1, 'x')`, [midia]],
      ['cenas', INSERE_CENA, []],
      ['episodios', INSERE_EPISODIO, []],
      ['avisos', INSERE_AVISO, [ID_EPISODIO]],
    ]
    const alteracoes = [
      `update public.midias set nome = 'x'`, `update public.sons set rotulo = 'x'`, `update public.cenas set nome_exibicao = 'x'`,
      `update public.episodios set titulo = 'x', gestos_ligados = true`, `update public.avisos set titulo = 'x'`,
      `update public.mapa_gestos set acao = 'clipe'`, `update public.estudio_estado set episodio_teste_id = '${ID_EPISODIO}'`,
      'delete from public.avisos', 'delete from public.episodios', 'delete from public.sons', 'delete from public.midias',
      'delete from public.cenas', 'delete from public.mapa_gestos', 'delete from public.estudio_estado',
    ]
    const tabelas = ['midias', 'sons', 'cenas', 'episodios', 'avisos', 'mapa_gestos', 'estudio_estado']
    const retrato = async () => {
      const r: Record<string, string> = {}
      for (const t of tabelas) {
        r[t] = (await db.query<{ h: string }>(`select coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h from public.${t} x`)).rows[0].h
      }
      return r
    }
    const antes = await retrato()
    for (const [nome, sessao] of sessoes) {
      for (const [tabela, sql, params] of insercoes) await insercaoRecusada(sessao, tabela, sql, params, `${nome} insere ${tabela}`)
      for (const sql of alteracoes) await semEfeito(sessao, sql)
    }
    expect(await retrato()).toEqual(antes)
    // Controle: a mesma alteração pela equipe muda o retrato.
    linhas(await comoSessao(db, ana, `update public.cenas set nome_exibicao = 'x'`))
    expect((await retrato()).cenas).not.toBe(antes.cenas)
  })

  test('tem-privilegio-por-coluna', () => {
    // O auxiliar dos testes acima entende privilégio de coluna (PLA-004, D7): todas as colunas citadas precisam do grant.
    expect(temPrivilegio(ana, 'episodios', 'update', ['titulo'])).toBe(true)
    expect(temPrivilegio(ana, 'episodios', 'update', ['titulo', 'gestos_ligados'])).toBe(false)
    expect(temPrivilegio(ana, 'episodios', 'insert', ['titulo', 'estado'])).toBe(false)
    expect(temPrivilegio(ana, 'episodios', 'insert', ['titulo', 'data', 'criado_por'])).toBe(true)
    expect(temPrivilegio(ana, 'episodios', 'update')).toBe(false) // sem colunas, só o de tabela conta
    expect(temPrivilegio(ana, 'episodios', 'delete')).toBe(true)
    expect(temPrivilegio(ana, 'estudio_estado', 'update', ['episodio_teste_id'])).toBe(false)
    expect(temPrivilegio(null, 'episodios', 'update', ['titulo'])).toBe(false) // anon nunca
    // E a leitura das colunas do comando, que semEfeito e insercaoRecusada usam.
    expect(colunasDoComando(`update public.episodios set titulo = 'x', gestos_ligados = true where id = $1 returning id`)).toEqual(['titulo', 'gestos_ligados'])
    expect(colunasDoComando(`insert into public.episodios (titulo, estado) values ('x', 'ao_vivo')`)).toEqual(['titulo', 'estado'])
    expect(colunasDoComando('delete from public.episodios')).toEqual([])
  })

  test('ninguem-trunca', async () => {
    await semearAcao(db) // E6: a linha existente vem do superusuário (o insert direto do palco saiu)
    for (const sessao of [null, ana, adm, palco]) {
      expect(erro(await comoSessao(db, sessao, 'truncate public.registro_acoes')).message).toBe(
        'permission denied for table registro_acoes',
      )
    }
    expect(await contar('registro_acoes')).toBe(1) // a ação inserida continua lá
  })
})

// E1 (PLA-002, Tarefa 2): o que a entrada e a aba Membros pedem do banco. Os comandos são o SQL equivalente ao que o
// adaptador manda pela Data API (update/delete com where e returning). Mesmo banco e mesmas transações do arquivo.
// Decisão D1 (migração membros_sem_autoalteracao): nenhum admin altera nem remove a própria linha da lista.
describe('E1 — entrada e lista de acesso', () => {
  const EMAIL_ADM2 = 'adm2@revocast.test'
  const UID_ADM2 = '00000000-0000-4000-8000-00000000a005'
  const adm2 = membroGoogle(EMAIL_ADM2, UID_ADM2)

  /** E-mail e papel de todas as linhas da lista, lidos como superusuário. */
  async function retratoDaLista(): Promise<{ email: string; papel: string }[]> {
    return (await db.query<{ email: string; papel: string }>('select email, papel from public.membros_permitidos order by email')).rows
  }
  const LISTA_SEMEADA = [
    { email: EMAIL_ADM, papel: 'admin' },
    { email: EMAIL_ANA, papel: 'equipe' },
    { email: EMAIL_BIA, papel: 'apresentadora' },
  ]
  const ALTERA_PAPEL = (papelNovo: string) => `update public.membros_permitidos set papel = '${papelNovo}' where email = $1 returning email`
  const REMOVE = 'delete from public.membros_permitidos where email = $1 returning email'

  test('e1-papel-de-cada-sessao', async () => {
    await cadastrarEstranho()
    expect([await papel(ana), await papel(bia), await papel(adm), await papel(estranho)]).toEqual(['equipe', 'apresentadora', 'admin', null])
  })

  test('e1-admin-troca-papel-vale-na-hora', async () => {
    linhas(await comoSessao(db, ana, INSERE_CENA)) // controle: antes da troca, a equipe insere
    await db.query(`delete from public.cenas where nome_obs = 'Cena Entrevista'`) // o mesmo insert volta a ser válido
    expect(linhas(await comoSessao(db, adm, ALTERA_PAPEL('apresentadora'), [EMAIL_ANA]))).toEqual([{ email: EMAIL_ANA }])
    expect(await papel(ana)).toBe('apresentadora')
    expect(erro(await comoSessao(db, ana, INSERE_CENA)).message).toBe(violaRls('cenas'))
  })

  test('e1-admin-remove-vale-na-hora', async () => {
    expect(await ids(ana, 'cenas')).toEqual([ID_CENA]) // controle
    expect(linhas(await comoSessao(db, adm, REMOVE, [EMAIL_ANA]))).toEqual([{ email: EMAIL_ANA }])
    expect(await papel(ana)).toBeNull()
    expect(await ids(ana, 'cenas')).toEqual([])
    // O perfil continua em membros (DES-001 §7), sem papel.
    expect((await db.query('select id from public.membros where id = $1', [UID_ANA])).rows).toEqual([{ id: UID_ANA }])
  })

  test('e1-liberado-depois-de-entrar', async () => {
    await cadastrarEstranho() // entrou antes de ser liberado: o gatilho criou o perfil
    expect((await db.query('select id from public.membros where id = $1', [UID_ESTRANHO])).rows).toEqual([{ id: UID_ESTRANHO }])
    expect(await papel(estranho)).toBeNull()
    linhas(
      await comoSessao(db, adm, `insert into public.membros_permitidos (email, papel, criado_por) values ($1, 'equipe', $2)`, [EMAIL_ESTRANHO, UID_ADM]),
    )
    expect(await papel(estranho)).toBe('equipe')
  })

  test('e1-equipe-nao-escreve-na-lista', async () => {
    expect(await retratoDaLista()).toEqual(LISTA_SEMEADA)
    // (1) Como o adaptador: com where e returning, 0 linhas e sem erro (o caso nada_alterado).
    expect(linhas(await comoSessao(db, ana, ALTERA_PAPEL('admin'), [EMAIL_ANA]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, REMOVE, [EMAIL_BIA]))).toEqual([])
    expect(await retratoDaLista()).toEqual(LISTA_SEMEADA)
    // (2) Sem where e sem returning: só a política de escrita decide (com where ou returning, a de leitura, só do
    // admin, também entra e esconderia uma política de escrita afrouxada).
    expect(linhas(await comoSessao(db, ana, `update public.membros_permitidos set papel = 'apresentadora'`))).toEqual([])
    expect(linhas(await comoSessao(db, ana, 'delete from public.membros_permitidos'))).toEqual([])
    expect(await retratoDaLista()).toEqual(LISTA_SEMEADA)
  })

  test('e1-admin-nao-altera-a-si-mesmo', async () => {
    // O e-mail da sessão como semeado e em maiúsculas (a comparação é a de papel_atual(): minúsculas).
    for (const emailDaSessao of [EMAIL_ADM, 'Adm@Revocast.TEST']) {
      const sessao = membroGoogle(emailDaSessao, UID_ADM)
      expect([emailDaSessao, linhas(await comoSessao(db, sessao, ALTERA_PAPEL('equipe'), [EMAIL_ADM]))]).toEqual([emailDaSessao, []])
      expect([emailDaSessao, linhas(await comoSessao(db, sessao, REMOVE, [EMAIL_ADM]))]).toEqual([emailDaSessao, []])
      expect([emailDaSessao, await papel(sessao)]).toEqual([emailDaSessao, 'admin'])
      expect(await retratoDaLista()).toEqual(LISTA_SEMEADA)
    }
    // Nem trocando o e-mail de outra linha pelo próprio: o with check recusa antes da chave primária.
    expect(erro(await comoSessao(db, adm, 'update public.membros_permitidos set email = $1 where email = $2', [EMAIL_ADM, EMAIL_ANA])).message).toBe(
      violaRls('membros_permitidos'),
    )
    // Controle: o mesmo admin altera a linha de outra pessoa.
    expect(linhas(await comoSessao(db, adm, ALTERA_PAPEL('apresentadora'), [EMAIL_ANA]))).toEqual([{ email: EMAIL_ANA }])
  })

  test('e1-admin-remove-outro-admin', async () => {
    await db.query(`insert into public.membros_permitidos (email, papel) values ($1, 'admin')`, [EMAIL_ADM2])
    await cadastrarUsuario(db, { uid: UID_ADM2, email: EMAIL_ADM2, anonimo: false, provedor: 'google', confirmado: true })
    expect(await papel(adm2)).toBe('admin') // controle
    expect(linhas(await comoSessao(db, adm, ALTERA_PAPEL('equipe'), [EMAIL_ADM2]))).toEqual([{ email: EMAIL_ADM2 }])
    expect(await papel(adm2)).toBe('equipe')
    expect(linhas(await comoSessao(db, adm, REMOVE, [EMAIL_ADM2]))).toEqual([{ email: EMAIL_ADM2 }])
    expect(await papel(adm2)).toBeNull()
  })

  test('e1-sempre-sobra-um-admin', async () => {
    linhas(await comoSessao(db, adm, 'delete from public.membros_permitidos'))
    expect(await retratoDaLista()).toEqual([{ email: EMAIL_ADM, papel: 'admin' }])
    expect(await papel(adm)).toBe('admin')
  })
})

// E2 (PLA-003, Tarefa 3): o que a Biblioteca e a preparação pedem do banco. Mesmo banco e mesmas transações do arquivo.
// Um envio é simulado como o servidor do Storage faz: o comando roda como a sessão (papel authenticated com as
// claims) e grava em storage.objects com owner_id = auth.uid(). Um delete imita o servidor também no parâmetro
// storage.allow_delete_query (opção deleteDoStorage de comoSessao; sem ela, o gatilho protect_objects_delete da
// simulação recusa com 42501). Bucket e políticas: migração biblioteca_storage (decisões D3 a D5).
describe('E2 — Biblioteca e preparação', () => {
  const UUID_A = '0b6e2b8a-3c1d-4f2a-9e5b-1a2b3c4d5e6f'
  const UUID_B = '1c7f3c9b-4d2e-4a3b-8f6c-2b3c4d5e6f70'
  const UID_SOLTA = '00000000-0000-4000-8000-00000000b009'
  const solta = sessaoAnonima(UID_SOLTA)
  const ENVIA = `insert into storage.objects (bucket_id, name, owner_id) values ($1, $2, auth.uid()::text)`
  /** As 9 sessões da matriz, com o nome que aparece na mensagem do teste. */
  const SESSOES: [string, Claims | null][] = [
    ['anon', null], ['ana', ana], ['bia', bia], ['adm', adm], ['estranho', estranho],
    ['camera', camera], ['palco', palco], ['obs_camera', obsCamera], ['solta', solta],
  ]
  /** Cadastra o estranho (Google fora da lista) e a sessão anônima sem dispositivo. */
  async function cadastrarSessoesExtras(): Promise<void> {
    await cadastrarEstranho()
    await cadastrarUsuario(db, { uid: UID_SOLTA, email: null, anonimo: true, provedor: null, confirmado: false })
  }
  /** Cria, como superusuário, o bucket `outro` (fora do app), privado e sem limites. */
  async function criarBucketOutro(): Promise<void> {
    await db.query(`insert into storage.buckets (id, name) values ('outro', 'outro')`)
  }
  /** Bucket e nome de todos os objetos, lidos como superusuário. */
  async function retratoDoStorage(): Promise<{ bucket_id: string; name: string }[]> {
    return (await db.query<{ bucket_id: string; name: string }>('select bucket_id, name from storage.objects order by bucket_id, name')).rows
  }
  /** Semeia, como superusuário, 2 objetos no `midias` (um som, uma imagem) e 1 no `outro`. */
  async function semearObjetos(): Promise<void> {
    await criarBucketOutro()
    await db.query(
      `insert into storage.objects (bucket_id, name) values ('midias', $1), ('midias', $2), ('outro', $1)`,
      [`som/${UUID_A}.mp3`, `imagem/${UUID_B}.png`],
    )
  }
  const OBJETOS_SEMEADOS = [
    { bucket_id: 'midias', name: `imagem/${UUID_B}.png` },
    { bucket_id: 'midias', name: `som/${UUID_A}.mp3` },
    { bucket_id: 'outro', name: `som/${UUID_A}.mp3` },
  ]
  const codigo = (e: Error) => (e as Error & { code?: string }).code

  test('e2-bucket-privado-com-limites', async () => {
    const r = await db.query<{ public: boolean; file_size_limit: number | bigint; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'midias'`,
    )
    expect(r.rows).toHaveLength(1)
    const [b] = r.rows
    expect(b.public).toBe(false)
    expect(Number(b.file_size_limit)).toBe(52428800)
    // Exatamente os 8 tipos da D4, sem image/svg+xml (carrega script).
    expect([...b.allowed_mime_types].sort()).toEqual(
      ['audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'image/gif', 'image/jpeg', 'image/png', 'image/webp'],
    )
    expect(b.allowed_mime_types).not.toContain('image/svg+xml')
  })

  test('e2-bucket-criado-antes-fica-privado', async () => {
    // O ramo on conflict da migração: um bucket midias criado antes à mão (aqui, estragado pelo dono das migrações)
    // volta a privado, com o limite e os 8 tipos, quando o insert da migração roda de novo. O trecho é lido do próprio
    // arquivo (do insert até o fim do on conflict), para não duplicar o texto e falhar se ele mudar.
    const migracao = MIGRACOES.find((m) => m.arquivo.endsWith('_biblioteca_storage.sql'))
    expect(migracao, 'migração biblioteca_storage').toBeDefined()
    const FIM = 'excluded.allowed_mime_types;'
    const ini = migracao!.sql.indexOf('insert into storage.buckets')
    const fim = migracao!.sql.indexOf(FIM)
    expect([ini >= 0, fim > ini]).toEqual([true, true])
    const trecho = migracao!.sql.slice(ini, fim + FIM.length)
    const bucket = async () =>
      (await db.query<{ public: boolean; file_size_limit: number | bigint; allowed_mime_types: string[] }>(
        `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'midias'`,
      )).rows.map((b) => ({ ...b, file_size_limit: Number(b.file_size_limit), allowed_mime_types: [...b.allowed_mime_types].sort() }))
    const comoDono = async (sql: string) => {
      await db.exec(`set local role ${DONO_MIGRACAO}`)
      try {
        await db.exec(sql)
      } finally {
        await db.exec('reset role')
      }
    }
    await comoDono(`update storage.buckets set public = true, file_size_limit = 999999999,
      allowed_mime_types = array['image/svg+xml', 'image/png'] where id = 'midias'`)
    expect(await bucket()).toEqual([{ public: true, file_size_limit: 999999999, allowed_mime_types: ['image/png', 'image/svg+xml'] }]) // controle
    await comoDono(trecho)
    expect(await bucket()).toEqual([{
      public: false,
      file_size_limit: 52428800,
      allowed_mime_types: ['audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'image/gif', 'image/jpeg', 'image/png', 'image/webp'],
    }])
  })

  test('e2-storage-quem-envia', async () => {
    await cadastrarSessoesExtras()
    const nome = `som/${UUID_A}.mp3`
    for (const [rotulo, sessao] of SESSOES) {
      const r = await comoSessao(db, sessao, ENVIA, ['midias', nome])
      if (rotulo === 'ana' || rotulo === 'adm') {
        expect(linhas(r), rotulo).toEqual([])
      } else {
        // anon também cai na RLS, e não no privilégio: no Supabase anon e authenticated têm select, insert, update
        // e delete em storage.* (supabase/storage, migrations/tenant/0002-storage-schema.sql, "alter default
        // privileges in schema storage grant all on tables", menos o que a 0073 tira; simulacao-supabase.sql) e
        // as políticas são todas "to authenticated".
        expect(erro(r).message, rotulo).toBe(violaRls('objects'))
      }
    }
    // Só os 2 envios aceitos ficaram, cada um com o dono da sessão.
    const r = await db.query('select bucket_id, name, owner_id from storage.objects order by owner_id')
    expect(r.rows).toEqual([
      { bucket_id: 'midias', name: nome, owner_id: UID_ANA },
      { bucket_id: 'midias', name: nome, owner_id: UID_ADM },
    ])
  })

  test('e2-storage-quem-le', async () => {
    await cadastrarSessoesExtras()
    await semearObjetos()
    const DO_MIDIAS = [{ name: `imagem/${UUID_B}.png` }, { name: `som/${UUID_A}.mp3` }]
    for (const [rotulo, sessao] of SESSOES) {
      const lidos = linhas(await comoSessao<{ name: string }>(db, sessao, 'select name from storage.objects order by name'))
      // ana, adm (prévia na Biblioteca) e palco (toca os sons e mostra as imagens): os 2 do midias, nunca o do outro.
      expect(lidos, rotulo).toEqual(['ana', 'adm', 'palco'].includes(rotulo) ? DO_MIDIAS : [])
    }
  })

  test('e2-storage-quem-apaga', async () => {
    await cadastrarSessoesExtras()
    await semearObjetos()
    // Controle do gatilho: sem o parâmetro que o servidor do Storage liga, até a equipe recebe 42501.
    const semParametro = erro(await comoSessao(db, ana, 'delete from storage.objects'))
    expect(codigo(semParametro)).toBe('42501')
    expect(await retratoDoStorage()).toEqual(OBJETOS_SEMEADOS)
    for (const [rotulo, sessao] of SESSOES) {
      await db.exec('savepoint caso')
      expect(linhas(await comoSessao(db, sessao, 'delete from storage.objects', [], { deleteDoStorage: true })), rotulo).toEqual([])
      // ana e adm: o midias esvazia e o outro fica; os demais: nada muda.
      expect(await retratoDoStorage(), rotulo).toEqual(
        rotulo === 'ana' || rotulo === 'adm' ? [{ bucket_id: 'outro', name: `som/${UUID_A}.mp3` }] : OBJETOS_SEMEADOS,
      )
      await db.exec('rollback to savepoint caso')
      await db.exec('release savepoint caso')
    }
  })

  test('e2-sem-update', async () => {
    await semearObjetos()
    expect(linhas(await comoSessao(db, ana, `update storage.objects set name = $1`, [`som/${UUID_B}.mp3`]))).toEqual([])
    expect(await retratoDoStorage()).toEqual(OBJETOS_SEMEADOS)
  })

  test.each([
    `som/../x.mp3`,
    `som/a/${UUID_A}.mp3`,
    `som\\${UUID_A}.mp3`,
    `som/${UUID_A}.png`,
    `imagem/${UUID_A}.mp3`,
    `outro/${UUID_A}.mp3`,
    `som/${UUID_A.toUpperCase()}.mp3`,
    `som/${UUID_A}.mp3.html`,
    `som/${UUID_A}`,
    `som/x.mp3`,
    `imagem/${UUID_A}.svg`,
  ])('e2-nome-fora-do-formato: %s', async (nome) => {
    expect(erro(await comoSessao(db, ana, ENVIA, ['midias', nome])).message).toBe(violaRls('objects'))
    // Controles: os dois formatos que o app gera passam com a mesma sessão.
    expect(linhas(await comoSessao(db, ana, ENVIA, ['midias', `imagem/${UUID_A}.png`]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, ENVIA, ['midias', `som/${UUID_A}.m4a`]))).toEqual([])
  })

  test('e2-outro-bucket-nao-recebe', async () => {
    await criarBucketOutro()
    expect(erro(await comoSessao(db, ana, ENVIA, ['outro', `som/${UUID_A}.mp3`])).message).toBe(violaRls('objects'))
    expect(linhas(await comoSessao(db, ana, ENVIA, ['midias', `som/${UUID_A}.mp3`]))).toEqual([]) // controle
  })

  test('e2-som-em-gesto-nao-sai', async () => {
    const [midia] = linhas(await comoSessao<{ id: string }>(db, ana,
      `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('som', 'aplauso.mp3', $1, 'audio/mpeg', 1000) returning id`,
      [`som/${UUID_A}.mp3`]))
    const [som] = linhas(await comoSessao<{ id: string }>(db, ana,
      `insert into public.sons (midia_id, rotulo) values ($1, 'aplauso') returning id`, [midia.id]))
    expect(linhas(await comoSessao(db, ana,
      `update public.mapa_gestos set acao = 'som', som_id = $1 where gesto = 'Thumb_Up' returning gesto`, [som.id]))).toEqual([{ gesto: 'Thumb_Up' }])
    const APAGA = 'delete from public.midias where id = $1 returning id'
    const e = erro(await comoSessao(db, ana, APAGA, [midia.id]))
    expect(codigo(e)).toBe('23503')
    expect(e.message).toContain('mapa_gestos')
    expect((await db.query('select id from public.midias where id = $1', [midia.id])).rows).toEqual([{ id: midia.id }])
    // Com o gesto de volta a nenhuma, a mídia sai, e o som vai junto (cascata).
    linhas(await comoSessao(db, ana, `update public.mapa_gestos set acao = 'nenhuma', som_id = null where gesto = 'Thumb_Up' returning gesto`))
    expect(linhas(await comoSessao(db, ana, APAGA, [midia.id]))).toEqual([{ id: midia.id }])
    expect((await db.query('select id from public.midias where id = $1', [midia.id])).rows).toEqual([])
    expect((await db.query('select id from public.sons where id = $1', [som.id])).rows).toEqual([])
  })

  test('e2-imagem-em-aviso-vira-nulo', async () => {
    const [midia] = linhas(await comoSessao<{ id: string }>(db, ana,
      `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('imagem', 'foto.png', $1, 'image/png', 10) returning id`,
      [`imagem/${UUID_A}.png`]))
    expect(linhas(await comoSessao(db, ana, 'update public.avisos set imagem_midia_id = $1 where id = $2 returning id', [midia.id, ID_AVISO])))
      .toEqual([{ id: ID_AVISO }])
    expect(linhas(await comoSessao(db, ana, 'delete from public.midias where id = $1 returning id', [midia.id]))).toEqual([{ id: midia.id }])
    expect((await db.query('select id, imagem_midia_id from public.avisos where id = $1', [ID_AVISO])).rows).toEqual([
      { id: ID_AVISO, imagem_midia_id: null },
    ])
  })

  test('e2-cena-em-gesto-nao-sai', async () => {
    expect(linhas(await comoSessao(db, ana,
      `update public.mapa_gestos set acao = 'cena', cena_id = $1 where gesto = 'Victory' returning gesto`, [ID_CENA]))).toEqual([{ gesto: 'Victory' }])
    const e = erro(await comoSessao(db, ana, 'delete from public.cenas where id = $1 returning id', [ID_CENA]))
    expect(codigo(e)).toBe('23503')
    expect(e.message).toContain('mapa_gestos')
    expect((await db.query('select id from public.cenas where id = $1', [ID_CENA])).rows).toEqual([{ id: ID_CENA }])
  })

  test('e2-episodio-sem-estado', async () => {
    // Documenta que a E2 não mexe em estado nem em gestos_ligados (D2): o update do adaptador manda só título e data.
    expect(linhas(await comoSessao(db, ana,
      `update public.episodios set titulo = 'Novo', data = '2026-12-01' where id = $1 returning estado, gestos_ligados`, [ID_EPISODIO])))
      .toEqual([{ estado: 'rascunho', gestos_ligados: false }])
  })
})

// PLA-004, Tarefa 2 (D6; revisão do plano, I6 e N6): a simulação do Realtime. comoCanal segue o caminho principal do
// servidor do Realtime (lib/realtime/tenants/authorization.ex, @authorize_query): chama realtime.authorize(...), que
// insere a sonda como o papel da conexão, troca para o papel da sessão com as claims e o tópico e lê de volta (receber) ou
// tenta inserir (enviar) em realtime.messages, sob a RLS. Sem política nenhuma, nada passa; com uma política de teste, só
// o que ela permite. Este é o teste que a sabotagem "tirar a RLS de realtime.messages da simulação" derruba nesta tarefa.
describe('Simulação do Realtime (E3, Tarefa 2)', () => {
  /** Cria, como superusuário e dentro da transação do teste (desfeita no fim), uma política de teste em realtime.messages. */
  const politica = (sql: string) => db.exec(`create policy teste_${Math.random().toString(36).slice(2, 8)} on realtime.messages ${sql}`)

  test('simulacao-realtime-respeita-rls', async () => {
    // Sem política nenhuma em realtime.messages: a RLS nega receber e enviar, em qualquer extensão.
    for (const ext of ['broadcast', 'presence'] as const) {
      expect(await comoCanal(db, ana, 'x', ext, 'receber'), `receber ${ext}`).toBe(false)
    }
    for (const ext of ['broadcast', 'presence', 'persistence'] as const) {
      expect(await comoCanal(db, ana, 'x', ext, 'enviar'), `enviar ${ext}`).toBe(false)
    }

    // Política de receber só no tópico x: receber em x, não em y, e enviar continua negado.
    await politica(`for select to authenticated using (realtime.topic() = 'x')`)
    expect(await comoCanal(db, ana, 'x', 'broadcast', 'receber')).toBe(true)
    expect(await comoCanal(db, ana, 'x', 'presence', 'receber')).toBe(true)
    expect(await comoCanal(db, ana, 'y', 'broadcast', 'receber')).toBe(false)
    for (const ext of ['broadcast', 'presence', 'persistence'] as const) {
      expect(await comoCanal(db, ana, 'x', ext, 'enviar'), `enviar ${ext} com só a política de receber`).toBe(false)
    }
    // A política de teste não vale para anon (to authenticated).
    expect(await comoCanal(db, null, 'x', 'broadcast', 'receber')).toBe(false)

    // Política de enviar só persistence em x: a coluna extension chega à política como a extensão pedida.
    await politica(`for insert to authenticated with check (realtime.topic() = 'x' and extension = 'persistence')`)
    expect(await comoCanal(db, ana, 'x', 'persistence', 'enviar')).toBe(true)
    expect(await comoCanal(db, ana, 'y', 'persistence', 'enviar')).toBe(false)
    expect(await comoCanal(db, ana, 'x', 'broadcast', 'enviar')).toBe(false)
    expect(await comoCanal(db, ana, 'x', 'presence', 'enviar')).toBe(false)

    // As claims e o sub chegam à política (request.jwt.claims, como o servidor define): só a ana recebe em z.
    await politica(`for select to authenticated using (realtime.topic() = 'z' and auth.uid() = '${UID_ANA}'::uuid)`)
    expect(await comoCanal(db, ana, 'z', 'broadcast', 'receber')).toBe(true)
    expect(await comoCanal(db, bia, 'z', 'broadcast', 'receber')).toBe(false)

    // Nada fica gravado: as sondas são desfeitas dentro de realtime.authorize, e comoCanal desfaz o próprio savepoint.
    expect((await db.query('select count(*)::int as n from realtime.messages')).rows).toEqual([{ n: 0 }])
    expect((await db.query("select current_user as u, coalesce(current_setting('realtime.topic', true), '') as t")).rows).toEqual([{ u: 'postgres', t: '' }])
  })

  test('comoCanal: o servidor não confere leitura de persistence (só broadcast e presence)', async () => {
    await expect(comoCanal(db, ana, 'x', 'persistence', 'receber')).rejects.toThrow('persistence')
  })
})

// E3 (PLA-004, Tarefa 3): pareamento (D2), dispositivos e revogação (D4, D5), canais (D6) e estado do episódio só por
// função (D7), sobre a migração ao_vivo_e_pareamento. Mesmo banco e mesmas transações do arquivo. Toda sessão anônima
// nova de pareamento é cadastrada no próprio teste (cadastrarUsuario anônimo), como o login anônimo do app faria. Os
// canais passam por comoCanal (realtime.authorize, como o servidor do Realtime), com as duas políticas de
// realtime.messages chamando public.pode_usar_canal.
describe('E3 — pareamento, ao vivo e canais', () => {
  const UID_SOLTA = '00000000-0000-4000-8000-00000000b009'
  const UID_SESSAO_REVOGADA = '00000000-0000-4000-8000-00000000b00a'
  const ID_REVOGADO = '00000000-0000-4000-8000-00000000d004'
  const ID_OUTRO = '00000000-0000-4000-8000-00000000c104'
  const ID_AO_VIVO = '00000000-0000-4000-8000-00000000c105'
  const ID_ENCERRADO = '00000000-0000-4000-8000-00000000c106'
  const solta = sessaoAnonima(UID_SOLTA)
  const revogado = sessaoAnonima(UID_SESSAO_REVOGADA)
  /** As 9 sessões da E2 e a de um obs_palco revogado (sessão própria, para caber numa linha das tabelas). */
  const SESSOES: [string, Claims | null][] = [
    ['anon', null], ['ana', ana], ['bia', bia], ['adm', adm], ['estranho', estranho],
    ['camera', camera], ['palco', palco], ['obs_camera', obsCamera], ['solta', solta], ['revogado', revogado],
  ]
  const sessao = (nome: string) => SESSOES.find(([n]) => n === nome)![1]

  /** Cadastra o estranho, a sessão anônima sem dispositivo e o obs_palco revogado com a sua sessão. */
  async function cadastrarSessoesExtras(): Promise<void> {
    await cadastrarEstranho()
    await cadastrarUsuario(db, { uid: UID_SOLTA, email: null, anonimo: true, provedor: null, confirmado: false })
    await cadastrarUsuario(db, { uid: UID_SESSAO_REVOGADA, email: null, anonimo: true, provedor: null, confirmado: false })
    await db.query(
      `insert into public.dispositivos (id, tipo, rotulo, usuario_anonimo_id, pareado_em, revogado_em) values ($1, 'obs_palco', 'PC revogado', $2, now(), now())`,
      [ID_REVOGADO, UID_SESSAO_REVOGADA],
    )
  }

  let contadorDeAnonimas = 0
  /** Sessão anônima nova (o login anônimo que a rota de dispositivo faz antes de parear). */
  async function novaAnonima(): Promise<Claims> {
    contadorDeAnonimas += 1
    const uid = `00000000-0000-4000-8000-0000${contadorDeAnonimas.toString(16).padStart(8, '0')}`
    await cadastrarUsuario(db, { uid, email: null, anonimo: true, provedor: null, confirmado: false })
    return sessaoAnonima(uid)
  }

  type CodigoCriado = { dispositivo: string; codigo: string; expira: string | Date }
  const CRIA = 'select * from public.criar_codigo_pareamento($1, $2, $3, $4)'
  /** Código criado pela sessão (por padrão, a ana) para um dispositivo novo ou existente. */
  async function criarCodigo(
    tipo: string, rotulo: string | null, dispositivo: string | null = null, cameraId: string | null = null, quem: Claims = ana,
  ): Promise<CodigoCriado> {
    const [l] = linhas(await comoSessao<CodigoCriado>(db, quem, CRIA, [tipo, rotulo, dispositivo, cameraId]))
    return l
  }
  type Pareamento = { resultado: string; dispositivo: string | null; nome: string | null }
  const PAREIA = 'select * from public.parear_dispositivo($1, $2)'
  async function parear(quem: Claims | null, codigo: string | null, tipo: string | null): Promise<Pareamento> {
    const r = linhas(await comoSessao<Pareamento>(db, quem, PAREIA, [codigo, tipo]))
    expect(r).toHaveLength(1)
    return r[0]
  }
  /** Dispositivo da sessão por dispositivo_atual(). */
  async function dispositivoDe(quem: Claims): Promise<string[]> {
    return linhas(await comoSessao<{ id: string }>(db, quem, 'select id from public.dispositivo_atual()')).map((l) => l.id)
  }
  async function usadoEm(dispositivo: string): Promise<(string | Date | null)[]> {
    return (await db.query<{ usado_em: string | Date | null }>('select usado_em from public.codigos_pareamento where dispositivo_id = $1', [dispositivo])).rows.map((l) => l.usado_em)
  }
  async function tentativasDe(uid: string): Promise<number> {
    return (await db.query<{ n: number }>('select count(*)::int as n from public.tentativas_pareamento where usuario_id = $1', [uid])).rows[0].n
  }
  /** Mídia semeada como superusuário (o que o palco pareado passa a ler). */
  async function semearMidia(): Promise<string> {
    return (await db.query<{ id: string }>(
      `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('som', 'aplauso', 'sons/aplauso.mp3', 'audio/mpeg', 1000) returning id`,
    )).rows[0].id
  }
  const definirTeste = (id: string | null) => db.query('update public.estudio_estado set episodio_teste_id = $1', [id])
  /** Texto de 43 caracteres na forma do código que nenhum código gerado tem (para tentativas erradas). */
  const codigoErrado = (n: number) => `errado${'x'.repeat(35)}${n.toString().padStart(2, '0')}`
  const SHA256_HEX = async (texto: string) =>
    [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)))].map((b) => b.toString(16).padStart(2, '0')).join('')

  // ----- pareamento (D2) -----

  test('e3-codigo-so-equipe', async () => {
    await cadastrarSessoesExtras()
    for (const [nome, s] of SESSOES) {
      const r = await comoSessao<CodigoCriado>(db, s, CRIA, ['camera', 'PC', null, null])
      if (nome === 'ana' || nome === 'adm') {
        const l = linhas(r)
        expect([nome, l.length, FORMA_DO_CODIGO.test(l[0].codigo)]).toEqual([nome, 1, true])
      } else if (nome === 'anon') {
        expect(erro(r).message).toBe('permission denied for function criar_codigo_pareamento')
      } else {
        expect([nome, codigoDoErro(erro(r))]).toEqual([nome, '42501'])
      }
    }
    // Só as duas chamadas aceitas criaram dispositivo (as recusadas não deixam rastro).
    expect((await db.query<{ n: number }>(`select count(*)::int as n from public.dispositivos where rotulo = 'PC'`)).rows[0].n).toBe(2)
  })

  test('e3-codigo-so-hash', async () => {
    const { dispositivo, codigo } = await criarCodigo('camera', 'PC do hash')
    const conta = async (sql: string, params: unknown[]) => (await db.query<{ n: number }>(sql, params)).rows[0].n
    expect(await conta('select count(*)::int as n from public.codigos_pareamento where codigo_hash = $1', [codigo])).toBe(0)
    expect(await conta(`select count(*)::int as n from public.codigos_pareamento where codigo_hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [codigo])).toBe(1)
    // O hash conferido também por fora do Postgres (Web Crypto), para não depender só da mesma expressão da função.
    expect(await conta('select count(*)::int as n from public.codigos_pareamento where dispositivo_id = $1 and codigo_hash = $2', [dispositivo, await SHA256_HEX(codigo)])).toBe(1)
    // Nenhuma coluna de nenhuma linha guarda o código (nem dentro de outro texto).
    expect(await conta('select count(*)::int as n from public.codigos_pareamento c where position($1 in c::text) > 0', [codigo])).toBe(0)
    expect(await conta('select count(*)::int as n from public.dispositivos d where position($1 in d::text) > 0', [codigo])).toBe(0)
  })

  test('e3-codigo-aleatorio', async () => {
    const { dispositivo } = await criarCodigo('camera', 'PC aleatório')
    const codigos: string[] = []
    for (let i = 0; i < 50; i += 1) codigos.push((await criarCodigo('camera', null, dispositivo)).codigo)
    expect(new Set(codigos).size).toBe(50)
    expect(codigos.every((c) => c.length === 43 && FORMA_DO_CODIGO.test(c))).toBe(true)
    // Um código novo do mesmo dispositivo apaga o pendente anterior: sobra só o último.
    expect(await usadoEm(dispositivo)).toEqual([null])
  })

  test('e3-codigo-obs-camera-exige-camera', async () => {
    expect(codigoDoErro(erro(await comoSessao(db, ana, CRIA, ['obs_camera', 'PC câmera', null, null])))).toBe('22023')
    expect(codigoDoErro(erro(await comoSessao(db, ana, CRIA, ['obs_camera', 'PC câmera', null, ID_PALCO])))).toBe('22023')
    // VER-050: no máximo um obs_camera não revogado (índice dispositivos_um_obs_camera_ativo); o semeado sai antes.
    await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_OBS_CAMERA])
    const { dispositivo } = await criarCodigo('obs_camera', 'PC câmera', null, ID_CAMERA)
    expect((await db.query('select tipo, camera_id, criado_por from public.dispositivos where id = $1', [dispositivo])).rows).toEqual([
      { tipo: 'obs_camera', camera_id: ID_CAMERA, criado_por: UID_ANA },
    ])
    // Nos outros tipos a câmera indicada é ignorada (dispositivos_camera_so_obs_camera).
    const cameraNova = await criarCodigo('camera', 'Celular novo', null, ID_CAMERA)
    expect((await db.query('select camera_id from public.dispositivos where id = $1', [cameraNova.dispositivo])).rows).toEqual([{ camera_id: null }])
  })

  test('e3-codigo-parametros-invalidos', async () => {
    // Rótulo (1 a 60 caracteres depois de tirar os espaços das pontas), tipo e dispositivo existente do mesmo tipo.
    const antes = await contar('dispositivos')
    const casos: [string, unknown[]][] = [
      ['rótulo vazio', ['obs_palco', '', null, null]],
      ['rótulo só de espaços', ['obs_palco', '   ', null, null]],
      ['rótulo nulo', ['obs_palco', null, null, null]],
      ['rótulo de 61', ['obs_palco', 'x'.repeat(61), null, null]],
      ['tipo nulo', [null, 'PC', null, null]],
      ['dispositivo de outro tipo', ['camera', null, ID_PALCO, null]],
      ['dispositivo inexistente', ['obs_palco', null, ID_OUTRO, null]],
    ]
    for (const [caso, params] of casos) expect([caso, codigoDoErro(erro(await comoSessao(db, ana, CRIA, params)))]).toEqual([caso, '22023'])
    expect(await contar('dispositivos')).toBe(antes)
    expect(await contar('codigos_pareamento')).toBe(0)
    // Controles: 60 caracteres (com espaços nas pontas, tirados) e o dispositivo existente do mesmo tipo.
    const longo = await criarCodigo('camera', `  ${'y'.repeat(60)}  `)
    expect((await db.query('select rotulo from public.dispositivos where id = $1', [longo.dispositivo])).rows).toEqual([{ rotulo: 'y'.repeat(60) }])
    expect((await criarCodigo('obs_palco', null, ID_PALCO)).dispositivo).toBe(ID_PALCO)
  })

  test('e3-codigo-novo-invalida-pendente', async () => {
    const primeiro = await criarCodigo('camera', 'PC trocado')
    const segundo = await criarCodigo('camera', null, primeiro.dispositivo)
    expect(segundo.dispositivo).toBe(primeiro.dispositivo)
    const s = await novaAnonima()
    expect((await parear(s, primeiro.codigo, 'camera')).resultado).toBe('invalido')
    expect(await parear(s, segundo.codigo, 'camera')).toEqual({ resultado: 'pareado', dispositivo: primeiro.dispositivo, nome: 'PC trocado' })
  })

  test('e3-parear-so-anonima', async () => {
    const { codigo, dispositivo } = await criarCodigo('camera', 'PC membro')
    for (const s of [ana, bia, adm]) expect(codigoDoErro(erro(await comoSessao(db, s, PAREIA, [codigo, 'camera'])))).toBe('42501')
    expect(erro(await comoSessao(db, null, PAREIA, [codigo, 'camera'])).message).toBe('permission denied for function parear_dispositivo')
    // Sem a claim is_anonymous, a sessão não conta como anônima (falha fechada).
    const s = await novaAnonima()
    const { is_anonymous: _a, ...semClaim } = s
    expect(codigoDoErro(erro(await comoSessao(db, semClaim as Claims, PAREIA, [codigo, 'camera'])))).toBe('42501')
    expect(await usadoEm(dispositivo)).toEqual([null])
    expect((await parear(s, codigo, 'camera')).resultado).toBe('pareado') // controle
  })

  test('e3-parear-ok', async () => {
    const midia = await semearMidia()
    // Um palco ativo só (VER-047, índice dispositivos_um_palco_ativo): o semeado é revogado antes de criar um palco novo.
    await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_PALCO])
    const { codigo, dispositivo } = await criarCodigo('obs_palco', 'PC novo')
    const s = await novaAnonima()
    expect(await ids(s, 'midias')).toEqual([]) // controle: antes de parear, nada
    expect(await parear(s, codigo, 'obs_palco')).toEqual({ resultado: 'pareado', dispositivo, nome: 'PC novo' })
    expect(await dispositivoDe(s)).toEqual([dispositivo])
    const [usado] = await usadoEm(dispositivo)
    expect(usado).not.toBeNull()
    const d = await db.query<{ usuario_anonimo_id: string; pareado: boolean; revogado_em: null }>(
      'select usuario_anonimo_id, pareado_em is not null as pareado, revogado_em from public.dispositivos where id = $1', [dispositivo])
    expect(d.rows).toEqual([{ usuario_anonimo_id: s.sub, pareado: true, revogado_em: null }])
    expect(await ids(s, 'midias')).toEqual([midia])
    expect(await tentativasDe(s.sub)).toBe(0)
  })

  test('e3-codigo-uso-unico', async () => {
    const { codigo, dispositivo } = await criarCodigo('camera', 'PC único')
    const s1 = await novaAnonima()
    const s2 = await novaAnonima()
    expect((await parear(s1, codigo, 'camera')).resultado).toBe('pareado')
    expect(await parear(s2, codigo, 'camera')).toEqual({ resultado: 'invalido', dispositivo: null, nome: null })
    expect(await dispositivoDe(s2)).toEqual([])
    expect(await dispositivoDe(s1)).toEqual([dispositivo]) // o dono continua o mesmo
    expect(await tentativasDe(s2.sub)).toBe(1)
  })

  test('e3-codigo-uso-unico-trava-a-linha', async () => {
    // O PGlite tem uma conexão só e não reproduz duas chamadas simultâneas. A garantia vem do texto da função: o select do
    // código termina em FOR UPDATE OF c, e em READ COMMITTED a segunda chamada espera o bloqueio e o Postgres reavalia
    // usado_em is null na versão nova da linha (já usada), devolvendo invalido. Este teste prende a trava no texto.
    const r = await db.query<{ d: string }>(
      `select pg_get_functiondef('public.parear_dispositivo(text, public.tipo_dispositivo)'::regprocedure) as d`)
    const normalizado = r.rows[0].d.replace(/\s+/g, ' ').toLowerCase()
    expect(normalizado).toMatch(/and c\.usado_em is null and c\.expira_em > now\(\) for update of c;/)
  })

  test('e3-codigo-expirado', async () => {
    const { codigo, dispositivo } = await criarCodigo('camera', 'PC expirado')
    await db.query(`update public.codigos_pareamento set expira_em = now() - interval '1 second' where dispositivo_id = $1`, [dispositivo])
    const s = await novaAnonima()
    expect((await parear(s, codigo, 'camera')).resultado).toBe('invalido')
    expect(await usadoEm(dispositivo)).toEqual([null])
    expect(await dispositivoDe(s)).toEqual([])
    // Controle: o mesmo código, de volta à validade, pareia.
    await db.query(`update public.codigos_pareamento set expira_em = now() + interval '1 minute' where dispositivo_id = $1`, [dispositivo])
    expect((await parear(s, codigo, 'camera')).resultado).toBe('pareado')
  })

  test('e3-codigo-vale-2-minutos', async () => {
    const { dispositivo, expira } = await criarCodigo('camera', 'PC validade')
    const r = await db.query<{ ok: boolean; expira_em: Date }>(
      `select expira_em = now() + interval '2 minutes' as ok, expira_em from public.codigos_pareamento where dispositivo_id = $1`,
      [dispositivo],
    )
    expect(r.rows.map((l) => l.ok)).toEqual([true])
    expect(new Date(expira).getTime()).toBe(r.rows[0].expira_em.getTime()) // a função devolve a validade gravada
  })

  test('e3-parear-tipo-errado', async () => {
    const { codigo, dispositivo } = await criarCodigo('camera', 'Celular do tipo')
    const s = await novaAnonima()
    for (const tipo of ['obs_palco', 'obs_camera', null]) {
      expect([tipo, await parear(s, codigo, tipo)]).toEqual([tipo, { resultado: 'tipo_errado', dispositivo: null, nome: null }])
    }
    expect(await usadoEm(dispositivo)).toEqual([null])
    expect(await tentativasDe(s.sub)).toBe(0)
    expect(await dispositivoDe(s)).toEqual([])
    expect((await parear(s, codigo, 'camera')).resultado).toBe('pareado')
  })

  test('e3-codigo-nulo-ou-fora-da-forma', async () => {
    const { codigo, dispositivo } = await criarCodigo('camera', 'PC forma')
    const s = await novaAnonima()
    for (const errado of [null, '', codigo.slice(0, 42), `${codigo}x`, ` ${codigo}`]) {
      expect([errado, (await parear(s, errado, 'camera')).resultado]).toEqual([errado, 'invalido'])
    }
    expect(await tentativasDe(s.sub)).toBe(5)
    expect(await usadoEm(dispositivo)).toEqual([null])
  })

  test('e3-limite-de-tentativas', async () => {
    const s = await novaAnonima()
    for (let i = 0; i < 5; i += 1) expect((await parear(s, codigoErrado(i), 'camera')).resultado).toBe('invalido')
    expect(await tentativasDe(s.sub)).toBe(5)
    const { codigo, dispositivo } = await criarCodigo('camera', 'PC limite')
    expect(await parear(s, codigo, 'camera')).toEqual({ resultado: 'limite', dispositivo: null, nome: null })
    expect(await usadoEm(dispositivo)).toEqual([null]) // o válido continua sem uso
    expect(await tentativasDe(s.sub)).toBe(5) // a resposta limite não grava tentativa
    expect(await dispositivoDe(s)).toEqual([])
    const outra = await novaAnonima()
    expect((await parear(outra, codigo, 'camera')).resultado).toBe('pareado')
    // Limite inferior da janela: com as 5 falhas de 9 min atrás, a sessão continua em limite (a janela é de 10 min, não menos).
    await db.query(`update public.tentativas_pareamento set criado_em = criado_em - interval '9 minutes' where usuario_id = $1`, [s.sub])
    const outroCodigo = await criarCodigo('camera', 'PC ainda no limite')
    expect((await parear(s, outroCodigo.codigo, 'camera')).resultado).toBe('limite')
    expect(await usadoEm(outroCodigo.dispositivo)).toEqual([null])
    // Depois de 10 min sem falha (11 min no total), a primeira sessão volta a tentar.
    await db.query(`update public.tentativas_pareamento set criado_em = criado_em - interval '2 minutes' where usuario_id = $1`, [s.sub])
    const novo = await criarCodigo('camera', 'PC depois do limite')
    expect((await parear(s, novo.codigo, 'camera')).resultado).toBe('pareado')
  })

  test('e3-tentativas-antigas-limpas', async () => {
    // Tentativas com mais de 1 dia somem na chamada seguinte de parear_dispositivo (de qualquer sessão).
    const s = await novaAnonima()
    expect((await parear(s, codigoErrado(1), 'obs_palco')).resultado).toBe('invalido')
    await db.query(`update public.tentativas_pareamento set criado_em = criado_em - interval '25 hours' where usuario_id = $1`, [s.sub])
    const outra = await novaAnonima()
    expect((await parear(outra, codigoErrado(2), 'obs_palco')).resultado).toBe('invalido')
    expect([await tentativasDe(s.sub), await tentativasDe(outra.sub)]).toEqual([0, 1])
  })

  test('e3-codigos-vencidos-limpos', async () => {
    // Códigos vencidos há mais de 1 dia somem na chamada seguinte de criar_codigo_pareamento (de qualquer dispositivo);
    // o vencido há menos de 1 dia fica (o usado, para a auditoria do pareamento recente).
    const velho = await criarCodigo('camera', 'PC velho')
    const recente = await criarCodigo('camera', 'PC recente')
    const s = await novaAnonima()
    expect((await parear(s, recente.codigo, 'camera')).resultado).toBe('pareado')
    await db.query(`update public.codigos_pareamento set expira_em = now() - interval '25 hours' where dispositivo_id = $1`, [velho.dispositivo])
    await db.query(`update public.codigos_pareamento set expira_em = now() - interval '23 hours' where dispositivo_id = $1`, [recente.dispositivo])
    await criarCodigo('camera', 'PC que dispara a limpeza')
    expect(await usadoEm(velho.dispositivo)).toEqual([])
    expect(await usadoEm(recente.dispositivo)).toHaveLength(1)
    expect((await usadoEm(recente.dispositivo))[0]).not.toBeNull()
  })

  test('e3-parear-de-novo-troca-sessao', async () => {
    await semearMidia()
    expect(await ids(palco, 'midias')).toHaveLength(1) // controle: o palco semeado lê
    const { codigo } = await criarCodigo('obs_palco', null, ID_PALCO)
    const s = await novaAnonima()
    expect(await parear(s, codigo, 'obs_palco')).toEqual({ resultado: 'pareado', dispositivo: ID_PALCO, nome: 'PC do estúdio (palco)' })
    expect(await dispositivoDe(palco)).toEqual([])
    expect(await ids(palco, 'midias')).toEqual([])
    expect(await dispositivoDe(s)).toEqual([ID_PALCO])
    const d = await db.query('select usuario_anonimo_id, revogado_em from public.dispositivos where id = $1', [ID_PALCO])
    expect(d.rows).toEqual([{ usuario_anonimo_id: s.sub, revogado_em: null }])
  })

  test('e3-sessao-em-um-dispositivo-so', async () => {
    // A troca entre tipos (palco → câmera): o palco semeado é revogado antes (um palco ativo só, VER-047).
    await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_PALCO])
    const um = await criarCodigo('obs_palco', 'PC um')
    const dois = await criarCodigo('camera', 'Celular dois')
    const s = await novaAnonima()
    expect((await parear(s, um.codigo, 'obs_palco')).resultado).toBe('pareado')
    expect((await parear(s, dois.codigo, 'camera')).resultado).toBe('pareado')
    const r = await db.query('select id, usuario_anonimo_id from public.dispositivos where id = any($1::uuid[]) order by rotulo desc', [[um.dispositivo, dois.dispositivo]])
    expect(r.rows).toEqual([{ id: um.dispositivo, usuario_anonimo_id: null }, { id: dois.dispositivo, usuario_anonimo_id: s.sub }])
    expect(await dispositivoDe(s)).toEqual([dois.dispositivo])
  })

  test('e3-sem-acesso-direto', async () => {
    await cadastrarSessoesExtras()
    await criarCodigo('camera', 'PC tabela')
    const comandos = (t: string) => [
      `select * from public.${t}`,
      t === 'codigos_pareamento'
        ? `insert into public.codigos_pareamento (dispositivo_id, codigo_hash) values ('${ID_PALCO}', 'h')`
        : `insert into public.tentativas_pareamento (usuario_id) values ('${UID_SESSAO_PALCO}')`,
      `update public.${t} set id = id`,
      `delete from public.${t}`,
    ]
    for (const t of ['codigos_pareamento', 'tentativas_pareamento']) {
      for (const [nome, s] of SESSOES) {
        for (const sql of comandos(t)) expect([nome, sql, erro(await comoSessao(db, s, sql)).message]).toEqual([nome, sql, negado(t)])
      }
    }
    expect(await contar('codigos_pareamento')).toBe(1)
  })

  // ----- dispositivos e revogação (D4, D5) -----

  test('e3-revogar', async () => {
    await semearMidia()
    const pendente = await criarCodigo('obs_palco', null, ID_PALCO)
    const REVOGA = 'select public.revogar_dispositivo($1) as usuario'
    expect(codigoDoErro(erro(await comoSessao(db, bia, REVOGA, [ID_PALCO])))).toBe('42501')
    expect(codigoDoErro(erro(await comoSessao(db, palco, REVOGA, [ID_PALCO])))).toBe('42501')
    expect(erro(await comoSessao(db, null, REVOGA, [ID_PALCO])).message).toBe('permission denied for function revogar_dispositivo')
    expect(await dispositivoDe(palco)).toEqual([ID_PALCO]) // as recusas não revogaram
    expect(await ids(palco, 'midias')).toHaveLength(1)
    // Controle do registro (E6: por registrar_acao, no episódio ativo; o palco revogado também em e6-so-o-palco).
    await definirTeste(ID_EPISODIO)
    linhas(await comoSessao(db, palco, REGISTRA_ACAO, toqueDe()))
    expect(linhas(await comoSessao(db, ana, REVOGA, [ID_PALCO]))).toEqual([{ usuario: UID_SESSAO_PALCO }])
    expect(await dispositivoDe(palco)).toEqual([])
    expect(await ids(palco, 'midias')).toEqual([])
    expect(codigoDoErro(erro(await comoSessao(db, palco, REGISTRA_ACAO, toqueDe())))).toBe('42501')
    expect(await contar('registro_acoes')).toBe(1)
    expect(await usadoEm(pendente.dispositivo)).toEqual([]) // os pendentes do palco foram apagados
    // A sessão revogada continua na linha (aviso e auditoria, D5).
    const d = await db.query<{ usuario_anonimo_id: string; revogado: boolean }>(
      'select usuario_anonimo_id, revogado_em is not null as revogado from public.dispositivos where id = $1', [ID_PALCO])
    expect(d.rows).toEqual([{ usuario_anonimo_id: UID_SESSAO_PALCO, revogado: true }])
    expect(codigoDoErro(erro(await comoSessao(db, ana, REVOGA, [ID_PALCO])))).toBe('55000')
    expect(codigoDoErro(erro(await comoSessao(db, adm, REVOGA, [ID_OUTRO])))).toBe('22023')
    expect(linhas(await comoSessao(db, adm, REVOGA, [ID_CAMERA]))).toEqual([{ usuario: UID_SESSAO_CAMERA }]) // o admin também revoga
    // Os outros dispositivos não foram tocados.
    expect(await dispositivoDe(obsCamera)).toEqual([ID_OBS_CAMERA])
  })

  test('e3-revogado-nao-repareia-com-codigo-antigo', async () => {
    const antigo = await criarCodigo('obs_palco', null, ID_PALCO)
    linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_PALCO]))
    const s = await novaAnonima()
    expect((await parear(s, antigo.codigo, 'obs_palco')).resultado).toBe('invalido')
    expect(await dispositivoDe(s)).toEqual([])
    // Controle: um código novo, criado depois da revogação, pareia de novo e limpa revogado_em (trocar o aparelho).
    const novo = await criarCodigo('obs_palco', null, ID_PALCO)
    expect((await parear(s, novo.codigo, 'obs_palco')).resultado).toBe('pareado')
    expect((await db.query('select usuario_anonimo_id, revogado_em from public.dispositivos where id = $1', [ID_PALCO])).rows).toEqual([
      { usuario_anonimo_id: s.sub, revogado_em: null },
    ])
  })

  test('e3-meu-dispositivo', async () => {
    await cadastrarSessoesExtras()
    const esperado: Record<string, { id: string; tipo: string; rotulo: string; camera_id: string | null }[]> = {
      camera: [{ id: ID_CAMERA, tipo: 'camera', rotulo: 'Celular de gravação', camera_id: null }],
      palco: [{ id: ID_PALCO, tipo: 'obs_palco', rotulo: 'PC do estúdio (palco)', camera_id: null }],
      obs_camera: [{ id: ID_OBS_CAMERA, tipo: 'obs_camera', rotulo: 'PC do estúdio (câmera)', camera_id: ID_CAMERA }],
    }
    for (const [nome, s] of SESSOES) {
      const r = await comoSessao(db, s, 'select * from public.meu_dispositivo()')
      if (nome === 'anon') expect(erro(r).message).toBe('permission denied for function meu_dispositivo')
      else expect([nome, linhas(r)]).toEqual([nome, esperado[nome] ?? []])
    }
    // A função não abre a tabela: o palco continua sem ler dispositivos (revisão do plano, I2).
    expect(await ids(palco, 'dispositivos')).toEqual([])
    // Sessão com o mesmo sub do palco, mas não anônima: nada.
    expect(linhas(await comoSessao(db, { ...palco, is_anonymous: false }, 'select * from public.meu_dispositivo()'))).toEqual([])
  })

  test('e3-meu-dispositivo-colunas', async () => {
    const r = await db.query<{ t: string }>(`select pg_get_function_result('public.meu_dispositivo()'::regprocedure) as t`)
    expect(r.rows[0].t).toBe('TABLE(id uuid, tipo tipo_dispositivo, rotulo text, camera_id uuid)')
    // A mesma lista que o adaptador da Tarefa 4 lê (COLUNAS_DE_MEU_DISPOSITIVO, Tarefa 1): um nome trocado de um lado cai aqui.
    const colunas = [...r.rows[0].t.matchAll(/(?:\(|, )(\w+) /g)].map((m) => m[1])
    expect(colunas).toEqual([...COLUNAS_DE_MEU_DISPOSITIVO])
  })

  // ----- episódio ativo e estado (D7) -----

  type CasoAtivo = { caso: string; quem: string; preparo: () => Promise<unknown>; esperado: (Record<string, string>)[] }
  const ATIVO: CasoAtivo[] = [
    { caso: 'sem nada', quem: 'ana', preparo: async () => undefined, esperado: [] },
    { caso: 'modo teste com rascunho', quem: 'ana', preparo: () => definirTeste(ID_EPISODIO), esperado: [{ id: ID_EPISODIO, modo: 'teste' }] },
    {
      caso: 'ao vivo e teste em outro', quem: 'ana',
      preparo: async () => {
        await db.query(`insert into public.episodios (id, titulo, estado) values ($1, 'Ao vivo', 'ao_vivo')`, [ID_AO_VIVO])
        await definirTeste(ID_EPISODIO)
      },
      esperado: [{ id: ID_AO_VIVO, modo: 'ao_vivo' }],
    },
    {
      caso: 'teste num encerrado', quem: 'ana',
      preparo: async () => {
        await db.query(`insert into public.episodios (id, titulo, estado) values ($1, 'Encerrado', 'encerrado')`, [ID_ENCERRADO])
        await definirTeste(ID_ENCERRADO)
      },
      esperado: [],
    },
    ...['estranho', 'solta', 'revogado'].map((quem) => ({ caso: `${quem} com modo teste`, quem, preparo: () => definirTeste(ID_EPISODIO), esperado: [] })),
    ...['bia', 'adm', 'camera', 'palco', 'obs_camera'].map((quem) => ({
      caso: `${quem} com modo teste`, quem, preparo: () => definirTeste(ID_EPISODIO), esperado: [{ id: ID_EPISODIO, modo: 'teste' }],
    })),
  ]
  test.each(ATIVO.map((c) => [c.caso, c] as const))('e3-episodio-ativo: %s', async (_caso, { quem, preparo, esperado }) => {
    await cadastrarSessoesExtras()
    await preparo()
    expect(linhas(await comoSessao(db, sessao(quem), 'select * from public.episodio_ativo()'))).toEqual(esperado)
  })

  test('e3-episodio-ativo: anon não executa', async () => {
    expect(erro(await comoSessao(db, null, 'select * from public.episodio_ativo()')).message).toBe('permission denied for function episodio_ativo')
  })

  const estadoDe = async (id: string) =>
    (await db.query<{ estado: string; gestos_ligados: boolean }>('select estado, gestos_ligados from public.episodios where id = $1', [id])).rows[0]
  const estudio = async () =>
    (await db.query<{ episodio_teste_id: string | null; atualizado_por: string | null }>('select episodio_teste_id, atualizado_por from public.estudio_estado')).rows[0]

  test('e3-iniciar-e-encerrar', async () => {
    const INICIA = 'select public.iniciar_ao_vivo($1)'
    const ENCERRA = 'select public.encerrar_ao_vivo($1)'
    await db.query(`insert into public.episodios (id, titulo) values ($1, 'Outro')`, [ID_OUTRO])
    await definirTeste(ID_OUTRO)
    linhas(await comoSessao(db, ana, INICIA, [ID_EPISODIO]))
    expect(await estadoDe(ID_EPISODIO)).toEqual({ estado: 'ao_vivo', gestos_ligados: false })
    expect(await estudio()).toEqual({ episodio_teste_id: null, atualizado_por: UID_ANA })
    expect(codigoDoErro(erro(await comoSessao(db, ana, INICIA, [ID_OUTRO])))).toBe('23505')
    expect(await estadoDe(ID_OUTRO)).toEqual({ estado: 'rascunho', gestos_ligados: false })
    expect(codigoDoErro(erro(await comoSessao(db, ana, ENCERRA, [ID_OUTRO])))).toBe('55000') // rascunho não encerra
    expect(codigoDoErro(erro(await comoSessao(db, bia, ENCERRA, [ID_EPISODIO])))).toBe('42501')
    await db.query('update public.episodios set gestos_ligados = true where id = $1', [ID_EPISODIO])
    linhas(await comoSessao(db, adm, ENCERRA, [ID_EPISODIO]))
    expect(await estadoDe(ID_EPISODIO)).toEqual({ estado: 'encerrado', gestos_ligados: false })
    expect((await estudio()).atualizado_por).toBe(UID_ADM)
    expect(codigoDoErro(erro(await comoSessao(db, ana, INICIA, [ID_EPISODIO])))).toBe('55000')
    expect(codigoDoErro(erro(await comoSessao(db, ana, ENCERRA, [ID_EPISODIO])))).toBe('55000')
    expect(codigoDoErro(erro(await comoSessao(db, bia, INICIA, [ID_OUTRO])))).toBe('42501')
    for (const s of [palco, camera]) expect(codigoDoErro(erro(await comoSessao(db, s, INICIA, [ID_OUTRO])))).toBe('42501')
    expect(erro(await comoSessao(db, null, INICIA, [ID_OUTRO])).message).toBe('permission denied for function iniciar_ao_vivo')
    expect(codigoDoErro(erro(await comoSessao(db, ana, INICIA, [ID_AO_VIVO])))).toBe('22023') // inexistente
    expect(codigoDoErro(erro(await comoSessao(db, ana, ENCERRA, [ID_AO_VIVO])))).toBe('22023')
    expect(await estadoDe(ID_OUTRO)).toEqual({ estado: 'rascunho', gestos_ligados: false })
    linhas(await comoSessao(db, ana, INICIA, [ID_OUTRO])) // controle: sem outro ao vivo, inicia
    expect((await estadoDe(ID_OUTRO)).estado).toBe('ao_vivo')
  })

  test('e3-modo-teste', async () => {
    const DEFINE = 'select public.definir_modo_teste($1)'
    linhas(await comoSessao(db, ana, DEFINE, [ID_EPISODIO]))
    expect(await estudio()).toEqual({ episodio_teste_id: ID_EPISODIO, atualizado_por: UID_ANA })
    await db.exec('savepoint com_ao_vivo')
    await db.query(`insert into public.episodios (id, titulo, estado) values ($1, 'Ao vivo', 'ao_vivo')`, [ID_AO_VIVO])
    for (const alvo of [ID_EPISODIO, null]) expect([alvo, codigoDoErro(erro(await comoSessao(db, ana, DEFINE, [alvo])))]).toEqual([alvo, '55000'])
    await db.exec('rollback to savepoint com_ao_vivo')
    await db.exec('release savepoint com_ao_vivo')
    await db.query(`insert into public.episodios (id, titulo, estado) values ($1, 'Encerrado', 'encerrado')`, [ID_ENCERRADO])
    expect(codigoDoErro(erro(await comoSessao(db, ana, DEFINE, [ID_ENCERRADO])))).toBe('55000') // só rascunho
    expect(codigoDoErro(erro(await comoSessao(db, ana, DEFINE, [ID_OUTRO])))).toBe('22023') // inexistente
    expect(codigoDoErro(erro(await comoSessao(db, bia, DEFINE, [null])))).toBe('42501')
    expect(await estudio()).toEqual({ episodio_teste_id: ID_EPISODIO, atualizado_por: UID_ANA })
    linhas(await comoSessao(db, adm, DEFINE, [null]))
    expect(await estudio()).toEqual({ episodio_teste_id: null, atualizado_por: UID_ADM })
  })

  test('e3-atualizado-em-nas-funcoes-de-estado', async () => {
    // As 3 funções de estado gravam atualizado_em = now(): um valor antigo forçado antes de cada chamada tem de avançar.
    const VELHO = '2000-01-01T00:00:00Z'
    const carimboNovo = async () =>
      (await db.query<{ ok: boolean }>('select atualizado_em = now() as ok from public.estudio_estado')).rows[0].ok
    const chamadas: [string, string, unknown[]][] = [
      ['definir_modo_teste', 'select public.definir_modo_teste($1)', [ID_EPISODIO]],
      ['iniciar_ao_vivo', 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]],
      ['encerrar_ao_vivo', 'select public.encerrar_ao_vivo($1)', [ID_EPISODIO]],
    ]
    for (const [nome, sql, params] of chamadas) {
      await db.query('update public.estudio_estado set atualizado_em = $1', [VELHO])
      expect([nome, await carimboNovo()]).toEqual([nome, false]) // controle
      linhas(await comoSessao(db, ana, sql, params))
      expect([nome, await carimboNovo()]).toEqual([nome, true])
    }
  })

  test('e3-estado-so-por-funcao', async () => {
    const r = (sql: string, params: unknown[] = []) => comoSessao(db, ana, sql, params)
    expect(erro(await r(`update public.episodios set estado = 'ao_vivo' where id = $1`, [ID_EPISODIO])).message).toBe(negado('episodios'))
    expect(erro(await r(`update public.episodios set gestos_ligados = true where id = $1`, [ID_EPISODIO])).message).toBe(negado('episodios'))
    expect(linhas(await r(`update public.episodios set titulo = 'Novo', data = '2026-12-01' where id = $1 returning titulo`, [ID_EPISODIO]))).toEqual([{ titulo: 'Novo' }])
    expect(erro(await r(`insert into public.episodios (titulo, estado) values ('x', 'ao_vivo')`)).message).toBe(negado('episodios'))
    expect(erro(await r(`insert into public.episodios (titulo, gestos_ligados) values ('x', true)`)).message).toBe(negado('episodios'))
    linhas(await r(`insert into public.episodios (titulo, data, criado_por) values ('y', '2026-12-02', $1)`, [UID_ANA]))
    expect(await estadoDe(ID_EPISODIO)).toEqual({ estado: 'rascunho', gestos_ligados: false })
    expect((await db.query(`select estado from public.episodios where titulo = 'y'`)).rows).toEqual([{ estado: 'rascunho' }])
    expect((await db.query(`select count(*)::int as n from public.episodios where titulo = 'x'`)).rows).toEqual([{ n: 0 }])
  })

  test('e3-exclui-so-rascunho', async () => {
    await db.query(`insert into public.episodios (id, titulo, estado) values ($1, 'Encerrado', 'encerrado'), ($2, 'Ao vivo', 'ao_vivo')`, [ID_ENCERRADO, ID_AO_VIVO])
    const APAGA = 'delete from public.episodios where id = $1 returning id'
    expect(linhas(await comoSessao(db, ana, APAGA, [ID_ENCERRADO]))).toEqual([])
    expect(linhas(await comoSessao(db, adm, APAGA, [ID_AO_VIVO]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, APAGA, [ID_EPISODIO]))).toEqual([{ id: ID_EPISODIO }])
    expect((await db.query('select id from public.episodios order by id')).rows).toEqual([{ id: ID_AO_VIVO }, { id: ID_ENCERRADO }])
  })

  test('e3-episodio-do-teste-nao-se-apaga (VER-046, I3)', async () => {
    const APAGA = 'delete from public.episodios where id = $1 returning id'
    linhas(await comoSessao(db, ana, 'select public.definir_modo_teste($1)', [ID_EPISODIO]))
    // nem equipe nem admin apagam o rascunho que está no modo teste: o teste não muda por fora das funções (D7)
    expect(linhas(await comoSessao(db, ana, APAGA, [ID_EPISODIO]))).toEqual([])
    expect(linhas(await comoSessao(db, adm, APAGA, [ID_EPISODIO]))).toEqual([])
    expect(linhas(await comoSessao(db, ana, 'select modo from public.episodio_ativo()'))).toEqual([{ modo: 'teste' }])
    expect((await db.query('select episodio_teste_id from public.estudio_estado')).rows).toEqual([{ episodio_teste_id: ID_EPISODIO }])
    // controle: outro rascunho (fora do teste) continua apagável
    await db.query(`insert into public.episodios (id, titulo) values ($1, 'Outro rascunho')`, [ID_ENCERRADO])
    expect(linhas(await comoSessao(db, ana, APAGA, [ID_ENCERRADO]))).toEqual([{ id: ID_ENCERRADO }])
    // saindo do modo teste pela função, o rascunho volta a poder ser apagado
    linhas(await comoSessao(db, ana, 'select public.definir_modo_teste($1)', [null]))
    expect(linhas(await comoSessao(db, ana, APAGA, [ID_EPISODIO]))).toEqual([{ id: ID_EPISODIO }])
  })

  test('e3-episodio-do-teste-fk-restrict (VER-046, I3, rodada 1)', async () => {
    // A chave estrangeira recusa o delete do episódio do teste mesmo por fora da política (superusuário dos testes e
    // postgres_sim, o dono das migrações): fecha a corrida definir_modo_teste × delete por construção.
    await definirTeste(ID_EPISODIO)
    for (const papel of [null, 'postgres_sim'] as const) {
      await db.query('savepoint antes_do_delete')
      if (papel !== null) await db.query(`set local role ${papel}`)
      const r = await db.query('delete from public.episodios where id = $1', [ID_EPISODIO]).catch((e: unknown) => e)
      expect([papel, codigoDoErro(r as Error)]).toEqual([papel, '23503'])
      await db.query('rollback to savepoint antes_do_delete')
    }
    expect((await db.query('select episodio_teste_id from public.estudio_estado')).rows).toEqual([{ episodio_teste_id: ID_EPISODIO }])
    // controle: sem o teste, o mesmo delete do dono passa
    await definirTeste(null)
    await db.query('set local role postgres_sim')
    expect((await db.query('delete from public.episodios where id = $1 returning id', [ID_EPISODIO])).rows).toEqual([{ id: ID_EPISODIO }])
    await db.query('reset role')
  })

  test('e3-episodio-do-teste-dependencia-da-leitura (VER-046, rodada 1)', async () => {
    // A política de delete lê estudio_estado como quem apaga (estudio_estado_le). Sem essa leitura, a subconsulta é nula e
    // a política deixa de filtrar: o delete do episódio do teste falha fechado pela chave estrangeira (23503), nunca apaga.
    await definirTeste(ID_EPISODIO)
    await db.query('drop policy estudio_estado_le on public.estudio_estado')
    expect(linhas(await comoSessao(db, ana, 'select id from public.estudio_estado'))).toEqual([]) // a leitura foi negada
    const r = await comoSessao(db, ana, 'delete from public.episodios where id = $1 returning id', [ID_EPISODIO])
    expect(codigoDoErro(erro(r))).toBe('23503')
    expect((await db.query('select episodio_teste_id from public.estudio_estado')).rows).toEqual([{ episodio_teste_id: ID_EPISODIO }])
  })

  test('e3-estudio-estado-so-leitura', async () => {
    for (const s of [ana, adm]) {
      expect(erro(await comoSessao(db, s, 'update public.estudio_estado set episodio_teste_id = null')).message).toBe(negado('estudio_estado'))
    }
    expect(linhas(await comoSessao(db, bia, 'select id from public.estudio_estado'))).toEqual([{ id: 1 }]) // controle: todo membro lê
  })

  test('e3-funcoes-so-authenticated', async () => {
    // As 9 funções da E3, a da E4 (enviar_sinal_de_video, VER-050), as 4 da E5 (definir_gestos_ligados,
    // definir_reconhecimento, situacao_dos_gestos e enviar_gesto, VER-060) e as 2 da E6 (registrar_acao e
    // registro_do_episodio, VER-070): SECURITY DEFINER, search_path vazio e EXECUTE só
    // para authenticated (o rpc:grants-check confere o mesmo nas migrações; aqui, no banco dos testes).
    const r = await db.query<{ f: string; definer: boolean; config: string[]; anon: boolean; service: boolean; auth: boolean; publico: boolean }>(
      `select p.oid::regprocedure::text as f, p.prosecdef as definer, p.proconfig as config,
              has_function_privilege('anon', p.oid, 'EXECUTE') as anon, has_function_privilege('service_role', p.oid, 'EXECUTE') as service,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth,
              exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as publico
       from pg_proc p where p.pronamespace = 'public'::regnamespace
         and p.proname in ('criar_codigo_pareamento', 'parear_dispositivo', 'meu_dispositivo', 'revogar_dispositivo', 'episodio_ativo',
                           'iniciar_ao_vivo', 'encerrar_ao_vivo', 'definir_modo_teste', 'pode_usar_canal', 'enviar_sinal_de_video',
                           'definir_gestos_ligados', 'definir_reconhecimento', 'situacao_dos_gestos', 'enviar_gesto',
                           'registrar_acao', 'registro_do_episodio')
       order by 1`,
    )
    expect(r.rows.map((l) => l.f)).toEqual([
      'criar_codigo_pareamento(tipo_dispositivo,text,uuid,uuid)', 'definir_gestos_ligados(uuid,boolean)', 'definir_modo_teste(uuid)',
      'definir_reconhecimento(uuid,local_reconhecimento)', 'encerrar_ao_vivo(uuid)', 'enviar_gesto(uuid,gesto)',
      'enviar_sinal_de_video(text,uuid,text)', 'episodio_ativo()',
      'iniciar_ao_vivo(uuid)', 'meu_dispositivo()', 'parear_dispositivo(text,tipo_dispositivo)', 'pode_usar_canal(text,text,boolean)',
      'registrar_acao(uuid,uuid,acao_gesto,uuid,uuid,uuid,uuid,uuid)', 'registro_do_episodio(uuid,timestamp with time zone,uuid,integer)',
      'revogar_dispositivo(uuid)', 'situacao_dos_gestos()',
    ])
    for (const l of r.rows) {
      expect([l.f, l.definer, l.config, l.anon, l.service, l.auth, l.publico]).toEqual([l.f, true, ['search_path=""'], false, false, true, false])
    }
  })

  // ----- canais (D6) -----

  type Combinacao = 'rb' | 'rp' | 'eb' | 'ep' | 'es'
  const COMBINACOES: [Combinacao, ExtensaoDoCanal, 'receber' | 'enviar'][] = [
    ['rb', 'broadcast', 'receber'], ['rp', 'presence', 'receber'],
    ['eb', 'broadcast', 'enviar'], ['ep', 'presence', 'enviar'], ['es', 'persistence', 'enviar'],
  ]
  /** uid fixo para a coluna do tópico de vídeo da sessão anônima sem claims (anon não tem uid). */
  const UID_DE_ANON = '00000000-0000-4000-8000-0000000000aa'
  const TOPICOS = (ativo: string, outro: string, uid: string): [string, string][] => [
    ['estudio', 'estudio'], ['controle', `episodio:${ativo}:controle`], ['outro', `episodio:${outro}:controle`],
    ['video', `episodio:${ativo}:video`], ['x', 'x'],
    // VER-047: o estado no ar do palco num tópico próprio (o do episódio ativo e o de outro episódio).
    ['estado', `episodio:${ativo}:estado`], ['outro_estado', `episodio:${outro}:estado`],
    // VER-047, rodada 1: tópicos parecidos com os do episódio ativo (sufixo, subtópico, maiúsculas), que só a igualdade
    // exata do tópico nega; uma pode_usar_canal com like/prefixo/ilike os abriria.
    ['estado_x', `episodio:${ativo}:estadox`], ['estado_sub', `episodio:${ativo}:estado:x`],
    ['estado_maiusculo', `episodio:${ativo}:ESTADO`], ['topico_estado_maiusculo', `EPISODIO:${ativo.toUpperCase()}:ESTADO`],
    ['controle_x', `episodio:${ativo}:controlex`], ['controle_sub', `episodio:${ativo}:controle:x`],
    ['controle_maiusculo', `EPISODIO:${ativo.toUpperCase()}:CONTROLE`],
    // Nit da rodada 2: espaço e tab no fim (uma comparação com btrim/trim os abriria).
    ['estado_espaco', `episodio:${ativo}:estado `], ['controle_tab', `episodio:${ativo}:controle\t`],
    // VER-050 (D2 do PLA-005): o tópico de vídeo de cada sessão (o da sessão consultada, o da câmera e o do obs_camera
    // semeados, e o id do dispositivo no lugar do uid) e os parecidos com o da sessão consultada (sufixo, subtópico,
    // maiúsculas no prefixo, uid em maiúsculas, espaço no fim), que só a igualdade exata com auth.uid()::text nega.
    ['video_proprio', `video:${uid}`], ['video_da_camera', `video:${UID_SESSAO_CAMERA}`], ['video_da_obs', `video:${UID_SESSAO_OBS_CAMERA}`],
    ['video_do_dispositivo', `video:${ID_CAMERA}`], ['video_x', `video:${uid}x`], ['video_sub', `video:${uid}:x`],
    ['video_maiusculo', `VIDEO:${uid}`], ['video_uid_maiusculo', `video:${uid.toUpperCase()}`], ['video_espaco', `video:${uid} `],
    // VER-060 (D2 do PLA-006): o tópico de gestos de cada sessão (o da sessão consultada, o do palco, o da câmera e o do
    // obs_camera semeados, e o id do dispositivo do palco no lugar do uid), os parecidos com o da sessão consultada (sufixo,
    // subtópico, maiúsculas no prefixo, uid em maiúsculas, espaço e tab no fim) e o episodio:<ativo>:gestos do desenho.
    ['gestos_proprio', `gestos:${uid}`], ['gestos_do_palco', `gestos:${UID_SESSAO_PALCO}`], ['gestos_da_camera', `gestos:${UID_SESSAO_CAMERA}`],
    ['gestos_da_obs', `gestos:${UID_SESSAO_OBS_CAMERA}`], ['gestos_do_dispositivo', `gestos:${ID_PALCO}`], ['gestos_x', `gestos:${uid}x`],
    ['gestos_sub', `gestos:${uid}:x`], ['gestos_maiusculo', `GESTOS:${uid}`], ['gestos_uid_maiusculo', `gestos:${uid.toUpperCase()}`],
    ['gestos_espaco', `gestos:${uid} `], ['gestos_tab', `gestos:${uid}\t`], ['gestos_do_episodio', `episodio:${ativo}:gestos`],
  ]
  /** O que cada sessão pode, por tópico (rb/rp receber broadcast/presence; eb/ep/es enviar broadcast/presence/persistence). */
  async function permissoesNoCanal(quem: Claims | null): Promise<Record<string, string>> {
    const r: Record<string, string> = {}
    for (const [nome, topico] of TOPICOS(ID_EPISODIO, ID_OUTRO, quem?.sub ?? UID_DE_ANON)) {
      const pode: string[] = []
      for (const [sigla, ext, op] of COMBINACOES) if (await comoCanal(db, quem, topico, ext, op)) pode.push(sigla)
      r[nome] = pode.join(' ')
    }
    return r
  }
  const NADA = {
    estudio: '', controle: '', outro: '', video: '', x: '', estado: '', outro_estado: '',
    estado_x: '', estado_sub: '', estado_maiusculo: '', topico_estado_maiusculo: '', controle_x: '', controle_sub: '', controle_maiusculo: '', estado_espaco: '', controle_tab: '',
    video_proprio: '', video_da_camera: '', video_da_obs: '', video_do_dispositivo: '', video_x: '', video_sub: '', video_maiusculo: '', video_uid_maiusculo: '', video_espaco: '',
    gestos_proprio: '', gestos_do_palco: '', gestos_da_camera: '', gestos_da_obs: '', gestos_do_dispositivo: '', gestos_x: '', gestos_sub: '',
    gestos_maiusculo: '', gestos_uid_maiusculo: '', gestos_espaco: '', gestos_tab: '', gestos_do_episodio: '',
  }
  /**
   * A matriz da D6: uma linha por sessão; persistence nunca; outro episódio, :video e qualquer outro tópico, nunca.
   * VER-047 (células mudadas): palco × controle de 'rb rp eb' para 'rb rp' (o palco não envia mais em :controle);
   * coluna nova estado: membros 'rb rp' (recebem o estado), palco 'rb rp eb' (só ele publica), os outros nada;
   * coluna nova outro_estado: ninguém. Rodada 1 do VER-047: as 7 colunas de tópicos parecidos (estado_x, estado_sub,
   * estado_maiusculo, topico_estado_maiusculo, controle_x, controle_sub, controle_maiusculo): ninguém. Nit da rodada 2:
   * estado_espaco (`:estado ` com espaço no fim) e controle_tab (`:controle` com tab no fim): ninguém.
   * VER-050 (D2 do PLA-005; células mudadas): camera × video_proprio e video_da_camera (o mesmo tópico, o da própria sessão)
   * de '' para 'rb rp'; obs_camera × video_proprio e video_da_obs de '' para 'rb rp'. Todas as outras células das 9 colunas
   * de vídeo: ninguém (inclusive membros, palco, solta e revogado). Ninguém envia (eb, ep, es) em tópico de vídeo: os sinais
   * saem por public.enviar_sinal_de_video. A coluna video (episodio:<ativo>:video) continua fechada.
   * VER-060 (D2 do PLA-006; células mudadas): palco × gestos_proprio e gestos_do_palco (o mesmo tópico, o da própria sessão)
   * de '' para 'rb rp'; camera × gestos_proprio e gestos_da_camera de '' para 'rb rp'; obs_camera × gestos_proprio e
   * gestos_da_obs de '' para 'rb rp'. Todas as outras células das 12 colunas de gestos: ninguém (inclusive membros, solta,
   * revogado e anon; gestos_do_dispositivo, os parecidos e episodio:<ativo>:gestos para todos). Ninguém envia (eb, ep, es) em
   * tópico de gestos: os gestos e os avisos saem por public.enviar_gesto e public.definir_gestos_ligados (realtime.send).
   * As colunas antigas não mudam.
   */
  const MATRIZ_DO_CANAL: [string, Record<string, string>][] = [
    ['anon', NADA],
    ['ana', { ...NADA, estudio: 'rb rp eb ep', controle: 'rb rp eb ep', estado: 'rb rp' }],
    ['bia', { ...NADA, estudio: 'rb rp ep', controle: 'rb rp eb ep', estado: 'rb rp' }],
    ['adm', { ...NADA, estudio: 'rb rp eb ep', controle: 'rb rp eb ep', estado: 'rb rp' }],
    ['estranho', NADA],
    ['camera', { ...NADA, estudio: 'rb rp ep', video_proprio: 'rb rp', video_da_camera: 'rb rp', gestos_proprio: 'rb rp', gestos_da_camera: 'rb rp' }],
    ['palco', { ...NADA, estudio: 'rb rp ep', controle: 'rb rp', estado: 'rb rp eb', gestos_proprio: 'rb rp', gestos_do_palco: 'rb rp' }],
    ['obs_camera', { ...NADA, estudio: 'rb rp ep', video_proprio: 'rb rp', video_da_obs: 'rb rp', gestos_proprio: 'rb rp', gestos_da_obs: 'rb rp' }],
    ['solta', NADA],
    ['revogado', NADA],
  ]
  test.each(MATRIZ_DO_CANAL)('e3-canal-matriz: %s', async (nome, esperado) => {
    await cadastrarSessoesExtras()
    await db.query(`insert into public.episodios (id, titulo) values ($1, 'Outro')`, [ID_OUTRO])
    await definirTeste(ID_EPISODIO)
    expect(await permissoesNoCanal(sessao(nome))).toEqual(esperado)
  })

  test('e3-canal-segue-o-episodio-ativo', async () => {
    const CONTROLE = `episodio:${ID_EPISODIO}:controle`
    const ESTADO = `episodio:${ID_EPISODIO}:estado`
    linhas(await comoSessao(db, ana, 'select public.definir_modo_teste($1)', [ID_EPISODIO]))
    expect(await comoCanal(db, ana, CONTROLE, 'broadcast', 'receber')).toBe(true)
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'enviar')).toBe(true) // VER-047: o palco publica em :estado
    linhas(await comoSessao(db, ana, 'select public.definir_modo_teste($1)', [null]))
    for (const [ext, op] of [['broadcast', 'receber'], ['presence', 'receber'], ['broadcast', 'enviar'], ['presence', 'enviar']] as const) {
      expect([ext, op, await comoCanal(db, ana, CONTROLE, ext, op), await comoCanal(db, palco, CONTROLE, ext, 'receber')]).toEqual([ext, op, false, false])
      expect([ext, op, await comoCanal(db, ana, ESTADO, ext, 'receber'), await comoCanal(db, palco, ESTADO, ext, op)]).toEqual([ext, op, false, false])
    }
    // Ao vivo: o tópico passa a ser o do episódio ao vivo.
    linhas(await comoSessao(db, ana, 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]))
    expect(await comoCanal(db, bia, CONTROLE, 'broadcast', 'enviar')).toBe(true)
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'enviar')).toBe(true)
    linhas(await comoSessao(db, ana, 'select public.encerrar_ao_vivo($1)', [ID_EPISODIO]))
    expect(await comoCanal(db, bia, CONTROLE, 'broadcast', 'enviar')).toBe(false)
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'enviar')).toBe(false)
    expect(await comoCanal(db, bia, 'estudio', 'broadcast', 'receber')).toBe(true) // estudio não depende do episódio
  })

  test('e3-revogado-sem-canal', async () => {
    await definirTeste(ID_EPISODIO)
    const CONTROLE = `episodio:${ID_EPISODIO}:controle`
    const ESTADO = `episodio:${ID_EPISODIO}:estado`
    expect(await comoCanal(db, palco, 'estudio', 'broadcast', 'receber')).toBe(true) // controle
    expect(await comoCanal(db, palco, CONTROLE, 'broadcast', 'receber')).toBe(true) // controle
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'enviar')).toBe(true) // controle (VER-047: o envio do palco é em :estado)
    linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_PALCO]))
    for (const topico of ['estudio', CONTROLE, ESTADO]) {
      for (const [, ext, op] of COMBINACOES) expect([topico, ext, op, await comoCanal(db, palco, topico, ext, op)]).toEqual([topico, ext, op, false])
    }
  })

  // ----- VER-047: estado do palco num tópico próprio; comandos só de membros; um palco ativo só -----

  test('e3-palco-nao-envia-em-controle', async () => {
    await definirTeste(ID_EPISODIO)
    const CONTROLE = `episodio:${ID_EPISODIO}:controle`
    // O palco recebe os comandos e a presença dos membros (para republicar o estado e o filtro do VER-046) e não envia nada.
    expect(await comoCanal(db, palco, CONTROLE, 'broadcast', 'receber')).toBe(true)
    expect(await comoCanal(db, palco, CONTROLE, 'presence', 'receber')).toBe(true)
    for (const ext of ['broadcast', 'presence', 'persistence'] as const) {
      expect([ext, await comoCanal(db, palco, CONTROLE, ext, 'enviar')]).toEqual([ext, false])
    }
    // Controle: os três papéis de membro enviam comando em :controle.
    for (const s of [ana, bia, adm]) expect(await comoCanal(db, s, CONTROLE, 'broadcast', 'enviar')).toBe(true)
  })

  test('e3-estado-so-o-palco-envia', async () => {
    await cadastrarSessoesExtras()
    await definirTeste(ID_EPISODIO)
    const ESTADO = `episodio:${ID_EPISODIO}:estado`
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'enviar')).toBe(true) // controle
    for (const [nome, s] of SESSOES) {
      const envia = []
      for (const ext of ['broadcast', 'presence', 'persistence'] as const) if (await comoCanal(db, s, ESTADO, ext, 'enviar')) envia.push(ext)
      expect([nome, envia]).toEqual([nome, nome === 'palco' ? ['broadcast'] : []])
    }
    // Membros recebem; câmera, câmera do OBS e sessões sem papel não recebem nada.
    for (const s of [ana, bia, adm]) expect(await comoCanal(db, s, ESTADO, 'broadcast', 'receber')).toBe(true)
    for (const s of [camera, obsCamera, solta, revogado, estranho, null]) {
      for (const ext of ['broadcast', 'presence'] as const) expect(await comoCanal(db, s, ESTADO, ext, 'receber')).toBe(false)
    }
  })

  test('e3-canal-funcao-que-libera-tudo-e-pega', async () => {
    // N5 do PLA-004: um create or replace de pode_usar_canal que devolva true mantém o oid e passa no data-api:check; só
    // estes testes de banco o pegam. A troca vale só nesta transação (desfeita no rollback).
    await definirTeste(ID_EPISODIO)
    expect(await permissoesNoCanal(palco)).toEqual(MATRIZ_DO_CANAL.find(([n]) => n === 'palco')![1]) // controle
    await db.query(`create or replace function public.pode_usar_canal(p_topico text, p_extensao text, p_enviar boolean)
      returns boolean language sql stable security definer set search_path = '' as $$ select true $$`)
    const solto = await permissoesNoCanal(palco)
    expect(solto.controle).toBe('rb rp eb ep es')
    expect(solto).not.toEqual(MATRIZ_DO_CANAL.find(([n]) => n === 'palco')![1])
  })

  const UM_PALCO = 'dispositivos_um_palco_ativo'
  /** Passo 2 do guia (supabase/README.md): com dois ou mais palcos ativos, revoga todos menos o pareado por último. */
  const REVOGA_PALCOS_QUE_SOBRAM = `update public.dispositivos set revogado_em = now()
  where tipo = 'obs_palco' and revogado_em is null
    and id <> (select d.id from public.dispositivos d where d.tipo = 'obs_palco' and d.revogado_em is null order by d.pareado_em desc nulls last limit 1);`
  /** Passo 2 do guia: os códigos pendentes dos palcos revogados saem (parear com um deles limparia revogado_em). */
  const APAGA_CODIGOS_DOS_REVOGADOS = `delete from public.codigos_pareamento c using public.dispositivos d
  where d.id = c.dispositivo_id and d.tipo = 'obs_palco' and d.revogado_em is not null and c.usado_em is null;`
  async function palcosAtivos(): Promise<string[]> {
    return (await db.query<{ id: string }>(`select id from public.dispositivos where tipo = 'obs_palco' and revogado_em is null order by id`)).rows.map((l) => l.id)
  }

  test('e3-um-palco-ativo', async () => {
    expect(await palcosAtivos()).toEqual([ID_PALCO]) // controle: o semeado
    // Palco novo pela API com um ativo: 23505 do índice, e nada é criado.
    const antes = await contar('dispositivos')
    const r = erro(await comoSessao(db, adm, CRIA, ['obs_palco', 'PC 2', null, null]))
    expect([codigoDoErro(r), (r as { constraint?: string }).constraint]).toEqual(['23505', UM_PALCO])
    expect(await contar('dispositivos')).toBe(antes)
    expect(await contar('codigos_pareamento')).toBe(0)
    // Um palco ainda não pareado (código pendente) também conta: só um pendente ou pareado por vez.
    linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_PALCO]))
    const novo = await criarCodigo('obs_palco', 'PC novo')
    expect(await palcosAtivos()).toEqual([novo.dispositivo])
    expect(codigoDoErro(erro(await comoSessao(db, ana, CRIA, ['obs_palco', 'PC 3', null, null])))).toBe('23505')
    // Parear de novo o palco revogado com outro ativo: o código é criado, mas o pareamento cai no índice (23505) e o código
    // continua sem uso (a transação da função é desfeita).
    const antigo = await criarCodigo('obs_palco', null, ID_PALCO)
    const s = await novaAnonima()
    expect(codigoDoErro(erro(await comoSessao(db, s, PAREIA, [antigo.codigo, 'obs_palco'])))).toBe('23505')
    expect(await usadoEm(ID_PALCO)).toEqual([null])
    expect(await dispositivoDe(s)).toEqual([])
    expect(await palcosAtivos()).toEqual([novo.dispositivo])
    // Câmeras não têm o limite (controle: o índice é só do obs_palco).
    await criarCodigo('camera', 'Celular 2')
    await criarCodigo('camera', 'Celular 3')
  })

  test('e3-repareamento-reusa-o-palco', async () => {
    // Trocar o aparelho do palco (a aba Ao vivo reaproveita o cadastrado): o mesmo dispositivo, sessão nova, um palco ativo.
    await definirTeste(ID_EPISODIO)
    const ESTADO = `episodio:${ID_EPISODIO}:estado`
    const { dispositivo, codigo } = await criarCodigo('obs_palco', null, ID_PALCO)
    expect(dispositivo).toBe(ID_PALCO)
    const s = await novaAnonima()
    expect(await parear(s, codigo, 'obs_palco')).toEqual({ resultado: 'pareado', dispositivo: ID_PALCO, nome: 'PC do estúdio (palco)' })
    expect(await palcosAtivos()).toEqual([ID_PALCO])
    expect(await comoCanal(db, s, ESTADO, 'broadcast', 'enviar')).toBe(true)
    // A sessão antiga perde o envio na próxima autorização (no Realtime real, até a renovação do token: Riscos do VER-047).
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'enviar')).toBe(false)
    expect(await comoCanal(db, palco, ESTADO, 'broadcast', 'receber')).toBe(false)
  })

  test('e3-guia-revoga-o-palco-que-sobra (VER-047, rodada 1)', async () => {
    // As duas consultas do passo 2 do guia "Ao vivo e pareamento (E3)" (supabase/README.md), para um banco que já tenha
    // dois obs_palco ativos antes da sexta migração: rodadas pelo dono (o editor SQL roda como postgres; aqui,
    // postgres_sim), deixam ativo só o palco pareado por último e apagam os códigos pendentes dos revogados. O índice
    // é tirado nesta transação (desfeita no rollback) para simular o banco antes da migração.
    const guia = Object.values(import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0]
    const normal = (t: string) => t.replace(/\s+/g, ' ').trim()
    for (const sql of [REVOGA_PALCOS_QUE_SOBRAM, APAGA_CODIGOS_DOS_REVOGADOS]) expect(normal(guia)).toContain(normal(sql))
    await db.query('drop index public.dispositivos_um_palco_ativo')
    const sobra = (await db.query<{ id: string }>(`insert into public.dispositivos (tipo, rotulo) values ('obs_palco', 'PC pendente') returning id`)).rows[0].id
    await db.query(`insert into public.codigos_pareamento (dispositivo_id, codigo_hash) values ($1, 'h')`, [sobra])
    expect(await palcosAtivos()).toEqual([ID_PALCO, sobra].sort())
    await db.exec('set local role postgres_sim')
    await db.query(REVOGA_PALCOS_QUE_SOBRAM)
    await db.query(APAGA_CODIGOS_DOS_REVOGADOS)
    await db.exec('reset role')
    expect(await palcosAtivos()).toEqual([ID_PALCO]) // o pareado fica
    expect(await usadoEm(sobra)).toEqual([])
    // Com um palco ativo, o índice da migração entra.
    await db.query(`create unique index dispositivos_um_palco_ativo on public.dispositivos (tipo) where tipo = 'obs_palco' and revogado_em is null`)
  })

  test('e3-politicas-do-canal', async () => {
    // search_path vazio só nesta consulta (set_config local, desfeito no rollback): o texto sai qualificado, como o
    // data-api:check o lê (POLITICAS_DO_CANAL).
    await db.query(`select set_config('search_path', '', true)`)
    const r = await db.query(
      `select policyname, permissive, roles::text[] as roles, cmd, qual, with_check from pg_policies
       where schemaname = 'realtime' and tablename = 'messages' order by policyname collate "C"`,
    )
    expect(r.rows).toEqual([
      { policyname: 'canal_envia', permissive: 'PERMISSIVE', roles: ['authenticated'], cmd: 'INSERT', qual: null, with_check: 'public.pode_usar_canal(realtime.topic(), extension, true)' },
      { policyname: 'canal_recebe', permissive: 'PERMISSIVE', roles: ['authenticated'], cmd: 'SELECT', qual: 'public.pode_usar_canal(realtime.topic(), extension, false)', with_check: null },
    ])
  })

  // ===== E4 (PLA-005, Tarefa 2; VER-050): vídeo da câmera =====
  // Sinalização por public.enviar_sinal_de_video (D2): a sessão é conferida a cada chamada, o remetente é posto pelo
  // servidor e o sinal sai por realtime.send (simulação, F15) para video:<uid da sessão do par>, em que só a própria sessão
  // recebe e ninguém envia. "Publica" = uma linha em realtime.messages com event 'sinal', private e extension 'broadcast'
  // (mensagensPublicadas; a entrega pelo servidor do Realtime não é simulada). Fica dentro do bloco da E3 para reusar as
  // sessões, o pareamento e a matriz do canal. Episódio em modo teste (ID_EPISODIO), salvo dito.
  describe('E4 — vídeo da câmera', () => {
    const ENVIA = 'select public.enviar_sinal_de_video($1, $2, $3) as r'
    const SESSAO_DE_VIDEO = '11111111-1111-4111-8111-111111111111'
    const CRLF = '\r\n'
    /** SDP de teste: a forma que a função aceita (começa com v=0\r\n, só ASCII imprimível, \r e \n). */
    const SDP = `v=0${CRLF}o=- 4611731400430051336 2 IN IP4 127.0.0.1${CRLF}s=-${CRLF}t=0 0${CRLF}m=video 9 UDP/TLS/RTP/SAVPF 96${CRLF}`
    const TOPICO_CAMERA = `video:${UID_SESSAO_CAMERA}`
    const TOPICO_OBS = `video:${UID_SESSAO_OBS_CAMERA}`
    const LIMITE = 'limite de sinais'
    const UM_OBS_CAMERA = 'dispositivos_um_obs_camera_ativo'
    /** Tipos que levam SDP (oferta, resposta); os outros vão sem. */
    const sdpDe = (tipo: string | null) => (tipo === 'oferta' || tipo === 'resposta' ? SDP : null)
    async function enviar(quem: Claims | null, tipo: string | null, sdp: string | null = sdpDe(tipo), sessaoDeVideo: string | null = SESSAO_DE_VIDEO) {
      return comoSessao<{ r: string }>(db, quem, ENVIA, [tipo, sessaoDeVideo, sdp])
    }
    /** O resultado da função ('enviado' ou 'sem_par'), ou o código do erro. */
    async function resultado(quem: Claims | null, tipo: string | null, sdp: string | null = sdpDe(tipo), sessaoDeVideo: string | null = SESSAO_DE_VIDEO): Promise<string> {
      const r = await enviar(quem, tipo, sdp, sessaoDeVideo)
      return r instanceof Error ? `erro ${codigoDoErro(r)}` : r[0].r
    }
    const totalDeMensagens = async () => (await db.query<{ n: number }>('select count(*)::int as n from realtime.messages')).rows[0].n
    /** Recebe (broadcast) no tópico, pela autorização do canal. */
    const recebe = (quem: Claims | null, topico: string) => comoCanal(db, quem, topico, 'broadcast', 'receber')
    /** Todas as combinações (rb, rp, eb, ep, es) que a sessão tem no tópico. */
    async function combinacoes(quem: Claims | null, topico: string): Promise<string> {
      const pode: string[] = []
      for (const [sigla, ext, op] of COMBINACOES) if (await comoCanal(db, quem, topico, ext, op)) pode.push(sigla)
      return pode.join(' ')
    }
    /** Payload publicado esperado: exatamente estas chaves, com o id posto pelo realtime.send. */
    const payload = (tipo: string, remetente: string, sdp: string | null = sdpDe(tipo)) => ({
      tipo, sessao: SESSAO_DE_VIDEO, ...(sdp === null ? {} : { sdp }), remetente, id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
    const publicada = (topico: string, p: Record<string, unknown>) => ({ topic: topico, event: 'sinal', private: true, extension: 'broadcast', payload: p })
    /** Câmera nova com sessão anônima própria (criada como superusuário). */
    async function novaCamera(rotulo: string): Promise<{ id: string; sessao: Claims }> {
      const sessao = await novaAnonima()
      const id = (await db.query<{ id: string }>(
        `insert into public.dispositivos (tipo, rotulo, usuario_anonimo_id, pareado_em) values ('camera', $1, $2, now()) returning id`, [rotulo, sessao.sub],
      )).rows[0].id
      return { id, sessao }
    }
    /** Roda o comando como superusuário num savepoint e devolve o código e a restrição do erro. */
    async function recusaComoDono(sql: string, params: unknown[] = []): Promise<[string | undefined, string | undefined]> {
      await db.exec('savepoint recusa')
      try {
        await db.query(sql, params)
      } catch (e) {
        await db.exec('rollback to savepoint recusa')
        return [codigoDoErro(e as Error), (e as { constraint?: string }).constraint]
      }
      await db.exec('release savepoint recusa')
      return [undefined, undefined]
    }
    /** Papel de teste que imita o postgres real (F16, F17): BYPASSRLS, uso de realtime e auth, select/insert/update em
     * realtime.messages, EXECUTE em realtime.send, sem participação em supabase_realtime_admin. Criado na transação. */
    async function criarPapelQueImitaOPostgres(nome: string, bypassrls = true): Promise<void> {
      await db.exec(`create role ${nome} nologin ${bypassrls ? 'bypassrls' : 'nobypassrls'};
        grant usage on schema realtime, auth to ${nome};
        grant select, insert, update on realtime.messages to ${nome};
        grant execute on function realtime.send(jsonb, text, text, boolean) to ${nome};`)
      const r = await db.query<{ dono: boolean; bypass: boolean }>(
        `select pg_has_role($1, 'supabase_realtime_admin', 'USAGE') as dono, rolbypassrls as bypass from pg_roles where rolname = $1`, [nome])
      expect(r.rows).toEqual([{ dono: false, bypass: bypassrls }])
    }
    const guia = () => Object.values(import.meta.glob('../README.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0]
    const normal = (t: string) => t.replace(/\s+/g, ' ').trim()

    beforeEach(async () => {
      await definirTeste(ID_EPISODIO)
    })

    test('e4-camera-envia-oferta-ao-obs', async () => {
      expect(await resultado(camera, 'oferta')).toBe('enviado')
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toEqual([publicada(TOPICO_OBS, payload('oferta', UID_SESSAO_CAMERA))])
      expect(Object.keys((await mensagensPublicadas(db, TOPICO_OBS))[0].payload!).sort()).toEqual(['id', 'remetente', 'sdp', 'sessao', 'tipo'])
      expect(await totalDeMensagens()).toBe(1) // nada em outro tópico
    })

    test('e4-obs-envia-resposta-a-camera', async () => {
      for (const tipo of ['resposta', 'pronto', 'encerrar']) expect([tipo, await resultado(obsCamera, tipo)]).toEqual([tipo, 'enviado'])
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual(
        ['resposta', 'pronto', 'encerrar'].map((tipo) => publicada(TOPICO_CAMERA, payload(tipo, UID_SESSAO_OBS_CAMERA))),
      )
      expect(await totalDeMensagens()).toBe(3)
      // A câmera também encerra (a câmera oferece e encerra; o obs_camera responde, pede e encerra).
      expect(await resultado(camera, 'encerrar')).toBe('enviado')
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toEqual([publicada(TOPICO_OBS, payload('encerrar', UID_SESSAO_CAMERA))])
    })

    test('e4-remetente-posto-pelo-servidor', async () => {
      // O SDP traz o texto "remetente" com outro uid: vai como texto dentro de sdp; o remetente é o auth.uid() da chamada.
      const sdp = `${SDP}a=x-teste:"remetente":"${UID_ANA}"${CRLF}`
      expect(await resultado(camera, 'oferta', sdp)).toBe('enviado')
      const [m] = await mensagensPublicadas(db, TOPICO_OBS)
      expect(m.payload).toEqual(payload('oferta', UID_SESSAO_CAMERA, sdp))
      // A assinatura só tem tipo, sessão e SDP: o cliente não tem como passar outro campo (nem um quarto parâmetro).
      const r = await db.query<{ a: string }>(
        `select pg_get_function_arguments(p.oid) as a from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'enviar_sinal_de_video'`)
      expect(r.rows).toEqual([{ a: 'p_tipo text, p_sessao uuid, p_sdp text' }])
      const quatro = erro(await comoSessao(db, camera, 'select public.enviar_sinal_de_video($1, $2, $3, $4)', ['oferta', SESSAO_DE_VIDEO, SDP, UID_ANA]))
      expect(codigoDoErro(quatro)).toBe('42883')
      expect(await totalDeMensagens()).toBe(1)
    })

    const TIPO_PELO_LADO: [string, 'camera' | 'obs_camera', string | null, string | null, string | null][] = [
      ['camera manda resposta', 'camera', 'resposta', SDP, SESSAO_DE_VIDEO],
      ['camera manda pronto', 'camera', 'pronto', null, SESSAO_DE_VIDEO],
      ['obs_camera manda oferta', 'obs_camera', 'oferta', SDP, SESSAO_DE_VIDEO],
      ['tipo desconhecido', 'camera', 'candidato', null, SESSAO_DE_VIDEO],
      ['tipo nulo', 'camera', null, null, SESSAO_DE_VIDEO],
      ['oferta sem SDP', 'camera', 'oferta', null, SESSAO_DE_VIDEO],
      ['resposta sem SDP', 'obs_camera', 'resposta', null, SESSAO_DE_VIDEO],
      ['pronto com SDP', 'obs_camera', 'pronto', SDP, SESSAO_DE_VIDEO],
      ['encerrar com SDP', 'camera', 'encerrar', SDP, SESSAO_DE_VIDEO],
      ['SDP de 12 001 caracteres', 'camera', 'oferta', `v=0${CRLF}${'a'.repeat(11_996)}`, SESSAO_DE_VIDEO],
      ['SDP sem v=0\\r\\n', 'camera', 'oferta', `o=- 1 2 IN IP4 127.0.0.1${CRLF}`, SESSAO_DE_VIDEO],
      ['SDP com v=0 e só \\n', 'camera', 'oferta', 'v=0\no=- 1 2 IN IP4 127.0.0.1\n', SESSAO_DE_VIDEO],
      ['SDP com chr(1)', 'camera', 'oferta', `${SDP}a=x\u0001${CRLF}`, SESSAO_DE_VIDEO],
      ['SDP com tab', 'camera', 'oferta', `${SDP}a=x\t${CRLF}`, SESSAO_DE_VIDEO],
      ['SDP com caractere não ASCII', 'camera', 'oferta', `${SDP}s=câmera é${CRLF}`, SESSAO_DE_VIDEO],
      ['sessão nula', 'camera', 'oferta', SDP, null],
    ]
    test.each(TIPO_PELO_LADO)('e4-tipo-pelo-lado: %s', async (_nome, lado, tipo, sdp, sessaoDeVideo) => {
      expect(await resultado(lado === 'camera' ? camera : obsCamera, tipo, sdp, sessaoDeVideo)).toBe('erro 22023')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-tipo-pelo-lado: SDP de 12 000 caracteres passa (a fronteira do leitor do domínio)', async () => {
      const sdp = `v=0${CRLF}${'a'.repeat(11_995)}`
      expect(sdp).toHaveLength(12_000)
      expect(await resultado(camera, 'oferta', sdp)).toBe('enviado')
      expect((await mensagensPublicadas(db, TOPICO_OBS)).map((m) => m.payload?.sdp)).toEqual([sdp])
    })

    test.each(['anon', 'ana', 'bia', 'adm', 'estranho', 'solta', 'palco', 'revogado'])('e4-so-dispositivo-de-video: %s', async (nome) => {
      await cadastrarSessoesExtras()
      const r = erro(await enviar(sessao(nome), 'oferta'))
      if (nome === 'anon') expect(r.message).toBe('permission denied for function enviar_sinal_de_video')
      else expect(codigoDoErro(r)).toBe('42501')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-so-dispositivo-de-video: câmera revogada com sessão própria', async () => {
      const c2 = await novaCamera('Celular revogado')
      await db.query('update public.dispositivos set revogado_em = now() where id = $1', [c2.id])
      expect(await resultado(c2.sessao, 'oferta')).toBe('erro 42501')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-sinal-so-com-episodio-ativo', async () => {
      const passos: [string, () => Promise<unknown>][] = [
        ['sem episódio ativo', () => definirTeste(null)],
        ['modo teste', () => definirTeste(ID_EPISODIO)],
        ['ao vivo', async () => linhas(await comoSessao(db, ana, 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]))],
        ['encerrado', async () => linhas(await comoSessao(db, ana, 'select public.encerrar_ao_vivo($1)', [ID_EPISODIO]))],
      ]
      const visto: [string, string, boolean, boolean][] = []
      for (const [nome, passo] of passos) {
        await passo()
        visto.push([nome, await resultado(camera, 'oferta'), await recebe(camera, TOPICO_CAMERA), await recebe(obsCamera, TOPICO_OBS)])
      }
      expect(visto).toEqual([
        ['sem episódio ativo', 'erro 55000', false, false],
        ['modo teste', 'enviado', true, true],
        ['ao vivo', 'enviado', true, true],
        ['encerrado', 'erro 55000', false, false],
      ])
      expect(await totalDeMensagens()).toBe(2)
    })

    test('e4-sem-par', async () => {
      await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_OBS_CAMERA])
      expect(await resultado(camera, 'oferta')).toBe('sem_par')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-camera-revogada-fecha-o-video', async () => {
      expect([await recebe(camera, TOPICO_CAMERA), await recebe(obsCamera, TOPICO_OBS)]).toEqual([true, true]) // controle
      linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_CAMERA]))
      expect([await resultado(camera, 'oferta'), await recebe(camera, TOPICO_CAMERA)]).toEqual(['erro 42501', false])
      // O obs_camera continua pareado, mas a câmera dele está revogada: nem envia nem recebe.
      expect([await resultado(obsCamera, 'resposta'), await recebe(obsCamera, TOPICO_OBS)]).toEqual(['erro 55000', false])
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-obs-camera-revogada', async () => {
      linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_OBS_CAMERA]))
      expect([await resultado(obsCamera, 'resposta'), await recebe(obsCamera, TOPICO_OBS)]).toEqual(['erro 42501', false])
      expect(await recebe(camera, TOPICO_CAMERA)).toBe(true)
      expect(await resultado(camera, 'oferta')).toBe('sem_par')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-repareamento-reusa-a-camera (I6)', async () => {
      const { dispositivo, codigo } = await criarCodigo('camera', null, ID_CAMERA)
      expect(dispositivo).toBe(ID_CAMERA)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'camera')).dispositivo).toBe(ID_CAMERA)
      const topicoNovo = `video:${nova.sub}`
      expect(await resultado(nova, 'oferta')).toBe('enviado')
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toEqual([publicada(TOPICO_OBS, payload('oferta', nova.sub))])
      expect(await combinacoes(nova, topicoNovo)).toBe('rb rp')
      // A sessão antiga: a função recusa e o tópico antigo fica fechado (receber e enviar).
      expect(await resultado(camera, 'oferta')).toBe('erro 42501')
      expect(await combinacoes(camera, TOPICO_CAMERA)).toBe('')
      expect(await combinacoes(nova, TOPICO_CAMERA)).toBe('') // nem a sessão nova entra no tópico antigo
      // A resposta do obs_camera vai para a sessão nova, nunca para o tópico antigo.
      expect(await resultado(obsCamera, 'resposta')).toBe('enviado')
      expect(await mensagensPublicadas(db, topicoNovo)).toEqual([publicada(topicoNovo, payload('resposta', UID_SESSAO_OBS_CAMERA))])
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual([])
    })

    test('e4-repareamento-reusa-o-obs-camera (I6)', async () => {
      const { dispositivo, codigo } = await criarCodigo('obs_camera', null, ID_OBS_CAMERA)
      expect(dispositivo).toBe(ID_OBS_CAMERA)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'obs_camera')).dispositivo).toBe(ID_OBS_CAMERA)
      const topicoNovo = `video:${nova.sub}`
      expect(await resultado(camera, 'oferta')).toBe('enviado')
      expect(await mensagensPublicadas(db, topicoNovo)).toEqual([publicada(topicoNovo, payload('oferta', UID_SESSAO_CAMERA))])
      expect(await combinacoes(nova, topicoNovo)).toBe('rb rp')
      expect(await resultado(obsCamera, 'resposta')).toBe('erro 42501')
      expect(await combinacoes(obsCamera, TOPICO_OBS)).toBe('')
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toEqual([])
      expect(await resultado(nova, 'resposta')).toBe('enviado')
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual([publicada(TOPICO_CAMERA, payload('resposta', nova.sub))])
    })

    test('e4-video-de-outra-camera', async () => {
      const c2 = await novaCamera('Celular 2')
      // C2 sem obs_camera: sem par (o obs_camera semeado é da câmera semeada).
      expect(await resultado(c2.sessao, 'oferta')).toBe('sem_par')
      expect(await totalDeMensagens()).toBe(0)
      // Um obs_camera de C2 com o semeado ativo: o índice recusa (um obs_camera não revogado no banco).
      const o2 = await novaAnonima()
      const INSERE_O2 = `insert into public.dispositivos (tipo, rotulo, camera_id, usuario_anonimo_id, pareado_em) values ('obs_camera', 'PC 2', $1, $2, now())`
      expect(await recusaComoDono(INSERE_O2, [c2.id, o2.sub])).toEqual(['23505', UM_OBS_CAMERA])
      // Com o semeado revogado, O2 entra: a oferta de C2 vai só para O2; a câmera semeada fica sem par.
      await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_OBS_CAMERA])
      await db.query(INSERE_O2, [c2.id, o2.sub])
      expect(await resultado(c2.sessao, 'oferta')).toBe('enviado')
      const topicoO2 = `video:${o2.sub}`
      expect(await mensagensPublicadas(db, topicoO2)).toEqual([publicada(topicoO2, payload('oferta', c2.sessao.sub))])
      expect(await totalDeMensagens()).toBe(1)
      expect(await resultado(camera, 'oferta')).toBe('sem_par')
      expect(await recebe(o2, topicoO2)).toBe(true)
      expect(await recebe(o2, TOPICO_OBS)).toBe(false)
      // A resposta de O2 vai para C2, não para a câmera semeada.
      expect(await resultado(o2, 'resposta')).toBe('enviado')
      expect(await mensagensPublicadas(db, `video:${c2.sessao.sub}`)).toHaveLength(1)
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual([])
    })

    test('e4-realtime-send-direto-negado', async () => {
      // Uma linha legítima no tópico da câmera, publicada pela função; a câmera consegue lê-la (a política de select vale).
      expect(await resultado(obsCamera, 'resposta')).toBe('enviado')
      await db.query(`select set_config('realtime.topic', $1, true)`, [TOPICO_CAMERA])
      expect(linhas(await comoSessao<{ n: number }>(db, camera, 'select count(*)::int as n from realtime.messages where topic = $1', [TOPICO_CAMERA]))).toEqual([{ n: 1 }])
      const antes = (await mensagensPublicadas(db, TOPICO_CAMERA)).map((m) => m.payload)
      // realtime.send chamado direto como authenticated: a política de insert nega e o realtime.send só avisa (F19).
      for (const topico of [TOPICO_OBS, TOPICO_CAMERA]) {
        linhas(await comoSessao(db, camera, `select realtime.send('{"tipo":"oferta"}'::jsonb, 'sinal', $1, true)`, [topico]))
      }
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toEqual([])
      expect(await totalDeMensagens()).toBe(1)
      // O motivo, sem o realtime.send no meio: o insert direto dá 42501; o update direto passa no privilégio (F16), mas
      // nenhuma política de update deixa linha passar: 0 linhas, sem erro.
      await db.query(`select set_config('realtime.topic', $1, true)`, [TOPICO_OBS])
      const ins = erro(await comoSessao(db, camera,
        `insert into realtime.messages (topic, extension, payload, event, private) values ($1, 'broadcast', '{}', 'sinal', true)`, [TOPICO_OBS]))
      expect([codigoDoErro(ins), ins.message]).toEqual(['42501', violaRls('messages')])
      await db.query(`select set_config('realtime.topic', $1, true)`, [TOPICO_CAMERA])
      expect(linhas(await comoSessao(db, camera, `update realtime.messages set payload = '{}' where topic like 'video:%' returning id`))).toEqual([])
      await db.query(`select set_config('realtime.topic', '', true)`)
      expect((await mensagensPublicadas(db, TOPICO_CAMERA)).map((m) => m.payload)).toEqual(antes)
      expect(await totalDeMensagens()).toBe(1)
    })

    /** Linhas gravadas pelo superusuário com o remetente e o tópico dados, n minutos atrás (fora da janela de 10 s). */
    async function semearSinais(topico: string, remetente: string, quantas: number, sdp: string | null = null, minutosAtras = 30): Promise<void> {
      await db.query(
        `insert into realtime.messages (topic, extension, event, private, payload, inserted_at)
         select $1, 'broadcast', 'sinal', true, jsonb_strip_nulls(jsonb_build_object('tipo', 'oferta', 'sessao', $2::text, 'sdp', $3::text, 'remetente', $4::text)),
                timezone('utc', now()) - make_interval(mins => $6)
         from generate_series(1, $5)`,
        [topico, SESSAO_DE_VIDEO, sdp, remetente, quantas, minutosAtras],
      )
    }

    test('e4-limite-de-sinais: 10 em 10 s e 600 por hora', async () => {
      // Fuso da sessão fora de UTC (revisão, N3): inserted_at é UTC sem fuso, e a contagem compara com timezone('utc', now()).
      await db.query(`select set_config('timezone', 'America/Sao_Paulo', true)`)
      for (let i = 1; i <= 10; i += 1) expect([i, await resultado(camera, 'oferta')]).toEqual([i, 'enviado'])
      const r = erro(await enviar(camera, 'oferta'))
      expect([codigoDoErro(r), r.message]).toEqual(['54000', LIMITE])
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toHaveLength(10)
      // Recuo das 10 linhas para 11 s antes do agora da transação: saem da janela de 10 s.
      await db.query(`update realtime.messages set inserted_at = timezone('utc', now()) - interval '11 seconds' where topic = $1`, [TOPICO_OBS])
      expect(await resultado(camera, 'oferta')).toBe('enviado')
      // 600 na última hora (11 + 589 semeadas há 30 min): a próxima é recusada, oferta ou encerrar.
      await semearSinais(TOPICO_OBS, UID_SESSAO_CAMERA, 589)
      expect(await resultado(camera, 'oferta')).toBe('erro 54000')
      expect(await resultado(camera, 'encerrar')).toBe('erro 54000')
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toHaveLength(600)
      // Linhas com mais de 1 hora não contam.
      await db.query(`update realtime.messages set inserted_at = timezone('utc', now()) - interval '61 minutes' where topic = $1`, [TOPICO_OBS])
      expect(await resultado(camera, 'oferta')).toBe('enviado')
    })

    test('e4-limite-de-sinais: teto de 1 000 000 caracteres de SDP por hora', async () => {
      await semearSinais(TOPICO_OBS, UID_SESSAO_CAMERA, 100, `v=0${CRLF}${'a'.repeat(9_995)}`) // 100 × 10 000 = 1 000 000
      expect(await resultado(camera, 'oferta')).toBe('erro 54000')
      expect(await resultado(camera, 'encerrar')).toBe('enviado') // sem SDP: 1 000 000 + 0 não passa do teto; 101 linhas < 600
      // Controle da fronteira: com 1 caractere a menos no total, uma oferta que completa exatamente o teto passa.
      await db.query(`delete from realtime.messages where topic = $1 and payload ->> 'tipo' = 'encerrar'`, [TOPICO_OBS])
      await db.query(`update realtime.messages set payload = jsonb_set(payload, '{sdp}', to_jsonb(left(payload ->> 'sdp', 10000 - $2)))
        where id = (select id from realtime.messages where topic = $1 limit 1)`, [TOPICO_OBS, SDP.length])
      expect(await resultado(camera, 'oferta')).toBe('enviado')
    })

    test('e4-limite-de-sinais: outro remetente no mesmo tópico não conta (a sessão antiga)', async () => {
      for (let i = 1; i <= 10; i += 1) expect(await resultado(camera, 'oferta')).toBe('enviado')
      await semearSinais(TOPICO_OBS, UID_SESSAO_CAMERA, 600, `v=0${CRLF}${'a'.repeat(9_995)}`)
      expect(await resultado(camera, 'oferta')).toBe('erro 54000') // controle: a sessão antiga está no limite
      const { codigo } = await criarCodigo('camera', null, ID_CAMERA)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'camera')).resultado).toBe('pareado')
      expect(await resultado(nova, 'oferta')).toBe('enviado')
    })

    test('e4-limite-usa-o-indice', async () => {
      // A consulta da contagem, com os valores no lugar das variáveis (o mesmo texto da função).
      const CONTA = `select count(*) filter (where m.inserted_at > timezone('utc', now()) - interval '10 seconds'),
             count(*), coalesce(sum(length(m.payload ->> 'sdp')), 0)
        from realtime.messages m
        where m.topic = 'video:${UID_SESSAO_OBS_CAMERA}' and m.extension = 'broadcast' and m.private
          and m.inserted_at > timezone('utc', now()) - interval '1 hour'
          and m.payload ->> 'remetente' = '${UID_SESSAO_CAMERA}'`
      // O índice da partição herdado de messages_replay_index (no Realtime, cada partição diária tem o seu).
      const filho = (await db.query<{ n: string }>(
        `select c.relname as n from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = 'realtime.messages_replay_index'::regclass`)).rows
      expect(filho).toHaveLength(1)
      await semearSinais(TOPICO_OBS, UID_SESSAO_CAMERA, 50)
      await semearSinais('estudio', UID_SESSAO_CAMERA, 50)
      const plano = async () => (await db.query<{ 'QUERY PLAN': string }>(`explain ${CONTA}`)).rows.map((l) => l['QUERY PLAN']).join('\n')
      // Com poucas linhas o PGlite pode preferir a leitura sequencial (registrado no VER-050); sem ela, o índice serve.
      await db.query(`select set_config('enable_seqscan', 'off', true)`)
      const semSeq = await plano()
      await db.query(`select set_config('enable_seqscan', 'on', true)`)
      expect(semSeq).toContain(filho[0].n)
      // E serve pelas duas primeiras colunas (tópico e inserted_at), não só pelo predicado parcial (revisão, N1).
      expect(semSeq).toMatch(/Index Cond: \(\(topic = 'video:[^']+'::text\) AND \(inserted_at > /)
    })

    test('e4-funcao-publica-pelo-dono', async () => {
      // Na simulação: a função (dona postgres_sim, SECURITY DEFINER) grava pela participação do postgres_sim no dono de
      // realtime.messages (a RLS não vale para o dono), sem BYPASSRLS.
      const sim = await db.query<{ dono: boolean; bypass: boolean }>(
        `select pg_has_role('postgres_sim', 'supabase_realtime_admin', 'USAGE') as dono, rolbypassrls as bypass from pg_roles where rolname = 'postgres_sim'`)
      expect(sim.rows).toEqual([{ dono: true, bypass: false }])
      expect(await resultado(camera, 'oferta')).toBe('enviado')
      expect(await mensagensPublicadas(db, TOPICO_OBS)).toHaveLength(1)
      // O caminho real (F16, F17): o mesmo realtime.send rodado por um papel que imita o postgres (INSERT + BYPASSRLS, sem
      // ser dono), com as claims de uma sessão de câmera, grava; o mesmo papel sem BYPASSRLS não grava (a política nega).
      const ENVIO = `select realtime.send(jsonb_build_object('tipo', 'oferta', 'remetente', auth.uid()), 'sinal', $1, true)`
      for (const [nome, bypass, esperado] of [['postgres_real_teste', true, 1], ['postgres_sem_bypass_teste', false, 0]] as const) {
        await criarPapelQueImitaOPostgres(nome, bypass)
        const topico = `video:${nome}`
        await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(camera)])
        await db.exec(`set local role ${nome}`)
        await db.query(ENVIO, [topico])
        await db.exec('reset role')
        await db.query(`select set_config('request.jwt.claims', '', true)`)
        const m = await mensagensPublicadas(db, topico)
        expect([nome, m.length]).toEqual([nome, esperado])
        if (esperado) expect(m[0].payload).toMatchObject({ tipo: 'oferta', remetente: UID_SESSAO_CAMERA })
      }
    })

    test('e4-par-de-um-nao-camera (N2)', async () => {
      // Um obs_camera cujo camera_id aponta para um dispositivo que não é câmera (o palco), criado como dono (a função
      // criar_codigo_pareamento recusa, mas o banco não): nem recebe no próprio tópico nem sinaliza (guarda c.tipo = 'camera').
      await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_OBS_CAMERA])
      const o3 = await novaAnonima()
      await db.query(
        `insert into public.dispositivos (tipo, rotulo, camera_id, usuario_anonimo_id, pareado_em) values ('obs_camera', 'PC do palco', $1, $2, now())`,
        [ID_PALCO, o3.sub])
      expect(await dispositivoDe(o3)).toHaveLength(1) // controle: é um dispositivo ativo
      expect(await combinacoes(o3, `video:${o3.sub}`)).toBe('')
      for (const tipo of ['pronto', 'resposta', 'encerrar']) expect([tipo, await resultado(o3, tipo)]).toEqual([tipo, 'erro 55000'])
      expect(await mensagensPublicadas(db, `video:${UID_SESSAO_PALCO}`)).toEqual([])
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e4-um-obs-camera-ativo (I6)', async () => {
      const contagens = async () => [await contar('dispositivos'), await contar('codigos_pareamento')]
      const antes = await contagens()
      const r = erro(await comoSessao(db, adm, CRIA, ['obs_camera', 'PC 2', null, ID_CAMERA]))
      expect([codigoDoErro(r), (r as { constraint?: string }).constraint]).toEqual(['23505', UM_OBS_CAMERA])
      const c2 = await novaCamera('Celular 2')
      const antesC2 = await contagens()
      const r2 = erro(await comoSessao(db, adm, CRIA, ['obs_camera', 'PC 2', null, c2.id]))
      expect([codigoDoErro(r2), (r2 as { constraint?: string }).constraint]).toEqual(['23505', UM_OBS_CAMERA])
      expect(await contagens()).toEqual(antesC2)
      expect(antesC2).toEqual([antes[0] + 1, antes[1]])
      // Com o semeado revogado, um obs_camera novo entra (pendente também conta como ativo).
      linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_OBS_CAMERA]))
      const novo = await criarCodigo('obs_camera', 'PC 3', null, ID_CAMERA, adm)
      // Parear de novo o obs_camera revogado com outro ativo: 23505 no pareamento, e o código continua sem uso.
      const antigo = await criarCodigo('obs_camera', null, ID_OBS_CAMERA)
      const s = await novaAnonima()
      const r3 = erro(await comoSessao(db, s, PAREIA, [antigo.codigo, 'obs_camera']))
      expect([codigoDoErro(r3), (r3 as { constraint?: string }).constraint]).toEqual(['23505', UM_OBS_CAMERA])
      expect(await usadoEm(ID_OBS_CAMERA)).toEqual([null])
      expect(await dispositivoDe(s)).toEqual([])
      const ativos = (await db.query<{ id: string }>(`select id from public.dispositivos where tipo = 'obs_camera' and revogado_em is null`)).rows
      expect(ativos).toEqual([{ id: novo.dispositivo }])
    })

    test('e4-limite-com-trava (N10)', async () => {
      const TRAVAS = `select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted and mode = 'ExclusiveLock'
        and ((classid::int8 << 32) | objid::int8) = hashtext('enviar_sinal_de_video:' || $1::text)::int8 and objsubid = 1`
      const travas = async (uid: string) => (await db.query<{ n: number }>(TRAVAS, [uid])).rows[0].n
      expect(await travas(UID_SESSAO_CAMERA)).toBe(0)
      await db.exec('savepoint trava')
      expect(await resultado(camera, 'oferta')).toBe('enviado')
      // A trava de transação da câmera fica até o fim da transação (o comoSessao já liberou o próprio savepoint).
      expect(await travas(UID_SESSAO_CAMERA)).toBe(1)
      expect(await travas(UID_SESSAO_OBS_CAMERA)).toBe(0) // por remetente
      await db.exec('rollback to savepoint trava')
      expect(await travas(UID_SESSAO_CAMERA)).toBe(0)
    })

    /** Consulta de limpeza do guia (supabase/README.md, "Vídeo da câmera (E4)"): apaga só o conteúdo dos sinais antigos. */
    const LIMPA_SINAIS_ANTIGOS = `update realtime.messages set payload = jsonb_build_object('tipo', 'apagado') where topic like 'video:%' and inserted_at < timezone('utc', now()) - interval '1 hour';`

    test('e4-guia-limpa-sinais-antigos (I8)', async () => {
      expect(normal(guia())).toContain(normal(LIMPA_SINAIS_ANTIGOS))
      await criarPapelQueImitaOPostgres('postgres_real_teste')
      for (const papelDoEditor of ['postgres_real_teste', DONO_MIGRACAO]) {
        await db.query('delete from realtime.messages')
        await semearSinais(TOPICO_OBS, UID_SESSAO_CAMERA, 1, SDP, 120) // sinal de 2 h
        await semearSinais(TOPICO_CAMERA, UID_SESSAO_OBS_CAMERA, 1, SDP, 1) // sinal de 1 min
        await semearSinais('estudio', UID_SESSAO_CAMERA, 1, SDP, 120) // outro tópico
        const retrato = async () => (await db.query<{ topic: string; payload: Record<string, unknown>; t: number }>(
          'select topic, payload, tableoid::int as t from realtime.messages order by topic')).rows
        const antes = await retrato()
        await db.exec(`set local role ${papelDoEditor}`)
        await db.query(LIMPA_SINAIS_ANTIGOS)
        await db.exec('reset role')
        const depois = await retrato()
        expect([papelDoEditor, depois.map((l) => l.topic)]).toEqual([papelDoEditor, antes.map((l) => l.topic)])
        const linhaDe = (r: typeof antes, topico: string) => r.find((l) => l.topic === topico)!
        expect(linhaDe(depois, TOPICO_OBS).payload).toEqual({ tipo: 'apagado' })
        expect(linhaDe(depois, TOPICO_OBS).t).toBe(linhaDe(antes, TOPICO_OBS).t) // mesma partição
        expect(linhaDe(depois, TOPICO_CAMERA)).toEqual(linhaDe(antes, TOPICO_CAMERA))
        expect(linhaDe(depois, 'estudio')).toEqual(linhaDe(antes, 'estudio'))
      }
      // O delete com o mesmo filtro, pelo papel que imita o postgres real, dá 42501 (sem DELETE em realtime.messages: F17).
      await db.exec('savepoint apaga')
      await db.exec('set local role postgres_real_teste')
      const apaga = await db.query(`delete from realtime.messages where topic like 'video:%' and inserted_at < timezone('utc', now()) - interval '1 hour'`)
        .then(() => null, (e: Error) => e)
      await db.exec('rollback to savepoint apaga')
      expect(apaga && [codigoDoErro(apaga), apaga.message]).toEqual(['42501', 'permission denied for table messages'])
    })

    /** Passo 2 do guia "Vídeo da câmera (E4)": contagem de obs_camera não revogados antes de aplicar a migração. */
    const CONTA_OBS_CAMERAS = `select count(*) from public.dispositivos where tipo = 'obs_camera' and revogado_em is null;`
    /** Com dois ou mais, revoga todos menos o pareado por último. */
    const REVOGA_OBS_CAMERAS_QUE_SOBRAM = `update public.dispositivos set revogado_em = now()
  where tipo = 'obs_camera' and revogado_em is null
    and id <> (select d.id from public.dispositivos d where d.tipo = 'obs_camera' and d.revogado_em is null order by d.pareado_em desc nulls last limit 1);`
    /** E apaga os códigos pendentes dos revogados (parear com um deles limparia revogado_em). */
    const APAGA_CODIGOS_DOS_OBS_CAMERAS_REVOGADOS = `delete from public.codigos_pareamento c using public.dispositivos d
  where d.id = c.dispositivo_id and d.tipo = 'obs_camera' and d.revogado_em is not null and c.usado_em is null;`

    test('e4-guia-conta-obs-cameras', async () => {
      for (const sql of [CONTA_OBS_CAMERAS, REVOGA_OBS_CAMERAS_QUE_SOBRAM, APAGA_CODIGOS_DOS_OBS_CAMERAS_REVOGADOS]) {
        expect(normal(guia())).toContain(normal(sql))
      }
      // O banco antes da migração (o índice tirado nesta transação): dois obs_camera ativos, um com código pendente.
      await db.query(`drop index public.${UM_OBS_CAMERA}`)
      const sobra = (await db.query<{ id: string }>(
        `insert into public.dispositivos (tipo, rotulo, camera_id) values ('obs_camera', 'PC pendente', $1) returning id`, [ID_CAMERA])).rows[0].id
      await db.query(`insert into public.codigos_pareamento (dispositivo_id, codigo_hash) values ($1, 'h')`, [sobra])
      await db.exec('set local role postgres_sim')
      expect((await db.query<{ count: number }>(CONTA_OBS_CAMERAS)).rows.map((l) => Number(l.count))).toEqual([2]) // a contagem acusa
      await db.query(REVOGA_OBS_CAMERAS_QUE_SOBRAM)
      await db.query(APAGA_CODIGOS_DOS_OBS_CAMERAS_REVOGADOS)
      expect((await db.query<{ count: number }>(CONTA_OBS_CAMERAS)).rows.map((l) => Number(l.count))).toEqual([1])
      await db.exec('reset role')
      expect((await db.query<{ id: string }>(`select id from public.dispositivos where tipo = 'obs_camera' and revogado_em is null`)).rows)
        .toEqual([{ id: ID_OBS_CAMERA }]) // o pareado fica
      expect(await usadoEm(sobra)).toEqual([])
      await db.query(`create unique index ${UM_OBS_CAMERA} on public.dispositivos (tipo) where tipo = 'obs_camera' and revogado_em is null`)
    })

    test('e4-funcao-que-libera-tudo-e-pega (N5)', async () => {
      // Uma pode_usar_canal que devolva true passa nas duas checagens (mesmo oid); só os testes de banco a pegam.
      const linhaDaCamera = MATRIZ_DO_CANAL.find(([n]) => n === 'camera')![1]
      expect(await permissoesNoCanal(camera)).toEqual(linhaDaCamera) // controle
      await db.query(`create or replace function public.pode_usar_canal(p_topico text, p_extensao text, p_enviar boolean)
        returns boolean language sql stable security definer set search_path = '' as $$ select true $$`)
      const solto = await permissoesNoCanal(camera)
      expect(solto).not.toEqual(linhaDaCamera)
      expect(solto.video_da_obs).toBe('rb rp eb ep es')
      expect(await recebe(camera, TOPICO_OBS)).toBe(true) // a recepção que e4-repareamento e e4-video-de-outra-camera negam
    })
  })

  // ===== E5 (PLA-006, Tarefa 3; VER-060): gestos =====
  // Os gestos saem por public.enviar_gesto (D2): a sessão, o episódio ativo, a câmera não revogada, quem reconhece (D5), o
  // interruptor e o intervalo do servidor (D3) são conferidos a cada chamada, o remetente e o dispositivo são postos pelo
  // servidor e o gesto sai por realtime.send para gestos:<uid da sessão do palco>, em que só a própria sessão recebe e ninguém
  // envia. O interruptor muda por public.definir_gestos_ligados (D4), que avisa (sem valor) até 5 sessões, com limite global
  // só para ligar. "Publica" = uma linha em realtime.messages com private e extension 'broadcast' (mensagensPublicadas). Fica
  // dentro do bloco da E3 para reusar as sessões, o pareamento e a matriz do canal. Episódio em modo teste, salvo dito.
  describe('E5 — gestos', () => {
    const ENVIA_GESTO = 'select public.enviar_gesto($1, $2) as r'
    const DEFINE = 'select public.definir_gestos_ligados($1, $2) as r'
    const RECONHECER = 'select public.definir_reconhecimento($1, $2)'
    const SITUACAO = 'select ligados, reconhecer_aqui from public.situacao_dos_gestos()'
    const GESTO_ID = '22222222-2222-4222-8222-222222222222'
    const OUTRO_GESTO_ID = '33333333-3333-4333-8333-333333333333'
    /** Um id que nenhum episódio nem dispositivo tem. */
    const ID_OUTRO_INEXISTENTE = '00000000-0000-4000-8000-00000000c1ff'
    const TOPICO_PALCO = `gestos:${UID_SESSAO_PALCO}`
    const TOPICO_CAMERA = `gestos:${UID_SESSAO_CAMERA}`
    const TOPICO_OBS = `gestos:${UID_SESSAO_OBS_CAMERA}`
    /** Os três destinos semeados do aviso, na ordem da função (palco, obs_camera, câmeras). */
    const DESTINOS = [TOPICO_PALCO, TOPICO_OBS, TOPICO_CAMERA]
    const UM_ID = expect.stringMatching(/^[0-9a-f-]{36}$/)
    const resposta = (r: { r: unknown }[] | Error) => (r instanceof Error ? `erro ${codigoDoErro(r)}` : String(r[0].r))
    /** O resultado de enviar_gesto ('enviado', 'intervalo', 'desligados', 'sem_palco') ou o código do erro. */
    const gesto = async (quem: Claims | null, g: string | null = 'Victory', id: string | null = GESTO_ID) =>
      resposta(await comoSessao<{ r: string }>(db, quem, ENVIA_GESTO, [id, g]))
    /** O valor devolvido por definir_gestos_ligados ('true'/'false') ou o código do erro. */
    const definir = async (quem: Claims | null, ligado: boolean | null, episodio: string | null = ID_EPISODIO) =>
      resposta(await comoSessao<{ r: boolean }>(db, quem, DEFINE, [episodio, ligado]))
    const ligar = (v: boolean) => db.query('update public.episodios set gestos_ligados = $1 where id = $2', [v, ID_EPISODIO])
    const coluna = async (id = ID_EPISODIO) =>
      (await db.query<{ g: boolean }>('select gestos_ligados as g from public.episodios where id = $1', [id])).rows[0].g
    const reconhecerNo = (v: string | null) => db.query('update public.dispositivos set reconhecer_no = $1 where id = $2', [v, ID_CAMERA])
    const totalDeMensagens = async () => (await db.query<{ n: number }>('select count(*)::int as n from realtime.messages')).rows[0].n
    const recebe = (quem: Claims | null, topico: string) => comoCanal(db, quem, topico, 'broadcast', 'receber')
    async function combinacoes(quem: Claims | null, topico: string): Promise<string> {
      const pode: string[] = []
      for (const [sigla, ext, op] of COMBINACOES) if (await comoCanal(db, quem, topico, ext, op)) pode.push(sigla)
      return pode.join(' ')
    }
    const publicada = (topico: string, evento: string, p: Record<string, unknown>) =>
      ({ topic: topico, event: evento, private: true, extension: 'broadcast', payload: p })
    const doGesto = (g: string, dispositivo: string, remetente: string, gestoId = GESTO_ID) =>
      ({ tipo: 'gesto', gesto_id: gestoId, gesto: g, dispositivo, remetente, id: UM_ID })
    const aviso = (remetente: string) => ({ tipo: 'gestos_mudaram', remetente, id: UM_ID })
    /** Linhas gravadas pelo superusuário no tópico, com o evento e o remetente, `msAtras` ms antes do agora da transação. */
    async function semear(topico: string, evento: string, quantas: number, msAtras: number, remetente: string = UID_SESSAO_CAMERA): Promise<void> {
      await db.query(
        `insert into realtime.messages (topic, extension, event, private, payload, inserted_at)
         select $1, 'broadcast', $2, true, jsonb_build_object('tipo', $2::text, 'remetente', $3::text),
                timezone('utc', now()) - $5::int * interval '1 millisecond'
         from generate_series(1, $4)`,
        [topico, evento, remetente, quantas, msAtras],
      )
    }
    const MEIA_HORA_MS = 30 * 60 * 1000
    /** Recua os gestos do tópico do palco para `ms` antes do agora da transação (o mesmo now() que a função lê). */
    const recuarGestos = (ms: number, topico = TOPICO_PALCO) => db.query(
      `update realtime.messages set inserted_at = timezone('utc', now()) - $1::int * interval '1 millisecond' where topic = $2 and event = 'gesto'`,
      [ms, topico])
    /** Travas advisory de transação desta conexão com a chave hashtext(chave). */
    const TRAVAS = `select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted and mode = 'ExclusiveLock'
      and ((classid::int8 << 32) | objid::int8) = hashtext($1)::int8 and objsubid = 1`
    const travas = async (chave: string) => (await db.query<{ n: number }>(TRAVAS, [chave])).rows[0].n
    const migracaoDosGestos = () => MIGRACOES.find((m) => m.arquivo.endsWith('_gestos.sql'))!.sql
    const normal = (t: string) => t.replace(/\s+/g, ' ').trim()

    beforeEach(async () => {
      await definirTeste(ID_EPISODIO)
    })

    // ----- interruptor (D4) -----

    test.each(['ana', 'bia', 'adm'])('e5-definir-gestos-ligados: %s', async (nome) => {
      const quem = sessao(nome)!
      expect(await definir(quem, true)).toBe('true')
      expect(await coluna()).toBe(true)
      for (const t of DESTINOS) expect(await mensagensPublicadas(db, t)).toEqual([publicada(t, 'gestos_mudaram', aviso(quem.sub))])
      expect(await totalDeMensagens()).toBe(3) // nada em outro tópico
      expect(await definir(quem, false)).toBe('false')
      expect(await coluna()).toBe(false)
      expect(await totalDeMensagens()).toBe(6)
    })

    test('e5-aviso-sem-valor', async () => {
      expect(await definir(ana, true)).toBe('true')
      expect(await definir(bia, false)).toBe('false')
      const todas = (await db.query<{ payload: Record<string, unknown> }>('select payload from realtime.messages')).rows
      expect(todas).toHaveLength(6)
      for (const { payload } of todas) expect(Object.keys(payload).sort()).toEqual(['id', 'remetente', 'tipo']) // nenhum "ligados"
    })

    test.each(['estranho', 'solta', 'camera', 'palco', 'obs_camera', 'revogado', 'anon'])('e5-interruptor-so-membro: %s', async (nome) => {
      await cadastrarSessoesExtras()
      const r = await comoSessao(db, sessao(nome), DEFINE, [ID_EPISODIO, true])
      if (nome === 'anon') expect(erro(r).message).toBe('permission denied for function definir_gestos_ligados')
      else expect(codigoDoErro(erro(r))).toBe('42501')
      expect(await coluna()).toBe(false)
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e5-interruptor-so-no-ativo', async () => {
      const ID_ENCERRADO_E5 = '00000000-0000-4000-8000-00000000c107'
      await db.query(`insert into public.episodios (id, titulo) values ($1, 'Outro')`, [ID_OUTRO])
      await db.query(`insert into public.episodios (id, titulo, estado) values ($1, 'Encerrado', 'encerrado')`, [ID_ENCERRADO_E5])
      expect(await definir(ana, true, ID_OUTRO)).toBe('erro 55000') // outro episódio em rascunho
      expect(await definir(ana, true, ID_ENCERRADO_E5)).toBe('erro 55000') // encerrado
      expect(await definir(ana, true, ID_OUTRO_INEXISTENTE)).toBe('erro 55000') // inexistente
      expect(await definir(ana, null)).toBe('erro 22023')
      expect(await definir(ana, true, null)).toBe('erro 22023')
      await definirTeste(null)
      expect(await definir(ana, true)).toBe('erro 55000') // sem episódio ativo
      expect([await coluna(), await coluna(ID_OUTRO), await coluna(ID_ENCERRADO_E5)]).toEqual([false, false, false])
      expect(await totalDeMensagens()).toBe(0)
      // Controles: no modo teste e ao vivo, o ativo muda.
      await definirTeste(ID_EPISODIO)
      expect(await definir(ana, true)).toBe('true')
      linhas(await comoSessao(db, ana, 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]))
      expect(await definir(ana, false)).toBe('false')
    })

    test('e5-update-direto-negado', async () => {
      // D7 do PLA-004: authenticated só tem update (titulo, data) em episodios; gestos_ligados muda só pela função.
      const r = erro(await comoSessao(db, ana, 'update public.episodios set gestos_ligados = true where id = $1', [ID_EPISODIO]))
      expect([codigoDoErro(r), r.message]).toEqual(['42501', negado('episodios')])
      expect(await coluna()).toBe(false)
    })

    test('e5-limite-do-interruptor (I4, I10)', async () => {
      // 20 mudanças no minuto, de dois membros, alternando ligar e desligar: o limite é do projeto, não do membro.
      for (let i = 0; i < 20; i += 1) {
        const liga = i % 2 === 0
        expect([i, await definir(i % 4 < 2 ? ana : bia, liga)]).toEqual([i, String(liga)])
      }
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(20)
      const r = erro(await comoSessao(db, adm, DEFINE, [ID_EPISODIO, true]))
      expect([codigoDoErro(r), r.message]).toEqual(['54000', 'limite do interruptor'])
      expect(await coluna()).toBe(false)
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(20) // nada publicado
      // As 20 linhas recuadas para 61 s antes do agora da transação: saem do minuto (continuam na hora).
      await db.query(`update realtime.messages set inserted_at = timezone('utc', now()) - interval '61 seconds' where event = 'gestos_mudaram'`)
      expect(await definir(adm, true)).toBe('true')
      expect(await definir(ana, false)).toBe('false') // desligar não é limitado
      // 120 na última hora (22 recuadas + 98 de meia hora): o ligar seguinte é recusado; com 119, passa.
      await db.query(`update realtime.messages set inserted_at = timezone('utc', now()) - interval '61 seconds' where event = 'gestos_mudaram'`)
      await semear(TOPICO_PALCO, 'gestos_mudaram', 98, MEIA_HORA_MS, UID_ANA)
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(120)
      expect(await definir(adm, true)).toBe('erro 54000')
      await db.query(`delete from realtime.messages where id = (select id from realtime.messages where topic = $1 and inserted_at < timezone('utc', now()) - interval '10 minutes' limit 1)`, [TOPICO_PALCO])
      expect(await definir(adm, true)).toBe('true')
    })

    test('e5-gestos-nao-contam-no-limite (I11)', async () => {
      // 120 gestos na hora no tópico do palco (o primeiro destino), 20 deles no último minuto: não bloqueiam o ligar.
      await semear(TOPICO_PALCO, 'gesto', 100, MEIA_HORA_MS)
      await semear(TOPICO_PALCO, 'gesto', 20, 1000)
      expect(await definir(ana, true)).toBe('true')
      expect((await mensagensPublicadas(db, TOPICO_PALCO)).filter((m) => m.event === 'gestos_mudaram')).toEqual([
        publicada(TOPICO_PALCO, 'gestos_mudaram', aviso(UID_ANA)),
      ])
      // Controle: avisos no mesmo tópico contam (2 + 18 = 20 no minuto).
      expect(await definir(ana, false)).toBe('false')
      await semear(TOPICO_PALCO, 'gestos_mudaram', 18, 1000, UID_ANA)
      expect(await definir(adm, true)).toBe('erro 54000')
    })

    test('e5-desligar-nunca-limitado (I10)', async () => {
      await ligar(true)
      await semear(TOPICO_PALCO, 'gestos_mudaram', 20, 1000, UID_ANA)
      await semear(TOPICO_PALCO, 'gestos_mudaram', 100, MEIA_HORA_MS, UID_ANA)
      expect(await definir(ana, false)).toBe('false')
      expect(await coluna()).toBe(false)
      for (const t of DESTINOS) {
        expect((await mensagensPublicadas(db, t)).filter((m) => m.payload?.remetente === UID_ANA && m.payload?.id)).toEqual([
          publicada(t, 'gestos_mudaram', aviso(UID_ANA)),
        ])
      }
      expect(await definir(adm, true)).toBe('erro 54000') // controle: a cota está cheia para ligar
    })

    test('e5-mesmo-valor-nao-publica (I10)', async () => {
      expect(await definir(ana, false)).toBe('false') // já desligados: devolve sem gravar nem publicar
      expect(await totalDeMensagens()).toBe(0)
      expect(await definir(ana, true)).toBe('true')
      expect(await totalDeMensagens()).toBe(3) // uma linha por destino
      expect(await definir(bia, true)).toBe('true') // já ligados: devolve sem publicar
      expect(await totalDeMensagens()).toBe(3)
      // Nem conta: com a cota cheia, repetir "ligar" com os gestos ligados devolve true, sem 54000.
      await semear(TOPICO_PALCO, 'gestos_mudaram', 20, 1000, UID_ANA)
      expect(await definir(adm, true)).toBe('true')
      expect(await totalDeMensagens()).toBe(23)
    })

    test('e5-destinos-do-aviso', async () => {
      // Quatro câmeras pareadas: a semeada (a mais antiga) e três novas, com pareado_em diferentes.
      await db.query(`update public.dispositivos set pareado_em = now() - interval '1 hour' where id = $1`, [ID_CAMERA])
      const novas: string[] = []
      for (let i = 1; i <= 3; i += 1) {
        const s = await novaAnonima()
        await db.query(
          `insert into public.dispositivos (tipo, rotulo, usuario_anonimo_id, pareado_em) values ('camera', $1, $2, now() - $3::int * interval '1 minute')`,
          [`Celular ${i}`, s.sub, 40 - i * 10])
        novas.push(`gestos:${s.sub}`)
      }
      expect(await definir(ana, true)).toBe('true')
      const esperados = [TOPICO_PALCO, TOPICO_OBS, ...novas]
      for (const t of esperados) expect([t, (await mensagensPublicadas(db, t)).length]).toEqual([t, 1])
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual([]) // a quarta câmera, a mais antiga, fica de fora
      expect(await totalDeMensagens()).toBe(5)
      // Sem palco: a contagem do limite usa o tópico do obs_camera, o primeiro da ordem (2 + 18 = 20 no minuto).
      await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_PALCO])
      expect(await definir(ana, false)).toBe('false')
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toHaveLength(1) // com o palco fora, a quarta câmera entra
      await semear(TOPICO_OBS, 'gestos_mudaram', 18, 1000, UID_ANA)
      expect(await definir(adm, true)).toBe('erro 54000')
      await db.query(`delete from realtime.messages where id = (select id from realtime.messages where topic = $1 and payload ->> 'id' is null limit 1)`, [TOPICO_OBS])
      expect(await definir(adm, true)).toBe('true')
      // Sem destino nenhum: a coluna muda e nada é publicado nem contado.
      await db.query('update public.dispositivos set revogado_em = now() where revogado_em is null')
      const antes = await totalDeMensagens()
      expect(await definir(ana, false)).toBe('false')
      expect(await coluna()).toBe(false)
      expect(await definir(adm, true)).toBe('true')
      expect(await coluna()).toBe(true)
      expect(await totalDeMensagens()).toBe(antes)
    })

    test('e5-trava-antes-da-contagem (N1)', async () => {
      const CHAVE = 'definir_gestos_ligados'
      expect(await travas(CHAVE)).toBe(0)
      // A trava é tomada antes da leitura do valor e da contagem: até o "mesmo valor" (que devolve antes de contar) a toma.
      const casos: [string, () => Promise<unknown>, boolean, string][] = [
        ['mesmo valor', async () => undefined, false, 'false'],
        ['desligar', () => ligar(true), false, 'false'],
        ['ligar', () => ligar(false), true, 'true'],
      ]
      for (const [caso, preparar, valor, esperado] of casos) {
        await db.exec('savepoint trava')
        await preparar()
        expect([caso, await definir(ana, valor)]).toEqual([caso, esperado])
        expect([caso, await travas(CHAVE)]).toEqual([caso, 1]) // fica até o fim da transação
        expect([caso, await travas('enviar_gesto')]).toEqual([caso, 0])
        await db.exec('rollback to savepoint trava')
        expect(await travas(CHAVE)).toBe(0)
      }
    })

    test('e5-ordem-das-travas (N1, rodada 1 da revisão, C1)', async () => {
      // pg_locks não mostra a ordem (no fim da transação a trava está lá, venha antes ou depois): ela é conferida no corpo
      // instalado de cada função (pg_get_functiondef). A trava tem de vir antes de toda leitura que decide (o valor atual do
      // interruptor), das contagens (intervalo, limite) e da gravação (update, realtime.send): contar e gravar ficam atômicos
      // entre chamadas paralelas. A concorrência real não é reproduzível no PGlite (conexão única): VER-060, Riscos.
      const corpo = async (assinatura: string) =>
        (await db.query<{ d: string }>('select pg_get_functiondef($1::regprocedure) as d', [assinatura])).rows[0].d
      const posicao = (texto: string, trecho: string) => {
        const i = texto.indexOf(trecho)
        expect([trecho, i >= 0, texto.lastIndexOf(trecho) === i]).toEqual([trecho, true, true]) // uma vez só
        return i
      }
      const casos: [string, string, string[]][] = [
        ['public.enviar_gesto(uuid, public.gesto)', "pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('enviar_gesto'))", [
          'if exists (select 1 from realtime.messages m', // intervalo
          'if (select pg_catalog.count(*) from realtime.messages m', // 600 por hora
          'perform realtime.send(',
        ]],
        ['public.definir_gestos_ligados(uuid, boolean)', "pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('definir_gestos_ligados'))", [
          'select e.gestos_ligados into v_atual', // a leitura do valor atual
          'select pg_catalog.count(*) filter', // minuto e hora
          'update public.episodios e set gestos_ligados',
          'perform realtime.send(',
        ]],
      ]
      for (const [assinatura, trava, depois] of casos) {
        const texto = await corpo(assinatura)
        const t = posicao(texto, trava)
        for (const trecho of depois) expect([assinatura, trecho, t < posicao(texto, trecho)]).toEqual([assinatura, trecho, true])
      }
    })

    // ----- onde reconhecer (D5) -----

    test('e5-definir-reconhecimento', async () => {
      await cadastrarSessoesExtras()
      const rec = async (quem: Claims | null, disp: string | null, local: string | null) => {
        const r = await comoSessao(db, quem, RECONHECER, [disp, local])
        return r instanceof Error ? `erro ${codigoDoErro(r)}` : 'ok'
      }
      const valor = async () => (await db.query<{ v: string | null }>('select reconhecer_no as v from public.dispositivos where id = $1', [ID_CAMERA])).rows[0].v
      expect(await rec(adm, ID_CAMERA, 'computador')).toBe('ok')
      expect(await valor()).toBe('computador')
      expect(await rec(adm, ID_CAMERA, 'celular')).toBe('ok')
      expect(await valor()).toBe('celular')
      expect(await rec(adm, ID_PALCO, 'computador')).toBe('erro 22023') // não é câmera
      expect(await rec(adm, ID_OBS_CAMERA, 'computador')).toBe('erro 22023')
      expect(await rec(adm, ID_OUTRO_INEXISTENTE, 'computador')).toBe('erro 22023') // inexistente
      expect(await rec(adm, null, 'computador')).toBe('erro 22023')
      expect(await rec(adm, ID_CAMERA, null)).toBe('erro 22023') // nulo (para o padrão, grava celular)
      expect(await rec(adm, ID_CAMERA, 'nuvem')).toBe('erro 22P02')
      for (const nome of ['bia', 'estranho', 'solta', 'camera', 'palco', 'obs_camera', 'revogado']) {
        expect([nome, await rec(sessao(nome), ID_CAMERA, 'computador')]).toEqual([nome, 'erro 42501']) // bia: apresentadora
      }
      expect(erro(await comoSessao(db, null, RECONHECER, [ID_CAMERA, 'computador'])).message).toBe('permission denied for function definir_reconhecimento')
      expect(await valor()).toBe('celular')
      expect(await rec(ana, ID_CAMERA, 'computador')).toBe('ok') // controle: equipe
      expect(await valor()).toBe('computador')
      expect(await totalDeMensagens()).toBe(0)
    })

    type Situacao = { ligados: boolean; reconhecer_aqui: boolean }
    const situacao = async (quem: Claims | null): Promise<Situacao | string> => {
      const r = await comoSessao<Situacao>(db, quem, SITUACAO)
      if (r instanceof Error) return `erro ${codigoDoErro(r)}`
      expect(r).toHaveLength(1)
      return r[0]
    }
    /** [dispositivo, reconhecer_no, interruptor, com episódio ativo, ligados, reconhecer_aqui] */
    const CASOS_DA_SITUACAO: [string, string | null, boolean, boolean, boolean, boolean][] = []
    for (const disp of ['camera', 'obs_camera']) {
      for (const rn of [null, 'celular', 'computador']) {
        const aqui = disp === 'camera' ? rn !== 'computador' : rn === 'computador'
        for (const lig of [true, false]) CASOS_DA_SITUACAO.push([disp, rn, lig, true, lig, aqui])
        CASOS_DA_SITUACAO.push([disp, rn, true, false, false, aqui])
      }
    }
    test.each(CASOS_DA_SITUACAO)('e5-situacao-dos-gestos: %s, reconhecer_no %s, interruptor %s, episódio ativo %s', async (disp, rn, lig, ativo, ligados, aqui) => {
      await reconhecerNo(rn)
      await ligar(lig)
      if (!ativo) await definirTeste(null)
      expect(await situacao(disp === 'camera' ? camera : obsCamera)).toEqual({ ligados, reconhecer_aqui: aqui })
    })

    test.each(['palco', 'ana', 'bia', 'adm', 'estranho', 'solta', 'revogado', 'anon'])('e5-situacao-dos-gestos: %s é negado', async (nome) => {
      await cadastrarSessoesExtras()
      if (nome === 'anon') expect(erro(await comoSessao(db, null, SITUACAO)).message).toBe('permission denied for function situacao_dos_gestos')
      else expect(await situacao(sessao(nome))).toBe('erro 42501')
    })

    test('e5-so-quem-reconhece', async () => {
      await ligar(true)
      await reconhecerNo(null) // nulo = celular (D5)
      expect(await gesto(camera)).toBe('enviado')
      expect(await gesto(obsCamera)).toBe('erro 42501')
      await reconhecerNo('computador')
      await recuarGestos(INTERVALO_DO_SERVIDOR_MS) // fora do intervalo do servidor
      expect(await gesto(camera)).toBe('erro 42501')
      expect(await gesto(obsCamera, 'Thumb_Up', OUTRO_GESTO_ID)).toBe('enviado')
      await reconhecerNo('celular')
      await recuarGestos(INTERVALO_DO_SERVIDOR_MS)
      expect(await gesto(obsCamera)).toBe('erro 42501')
      expect(await gesto(camera)).toBe('enviado')
      // Os dois primeiros foram recuados para o mesmo inserted_at (a ordem entre eles é a do id, aleatório): confere-se o conjunto.
      expect((await mensagensPublicadas(db, TOPICO_PALCO)).map((m) => String(m.payload?.dispositivo)).sort()).toEqual([ID_CAMERA, ID_CAMERA, ID_OBS_CAMERA].sort())
    })

    test('e5-reconhecer-aqui-igual-nas-duas', async () => {
      // A regra de "reconhecer aqui" está escrita nas duas funções: em todos os casos, situacao_dos_gestos e enviar_gesto
      // concordam (permitido = enviado, intervalo ou desligados; não permitido = 42501).
      const vistos: [string, string | null, boolean, boolean, string][] = []
      for (const rn of [null, 'celular', 'computador']) {
        for (const lig of [true, false]) {
          for (const [nome, quem] of [['camera', camera], ['obs_camera', obsCamera]] as const) {
            await reconhecerNo(rn)
            await ligar(lig)
            await recuarGestos(INTERVALO_DO_SERVIDOR_MS)
            const s = await situacao(quem)
            const r = await gesto(quem)
            const aqui = typeof s === 'string' ? null : s.reconhecer_aqui
            expect(['enviado', 'intervalo', 'desligados', 'erro 42501']).toContain(r)
            vistos.push([nome, rn, lig, aqui === true, r])
            expect([nome, rn, lig, aqui]).toEqual([nome, rn, lig, r !== 'erro 42501'])
          }
        }
      }
      // Os dois lados aparecem (a comparação não passou só com um tipo de resposta).
      expect(vistos.filter((v) => v[3]).length).toBe(6)
      expect(vistos.filter((v) => !v[3]).length).toBe(6)
    })

    // ----- gestos (D2, D3) -----

    test('e5-gesto-publica-no-palco', async () => {
      await ligar(true)
      expect(await gesto(camera, 'Victory')).toBe('enviado')
      const m = await mensagensPublicadas(db, TOPICO_PALCO)
      expect(m).toEqual([publicada(TOPICO_PALCO, 'gesto', doGesto('Victory', ID_CAMERA, UID_SESSAO_CAMERA))])
      expect(Object.keys(m[0].payload!).sort()).toEqual(['dispositivo', 'gesto', 'gesto_id', 'id', 'remetente', 'tipo'])
      expect(await totalDeMensagens()).toBe(1) // nada em outro tópico
      // A assinatura só tem o id e o gesto: o cliente não passa remetente nem dispositivo (nem um terceiro parâmetro).
      const r = await db.query<{ a: string }>(
        `select pg_get_function_arguments(p.oid) as a from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'enviar_gesto'`)
      expect(r.rows).toEqual([{ a: 'p_id uuid, p_gesto gesto' }])
      expect(codigoDoErro(erro(await comoSessao(db, camera, 'select public.enviar_gesto($1, $2, $3)', [GESTO_ID, 'Victory', ID_PALCO])))).toBe('42883')
    })

    test('e5-desligados-nao-publica', async () => {
      expect(await coluna()).toBe(false)
      expect(await gesto(camera)).toBe('desligados')
      await reconhecerNo('computador')
      expect(await gesto(obsCamera)).toBe('desligados')
      expect(await totalDeMensagens()).toBe(0)
      await ligar(true)
      expect(await gesto(obsCamera)).toBe('enviado') // controle
    })

    test('e5-sem-palco', async () => {
      await ligar(true)
      await db.query('update public.dispositivos set revogado_em = now() where id = $1', [ID_PALCO])
      expect(await gesto(camera)).toBe('sem_palco')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e5-intervalo-no-banco (I1, I2)', async () => {
      await ligar(true)
      const agora = async () => (await db.query<{ t: string }>('select now()::text as t')).rows[0].t
      const t0 = await agora()
      expect(await gesto(camera, 'Victory', GESTO_ID)).toBe('enviado')
      expect(await gesto(camera, 'Thumb_Up', OUTRO_GESTO_ID)).toBe('intervalo')
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(1)
      // A fronteira pelo inserted_at gravado na mesma transação (o now() é o mesmo que a função lê), não pelo tempo real.
      await recuarGestos(INTERVALO_DO_SERVIDOR_MS - 1)
      expect(await gesto(camera, 'Thumb_Up', OUTRO_GESTO_ID)).toBe('intervalo')
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(1)
      await recuarGestos(INTERVALO_DO_SERVIDOR_MS)
      expect(await gesto(camera, 'Thumb_Up', OUTRO_GESTO_ID)).toBe('enviado')
      expect((await mensagensPublicadas(db, TOPICO_PALCO)).map((m) => m.payload?.gesto)).toEqual(['Victory', 'Thumb_Up'])
      expect(await agora()).toBe(t0)
    })

    test('e5-intervalo-com-trava', async () => {
      await ligar(true)
      expect(await travas('enviar_gesto')).toBe(0)
      await db.exec('savepoint trava')
      expect(await gesto(camera)).toBe('enviado')
      // A trava de transação de chave fixa fica até o fim da transação (o comoSessao já liberou o próprio savepoint). A
      // concorrência real não é provada no PGlite (conexão única): VER-060, Riscos.
      expect(await travas('enviar_gesto')).toBe(1)
      expect(await travas('definir_gestos_ligados')).toBe(0)
      await db.exec('rollback to savepoint trava')
      expect(await travas('enviar_gesto')).toBe(0)
    })

    test('e5-limite-por-hora', async () => {
      await ligar(true)
      await semear(TOPICO_PALCO, 'gesto', 599, MEIA_HORA_MS, UID_SESSAO_CAMERA)
      expect(await gesto(camera)).toBe('enviado') // a 600ª
      await recuarGestos(MEIA_HORA_MS)
      const r = erro(await comoSessao(db, camera, ENVIA_GESTO, [GESTO_ID, 'Victory']))
      expect([codigoDoErro(r), r.message]).toEqual(['54000', 'limite de gestos'])
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(600) // nada publicado
      // Outro remetente (a sessão antiga) não conta para esta sessão.
      await db.query(`update realtime.messages set payload = jsonb_set(payload, '{remetente}', to_jsonb($1::text))`, [UID_ANA])
      expect(await gesto(camera)).toBe('enviado')
    })

    test('e5-contagens-usam-o-indice (I3, N15, I11)', async () => {
      const intervalo = `interval '${INTERVALO_DO_SERVIDOR_MS / 1000} seconds'`
      // Os predicados da migração (com as variáveis), conferidos no texto dela.
      const PREDICADOS = [
        `m.topic = 'gestos:' || v_palco::text and m.extension = 'broadcast' and m.private and m.inserted_at > pg_catalog.timezone('utc', pg_catalog.now()) - ${intervalo} and m.event = 'gesto'`,
        `m.topic = 'gestos:' || v_palco::text and m.extension = 'broadcast' and m.private and m.inserted_at > pg_catalog.timezone('utc', pg_catalog.now()) - interval '1 hour' and m.payload ->> 'remetente' = (select auth.uid())::text`,
        `pg_catalog.count(*) filter (where m.inserted_at > pg_catalog.timezone('utc', pg_catalog.now()) - interval '1 minute')`,
        `m.topic = 'gestos:' || v_destinos[1]::text and m.extension = 'broadcast' and m.private and m.inserted_at > pg_catalog.timezone('utc', pg_catalog.now()) - interval '1 hour' and m.event = 'gestos_mudaram'`,
      ]
      for (const p of PREDICADOS) expect(normal(migracaoDosGestos())).toContain(normal(p))
      // As mesmas consultas com os valores no lugar das variáveis.
      const CONSULTAS: [string, string, RegExp | null][] = [
        ['intervalo', `select exists (select 1 from realtime.messages m where m.topic = '${TOPICO_PALCO}' and m.extension = 'broadcast' and m.private
          and m.inserted_at > timezone('utc', now()) - ${intervalo} and m.event = 'gesto')`, /Filter: \(event = 'gesto'::text\)/],
        ['hora do gesto', `select count(*) from realtime.messages m where m.topic = '${TOPICO_PALCO}' and m.extension = 'broadcast' and m.private
          and m.inserted_at > timezone('utc', now()) - interval '1 hour' and m.payload ->> 'remetente' = '${UID_SESSAO_CAMERA}'`, null],
        ['minuto e hora do interruptor', `select count(*) filter (where m.inserted_at > timezone('utc', now()) - interval '1 minute'), count(*)
          from realtime.messages m where m.topic = '${TOPICO_PALCO}' and m.extension = 'broadcast' and m.private
          and m.inserted_at > timezone('utc', now()) - interval '1 hour' and m.event = 'gestos_mudaram'`, /Filter: \(event = 'gestos_mudaram'::text\)/],
      ]
      const filho = (await db.query<{ n: string }>(
        `select c.relname as n from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = 'realtime.messages_replay_index'::regclass`)).rows
      expect(filho).toHaveLength(1)
      await semear(TOPICO_PALCO, 'gesto', 50, MEIA_HORA_MS)
      await semear(TOPICO_PALCO, 'gestos_mudaram', 50, MEIA_HORA_MS, UID_ANA)
      await semear('estudio', 'gesto', 50, MEIA_HORA_MS)
      await db.query(`select set_config('enable_seqscan', 'off', true)`)
      for (const [nome, sql, filtro] of CONSULTAS) {
        const plano = (await db.query<{ 'QUERY PLAN': string }>(`explain ${sql}`)).rows.map((l) => l['QUERY PLAN']).join('\n')
        expect([nome, plano.includes(filho[0].n)]).toEqual([nome, true])
        expect([nome, /Index Cond: \(\(topic = 'gestos:[^']+'::text\) AND \(inserted_at > /.test(plano)]).toEqual([nome, true])
        if (filtro) expect([nome, filtro.test(plano)]).toEqual([nome, true]) // o event é só filtro
      }
      await db.query(`select set_config('enable_seqscan', 'on', true)`)
    })

    test('e5-so-com-episodio-ativo', async () => {
      await ligar(true)
      const passos: [string, () => Promise<unknown>][] = [
        ['sem episódio ativo', () => definirTeste(null)],
        ['ao vivo', async () => {
          await definirTeste(ID_EPISODIO)
          linhas(await comoSessao(db, ana, 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]))
        }],
        ['encerrado', async () => linhas(await comoSessao(db, ana, 'select public.encerrar_ao_vivo($1)', [ID_EPISODIO]))],
      ]
      const visto: [string, string, boolean, boolean, boolean][] = []
      for (const [nome, passo] of passos) {
        await passo()
        await recuarGestos(INTERVALO_DO_SERVIDOR_MS)
        visto.push([nome, await gesto(camera), await recebe(camera, TOPICO_CAMERA), await recebe(obsCamera, TOPICO_OBS), await recebe(palco, TOPICO_PALCO)])
      }
      expect(visto).toEqual([
        ['sem episódio ativo', 'erro 55000', false, false, false],
        ['ao vivo', 'enviado', true, true, true],
        ['encerrado', 'erro 55000', false, false, false],
      ])
      expect(await totalDeMensagens()).toBe(1)
    })

    test('e5-camera-revogada (N2)', async () => {
      await ligar(true)
      expect([await recebe(camera, TOPICO_CAMERA), await recebe(obsCamera, TOPICO_OBS)]).toEqual([true, true]) // controle
      linhas(await comoSessao(db, ana, 'select public.revogar_dispositivo($1)', [ID_CAMERA]))
      expect([await gesto(camera), await situacao(camera), await recebe(camera, TOPICO_CAMERA)]).toEqual(['erro 42501', 'erro 42501', false])
      // O obs_camera continua pareado, mas a câmera dele está revogada: não envia nem recebe, e a situação diz que não reconhece.
      await reconhecerNo('computador')
      expect([await gesto(obsCamera), await recebe(obsCamera, TOPICO_OBS)]).toEqual(['erro 55000', false])
      expect(await situacao(obsCamera)).toEqual({ ligados: true, reconhecer_aqui: false })
      expect(await recebe(palco, TOPICO_PALCO)).toBe(true) // o palco não depende da câmera
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e5-repareamento-da-camera', async () => {
      await ligar(true)
      const { dispositivo, codigo } = await criarCodigo('camera', null, ID_CAMERA)
      expect(dispositivo).toBe(ID_CAMERA)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'camera')).dispositivo).toBe(ID_CAMERA)
      const topicoNovo = `gestos:${nova.sub}`
      expect(await gesto(nova)).toBe('enviado')
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toEqual([publicada(TOPICO_PALCO, 'gesto', doGesto('Victory', ID_CAMERA, nova.sub))])
      expect(await combinacoes(nova, topicoNovo)).toBe('rb rp')
      // A sessão antiga: a função recusa e o tópico antigo fica fechado.
      expect(await gesto(camera)).toBe('erro 42501')
      expect(await combinacoes(camera, TOPICO_CAMERA)).toBe('')
      expect(await combinacoes(nova, TOPICO_CAMERA)).toBe('') // nem a sessão nova entra no tópico antigo
      // O aviso do interruptor vai para a sessão nova, nunca para o tópico antigo.
      expect(await definir(ana, false)).toBe('false')
      expect(await mensagensPublicadas(db, topicoNovo)).toEqual([publicada(topicoNovo, 'gestos_mudaram', aviso(UID_ANA))])
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual([])
    })

    test('e5-repareamento-do-palco', async () => {
      await ligar(true)
      const { dispositivo, codigo } = await criarCodigo('obs_palco', null, ID_PALCO)
      expect(dispositivo).toBe(ID_PALCO)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'obs_palco')).dispositivo).toBe(ID_PALCO)
      const topicoNovo = `gestos:${nova.sub}`
      expect(await gesto(camera)).toBe('enviado')
      expect(await mensagensPublicadas(db, topicoNovo)).toEqual([publicada(topicoNovo, 'gesto', doGesto('Victory', ID_CAMERA, UID_SESSAO_CAMERA))])
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toEqual([])
      expect(await mensagensPublicadas(db, `gestos:${ID_PALCO}`)).toEqual([])
      expect(await combinacoes(nova, topicoNovo)).toBe('rb rp')
      expect(await combinacoes(palco, TOPICO_PALCO)).toBe('') // a sessão antiga não recebe mais nada ali
      expect(await combinacoes(nova, TOPICO_PALCO)).toBe('')
      expect(await definir(ana, false)).toBe('false')
      expect((await mensagensPublicadas(db, topicoNovo)).map((m) => m.event)).toEqual(['gesto', 'gestos_mudaram'])
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toEqual([])
    })

    test('e5-gesto-invalido', async () => {
      await ligar(true)
      expect(await gesto(camera, 'Victory', null)).toBe('erro 22023')
      expect(await gesto(camera, null)).toBe('erro 22023')
      expect(await gesto(camera, 'Banana')).toBe('erro 22P02')
      expect(await gesto(camera, 'None')).toBe('erro 22P02') // "None" não é gesto
      expect(await gesto(camera, 'victory')).toBe('erro 22P02')
      expect(await totalDeMensagens()).toBe(0)
    })

    test('e5-realtime-send-direto-negado', async () => {
      await ligar(true)
      expect(await gesto(camera)).toBe('enviado') // uma linha legítima no tópico do palco
      // realtime.send chamado direto como authenticated, nos dois tópicos: a política de insert nega e o realtime.send só avisa.
      for (const topico of [TOPICO_PALCO, TOPICO_CAMERA]) {
        linhas(await comoSessao(db, camera, `select realtime.send('{"tipo":"gesto","gesto":"Victory"}'::jsonb, 'gesto', $1, true)`, [topico]))
      }
      expect(await mensagensPublicadas(db, TOPICO_CAMERA)).toEqual([])
      expect(await totalDeMensagens()).toBe(1)
      // O motivo, sem o realtime.send no meio: o insert direto dá 42501, nos dois tópicos.
      for (const topico of [TOPICO_PALCO, TOPICO_CAMERA]) {
        await db.query(`select set_config('realtime.topic', $1, true)`, [topico])
        const ins = erro(await comoSessao(db, camera,
          `insert into realtime.messages (topic, extension, payload, event, private) values ($1, 'broadcast', '{}', 'gesto', true)`, [topico]))
        expect([topico, codigoDoErro(ins), ins.message]).toEqual([topico, '42501', violaRls('messages')])
      }
      await db.query(`select set_config('realtime.topic', '', true)`)
      expect(await totalDeMensagens()).toBe(1)
    })

    test('e5-dispositivo-nao-envia-no-controle', async () => {
      const CONTROLE = `episodio:${ID_EPISODIO}:controle`
      for (const [nome, quem] of [['camera', camera], ['obs_camera', obsCamera]] as const) {
        expect([nome, await combinacoes(quem, CONTROLE)]).toEqual([nome, ''])
      }
      expect(await combinacoes(ana, CONTROLE)).toBe('rb rp eb ep') // controle
    })

    test('e5-funcao-que-libera-tudo-e-pega (N5)', async () => {
      // Uma pode_usar_canal que devolva true passa nas duas checagens (mesmo oid); só os testes de banco a pegam.
      const linhaDaCamera = MATRIZ_DO_CANAL.find(([n]) => n === 'camera')![1]
      expect(await permissoesNoCanal(camera)).toEqual(linhaDaCamera) // controle
      expect(await recebe(camera, TOPICO_PALCO)).toBe(false) // controle
      await db.query(`create or replace function public.pode_usar_canal(p_topico text, p_extensao text, p_enviar boolean)
        returns boolean language sql stable security definer set search_path = '' as $$ select true $$`)
      const solto = await permissoesNoCanal(camera)
      expect(solto).not.toEqual(linhaDaCamera)
      expect(solto.gestos_do_palco).toBe('rb rp eb ep es')
      expect(await recebe(camera, TOPICO_PALCO)).toBe(true) // a recepção que e5-repareamento e a matriz negam
      expect(await recebe(palco, `gestos:${ID_PALCO}`)).toBe(true)
    })
  })

  // E6 (PLA-007, Tarefa 1; VER-070): a escrita de registro_acoes só por public.registrar_acao (D2, D3) e a leitura paginada por
  // public.registro_do_episodio (D5). Modo teste com o episódio semeado, salvo dito. "Gesto publicado" = o enviar_gesto real
  // chamado pela câmera, que grava em gestos:<uid da sessão do palco> (realtime.send da simulação).
  describe('E6 — registro de ações', () => {
    const LE = 'select *, criado_em::text as cursor_em from public.registro_do_episodio($1, $2, $3, $4)'
    const ENVIA_GESTO = 'select public.enviar_gesto($1, $2) as r'
    /** JANELA_DO_GESTO (D2): o gesto publicado sustenta a linha de registro por 2 min. */
    const JANELA_DO_GESTO_S = 120
    const TOPICO_PALCO = `gestos:${UID_SESSAO_PALCO}`
    const ID_SOM_1 = '00000000-0000-4000-8000-00000000e001'
    const ID_SOM_2 = '00000000-0000-4000-8000-00000000e002'
    const ID_CENA_2 = '00000000-0000-4000-8000-00000000e003'
    const ID_AVISO_OUTRO = '00000000-0000-4000-8000-00000000e004'
    type Chamada = {
      episodio: string | null; comando: string | null; acao: string | null; cena: string | null; som: string | null
      aviso: string | null; membro: string | null; dispositivo: string | null
    }
    let contadorDeComandos = 0
    /** Um uuid novo para o comando (o comandoId do palco; no gesto, o gesto_id que a câmera publicou). */
    const novoComando = () => {
      contadorDeComandos += 1
      return `44444444-4444-4444-8444-${contadorDeComandos.toString(16).padStart(12, '0')}`
    }
    /** Toque de clipe da ana no episódio semeado; o que vier em `c` substitui o padrão (inclusive com null). */
    const toque = (c: Partial<Chamada> = {}): Chamada => ({
      episodio: ID_EPISODIO, comando: novoComando(), acao: 'clipe', cena: null, som: null, aviso: null, membro: UID_ANA, dispositivo: null, ...c,
    })
    /** Gesto da câmera semeada com o gesto_id dado; a ação padrão é a do Victory no mapa semeado (proxima_cena, com a cena). */
    const doGesto = (gestoId: string, c: Partial<Chamada> = {}): Chamada =>
      toque({ comando: gestoId, acao: 'proxima_cena', cena: ID_CENA, membro: null, dispositivo: ID_CAMERA, ...c })
    const parametros = (c: Chamada) => [c.episodio, c.comando, c.acao, c.cena, c.som, c.aviso, c.membro, c.dispositivo]
    /** 'ok' ou o código do erro de registrar_acao. */
    async function registrar(quem: Claims | null, c: Chamada): Promise<string> {
      const r = await comoSessao(db, quem, REGISTRA_ACAO, parametros(c))
      return r instanceof Error ? `erro ${codigoDoErro(r)}` : 'ok'
    }
    /**
     * Publica o gesto pela câmera (o enviar_gesto real). Antes, os gestos já publicados vão para antes, mantendo a ordem entre
     * eles, com o mais novo 3 s antes do now() da transação: o intervalo do servidor é de 2,5 s, e o inserted_at que o
     * realtime.send grava é o do relógio (clock_timestamp), não o now() da transação.
     */
    async function publicar(gestoId: string, g: string, quem: Claims = camera): Promise<void> {
      await db.query(`update realtime.messages set inserted_at = inserted_at
        - (select max(m.inserted_at) from realtime.messages m where m.event = 'gesto') + timezone('utc', now()) - interval '3 seconds'
        where event = 'gesto'`)
      expect(linhas(await comoSessao<{ r: string }>(db, quem, ENVIA_GESTO, [gestoId, g]))).toEqual([{ r: 'enviado' }])
    }
    const ligarGestos = () => db.query('update public.episodios set gestos_ligados = true where id = $1', [ID_EPISODIO])
    const criarEpisodioOutro = () => db.query(`insert into public.episodios (id, titulo) values ($1, 'Outro')`, [ID_OUTRO])
    /** Dois sons (Som 1 e Som 2), semeados como superusuário. */
    async function criarSons(): Promise<void> {
      for (const [id, n] of [[ID_SOM_1, 1], [ID_SOM_2, 2]] as const) {
        const midia = (await db.query<{ id: string }>(
          `insert into public.midias (tipo, nome, caminho, mime, tamanho_bytes) values ('som', $1, $2, 'audio/mpeg', 10) returning id`,
          [`som ${n}`, `sons/e6-${n}.mp3`])).rows[0].id
        await db.query(`insert into public.sons (id, midia_id, rotulo, emoji) values ($1, $2, $3, '👏')`, [id, midia, `Som ${n}`])
      }
    }
    /** Roda o comando como superusuário num savepoint e devolve ['ok'] ou [código, restrição] do erro. */
    async function comoDono(sql: string, params: unknown[] = []): Promise<(string | undefined)[]> {
      await db.exec('savepoint dono')
      try {
        await db.query(sql, params)
      } catch (e) {
        await db.exec('rollback to savepoint dono')
        return [codigoDoErro(e as Error), (e as { constraint?: string }).constraint]
      }
      await db.exec('release savepoint dono')
      return ['ok']
    }
    /** Travas advisory de transação desta conexão com a chave hashtext(chave) (a mesma consulta do bloco da E5). */
    const TRAVAS = `select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted and mode = 'ExclusiveLock'
      and ((classid::int8 << 32) | objid::int8) = hashtext($1)::int8 and objsubid = 1`
    const travas = async (chave: string) => (await db.query<{ n: number }>(TRAVAS, [chave])).rows[0].n
    const migracaoDoRegistro = () => MIGRACOES.find((m) => m.arquivo.endsWith('_registro_de_acoes.sql'))!.sql
    const normal = (t: string) => t.replace(/\s+/g, ' ').trim()
    const ASSINATURA_REGISTRAR = 'public.registrar_acao(uuid, uuid, public.acao_gesto, uuid, uuid, uuid, uuid, uuid)'
    const ASSINATURA_LER = 'public.registro_do_episodio(uuid, timestamptz, uuid, integer)'
    const definicao = async (assinatura: string) =>
      (await db.query<{ d: string }>('select pg_get_functiondef($1::regprocedure) as d', [assinatura])).rows[0].d

    /** Uma linha de registro_do_episodio, com o criado_em também em texto (cursor_em: o Date do JavaScript perde os microssegundos). */
    type LinhaLida = {
      id: string; criado_em: Date; origem: string; acao: string; teste: boolean; cena_id: string | null; cena_nome: string | null
      som_id: string | null; som_rotulo: string | null; som_emoji: string | null; aviso_id: string | null; aviso_titulo: string | null
      membro_id: string | null; membro_nome: string | null; dispositivo_id: string | null; dispositivo_tipo: string | null
      dispositivo_rotulo: string | null; cursor_em: string
    }
    const ler = (quem: Claims | null, episodio: string | null = ID_EPISODIO, antesEm: string | null = null, antesId: string | null = null, limite: number | null = 50) =>
      comoSessao<LinhaLida>(db, quem, LE, [episodio, antesEm, antesId, limite])
    /** Todas as páginas da função, seguindo o cursor (criado_em, id) da última linha de cada página. */
    async function lerTudo(quem: Claims, limite = 50): Promise<{ paginas: number[]; lidas: LinhaLida[] }> {
      const paginas: number[] = []
      const lidas: LinhaLida[] = []
      let antesEm: string | null = null
      let antesId: string | null = null
      for (;;) {
        const pagina: LinhaLida[] = linhas(await ler(quem, ID_EPISODIO, antesEm, antesId, limite))
        paginas.push(pagina.length)
        lidas.push(...pagina)
        if (pagina.length < limite) return { paginas, lidas }
        antesEm = pagina[pagina.length - 1].cursor_em
        antesId = pagina[pagina.length - 1].id
      }
    }
    /** Três linhas com cena, som, aviso, membro e dispositivo (os nomes que a função junta), em instantes distintos. */
    async function semearComNomes(): Promise<void> {
      await criarSons()
      await semearAcao(db, { acao: 'cena', cena: ID_CENA, membro: UID_ANA, segundosAtras: 3 })
      await semearAcao(db, { origem: 'gesto', acao: 'som', som: ID_SOM_1, dispositivo: ID_CAMERA, segundosAtras: 2 })
      await semearAcao(db, { acao: 'proximo_aviso', aviso: ID_AVISO, membro: UID_BIA, segundosAtras: 1 })
    }

    beforeEach(async () => {
      await definirTeste(ID_EPISODIO)
    })

    // ----- escrita só por função (D2) -----

    test.each(['palco', 'ana', 'adm', 'camera'])('e6-insert-direto-negado: %s', async (nome) => {
      const quem = sessao(nome)!
      const [sql, params]: [string, unknown[]] = nome === 'ana' || nome === 'adm'
        ? [`insert into public.registro_acoes (episodio_id, origem, acao, membro_id) values ($1, 'toque', 'clipe', $2)`, [ID_EPISODIO, quem.sub]]
        : [INSERE_ACAO, [ID_EPISODIO, nome === 'palco' ? ID_PALCO : ID_CAMERA]]
      expect(erro(await comoSessao(db, quem, sql, params)).message).toBe(negado('registro_acoes'))
      expect(await contar('registro_acoes')).toBe(0)
    })

    test('e6-registrar-toque', async () => {
      expect(await registrar(palco, toque({ acao: 'clipe', membro: UID_ANA }))).toBe('ok')
      const r = await db.query(`select episodio_id, origem::text as origem, acao::text as acao, membro_id, dispositivo_id, teste, gesto_id,
        criado_em = now() as agora from public.registro_acoes`)
      expect(r.rows).toEqual([
        { episodio_id: ID_EPISODIO, origem: 'toque', acao: 'clipe', membro_id: UID_ANA, dispositivo_id: null, teste: true, gesto_id: null, agora: true },
      ])
    })

    test('e6-servidor-poe-hora-e-modo', async () => {
      expect(await registrar(palco, toque({ acao: 'clipe' }))).toBe('ok') // no modo teste
      linhas(await comoSessao(db, ana, 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]))
      expect(await registrar(palco, toque({ acao: 'marcador' }))).toBe('ok') // ao vivo
      const r = await db.query(`select x.acao::text as acao, x.teste, x.criado_em = now() as agora from public.registro_acoes x order by x.acao`)
      expect(r.rows).toEqual([{ acao: 'clipe', teste: true, agora: true }, { acao: 'marcador', teste: false, agora: true }])
      // O cliente não tem parâmetro de hora nem de modo (nem de origem: a função a tira do autor).
      const a = await db.query(
        `select pg_get_function_arguments(p.oid) as a from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'registrar_acao'`)
      expect(a.rows).toEqual([{ a: 'p_episodio uuid, p_comando uuid, p_acao acao_gesto, p_cena uuid, p_som uuid, p_aviso uuid, p_membro uuid, p_dispositivo uuid' }])
    })

    test('e6-so-no-episodio-ativo', async () => {
      await criarEpisodioOutro()
      const visto: [string, string][] = []
      visto.push(['outro rascunho', await registrar(palco, toque({ episodio: ID_OUTRO }))]) // o ativo é o semeado
      await definirTeste(null)
      visto.push(['sem episódio ativo', await registrar(palco, toque())])
      await definirTeste(ID_EPISODIO)
      linhas(await comoSessao(db, ana, 'select public.iniciar_ao_vivo($1)', [ID_EPISODIO]))
      linhas(await comoSessao(db, ana, 'select public.encerrar_ao_vivo($1)', [ID_EPISODIO]))
      await definirTeste(ID_OUTRO) // há episódio ativo (o outro), mas o pedido é do encerrado
      visto.push(['encerrado', await registrar(palco, toque())])
      expect(visto).toEqual([['outro rascunho', 'erro 55000'], ['sem episódio ativo', 'erro 55000'], ['encerrado', 'erro 55000']])
      expect(await contar('registro_acoes')).toBe(0)
      expect(await registrar(palco, toque({ episodio: ID_OUTRO }))).toBe('ok') // controle: o outro, agora ativo
    })

    test.each(['ana', 'bia', 'adm', 'estranho', 'camera', 'obs_camera', 'solta', 'revogado', 'anon'])('e6-so-o-palco: %s', async (nome) => {
      await cadastrarSessoesExtras()
      const r = await comoSessao(db, sessao(nome), REGISTRA_ACAO, parametros(toque()))
      if (nome === 'anon') expect(erro(r).message).toBe('permission denied for function registrar_acao')
      else expect(codigoDoErro(erro(r))).toBe('42501')
      expect(await contar('registro_acoes')).toBe(0)
      expect(await registrar(palco, toque())).toBe('ok') // controle
    })

    test('e6-palco-antigo', async () => {
      const { codigo } = await criarCodigo('obs_palco', null, ID_PALCO)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'obs_palco')).dispositivo).toBe(ID_PALCO)
      expect(await registrar(palco, toque())).toBe('erro 42501') // a sessão antiga do palco trocado
      expect(await registrar(nova, toque())).toBe('ok') // controle: a sessão nova do mesmo palco
      expect(await contar('registro_acoes')).toBe(1)
    })

    test('e6-um-autor', async () => {
      const casos: [string, Chamada][] = [
        ['os dois autores', toque({ dispositivo: ID_CAMERA })],
        ['nenhum autor', toque({ membro: null })],
        ['p_comando nulo', toque({ comando: null })],
        ['p_acao nula', toque({ acao: null })],
        ['p_episodio nulo', toque({ episodio: null })],
      ]
      for (const [caso, c] of casos) expect([caso, await registrar(palco, c)]).toEqual([caso, 'erro 22023'])
      expect(await contar('registro_acoes')).toBe(0)
    })

    const ALVO_INCOERENTE: [string, Partial<Chamada>][] = [
      ['cena sem p_cena', { acao: 'cena' }],
      ['cena com p_som', { acao: 'cena', cena: ID_CENA, som: ID_SOM_1 }],
      ['som sem p_som', { acao: 'som' }],
      ['proximo_aviso sem p_aviso', { acao: 'proximo_aviso' }],
      ['clipe com p_cena', { acao: 'clipe', cena: ID_CENA }],
      ['ocultar_aviso com p_aviso', { acao: 'ocultar_aviso', aviso: ID_AVISO }],
      ['nenhuma', { acao: 'nenhuma' }],
      // Alvo certo mais um alvo de outra ação (revisão da Tarefa 1, I1: as conferências cruzadas de cada ramo).
      ['proximo_aviso com p_cena', { acao: 'proximo_aviso', aviso: ID_AVISO, cena: ID_CENA }],
      ['proximo_aviso com p_som', { acao: 'proximo_aviso', aviso: ID_AVISO, som: ID_SOM_1 }],
      ['cena com p_aviso', { acao: 'cena', cena: ID_CENA, aviso: ID_AVISO }],
      ['som com p_cena', { acao: 'som', som: ID_SOM_1, cena: ID_CENA }],
      ['som com p_aviso', { acao: 'som', som: ID_SOM_1, aviso: ID_AVISO }],
      ['proxima_cena com p_som', { acao: 'proxima_cena', cena: ID_CENA, som: ID_SOM_1 }],
      ['proxima_cena com p_aviso', { acao: 'proxima_cena', cena: ID_CENA, aviso: ID_AVISO }],
      ['marcador com p_som', { acao: 'marcador', som: ID_SOM_1 }],
    ]
    test.each(ALVO_INCOERENTE)('e6-alvo-coerente: %s é recusado', async (_caso, c) => {
      await criarSons()
      expect(await registrar(palco, toque(c))).toBe('erro 22023')
      expect(await contar('registro_acoes')).toBe(0)
    })

    test('e6-alvo-coerente: os pares certos das 7 ações gravam', async () => {
      await criarSons()
      const certos: Partial<Chamada>[] = [
        { acao: 'cena', cena: ID_CENA }, { acao: 'proxima_cena', cena: ID_CENA }, { acao: 'som', som: ID_SOM_1 },
        { acao: 'proximo_aviso', aviso: ID_AVISO }, { acao: 'ocultar_aviso' }, { acao: 'clipe' }, { acao: 'marcador' },
      ]
      for (const c of certos) expect([c.acao, await registrar(palco, toque(c))]).toEqual([c.acao, 'ok'])
      const r = await db.query(`select x.acao::text as acao, x.cena_id, x.som_id, x.aviso_id from public.registro_acoes x order by x.acao`)
      expect(r.rows).toEqual([ // na ordem do enum
        { acao: 'clipe', cena_id: null, som_id: null, aviso_id: null },
        { acao: 'marcador', cena_id: null, som_id: null, aviso_id: null },
        { acao: 'cena', cena_id: ID_CENA, som_id: null, aviso_id: null },
        { acao: 'som', cena_id: null, som_id: ID_SOM_1, aviso_id: null },
        { acao: 'proximo_aviso', cena_id: null, som_id: null, aviso_id: ID_AVISO },
        { acao: 'ocultar_aviso', cena_id: null, som_id: null, aviso_id: null },
        { acao: 'proxima_cena', cena_id: ID_CENA, som_id: null, aviso_id: null },
      ])
    })

    test('e6-aviso-de-outro-episodio', async () => {
      await criarEpisodioOutro()
      await db.query(`insert into public.avisos (id, episodio_id, titulo) values ($1, $2, 'Aviso do outro')`, [ID_AVISO_OUTRO, ID_OUTRO])
      expect(await registrar(palco, toque({ acao: 'proximo_aviso', aviso: ID_AVISO_OUTRO }))).toBe('erro 22023')
      expect(await registrar(palco, toque({ acao: 'proximo_aviso', aviso: ID_AVISO }))).toBe('ok') // controle: o do próprio episódio
      expect(await contar('registro_acoes')).toBe(1)
    })

    test('e6-toque-sem-papel-negado', async () => {
      await cadastrarEstranho() // tem linha em membros, mas não em membros_permitidos
      expect(await registrar(palco, toque({ membro: UID_ESTRANHO }))).toBe('erro 22023')
      expect(await registrar(palco, toque({ membro: ID_CAMERA }))).toBe('erro 22023') // um id que não é membro
      expect(await registrar(palco, toque({ membro: UID_BIA }))).toBe('ok') // controle
      // Tirada da lista, perde o papel na hora (a mesma junção de papel_atual()).
      await db.query('delete from public.membros_permitidos where email = $1', [EMAIL_BIA])
      expect(await registrar(palco, toque({ membro: UID_BIA }))).toBe('erro 22023')
      expect(await contar('registro_acoes')).toBe(1)
    })

    // ----- gesto ligado a um gesto publicado, com a ação do mapa e uma linha por gesto (D2; revisão 1, I6) -----

    test('e6-registrar-gesto', async () => {
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory')
      expect(await registrar(palco, doGesto(g))).toBe('ok')
      const r = await db.query(
        `select origem::text as origem, acao::text as acao, cena_id, membro_id, dispositivo_id, gesto_id, teste from public.registro_acoes`)
      expect(r.rows).toEqual([{ origem: 'gesto', acao: 'proxima_cena', cena_id: ID_CENA, membro_id: null, dispositivo_id: ID_CAMERA, gesto_id: g, teste: true }])
    })

    test('e6-gesto-sem-publicacao-negado', async () => {
      await ligarGestos()
      const g = novoComando()
      expect(await registrar(palco, doGesto(g))).toBe('erro 22023') // nunca publicado
      await publicar(g, 'Victory')
      expect(await registrar(palco, doGesto(g))).toBe('ok') // controle: o mesmo, depois de publicado
      expect(await contar('registro_acoes')).toBe(1)
    })

    test('e6-gesto-de-outro-dispositivo-negado', async () => {
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory') // pela câmera
      expect(await registrar(palco, doGesto(g, { dispositivo: ID_OBS_CAMERA }))).toBe('erro 22023')
      expect(await registrar(palco, doGesto(g))).toBe('ok') // controle
      expect(await contar('registro_acoes')).toBe(1)
    })

    test('e6-gesto-com-acao-fora-do-mapa', async () => {
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory') // mapa semeado: ✌️ → proxima_cena
      expect(await registrar(palco, doGesto(g, { acao: 'marcador', cena: null }))).toBe('erro 22023')
      expect(await registrar(palco, doGesto(g, { acao: 'clipe', cena: null }))).toBe('erro 22023')
      expect(await registrar(palco, doGesto(g))).toBe('ok')
      expect(await contar('registro_acoes')).toBe(1)
    })

    test('e6-gesto-com-alvo-fora-do-mapa', async () => {
      await ligarGestos()
      await criarSons()
      await db.query(`insert into public.cenas (id, nome_exibicao, nome_obs) values ($1, 'Outra', 'Cena Outra')`, [ID_CENA_2])
      await db.query(`update public.mapa_gestos set acao = 'som', som_id = $1 where gesto = 'Thumb_Up'`, [ID_SOM_1])
      await db.query(`update public.mapa_gestos set acao = 'cena', cena_id = $1 where gesto = 'ILoveYou'`, [ID_CENA])
      const som = novoComando()
      await publicar(som, 'Thumb_Up') // 👍 → som S1
      expect(await registrar(palco, doGesto(som, { acao: 'som', cena: null, som: ID_SOM_2 }))).toBe('erro 22023')
      expect(await registrar(palco, doGesto(som, { acao: 'som', cena: null, som: ID_SOM_1 }))).toBe('ok')
      const cena = novoComando()
      await publicar(cena, 'ILoveYou') // 🤟 → cena semeada
      expect(await registrar(palco, doGesto(cena, { acao: 'cena', cena: ID_CENA_2 }))).toBe('erro 22023')
      expect(await registrar(palco, doGesto(cena, { acao: 'cena', cena: ID_CENA }))).toBe('ok')
      expect(await contar('registro_acoes')).toBe(2)
    })

    test('e6-gesto-uma-linha-so', async () => {
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory') // uma vez
      expect(await registrar(palco, doGesto(g))).toBe('ok')
      expect(await registrar(palco, doGesto(g))).toBe('erro 22023') // a mesma ação do mapa, de novo
      expect((await db.query('select gesto_id from public.registro_acoes')).rows).toEqual([{ gesto_id: g }])
    })

    test('e6-gesto-indice-unico', async () => {
      const g = novoComando()
      const insere = `insert into public.registro_acoes (episodio_id, origem, acao, dispositivo_id, gesto_id) values ($1, 'gesto', 'clipe', $2, $3)`
      expect(await comoDono(insere, [ID_EPISODIO, ID_CAMERA, g])).toEqual(['ok'])
      expect(await comoDono(insere, [ID_EPISODIO, ID_CAMERA, g])).toEqual(['23505', 'registro_acoes_um_por_gesto'])
      expect(await comoDono(`insert into public.registro_acoes (episodio_id, origem, acao, membro_id, gesto_id) values ($1, 'toque', 'clipe', $2, $3)`,
        [ID_EPISODIO, UID_ANA, novoComando()])).toEqual(['23514', 'registro_acoes_gesto_id_so_gesto'])
      // Controles: linhas com gesto_id nulo (as de gesto gravadas na E5 e os toques) convivem; o índice é parcial.
      expect(await comoDono(insere, [ID_EPISODIO, ID_CAMERA, null])).toEqual(['ok'])
      expect(await comoDono(insere, [ID_EPISODIO, ID_CAMERA, null])).toEqual(['ok'])
      expect(await contar('registro_acoes')).toBe(3)
    })

    test('e6-gesto-reusado-pega-o-primeiro', async () => {
      // Mapa semeado: ✌️ → proxima_cena, ✊ → marcador. Uma câmera fora do normal publica o mesmo gesto_id em dois gestos;
      // o palco executa só a primeira mensagem de cada id (revisão 2, R1-N3).
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory')
      await publicar(g, 'Closed_Fist') // 3 s depois (o intervalo do servidor)
      expect((await mensagensPublicadas(db, TOPICO_PALCO)).map((m) => m.payload?.gesto)).toEqual(['Victory', 'Closed_Fist'])
      await db.exec('savepoint reusado')
      expect(await registrar(palco, doGesto(g))).toBe('ok') // vale a primeira publicação, a que o palco executou
      await db.exec('rollback to savepoint reusado')
      expect(await registrar(palco, doGesto(g, { acao: 'marcador', cena: null }))).toBe('erro 22023') // numa outra transação
      expect(await contar('registro_acoes')).toBe(0)
    })

    test('e6-gesto-com-mapa-mudado', async () => {
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory') // com o mapa ✌️ → proxima_cena
      linhas(await comoSessao(db, adm, `update public.mapa_gestos set acao = 'clipe' where gesto = 'Victory'`))
      // O palco executou pelo mapa que tinha carregado; o banco confere o mapa dele, lido na chamada: falha segura (VER-070, Riscos).
      expect(await registrar(palco, doGesto(g))).toBe('erro 22023')
      expect(await contar('registro_acoes')).toBe(0)
    })

    test('e6-gesto-antigo-negado', async () => {
      await ligarGestos()
      const g = novoComando()
      await publicar(g, 'Victory')
      // A fronteira pelo inserted_at gravado na mesma transação (o now() é o mesmo que a função lê), não pelo tempo real.
      const recuar = (s: number) => db.query(
        `update realtime.messages set inserted_at = timezone('utc', now()) - $1::int * interval '1 second' where event = 'gesto'`, [s])
      await recuar(JANELA_DO_GESTO_S + 1)
      expect(await registrar(palco, doGesto(g))).toBe('erro 22023')
      await recuar(JANELA_DO_GESTO_S - 1)
      expect(await registrar(palco, doGesto(g))).toBe('ok')
    })

    test('e6-gesto-de-outro-palco-negado', async () => {
      await ligarGestos()
      const antigo = novoComando()
      await publicar(antigo, 'Victory') // em gestos:<uid antigo do palco>
      const { codigo } = await criarCodigo('obs_palco', null, ID_PALCO)
      const nova = await novaAnonima()
      expect((await parear(nova, codigo, 'obs_palco')).dispositivo).toBe(ID_PALCO)
      expect(await mensagensPublicadas(db, TOPICO_PALCO)).toHaveLength(1)
      expect(await registrar(nova, doGesto(antigo))).toBe('erro 22023') // o tópico conferido é o da sessão que chama
      const novo = novoComando()
      await publicar(novo, 'Victory') // agora em gestos:<uid novo>
      expect(await mensagensPublicadas(db, `gestos:${nova.sub}`)).toHaveLength(1)
      expect(await registrar(nova, doGesto(novo))).toBe('ok') // controle
      expect(await contar('registro_acoes')).toBe(1)
    })

    // ----- limite com trava (D3) -----

    test('e6-limite-por-minuto', async () => {
      await semearAcao(db, { quantas: 60, segundosAtras: 30 })
      expect(await registrar(palco, toque())).toBe('erro 54000')
      expect(await contar('registro_acoes')).toBe(60) // nenhuma linha nova
      await db.query(`update public.registro_acoes set criado_em = now() - interval '61 seconds'`)
      expect(await registrar(palco, toque())).toBe('ok')
      expect(await contar('registro_acoes')).toBe(61)
    })

    test('e6-limite-por-hora', async () => {
      await semearAcao(db, { quantas: 599, segundosAtras: 30 * 60 }) // na última hora, fora do último minuto
      expect(await registrar(palco, toque())).toBe('ok') // a 600ª
      expect(await registrar(palco, toque())).toBe('erro 54000')
      expect(await contar('registro_acoes')).toBe(600)
    })

    test('e6-limite-por-episodio', async () => {
      await criarEpisodioOutro()
      await semearAcao(db, { episodio: ID_OUTRO, quantas: 60, segundosAtras: 30 }) // no último minuto, de outro episódio
      expect(await registrar(palco, toque())).toBe('ok') // o limite é do episódio ativo
    })

    test('e6-trava-tomada', async () => {
      expect(await travas('registrar_acao')).toBe(0)
      await db.exec('savepoint trava')
      expect(await registrar(palco, toque())).toBe('ok')
      // A trava de transação de chave fixa fica até o fim da transação: prova só que existe (revisão 1, N6); a concorrência real
      // não é provada no PGlite (conexão única).
      expect(await travas('registrar_acao')).toBe(1)
      expect(await travas('enviar_gesto')).toBe(0)
      await db.exec('rollback to savepoint trava')
      expect(await travas('registrar_acao')).toBe(0)
    })

    test('e6-trava-antes-da-contagem', async () => {
      // pg_locks não mostra a ordem: ela é conferida no corpo instalado (pg_get_functiondef). A trava vem antes de toda leitura
      // de registro_acoes (a consulta do gesto_id repetido e as duas contagens) e da gravação.
      const corpo = await definicao(ASSINATURA_REGISTRAR)
      const trava = corpo.indexOf(`pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('registrar_acao'))`)
      const primeiraLeitura = corpo.indexOf('public.registro_acoes')
      const repetido = corpo.indexOf('x.gesto_id = p_comando')
      const contagem = corpo.indexOf('pg_catalog.count(*)')
      expect([trava > 0, primeiraLeitura > 0, repetido > 0, contagem > 0]).toEqual([true, true, true, true])
      expect([trava < primeiraLeitura, trava < repetido, trava < contagem]).toEqual([true, true, true])
    })

    test('e6-contagens-usam-o-indice', async () => {
      // Os predicados da migração (com as variáveis), conferidos no texto dela.
      const PREDICADOS = [
        `x.episodio_id = p_episodio and x.criado_em > pg_catalog.now() - interval '1 minute'`,
        `x.episodio_id = p_episodio and x.criado_em > pg_catalog.now() - interval '1 hour'`,
        `r.episodio_id = p_episodio and (r.criado_em, r.id) < (coalesce(p_antes_em, 'infinity'::timestamptz), coalesce(p_antes_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)) order by r.criado_em desc, r.id desc limit p_limite`,
        `r.topic = 'gestos:' || (select auth.uid())::text and r.extension = 'broadcast' and r.private and r.inserted_at > pg_catalog.timezone('utc', pg_catalog.now()) - interval '2 minutes'`,
      ]
      for (const p of PREDICADOS) expect(normal(migracaoDoRegistro())).toContain(normal(p))
      // As mesmas consultas com os valores no lugar das variáveis (o plano custom que o PL/pgSQL usa).
      await criarEpisodioOutro()
      await semearAcao(db, { quantas: 50, segundosAtras: 30 })
      await semearAcao(db, { episodio: ID_OUTRO, quantas: 50, segundosAtras: 30 })
      await ligarGestos()
      await publicar(novoComando(), 'Victory')
      await db.query(
        `insert into realtime.messages (topic, extension, event, private, payload) select 'estudio', 'broadcast', 'gesto', true, '{}'::jsonb from generate_series(1, 50)`)
      const ep = `'${ID_EPISODIO}'::uuid`
      const CONSULTAS: [string, string, RegExp][] = [
        ['minuto', `select count(*) from public.registro_acoes x where x.episodio_id = ${ep} and x.criado_em > now() - interval '1 minute'`,
          /Index Cond: \(\(episodio_id = '[^']+'::uuid\) AND \(criado_em > /],
        ['hora', `select count(*) from public.registro_acoes x where x.episodio_id = ${ep} and x.criado_em > now() - interval '1 hour'`,
          /Index Cond: \(\(episodio_id = '[^']+'::uuid\) AND \(criado_em > /],
        ['primeira página', `select r.id from public.registro_acoes r where r.episodio_id = ${ep}
          and (r.criado_em, r.id) < (coalesce(null::timestamptz, 'infinity'::timestamptz), coalesce(null::uuid, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
          order by r.criado_em desc, r.id desc limit 50`, /Index Cond: \(\(episodio_id = '[^']+'::uuid\) AND \(ROW\(criado_em, id\) < ROW\(/],
        ['página seguinte', `select r.id from public.registro_acoes r where r.episodio_id = ${ep}
          and (r.criado_em, r.id) < (coalesce('2026-11-28 12:00:00+00'::timestamptz, 'infinity'::timestamptz), coalesce(${ep}, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
          order by r.criado_em desc, r.id desc limit 50`, /Index Cond: \(\(episodio_id = '[^']+'::uuid\) AND \(ROW\(criado_em, id\) < ROW\(/],
      ]
      const filho = (await db.query<{ n: string }>(
        `select c.relname as n from pg_inherits i join pg_class c on c.oid = i.inhrelid where i.inhparent = 'realtime.messages_replay_index'::regclass`)).rows
      expect(filho).toHaveLength(1)
      await db.query(`select set_config('enable_seqscan', 'off', true)`)
      const plano = async (sql: string) => (await db.query<{ 'QUERY PLAN': string }>(`explain ${sql}`)).rows.map((l) => l['QUERY PLAN']).join('\n')
      for (const [nome, sql, condicao] of CONSULTAS) {
        const p = await plano(sql)
        expect([nome, p.includes('registro_acoes_episodio_criado'), condicao.test(p), /\bSort\b/.test(p)]).toEqual([nome, true, true, false])
      }
      // O vínculo do gesto usa messages_replay_index (topic, inserted_at), como as contagens do enviar_gesto.
      const vinculo = await plano(`select (r.payload ->> 'gesto') from realtime.messages r
        where r.topic = '${TOPICO_PALCO}' and r.extension = 'broadcast' and r.private and r.inserted_at > timezone('utc', now()) - interval '2 minutes'
          and r.event = 'gesto' and r.payload ->> 'gesto_id' = '${ID_EPISODIO}' and r.payload ->> 'dispositivo' = '${ID_CAMERA}'
        order by r.inserted_at asc, r.id asc limit 1`)
      expect([vinculo.includes(filho[0].n), /Index Cond: \(\(topic = 'gestos:[^']+'::text\) AND \(inserted_at > /.test(vinculo)]).toEqual([true, true])
      await db.query(`select set_config('enable_seqscan', 'on', true)`)
    })

    // ----- leitura paginada só para membros (D5) -----

    test.each(['palco', 'camera', 'obs_camera', 'estranho', 'solta', 'revogado', 'anon'])('e6-registro-so-membro: %s', async (nome) => {
      await cadastrarSessoesExtras()
      await semearAcao(db)
      const r = await ler(sessao(nome))
      if (nome === 'anon') expect(erro(r).message).toBe('permission denied for function registro_do_episodio')
      else expect(codigoDoErro(erro(r))).toBe('42501')
      expect(linhas(await ler(bia))).toHaveLength(1) // controle
    })

    test.each(['palco', 'camera', 'obs_camera'])('e6-dispositivo-nao-le-a-tabela: %s', async (nome) => {
      await semearAcao(db)
      const conta = 'select count(*)::int as n from public.registro_acoes'
      expect(linhas(await comoSessao(db, sessao(nome), conta))).toEqual([{ n: 0 }])
      expect(linhas(await comoSessao(db, bia, conta))).toEqual([{ n: 1 }]) // controle
    })

    test('e6-nomes-so-equipe', async () => {
      await semearComNomes()
      // Os papéis das sessões, como na semeadura de banco.ts (revisão 1, I3).
      expect([await papel(bia), await papel(ana), await papel(adm)]).toEqual(['apresentadora', 'equipe', 'admin'])
      const nomes = async (quem: Claims) => linhas(await ler(quem)).map((l) =>
        [l.acao, l.cena_nome, l.som_rotulo, l.som_emoji, l.aviso_titulo, l.membro_nome, l.dispositivo_tipo, l.dispositivo_rotulo])
      expect(await nomes(bia)).toEqual([
        ['proximo_aviso', null, null, null, 'Aviso', null, null, null],
        ['som', null, 'Som 1', '👏', null, null, null, null],
        ['cena', 'Abertura', null, null, null, null, null, null],
      ])
      const daEquipe = [
        ['proximo_aviso', null, null, null, 'Aviso', 'Bia', null, null],
        ['som', null, 'Som 1', '👏', null, null, 'camera', 'Celular de gravação'],
        ['cena', 'Abertura', null, null, null, 'Ana', null, null],
      ]
      expect(await nomes(ana)).toEqual(daEquipe)
      expect(await nomes(adm)).toEqual(daEquipe)
    })

    test.each(['ana', 'bia', 'adm'])('e6-registro-igual-a-rls: %s', async (nome) => {
      const quem = sessao(nome)!
      await semearComNomes()
      await semearAcao(db, { quantas: 4, segundosAtras: 10 }) // quatro no mesmo instante: o desempate é o id
      await criarEpisodioOutro()
      await semearAcao(db, { episodio: ID_OUTRO, quantas: 2 }) // de outro episódio: fora
      const { lidas } = await lerTudo(quem, 3) // todas as páginas
      expect(lidas).toHaveLength(7)
      type Direta = { id: string; criado_em: Date; origem: string; acao: string; teste: boolean; cena_id: string | null; som_id: string | null
        aviso_id: string | null; membro_id: string | null; dispositivo_id: string | null }
      const diretas = linhas(await comoSessao<Direta>(db, quem, `select id, criado_em, origem::text as origem, acao::text as acao, teste, cena_id,
        som_id, aviso_id, membro_id, dispositivo_id from public.registro_acoes where episodio_id = $1 order by criado_em desc, id desc`, [ID_EPISODIO]))
      expect(lidas.map((l) => ({ id: l.id, criado_em: l.criado_em, origem: l.origem, acao: l.acao, teste: l.teste, cena_id: l.cena_id,
        som_id: l.som_id, aviso_id: l.aviso_id, membro_id: l.membro_id, dispositivo_id: l.dispositivo_id }))).toEqual(diretas)
      // Os nomes: os do select direto em cada tabela, com a RLS da sessão (sem a linha, nulo).
      const mapa = async (sql: string) => new Map(linhas(await comoSessao<{ id: string; v: string[] }>(db, quem, sql)).map((l) => [l.id, l.v]))
      const membros = await mapa('select id, array[nome] as v from public.membros')
      const dispositivos = await mapa('select id, array[tipo::text, rotulo] as v from public.dispositivos')
      const cenas = await mapa('select id, array[nome_exibicao] as v from public.cenas')
      const sons = await mapa('select id, array[rotulo, emoji] as v from public.sons')
      const avisos = await mapa('select id, array[titulo] as v from public.avisos')
      const de = (m: Map<string, string[]>, id: string | null, n: number) => (id === null ? [...Array(n)].map(() => null) : m.get(id) ?? [...Array(n)].map(() => null))
      for (const l of lidas) {
        expect([l.id, l.membro_nome, l.dispositivo_tipo, l.dispositivo_rotulo, l.cena_nome, l.som_rotulo, l.som_emoji, l.aviso_titulo]).toEqual([
          l.id, ...de(membros, l.membro_id, 1), ...de(dispositivos, l.dispositivo_id, 2), ...de(cenas, l.cena_id, 1), ...de(sons, l.som_id, 2),
          ...de(avisos, l.aviso_id, 1),
        ])
      }
    })

    test('e6-pagina-e-cursor', async () => {
      // 120 linhas: 44 em instantes distintos, 10 no mesmo instante (a fronteira da primeira página cai no meio delas) e 66 depois.
      await db.query(
        `insert into public.registro_acoes (episodio_id, origem, acao, dispositivo_id, criado_em)
         select $1, 'toque', 'clipe', $2, now() - (case when g <= 44 then g when g <= 54 then 45 else g - 9 end) * interval '1 second'
         from generate_series(1, 120) g`, [ID_EPISODIO, ID_PALCO])
      const { paginas, lidas } = await lerTudo(ana, 50)
      expect(paginas).toEqual([50, 50, 20])
      expect(new Set(lidas.map((l) => l.id)).size).toBe(120) // nenhuma repetida nem perdida
      const ordem = (await db.query<{ id: string }>('select id from public.registro_acoes order by criado_em desc, id desc')).rows.map((l) => l.id)
      expect(lidas.map((l) => l.id)).toEqual(ordem) // criado_em desc, id desc
      expect(lidas[49].cursor_em).toBe(lidas[50].cursor_em) // a fronteira caiu no grupo do mesmo instante
      expect(new Set(lidas.slice(44, 54).map((l) => l.cursor_em)).size).toBe(1)
    })

    test('e6-limite-da-pagina', async () => {
      await semearAcao(db, { quantas: 101 })
      const casos: [string, unknown[]][] = [
        ['p_limite 0', [ID_EPISODIO, null, null, 0]],
        ['p_limite 101', [ID_EPISODIO, null, null, 101]],
        ['p_limite nulo', [ID_EPISODIO, null, null, null]],
        ['cursor só com p_antes_em', [ID_EPISODIO, '2026-11-28 12:00:00+00', null, 50]],
        ['cursor só com p_antes_id', [ID_EPISODIO, null, ID_PALCO, 50]],
        ['p_episodio nulo', [null, null, null, 50]],
      ]
      for (const [caso, p] of casos) expect([caso, codigoDoErro(erro(await comoSessao(db, ana, LE, p)))]).toEqual([caso, '22023'])
      // Controles: as fronteiras 1 e 100 (LIMITE_DO_REGISTRO), com 101 linhas no episódio.
      expect(linhas(await comoSessao(db, ana, LE, [ID_EPISODIO, null, null, 1]))).toHaveLength(1)
      expect(linhas(await comoSessao(db, ana, LE, [ID_EPISODIO, null, null, 100]))).toHaveLength(100)
    })

    test('e6-limite-igual-ao-do-dominio', async () => {
      // Teste cruzado (PLA-007, Tarefa 2): o teto de p_limite da função é o LIMITE_DO_REGISTRO do domínio (aovivo/registro.ts),
      // que a tela usa para pedir as páginas; o domínio não lê arquivo do repositório, então a ligação fica aqui (como o
      // INTERVALO_DO_SERVIDOR_MS da E5).
      await semearAcao(db, { quantas: LIMITE_DO_REGISTRO + 1 })
      expect(linhas(await comoSessao(db, ana, LE, [ID_EPISODIO, null, null, LIMITE_DO_REGISTRO]))).toHaveLength(LIMITE_DO_REGISTRO)
      expect(codigoDoErro(erro(await comoSessao(db, ana, LE, [ID_EPISODIO, null, null, LIMITE_DO_REGISTRO + 1])))).toBe('22023')
    })

    test('e6-funcao-que-libera-tudo-e-pega', async () => {
      // O rpc:grants-check e o data-api:check não leem o corpo: uma função que esqueça uma conferência passa nos dois (limite N5);
      // só os testes de banco a pegam. Sabotagem em memória, desfeita no rollback do teste.
      await semearAcao(db)
      await ligarGestos()
      const g = novoComando() // nunca publicado
      expect(codigoDoErro(erro(await ler(palco)))).toBe('42501') // controle
      expect(await registrar(palco, doGesto(g))).toBe('erro 22023') // controle
      const trocar = async (assinatura: string, trecho: string, novo: string) => {
        const d = await definicao(assinatura)
        expect(d).toContain(trecho)
        await db.exec(d.replace(trecho, novo))
      }
      await trocar(ASSINATURA_LER, 'if v_papel is null then', 'if false then') // sem a conferência de papel
      await trocar(ASSINATURA_REGISTRAR, 'if p_dispositivo is not null then', 'if false then') // sem o vínculo do gesto
      expect(linhas(await ler(palco))).toHaveLength(1) // a leitura que e6-registro-so-membro nega
      expect(await registrar(palco, doGesto(g))).toBe('ok') // o gesto que e6-gesto-sem-publicacao-negado nega
    })

    test('e6-palco-antigo-depois-da-migracao', async () => {
      // O app da E5 aberto antes do deploy da E6 faz o insert direto (as colunas do adaptador): perde só a linha. O adaptador lança
      // ErroDoAoVivo, o palco engole e a ação segue (prova da janela de deploy; revisão 1, N8).
      const r = erro(await comoSessao(db, palco,
        `insert into public.registro_acoes (episodio_id, origem, acao, cena_id, som_id, aviso_id, membro_id, teste) values ($1, 'toque', 'clipe', null, null, null, $2, true)`,
        [ID_EPISODIO, UID_ANA]))
      expect([codigoDoErro(r), r.message]).toEqual(['42501', negado('registro_acoes')])
      expect(await contar('registro_acoes')).toBe(0)
    })
  })
})
