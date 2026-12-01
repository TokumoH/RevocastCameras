import type { Dispositivo, TipoDeDispositivo } from '../acesso/dispositivos'
import type { EstadoDoCanal } from '../canal/estados'
import type { GestoRecebido } from '../captura/gestos'
import type { Cena } from '../preparacao/cenas'
import type { Aviso, Episodio } from '../preparacao/episodios'
import type { LinhaDoMapa } from '../preparacao/gestos'
import type { Som } from '../preparacao/midia'
import type { AcaoNoObs, LinhaDoRegistro } from './comandos'
import type { Comando, EstadoNoAr, MensagemDoEstudio, MotivoDoResultado, PresencaNoEstudio, ResultadoDoComando, SituacaoDoObs } from './mensagens'
import type { CursorDoRegistro, EntradaDoRegistro } from './registro'
import type { Versao } from './checklist'

/**
 * Motivos que as telas do ao vivo sabem explicar; os adaptadores traduzem os erros do Supabase para eles (D7: `55000` →
 * `estado_invalido`, `23505` → `duplicado`; desde a E5, PLA-006 D4: `54000` → `limite`, o limite global do "ligar" dos gestos).
 */
export type MotivoDoAoVivo = 'negado' | 'invalido' | 'estado_invalido' | 'duplicado' | 'nada_alterado' | 'sessao_expirada' | 'rede' | 'limite' | 'outro'

/** Erro das portas do ao vivo. A mensagem leva só o motivo: nunca código de pareamento, token, URL assinada ou texto do servidor. */
export class ErroDoAoVivo extends Error {
  readonly motivo: MotivoDoAoVivo
  constructor(motivo: MotivoDoAoVivo) {
    super(`Erro do ao vivo: ${motivo}`)
    this.name = 'ErroDoAoVivo'
    this.motivo = motivo
  }
}

/**
 * Estados de um canal (D15): desde a E5 (PLA-006, D1), definido no núcleo comum `../canal/estados.ts` e reexportado
 * aqui, para nenhum importador de `aovivo/portas` mudar; `captura` o importa direto de `canal`.
 */
export type { EstadoDoCanal } from '../canal/estados'

/** Resposta do `broadcast` com `ack` (D15): `sem_resposta` = `timed out` (rede ruim ou sem permissão de escrita); nada é reenviado sozinho. */
export type RespostaDoEnvio = 'ok' | 'sem_resposta' | 'falhou'

/**
 * Alça do canal privado `estudio` (D6, D14). Os ouvintes recebem só mensagens já validadas pelos
 * leitores de `mensagens.ts`, com o remetente declarado, e nunca dentro do callback do
 * `realtime-js` (são agendados). Cada função `ao*` devolve a que cancela.
 */
export interface CanalDoEstudio {
  aoReceber(f: (m: MensagemDoEstudio, remetente: string) => void): () => void
  /** Lista de presença validada; a chave (`usuario`) é o `auth.uid()` de cada cliente. */
  aoMudarPresenca(f: (presentes: { usuario: string; presenca: PresencaNoEstudio }[]) => void): () => void
  /**
   * Só a `versao` de cada presença de **aparelho** (PLA-007, D7; revisão 2, R1-I2), lida no corpo cru por
   * `lerVersaoDaMensagem` **antes** do leitor estrito: chega também a versão de uma presença que `aoMudarPresenca` recusou
   * (um deploy com forma nova). Só `{ usuario, versao }`; presença de membro e versão ilegível ficam de fora (nunca `null`).
   */
  aoVersoes(f: (versoes: readonly { usuario: string; versao: Versao }[]) => void): () => void
  aoMudarEstado(f: (e: EstadoDoCanal) => void): () => void
  /** Só `equipe`/`admin` têm permissão de enviar em `estudio` (a RLS decide, não a tela). */
  enviar(m: MensagemDoEstudio): Promise<RespostaDoEnvio>
  marcarPresenca(p: PresencaNoEstudio): Promise<void>
  /** Solta só esta alça; o canal sai quando a última alça do tópico fecha (I3). */
  fechar(): Promise<void>
}

/**
 * Alça do canal privado `episodio:<id>:controle` (D6, D9): só os comandos dos membros (e a presença deles). Desde o
 * VER-047, só membros enviam aqui (RLS); o `obs_palco` só recebe, e o estado no ar vai em `CanalDoEstado`.
 */
