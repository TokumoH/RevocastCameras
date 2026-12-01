import { useMemo, useState } from 'react'
import type { Papel } from '../../domains/acesso/papeis'
import type { UsuarioDaSessao } from '../../domains/acesso/sessao'
import type { ServicosDePreparacao } from '../../domains/preparacao/portas'
import { Cartao } from '../../shared/ui/Cartao'
import { Logo } from '../../shared/ui/Logo'
import { Mensagem } from '../../shared/ui/Mensagem'
import { avisoDoCanal, PainelDeComandos, TEXTO_DO_CANAL, TEXTO_DOS_COMANDOS } from '../../shared/ui/PainelDeComandos'
import type { Dependencias } from '../dependencias'
import { GuardaDeMembro } from '../GuardaDeMembro'
import type { ServicosDeAoVivo } from '../servicos'
import { useAoVivo } from '../useAoVivo'
import { VERSAO_DO_APP } from '../versao'

/** Frases fixas do `/controle` (D15, N3); as do envio vêm de `TEXTO_DOS_COMANDOS`. */
export const TEXTO_DO_CONTROLE = Object.freeze({
  carregando: 'Carregando o episódio…',
  falhaAoCarregar: 'Não foi possível carregar o episódio; tentando de novo.',
  semEpisodio: 'Nenhum episódio no ar nem em teste.',
  palcoAusente: 'O palco não está conectado.',
  conectando: TEXTO_DO_CANAL.conectando,
  reconectando: TEXTO_DO_CANAL.reconectando,
  semAcesso: TEXTO_DO_CANAL.semAcesso,
  semResposta: TEXTO_DOS_COMANDOS.semResposta,
  falhou: TEXTO_DOS_COMANDOS.falhou,
  /** O `versao` do estado do palco difere da desta página (PLA-007, D7; revisão 3, R2-N2). */
  palcoEmOutraVersao: 'O palco está em outra versão do app: recarregue a Fonte do palco ou esta página.',
} as const)

/**
 * O conteúdo do `/controle` para um membro (os três papéis comandam, D5): `useAoVivo` e o
 * `PainelDeComandos`. Os botões só ficam habilitados com o canal `conectado`; `fechado`/`negado` dizem que
 * o acesso está sendo conferido (o `useAoVivo` já chamou `reavaliar()`); palco fora da presença só avisa
 * (o comando ainda pode chegar quando ele voltar). Desde a E5 (PLA-006, D6, D7), o `PainelDeComandos` traz também o
 * interruptor dos gestos (o valor do estado no ar; `definir_gestos_ligados` pelo `useAoVivo`) e o "Último gesto".
 */
