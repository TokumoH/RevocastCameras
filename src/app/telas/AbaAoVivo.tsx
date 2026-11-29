import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { linkDePareamento, ROTULO_DO_TIPO, situacaoDoDispositivo } from '../../domains/acesso/dispositivos'
import type { Dispositivo, TipoDeDispositivo } from '../../domains/acesso/dispositivos'
import type { Papel } from '../../domains/acesso/papeis'
import type { UsuarioDaSessao } from '../../domains/acesso/sessao'
import type { MensagemDoEstudio, PresencaNoEstudio, SituacaoDoObs } from '../../domains/aovivo/mensagens'
import { fraseDaVersao, itemDaBateria, itemDasCenas, itemDaVersao, itemDoProjeto, resumoDoChecklist, resumoDoEnsaio, TIQUE_DO_CHECKLIST_MS, type DadosDoEnsaio, type Versao } from '../../domains/aovivo/checklist'
import type { EntradaDoRegistro } from '../../domains/aovivo/registro'
import type { EstadoDosGestos, SituacaoDosGestos } from '../../domains/captura/gestos'
import type { EstadoDoVideo, SituacaoDoVideo } from '../../domains/captura/sinais'
import { ErroDoAoVivo } from '../../domains/aovivo/portas'
import type { CanalDoEstudio, EstadoDoCanal, FabricaDeCanais, LeitorDoRegistro, RepositorioDoAoVivo, RespostaDoEnvio } from '../../domains/aovivo/portas'
import { NIVEL_DE_CONTROLE } from '../../domains/obs/portas'
import { VERSAO_MINIMA_DO_OBS, versaoAtende } from '../../domains/obs/versao'
import type { Episodio } from '../../domains/preparacao/episodios'
import { ErroDePreparacao } from '../../domains/preparacao/portas'
import type { ServicosDePreparacao } from '../../domains/preparacao/portas'
import { matrizDoQr } from '../../shared/infra/qr'
import { CodigoQr } from '../../shared/ui/CodigoQr'
import { Mensagem } from '../../shared/ui/Mensagem'
import { avisoDoCanal, PainelDeComandos } from '../../shared/ui/PainelDeComandos'
import type { Dependencias } from '../dependencias'
import { useAoVivo } from '../useAoVivo'
import type { AoVivo } from '../useAoVivo'
import { FRASE_SEM_CONEXAO_DIRETA, TEXTO_SEM_TRAVA } from './textosDoVideo'
import { RegistroDeAcoes } from './RegistroDeAcoes'
import { VERSAO_DO_APP } from '../versao'

/** Enquanto um código vale, a lista de dispositivos é consultada de 3 em 3 s para ver o pareamento (D5). */
export const INTERVALO_DA_CONSULTA_MS = 3000

/** Validade do código no banco (D2: 2 min); vale quando o `expiraEm` do servidor não é crível (relógio do computador errado). */
const VALIDADE_DO_CODIGO_MS = 120_000

/** Frases fixas da aba (nenhuma vem do servidor nem de um erro). */
export const TEXTO_DA_ABA_AO_VIVO = Object.freeze({
  titulo: 'Dispositivos',
  carregando: 'Carregando os dispositivos…',
  naoCarregou: 'Não foi possível carregar os dispositivos.',
  nenhum: 'Nenhum dispositivo cadastrado. Gere um link ou um QR abaixo.',
  pareieACamera: 'Pareie a câmera antes.',
  gerando: 'Gerando o código…',
  naoGerou: 'Não foi possível gerar o código. Tente de novo.',
  expirou: 'O código expirou.',
  copiado: 'Link copiado.',
  naoCopiou: 'Não foi possível copiar; selecione o link e copie.',
  pareadoSemAviso: 'Pareado. O aviso à sessão antiga não saiu pelo canal; o corte dela vem em até 10 minutos.',
  revogado: 'Dispositivo revogado.',
  revogadoSemCanal: 'Revogado no banco. O aviso pelo canal não saiu; o corte do canal vem em até 10 minutos.',
  naoRevogou: 'Não foi possível revogar. Tente de novo.',
  /** O `obs_camera` ativo mostra outra câmera (só pela API; PLA-005, revisão 4, N16): a aba não gera link. */
  outraCamera: 'A câmera do OBS está ligada a outra câmera. Revogue a câmera do OBS e gere um link novo.',
  /** `23505` de `dispositivos_um_obs_camera_ativo` numa corrida (PLA-005, D2): frase defensiva. */
  obsCameraDuplicada: 'Já existe uma câmera do OBS ativa. Revogue-a antes.',
  /** Onde a câmera reconhece os gestos (PLA-006, D5): o seletor de cada câmera e as respostas. */
  reconhecerGestos: 'Reconhecer gestos',
  noCelular: 'no celular',
  noComputador: 'no computador',
  reconhecimentoMudou: 'Onde reconhecer os gestos mudou.',
  reconhecimentoSemAviso: 'Mudou no banco, mas o aviso pelo canal não saiu; a câmera relê ao reconectar.',
  naoMudouReconhecimento: 'Não foi possível mudar onde os gestos são reconhecidos. Tente de novo.',
} as const)

/**
 * Frases curtas da situação dos gestos na lista e no checklist (PLA-006, D12): fixas, nenhuma vem da presença. `sugestao`
 * acompanha `lento` e `sem_suporte` no celular (DES-001 §4.2: o computador é a saída). Desde o VER-067 (I4, mudança da
 * D12), a lista acrescenta a `reconhecendo` os dois números da presença (`TEXTO_DOS_NUMEROS_DOS_GESTOS`); o checklist não.
 */
export const TEXTO_DA_SITUACAO_DOS_GESTOS = Object.freeze({
  desligados: 'desligados',
  outro_aparelho: 'no outro aparelho',
  aguardando_video: 'aguardando o vídeo',
  carregando: 'carregando o reconhecedor',
  reconhecendo: 'reconhecendo',
  lento: 'lento neste aparelho',
  sem_suporte: 'sem suporte neste aparelho',
  falhou: 'o reconhecedor falhou',
  rotulo: 'Gestos',
  sugestao: 'reconheça no computador',
} satisfies Record<EstadoDosGestos, string> & Record<string, string>)

/** A frase da situação dos gestos de um aparelho: no celular, `lento` e `sem_suporte` levam a sugestão do computador. */
export function fraseDosGestos(lado: LadoDoVideo, estado: EstadoDosGestos): string {
  const frase = TEXTO_DA_SITUACAO_DOS_GESTOS[estado]
  return lado === 'camera' && (estado === 'lento' || estado === 'sem_suporte') ? `${frase} · ${TEXTO_DA_SITUACAO_DOS_GESTOS.sugestao}` : frase
}

/**
 * Os números da situação dos gestos na lista (VER-067, I4; mudança da D12): o texto em volta é fixo; o número vem da
 * presença já validada (`lerSituacaoDosGestos`: finito e não negativo, ou `null`) e é arredondado aqui.
 */
export const TEXTO_DOS_NUMEROS_DOS_GESTOS = Object.freeze({
  quadrosPorSegundo: (n: number): string => `${n} quadros/s`,
  msPorQuadro: (n: number): string => `${n} ms por quadro`,
})

/** Só um número finito e não negativo, arredondado (defesa em profundidade sobre o leitor da presença); senão, nada. */
function numeroDosGestos(n: number | null): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}

/**
 * A linha da situação dos gestos de um aparelho na lista (VER-067, I4): "Gestos: <frase>" e, só com `reconhecendo`,
 * "· N quadros/s · M ms por quadro" (cada número só quando há; texto puro, o React escapa). É o número que o passo 6 do
 * responsável anota e que distingue o reconhecedor que não lê (ms nulo com "reconhecendo") do que só está lento.
 */
export function linhaDosGestos(lado: LadoDoVideo, s: SituacaoDosGestos): string {
  const partes = [fraseDosGestos(lado, s.estado)]
  if (s.estado === 'reconhecendo') {
    const quadros = numeroDosGestos(s.quadrosPorSegundo)
    const ms = numeroDosGestos(s.msPorQuadro)
    if (quadros !== null) partes.push(TEXTO_DOS_NUMEROS_DOS_GESTOS.quadrosPorSegundo(quadros))
    if (ms !== null) partes.push(TEXTO_DOS_NUMEROS_DOS_GESTOS.msPorQuadro(ms))
  }
  return `${TEXTO_DA_SITUACAO_DOS_GESTOS.rotulo}: ${partes.join(' · ')}`
}

/**
 * Frases curtas da situação do vídeo na lista de dispositivos (PLA-005 D13): fixas, nenhuma vem da presença; a bateria
 * é o único número, arredondado aqui. `aguardando_par` e `sem_video_direto` dependem do lado (`camera` ou `obs_camera`).
 */
export const TEXTO_DO_VIDEO = Object.freeze({
  aguardando_toque: 'aguardando toque',
  aguardando_episodio: 'aguardando episódio',
  conectando: 'conectando',
  conectado: 'vídeo chegando',
  sem_conexao_direta: 'sem conexão direta',
  sem_permissao: 'sem permissão da câmera',
  sem_camera: 'sem câmera traseira',
  inseguro: 'endereço sem https',
  sinal_grande: 'sinal grande demais',
  aguardandoPar: Object.freeze({ camera: 'aguardando a câmera do OBS', obs_camera: 'aguardando o celular' }),
  semVideoDireto: Object.freeze({ camera: 'navegador sem vídeo direto (WebRTC)', obs_camera: 'Fonte do OBS sem vídeo direto (WebRTC)' }),
  semTrava: 'tela pode apagar',
  bateria: (porcento: number): string => `bateria ${porcento}%`,
} satisfies Record<Exclude<EstadoDoVideo, 'aguardando_par' | 'sem_video_direto'>, string> & Record<string, unknown>)

/** Os dois lados do vídeo (os tipos cuja presença leva `video`). */
type LadoDoVideo = 'camera' | 'obs_camera'

/** A frase curta de uma situação do vídeo, do lado que a publicou. */
export function fraseDoVideo(lado: LadoDoVideo, estado: EstadoDoVideo): string {
  if (estado === 'aguardando_par') return TEXTO_DO_VIDEO.aguardandoPar[lado]
  if (estado === 'sem_video_direto') return TEXTO_DO_VIDEO.semVideoDireto[lado]
  return TEXTO_DO_VIDEO[estado]
}

/** A situação inteira na lista: a frase, "tela pode apagar" (só sem trava) e a bateria, quando o aparelho informa. */
function frasesDoVideo(lado: LadoDoVideo, v: SituacaoDoVideo): string {
  const partes = [fraseDoVideo(lado, v.estado)]
  if (v.telaLigada === 'sem_trava') partes.push(TEXTO_DO_VIDEO.semTrava)
  if (v.bateria !== null) partes.push(TEXTO_DO_VIDEO.bateria(Math.round(v.bateria * 100)))
  return partes.join(' · ')
}

