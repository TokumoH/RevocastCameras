// @vitest-environment jsdom
import { afterEach, beforeEach, describe, test, expect, onTestFinished, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import type { ComponentProps } from 'react'
import type { ResultadoDoComando } from '../../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { LeitorDoRegistro, PaginaDoRegistro } from '../../domains/aovivo/portas'
import { MAXIMO_NA_TELA, TAMANHO_DA_PAGINA, cursorDepois, type CursorDoRegistro, type EntradaDoRegistro } from '../../domains/aovivo/registro'
import { lerArquivoDoRepositorio } from '../lerArquivoDoRepositorio'
import { criarRegistroFalso } from '../servicosFalsos'
import { ESPERA_DO_REGISTRO_MS, RELEITURA_DO_REGISTRO_MS, RegistroDeAcoes, TEXTO_DO_REGISTRO } from './RegistroDeAcoes'

/*
 * O registro de ações na tela (PLA-007, Tarefa 5; D5, D6, D15). O leitor é o falso de `servicosFalsos.ts` (páginas
 * programadas) ou, para as leituras em voo, um leitor com promessas que o teste resolve. Relógio falso para `setTimeout`
 * e `Date` (o agendamento padrão do componente). As esperas são por condição (VER-068), nunca por número fixo de voltas.
 */

const EPISODIO = 'e0000000-0000-4000-8000-00000000000a'
const OUTRO_EPISODIO = 'e0000000-0000-4000-8000-00000000000b'
const CENA = 'c0000000-0000-4000-8000-00000000000a'
const SOM = '50000000-0000-4000-8000-000000000001'
const AVISO = 'a0000000-0000-4000-8000-0000000000a1'
const BASE = Date.UTC(2026, 10, 28, 19, 0, 0)

/** A entrada `n`, `n` segundos depois de um instante fixo (n maior = mais nova), como o PostgREST devolve o instante. */
function entrada(n: number, o: Partial<EntradaDoRegistro> = {}): EntradaDoRegistro {
  return {
    id: `aa000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`,
    criadoEm: new Date(BASE + n * 1000).toISOString().replace('Z', '+00:00'),
    origem: 'toque',
    acao: 'clipe',
    teste: false,
    cena: null,
    som: null,
    aviso: null,
    autor: { tipo: 'membro', nome: 'Ana' },
    ...o,
  }
}
/** As entradas de `de` até `ate`, da mais nova para a mais antiga (a ordem do banco). */
const faixa = (de: number, ate: number) => Array.from({ length: de - ate + 1 }, (_, i) => entrada(de - i))
/** Uma página como o adaptador devolve: `cheia` = o banco devolveu `TAMANHO_DA_PAGINA` linhas; o cursor, o da última. */
const pagina = (entradas: EntradaDoRegistro[], o: Partial<PaginaDoRegistro> = {}): PaginaDoRegistro => ({
  entradas,
  cursor: cursorDepois(entradas),
  cheia: entradas.length === TAMANHO_DA_PAGINA,
  ...o,
})

const C1 = 'c1000000-0000-4000-8000-000000000001'
const C2 = 'c1000000-0000-4000-8000-000000000002'
const C3 = 'c1000000-0000-4000-8000-000000000003'
const C4 = 'c1000000-0000-4000-8000-000000000004'
const C5 = 'c1000000-0000-4000-8000-000000000005'
const ultimo = (comandoId: string, resultado: ResultadoDoComando) => ({ comandoId, resultado })

type Props = ComponentProps<typeof RegistroDeAcoes>

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(BASE + 3_600_000)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** Avança o relógio falso (e as promessas que vencem no caminho). */
async function avancar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
/** Espera a condição (VER-068): uma volta de promessas por vez, com teto; nunca um número fixo de voltas. */
async function ate(condicao: () => boolean) {
  for (let i = 0; !condicao(); i++) {
    if (i > 500) throw new Error('a condição não chegou')
    await act(async () => {
      await Promise.resolve()
    })
  }
}

function montar(o: Partial<Props> & { respostas?: (PaginaDoRegistro | ErroDoAoVivo)[] } = {}) {
  const r = criarRegistroFalso()
  const { respostas, ...resto } = o
  r.responder(...(respostas ?? []))
  let props: Props = { leitor: r.leitor, episodioId: EPISODIO, aoVivo: true, ultimo: null, canal: 'conectado', ...resto }
  const tela = render(<RegistroDeAcoes {...props} />)
  const mudar = (p: Partial<Props>) => {
    props = { ...props, ...p }
    tela.rerender(<RegistroDeAcoes {...props} />)
  }
  return { r, tela, mudar }
}

const itens = () => screen.queryAllByRole('listitem')
const lista = () => screen.getByRole('list', { name: TEXTO_DO_REGISTRO.titulo })
const botao = (nome: string) => screen.getByRole('button', { name: nome }) as HTMLButtonElement

/** Leitor com promessas que o teste resolve na ordem (as leituras em voo). */
function leitorEmVoo() {
  const pedidos: { episodioId: string; cursor: CursorDoRegistro | null; responder: (p: PaginaDoRegistro) => void }[] = []
  const leitor: LeitorDoRegistro = {
    pagina: (episodioId, cursor) => new Promise((ok) => pedidos.push({ episodioId, cursor, responder: ok })),
  }
  return { leitor, pedidos }
}

describe('registro de ações — o que aparece (PLA-007, Tarefa 5; D5)', () => {
  test('mostra-as-entradas', async () => {
    const cena = entrada(3, { acao: 'cena', cena: { id: CENA, nome: 'Close' }, autor: { tipo: 'membro', nome: 'Ana' } })
    const aviso = entrada(2, {
      origem: 'gesto',
      acao: 'proximo_aviso',
      teste: true,
      aviso: { id: AVISO, titulo: 'Inscrições JIF' },
      autor: { tipo: 'dispositivo', dispositivo: 'camera', rotulo: 'Celular de gravação' },
    })
    const som = entrada(1, { acao: 'som', som: { id: SOM, rotulo: 'aplauso', emoji: '👏' }, autor: { tipo: 'membro', nome: 'Caio' } })
    // hora **local**: o fuso de São Paulo (UTC−3, sem horário de verão em 2026) separa a hora local da UTC
    // o tsconfig não carrega os tipos do Node: o ambiente vem pelo `globalThis` (como em `vite.config.ts`)
    const ambiente = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    if (ambiente === undefined) throw new Error('sem process.env')
    const fuso = ambiente.TZ
    ambiente.TZ = 'America/Sao_Paulo'
    onTestFinished(() => {
      if (fuso === undefined) delete ambiente.TZ
      else ambiente.TZ = fuso
    })
    const m = montar({ respostas: [pagina([cena, aviso, som])] })
    await avancar(0)
    await ate(() => itens().length === 3)
    const [primeira, segunda, terceira] = itens()
    // HH:MM:SS (conferida também por outro caminho: o Intl no mesmo fuso), no <time> com o instante do banco
    const hora = primeira.querySelector('time')
    expect(cena.criadoEm).toBe('2026-11-28T19:00:03.000+00:00')
    expect(hora?.textContent).toBe('16:00:03')
    expect(hora?.textContent).toBe(new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date(cena.criadoEm)))
    expect(hora?.getAttribute('datetime')).toBe(cena.criadoEm)
    expect(primeira.textContent).toContain(TEXTO_DO_REGISTRO.toque)
    expect(primeira.textContent).toContain('cena: Close')
    expect(primeira.textContent).toContain('Ana')
    expect(primeira.textContent).not.toContain(TEXTO_DO_REGISTRO.teste)
    // o "mostrar aviso" e o "próximo aviso" são gravados como `proximo_aviso`: aparecem como "aviso no ar" (revisão 1, N9)
    expect(segunda.textContent).toContain(TEXTO_DO_REGISTRO.gesto)
    expect(segunda.textContent).toContain('aviso no ar: Inscrições JIF')
    expect(segunda.textContent).not.toMatch(/próximo aviso/i)
    expect(segunda.textContent).toContain('Celular de gravação')
    expect(within(segunda).getByText(TEXTO_DO_REGISTRO.teste).className).toContain('registro__teste')
    expect(terceira.textContent).toContain('som: 👏 aplauso')
    expect(terceira.textContent).toContain('Caio')
    // lista ordenada; aviso educado só na aba Ao vivo
    expect(lista().tagName).toBe('OL')
    expect(lista().getAttribute('aria-live')).toBe('polite')
    m.tela.unmount()
    montar({ aoVivo: false, respostas: [pagina([cena])] })
    await avancar(0)
    await ate(() => itens().length === 1)
    expect(lista().hasAttribute('aria-live')).toBe(false)
  })

  test('nome-com-html-literal', async () => {
    const html = '<img src=x onerror=alert(1)>'
    const m = montar({
      respostas: [
        pagina([
          entrada(2, { autor: { tipo: 'membro', nome: html } }),
          entrada(1, { acao: 'proximo_aviso', aviso: { id: AVISO, titulo: html }, origem: 'gesto', autor: { tipo: 'dispositivo', dispositivo: 'camera', rotulo: html } }),
        ]),
      ],
    })
    await avancar(0)
    await ate(() => itens().length === 2)
    expect(itens()[0].textContent).toContain(html)
    expect(itens()[1].textContent).toContain(`aviso no ar: ${html}`)
    expect(m.tela.container.querySelector('img')).toBeNull()
  })

  test('apresentadora-sem-nome', async () => {
    montar({
      respostas: [
        pagina([
          entrada(2, { autor: { tipo: 'membro', nome: null } }),
          entrada(1, { origem: 'gesto', autor: { tipo: 'dispositivo', dispositivo: null, rotulo: null } }),
        ]),
      ],
    })
    await avancar(0)
    await ate(() => itens().length === 2)
    expect(itens()[0].textContent).toContain(TEXTO_DO_REGISTRO.autorDesconhecido)
    expect(itens()[1].textContent).toContain(TEXTO_DO_REGISTRO.dispositivoDesconhecido)
  })

  test('vazio', async () => {
    montar()
    expect(screen.getByText(TEXTO_DO_REGISTRO.carregando)).toBeTruthy()
    await avancar(0)
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.vazio) !== null)
    expect(screen.queryByText(TEXTO_DO_REGISTRO.carregando)).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('button', { name: TEXTO_DO_REGISTRO.maisAntigas })).toBeNull()
  })

  test('falhou', async () => {
    montar({ respostas: [new ErroDoAoVivo('rede')] })
    await avancar(0)
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.falhou) !== null)
    expect(screen.queryByText(TEXTO_DO_REGISTRO.vazio)).toBeNull()
    expect(screen.queryByText(TEXTO_DO_REGISTRO.carregando)).toBeNull()
    // "Atualizar" tenta de novo e a frase sai com a leitura boa
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.vazio) !== null)
    expect(screen.queryByText(TEXTO_DO_REGISTRO.falhou)).toBeNull()
  })

  test('estilos-do-registro: linhas que quebram, hora tabular, TESTE em pílula com os tokens', async () => {
    montar({ respostas: [pagina([entrada(1, { teste: true })])] })
    await avancar(0)
    await ate(() => itens().length === 1)
    const li = itens()[0]
    expect(li.className).toBe('registro__linha')
    expect(li.querySelector('time')?.className).toBe('registro__hora')
    const css = await lerArquivoDoRepositorio('src/shared/styles/base.css')
    expect(css).toMatch(/\.registro__linha \{[^}]*flex-wrap: wrap;[^}]*min-width: 0;[^}]*overflow-wrap: anywhere;/)
    expect(css).toMatch(/\.registro__hora \{[^}]*font-variant-numeric: tabular-nums;/)
    expect(css).toMatch(/\.registro__teste \{[^}]*color: var\(--ink\);[^}]*background: var\(--pink-soft\);/)
    // alvo de toque de 44 px só nos botões do registro (revisão da T5, N1)
    expect(css).toMatch(/\.botao--registro \{ min-height: 44px; \}/)
    expect(botao(TEXTO_DO_REGISTRO.atualizar).classList.contains('botao--registro')).toBe(true)
  })

  test('falha-nao-rele-sozinha: depois de um erro, nenhuma leitura em laço (revisão da T5, I1)', async () => {
    // histórico (`aoVivo: false`): o erro fica na tela e nada relê
    const h = montar({ aoVivo: false, canal: null, respostas: [new ErroDoAoVivo('rede')] })
    await avancar(0)
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.falhou) !== null)
    await avancar(10_000)
    expect(h.r.chamadas).toHaveLength(1)
    h.tela.unmount()
    // aba Ao vivo: erro na abertura, no `ok` e na reconexão; cada evento lê uma vez e para
    const m = montar({ respostas: [new ErroDoAoVivo('rede'), new ErroDoAoVivo('rede'), new ErroDoAoVivo('rede')] })
    await avancar(0)
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.falhou) !== null)
    await avancar(10_000)
    expect(m.r.chamadas).toHaveLength(1)
    m.mudar({ ultimo: ultimo(C1, 'ok') })
    await avancar(ESPERA_DO_REGISTRO_MS)
    expect(m.r.chamadas).toHaveLength(2)
    await avancar(10_000)
    expect(m.r.chamadas).toHaveLength(2)
    m.mudar({ canal: 'reconectando' })
    m.mudar({ canal: 'conectado' })
    await avancar(0)
    expect(m.r.chamadas).toHaveLength(3)
    await avancar(10_000)
    expect(m.r.chamadas).toHaveLength(3)
    expect(screen.getByText(TEXTO_DO_REGISTRO.falhou)).toBeTruthy()
  })

  test('negado', async () => {
    montar({ respostas: [new ErroDoAoVivo('negado')] })
    await avancar(0)
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.negado) !== null)
    expect(screen.queryByText(TEXTO_DO_REGISTRO.falhou)).toBeNull()
  })
})

