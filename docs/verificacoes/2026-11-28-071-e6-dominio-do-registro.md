# VER-071 — E6, Tarefa 2: domínio do registro (entrada, linha com o comando, porta de leitura)

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-071 |
| Título | E6, Tarefa 2: a entrada do registro lida de `registro_do_episodio` (forma exata, cursor, junção das páginas), a `LinhaDoRegistro` com o `comandoId`, a porta `LeitorDoRegistro` e a releitura do mapa no palco quando o banco recusa a linha de um gesto |
| Gravidade | média |
| Tipo | implementação · segurança |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-071-e6-dominio-do-registro.md` |
| Arquivos | `src/domains/aovivo/registro.ts` (novo), `src/domains/aovivo/registro.test.ts` (novo), `src/domains/aovivo/comandos.ts`, `src/domains/aovivo/comandos.test.ts`, `src/domains/aovivo/palco.ts`, `src/domains/aovivo/palco.test.ts`, `src/domains/aovivo/portas.ts`, `src/domains/aovivo/README.md`, `src/shared/infra/aoVivoSupabase.test.ts`, `supabase/tests/rls.test.ts`, `supabase/tests/README.md`, `src/domains/README.md`, `docs/verificacoes/README.md`, este registro |

## Problema

A Tarefa 1 ([VER-070](2026-11-28-070-e6-banco-do-registro.md)) pôs no banco a escrita do registro só por `registrar_acao` e a leitura paginada por `registro_do_episodio`, mas o domínio ainda não tinha:

- **o `comandoId` na linha**: `registrar_acao(p_episodio, p_comando, ...)` exige o comando, e no gesto ele é o `gesto_id` que liga a linha ao gesto publicado (D2 do [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md)); a `LinhaDoRegistro` da E5 não o levava;
- **a entrada do registro**: nada no app lia as 17 colunas da função; sem um leitor fechado, a Tarefa 5 mostraria o que viesse (inclusive chave a mais, `__proto__` ou um autor trocado) e paginaria com um cursor errado (o `Date` do JavaScript perde os microssegundos do `criado_em`, e a página repetiria ou pularia linhas, nota da revisão da Tarefa 1);
- **a porta de leitura** (`LeitorDoRegistro`), que o adaptador da Tarefa 4 implementa e a tela da Tarefa 5 usa;
- **a releitura do mapa na recusa** (revisão 2, R1-I3; revisão 3, R2-I1): o banco confere a ação do gesto contra o `mapa_gestos` **dele**; com o mapa editado no painel e o palco usando o antigo, **toda** linha daquele gesto seria recusada em silêncio até a próxima releitura das listas, que pode demorar o programa inteiro.

## Era proposital?

Não: era o que faltava, previsto no plano. A `LinhaDoRegistro` sem `comandoId` vem da E3 (D9 do PLA-004, `insert` direto) e da E5 (autor por `origem`, [VER-059](2026-11-28-059-e5-palco-com-gestos.md)); a coluna `gesto_id` só existe desde a nona migração. O `teste` na linha **fica de propósito até a Tarefa 4** (revisão 2, R1-I4): o insert direto ainda o grava, e cada tarefa vai por push logo depois do commit (decisão (b)) sem que o repositório diga qual branch a Vercel publica; tirá-lo antes da troca pela `rpc` faria um deploy intermediário gravar o modo errado. Pelo mesmo motivo o `comandoId` **não** vai ao insert direto (a coluna `gesto_id` só é gravada pela função). A recusa da linha com o mapa velho é proposital (D2, "Por que a recusa é correta": o histórico fica com uma lacuna visível, nunca com uma linha que o banco não sustenta); o que faltava era o palco sair do mapa velho.

## Solução

- **`aovivo/registro.ts`** (novo): `TAMANHO_DA_PAGINA = 50`, `LIMITE_DO_REGISTRO = 100`, `MAXIMO_NA_TELA = 500`; `CursorDoRegistro { antesEm, antesId }` com o `criado_em` **em texto, como o PostgREST devolveu**; `AutorNaEntrada` e `EntradaDoRegistro`; `lerEntradaDoRegistro(linha)` na forma exata das 17 colunas, campo a campo (D2, D5); `cursorDepois(entradas)` (a última; `null` se vazia); `juntarEntradas(atuais, novas, onde)` sem `id` repetido, na ordem do banco (`criado_em desc` pelo instante com microssegundos e fuso, empate por `id desc`) e no máximo 500 (saem as mais antigas).
- **`comandos.ts`**: `LinhaDoRegistro` ganha `comandoId`; `linhaDoRegistro` põe `comandoId = c.id` (no gesto, o `id` do comando é o do gesto, `comandoDoGesto`). O `teste` continua igual ao modo.
- **`portas.ts`**: `LeitorDoRegistro.pagina(episodioId, cursor)`; o comentário de `RepositorioDoPalco.registrar` diz o que a recusa `invalido` faz.
- **`palco.ts`**: no `.catch` do `registrar`, se a linha é de **gesto** e o erro é `ErroDoAoVivo('invalido')` (`22023`), o palco chama `reler()` (as regras que já existem: uma releitura por vez e nenhuma se a anterior começou há menos de `RELEITURA_MINIMA_MS = 5 s`). A linha recusada **não é repetida**. Nada é esperado: o estado já foi publicado e o próximo comando não depende do `registrar`.
- **Testes**: `registro.test.ts` (51), `comandos.test.ts` (+1), `palco.test.ts` (+11), o teste cruzado `e6-limite-igual-ao-do-dominio` em `rls.test.ts`; as expectativas de E3–E5 só ganharam o `comandoId`; `aoVivoSupabase.test.ts` só ganhou o campo nas linhas literais (o `tsc` pediu), e o `insert` esperado continua sem ele.

## Por que esta solução

- **DDD e GRASP Pure Fabrication:** a forma da linha do registro, o cursor e a junção são regras puras do domínio Ao vivo, sem `react`, `@supabase/*`, `src/shared` ou `src/app` (`arquitetura.test.ts`); o adaptador (Tarefa 4) e a tela (Tarefa 5) usam o mesmo leitor, como os leitores de `mensagens.ts` servem ao adaptador, ao palco e ao `/controle`.
- **Segurança:** mesmo vindo do banco, a linha é conferida antes de ir à tela (objeto simples, chaves próprias exatas, nunca `__proto__` nem símbolo, uuid minúsculo, listas fechadas, toque só com membro e gesto só com dispositivo, nome só com o id do alvo) e o objeto é novo; o nome do membro e o rótulo do dispositivo nulos para `apresentadora` são aceitos como nulos (D5), sem a tela supor nada.
- **Cursor certo:** o texto do PostgREST volta ao banco sem conversão; a ordem da tela compara o instante com os microssegundos à parte (`[ms, µs]`), então duas linhas no mesmo milissegundo ficam na ordem do banco. Provado contra a função real numa sonda (seção "Verificação").
- **Releitura só onde ajuda:** só a recusa `invalido` de uma linha de **gesto** pode vir de mapa velho; no toque o banco não confere mapa, e `rede`, `limite` (`54000`) e `negado` (`42501`, inclusive a janela de deploy em que o palco da E5 ainda faz o insert direto, VER-070, Riscos) não melhoram relendo. Reusar `reler()` herda a janela de 5 s e o "uma por vez": um palco com mapa velho não vira um laço de leituras.
- **Sem repetir a linha** (revisão 3, R2-I1): o banco confere contra o mapa dele, lido na chamada; reler no palco não muda nada do que o servidor confere, e a linha repetida seria idêntica.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Cursor com `Date` (ou `criado_em` em milissegundos) | perde os microssegundos: com linhas no mesmo milissegundo, a página seguinte repete ou pula linhas (nota da revisão da Tarefa 1; sabotagem 14) |
| Ordenar a tela por `Date.parse` | o mesmo empate de milissegundo, decidido por `id` no lugar do instante real (sabotagem 15) |
| Comparar o `criado_em` como texto | dois fusos diferentes (`+00:00` e `-03:00`) dariam a ordem errada (sabotagem 23); o PostgREST segue o `TimeZone` da sessão |
| Ler só os campos conhecidos e ignorar o resto | uma chave a mais (inclusive `__proto__` de `JSON.parse`) passaria; a forma fechada falha antes (sabotagem 1) |
| Conferir a coerência ação × alvo no leitor | o alvo apagado depois (`on delete set null`) deixa ação `cena` sem cena; recusar esconderia linhas reais. O banco já confere na escrita (`e6-alvo-coerente`) |
| Repetir o `registrar` depois da releitura | a linha seria idêntica e o banco a recusaria de novo (revisão 3, R2-I1; sabotagem 12) |
| Reler em toda recusa do registro | `rede`, `limite` e `negado` não mudam relendo; na janela de deploy, todo comando abriria uma leitura (sabotagem 13) |
| Chamar `recarregarDados` direto na recusa | ignora a janela de 5 s e a releitura em curso (sabotagem 10) |
| `await` do `registrar` antes de publicar | um `registrar` pendurado seguraria o estado no ar e o comando (sabotagem 8); a D9 do PLA-004 diz que a falha não bloqueia |
| Tirar o `teste` da linha já nesta tarefa | um deploy intermediário gravaria o modo errado pelo insert direto (revisão 2, R1-I4); sai na Tarefa 4 com a troca pela `rpc` |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/domains/aovivo/registro.ts`](../../src/domains/aovivo/registro.ts#L1-L179) | 1–179 | novo: [constantes](../../src/domains/aovivo/registro.ts#L14-L21), [`CursorDoRegistro`, `AutorNaEntrada`, `EntradaDoRegistro`](../../src/domains/aovivo/registro.ts#L23-L47), [colunas e listas](../../src/domains/aovivo/registro.ts#L49-L71), [`instante`](../../src/domains/aovivo/registro.ts#L73-L98) (ISO com até 6 casas e fuso; calendário conferido; `[ms, µs]`), [`lerEntradaDoRegistro`](../../src/domains/aovivo/registro.ts#L104-L147), [`cursorDepois`](../../src/domains/aovivo/registro.ts#L149-L153), [ordem](../../src/domains/aovivo/registro.ts#L155-L162) e [`juntarEntradas`](../../src/domains/aovivo/registro.ts#L164-L179) |
| [`src/domains/aovivo/registro.test.ts`](../../src/domains/aovivo/registro.test.ts#L1-L236) | 1–236 | novo, 51 testes: [aceitas](../../src/domains/aovivo/registro.test.ts#L57-L92) (5), [recusadas](../../src/domains/aovivo/registro.test.ts#L105-L148) (40, com os fusos `+24:00` e `+23:60` da revisão, N2), [objeto novo](../../src/domains/aovivo/registro.test.ts#L150-L162), [`cursor-da-ultima`](../../src/domains/aovivo/registro.test.ts#L185-L191), [`juntar-sem-repetir`](../../src/domains/aovivo/registro.test.ts#L193-L208), [`juntar-na-ordem-do-banco`](../../src/domains/aovivo/registro.test.ts#L210-L217), [`juntar-respeita-o-maximo`](../../src/domains/aovivo/registro.test.ts#L219-L230), [`pagina-cabe-no-limite`](../../src/domains/aovivo/registro.test.ts#L232-L235) |
| [`src/domains/aovivo/comandos.ts`](../../src/domains/aovivo/comandos.ts#L104-L117) | 104–117, 135–156 | `LinhaDoRegistro` com `comandoId` (o `teste` fica até a Tarefa 4); [`linhaDoRegistro`](../../src/domains/aovivo/comandos.ts#L135-L156) com `comandoId: c.id` |
| [`src/domains/aovivo/comandos.test.ts`](../../src/domains/aovivo/comandos.test.ts#L119) | 119, 193, 196, 200–208 | `comandoId` nas expectativas do `registro` e de `registro-do-gesto`; [`registro-leva-o-comando`](../../src/domains/aovivo/comandos.test.ts#L200-L208) |
| [`src/domains/aovivo/portas.ts`](../../src/domains/aovivo/portas.ts#L160-L175) | 10, 160–175 | import dos tipos de `registro.ts`; comentário de `registrar`; `LeitorDoRegistro` |
| [`src/domains/aovivo/palco.ts`](../../src/domains/aovivo/palco.ts#L311-L319) | 5, 115–117, 311–319 | import de `ErroDoAoVivo`; passo 6 do comentário; o `.catch` do `registrar` relê na recusa `invalido` de gesto |
| [`src/domains/aovivo/palco.test.ts`](../../src/domains/aovivo/palco.test.ts#L1350-L1540) | 1, 8, 482–499, 839, 1345, 1350–1540 | `vi` e `ErroDoAoVivo` importados; `comandoId` nas expectativas de E3–E5 (`registro-com-teste`, `palco-executa-gesto`, `clipe-por-gesto-pendente`); bloco novo [`palco e o registro`](../../src/domains/aovivo/palco.test.ts#L1350-L1540) (11 testes, acrescentado no fim) |
| [`src/shared/infra/aoVivoSupabase.test.ts`](../../src/shared/infra/aoVivoSupabase.test.ts#L327-L346) | 329, 335, 341 | `comandoId` nas linhas literais (o `tsc` pediu); o `insert` esperado não muda (prova de que o insert direto não manda o campo) |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L4017-L4024) | 43, 4017–4024 | import de `LIMITE_DO_REGISTRO`; `e6-limite-igual-ao-do-dominio` |
| [`src/domains/aovivo/README.md`](../../src/domains/aovivo/README.md) | Cabeçalho, "Propósito", "Organização", "Onde", "Lógica" (registro e diagrama das duas releituras), "Exemplo", "Verificação", "Riscos" | `registro.ts` e `registro.test.ts`; contagens (265 na pasta) |
| [`supabase/tests/README.md`](../../supabase/tests/README.md#L66) | 66 | 334 testes; o teste cruzado no bloco E6 (72) |
| [`src/domains/README.md`](../../src/domains/README.md#L78) | 78 | 27 arquivos, 786 testes |
| [`docs/verificacoes/README.md`](README.md) | Cabeçalho, "Onde" | este registro |

## Lógica

**Leitor da entrada** (`lerEntradaDoRegistro`), na ordem:

| Passo | Conferência | Falha |
|---|---|---|
| 1 | objeto simples (protótipo `Object.prototype` ou nulo; nunca lista nem classe) | `null` |
| 2 | exatamente as 17 colunas como chaves próprias (nenhuma a mais, nenhuma faltando, nenhum símbolo ou `__proto__`) | `null` |
| 3 | `id` uuid; `criado_em` instante ISO (até 6 casas, fuso `Z` ou `±HH:MM`, calendário válido); `origem` `toque`/`gesto`; ação entre as 7 (nunca `nenhuma`); `teste` booleano | `null` |
| 4 | cada alvo: id uuid ou nulo; nome (e emoji) texto ou nulo, e nulo quando o id é nulo | `null` |
| 5 | toque: `membro_id` uuid, sem `dispositivo_*`; gesto: `dispositivo_id` uuid, sem `membro_*`; tipo entre os 3 ou nulo | `null` |
| 6 | objeto **novo** (`criadoEm` = o texto recebido) | — |

**Palco, antes × depois** (o gesto ✌️ com o mapa trocado no painel de `proxima_cena` para `marcador`):

```mermaid
sequenceDiagram
    participant G as gesto (banco)
    participant P as palco
    participant O as OBS
    participant B as registrar_acao
    G->>P: Victory (gesto_id G1)
    P->>O: trocar_cena (mapa velho)
    P-->>P: estado publicado (ok)
    P->>B: linha {comandoId: G1, acao: proxima_cena}
    B-->>P: 22023 (invalido: não é a ação do mapa do banco)
    Note over P: antes: nada; toda linha deste gesto recusada até outra releitura
    P->>P: depois: reler() (uma por vez; nenhuma se < 5 s); a linha G1 não é repetida
    G->>P: Victory (G2, 2,5 s depois)
    P->>O: marcar (mapa novo)
    P->>B: linha {comandoId: G2, acao: marcador}
    B-->>P: gravada
```

**Junção das páginas** (`juntarEntradas`): junta na ordem `novas + atuais` (topo) ou `atuais + novas` (fim), fica a primeira cópia de cada `id`, ordena pelo instante (`[ms, µs]`, com o fuso) e depois por `id`, ambos decrescentes, e corta em 500 (as mais antigas; também no `fim`, D6).

## Exemplo

- **Cursor:** a última linha da página tem `criado_em = '2026-11-28T19:00:00.123456+00:00'`; `cursorDepois` devolve `{ antesEm: '2026-11-28T19:00:00.123456+00:00', antesId }`. Com `new Date(...).toISOString()` seria `'2026-11-28T19:00:00.123Z'`: `(criado_em, id) < ('…00.123', id)` deixaria de fora as linhas entre `.123000` e `.123456` (sabotagem 14 derruba `cursor-da-ultima`).
- **Ordem com microssegundos:** `a` (`.000001`, id 5), `b` (`.000002`, id 2), `d1` (`.000002`, id 4) e `c` (`16:00:00.5-03:00` = `19:00:00.5Z`) → `c, d1, b, a`. Sem os microssegundos, `a` (maior id) subiria para antes de `d1` (sabotagem 15); sem o fuso, `c` iria para o fim (sabotagem 23).
- **Máximo:** 500 na tela + 20 mais novas no topo → 500, com as 20 mais antigas fora (a primeira é a 520 e a última, a 21).
- **Palco:** no teste (a), o gesto G1 executa `trocar_cena`, o estado sai com `ok`, a linha é recusada com `invalido`, há **uma** releitura, e o gesto G2, 2,5 s depois, executa `marcar` e grava; `registrar` foi chamado uma vez para G1 e uma para G2.

## Verificação

**TDD.** Os testes vieram antes: `npx vitest run src/domains/aovivo` com 19 falhas e 3 arquivos falhando (o `registro.test.ts` sem o módulo; o `comandoId` ausente nas linhas; a recusa `invalido` sem releitura). Depois da implementação: 263 passando na pasta (4 arquivos). O `tsc` pediu só o `comandoId` nas três linhas literais de `aoVivoSupabase.test.ts`; `servicosFalsos.ts` e os adaptadores compilam sem mudança (a gravação não muda). `npm test`: 79 arquivos, 3299 testes (3237 no commit anterior: +49, +1, +11 e +1).

**Sabotagens** (numa cópia do repositório em `sdd-e6/t2/copia`, com `node_modules` por link; `npx vitest run --no-cache --no-fsModuleCache` em `src/domains/aovivo` e, na 6, também `supabase/tests/rls.test.ts`; cada troca desfeita depois da sua rodada; `diff -rq` da cópia contra o repositório e `sha256sum` de `src/` e `supabase/` do repositório conferidos no fim):

| # | Sabotagem (na cópia) | Previsto no brief | Testes que caíram |
|---|---|---|---|
| 1 | leitor sem a forma exata (lê os campos que conhece e deixa o resto passar, como quem espalha a linha) | `le-entrada-do-registro` (`__proto__`) | `__proto__`, chave extra, chave símbolo (3) |
| 2 | toque com `dispositivo_id` aceito | `le-entrada-do-registro` | toque com `dispositivo_id` |
| 3 | juntar sem deduplicar | `juntar-sem-repetir` | `juntar-sem-repetir` |
| 4 | juntar sem o corte em 500 | `juntar-respeita-o-maximo` | `juntar-respeita-o-maximo` |
| 5 | `TAMANHO_DA_PAGINA = 150` | `pagina-cabe-no-limite` | `pagina-cabe-no-limite` |
| 6 | `LIMITE_DO_REGISTRO = 99` | `e6-limite-igual-ao-do-dominio` | `e6-limite-igual-ao-do-dominio`, `pagina-cabe-no-limite` (valores) (2) |
| 7 | `comandoId` gerado de novo no palco (`crypto.randomUUID()`) | `palco-registra-com-o-comando` | `palco-registra-com-o-comando`, as expectativas de E3–E5 com `comandoId` e os testes da recusa que contam por comando (13) |
| 8 | `await` do `registrar` antes de publicar | `registrar-falho-nao-bloqueia` | `registrar-falho-nao-bloqueia` (pendurado); o rejeitado passa, porque o `.catch` engole e o estado sai logo depois |
| 9 | não reler na recusa `invalido` de gesto | `registro-recusado-rele-o-mapa` (a) | (a), (b), (b2) (3) |
| 10 | reler chamando `recarregarDados` direto, sem `reler()` | `registro-recusado-rele-o-mapa` (b) | (a), (b), (c) (3) |
| 11 | reler também na recusa de toque | `registro-recusado-rele-o-mapa` (e) | (e) toque (1) |
| 12 | repetir o `registrar` da linha depois da releitura | `registro-recusado-rele-o-mapa` (d) | (a) com a (d), (b), (b2), (c) (4) |
| 13 | reler com qualquer motivo (sem conferir `invalido`) | extra | (e) `rede`, `limite`, `negado` (3) |
| 14 | cursor com `Date` (`toISOString`) | extra | `cursor-da-ultima` |
| 15 | ordem sem os microssegundos | extra | `juntar-na-ordem-do-banco` |
| 16 | data sem conferir o calendário | extra | dia inexistente, hora 24 (2) |
| 17 | gesto com `membro_nome` aceito | extra | gesto com `membro_nome` |
| 18 | `cena_nome` sem `cena_id` aceito | extra | `cena_nome` sem `cena_id` |
| 19 | leitor aceitando `nenhuma` | extra | ação `nenhuma` |
| 20 | `linhaDoRegistro` sem `comandoId` | extra | `registro-leva-o-comando` e as expectativas com `comandoId` (18) |
| 21 | protótipo de classe aceito | extra | objeto com protótipo de classe |
| 22 | no `fim`, a cópia nova vence a repetida | extra | `juntar-sem-repetir` |
| 23 | ordem ignorando o fuso | extra | `juntar-na-ordem-do-banco` |
| 24 | fuso sem o teto (`h > 23 \|\| m > 59` apagado; revisão, N2) | extra | fuso `+24:00`, fuso `+23:60` (2) |

**24 de 24 pegas** na versão final (a 24 entrou com a correção da revisão, N2). Na primeira rodada, a 15 **não** caiu: o teste da ordem tinha a linha de microssegundo menor também com o menor `id`, e o empate por `id` dava a mesma ordem. O teste foi fortalecido (`a` com o maior `id`) e a 15 passou a cair. A 16 da primeira rodada estava errada (trocava só a primeira das seis comparações do calendário, e as outras ainda recusavam); refeita com as seis, caiu.

**Sonda contra a função real** (na cópia, arquivo temporário apagado depois): no PGlite com as migrações, as linhas de `registro_do_episodio` em JSON (`to_json` da linha, a forma que o PostgREST devolve) para `equipe` e `apresentadora`, com 7 linhas a menos de 1 ms entre si, passaram todas por `lerEntradaDoRegistro` (a `apresentadora` com nome e rótulo nulos); a paginação de 3 em 3 com `cursorDepois` (o texto de volta ao banco) e `juntarEntradas(..., 'fim')` deu exatamente a lista da página única de 100, sem repetida nem perdida; o mesmo com a sessão em `America/Sao_Paulo` (`criado_em` em `-03:00`).

**Dupla verificação** (decisão (a) do responsável para achados de teste a mais, nit e texto): rodada 1, releitura do diff inteiro contra o brief e o plano e as sabotagens: o teste fraco da ordem (corrigido, reconferência pontual: `registro.test.ts` 49 passando e a sabotagem 15 caindo), a sabotagem 16 mal feita (refeita) e dois nits de comentário (o parágrafo de `linhaDoRegistro` com quebra solta; o comentário de `LeitorDoRegistro` sem o que acontece com a linha fora da forma, alinhado ao passo 1 da Tarefa 4 do plano) — reconferência pontual com `tsc` e os 263 testes da pasta. Rodada 2, sobre a versão final: a cópia refeita a partir do repositório e as 23 sabotagens rodadas de novo (23 de 23), a sonda e o `npm run check` (0 erros). A revisão independente fica com o controlador.

**Revisão independente da Tarefa 2** (controlador; relatório em `sdd-e6/rev-t2/relatorio.txt`): spec ✅ e qualidade aprovada, com 1 importante de encaminhamento (I1, sem mudança de código nesta tarefa) e 4 nits. Correção, de gravidade aceitável pela decisão (a) (teste a mais e texto, sem mudar comportamento): **N2**, os fusos `+24:00` e `+23:60` entraram nos testes de recusa (`registro.test.ts` 51), e a sabotagem 24 (apagar o teto do fuso), que antes sobrevivia, passou a derrubar os dois na cópia; **N1**, a âncora deslocada anotada nos Riscos (o VER-059 não é editado); **I1, N3 e N4**, encaminhamentos nos Riscos. Reconferência pontual: `npx vitest run src/domains/aovivo` 265 passando, `check-docs` 0 e `check-doc-secrets` 0; depois o `npm run check` completo com 0 erros (79 arquivos, 3301 testes).

## Riscos

- **Linhas perdidas depois de uma edição do mapa** (limite verdadeiro da D2): enquanto o palco não termina de reler, cada gesto com o mapa velho perde a própria linha (cerca de 3 por edição; mais se a releitura falhar). A ação no OBS acontece sempre.
- **O leitor confere a forma, não a coerência ação × alvo:** linhas antigas com o alvo apagado voltam com o alvo nulo, e uma linha da E3–E5 gravada por um palco que não cooperava passa se tiver a forma. Os textos (nome, rótulo, emoji, título) não têm limite de tamanho no leitor; a tela os mostra como texto React (Tarefa 5).
- **Linha descartada pelo adaptador** (Tarefa 4: a linha fora da forma sai e as outras ficam): se a última linha da página for descartada, `cursorDepois` da página filtrada aponta para uma linha anterior e a página seguinte repete algumas (a junção as tira); se todas forem descartadas, não há cursor. O adaptador e a tela decidem (Tarefas 4 e 5); a conferência da forma contra a função real foi feita na sonda acima.
- **Botão de mais antigas escondido** (revisão da Tarefa 2, I1): uma linha descartada pela Tarefa 4, somada à regra da Tarefa 5 de esconder "Mostrar mais antigas" quando a página volta com menos de `TAMANHO_DA_PAGINA`, faz a tela achar que acabou e esconder linhas antigas que ainda estão no banco. Só aparece com linha gravada fora da forma (palco que não cooperava antes da nona migração). Encaminhamento, com o texto da revisão: "PLA-007, Tarefa 4 (revisão da T2, I1): LeitorDoRegistro.pagina passa a devolver { entradas, cursor, cheia }: entradas = as linhas que passaram por lerEntradaDoRegistro; cursor = { antesEm, antesId } da ÚLTIMA linha CRUA da resposta cujo id é uuid e cujo criado_em é texto ISO (mesmo que a linha tenha sido descartada), ou null se nenhuma; cheia = (número de linhas CRUAS === TAMANHO_DA_PAGINA). Teste pagina-com-linha-descartada: 50 linhas cruas com a última fora da forma → 49 entradas, cursor da 50ª, cheia true. Na Tarefa 5, `mais-antigas` esconde o botão só com cheia === false e pede a página seguinte pelo cursor devolvido pela porta (não por cursorDepois das entradas)." Alternativa aceitável, se o controlador preferir não mudar a porta: na Tarefa 4, página com alguma linha descartada → `ErroDoAoVivo('outro')` na página inteira.
- **`juntarEntradas` corta também no `fim`** (D6): acima de 500, o que "Mostrar mais antigas" traz sai da tela; o cursor guardado à parte é da Tarefa 5. Encaminhamento à Tarefa 5 (revisão da Tarefa 2, N3): "PLA-007, Tarefa 5 (revisão da T2, N3): o cursor de 'Mostrar mais antigas' fica guardado à parte, sempre o devolvido pela última página pedida (nunca o da última entrada da tela, que depois de 500 é a 500ª); quando a tela já tem MAXIMO_NA_TELA entradas, o botão fica desativado com a frase fixa 'A tela mostra no máximo as 500 ações mais recentes.' (teste maximo-na-tela-sem-mais-antigas). A troca da regra da D6 (cortar as mais novas no 'fim', ou rolar a janela) entra na lista de decisões do responsável da Tarefa 8, Passo 5."
- **Até a Tarefa 4**, o `comandoId` não vai ao banco (o insert direto continua, e com a nona migração aplicada ele é negado: `negado`, sem releitura, `registro-recusado-rele-o-mapa` (e)).
- **Linha forjada com `criado_em` no futuro** (revisão da Tarefa 2, N4): antes da nona migração o insert direto tinha privilégio em `criado_em`; uma linha gravada assim por um palco que não cooperava, com a data no futuro (por exemplo, 2099), passa no leitor (a forma é válida) e fica sempre no topo da primeira página.
- **Âncora antiga deslocada** (revisão da Tarefa 2, N1): a linha nova em `palco.test.ts` (L484, os ids capturados em `registro-com-teste`) empurra o resto do arquivo 1 linha para baixo; a âncora `palco.test.ts#L825-L1347` do [VER-059](2026-11-28-059-e5-palco-com-gestos.md) passa a começar na linha em branco antes do `describe('palco com gestos'` (agora na L826) e a terminar no `})` do último teste (o fecho do bloco está na L1348). O link continua válido (`check-docs` 0); o VER-059 não é editado.
- **Não verificado:** o adaptador real do leitor e da `rpc` (Tarefa 4), a tela (Tarefa 5) e o projeto real.
