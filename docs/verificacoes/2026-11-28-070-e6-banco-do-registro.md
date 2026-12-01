# VER-070 — E6, Tarefa 1: migração `registro_de_acoes` e testes de banco da E6

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-070 |
| Título | E6, Tarefa 1: migração `registro_de_acoes` (escrita de `registro_acoes` só por `registrar_acao`, leitura paginada por `registro_do_episodio`, coluna `gesto_id` com uma linha por gesto) e os testes de banco da E6 |
| Gravidade | alta |
| Tipo | implementação · segurança |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-070-e6-banco-do-registro.md` |
| Arquivos | `supabase/migrations/20261128190000_registro_de_acoes.sql` (nova), `supabase/tests/rls.test.ts`, `supabase/tests/matriz.test.ts`, `supabase/tests/restricoes.test.ts`, `supabase/tests/banco.ts`, `supabase/tests/README.md`, `supabase/migrations/README.md`, `supabase/README.md`, `docs/verificacoes/README.md`, este registro |

**Pendências da E5 conferidas na abertura da E6** (PLA-007, "Estrutura de arquivos"; guia "Gestos (E5)" de [`supabase/README.md`](../../supabase/README.md#L281)): a oitava migração aplicada no projeto real (passo 2 do guia), a recarga das Fontes e páginas depois do deploy (VER-067, I3) e a conferência real com OBS, celular e mão (passos 5 a 7). Nenhuma delas tem confirmação do responsável registrada no repositório até o HEAD `04619f6` (o guia e o Riscos do [`supabase/README.md`](../../supabase/README.md#L355) continuam dizendo "não aplicada num Supabase real"). Nenhum código da E6 depende delas; a nona migração, desta tarefa, vai depois da oitava, e o passo de aplicá-la entra no guia "Registro e checklist (E6)" da Tarefa 8.

## Problema

Desde a E3 o `obs_palco` grava `registro_acoes` por `insert` direto, com todas as colunas que tem privilégio ([fundação](../../supabase/migrations/20261117000000_fundacao.sql#L383-L391): `grant select, insert` e a política `registro_acoes_palco_insere`, que confere só que a sessão é um palco). O DES-001 §8 aceitou isso como "autoria declarada pelo cliente". Efeito: uma sessão de palco que não coopera escreve o histórico que quiser — `criado_em`, `id` e `teste` à escolha, qualquer `episodio_id` (inclusive encerrado ou de outro episódio), qualquer `membro_id` (inclusive de quem já saiu da lista) e qualquer `dispositivo_id` (um "gesto" de um aparelho que nunca gesticulou, com qualquer ação, quantas vezes quiser). E o painel não tem como ler o registro com recorte e limite: o `select` direto devolve tudo, sem os nomes, e a E6 precisa mostrá-lo na aba Ao vivo e na aba Episódios (DES-001 §9, §15, PLA-004 D8).

## Era proposital?

Parcialmente. A autoria declarada foi decisão consciente da E0 (comentário da [tabela](../../supabase/migrations/20261117000000_fundacao.sql#L155) e da [política](../../supabase/migrations/20261117000000_fundacao.sql#L389)), registrada como risco a revisitar nas etapas seguintes (PLA-004 "Ao fim da E3"; VER-044; Riscos do [`supabase/migrations/README.md`](../../supabase/migrations/README.md)). A E5 acrescentou `origem` e `dispositivo_id` aos gestos (VER-060, VER-061) sem mudar a escrita. A E6 é a etapa do registro: o [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md) decide a troca na [D2](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L115-L145) (escrita só por função; o I6 da revisão 1 foi fechado: a ação do gesto conferida contra o mapa e uma linha por `gesto_id`), [D3](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L146) (limite com trava), [D4](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L148-L154) (retenção sem apagar, com número de disco) e [D5](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L155-L161) (leitura paginada com nomes só para `equipe`/`admin`), na [Tarefa 1](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L247-L405). A [D1](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L86-L113) classifica as pendências: a autoria declarada **entra em parte** (gesto provado; toque continua declarado, agora com o membro conferido com papel na hora); o `on delete cascade` do episódio **fica fora** (só rascunho é apagado).

**Passo 1 (fontes), conferido antes do SQL:** releitura de `registro_acoes`, `registro_acoes_um_autor`, `registro_acoes_palco_insere`, `registro_acoes_membros_le`, `membros_equipe_le`, `dispositivos_equipe_le` e `dispositivos_proprio_le` na fundação; `episodio_ativo()` (devolve `id` e `modo`, na [quarta migração](../../supabase/migrations/20261127124303_ao_vivo_e_pareamento.sql#L183-L197)); e o `enviar_gesto` da [oitava](../../supabase/migrations/20261128093000_gestos.sql#L238-L298) (payload `tipo`, `gesto_id`, `gesto`, `dispositivo`, `remetente`, mais o `id` que o `realtime.send` acrescenta; tópico `gestos:<uid da sessão do palco>`; `inserted_at` comparado com `pg_catalog.timezone('utc', pg_catalog.now())`). Na simulação, `realtime.messages` tem `event`, `payload` e `inserted_at` (`timestamp` sem fuso, default `timezone('utc', clock_timestamp())`) e o índice `messages_replay_index (topic, inserted_at desc, …) where extension = 'broadcast' and private = true` ([`simulacao-supabase.sql`](../../supabase/tests/simulacao-supabase.sql#L215-L228), [índice](../../supabase/tests/simulacao-supabase.sql#L333-L335)). O `rpc:grants-check` e o `data-api:check` rodaram numa cópia com a migração de sonda (as duas funções, o índice, o `revoke insert` e o `drop policy`): **0 erros nos dois**, nenhuma regra nova (as duas funções chamam `dispositivo_atual()` ou `papel_atual()`; privilégio e política saem juntos). Fontes do plano: [F2](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L76) (banco Free de 500 MB, base da D4) e [F7](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md#L81) (retenção de `realtime.messages` de 72 h a 4 dias e o índice, base da janela de 2 min).

## Solução

Migração nova [`20261128190000_registro_de_acoes.sql`](../../supabase/migrations/20261128190000_registro_de_acoes.sql), depois de `20261128093000_gestos.sql` (nenhuma migração antiga editada):

- **Índices e coluna:** `registro_acoes_episodio_criado (episodio_id, criado_em desc, id desc)` para as contagens e a página; coluna anulável `gesto_id uuid` com o `check` `registro_acoes_gesto_id_so_gesto (gesto_id is null or origem = 'gesto')` e o índice único parcial `registro_acoes_um_por_gesto (gesto_id) where gesto_id is not null`.
- **Escrita só por função:** `revoke insert` de `authenticated` e `drop policy registro_acoes_palco_insere` (fica só o `select` de `registro_acoes_membros_le`).
- **`registrar_acao(p_episodio, p_comando, p_acao, p_cena, p_som, p_aviso, p_membro, p_dispositivo)`**: só o `obs_palco` da sessão atual (`42501`); obrigatórios não nulos, ação diferente de `nenhuma`, um autor só (`22023`); só o episódio ativo (`55000`); alvo coerente com a ação e aviso do próprio episódio (`22023`); toque só de membro com papel agora (`22023`); gesto só com a **primeira** publicação de `enviar_gesto` nos últimos 2 min no tópico `gestos:<auth.uid()>` desta sessão, com o mesmo `gesto_id` e o mesmo dispositivo, e com a ação e o alvo do mapa desse gesto (`22023`); sob a trava `pg_advisory_xact_lock(hashtext('registrar_acao'))`, um `gesto_id` já gravado dá `22023` e 60 linhas do episódio no último minuto ou 600 na última hora dão `54000`; grava `origem`, `teste` (modo de `episodio_ativo()`) e `criado_em` (`now()`) postos pelo servidor e, no gesto, `gesto_id = p_comando`.
- **`registro_do_episodio(p_episodio, p_antes_em, p_antes_id, p_limite)`**: só membro com papel (`42501`); episódio não nulo, `p_limite` de 1 a 100 e o cursor com os dois campos ou nenhum (`22023`); linhas do episódio em `criado_em desc, id desc` depois do cursor por comparação de linha; nomes de cena, som (rótulo e emoji) e aviso para todo membro; `membro_nome`, `dispositivo_tipo` e `dispositivo_rotulo` só para `equipe`/`admin`.
- **Testes:** bloco `E6 — registro de ações` em `rls.test.ts` (71 testes), os testes atuais que usavam o `insert` direto reescritos sem perder cobertura, o auxiliar `semearAcao` em `banco.ts`, as 8 células `registro_acoes insert *` da matriz e `registro-gesto-id-so-gesto` em `restricoes.test.ts`.

## Por que esta solução

- **Mesma forma das funções da E4 e da E5** (VER-050, VER-060): `security definer`, `search_path = ''`, `EXECUTE` só para `authenticated`, sessão conferida no banco a cada chamada, valores sensíveis postos pelo servidor, limite com trava de chave fixa. O `rpc:grants-check` e o `data-api:check` passam sem mudança (Pure Fabrication: a regra de quem escreve o registro mora num objeto do banco que não é a tabela nem o cliente).
- **O gesto é provado pelo que só o servidor escreve**: a linha em `realtime.messages` que `enviar_gesto` grava com `dispositivo` e `remetente` postos pelo servidor, no tópico que só aquela sessão de palco recebe. O palco não consegue inventar um gesto (a política de `insert` de `realtime.messages` nega o envio direto nesse tópico, VER-060). A ação e o alvo vêm do mapa **do banco**, lido na chamada, e a primeira publicação de cada `gesto_id` é a que o palco executou (deduplicação dos últimos 200 ids, D9 do PLA-004).
- **Hora, modo, episódio e origem do servidor**: o cliente não tem parâmetro para eles.
- **Leitura por função paginada**: o limite de 100 linhas fica no banco, o cursor `(criado_em, id)` é estável com empates, e o recorte dos nomes repete exatamente o da RLS (teste cruzado `e6-registro-igual-a-rls`). Sem cursor, o par `('infinity', uuid máximo)` deixa o predicado com uma condição só do índice (sem `or`), útil também quando o PL/pgSQL passar para o plano genérico.
- **Segurança e otimização:** as contagens e a página usam o índice novo (provado por `explain`, `e6-contagens-usam-o-indice`); o vínculo do gesto usa `messages_replay_index`; a trava vem antes de toda leitura de `registro_acoes`.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Manter o `insert` direto com `grant insert (colunas)` e `default` | ainda deixaria `teste`, `episodio_id` e o autor livres; o vínculo do gesto precisa de consulta (D2) |
| Gatilho `before insert` que sobrescreve `criado_em` e `teste` | regra escondida em gatilho; o `rpc:grants-check` proíbe gatilho `security definer` em tabela nova; o vínculo do gesto ficaria em dois lugares (D2) |
| `enviar_gesto` gravar o registro na hora do gesto | o gesto pode não virar ação (`gesto_sem_acao`, alvo sumido, OBS falhou): o registro mentiria; o palco é o único executor (DES-001 §10.1) |
| Pegar qualquer publicação do `gesto_id` (`limit 1` sem ordem) | não determinístico; a sonda da revisão 2 viu a função pegar a segunda publicação e recusar a ação que o palco executou (R1-N3) |
| Deduplicar o gesto só pela consulta, sem coluna | sem guardar o `gesto_id` na linha não há como saber se ele já foi gravado (D2) |
| Corpo `language sql` em `registro_do_episodio` | não tem `raise` para a conferência de papel e dos parâmetros; a D5 prevê o corpo `plpgsql` nesse caso |
| Cursor com `p_antes_em is null or (criado_em, id) < (...)` | funciona no plano custom, mas o `or` com parâmetro tira a comparação de linha da condição do índice no plano genérico; o `coalesce` com `infinity` e o uuid máximo mantém uma condição só |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`supabase/migrations/20261128190000_registro_de_acoes.sql`](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L1-L176) | 1–176 | nova: cabeçalho (fontes, ordem, "nunca editada", o que cria e tira); [índices e coluna](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L24-L30); [`revoke insert` e `drop policy`](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L36-L37); [`registrar_acao`](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L55-L127) (trava na [linha 110](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L110), primeira publicação na [linha 98](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L98)); [`registro_do_episodio`](../../supabase/migrations/20261128190000_registro_de_acoes.sql#L140-L176) |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L102) | 102 | `PRIVILEGIOS_AUTHENTICATED.registro_acoes` de `['INSERT', 'SELECT']` para `['SELECT']` (o `insercaoRecusada`, que decide pelo privilégio, passa a esperar `permission denied` antes da recusa da RLS) |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L195-L203) | 195–203 | `INSERE_ACAO` com o comentário da E6; `REGISTRA_ACAO`, `toqueDe` e `ativarEpisodioSemeado` (auxiliares dos testes reescritos) |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L284-L300) | 284–300 | `membros-nao-registram-acao`: `permission denied` no `insert` e `42501` em `registrar_acao` para ana, adm, bia e estranho; controle pelo palco com o toque da bia |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L400-L430) | 400–430 | `palco-registra-acao` (grava pela função; `insert` direto negado), `camera-nao-registra-acao` e `estranho-nao-registra-acao` (`permission denied` e `42501`) |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L528-L534) | 528–534, 563–566, 681–684, 890, 922, 1017–1018 | `estranho-nao-le-registro`, `dispositivos-nao-leem-membros-avisos-registro`, `sem-escrita-direta`, `anon-nao-le-nem-escreve` e `ninguem-trunca` semeiam com `semearAcao`; comentário da linha `registro_acoes` de `anon-nao-le-nem-escreve` |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L853-L885) | 853–885 | `dono-da-migracao-sem-superusuario`: `13 + 19`, com o comentário das duas funções novas |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L1766-L1773) | 1766–1773 | `e3-revogar`: controle por `registrar_acao` antes; `42501` depois de revogado |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L2007-L2035) | 2007–2035 | `e3-funcoes-so-authenticated`: a lista com `registrar_acao` e `registro_do_episodio` |
| [`supabase/tests/rls.test.ts`](../../supabase/tests/rls.test.ts#L3431-L4044) | 3431–4044 | bloco novo `E6 — registro de ações` (71 testes; lista na seção "Verificação") |
| [`supabase/tests/matriz.test.ts`](../../supabase/tests/matriz.test.ts#L169-L172) | 169–172 | `MATRIZ.registro_acoes.insert.permitidos` de `['palco']` para `[]`, com o comentário das 8 células |
| [`supabase/tests/restricoes.test.ts`](../../supabase/tests/restricoes.test.ts#L239-L255) | 239–255 | `registro-gesto-id-so-gesto`: o `check` novo, o índice único parcial (fora de `unicidades`, que lê só `pg_constraint`) e os controles |
| [`supabase/tests/banco.ts`](../../supabase/tests/banco.ts#L289-L328) | 289–328 | tipo `AcaoSemeada` e `semearAcao(db, ...)`: linhas de `registro_acoes` gravadas pelo superusuário (acrescentado no fim: as âncoras antigas não mudam) |
| [`supabase/tests/README.md`](../../supabase/tests/README.md) | "Onde", "Verificação", "Riscos" | `semearAcao`; contagens (333, 35); bloco E6; as 8 células da matriz; verificação e riscos do bloco |
| [`supabase/migrations/README.md`](../../supabase/migrations/README.md) | Cabeçalho, "Propósito", "Origem", "Onde", "Lógica" (itens 4 e 12), "Verificação", "Riscos" | a nona migração; o passo de aplicar da oitava passa a citar o guia "Gestos (E5)" (D1); o da nona, o guia "Registro e checklist (E6)" |
| [`supabase/README.md`](../../supabase/README.md#L53) | 53, 356 | "Onde": as nove migrações; "Riscos": a nona não aplicada e a janela de deploy (o passo de aplicar fica para a Tarefa 8) |
| [`docs/verificacoes/README.md`](README.md) | Cabeçalho, "Onde" | este registro |

## Lógica

```mermaid
flowchart TB
    C[câmera: enviar_gesto G] -->|realtime.send, payload posto pelo servidor| M[(realtime.messages<br/>gestos:&lt;uid do palco&gt;)]
    P[palco executa a ação] --> R[registrar_acao]
    R --> A{obs_palco da sessão atual?}
    A -- não --> E1[42501]
    A -- sim --> B{parâmetros, um autor,<br/>ação ≠ nenhuma?}
    B -- não --> E2[22023]
    B -- sim --> D{episódio ativo?}
    D -- não --> E3[55000]
    D -- sim --> F{alvo coerente?<br/>toque: membro com papel?<br/>gesto: 1ª publicação em 2 min,<br/>mesmo dispositivo, ação e alvo do mapa?}
    M --> F
    F -- não --> E2
    F -- sim --> T[trava de chave fixa]
    T --> U{gesto_id já gravado?}
    U -- sim --> E2
    U -- não --> L{60/min ou 600/h<br/>no episódio?}
    L -- sim --> E4[54000]
    L -- não --> I[(registro_acoes:<br/>origem, teste e criado_em do servidor)]
    I --> Q[registro_do_episodio<br/>só membros, 100 por página,<br/>nomes só para equipe/admin]
