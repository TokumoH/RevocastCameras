import type { SupabaseClient } from '@supabase/supabase-js'
import { conferirRotulo } from '../../domains/acesso/dispositivos'
import type { Dispositivo, TipoDeDispositivo } from '../../domains/acesso/dispositivos'
import { UUID } from '../../domains/aovivo/mensagens'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { LeitorDoRegistro, MotivoDoAoVivo, PaginaDoRegistro, RepositorioDoAoVivo, RepositorioDoPalco } from '../../domains/aovivo/portas'
import { TAMANHO_DA_PAGINA, cursorDaLinha, lerEntradaDoRegistro, type CursorDoRegistro, type EntradaDoRegistro } from '../../domains/aovivo/registro'
import type { Cena } from '../../domains/preparacao/cenas'
import type { Aviso, EstadoDoEpisodio, Episodio } from '../../domains/preparacao/episodios'
import type { Som } from '../../domains/preparacao/midia'
import { BUCKET_DE_MIDIAS } from './armazenamentoSupabase'
import { classificarErro } from './errosSupabase'
import { COLUNAS_DO_MAPA, lerMapaDeGestos } from './preparacaoSupabase'

/** Validade das URLs assinadas do palco (sons e imagens dos avisos): 1 h, renovadas a cada 45 min pela tela (D16). */
export const VALIDADE_NO_PALCO_S = 3600

/**
 * Erro das funções e tabelas do ao vivo → motivo (D7). A ordem vale: (1) sessão expirada (401 ou JWT
 * recusado) antes de tudo, como na classificação comum; (2) `55000` (o estado não permite) →
 * `estado_invalido`; (3) `22023` (parâmetro inválido) → `invalido`; (4) `54000` (limite global do "ligar" dos
 * gestos, `definir_gestos_ligados`, PLA-006 D4) → `limite`; (5) o resto pela classificação comum
 * (`classificarErro`, sem mudar `errosSupabase.ts`), com `em_uso` (que o ao vivo não tem) → `outro`.
 * A mensagem do servidor nunca decide nem sai daqui.
 */
export function traduzirErroDoAoVivo(erro: { code?: string; message?: string; name?: string } | null, status?: number): MotivoDoAoVivo {
  const comum = classificarErro(erro, status)
  if (comum === 'sessao_expirada') return comum
  const codigo = erro?.code ?? ''
  if (codigo === '55000') return 'estado_invalido'
  if (codigo === '22023') return 'invalido'
  if (codigo === '54000') return 'limite'
  return comum === 'em_uso' ? 'outro' : comum
}

interface Resposta {
  data: unknown
  error: { code?: string; message?: string } | null
  status: number
}

/** Aguarda a consulta e traduz todo erro (devolvido, por `traduzirErroDoAoVivo`; lançado, como `outro`). */
async function executar(consulta: () => PromiseLike<Resposta>): Promise<unknown> {
  let resposta: Resposta
  try {
    resposta = await consulta()
  } catch {
    throw new ErroDoAoVivo('outro')
  }
  if (resposta.error) throw new ErroDoAoVivo(traduzirErroDoAoVivo(resposta.error, resposta.status))
  return resposta.data
}

type Linha = Record<string, unknown>

function linhas(data: unknown): Linha[] {
  return Array.isArray(data) ? data.filter((l): l is Linha => typeof l === 'object' && l !== null && !Array.isArray(l)) : []
}

const TIPOS: readonly TipoDeDispositivo[] = ['camera', 'obs_palco', 'obs_camera']
const ESTADOS: readonly EstadoDoEpisodio[] = ['rascunho', 'ao_vivo', 'encerrado']

/** `episodio_ativo()`: no máximo uma linha; id fora da forma ou modo fora da lista → `null`. */
async function episodioAtivo(cliente: SupabaseClient): Promise<{ id: string; modo: 'ao_vivo' | 'teste' } | null> {
  const [l] = linhas(await executar(() => cliente.rpc('episodio_ativo')))
  if (l === undefined) return null
  const { id, modo } = l
  if (typeof id !== 'string' || !UUID.test(id) || (modo !== 'ao_vivo' && modo !== 'teste')) return null
  return { id, modo }
}