/** Frases fixas da seção Episódio (Tarefa 9; D7, D12). Nenhuma vem do servidor; o título entra como texto React. */
export const TEXTO_DO_EPISODIO = Object.freeze({
  titulo: 'Episódio',
  carregando: 'Carregando o episódio…',
  falhaAoCarregar: 'Não foi possível carregar o episódio; tentando de novo.',
  nenhum: 'Nenhum episódio no ar nem em teste.',
  aoVivo: 'Ao vivo',
  modoTeste: 'Modo teste',
  escolha: 'Rascunho para testar ou iniciar',
  semRascunho: 'Nenhum rascunho. Crie um episódio na aba Episódios.',
  naoCarregou: 'Não foi possível carregar os episódios.',
  usarNoTeste: 'Usar no modo teste',
  sairDoTeste: 'Sair do modo teste',
  iniciar: 'Iniciar o ao vivo',
  encerrar: 'Encerrar o ao vivo',
  confirmarInicio: 'Confirmar início',
  confirmarEncerramento: 'Confirmar encerramento',
  testeLigado: 'Modo teste ligado.',
  testeDesligado: 'Modo teste desligado.',
  iniciado: 'Ao vivo iniciado.',
  encerrado: 'Ao vivo encerrado.',
  semAviso: 'Feito no banco, mas o aviso pelo canal não saiu. Se o palco ou o /controle não mudarem, recarregue-os.',
  duplicado: 'Já existe um episódio ao vivo.',
  estadoInvalido: 'O episódio mudou de estado; a lista foi recarregada.',
  mudou: 'Os episódios ou o seu papel mudaram; conferindo de novo.',
  naoConcluiu: 'Não foi possível concluir. Tente de novo.',
} as const)

/** A versão mínima como a tela a escreve (`30.2.0` → `30.2`). */
const MINIMA_NA_TELA = VERSAO_MINIMA_DO_OBS.replace(/\.0$/, '')

/** Frases fixas do checklist (D13; DES-001 §10.4). Versões vindas do palco entram como texto React. */
export const TEXTO_DO_CHECKLIST = Object.freeze({
  titulo: 'Checklist',
  fixo: 'Antes de começar',
  automatico: 'Conferência automática',
  itensFixos: Object.freeze([
    'Acordar o projeto no Supabase, se estiver pausado.',
    'No OBS: Replay Buffer e gravação (Hybrid MP4) iniciados; Fontes /obs/palco (ADVANCED) e /obs/camera em todas as cenas, por referência; servidor WebSocket ligado, com a senha informada no palco.',
    'No celular de gravação: tela sempre ligada, sem economia de bateria, no carregador.',
    'Conferir a câmera e as Fontes conectadas; testar no modo teste; iniciar o ao vivo.',
  ] as const),
  palco: 'Palco conectado',
  palcoAusente: 'Palco não conectado',
  obsDesconhecido: 'Situação do OBS desconhecida.',
  obs: 'OBS detectado',
  obsAusente: 'OBS não detectado',
  nivel: 'Nível de controle Avançado ou mais',
  nivelBaixo: 'Dê acesso Avançado à Fonte do palco',
  websocket: Object.freeze({
    conectado: 'obs-websocket conectado',
    senha_errada: 'Senha do obs-websocket errada: confira no palco (tecla c no Interagir).',
    sem_conexao: 'obs-websocket sem conexão: ligue o servidor WebSocket do OBS.',
    desligado: 'obs-websocket não configurado no palco.',
  } satisfies Record<SituacaoDoObs['websocket'], string>),
  abaixoDaMinima: `OBS abaixo de ${MINIMA_NA_TELA}`,
  versaoDesconhecida: 'Versão do OBS desconhecida',
  replay: 'Replay Buffer ativo',
  replayParado: 'Replay Buffer parado',
  replayDesconhecido: 'Replay Buffer: situação desconhecida',
  gravacao: 'Gravação em andamento',
  gravacaoParada: 'Gravação parada',
  gravacaoDesconhecida: 'Gravação: situação desconhecida',
  // Vídeo (PLA-005 D13, desde a E4): os dois itens que substituem "Câmera conectada" (informativo até a E4)
  video: 'Vídeo da câmera no OBS',
  videoSemObsCamera: 'Gere o link da câmera do OBS',
  videoSemCamera: 'Vídeo da câmera no OBS: pareie a câmera antes',
  videoObsAusente: 'Vídeo da câmera no OBS: a Fonte /obs/camera não está conectada',
  videoCelularAusente: 'Vídeo da câmera no OBS: o celular de gravação não está conectado',
  videoDesconhecido: 'Vídeo da câmera no OBS: situação desconhecida',
  videoPendente: (frase: string): string => `Vídeo da câmera no OBS: ${frase}`,
  tela: 'Tela do celular ligada',
  telaAusente: 'Tela do celular: a câmera não está conectada',
  telaDesconhecida: 'Tela do celular: situação desconhecida',
  /** Sem a trava de tela: as instruções do DES-001 §10.4, item 3 (as mesmas do `/camera`, `TEXTO_SEM_TRAVA`, VER-056). */
  telaSemTrava: `Tela do celular pode apagar. ${TEXTO_SEM_TRAVA.iphone} ${TEXTO_SEM_TRAVA.android}`,
  // Gestos (PLA-006, D7, D12, desde a E5): só com episódio ativo; o valor do estado no ar e, ligado, o aparelho que reconhece
  gestosDesconhecidos: 'Gestos: situação desconhecida',
  gestosDesligados: 'Gestos desligados',
  gestosLigados: (frase: string): string => `Gestos ligados: ${frase}`,
  gestosSemAparelho: 'Gestos ligados: o aparelho que reconhece não está conectado',
  gestosSemSituacao: 'Gestos ligados: situação do aparelho que reconhece desconhecida',
  pronto: 'pronto',
  pendente: 'pendente',
})

const ROTULO_DA_SITUACAO: Readonly<Record<ReturnType<typeof situacaoDoDispositivo>, string>> = {
  conectado: 'Conectado',
  desconectado: 'Desconectado',
  revogado: 'Revogado',
  nunca_pareado: 'Nunca pareado',
}

/** Rótulo de um dispositivo novo de cada tipo (o painel cria um só de cada, DES-001 §10.2). */
const ROTULO_NOVO: Readonly<Record<TipoDeDispositivo, string>> = {
  camera: 'Celular de gravação',
  obs_palco: 'Palco do OBS',
  obs_camera: 'Câmera do OBS',
}

/** Botão que gera o código de cada tipo e rótulo do campo do link. */
const ACAO_DO_TIPO: Readonly<Record<TipoDeDispositivo, string>> = {
  camera: 'Parear câmera',
  obs_palco: 'Link do palco (OBS)',
  obs_camera: 'Link da câmera do OBS',
}
const ROTULO_DO_LINK: Readonly<Record<TipoDeDispositivo, string>> = {
  camera: 'Link da câmera',
  obs_palco: 'Link do palco (OBS)',
  obs_camera: 'Link da câmera do OBS',
}

/** Frase quando o pareamento aparece na lista. */
const CONECTADO: Readonly<Record<TipoDeDispositivo, string>> = {
  camera: '📷 Câmera conectada',
  obs_palco: '🖥️ Palco conectado',
  obs_camera: '🎥 Câmera do OBS conectada',
}

const ORDEM_DOS_TIPOS: readonly TipoDeDispositivo[] = ['camera', 'obs_palco', 'obs_camera']

/** O código só existe aqui, no estado do componente (D3): some ao expirar, ao parear, ao revogar e ao sair da aba. */
interface CodigoNaTela {
  tipo: TipoDeDispositivo
  dispositivoId: string
  link: string
  /** QR só para a câmera (o celular lê); os do OBS são colados na Fonte. */
  matriz: boolean[][] | null
  /** Instante local em que deixa de valer. */
  fim: number
  /** Sessão anônima do dispositivo quando o código foi gerado: se mudar, houve pareamento, e ela é avisada (D5). */
  antigo: string | null
}

type Pareamento =
  | { estado: 'nenhum' }
  | { estado: 'gerando'; tipo: TipoDeDispositivo }
  | { estado: 'valendo'; codigo: CodigoNaTela }
  | { estado: 'expirou'; tipo: TipoDeDispositivo }
  | { estado: 'pareado'; tipo: TipoDeDispositivo }

type Carga = { tipo: 'carregando' } | { tipo: 'pronta'; lista: Dispositivo[] } | { tipo: 'falha' }
/** A presença de um dispositivo em `estudio` (a de membro fica de fora). */
type PresencaDeDispositivo = Exclude<PresencaNoEstudio, { tipo: 'membro' }>
type Aviso = { tom: 'info' | 'erro'; texto: string }

/** Um item da conferência automática: pronto ou pendente (desde a E4 nenhum é só informativo). */
export interface ItemDoChecklist {
  texto: string
  situacao: 'pronto' | 'pendente'
}

/**
 * Os itens automáticos do checklist (D13) a partir do palco na presença de `estudio` (`undefined` = palco
 * fora; `null` = palco sem situação do OBS), seguidos dos itens do vídeo (`itensDoVideo`). Avançado = nível 4
 * (`NIVEL_DE_CONTROLE.ADVANCED`); a versão só vale com o obs-websocket conectado (sem ele, "desconhecida" e a do
 * plugin como indicação).
 */
export function itensDoChecklist(palco: SituacaoDoObs | null | undefined, video: readonly ItemDoChecklist[]): ItemDoChecklist[] {
  const T = TEXTO_DO_CHECKLIST
  if (palco === undefined) return [{ texto: T.palcoAusente, situacao: 'pendente' }, { texto: T.obsDesconhecido, situacao: 'pendente' }, ...video]
  const conectado: ItemDoChecklist = { texto: T.palco, situacao: 'pronto' }
  if (palco === null) return [conectado, { texto: T.obsDesconhecido, situacao: 'pendente' }, ...video]
  const sim = (ok: boolean, pronto: string, pendente: string): ItemDoChecklist => (ok ? { texto: pronto, situacao: 'pronto' } : { texto: pendente, situacao: 'pendente' })
  const triplo = (v: boolean | null, pronto: string, parado: string, desconhecido: string): ItemDoChecklist =>
    v === true ? { texto: pronto, situacao: 'pronto' } : { texto: v === false ? parado : desconhecido, situacao: 'pendente' }
  const atende = palco.websocket === 'conectado' ? versaoAtende(palco.versaoObs) : null
  const versao: ItemDoChecklist =
    atende === true
      ? { texto: `OBS ${palco.versaoObs ?? ''}`, situacao: 'pronto' }
      : atende === false
        ? { texto: T.abaixoDaMinima, situacao: 'pendente' }
        : { texto: palco.versaoDoPlugin === null ? T.versaoDesconhecida : `${T.versaoDesconhecida} (plugin do navegador ${palco.versaoDoPlugin})`, situacao: 'pendente' }
  return [
    conectado,
    sim(palco.navegador, T.obs, T.obsAusente),
    sim(palco.nivel !== null && palco.nivel >= NIVEL_DE_CONTROLE.ADVANCED, T.nivel, T.nivelBaixo),
    { texto: T.websocket[palco.websocket], situacao: palco.websocket === 'conectado' ? 'pronto' : 'pendente' },
    versao,
    triplo(palco.replayBuffer, T.replay, T.replayParado, T.replayDesconhecido),
    triplo(palco.gravando, T.gravacao, T.gravacaoParada, T.gravacaoDesconhecida),
    ...video,
  ]
}

