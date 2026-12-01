// @vitest-environment jsdom
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import type { Dispositivo, TipoDeDispositivo } from '../../domains/acesso/dispositivos'
import type { Papel } from '../../domains/acesso/papeis'
import type { SituacaoDoObs } from '../../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { FabricaDeCanais, LeitorDoRegistro, RepositorioDoAoVivo } from '../../domains/aovivo/portas'
import type { EntradaDoRegistro } from '../../domains/aovivo/registro'
import { CONSULTA_DO_PROJETO_MS, FRESCOR_DO_PROJETO_MS, TEXTO_DO_CHECKLIST_NOVO, TIQUE_DO_CHECKLIST_MS, resumoDoEnsaio } from '../../domains/aovivo/checklist'
import type { Cena } from '../../domains/preparacao/cenas'
import type { Episodio } from '../../domains/preparacao/episodios'
import type { Som } from '../../domains/preparacao/midia'
import type { ServicosDePreparacao } from '../../domains/preparacao/portas'
import { matrizDoQr } from '../../shared/infra/qr'
import { CodigoQr } from '../../shared/ui/CodigoQr'
import { App } from '../App'
import type { ServicosDeAoVivo } from '../servicos'
import { aoVivoVazio, criarCanalFalso, criarFalsos, criarFalsosDePreparacao, criarRegistroFalso, preparacaoVazia, usuarioGoogle } from '../servicosFalsos'
import { REABRIR_CANAIS_MS } from '../canais'
import { useEstudio } from '../useEstudio'
import { useAoVivo } from '../useAoVivo'
import type { AoVivo } from '../useAoVivo'
import { lerArquivoDoRepositorio } from '../lerArquivoDoRepositorio'
import { TEXTO_DOS_GESTOS } from '../../shared/ui/PainelDeComandos'
import {
  AbaAoVivo,
  INTERVALO_DA_CONSULTA_MS,
  TEXTO_DA_ABA_AO_VIVO,
  TEXTO_DA_SITUACAO_DOS_GESTOS,
  TEXTO_DO_CHECKLIST,
  TEXTO_DO_CHECKLIST_COMPLETO,
  TEXTO_DO_EPISODIO,
  itemDosGestos as itemDosGestosPuro,
  linhaDosGestos,
} from './AbaAoVivo'
import { TEXTO_DA_CAMERA } from './CameraNoAr'
import { ESPERA_DO_REGISTRO_MS, TEXTO_DO_REGISTRO } from './RegistroDeAcoes'
import { FRASE_SEM_CONEXAO_DIRETA, TEXTO_SEM_TRAVA } from './textosDoVideo'

/*
 * Aba Ao vivo, parte 1 (PLA-004, Tarefa 8; D3, D5, D11): dispositivos, pareamento com QR e revogação.
 * O `estudio` é o adaptador **real** sobre o Realtime falso (`criarCanalFalso`), como o painel o abre.
 * Relógio falso para `setTimeout`, `setInterval` e `Date` (a contagem e a consulta de 3 s).
 */

const EU = 'a1b2c3d4-0000-4000-8000-000000000001'
const SESSAO_ANTIGA = 'b0000000-0000-4000-8000-000000000001'
const SESSAO_NOVA = 'b0000000-0000-4000-8000-000000000002'
const SESSAO_PALCO = 'b0000000-0000-4000-8000-000000000003'
const CAMERA = 'd0000000-0000-4000-8000-000000000001'
const PALCO = 'd0000000-0000-4000-8000-000000000002'
const NOVO = 'd0000000-0000-4000-8000-0000000000ff'
const CODIGO = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ' // 43 caracteres base64url, como o do banco
const ORIGEM = 'https://app.revocast.test'
const PAREADO_EM = '2026-11-27T10:00:00.000Z'

const dispositivo = (o: Partial<Dispositivo> & { id: string; tipo: TipoDeDispositivo; rotulo: string }): Dispositivo => ({
  cameraId: null,
  usuarioAnonimoId: null,
  pareadoEm: null,
  revogadoEm: null,
  reconhecerNo: 'celular',
  ...o,
})

const CAMERA_PAREADA = dispositivo({ id: CAMERA, tipo: 'camera', rotulo: 'Celular de gravação', usuarioAnonimoId: SESSAO_ANTIGA, pareadoEm: PAREADO_EM })
const PALCO_PAREADO = dispositivo({ id: PALCO, tipo: 'obs_palco', rotulo: 'PC do estúdio', usuarioAnonimoId: SESSAO_PALCO, pareadoEm: PAREADO_EM })

/** Esvazia as promessas pendentes e anda `ms` no relógio falso (dentro do `act`). */
async function esperar(ms = 0) {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
    if (ms > 0) await vi.advanceTimersByTimeAsync(ms)
    for (let i = 0; i < 40; i++) await Promise.resolve()
  })
}

/** Repositório do ao vivo com a lista de dispositivos em memória e o que muda a tela (código, pareamento, revogação). */
function repoDeTeste(inicial: Dispositivo[]) {
  let lista = inicial.map((d) => ({ ...d }))
  const listarDispositivos = vi.fn(async () => lista.map((d) => ({ ...d })))
  const criarCodigo = vi.fn(async (p: Parameters<RepositorioDoAoVivo['criarCodigo']>[0]) => {
    const id = p.dispositivoId ?? NOVO
    if (p.dispositivoId === null) lista.push(dispositivo({ id, tipo: p.tipo, rotulo: p.rotulo, cameraId: p.cameraId }))
    return { dispositivoId: id, codigo: CODIGO, expiraEm: new Date(Date.now() + 120_000).toISOString() }
  })
  const revogar = vi.fn(async (id: string) => {
    const d = lista.find((x) => x.id === id)
    if (d === undefined) return { usuario: null }
    d.revogadoEm = new Date().toISOString()
    return { usuario: d.usuarioAnonimoId }
  })
  // E5 (Tarefa 7): o interruptor devolve o valor pedido (D4); onde reconhecer grava na linha da câmera (D5)
  const definirGestosLigados = vi.fn(async (_episodioId: string, ligado: boolean) => ligado)
  const definirReconhecimento = vi.fn(async (id: string, local: 'celular' | 'computador') => {
    lista = lista.map((d) => (d.id === id ? { ...d, reconhecerNo: local } : d))
  })
  const repo: RepositorioDoAoVivo = { ...aoVivoVazio().repo, listarDispositivos, criarCodigo, revogar, definirGestosLigados, definirReconhecimento }
  return {
    repo,
    listarDispositivos,
    criarCodigo,
    revogar,
    definirGestosLigados,
    definirReconhecimento,
    /** O aparelho leu o QR e pareou: a linha passa a ter a sessão nova (o `parear_dispositivo` do banco). */
    parear(id: string, usuario: string) {
      lista = lista.map((d) => (d.id === id ? { ...d, usuarioAnonimoId: usuario, pareadoEm: new Date().toISOString(), revogadoEm: null } : d))
    },
    /** Muda a linha no banco por fora da aba (outro painel, por exemplo). */
    alterar(id: string, mudanca: Partial<Dispositivo>) {
      lista = lista.map((d) => (d.id === id ? { ...d, ...mudanca } : d))
    },
  }
}

const USUARIO = usuarioGoogle('equipe@revocast.test', EU)
const SEM_VOLTA = () => () => {}

type PropsDaAba = ComponentProps<typeof AbaAoVivo>

/**
 * A aba como o painel a desenha (Tarefa 9): o `estudio` aberto **fora** dela pelo `useEstudio` (presença de
 * membro, reabertura) e passado com o estado; `semCanal` → nenhum `estudio`.
 */
function AbaComEstudio(p: Omit<PropsDaAba, 'estudio' | 'estadoDoEstudio'> & { semCanal?: boolean }) {
  const { semCanal, ...resto } = p
  const { estudio, estado } = useEstudio({ canais: semCanal ? null : p.canais, papel: p.papel, reavaliar: p.reavaliar })
  return <AbaAoVivo {...resto} estudio={estudio} estadoDoEstudio={estado} />
}

/** Props da aba que a parte 1 (dispositivos) não usa: ao vivo sem episódio, Preparação vazia. */
function propsDoAoVivo(canais: FabricaDeCanais, o: { preparacao?: ServicosDePreparacao; papel?: Papel; registro?: LeitorDoRegistro } = {}) {
  return {
    canais,
    preparacao: o.preparacao ?? preparacaoVazia(),
    usuario: USUARIO,
    papel: o.papel ?? ('equipe' as Papel),
    aoVoltarAVer: SEM_VOLTA,
    registro: o.registro ?? criarRegistroFalso().leitor,
  }
}

function montar(o: { dispositivos?: Dispositivo[]; copiar?: ((t: string) => Promise<void>) | null; semCanal?: boolean } = {}) {
  const r = repoDeTeste(o.dispositivos ?? [])
  const canal = criarCanalFalso()
  const reavaliar = vi.fn()
  const tela = render(
    <AbaComEstudio repo={r.repo} {...propsDoAoVivo(canal.canais(EU))} semCanal={o.semCanal} origem={ORIGEM} reavaliar={reavaliar} copiar={o.copiar ?? null} />,
  )
  const enviados = () => canal.enviados('estudio').map((e) => ({ evento: e.event, ...(e.payload as Record<string, unknown>) }))
  return { ...r, canal, reavaliar, tela, enviados }
}

const botao = (nome: string) => screen.getByRole('button', { name: nome }) as HTMLButtonElement
const qr = () => screen.queryByRole('img', { name: 'QR para parear a câmera' })

/** O código aparece em algum lugar da página (texto, marcação ou valor de campo)? */
function codigoNaTela(): boolean {
  const valores = Array.from(document.querySelectorAll('input, textarea'), (c) => (c as HTMLInputElement).value)
  return [document.body.textContent ?? '', document.body.innerHTML, ...valores].some((t) => t.includes(CODIGO))
}