/** `caminho` da mídia embutida (`midias(caminho)`): o PostgREST devolve objeto (muitos-para-um) ou nulo. */
function caminhoEmbutido(valor: unknown): string | null {
  const m: unknown = Array.isArray(valor) ? valor[0] : valor
  if (typeof m !== 'object' || m === null) return null
  const caminho = (m as Linha).caminho
  return typeof caminho === 'string' && caminho !== '' ? caminho : null
}

/**
 * Adaptador da porta `RepositorioDoAoVivo` (painel e `/controle`, cliente de membro) sobre o PostgREST:
 * as funções do banco (D2, D5, D7) e a lista de dispositivos. Não decide acesso (quem nega é o banco:
 * `42501`); o código de pareamento volta só para quem chamou e nunca vai para `console` nem para erro.
 */
export function criarRepositorioDoAoVivo(cliente: SupabaseClient): RepositorioDoAoVivo {
  return {
    episodioAtivo: () => episodioAtivo(cliente),

    async iniciar(id) {
      await executar(() => cliente.rpc('iniciar_ao_vivo', { p_episodio: id }))
    },

    async encerrar(id) {
      await executar(() => cliente.rpc('encerrar_ao_vivo', { p_episodio: id }))
    },

    async definirModoTeste(id) {
      await executar(() => cliente.rpc('definir_modo_teste', { p_episodio: id }))
    },

    async listarDispositivos() {
      const data = await executar(() =>
        cliente.from('dispositivos').select('id, tipo, rotulo, camera_id, usuario_anonimo_id, pareado_em, revogado_em, reconhecer_no').order('tipo'),
      )
      const dispositivos: Dispositivo[] = []
      for (const l of linhas(data)) {
        // Tipo desconhecido (enum novo no banco antes do app): a linha é descartada.
        if (!TIPOS.includes(l.tipo as TipoDeDispositivo)) continue
        dispositivos.push({
          id: l.id as string,
          tipo: l.tipo as TipoDeDispositivo,
          rotulo: l.rotulo as string,
          cameraId: (l.camera_id as string | null) ?? null,
          usuarioAnonimoId: (l.usuario_anonimo_id as string | null) ?? null,
          pareadoEm: (l.pareado_em as string | null) ?? null,
          revogadoEm: (l.revogado_em as string | null) ?? null,
          // E5 (PLA-006, D5): nulo = celular, o padrão do app; um valor que o app não conhece também cai no padrão
          reconhecerNo: l.reconhecer_no === 'computador' ? 'computador' : 'celular',
        })
      }
      return dispositivos
    },

    async criarCodigo(p) {
      // Rótulo conferido pelo domínio antes da rede (o mesmo limite da função: 1 a 60 caracteres aparados); fora
      // dele → invalido, sem chamar o banco (VER-046, I5).
      if (conferirRotulo(p.rotulo) !== null) throw new ErroDoAoVivo('invalido')
      const data = await executar(() =>
        cliente.rpc('criar_codigo_pareamento', { p_tipo: p.tipo, p_rotulo: p.rotulo, p_dispositivo: p.dispositivoId, p_camera: p.cameraId }),
      )
      // A função devolve (dispositivo, codigo, expira); sem linha completa, nunca um código vazio.
      const [l] = linhas(data)
      if (l === undefined || typeof l.dispositivo !== 'string' || typeof l.codigo !== 'string' || typeof l.expira !== 'string') {
        throw new ErroDoAoVivo('outro')
      }
      return { dispositivoId: l.dispositivo, codigo: l.codigo, expiraEm: l.expira }
    },

    async revogar(id) {
      // returns uuid: a sessão anônima revogada, ou nulo se nunca foi pareado; outra forma → invalido.
      const data = await executar(() => cliente.rpc('revogar_dispositivo', { p_dispositivo: id }))
      if (data === null) return { usuario: null }
      if (typeof data !== 'string' || !UUID.test(data)) throw new ErroDoAoVivo('invalido')
      return { usuario: data }
    },

    async definirGestosLigados(episodioId, ligado) {
      // returns boolean: o valor gravado; outra forma → outro (nunca um "ligado" inventado pelo adaptador)
      const data = await executar(() => cliente.rpc('definir_gestos_ligados', { p_episodio: episodioId, p_ligado: ligado }))
      if (typeof data !== 'boolean') throw new ErroDoAoVivo('outro')
      return data
    },

    async definirReconhecimento(cameraId, local) {
      await executar(() => cliente.rpc('definir_reconhecimento', { p_dispositivo: cameraId, p_local: local }))
    },
  }
}

