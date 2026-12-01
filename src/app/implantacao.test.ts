import { describe, test, expect } from 'vitest'
import configuracaoDoVite, { LICENCAS_NO_DEPLOY, versaoDoBuild } from '../../vite.config'
import { lerArquivoDoRepositorio } from './lerArquivoDoRepositorio'

/**
 * Configuração de build e de deploy dos gestos (PLA-006, Tarefa 5; VER-062).
 *
 * `fonteDaVercelParaRegExp` reproduz, para o subconjunto usado aqui, o que a Vercel faz com o `source` de `rewrites` e
 * `headers`: `@vercel/routing-utils` 6.6.1 (`sourceToRegex`) chama o `pathToRegexp` do `path-to-regexp` 6.1.0 (e
 * compara com o 6.3.0) com `{ strict: true, sensitive: true, delimiter: '/' }`. Lido na fonte do `path-to-regexp` 6.3.0
 * (`lexer`, `parse`, `tokensToRegexp`): texto fixo escapado; um grupo `(…)` vira parâmetro com o padrão dado e, se
 * precedido de `/` ou `.`, esse caractere vira o prefixo, `(?:\/(padrão))`; `:nome` sem padrão usa `[^\/]+?`;
 * `strict` não põe a barra final opcional; termina em `$`; `sensitive` → sem a flag `i`. O resto da sintaxe
 * (`*`, `+`, `?`, `{}`, `\`) não é usado nos arquivos daqui e lança, para o teste nunca aceitar o que não sabe converter.
 */
function fonteDaVercelParaRegExp(fonte: string): RegExp {
  const escapar = (s: string) => s.replace(/([.+*?=^!:${}()[\]|/\\])/g, '\\$1')
  let rota = '^'
  let texto = ''
  let i = 0
  while (i < fonte.length) {
    const c = fonte[i]
    if ('*+?{}\\'.includes(c)) throw new Error(`sintaxe não reproduzida no teste: ${c} em ${fonte}`)
    let nome = ''
    let padrao = ''
    if (c === ':') {
      let j = i + 1
      while (j < fonte.length && /[A-Za-z0-9_]/.test(fonte[j])) nome += fonte[j++]
      if (!nome) throw new Error(`parâmetro sem nome em ${fonte}`)
      i = j
    }
    if (fonte[i] === '(') {
      let conta = 1
      let j = i + 1
      if (fonte[j] === '?') throw new Error(`padrão começa com ? em ${fonte}`)
      while (j < fonte.length) {
        if (fonte[j] === ')' && --conta === 0) break
        if (fonte[j] === '(') {
          conta++
          if (fonte[j + 1] !== '?') throw new Error(`grupo de captura dentro do padrão em ${fonte}`)
        }
        padrao += fonte[j++]
      }
      if (conta) throw new Error(`padrão sem fechar em ${fonte}`)
      i = j + 1
    }
    if (nome || padrao) {
      const anterior = texto.slice(-1)
      const prefixo = anterior === '/' || anterior === '.' ? anterior : ''
      rota += escapar(prefixo ? texto.slice(0, -1) : texto)
      texto = ''
      const p = padrao || '[^\\/]+?'
      rota += prefixo ? `(?:${escapar(prefixo)}(${p}))` : `(${p})`
      continue
    }
    texto += c
    i++
  }
  return new RegExp(`${rota}${escapar(texto)}$`)
}

type Cabecalho = { key: string; value: string }
type Vercel = {
  rewrites?: { source: string; destination: string }[]
  headers?: { source: string; headers: Cabecalho[] }[]
}
const lerVercel = async () => JSON.parse(await lerArquivoDoRepositorio('vercel.json')) as Vercel

/** Um plugin do Vite visto pelo teste: só o que o `licencas-no-build` usa. */
type PluginVisto = {
  name?: string
  apply?: unknown
  generateBundle?: (this: { emitFile(a: { type: string; fileName?: string; source?: unknown }): string }) => unknown
}
const pluginsDoVite = () => ((configuracaoDoVite.plugins ?? []) as unknown[]).flat(Infinity as 1) as PluginVisto[]