/** O `d` do caminho que o `CodigoQr` desenha para `texto` (para provar o que o QR da tela codifica). */
function caminhoDoQr(texto: string): string | null {
  const { container, unmount } = render(<CodigoQr matriz={matrizDoQr(texto)} rotulo="referência" />)
  const d = container.querySelector('path')?.getAttribute('d') ?? null
  unmount()
  return d
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  vi.setSystemTime(new Date('2026-11-27T12:00:00.000Z'))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('QR no SVG (D11)', () => {
  test('codigo-qr-svg', () => {
    const matriz = [
      [true, false, true],
      [false, true, false],
      [true, true, true],
    ]
    const rotulo = '<img src=x onerror=alert(1)>'
    const { container } = render(<CodigoQr matriz={matriz} rotulo={rotulo} />)
    const svg = screen.getByRole('img', { name: rotulo })
    expect(svg.tagName.toLowerCase()).toBe('svg')
    expect(container.querySelector('img[src="x"]')).toBeNull()
    // margem (zona quieta) de 4 módulos de cada lado
    expect(svg.getAttribute('viewBox')).toBe('0 0 11 11')
    const caminhos = svg.querySelectorAll('path')
    expect(caminhos).toHaveLength(1)
    // só comandos de desenho e números: nada vindo de texto vira marcação
    expect(caminhos[0].getAttribute('d')).toMatch(/^[Mhvz0-9 -]+$/)
    expect(caminhos[0].getAttribute('d')).toBe('M4 4h1v1h-1zM6 4h1v1h-1zM5 5h1v1h-1zM4 6h3v1h-3z')
    expect(svg.children).toHaveLength(1)
    cleanup()
    render(<CodigoQr matriz={matriz} rotulo="QR para parear a câmera" />)
    expect(screen.getByRole('img', { name: 'QR para parear a câmera' })).toBeTruthy()
    // @ts-expect-error o componente não aceita texto (nem SVG pronto): só a matriz de módulos
    void (() => <CodigoQr matriz="<svg onload=alert(1)>" rotulo="x" />)
  })
})

describe('aba Ao vivo — dispositivos (Tarefa 8)', () => {
  test('lista-dispositivos', async () => {
    const html = '<b>PC</b><img src=x onerror=alert(1)>'
    const m = montar({
      dispositivos: [
        CAMERA_PAREADA,
        dispositivo({ id: PALCO, tipo: 'obs_palco', rotulo: html, usuarioAnonimoId: SESSAO_PALCO, pareadoEm: PAREADO_EM, revogadoEm: PAREADO_EM }),
        dispositivo({ id: NOVO, tipo: 'obs_camera', rotulo: 'Câmera do OBS', cameraId: CAMERA }),
      ],
    })
    await esperar()
    // a câmera está na presença de `estudio` com a sessão atual dela
    act(() => m.canal.sincronizarPresenca('estudio', { [SESSAO_ANTIGA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'local', obs: null }] }))
    await esperar()
    const tabela = screen.getByRole('table', { name: 'Dispositivos' })
    const linhas = within(tabela).getAllByRole('row').slice(1)
    expect(linhas).toHaveLength(3)
    const celulas = linhas.map((l) => within(l).getAllByRole('cell').slice(0, 3).map((c) => c.textContent))
    expect(celulas).toEqual([
      ['Câmera', 'Celular de gravação', 'Conectado'],
      ['Palco (OBS)', html, 'Revogado'],
      ['Câmera (OBS)', 'Câmera do OBS', 'Nunca pareado'],
    ])
    expect(m.tela.container.querySelector('img[src="x"]')).toBeNull()
    expect(m.tela.container.querySelector('b')).toBeNull()
    // revogar só para quem já pareou e não está revogado
    expect(within(linhas[0]).getByRole('button', { name: 'Revogar' })).toBeTruthy()
    expect(within(linhas[1]).queryByRole('button', { name: 'Revogar' })).toBeNull()
    expect(within(linhas[2]).queryByRole('button', { name: 'Revogar' })).toBeNull()
    // presença de outra sessão com o mesmo dispositivo (a antiga, antes do corte) não conta como conectado
    act(() => m.canal.sincronizarPresenca('estudio', { [SESSAO_NOVA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'local', obs: null }] }))
    await esperar()
    expect(within(screen.getAllByRole('row')[1]).getAllByRole('cell')[2].textContent).toBe('Desconectado')
  })

  test('parear-camera-reusa', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    expect(m.criarCodigo).toHaveBeenCalledTimes(1)
    expect(m.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'camera', rotulo: 'Celular de gravação', dispositivoId: CAMERA, cameraId: null })
    const svg = qr()
    expect(svg).toBeTruthy()
    // o QR da tela codifica exatamente o link da câmera
    const link = `${ORIGEM}/camera#${CODIGO}`
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe(caminhoDoQr(link))
    expect((screen.getByLabelText('Link da câmera') as HTMLInputElement).value).toBe(link)
    // o código não vai para o armazenamento do navegador nem para a URL da página
    expect(JSON.stringify({ ...localStorage })).not.toContain(CODIGO)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(CODIGO)
    expect(window.location.href).not.toContain(CODIGO)
  })

  test('parear-camera-nova', async () => {
    const m = montar({ dispositivos: [PALCO_PAREADO] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    expect(m.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'camera', rotulo: 'Celular de gravação', dispositivoId: null, cameraId: null })
    expect(qr()).toBeTruthy()
    // a câmera nova aparece na lista como nunca pareada
    const linha = screen.getByRole('cell', { name: 'Nunca pareado' }).closest('tr') as HTMLElement
    expect(within(linha).getAllByRole('cell')[0].textContent).toBe('Câmera')
  })

  test('link-do-palco', async () => {
    const copiar = vi.fn(async () => {})
    const m = montar({ dispositivos: [PALCO_PAREADO], copiar })
    await esperar()
    fireEvent.click(botao('Link do palco (OBS)'))
    await esperar()
    expect(m.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'obs_palco', rotulo: 'PC do estúdio', dispositivoId: PALCO, cameraId: null })
    const campo = screen.getByLabelText('Link do palco (OBS)') as HTMLInputElement
    expect(campo.value).toBe(`${ORIGEM}/obs/palco#${CODIGO}`)
    expect(campo.readOnly).toBe(true)
    expect(campo.disabled).toBe(false)
    expect(qr()).toBeNull() // o link do OBS é colado na Fonte, não lido por câmera
    fireEvent.click(botao('Copiar link'))
    await esperar()
    expect(copiar).toHaveBeenCalledWith(`${ORIGEM}/obs/palco#${CODIGO}`)
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.copiado)).toBeTruthy()
    // a cópia falhou (permissão negada): a tela diz para copiar à mão
    copiar.mockRejectedValueOnce(new Error('negado'))
    fireEvent.click(botao('Copiar link'))
    await esperar()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.naoCopiou)).toBeTruthy()

    // sem palco cadastrado: dispositivo novo com o rótulo padrão
    cleanup()
    const n = montar({ dispositivos: [], copiar: null })
    await esperar()
    fireEvent.click(botao('Link do palco (OBS)'))
    await esperar()
    expect(n.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'obs_palco', rotulo: 'Palco do OBS', dispositivoId: null, cameraId: null })
    // sem área de transferência: nenhum botão de copiar; o campo continua selecionável (só leitura, não desabilitado)
    expect(screen.queryByRole('button', { name: 'Copiar link' })).toBeNull()
    const semCopia = screen.getByLabelText('Link do palco (OBS)') as HTMLInputElement
    expect(semCopia.readOnly).toBe(true)
    expect(semCopia.disabled).toBe(false)
    expect(semCopia.value).toBe(`${ORIGEM}/obs/palco#${CODIGO}`)
  })

  test('obs-camera-exige-camera', async () => {
    const m = montar({ dispositivos: [PALCO_PAREADO] })
    await esperar()
    const b = botao('Link da câmera do OBS')
    expect(b.disabled).toBe(true)
    expect(screen.getByText('Pareie a câmera antes.')).toBeTruthy()
    expect(b.getAttribute('aria-describedby')).toBe(screen.getByText('Pareie a câmera antes.').id)
    fireEvent.click(b)
    await esperar()
    expect(m.criarCodigo).not.toHaveBeenCalled()

    // com câmera: o link da câmera do OBS cria o `obs_camera` ligado a ela
    cleanup()
    const n = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    expect(botao('Link da câmera do OBS').disabled).toBe(false)
    expect(screen.queryByText('Pareie a câmera antes.')).toBeNull()
    fireEvent.click(botao('Link da câmera do OBS'))
    await esperar()
    expect(n.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'obs_camera', rotulo: 'Câmera do OBS', dispositivoId: null, cameraId: CAMERA })
    expect((screen.getByLabelText('Link da câmera do OBS') as HTMLInputElement).value).toBe(`${ORIGEM}/obs/camera#${CODIGO}`)
  })

  test('contagem-regressiva', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    // a aba ficou aberta um minuto antes do clique: a contagem começa em 2:00 mesmo assim, já na primeira
    // pintura (o observador anota cada texto de validade que entra na página, inclusive os de um quadro só)
    await esperar(60_000)
    // (o React troca só o nó de texto do tempo: o valor antigo de cada troca fica no registro da mutação)
    const vistos = new Set<string>()
    const observador = new MutationObserver((registros) => {
      for (const r of registros) if (r.type === 'characterData' && r.oldValue !== null && /^\d+:\d\d$/.test(r.oldValue)) vistos.add(`Vale por ${r.oldValue}`)
    })
    observador.observe(document.body, { childList: true, subtree: true, characterData: true, characterDataOldValue: true })
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    observador.disconnect()
    for (const t of document.body.textContent?.match(/Vale por \d+:\d\d/g) ?? []) vistos.add(t)
    expect([...vistos]).toEqual(['Vale por 2:00'])
    expect(screen.getByText('Vale por 2:00')).toBeTruthy()
    await esperar(1000)
    expect(screen.getByText('Vale por 1:59')).toBeTruthy()
    await esperar(58_000)
    expect(screen.getByText('Vale por 1:01')).toBeTruthy()
    await esperar(60_000)
    expect(screen.getByText('Vale por 0:01')).toBeTruthy()
    await esperar(999)
    expect(screen.getByText('Vale por 0:01')).toBeTruthy()
    expect(qr()).toBeTruthy()
    await esperar(1)
    expect(screen.getByText('O código expirou.')).toBeTruthy()
    expect(qr()).toBeNull()
    expect(codigoNaTela()).toBe(false)
    // a consulta para quando o código expira
    const consultas = m.listarDispositivos.mock.calls.length
    await esperar(INTERVALO_DA_CONSULTA_MS * 3)
    expect(m.listarDispositivos.mock.calls.length).toBe(consultas)
    // "Gerar outro" pede um código novo do mesmo tipo e do mesmo dispositivo
    fireEvent.click(botao('Gerar outro'))
    await esperar()
    expect(m.criarCodigo).toHaveBeenCalledTimes(2)
    expect(m.criarCodigo.mock.calls[1][0]).toEqual(m.criarCodigo.mock.calls[0][0])
    expect(screen.getByText('Vale por 2:00')).toBeTruthy()
    expect(qr()).toBeTruthy()
  })

  test('detecta-pareamento-e-avisa-sessao-antiga', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    const antes = m.listarDispositivos.mock.calls.length
    // consulta a lista a cada 3 s enquanto o código vale; sem troca de sessão, nada muda
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(m.listarDispositivos.mock.calls.length).toBe(antes + 1)
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(m.listarDispositivos.mock.calls.length).toBe(antes + 2)
    expect(qr()).toBeTruthy()
    expect(m.enviados()).toEqual([])
    // o celular novo pareou: a sessão da câmera mudou da antiga para a nova
    m.parear(CAMERA, SESSAO_NOVA)
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(m.enviados()).toEqual([{ evento: 'revogacao', usuario: SESSAO_ANTIGA, remetente: EU }])
    expect(screen.getByText('📷 Câmera conectada')).toBeTruthy()
    expect(qr()).toBeNull()
    expect(codigoNaTela()).toBe(false)
    expect(screen.queryByText(/Vale por/)).toBeNull()
    // uma vez só: a consulta para e nada mais é enviado
    const depois = m.listarDispositivos.mock.calls.length
    await esperar(INTERVALO_DA_CONSULTA_MS * 3)
    expect(m.enviados()).toHaveLength(1)
    expect(m.listarDispositivos.mock.calls.length).toBe(depois)
  })

  test('primeiro-pareamento-nao-avisa', async () => {
    // câmera nova (sem sessão antiga): pareou → "conectada", sem aviso de revogação
    const m = montar({ dispositivos: [] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    m.parear(NOVO, SESSAO_NOVA)
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(screen.getByText('📷 Câmera conectada')).toBeTruthy()
    expect(m.enviados()).toEqual([])
  })

  test('pareado-e-revogado-nao-conta-como-pareamento', async () => {
    // a sessão mudou, mas a linha já está revogada (outro painel revogou depois do pareamento): não é pareamento,
    // e nenhum aviso sai; o código continua na tela até expirar
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    m.parear(CAMERA, SESSAO_NOVA)
    m.alterar(CAMERA, { revogadoEm: new Date().toISOString() })
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(screen.queryByText('📷 Câmera conectada')).toBeNull()
    expect(m.enviados()).toEqual([])
    expect(qr()).toBeTruthy()
  })

  test('solta-a-presenca-ao-desmontar', async () => {
    // os ouvintes de presença e de mensagens do `estudio` (que é do painel e continua aberto) são soltos quando a
    // aba desmonta: a aba e o `useAoVivo` dela (Tarefa 9) ouvem a mesma alça, e cada inscrição é solta uma vez
    const r = repoDeTeste([CAMERA_PAREADA])
    const canal = criarCanalFalso()
    const estudio = canal.canais(EU).estudio()
    const inscritos = { presenca: 0, mensagens: 0 }
    const soltos = { presenca: 0, mensagens: 0 }
    const presenca = estudio.aoMudarPresenca.bind(estudio)
    estudio.aoMudarPresenca = (f) => {
      inscritos.presenca++
      const desfazer = presenca(f)
      return () => {
        soltos.presenca++
        desfazer()
      }
    }
    const mensagens = estudio.aoReceber.bind(estudio)
    estudio.aoReceber = (f) => {
      inscritos.mensagens++
      const desfazer = mensagens(f)
      return () => {
        soltos.mensagens++
        desfazer()
      }
    }
    const tela = render(
      <AbaAoVivo repo={r.repo} estudio={estudio} estadoDoEstudio="conectado" {...propsDoAoVivo(canal.canais(EU))} origem={ORIGEM} reavaliar={vi.fn()} copiar={null} />,
    )
    await esperar()
    expect(inscritos.presenca).toBeGreaterThan(0)
    expect(inscritos.mensagens).toBeGreaterThan(0)
    expect(soltos).toEqual({ presenca: 0, mensagens: 0 })
    tela.unmount()
    expect(soltos).toEqual(inscritos)
  })

  test('aviso-da-sessao-antiga-sem-canal', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    m.canal.definirEstado('estudio', 'reconectando')
    m.parear(CAMERA, SESSAO_NOVA)
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(screen.getByText('📷 Câmera conectada')).toBeTruthy()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.pareadoSemAviso)).toBeTruthy()
    expect(TEXTO_DA_ABA_AO_VIVO.pareadoSemAviso).toContain('em até 10 minutos')
  })

  test('revogar-avisa', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    const linha = screen.getAllByRole('row')[1]
    fireEvent.click(within(linha).getByRole('button', { name: 'Revogar' }))
    // pede confirmação antes; cancelar não revoga
    fireEvent.click(within(linha).getByRole('button', { name: 'Cancelar' }))
    expect(m.revogar).not.toHaveBeenCalled()
    fireEvent.click(within(linha).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(linha).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(m.revogar).toHaveBeenCalledWith(CAMERA)
    expect(m.enviados()).toEqual([
      { evento: 'revogacao', usuario: SESSAO_ANTIGA, remetente: EU },
      { evento: 'dispositivo_mudou', dispositivoId: CAMERA, remetente: EU },
    ])
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.revogado)).toBeTruthy()
    expect(within(screen.getAllByRole('row')[1]).getAllByRole('cell')[2].textContent).toBe('Revogado')
  })

  test('revogar-sem-canal-avisa', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    m.canal.definirEstado('estudio', 'reconectando')
    await esperar()
    const linha = screen.getAllByRole('row')[1]
    fireEvent.click(within(linha).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(linha).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(m.revogar).toHaveBeenCalledWith(CAMERA)
    expect(screen.getByText('Revogado no banco. O aviso pelo canal não saiu; o corte do canal vem em até 10 minutos.')).toBeTruthy()
    // sem `estudio` nenhum (painel sem canal): a mesma frase
    cleanup()
    const n = montar({ dispositivos: [CAMERA_PAREADA], semCanal: true })
    await esperar()
    fireEvent.click(within(screen.getAllByRole('row')[1]).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(screen.getAllByRole('row')[1]).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(n.revogar).toHaveBeenCalledWith(CAMERA)
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.revogadoSemCanal)).toBeTruthy()
  })

  test('revogar-apaga-o-codigo-na-tela', async () => {
    // o banco apaga os códigos pendentes do dispositivo revogado: o QR dele sai da tela
    const m = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    expect(qr()).toBeTruthy()
    const linha = screen.getAllByRole('row')[1]
    fireEvent.click(within(linha).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(linha).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(m.revogar).toHaveBeenCalledWith(CAMERA)
    expect(qr()).toBeNull()
  })

  test('falha-ao-carregar-e-acesso-negado', async () => {
    const r = repoDeTeste([CAMERA_PAREADA])
    r.listarDispositivos.mockRejectedValueOnce(new ErroDoAoVivo('negado'))
    const reavaliar = vi.fn()
    render(
      <AbaAoVivo repo={r.repo} estudio={null} estadoDoEstudio="conectando" {...propsDoAoVivo(criarCanalFalso().canais(EU))} origem={ORIGEM} reavaliar={reavaliar} copiar={null} />,
    )
    await esperar()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.naoCarregou)).toBeTruthy()
    expect(reavaliar).toHaveBeenCalledTimes(1)
    fireEvent.click(botao('Tentar de novo'))
    await esperar()
    expect(screen.getByRole('table', { name: 'Dispositivos' })).toBeTruthy()
    // falha ao gerar o código: frase fixa, sem QR
    r.criarCodigo.mockRejectedValueOnce(new ErroDoAoVivo('rede'))
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.naoGerou)).toBeTruthy()
    expect(qr()).toBeNull()
  })

  test('codigo-some-ao-sair-da-aba', async () => {
    const r = repoDeTeste([CAMERA_PAREADA])
    const canal = criarCanalFalso()
    const aoVivo: ServicosDeAoVivo = { repo: r.repo, canais: canal.canais, registro: aoVivoVazio().registro }
    const f = criarFalsos({
      usuario: usuarioGoogle('adm@revocast.test', EU),
      papel: 'equipe',
      permitidos: [{ email: 'adm@revocast.test', papel: 'equipe', criadoPor: null }],
    })
    render(<App caminho="/painel" dependencias={f.dependencias({ obterAoVivo: () => aoVivo, origem: ORIGEM })} />)
    await esperar()
    fireEvent.click(screen.getByRole('tab', { name: 'Ao vivo' }))
    await esperar()
    fireEvent.click(botao('Parear câmera'))
    await esperar()
    expect(qr()).toBeTruthy()
    expect(codigoNaTela()).toBe(true)
    // trocar de aba e voltar: nenhum código nem QR na tela
    fireEvent.click(screen.getByRole('tab', { name: 'Episódios' }))
    await esperar()
    fireEvent.click(screen.getByRole('tab', { name: 'Ao vivo' }))
    await esperar()
    expect(screen.getByRole('table', { name: 'Dispositivos' })).toBeTruthy()
    expect(qr()).toBeNull()
    expect(codigoNaTela()).toBe(false)
    // e a consulta de 3 s do código esquecido não continua
    const consultas = r.listarDispositivos.mock.calls.length
    await esperar(INTERVALO_DA_CONSULTA_MS * 2)
    expect(r.listarDispositivos.mock.calls.length).toBe(consultas)
  })
})

/* ---------------------------------------------------------------------------------------------- */
/* Parte 2 (PLA-004, Tarefa 9; D7, D12, D13): episódio (modo teste, iniciar, encerrar), checklist e comandos. */

const EP_A = 'e0000000-0000-4000-8000-00000000000a'
const EP_B = 'e0000000-0000-4000-8000-00000000000b'
const EP_C = 'e0000000-0000-4000-8000-00000000000c'
const EP_D = 'e0000000-0000-4000-8000-00000000000d'
const CENA = 'c0000000-0000-4000-8000-00000000000a'
const SOM = '50000000-0000-4000-8000-000000000001'

const EPISODIOS: Episodio[] = [
  { id: EP_A, titulo: 'Ensaio geral', data: '2026-11-27', estado: 'rascunho' },
  { id: EP_B, titulo: '<b>Programa</b> de sexta', data: '2026-11-28', estado: 'rascunho' },
  { id: EP_C, titulo: 'Programa antigo', data: '2026-11-20', estado: 'encerrado' },
]
const CENAS: Cena[] = [{ id: CENA, nomeExibicao: 'Geral', nomeObs: 'Cena Geral', ordem: 0 }]
const SONS: Som[] = [{ id: SOM, midiaId: '60000000-0000-4000-8000-000000000001', rotulo: 'aplauso', emoji: '👏', volume: 1, ordem: 0 }]

/**
 * O banco do ao vivo em memória, com as regras das funções da D7: `iniciar_ao_vivo` (rascunho → ao vivo;
 * outro ao vivo → `duplicado`; fora de rascunho → `estado_invalido`; limpa o teste), `encerrar_ao_vivo`
 * (ao vivo → encerrado; limpa o teste) e `definir_modo_teste` (só rascunho; com ao vivo → `estado_invalido`).
 * A Preparação lê os mesmos episódios.
 */
function bancoDeTeste(o: { episodios?: Episodio[]; teste?: string | null; dispositivos?: Dispositivo[] } = {}) {
  let episodios = (o.episodios ?? EPISODIOS).map((e) => ({ ...e }))
  let teste: string | null = o.teste ?? null
  const ativo = (): { id: string; modo: 'ao_vivo' | 'teste' } | null => {
    const noAr = episodios.find((e) => e.estado === 'ao_vivo')
    if (noAr) return { id: noAr.id, modo: 'ao_vivo' }
    return teste === null ? null : { id: teste, modo: 'teste' }
  }
  const estadoDe = (id: string) => episodios.find((e) => e.id === id)?.estado
  const mudar = (id: string, estado: Episodio['estado']) => {
    episodios = episodios.map((e) => (e.id === id ? { ...e, estado } : e))
  }
  const episodioAtivo = vi.fn(async () => ativo())
  const definirModoTeste = vi.fn(async (id: string | null) => {
    if (episodios.some((e) => e.estado === 'ao_vivo')) throw new ErroDoAoVivo('estado_invalido')
    if (id !== null && estadoDe(id) !== 'rascunho') throw new ErroDoAoVivo('estado_invalido')
    teste = id
  })
  const iniciar = vi.fn(async (id: string) => {
    if (episodios.some((e) => e.estado === 'ao_vivo')) throw new ErroDoAoVivo('duplicado')
    if (estadoDe(id) !== 'rascunho') throw new ErroDoAoVivo('estado_invalido')
    mudar(id, 'ao_vivo')
    teste = null
  })
  const encerrar = vi.fn(async (id: string) => {
    if (estadoDe(id) !== 'ao_vivo') throw new ErroDoAoVivo('estado_invalido')
    mudar(id, 'encerrado')
    teste = null
  })
  const dispositivos = repoDeTeste(o.dispositivos ?? [])
  const repo: RepositorioDoAoVivo = { ...dispositivos.repo, episodioAtivo, definirModoTeste, iniciar, encerrar }
  const prep = criarFalsosDePreparacao({ episodios, cenas: CENAS, sons: SONS })
  const listarEpisodios = vi.fn(async () => episodios.map((e) => ({ ...e })))
  const preparacao: ServicosDePreparacao = { ...prep.servicos, episodios: { ...prep.servicos.episodios, listar: listarEpisodios } }
  return {
    repo,
    preparacao,
    episodioAtivo,
    definirModoTeste,
    iniciar,
    encerrar,
    listarEpisodios,
    dispositivos,
    /** Muda o banco por fora da aba (outro painel). */
    alterar(id: string, estado: Episodio['estado']) {
      mudar(id, estado)
    },
    definirTeste(id: string | null) {
      teste = id
    },
  }
}

function montarEpisodio(o: { episodios?: Episodio[]; teste?: string | null; dispositivos?: Dispositivo[]; semCanal?: boolean; registro?: LeitorDoRegistro } = {}) {
  const b = bancoDeTeste(o)
  const canal = criarCanalFalso()
  const reavaliar = vi.fn()
  const tela = render(
    <AbaComEstudio
      repo={b.repo}
      {...propsDoAoVivo(canal.canais(EU), { preparacao: b.preparacao, registro: o.registro })}
      semCanal={o.semCanal}
      origem={ORIGEM}
      reavaliar={reavaliar}
      copiar={null}
    />,
  )
  const avisos = () => canal.enviados('estudio').filter((e) => e.event === 'episodio_ativo_mudou').length
  return { ...b, canal, reavaliar, tela, avisos }
}

const secao = (nome: string) => screen.getByRole('region', { name: nome })
const seletor = () => within(secao('Episódio')).getByLabelText(TEXTO_DO_EPISODIO.escolha) as HTMLSelectElement
const opcoes = () => Array.from(seletor().options, (op) => op.textContent)

