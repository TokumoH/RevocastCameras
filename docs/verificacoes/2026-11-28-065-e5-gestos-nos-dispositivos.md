# VER-065 — E5, Tarefa 8: gestos no `/camera` e no `/obs/camera`; presença com gestos; `VideoDoFluxo` (N3)

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-065 |
| Título | E5, Tarefa 8: o `/camera` reconhece os gestos sobre a própria câmera ligada pelo toque e o `/obs/camera` sobre o vídeo recebido (com `reconhecer_no = 'computador'`), pela composição nova `acompanharGestos` (`src/app/useGestos.ts`); a presença das duas rotas leva a situação dos gestos; o toque do `/camera` mostra a situação e o último gesto, e o selo do `/obs/camera` a situação; a `Previa` e o `VideoRecebido` viram um componente só (`VideoDoFluxo`, N3 do VER-056) |
| Gravidade | alta |
| Tipo | implementação · interface |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-065-e5-gestos-nos-dispositivos.md` |
| Arquivos | `src/app/{useGestos.ts,useGestos.test.ts,useDispositivo.ts,servicosFalsos.ts,servicosFalsos.test.ts,README.md}`, `src/app/telas/{CameraNoAr.tsx,CameraNoAr.test.tsx,ObsCameraNoAr.tsx,ObsCameraNoAr.test.tsx,VideoDoFluxo.tsx,VideoDoFluxo.test.tsx,README.md}`, `src/shared/styles/{base.css,README.md}`, `docs/verificacoes/README.md`, este registro (17 arquivos) |

**Revisões:** revisão 1 (2026-11-28, independente): spec ✅, qualidade reprovada por 1 importante (I1: caminhos de segurança e de funcionamento declarados sem teste: a câmera ligando ou desligando, o `estudio` caído, a queda do tópico de gestos, o episódio novo tentando de novo e o "tentar de novo" na coalescência) e 5 nits (N1–N5). Decisão do controlador: todos incorporados (ver [Verificação](#verificação), "Rodada de revisão 1"); nenhum teste novo revelou defeito no código das rotas; o N4 trouxe uma linha de defesa em `useGestos.ts`.

## Problema

Depois das Tarefas 1 a 7 do [PLA-006](../planos/2026-11-28-e5-gestos.md), o gesto atravessava o domínio (`criarReconhecimento`, [VER-058](2026-11-28-058-e5-dominio-gestos.md)), o banco ([VER-060](2026-11-28-060-e5-banco-gestos.md)), os adaptadores ([VER-061](2026-11-28-061-e5-adaptadores-gestos.md)), o worker e os quadros ([VER-063](2026-11-28-063-e5-reconhecedor.md)) e o palco e o interruptor ([VER-064](2026-11-28-064-e5-interruptor-e-confirmacao.md)), mas **nenhum aparelho reconhecia**:

- o `/camera` e o `/obs/camera` não criavam o laço do reconhecimento: nenhum worker nascia, nenhum quadro era lido, nenhum `enviar_gesto` saía; com o interruptor ligado no `/controle`, nada acontecia;
- nenhuma rota chamava `situacao_dos_gestos()` (D5) nem abria o tópico `gestos:<uid>` da própria sessão, então o aviso `gestos_mudaram` de `definir_gestos_ligados` (D4) não chegava a ninguém do lado dos dispositivos;
- a presença de `camera` e `obs_camera` não levava o campo `gestos` (D12), que a aba Ao vivo já sabia mostrar desde o VER-064 ("Gestos ligados: situação do aparelho que reconhece desconhecida" para sempre);
- o toque do `/camera` não mostrava "Gestos: reconhecendo" nem o "Último gesto" (DES-001 §9; D12), e o selo do `/obs/camera` não dizia nada dos gestos;
- o N3 do [VER-056](2026-11-28-056-e4-correcoes-revisao-final.md) continuava aberto: `Previa` (`CameraNoAr.tsx`) e `VideoRecebido` (`ObsCameraNoAr.tsx`) eram o mesmo componente escrito duas vezes.

## Era proposital?

Sim, como etapa. O plano põe estas peças na Tarefa 8 (estrutura de arquivos: "`src/app/useDispositivo.ts`, `src/app/useGestos.ts` (+ teste), `src/app/telas/CameraNoAr.tsx`, `ObsCameraNoAr.tsx`, `VideoDoFluxo.tsx` (+ testes) | reconhecimento nas duas rotas; presença com gestos; N3 | 8"; D5, D8, D10–D13), o VER-063 deixa a fábrica de reconhecedores e a fonte de quadros prontas em `ServicosDoDispositivo` "para a Tarefa 8", e o VER-056 deixa o N3 "para a E5" por causa da âncora do VER-052 no `CameraNoAr.tsx` (até a L411). Conferido no código commitado (HEAD `07cf4e5`): nenhuma rota importava `criarReconhecimento`, e `grep -rn "CameraNoAr.tsx#L" docs` mostra a âncora mais longa em `#L95-L411`.