describe('build e deploy (VER-062)', () => {
  test('vite-worker-em-es: o vite.config.ts monta os workers em formato ES (N6; o padrão do Vite é iife)', () => {
    expect(configuracaoDoVite.worker?.format).toBe('es')
  })

  test('assets-fora-da-rewrite: a rewrite de SPA, convertida como a Vercel converte, não pega /assets/ nem /licencas/ (N7; rodada 1, I1)', async () => {
    // o conversor reproduz o path-to-regexp nas fontes conhecidas (texto conferido na leitura da fonte 6.3.0); o
    // `RegExp.source` escapa a barra de dentro do padrão, e é esse `source` que o `sourceToRegex` da Vercel devolve como `src`
    expect(fonteDaVercelParaRegExp('/((?!assets/).*)').source).toBe('^(?:\\/((?!assets\\/).*))$')
    expect(fonteDaVercelParaRegExp('/((?!assets/|licencas/).*)').source).toBe('^(?:\\/((?!assets\\/|licencas\\/).*))$')
    expect(fonteDaVercelParaRegExp('/(.*)').source).toBe('^(?:\\/(.*))$')
    expect(fonteDaVercelParaRegExp('/assets/(.*)').source).toBe('^\\/assets(?:\\/(.*))$')
    expect(fonteDaVercelParaRegExp('/assets/(.*)').flags).toBe('')

    const { rewrites = [] } = await lerVercel()
    expect(rewrites).toHaveLength(1)
    expect(rewrites[0].destination).toBe('/index.html')
    const rewrite = fonteDaVercelParaRegExp(rewrites[0].source)
    for (const caminho of [
      '/assets/x-abc.wasm', '/assets/gesture_recognizer-abc.task', '/assets/index-abc.js', '/assets/',
      '/licencas/LICENSE-APACHE-2.0.txt', '/licencas/NOTICE.txt', '/licencas/',
    ])
      expect(rewrite.test(caminho), caminho).toBe(false)
    for (const caminho of ['/', '/camera', '/obs/palco', '/obs/camera', '/painel', '/assetsx', '/x/assets/y', '/licencasx'])
      expect(rewrite.test(caminho), caminho).toBe(true)
  })

  test('cache-so-em-assets: o Cache-Control (e o immutable de um ano) só é definido na fonte /assets/(.*)', async () => {
    const { headers = [] } = await lerVercel()
    // nenhuma outra regra mexe no Cache-Control (rodada 1, N5: uma regra em /(.*) também valeria para /assets/)
    const comCache = headers.filter((h) => h.headers.some((c) => c.key.toLowerCase() === 'cache-control'))
    expect(comCache.map((h) => h.source)).toEqual(['/assets/(.*)'])
    const comImutavel = headers.filter((h) => h.headers.some((c) => /immutable/i.test(c.value)))
    expect(comImutavel.map((h) => h.source)).toEqual(['/assets/(.*)'])
    expect(comImutavel[0].headers).toEqual([{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }])
    const fonte = fonteDaVercelParaRegExp(comImutavel[0].source)
    expect(fonte.test('/assets/x-abc.wasm')).toBe(true)
    for (const caminho of ['/', '/index.html', '/camera', '/obs/palco', '/assets', '/licencas/NOTICE.txt'])
      expect(fonte.test(caminho), caminho).toBe(false)
  })

  test('licencas-no-build: o build emite a licença e o aviso do MediaPipe em dist/licencas/, com os bytes de modelos/ (rodada 1, I1)', async () => {
    expect(LICENCAS_NO_DEPLOY.map((l) => l.destino)).toEqual(['licencas/LICENSE-APACHE-2.0.txt', 'licencas/NOTICE.txt'])
    const plugin = pluginsDoVite().find((p) => p.name === 'revocast:licencas-no-deploy')
    expect(plugin?.apply).toBe('build')
    const emitidos: { type: string; fileName?: string; source?: unknown }[] = []
    await plugin?.generateBundle?.call({ emitFile: (a) => (emitidos.push(a), a.fileName ?? '') })
    expect(emitidos.map((e) => [e.type, e.fileName])).toEqual([
      ['asset', 'licencas/LICENSE-APACHE-2.0.txt'],
      ['asset', 'licencas/NOTICE.txt'],
    ])
    for (const [i, { origem }] of LICENCAS_NO_DEPLOY.entries()) {
      const fonte = await lerArquivoDoRepositorio(origem)
      expect(fonte.length).toBeGreaterThan(0)
      expect(new TextDecoder().decode(emitidos[i].source as Uint8Array)).toBe(fonte)
    }
  })
})