describe('aba Ao vivo — episódio (Tarefa 9; D7, D12)', () => {
  test('modo-teste-so-rascunho', async () => {
    const m = montarEpisodio({ episodios: [...EPISODIOS, { id: EP_D, titulo: 'No ar agora', data: '2026-11-26', estado: 'encerrado' }] })
    await esperar()
    // só rascunhos (o encerrado e qualquer outro estado ficam fora), mais recente primeiro, título como texto
    expect(opcoes()).toEqual(['<b>Programa</b> de sexta · 28/11/2026', 'Ensaio geral · 27/11/2026'])
    expect(secao('Episódio').querySelector('b')).toBeNull()
    expect(screen.getByText(TEXTO_DO_EPISODIO.nenhum)).toBeTruthy()
    expect(m.definirModoTeste).not.toHaveBeenCalled()
    // sem rascunho nenhum: nada para escolher
    cleanup()
    montarEpisodio({ episodios: [EPISODIOS[2]] })
    await esperar()
    expect(within(secao('Episódio')).queryByLabelText(TEXTO_DO_EPISODIO.escolha)).toBeNull()
    expect(screen.getByText(TEXTO_DO_EPISODIO.semRascunho)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Usar no modo teste' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Iniciar o ao vivo' })).toBeNull()
  })

  test('define-modo-teste-e-avisa', async () => {
    const m = montarEpisodio()
    await esperar()
    // a função do banco demora: enquanto ela não responde, nenhum aviso sai e os botões ficam ocupados
    let responder: () => void = () => {}
    const original = m.definirModoTeste.getMockImplementation() as (id: string | null) => Promise<void>
    m.definirModoTeste.mockImplementationOnce((id) => new Promise<void>((ok) => (responder = () => void original(id).then(ok))))
    fireEvent.change(seletor(), { target: { value: EP_A } })
    fireEvent.click(botao('Usar no modo teste'))
    await esperar()
    expect(m.definirModoTeste).toHaveBeenCalledWith(EP_A)
    expect(m.avisos()).toBe(0)
    expect(botao('Usar no modo teste').disabled).toBe(true)
    responder()
    await esperar()
    // o aviso sai depois da função do banco, com o remetente
    expect(m.canal.enviados('estudio').filter((e) => e.event === 'episodio_ativo_mudou')).toEqual([{ event: 'episodio_ativo_mudou', payload: { remetente: EU } }])
    expect(screen.getByText(TEXTO_DO_EPISODIO.testeLigado)).toBeTruthy()
    // o estado atual vem do `episodio_ativo()` consultado de novo
    expect(within(secao('Episódio')).getByText('Ensaio geral')).toBeTruthy()
    expect(within(secao('Episódio')).getByText(TEXTO_DO_EPISODIO.modoTeste)).toBeTruthy()
    // com o canal fora: feito no banco, e a tela diz que o aviso não saiu
    m.canal.definirEstado('estudio', 'reconectando')
    await esperar()
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Usar no modo teste'))
    await esperar()
    expect(m.definirModoTeste).toHaveBeenLastCalledWith(EP_B)
    expect(screen.getByText(TEXTO_DO_EPISODIO.semAviso)).toBeTruthy()
    expect(m.avisos()).toBe(1)
  })

  test('sair-do-modo-teste', async () => {
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    expect(within(secao('Episódio')).getByText('Ensaio geral')).toBeTruthy()
    // o seletor começa no episódio em teste
    expect(seletor().value).toBe(EP_A)
    fireEvent.click(botao('Sair do modo teste'))
    await esperar()
    expect(m.definirModoTeste).toHaveBeenCalledWith(null)
    expect(m.avisos()).toBe(1)
    expect(screen.getByText(TEXTO_DO_EPISODIO.testeDesligado)).toBeTruthy()
    expect(screen.getByText(TEXTO_DO_EPISODIO.nenhum)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sair do modo teste' })).toBeNull()
  })

  test('iniciar-confirma', async () => {
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    // sem confirmar, nada: a confirmação cita o título (como texto)
    expect(m.iniciar).not.toHaveBeenCalled()
    expect(screen.getByText('Iniciar o ao vivo de “<b>Programa</b> de sexta”?')).toBeTruthy()
    fireEvent.click(botao('Cancelar'))
    await esperar()
    expect(m.iniciar).not.toHaveBeenCalled()
    expect(m.avisos()).toBe(0)
    expect(screen.queryByRole('button', { name: 'Iniciar mesmo assim' })).toBeNull()
    // confirmado → iniciar(id) e depois o aviso
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(m.iniciar).toHaveBeenCalledTimes(1)
    expect(m.iniciar).toHaveBeenCalledWith(EP_B)
    expect(m.avisos()).toBe(1)
    expect(screen.getByText(TEXTO_DO_EPISODIO.iniciado)).toBeTruthy()
    const estado = within(secao('Episódio')).getByText(TEXTO_DO_EPISODIO.aoVivo)
    expect(estado.closest('.episodio-no-ar')).toBeTruthy()
    expect(within(secao('Episódio')).getByText('<b>Programa</b> de sexta')).toBeTruthy()
    expect(secao('Episódio').querySelector('b')).toBeNull()
    // com o ao vivo no ar: só "Encerrar"; nem modo teste nem outro início
    expect(screen.queryByRole('button', { name: 'Iniciar o ao vivo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Usar no modo teste' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sair do modo teste' })).toBeNull()
    expect(botao('Encerrar o ao vivo')).toBeTruthy()
  })

  test('iniciar-com-outro-ao-vivo', async () => {
    // outro painel iniciou um ao vivo e o aviso ainda não chegou aqui: o banco recusa (`duplicado`)
    const m = montarEpisodio()
    await esperar()
    m.alterar(EP_A, 'ao_vivo')
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(m.iniciar).toHaveBeenCalledWith(EP_B)
    expect(screen.getByText('Já existe um episódio ao vivo.')).toBeTruthy()
    expect(m.avisos()).toBe(0)
    // a tela se acerta: consulta de novo e mostra o que está no ar
    expect(within(secao('Episódio')).getByText('Ensaio geral')).toBeTruthy()
    expect(within(secao('Episódio')).getByText(TEXTO_DO_EPISODIO.aoVivo)).toBeTruthy()
    expect(m.reavaliar).not.toHaveBeenCalled()
    // os comandos (do ao vivo de A, que a consulta trouxe) voltam habilitados depois da falha
    expect((within(secao('Comandos')).getByRole('button', { name: '✂️ CLIPE' }) as HTMLButtonElement).disabled).toBe(false)
  })

  test('encerrar-confirma', async () => {
    const m = montarEpisodio({ episodios: [{ ...EPISODIOS[0], estado: 'ao_vivo' }, EPISODIOS[1]] })
    await esperar()
    fireEvent.click(botao('Encerrar o ao vivo'))
    expect(m.encerrar).not.toHaveBeenCalled()
    expect(screen.getByText('Encerrar o ao vivo de “Ensaio geral”?')).toBeTruthy()
    fireEvent.click(botao('Cancelar'))
    await esperar()
    expect(m.encerrar).not.toHaveBeenCalled()
    fireEvent.click(botao('Encerrar o ao vivo'))
    fireEvent.click(botao('Confirmar encerramento'))
    await esperar()
    expect(m.encerrar).toHaveBeenCalledWith(EP_A)
    expect(m.avisos()).toBe(1)
    expect(screen.getByText(TEXTO_DO_EPISODIO.encerrado)).toBeTruthy()
    expect(screen.getByText(TEXTO_DO_EPISODIO.nenhum)).toBeTruthy()
    // o encerrado sai do seletor (só rascunhos)
    expect(opcoes()).toEqual(['<b>Programa</b> de sexta · 28/11/2026'])
  })

  test('estado-invalido-recarrega', async () => {
    // outro painel encerrou o episódio em teste... e o iniciou: a aba ainda mostra o rascunho
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    const leituras = m.listarEpisodios.mock.calls.length
    const consultas = m.episodioAtivo.mock.calls.length
    m.alterar(EP_A, 'encerrado')
    m.definirTeste(null)
    fireEvent.change(seletor(), { target: { value: EP_A } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(screen.getByText('O episódio mudou de estado; a lista foi recarregada.')).toBeTruthy()
    expect(m.listarEpisodios.mock.calls.length).toBeGreaterThan(leituras)
    expect(m.episodioAtivo.mock.calls.length).toBeGreaterThan(consultas)
    expect(opcoes()).toEqual(['<b>Programa</b> de sexta · 28/11/2026'])
    expect(screen.getByText(TEXTO_DO_EPISODIO.nenhum)).toBeTruthy()
    expect(m.avisos()).toBe(0)
  })

  test('acao-negada-reavalia', async () => {
    const m = montarEpisodio()
    await esperar()
    m.definirModoTeste.mockRejectedValueOnce(new ErroDoAoVivo('negado'))
    fireEvent.change(seletor(), { target: { value: EP_A } })
    fireEvent.click(botao('Usar no modo teste'))
    await esperar()
    expect(m.reavaliar).toHaveBeenCalledTimes(1)
    expect(screen.getByText(TEXTO_DO_EPISODIO.mudou)).toBeTruthy()
    expect(m.avisos()).toBe(0)
    // sessão vencida: só reavaliar, sem frase; erro de rede: frase fixa, sem reavaliar
    m.iniciar.mockRejectedValueOnce(new ErroDoAoVivo('sessao_expirada'))
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(m.reavaliar).toHaveBeenCalledTimes(2)
    m.iniciar.mockRejectedValueOnce(new ErroDoAoVivo('rede'))
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(m.reavaliar).toHaveBeenCalledTimes(2)
    expect(screen.getByText(TEXTO_DO_EPISODIO.naoConcluiu)).toBeTruthy()
    expect(m.avisos()).toBe(0)
  })

  test('aviso-de-outro-painel-recarrega', async () => {
    // `episodio_ativo_mudou` de outro painel: o `useAoVivo` consulta de novo e a lista de episódios acompanha
    const m = montarEpisodio()
    await esperar()
    m.alterar(EP_B, 'ao_vivo')
    act(() => m.canal.entregar('estudio', 'episodio_ativo_mudou', { remetente: 'a1b2c3d4-0000-4000-8000-000000000002' }))
    await esperar()
    expect(within(secao('Episódio')).getByText(TEXTO_DO_EPISODIO.aoVivo)).toBeTruthy()
    expect(within(secao('Episódio')).getByText('<b>Programa</b> de sexta')).toBeTruthy()
    expect(botao('Encerrar o ao vivo')).toBeTruthy()
  })

  test('confirmacao-some-se-o-ativo-muda', async () => {
    // a confirmação de "Encerrar" de A fica aberta; outro painel encerra A e inicia B: a confirmação some
    // (confirmar encerraria A, que já não está no ar)
    const m = montarEpisodio({ episodios: [{ ...EPISODIOS[0], estado: 'ao_vivo' }, EPISODIOS[1]] })
    await esperar()
    fireEvent.click(botao('Encerrar o ao vivo'))
    expect(screen.getByText('Encerrar o ao vivo de “Ensaio geral”?')).toBeTruthy()
    m.alterar(EP_A, 'encerrado')
    m.alterar(EP_B, 'ao_vivo')
    act(() => m.canal.entregar('estudio', 'episodio_ativo_mudou', { remetente: 'a1b2c3d4-0000-4000-8000-000000000002' }))
    await esperar()
    expect(within(secao('Episódio')).getByText('<b>Programa</b> de sexta')).toBeTruthy()
    expect(screen.queryByText('Encerrar o ao vivo de “Ensaio geral”?')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Confirmar encerramento' })).toBeNull()
    expect(m.encerrar).not.toHaveBeenCalled()
  })

  test('dispositivo-mudou-recarrega', async () => {
    // VER-042 (Riscos): `dispositivo_mudou` de outro painel recarrega a lista de dispositivos
    const m = montarEpisodio({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    expect(within(screen.getAllByRole('row')[1]).getByRole('button', { name: 'Revogar' })).toBeTruthy()
    const antes = m.dispositivos.listarDispositivos.mock.calls.length
    m.dispositivos.alterar(CAMERA, { revogadoEm: new Date().toISOString() })
    act(() => m.canal.entregar('estudio', 'dispositivo_mudou', { dispositivoId: CAMERA, remetente: 'a1b2c3d4-0000-4000-8000-000000000002' }))
    await esperar()
    expect(m.dispositivos.listarDispositivos.mock.calls.length).toBe(antes + 1)
    expect(within(screen.getAllByRole('row')[1]).getAllByRole('cell')[2].textContent).toBe('Revogado')
    // a revogação feita nesta aba não volta a ela pelo canal (o eco local não chega a quem enviou): uma leitura só, a do fim da revogação
    cleanup()
    const n = montarEpisodio({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    const antesDeRevogar = n.dispositivos.listarDispositivos.mock.calls.length
    fireEvent.click(within(screen.getAllByRole('row')[1]).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(screen.getAllByRole('row')[1]).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(n.dispositivos.listarDispositivos.mock.calls.length).toBe(antesDeRevogar + 1)
  })
})

/** Situação do OBS na presença do palco (D13, D14), tudo certo; cada caso muda um campo. */
const OBS_OK: SituacaoDoObs = { navegador: true, versaoDoPlugin: '2.24.0', nivel: 4, websocket: 'conectado', versaoObs: '31.0.1', replayBuffer: true, gravando: true, cenasAusentes: null }

describe('aba Ao vivo — checklist (Tarefa 9; D13)', () => {
  const automaticos = () => within(screen.getByRole('list', { name: TEXTO_DO_CHECKLIST.automatico })).getAllByRole('listitem')
  const textoDe = (li: HTMLElement) => li.querySelector('.checklist__texto')?.textContent
  const textos = () => automaticos().map(textoDe)
  const situacoes = () => automaticos().map((li) => li.getAttribute('data-situacao'))
  const item = (texto: string) => automaticos().find((li) => textoDe(li) === texto)
  const comPalco = async (m: ReturnType<typeof montarEpisodio>, obs: SituacaoDoObs | null, camera = true) => {
    const presenca: Record<string, unknown[]> = { [SESSAO_PALCO]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs }] }
    // desde a E4 (Tarefa 6), a câmera e o `obs_camera` levam a situação do vídeo; tudo certo = vídeo chegando e tela travada
    if (camera) {
      presenca[SESSAO_ANTIGA] = [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'local', obs: null, video: { estado: 'conectado', telaLigada: 'travada', bateria: null } }]
      presenca[SESSAO_OBS] = [{ tipo: 'obs_camera', dispositivoId: OBS_CAM, versao: 'local', obs: null, video: { estado: 'conectado', telaLigada: null, bateria: null } }]
    }
    act(() => m.canal.sincronizarPresenca('estudio', presenca))
    await esperar()
  }

  test('checklist-itens', async () => {
    const m = montarEpisodio({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    // a lista fixa do DES-001 §10.4
    const fixa = within(screen.getByRole('list', { name: TEXTO_DO_CHECKLIST.fixo })).getAllByRole('listitem')
    expect(fixa.map((li) => li.textContent)).toEqual([...TEXTO_DO_CHECKLIST.itensFixos])
    // palco ausente
    expect(textos()).toContain('Palco não conectado')
    expect(item('Palco não conectado')?.getAttribute('data-situacao')).toBe('pendente')
    expect(textos()).toContain(TEXTO_DO_CHECKLIST.obsDesconhecido)
    // OBS sem navegador (palco aberto fora do OBS)
    await comPalco(m, { ...OBS_OK, navegador: false, versaoDoPlugin: null, nivel: null })
    expect(textos()).toContain('Palco conectado')
    expect(textos()).toContain('OBS não detectado')
    // nível 3 (BASIC) não basta: Avançado é 4
    await comPalco(m, { ...OBS_OK, nivel: 3 })
    expect(textos()).toContain('Dê acesso Avançado à Fonte do palco')
    expect(item('Dê acesso Avançado à Fonte do palco')?.getAttribute('data-situacao')).toBe('pendente')
    // websocket com senha errada: a versão fica desconhecida, com a do plugin como indicação
    await comPalco(m, { ...OBS_OK, websocket: 'senha_errada', versaoObs: null })
    expect(textos()).toContain(TEXTO_DO_CHECKLIST.websocket.senha_errada)
    expect(textos()).toContain('Versão do OBS desconhecida (plugin do navegador 2.24.0)')
    // versão 30.1
    await comPalco(m, { ...OBS_OK, versaoObs: '30.1.2' })
    expect(textos()).toContain('OBS abaixo de 30.2')
    // Replay Buffer parado
    await comPalco(m, { ...OBS_OK, replayBuffer: false })
    expect(textos()).toContain('Replay Buffer parado')
    expect(item('Replay Buffer parado')?.getAttribute('data-situacao')).toBe('pendente')
    // tudo certo → todos marcados
    await comPalco(m, OBS_OK)
    // desde a E6 (PLA-007, Tarefa 6), os itens novos da D8 vêm depois dos de antes (o teste deles é `checklist-itens-novos`)
    expect(textos().slice(0, 9)).toEqual([
      'Palco conectado',
      'OBS detectado',
      'Nível de controle Avançado ou mais',
      'obs-websocket conectado',
      'OBS 31.0.1',
      'Replay Buffer ativo',
      'Gravação em andamento',
      'Vídeo da câmera no OBS',
      'Tela do celular ligada',
    ])
    expect(situacoes().slice(0, 9).every((s) => s === 'pronto')).toBe(true)
    expect(textos().slice(9)).toEqual([TEXTO_DO_CHECKLIST_NOVO.projeto, TEXTO_DO_CHECKLIST_NOVO.cenasDesconhecidas, TEXTO_DO_CHECKLIST_NOVO.versao, TEXTO_DO_CHECKLIST_NOVO.bateriaSemInformacao])
    // o leitor de tela ouve a situação (o sinal é só visual)
    expect(automaticos()[0].textContent).toBe('✓Palco conectado (pronto)')
    expect(automaticos()[0].querySelector('.checklist__sinal')?.getAttribute('aria-hidden')).toBe('true')
    // câmera e `obs_camera` fora: desde a E4 (Tarefa 6) os dois itens do vídeo ficam pendentes (deixaram de ser informativos)
    await comPalco(m, OBS_OK, false)
    expect(item('Vídeo da câmera no OBS: a Fonte /obs/camera não está conectada')?.getAttribute('data-situacao')).toBe('pendente')
    expect(item('Tela do celular: a câmera não está conectada')?.getAttribute('data-situacao')).toBe('pendente')
    expect(situacoes()).not.toContain('info')
    // palco de outra sessão (a antiga, antes do corte) não conta
    act(() => m.canal.sincronizarPresenca('estudio', { [SESSAO_NOVA]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs: OBS_OK }] }))
    await esperar()
    expect(textos()).toContain('Palco não conectado')
  })
})

describe('aba Ao vivo — comandos (Tarefa 9)', () => {
  test('comandos-no-painel', async () => {
    const m = montarEpisodio()
    await esperar()
    expect(screen.queryByRole('button', { name: '✂️ CLIPE' })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Comandos' })).toBeNull()
    fireEvent.change(seletor(), { target: { value: EP_A } })
    fireEvent.click(botao('Usar no modo teste'))
    await esperar()
    const comandos = secao('Comandos')
    expect(within(comandos).getByRole('button', { name: '✂️ CLIPE' })).toBeTruthy()
    expect(within(comandos).getByRole('button', { name: '👏 aplauso' })).toBeTruthy()
    fireEvent.click(within(comandos).getByRole('button', { name: '👏 aplauso' }))
    await esperar()
    expect(m.canal.enviados(`episodio:${EP_A}:controle`).map((e) => (e.payload as { acao: string }).acao)).toEqual(['som'])
    // sem episódio, os comandos somem
    fireEvent.click(botao('Sair do modo teste'))
    await esperar()
    expect(screen.queryByRole('region', { name: 'Comandos' })).toBeNull()
  })

  test('comandos-bloqueados-durante-a-acao', async () => {
    // rodada 1, I1: do clique em "Confirmar início" até a nova consulta terminar, os comandos ficam desabilitados
    // (um toque nessa janela iria ao `:controle` de A); na falha, voltam
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    const clipe = () => within(secao('Comandos')).getByRole('button', { name: '✂️ CLIPE' }) as HTMLButtonElement
    const clipes = (ep: string) => m.canal.enviados(`episodio:${ep}:controle`).filter((e) => (e.payload as { acao?: string }).acao === 'clipe').length
    expect(clipe().disabled).toBe(false)
    // a função do banco e a consulta seguinte demoram
    let responderInicio: () => void = () => {}
    const iniciarDeVerdade = m.iniciar.getMockImplementation() as (id: string) => Promise<void>
    m.iniciar.mockImplementationOnce((id) => new Promise<void>((ok) => (responderInicio = () => void iniciarDeVerdade(id).then(ok))))
    let responderConsulta: () => void = () => {}
    const consultarDeVerdade = m.episodioAtivo.getMockImplementation() as () => Promise<{ id: string; modo: 'ao_vivo' | 'teste' } | null>
    m.episodioAtivo.mockImplementationOnce(() => new Promise((ok) => (responderConsulta = () => void consultarDeVerdade().then(ok))))
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(clipe().disabled).toBe(true)
    fireEvent.click(clipe())
    responderInicio()
    await esperar()
    // o banco já aceitou, o aviso saiu, a consulta ainda não voltou: o painel ainda mostra A, desabilitado
    expect(m.iniciar).toHaveBeenCalledWith(EP_B)
    expect(m.avisos()).toBe(1)
    expect(within(secao('Comandos')).getByText('Ensaio geral')).toBeTruthy()
    expect(clipe().disabled).toBe(true)
    fireEvent.click(clipe())
    await esperar()
    expect(clipes(EP_A)).toBe(0)
    responderConsulta()
    await esperar()
    // depois da consulta: o `:controle` de B conectado, o CLIPE vai para B
    expect(clipe().disabled).toBe(false)
    fireEvent.click(clipe())
    await esperar()
    expect(clipes(EP_B)).toBe(1)
    expect(clipes(EP_A)).toBe(0)
    // na falha, os comandos voltam
    m.encerrar.mockRejectedValueOnce(new ErroDoAoVivo('rede'))
    fireEvent.click(botao('Encerrar o ao vivo'))
    fireEvent.click(botao('Confirmar encerramento'))
    await esperar()
    expect(screen.getByText(TEXTO_DO_EPISODIO.naoConcluiu)).toBeTruthy()
    expect(clipe().disabled).toBe(false)
  })

  test('comandos-desabilitados-com-consulta-falha', async () => {
    // rodada 2: a ação vale no banco, mas a consulta seguinte falha; a tela ainda mostra A, então os comandos
    // ficam desabilitados com a frase de falha até a próxima consulta dar certo (5 s depois)
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    const clipe = () => within(secao('Comandos')).getByRole('button', { name: '✂️ CLIPE' }) as HTMLButtonElement
    const clipes = (ep: string) => m.canal.enviados(`episodio:${ep}:controle`).filter((e) => (e.payload as { acao?: string }).acao === 'clipe').length
    m.episodioAtivo.mockRejectedValueOnce(new ErroDoAoVivo('rede'))
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(m.iniciar).toHaveBeenCalledWith(EP_B)
    expect(screen.getByText(TEXTO_DO_EPISODIO.falhaAoCarregar)).toBeTruthy()
    expect(within(secao('Comandos')).getByText('Ensaio geral')).toBeTruthy()
    expect(clipe().disabled).toBe(true)
    fireEvent.click(clipe())
    await esperar()
    expect(clipes(EP_A)).toBe(0)
    // a próxima consulta dá certo: B na tela, o CLIPE vai para B
    await esperar(REABRIR_CANAIS_MS)
    await esperar()
    expect(screen.queryByText(TEXTO_DO_EPISODIO.falhaAoCarregar)).toBeNull()
    expect(clipe().disabled).toBe(false)
    fireEvent.click(clipe())
    await esperar()
    expect(clipes(EP_B)).toBe(1)
    expect(clipes(EP_A)).toBe(0)
  })

  test('comandos-com-titulos-h3-na-aba', async () => {
    // rodada 1, N1: dentro do `h2` "Comandos", os grupos (Avisos, Sons, Cenas) são `h3`
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    const comandos = secao('Comandos')
    expect(within(comandos).getByRole('heading', { level: 2 }).textContent).toBe('Comandos')
    expect(within(comandos).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Avisos', 'Sons', 'Cenas'])
    void m
  })

  test('comando-vai-ao-episodio-novo', async () => {
    // o painel inteiro com o adaptador real sobre o Realtime falso: modo teste em A, aba Ao vivo aberta;
    // "Iniciar o ao vivo" de B → o `useAoVivo` da mesma aba consulta de novo e o CLIPE vai para B, nunca para A
    const b = bancoDeTeste({ teste: EP_A })
    const canal = criarCanalFalso()
    const aoVivo: ServicosDeAoVivo = { repo: b.repo, canais: canal.canais, registro: aoVivoVazio().registro }
    const f = criarFalsos({
      usuario: usuarioGoogle('equipe@revocast.test', EU),
      papel: 'equipe',
      permitidos: [{ email: 'equipe@revocast.test', papel: 'equipe', criadoPor: null }],
    })
    render(<App caminho="/painel" dependencias={f.dependencias({ obterAoVivo: () => aoVivo, obterPreparacao: () => b.preparacao, origem: ORIGEM })} />)
    await esperar()
    fireEvent.click(screen.getByRole('tab', { name: 'Ao vivo' }))
    await esperar()
    expect(within(secao('Episódio')).getByText('Ensaio geral')).toBeTruthy()
    expect(canal.abertos()).toEqual(['estudio', `episodio:${EP_A}:controle`, `episodio:${EP_A}:estado`])
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(b.iniciar).toHaveBeenCalledWith(EP_B)
    expect(canal.abertos()).toEqual(['estudio', `episodio:${EP_B}:controle`, `episodio:${EP_B}:estado`]) // VER-047: os dois tópicos do episódio novo
    fireEvent.click(within(secao('Comandos')).getByRole('button', { name: '✂️ CLIPE' }))
    await esperar()
    const clipes = (topico: string) => canal.enviados(topico).filter((e) => (e.payload as { acao?: string }).acao === 'clipe').length
    expect(clipes(`episodio:${EP_B}:controle`)).toBe(1)
    expect(clipes(`episodio:${EP_A}:controle`)).toBe(0)
    // um canal `estudio` só no cliente (o do painel)
    expect(canal.realtime.contar('channel', 'estudio')).toBe(1)
  })

  test('estado-do-palco-pelo-topico-proprio (VER-047)', async () => {
    // a aba lê o estado no ar só do `:estado` do episódio; o mesmo estado forjado no `:controle` não entra
    const b = bancoDeTeste({ teste: EP_A })
    const canal = criarCanalFalso()
    const aoVivo: ServicosDeAoVivo = { repo: b.repo, canais: canal.canais, registro: aoVivoVazio().registro }
    const f = criarFalsos({
      usuario: usuarioGoogle('equipe@revocast.test', EU),
      papel: 'equipe',
      permitidos: [{ email: 'equipe@revocast.test', papel: 'equipe', criadoPor: null }],
    })
    render(<App caminho="/painel" dependencias={f.dependencias({ obterAoVivo: () => aoVivo, obterPreparacao: () => b.preparacao, origem: ORIGEM })} />)
    await esperar()
    fireEvent.click(screen.getByRole('tab', { name: 'Ao vivo' }))
    await esperar()
    const estadoNoAr = { episodioId: EP_A, modo: 'teste', cenaObs: 'Cena Geral', avisoId: null, avisoAte: null, ultimo: null, obs: OBS_OK, gestosLigados: false, versao: 'local', remetente: SESSAO_PALCO }
    const regiao = () => within(secao('Comandos')).getByRole('region', { name: 'Estado' })
    act(() => canal.entregar(`episodio:${EP_A}:controle`, 'estado', estadoNoAr))
    await esperar()
    expect(within(regiao()).queryByText('Geral')).toBeNull()
    act(() => canal.entregar(`episodio:${EP_A}:estado`, 'estado', estadoNoAr))
    await esperar()
    expect(within(regiao()).getByText('Geral')).toBeTruthy()
    // a presença de membro vai ao `:controle` (o palco republica na entrada); nada é enviado nem marcado no `:estado`
    expect(canal.presencas(`episodio:${EP_A}:controle`)).toEqual([{}])
    expect(canal.presencas(`episodio:${EP_A}:estado`)).toEqual([])
    expect(canal.enviados(`episodio:${EP_A}:estado`)).toEqual([])
  })

  test('comando-vai-ao-episodio-novo-sem-canal', async () => {
    // o mesmo com o `estudio` fora (o aviso não sai): a aba consulta de novo por conta própria
    const b = bancoDeTeste({ teste: EP_A })
    const canal = criarCanalFalso()
    const aoVivo: ServicosDeAoVivo = { repo: b.repo, canais: canal.canais, registro: aoVivoVazio().registro }
    const f = criarFalsos({
      usuario: usuarioGoogle('equipe@revocast.test', EU),
      papel: 'equipe',
      permitidos: [{ email: 'equipe@revocast.test', papel: 'equipe', criadoPor: null }],
    })
    render(<App caminho="/painel" dependencias={f.dependencias({ obterAoVivo: () => aoVivo, obterPreparacao: () => b.preparacao, origem: ORIGEM })} />)
    await esperar()
    fireEvent.click(screen.getByRole('tab', { name: 'Ao vivo' }))
    await esperar()
    canal.definirEstado('estudio', 'reconectando')
    await esperar()
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await esperar()
    expect(screen.getByText(TEXTO_DO_EPISODIO.semAviso)).toBeTruthy()
    expect(canal.abertos()).toContain(`episodio:${EP_B}:controle`)
    expect(canal.abertos()).not.toContain(`episodio:${EP_A}:controle`)
    expect(canal.abertos()).not.toContain(`episodio:${EP_A}:estado`)
    expect(within(secao('Episódio')).getByText('<b>Programa</b> de sexta')).toBeTruthy()
  })
})

/*
 * E4, Tarefa 6 (PLA-005 D13 e D2; revisão 4, N16): a situação do vídeo da presença na lista e no checklist, a troca do
 * `obs_camera` (aviso à sessão antiga) e o `obs_camera` ativo ligado a outra câmera.
 */
const OBS_CAM = 'd0000000-0000-4000-8000-000000000003'
const OUTRA_CAMERA = 'd0000000-0000-4000-8000-000000000004'
const SESSAO_OBS = 'b0000000-0000-4000-8000-000000000004'
const SESSAO_OBS_NOVA = 'b0000000-0000-4000-8000-000000000005'
const SESSAO_OUTRA = 'b0000000-0000-4000-8000-000000000006'
const OBS_CAM_PAREADA = dispositivo({ id: OBS_CAM, tipo: 'obs_camera', rotulo: 'Câmera do OBS', cameraId: CAMERA, usuarioAnonimoId: SESSAO_OBS, pareadoEm: PAREADO_EM })
const OUTRA_PAREADA = dispositivo({ id: OUTRA_CAMERA, tipo: 'camera', rotulo: 'Celular reserva', usuarioAnonimoId: SESSAO_OUTRA, pareadoEm: PAREADO_EM })
const OBS_DA_OUTRA = { ...OBS_CAM_PAREADA, cameraId: OUTRA_CAMERA }
const FRASE_OUTRA_CAMERA = 'A câmera do OBS está ligada a outra câmera. Revogue a câmera do OBS e gere um link novo.'
const FRASE_DUPLICADA = 'Já existe uma câmera do OBS ativa. Revogue-a antes.'
const SEM_CONEXAO_DIRETA_NO_CHECKLIST =
  'Vídeo da câmera no OBS: Sem conexão direta com o computador. Ponha o celular e o computador na mesma rede Wi-Fi (sem isolamento de clientes) ou use o roteador ou o hotspot do computador.'

type Video = { estado: string; telaLigada: 'travada' | 'sem_trava' | null; bateria: number | null }
const presencaDaCamera = (video?: Video, id = CAMERA) => ({ tipo: 'camera', dispositivoId: id, versao: 'local', obs: null, ...(video === undefined ? {} : { video }) })
const presencaDaObs = (video?: Video) => ({ tipo: 'obs_camera', dispositivoId: OBS_CAM, versao: 'local', obs: null, ...(video === undefined ? {} : { video }) })

describe('aba Ao vivo — vídeo da câmera (E4, Tarefa 6; D13, D2)', () => {
  const presenca = async (m: ReturnType<typeof montar>, estado: Record<string, unknown[]>) => {
    act(() => m.canal.sincronizarPresenca('estudio', estado))
    await esperar()
  }
  const linhaDe = (rotulo: string) => screen.getByRole('cell', { name: rotulo }).closest('tr') as HTMLElement
  const situacaoDe = (rotulo: string) => within(linhaDe(rotulo)).getAllByRole('cell')[2]
  const fraseDe = (rotulo: string) => situacaoDe(rotulo).querySelector('.situacao-do-video')?.textContent ?? null
  const automaticos = () => within(screen.getByRole('list', { name: TEXTO_DO_CHECKLIST.automatico })).getAllByRole('listitem')
  const itens = () => automaticos().map((li) => [li.querySelector('.checklist__texto')?.textContent, li.getAttribute('data-situacao')])
  /** O item do checklist que começa com `inicio` (cada um dos dois itens do vídeo aparece uma vez). */
  const item = (...inicios: string[]) => {
    const achados = itens().filter(([t]) => inicios.some((i) => t?.startsWith(i)))
    expect(achados).toHaveLength(1)
    return achados[0]
  }
  const itemDoVideo = () => item('Vídeo da câmera no OBS', 'Gere o link', 'A câmera do OBS')
  const itemDaTela = () => item('Tela do celular')

  test('situacao-do-video-na-lista', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    await presenca(m, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: 0.5 })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'sem_conexao_direta', telaLigada: null, bateria: null })],
      [SESSAO_PALCO]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs: null }],
    })
    expect(situacaoDe('Celular de gravação').querySelector('.dispositivos__situacao')?.textContent).toBe('Conectado')
    expect(fraseDe('Celular de gravação')).toBe('vídeo chegando · bateria 50%')
    // a bateria é arredondada (revisão, N3): 0,333 → 33%, nunca "33.300000000000004%"
    await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: 0.333 })] })
    expect(fraseDe('Celular de gravação')).toBe('vídeo chegando · bateria 33%')
    await presenca(m, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: 0.5 })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'sem_conexao_direta', telaLigada: null, bateria: null })],
    })
    expect(fraseDe('Câmera do OBS')).toBe('sem conexão direta')
    // o palco não tem vídeo: nenhuma frase
    expect(fraseDe('PC do estúdio')).toBeNull()
    // câmera esperando o toque e sem trava de tela
    await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'aguardando_toque', telaLigada: 'sem_trava', bateria: null })] })
    expect(fraseDe('Celular de gravação')).toBe('aguardando toque · tela pode apagar')
    // o `obs_camera` fora da presença: desconectado e sem frase (a situação velha não fica na tela)
    expect(situacaoDe('Câmera do OBS').textContent).toBe('Desconectado')
    expect(fraseDe('Câmera do OBS')).toBeNull()
    // presença inválida (estado fora da lista, bateria fora de [0, 1]) é descartada: desconectado, sem frase
    await presenca(m, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: '<b>x</b>', telaLigada: null, bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'conectado', telaLigada: null, bateria: 2 })],
    })
    expect(situacaoDe('Celular de gravação').textContent).toBe('Desconectado')
    expect(situacaoDe('Câmera do OBS').textContent).toBe('Desconectado')
    expect(document.body.innerHTML).not.toContain('<b>x</b>')
    // a presença com o tipo de outro dispositivo (um `obs_camera` declarando o id da câmera) não dá frase à câmera
    await presenca(m, { [SESSAO_ANTIGA]: [{ tipo: 'obs_camera', dispositivoId: CAMERA, versao: 'local', obs: null, video: { estado: 'conectado', telaLigada: null, bateria: null } }] })
    expect(situacaoDe('Celular de gravação').textContent).toBe('Conectado')
    expect(fraseDe('Celular de gravação')).toBeNull()
    // a presença da sessão antiga do `obs_camera` (antes do corte) não conta
    await presenca(m, { [SESSAO_OBS_NOVA]: [presencaDaObs({ estado: 'conectado', telaLigada: null, bateria: null })] })
    expect(fraseDe('Câmera do OBS')).toBeNull()
    // as frases são fixas: cada situação do vídeo tem a sua, e nenhuma vem da presença
    for (const [estado, frase] of [
      ['aguardando_episodio', 'aguardando episódio'],
      ['aguardando_par', 'aguardando a câmera do OBS'],
      ['conectando', 'conectando'],
      ['sem_permissao', 'sem permissão da câmera'],
      ['sem_camera', 'sem câmera traseira'],
      ['inseguro', 'endereço sem https'],
      ['sinal_grande', 'sinal grande demais'],
      ['sem_video_direto', 'navegador sem vídeo direto (WebRTC)'],
    ] as const) {
      await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera({ estado, telaLigada: 'travada', bateria: null })] })
      expect(fraseDe('Celular de gravação')).toBe(frase)
    }
    await presenca(m, { [SESSAO_OBS]: [presencaDaObs({ estado: 'aguardando_par', telaLigada: null, bateria: null })] })
    expect(fraseDe('Câmera do OBS')).toBe('aguardando o celular')
    await presenca(m, { [SESSAO_OBS]: [presencaDaObs({ estado: 'sem_video_direto', telaLigada: null, bateria: null })] })
    expect(fraseDe('Câmera do OBS')).toBe('Fonte do OBS sem vídeo direto (WebRTC)')
  })

  test('checklist-video', async () => {
    // sem `obs_camera`: pendente, com o que fazer
    montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    expect(itemDoVideo()).toEqual(['Gere o link da câmera do OBS', 'pendente'])
    cleanup()
    // sem câmera nenhuma: pareie a câmera antes
    montar({ dispositivos: [PALCO_PAREADO] })
    await esperar()
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: pareie a câmera antes', 'pendente'])
    cleanup()
    // `obs_camera` revogado ou nunca pareado: ainda não há câmera do OBS
    montar({ dispositivos: [CAMERA_PAREADA, { ...OBS_CAM_PAREADA, revogadoEm: PAREADO_EM }] })
    await esperar()
    expect(itemDoVideo()).toEqual(['Gere o link da câmera do OBS', 'pendente'])
    cleanup()
    montar({ dispositivos: [CAMERA_PAREADA, { ...OBS_CAM_PAREADA, usuarioAnonimoId: null, pareadoEm: null }] })
    await esperar()
    expect(itemDoVideo()).toEqual(['Gere o link da câmera do OBS', 'pendente'])
    cleanup()

    const n = montar({ dispositivos: [CAMERA_PAREADA, OBS_CAM_PAREADA] })
    await esperar()
    // pareado, mas a Fonte não está na presença
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: a Fonte /obs/camera não está conectada', 'pendente'])
    // o `obs_camera` em `conectado`: pronto
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'conectado', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS', 'pronto'])
    // a câmera diz `conectado`, mas o `obs_camera` não: pendente (quem decide é o lado do OBS)
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'sem_conexao_direta', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual([SEM_CONEXAO_DIRETA_NO_CHECKLIST, 'pendente'])
    // o `obs_camera` aguardando e a câmera esperando o toque: a causa é a do celular
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'aguardando_toque', telaLigada: null, bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'aguardando_par', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: aguardando toque', 'pendente'])
    // o celular sem WebRTC (VER-052): a causa aparece
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'sem_video_direto', telaLigada: null, bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'aguardando_par', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: navegador sem vídeo direto (WebRTC)', 'pendente'])
    // a causa do `obs_camera` vence a da câmera em `sinal_grande` e `sem_video_direto` (revisão, N2)
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'aguardando_toque', telaLigada: null, bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'sinal_grande', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: sinal grande demais', 'pendente'])
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'aguardando_toque', telaLigada: null, bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'sem_video_direto', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: Fonte do OBS sem vídeo direto (WebRTC)', 'pendente'])
    // a câmera conectando: a situação do `obs_camera`
    await presenca(n, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectando', telaLigada: 'travada', bateria: null })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'aguardando_par', telaLigada: null, bateria: null })],
    })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: aguardando o celular', 'pendente'])
    // o celular fora da presença
    await presenca(n, { [SESSAO_OBS]: [presencaDaObs({ estado: 'aguardando_par', telaLigada: null, bateria: null })] })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: o celular de gravação não está conectado', 'pendente'])
    // o `obs_camera` sem a situação do vídeo (versão antiga da página)
    await presenca(n, { [SESSAO_ANTIGA]: [presencaDaCamera()], [SESSAO_OBS]: [presencaDaObs()] })
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: situação desconhecida', 'pendente'])
  })

  test('checklist-tela-ligada', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, OBS_CAM_PAREADA] })
    await esperar()
    // câmera ausente: pendente
    expect(itemDaTela()).toEqual(['Tela do celular: a câmera não está conectada', 'pendente'])
    await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: null })] })
    expect(itemDaTela()).toEqual(['Tela do celular ligada', 'pronto'])
    // sem a trava de tela: pendente com as instruções do DES-001 §10.4, item 3
    await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'sem_trava', bateria: null })] })
    expect(itemDaTela()).toEqual([
      'Tela do celular pode apagar. iPhone: desligue o Modo de Pouca Energia (ele força o bloqueio em 30 s) e ponha o bloqueio automático em "Nunca". Android: desligue a economia de bateria e ative "Permanecer ativo" em Opções do desenvolvedor, com o celular no carregador.',
      'pendente',
    ])
    // antes do toque (a trava ainda não foi pedida) ou sem situação do vídeo: desconhecida
    await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'aguardando_toque', telaLigada: null, bateria: null })] })
    expect(itemDaTela()).toEqual(['Tela do celular: situação desconhecida', 'pendente'])
    await presenca(m, { [SESSAO_ANTIGA]: [presencaDaCamera()] })
    expect(itemDaTela()).toEqual(['Tela do celular: situação desconhecida', 'pendente'])
    // a trava do `obs_camera` não conta como a do celular
    await presenca(m, { [SESSAO_OBS]: [presencaDaObs({ estado: 'conectado', telaLigada: 'travada', bateria: null })] })
    expect(itemDaTela()).toEqual(['Tela do celular: a câmera não está conectada', 'pendente'])
  })

  test('revogado-na-presenca-nao-conta', async () => {
    // revisão, N1: a câmera revogada cuja sessão ainda está na presença (até o corte) não mostra vídeo nem conta no checklist
    const m = montar({ dispositivos: [{ ...CAMERA_PAREADA, revogadoEm: PAREADO_EM }, OBS_CAM_PAREADA] })
    await esperar()
    await presenca(m, {
      [SESSAO_ANTIGA]: [presencaDaCamera({ estado: 'conectado', telaLigada: 'travada', bateria: 0.333 })],
      [SESSAO_OBS]: [presencaDaObs({ estado: 'aguardando_par', telaLigada: null, bateria: null })],
    })
    expect(situacaoDe('Celular de gravação').textContent).toBe('Revogado')
    expect(fraseDe('Celular de gravação')).toBeNull()
    expect(itemDaTela()).toEqual(['Tela do celular: a câmera não está conectada', 'pendente'])
    expect(itemDoVideo()).toEqual(['Vídeo da câmera no OBS: o celular de gravação não está conectado', 'pendente'])
    // os itens da D8 que não dependem da câmera (projeto e versão; PLA-007, Tarefa 6) ficam de fora desta conta
    expect(itens().filter(([t]) => t !== TEXTO_DO_CHECKLIST_NOVO.projeto && t !== TEXTO_DO_CHECKLIST_NOVO.versao).some(([, s]) => s === 'pronto')).toBe(false)
    // o `obs_camera` revogado na presença também não fala (o link pede um novo)
    cleanup()
    const n = montar({ dispositivos: [CAMERA_PAREADA, { ...OBS_CAM_PAREADA, revogadoEm: PAREADO_EM }] })
    await esperar()
    await presenca(n, { [SESSAO_OBS]: [presencaDaObs({ estado: 'conectado', telaLigada: null, bateria: null })] })
    expect(situacaoDe('Câmera do OBS').textContent).toBe('Revogado')
    expect(itemDoVideo()).toEqual(['Gere o link da câmera do OBS', 'pendente'])
  })

  test('obs-camera-de-outra-camera-avisa', async () => {
    // duas câmeras (só pela API), e o `obs_camera` ativo ligado à outra: a aba não gera link
    const m = montar({ dispositivos: [CAMERA_PAREADA, OUTRA_PAREADA, OBS_DA_OUTRA] })
    await esperar()
    const b = botao('Link da câmera do OBS')
    expect(b.disabled).toBe(true)
    const dica = screen.getByText(FRASE_OUTRA_CAMERA, { selector: '.dispositivos__dica' })
    expect(b.getAttribute('aria-describedby')).toBe(dica.id)
    fireEvent.click(b)
    await esperar()
    expect(m.criarCodigo).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Link da câmera do OBS')).toBeNull()
    expect(itemDoVideo()).toEqual([FRASE_OUTRA_CAMERA, 'pendente'])
    // mesmo com o `obs_camera` conectado (ele mostra a outra câmera)
    await presenca(m, { [SESSAO_OBS]: [presencaDaObs({ estado: 'conectado', telaLigada: null, bateria: null })] })
    expect(itemDoVideo()).toEqual([FRASE_OUTRA_CAMERA, 'pendente'])
    cleanup()

    // a lista muda por fora entre a pintura e o clique: a releitura do clique decide, e nada é gerado
    const n = montar({ dispositivos: [CAMERA_PAREADA, OUTRA_PAREADA, OBS_CAM_PAREADA] })
    await esperar()
    expect(botao('Link da câmera do OBS').disabled).toBe(false)
    n.alterar(OBS_CAM, { cameraId: OUTRA_CAMERA })
    fireEvent.click(botao('Link da câmera do OBS'))
    await esperar()
    expect(n.criarCodigo).not.toHaveBeenCalled()
    expect(screen.queryByLabelText('Link da câmera do OBS')).toBeNull()
    expect(screen.getByText(FRASE_OUTRA_CAMERA, { selector: '.mensagem' })).toBeTruthy()
    cleanup()

    // o `obs_camera` da própria câmera: reaproveitado como antes
    const o = montar({ dispositivos: [CAMERA_PAREADA, OUTRA_PAREADA, OBS_CAM_PAREADA] })
    await esperar()
    fireEvent.click(botao('Link da câmera do OBS'))
    await esperar()
    expect(o.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'obs_camera', rotulo: 'Câmera do OBS', dispositivoId: OBS_CAM, cameraId: null })
    expect((screen.getByLabelText('Link da câmera do OBS') as HTMLInputElement).value).toBe(`${ORIGEM}/obs/camera#${CODIGO}`)
    cleanup()

    // só um `obs_camera` revogado, da outra câmera: não é reaproveitado (reativaria a ligação errada); nasce um novo
    const p = montar({ dispositivos: [CAMERA_PAREADA, OUTRA_PAREADA, { ...OBS_DA_OUTRA, revogadoEm: PAREADO_EM }] })
    await esperar()
    expect(botao('Link da câmera do OBS').disabled).toBe(false)
    fireEvent.click(botao('Link da câmera do OBS'))
    await esperar()
    expect(p.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'obs_camera', rotulo: 'Câmera do OBS', dispositivoId: null, cameraId: CAMERA })
    cleanup()

    // corrida: outro painel criou um `obs_camera` entre a leitura e o pedido → `23505` → a frase defensiva da D2
    const q = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    q.criarCodigo.mockRejectedValueOnce(new ErroDoAoVivo('duplicado'))
    const leituras = q.listarDispositivos.mock.calls.length
    fireEvent.click(botao('Link da câmera do OBS'))
    await esperar()
    expect(screen.getByText(FRASE_DUPLICADA)).toBeTruthy()
    expect(screen.queryByText(TEXTO_DA_ABA_AO_VIVO.naoGerou)).toBeNull()
    expect(screen.queryByLabelText('Link da câmera do OBS')).toBeNull()
    // a lista é relida (a do clique e a recarga depois da recusa)
    expect(q.listarDispositivos.mock.calls.length).toBe(leituras + 2)
    expect(q.reavaliar).not.toHaveBeenCalled()
    // o `duplicado` de outro tipo continua com a frase comum
    q.criarCodigo.mockRejectedValueOnce(new ErroDoAoVivo('duplicado'))
    fireEvent.click(botao('Link do palco (OBS)'))
    await esperar()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.naoGerou)).toBeTruthy()
    expect(screen.queryByText(FRASE_DUPLICADA)).toBeNull()
  })

  test('repareamento-da-obs-camera-avisa-sessao-antiga', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, OBS_CAM_PAREADA] })
    await esperar()
    fireEvent.click(botao('Link da câmera do OBS'))
    await esperar()
    expect(m.criarCodigo.mock.calls[0][0]).toEqual({ tipo: 'obs_camera', rotulo: 'Câmera do OBS', dispositivoId: OBS_CAM, cameraId: null })
    // sem troca de sessão, nada é enviado
    await esperar(INTERVALO_DA_CONSULTA_MS * 2)
    expect(m.enviados()).toEqual([])
    // a Fonte do OBS nova pareou: a sessão antiga é avisada uma vez
    m.parear(OBS_CAM, SESSAO_OBS_NOVA)
    await esperar(INTERVALO_DA_CONSULTA_MS)
    expect(m.enviados()).toEqual([{ evento: 'revogacao', usuario: SESSAO_OBS, remetente: EU }])
    expect(screen.getByText('🎥 Câmera do OBS conectada')).toBeTruthy()
    expect(screen.queryByLabelText('Link da câmera do OBS')).toBeNull()
    await esperar(INTERVALO_DA_CONSULTA_MS * 3)
    expect(m.enviados()).toHaveLength(1)
  })

  test('revogar-camera-avisa', async () => {
    // revogar o `obs_camera` ligado à outra câmera (o que a frase pede): `revogacao` e `dispositivo_mudou`, e o link volta
    const m = montar({ dispositivos: [CAMERA_PAREADA, OUTRA_PAREADA, OBS_DA_OUTRA] })
    await esperar()
    const linha = linhaDe('Câmera do OBS')
    fireEvent.click(within(linha).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(linha).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(m.revogar).toHaveBeenCalledWith(OBS_CAM)
    expect(m.enviados()).toEqual([
      { evento: 'revogacao', usuario: SESSAO_OBS, remetente: EU },
      { evento: 'dispositivo_mudou', dispositivoId: OBS_CAM, remetente: EU },
    ])
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.revogado)).toBeTruthy()
    expect(botao('Link da câmera do OBS').disabled).toBe(false)
    expect(screen.queryByText(FRASE_OUTRA_CAMERA)).toBeNull()
    expect(itemDoVideo()).toEqual(['Gere o link da câmera do OBS', 'pendente'])
    cleanup()

    // o `obs_camera` da outra câmera nunca pareado também pode ser revogado (senão a frase pediria o impossível)
    const n = montar({ dispositivos: [CAMERA_PAREADA, OUTRA_PAREADA, { ...OBS_DA_OUTRA, usuarioAnonimoId: null, pareadoEm: null }] })
    await esperar()
    const nunca = linhaDe('Câmera do OBS')
    expect(within(nunca).getAllByRole('cell')[2].textContent).toBe('Nunca pareado')
    fireEvent.click(within(nunca).getByRole('button', { name: 'Revogar' }))
    fireEvent.click(within(nunca).getByRole('button', { name: 'Confirmar revogação' }))
    await esperar()
    expect(n.revogar).toHaveBeenCalledWith(OBS_CAM)
    expect(n.enviados()).toEqual([{ evento: 'dispositivo_mudou', dispositivoId: OBS_CAM, remetente: EU }])
    cleanup()

    // um nunca pareado da própria câmera continua sem "Revogar" (como na E3)
    montar({ dispositivos: [CAMERA_PAREADA, { ...OBS_CAM_PAREADA, usuarioAnonimoId: null, pareadoEm: null }] })
    await esperar()
    expect(within(linhaDe('Câmera do OBS')).queryByRole('button', { name: 'Revogar' })).toBeNull()
  })
})

