# VER-072 — E6, Tarefa 3: domínio do checklist completo, da versão do app e do resumo do ensaio

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-072 |
| Título | E6, Tarefa 3: regras novas do checklist do episódio (`aovivo/checklist.ts`), a versão do app na presença dos dispositivos e no estado no ar (leitor estrito e leitor tolerante), `cenasAusentes` na situação do OBS e o resumo do ensaio sem dado pessoal |
| Gravidade | média |
| Tipo | implementação · segurança |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-072-e6-dominio-do-checklist.md` |
| Arquivos | `src/domains/aovivo/checklist.ts` (novo), `src/domains/aovivo/checklist.test.ts` (novo), `src/domains/aovivo/mensagens.ts`, `src/domains/aovivo/mensagens.test.ts`, `src/domains/aovivo/registro.ts`, `src/domains/aovivo/palco.ts`, `src/domains/aovivo/palco.test.ts`, `src/domains/aovivo/README.md`, `src/domains/obs/executor.ts`, `src/domains/obs/executor.test.ts`, `src/domains/obs/README.md`, `src/domains/README.md`, `src/app/telas/CameraNoAr.tsx`, `src/app/telas/ObsCameraNoAr.tsx`, `src/app/telas/PalcoNoAr.tsx`, `src/app/telas/AbaAoVivo.test.tsx`, `src/app/telas/CameraNoAr.test.tsx`, `src/app/telas/Controle.test.tsx`, `src/app/telas/ObsCameraNoAr.test.tsx`, `src/app/telas/PalcoNoAr.test.tsx`, `src/app/telas/TelaDeDispositivo.test.tsx`, `src/app/telas/README.md`, `src/shared/infra/canalSupabase.test.ts`, `docs/verificacoes/README.md`, este registro |

## Problema

O checklist do episódio da E3 (D13 do [PLA-004](../planos/2026-11-27-e3-ao-vivo-por-toque.md)) é **mínimo**: o item 1 do DES-001 §10.4 ("acordar o projeto") é só lembrete, nada confere se as cenas cadastradas existem no OBS, nada diz se os aparelhos estão na mesma versão do app e a bateria do celular só aparece na lista de dispositivos. Também não há um resumo pronto para o responsável copiar depois do ensaio. Efeitos:

- **checklist dizendo "pronto" sem estar** (foco 4 do [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md)): sem regra fechada para o desconhecido, uma tela poderia contar "sem informação" como pronto;
- **páginas antigas abertas depois do deploy** ([VER-067](2026-11-28-067-e5-correcoes-da-revisao-final.md), I3): sem `versao` na presença nem no estado no ar, uma página da versão anterior aparece só como "desconectada" (o leitor estrito recusa a forma nova) e ninguém sabe que é preciso recarregar;
- **diagnóstico com dado pessoal**: um resumo montado à mão na tela poderia levar nome de membro, rótulo de dispositivo, id ou título de aviso.

## Era proposital?

Não: era o que faltava, previsto. O PLA-004 (D8) deixou o checklist completo para a E6, e o PLA-007 decidiu as regras (D7 versão, D8 checklist, D9 resumo, D15 sonda do projeto). As regras antigas (`itensDoChecklist`, `itensDoVideo`, `itemDosGestos`) ficam **de propósito** em `src/app/telas/AbaAoVivo.tsx` (restrição das âncoras do PLA-007: VER-042 a VER-067 apontam para elas); as novas nascem em `aovivo/checklist.ts`. O valor real da versão (o `define` do Vite) e o cálculo de `cenasAusentes` pelo executor são da **Tarefa 4**; as alças de versão das portas e do adaptador (`aoVersoes`, `aoVersaoDoEstado`) também. Por isso, aqui, os construtores levam **valores neutros** (`versao: 'local'`, `cenasAusentes: null`), decisão do controlador.

## Solução

1. **`aovivo/checklist.ts`** (novo, puro): as constantes (`FRESCOR_DO_PROJETO_MS = 30_000`, `CONSULTA_DO_PROJETO_MS = 20_000`, `TIQUE_DO_CHECKLIST_MS = 5_000`, `BATERIA_MINIMA = 0.2`, provisório); `Versao`, `lerVersao` (só `local` ou 7 hexadecimais minúsculos) e `lerVersaoDaMensagem` (leitor tolerante: só a chave `versao` **própria de dados** de um objeto simples; getter não é chamado; nunca lança); os itens novos `itemDoProjeto`, `itemDasCenas`, `itemDaVersao`, `itemDaBateria` com as frases fixas de `TEXTO_DO_CHECKLIST_NOVO`; `resumoDoChecklist`; `DadosDoEnsaio` e `resumoDoEnsaio`.
2. **`mensagens.ts`**: a presença dos três dispositivos e o `EstadoNoAr` exigem `versao` (por `lerVersao`); o membro com `versao` continua recusado (chave fora da forma); a `SituacaoDoObs` ganha `cenasAusentes` (inteiro seguro não negativo ou `null`), obrigatório como os outros campos.
3. **Construtores** com valores neutros: o estado inicial do palco (`palco.ts`, revisão 3, R2-N3), a `situacao()` do executor do OBS e a presença das três rotas de dispositivo; os objetos montados à mão nos testes de E3–E5 ganharam **só** os campos novos.

## Por que esta solução

- **Desconhecido é pendente** em toda regra nova (palco fora, `cenasAusentes` nulo ou fora da forma, aparelho sem versão, nenhuma resposta do projeto, resposta "no futuro", bateria fora de 0..1, lista vazia de automáticos, marcações fora da forma). A única exceção é a da D8: a bateria que o navegador não informa fica **pronta com a frase**, porque não há o que conferir.
- **Dois leitores da versão** (D7; revisão 1, I7): o estrito continua recusando qualquer forma nova (nada passa adiante sem conferência), e o tolerante só devolve a versão, sem outro efeito; assim o próximo deploy pode mudar a forma da presença ou do estado e a página antiga ainda avisa "outra versão". Ele lê o **descritor** da propriedade (nunca `payload.versao`), para não chamar getter nem pegar herdado, e fica num `try` para nunca lançar dentro do ouvinte do canal.
- **Resumo do ensaio só com campos de lista fechada**: tipo do dispositivo, situação do vídeo e dos gestos (relidas por `lerSituacaoDoVideo` e `lerSituacaoDosGestos`), origem e ação das entradas; a versão por `lerVersao`; o texto dos itens (frases fixas da aba) passa por um filtro que tira o que tem forma de uuid ou de e-mail (defesa em profundidade). Nenhum nome, rótulo, id, uid ou título é lido.
- **Porcentagem para baixo** na bateria (0,199 → 19 %), e a situação **decidida pela própria porcentagem mostrada** (revisão N1): o número nunca contradiz a situação (19 % pendente, 20 % pronto, inclusive 0,19999999999, que mostra 20 %). Os números dos gestos no resumo são arredondados como na lista da aba (`numeroDosGestos`, VER-067).
- **Valores neutros** em vez do valor real: cada tarefa passa sozinha no `npm run check`, e o `typecheck` exige os campos novos em todo construtor tipado; a Tarefa 4 troca o neutro pelo real sem mudar a forma.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Mover `itensDoChecklist`, `itensDoVideo` e `itemDosGestos` para `checklist.ts` | Quebraria as âncoras de VER-042 a VER-067 (restrição do PLA-007); mover é item próprio, depois de conferir as âncoras |
| `versao` opcional na presença e no estado | O leitor aceitaria a página sem versão como igual, e o item "todos na versão do painel" diria pronto sem saber (foco 4); o plano pede o campo exigido (`presenca-exige-versao`, `estado-exige-versao`) |
| Ler a versão pelo leitor estrito só | A página antiga descartaria a mensagem de forma nova sem avisar nada (o problema do VER-067, I3); D7 pede o leitor tolerante |
| `lerVersaoDaMensagem` com `payload.versao` | Chamaria um getter e leria a chave herdada do protótipo; o descritor próprio de dados não executa código do remetente |
| Bateria `null` como pendente | O item ficaria pendente para sempre no iPhone (o Safari não informa a bateria), e o resumo do topo nunca diria "Tudo pronto"; D8 decide pronto com a frase |
| Resumo copiando as linhas da lista de dispositivos da aba | Levaria o rótulo do dispositivo; o resumo monta por tipo, só com campos de lista fechada (D9) |
| `cenasAusentes` em campo próprio fora da `SituacaoDoObs` | É parte da situação do OBS que o palco já publica no estado e na presença (D8); um campo à parte mudaria a forma do estado duas vezes |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/domains/aovivo/checklist.ts`](../../src/domains/aovivo/checklist.ts#L1-L228) | 1–228 | novo: [constantes](../../src/domains/aovivo/checklist.ts#L14-L21), [`Versao`, `lerVersao` e `lerVersaoDaMensagem`](../../src/domains/aovivo/checklist.ts#L23-L51), [`ItemDoChecklistNovo` e `TEXTO_DO_CHECKLIST_NOVO`](../../src/domains/aovivo/checklist.ts#L53-L76), [os quatro itens](../../src/domains/aovivo/checklist.ts#L82-L130), [`resumoDoChecklist`](../../src/domains/aovivo/checklist.ts#L132-L143), [`DadosDoEnsaio`](../../src/domains/aovivo/checklist.ts#L145-L159), [`resumoDoEnsaio`](../../src/domains/aovivo/checklist.ts#L161-L228) |
| [`src/domains/aovivo/checklist.test.ts`](../../src/domains/aovivo/checklist.test.ts#L1-L367) | 1–367 | novo, 48 testes: [frescor](../../src/domains/aovivo/checklist.test.ts#L38-L55), [cenas](../../src/domains/aovivo/checklist.test.ts#L57-L73), [versão](../../src/domains/aovivo/checklist.test.ts#L75-L85), [bateria](../../src/domains/aovivo/checklist.test.ts#L87-L110), [resumo](../../src/domains/aovivo/checklist.test.ts#L112-L136), [`le-versao`](../../src/domains/aovivo/checklist.test.ts#L138-L150), [`versao-tolerante-a-forma-nova`](../../src/domains/aovivo/checklist.test.ts#L152-L238), [resumo do ensaio](../../src/domains/aovivo/checklist.test.ts#L240-L367), com `resumo-em-ordem-fixa` e `resumo-na-hora-local` (revisão N2) |
| [`src/domains/aovivo/registro.ts`](../../src/domains/aovivo/registro.ts#L70) | 70, 180–185 | `ACOES` exportada (só a palavra `export`, mesma linha) e `ORIGENS` nova no fim do arquivo (revisão N4): `checklist.ts` reusa as duas em vez de repetir as listas; nenhuma âncora do VER-071 desloca |
| [`src/domains/aovivo/mensagens.ts`](../../src/domains/aovivo/mensagens.ts#L59-L72) | 6, 60–61, 68, 72, 141–142, 259, 276, 282–284, 313, 317, 324–325, 335, 365, 377–382, 387, 395 | import de `lerVersao`; `cenasAusentes` na `SituacaoDoObs` e no leitor; `versao` na `PresencaNoEstudio`, no `EstadoNoAr` e nos dois leitores |
| [`src/domains/aovivo/mensagens.test.ts`](../../src/domains/aovivo/mensagens.test.ts#L453-L523) | 39, 51, 161, 163, 225–313 (só a `versao` nas presenças), 453–523 | `cenasAusentes` e `versao` nos objetos montados à mão; blocos novos `presenca-exige-versao`, `estado-exige-versao`, `obs-com-cenas-ausentes` |
| [`src/domains/aovivo/palco.ts`](../../src/domains/aovivo/palco.ts#L178) | 178 | o estado nasce com `versao: 'local'` (neutro até a Tarefa 4; revisão 3, R2-N3) |
| [`src/domains/aovivo/palco.test.ts`](../../src/domains/aovivo/palco.test.ts#L406) | 56, 392, 406 | `cenasAusentes` na situação do OBS e `versao` nos dois estados esperados de `estado-apos-comando` |
| [`src/domains/obs/executor.ts`](../../src/domains/obs/executor.ts#L151) | 151 | `situacao()` com `cenasAusentes: null` (neutro até a Tarefa 4) |
| [`src/domains/obs/executor.test.ts`](../../src/domains/obs/executor.test.ts#L309-L311) | 309, 311 | o campo novo nas duas situações esperadas |
| [`src/app/telas/CameraNoAr.tsx`](../../src/app/telas/CameraNoAr.tsx#L369), [`ObsCameraNoAr.tsx`](../../src/app/telas/ObsCameraNoAr.tsx#L341), [`PalcoNoAr.tsx`](../../src/app/telas/PalcoNoAr.tsx#L598) | 369; 341; 598 | presença com `versao: 'local'` (neutro até as Tarefas 4 e 6), na mesma linha |
| `src/app/telas/AbaAoVivo.test.tsx`, `CameraNoAr.test.tsx`, `Controle.test.tsx`, `ObsCameraNoAr.test.tsx`, `PalcoNoAr.test.tsx`, `TelaDeDispositivo.test.tsx`, `src/shared/infra/canalSupabase.test.ts` | as linhas com `versao: 'local'` ou `cenasAusentes: null` (`git diff`) | só os campos novos nos objetos montados à mão (presenças, estados e situações); nenhuma expectativa de comportamento mudou |
| [`src/domains/aovivo/README.md`](../../src/domains/aovivo/README.md) | Cabeçalho, "Organização", "Onde", "Lógica" (tabela dos itens novos), "Exemplo", "Verificação", "Riscos" | `checklist.ts` e `checklist.test.ts`; contagens (337 na pasta) |
| [`src/domains/README.md`](../../src/domains/README.md#L78) | 78 | 28 arquivos, 858 testes |
| [`src/domains/obs/README.md`](../../src/domains/obs/README.md#L104), [`src/app/telas/README.md`](../../src/app/telas/README.md#L151) | 104; 151 | "Riscos": os valores neutros |
| [`docs/verificacoes/README.md`](README.md) | Cabeçalho, "Onde" | este registro |

**Âncoras antigas deslocadas** (nenhum arquivo encolheu; o `check-docs` confere o tamanho): as inserções acima deslocam o conteúdo para baixo, sem mudar o que está lá. `mensagens.ts`: +1 linha a partir da 6, até +14 no fim (âncoras de VER-035, VER-041, VER-046, VER-047, VER-049, VER-058 e VER-059); `mensagens.test.ts`: +1 a partir da 39, +2 a partir da 51 e +3 a partir da 163 (âncoras de VER-035, VER-047, VER-049, VER-052, VER-058 e VER-059); `palco.ts`: +1 a partir da 178 (âncoras de VER-046 e VER-071, `#L311-L319` → 312–320); `palco.test.ts`: +1 a partir da 406 (âncoras de VER-046, VER-059 e VER-071, `#L1350-L1540` → 1351–1541); `src/domains/aovivo/README.md`: +1 a partir da 29 (âncora `#L30-L30` do VER-056); `executor.ts`: +1 a partir da 151 (âncora `#L175-L186` do VER-046); `PalcoNoAr.test.tsx`: +2 a partir da 353 (âncoras de VER-040, VER-046, VER-047, VER-052, VER-056 e VER-064); `CameraNoAr.test.tsx`: +1 a partir da 609 (âncoras de VER-065 e VER-067).

## Lógica

Antes: o checklist da aba tinha só as regras de `AbaAoVivo.tsx` (palco, OBS, vídeo, tela, gestos); a presença e o estado não diziam a versão; o resumo não existia. Depois:

```mermaid
flowchart LR
    subgraph Fio["mensagem crua (presença ou estado)"]
        M["payload"]
    end
    M --> T["lerVersaoDaMensagem<br/>(só a chave versao própria de dados;<br/>nunca lança)"]
    M --> E["lerPresenca / lerEstadoNoAr<br/>(forma fechada; versao exigida)"]
    T -- "Tarefa 4: aoVersoes / aoVersaoDoEstado" --> V["itemDaVersao(minha, outras)"]
    E -- "recusada → descartada" --> X[nada passa]
    E -- "aceita" --> P["presença / estado na tela"]
    P --> C["itemDasCenas(obs.cenasAusentes)<br/>itemDaBateria(video.bateria)"]
    U["ultimaRespostaEm (useAoVivo, D15)"] --> J["itemDoProjeto(última, agora)<br/>tique de 5 s"]
    V --> R["resumoDoChecklist(automáticos, marcados, total)"]
    C --> R
    J --> R
    R --> A["aba: 'Tudo pronto' / 'N pendências' (Tarefa 6)"]
```

| Item novo | Antes | Depois |
|---|---|---|
| Projeto do Supabase | lembrete fixo | pronto se a última resposta tem no máximo 30 000 ms; nenhuma, mais velha, no futuro ou não finita → pendente |
| Cenas no OBS | não havia | pronto só com `cenasAusentes = 0`; `undefined` (palco fora), `null` ou fora da forma → pendente; `n > 0` → pendente com o número |
| Versão | não havia | pronto com todas iguais ou nenhum outro aparelho; `null` conta como diferente |
| Bateria | só na lista de dispositivos | porcentagem mostrada abaixo de 20 pendente; `null` pronto com "o navegador não informa"; `undefined` pendente "o celular de gravação não está conectado"; fora de 0..1 pendente |
| Resumo do topo | não havia | pronto só com todo automático pronto e todo fixo marcado; lista vazia e marcações fora da forma contam uma pendência |

## Exemplo

```ts
itemDoProjeto(agora - 30_000, agora) // { texto: 'Projeto do Supabase acordado', situacao: 'pronto' }
itemDoProjeto(agora - 30_001, agora) // pendente: 'Projeto do Supabase sem resposta recente: …'
itemDasCenas(2) // pendente: '2 cenas cadastradas não existem no OBS: confira o nome no OBS e na Biblioteca.'
itemDaVersao('a1b2c3d', ['a1b2c3d', null]) // pendente: '1 aparelho está em outra versão do app: recarregue-o.'
resumoDoChecklist([pronto, pronto, pronto], 3, 4) // { situacao: 'pendente', pendentes: 1 }
lerPresenca({ tipo: 'camera', versao: 'b1b2c3d', obs: null, chaveNova: 1 }) // null (forma nova)
lerVersaoDaMensagem({ tipo: 'camera', versao: 'b1b2c3d', obs: null, chaveNova: 1 }) // 'b1b2c3d' → "outra versão"
```

Resumo do ensaio de uma sonda (relógio local, sem nenhum nome, rótulo ou id):

```text
Resumo do ensaio (RevoCast Câmeras)
Data: 28/11/2026 21:07
Versão do painel: local
Modo: ao vivo
Checklist:
- pronto: Palco conectado
- pendente: Cenas no OBS: situação desconhecida
Dispositivos:
- camera: conectado; versão igual à do painel; vídeo conectado, tela travada, bateria 57%; gestos reconhecendo, 10 quadros/s, 38 ms por quadro
- obs_palco: conectado; versão desconhecida
- obs_camera: não conectado
Ações: 0 ações carregadas na tela
```

## Verificação

**TDD.** Os testes vieram antes: `npx vitest run src/domains/aovivo` com 13 falhas em 2 arquivos (o `checklist.test.ts` sem o módulo; os blocos novos de `mensagens.test.ts`). Depois da implementação, a pasta passou (337) e o `tsc` apontou os construtores (`executor.ts`, as três rotas de dispositivo e os literais tipados de `AbaAoVivo.test.tsx` e `canalSupabase.test.ts`); com os valores neutros, o `npm test` apontou 43 testes de tela e de adaptador cujos objetos montados à mão não tinham os campos novos (o leitor estrito os recusava); com só os campos novos, 3373 passando (3301 antes; +46 de `checklist.test.ts` e +26 de `mensagens.test.ts`); 3375 depois dos 2 testes da revisão (N2).

**Sabotagens** (numa cópia do repositório em `sdd-e6/t3/copia`, com `node_modules` por link; `npx vitest run --no-cache --no-fsModuleCache src/domains/aovivo`; cada troca desfeita depois da sua rodada; rodada final sobre a cópia refeita do código final, `diff -rq` da cópia contra o repositório igual e `sha256sum` de `src/` e `supabase/` do repositório igual antes e depois):

| # | Sabotagem (na cópia) | Previsto no brief | Testes que caíram |
|---|---|---|---|
| 1 | frescor sem o limite exato (`idade <= 30 000` → `<`; o `>=` → `>` do brief, escrito do outro lado) | `projeto-sem-resposta-recente` | `projeto-sem-resposta-recente` (30 000 ms) |
| 2 | `cenasAusentes` nulo como pronto | `cenas-ausentes` | `cenas-ausentes` |
| 3 | resumo ignorando as marcações | `resumo-so-com-tudo` | `resumo-so-com-tudo` (2) e `desconhecido-e-pendente` (3 no total) |
| 4 | lista vazia de automáticos como pronta | `desconhecido-e-pendente` | `desconhecido-e-pendente` |
| 5 | resumo com o rótulo do dispositivo | `resumo-sem-dado-pessoal` | `resumo-sem-dado-pessoal`, `resumo-do-ensaio`, textos fixos (3) |
| 6 | leitor da presença sem exigir `versao` | `presenca-exige-versao` | `presenca-exige-versao` (7) |
| 7 | leitor do estado sem exigir `versao` | extra | `estado-exige-versao` e todos os que montam estado com `versao` (37) |
| 8 | `cenasAusentes` negativo aceito | extra | `obs-com-cenas-ausentes` (negativo) |
| 9 | leitor tolerante lendo `payload.versao` (chama getter) | extra | getter não chamado |
| 10 | leitor tolerante sem o `try` | extra | nunca lança (`Proxy` hostil e revogado) |
| 11 | leitor tolerante sem conferir o protótipo | extra | protótipo de classe, data (2) |
| 12 | versão em maiúsculas aceita (`/i`) | extra | `le-versao` e as maiúsculas da presença, do estado e do tolerante (4) |
| 13 | aparelho sem versão (`null`) contado como igual | extra | `versao-diferente` |
| 14 | bateria sem validar 0..1 | extra | `NaN`, −0,1, 1,2, infinito (4) |
| 15 | limiar da bateria inclusivo (`<=` sobre a porcentagem) | extra | `bateria` (0,2 pronto) |
| 16 | resumo sem tirar uuid e e-mail do texto dos itens | extra | `resumo-sem-dado-pessoal` |
| 17 | resumo contando só por ação (sem a origem) | extra | `resumo-do-ensaio` |
| 18 | resposta "no futuro" aceita | extra | `projeto-sem-resposta-recente` (futuro) |
| 19 | palco sem `versao` no estado | extra (revisão 3, R2-N3) | 29 testes de `palco.test.ts` (o estado não passa no leitor e não é publicado) |
| 20 | marcações acima do total aceitas | extra | `resumo-so-com-tudo` (fora da forma) |
| 21 | números dos gestos sem arredondar no resumo | extra (rodada 1) | `resumo-do-ensaio` |
| 22 | contagem sem ordenar (`sort` tirado) | revisão, N2 (escapava antes) | `resumo-em-ordem-fixa` |
| 23 | data com `getUTCHours` | revisão, N2 (escapava antes, com o container em UTC) | `resumo-na-hora-local` |
| 24 | bateria decidida pelo valor bruto (`bateria < BATERIA_MINIMA`, a regra antes da N1) | revisão, N1 | `bateria` (0,19999999999) |

**24 de 24 pegas** na versão final (rodada depois da correção da revisão, `sdd-e6/t3/sab-r4.jsonl`); antes: 20 de 20 na primeira rodada, 21 de 21 depois da correção da rodada 1 e de novo na rodada 4. As 22 e 23 são as duas sabotagens do revisor que **escapavam** (`sdd-e6/rev-t3/sab.py`): agora caem.

**Sondas** (na cópia, arquivo temporário apagado depois): presença como o `realtime-js` a entrega (`JSON.parse` de um corpo com `presence_ref`) aceita pelos dois leitores; a mesma com uma chave nova e sem `dispositivoId` recusada pelo estrito e lida pelo tolerante; um estado da E5 (sem `versao` e sem `cenasAusentes`) recusado pelo estrito e com `null` no tolerante (dispositivo sem versão, conta como diferente; o `null` de uma presença de membro não conta, Riscos, N5); 20 000 combinações aleatórias de itens e marcações com `resumoDoChecklist` pronto **se e só se** a lista não é vazia, tudo pronto e `marcados = total`; cada milissegundo de −5 a 30 005 no frescor e cada milésimo de 0 a 1 na bateria, com a porcentagem nunca contradizendo a situação; a amostra do resumo da seção "Exemplo".

**Dupla verificação** (decisão (a) do responsável; rodadas próprias, por abordagens diferentes do `npm run check`):

- **Rodada 1** (releitura do diff contra o brief, o PLA-007 D7–D9 e D15 e as restrições globais): **um achado** (should-fix): os quadros/s e os ms por quadro saíam no resumo com fração (o leitor da situação aceita número finito), diferente da lista da aba, que arredonda (`numeroDosGestos`, VER-067). Corrigido com `Math.round`, teste novo no `resumo-do-ensaio` e a sabotagem 21; contagem reiniciada.
- **Rodada 2** (sondas e simulação acima, sobre o código corrigido): sem erro.
- **Rodada 3** (revisão linha a linha do diff dos construtores e dos testes de E3–E5: só campos novos, nenhum teste de recusa passando por outro motivo, todo literal de presença de dispositivo com `versao` (`grep` sem sobra), imports e `arquitetura.test.ts`): sem erro.
- **Primeiro `npm run check`**: **um achado** no `typecheck`: o teste novo da rodada 1 montava a situação dos gestos com `estado: 'lento'`, que o TypeScript alargava para `string` (o `tsc` da rodada 3 tinha rodado antes desse teste). Corrigido com `as const` na mesma linha (só tipo, sem mudar o que o teste confere); contagem reiniciada, porque é mudança de teste.
- **Rodada 4** (sabotagem: as 21 de novo, sobre a cópia refeita do código corrigido, `diff -rq` e `sha256sum` iguais): 21 de 21 pegas, sem erro.
- **Rodada 5** (estática: `tsc --noEmit` do projeto inteiro e releitura do diff da correção): sem erro.

Duas rodadas seguidas sem erro (4 e 5).

**Revisão independente da Tarefa 3** (controlador; relatório em `sdd-e6/rev-t3/relatorio.txt`): spec ✅ e qualidade aprovada (0 crítico, 0 importante), com 5 nits, todos feitos antes do commit: **N1** a situação da bateria decidida pela porcentagem mostrada (teste com 0,19999999999, que antes saía pendente "em 20 %"); **N2** dois testes do resumo, `resumo-em-ordem-fixa` (ações invertidas, texto inteiro igual) e `resumo-na-hora-local` (fuso de São Paulo por `vi.stubEnv('TZ', …)`: 01:30 UTC sai 22:30 do dia anterior), que derrubam as duas sabotagens do revisor que escapavam; **N3** o README de `aovivo/` com o número certo de sabotagens (24); **N4** `ACOES` e `ORIGENS` exportadas de `registro.ts` e reusadas em `checklist.ts` (a palavra `export` na mesma linha e a constante nova no fim: nenhuma âncora antiga desloca); **N5** nos Riscos, com encaminhamento às Tarefas 4 e 6. Gravidade aceitável (testes a mais e um ajuste pequeno de regra), pela decisão do controlador: correção com **reconferência pontual**: `npx vitest run src/domains/aovivo` (339 passando), as 24 sabotagens na cópia refeita (24 de 24; `diff -rq` e `sha256sum` iguais), `check-docs` e `check-doc-secrets` com 0 erros; depois, o `npm run check` completo com 0 erros (80 arquivos, 3375 testes). `npm run check` com 0 erros como último ato (typecheck, 80 arquivos e 3375 testes, `check-docs`, `check-doc-secrets`, `rpc:grants-check`, `data-api:check`, `check-deps-audit`).

## Riscos

- **Valores neutros até a Tarefa 4:** o palco publica `versao: 'local'` e `cenasAusentes: null` e as rotas de dispositivo marcam `versao: 'local'`; até lá, o item das cenas fica pendente como desconhecido e o de versão não distingue nada. Fora da Vercel, ou sem a opção das variáveis de sistema (F3), todas as páginas dizem `local` para sempre (falha registrada, não insegura).
- **Deploy da E6 mistura versões em silêncio** (D7, "Limite"): as páginas da E5 abertas não mandam `versao`, e o leitor estrito novo as recusa (o palco da E5 some da aba nova, e o estado da E5 some do `/controle` novo); o guia da Tarefa 8 manda recarregar tudo. O leitor tolerante vale do deploy seguinte em diante, enquanto a chave `versao` e a forma de `lerVersaoDaMensagem` não mudarem.
- **Resumo e texto livre:** o resumo confia em que os itens trazem só frases fixas; tira deles o que tem forma de uuid ou de e-mail, mas não um nome solto que uma tela descuidada pusesse num item. Dos dispositivos e das ações, só campos de lista fechada são lidos.
- **Limiar da bateria provisório** (0,2; D8): espera o ensaio real.
- **`null` de versão só vale para dispositivo** (revisão, N5): `itemDaVersao` conta `null` como "outra versão", e `lerVersaoDaMensagem` devolve `null` também para a presença de **membro** (painel, apresentadoras), que não leva versão. Quem monta a lista `outras` tem de filtrar as presenças de membro antes, senão o item fica pendente para sempre. Encaminhamento: "PLA-007, Tarefas 4 e 6 (revisão da T3, N5): `aoVersoes` e a aba Ao vivo entregam a `itemDaVersao` só as versões das presenças de dispositivo (`camera`, `obs_palco`, `obs_camera`), com `null` para o dispositivo sem versão; a presença de membro nunca entra na lista."
- **Relógio:** o frescor do projeto usa o mesmo relógio para a resposta e o agora (o `useAoVivo`, Tarefa 6); um relógio que volta deixa o item pendente até a próxima resposta (até 20 s com a sonda), de propósito.
- **Não verificado aqui:** a tela que junta os itens novos com os antigos, as marcações, o tique, a sonda e o botão do resumo (Tarefa 6); as alças `aoVersoes` e `aoVersaoDoEstado` e o cálculo real de `cenasAusentes` (Tarefa 4).
