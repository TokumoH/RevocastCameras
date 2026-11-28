# VER-064 — E5, Tarefa 7: palco com o tópico de gestos; interruptor e confirmação no `/controle` e no painel; onde reconhecer

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-064 |
| Título | E5, Tarefa 7: a rota do palco abre o tópico `gestos:<uid>` da própria sessão com o episódio (no lugar do `SEM_CANAL_DE_GESTOS`) e o reabre sozinho sem derrubar o toque; o palco falso lê o interruptor da carga (no lugar do `gestosLigados()` falso); o interruptor dos gestos e o "Último gesto" no `PainelDeComandos` (o `/controle` e a aba Ao vivo); na aba, o seletor "Reconhecer gestos" de cada câmera, a situação dos gestos na lista e o item "Gestos" no checklist |
| Gravidade | alta |
| Tipo | implementação · interface |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-064-e5-interruptor-e-confirmacao.md` |
| Arquivos | `src/app/telas/{PalcoNoAr.tsx,PalcoNoAr.test.tsx,Controle.tsx,Controle.test.tsx,AbaAoVivo.tsx,AbaAoVivo.test.tsx,README.md}`, `src/app/{useAoVivo.ts,servicosFalsos.ts,README.md}`, `src/shared/ui/{PainelDeComandos.tsx,README.md}`, `src/shared/styles/{base.css,README.md}`, `src/domains/acesso/{dispositivos.ts,dispositivos.test.ts,README.md}`, `src/shared/infra/{aoVivoSupabase.ts,aoVivoSupabase.test.ts,README.md}`, `docs/verificacoes/README.md`, este registro (22 arquivos) |

**Revisões:** revisão 1 (2026-11-28, independente): spec ✅, qualidade aprovada; 0 críticos, 1 importante (I1: o desligar indisponível com o canal fora, de desenho) e 5 nits (N1–N5). Decisão do controlador: I1, N2, N3 e N4 incorporados (ver [Verificação](#verificação), "Rodada de revisão 1"); N1 e N5 ficam nos [Riscos](#riscos).

## Problema

Depois das Tarefas 1 a 6 do [PLA-006](../planos/2026-11-28-e5-gestos.md), o gesto já atravessava o domínio, o banco e os adaptadores, mas não chegava a ninguém nas telas:

- a rota do palco passava ao serviço do palco o `SEM_CANAL_DE_GESTOS`, um canal congelado que nunca entrega gesto nem aviso ([VER-059](2026-11-28-059-e5-palco-com-gestos.md)): nenhum gesto publicado pelo banco (`enviar_gesto`) era executado, e o aviso `gestos_mudaram` de `definir_gestos_ligados` não fazia o palco reler o interruptor;
- o palco falso dos testes (`criarFalsosDeDispositivo`) respondia `gestosLigados()` sempre com `false` ("neutro até a Tarefa 7"): com o tópico aberto, o palco relê o interruptor logo depois de assinar e voltaria a "desligados" em todo teste;
- nenhuma tela chamava `definirGestosLigados` (D4, D7): não havia como ligar ou desligar os gestos sem mexer no banco à mão, e o `PainelDeComandos` mostrava o gesto só como "Gesto sem ação no mapa" ou "✂️ Clipe ✓", sem dizer que foi um gesto (D6; DES-001 §10.1: "🤟 Clipe ✓");
- a aba Ao vivo não tinha onde escolher em qual aparelho reconhecer (D5: `definir_reconhecimento`, depois `dispositivo_mudou`), não mostrava a situação dos gestos que a câmera e o `obs_camera` já publicam na presença (D12) e o checklist não falava de gestos;
- a lista de dispositivos não lia `reconhecer_no`, então a tela não sabia qual valor o seletor deveria mostrar.

## Era proposital?

Sim, como etapa. O plano põe estas peças na Tarefa 7 (estrutura de arquivos: "`PalcoNoAr.tsx` … palco com o tópico de gestos | 7"; D6, D7), e o código commitado as marca como pendentes: o comentário do `SEM_CANAL_DE_GESTOS` ("a Tarefa 7 o abre, com o adaptador da Tarefa 4", commit `cd469ff`), o do palco falso ("neutro (desligados) até a Tarefa 7 programar o interruptor nos falsos") e os Riscos do VER-059 e do [VER-061](2026-11-28-061-e5-adaptadores-gestos.md) ("Para a Tarefa 7"): reenviar o mesmo valor não gera aviso, então a tela precisa tratar "O palco não confirmou a mudança." sem travar; o `ultimo` com `acao: 'nenhuma'` e `gesto_sem_acao`; a tradução de `54000` para `limite`. A migração ([VER-060](2026-11-28-060-e5-banco-gestos.md)) já tem `definir_gestos_ligados`, `definir_reconhecimento` e a coluna `reconhecer_no` desde a E0.

**Divergências do brief (seguido o código commitado; as 1–6 não mudam decisão do plano; a 7, da revisão 1, desvia da letra da D7 a favor da I10 e vai ao responsável):**

| # | Brief | Feito | Motivo |
|---|---|---|---|
| 1 | `PalcoNoAr.test.tsx` "inteiro passando **sem mudar expectativa** além dos campos novos do estado" | as 12 expectativas de `abertos()` com episódio ganham `m.gestos()` (`gestos:<uid>`) | abrir um quarto tópico muda a lista de canais abertos por definição (o plano: "4 no palco"); nenhuma outra expectativa mudou, e o resto do arquivo passa igual |
| 2 | `TEXTO_DOS_GESTOS` com 10 chaves | as 10, literais, mais `naoMudou` ("A mudança dos gestos não foi enviada. Tente de novo.") | a D7 pede frase fixa para `rede`, e o brief não tem uma; reaproveitar "O comando não foi enviado" ou "O palco não confirmou" diria outra coisa |
| 3 | "10 000 ms sem o estado novo → a frase" | os 10 s contam da **resposta** do banco; antes dela, "Mudando…" até o tempo-limite de 15 s do cliente ([VER-021](2026-11-26-021-tempo-limite-supabase.md)) virar `rede` e a frase `naoMudou` | se o prazo contasse do toque, uma função lenta mostraria "não confirmou" com a chamada ainda em curso e o switch ao mesmo tempo desabilitado ("Mudando…"); assim a frase só aparece quando o banco já aceitou e o palco não confirmou, e nada trava por mais de 15 + 10 s |
| 4 | "pode usar o valor que a função devolve" (Riscos do VER-059 e do VER-061) | `mudarGestos(ligado): Promise<void>` (a interface do brief); a confirmação é sempre o estado no ar | `definir_gestos_ligados` devolve o valor pedido nos dois casos (gravou ou já era esse), então o retorno não distingue "mudou" de "já era": quem distingue é o estado no ar, e o caso "já era" cai no prazo, como o VER-059 pede |
| 5 | arquivos a modificar: `PalcoNoAr`, `PainelDeComandos`, `useAoVivo`, `Controle`, `AbaAoVivo`, `base.css` e READMEs | também `domains/acesso/dispositivos.ts` (`Dispositivo.reconhecerNo`), `shared/infra/aoVivoSupabase.ts` (`listarDispositivos` lê `reconhecer_no`), os testes deles e `app/servicosFalsos.ts` | sem o valor gravado, o seletor "Reconhecer gestos" não teria o que mostrar; o falso do palco é o "`gestosLigados()` falso" que a tarefa substitui |
| 6 | palco "abre `gestosDoPalco()` com os outros canais" | abre com o `:controle` e o `:estado`, mas a perda **só** dele não derruba os outros dois: `gestosReabertos` fecha a alça morta e abre outra em 5, 10, 20… até 60 s | tratar o tópico de gestos como os outros (`canalPerdido`) faria um `negado` só dele (migração ainda não aplicada, política) fechar e reabrir o toque a cada 5 s; o gesto é o acessório e falha para o lado seguro (nenhum chega), e o toque continua |
| 7 | interruptor desabilitado "fora de `podeComandar`" (D7 do PLA-006; o brief: "canal fora de `conectado`") | revisão 1, I1: só **ligar** pede `podeComandar`; com o último estado no ar = ligados, **desligar** vale também com o canal fora (na aba, não durante a ação no episódio) | **desvio consciente da letra da D7 a favor da I10** ("desligar nunca é negado"): o desligar é a proteção contra o gesto acidental (DES-001 §2) e `definir_gestos_ligados` vai por `rpc` (HTTP), não pelo Realtime; com só o WebSocket desta tela fora e o palco e a câmera no ar, os gestos continuariam disparando sem como desligar. **Vai à lista de decisões do responsável (Tarefa 9, Passo 4), junto com as D1–D14** |

## Solução

1. **Palco** ([`PalcoNoAr.tsx`](../../src/app/telas/PalcoNoAr.tsx#L71-L154)): `gestosReabertos(abrir, agendar)` embrulha `canais.gestosDoPalco()` num canal que o serviço do palco vê a sessão inteira; com episódio, `iniciarSessao` o cria junto com o `:controle` e o `:estado` e o passa a `criarPalco` (`canalDeGestos`); `pararSessao` o fecha. A volta a `conectado` chega ao palco (que relê o interruptor, D4); `fechado` ou `negado` fecham a alça e agendam outra com `esperaDaReabertura`.
2. **Palco falso** ([`servicosFalsos.ts`](../../src/app/servicosFalsos.ts#L1011-L1017)): `gestosLigados(episodioId)` devolve o interruptor da carga programada; sem carga do episódio, `invalido` (como `carregar`).
3. **`PainelDeComandos`** ([`PainelDeComandos.tsx`](../../src/shared/ui/PainelDeComandos.tsx#L36-L69), [interruptor](../../src/shared/ui/PainelDeComandos.tsx#L147-L271), [painel](../../src/shared/ui/PainelDeComandos.tsx#L273-L370)): `TEXTO_DOS_GESTOS`, `ESPERA_DO_INTERRUPTOR_MS` e as props `gestosLigados`, `mudarGestos` e `mudandoGestos`. Acima dos avisos, o `InterruptorDosGestos`: `role="switch"` "Gestos" (nome pelo `aria-labelledby`), `aria-checked` = `gestosLigados` do estado no ar; o toque guarda o valor pedido, chama `mudarGestos(!atual)` e mostra "Mudando…"; o estado no ar com o valor pedido confirma; o estado com o valor antigo não muda nada; sem confirmação 10 s depois da resposta do banco, "O palco não confirmou a mudança." e o switch de volta; erro → `fraseDoErroDosGestos` (só o motivo de `ErroDoAoVivo`; qualquer outro erro, inclusive com texto do servidor, vira `naoMudou`). Desabilitado sem estado no ar e enquanto muda; ligar pede `habilitado`; desligar, com o último estado no ar = ligados, vale também sem `habilitado` (canal fora; I10; revisão 1, I1), salvo com `podeDesligarGestos = false` (prop nova, padrão `true`). O `ultimo` com `origem: 'gesto'` vira o parágrafo `ultimo-gesto`: "Último gesto: 🤟 Clipe …" e depois "… ✓" (`descreverGesto`: o emoji de `GESTOS` e o nome de `ACOES`), "🤟 gesto sem ação no mapa" e, na recusa ou falha, o emoji e a frase fixa do motivo.
4. **`useAoVivo`** ([`useAoVivo.ts`](../../src/app/useAoVivo.ts#L55-L65), [L313-L356](../../src/app/useAoVivo.ts#L313-L356)): devolve `gestosLigados` (o do estado no ar deste episódio; `null` sem ele), `mudandoGestos` (contagem de chamadas em curso) e `mudarGestos(ligado)` (`repo.definirGestosLigados(episodio, ligado)`; sem episódio, `estado_invalido` sem chamar o banco; `negado` ou sessão vencida → `reavaliar()`, e o erro segue para a tela).
5. **Telas**: o `/controle` ([`Controle.tsx`](../../src/app/telas/Controle.tsx#L85-L87)) e a seção Comandos da aba ([`AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L1221-L1223)) passam as três props (na aba, com o mesmo `habilitado` dos comandos e `podeDesligarGestos={!bloqueado}`: nada sai durante uma ação no episódio, nem o desligar; no `/controle`, o padrão `true`).
6. **Aba Ao vivo** ([textos](../../src/app/telas/AbaAoVivo.tsx#L52-L82), [checklist](../../src/app/telas/AbaAoVivo.tsx#L198-L203), [`itemDosGestos`](../../src/app/telas/AbaAoVivo.tsx#L375-L390), [`mudarReconhecimento`](../../src/app/telas/AbaAoVivo.tsx#L669-L692), [lista](../../src/app/telas/AbaAoVivo.tsx#L732-L744), [linha](../../src/app/telas/AbaAoVivo.tsx#L788-L816)): cada câmera não revogada ganha o seletor "Reconhecer gestos" (no celular / no computador), que mostra o `reconhecerNo` da lista (ou o pedido em curso); a troca chama `definir_reconhecimento` e, aceita, manda `dispositivo_mudou` com o id da câmera em `estudio` e relê a lista; erro → frase fixa, nenhum aviso, o seletor volta, `negado` → `reavaliar()`; sem canal, "Mudou no banco, mas o aviso pelo canal não saiu…". A câmera e o `obs_camera` conectados mostram "Gestos: …" da presença (`fraseDosGestos`; no celular, `lento` e `sem_suporte` levam "reconheça no computador"). Com episódio, o checklist ganha o item "Gestos" (`itemDosGestos`).
7. **Lista de dispositivos** ([`dispositivos.ts`](../../src/domains/acesso/dispositivos.ts#L83-L97), [`aoVivoSupabase.ts`](../../src/shared/infra/aoVivoSupabase.ts#L100-L121)): `Dispositivo.reconhecerNo` (`celular` | `computador`); o adaptador seleciona também `reconhecer_no` (nulo ou valor desconhecido = `celular`, o padrão da D5).
8. **Estilo** ([`base.css`](../../src/shared/styles/base.css#L540-L581)): `.interruptor-dos-gestos` (pílula com trilho e bolinha, tokens, `[aria-checked="true"]` em ciano, desabilitado com borda tracejada e `--gray`, sem `opacity`), `.ultimo-gesto`, `.situacao-dos-gestos` e `.reconhecer-gestos`, no fim do arquivo; o seletor com `min-height: 44px` (revisão 1, N4), só na classe própria.

## Por que esta solução

- **Componentes e reuso:** o interruptor e a confirmação moram no `PainelDeComandos`, o componente único do `/controle` e da aba (D6, D7); a aba ganha o mesmo comportamento sem código próprio. As frases da situação dos gestos seguem a forma das do vídeo (`TEXTO_DO_VIDEO`, `fraseDoVideo`, `itensDoVideo`), e `gestosDe` usa a mesma regra de `videoDe` (só a sessão atual, só o próprio tipo, revogado não fala).
- **GRASP Pure Fabrication:** `gestosReabertos` é uma fabricação da rota (como o `criarCanalComutavel` do vídeo): o serviço do palco (domínio) continua vendo uma porta só, `CanalDeGestosDoPalco`, e não sabe de reabertura; o domínio não mudou.
- **DDD:** `reconhecerNo` entra no `Dispositivo` do contexto Acesso (onde a linha de `dispositivos` já é lida), com a regra "nulo = celular" da D5 no adaptador; a tela só escolhe o que mostrar, e o banco decide (`definir_reconhecimento` só para equipe e admin; `definir_gestos_ligados` para qualquer membro e só no episódio ativo).
- **O interruptor não mente (foco da revisão, 11):** a tela mostra o valor do estado no ar, nunca o do toque; o banco avisa o palco sem levar valor (D4) e o palco relê; a tela espera esse estado e, sem ele, diz que não houve confirmação.
- **Desligar sempre funciona (I10):** a frase do limite diz que só o ligar espera; e, desde a revisão 1 (I1), o desligar também não depende do canal desta tela: com o último estado no ar = ligados, o switch pede `false` mesmo com o `:controle` ou o `:estado` fora, porque a função vai por HTTP e o banco nunca o nega. É um **desvio consciente da letra da D7** ("desabilitado … fora de `podeComandar`") a favor da I10, registrado na divergência 7 e levado à lista de decisões do responsável (Tarefa 9). Ligar continua pedindo o canal: sem ele, a tela não vê o estado no ar e não teria como confirmar que ligou. Sem estado conhecido (`null`) ou já desligado, nada muda; a confirmação do desligar sem canal cai no prazo ("O palco não confirmou a mudança.") sem travar.
- **Segurança:** nenhuma frase vem do servidor (só o motivo da porta, traduzido no adaptador); nenhum dado vira HTML (texto React); o tópico de gestos só recebe (o teste confere que nada é enviado nem marcado nele).
- **Otimização:** a reabertura do tópico de gestos usa a espera crescente comum (`esperaDaReabertura`, até 1 min), sem laço; o palco já relê o interruptor no máximo uma vez a cada `RELEITURA_MINIMA_MS`.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Tratar o tópico de gestos como o `:controle` e o `:estado` (`fechado`/`negado` → `canalPerdido`) | um `negado` só dele (migração da E5 ainda não aplicada, por exemplo) fecharia o toque a cada 5 s; os gestos são o acessório e falham para o lado seguro |
| Deixar o tópico de gestos morto até a próxima sessão do episódio | um `CHANNEL_ERROR` isolado desligaria os gestos até trocar de episódio ou reconectar o `estudio`, sem aviso na tela |
| Mudar o switch no toque e desfazer no erro (otimista) | o switch mentiria enquanto o palco não confirma (o foco da revisão 11 pede o contrário) e o caso "o banco já tinha esse valor" nunca seria corrigido |
| Manter o switch desabilitado fora de `podeComandar` também no desligar (letra da D7) | com só o WebSocket desta tela fora e o palco e a câmera no ar, os gestos continuariam disparando sem como desligá-los daqui (revisão 1, I1); a I10 pede o contrário |
| Liberar também o ligar sem canal | sem o `:estado`, a tela não vê o valor no ar nem a confirmação; ligar é a ação que pode causar o gesto acidental, e o limite do banco só vale nele |
| Desligar sem canal também durante a ação no episódio da aba | na janela do clique até a nova consulta, o episódio da tela pode não ser o atual (rodada 1 da Tarefa 9 da E3, I1); a regra dos comandos vale também aqui |
| Prazo de 10 s a partir do toque | com a função lenta, a frase "não confirmou" apareceria com a chamada em curso; ver a divergência 3 |
| `mudarGestos` devolvendo o valor gravado (`Promise<boolean>`) | a função devolve o valor pedido nos dois casos; não ajuda a tela e muda a interface do brief |
| Seletor "Reconhecer gestos" sem ler `reconhecer_no` (só o padrão `celular`) | depois de escolher "no computador" e recarregar a aba, a tela mostraria "no celular" mentindo |
| Sugestão "reconheça no computador" também no `obs_camera` | o `obs_camera` já é o computador; a sugestão só faz sentido no celular |
| Item "Gestos" no checklist também sem episódio | o interruptor é do episódio (`episodios.gestos_ligados`): sem episódio não há valor a mostrar, e o `checklist-itens` da E3 continua com a mesma lista |
| `opacity` no switch desabilitado (como `.botao:disabled`) | o teste `css-da-camera` recusa `opacity` em regra com texto do fim do arquivo; a borda tracejada e o `--gray` mantêm o texto legível |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/app/telas/PalcoNoAr.tsx`](../../src/app/telas/PalcoNoAr.tsx#L71-L154) | 71–154 | `gestosReabertos` no lugar do `SEM_CANAL_DE_GESTOS` |
| [`src/app/telas/PalcoNoAr.tsx`](../../src/app/telas/PalcoNoAr.tsx#L372-L425) | 372–425 | a sessão cria, passa e fecha o canal de gestos; comentário da rota |
| [`src/app/telas/PalcoNoAr.test.tsx`](../../src/app/telas/PalcoNoAr.test.tsx#L1092-L1243) | 1092–1243 | bloco `tópico de gestos` (6 testes); `m.gestos()` e as 12 listas de `abertos()` |
| [`src/app/servicosFalsos.ts`](../../src/app/servicosFalsos.ts#L1011-L1017) | 1011–1017 | `gestosLigados` do palco falso lê a carga |
| [`src/shared/ui/PainelDeComandos.tsx`](../../src/shared/ui/PainelDeComandos.tsx#L36-L69) | 36–69 | `TEXTO_DOS_GESTOS`, `ESPERA_DO_INTERRUPTOR_MS`, `fraseDoErroDosGestos` |
| [`src/shared/ui/PainelDeComandos.tsx`](../../src/shared/ui/PainelDeComandos.tsx#L147-L271) | 147–271 | `descreverGesto` e `InterruptorDosGestos` (revisão 1, I1: `podeTocar`, L219–L223, e `disabled`, L260) |
| [`src/shared/ui/PainelDeComandos.tsx`](../../src/shared/ui/PainelDeComandos.tsx#L273-L370) | 273–370 | props novas (`podeDesligarGestos`, L308–L312), "Último gesto" e o interruptor acima dos avisos |
| [`src/app/useAoVivo.ts`](../../src/app/useAoVivo.ts#L313-L356) | 55–65, 313–356 | `gestosLigados`, `mudandoGestos`, `mudarGestos` |
| [`src/app/telas/Controle.tsx`](../../src/app/telas/Controle.tsx#L61-L87) | 61–62, 85–87 | a exceção do desligar (comentário) e as três props no `PainelDeComandos` |
| [`src/app/telas/Controle.test.tsx`](../../src/app/telas/Controle.test.tsx#L827-L1105) | 827–1105 | bloco `interruptor e confirmação dos gestos` (13 testes; revisão 1: `interruptor-desabilitado` no contrato novo, `interruptor-desliga-sem-canal` e a frase que some em `interruptor-sem-confirmacao-avisa`); `definirGestosLigados` espiado em `servicosDeTeste` |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L52-L82) | 52–82, 198–203, 375–390, 669–692, 732–744, 788–816, 904, 1198–1223 | textos, `fraseDosGestos`, `itemDosGestos`, `mudarReconhecimento`, `gestosDe`, a linha da lista, o checklist e as props (com `podeDesligarGestos={!bloqueado}`, L1223) |
| [`src/app/telas/AbaAoVivo.test.tsx`](../../src/app/telas/AbaAoVivo.test.tsx#L1547-L1782) | 1547–1782 | bloco `gestos` (6 testes; revisão 1: `interruptor-na-aba-desliga-sem-canal`, `onde-reconhecer-so-camera-nao-revogada` e os 44 px em `onde-reconhecer`); `reconhecerNo` no falso e o repositório de teste com as duas funções |
| [`src/domains/acesso/dispositivos.ts`](../../src/domains/acesso/dispositivos.ts#L83-L97) | 83–97 | `Dispositivo.reconhecerNo` |
| [`src/domains/acesso/dispositivos.test.ts`](../../src/domains/acesso/dispositivos.test.ts#L120-L130) | 120–130 | o objeto base ganha `reconhecerNo` |
| [`src/shared/infra/aoVivoSupabase.ts`](../../src/shared/infra/aoVivoSupabase.ts#L100-L121) | 100–121 | `listarDispositivos` lê `reconhecer_no` |
| [`src/shared/infra/aoVivoSupabase.test.ts`](../../src/shared/infra/aoVivoSupabase.test.ts#L144-L168) | 144–168 | `listar-dispositivos` com `computador`, nulo e valor desconhecido |
| [`src/shared/styles/base.css`](../../src/shared/styles/base.css#L540-L581) | 540–581 | classes do interruptor, do último gesto, da situação e do seletor (`min-height: 44px` em L581, revisão 1, N4) |
| [`src/app/telas/README.md`](../../src/app/telas/README.md), [`src/app/README.md`](../../src/app/README.md), [`src/shared/ui/README.md`](../../src/shared/ui/README.md), [`src/shared/styles/README.md`](../../src/shared/styles/README.md), [`src/domains/acesso/README.md`](../../src/domains/acesso/README.md), [`src/shared/infra/README.md`](../../src/shared/infra/README.md) | — | descrições, contagens de testes e riscos |
| [`docs/verificacoes/README.md`](README.md) | — | linha deste registro e campo "Arquivos" |

## Lógica

```mermaid
flowchart LR
    G{gestosLigados} -- null --> D[desabilitado]
    G -- true --> L{habilitado ou podeDesligarGestos?}
    G -- false --> H{habilitado?}
    L -- sim --> T[toque pede false]
    L -- não --> D
    H -- sim --> U[toque pede true]
    H -- não --> D
    T & U --> M[Mudando… desabilitado até confirmar, errar ou o prazo]
```

```mermaid
sequenceDiagram
    participant T as /controle ou aba (PainelDeComandos)
    participant H as useAoVivo
    participant B as banco (definir_gestos_ligados)
    participant P as palco (gestos:uid)
    T->>T: toque: espera = !estado.gestosLigados; "Mudando…"
    T->>H: mudarGestos(espera)
    H->>B: rpc(episódio ativo, espera)
    B-->>H: valor gravado (ou erro: negado, estado_invalido, limite, rede)
    B-)P: gestos_mudaram (sem valor; só quando mudou)
    P->>P: relê gestos_ligados no banco
    P-)T: estado no ar com gestosLigados (via :estado)
    T->>T: estado == espera → switch muda; senão, 10 s → "O palco não confirmou a mudança."
```

| Passo | Antes | Depois |
|---|---|---|
| Gesto publicado pelo banco | chegava a um tópico que ninguém da rota assinava; o palco tinha `SEM_CANAL_DE_GESTOS` | o palco recebe em `gestos:<uid>`, mapa → executor → estado com `origem: 'gesto'` e registro com o `dispositivoId` do servidor |
| Aviso `gestos_mudaram` | perdido | o palco relê o interruptor (no fim da janela de 5 s) e republica |
| Perda só do tópico de gestos | — | o `:controle` e o `:estado` seguem; nova alça em 5, 10, 20… até 60 s |
| Ligar ou desligar na tela | impossível (só no banco) | switch com o valor do estado no ar; "Mudando…"; confirmação pelo estado; prazo de 10 s depois da resposta do banco; frases fixas por motivo |
| Desligar com o canal desta tela fora (revisão 1, I1) | (na primeira versão da T7) switch desabilitado: os gestos seguiam disparando sem como desligar daqui | com o último estado = ligados, o toque pede `false` por HTTP; ligar segue desabilitado; a confirmação, sem canal, cai no prazo |
| Último resultado de um gesto | "✂️ Clipe ✓" ou "Gesto sem ação no mapa", sem dizer que foi gesto | "Último gesto: 🤟 Clipe ✓" / "🤟 gesto sem ação no mapa" |
| Onde reconhecer | só pela API | seletor na lista; `definir_reconhecimento` → `dispositivo_mudou` → lista relida |
| Situação dos gestos | só na presença | "Gestos: reconhecendo" etc. na lista e o item "Gestos" do checklist |

## Exemplo

- **Interruptor:** episódio `e000…0001` em teste, estado no ar com `gestosLigados: false`. Toque → `definirGestosLigados('e000…0001', true)`, switch ainda `aria-checked="false"` com "Mudando…"; o estado republicado com `false` aos 5 s não muda nada; o estado com `true` muda o switch para `aria-checked="true"`, "ligados" (teste `interruptor-segue-o-estado`). Com a função aceitando e o palco calado: aos 9 999 ms, "Mudando…"; aos 10 000 ms, "O palco não confirmou a mudança." e o switch de volta, habilitado e ainda `false` (`interruptor-sem-confirmacao-avisa`).
- **Desligar sem canal (revisão 1, I1):** estado no ar com `gestosLigados: true`; o `:controle` ou o `:estado` em `reconectando` ("Reconectando…", CLIPE desabilitado) e depois o `:controle` em `negado`: antes, o switch ficava desabilitado; agora fica habilitado, e o toque chama `definirGestosLigados(EP, false)` uma vez, "Mudando…", e aos 10 s "O palco não confirmou a mudança." com o switch ainda `aria-checked="true"`, habilitado. Com o estado `false` e o canal ainda fora, o switch fica desabilitado e o toque não chama a função (contagem continua 1) (`interruptor-desliga-sem-canal`).
- **Erros:** `ErroDoAoVivo('limite')` → "Muitas mudanças seguidas; espere um pouco para ligar de novo (desligar sempre funciona)."; `new Error('<b>P0001</b> new row violates policy…')` → "A mudança dos gestos não foi enviada. Tente de novo." e nenhum "P0001" na página (`interruptor-erros`).
- **Confirmação do gesto:** `ultimo = { acao: 'clipe', resultado: 'pendente', origem: 'gesto', gesto: 'ILoveYou' }` → "Último gesto: 🤟 Clipe …"; com `ok` → "Último gesto: 🤟 Clipe ✓"; `{ acao: 'nenhuma', motivo: 'gesto_sem_acao', gesto: 'Victory' }` → "Último gesto: ✌️ gesto sem ação no mapa" (`confirmacao-do-gesto`).
- **Palco:** carga com `gestosLigados: true` e o mapa `Victory → cena c000…000a` ("Abertura" no OBS); o banco publica `{ tipo: 'gesto', gesto_id, gesto: 'Victory', dispositivo: d000…00c1, remetente: b000…00c1 }` em `gestos:<uid do palco>` → `setCurrentScene:Abertura`, estado com `ultimo = { acao: 'cena', resultado: 'ok', origem: 'gesto', gesto: 'Victory' }` e registro com `dispositivoId: d000…00c1`, sem `membroId` (`palco-gesto-ate-o-estado`). O tópico de gestos `negado` → abertos `['estudio', ':controle', ':estado']`, um toque troca a cena; 5 s depois, `['estudio', ':controle', ':estado', 'gestos:<uid>']`, com 2 canais criados para o tópico de gestos e 1 para o `:controle` (`palco-gestos-negado-nao-derruba-o-toque`).
- **Onde reconhecer:** "no computador" na linha "Celular de gravação" → `definirReconhecimento(d000…0001, 'computador')` (nenhum `dispositivo_mudou` enviado até ali) → `estudio` recebe `{ evento: 'dispositivo_mudou', dispositivoId: d000…0001, remetente: <membro> }` → a lista relida mostra "no computador" (`onde-reconhecer`).

## Verificação

TDD: os 22 testes novos (12 do `/controle`, 4 da aba e 6 do palco) e as 12 listas de `abertos()` do palco atualizadas foram escritos antes do código e falharam: `npx vitest run` dos três arquivos de tela deu 24 testes falhando (os 4 da aba e 20 do palco, entre novos e listas) e o `Controle.test.tsx` sem carregar (o `TEXTO_DOS_GESTOS` não existia). O `listar-dispositivos` do adaptador foi atualizado junto com o adaptador (sem rodada vermelha própria); a sabotagem S14 prova que ele pega a falta do `reconhecer_no`.

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V1 | tipos | `npm run typecheck` | 0 erros |
| V2 | testes dos arquivos tocados | `npx vitest run src/app/telas/{Controle,AbaAoVivo,PalcoNoAr}.test.tsx src/shared/infra/aoVivoSupabase.test.ts src/domains/acesso/dispositivos.test.ts` | 229 testes passando (Controle 48, AbaAoVivo 48, PalcoNoAr 70, aoVivoSupabase 11, dispositivos 52) |
| V3 | suíte inteira (primeira rodada) | `npm test` | 1 falha fora do bloco novo: `css-da-camera` (`CameraNoAr.test.tsx`) recusou `opacity` no `.interruptor-dos-gestos__botao:disabled` (o teste lê o `base.css` da seção do `/camera` até o fim); corrigido trocando a `opacity` por borda tracejada e `--gray` (o texto continua legível); o teste passou de novo sem mudar |
| V4 | suíte inteira (depois da correção) | `npm test` | 76 arquivos, 3083 testes passando (o `obsWebsocket.test.ts > autenticacao`, instável conhecido, passou nas rodadas) |
| V5 | layout a 320 px | Chrome for Testing 153 sem interface, um `iframe` de 320 px (305 px úteis) com `tokens.css` e `base.css` reais e a marcação do interruptor, do "Último gesto", da frase do limite e da célula da lista escrita à mão igual à do componente; `--blink-settings=preferredColorScheme=1` e `=0` | claro e escuro: `scrollWidth` = `clientWidth` = 305, nenhum elemento além da borda, switches de 44 px de altura; fundo e texto `rgb(255, 255, 255)`/`rgb(27, 27, 34)` no claro e `rgb(38, 38, 47)`/`rgb(255, 250, 244)` no escuro; capturas conferidas a olho |
| V6 | documentação | `npm run check-docs` | 0 erros |
| V7 | tudo | `npm run check` (último ato, sobre exatamente este conteúdo) | 0 erros: typecheck; 76 arquivos e 3083 testes; check-docs (100 `.md`, 64 registros); check-doc-secrets (306 arquivos); rpc:grants-check e data-api:check (8 migrações); check-deps-audit (0 avisos) |

**Sabotagens** (numa cópia do repositório em `scratchpad/sdd-e5/t7/sab`, com o `node_modules` por link, `npx vitest run --no-cache --no-fsModuleCache <arquivo> -t <teste>`, cada uma desfeita antes da próxima; `sha256sum` dos 293 arquivos de `src`, `supabase`, `scripts` e `docs` do repositório igual antes e depois):

| # | Sabotagem | Teste que pegou |
|---|---|---|
| S1 | switch pelo clique (`aria-checked` do valor pedido) | `interruptor-segue-o-estado` |
| S2 | sem o prazo da confirmação | `interruptor-sem-confirmacao-avisa` |
| S3 | não manda `dispositivo_mudou` | `onde-reconhecer` |
| S4 | palco sem o canal de gestos (canal neutro) | `palco-abre-o-topico-de-gestos` |
| S5 | mostra a mensagem do erro do servidor | `interruptor-erros: as frases são fixas e o texto do servidor nunca aparece` |
| S6 | a perda do tópico de gestos chama `canalPerdido` | `palco-gestos-{fechado,negado}-nao-derruba-o-toque` |
| S7 | tópico de gestos sem reabertura | `palco-gestos-{fechado,negado}-nao-derruba-o-toque` |
| S8 | sem a sugestão do computador | `situacao-dos-gestos-na-lista` |
| S9 | checklist ignora `reconhecerNo` (sempre o celular) | `checklist-gestos` |
| S10 | item "Gestos" também sem episódio | `checklist-gestos` |
| S11 | "Último gesto" com a descrição do toque (sem o emoji do gesto) | `confirmacao-do-gesto` |
| S12 | switch ignora `habilitado` | `interruptor-desabilitado` |
| S13 | `negado` no interruptor sem `reavaliar()` | `interruptor-erros: negado → frase fixa` |
| S14 | adaptador sem `reconhecer_no` no `select` | `listar-dispositivos` |
| S15 | palco falso com o interruptor neutro (`false`) | os três `palco-gesto-ate-o-estado` |
| S16 | `dispositivo_mudou` antes da função | `onde-reconhecer` |
| S17 | frase do limite sem "(desligar sempre funciona)" | `interruptor-erros: as frases são fixas…` |
| S18 | interruptor fora do painel | `alvo-de-toque` |
| S19 | sem a classe `botao-grande` (44 px) | `alvo-de-toque` |
| S20 | o estado com qualquer valor encerra a espera | **não pegou: mutante equivalente** — o efeito só roda quando `gestosLigados` muda; com o valor binário e a guarda de `null`, mudar para um valor diferente do antigo é mudar para o pedido; substituída pela S23 |
| S21 | seletor também no `obs_camera` | `onde-reconhecer` |
| S22 | aba sem o bloqueio da ação no episódio (`habilitado={av.podeComandar}`) | `interruptor-na-aba` |
| S23 | o estado com o valor pedido não confirma (só o prazo encerra) | `interruptor-segue-o-estado` |

Resultado: 22 de 22 sabotagens que mudam comportamento pegas; 1 mutante equivalente registrado.

Dupla verificação: (1) revisão linha a linha do diff (`git diff`), procurando erro de lógica, componente repetido e quebra de arquitetura — achou só um nit (comentário do `InterruptorDosGestos` com linha longa e sem dizer onde fica a frase de erro), corrigido com reconferência pontual (`npm run typecheck`); (2) suíte inteira, typecheck e as sabotagens acima — sem erro.

Nits corrigidos (não zeram a contagem): o comentário do `InterruptorDosGestos` (quebra de linha e a `Mensagem` própria abaixo do switch).

### Rodada de revisão 1

Revisão independente (spec ✅, qualidade aprovada; 9 sabotagens próprias R1–R9: 5 pegas, 2 equivalentes, 2 não pegas). Achados e o que foi feito, por decisão do controlador:

| Achado | Gravidade | O que era | Correção |
|---|---|---|---|
| I1 | importante (de desenho) | o desligar ficava indisponível com o canal fora de `conectado` (`disabled={!habilitado …}`), embora a função vá por HTTP e o banco nunca o negue (I10) | `podeTocar` no `InterruptorDosGestos`: ligar pede `habilitado`; com o último estado = ligados, desligar vale com `habilitado` **ou** `podeDesligarGestos` (prop nova, padrão `true`; a aba passa `!bloqueado`). Regra num lugar só (o componente), valendo para o `/controle` e a aba. Desvio da letra da D7 registrado na divergência 7 e nos Riscos, para o responsável |
| N2 | nit (teste) | a frase "não confirmou" sumir com o estado novo não era provada (R5 passava) | `interruptor-sem-confirmacao-avisa`: republicação com o valor antigo mantém a frase; o estado novo depois do prazo a apaga |
| N3 | nit (teste) | a regra "seletor só para câmera não revogada" sem teste (R8 passava); R7 quase equivalente | `onde-reconhecer-so-camera-nao-revogada` (revogada desde o início e revogada por outro painel, relida pelo `dispositivo_mudou`); R7 segue quase equivalente (o `esperando` cobre a mesma janela) |
| N4 | nit (acessibilidade) | o seletor "Reconhecer gestos" herdava os ~36 px do `.tabela select` | `min-height: 44px` em `.reconhecer-gestos select` (só a classe própria; só altura, a largura a 320 px não muda); conferido em `onde-reconhecer` pela classe e pelo CSS |
| N1, N5 | nit | duas regiões `role="alert"`; tópico de gestos negado para sempre sem aviso | mantidos nos Riscos; N5 vai ao guia da Tarefa 9 |

Testes da rodada: `interruptor-desabilitado` reescrito para o contrato novo (desligados + canal fora → desabilitado e nenhuma chamada); novos `interruptor-desliga-sem-canal` (`/controle`: `:controle` e `:estado` em `reconectando`, depois `negado`; CLIPE desabilitado e o switch habilitado; `definirGestosLigados(EP, false)` uma vez; "Mudando…" desabilitado; o prazo devolve o switch sem travar; com o estado `false` e o canal fora, ligar desabilitado e nenhuma chamada nova), `interruptor-na-aba-desliga-sem-canal` e `onde-reconhecer-so-camera-nao-revogada`; o `interruptor-na-aba` já existente passa a provar que o desligar não sai durante a ação no episódio (o estado ali é ligados).

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V8 | testes das telas tocadas | `npx vitest run src/app/telas/Controle.test.tsx` e `src/app/telas/AbaAoVivo.test.tsx` | 49 e 50 passando |
| V9 | tudo | `npm run check` (sobre exatamente este conteúdo) | 0 erros: typecheck; 76 arquivos e 3086 testes; check-docs (100 `.md`, 64 registros); check-doc-secrets (306 arquivos); rpc:grants-check e data-api:check (8 migrações); check-deps-audit (0 avisos) |

**Sabotagens da rodada** (cópia em `scratchpad/sdd-e5/fix1-sab/c`, `node_modules` por link, `npx vitest run --no-cache --no-fsModuleCache` dos dois arquivos de tela, cada uma desfeita antes da próxima; ao fim, `diff -rq` de `src` da cópia contra o repositório sem diferença):

| # | Sabotagem | Teste que pegou |
|---|---|---|
| RS1 | desligar volta a pedir o canal (`gestosLigados === true ? habilitado`) | `interruptor-desliga-sem-canal`, `interruptor-na-aba-desliga-sem-canal` |
| RS2 | ligar sem canal (`gestosLigados === false` sem `habilitado`) | `interruptor-desabilitado`, `interruptor-desliga-sem-canal`, `interruptor-na-aba-desliga-sem-canal` |
| RS3 | aba com `podeDesligarGestos={true}` (desliga durante a ação no episódio) | `interruptor-na-aba` |
| RS4 | a frase "não confirmou" não some com o estado novo (R5) | `interruptor-sem-confirmacao-avisa` |
| RS5 | seletor também em câmera revogada (R8) | `onde-reconhecer-so-camera-nao-revogada` |
| RS6 | seletor sem `min-height: 44px` | `onde-reconhecer` |
| RS7 | `alternar` sem a guarda `podeTocar` | **não pegou: mutante equivalente** — o botão desabilitado não dispara `onClick` (o React não entrega clique a `button:disabled`); a guarda é defesa em profundidade |
| RS8 | padrão `podeDesligarGestos = false` | `interruptor-desliga-sem-canal` |

Resultado: 7 de 7 sabotagens que mudam comportamento pegas; 1 mutante equivalente registrado.

Dupla verificação da rodada: (1) `npm run check` completo e as sabotagens acima — sem erro; (2) releitura do diff da rodada e busca de afirmações velhas nos documentos (`fora de \`podeComandar\``, "nenhuma regra da tela trata ligar e desligar", "esperar o canal voltar") — achou o título das divergências dizendo "nenhuma muda uma decisão do plano", falso com a divergência 7; corrigido (nit de documentação, sem afirmação de código), com reconferência pontual (`npm run check-docs`).

### Rodada de revisão 2 (focada na correção)

Revisão focada da rodada 1: aprovada, 0 críticos, 0 importantes; 3 sabotagens próprias (null aceitando toque, `alternar` sem limpar o aviso, seletor sem 44 px), todas pegas; `Controle.test.tsx` e `AbaAoVivo.test.tsx` com 49 e 50 passando. Confirmou que o `podeDesligarGestos={!bloqueado}` da aba não trava o desligar por tempo indefinido (`episodioOcupado` sempre volta a falso ao fim de `recarregarTudo`). Nits:

| Achado | Gravidade | O que era | Correção |
|---|---|---|---|
| N6 | nit (documentação) | âncora de `Controle.test.tsx` começava na linha em branco antes do bloco | âncora movida para `L827` (início do comentário do bloco) |
| N7 | nit (comportamento raro) | com a consulta do episódio falhada (`podeComandar` falso), o desligar fica liberado para o episódio mostrado, que pode não ser o atual | registrado nos Riscos (o banco responde `estado_invalido`, frase fixa) |

Reconferência pontual (nit de documentação): `npm run check-docs` e `check-doc-secrets`.

## Riscos

- **Não verificado em navegador real com o app:** o interruptor, a confirmação, o seletor e o item do checklist foram provados em jsdom com o adaptador real dos canais sobre o Realtime falso; o layout a 320 px foi medido com marcação escrita à mão (igual à do componente), não com o app montado. A conferência com o app, o OBS e um celular é da Tarefa 9 da E5.
- **Desligar com o canal fora (revisão 1, I1; desvio da letra da D7, à decisão do responsável):** com o último estado conhecido = ligados, o switch pede `false` mesmo com o `:controle` ou o `:estado` fora (a função vai por HTTP). Limites: (a) o valor mostrado é o último estado conhecido, que pode estar velho (outro painel já desligou: o banco devolve o mesmo valor sem publicar, e a tela mostra "não confirmou" em 10 s, inofensivo); (b) sem canal, a confirmação nunca chega por esta tela, então o desligar bem-sucedido também termina em "O palco não confirmou a mudança." até o estado voltar; (c) sem estado conhecido (`null`, por exemplo a tela aberta já sem canal) o switch segue desabilitado; (d) na aba, durante uma ação no episódio, nem o desligar sai; (e) ligar continua pedindo o canal. (f) (revisão 2, N7) com a consulta do episódio falhada (`podeComandar` falso), o desligar vale para o episódio mostrado, que pode não ser mais o atual: o banco responde `estado_invalido` (frase fixa) e o desligar do episódio atual não sai por esta tela até a consulta voltar; cenário raro (consulta falha e episódio trocado ao mesmo tempo). Se o responsável preferir a letra da D7, a volta é o `podeTocar` exigir `habilitado` nos dois sentidos.
- **Toque que pede o valor que o banco já tem:** o banco não avisa (D4, I10), então a tela mostra "O palco não confirmou a mudança." 10 s depois; o palco converge ao banco sozinho (assinatura, volta a `conectado`, nova tentativa; VER-059).
- **Tópico de gestos negado para sempre** (migração da E5 ainda não aplicada; revisão 1, N5): o palco tenta de novo a cada 1 min, sem derrubar o toque e sem aviso na tela; o checklist mostra a situação do aparelho, não a do tópico do palco. Falha para o lado seguro (nenhum gesto) e custa 1 tentativa por minuto. **Este sintoma vai para o guia da conferência real da Tarefa 9** como sinal de "migração não aplicada".
- **`reconhecerNo` nos outros tipos:** vale `celular` sem uso (a coluna só existe na câmera, `dispositivos_reconhecer_so_camera`); quem ler o campo fora da câmera precisa saber disso (comentário no tipo).
- **Lista relida depois do seletor:** se a releitura falhar, o seletor volta ao valor anterior da lista mesmo com o banco já gravado; a próxima leitura (consulta de 3 s com código, `dispositivo_mudou` de outro painel, reabrir a aba) corrige.
- **Duas regiões de aviso no painel** (revisão 1, N1, mantido por decisão do controlador): a frase de erro do interruptor fica numa `Mensagem` (`role="alert"`) própria logo abaixo do switch, além da do envio dos comandos; as duas só existem com texto, depois de ações do usuário em controles diferentes, mas podem aparecer juntas (fere o "um aviso por vez"). Opção barata, não feita: limpar uma quando a outra ação começar.
- **Teste instável conhecido, de fora da tarefa:** `obsWebsocket.test.ts > autenticacao` (pendente de item próprio); não falhou nas rodadas desta tarefa.