describe('aba Ao vivo — textos do vídeo sem a rota da câmera (VER-056, N4)', () => {
  test('a aba não importa o módulo do /camera; as frases divididas moram em textosDoVideo.ts, que não importa nada', async () => {
    const aba = await lerArquivoDoRepositorio('src/app/telas/AbaAoVivo.tsx')
    const textos = await lerArquivoDoRepositorio('src/app/telas/textosDoVideo.ts')
    const camera = await lerArquivoDoRepositorio('src/app/telas/CameraNoAr.tsx')
    expect(aba).not.toMatch(/from '\.\/CameraNoAr'/)
    expect(aba).toMatch(/from '\.\/textosDoVideo'/)
    expect(textos).not.toMatch(/^import /m)
    expect(camera).toMatch(/from '\.\/textosDoVideo'/)
    // as mesmas frases na tela da câmera e no checklist da aba
    expect(TEXTO_DO_CHECKLIST.telaSemTrava).toContain(TEXTO_SEM_TRAVA.iphone)
    expect(TEXTO_DO_CHECKLIST.telaSemTrava).toContain(TEXTO_SEM_TRAVA.android)
    expect(TEXTO_DA_CAMERA.semTrava).toBe(TEXTO_SEM_TRAVA)
    expect(TEXTO_DA_CAMERA.sem_conexao_direta).toBe(FRASE_SEM_CONEXAO_DIRETA)
  })
})