/** `episodios.gestos_ligados` lido: só `boolean` (coluna `not null`); outra forma → `invalido`, nunca "desligado" nem "ligado". */
function interruptor(valor: unknown): boolean {
  if (typeof valor !== 'boolean') throw new ErroDoAoVivo('invalido')
  return valor
}

/**
 * Adaptador da porta `RepositorioDoPalco` (cliente `obs_palco`): episódio ativo, as listas do episódio
 * (D9), URLs assinadas do bucket `midias` (D16) e, desde a E6 (PLA-007, D2), o registro pela `rpc('registrar_acao')`,
 * **sem** `select` depois (o `obs_palco` não lê o registro; a leitura é dos membros). Desde a E5 (PLA-006, D4, D6), a
 * carga traz o interruptor (`episodios.gestos_ligados`) e o mapa de gestos (`mapa_gestos`, pelo mesmo leitor da
 * Preparação), e `gestosLigados` relê só a coluna do episódio dado. A leitura falha (nunca vira "desligado"): rede e o
 * tempo-limite de 15 s do `fetch` (VER-021, `tempoLimite.ts`) → `rede`, e o palco tenta de novo (VER-059).
 */
export function criarRepositorioDoPalco(cliente: SupabaseClient): RepositorioDoPalco {
  return {
    episodioAtivo: () => episodioAtivo(cliente),

    async carregar(episodioId) {
      const [dadosDoEpisodio, dadosDasCenas, dadosDosSons, dadosDosAvisos, dadosDoMapa] = await Promise.all([
        executar(() => cliente.from('episodios').select('id, titulo, data, estado, gestos_ligados').eq('id', episodioId)),
        executar(() => cliente.from('cenas').select('id, nome_exibicao, nome_obs, ordem').order('ordem')),
        executar(() => cliente.from('sons').select('id, midia_id, rotulo, emoji, volume, ordem, midias(caminho)').order('ordem')),
        executar(() =>
          cliente
            .from('avisos')
            .select('id, episodio_id, titulo, texto, link, imagem_midia_id, duracao_s, ordem, midias(caminho)')
            .eq('episodio_id', episodioId)
            .order('ordem'),
        ),
        executar(() => cliente.from('mapa_gestos').select(COLUNAS_DO_MAPA).order('gesto')),
      ])
      // Episódio que não aparece (apagado, ou a RLS não deixa) ou com estado desconhecido → invalido.
      const [e] = linhas(dadosDoEpisodio)
      if (e === undefined || !ESTADOS.includes(e.estado as EstadoDoEpisodio)) throw new ErroDoAoVivo('invalido')
      const episodio: Episodio & { gestosLigados: boolean } = {
        id: e.id as string,
        titulo: e.titulo as string,
        data: e.data as string,
        estado: e.estado as EstadoDoEpisodio,
        gestosLigados: interruptor(e.gestos_ligados),
      }

      const cenas = linhas(dadosDasCenas).map(
        (l): Cena => ({ id: l.id as string, nomeExibicao: l.nome_exibicao as string, nomeObs: l.nome_obs as string, ordem: l.ordem as number }),
      )

      const sons: (Som & { caminho: string })[] = []
      for (const l of linhas(dadosDosSons)) {
        // Som sem caminho legível não toca: fica de fora (o comando vira "som inexistente").
        const caminho = caminhoEmbutido(l.midias)
        if (caminho === null) continue
        sons.push({
          id: l.id as string,
          midiaId: l.midia_id as string,
          rotulo: l.rotulo as string,
          emoji: (l.emoji as string | null) ?? null,
          volume: l.volume as number,
          ordem: l.ordem as number,
          caminho,
        })
      }

      const avisos = linhas(dadosDosAvisos).map((l): Aviso & { caminhoDaImagem: string | null } => {
        const imagemMidiaId = (l.imagem_midia_id as string | null) ?? null
        return {
          id: l.id as string,
          episodioId: l.episodio_id as string,
          titulo: l.titulo as string,
          texto: l.texto as string,
          link: (l.link as string | null) ?? null,
          imagemMidiaId,
          duracaoS: l.duracao_s as number,
          ordem: l.ordem as number,
          caminhoDaImagem: imagemMidiaId === null ? null : caminhoEmbutido(l.midias),
        }
      })

      return { episodio, cenas, sons, avisos, mapa: lerMapaDeGestos(dadosDoMapa) }
    },

    async gestosLigados(episodioId) {
      // só a coluna, do episódio dado; sem linha (apagado ou a RLS não deixa) → invalido
      const [l] = linhas(await executar(() => cliente.from('episodios').select('gestos_ligados').eq('id', episodioId)))
      if (l === undefined) throw new ErroDoAoVivo('invalido')
      return interruptor(l.gestos_ligados)
    },

    async urlDoArquivo(caminho) {
      let resposta: { data: { signedUrl: string } | null; error: unknown }
      try {
        resposta = await cliente.storage.from(BUCKET_DE_MIDIAS).createSignedUrl(caminho, VALIDADE_NO_PALCO_S)
      } catch {
        throw new ErroDoAoVivo('outro')
      }
      if (resposta.error) {
        // StorageUnknownError = falha do fetch; o resto não tem tela própria no palco. A URL nunca vai para console.
        const nome = (resposta.error as { name?: unknown }).name
        throw new ErroDoAoVivo(nome === 'StorageUnknownError' ? 'rede' : 'outro')
      }
      const url = resposta.data?.signedUrl
      if (typeof url !== 'string' || url === '') throw new ErroDoAoVivo('outro')
      return url
    },

    async registrar(l) {
      // E6 (PLA-007, D2): só pela função; o servidor põe origem, modo (teste) e hora e confere o autor e o gesto
      await executar(() =>
        cliente.rpc('registrar_acao', {
          p_episodio: l.episodioId,
          p_comando: l.comandoId,
          p_acao: l.acao,
          p_cena: l.cenaId,
          p_som: l.somId,
          p_aviso: l.avisoId,
          // um autor só (`registro_acoes_um_autor`), lido pela origem: o toque manda o membro; o gesto, o dispositivo
          p_membro: l.origem === 'toque' ? l.membroId : null,
          p_dispositivo: l.origem === 'gesto' ? l.dispositivoId : null,
        }),
      )
    },
  }
}