export interface CanalDoControle {
  /** Só o evento `comando` deste tópico (`lerMensagemDoControle`): um `estado` forjado aqui é descartado. */
  aoComando(f: (c: Comando, remetente: string) => void): () => void
  /** Alguém entrou na presença do tópico: o palco republica o estado (em `:estado`). */
  aoEntrarAlguem(f: () => void): () => void
  /**
   * Quem está na presença do tópico (a chave de cada um, só uuid), a cada mudança; quem se inscreve com o
   * canal já conectado recebe a lista atual. Só membros podem marcar presença em `:controle` (RLS, D6), então
   * o palco aceita comando só de quem está aqui (VER-046, I4: o remetente continua declarado).
   */
  aoMudarPresentes(f: (usuarios: string[]) => void): () => void
  aoMudarEstado(f: (e: EstadoDoCanal) => void): () => void
  enviarComando(c: Comando): Promise<RespostaDoEnvio>
  /** Só membros marcam presença em `:controle` (D14). */
  marcarPresenca(): Promise<void>
  fechar(): Promise<void>
}

/**
 * Alça do canal privado `episodio:<id>:estado` (VER-047): o estado no ar que o palco publica. Só o `obs_palco` envia
 * (RLS; no máximo um não revogado, índice `dispositivos_um_palco_ativo`); membros e o palco recebem; ninguém marca presença.
 */
export interface CanalDoEstado {
  /** Só o evento `estado` deste tópico (`lerMensagemDoEstado`): um `comando` forjado aqui é descartado. */
  aoEstado(f: (e: EstadoNoAr, remetente: string) => void): () => void
  /**
   * Só a `versao` do evento `estado` com remetente (D7), lida antes do leitor estrito: chega também a de um estado recusado.
   * Desde o VER-078 (I1), com o remetente, para quem lê descartar o de uma sessão revogada (DES-001 §8), como em `aoEstado`.
   */
  aoVersaoDoEstado(f: (versao: Versao, remetente: string) => void): () => void
  aoMudarEstado(f: (e: EstadoDoCanal) => void): () => void
  publicarEstado(e: EstadoNoAr): Promise<RespostaDoEnvio>
  fechar(): Promise<void>
}

/**
 * Alça do canal privado `gestos:<uid da sessão do palco>` (PLA-006, D2, D4): o palco **só recebe**; ninguém envia pelo
 * Broadcast (o banco publica com `realtime.send`, em `enviar_gesto` e `definir_gestos_ligados`). Os ouvintes recebem só
 * mensagens já validadas, nunca dentro do callback do `realtime-js`.
 */
export interface CanalDeGestosDoPalco {
  /**
   * Só o evento `gesto`, lido por `lerGestoParaOPalco` (de `captura/gestos.ts`), e o `remetente` posto pelo servidor
   * (`lerRemetente`). Um `comando` (ou qualquer outro evento) aqui é descartado; o palco ainda confere de novo.
   */
  aoGesto(f: (g: GestoRecebido, remetente: string) => void): () => void
  /** O aviso `gestos_mudaram` (`lerAvisoDosGestos`): sem valor; o palco relê `gestosLigados` no banco. */
  aoAviso(f: () => void): () => void
  aoMudarEstado(f: (e: EstadoDoCanal) => void): () => void
  fechar(): Promise<void>
}

/** O tópico de gestos da sessão do palco (PLA-006, D2): cada chamada devolve uma alça nova de `gestos:<uid da sessão>`. */
export interface FabricaDeCanaisDeGestosDoPalco {
  gestosDoPalco(): CanalDeGestosDoPalco
}

/** Cada chamada devolve uma alça nova; o mesmo tópico no mesmo cliente divide um canal só (I3). */
export interface FabricaDeCanais {
  estudio(): CanalDoEstudio
  controle(episodioId: string): CanalDoControle
  /** O tópico do estado no ar do episódio (VER-047). */
  estado(episodioId: string): CanalDoEstado
}

/** Porta do ao vivo no painel e no `/controle` (cliente de membro): funções do banco (D2, D5, D7) e a lista de dispositivos. */
export interface RepositorioDoAoVivo {
  /** `episodio_ativo()`: o ao vivo ou, sem ele, o episódio do modo teste. */
  episodioAtivo(): Promise<{ id: string; modo: 'ao_vivo' | 'teste' } | null>
  /** `iniciar_ao_vivo`: outro ao vivo → `duplicado`; fora de rascunho → `estado_invalido`. */
  iniciar(id: string): Promise<void>
  encerrar(id: string): Promise<void>
  /** `definir_modo_teste`; `null` desliga; com ao vivo → `estado_invalido`. */
  definirModoTeste(id: string | null): Promise<void>
  listarDispositivos(): Promise<Dispositivo[]>
  /** `criar_codigo_pareamento`: o código volta **uma vez** e nunca é gravado em claro (D2). */
  criarCodigo(p: { tipo: TipoDeDispositivo; rotulo: string; dispositivoId: string | null; cameraId: string | null }): Promise<{ dispositivoId: string; codigo: string; expiraEm: string }>
  /** `revogar_dispositivo`: devolve a sessão anônima revogada, para o aviso em `estudio` (D5). */
  revogar(id: string): Promise<{ usuario: string | null }>
  /**
   * `definir_gestos_ligados` (PLA-006, D4): qualquer membro, só no episódio ativo; devolve o valor gravado (o mesmo, sem
   * gravar nem avisar, quando já era esse). `42501` → `negado`; `55000` → `estado_invalido`; `22023` → `invalido`;
   * `54000` (limite global do "ligar") → `limite`.
   */
  definirGestosLigados(episodioId: string, ligado: boolean): Promise<boolean>
  /** `definir_reconhecimento` (PLA-006, D5): só equipe e admin (`42501` → `negado`); não câmera → `invalido`. */
  definirReconhecimento(cameraId: string, local: 'celular' | 'computador'): Promise<void>
}