```

| Cliente que não coopera | Antes | Depois |
|---|---|---|
| palco grava `criado_em` ou `teste` à escolha | aceito | impossível (sem `insert`; a função põe os dois) |
| palco grava em episódio encerrado ou em outro | aceito | `55000` |
| palco grava gesto de um dispositivo que nunca gesticulou | aceito | `22023` |
| palco grava um gesto publicado com ação fora do mapa | aceito | `22023` |
| palco grava o mesmo gesto várias vezes | aceito (até o limite) | `22023` a partir da segunda (`23505` pelo índice em qualquer outro caminho) |
| palco grava toque de alguém sem papel | aceito | `22023` |
| palco grava toque em nome de outro membro com papel | aceito | **continua aceito** (Riscos) |
| membro, câmera, `obs_camera`, sessão anônima, estranho | negado pela RLS (`insert`) | `permission denied` no `insert`; `42501` na função |
| `anon` | `permission denied` | `permission denied` (tabela e função) |
| sessão antiga de palco trocado ou revogado | negada pela RLS | `42501` |
| dispositivo ou estranho lendo o registro | 0 linhas pela RLS | 0 linhas pela tabela; `42501` na função |

## Exemplo

Na sonda da revisão 1 do PLA-007 (cópia do repositório, migração de antes do I6), um `gesto_id` publicado uma vez como ✌️ (mapa: `proxima_cena`) era aceito como `proxima_cena`, `marcador` e `clipe`, uma linha cada. Com esta migração, no teste `e6-gesto-com-acao-fora-do-mapa`: `marcador` → `22023`, `clipe` → `22023`, `proxima_cena` → grava; e em `e6-gesto-uma-linha-so` a mesma ação de novo → `22023`, com **uma** linha com `gesto_id = G`. No limite (`e6-limite-por-minuto`): 60 linhas do episódio nos últimos 30 s → a 61ª dá `54000` e a tabela fica com 60; movidas para 61 s atrás, a próxima grava (61). Na leitura (`e6-pagina-e-cursor`): 120 linhas, 10 delas no mesmo instante cortadas ao meio pela fronteira da primeira página, saem em páginas de 50, 50 e 20, sem repetida nem perdida, em `criado_em desc, id desc`; com o cursor só por `criado_em` (sabotagem 22), as 4 linhas empatadas que sobraram da primeira página sumiriam.

## Verificação

**TDD.** Os testes vieram antes da migração: 78 falhas nos três arquivos (`npx vitest run supabase/tests`: 78 falhas, 692 passando), pelos motivos previstos — o bloco E6 (as funções não existem, `42883`; o `insert` direto ainda aceito ou recusado pela RLS no lugar do `permission denied`), as contagens (30 em vez de 32), a ACL de `registro_acoes`, a lista das funções `security definer`, os testes reescritos que esperam `permission denied` ou chamam `registrar_acao`, as 8 células `registro_acoes insert *` da matriz e `registro-gesto-id-so-gesto` (o `check` não existe). Divergência prevista no brief e explicada: dos 12 testes atuais da lista do Passo 2, 4 (`estranho-nao-le-registro`, `dispositivos-nao-leem-membros-avisos-registro`, `sem-escrita-direta`, `ninguem-trunca`) já passavam antes da migração, porque `semearAcao` grava como superusuário com ou sem ela (o que eles provam, a leitura e a escrita negadas, não depende da migração); e `e3-funcoes-so-authenticated` (a lista das funções `security definer`, citada em "Contagens que mudam" do brief) também caiu. Com a migração: **770 passando** nos três arquivos (325 em `rls.test.ts`, 35 em `restricoes.test.ts`, 410 em `matriz.test.ts`); `rpc:grants-check` e `data-api:check` com 0 erros sobre as 9 migrações; `typecheck` com 0 erros.

**Bloco E6 (71 testes):** escrita só por função (`e6-insert-direto-negado` × 4, `e6-registrar-toque`, `e6-servidor-poe-hora-e-modo`, `e6-so-no-episodio-ativo`, `e6-so-o-palco` × 9, `e6-palco-antigo`, `e6-um-autor`, `e6-alvo-coerente` × 15 recusados (8 desde a revisão da Tarefa 1, I1) e os pares certos das 7 ações, `e6-aviso-de-outro-episodio`, `e6-toque-sem-papel-negado`); gesto (`e6-registrar-gesto`, `e6-gesto-sem-publicacao-negado`, `e6-gesto-de-outro-dispositivo-negado`, `e6-gesto-com-acao-fora-do-mapa`, `e6-gesto-com-alvo-fora-do-mapa`, `e6-gesto-uma-linha-so`, `e6-gesto-indice-unico`, `e6-gesto-reusado-pega-o-primeiro`, `e6-gesto-com-mapa-mudado`, `e6-gesto-antigo-negado`, `e6-gesto-de-outro-palco-negado`); limite (`e6-limite-por-minuto`, `e6-limite-por-hora`, `e6-limite-por-episodio`, `e6-trava-tomada`, `e6-trava-antes-da-contagem`, `e6-contagens-usam-o-indice`); leitura (`e6-registro-so-membro` × 7, `e6-dispositivo-nao-le-a-tabela` × 3, `e6-nomes-so-equipe`, `e6-registro-igual-a-rls` × 3, `e6-pagina-e-cursor`, `e6-limite-da-pagina`); `e6-funcao-que-libera-tudo-e-pega` (sabotagem em memória: `registro_do_episodio` sem a conferência de papel e `registrar_acao` sem o vínculo do gesto; caem as asserções de `e6-registro-so-membro` e `e6-gesto-sem-publicacao-negado`) e `e6-palco-antigo-depois-da-migracao` (o `insert` do adaptador da E5 dá `permission denied`).

**Sabotagens** (numa cópia do repositório em `sdd-e6/t1/`, migração do repositório nunca editada; `npx vitest run --no-cache --no-fsModuleCache supabase/tests`; cada troca desfeita depois da sua rodada; `diff -rq` da cópia contra o repositório no fim: só os arquivos próprios da cópia; `sha256sum` das 9 migrações do repositório igual antes e depois):

| # | Sabotagem (na cópia da migração) | Previsto no brief | Testes que caíram |
|---|---|---|---|
| 1 | sem o `revoke insert` | `e6-insert-direto-negado`, `e6-palco-antigo-depois-da-migracao`, `palco-registra-acao` | os 4 de `e6-insert-direto-negado`, `e6-palco-antigo-depois-da-migracao`, `palco-registra-acao`, `membros-nao-registram-acao`, `camera-nao-registra-acao`, `estranho-nao-registra-acao`, `acl-de-tabelas-e-sequencias`, `anon-nao-le-nem-escreve` e as 8 células `registro_acoes insert *` (19) |
| 2 | `teste` vindo de parâmetro (`p_teste boolean default null`, `coalesce(p_teste, modo)`) | `e6-servidor-poe-hora-e-modo` | `e6-servidor-poe-hora-e-modo` (assinatura), `e3-funcoes-so-authenticated`, `e6-trava-antes-da-contagem` e `e6-funcao-que-libera-tudo-e-pega` (a assinatura de 8 parâmetros some) (4) |
| 3 | sem conferir o episódio ativo | `e6-so-no-episodio-ativo` | `e6-so-no-episodio-ativo` |
| 4 | sem o vínculo do gesto (o bloco do gesto inteiro) | `e6-gesto-sem-publicacao-negado` | `e6-gesto-sem-publicacao-negado` e mais 8 do gesto e a N5 (9) |
| 5 | vínculo sem comparar `dispositivo` | `e6-gesto-de-outro-dispositivo-negado` | `e6-gesto-de-outro-dispositivo-negado` |
| 6 | janela sem limite de tempo | `e6-gesto-antigo-negado` | `e6-gesto-antigo-negado`, `e6-contagens-usam-o-indice` (predicado do texto) |
| 7 | tópico por prefixo (`like 'gestos:%'`) | `e6-gesto-de-outro-palco-negado` | `e6-gesto-de-outro-palco-negado`, `e6-contagens-usam-o-indice` |
| 8 | sem conferir o papel do membro | `e6-toque-sem-papel-negado` | `e6-toque-sem-papel-negado` |
| 9 | aviso de qualquer episódio | `e6-aviso-de-outro-episodio` | `e6-aviso-de-outro-episodio` |
| 10 | contagem sem trava | `e6-trava-tomada` | `e6-trava-tomada`, `e6-trava-antes-da-contagem` |
| 11 | trava depois da contagem (antes do `insert`) | `e6-trava-antes-da-contagem` | `e6-trava-antes-da-contagem` |
| 12 | sem conferir a ação contra o mapa | `e6-gesto-com-acao-fora-do-mapa` | `e6-gesto-com-acao-fora-do-mapa`, `e6-gesto-reusado-pega-o-primeiro`, `e6-gesto-com-mapa-mudado` |
| 13 | sem conferir o alvo do mapa | `e6-gesto-com-alvo-fora-do-mapa` | `e6-gesto-com-alvo-fora-do-mapa` |
| 14 | sem a consulta do `gesto_id` repetido (o índice ainda recusa com `23505`) | `e6-gesto-uma-linha-so` | `e6-gesto-uma-linha-so` |
| 15 | sem o índice único | `e6-gesto-indice-unico` | `e6-gesto-indice-unico`, `registro-gesto-id-so-gesto` |
| 16 | `order by r.inserted_at desc, r.id desc` | `e6-gesto-reusado-pega-o-primeiro` | `e6-gesto-reusado-pega-o-primeiro` |
| 17 | sem o `check` | `e6-gesto-indice-unico` | `e6-gesto-indice-unico`, `registro-gesto-id-so-gesto` |
| 18 | gravar `gesto_id` nulo no gesto | `e6-gesto-uma-linha-so` | `e6-gesto-uma-linha-so`, `e6-registrar-gesto` |
| 19 | limite global em vez de por episódio | `e6-limite-por-episodio` | `e6-limite-por-episodio`, `e6-contagens-usam-o-indice` |
| 20 | `membro_nome` para todo papel | `e6-nomes-so-equipe` | `e6-nomes-so-equipe`, `e6-registro-igual-a-rls: bia` |
| 21 | `p_limite` sem teto | `e6-limite-da-pagina` | `e6-limite-da-pagina` |
| 22 | cursor só por `criado_em` | `e6-pagina-e-cursor` | `e6-pagina-e-cursor`, os 3 de `e6-registro-igual-a-rls` (4 linhas no mesmo instante, páginas de 3), `e6-contagens-usam-o-indice` |
| 23 | sem o `drop policy` (a mais, fora do brief: defesa em profundidade atrás do `revoke`) | — | a célula `registro_acoes insert palco → proibido` da matriz (com o privilégio dado na transação, a política antiga aceitaria) |

**23 de 23 pegas**; nenhuma sabotagem passou sem derrubar o teste previsto. A versão "sem ordem" do vínculo do gesto não entra (não determinística; revisão 3, R2-N5).

**Dupla verificação.** Revisão independente, rodada 1 (com sondas numa cópia; repositório só lido): spec ✅; qualidade reprovada por 1 achado importante de teste e 4 nits. **I1:** `e6-alvo-coerente` não prendia as conferências cruzadas de alvo; as sabotagens S1 (`proximo_aviso` aceitando `p_cena`/`p_som`), S2 (`cena` aceitando `p_aviso`), S3 (`som` aceitando `p_cena`) e S4 (`proxima_cena` aceitando `p_som`/`p_aviso`) passavam nos 770. Correção: 8 casos novos em `ALVO_INCOERENTE` (`proximo_aviso` com `p_cena` e com `p_som`, `cena` com `p_aviso`, `som` com `p_cena` e com `p_aviso`, `proxima_cena` com `p_som` e com `p_aviso`, `marcador` com `p_som`); na cópia, S1 a S4 de novo: **as 4 caem** (S1 nos 2 casos de `proximo_aviso`, S2 em `cena com p_aviso`, S3 em `som com p_cena`, S4 nos 2 de `proxima_cena`). **N1:** o plano genérico medido (Riscos). **N2 e N3:** o `order by` e o filtro `event = 'gesto'` registrados como defesa em profundidade (Riscos). **N4:** a saída esperada em `supabase/tests/README.md` ("Exemplo") atualizada para a contagem atual. Gravidade aceitável pela decisão (a) do responsável (teste a mais, sem mudar a migração): reconferência pontual com `npx vitest run supabase/tests` (**778 passando**: 333 em `rls.test.ts`, 35 em `restricoes.test.ts`, 410 em `matriz.test.ts`), `check-docs` e `check-doc-secrets` com 0 erros, e o `npm run check` completo com 0 erros.

## Riscos

- **Autoria do toque continua declarada:** o palco pode gravar um toque em nome de outro membro **com papel** (o Broadcast do cliente no `:controle` não fica em `realtime.messages`, então não há o que conferir); o que mudou é que o membro precisa ter papel na hora. Do gesto, a autoria é provada.
- **Mapa mudado com o palco usando o antigo** (`e6-gesto-com-mapa-mudado`): a linha do gesto executado pelo mapa antigo é recusada (`22023`) até o palco reler as listas; a ação no OBS acontece. O limite verdadeiro (cerca de 3 linhas por edição do mapa no ar; mais se a releitura falhar) e a releitura no palco são da Tarefa 2 (D2 do PLA-007, revisão 3, R2-I1). Falha segura: lacuna visível no histórico, nunca uma linha que o banco não sustenta.
- **Concorrência real:** a trava de chave fixa serializa contar e gravar, mas o PGlite tem uma conexão só; `e6-trava-tomada` prova que a trava existe e `e6-trava-antes-da-contagem`, a ordem no corpo instalado. O índice único parcial garante uma linha por `gesto_id` mesmo sem a trava (`23505`).
- **Plano de consulta:** `e6-contagens-usam-o-indice` prova o plano com os valores no lugar dos parâmetros (plano custom). O plano genérico foi medido na revisão da Tarefa 1 (N1; sonda com 40 000 linhas em 2 episódios, `analyze`, `plan_cache_mode = force_generic_plan`): a forma da migração (`coalesce` com `infinity` e o uuid máximo) usa `registro_acoes_episodio_criado` com a comparação de linha na condição do índice, sem ordenação, e lê 53 buffers; a forma com `p_antes_em is null or (...)` deixa só `episodio_id` na condição do índice e o resto em `Filter` (692 linhas removidas pelo filtro com cursor, 736 buffers); a contagem genérica usa o índice novo com `episodio_id` e `criado_em`. O plano real no Supabase, com o volume real, não foi medido.
- **Defesa em profundidade sem teste próprio** (revisão da Tarefa 1, N2 e N3): o `order by r.criado_em desc, r.id desc` de `registro_do_episodio` é preso pelo predicado conferido no texto da migração (`e6-contagens-usam-o-indice`); sem ele, `e6-pagina-e-cursor` e `e6-registro-igual-a-rls` ainda passariam, porque o índice já devolve nessa ordem. O filtro `r.event = 'gesto'` do vínculo do gesto não tem teste: só o servidor escreve no tópico de gestos (`enviar_gesto` e `definir_gestos_ligados`; `pode_usar_canal` nega o envio do cliente), e o aviso `gestos_mudaram` não tem `gesto_id`.
- **Janela de deploy:** depois de aplicada a nona migração, o palco da E5 ainda aberto perde só a linha do registro (`permission denied`; o adaptador lança `ErroDoAoVivo`, o palco engole, a ação segue); o app que grava por `registrar_acao` é da Tarefa 4. Até lá, nenhum registro novo é gravado no projeto real se a migração for aplicada antes do deploy da E6 (o guia da Tarefa 8 ordena os passos).
- **Linhas de gesto da E5** ficam com `gesto_id` nulo (não deduplicadas retroativamente); o `check` aceita.
- **Limite N5:** uma `registrar_acao` ou `registro_do_episodio` que esqueça uma conferência passa nas duas checagens estáticas; só os testes de banco a pegam (`e6-funcao-que-libera-tudo-e-pega`).
- **Não aplicada num Supabase real**: o passo de aplicar e a conferência por consulta entram no guia "Registro e checklist (E6)" (Tarefa 8). O tamanho real do registro (D4, F2) só o responsável confere.
- O `criado_em` em texto no cursor dos testes depende do `TimeZone` da sessão (o mesmo na ida e na volta); o app recebe o texto ISO do PostgREST.