export function ConteudoDoControle({
  titulo,
  usuario,
  papel,
  reavaliar,
  aoVivo,
  preparacao,
  aoVoltarAVer,
}: {
  titulo: string
  usuario: UsuarioDaSessao
  papel: Papel
  reavaliar: () => void
  aoVivo: ServicosDeAoVivo
  preparacao: ServicosDePreparacao
  aoVoltarAVer: Dependencias['aoVoltarAVer']
}) {
  const canais = useMemo(() => aoVivo.canais(usuario.id), [aoVivo, usuario.id])
  const av = useAoVivo({ repo: aoVivo.repo, preparacao, canais, usuario, papel, reavaliar, aoVoltarAVer })

  // O aviso do estado do canal vem de `avisoDoCanal` (`shared/ui/PainelDeComandos.tsx`), o mesmo da aba Ao vivo
  // do painel (Tarefa 9, rodada 1, N2): `fechado`/`negado` → "Sem acesso ao canal; conferindo o seu acesso."
  // (erro; o `useAoVivo` já chamou `reavaliar()`), `reconectando` → "Reconectando…" e `conectando` →
  // "Conectando…" (info), `conectado` → nenhum. Com aviso de canal na tela, o de palco ausente não aparece
  // (um de cada vez: o do canal explica o outro). As frases ficam também em `TEXTO_DO_CONTROLE` (testes).
  // Os botões seguem `av.podeComandar` (canal conectado e a última consulta do episódio sem falha): com a
  // frase de falha na tela, o episódio mostrado pode não ser o atual, e nenhum toque sai até a próxima consulta.
  // A exceção é desligar os gestos (E5, VER-064): com o último estado no ar = ligados, o switch pede `false` mesmo sem
  // canal (a função vai por HTTP; o banco nunca nega o desligar, PLA-006 I10). Ligar segue `av.podeComandar`.
  const aviso = avisoDoCanal(av.canal)
  // PLA-007, D7 (revisão 3, R2-N2): a versão do palco vem do `useAoVivo` (a alça `aoVersaoDoEstado` do `:estado`, inclusive
  // a de um estado recusado pelo leitor estrito), zerada na troca de episódio; esta página compara com a sua
  const palcoEmOutraVersao = av.versaoDoPalco !== null && av.versaoDoPalco !== VERSAO_DO_APP

  return (
    <main className="tela controle">
      <Cartao>
        <Logo />
        <h1>{titulo}</h1>
        {aviso !== null && <Mensagem tom={aviso.tom}>{aviso.texto}</Mensagem>}
        {aviso === null && av.carregado && av.episodio !== null && !av.palcoPresente && <Mensagem tom="erro">{TEXTO_DO_CONTROLE.palcoAusente}</Mensagem>}
        {av.falhaAoCarregar && <Mensagem tom="erro">{TEXTO_DO_CONTROLE.falhaAoCarregar}</Mensagem>}
        {/* `status`, nunca `alert`: a região de aviso dos comandos é a única urgente (D11; revisão da T6, N1) */}
        {palcoEmOutraVersao && <Mensagem tom="info">{TEXTO_DO_CONTROLE.palcoEmOutraVersao}</Mensagem>}
        {!av.carregado ? (
          <p>{TEXTO_DO_CONTROLE.carregando}</p>
        ) : av.episodio === null ? (
          !av.falhaAoCarregar && <p>{TEXTO_DO_CONTROLE.semEpisodio}</p>
        ) : (
          <PainelDeComandos
            episodio={av.episodio}
            listas={av.listas}
            estadoNoAr={av.estadoNoAr}
            pedidoDoUltimo={av.pedidoDoUltimo}
            habilitado={av.podeComandar}
            enviar={av.enviar}
            gestosLigados={av.gestosLigados}
            mudarGestos={av.mudarGestos}
            mudandoGestos={av.mudandoGestos}
          />
        )}
      </Cartao>
    </main>
  )
}

/** Os serviços do ao vivo e da Preparação obtidos uma vez por montagem, já dentro da guarda (o mesmo cliente de membro). */
function ControleDoMembro(props: {
  titulo: string
  usuario: UsuarioDaSessao
  papel: Papel
  reavaliar: () => void
  dependencias: Dependencias
}) {
  const [aoVivo] = useState(props.dependencias.obterAoVivo)
  const [preparacao] = useState(props.dependencias.obterPreparacao)
  return (
    <ConteudoDoControle
      titulo={props.titulo}
      usuario={props.usuario}
      papel={props.papel}
      reavaliar={props.reavaliar}
      aoVivo={aoVivo}
      preparacao={preparacao}
      aoVoltarAVer={props.dependencias.aoVoltarAVer}
    />
  )
}

/** `/controle` (os três papéis, D2): guardado desde a E1; comandos por toque desde a Tarefa 7 da E3. */
export function Controle({ titulo, dependencias }: { titulo: string; dependencias: Dependencias }) {
  return (
    <GuardaDeMembro area="controle" titulo={titulo} dependencias={dependencias}>
      {(membro) => <ControleDoMembro titulo={titulo} usuario={membro.usuario} papel={membro.papel} reavaliar={membro.reavaliar} dependencias={dependencias} />}
    </GuardaDeMembro>
  )
}