describe('versão do build (PLA-007, D7, F3; revisão 1, I8; Tarefa 4)', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567'

  test('versao-do-build: os 7 primeiros do VERCEL_GIT_COMMIT_SHA; fora da Vercel ou fora da forma, local', () => {
    expect(versaoDoBuild({})).toBe('local')
    expect(versaoDoBuild({ VERCEL_GIT_COMMIT_SHA: SHA })).toBe('0123456')
    // fora da forma (vazio, curto, longo, maiúsculas, com espaço, não hexadecimal, indefinido) → local, nunca o texto cru
    for (const v of ['', '0123456', `${SHA}0`, SHA.toUpperCase(), ` ${SHA}`, `${SHA}\n`, 'g'.repeat(40), undefined])
      expect(versaoDoBuild({ VERCEL_GIT_COMMIT_SHA: v }), String(v)).toBe('local')
    // só a variável de sistema da Vercel (F3): nenhuma outra variável do ambiente entra
    expect(versaoDoBuild({ GITHUB_SHA: SHA, VITE_VERSAO: '0123456' })).toBe('local')
  })

  test('versao-do-build: o define embute a versão como texto JSON, a partir do ambiente lido sem process.env direto', async () => {
    // o `export default` é o objeto (nunca a forma de função do defineConfig)
    expect(typeof configuracaoDoVite).toBe('object')
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
    expect(configuracaoDoVite.define).toEqual({ __VERSAO_DO_APP__: JSON.stringify(versaoDoBuild(env)) })
    // nenhum `process.env` direto (o tsc sem os tipos do Node daria TS2591): só pelo `globalThis`, com `?.`
    const fonte = await lerArquivoDoRepositorio('vite.config.ts')
    expect(fonte).not.toMatch(/(?<![.?])\bprocess\.env\b/)
    expect(fonte).toContain('(globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}')
  })

  test('versao-do-app: a página lê a versão embutida pelo define, na forma fechada', async () => {
    const { VERSAO_DO_APP } = await import('./versao')
    const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {}
    expect(VERSAO_DO_APP).toBe(versaoDoBuild(env))
    expect(VERSAO_DO_APP).toMatch(/^(?:[0-9a-f]{7}|local)$/)
  })

  test('versao-da-pagina: a versão embutida é relida por lerVersao; fora da forma, local (revisão da T4, N2)', async () => {
    const { versaoDaPagina } = await import('./versao')
    expect(versaoDaPagina('abc1234')).toBe('abc1234')
    expect(versaoDaPagina('local')).toBe('local')
    for (const v of ['ABC1234', 'abc12345', '<script>', '', 1234567, null, undefined, { versao: 'abc1234' }]) expect(versaoDaPagina(v), String(v)).toBe('local')
  })
})

/**
 * CSP e cabeçalhos de segurança do deploy (PLA-007, D12, F4–F6; Tarefa 7; VER-076). O `vercel.json` é lido como texto e
 * a política é dividida em diretivas (`;`) e fontes (espaços), como o navegador a lê. O hash do único `<script>` em linha
 * do `index.html` é recalculado aqui (SHA-256 em base64 do texto exato entre as marcas, com `crypto.subtle`): mudar o script
 * sem atualizar a CSP reprova.
 */