/*
 * E5, Tarefa 7 (PLA-006, D5, D7, D12): na aba, o mesmo interruptor do `/controle` (o `PainelDeComandos`), o seletor
 * "Reconhecer gestos" de cada câmera (`definir_reconhecimento` e depois `dispositivo_mudou` em `estudio`), a situação dos
 * gestos da presença na lista e o item "Gestos" no checklist.
 */
describe('aba Ao vivo — gestos (E5, Tarefa 7; D5, D7, D12)', () => {
  type Gestos = { estado: string; quadrosPorSegundo: number | null; msPorQuadro: number | null }
  const presencaComGestos = (tipo: 'camera' | 'obs_camera', id: string, gestos?: Gestos) => ({ tipo, dispositivoId: id, versao: 'local', obs: null, ...(gestos === undefined ? {} : { gestos }) })
  const gestos = (estado: string): Gestos => ({ estado, quadrosPorSegundo: estado === 'reconhecendo' ? 10 : null, msPorQuadro: estado === 'reconhecendo' ? 42 : null })
  const presenca = async (m: { canal: ReturnType<typeof criarCanalFalso> }, estado: Record<string, unknown[]>) => {
    act(() => m.canal.sincronizarPresenca('estudio', estado))
    await esperar()
  }
  const linhaDe = (rotulo: string) => screen.getByRole('cell', { name: rotulo }).closest('tr') as HTMLElement
  const fraseDosGestos = (rotulo: string) => linhaDe(rotulo).querySelector('.situacao-dos-gestos')?.textContent ?? null
  const seletorDe = (rotulo: string) => within(linhaDe(rotulo)).getByLabelText(TEXTO_DA_ABA_AO_VIVO.reconhecerGestos) as HTMLSelectElement
  const automaticos = () => within(screen.getByRole('list', { name: TEXTO_DO_CHECKLIST.automatico })).getAllByRole('listitem')
  const itemDosGestos = () => {
    const achados = automaticos()
      .map((li) => [li.querySelector('.checklist__texto')?.textContent ?? '', li.getAttribute('data-situacao')] as const)
      .filter(([t]) => t.startsWith('Gestos'))
    expect(achados.length).toBeLessThanOrEqual(1)
    return achados[0] ?? null
  }
  const estadoDoPalco = (m: { canal: ReturnType<typeof criarCanalFalso> }, gestosLigados: boolean) =>
    act(() =>
      m.canal.entregar(`episodio:${EP_A}:estado`, 'estado', { episodioId: EP_A, modo: 'teste', cenaObs: null, avisoId: null, avisoAte: null, ultimo: null, obs: OBS_OK, gestosLigados, versao: 'local', remetente: SESSAO_PALCO }),
    )

  test('interruptor-na-aba', async () => {
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    const comandos = secao('Comandos')
    const interruptor = () => within(comandos).getByRole('switch', { name: TEXTO_DOS_GESTOS.interruptor }) as HTMLButtonElement
    expect(interruptor().disabled).toBe(true) // sem estado no ar
    estadoDoPalco(m, false)
    await esperar()
    expect(interruptor().getAttribute('aria-checked')).toBe('false')
    fireEvent.click(interruptor())
    await esperar()
    expect(m.dispositivos.definirGestosLigados).toHaveBeenCalledWith(EP_A, true)
    expect(within(comandos).getByText(TEXTO_DOS_GESTOS.mudando)).toBeTruthy()
    estadoDoPalco(m, true)
    await esperar()
    expect(interruptor().getAttribute('aria-checked')).toBe('true')
    expect(within(comandos).queryByText(TEXTO_DOS_GESTOS.mudando)).toBeNull()
    // o mesmo componente do `/controle`: a pílula com a classe de 44 px
    expect(interruptor().classList.contains('botao-grande')).toBe(true)
    // durante uma ação no episódio (do clique até a nova consulta), o interruptor fica desabilitado como os comandos
    let responder: () => void = () => {}
    m.definirModoTeste.mockImplementationOnce(() => new Promise<void>((ok) => (responder = ok)))
    fireEvent.click(botao('Sair do modo teste'))
    await esperar()
    expect(interruptor().disabled).toBe(true)
    responder()
    await esperar()
  })

  test('interruptor-na-aba-desliga-sem-canal', async () => {
    // VER-064 (revisão, I1): a mesma regra do `/controle`; a aba passa `podeDesligarGestos` só fora da ação no episódio
    const m = montarEpisodio({ teste: EP_A })
    await esperar()
    const comandos = secao('Comandos')
    const interruptor = () => within(comandos).getByRole('switch', { name: TEXTO_DOS_GESTOS.interruptor }) as HTMLButtonElement
    estadoDoPalco(m, true)
    act(() => m.canal.definirEstado(`episodio:${EP_A}:controle`, 'reconectando'))
    await esperar()
    expect(within(comandos).getByRole('button', { name: '✂️ CLIPE' })).toHaveProperty('disabled', true)
    expect(interruptor().disabled).toBe(false)
    fireEvent.click(interruptor())
    await esperar()
    expect(m.dispositivos.definirGestosLigados).toHaveBeenCalledWith(EP_A, false)
    // desligados e ainda sem canal: ligar fica desabilitado
    estadoDoPalco(m, false)
    await esperar()
    expect(interruptor().getAttribute('aria-checked')).toBe('false')
    expect(interruptor().disabled).toBe(true)
    fireEvent.click(interruptor())
    await esperar()
    expect(m.dispositivos.definirGestosLigados).toHaveBeenCalledTimes(1)
  })

  test('onde-reconhecer', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    const seletor = seletorDe('Celular de gravação')
    expect(seletor.value).toBe('celular')
    expect(Array.from(seletor.options, (o) => [o.value, o.textContent])).toEqual([
      ['celular', 'no celular'],
      ['computador', 'no computador'],
    ])
    // só a câmera escolhe onde reconhecer (o `reconhecer_no` só existe nela)
    expect(within(linhaDe('PC do estúdio')).queryByLabelText(TEXTO_DA_ABA_AO_VIVO.reconhecerGestos)).toBeNull()
    expect(within(linhaDe('Câmera do OBS')).queryByLabelText(TEXTO_DA_ABA_AO_VIVO.reconhecerGestos)).toBeNull()
    // o alvo de toque de 44 px (revisão, N4): a classe própria, sem mexer nos outros `.tabela select`
    expect(seletor.closest('label')?.classList.contains('reconhecer-gestos')).toBe(true)
    const css = await lerArquivoDoRepositorio('src/shared/styles/base.css')
    expect(css).toMatch(/\.reconhecer-gestos select \{[^}]*min-height: 44px;/)
    // primeiro o banco, depois o aviso em `estudio` (a câmera e o `obs_camera` releem a situação)
    let avisosAntesDaFuncao = -1
    m.definirReconhecimento.mockImplementationOnce(async (id, local) => {
      avisosAntesDaFuncao = m.enviados().filter((e) => e.evento === 'dispositivo_mudou').length
      m.alterar(id, { reconhecerNo: local })
    })
    const leituras = m.listarDispositivos.mock.calls.length
    fireEvent.change(seletor, { target: { value: 'computador' } })
    await esperar()
    expect(m.definirReconhecimento).toHaveBeenCalledWith(CAMERA, 'computador')
    expect(avisosAntesDaFuncao).toBe(0)
    expect(m.enviados()).toEqual([{ evento: 'dispositivo_mudou', dispositivoId: CAMERA, remetente: EU }])
    // a lista é relida: o seletor mostra o que o banco gravou
    expect(m.listarDispositivos.mock.calls.length).toBeGreaterThan(leituras)
    expect(seletorDe('Celular de gravação').value).toBe('computador')
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.reconhecimentoMudou)).toBeTruthy()
    // erro: frase fixa, nenhum aviso, o seletor volta ao que o banco tem
    m.definirReconhecimento.mockRejectedValueOnce(new ErroDoAoVivo('rede'))
    fireEvent.change(seletorDe('Celular de gravação'), { target: { value: 'celular' } })
    await esperar()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.naoMudouReconhecimento)).toBeTruthy()
    expect(m.enviados().filter((e) => e.evento === 'dispositivo_mudou')).toHaveLength(1)
    expect(seletorDe('Celular de gravação').value).toBe('computador')
    expect(m.reavaliar).not.toHaveBeenCalled()
    // acesso negado: a mesma frase e a guarda confere de novo
    m.definirReconhecimento.mockRejectedValueOnce(new ErroDoAoVivo('negado'))
    fireEvent.change(seletorDe('Celular de gravação'), { target: { value: 'celular' } })
    await esperar()
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.naoMudouReconhecimento)).toBeTruthy()
    expect(m.reavaliar).toHaveBeenCalledTimes(1)
    // sem canal: vale no banco, e a aba diz que o aviso não saiu
    cleanup()
    const n = montar({ dispositivos: [CAMERA_PAREADA], semCanal: true })
    await esperar()
    fireEvent.change(seletorDe('Celular de gravação'), { target: { value: 'computador' } })
    await esperar()
    expect(n.definirReconhecimento).toHaveBeenCalledWith(CAMERA, 'computador')
    expect(screen.getByText(TEXTO_DA_ABA_AO_VIVO.reconhecimentoSemAviso)).toBeTruthy()
  })

  test('onde-reconhecer-so-camera-nao-revogada', async () => {
    // revisão, N3: a câmera revogada não escolhe onde reconhecer (o banco também recusa; a linha fica só para o histórico)
    const m = montar({ dispositivos: [{ ...CAMERA_PAREADA, revogadoEm: PAREADO_EM }, OBS_CAM_PAREADA] })
    await esperar()
    expect(within(linhaDe('Celular de gravação')).queryByLabelText(TEXTO_DA_ABA_AO_VIVO.reconhecerGestos)).toBeNull()
    expect(screen.queryByLabelText(TEXTO_DA_ABA_AO_VIVO.reconhecerGestos)).toBeNull()
    // revogada por outro painel depois de aberta a aba: o seletor sai na releitura do `dispositivo_mudou`
    cleanup()
    const n = montar({ dispositivos: [CAMERA_PAREADA] })
    await esperar()
    expect(seletorDe('Celular de gravação')).toBeTruthy()
    n.alterar(CAMERA, { revogadoEm: PAREADO_EM })
    act(() => n.canal.entregar('estudio', 'dispositivo_mudou', { dispositivoId: CAMERA, remetente: 'a1b2c3d4-0000-4000-8000-000000000002' }))
    await esperar()
    expect(within(linhaDe('Celular de gravação')).getAllByRole('cell')[2].textContent).toBe('Revogado')
    expect(within(linhaDe('Celular de gravação')).queryByLabelText(TEXTO_DA_ABA_AO_VIVO.reconhecerGestos)).toBeNull()
    expect(m.definirReconhecimento).not.toHaveBeenCalled()
    expect(n.definirReconhecimento).not.toHaveBeenCalled()
  })

  test('situacao-dos-gestos-na-lista', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    // sem `gestos` na presença: nenhuma frase
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA)] })
    expect(fraseDosGestos('Celular de gravação')).toBeNull()
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('reconhecendo'))] })
    // reconhecendo leva os números da presença (VER-067, I4: mudança da D12)
    expect(fraseDosGestos('Celular de gravação')).toBe('Gestos: reconhecendo · 10 quadros/s · 42 ms por quadro')
    // `lento` e `sem_suporte` no celular: com a sugestão de reconhecer no computador
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('lento'))] })
    expect(fraseDosGestos('Celular de gravação')).toBe('Gestos: lento neste aparelho · reconheça no computador')
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('sem_suporte'))] })
    expect(fraseDosGestos('Celular de gravação')).toBe('Gestos: sem suporte neste aparelho · reconheça no computador')
    // cada situação tem a sua frase fixa; nada vem da presença
    for (const [estado, frase] of Object.entries({
      desligados: 'desligados',
      outro_aparelho: 'no outro aparelho',
      aguardando_video: 'aguardando o vídeo',
      carregando: 'carregando o reconhecedor',
      falhou: 'o reconhecedor falhou',
    })) {
      await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos(estado))] })
      expect(fraseDosGestos('Celular de gravação')).toBe(`Gestos: ${frase}`)
      expect(TEXTO_DA_SITUACAO_DOS_GESTOS[estado as keyof typeof TEXTO_DA_SITUACAO_DOS_GESTOS]).toBe(frase)
    }
    // o `obs_camera` (o computador) também mostra a sua; a sugestão é só para o celular
    await presenca(m, { [SESSAO_OBS]: [presencaComGestos('obs_camera', OBS_CAM, gestos('lento'))] })
    expect(fraseDosGestos('Câmera do OBS')).toBe('Gestos: lento neste aparelho')
    expect(fraseDosGestos('Celular de gravação')).toBeNull() // a câmera saiu da presença
    // presença inválida (estado fora da lista, números negativos) é descartada inteira: desconectado, sem frase
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, { estado: '<b>x</b>', quadrosPorSegundo: null, msPorQuadro: null })] })
    expect(fraseDosGestos('Celular de gravação')).toBeNull()
    expect(document.body.innerHTML).not.toContain('<b>x</b>')
    // o palco não reconhece: nenhuma frase mesmo com `gestos` declarado por outro tipo
    await presenca(m, { [SESSAO_PALCO]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs: null }] })
    expect(fraseDosGestos('PC do estúdio')).toBeNull()
  })

  // revisão final da E5 (VER-067, I4): o passo 6 do responsável lê os números na aba
  test('aba-mostra-ms-por-quadro: reconhecendo mostra quadros/s e ms por quadro da presença, arredondados', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, { estado: 'reconhecendo', quadrosPorSegundo: 5, msPorQuadro: 354 })] })
    expect(fraseDosGestos('Celular de gravação')).toBe('Gestos: reconhecendo · 5 quadros/s · 354 ms por quadro')
    // números quebrados chegam arredondados; ms ainda sem medida (null) → sem o número
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, { estado: 'reconhecendo', quadrosPorSegundo: 9.6, msPorQuadro: null })] })
    expect(fraseDosGestos('Celular de gravação')).toBe('Gestos: reconhecendo · 10 quadros/s')
    // o computador também (o `obs_camera` que reconhece)
    await presenca(m, { [SESSAO_OBS]: [presencaComGestos('obs_camera', OBS_CAM, { estado: 'reconhecendo', quadrosPorSegundo: 10, msPorQuadro: 61.4 })] })
    expect(fraseDosGestos('Câmera do OBS')).toBe('Gestos: reconhecendo · 10 quadros/s · 61 ms por quadro')
    // fora de `reconhecendo`, nenhum número, mesmo que a presença traga
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, { estado: 'lento', quadrosPorSegundo: 5, msPorQuadro: 450 })] })
    expect(fraseDosGestos('Celular de gravação')).toBe('Gestos: lento neste aparelho · reconheça no computador')
    // o checklist continua só com a frase (pronto só reconhecendo; falhou nunca é pronto)
    expect(itemDosGestosPuro(true, 'camera', { estado: 'reconhecendo', quadrosPorSegundo: 5, msPorQuadro: 354 })).toEqual({ texto: 'Gestos ligados: reconhecendo', situacao: 'pronto' })
    expect(itemDosGestosPuro(true, 'camera', { estado: 'falhou', quadrosPorSegundo: null, msPorQuadro: null }).situacao).toBe('pendente')
  })

  test('numeros-fora-da-forma-nao-aparecem: negativo, infinito, texto ou HTML descartam a presença inteira; nada vira HTML', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    for (const [q, ms] of [
      [10, -1],
      [-5, 40],
      [10, Number.POSITIVE_INFINITY],
      [Number.NaN, 40],
      [10, '<img src=x onerror=alert(1)>'],
      ['<b>10</b>', 40],
    ] as const) {
      await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, { estado: 'reconhecendo', quadrosPorSegundo: q as number, msPorQuadro: ms as number })] })
      expect(fraseDosGestos('Celular de gravação')).toBeNull()
    }
    expect(document.body.innerHTML).not.toContain('<img')
    expect(document.body.innerHTML).not.toContain('<b>10')
    expect(document.querySelector('.situacao-dos-gestos img, .situacao-dos-gestos b')).toBeNull()
    // a função pura também só mostra números finitos e não negativos (defesa em profundidade)
    expect(linhaDosGestos('camera', { estado: 'reconhecendo', quadrosPorSegundo: -1, msPorQuadro: Number.NaN })).toBe('Gestos: reconhecendo')
    expect(linhaDosGestos('camera', { estado: 'reconhecendo', quadrosPorSegundo: 5, msPorQuadro: 354.4 })).toBe('Gestos: reconhecendo · 5 quadros/s · 354 ms por quadro')
  })

  test('checklist-gestos', async () => {
    const m = montarEpisodio({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA] })
    await esperar()
    // sem episódio: nenhum item de gestos (o interruptor é do episódio)
    expect(itemDosGestos()).toBeNull()
    fireEvent.change(seletor(), { target: { value: EP_A } })
    fireEvent.click(botao('Usar no modo teste'))
    await esperar()
    // com episódio e sem estado no ar: desconhecido
    expect(itemDosGestos()).toEqual([TEXTO_DO_CHECKLIST.gestosDesconhecidos, 'pendente'])
    // desligados: uma escolha, não uma pendência
    estadoDoPalco(m, false)
    await esperar()
    expect(itemDosGestos()).toEqual([TEXTO_DO_CHECKLIST.gestosDesligados, 'pronto'])
    // ligados, o celular (padrão) reconhecendo
    estadoDoPalco(m, true)
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('reconhecendo'))] })
    expect(itemDosGestos()).toEqual(['Gestos ligados: reconhecendo', 'pronto'])
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('lento'))] })
    expect(itemDosGestos()).toEqual(['Gestos ligados: lento neste aparelho · reconheça no computador', 'pendente'])
    // o aparelho que reconhece fora da presença, ou sem a situação dos gestos
    await presenca(m, {})
    expect(itemDosGestos()).toEqual([TEXTO_DO_CHECKLIST.gestosSemAparelho, 'pendente'])
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA)] })
    expect(itemDosGestos()).toEqual([TEXTO_DO_CHECKLIST.gestosSemSituacao, 'pendente'])
    // no computador: vale a situação do `obs_camera` desta câmera, não a do celular
    m.dispositivos.alterar(CAMERA, { reconhecerNo: 'computador' })
    act(() => m.canal.entregar('estudio', 'dispositivo_mudou', { dispositivoId: CAMERA, remetente: OUTRA_SESSAO_DE_MEMBRO }))
    await esperar()
    await presenca(m, {
      [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('outro_aparelho'))],
      [SESSAO_OBS]: [presencaComGestos('obs_camera', OBS_CAM, gestos('reconhecendo'))],
    })
    expect(itemDosGestos()).toEqual(['Gestos ligados: reconhecendo', 'pronto'])
    await presenca(m, { [SESSAO_ANTIGA]: [presencaComGestos('camera', CAMERA, gestos('reconhecendo'))] })
    expect(itemDosGestos()).toEqual([TEXTO_DO_CHECKLIST.gestosSemAparelho, 'pendente'])
  })
})