describe('registro de ações — páginas (D5, D6; revisões da T2 e da T4)', () => {
  test('mais-antigas', async () => {
    // o cursor da porta vem da última linha **crua** (Tarefa 4): aqui, diferente da última entrada lida
    const crua: CursorDoRegistro = { antesEm: new Date(BASE + 10_000).toISOString().replace('Z', '+00:00'), antesId: 'ab000000-0000-4000-8000-000000000001' }
    const m = montar({ respostas: [pagina(faixa(100, 51), { cursor: crua }), pagina(faixa(50, 31))] })
    await avancar(0)
    await ate(() => itens().length === 50)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    await ate(() => itens().length === 70)
    expect(m.r.chamadas).toEqual([
      { episodioId: EPISODIO, cursor: null },
      { episodioId: EPISODIO, cursor: crua },
    ])
    // junta no fim, na ordem do banco
    expect(itens()[49].querySelector('time')?.getAttribute('datetime')).toBe(entrada(51).criadoEm)
    expect(itens()[69].querySelector('time')?.getAttribute('datetime')).toBe(entrada(31).criadoEm)
    // a página voltou com menos de TAMANHO_DA_PAGINA (`cheia: false`): o botão some
    expect(screen.queryByRole('button', { name: TEXTO_DO_REGISTRO.maisAntigas })).toBeNull()
  })

  test('mais-antigas-uma-frase-por-vez: a nova tentativa tira a falha anterior (revisão da T5, N4)', async () => {
    const l = leitorEmVoo()
    let falhar = true
    const leitor: LeitorDoRegistro = {
      pagina: (e, c) => (c !== null && falhar ? ((falhar = false), Promise.reject(new ErroDoAoVivo('rede'))) : l.leitor.pagina(e, c)),
    }
    render(<RegistroDeAcoes leitor={leitor} episodioId={EPISODIO} aoVivo={false} ultimo={null} canal={null} />)
    await avancar(0)
    await act(async () => {
      l.pedidos[0].responder(pagina(faixa(100, 51)))
    })
    await ate(() => itens().length === 50)
    expect(botao(TEXTO_DO_REGISTRO.maisAntigas).classList.contains('botao--registro')).toBe(true)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.falhou) !== null && !botao(TEXTO_DO_REGISTRO.maisAntigas).disabled)
    expect(screen.getAllByRole('status')).toHaveLength(1)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    // em voo: só o "Carregando…"
    expect(screen.getAllByRole('status').map((e) => e.textContent)).toEqual([TEXTO_DO_REGISTRO.carregando])
    await act(async () => {
      l.pedidos[1].responder(pagina(faixa(50, 31)))
    })
    await ate(() => itens().length === 70)
    expect(screen.queryAllByRole('status')).toHaveLength(0)
  })

  test('cheia-sem-cursor: não pede a mesma primeira página em laço (revisão da T4)', async () => {
    const m = montar({ respostas: [pagina(faixa(100, 51), { cursor: null })] })
    await avancar(0)
    await ate(() => itens().length === 50)
    const mais = botao(TEXTO_DO_REGISTRO.maisAntigas)
    expect(mais.disabled).toBe(true)
    expect(screen.getByText(TEXTO_DO_REGISTRO.semCursor)).toBeTruthy()
    fireEvent.click(mais)
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(1)
  })

  test('maximo-na-tela', async () => {
    // 11 páginas: a primeira com 30 entradas lidas (20 linhas cruas descartadas, `cheia`), as outras com 50 → 530 → 500
    const paginas = [pagina(faixa(1000, 971), { cheia: true })]
    for (let p = 0, topo = 970; p < 10; p++, topo -= 50) paginas.push(pagina(faixa(topo, topo - 49)))
    const m = montar({ respostas: paginas })
    await avancar(0)
    await ate(() => itens().length === 30)
    for (let k = 1; k <= 10; k++) {
      fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
      await ate(() => itens().length === Math.min(30 + 50 * k, MAXIMO_NA_TELA) && (k === 10 || !botao(TEXTO_DO_REGISTRO.maisAntigas).disabled))
    }
    expect(botao(TEXTO_DO_REGISTRO.maisAntigas).disabled).toBe(true)
    expect(m.r.chamadas).toHaveLength(11)
    expect(itens()).toHaveLength(MAXIMO_NA_TELA)
    // as que passaram dos 500 saíram (a mais antiga na tela é a 501ª), e o botão fica desativado com a frase fixa
    expect(itens()[MAXIMO_NA_TELA - 1].querySelector('time')?.getAttribute('datetime')).toBe(entrada(1000 - 499).criadoEm)
    expect(botao(TEXTO_DO_REGISTRO.maisAntigas).getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.getByText(TEXTO_DO_REGISTRO.noMaximo)).toBeTruthy()
    // a releitura do topo também corta: 49 novas + a do topo → continuam 500, a mais nova primeiro
    m.r.responder(pagina(faixa(1049, 1000)))
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    await ate(() => m.r.chamadas.length === 12 && itens()[0].querySelector('time')?.getAttribute('datetime') === entrada(1049).criadoEm)
    expect(itens()).toHaveLength(MAXIMO_NA_TELA)
  })

  test('releitura-junta-no-topo-sem-duplicar', async () => {
    const m = montar({ respostas: [pagina(faixa(2, 1)), pagina(faixa(3, 2))] })
    await avancar(0)
    await ate(() => itens().length === 2)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    await ate(() => itens().length === 3)
    expect(itens().map((li) => li.querySelector('time')?.getAttribute('datetime'))).toEqual([3, 2, 1].map((n) => entrada(n).criadoEm))
    expect(m.r.chamadas.every((c) => c.cursor === null)).toBe(true)
  })

  test('releitura-com-lacuna-recomeca: página cheia sem nenhuma entrada já vista substitui a lista e o cursor', async () => {
    const m = montar({ respostas: [pagina(faixa(2, 1)), pagina(faixa(200, 151))] })
    await avancar(0)
    await ate(() => itens().length === 2)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    await ate(() => itens().length === 50)
    // entre a 151 e a 2 pode haver linhas não lidas: a lista recomeça na página nova, e "mais antigas" segue dali
    expect(itens()[49].querySelector('time')?.getAttribute('datetime')).toBe(entrada(151).criadoEm)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    await ate(() => m.r.chamadas.length === 3)
    expect(m.r.chamadas[2].cursor).toEqual(cursorDepois(faixa(200, 151)))
  })

  test('mais-antigas-descartada-quando-a-lista-recomeca', async () => {
    // a página antiga pedida pelo cursor velho chega depois de a lista recomeçar (lacuna): não entra nem troca o cursor
    const l = leitorEmVoo()
    render(<RegistroDeAcoes leitor={l.leitor} episodioId={EPISODIO} aoVivo={false} ultimo={null} canal={null} />)
    await avancar(0)
    await act(async () => {
      l.pedidos[0].responder(pagina(faixa(100, 51)))
    })
    await ate(() => itens().length === 50)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    expect(l.pedidos.map((p) => p.cursor)).toEqual([null, cursorDepois(faixa(100, 51)), null])
    await act(async () => {
      l.pedidos[2].responder(pagina(faixa(300, 251)))
    })
    await ate(() => itens()[0]?.querySelector('time')?.getAttribute('datetime') === entrada(300).criadoEm)
    await act(async () => {
      l.pedidos[1].responder(pagina(faixa(50, 1)))
    })
    await ate(() => !botao(TEXTO_DO_REGISTRO.maisAntigas).disabled)
    expect(itens()).toHaveLength(50)
    expect(itens()[49].querySelector('time')?.getAttribute('datetime')).toBe(entrada(251).criadoEm)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    expect(l.pedidos[3].cursor).toEqual(cursorDepois(faixa(300, 251)))
  })
})