type Diretivas = Map<string, string[]>
function lerCsp(valor: string): Diretivas {
  const diretivas: Diretivas = new Map()
  for (const parte of valor.split(';')) {
    const [nome, ...fontes] = parte.trim().split(/\s+/).filter(Boolean)
    if (!nome) continue
    // diretiva repetida: o navegador ignora a segunda, então o teste recusa (o que está escrito tem de ser o que vale)
    expect(diretivas.has(nome.toLowerCase()), `diretiva repetida: ${nome}`).toBe(false)
    diretivas.set(nome.toLowerCase(), fontes)
  }
  return diretivas
}
const regraDeTudo = async () => (await lerVercel()).headers?.find((h) => h.source === '/(.*)')
const valorDe = (cabecalhos: Cabecalho[] | undefined, chave: string) => cabecalhos?.filter((c) => c.key.toLowerCase() === chave.toLowerCase()).map((c) => c.value)
const cspDoVercel = async () => {
  const valores = valorDe((await regraDeTudo())?.headers, 'Content-Security-Policy') ?? []
  expect(valores).toHaveLength(1)
  return lerCsp(valores[0])
}

/** O texto exato do único `<script>` em linha (sem atributos) do `index.html`. */
async function scriptEmLinhaDoIndex(html?: string): Promise<string> {
  const texto = html ?? (await lerArquivoDoRepositorio('index.html'))
  const emLinha = [...texto.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
  expect(emLinha).toHaveLength(1)
  // nenhum outro script sem `src` (com atributos) escaparia da conta acima
  expect([...texto.matchAll(/<script\b[^>]*>/g)].filter((m) => !/\bsrc=/.test(m[0])).length).toBe(1)
  return emLinha[0]
}
async function sha256Base64(texto: string): Promise<string> {
  // o `crypto.subtle` global (Node e Vitest), sem import de `node:crypto` (revisão da T7, N3); bytes em UTF-8, como o navegador
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)))
  return btoa(String.fromCharCode(...bytes))
}