/**
 * O `obs_camera` que o "Link da câmera do OBS" usa (PLA-005 D2; revisão 4, N16). A câmera da aba é `existente(lista,
 * 'camera')`; o banco tem no máximo um `obs_camera` não revogado (`dispositivos_um_obs_camera_ativo`, VER-050):
 * - ativo e ligado a esta câmera → reaproveitado (parear de novo avisa a sessão antiga);
 * - ativo e ligado a **outra** câmera (só pela API) → `outra_camera`: nada é gerado, e a aba pede para revogá-lo;
 * - nenhum ativo → o revogado **desta** câmera, se houver (parear de novo limpa a revogação), senão um novo. Um
 *   revogado de outra câmera nunca é reaproveitado: voltaria ligado à câmera errada.
 */
export type ObsCameraDaAba =
  | { tipo: 'sem_camera' }
  | { tipo: 'outra_camera'; obs: Dispositivo }
  | { tipo: 'reaproveitar'; camera: Dispositivo; obs: Dispositivo }
  | { tipo: 'novo'; camera: Dispositivo }

export function obsCameraDaAba(lista: readonly Dispositivo[]): ObsCameraDaAba {
  const camera = existente(lista, 'camera')
  if (camera === null) return { tipo: 'sem_camera' }
  const ativo = lista.find((d) => d.tipo === 'obs_camera' && d.revogadoEm === null)
  if (ativo !== undefined) return ativo.cameraId === camera.id ? { tipo: 'reaproveitar', camera, obs: ativo } : { tipo: 'outra_camera', obs: ativo }
  const revogado = lista.find((d) => d.tipo === 'obs_camera' && d.cameraId === camera.id)
  return revogado === undefined ? { tipo: 'novo', camera } : { tipo: 'reaproveitar', camera, obs: revogado }
}

/** Um lado do vídeo na presença: `undefined` = fora (sem a sessão atual); `null` = presente sem a situação do vídeo. */
export type LadoNaPresenca = SituacaoDoVideo | null | undefined

/** Situações do `obs_camera` que já são a causa (o par existe, e o problema é a conexão ou a Fonte). */
const CAUSAS_DO_OBS: ReadonlySet<EstadoDoVideo> = new Set(['sem_conexao_direta', 'sinal_grande', 'sem_video_direto'])
/** Situações da câmera que não explicam nada sozinhas (o celular está tentando ou esperando o outro lado). */
const ESPERAS_DA_CAMERA: ReadonlySet<EstadoDoVideo> = new Set(['conectado', 'conectando', 'aguardando_par'])

/**
 * Os dois itens do vídeo no checklist (PLA-005 D13; DES-001 §10.4, item 3), a partir do `obs_camera` da aba e da
 * presença da câmera e do `obs_camera` atuais:
 * - **"Vídeo da câmera no OBS"**: pronto só com o `obs_camera` (ligado a esta câmera e pareado) em `conectado`;
 *   pendente com o que fazer (parear a câmera, gerar o link, revogar o da outra câmera) ou com a causa: a do
 *   `obs_camera` quando ela já é a causa; senão a da câmera, quando a câmera não está só esperando; senão o lado
 *   ausente; senão a situação do `obs_camera`. `sem_conexao_direta` leva a instrução de rede do `/camera` (D6).
 * - **"Tela do celular ligada"**: pronto com a trava (`travada`); `sem_trava` → pendente com as instruções; câmera
 *   fora ou sem situação → pendente.
 */
export function itensDoVideo(vinculo: ObsCameraDaAba, camera: LadoNaPresenca, obs: LadoNaPresenca): ItemDoChecklist[] {
  const T = TEXTO_DO_CHECKLIST
  const pendente = (texto: string): ItemDoChecklist => ({ texto, situacao: 'pendente' })
  const causa = (lado: LadoDoVideo, estado: EstadoDoVideo): ItemDoChecklist =>
    pendente(estado === 'sem_conexao_direta' ? T.videoPendente(FRASE_SEM_CONEXAO_DIRETA) : T.videoPendente(fraseDoVideo(lado, estado)))
  const video = ((): ItemDoChecklist => {
    if (vinculo.tipo === 'sem_camera') return pendente(T.videoSemCamera)
    if (vinculo.tipo === 'outra_camera') return pendente(TEXTO_DA_ABA_AO_VIVO.outraCamera)
    if (vinculo.tipo === 'novo' || vinculo.obs.revogadoEm !== null || vinculo.obs.pareadoEm === null) return pendente(T.videoSemObsCamera)
    if (obs === undefined) return pendente(T.videoObsAusente)
    if (obs !== null && obs.estado === 'conectado') return { texto: T.video, situacao: 'pronto' }
    if (obs !== null && CAUSAS_DO_OBS.has(obs.estado)) return causa('obs_camera', obs.estado)
    if (camera !== undefined && camera !== null && !ESPERAS_DA_CAMERA.has(camera.estado)) return causa('camera', camera.estado)
    if (camera === undefined) return pendente(T.videoCelularAusente)
    return obs === null ? pendente(T.videoDesconhecido) : causa('obs_camera', obs.estado)
  })()
  const tela: ItemDoChecklist =
    camera === undefined
      ? pendente(T.telaAusente)
      : camera === null || camera.telaLigada === null
        ? pendente(T.telaDesconhecida)
        : camera.telaLigada === 'sem_trava'
          ? pendente(T.telaSemTrava)
          : { texto: T.tela, situacao: 'pronto' }
  return [video, tela]
}

/** O aparelho que reconhece na presença: `undefined` = fora (ou revogado, ou sem câmera); `null` = presente sem `gestos`. */
export type GestosNaPresenca = SituacaoDosGestos | null | undefined

/**
 * O item "Gestos" do checklist (PLA-006, D7, D12; só com episódio ativo): sem estado no ar → desconhecido; desligados →
 * pronto (é uma escolha; o toque continua); ligados → a situação do aparelho que reconhece (o celular, ou o `obs_camera`
 * desta câmera com `reconhecer_no = computador`): pronto só `reconhecendo`.
 */
export function itemDosGestos(gestosLigados: boolean | null, lado: LadoDoVideo, aparelho: GestosNaPresenca): ItemDoChecklist {
  const T = TEXTO_DO_CHECKLIST
  if (gestosLigados === null) return { texto: T.gestosDesconhecidos, situacao: 'pendente' }
  if (!gestosLigados) return { texto: T.gestosDesligados, situacao: 'pronto' }
  if (aparelho === undefined) return { texto: T.gestosSemAparelho, situacao: 'pendente' }
  if (aparelho === null) return { texto: T.gestosSemSituacao, situacao: 'pendente' }
  return { texto: T.gestosLigados(fraseDosGestos(lado, aparelho.estado)), situacao: aparelho.estado === 'reconhecendo' ? 'pronto' : 'pendente' }
}

function pedeReavaliacao(erro: unknown): boolean {
  return erro instanceof ErroDoAoVivo && (erro.motivo === 'negado' || erro.motivo === 'sessao_expirada')
}

/**
 * O dispositivo de um tipo que o painel reaproveita: o primeiro não revogado; senão, o primeiro (parear de novo limpa a
 * revogação). Usado para a câmera e o palco; o `obs_camera` tem regra própria (`obsCameraDaAba`).
 */
function existente(lista: readonly Dispositivo[], tipo: TipoDeDispositivo): Dispositivo | null {
  const doTipo = lista.filter((d) => d.tipo === tipo)
  return doTipo.find((d) => d.revogadoEm === null) ?? doTipo[0] ?? null
}