const OUTRA_SESSAO_DE_MEMBRO = 'a1b2c3d4-0000-4000-8000-0000000000ee'

const entradaDoRegistro = (n: number, titulo: string): EntradaDoRegistro => ({
  id: `aa000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`,
  criadoEm: `2026-11-27T11:00:0${n}.000000+00:00`,
  origem: 'toque',
  acao: 'proximo_aviso',
  teste: true,
  cena: null,
  som: null,
  aviso: { id: `ab000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`, titulo },
  autor: { tipo: 'membro', nome: 'Ana' },
})

/** Espera a condição (VER-068): uma volta de promessas e 1 ms do relógio falso por vez, com teto. */
async function ateQue(condicao: () => boolean) {
  for (let i = 0; !condicao(); i++) {
    if (i > 500) throw new Error('a condição não chegou')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
  }
}

describe('aba Ao vivo — registro de ações (PLA-007, Tarefa 5; D6)', () => {
  test('registro-na-aba', async () => {
    const r = criarRegistroFalso()
    r.responder({ entradas: [entradaDoRegistro(1, 'Aviso de A')], cursor: null, cheia: false })
    const m = montarEpisodio({ teste: EP_A, registro: r.leitor })
    const registro = () => screen.getByRole('region', { name: TEXTO_DO_REGISTRO.titulo })
    await ateQue(() => screen.queryByText('aviso no ar: Aviso de A') !== null)
    // abaixo dos comandos, com o episódio ativo, e anunciando as linhas novas
    expect(secao('Comandos').compareDocumentPosition(registro()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(r.chamadas).toEqual([{ episodioId: EP_A, cursor: null }])
    expect(within(registro()).getByRole('list').getAttribute('aria-live')).toBe('polite')
    // o estado no ar com `ok` (pelo `:estado` do episódio) relê depois de ESPERA_DO_REGISTRO_MS
    const ok = { comandoId: 'c1000000-0000-4000-8000-000000000001', acao: 'clipe', resultado: 'ok', motivo: null, origem: 'toque', gesto: null }
    const estadoNoAr = { episodioId: EP_A, modo: 'teste', cenaObs: null, avisoId: null, avisoAte: null, ultimo: ok, obs: OBS_OK, gestosLigados: false, versao: 'local', remetente: SESSAO_PALCO }
    act(() => m.canal.entregar(`episodio:${EP_A}:estado`, 'estado', estadoNoAr))
    await ateQue(() => (within(secao('Comandos')).getByRole('region', { name: 'Estado' }).textContent ?? '').includes('Clipe ✓'))
    expect(r.chamadas).toHaveLength(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ESPERA_DO_REGISTRO_MS - 1)
    })
    expect(r.chamadas).toHaveLength(1)
    await ateQue(() => r.chamadas.length === 2)
    expect(r.chamadas[1]).toEqual({ episodioId: EP_A, cursor: null })
    // troca de episódio → lista nova, lida com o episódio novo
    r.responder({ entradas: [entradaDoRegistro(2, 'Aviso de B')], cursor: null, cheia: false })
    fireEvent.click(botao('Sair do modo teste'))
    await ateQue(() => screen.queryByRole('region', { name: TEXTO_DO_REGISTRO.titulo }) === null)
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Usar no modo teste'))
    await ateQue(() => screen.queryByText('aviso no ar: Aviso de B') !== null)
    expect(r.chamadas.at(-1)).toEqual({ episodioId: EP_B, cursor: null })
    expect(screen.queryByText('aviso no ar: Aviso de A')).toBeNull()
  })
})

/*
 * E6, Tarefa 6 (PLA-007, D7, D8, D9, D11, D15): o checklist completo, a versão, a sonda do projeto, o resumo do ensaio e um
 * aviso por vez. A versão desta página é `local` (o `vi.mock` de `../versao` no fim do arquivo, sem depender do ambiente).
 * Esperas por condição (`ateQue`) ou pelo relógio falso até o instante exato (`ate`), nunca por voltas fixas (VER-068).
 */