describe('CSP e cabeçalhos de segurança (PLA-007, D12; Tarefa 7; VER-076)', () => {
  test('csp-presente: CSP, nosniff e Referrer-Policy em /(.*), que vale para as rotas da SPA e para /assets/ (worker); o cache de /assets/ continua', async () => {
    const regra = await regraDeTudo()
    expect(regra).toBeDefined()
    expect(valorDe(regra?.headers, 'Content-Security-Policy')).toHaveLength(1)
    expect(valorDe(regra?.headers, 'X-Content-Type-Options')).toEqual(['nosniff'])
    expect(valorDe(regra?.headers, 'Referrer-Policy')).toEqual(['same-origin'])
    // a fonte casa o caminho pedido (antes da rewrite, F5): rotas da SPA, o index e o script do worker em /assets/
    const fonte = fonteDaVercelParaRegExp('/(.*)')
    for (const caminho of ['/', '/painel', '/controle', '/obs/palco', '/obs/camera', '/camera', '/entrar', '/index.html', '/assets/reconhecedor.worker-abc.js', '/licencas/NOTICE.txt'])
      expect(fonte.test(caminho), caminho).toBe(true)
    // nenhuma outra regra repete um desses cabeçalhos (duas CSPs seriam somadas pelo navegador; dois valores, ambíguos)
    const { headers = [] } = await lerVercel()
    for (const chave of ['content-security-policy', 'x-content-type-options', 'referrer-policy'])
      expect(headers.filter((h) => h.headers.some((c) => c.key.toLowerCase() === chave)).map((h) => h.source), chave).toEqual(['/(.*)'])
    // o cache imutável de /assets/ continua só lá (o cache-so-em-assets confere o resto)
    expect(headers.find((h) => h.source === '/assets/(.*)')?.headers).toEqual([{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }])
    // as diretivas são exatamente as da D12 (o hash é conferido pelo csp-com-o-hash-do-script)
    const csp = await cspDoVercel()
    const semHash = new Map([...csp].map(([n, f]) => [n, f.map((x) => (/^'sha256-/.test(x) ? "'sha256-…'" : x))]))
    expect(Object.fromEntries(semHash)).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'", "'sha256-…'", "'wasm-unsafe-eval'"],
      'worker-src': ["'self'"],
      'connect-src': ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co', 'ws://127.0.0.1:*', 'blob:'],
      'img-src': ["'self'", 'data:', 'blob:', 'https://*.supabase.co'],
      'media-src': ["'self'", 'blob:', 'https://*.supabase.co'],
      'style-src': ["'self'", 'https://fonts.googleapis.com'],
      'font-src': ['https://fonts.gstatic.com'],
      'object-src': ["'none'"],
      'base-uri': ["'none'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'none'"],
    })
  })

  test("csp-sem-unsafe: script-src sem 'unsafe-inline' nem 'unsafe-eval'; nenhum * ou esquema solto; object-src, base-uri e frame-ancestors 'none'; nenhuma telemetria", async () => {
    const csp = await cspDoVercel()
    const script = csp.get('script-src') ?? []
    expect(script).toContain("'self'")
    for (const proibida of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "'strict-dynamic'"]) expect(script, proibida).not.toContain(proibida)
    // e em nenhuma outra diretiva (o style-src também não precisa: o React escreve estilo pelo CSSOM, D12)
    for (const [nome, fontes] of csp) {
      for (const f of fontes) {
        expect(["'unsafe-inline'", "'unsafe-eval'"], `${nome} ${f}`).not.toContain(f.toLowerCase())
        // `*` solto, `https:`/`http:`/`ws:`/`wss:` solto ou curinga de domínio inteiro (`https://*`) liberariam qualquer origem
        expect(/^(\*|https?:|wss?:|[a-z]+:\/\/\*(:\*)?)$/i.test(f), `${nome} ${f}`).toBe(false)
        // nenhum domínio de telemetria do MediaPipe (F6 do PLA-006: odml.pa.googleapis.com) nem o googleapis inteiro
        expect(/odml|\*\.googleapis\.com|\.pa\.googleapis/i.test(f), `${nome} ${f}`).toBe(false)
      }
    }
    expect(csp.get('default-src')).toEqual(["'self'"])
    expect(csp.get('object-src')).toEqual(["'none'"])
    expect(csp.get('base-uri')).toEqual(["'none'"])
    expect(csp.get('frame-ancestors')).toEqual(["'none'"])
  })

  test('csp-com-o-hash-do-script: o SHA-256 do único <script> em linha do index.html está em script-src (e é o único hash)', async () => {
    const script = await scriptEmLinhaDoIndex()
    const hash = `'sha256-${await sha256Base64(script)}'`
    const fontes = (await cspDoVercel()).get('script-src') ?? []
    expect(fontes).toContain(hash)
    expect(fontes.filter((f) => /^'sha(256|384|512)-/.test(f))).toEqual([hash])
    // o cálculo pega o texto exato: uma letra a mais no script muda o hash (o mesmo método da sabotagem do Passo 5)
    const html = await lerArquivoDoRepositorio('index.html')
    const mudado = await scriptEmLinhaDoIndex(html.replace("'/obs/palco'", "'/obs/palcO'"))
    expect(`'sha256-${await sha256Base64(mudado)}'`).not.toBe(hash)
  })

  test('csp-cobre-as-origens: connect-src com o Supabase (https e wss), o obs-websocket local e blob:; estilos e fontes só da origem e do Google Fonts', async () => {
    const csp = await cspDoVercel()
    const connect = csp.get('connect-src') ?? []
    for (const origem of ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co', 'ws://127.0.0.1:*', 'blob:']) expect(connect, origem).toContain(origem)
    // o worker importa o próprio script e o carregador de /assets/ (script-src 'self') e compila o WASM ('wasm-unsafe-eval', F4)
    expect(csp.get('script-src')).toContain("'wasm-unsafe-eval'")
    expect(csp.get('worker-src')).toEqual(["'self'"])
    // fora da própria origem, só o Google Fonts (D12; a hospedagem das fontes é decisão do responsável)
    expect((csp.get('style-src') ?? []).filter((f) => f !== "'self'")).toEqual(['https://fonts.googleapis.com'])
    expect((csp.get('font-src') ?? []).filter((f) => f !== "'self'")).toEqual(['https://fonts.gstatic.com'])
    // as mesmas origens que o index.html carrega (o <link> das fontes e os preconnect)
    const html = await lerArquivoDoRepositorio('index.html')
    const externas = [...html.matchAll(/https:\/\/[a-z0-9.-]+/g)].map((m) => m[0])
    expect([...new Set(externas)].sort()).toEqual(['https://fonts.googleapis.com', 'https://fonts.gstatic.com'])
  })
})