describe('registro de ações — releitura pelo estado no ar (D6)', () => {
  test('releitura-so-com-acao-nova', async () => {
    const m = montar()
    await avancar(0)
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.vazio) !== null)
    expect(m.r.chamadas).toHaveLength(1)
    // pendente, recusado e falhou: o palco não grava → nenhuma releitura
    m.mudar({ ultimo: ultimo(C1, 'pendente') })
    m.mudar({ ultimo: ultimo(C2, 'recusado') })
    m.mudar({ ultimo: ultimo(C3, 'falhou') })
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(1)
    // par novo com ok → uma releitura depois de ESPERA_DO_REGISTRO_MS
    m.mudar({ ultimo: ultimo(C4, 'ok') })
    await avancar(ESPERA_DO_REGISTRO_MS - 1)
    expect(m.r.chamadas).toHaveLength(1)
    await avancar(1)
    expect(m.r.chamadas).toHaveLength(2)
    // o mesmo par de novo (objeto novo, estado repetido) e depois de outro par → nenhuma
    m.mudar({ ultimo: ultimo(C4, 'ok') })
    await avancar(5_000)
    m.mudar({ ultimo: ultimo(C5, 'pendente') })
    m.mudar({ ultimo: ultimo(C4, 'ok') })
    m.mudar({ ultimo: null })
    m.mudar({ ultimo: ultimo(C4, 'ok') })
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(2)
  })

  test('releitura-do-clipe', async () => {
    // revisão 1, I4: o clipe publica `pendente` e depois `ok` com o mesmo `comandoId`
    const m = montar()
    await avancar(0)
    await ate(() => m.r.chamadas.length === 1)
    m.mudar({ ultimo: ultimo(C1, 'pendente') })
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(1)
    m.mudar({ ultimo: ultimo(C1, 'ok') })
    await avancar(ESPERA_DO_REGISTRO_MS)
    expect(m.r.chamadas).toHaveLength(2)
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(2)
  })

  test('uma-releitura-por-vez', async () => {
    const m = montar({ respostas: [pagina([entrada(1)]), pagina(faixa(3, 1)), pagina(faixa(6, 1))] })
    await avancar(0)
    await ate(() => itens().length === 1)
    // cinco ações em 1 s
    for (const [i, c] of [C1, C2, C3, C4, C5].entries()) {
      if (i > 0) await avancar(250)
      m.mudar({ ultimo: ultimo(c, 'ok') })
    }
    // a primeira ação foi há 1000 ms: a leitura sai aos 1500 dela, a segunda só no fim da janela (1500 depois)
    await avancar(ESPERA_DO_REGISTRO_MS - 1000 - 1)
    expect(m.r.chamadas).toHaveLength(1)
    await avancar(1)
    expect(m.r.chamadas).toHaveLength(2)
    await avancar(RELEITURA_DO_REGISTRO_MS - 1)
    expect(m.r.chamadas).toHaveLength(2)
    await avancar(1)
    expect(m.r.chamadas).toHaveLength(3)
    await avancar(10_000)
    expect(m.r.chamadas).toHaveLength(3)
    // a resposta mais nova vence
    await ate(() => itens().length === 6)
    expect(itens()[0].querySelector('time')?.getAttribute('datetime')).toBe(entrada(6).criadoEm)
  })

  test('uma-releitura-em-voo: o pedido durante a leitura espera ela terminar', async () => {
    const l = leitorEmVoo()
    const r = render(<RegistroDeAcoes leitor={l.leitor} episodioId={EPISODIO} aoVivo ultimo={null} canal="conectado" />)
    await avancar(0)
    expect(l.pedidos).toHaveLength(1)
    // a primeira leitura não volta; duas ações e "Atualizar" no meio
    r.rerender(<RegistroDeAcoes leitor={l.leitor} episodioId={EPISODIO} aoVivo ultimo={ultimo(C1, 'ok')} canal="conectado" />)
    await avancar(ESPERA_DO_REGISTRO_MS)
    r.rerender(<RegistroDeAcoes leitor={l.leitor} episodioId={EPISODIO} aoVivo ultimo={ultimo(C2, 'ok')} canal="conectado" />)
    await avancar(10_000)
    expect(l.pedidos).toHaveLength(1)
    await act(async () => {
      l.pedidos[0].responder(pagina([entrada(1)]))
    })
    await avancar(0)
    await ate(() => l.pedidos.length === 2)
    // a segunda volta: a resposta dela é a que fica
    await act(async () => {
      l.pedidos[1].responder(pagina(faixa(2, 1)))
    })
    await ate(() => itens().length === 2)
    await avancar(10_000)
    expect(l.pedidos).toHaveLength(2)
  })

  test('releitura-fora-do-ouvinte', async () => {
    const agendados: { f: () => void; ms: number }[] = []
    const agendar = vi.fn((f: () => void, ms: number) => {
      agendados.push({ f, ms })
      return () => {}
    })
    const m = montar({ agendar })
    // a leitura de abertura também é agendada
    expect(m.r.chamadas).toHaveLength(0)
    expect(agendados.map((a) => a.ms)).toEqual([0])
    act(() => agendados[0].f())
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.vazio) !== null)
    expect(m.r.chamadas).toHaveLength(1)
    // a mudança de prop só agenda; a leitura sai quando o agendado roda
    act(() => m.mudar({ ultimo: ultimo(C1, 'ok') }))
    expect(m.r.chamadas).toHaveLength(1)
    expect(agendados.map((a) => a.ms)).toEqual([0, ESPERA_DO_REGISTRO_MS])
    act(() => agendados[1].f())
    expect(m.r.chamadas).toHaveLength(2)
    // o canal que volta também só agenda
    act(() => m.mudar({ canal: 'reconectando' }))
    await ate(() => m.r.chamadas.length === 2)
    act(() => m.mudar({ canal: 'conectado' }))
    expect(m.r.chamadas).toHaveLength(2)
    expect(agendados).toHaveLength(3)
  })

  test('canal-volta-rele', async () => {
    const m = montar()
    await avancar(0)
    await ate(() => m.r.chamadas.length === 1)
    m.mudar({ canal: 'reconectando' })
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(1)
    m.mudar({ canal: 'conectado' })
    await avancar(0)
    expect(m.r.chamadas).toHaveLength(2)
    // de novo `conectado` (sem ter caído) → nada
    m.mudar({ canal: 'conectado' })
    await avancar(5_000)
    expect(m.r.chamadas).toHaveLength(2)
  })

  test('sem-releitura-no-historico', async () => {
    const m = montar({ aoVivo: false, canal: null })
    await avancar(0)
    await ate(() => m.r.chamadas.length === 1)
    m.mudar({ ultimo: ultimo(C1, 'ok') })
    m.mudar({ canal: 'reconectando' })
    m.mudar({ canal: 'conectado' })
    await avancar(10_000)
    expect(m.r.chamadas).toHaveLength(1)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    await ate(() => m.r.chamadas.length === 2)
  })

  test('troca-de-episodio: lista nova e a leitura antiga descartada', async () => {
    const l = leitorEmVoo()
    const r = render(<RegistroDeAcoes leitor={l.leitor} episodioId={EPISODIO} aoVivo ultimo={null} canal="conectado" />)
    await avancar(0)
    r.rerender(<RegistroDeAcoes leitor={l.leitor} episodioId={OUTRO_EPISODIO} aoVivo ultimo={null} canal="conectado" />)
    await avancar(0)
    expect(l.pedidos.map((p) => p.episodioId)).toEqual([EPISODIO, OUTRO_EPISODIO])
    await act(async () => {
      l.pedidos[1].responder(pagina([entrada(9)]))
      l.pedidos[0].responder(pagina(faixa(3, 1)))
    })
    await ate(() => itens().length === 1)
    await avancar(0)
    expect(itens()).toHaveLength(1)
    expect(itens()[0].querySelector('time')?.getAttribute('datetime')).toBe(entrada(9).criadoEm)
  })

  test('strict-mode: uma leitura de abertura e a ação já no ar ainda relê', async () => {
    // o painel roda em <StrictMode> (main.tsx): efeitos montam, desmontam e montam de novo
    const r = criarRegistroFalso()
    render(
      <StrictMode>
        <RegistroDeAcoes leitor={r.leitor} episodioId={EPISODIO} aoVivo ultimo={ultimo(C1, 'ok')} canal="conectado" />
      </StrictMode>,
    )
    await avancar(0)
    expect(r.chamadas).toHaveLength(1)
    await avancar(ESPERA_DO_REGISTRO_MS)
    expect(r.chamadas).toHaveLength(2)
    await avancar(10_000)
    expect(r.chamadas).toHaveLength(2)
  })

  test('desmonta-limpo: a releitura agendada é cancelada', async () => {
    const m = montar()
    await avancar(0)
    await ate(() => m.r.chamadas.length === 1)
    m.mudar({ ultimo: ultimo(C1, 'ok') })
    expect(vi.getTimerCount()).toBe(1)
    m.tela.unmount()
    expect(vi.getTimerCount()).toBe(0)
    await avancar(10_000)
    expect(m.r.chamadas).toHaveLength(1)
  })

  test('responder-a-cada-leitura', async () => {
    // D15 (revisão 2, R1-I1): cada leitura com sucesso renova o frescor do projeto; a falha não
    const aoResponder = vi.fn()
    montar({ aoResponder, respostas: [pagina(faixa(100, 51)), new ErroDoAoVivo('rede'), pagina(faixa(50, 41))] })
    await avancar(0)
    await ate(() => itens().length === 50)
    expect(aoResponder).toHaveBeenCalledTimes(1)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.atualizar))
    await ate(() => screen.queryByText(TEXTO_DO_REGISTRO.falhou) !== null)
    expect(aoResponder).toHaveBeenCalledTimes(1)
    fireEvent.click(botao(TEXTO_DO_REGISTRO.maisAntigas))
    await ate(() => itens().length === 60)
    expect(aoResponder).toHaveBeenCalledTimes(2)
  })
})