describe('aba Ao vivo — checklist completo, versão e resumo (PLA-007, Tarefa 6)', () => {
  const OBS_PRONTO: SituacaoDoObs = { ...OBS_OK, cenasAusentes: 0 }
  const checklist = () => secao('Checklist')
  const caixas = () => within(checklist()).getAllByRole('checkbox') as HTMLInputElement[]
  const resumoNoTopo = () => checklist().querySelector('.checklist__resumo')?.textContent ?? null
  const automaticos = () => within(screen.getByRole('list', { name: TEXTO_DO_CHECKLIST.automatico })).getAllByRole('listitem')
  const itens = () => automaticos().map((li) => [li.querySelector('.checklist__texto')?.textContent ?? '', li.getAttribute('data-situacao')] as const)
  const itemQueComeca = (inicio: string) => {
    const achados = itens().filter(([t]) => t.startsWith(inicio))
    expect(achados).toHaveLength(1)
    return achados[0]
  }
  const itemDoProjeto = () => itens().find(([t]) => t === TEXTO_DO_CHECKLIST_NOVO.projeto || t === TEXTO_DO_CHECKLIST_NOVO.projetoSemResposta)
  const linhaDe = (rotulo: string) => screen.getByRole('cell', { name: rotulo }).closest('tr') as HTMLElement
  const presencaPronta = (o: { versao?: string; bateria?: number | null; cenasAusentes?: number | null } = {}) => ({
    [SESSAO_PALCO]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs: { ...OBS_PRONTO, cenasAusentes: o.cenasAusentes === undefined ? 0 : o.cenasAusentes } }],
    [SESSAO_ANTIGA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: o.versao ?? 'local', obs: null, video: { estado: 'conectado', telaLigada: 'travada', bateria: o.bateria === undefined ? 0.5 : o.bateria } }],
    [SESSAO_OBS]: [{ tipo: 'obs_camera', dispositivoId: OBS_CAM, versao: 'local', obs: null, video: { estado: 'conectado', telaLigada: null, bateria: null } }],
  })
  const presencaNa = (m: { canal: ReturnType<typeof criarCanalFalso> }, estado: Record<string, unknown[]>) => act(() => m.canal.sincronizarPresenca('estudio', estado))
  const TODOS = [CAMERA_PAREADA, PALCO_PAREADO, OBS_CAM_PAREADA]
  /** Anda o relógio falso até `inicio + ms` (o instante exato), com as promessas resolvidas entre os agendamentos. */
  const ate = async (inicio: number, ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.max(0, inicio + ms - Date.now()))
    })
  }
  const marcarTodos = (quantos = 4) => {
    for (const c of caixas().slice(0, quantos)) if (!c.checked) fireEvent.click(c)
  }

  test('itens-fixos-marcaveis: 4 checkbox com label; marcar não chama serviço nenhum; trocar de episódio zera', async () => {
    const m = montarEpisodio({ teste: EP_A })
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
    expect(caixas()).toHaveLength(4)
    TEXTO_DO_CHECKLIST.itensFixos.forEach((t, i) => {
      // o texto é o `label` da marcação (o nome acessível) e o alvo do toque é o `label` inteiro
      expect(screen.getByRole('checkbox', { name: t })).toBe(caixas()[i])
      expect(caixas()[i].closest('label')?.classList.contains('checklist__marcacao')).toBe(true)
      expect(caixas()[i].checked).toBe(false)
    })
    const contagem = () => [m.episodioAtivo.mock.calls.length, m.listarEpisodios.mock.calls.length, m.dispositivos.listarDispositivos.mock.calls.length, m.canal.enviados('estudio').length]
    const antes = contagem()
    fireEvent.click(caixas()[0])
    fireEvent.click(caixas()[2])
    expect(caixas().map((c) => c.checked)).toEqual([true, false, true, false])
    fireEvent.click(caixas()[2])
    expect(caixas().map((c) => c.checked)).toEqual([true, false, false, false])
    expect(contagem()).toEqual(antes)
    // trocar de episódio (sair do teste e entrar em B) zera; voltar a A também não traz as de antes
    fireEvent.click(botao('Sair do modo teste'))
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) === null)
    expect(caixas().every((c) => !c.checked)).toBe(true)
    fireEvent.click(caixas()[1])
    fireEvent.change(seletor(), { target: { value: EP_A } })
    fireEvent.click(botao('Usar no modo teste'))
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
    expect(caixas().every((c) => !c.checked)).toBe(true)
  })

  test('checklist-pronto-so-com-marcacoes: tudo automático pronto e 3 de 4 → "1 pendência"; 4 de 4 → "Tudo pronto"', async () => {
    const m = montar({ dispositivos: TODOS })
    await ateQue(() => screen.queryByRole('cell', { name: 'PC do estúdio' }) !== null)
    presencaNa(m, presencaPronta())
    await ateQue(() => itens().every(([, s]) => s === 'pronto'))
    expect(resumoNoTopo()).toBe('4 pendências')
    marcarTodos(3)
    expect(resumoNoTopo()).toBe('1 pendência')
    expect(screen.queryByText('Tudo pronto')).toBeNull()
    marcarTodos(4)
    expect(resumoNoTopo()).toBe('Tudo pronto')
    // um automático pendente (a bateria baixa) tira o "Tudo pronto" mesmo com as 4 marcações
    presencaNa(m, presencaPronta({ bateria: 0.1 }))
    await ateQue(() => resumoNoTopo() !== 'Tudo pronto')
    expect(resumoNoTopo()).toBe('1 pendência')
    // o resumo fica no topo do checklist, antes das marcações
    const resumo = checklist().querySelector('.checklist__resumo') as HTMLElement
    expect(resumo.compareDocumentPosition(caixas()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  test('checklist-itens-novos: cenas ausentes, versão diferente, bateria baixa e projeto sem resposta → pendentes', async () => {
    const inicio = Date.now()
    const m = montar({ dispositivos: TODOS })
    await ateQue(() => screen.queryByRole('cell', { name: 'PC do estúdio' }) !== null)
    presencaNa(m, presencaPronta({ cenasAusentes: 2, versao: 'abc1234', bateria: 0.1 }))
    await ateQue(() => itens().some(([t]) => t.startsWith('2 cenas')))
    expect(itemQueComeca('2 cenas cadastradas não existem no OBS')).toEqual([TEXTO_DO_CHECKLIST_NOVO.cenasAusentes(2), 'pendente'])
    expect(itemQueComeca('1 aparelho está em outra versão do app')).toEqual(['1 aparelho está em outra versão do app: recarregue-o.', 'pendente'])
    expect(within(linhaDe('Celular de gravação')).getByText(TEXTO_DO_CHECKLIST_COMPLETO.versaoDaLinha)).toBeTruthy()
    expect(within(linhaDe('PC do estúdio')).queryByText(TEXTO_DO_CHECKLIST_COMPLETO.versaoDaLinha)).toBeNull()
    expect(TEXTO_DO_CHECKLIST_COMPLETO.versaoDaLinha).toBe('versão diferente do painel: recarregue esta página')
    expect(itemQueComeca('Bateria do celular de gravação')).toEqual([TEXTO_DO_CHECKLIST_NOVO.bateriaBaixa(10), 'pendente'])
    // cenas desconhecidas (null) e palco fora também são pendentes; bateria que o navegador não informa é pronta
    presencaNa(m, presencaPronta({ cenasAusentes: null, bateria: null }))
    await ateQue(() => itens().some(([t]) => t === TEXTO_DO_CHECKLIST_NOVO.cenasDesconhecidas))
    expect(itemQueComeca('Cenas no OBS')).toEqual([TEXTO_DO_CHECKLIST_NOVO.cenasDesconhecidas, 'pendente'])
    expect(itemQueComeca('Bateria do celular de gravação')).toEqual([TEXTO_DO_CHECKLIST_NOVO.bateriaSemInformacao, 'pronto'])
    expect(itemQueComeca('Todos os aparelhos')).toEqual([TEXTO_DO_CHECKLIST_NOVO.versao, 'pronto'])
    presencaNa(m, {})
    await ateQue(() => itens().some(([t]) => t === TEXTO_DO_CHECKLIST_NOVO.cenasSemPalco))
    expect(itemQueComeca('Bateria do celular de gravação')).toEqual([TEXTO_DO_CHECKLIST_NOVO.bateriaSemCelular, 'pendente'])
    // projeto: pronto com a consulta da abertura; a consulta e as sondas falhando → pendente no tique depois de 30 s
    expect(itemDoProjeto()).toEqual([TEXTO_DO_CHECKLIST_NOVO.projeto, 'pronto'])
    m.repo.episodioAtivo = vi.fn(async () => {
      throw new ErroDoAoVivo('rede')
    })
    await ate(inicio, FRESCOR_DO_PROJETO_MS)
    expect(itemDoProjeto()).toEqual([TEXTO_DO_CHECKLIST_NOVO.projeto, 'pronto'])
    await ate(inicio, FRESCOR_DO_PROJETO_MS + TIQUE_DO_CHECKLIST_MS + 1000)
    expect(itemDoProjeto()).toEqual([TEXTO_DO_CHECKLIST_NOVO.projetoSemResposta, 'pendente'])
  })

  test('projeto-se-mantem-pronto: as sondas mantêm o item; falhando, pendente no tique seguinte a 30 s; "Conferir agora" e o registro renovam', async () => {
    const r = criarRegistroFalso()
    const inicio = Date.now()
    const m = montarEpisodio({ teste: EP_A, registro: r.leitor })
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
    expect(itemDoProjeto()).toEqual([TEXTO_DO_CHECKLIST_NOVO.projeto, 'pronto'])
    // 5 min de relógio falso com a aba visível: as sondas a cada 20 s respondem e o item não sai de pronto em nenhum tique
    for (let t = TIQUE_DO_CHECKLIST_MS; t <= 300_000; t += TIQUE_DO_CHECKLIST_MS) {
      await ate(inicio, t)
      expect(itemDoProjeto()?.[1]).toBe('pronto')
    }
    expect(CONSULTA_DO_PROJETO_MS).toBe(20_000)
    // daqui em diante as sondas falham: a última resposta foi a de 300 s; aos 330 s ainda vale, no tique de 335 s não
    m.episodioAtivo.mockImplementation(async () => {
      throw new ErroDoAoVivo('rede')
    })
    await ate(inicio, 330_000)
    expect(itemDoProjeto()?.[1]).toBe('pronto')
    await ate(inicio, 335_000 - 1)
    expect(itemDoProjeto()?.[1]).toBe('pronto')
    await ate(inicio, 335_000)
    expect(itemDoProjeto()).toEqual([TEXTO_DO_CHECKLIST_NOVO.projetoSemResposta, 'pendente'])
    // "Conferir agora": a mesma sonda, na hora (uma chamada); o segundo clique com ela pendente não chama de novo
    let responder: (v: null) => void = () => {}
    m.episodioAtivo.mockImplementation(() => new Promise((ok) => (responder = ok)))
    const antes = m.episodioAtivo.mock.calls.length
    fireEvent.click(botao(TEXTO_DO_CHECKLIST_COMPLETO.conferirAgora))
    fireEvent.click(botao(TEXTO_DO_CHECKLIST_COMPLETO.conferirAgora))
    expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
    await ate(inicio, 345_000) // a sonda periódica de 340 s reaproveita a pendente
    expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
    expect(itemDoProjeto()?.[1]).toBe('pendente')
    act(() => responder(null))
    await ateQue(() => itemDoProjeto()?.[1] === 'pronto')
    // a leitura do registro com sucesso também renova (o `aoResponder` ligado ao `marcarResposta`)
    m.episodioAtivo.mockImplementation(async () => {
      throw new ErroDoAoVivo('rede')
    })
    await ate(inicio, 400_000)
    expect(itemDoProjeto()?.[1]).toBe('pendente')
    const leituras = r.chamadas.length
    fireEvent.click(within(screen.getByRole('region', { name: TEXTO_DO_REGISTRO.titulo })).getByRole('button', { name: TEXTO_DO_REGISTRO.atualizar }))
    await ateQue(() => itemDoProjeto()?.[1] === 'pronto')
    expect(r.chamadas.length).toBe(leituras + 1)
  })

  test('sonda-so-le-o-episodio: em 5 min, episodioAtivo() a cada 20 s e nenhuma lista lida de novo; uma sonda por vez', async () => {
    const inicio = Date.now()
    const m = montarEpisodio({ teste: EP_A })
    const cenas = vi.spyOn(m.preparacao.cenas, 'listar')
    const sons = vi.spyOn(m.preparacao.sons, 'listar')
    const avisos = vi.spyOn(m.preparacao.episodios, 'listarAvisos')
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
    const listas = () => [m.listarEpisodios.mock.calls.length, cenas.mock.calls.length, sons.mock.calls.length, avisos.mock.calls.length]
    const listasAntes = listas()
    const base = m.episodioAtivo.mock.calls.length
    const botaoDoSom = within(secao('Comandos')).getByRole('button', { name: '👏 aplauso' })
    for (let n = 1; n <= 15; n++) {
      await ate(inicio, n * CONSULTA_DO_PROJETO_MS - 1)
      expect(m.episodioAtivo.mock.calls.length).toBe(base + n - 1)
      await ate(inicio, n * CONSULTA_DO_PROJETO_MS)
      expect(m.episodioAtivo.mock.calls.length).toBe(base + n)
    }
    expect(listas()).toEqual(listasAntes)
    // os comandos mostrados continuam os mesmos (nenhuma carga nova)
    expect(within(secao('Comandos')).getByRole('button', { name: '👏 aplauso' })).toBe(botaoDoSom)
    // uma sonda por vez: com a anterior pendurada, nenhuma outra sai
    m.episodioAtivo.mockImplementation(() => new Promise(() => {}))
    await ate(inicio, 320_000)
    expect(m.episodioAtivo.mock.calls.length).toBe(base + 16)
    await ate(inicio, 620_000)
    expect(m.episodioAtivo.mock.calls.length).toBe(base + 16)
    expect(listas()).toEqual(listasAntes)
  })

  test('sonda-so-le-o-episodio: no hook, a carga (episódio e listas) continua o mesmo objeto depois das sondas', async () => {
    const b = bancoDeTeste({ teste: EP_A })
    const canal = criarCanalFalso()
    const vistos: AoVivo[] = []
    function ComSonda() {
      const canais = canal.canais(EU)
      vistos.push(useAoVivo({ repo: b.repo, preparacao: b.preparacao, canais, usuario: USUARIO, papel: 'equipe', reavaliar: () => {}, aoVoltarAVer: SEM_VOLTA, sondarProjeto: true }))
      return null
    }
    const inicio = Date.now()
    render(<ComSonda />)
    await ateQue(() => vistos.at(-1)?.episodio?.id === EP_A && vistos.at(-1)?.ultimaRespostaEm !== null)
    const { listas, episodio } = vistos.at(-1) as AoVivo
    const base = b.episodioAtivo.mock.calls.length
    await ate(inicio, 3 * CONSULTA_DO_PROJETO_MS)
    expect(b.episodioAtivo.mock.calls.length).toBe(base + 3)
    const depois = vistos.at(-1) as AoVivo
    expect(depois.listas).toBe(listas)
    expect(depois.episodio).toBe(episodio)
    expect(depois.ultimaRespostaEm).toBe(inicio + 3 * CONSULTA_DO_PROJETO_MS)
  })

  test('sonda-falha-nao-reavalia: sondas rejeitadas não chamam reavaliar(), nem o recuo, nem a consultar()', async () => {
    const inicio = Date.now()
    const m = montarEpisodio({ teste: EP_A })
    const cenas = vi.spyOn(m.preparacao.cenas, 'listar')
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
    const base = m.episodioAtivo.mock.calls.length
    const cenasAntes = cenas.mock.calls.length
    m.episodioAtivo.mockImplementation(async () => {
      throw new ErroDoAoVivo('negado')
    })
    await ate(inicio, 300_000)
    // só as 15 sondas: nenhuma nova tentativa de 5 s, 10 s… (o recuo da consultar) e nenhuma releitura das listas
    expect(m.episodioAtivo.mock.calls.length).toBe(base + 15)
    expect(cenas.mock.calls.length).toBe(cenasAntes)
    expect(m.reavaliar).not.toHaveBeenCalled()
    expect(screen.queryByText(TEXTO_DO_EPISODIO.falhaAoCarregar)).toBeNull()
    // os comandos continuam habilitados (a sonda não mexe na carga nem no `podeComandar`)
    expect((within(secao('Comandos')).getByRole('button', { name: '✂️ CLIPE' }) as HTMLButtonElement).disabled).toBe(false)
  })

  test('sonda-parada-escondida: página escondida → nenhuma sonda; de volta → recomeça; desmontar → nada agendado', async () => {
    const visibilidade = (estado: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', { value: estado, configurable: true })
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    const inicio = Date.now()
    const m = montarEpisodio({ teste: EP_A })
    try {
      await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
      const base = m.episodioAtivo.mock.calls.length
      visibilidade('hidden')
      await ate(inicio, 300_000)
      expect(m.episodioAtivo.mock.calls.length).toBe(base)
      visibilidade('visible')
      const volta = Date.now()
      await ate(volta, CONSULTA_DO_PROJETO_MS - 1)
      expect(m.episodioAtivo.mock.calls.length).toBe(base)
      await ate(volta, CONSULTA_DO_PROJETO_MS)
      expect(m.episodioAtivo.mock.calls.length).toBe(base + 1)
      // desmontar: nenhum agendamento sobra (nem a sonda, nem o tique do checklist)
      m.tela.unmount()
      expect(vi.getTimerCount()).toBe(0)
      await ate(volta, 10 * CONSULTA_DO_PROJETO_MS)
      expect(m.episodioAtivo.mock.calls.length).toBe(base + 1)
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    }
  })

  test('versao-de-revogado-nao-conta: a sessão de um aparelho revogado (ou fora da lista) na presença não entra no item da versão (VER-078, N1)', async () => {
    const m = montar({ dispositivos: [{ ...CAMERA_PAREADA, revogadoEm: PAREADO_EM }, PALCO_PAREADO] })
    await ateQue(() => screen.queryByRole('cell', { name: 'PC do estúdio' }) !== null)
    const comVersaoAntiga = {
      // a câmera revogada, até o corte do token, e uma sessão que não é de nenhum aparelho da lista, as duas em outra versão
      [SESSAO_ANTIGA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'abc1234', obs: null, video: { estado: 'conectado', telaLigada: 'travada', bateria: 0.5 } }],
      [SESSAO_OUTRA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'abc1234', obs: null }],
      [SESSAO_PALCO]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs: { ...OBS_PRONTO } }],
    }
    presencaNa(m, comVersaoAntiga)
    // sentinela da mesma presença (`aoMudarPresenca` e `aoVersoes` saem da mesma passada): o palco conectado
    await ateQue(() => (within(linhaDe('PC do estúdio')).getAllByRole('cell')[2].textContent ?? '').startsWith('Conectado'))
    expect(within(linhaDe('Celular de gravação')).getAllByRole('cell')[2].textContent).toBe('Revogado')
    expect(itemQueComeca('Todos os aparelhos')).toEqual([TEXTO_DO_CHECKLIST_NOVO.versao, 'pronto'])
    // controle positivo: a mesma presença com a câmera não revogada conta a versão dela (e só a dela)
    cleanup()
    const n = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO] })
    await ateQue(() => screen.queryByRole('cell', { name: 'PC do estúdio' }) !== null)
    presencaNa(n, comVersaoAntiga)
    await ateQue(() => itens().some(([t]) => t.startsWith('1 aparelho')))
    expect(itemQueComeca('1 aparelho')).toEqual(['1 aparelho está em outra versão do app: recarregue-o.', 'pendente'])
  })

  test('sonda-volta-depois-de-conferir-escondida: "Conferir agora" pendente, página escondida e mostrada → a sonda periódica volta depois da resposta (VER-078, I2)', async () => {
    const visibilidade = (estado: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', { value: estado, configurable: true })
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    const m = montarEpisodio({ teste: EP_A })
    try {
      await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
      // o roteiro da revisão final: "Conferir agora" com a resposta pendurada (o projeto acordando)
      let responder: (v: null) => void = () => {}
      m.episodioAtivo.mockImplementationOnce(() => new Promise((ok) => (responder = ok)))
      const antes = m.episodioAtivo.mock.calls.length
      fireEvent.click(botao(TEXTO_DO_CHECKLIST_COMPLETO.conferirAgora))
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
      // a frase manda ir ao painel do Supabase (outra aba): a página fica escondida e volta com a sonda ainda pendente
      visibilidade('hidden')
      visibilidade('visible')
      act(() => responder(null))
      const resposta = Date.now()
      // a sonda periódica volta: uma a cada CONSULTA_DO_PROJETO_MS depois da resposta, 10 em 200 s (D15)
      await ate(resposta, CONSULTA_DO_PROJETO_MS - 1)
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
      await ate(resposta, 10 * CONSULTA_DO_PROJETO_MS)
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 11)
      // e continua uma por vez: nada a mais antes da hora da seguinte
      await ate(resposta, 11 * CONSULTA_DO_PROJETO_MS - 1)
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 11)
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    }
  })

  test('sonda-escondida-de-novo-antes-da-resposta: visível com "Conferir agora" pendente e escondida de novo antes da resposta → nenhuma sonda escondida; de volta, 1 em 20 s (VER-078, revisão focada N-R1)', async () => {
    const visibilidade = (estado: DocumentVisibilityState) => {
      Object.defineProperty(document, 'visibilityState', { value: estado, configurable: true })
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    const m = montarEpisodio({ teste: EP_A })
    try {
      await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
      let responder: (v: null) => void = () => {}
      m.episodioAtivo.mockImplementationOnce(() => new Promise((ok) => (responder = ok)))
      const antes = m.episodioAtivo.mock.calls.length
      fireEvent.click(botao(TEXTO_DO_CHECKLIST_COMPLETO.conferirAgora))
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
      // visível com a sonda pendente (o agendamento espera a resposta) e escondida de novo antes dela
      visibilidade('hidden')
      visibilidade('visible')
      visibilidade('hidden')
      act(() => responder(null))
      const resposta = Date.now()
      // a resposta chega com a página escondida: nada agendado, nenhuma sonda em 200 s (os guardas de visibilidade)
      await ate(resposta, 10 * CONSULTA_DO_PROJETO_MS)
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
      // de volta: a sonda recomeça, 1 em 20 s
      visibilidade('visible')
      const volta = Date.now()
      await ate(volta, CONSULTA_DO_PROJETO_MS - 1)
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 1)
      await ate(volta, CONSULTA_DO_PROJETO_MS)
      expect(m.episodioAtivo.mock.calls.length).toBe(antes + 2)
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    }
  })

  test('versao-de-presenca-recusada-na-aba: a versão de uma presença que o leitor estrito recusa conta, e o aparelho não aparece conectado', async () => {
    const m = montar({ dispositivos: [CAMERA_PAREADA, PALCO_PAREADO] })
    await ateQue(() => screen.queryByRole('cell', { name: 'PC do estúdio' }) !== null)
    // um deploy futuro com a presença numa forma nova (chave a mais): o leitor estrito recusa, o tolerante lê a versão
    presencaNa(m, { [SESSAO_ANTIGA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'abc1234', obs: null, formaNova: true }] })
    await ateQue(() => itens().some(([t]) => t.startsWith('1 aparelho')))
    expect(itemQueComeca('1 aparelho')).toEqual(['1 aparelho está em outra versão do app: recarregue-o.', 'pendente'])
    expect(within(linhaDe('Celular de gravação')).getAllByRole('cell')[2].querySelector('.dispositivos__situacao')?.textContent).toBe('Desconectado')
    expect(within(linhaDe('Celular de gravação')).getByText(TEXTO_DO_CHECKLIST_COMPLETO.versaoDaLinha)).toBeTruthy()
    // a mesma versão do painel numa presença recusada não conta como diferente
    presencaNa(m, { [SESSAO_ANTIGA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'local', obs: null, formaNova: true }] })
    await ateQue(() => itens().some(([t]) => t === TEXTO_DO_CHECKLIST_NOVO.versao))
    expect(screen.queryByText(TEXTO_DO_CHECKLIST_COMPLETO.versaoDaLinha)).toBeNull()
    // um aparelho com duas entradas de presença (duas abas da mesma sessão) conta como 1, não 2 (revisão da T6, N3); a
    // espera parte do item pronto, então a primeira contagem que aparece é a desta presença
    presencaNa(m, { [SESSAO_ANTIGA]: [{ tipo: 'camera', dispositivoId: CAMERA, versao: 'abc1234', obs: null }, { tipo: 'camera', dispositivoId: CAMERA, versao: 'abc1234', obs: null, formaNova: true }] })
    await ateQue(() => itens().some(([t]) => /^\d+ aparelho/.test(t)))
    expect(itens().some(([t]) => t === TEXTO_DO_CHECKLIST_NOVO.versao)).toBe(false)
    expect(itens().filter(([t]) => /^\d+ aparelho/.test(t)).map(([t]) => t)).toEqual(['1 aparelho está em outra versão do app: recarregue-o.'])
    // membro presente sem versão (o painel) não deixa o item pendente (revisões da T3 e da T4)
    presencaNa(m, { [EU]: [{ tipo: 'membro', papel: 'equipe' }], [SESSAO_PALCO]: [{ tipo: 'obs_palco', dispositivoId: PALCO, versao: 'local', obs: OBS_PRONTO }] })
    await ateQue(() => itens().some(([t]) => t === TEXTO_DO_CHECKLIST_NOVO.versao))
    expect(within(linhaDe('PC do estúdio')).getAllByRole('cell')[2].querySelector('.dispositivos__situacao')?.textContent).toBe('Conectado')
    expect(itemQueComeca('Todos os aparelhos')).toEqual([TEXTO_DO_CHECKLIST_NOVO.versao, 'pronto'])
  })

  test('iniciar-com-pendencia-confirma: com pendência, "Iniciar mesmo assim"; Cancelar não chama; sem pendência, a confirmação de sempre', async () => {
    const m = montarEpisodio()
    await ateQue(() => screen.queryByLabelText(TEXTO_DO_EPISODIO.escolha) !== null)
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    const pendentes = Number(/^(\d+)/.exec(resumoNoTopo() ?? '')?.[1])
    expect(pendentes).toBeGreaterThan(0)
    expect(screen.getByText(TEXTO_DO_CHECKLIST_COMPLETO.comPendencias(pendentes))).toBeTruthy()
    expect(TEXTO_DO_CHECKLIST_COMPLETO.comPendencias(3)).toBe('Há 3 pendências no checklist. Iniciar mesmo assim?')
    expect(TEXTO_DO_CHECKLIST_COMPLETO.comPendencias(1)).toBe('Há 1 pendência no checklist. Iniciar mesmo assim?')
    expect(screen.queryByRole('button', { name: 'Confirmar início' })).toBeNull()
    fireEvent.click(botao('Cancelar'))
    await ateQue(() => screen.queryByRole('button', { name: 'Iniciar mesmo assim' }) === null)
    expect(m.iniciar).not.toHaveBeenCalled()
    fireEvent.click(botao('Iniciar o ao vivo'))
    fireEvent.click(botao('Iniciar mesmo assim'))
    await ateQue(() => screen.queryByText(TEXTO_DO_EPISODIO.iniciado) !== null)
    expect(m.iniciar).toHaveBeenCalledTimes(1)
    expect(m.iniciar).toHaveBeenCalledWith(EP_B)
    cleanup()
    // sem pendência (tudo automático pronto e as 4 marcações): a confirmação do título, sem o aviso de pendências
    const n = montarEpisodio({ dispositivos: TODOS })
    await ateQue(() => screen.queryByRole('cell', { name: 'PC do estúdio' }) !== null)
    presencaNa(n, presencaPronta())
    marcarTodos()
    await ateQue(() => resumoNoTopo() === 'Tudo pronto')
    fireEvent.change(seletor(), { target: { value: EP_B } })
    fireEvent.click(botao('Iniciar o ao vivo'))
    expect(screen.queryByRole('button', { name: 'Iniciar mesmo assim' })).toBeNull()
    expect(screen.queryByText(/pendênc/)).toBeNull()
    fireEvent.click(botao('Confirmar início'))
    await ateQue(() => n.iniciar.mock.calls.length === 1)
    expect(n.iniciar).toHaveBeenCalledWith(EP_B)
  })

  test('resumo-do-ensaio: copia o texto puro de resumoDoEnsaio; falha ou ausência → "Copie o texto abaixo." e o texto só de leitura', async () => {
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k))
    const r = criarRegistroFalso()
    r.responder({ entradas: [entradaDoRegistro(1, 'Aviso SENTINELA'), { ...entradaDoRegistro(2, 'Outro'), origem: 'gesto', acao: 'clipe', aviso: null }], cursor: null, cheia: false })
    const writeText = vi.fn(async (_t: string) => {})
    const RÓTULO = '<b>PC SENTINELA</b>'
    const b = bancoDeTeste({ teste: EP_A, dispositivos: [CAMERA_PAREADA, { ...PALCO_PAREADO, rotulo: RÓTULO }, OBS_CAM_PAREADA] })
    const canal = criarCanalFalso()
    const tela = render(
      <AbaComEstudio repo={b.repo} {...propsDoAoVivo(canal.canais(EU), { preparacao: b.preparacao, registro: r.leitor })} origem={ORIGEM} reavaliar={vi.fn()} copiar={writeText} />,
    )
    await ateQue(() => screen.queryByText('aviso no ar: Aviso SENTINELA') !== null)
    act(() => canal.sincronizarPresenca('estudio', presencaPronta({ versao: 'abc1234', bateria: 0.333 })))
    await ateQue(() => itens().some(([t]) => t.startsWith('1 aparelho')))
    fireEvent.click(botao(TEXTO_DO_CHECKLIST_COMPLETO.copiarResumo))
    await ateQue(() => screen.queryByText(TEXTO_DO_CHECKLIST_COMPLETO.resumoCopiado) !== null)
    expect(writeText).toHaveBeenCalledTimes(1)
    const texto = writeText.mock.calls[0][0]
    // o texto de `resumoDoEnsaio` com os dados da aba: só tipos, situações e contagens
    expect(texto.split('\n').filter((l) => !l.startsWith('Data: ')).slice(0, 4)).toEqual(['Resumo do ensaio (RevoCast Câmeras)', 'Versão do painel: local', 'Modo: teste', 'Checklist:'])
    expect(texto).toContain('- camera: conectado; versão diferente da do painel; vídeo conectado, tela travada, bateria 33%')
    expect(texto).toContain('- obs_palco: conectado; versão igual à do painel')
    expect(texto).toContain('- pendente: 1 aparelho está em outra versão do app: recarregue-o.')
    expect(texto).toContain(`- pendente: ${TEXTO_DO_CHECKLIST.itensFixos[0]}`)
    expect(texto).toContain('Ações: 2 ações carregadas na tela')
    expect(texto).toContain('- gesto/clipe: 1')
    expect(texto).toContain('- toque/proximo_aviso: 1')
    expect(texto).toBe(
      resumoDoEnsaio({
        quando: new Date(),
        versao: 'local',
        modo: 'teste',
        itens: itens().map(([t, s]) => ({ texto: t, situacao: s as 'pronto' | 'pendente' })).concat(TEXTO_DO_CHECKLIST.itensFixos.map((t) => ({ texto: t, situacao: 'pendente' as const }))),
        dispositivos: [
          { tipo: 'camera', conectado: true, versaoIgual: false, video: { estado: 'conectado', telaLigada: 'travada', bateria: 0.333 }, gestos: null },
          { tipo: 'obs_palco', conectado: true, versaoIgual: true, video: null, gestos: null },
          { tipo: 'obs_camera', conectado: true, versaoIgual: true, video: { estado: 'conectado', telaLigada: null, bateria: null }, gestos: null },
        ],
        acoes: [entradaDoRegistro(1, 'x'), { ...entradaDoRegistro(2, 'x'), origem: 'gesto', acao: 'clipe', aviso: null }],
      }),
    )
    // nenhum dado pessoal: rótulo, nome, título, uid, id
    for (const proibido of ['SENTINELA', 'Ana', 'Celular de gravação', 'Ensaio geral', SESSAO_ANTIGA, CAMERA, EP_A, '@']) expect(texto).not.toContain(proibido)
    tela.unmount()
    // área de transferência negada: a frase fixa e o texto num `textarea` só de leitura (nada vira HTML)
    for (const copiar of [vi.fn(async (_t: string): Promise<void> => Promise.reject(new Error('<img src=x onerror=alert(1)> NotAllowedError'))), null]) {
      const c = criarCanalFalso()
      const t = render(<AbaComEstudio repo={b.repo} {...propsDoAoVivo(c.canais(EU), { preparacao: b.preparacao })} origem={ORIGEM} reavaliar={vi.fn()} copiar={copiar} />)
      await ateQue(() => screen.queryByRole('cell', { name: RÓTULO }) !== null)
      fireEvent.click(botao(TEXTO_DO_CHECKLIST_COMPLETO.copiarResumo))
      await ateQue(() => screen.queryByText(TEXTO_DO_CHECKLIST_COMPLETO.copieOTexto) !== null)
      const area = screen.getByRole('textbox', { name: TEXTO_DO_CHECKLIST_COMPLETO.rotuloDoResumo }) as HTMLTextAreaElement
      expect(area.tagName).toBe('TEXTAREA')
      expect(area.readOnly).toBe(true)
      expect(area.value.startsWith('Resumo do ensaio (RevoCast Câmeras)\n')).toBe(true)
      if (copiar !== null) expect(area.value).toBe(copiar.mock.calls[0]?.[0])
      expect(area.value).not.toContain('SENTINELA')
      expect(document.body.textContent).not.toContain('NotAllowedError')
      expect(document.querySelector('img[src="x"]')).toBeNull()
      expect(TEXTO_DO_CHECKLIST_COMPLETO.copieOTexto).toBe('Copie o texto abaixo.')
      t.unmount()
    }
    for (const espia of consoles) expect(espia).not.toHaveBeenCalled()
  })

  test('um-aviso-por-vez: erro do interruptor e depois erro do envio → um só role="alert", com o texto do último', async () => {
    const m = montarEpisodio({ teste: EP_A })
    await ateQue(() => screen.queryByRole('region', { name: 'Comandos' }) !== null)
    act(() =>
      m.canal.entregar(`episodio:${EP_A}:estado`, 'estado', { episodioId: EP_A, modo: 'teste', cenaObs: null, avisoId: null, avisoAte: null, ultimo: null, obs: OBS_OK, gestosLigados: false, versao: 'local', remetente: SESSAO_PALCO }),
    )
    const interruptor = () => within(secao('Comandos')).getByRole('switch', { name: TEXTO_DOS_GESTOS.interruptor }) as HTMLButtonElement
    await ateQue(() => !interruptor().disabled)
    const alertas = () => within(secao('Comandos')).queryAllByRole('alert')
    m.dispositivos.definirGestosLigados.mockRejectedValueOnce(new ErroDoAoVivo('limite'))
    fireEvent.click(interruptor())
    await ateQue(() => alertas().length > 0)
    expect(alertas().map((a) => a.textContent)).toEqual([TEXTO_DOS_GESTOS.limite])
    m.canal.responderEnvio('falhou')
    fireEvent.click(within(secao('Comandos')).getByRole('button', { name: '✂️ CLIPE' }))
    await ateQue(() => alertas()[0]?.textContent !== TEXTO_DOS_GESTOS.limite)
    expect(alertas().map((a) => a.textContent)).toEqual(['O comando não foi enviado. Tente de novo.'])
    // e ao contrário: o erro do interruptor depois do envio substitui o texto, ainda numa região só
    m.dispositivos.definirGestosLigados.mockRejectedValueOnce(new ErroDoAoVivo('negado'))
    fireEvent.click(interruptor())
    await ateQue(() => alertas()[0]?.textContent === TEXTO_DOS_GESTOS.negado)
    expect(alertas()).toHaveLength(1)
    // o interruptor não desenha `Mensagem` própria
    expect(secao('Comandos').querySelector('.interruptor-dos-gestos [role="alert"], .interruptor-dos-gestos .mensagem')).toBeNull()
  })

  test('checklist-sem-estouro: marcações de 44 px, resumo e resumo do ensaio sem estouro em 320 px (regras do base.css)', async () => {
    const css = await lerArquivoDoRepositorio('src/shared/styles/base.css')
    const regra = (seletor: string) => {
      const i = css.indexOf(`${seletor} {`)
      expect(i, seletor).toBeGreaterThanOrEqual(0)
      return css.slice(i, css.indexOf('}', i))
    }
    expect(regra('.checklist__marcacao')).toMatch(/min-height:\s*44px/)
    expect(regra('.checklist__marcacao input')).toMatch(/width:\s*24px/)
    expect(regra('.checklist__marcacao span')).toMatch(/overflow-wrap:\s*anywhere/)
    expect(regra('.checklist__resumo')).toMatch(/font-weight/)
    expect(regra('.botao--checklist')).toMatch(/min-height:\s*44px/)
    expect(regra('.resumo-do-ensaio__texto')).toMatch(/max-width:\s*100%/)
    expect(regra('.resumo-do-ensaio__texto')).toMatch(/box-sizing:\s*border-box/)
    expect(regra('.dispositivos__versao')).toMatch(/overflow-wrap:\s*anywhere/)
    // só variáveis de `tokens.css` nas cores das regras novas
    const novas = css.slice(css.indexOf('/* E6, Tarefa 6'))
    expect(novas).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i)
  })
})

vi.mock('../versao', () => ({ VERSAO_DO_APP: 'local' }))