/**
 * Porta do palco (cliente `obs_palco`): episódio ativo, listas, URLs assinadas e o registro (D9). Desde a E5 (PLA-006, D4,
 * D6), a carga traz também o mapa de gestos (`mapa_gestos`) e o interruptor (`episodios.gestos_ligados`), e o palco relê o
 * interruptor sozinho (`gestosLigados`) quando chega o aviso `gestos_mudaram`.
 */
export interface RepositorioDoPalco {
  episodioAtivo(): Promise<{ id: string; modo: 'ao_vivo' | 'teste' } | null>
  carregar(episodioId: string): Promise<{
    episodio: Episodio & { gestosLigados: boolean }
    cenas: Cena[]
    sons: (Som & { caminho: string })[]
    avisos: (Aviso & { caminhoDaImagem: string | null })[]
    mapa: LinhaDoMapa[]
  }>
  /** `episodios.gestos_ligados` do episódio, lido agora (D4: o aviso não leva valor). */
  gestosLigados(episodioId: string): Promise<boolean>
  /** URL assinada do bucket `midias`, válida por `VALIDADE_NO_PALCO_S` (Tarefa 4); nunca em `console`. */
  urlDoArquivo(caminho: string): Promise<string>
  /**
   * Grava a linha em `registro_acoes` (desde a Tarefa 4 da E6, pela `rpc('registrar_acao')`); a falha não desfaz nem bloqueia a ação (D9). Desde a E6 (PLA-007, D2), a recusa de
   * uma linha de gesto com `invalido` (`22023`) faz o palco reler as listas com o mapa (sem repetir a linha).
   */
  registrar(l: LinhaDoRegistro): Promise<void>
}

/**
 * Leitura do registro (PLA-007, D5; cliente de membro): `registro_do_episodio`, em páginas de `TAMANHO_DA_PAGINA`, em
 * `criado_em desc, id desc`, a partir do cursor (`null` = a primeira página). Cada linha passa por `lerEntradaDoRegistro`
 * (a linha fora da forma é descartada e as outras ficam). Falha → `ErroDoAoVivo` com motivo fixo (`42501` → `negado`,
 * `22023` → `invalido`, rede → `rede`, resposta que não é lista → `outro`); nunca texto do servidor. Desde a Tarefa 4
 * (revisão da T2, I1), a página diz também o `cursor` e se veio `cheia`, tirados das linhas **cruas**.
 */
export interface LeitorDoRegistro {
  pagina(episodioId: string, cursor: CursorDoRegistro | null): Promise<PaginaDoRegistro>
}

/**
 * Uma página do registro (Tarefa 4; revisão da T2, I1): `entradas` = as linhas que passaram pelo leitor estrito;
 * `cursor` = o da última linha **crua** com `id` e `criado_em` legíveis (`cursorDaLinha`), mesmo descartada, ou `null`;
 * `cheia` = o banco devolveu o limite pedido (linhas cruas, contadas antes do leitor). Uma linha descartada não esconde as
 * mais antigas (a tela pede a seguinte enquanto `cheia`) nem faz o cursor recuar.
 */
export interface PaginaDoRegistro {
  entradas: EntradaDoRegistro[]
  cursor: CursorDoRegistro | null
  cheia: boolean
}

/** Quem executa as ações no palco (Integração OBS, Tarefa 5). `aovivo` não conhece o OBS (D1). */
export interface ExecutorDeAcoes {
  /** O motivo, quando há, é sempre da lista fixa (`MOTIVOS_DO_RESULTADO`), nunca texto do OBS. */
  executar(a: AcaoNoObs): Promise<{ resultado: ResultadoDoComando; motivo: MotivoDoResultado | null }>
  situacao(): SituacaoDoObs
}