**Divergências do brief (seguido o código commitado e as decisões do plano; nenhuma muda decisão do plano):**

| # | Brief | Feito | Motivo |
|---|---|---|---|
| 1 | `tela-preta-sem-video` (o da E4) "**sem mudar**: nenhum `<video>` no DOM com o reconhecimento ligado" | o teste da E4 ficou **igual** (nenhuma linha tocada) e roda com os gestos desligados; o caso "com o reconhecimento ligado" é um teste novo, `tela-preta-sem-video com o reconhecimento ligado` ([`CameraNoAr.test.tsx#L972-L982`](../../src/app/telas/CameraNoAr.test.tsx#L972-L982)) | com os gestos ligados, o toque passa a mostrar "Gestos: reconhecendo" (D12), e o teste da E4 confere o `textContent` exato da tela; as duas coisas do brief (não mudar o teste e provar o `<video>` fora do DOM com o reconhecimento ligado) só cabem juntas em dois testes |
| 2 | (não dito) o dispositivo falso dos testes de tela | `criarFalsosDeDispositivo` passa a começar com `gestos.situacao.ligados = false` (antes `true`, herdado do falso do domínio); a asserção do padrão em `servicosFalsos.test.ts` foi trocada | `episodios.gestos_ligados` tem `default false` desde a fundação e o encerramento o volta a `false`: o falso imita o banco, e os testes da E4 (presença exata, texto exato) continuam passando sem mudança; quem reconhece liga explicitamente |
| 3 | `acompanharGestos(...)`: `{ reavaliar(): void; parar(): void }` | `reavaliar(tentarDeNovo?: boolean)` | a D11 manda tentar de novo `lento`, `sem_suporte` e `falhou` só num evento novo (toque, `gestos_mudaram`, `dispositivo_mudou`, episódio novo), nunca sozinho; voltar a ver, a câmera e o vídeo também reavaliam, mas não são evento novo. O parâmetro é opcional: a interface do brief continua valendo |
| 4 | "presença coalescida com `gestos`; `gestos_mudaram` repassado" (`useDispositivo.ts`) | `gestosNaPresenca` (o campo `gestos` montado num lugar só) e a documentação de `acompanharEstudio`; o `gestos_mudaram` vai ao `acompanharGestos` pelo canal de gestos, não pelo `estudio` | o aviso é publicado em `gestos:<uid>` (D4), não em `estudio`; a coalescência de `atualizarPresenca` já servia a qualquer corpo, e as rotas a chamam quando a situação dos gestos muda |
| 5 | (não dito) quando o campo `gestos` vai na presença | só com a situação conhecida e **fora de `desligados`** | a aba já sabe do interruptor pelo estado no ar (`itemDosGestos`); com isso a presença da E4 fica a mesma com os gestos desligados, e a aba mostra "situação desconhecida" só no instante entre ligar e a câmera reler |
| 6 | as listas de tópicos abertos dos testes da E4 | as 10 expectativas `['estudio', VIDEO]` (5 em `CameraNoAr.test.tsx`, 5 em `ObsCameraNoAr.test.tsx`) ganham o tópico de gestos | abrir o terceiro tópico com o episódio muda a lista por definição (o plano: "3 na câmera e no `obs_camera` (`estudio`, vídeo e `gestos:<seu uid>`)"); como no VER-064 (divergência 1) |

## Solução

1. **`acompanharGestos` (`src/app/useGestos.ts`, nova; fabricação pura da camada `app`):** uma por rota de dispositivo. Junta o laço do domínio (`criarReconhecimento`), a `situacao_dos_gestos()` e o que a rota sabe (`condicoes()`: episódio, vídeo, página visível). `reavaliar(tentarDeNovo?)` consulta o banco **uma por vez**: o que chega com uma consulta em curso marca uma consulta nova depois dela, a resposta antiga é descartada (a mais nova vence). Sem episódio, nenhuma consulta (desligados na hora). Vídeo fora ou página escondida param **na hora**, antes da resposta. `situacao()` rejeitada → desligados (sem tentar de novo sozinha). Gesto com resposta `negado` ou `desligados` → consulta nova (revisão 1, N3; revisão 2, N14). O `gestos_mudaram` (com "tentar de novo") e o canal conectado chegam pelo `canal`.
2. **`criarCanalDeGestosComutavel`:** o tópico `gestos:<uid>` ligado e desligado pela rota por baixo do `acompanharGestos`, como o canal de vídeo comutável do PLA-005 (D5).
3. **`/camera`:** a fonte dos quadros é o **mesmo** fluxo da câmera (`camera.fluxoDaPrevia()`), nenhum `getUserMedia` novo; vídeo = câmera com fluxo (só depois do toque); episódio = último `episodioAtivo()` com episódio e o `estudio` aberto; visível = `document.visibilityState !== 'hidden'`. O tópico de gestos abre, cai e fecha junto com o de vídeo (o banco autoriza os dois pela mesma regra; a queda de qualquer um é tratada como a do vídeo). Reavalia no fim de cada consulta do episódio (o `episodio_ativo_mudou` com "tentar de novo"), no `dispositivo_mudou` (com "tentar de novo"), no toque (com "tentar de novo"), com a câmera ligando ou desligando, com a página escondida e no `aoFecharCanais` (para o lado seguro). O toque mostra, por 3 s, a situação **do momento do toque** e o último gesto ("Último gesto: ✌️ (há 2 s) · enviado"); `desligados` sem gesto não aparece. Presença com `gestosNaPresenca`.
4. **`/obs/camera`:** a fonte é o fluxo recebido (só em `conectado`); reavalia com o vídeo entrando em `conectado` ou saindo, a cada fluxo, no `dispositivo_mudou`, nas consultas do episódio e no `visibilitychange` (escondida e visível: a Fonte não tem `aoVoltarAVer`). Nada é desenhado; a situação só aparece no selo da tecla `s`, pela **mesma** guarda da rota (VER-056).
5. **`gestosNaPresenca` (`useDispositivo.ts`):** objeto novo só com `estado`, `quadrosPorSegundo` e `msPorQuadro`; nada com a situação desconhecida ou `desligados`.
6. **N3 feito (`VideoDoFluxo.tsx`):** o `<video muted autoplay playsinline>` com o fluxo só por `srcObject`, usado pela prévia e pelo vídeo recebido. O `CameraNoAr.tsx` foi de 411 para 531 linhas (D13: "se o `CameraNoAr.tsx` continuar com pelo menos 411 linhas"); o `ObsCameraNoAr.tsx` de 338 para 406 (âncora mais longa do VER-053, `#L60-L338`).
7. **Estilo:** `.status-dos-gestos` no bloco do `/camera`, sem cor própria.

## Por que esta solução

- **Uma composição por rota, fora das telas:** o laço, a consulta uma por vez e as regras de parar ficam num lugar testado sem React (`useGestos.test.ts`, relógio falso do domínio); as telas só dizem o que sabem (`condicoes`) e quando algo mudou (`reavaliar`). É o mesmo desenho do `acompanharEstudio` e do canal de vídeo comutável (fabricação pura da camada `app`).
- **Uma consulta por vez, a mais nova vence:** os eventos chegam em rajada (o tópico conectado logo depois da consulta do episódio; vídeo e fluxo juntos); várias consultas simultâneas poderiam responder fora de ordem e ligar o worker com uma resposta velha (o teste "duas seguidas" prova que a resposta antiga nunca vale).
- **Parar na hora, ligar só com o banco:** esconder a página ou perder o vídeo não pode esperar uma `rpc` (bateria e privacidade, D11); ligar sempre passa pela resposta do banco (D5).
- **O tópico de gestos com o de vídeo:** a migração da E5 autoriza `gestos:<uid>` da câmera e do `obs_camera` exatamente como `video:<uid>` (episódio ativo, a câmera não revogada); abrir e fechar juntos evita um terceiro ciclo de reabertura e mantém o "nenhum canal à toa" do VER-052 (sem WebRTC, nenhum dos dois).
- **A situação do momento do toque:** o toque também tenta de novo (D11); mostrando a situação ao vivo, o `lento` e o `sem_suporte` sumiriam no próprio toque que deveria mostrá-los, e a sugestão "Escolha reconhecer no computador" nunca seria lida (sabotagem S24).
- **O falso começando desligado:** imita o padrão do banco e deixa os testes da E4 provando o que provavam, sem mudança.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Uma `acompanharGestos` por abertura do tópico (recriar a cada reabertura) | o brief pede uma por rota; recriar zeraria o "tentar de novo" pendente e o último gesto a cada queda do canal |
| Consultar a cada evento sem fila (a resposta que chegar vale) | uma resposta velha (ligados) chegando depois da nova (desligados) ligaria o worker (sabotagem S7) |
| Abrir o tópico de gestos sempre que o `estudio` abre | um canal a mais sem episódio, que o banco negaria (a regra exige episódio ativo) |
| Mudar o teste `tela-preta-sem-video` da E4 para aceitar o texto dos gestos | o brief manda não mudar; o caso com o reconhecimento ligado ficou num teste próprio |
| Levar `TEXTO_DA_SITUACAO_DOS_GESTOS` da aba para `textosDoVideo.ts` e dividir com o `/camera` | o `AbaAoVivo.tsx` tem âncora do VER-064 até a L1223 (1 228 linhas): tirar o bloco o encolheria abaixo dela; e as frases têm público diferente (curtas na lista da aba; frases inteiras para quem está com o celular) |
| Situação dos gestos ao vivo no status do toque | o toque tenta de novo e apagaria o `lento`/`sem_suporte` que deveria mostrar (S24) |
| Deixar o N3 de novo | o `CameraNoAr.tsx` fica com 531 linhas (≥ 411) e o `ObsCameraNoAr.tsx` com 406 (≥ 338): nenhuma âncora quebra, então a condição da D13 está cumprida |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/app/useGestos.ts`](../../src/app/useGestos.ts#L1-L221) | 1–221 (novo) | `DependenciasDosGestos`, `lerSituacao` ([L27-L40](../../src/app/useGestos.ts#L27-L40), rodada 1, N4), `acompanharGestos` ([L59-L161](../../src/app/useGestos.ts#L59-L161)) e `criarCanalDeGestosComutavel` ([L171-L221](../../src/app/useGestos.ts#L171-L221)) |
| [`src/app/useGestos.test.ts`](../../src/app/useGestos.test.ts#L124-L401) | 1–401 (novo) | 26 testes (o bloco da rodada 1 em [L296-L359](../../src/app/useGestos.test.ts#L296-L359): `tentar-de-novo-na-coalescencia`, `parar-solta-os-ouvintes` e `situacao-fora-da-forma` (4)); os 20 da primeira entrega: `reavalia-nos-eventos` (8 eventos e mais 3 casos), `situacao-falhou-desliga`, `negado-reavalia-na-rota` (3), `tentar-de-novo-so-em-evento-novo`, `pagina-escondida-para-na-hora`, `parar` e 2 do comutável |
| [`src/app/useDispositivo.ts`](../../src/app/useDispositivo.ts#L103-L113) | 103–113, 141–149 | `gestosNaPresenca`; a documentação de `acompanharEstudio` ([L141-L149](../../src/app/useDispositivo.ts#L141-L149)): a situação dos gestos na mesma janela, o `gestos_mudaram` pelo tópico de gestos |
| [`src/app/telas/CameraNoAr.tsx`](../../src/app/telas/CameraNoAr.tsx#L50-L74) | 50–74, 91–101, 195–220, 256–322, 355–379, 398–416, 444–459, 466–515 | frases `gestos`, `ultimoGesto` e `respostaDoGesto`; `UltimoGesto` e `emojiDoGesto` ([L91-L101](../../src/app/telas/CameraNoAr.tsx#L91-L101)); a composição dos gestos ([L195-L220](../../src/app/telas/CameraNoAr.tsx#L195-L220)); o tópico de gestos com o de vídeo e a consulta do episódio ([L256-L322](../../src/app/telas/CameraNoAr.tsx#L256-L322)); `parar`, presença e `dispositivo_mudou` ([L355-L379](../../src/app/telas/CameraNoAr.tsx#L355-L379)); o toque ([L398-L416](../../src/app/telas/CameraNoAr.tsx#L398-L416)); `visibilitychange` ([L444-L459](../../src/app/telas/CameraNoAr.tsx#L444-L459)); o status e o `VideoDoFluxo` ([L466-L515](../../src/app/telas/CameraNoAr.tsx#L466-L515)) |
| [`src/app/telas/CameraNoAr.test.tsx`](../../src/app/telas/CameraNoAr.test.tsx#L787-L1143) | 24, 680, 695, 724, 738, 773, 787–1143 | `GESTOS`; as 5 listas de tópicos com episódio; o bloco `gestos` (24 testes; os 6 da rodada 1 em [L1039-L1142](../../src/app/telas/CameraNoAr.test.tsx#L1039-L1142): `ultimo-gesto-ha-n-segundos`, `camera-desligada-fecha-o-worker`, `camera-lenta-reconhece-quando-liga`, `estudio-caido-fecha-o-worker`, `topico-de-gestos-caido` e `episodio-novo-tenta-de-novo`) |
| [`src/app/telas/ObsCameraNoAr.tsx`](../../src/app/telas/ObsCameraNoAr.tsx#L34-L51) | 34–51, 145–194, 202–262, 330–390, 396–401 | frases dos gestos no selo; a composição e as reavaliações do vídeo ([L145-L194](../../src/app/telas/ObsCameraNoAr.tsx#L145-L194)); o tópico de gestos com o de vídeo ([L202-L262](../../src/app/telas/ObsCameraNoAr.tsx#L202-L262)); `parar`, presença, `dispositivo_mudou`, `aoFecharCanais` e `visibilitychange` ([L330-L390](../../src/app/telas/ObsCameraNoAr.tsx#L330-L390)); `VideoDoFluxo` e a linha do selo ([L396-L401](../../src/app/telas/ObsCameraNoAr.tsx#L396-L401)) |
| [`src/app/telas/ObsCameraNoAr.test.tsx`](../../src/app/telas/ObsCameraNoAr.test.tsx#L688-L891) | 22, 186, 416, 473, 533, 573, 688–891 | `GESTOS`; as 5 listas de tópicos; o bloco `gestos no computador` (9 testes; os 3 da rodada 1 em [L853-L890](../../src/app/telas/ObsCameraNoAr.test.tsx#L853-L890): `obs-camera-estudio-caido-fecha-o-worker`, `obs-camera-topico-de-gestos-caido` e `obs-camera-episodio-novo-tenta-de-novo`) |
| [`src/app/telas/VideoDoFluxo.tsx`](../../src/app/telas/VideoDoFluxo.tsx#L1-L26) | 1–26 (novo) | o componente do N3 |
| [`src/app/telas/VideoDoFluxo.test.tsx`](../../src/app/telas/VideoDoFluxo.test.tsx#L1-L40) | 1–40 (novo) | `video-por-srcobject` (2) |
| [`src/app/servicosFalsos.ts`](../../src/app/servicosFalsos.ts#L940-L943) | 941–943 | os gestos do dispositivo falso começam desligados |
| [`src/app/servicosFalsos.test.ts`](../../src/app/servicosFalsos.test.ts#L266-L270) | 267–270 | a asserção do padrão (desligados) e a de ligar |
| [`src/shared/styles/base.css`](../../src/shared/styles/base.css#L516-L518) | 516–518 | `.status-dos-gestos` |
| [`src/app/README.md`](../../src/app/README.md), [`src/app/telas/README.md`](../../src/app/telas/README.md), [`src/shared/styles/README.md`](../../src/shared/styles/README.md), [`docs/verificacoes/README.md`](README.md) | — | arquivos novos, origem, organização, "Onde", contagens e riscos |

## Lógica

Antes: nenhum caminho do quadro ao `enviar_gesto` nos aparelhos. Depois:

```mermaid
flowchart LR
    subgraph Rota["/camera ou /obs/camera"]
      EV["eventos: episódio, dispositivo_mudou,<br/>toque, câmera/vídeo, visível, estudio caiu"] -->|reavaliar| AG
      CG["tópico gestos:&lt;uid&gt;<br/>(junto com o de vídeo)"] -->|conectado / gestos_mudaram| AG
    end
    AG["acompanharGestos<br/>(uma situacao() por vez;<br/>a mais nova vence)"] -->|"rpc situacao_dos_gestos()"| BD[(banco)]
    AG -->|"definir(ligados, reconhecerAqui,<br/>episódio, vídeo, visível)"| RC[criarReconhecimento]
    RC -->|quadros do fluxo já ligado| FQ["FonteDeQuadros<br/>(&lt;video&gt; fora do DOM)"]
    RC -->|worker| RG[ReconhecedorDeGestos]
    RC -->|"enviar_gesto { p_id, p_gesto }"| BD
    RC -->|situação| PR["presença: gestosNaPresenca<br/>(fora de desligados)"]
    RC -->|"negado/desligados"| AG
```

Provas dos caminhos (desde a rodada 1): o passo (3) com a câmera lenta (`camera-lenta-reconhece-quando-liga`: o `getUserMedia` de 3 s volta depois da `situacao()` do toque, e a publicação que vê o fluxo reavalia) e o inverso (`camera-desligada-fecha-o-worker`); o `estudio` caído e a queda do tópico de gestos fecham o worker nas duas rotas; o episódio novo solta o `sem_suporte` (D11) e voltar a ver não.

Passo a passo de um gesto no `/camera`: (1) o `estudio` conecta → `episodioAtivo()` → com episódio, abre `video:<uid>` e `gestos:<uid>` e `reavaliar()`; (2) `situacao()` → `{ ligados: true, reconhecerAqui: true }`, mas a câmera ainda não tem fluxo → `aguardando_video`, nenhum worker; (3) o toque liga a câmera (o consentimento) → a publicação vê o fluxo → `reavaliar()` → `definir(... video: true)` → `criar` → `carregando` → `reconhecendo`; (4) a mão segura ✌️ por 1 s → `enviar_gesto` → `enviado` → `ultimoGesto`; (5) alguém desliga no `/controle` → `gestos_mudaram` em `gestos:<uid>` → `situacao()` → `ligados: false` → `fechar` do worker.

## Exemplo

`interruptor-desliga-o-worker` ([`CameraNoAr.test.tsx#L850-L873`](../../src/app/telas/CameraNoAr.test.tsx#L850-L873)): gestos ligados, câmera conectada; depois de 500 ms, 1 reconhecedor vivo. O banco passa a dizer `ligados: false` e chega o `gestos_mudaram`: exatamente **1** `situacao()` a mais e **0** reconhecedores vivos (o registro do falso termina em `fechar#0`). Ligado de novo, outro aviso: 1 vivo. Antes desta tarefa, o mesmo cenário não criava reconhecedor nenhum (a rota não reconhecia).

`presenca-sem-quadro` ([`#L1007-L1022`](../../src/app/telas/CameraNoAr.test.tsx#L1007-L1022)): com o worker dizendo 90 ms por quadro (e 20 ms de ida e volta no relógio falso), a última presença é `{ tipo, dispositivoId, obs, video, gestos }` e `gestos` é exatamente `{ estado: 'reconhecendo', quadrosPorSegundo: 10, msPorQuadro: 90 }`; nenhuma `confianca`, pontuação ou imagem no JSON das presenças.

## Verificação

**TDD.** Os testes vieram antes: `useGestos.test.ts` sem o módulo falhou na importação ("no tests"); `npx vitest run src/app` com os testes novos e o código antigo: 11 falhas e 2 arquivos sem importar (`CameraNoAr.test.tsx` e `VideoDoFluxo.test.tsx`); depois da implementação, todos passam.

**Suíte (primeira entrega):** `npm test`: 78 arquivos, 3 132 testes (eram 3 086 no VER-064: mais 20 de `useGestos.test.ts`, 18 do bloco `gestos` do `/camera`, 6 do `/obs/camera` e 2 do `VideoDoFluxo`). `src/app` sem `telas/`: 10 arquivos, 108 testes; `src/app/telas`: 13 arquivos, 456 testes.

**Sabotagens** (cópia do repositório no scratchpad, `node_modules` por link, `npx vitest run --no-cache --no-fsModuleCache`, cada uma desfeita; `diff -rq` do `src` contra o repositório sem diferença ao fim). As 6 do brief primeiro:

| Id | Sabotagem | Teste que pega | Resultado |
|---|---|---|---|
| S1 | cria o reconhecedor antes do toque (vídeo sempre disponível, fonte sem a câmera) | `gestos-so-com-camera-ligada` | pega |
| S2 | segundo `ligar` (outro `getUserMedia`) para os gestos | `gestos-sem-segundo-getusermedia` | pega |
| S3 | não fecha com o interruptor desligado (o banco nunca desliga depois de ligar) | `interruptor-desliga-o-worker` | pega |
| S4a | presença com pontuações junto do `msPorQuadro` | `presenca-sem-quadro` | pega |
| S4b | presença com a pontuação (0,9) no lugar do `msPorQuadro` | `presenca-sem-quadro` | pega |
| S5 | reconhece no OBS com `reconhecerAqui: false` | `obs-camera-so-com-computador` | pega |
| S6 | segunda guarda de saída no `/obs/camera` | `selo-com-gestos` | pega |
| S7 | sem "uma por vez" (cada reavaliação consulta, a resposta que chegar vale) | `duas seguidas → uma por vez` | pega |
| S8 | `situacao()` rejeitada mantém o banco anterior | `situacao-falhou-desliga` | pega |
| S9 | gesto `negado` não reavalia | `negado-reavalia-na-rota` (2) | pega |
| S10 | sem parada imediata (vídeo fora, página escondida) | `pagina-escondida-para-na-hora` | pega |
| S11 | "tentar de novo" nunca aplicado | `tentar-de-novo-so-em-evento-novo` | pega |
| S12 | `/camera` sem o ouvinte de `visibilitychange` | `pagina-escondida-para` | pega |
| S13 | o tópico de gestos não fecha com o de vídeo | `canal-de-gestos-so-com-episodio`, `revogado-para-os-gestos` | pega |
| S14 | `gestos.parar()` fora do `encerrarTudo` do `/camera` | — | **não pega**: o `estudio.parar()` do mesmo `encerrarTudo` chama o `aoFecharCanais`, que reavalia sem episódio e fecha o worker; duas camadas para o mesmo efeito (a do `parar` ainda solta os ouvintes do canal comutável, que ninguém mais aciona) |
| S15 | `VideoDoFluxo` por `src` em vez de `srcObject` | `video-por-srcobject` (2) | pega |
| S16 | presença leva `desligados` | `presenca-com-gestos` | pega |
| S17 | `/obs/camera` mostra a situação dos gestos fora do selo | `obs-camera-nada-na-tela` | pega |
| S18 | sem episódio ainda consulta o banco | `sem episódio, nenhuma consulta` | pega |
| S19 | o toque não é evento novo para os gestos | `sem-suporte-sugere-o-computador` | pega |
| S20 | `/camera` ignora `dispositivo_mudou` | `onde-reconhecer` | pega |
| S21 | o status mostra `desligados` sem gesto | `status-dos-gestos` e `tela-preta-sem-video` (E4, 10 situações) | pega |
| S22 | `/obs/camera` sem o ouvinte de `visibilitychange` | `obs-camera-so-com-computador` | pega |
| S23 | `/obs/camera` não reavalia quando o vídeo muda nem quando chega o fluxo | `obs-camera-so-com-computador` | pega |
| S24 | status com a situação ao vivo, não a do toque | `sem-suporte-sugere-o-computador` | pega |

**24 de 25 pegas** (S14 explicada acima). Segunda rodada, depois de tirar a constante duplicada dos testes (só nome): a cópia foi refeita do repositório e as 25 rodaram de novo, com o mesmo resultado.

**Rodada de revisão 1.** A revisão independente rodou 22 sabotagens próprias (A–X) e 7 sondas (P1–P7) numa cópia; 11 sabotagens sobreviviam à suíte. Correções:

| Achado | Correção | Prova |
|---|---|---|
| I1 — câmera ligando/desligando sem teste (`CameraNoAr.tsx`, `gestos.reavaliar()` na publicação) | `camera-desligada-fecha-o-worker` (a faixa perdida sem religar fecha o worker) e `camera-lenta-reconhece-quando-liga` (o `getUserMedia` mais lento que a `rpc`; as sondas P1 e P2 do revisor no estilo da suíte) | C pega |
| I1 — `estudio` caído e a condição `&& estudioAberto` | `estudio-caido-fecha-o-worker` (e a reabertura em 5 s religa) e `obs-camera-estudio-caido-fecha-o-worker` | E2, I, H, H2 pegam |
| I1 — queda do tópico de gestos | `topico-de-gestos-caido` (reavalia o dispositivo, fecha o vídeo e o worker) e `obs-camera-topico-de-gestos-caido` | G2, G pegam |
| I1 — episódio novo tenta de novo (D11) | `episodio-novo-tenta-de-novo` e `obs-camera-episodio-novo-tenta-de-novo` (voltar a ver não solta o `sem_suporte`; o `episodio_ativo_mudou`, sim) | B, B2 pegam |
| I1 — "tentar de novo" na coalescência (`tentar = tentar \|\| tentarEsta`) | `tentar-de-novo-na-coalescencia` (o toque consulta com a câmera fora; a câmera liga no meio; a consulta nova leva o "tentar de novo") | F pega |
| N1 — "há N s" aceitava qualquer número | `ultimo-gesto-ha-n-segundos`: o toque 7,3 s depois do envio mostra exatamente `Último gesto: ✌️ (há 7 s) · enviado` | X pega |
| N2 — `gestos.parar()` do `/obs/camera` redundante como a S14 | registrado, sem teste novo: a outra camada (o `estudio.parar()` → `aoFecharCanais` → reavaliar sem `estudio` → desligados) agora tem teste próprio nas duas rotas, e o que só o `parar` faz (soltar os ouvintes do canal) está provado em `parar-solta-os-ouvintes`; a diferença entre as duas camadas não é observável pela rota (ninguém mais aciona o canal comutável depois da saída) | I2 e S14 não pegam (registradas) |
| N3 — `parar` sem prova de soltar os ouvintes | `parar-solta-os-ouvintes` (o `acompanharGestos` direto sobre um canal real mínimo: 2 ouvintes, 0 depois do `parar`, idempotente) | P pega |
| N4 — `situacao()` resolvendo `null` travava as consultas (sonda P5) | `lerSituacao` ([`useGestos.ts#L27-L40`](../../src/app/useGestos.ts#L27-L40)): fora da forma vale desligados, sem lançar dentro do `then`; `situacao-fora-da-forma` (`null`, `undefined`, texto, getter que lança): desligados, a consulta sai de "em curso" e a próxima sai | N4 (sem a defesa) pega |
| N5 — guardas redundantes (`minha !== geracao`, `pendente = false` sem episódio) | mantidas como defesa em profundidade, com comentário dizendo que são extra | A e M não pegam (registradas) |

As 23 sabotagens (as 22 do revisor, com o texto de A e M ajustado aos comentários novos, e a do N4) rodaram na cópia do implementador sobre os 5 arquivos de teste da tarefa: **19 pegas**; não pegam A, M (N5), I2 (N2) e V (o receptor já retira o fluxo fora de `conectado`, redundância apontada pelo revisor). Pegam as 10 que o controlador pediu (C, E2, I, G, G2, H, H2, B, B2, F) e P, X e N4. As 25 sabotagens da primeira entrega rodaram de novo (a S5 e a S18 com o texto novo: a leitura da resposta foi para `lerSituacao`, e o ramo sem episódio ganhou comentário): o mesmo resultado (24 pegas, S14 não). As duas listas rodaram duas vezes, com a cópia refeita do repositório entre elas, e o `diff -rq` do `src` contra o repositório ficou sem diferença.

**Suíte (rodada 1):** `npm test`: 78 arquivos, 3 147 testes (mais 6 de `useGestos.test.ts`, 6 do `/camera` e 3 do `/obs/camera`).

**Âncoras e tamanhos:** `CameraNoAr.tsx` 531 linhas (âncora mais longa `#L95-L411`, VER-052/VER-056), `ObsCameraNoAr.tsx` 406 (`#L60-L338`, VER-053), `useDispositivo.ts` 277 (`#L107-L258`), `base.css` 584 (539 no mínimo do plano); `npm run check-docs` confere todas.

**Checagens:** `npm run check` com 0 erros sobre o conteúdo final (typecheck, 3 147 testes, `check-docs`, `check-doc-secrets`, `rpc:grants-check`, `data-api:check`, `check-deps-audit`). O teste instável conhecido `obsWebsocket.test.ts > autenticacao` (fora desta tarefa) não falhou nas rodadas desta tarefa.

**Revisão focada da rodada de revisão 1:** aprovada; 0 críticos, 0 importantes. Reaplicou 4 sabotagens (C, E2, G2 e F) numa cópia nova, todas pegas; `tsc` 0 erros; os 5 arquivos de teste da tarefa com 147 passando. Nits: (a) as sabotagens I, G, H, H2, B e B2 não foram reexecutadas pelo revisor (limite de 4; a prova delas é a rodada do implementador, 19 de 23 pegas, duas vezes); (b) no README de `src/app/telas/`, as linhas do `CameraNoAr.test.tsx` e do `ObsCameraNoAr.test.tsx` começavam pela contagem antiga ("39 testes"), o que confundia a leitura; agora começam por "Na E4, 39 testes", e a contagem nova segue em "Desde o VER-065". Reconferência pontual (nit de documentação): `npm run check-docs` e `check-doc-secrets`.

## Riscos

- **Só falsos aqui:** o reconhecedor, o worker e a fonte de quadros dos testes de tela são os falsos do domínio (o MediaPipe não roda no jsdom). O modelo real no Chromium, o `<video>` fora do DOM tocando com quadros que mudam (F13), a ausência de requisições para fora e os 13 passos da conferência ficam para a Tarefa 9 ([PLA-006](../planos/2026-11-28-e5-gestos.md)); o iPhone (WASM SIMD e worker de módulo, F12) e a Fonte do OBS fora da cena no ar (F18) só o responsável prova.
- **Uma consulta por vez:** uma `situacao()` que nunca responda seguraria as reavaliações seguintes; o tempo-limite de 15 s do `fetch` em `/rest/v1/` ([VER-021](2026-11-26-021-tempo-limite-supabase.md)) a faz rejeitar, e a rejeição desliga os gestos até o próximo evento (nada tenta de novo sozinho). Uma falha de rede passageira deixa os gestos desligados até um evento (toque, aviso, volta a ver, tópico reconectado): para o lado seguro.
- **Duas consultas ao abrir o tópico:** a do fim da consulta do episódio e a do tópico conectado (a segunda espera a primeira). Uma `rpc` a mais por abertura; nenhum laço.
- **Status do momento do toque:** a situação dos gestos fica a do toque nos 3 s do status (o último gesto, não: ele aparece se chegar no meio). No primeiro toque, que liga a câmera, aparece "aguardando a câmera".
- **Presença sem `desligados`:** a aba mostra "situação desconhecida" no instante entre o interruptor ligar e a câmera reler; e uma câmera além das três que recebem o aviso (D4) relê só nos outros eventos (risco já registrado no PLA-006).
- **`aoFecharCanais` desliga os gestos:** com o `estudio` fechado ou negado (não com `reconectando`), os gestos param até a reabertura (5 s); de propósito (o dispositivo pode ter sido revogado), mas um gesto feito nessa janela não sai.
- **S14 e I2 não pegam:** o `gestos.parar()` do `encerrarTudo` das duas rotas é coberto também pelo `aoFecharCanais` (agora com teste próprio); as duas camadas ficam. A e M (guardas extra do `acompanharGestos`, N5) e V (a condição `conectado` do `/obs/camera`, que o receptor já garante) também ficam como defesa em profundidade.
- **Frases diferentes da aba:** as do `/camera` (inteiras) e as da aba (curtas, `TEXTO_DA_SITUACAO_DOS_GESTOS`) não são reaproveitadas, de propósito; mudar o nome de uma situação pede mexer nas duas e nos testes.
