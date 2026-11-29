# VER-078 — E6: correções da revisão final (versão do palco revogado, sonda do projeto, versão na aba e esperas dos testes)

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-078 |
| Título | E6, correções da revisão final da etapa (item próprio, o último do projeto): a versão do estado de um palco revogado não acende mais o aviso no `/controle` (I1); a sonda do projeto volta depois de "Conferir agora" pendente com a página escondida e mostrada (I2); o item da versão da aba Ao vivo não conta a sessão de um aparelho revogado (N1); as asserções negativas depois de espera fixa ganham fato positivo antes e controle positivo depois (N3); o `phx_join` do teste de contrato é esperado por condição (N4); o emoji do gesto fica com o responsável (N2) |
| Gravidade | média |
| Tipo | correção · teste |
| Data | 2026-11-29 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-29-078-e6-correcoes-da-revisao-final.md` |
| Arquivos | `src/domains/aovivo/portas.ts`, `src/shared/infra/canalSupabase.ts`, `src/app/useAoVivo.ts`, `src/app/telas/AbaAoVivo.tsx`, `src/app/telas/Controle.test.tsx`, `src/app/telas/AbaAoVivo.test.tsx`, `src/shared/infra/canalSupabase.test.ts`, `src/app/servicosFalsos.test.ts`, `src/app/acesso.test.tsx`, `src/app/telas/AbaMembros.test.tsx`, `src/domains/acesso/resolverAcesso.test.ts`, `src/shared/infra/nucleoDoReconhecedor.test.ts`, `src/shared/infra/realtimeContrato.test.ts`, `src/domains/aovivo/README.md`, `src/domains/acesso/README.md`, `src/shared/infra/README.md`, `src/app/README.md`, `src/app/telas/README.md`, `docs/verificacoes/README.md`, `docs/verificacoes/2026-11-29-078-e6-correcoes-da-revisao-final.md` |

## Problema

A revisão final independente da E6 (`04619f6..a006333`) aprovou a etapa com correções pequenas: 0 crítico, 2 importantes e 4 nits, nenhum de segurança ou de dado.

- **I1 (importante):** o `useAoVivo` lia a versão do palco pela alça `aoVersaoDoEstado` sem saber quem a mandou. O estado de um palco revogado já era descartado pelo tratador vizinho (`revogados.contem(remetente)`), mas a versão dele chegava a `versaoDoPalco`. O palco antigo republica a cada 30 s (`ESTADO_A_CADA_MS`), então o `/controle` alternava a frase "O palco está em outra versão do app: recarregue a Fonte do palco ou esta página." com a versão do palco novo, até o corte do token. O efeito é operacional: a frase manda recarregar a Fonte do palco no OBS no meio do programa. Contraria o DES-001 §8 ("os demais aparelhos descartam mensagens dessa sessão").
- **I2 (importante):** a sonda periódica do projeto (D15) parava de vez em um roteiro plausível. Com "Conferir agora" pendente (o projeto acordando, até 15 s), a página fica escondida (a frase do item manda ir ao painel do Supabase, em outra aba) e volta. Na volta, `aoMudarVisibilidade` não agendava nada porque havia uma sonda pendente, e a sonda de "Conferir agora" não encadeava o agendamento. A sonda do revisor mediu 0 sondas em 200 s, quando o D15 pede 10. O item "Projeto do Supabase acordado" caía para pendente 30 s depois (falso negativo), e o D15 deixava de valer até a próxima troca de visibilidade.
- **N1:** o item da versão da aba Ao vivo juntava todas as entradas de `aoVersoes`, inclusive a sessão de um aparelho revogado que ainda estava na presença. O checklist mostrava "1 aparelho está em outra versão do app: recarregue-o." por um aparelho que não fala mais por ninguém.
- **N3:** cinco asserções negativas vinham depois de uma espera por voltas fixas (`setTimeout(0)`), sem nada que provasse que a espera bastava. Se o código ganhar uma volta a mais, a asserção passa sem conferir nada: é o mesmo efeito escondido que o VER-068 achou no `senha-nunca-sai`.
- **N4:** o teste de contrato esperava o `phx_join` do supabase-js real com um `setTimeout(0)`. Isso depende das voltas internas de uma biblioteca de terceiros: uma versão nova com `navigator.locks` ou um timer no `setAuth` quebraria o teste sem defeito no produto.
- **N2 (decisão):** o registro não mostra o emoji do gesto. A linha não guarda o gesto (D2), e mostrá-lo exige uma coluna nova, ou seja, uma migração.

## Era proposital?

Não, salvo no N2.

- **I1:** a porta nasceu só com a versão no [VER-073](2026-11-28-073-e6-adaptadores-do-registro.md) (PLA-007, D7; revisão 2, R1-I2): a alça "recebe só a versão". Ao ligar a versão no `/controle`, o [VER-075](2026-11-28-075-e6-checklist-e-versao-nas-telas.md) não filtrou o remetente. A revisão da Tarefa 6 apontou isso como N2 e o deixou para a revisão final. O [VER-077](2026-11-29-077-e6-conferencia-e-guia.md) o listou como pendência ("o `aoVersaoDoEstado` sem remetente"). A revisão final o elevou a importante. O adaptador já tinha o remetente (`alca.aoBroadcast` o entrega) e o descartava.
- **I2:** o VER-075 (revisão 2, R1-I1) fez a sonda "uma por vez" e "só com a página visível". A regra de não agendar com uma sonda pendente na volta à página supunha que a pendente era a do timer, que encadeia `agendar`. A de "Conferir agora" (`conferirProjeto = () => void sondar()`) não encadeia: o caso não foi pensado, e nenhum teste o cobria (`sonda-parada-escondida` volta sem sonda pendente).
- **N1:** o VER-075 contou "uma por sessão" (revisão da T6, N3), mas não filtrou as sessões revogadas. O teste `revogado-na-presenca-nao-conta` exclui de propósito o item da versão da conta, então o caso ficou sem cobertura. O resumo do ensaio (`versaoIgual(d)`) já usava a sessão do dispositivo.
- **N3 e N4:** esperas herdadas das etapas E1, E3 e E5, anteriores à regra do VER-068.
- **N2:** sim, decisão registrada no [VER-074](2026-11-28-074-e6-registro-nas-abas.md) (tabela "por que não" e Riscos) e no VER-077 (Passo 5 e lista única). A revisão final confirmou a classificação.

## Solução

1. **I1 + N1, uma raiz só** (a versão vinha por um leitor tolerante sem o filtro de sessão revogada):
   - a porta passa a ser `aoVersaoDoEstado(f: (versao, remetente) => void)`;
   - o adaptador repassa o remetente que o `aoBroadcast` já entrega;
   - o `useAoVivo` descarta a versão de um remetente em `Revogados`, como faz o tratador ao lado, com `revogados` nas dependências;
   - na aba Ao vivo, o item da versão conta só as sessões que são `usuarioAnonimoId` de um dispositivo da lista com `revogadoEm === null`.

   A ordem que mantém o typecheck em cada passo: a porta e o adaptador juntos (o parâmetro novo é opcional para quem o ignora, como o falso do `palco.test.ts`), depois o hook e os testes.
2. **I2:** na volta à página sem nada agendado, com uma sonda pendente, `void pendente.then(agendar)`; sem pendente, `agendar()` como antes. Duas cadeias de `agendar` (a do timer e esta) não somam, porque `agendar` começa por `parar()`.
3. **N3:** cada asserção negativa ganha, antes, a espera por um fato positivo que precede o efeito proibido. Exemplos: o SIGNED_OUT por um ouvinte sentinela, o papel pendente, o `sair()` chamado, o download pendurado. Depois de soltar a condição, o teste confere um **controle positivo com a mesma espera**: o efeito tem de aparecer dentro dela. Se o código ganhar voltas além do que a espera cobre, o controle positivo falha alto, e a asserção negativa não passa mais sem conferir nada. No núcleo do reconhecedor, o corpo da resposta vem do `fetch` do Node, que é assíncrono de verdade, então o controle positivo é por condição (`vi.waitFor`).
4. **N4:** o `entrar` do real espera, com `vi.waitFor(…, { timeout: 4000, interval: 1 })` como no VER-068, o `phx_join` **deste** canal, o primeiro depois do `subscribe` (antes, o `find` pegava o primeiro `phx_join` de qualquer canal).
5. **N2:** só confirmado nos Riscos. Continua decisão do responsável.

## Por que esta solução

- **Arquitetura (DDD + Pure Fabrication + Componentes):**
  - a porta do domínio continua sem saber de Supabase; só ganha o remetente, que é dado do domínio (o `aoEstado` já o tinha);
  - o adaptador (Pure Fabrication) só repassa o que já recebia;
  - a regra de descarte fica no mesmo lugar e com o mesmo objeto (`Revogados`) do tratador vizinho, sem duplicar a lista de revogados;
  - na aba, a regra é a mesma de `videoDe` e do resumo do ensaio (a sessão atual do dispositivo pela lista), sem um componente novo.
- **Mínimo e local:** o código de produção ganha 35 linhas em 4 arquivos (`portas.ts`, `canalSupabase.ts`, `useAoVivo.ts` e `AbaAoVivo.tsx`), a maior parte comentário. Nenhuma tela, texto, migração, dependência ou canal muda.
- **Segurança:** nada do corpo cru passa adiante. O remetente é o `auth.uid()` que o adaptador já validava (`lerRemetente`), e a alça continua sem receber o estado.
- **Testes:** cada correção nasceu de um teste vermelho que reproduz o achado: o roteiro exato da sonda do revisor no I2; para o I1, uma sentinela que garante que a mensagem do revogado foi processada antes da asserção.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Filtrar o remetente no adaptador (passar a `Revogados` para a infraestrutura) | A lista de revogados é estado da tela (vem do `estudio`, por 15 min); levá-la ao adaptador mistura camadas e duplica a regra que o `aoEstado` já aplica no hook |
| Tirar a `aoVersaoDoEstado` e ler a versão só do estado aceito pelo `aoEstado` | Perde a versão de um estado que o leitor estrito recusa (um deploy futuro com campo novo), que é justamente o caso do aviso (D7; revisão 2, R1-I2) |
| No I2, fazer o "Conferir agora" encadear `agendar` | O agendamento vive dentro do efeito da sonda (com `ligada` e a visibilidade); expô-lo ao `conferirProjeto` cria um segundo dono do timer; a correção na volta à página cobre também a sonda do timer pendente na volta |
| No I2, agendar na volta mesmo com sonda pendente (sem esperar a resposta) | Quebra o "uma por vez" do D15: a próxima sairia contada da volta, não da resposta, e uma resposta lenta (até 15 s) encurtaria o intervalo |
| No N1, filtrar só pelo `revogadoEm` dos aparelhos presentes | A sessão antiga de uma câmera repareada (o `usuarioAnonimoId` novo na lista) não é revogada pela lista e continuaria contando; o filtro pela sessão atual cobre os dois |
| No N3, trocar as esperas por `vi.waitFor` da condição negativa | Uma condição negativa é verdadeira na hora; o `waitFor` passaria na primeira volta sem conferir nada |
| No N3, aumentar as voltas fixas | Continua sem prova; só adia o mesmo falso verde |
| No N4, trocar também os outros `tique()` do arquivo | O brief pede o `phx_join` (linha 87); os demais `tique()` esperam fakes ou passos já síncronos do phoenix e falham alto se faltar volta (classe A/B da revisão); fica nos Riscos |
| Editar a lista única do VER-077 | Registros antigos não são editados (`CLAUDE.md`); este registro traz a lista atualizada e diz que ela substitui a do VER-077 |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/domains/aovivo/portas.ts`](../../src/domains/aovivo/portas.ts#L90-L94) | 90–94 | `aoVersaoDoEstado(f: (versao, remetente) => void)` e o comentário (I1) |
| [`src/shared/infra/canalSupabase.ts`](../../src/shared/infra/canalSupabase.ts#L436-L442) | 436–442 | o adaptador repassa o `remetente` do `aoBroadcast` |
| [`src/app/useAoVivo.ts`](../../src/app/useAoVivo.ts#L77-L81) | 77–81 | o comentário de `versaoDoPalco` (revogado não entra) |
| [`src/app/useAoVivo.ts`](../../src/app/useAoVivo.ts#L304-L312) | 304–312 | `if (!revogados.contem(remetente)) setVersaoDoPalco(v)`, com `revogados` nas dependências (I1) |
| [`src/app/useAoVivo.ts`](../../src/app/useAoVivo.ts#L415-L424) | 415–424 | `aoMudarVisibilidade`: com sonda pendente, `pendente.then(agendar)` (I2) |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L815-L841) | 815–841 | `sessoesAtuais` (aparelhos não revogados da lista) filtra `versaoDaSessao` (N1) |
| [`src/app/telas/Controle.test.tsx`](../../src/app/telas/Controle.test.tsx#L1160-L1181) | 1160–1181 | `versao-de-palco-revogado-ignorada` (I1), com sentinela |
| [`src/app/telas/AbaAoVivo.test.tsx`](../../src/app/telas/AbaAoVivo.test.tsx#L2174-L2265) | 2174–2265 | `versao-de-revogado-nao-conta` (N1), `sonda-volta-depois-de-conferir-escondida` (I2) e `sonda-escondida-de-novo-antes-da-resposta` (revisão focada, N-R1) |
| [`src/shared/infra/canalSupabase.test.ts`](../../src/shared/infra/canalSupabase.test.ts#L1179-L1193) | 1179, 1184, 1193, 1245 | as chamadas da `aoVersaoDoEstado` com o remetente |
| [`src/app/servicosFalsos.test.ts`](../../src/app/servicosFalsos.test.ts#L364) | 364 | idem, pelo canal falso (o adaptador real sobre o Realtime falso) |
| [`src/app/acesso.test.tsx`](../../src/app/acesso.test.tsx#L21-L34) | 21–34 | `esvaziar()` (a espera de antes, com nome) reaproveitado por `esperarAvaliacoes` |
| [`src/app/acesso.test.tsx`](../../src/app/acesso.test.tsx#L157-L186) | 157–186 | `sair-lento-nao-apaga-mensagem`: sentinela do SIGNED_OUT e controle positivo (N3) |
| [`src/app/acesso.test.tsx`](../../src/app/acesso.test.tsx#L235-L252) | 235–252 | `limpa-depois-de-resolver`: controle positivo com a mesma espera (N3) |
| [`src/app/telas/AbaMembros.test.tsx`](../../src/app/telas/AbaMembros.test.tsx#L264-L279) | 264–279 | `le-a-lista-uma-vez`: controle positivo (um repositório novo relê) (N3) |
| [`src/domains/acesso/resolverAcesso.test.ts`](../../src/domains/acesso/resolverAcesso.test.ts#L152-L183) | 1, 152–183 | `so-termina-depois-do-sair`: `vi.waitFor` do `sair()` e controle positivo (N3) |
| [`src/shared/infra/nucleoDoReconhecedor.test.ts`](../../src/shared/infra/nucleoDoReconhecedor.test.ts#L467-L492) | 467–492 | a fila: o download pendurado antes da asserção negativa; os dois por condição depois (N3) |
| [`src/shared/infra/realtimeContrato.test.ts`](../../src/shared/infra/realtimeContrato.test.ts#L85-L102) | 85–102 | `entrar` do real: o `phx_join` deste canal por `vi.waitFor` (N4) |
| [`src/domains/aovivo/README.md`](../../src/domains/aovivo/README.md), [`src/shared/infra/README.md`](../../src/shared/infra/README.md), [`src/app/README.md`](../../src/app/README.md), [`src/app/telas/README.md`](../../src/app/telas/README.md), [`src/domains/acesso/README.md`](../../src/domains/acesso/README.md) | — | a porta com o remetente; a sonda que volta; o item da versão; as contagens (telas: 524 testes; `AbaAoVivo.test.tsx` 69, `Controle.test.tsx` 54) e as esperas novas |
| [`README.md`](README.md) | — | linha do VER-078 em "Onde", campo "Arquivos" e o exemplo hipotético de 078 para 079 |

Âncoras antigas: nenhum arquivo encolheu (todos só cresceram ou ficaram com o mesmo tamanho). 24 âncoras de registros antigos apontam para depois de um ponto de inserção e ficam deslocadas: `AbaAoVivo.tsx` 6 (+5 linhas depois da 815, +8 depois da 817, +9 depois da 829), `useAoVivo.ts` 4 (+3 depois da 308, +6 depois da 414), `portas.ts` 6 (+3 depois da 91), `canalSupabase.ts` 2 (+1 depois da 436), `acesso.test.tsx` 2 (+5 depois da 21, +12 ao fim), `AbaMembros.test.tsx` 2 (+6 depois da 272) e `realtimeContrato.test.ts` 2 (+8 depois da 90). Registros antigos não são editados; a conferência por `grep -rn "<arquivo>#L" docs` não achou âncora além do fim de nenhum arquivo.

## Lógica

```mermaid
flowchart LR
    B[aoBroadcast<br/>evento, payload, remetente] --> E[aoEstado<br/>estado, remetente]
    B --> V[aoVersaoDoEstado<br/>versao, remetente<br/>VER-078]
    E --> R1{Revogados.contem?}
    V --> R2{Revogados.contem?<br/>VER-078}
    R1 -- não --> S1[estadoNoAr]
    R2 -- não --> S2[versaoDoPalco → frase no /controle]
```

| Passo | Antes | Depois |
|---|---|---|
| I1: estado do palco revogado com outra versão | estado descartado; versão aceita → frase "O palco está em outra versão…" a cada 30 s | estado e versão descartados; nenhuma frase |
| I1: estado do palco novo com outra versão | frase | frase (igual) |
| I2: "Conferir agora" pendente → escondida → visível → resposta | nada agendado; 0 sondas para sempre | a próxima sonda 20 s depois da resposta; 10 em 200 s |
| I2: volta sem sonda pendente | agenda | agenda (igual) |
| N1: câmera revogada na presença com outra versão | "1 aparelho está em outra versão do app" | "Todos os aparelhos na versão do painel" |
| N1: sessão de fora da lista com outra versão | contava | não conta |
| N3: asserção negativa | voltas fixas → asserção | fato positivo por condição → mesma espera → asserção negativa → solta → mesma espera → controle positivo |
| N4: `phx_join` | 1 `setTimeout(0)`; o primeiro `phx_join` de qualquer canal | `vi.waitFor` do `phx_join` deste canal |

## Exemplo

- **I1**, `versao-de-palco-revogado-ignorada`:
  - o palco `…0003` revogado em `estudio`, e um estado dele com `versao: 'abc1234'` e `cenaObs: 'Cena Close'`;
  - a sentinela é a presença vazia: o aviso de palco ausente aparece e a frase de versão não (antes: `expected <p class="mensagem" role="status"></p> to be null`);
  - o palco novo `…0004` com a mesma versão faz a frase aparecer, e a cena Close entra.
- **I2**, `sonda-volta-depois-de-conferir-escondida`:
  - `antes + 1` chamadas depois do clique;
  - nada em 19,999 s depois da resposta;
  - `antes + 11` aos 200 s, e nada a mais até 219,999 s;
  - antes da correção: `expected 2 to be 12` (0 sondas em 200 s, como a sonda do revisor).
- **N1**, `versao-de-revogado-nao-conta`:
  - câmera revogada (`SESSAO_ANTIGA`, `abc1234`), uma sessão de fora da lista (`abc1234`) e o palco (`local`);
  - o item é "Todos os aparelhos na versão do painel" (antes: "2 aparelhos estão em outra versão…");
  - com a câmera não revogada, "1 aparelho está em outra versão do app: recarregue-o." (a sessão de fora não conta).

## Verificação

TDD: os testes do I1 (Controle), do N1 e do I2 (aba) foram escritos primeiro e falharam pelo motivo do achado. No I1, a primeira versão do teste passou sem a correção, porque a sentinela era verdadeira antes de a presença do palco entrar. A espera `palcoAusente === null` foi acrescentada antes da revogação, e o teste passou a falhar sem a correção.

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V1 | suíte inteira no repositório | `npx vitest run` | 83 arquivos, 3477 testes (3474 + 3), 0 falhas; `npm run typecheck` 0 |
| V2 | outra abordagem: cópia do working tree (`tar`, `node_modules` por link) com `--no-cache --no-fsModuleCache`, os 9 arquivos de teste tocados mais o `palco.test.ts` (o falso da porta), 3 rodadas; e `src/app/telas` no repositório | `npx vitest run <arquivos> --no-cache --no-fsModuleCache` | 3 × 10 arquivos, 396 testes, 0 falhas; `src/app/telas` 14 arquivos, 523 testes |
| Sabotagens | 16 alterações propositais na cópia, restauradas e conferidas por `diff -rq` (sem diferença) | ver abaixo | 16 de 16 pegas |
| Final | `npm run check` (typecheck, testes, check-docs, check-doc-secrets, rpc:grants-check, data-api:check, check-deps-audit) | `npm run check` | 0 erros (último ato) |

Sabotagens (todas pegas):

| # | Alteração | Pego por |
|---|---|---|
| S1 | `useAoVivo`: versão aceita de qualquer remetente | `versao-de-palco-revogado-ignorada` |
| S2 | adaptador repassa remetente vazio | `estado-recusado-ainda-da-versao`, `versao-so-o-campo`, `canal-falso-entrega-a-versao-recusada` e o teste do I1 |
| S3 | aba: sem o filtro `sessoesAtuais` | `versao-de-revogado-nao-conta` |
| S3b | aba: filtro pela lista sem olhar o `revogadoEm` | `versao-de-revogado-nao-conta` |
| S4 | I2 desfeito (volta com pendente não agenda) | `sonda-volta-depois-de-conferir-escondida` (`expected 2 to be 12`) |
| S4b | volta com pendente encadeia nada (`then(() => {})`) | idem |
| S5 | `useAcesso`: a reavaliação do evento fora da fila, num macrotask | `sair-lento-nao-apaga-mensagem` (`expected 2 to be 1`, a asserção negativa) |
| S6 | `useAcesso`: limpeza da URL num macrotask antes de o papel resolver | `limpa-depois-de-resolver` (a asserção negativa) |
| S7 | calibração: a reavaliação ganha 4 voltas de macrotask | `sair-lento-nao-apaga-mensagem` (o controle positivo, `expected 1 to be 2`) |
| S6b | calibração: a limpeza ganha 6 voltas de macrotask | `limpa-depois-de-resolver` (o controle positivo) |
| S8 | `AbaMembros`: `carregar` depende do `reavaliar` | `le-a-lista-uma-vez` (`called 1 times, but got 3`) |
| S9 | calibração: a leitura sai duas voltas de macrotask depois do efeito | `le-a-lista-uma-vez` (o controle positivo, `called 2 times, but got 1`) |
| S10 | `resolverAcesso`: `sair()` sem `await` | `so-termina-depois-do-sair` (a asserção negativa) |
| S10b | calibração: a avaliação termina 3 voltas de macrotask depois do `sair()` | `so-termina-depois-do-sair` (o controle positivo) |
| S11 | núcleo: sem a fila (`Promise.resolve().then`) | `fila: um quadro que chega com o iniciar…` (a asserção negativa) |
| S12a | contrato: o `phx_join` nunca chega ao socket | 4 testes (`phx_join não enviado`, depois do teto de 4 s) |

Sondas de limite (medem a janela da espera; não são sabotagens):

- **S7 com 3 voltas:** passa. Medida: a espera de `sair-lento-nao-apaga-mensagem` (dois `setTimeout(0)` dentro do `act` assíncrono do React, que dá as suas próprias voltas) cobre até 3; 4 já falha.
- **S6b com 4 voltas:** passa. A janela de `limpa-depois-de-resolver` cobre até 4 ou 5; 6 falha.
- **S12b, robustez do N4:** o `phx_join` foi atrasado 5 ms por um timer, como faria uma versão do supabase-js com timer no `setAuth`. Com a espera nova, 56 de 56 passam; com a espera antiga (1 `tique()`), 4 falham. É a quebra sem defeito no produto que o N4 previa.

Revisão focada do VER-078 (independente, depois da entrega): aprovada, com 2 nits, ambos corrigidos.

- **N-R1 (teste, cobertura):** a sabotagem R4 do revisor tirou os dois guardas de visibilidade da sonda (em `agendar` e no callback do timer) e nenhum teste caiu (68/68). O caminho novo do I2 (`pendente.then(agendar)`) depende do guarda de `agendar` quando a página se esconde de novo antes da resposta. Correção: o teste `sonda-escondida-de-novo-antes-da-resposta` (`AbaAoVivo.test.tsx:2231-2265`). Roteiro: "Conferir agora" pendente → escondida → visível → escondida de novo → resposta → 0 sondas em 200 s → visível → nada até 19,999 s → 1 aos 20 s. Na cópia, com `--no-cache --no-fsModuleCache`, a R4 passou a cair (`expected 12 to be 2`, 1 falha, 68 verdes), e a cópia foi restaurada (`cmp` igual).
- **N-R2 (texto):** em "Onde", o deslocamento de `acesso.test.tsx` passou a "+5 depois da 21, +12 ao fim" (a âncora do VER-040 desloca +5; a do VER-041, +12).
- **Reconferência pontual:** `AbaAoVivo.test.tsx` 69 testes verdes; `check-docs` 0; `check-doc-secrets` 0. Depois, `npm run check` completo com 0 erros (83 arquivos, 3478 testes), como último ato.

Nits corrigidos (não zeram a contagem): na escrita do teste do N1, uma edição apagou o espaço do título de `versao-de-presenca-recusada-na-aba` ("na-aba:a"); o espaço foi restaurado, e a aba foi reconferida com 68 testes verdes.

## Riscos

- **I1:** a sentinela do teste depende de os ouvintes do canal falso saírem em ordem (`queueMicrotask`, FIFO). Isso é verdade no falso e no `realtime-js` lido, mas não foi conferido contra o Realtime real. O descarte vale pelos 15 min do `Revogados`, como para o estado; um palco revogado que publique depois disso, com o token ainda vivo, voltaria a acender o aviso, um caso que o corte do token (10 min) já fecha.
- **I2:** conferido só com relógio falso e `visibilitychange` simulado. O comportamento do Safari ao esconder a aba (timers congelados) não foi visto.
- **N1:** o item passa a ignorar a versão de uma sessão de aparelho fora da lista (por exemplo, a lista ainda carregando). Nessa janela, o item diz "Todos os aparelhos na versão do painel" até a lista chegar (sem lista, também não há linha de aparelho para conferir).
- **N3:** a janela das esperas foi medida nesta máquina (sondas de limite acima), não em CI sob carga. As demais esperas por voltas fixas da classe A da revisão (telas com relógio falso, domínio com fakes) ficam como estavam. São determinísticas e falham alto nas asserções positivas, e foram conferidas pela varredura da revisão final.
- **N4:** os outros `tique()` do `realtimeContrato.test.ts` (sobretudo no caminho `real()`) continuam como estavam. Uma mudança grande do supabase-js ainda pode pedir o mesmo ajuste neles; a falha seria ruidosa.
- **N2 (confirmado, decisão do responsável):** o registro mostra "gesto" sem o emoji. Mostrar o emoji exige uma coluna `gesto` em `registro_acoes` e em `registro_do_episodio` (migração nova), e deduzir o gesto do mapa atual mentiria depois de uma edição do mapa.
- **Lista única do responsável, atualizada.** Esta lista **substitui a do VER-077** ("Ao fim do projeto"), sem o item do `aoVersaoDoEstado` sem remetente, resolvido aqui:
  1. **Aplicar as migrações** que ainda não aplicou (até a nona) e seguir os guias de `supabase/README.md` na ordem: Login Google (E1), Biblioteca (E2), Ao vivo e pareamento (E3), Vídeo da câmera (E4), Gestos (E5), Registro e checklist (E6).
  2. **Conferências que só o real faz:**
     - Realtime e `realtime.send` no projeto real;
     - WebRTC na rede da faculdade e o TURN opcional (F11 do PLA-005);
     - Fonte do OBS 30.2+ (CEF: transparência, `window.obsstudio`, obs-websocket na rede local, Fonte fora da cena no ar, a CSP e o "CSS personalizado" vazio);
     - iPhone e Android (Wake Lock, WASM e worker, `<video>` fora do DOM, bateria de 1 h, Safari 16+, e os timers da sonda com a aba escondida);
     - a Vercel (compressão, banda, cabeçalhos, a variável de sistema, a Toolbar dos Previews).
  3. **Decisões:**
     - D1–D16 do PLA-004, D1–D14 do PLA-005, D1–D14 do PLA-006 e D1–D15 do PLA-007, com os ajustes do DES-001 que cada lista sugere;
     - a mudança da D6 (VER-047), da D2 do PLA-005 (C1) e da D12 do PLA-006 (VER-067); o desvio da D7 do PLA-006 (VER-064);
     - as correções do VER-048 e a piscada do ICE (VER-049/055); as métricas do MediaPipe (F6 do PLA-006);
     - hospedar as fontes no próprio deploy; as pendências antigas (D7 do PLA-002; Passo 3 da Tarefa 8 do PLA-003);
     - os encaminhamentos das revisões da E6: o emoji do gesto no registro, que pede uma coluna nova (N2 acima); o `data:`/`blob:` sem uso em `img-src`/`media-src` (VER-076); o "CSS personalizado" das Fontes do OBS por hash;
     - a decisão da T5 ("Mostrar mais antigas" desativado aos 500 linhas na tela) e a da T6 (iniciar com pendência mostra uma confirmação com o aviso, sem bloquear).
  4. **Ajustes de uso real:** o que o ensaio (passo 6 do guia da E6), a conversa de 10 min, a hora de bateria e o iPhone ensinarem, inclusive o limiar provisório da bateria (D8) e os limites do registro (D3); cada um vira item próprio.
  5. **Push:** este item, o último do projeto, só sobe com autorização própria do responsável (`CLAUDE.md`); o container da sessão na nuvem é temporário.