/** `m:ss` arredondando para cima (2:00 no começo, 0:01 no último segundo). */
function minutosESegundos(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Aba Ao vivo, parte 1 (PLA-004, Tarefa 8; D3, D5, D11; DES-001 §9, §10.2): os dispositivos com tipo,
 * rótulo (texto React) e situação (presença de `estudio` com a sessão atual do dispositivo), o
 * pareamento e a revogação.
 * - "Parear câmera" reaproveita a câmera cadastrada (`dispositivoId`); sem câmera, cria uma. Os links
 *   do OBS fazem o mesmo com o palco e a câmera do OBS; a câmera do OBS exige uma câmera (`cameraId`).
 * - O código vive só no estado deste componente (nunca em armazenamento, `console` ou URL de servidor):
 *   aparece no fragmento do link e no QR, conta 2 min e some ao expirar, ao parear, ao revogar o
 *   dispositivo e ao desmontar (sair da aba).
 * - Enquanto vale, a lista é consultada a cada 3 s; quando a sessão do dispositivo muda da guardada
 *   ao gerar o código, é pareamento: a sessão antiga, se havia, é avisada **uma vez** em `estudio`
 *   (`revogacao`, D5) e a tela diz que conectou.
 * - Revogar pede confirmação, chama `revogar_dispositivo` e avisa em `estudio` (`revogacao` da sessão
 *   devolvida e `dispositivo_mudou`); sem canal, diz que valeu no banco e que o corte vem em até 10 min.
 * O `estudio` é o do painel (aberto uma vez lá); esta aba não abre canal.
 *
 * Parte 2 (Tarefa 9; D7, D12, D13): o `useAoVivo` da aba recebe o `estudio` do painel (uma alça só, I3) e
 * a janela de perda dele (um `reavaliar()` por renovação de token); abaixo dos dispositivos vêm as seções
 * Episódio (`SecaoDoEpisodio`), Checklist (`ChecklistDoAoVivo`) e Comandos (`PainelDeComandos`, só com
 * episódio ativo). Um `dispositivo_mudou` de outro painel recarrega a lista (VER-042, Riscos).
 *
 * Parte 3 (PLA-005, Tarefa 6; D13, D2; revisão 4, N16): a câmera e o `obs_camera` conectados mostram na lista a
 * situação do vídeo da presença (frases fixas, `TEXTO_DO_VIDEO`); no checklist, "Câmera conectada" (informativo) dá
 * lugar a "Vídeo da câmera no OBS" e "Tela do celular ligada" (`itensDoVideo`). O "Link da câmera do OBS" reaproveita
 * só o `obs_camera` desta câmera (`obsCameraDaAba`): com o ativo ligado a outra câmera, nada é gerado e a aba pede para
 * revogá-lo (a linha dele ganha "Revogar" mesmo nunca pareada); o `23505` de uma corrida vira a frase defensiva da D2.
 *
 * Parte 4 (PLA-006, Tarefa 7; D5, D7, D12): na lista, cada câmera não revogada ganha o seletor "Reconhecer gestos" (no
 * celular, o padrão, ou no computador: `definir_reconhecimento` e depois `dispositivo_mudou` em `estudio`), e a câmera e o
 * `obs_camera` conectados mostram a situação dos gestos da presença (frases fixas, `TEXTO_DA_SITUACAO_DOS_GESTOS`; com
 * `reconhecendo`, também quadros/s e ms por quadro, `linhaDosGestos`, desde o VER-067); com episódio, o checklist ganha o
 * item "Gestos" (`itemDosGestos`), e os Comandos trazem o interruptor (o `PainelDeComandos`).
 */
export function AbaAoVivo({
  repo,
  estudio,
  estadoDoEstudio,
  canais,
  preparacao,
  usuario,
  papel,
  aoVoltarAVer,
  aoPerderCanal,
  origem,
  reavaliar,
  copiar,
  registro,
}: {
  repo: RepositorioDoAoVivo
  estudio: CanalDoEstudio | null
  /** O estado do `estudio` do painel (`useEstudio`), passado ao `useAoVivo` junto com a alça. */
  estadoDoEstudio: EstadoDoCanal
  /** A fábrica de canais do cliente de membro (o `:controle` e o `:estado` do episódio ativo, VER-047). */
  canais: FabricaDeCanais
  preparacao: ServicosDePreparacao
  usuario: UsuarioDaSessao
  papel: Papel
  aoVoltarAVer: Dependencias['aoVoltarAVer']
  /** A janela de perda do painel (`useUmaReavaliacaoPorPerda`); sem ela, o `useAoVivo` usa a dele. */
  aoPerderCanal?: () => void
  origem: string
  reavaliar: () => void
  /** Escreve na área de transferência; `null` quando o navegador não oferece (o campo fica selecionável). */
  copiar: ((texto: string) => Promise<void>) | null
  /** A leitura do registro de ações (PLA-007, D5; Tarefa 5): o `RegistroDeAcoes` abaixo dos comandos. */
  registro: LeitorDoRegistro
}): ReactNode {
  const [carga, setCarga] = useState<Carga>({ tipo: 'carregando' })
  const [pareamento, setPareamento] = useState<Pareamento>({ estado: 'nenhum' })
  const [agora, setAgora] = useState(() => Date.now())
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [confirmando, setConfirmando] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  /**
   * Presença de `estudio` dos dispositivos: chave `<sessão> <dispositivo>` → a presença declarada (o tipo, a situação do
   * OBS, só do palco, e a do vídeo, só da câmera e do `obs_camera`; já validadas pelo adaptador, `lerPresenca`).
   */
  const [presentes, setPresentes] = useState<{ alca: CanalDoEstudio | null; chaves: ReadonlyMap<string, PresencaDeDispositivo> }>({ alca: null, chaves: new Map() })
  // a sonda do projeto só aqui (PLA-007, D15): o `/controle` não consulta de tempos em tempos
  const av = useAoVivo({ repo, preparacao, canais, usuario, papel, reavaliar, aoVoltarAVer, estudio: { estudio, estado: estadoDoEstudio }, aoPerderCanal, sondarProjeto: true })
  /**
   * Só a versão de cada presença de aparelho, inclusive a que o leitor estrito recusou (PLA-007, D7; revisão 2, R1-I2): a
   * alça `aoVersoes` do `estudio` (a presença de membro e a versão ilegível já ficam de fora no adaptador).
   */
  const [versoes, setVersoes] = useState<{ alca: CanalDoEstudio | null; lista: readonly { usuario: string; versao: Versao }[] }>({ alca: null, lista: [] })
  /** O relógio do checklist (D8): o tique de `TIQUE_DO_CHECKLIST_MS` reavalia o item do projeto. */
  const [relogio, setRelogio] = useState(() => Date.now())
  /** As marcações dos itens fixos (D8): só na memória da aba, por episódio (trocar de episódio ou sair da aba zera). */
  const [marcacoes, setMarcacoes] = useState<{ chave: string | null; marcados: ReadonlySet<number> }>({ chave: null, marcados: new Set() })
  /** As ações do registro carregadas na tela, do episódio de `chave` (só a contagem vai ao resumo do ensaio, D9). */
  const [acoesNaTela, setAcoesNaTela] = useState<{ chave: string | null; entradas: readonly EntradaDoRegistro[] }>({ chave: null, entradas: [] })
  /** Uma ação no episódio em curso (do clique até a nova consulta terminar): os comandos ficam desabilitados (rodada 1, I1). */
  const [episodioOcupado, setEpisodioOcupado] = useState(false)
  /** Onde reconhecer, pedido e ainda sem resposta (câmera → local): o seletor mostra o pedido e fica desabilitado. */
  const [reconhecimentoPedido, setReconhecimentoPedido] = useState<{ cameraId: string; local: 'celular' | 'computador' } | null>(null)
  const prefixo = useId()

  const montada = useRef(true)
  const ultimaLeitura = useRef(0)
  const ultimaGeracao = useRef(0)
  const reavaliarAtual = useRef(reavaliar)
  const estudioAtual = useRef(estudio)
  useEffect(() => {
    reavaliarAtual.current = reavaliar
    estudioAtual.current = estudio
  })
  useEffect(() => {
    montada.current = true
    return () => {
      montada.current = false
    }
  }, [])

  const enviarNoEstudio = useCallback(async (m: MensagemDoEstudio): Promise<RespostaDoEnvio> => {
    const alca = estudioAtual.current
    if (alca === null) return 'falhou'
    try {
      return await alca.enviar(m)
    } catch {
      return 'falhou'
    }
  }, [])

  /** Lê a lista; só a leitura mais recente aplica. Acesso negado ou sessão vencida → `reavaliar()`. */
  const carregar = useCallback(async (): Promise<Dispositivo[] | null> => {
    const numero = ++ultimaLeitura.current
    try {
      const lista = await repo.listarDispositivos()
      if (!montada.current || numero !== ultimaLeitura.current) return null
      setCarga({ tipo: 'pronta', lista })
      return lista
    } catch (erro) {
      if (!montada.current || numero !== ultimaLeitura.current) return null
      setCarga((c) => (c.tipo === 'pronta' ? c : { tipo: 'falha' }))
      if (pedeReavaliacao(erro)) reavaliarAtual.current()
      return null
    }
  }, [repo])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // Presença de `estudio`: chave = sessão (`auth.uid()`) + dispositivo declarado; o valor é a situação do OBS (D13).
  useEffect(() => {
    if (estudio === null) return
    return estudio.aoMudarPresenca((lista) => {
      const chaves = new Map<string, PresencaDeDispositivo>()
      for (const p of lista) if (p.presenca.tipo !== 'membro') chaves.set(`${p.usuario} ${p.presenca.dispositivoId}`, p.presenca)
      setPresentes({ alca: estudio, chaves })
    })
  }, [estudio])

  // PLA-007, D7: as versões das presenças de aparelho (também as recusadas pelo leitor estrito)
  useEffect(() => {
    if (estudio === null) return
    return estudio.aoVersoes((lista) => setVersoes({ alca: estudio, lista }))
  }, [estudio])

  // PLA-007, D8: o tique do checklist (o item do projeto envelhece sem nenhum evento)
  useEffect(() => {
    const tique = setInterval(() => setRelogio(Date.now()), TIQUE_DO_CHECKLIST_MS)
    return () => clearInterval(tique)
  }, [])

  // `dispositivo_mudou` de outro painel (revogação, troca de aparelho): a lista é lida de novo. O que esta aba
  // envia não volta a ela (o eco local não chega à alça que enviou).
  useEffect(() => {
    if (estudio === null) return
    return estudio.aoReceber((m) => {
      if (m.evento === 'dispositivo_mudou') void carregar()
    })
  }, [estudio, carregar])

  // --- código valendo: contagem de 1 em 1 s, expiração na hora certa e consulta de 3 em 3 s ---
  const codigo = pareamento.estado === 'valendo' ? pareamento.codigo : null
  useEffect(() => {
    if (codigo === null) return
    let ativo = true
    let consultando = false
    setAgora(Date.now())
    const relogio = setInterval(() => setAgora(Date.now()), 1000)
    const expira = setTimeout(() => {
      if (ativo) setPareamento((p) => (p.estado === 'valendo' && p.codigo === codigo ? { estado: 'expirou', tipo: codigo.tipo } : p))
    }, Math.max(0, codigo.fim - Date.now()))
    const consulta = setInterval(() => {
      if (consultando) return
      consultando = true
      void (async () => {
        try {
          const lista = await repo.listarDispositivos()
          if (!ativo || !montada.current) return
          setCarga({ tipo: 'pronta', lista })
          const d = lista.find((x) => x.id === codigo.dispositivoId)
          const pareou = d !== undefined && d.revogadoEm === null && d.pareadoEm !== null && d.usuarioAnonimoId !== null && d.usuarioAnonimoId !== codigo.antigo
          if (!pareou) return
          ativo = false // daqui em diante este código não trata mais nada (o aviso sai uma vez)
          setPareamento({ estado: 'pareado', tipo: codigo.tipo })
          setAviso(null)
          if (codigo.antigo !== null) {
            const r = await enviarNoEstudio({ evento: 'revogacao', usuario: codigo.antigo })
            if (r !== 'ok' && montada.current) setAviso({ tom: 'erro', texto: TEXTO_DA_ABA_AO_VIVO.pareadoSemAviso })
          }
        } catch {
          // falha de uma consulta: a próxima tenta de novo enquanto o código vale
        } finally {
          consultando = false
        }
      })()
    }, INTERVALO_DA_CONSULTA_MS)
    return () => {
      ativo = false
      clearInterval(relogio)
      clearTimeout(expira)
      clearInterval(consulta)
    }
  }, [codigo, repo, enviarNoEstudio])

  async function gerar(tipo: TipoDeDispositivo): Promise<void> {
    const minha = ++ultimaGeracao.current
    const atual = () => montada.current && minha === ultimaGeracao.current
    setPareamento({ estado: 'gerando', tipo })
    setAviso(null)
    try {
      // a lista é relida antes: a sessão antiga guardada tem de ser a de agora
      const lista = await repo.listarDispositivos()
      if (!atual()) return
      setCarga({ tipo: 'pronta', lista })
      const vinculo = obsCameraDaAba(lista)
      if (tipo === 'obs_camera' && (vinculo.tipo === 'sem_camera' || vinculo.tipo === 'outra_camera')) {
        setPareamento({ estado: 'nenhum' })
        setAviso({ tom: 'erro', texto: vinculo.tipo === 'sem_camera' ? TEXTO_DA_ABA_AO_VIVO.pareieACamera : TEXTO_DA_ABA_AO_VIVO.outraCamera })
        return
      }
      // a câmera do OBS reaproveitada é só a que exibe esta câmera (`obsCameraDaAba`; revisão 4, N16)
      const reaproveitado =
        tipo === 'camera' ? existente(lista, 'camera') : tipo === 'obs_palco' ? existente(lista, 'obs_palco') : vinculo.tipo === 'reaproveitar' ? vinculo.obs : null
      const r = await repo.criarCodigo({
        tipo,
        rotulo: reaproveitado?.rotulo ?? ROTULO_NOVO[tipo],
        dispositivoId: reaproveitado?.id ?? null,
        cameraId: tipo === 'obs_camera' && reaproveitado === null && vinculo.tipo === 'novo' ? vinculo.camera.id : null,
      })
      if (!atual()) return
      const link = linkDePareamento(origem, tipo, r.codigo)
      const matriz = tipo === 'camera' ? matrizDoQr(link) : null
      // Validade pelo relógio deste computador, limitada aos 2 min do banco (um relógio errado não estica nem zera a contagem).
      const restante = Date.parse(r.expiraEm) - Date.now()
      const fim = Date.now() + (restante > 0 && restante <= VALIDADE_DO_CODIGO_MS ? restante : VALIDADE_DO_CODIGO_MS)
      setAgora(Date.now()) // a primeira pintura do código já conta a partir de agora (o relógio só anda com código na tela)
      setPareamento({ estado: 'valendo', codigo: { tipo, dispositivoId: r.dispositivoId, link, matriz, fim, antigo: reaproveitado?.usuarioAnonimoId ?? null } })
      if (reaproveitado === null) void carregar() // o dispositivo novo aparece na lista
    } catch (erro) {
      if (!atual()) return
      setPareamento({ estado: 'nenhum' })
      // corrida (D2): outro painel criou um `obs_camera` entre a leitura e o pedido; a lista é relida para mostrá-lo
      const duplicada = tipo === 'obs_camera' && erro instanceof ErroDoAoVivo && erro.motivo === 'duplicado'
      setAviso({ tom: 'erro', texto: duplicada ? TEXTO_DA_ABA_AO_VIVO.obsCameraDuplicada : TEXTO_DA_ABA_AO_VIVO.naoGerou })
      if (duplicada) void carregar()
      if (pedeReavaliacao(erro)) reavaliarAtual.current()
    }
  }

  async function revogar(d: Dispositivo): Promise<void> {
    setConfirmando(null)
    setOcupado(true)
    setAviso(null)
    try {
      const { usuario } = await repo.revogar(d.id)
      // o banco apagou os códigos pendentes do dispositivo: o da tela não vale mais
      setPareamento((p) => (p.estado === 'valendo' && p.codigo.dispositivoId === d.id ? { estado: 'nenhum' } : p))
      let avisou = true
      if (usuario !== null) avisou = (await enviarNoEstudio({ evento: 'revogacao', usuario })) === 'ok'
      avisou = (await enviarNoEstudio({ evento: 'dispositivo_mudou', dispositivoId: d.id })) === 'ok' && avisou
      if (!montada.current) return
      setAviso(avisou ? { tom: 'info', texto: TEXTO_DA_ABA_AO_VIVO.revogado } : { tom: 'erro', texto: TEXTO_DA_ABA_AO_VIVO.revogadoSemCanal })
      await carregar()
    } catch (erro) {
      if (!montada.current) return
      setAviso({ tom: 'erro', texto: TEXTO_DA_ABA_AO_VIVO.naoRevogou })
      if (pedeReavaliacao(erro)) reavaliarAtual.current()
    } finally {
      if (montada.current) setOcupado(false)
    }
  }

  /**
   * Onde a câmera reconhece os gestos (PLA-006, D5): `definir_reconhecimento` primeiro e, aceito, `dispositivo_mudou` com o
   * id da câmera em `estudio` (a câmera e o `obs_camera` releem a situação); depois a lista é relida (o seletor mostra o
   * que o banco gravou). Erro → frase fixa, nenhum aviso, o seletor volta ao valor da lista; `negado` → `reavaliar()`.
   */
  async function mudarReconhecimento(d: Dispositivo, local: 'celular' | 'computador'): Promise<void> {
    setReconhecimentoPedido({ cameraId: d.id, local })
    setAviso(null)
    try {
      await repo.definirReconhecimento(d.id, local)
    } catch (erro) {
      if (!montada.current) return
      setReconhecimentoPedido(null)
      setAviso({ tom: 'erro', texto: TEXTO_DA_ABA_AO_VIVO.naoMudouReconhecimento })
      if (pedeReavaliacao(erro)) reavaliarAtual.current()
      return
    }
    const avisou = (await enviarNoEstudio({ evento: 'dispositivo_mudou', dispositivoId: d.id })) === 'ok'
    await carregar()
    if (!montada.current) return
    setReconhecimentoPedido(null)
    setAviso(avisou ? { tom: 'info', texto: TEXTO_DA_ABA_AO_VIVO.reconhecimentoMudou } : { tom: 'erro', texto: TEXTO_DA_ABA_AO_VIVO.reconhecimentoSemAviso })
  }

  async function aoCopiar(link: string): Promise<void> {
    if (copiar === null) return
    try {
      await copiar(link)
      if (montada.current) setAviso({ tom: 'info', texto: TEXTO_DA_ABA_AO_VIVO.copiado })
    } catch {
      if (montada.current) setAviso({ tom: 'erro', texto: TEXTO_DA_ABA_AO_VIVO.naoCopiou })
    }
  }

  const lista = useMemo(
    () => (carga.tipo === 'pronta' ? [...carga.lista].sort((a, b) => ORDEM_DOS_TIPOS.indexOf(a.tipo) - ORDEM_DOS_TIPOS.indexOf(b.tipo)) : []),
    [carga],
  )
  const chaves = presentes.alca !== null && presentes.alca === estudio ? presentes.chaves : null
  const conectados = useMemo(
    () => new Set(chaves === null ? [] : lista.filter((d) => chaves.has(`${d.usuarioAnonimoId} ${d.id}`)).map((d) => d.id)),
    [lista, chaves],
  )
  const vinculo = obsCameraDaAba(lista)
  /** Por que o link da câmera do OBS não pode ser gerado agora (sem câmera; `obs_camera` ativo de outra câmera). */
  const bloqueioDoLink = vinculo.tipo === 'sem_camera' ? TEXTO_DA_ABA_AO_VIVO.pareieACamera : vinculo.tipo === 'outra_camera' ? TEXTO_DA_ABA_AO_VIVO.outraCamera : null
  const idDaDica = `${prefixo}-dica`
  const idDoLink = `${prefixo}-link`
  const gerando = pareamento.estado === 'gerando'
  // O palco e a câmera do checklist são os da lista com a sessão atual na presença (a mesma regra de "Conectado").
  const palcoConectado = lista.find((d) => d.tipo === 'obs_palco' && conectados.has(d.id))
  const situacaoDoPalco = palcoConectado === undefined || chaves === null ? undefined : (chaves.get(`${palcoConectado.usuarioAnonimoId} ${palcoConectado.id}`)?.obs ?? null)
  /**
   * A situação do vídeo de um dispositivo com a sessão atual na presença: `undefined` fora ou revogado (a sessão revogada
   * pode seguir na presença até o corte, e não fala mais pelo aparelho; revisão da Tarefa 6, N1); `null` sem situação (ou
   * com a presença de outro tipo, que não fala por ele). Só a câmera e o `obs_camera` levam `video` (`lerPresenca`).
   */
  const videoDe = (d: Dispositivo | null): LadoNaPresenca => {
    if (d === null || d.revogadoEm !== null || chaves === null || !conectados.has(d.id)) return undefined
    const p = chaves.get(`${d.usuarioAnonimoId} ${d.id}`)
    return p !== undefined && p.tipo === d.tipo && p.video !== undefined ? p.video : null
  }
  const itensDoVideoNaAba = itensDoVideo(vinculo, videoDe(vinculo.tipo === 'sem_camera' ? null : existente(lista, 'camera')), videoDe(vinculo.tipo === 'reaproveitar' ? vinculo.obs : null))
  /** A situação dos gestos de um dispositivo na presença (PLA-006, D12), com a mesma regra de `videoDe`. */
  const gestosDe = (d: Dispositivo | null): GestosNaPresenca => {
    if (d === null || d.revogadoEm !== null || chaves === null || !conectados.has(d.id)) return undefined
    const p = chaves.get(`${d.usuarioAnonimoId} ${d.id}`)
    return p !== undefined && p.tipo === d.tipo && p.gestos !== undefined ? p.gestos : null
  }
  // O aparelho que reconhece (D5): a câmera da aba com `reconhecer_no = celular` (o padrão), ou o `obs_camera` dela
  const cameraDaAba = vinculo.tipo === 'sem_camera' ? null : existente(lista, 'camera')
  const noComputador = cameraDaAba !== null && cameraDaAba.reconhecerNo === 'computador'
  const itensDosGestosNaAba: ItemDoChecklist[] =
    av.episodio === null
      ? []
      : [itemDosGestos(av.gestosLigados, noComputador ? 'obs_camera' : 'camera', gestosDe(noComputador ? (vinculo.tipo === 'reaproveitar' ? vinculo.obs : null) : cameraDaAba))]

  // --- checklist completo (PLA-007, D7, D8, D9; Tarefa 6) ---
  const episodioDaAba = av.episodio?.id ?? null
  // trocar de episódio zera as marcações (ajuste de estado durante o render, como a aba escolhida do painel)
  if (marcacoes.chave !== episodioDaAba) setMarcacoes({ chave: episodioDaAba, marcados: new Set() })
  const marcados = marcacoes.chave === episodioDaAba ? marcacoes.marcados : new Set<number>()
  const versoesAtuais = versoes.alca !== null && versoes.alca === estudio ? versoes.lista : []
  /**
   * A versão de cada sessão de aparelho na presença (chave = `auth.uid()`); várias entradas da mesma sessão: vale a diferente.
   * Só as sessões atuais dos aparelhos não revogados da lista (VER-078, N1): a sessão revogada pode seguir na presença até o
   * corte e não fala mais pelo aparelho (a mesma regra de `videoDe` e de `versaoIgual`).
   */
  const sessoesAtuais = new Set(lista.flatMap((d) => (d.revogadoEm === null && d.usuarioAnonimoId !== null ? [d.usuarioAnonimoId] : [])))
  const versaoDaSessao = new Map<string, Versao>()
  for (const v of versoesAtuais) {
    if (!sessoesAtuais.has(v.usuario)) continue
    if (!versaoDaSessao.has(v.usuario) || v.versao !== VERSAO_DO_APP) versaoDaSessao.set(v.usuario, v.versao)
  }
  /** O aparelho com versão diferente da do painel (`null` = a presença dele não diz a versão). */
  const versaoIgual = (d: Dispositivo): boolean | null => {
    const v = d.usuarioAnonimoId === null ? undefined : versaoDaSessao.get(d.usuarioAnonimoId)
    return v === undefined ? null : v === VERSAO_DO_APP
  }
  const videoDaCamera = videoDe(cameraDaAba)
  // o item da bateria: a câmera fora → `undefined`; presente sem a situação do vídeo → desconhecida (nunca "não informa")
  const bateriaDaCamera = videoDaCamera === undefined ? undefined : videoDaCamera === null ? Number.NaN : videoDaCamera.bateria
  const itensNovos: ItemDoChecklist[] = [
    itemDoProjeto(av.ultimaRespostaEm, Math.max(relogio, av.ultimaRespostaEm ?? relogio)),
    itemDasCenas(situacaoDoPalco === undefined ? undefined : situacaoDoPalco === null ? null : situacaoDoPalco.cenasAusentes),
    // conta pelas versões de `aoVersoes` (sem membro nem versão nula; revisões da T3 e da T4), uma por sessão (revisão da T6, N3),
    // só das sessões atuais dos aparelhos não revogados (VER-078, N1)
    itemDaVersao(VERSAO_DO_APP, [...versaoDaSessao.values()]),
    itemDaBateria(bateriaDaCamera),
  ]
  const automaticos = [...itensDoChecklist(situacaoDoPalco, itensDoVideoNaAba), ...itensDosGestosNaAba, ...itensNovos]
  const resumo = resumoDoChecklist(automaticos, marcados.size, TEXTO_DO_CHECKLIST.itensFixos.length)
  const acoes = acoesNaTela.chave !== null && acoesNaTela.chave === episodioDaAba ? acoesNaTela.entradas : []
  const aoMudarEntradas = useCallback((entradas: readonly EntradaDoRegistro[]) => setAcoesNaTela({ chave: episodioDaAba, entradas }), [episodioDaAba])
  /** O texto do "Copiar resumo do ensaio" (D9), montado na hora do clique: só tipos e situações, nunca rótulo, nome, id ou título. */
  const textoDoResumo = (): string => {
    const dispositivos: DadosDoEnsaio['dispositivos'][number][] = []
    for (const tipo of ORDEM_DOS_TIPOS) {
      const d = tipo === 'obs_camera' ? (vinculo.tipo === 'reaproveitar' ? vinculo.obs : null) : existente(lista, tipo)
      if (d === null) continue
      const conectado = d.revogadoEm === null && conectados.has(d.id)
      dispositivos.push({ tipo, conectado, versaoIgual: versaoIgual(d), video: tipo === 'obs_palco' ? null : (videoDe(d) ?? null), gestos: tipo === 'obs_palco' ? null : (gestosDe(d) ?? null) })
    }
    const fixos = TEXTO_DO_CHECKLIST.itensFixos.map((texto, i): ItemDoChecklist => ({ texto, situacao: marcados.has(i) ? 'pronto' : 'pendente' }))
    return resumoDoEnsaio({ quando: new Date(), versao: VERSAO_DO_APP, modo: av.episodio?.modo ?? null, itens: [...automaticos, ...fixos], dispositivos, acoes })
  }

  return (
    <div className="ao-vivo">
      <div className="dispositivos">
        <h2>{TEXTO_DA_ABA_AO_VIVO.titulo}</h2>
        {aviso !== null && <Mensagem tom={aviso.tom}>{aviso.texto}</Mensagem>}

        {carga.tipo === 'carregando' && <p role="status">{TEXTO_DA_ABA_AO_VIVO.carregando}</p>}
        {carga.tipo === 'falha' && (
          <>
            <Mensagem tom="erro">{TEXTO_DA_ABA_AO_VIVO.naoCarregou}</Mensagem>
            <button
              type="button"
              className="botao botao--contorno"
              onClick={() => {
                setCarga({ tipo: 'carregando' })
                void carregar()
              }}
            >
              Tentar de novo
            </button>
          </>
        )}
        {carga.tipo === 'pronta' && (
          <>
            {lista.length === 0 ? (
              <p>{TEXTO_DA_ABA_AO_VIVO.nenhum}</p>
            ) : (
              <div className="tabela-rolavel">
                <table className="tabela">
                  <caption className="so-leitor">{TEXTO_DA_ABA_AO_VIVO.titulo}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Tipo</th>
                      <th scope="col">Rótulo</th>
                      <th scope="col">Situação</th>
                      <th scope="col">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.map((d) => {
                      const situacao = situacaoDoDispositivo(d, conectados)
                      const video = videoDe(d)
                      const gestos = gestosDe(d)
                      const pedido = reconhecimentoPedido !== null && reconhecimentoPedido.cameraId === d.id ? reconhecimentoPedido.local : null
                      // o `obs_camera` de outra câmera pode ser revogado mesmo nunca pareado: é o que a frase da aba pede
                      const podeRevogar = situacao !== 'revogado' && (situacao !== 'nunca_pareado' || (vinculo.tipo === 'outra_camera' && vinculo.obs.id === d.id))
                      return (
                        <tr key={d.id}>
                          <td>{ROTULO_DO_TIPO[d.tipo]}</td>
                          <td className="dispositivos__rotulo">{d.rotulo}</td>
                          <td>
                            <span className={`dispositivos__situacao dispositivos__situacao--${situacao}`}>{ROTULO_DA_SITUACAO[situacao]}</span>
                            {video != null && d.tipo !== 'obs_palco' && <span className="situacao-do-video">{frasesDoVideo(d.tipo, video)}</span>}
                            {gestos != null && d.tipo !== 'obs_palco' && (
                              <span className="situacao-dos-gestos">{linhaDosGestos(d.tipo, gestos)}</span>
                            )}
                            {d.revogadoEm === null && versaoIgual(d) === false && <span className="dispositivos__versao">{TEXTO_DO_CHECKLIST_COMPLETO.versaoDaLinha}</span>}
                          </td>
                          <td>
                            {d.tipo === 'camera' && d.revogadoEm === null && (
                              <label className="reconhecer-gestos">
                                <span>{TEXTO_DA_ABA_AO_VIVO.reconhecerGestos}</span>
                                <select
                                  value={pedido ?? d.reconhecerNo}
                                  disabled={reconhecimentoPedido !== null}
                                  onChange={(e) => void mudarReconhecimento(d, e.currentTarget.value === 'computador' ? 'computador' : 'celular')}
                                >
                                  <option value="celular">{TEXTO_DA_ABA_AO_VIVO.noCelular}</option>
                                  <option value="computador">{TEXTO_DA_ABA_AO_VIVO.noComputador}</option>
                                </select>
                              </label>
                            )}
                            {!podeRevogar ? null : confirmando === d.id ? (
                              <div className="tabela__acoes">
                                <button type="button" className="botao botao--pequeno" disabled={ocupado || gerando} onClick={() => void revogar(d)}>
                                  Confirmar revogação
                                </button>
                                <button type="button" className="botao botao--pequeno botao--contorno" disabled={ocupado} onClick={() => setConfirmando(null)}>
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <div className="tabela__acoes">
                                <button type="button" className="botao botao--pequeno botao--contorno" disabled={ocupado || gerando} onClick={() => setConfirmando(d.id)}>
                                  Revogar
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="dispositivos__acoes">
              <button type="button" className="botao" disabled={gerando || ocupado} onClick={() => void gerar('camera')}>
                {ACAO_DO_TIPO.camera}
              </button>
              <button type="button" className="botao botao--ciano" disabled={gerando || ocupado} onClick={() => void gerar('obs_palco')}>
                {ACAO_DO_TIPO.obs_palco}
              </button>
              <button
                type="button"
                className="botao botao--ciano"
                disabled={gerando || ocupado || bloqueioDoLink !== null}
                aria-describedby={bloqueioDoLink === null ? undefined : idDaDica}
                onClick={() => void gerar('obs_camera')}
              >
                {ACAO_DO_TIPO.obs_camera}
              </button>
              {bloqueioDoLink !== null && (
                <span id={idDaDica} className="dispositivos__dica">
                  {bloqueioDoLink}
                </span>
              )}
            </div>
          </>
        )}

        {pareamento.estado === 'gerando' && <p role="status">{TEXTO_DA_ABA_AO_VIVO.gerando}</p>}
        {pareamento.estado === 'valendo' && (
          <section className="link-de-pareamento" aria-label="Código de pareamento">
            {pareamento.codigo.matriz !== null && <CodigoQr matriz={pareamento.codigo.matriz} rotulo="QR para parear a câmera" />}
            <div className="campo">
              <label htmlFor={idDoLink}>{ROTULO_DO_LINK[pareamento.codigo.tipo]}</label>
              <input id={idDoLink} type="text" readOnly value={pareamento.codigo.link} spellCheck={false} autoComplete="off" onFocus={(e) => e.currentTarget.select()} />
            </div>
            <div className="link-de-pareamento__rodape">
              <span className="link-de-pareamento__validade">Vale por {minutosESegundos(pareamento.codigo.fim - agora)}</span>
              {copiar !== null && (
                <button type="button" className="botao botao--pequeno botao--contorno" onClick={() => void aoCopiar(pareamento.codigo.link)}>
                  Copiar link
                </button>
              )}
            </div>
          </section>
        )}
        {pareamento.estado === 'expirou' && (
          <div className="link-de-pareamento">
            <p>{TEXTO_DA_ABA_AO_VIVO.expirou}</p>
            <button type="button" className="botao botao--pequeno" disabled={ocupado} onClick={() => void gerar(pareamento.tipo)}>
              Gerar outro
            </button>
          </div>
        )}
        {pareamento.estado === 'pareado' && <Mensagem tom="info">{CONECTADO[pareamento.tipo]}</Mensagem>}
      </div>
      <SecaoDoEpisodio
        preparacao={preparacao}
        repo={repo}
        av={av}
        enviarNoEstudio={enviarNoEstudio}
        reavaliar={reavaliar}
        ocupado={episodioOcupado}
        definirOcupado={setEpisodioOcupado}
        pendencias={resumo.situacao === 'pronto' ? 0 : resumo.pendentes}
      />
      <ChecklistDoAoVivo
        itens={automaticos}
        marcados={marcados}
        aoMarcar={(i, marcado) =>
          setMarcacoes((m) => {
            const novos = new Set(m.chave === episodioDaAba ? m.marcados : [])
            if (marcado) novos.add(i)
            else novos.delete(i)
            return { chave: episodioDaAba, marcados: novos }
          })
        }
        resumo={resumo}
        conferirProjeto={av.conferirProjeto}
        textoDoResumo={textoDoResumo}
        copiar={copiar}
      />
      {av.episodio !== null && <SecaoDosComandos av={av} bloqueado={episodioOcupado} />}
      {/* o registro do episódio ativo, relido pelos eventos do estado no ar (PLA-007, D6; Tarefa 5) */}
      {av.episodio !== null && (
        <RegistroDeAcoes
          leitor={registro}
          episodioId={av.episodio.id}
          aoVivo
          ultimo={av.estadoNoAr?.ultimo ?? null}
          canal={av.canal}
          // a leitura do registro com sucesso também renova o frescor do projeto (D15), e a contagem vai ao resumo (D9)
          aoResponder={av.marcarResposta}
          aoMudarEntradas={aoMudarEntradas}
        />
      )}
    </div>
  )
}

/** Mais recente primeiro (o texto `AAAA-MM-DD` ordena como a data), como na aba Episódios. */
function porData(episodios: readonly Episodio[]): Episodio[] {
  return [...episodios].sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0))
}

/** `AAAA-MM-DD` → `DD/MM/AAAA` (um texto fora do formato aparece como veio). */
function dataNaTela(data: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : data
}

/** O que a seção pede ao banco; `sair` não leva episódio, as outras levam (o tipo garante o `id`). */
type PedidoNoEpisodio = { acao: 'teste' | 'iniciar' | 'encerrar'; id: string } | { acao: 'sair' }
type AcaoNoEpisodio = PedidoNoEpisodio['acao']
type CargaDosEpisodios = { tipo: 'carregando' } | { tipo: 'pronta'; lista: Episodio[] } | { tipo: 'falha' }

const SUCESSO: Readonly<Record<AcaoNoEpisodio, string>> = {
  teste: TEXTO_DO_EPISODIO.testeLigado,
  sair: TEXTO_DO_EPISODIO.testeDesligado,
  iniciar: TEXTO_DO_EPISODIO.iniciado,
  encerrar: TEXTO_DO_EPISODIO.encerrado,
}

function motivoDoErro(erro: unknown): string {
  return erro instanceof ErroDoAoVivo || erro instanceof ErroDePreparacao ? erro.motivo : 'outro'
}

/**
 * Seção Episódio (Tarefa 9; D7, D12): o estado atual (o `episodio_ativo()` do `useAoVivo`), o seletor só com
 * os rascunhos (a escolha do modo teste e do início), "Usar no modo teste", "Sair do modo teste", "Iniciar o
 * ao vivo" (confirmação que cita o título) e, com o ao vivo no ar, só "Encerrar o ao vivo" (confirmação).
 * Depois de cada ação aceita pelo banco: `episodio_ativo_mudou` em `estudio` e a consulta de novo aqui mesmo
 * (`av.recarregar()`), porque o aviso não volta à alça que o enviou. Erros: `duplicado` e `estado_invalido`
 * com frase fixa e recarga; `negado` com `reavaliar()`; sessão vencida só `reavaliar()`; o resto, a frase
 * comum. A interface só escolhe o que mostrar: quem recusa é o banco (D7).
 */
function SecaoDoEpisodio({
  preparacao,
  repo,
  av,
  enviarNoEstudio,
  reavaliar,
  ocupado,
  definirOcupado: setOcupado,
  pendencias,
}: {
  preparacao: ServicosDePreparacao
  repo: RepositorioDoAoVivo
  av: AoVivo
  enviarNoEstudio: (m: MensagemDoEstudio) => Promise<RespostaDoEnvio>
  reavaliar: () => void
  /** Ação em curso; o estado é da aba, que desabilita os comandos enquanto ele vale (rodada 1, I1). */
  ocupado: boolean
  definirOcupado: (ocupado: boolean) => void
  /** Pendências do checklist (PLA-007, D8): com alguma, o início pede "Iniciar mesmo assim" (avisa, não bloqueia). */
  pendencias: number
}): ReactNode {
  const [carga, setCarga] = useState<CargaDosEpisodios>({ tipo: 'carregando' })
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState<{ acao: 'iniciar' | 'encerrar'; id: string; titulo: string } | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const prefixo = useId()

  const montada = useRef(true)
  const ultimaLeitura = useRef(0)
  const reavaliarAtual = useRef(reavaliar)
  const recarregarAoVivo = useRef(av.recarregar)
  useEffect(() => {
    reavaliarAtual.current = reavaliar
    recarregarAoVivo.current = av.recarregar
  })
  useEffect(() => {
    montada.current = true
    return () => {
      montada.current = false
    }
  }, [])

  /** Lê os episódios; só a leitura mais recente aplica. */
  const carregar = useCallback(async (): Promise<void> => {
    const numero = ++ultimaLeitura.current
    try {
      const lista = await preparacao.episodios.listar()
      if (montada.current && numero === ultimaLeitura.current) setCarga({ tipo: 'pronta', lista })
    } catch (erro) {
      if (!montada.current || numero !== ultimaLeitura.current) return
      setCarga((c) => (c.tipo === 'pronta' ? c : { tipo: 'falha' }))
      const motivo = motivoDoErro(erro)
      if (motivo === 'negado' || motivo === 'sessao_expirada') reavaliarAtual.current()
    }
  }, [preparacao])

  // Lê ao abrir e a cada mudança do episódio ativo (aviso de outro painel, reconexão, ação daqui).
  const ativo = av.episodio === null ? null : `${av.episodio.id} ${av.episodio.modo}`
  useEffect(() => {
    void carregar()
  }, [carregar, ativo])
  // Uma confirmação aberta vale para o episódio ativo de quando foi pedida: se ele mudou (outro painel), ela some.
  useEffect(() => {
    setConfirmando(null)
  }, [ativo])

  async function recarregarTudo(): Promise<void> {
    await Promise.all([recarregarAoVivo.current(), carregar()])
  }

  async function executar(pedido: PedidoNoEpisodio): Promise<void> {
    const { acao } = pedido
    setConfirmando(null)
    setOcupado(true)
    setAviso(null)
    try {
      if (pedido.acao === 'iniciar') await repo.iniciar(pedido.id)
      else if (pedido.acao === 'encerrar') await repo.encerrar(pedido.id)
      else await repo.definirModoTeste(pedido.acao === 'teste' ? pedido.id : null)
    } catch (erro) {
      const motivo = motivoDoErro(erro)
      if (motivo === 'sessao_expirada') reavaliarAtual.current()
      else if (motivo === 'negado') {
        reavaliarAtual.current()
        if (montada.current) setAviso({ tom: 'erro', texto: TEXTO_DO_EPISODIO.mudou })
      } else if (montada.current) {
        setAviso({
          tom: 'erro',
          texto: motivo === 'duplicado' ? TEXTO_DO_EPISODIO.duplicado : motivo === 'estado_invalido' ? TEXTO_DO_EPISODIO.estadoInvalido : TEXTO_DO_EPISODIO.naoConcluiu,
        })
      }
      if (motivo !== 'sessao_expirada') await recarregarTudo()
      if (montada.current) setOcupado(false)
      return
    }
    const resposta = await enviarNoEstudio({ evento: 'episodio_ativo_mudou' })
    await recarregarTudo()
    if (!montada.current) return
    setAviso(resposta === 'ok' ? { tom: 'info', texto: SUCESSO[acao] } : { tom: 'erro', texto: TEXTO_DO_EPISODIO.semAviso })
    setOcupado(false)
  }

  const rascunhos = carga.tipo === 'pronta' ? porData(carga.lista.filter((e) => e.estado === 'rascunho')) : []
  const episodio = av.episodio
  const emTeste = episodio !== null && episodio.modo === 'teste' ? episodio.id : null
  // A escolha da pessoa vale enquanto for um rascunho; antes dela (ou se ela sumir), o episódio em teste ou o mais recente.
  const selecionado = rascunhos.find((e) => e.id === escolhido) ?? rascunhos.find((e) => e.id === emTeste) ?? rascunhos[0] ?? null
  const idDoTitulo = `${prefixo}-titulo`
  const idDoSeletor = `${prefixo}-seletor`

  function confirmacao(texto: string, rotulo: string, aviso?: string): ReactNode {
    return (
      <div className="episodio-ao-vivo__confirmacao">
        <p>{texto}</p>
        {aviso !== undefined && <p className="episodio-ao-vivo__pendencias">{aviso}</p>}
        <div className="episodio-ao-vivo__acoes">
          <button type="button" className="botao botao--pequeno" disabled={ocupado} onClick={() => confirmando !== null && void executar({ acao: confirmando.acao, id: confirmando.id })}>
            {rotulo}
          </button>
          <button type="button" className="botao botao--pequeno botao--contorno" disabled={ocupado} onClick={() => setConfirmando(null)}>
            Cancelar
          </button>
        </div>
      </div>
    )
  }

  return (
    <section className="episodio-ao-vivo" aria-labelledby={idDoTitulo}>
      <h2 id={idDoTitulo}>{TEXTO_DO_EPISODIO.titulo}</h2>
      {aviso !== null && <Mensagem tom={aviso.tom}>{aviso.texto}</Mensagem>}
      {av.falhaAoCarregar && <Mensagem tom="erro">{TEXTO_DO_EPISODIO.falhaAoCarregar}</Mensagem>}
      {!av.carregado ? (
        <p role="status">{TEXTO_DO_EPISODIO.carregando}</p>
      ) : episodio === null ? (
        !av.falhaAoCarregar && <p>{TEXTO_DO_EPISODIO.nenhum}</p>
      ) : (
        <p className="episodio-no-ar">
          <span className={episodio.modo === 'ao_vivo' ? 'selo-no-ar selo-no-ar--ao-vivo' : 'selo-no-ar'}>{episodio.modo === 'ao_vivo' ? TEXTO_DO_EPISODIO.aoVivo : TEXTO_DO_EPISODIO.modoTeste}</span>{' '}
          <span className="episodio-no-ar__titulo">{episodio.titulo}</span>
        </p>
      )}

      {episodio !== null && episodio.modo === 'ao_vivo' ? (
        confirmando?.acao === 'encerrar' ? (
          confirmacao(`Encerrar o ao vivo de “${confirmando.titulo}”?`, TEXTO_DO_EPISODIO.confirmarEncerramento)
        ) : (
          <div className="episodio-ao-vivo__acoes">
            <button type="button" className="botao" disabled={ocupado} onClick={() => setConfirmando({ acao: 'encerrar', id: episodio.id, titulo: episodio.titulo })}>
              {TEXTO_DO_EPISODIO.encerrar}
            </button>
          </div>
        )
      ) : (
        <>
          {emTeste !== null && (
            <div className="episodio-ao-vivo__acoes">
              <button type="button" className="botao botao--contorno" disabled={ocupado} onClick={() => void executar({ acao: 'sair' })}>
                {TEXTO_DO_EPISODIO.sairDoTeste}
              </button>
            </div>
          )}
          {carga.tipo === 'carregando' && <p role="status">{TEXTO_DO_EPISODIO.carregando}</p>}
          {carga.tipo === 'falha' && (
            <>
              <Mensagem tom="erro">{TEXTO_DO_EPISODIO.naoCarregou}</Mensagem>
              <button
                type="button"
                className="botao botao--contorno"
                onClick={() => {
                  setCarga({ tipo: 'carregando' })
                  void carregar()
                }}
              >
                Tentar de novo
              </button>
            </>
          )}
          {carga.tipo === 'pronta' &&
            (selecionado === null ? (
              <p>{TEXTO_DO_EPISODIO.semRascunho}</p>
            ) : (
              <>
                <div className="campo">
                  <label htmlFor={idDoSeletor}>{TEXTO_DO_EPISODIO.escolha}</label>
                  <select
                    id={idDoSeletor}
                    value={selecionado.id}
                    disabled={ocupado}
                    onChange={(e) => {
                      setEscolhido(e.currentTarget.value)
                      setConfirmando(null)
                    }}
                  >
                    {rascunhos.map((e) => (
                      <option key={e.id} value={e.id}>
                        {`${e.titulo} · ${dataNaTela(e.data)}`}
                      </option>
                    ))}
                  </select>
                </div>
                {confirmando?.acao === 'iniciar' ? (
                  pendencias > 0 ? (
                    // PLA-007, D8: com pendência, a confirmação avisa e não bloqueia (um item desconhecido não impede o programa)
                    confirmacao(`Iniciar o ao vivo de “${confirmando.titulo}”?`, TEXTO_DO_CHECKLIST_COMPLETO.iniciarMesmoAssim, TEXTO_DO_CHECKLIST_COMPLETO.comPendencias(pendencias))
                  ) : (
                    confirmacao(`Iniciar o ao vivo de “${confirmando.titulo}”?`, TEXTO_DO_EPISODIO.confirmarInicio)
                  )
                ) : (
                  <div className="episodio-ao-vivo__acoes">
                    <button
                      type="button"
                      className="botao botao--ciano"
                      disabled={ocupado || selecionado.id === emTeste}
                      onClick={() => void executar({ acao: 'teste', id: selecionado.id })}
                    >
                      {TEXTO_DO_EPISODIO.usarNoTeste}
                    </button>
                    <button type="button" className="botao" disabled={ocupado} onClick={() => setConfirmando({ acao: 'iniciar', id: selecionado.id, titulo: selecionado.titulo })}>
                      {TEXTO_DO_EPISODIO.iniciar}
                    </button>
                  </div>
                )}
              </>
            ))}
        </>
      )}
    </section>
  )
}

/**
 * Checklist (D13; DES-001 §10.4; desde a E6, PLA-007 D7–D9 e D15): o resumo no topo ("Tudo pronto" só com todo automático
 * pronto e todo fixo marcado), os itens fixos como marcações (`checkbox` com o texto no `label`, alvo de 44 px; só na
 * memória da aba), a conferência automática com o sinal e o nome da situação para o leitor de tela, "Conferir agora" (a
 * sonda do projeto, D15), a versão do painel e "Copiar resumo do ensaio" (texto puro; sem a área de transferência, o texto
 * num `textarea` só de leitura e a frase fixa).
 */
function ChecklistDoAoVivo({
  itens,
  marcados,
  aoMarcar,
  resumo,
  conferirProjeto,
  textoDoResumo,
  copiar,
}: {
  itens: readonly ItemDoChecklist[]
  marcados: ReadonlySet<number>
  aoMarcar: (indice: number, marcado: boolean) => void
  resumo: { situacao: 'pronto' | 'pendente'; pendentes: number }
  conferirProjeto: () => void
  textoDoResumo: () => string
  copiar: ((texto: string) => Promise<void>) | null
}): ReactNode {
  const prefixo = useId()
  const sinal = { pronto: '✓', pendente: '!' } as const
  const T = TEXTO_DO_CHECKLIST_COMPLETO
  const [copia, setCopia] = useState<{ estado: 'copiado' } | { estado: 'manual'; texto: string } | null>(null)
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  async function copiarResumo(): Promise<void> {
    const texto = textoDoResumo()
    if (copiar === null) {
      setCopia({ estado: 'manual', texto })
      return
    }
    try {
      await copiar(texto)
      if (montado.current) setCopia({ estado: 'copiado' })
    } catch {
      // negado ou indisponível (F8): a frase fixa e o texto para copiar à mão; nunca a mensagem do navegador
      if (montado.current) setCopia({ estado: 'manual', texto })
    }
  }

  return (
    <section className="checklist" aria-labelledby={`${prefixo}-titulo`}>
      <h2 id={`${prefixo}-titulo`}>{TEXTO_DO_CHECKLIST.titulo}</h2>
      <p className={`checklist__resumo checklist__resumo--${resumo.situacao}`} role="status">
        {resumo.situacao === 'pronto' ? T.tudoPronto : T.pendencias(resumo.pendentes)}
      </p>
      <h3 id={`${prefixo}-fixo`}>{TEXTO_DO_CHECKLIST.fixo}</h3>
      <ol className="checklist__fixo" aria-labelledby={`${prefixo}-fixo`}>
        {TEXTO_DO_CHECKLIST.itensFixos.map((t, i) => (
          <li key={t}>
            <label className="checklist__marcacao">
              <input type="checkbox" checked={marcados.has(i)} onChange={(e) => aoMarcar(i, e.currentTarget.checked)} />
              <span>{t}</span>
            </label>
          </li>
        ))}
      </ol>
      <h3 id={`${prefixo}-auto`}>{TEXTO_DO_CHECKLIST.automatico}</h3>
      <ul className="checklist__automatico" aria-labelledby={`${prefixo}-auto`}>
        {itens.map((i) => (
          <li key={i.texto} className={`checklist__item checklist__item--${i.situacao}`} data-situacao={i.situacao}>
            <span className="checklist__sinal" aria-hidden="true">
              {sinal[i.situacao]}
            </span>
            <span className="checklist__texto">{i.texto}</span>
            <span className="so-leitor"> ({TEXTO_DO_CHECKLIST[i.situacao]})</span>
          </li>
        ))}
      </ul>
      <div className="checklist__acoes">
        <button type="button" className="botao botao--pequeno botao--contorno botao--checklist" onClick={conferirProjeto}>
          {T.conferirAgora}
        </button>
        <button type="button" className="botao botao--pequeno botao--contorno botao--checklist" onClick={() => void copiarResumo()}>
          {T.copiarResumo}
        </button>
      </div>
      <p className="checklist__versao">{fraseDaVersao(VERSAO_DO_APP)}</p>
      {copia !== null && (
        <div className="resumo-do-ensaio">
          <p role="status">{copia.estado === 'copiado' ? T.resumoCopiado : T.copieOTexto}</p>
          {copia.estado === 'manual' && (
            <textarea className="resumo-do-ensaio__texto" readOnly value={copia.texto} aria-label={T.rotuloDoResumo} rows={12} spellCheck={false} onFocus={(e) => e.currentTarget.select()} />
          )}
        </div>
      )}
    </section>
  )
}

/**
 * Comandos (Tarefa 9): o `PainelDeComandos` do `/controle` com o `useAoVivo` da aba, títulos em `h3` (abaixo do
 * `h2` "Comandos"); habilitado só com `av.podeComandar` (canal `conectado` e a última consulta sem falha, rodada
 * 2) e sem ação no episódio em curso (`bloqueado`, do clique
 * até a nova consulta: um toque nessa janela iria ao `:controle` do episódio anterior; rodada 1, I1). Desligar os gestos
 * vale também sem canal (E5, VER-064), mas não durante a ação no episódio (`podeDesligarGestos`).
 */
function SecaoDosComandos({ av, bloqueado }: { av: AoVivo; bloqueado: boolean }): ReactNode {
  const prefixo = useId()
  const episodio = av.episodio
  if (episodio === null) return null
  const aviso = avisoDoCanal(av.canal)
  return (
    <section className="comandos-do-painel" aria-labelledby={`${prefixo}-titulo`}>
      <h2 id={`${prefixo}-titulo`}>Comandos</h2>
      {aviso !== null && <Mensagem tom={aviso.tom}>{aviso.texto}</Mensagem>}
      <PainelDeComandos
        episodio={episodio}
        listas={av.listas}
        estadoNoAr={av.estadoNoAr}
        pedidoDoUltimo={av.pedidoDoUltimo}
        habilitado={av.podeComandar && !bloqueado}
        enviar={av.enviar}
        gestosLigados={av.gestosLigados}
        mudarGestos={av.mudarGestos}
        mudandoGestos={av.mudandoGestos}
        podeDesligarGestos={!bloqueado}
        nivelDoTitulo={3}
      />
    </section>
  )
}

/** Frases fixas do checklist completo, da versão e do resumo do ensaio (PLA-007, D7–D9, D15; Tarefa 6). Nenhuma vem de fora. */
export const TEXTO_DO_CHECKLIST_COMPLETO = Object.freeze({
  tudoPronto: 'Tudo pronto',
  pendencias: (n: number): string => (n === 1 ? '1 pendência' : `${n} pendências`),
  comPendencias: (n: number): string => `Há ${n === 1 ? '1 pendência' : `${n} pendências`} no checklist. Iniciar mesmo assim?`,
  iniciarMesmoAssim: 'Iniciar mesmo assim',
  conferirAgora: 'Conferir agora',
  copiarResumo: 'Copiar resumo do ensaio',
  resumoCopiado: 'Resumo do ensaio copiado.',
  copieOTexto: 'Copie o texto abaixo.',
  rotuloDoResumo: 'Resumo do ensaio',
  /** Na linha do aparelho com versão diferente da do painel (D7). */
  versaoDaLinha: 'versão diferente do painel: recarregue esta página',
})