/**
 * Adaptador da porta `LeitorDoRegistro` (PLA-007, D5; Tarefa 4; cliente de membro): `rpc('registro_do_episodio')` com
 * `p_limite = TAMANHO_DA_PAGINA` e o cursor **em texto, como o PostgREST o devolveu** (microssegundos; nunca um `Date`).
 * Resposta que não é lista → `outro` (nunca "vazio"); erros pelo motivo fixo (`traduzirErroDoAoVivo`). O cursor e o
 * `cheia` saem das linhas **cruas**, antes do leitor estrito (revisão da T2, I1): o cursor da última linha crua com `id` e
 * `criado_em` legíveis (`cursorDaLinha`), `cheia` = linhas cruas no limite pedido; cada linha passa depois por
 * `lerEntradaDoRegistro`, e a fora da forma é descartada sem levar as outras.
 */
export function criarLeitorDoRegistro(cliente: SupabaseClient): LeitorDoRegistro {
  return {
    async pagina(episodioId, cursor): Promise<PaginaDoRegistro> {
      const data = await executar(() =>
        cliente.rpc('registro_do_episodio', {
          p_episodio: episodioId,
          p_antes_em: cursor === null ? null : cursor.antesEm,
          p_antes_id: cursor === null ? null : cursor.antesId,
          p_limite: TAMANHO_DA_PAGINA,
        }),
      )
      if (!Array.isArray(data)) throw new ErroDoAoVivo('outro')
      const cruas: readonly unknown[] = data
      let proximo: CursorDoRegistro | null = null
      for (let i = cruas.length - 1; i >= 0 && proximo === null; i--) proximo = cursorDaLinha(cruas[i])
      const entradas: EntradaDoRegistro[] = []
      for (const crua of cruas) {
        const entrada = lerEntradaDoRegistro(crua)
        if (entrada !== null) entradas.push(entrada)
      }
      // `>=`: o banco nunca devolve mais que `p_limite`; se devolvesse, a tela ainda pediria a seguinte (nada escondido)
      return { entradas, cursor: proximo, cheia: cruas.length >= TAMANHO_DA_PAGINA }
    },
  }
}
