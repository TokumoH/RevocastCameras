# VER-074 — E6, Tarefa 5: o registro de ações na aba Ao vivo (relido pelos eventos do estado no ar) e na aba Episódios (histórico)

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-074 |
| Título | E6, Tarefa 5: componente `RegistroDeAcoes` (lista do registro de um episódio, "Atualizar", "Mostrar mais antigas" pelo cursor da porta, releitura agendada e coalescida pelo par (`comandoId`, `ok`) e pela volta do canal) na aba Ao vivo, abaixo dos Comandos, e na aba Episódios, como histórico sem releitura automática |
| Gravidade | média |
| Tipo | implementação · interface |
| Data | 2026-11-28 (data do commit, em UTC) |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-074-e6-registro-nas-abas.md` |
| Arquivos | `src/app/telas/RegistroDeAcoes.tsx`, `src/app/telas/RegistroDeAcoes.test.tsx`, `src/app/telas/AbaAoVivo.tsx`, `src/app/telas/AbaAoVivo.test.tsx`, `src/app/telas/AbaEpisodios.tsx`, `src/app/telas/AbaEpisodios.test.tsx`, `src/app/telas/Painel.tsx`, `src/app/telas/README.md`, `src/shared/styles/base.css`, `src/shared/styles/README.md`, `docs/verificacoes/README.md`, este registro (12 arquivos) |

## Problema

Depois das Tarefas 1 a 4 da E6 ([VER-070](2026-11-28-070-e6-banco-do-registro.md) a [VER-073](2026-11-28-073-e6-adaptadores-do-registro.md)), o palco grava cada ação pela `rpc('registrar_acao')` e o painel tem a porta `LeitorDoRegistro` com o adaptador `registro_do_episodio` (página `{ entradas, cursor, cheia }`), mas **nenhuma tela lê o registro**:

- o DES-001 §9 pede "registro em tempo real" na aba Ao vivo e o §15 usa o histórico como mitigação do gesto acidental ("histórico no painel"); sem tela, o registro existe só no banco e ninguém o consulta durante ou depois do programa;
- a porta tem três campos que a tela precisa usar certo, ou ela erra de formas silenciosas (revisões da T2 e da T4): tirar o cursor das entradas filtradas faria a página seguinte recuar ou repetir; esconder "Mostrar mais antigas" por "menos de 50 entradas" esconderia as mais antigas quando o leitor estrito descarta uma linha; e pedir a próxima página com `cheia === true` e `cursor === null` repetiria a primeira página em laço;
- a releitura "em tempo real" tem armadilhas próprias (D6): o clipe publica primeiro `pendente` e depois `ok` com o **mesmo** `comandoId` (revisão 1, I4), então a chave "comando novo" perderia todo clipe; uma rajada de ações não pode virar uma rajada de leituras; e a leitura não pode sair dentro do ouvinte do canal (restrição "o ouvinte nunca chama o Supabase dentro do callback").

## Era proposital?

Sim, era o corte do plano. O [PLA-007](../planos/2026-11-28-e6-registro-checklist-e-ajustes.md) põe na Tarefa 5 (linhas 500–528) a tela do registro, com a D5 (leitura paginada, nomes só para `equipe`/`admin`, `TAMANHO_DA_PAGINA = 50`, `MAXIMO_NA_TELA = 500`), a D6 (releitura pelos eventos que já chegam, agendada e coalescida, 200 pares lembrados, "Mostrar mais antigas" pelo cursor guardado; histórico sem releitura na aba Episódios) e a D15 (`aoResponder`: cada leitura com sucesso renova o frescor do projeto, ligado ao `useAoVivo` na Tarefa 6). Os encaminhamentos das revisões anteriores entraram aqui: o cursor da porta guardado à parte das entradas e o botão escondido só com `cheia === false` (revisão da T2, I1, e da T4); nada de pedir a próxima página com `cheia === true` e `cursor === null` (revisão da T4); o corte em 500 também no "fim" (revisão da T2, N3); a chave pelo par (`comandoId`, `ok`) (revisão 1, I4); "aviso no ar" no lugar de "próximo aviso" (revisão 1, N9).

## Solução

1. **`RegistroDeAcoes.tsx` (novo):** `TEXTO_DO_REGISTRO` (as frases do plano, mais `noMaximo` e `semCursor`), `ESPERA_DO_REGISTRO_MS = 1500`, `RELEITURA_DO_REGISTRO_MS = 1500`, `ROTULO_DA_ACAO_NO_REGISTRO`, `horaDoRegistro`, `descricaoDaAcao` e o componente. Uma instância por episódio (`key={episodioId}`): trocar o episódio descarta lista, cursor, pares vistos e a leitura em voo.
2. **Lista:** `<ol>` com uma linha por ação: hora local `HH:MM:SS` num `<time dateTime>`, "toque" ou "gesto", emoji e ação com o alvo ("cena: Close", "som: 👏 aplauso", "aviso no ar: <título>"), autor (o nome que a função devolveu, ou "membro"/"aparelho" quando ela devolve nulo, o caso da apresentadora) e a pílula `TESTE`. Tudo entra como texto do React; nada vira HTML. `aria-live="polite"` só com `aoVivo`.
3. **Páginas:** `cursor` e `cheia` vêm da porta e ficam guardados à parte das entradas. "Mostrar mais antigas" aparece só com `cheia`; fica desativado com frase fixa quando `cursor === null` (não pede: repetiria a primeira página) ou quando a tela já tem `MAXIMO_NA_TELA` (decisão do controlador, abaixo). A página do "fim" que chega depois de a lista recomeçar é descartada (o cursor dela não vale mais).
4. **Releitura (D6):** pela abertura, pelo par (`comandoId`, `ok`) ainda não visto (os 200 últimos pares de qualquer resultado são lembrados; só o `ok` relê), pelo canal que volta a `conectado`; nada disso com `aoVivo: false`. Toda leitura automática passa por `agendar` (padrão `setTimeout`, nunca dentro da mudança de prop), espera `ESPERA_DO_REGISTRO_MS` depois do `ok`, sai no máximo uma a cada `RELEITURA_DO_REGISTRO_MS` e uma por vez (um pedido durante a leitura em voo, ou que precisaria sair depois da agendada, fica `pendente` e sai ao fim dela). "Atualizar" lê na hora (desativado durante a leitura).
5. **Topo relido:** junta no topo sem repetir `id` (`juntarEntradas`, que corta em 500 também no fim). Se a página relida vem **cheia e sem nenhuma entrada já vista** (mais de 50 ações desde a última leitura, por exemplo depois de uma queda longa do canal), pode haver linhas não lidas entre ela e a lista: a lista **recomeça** nela, com o cursor e o `cheia` dela.
6. **`aoResponder`** a cada leitura com sucesso (topo ou fim); a falha não chama. Falha → frase fixa (`negado` → "Sem permissão…"; o resto → "Não foi possível ler o registro."), em `role="status"` (não `alert`: o painel já tem a região de aviso dele, D11), sem apagar a lista.
7. **Aba Ao vivo:** prop nova `registro: LeitorDoRegistro`; com episódio ativo, o `RegistroDeAcoes` abaixo dos Comandos com `aoVivo`, `ultimo={av.estadoNoAr?.ultimo ?? null}` e `canal={av.canal}`. O `aoResponder` fica para a Tarefa 6 (o `useAoVivo` ainda não tem `marcarResposta`).
8. **Aba Episódios:** prop nova `registro`; "Registro" em cada linha (`aria-pressed`; o segundo toque fecha) abre abaixo da lista o componente daquele episódio com `aoVivo: false`, título `h3`, o título do episódio e "Fechar registro"; um episódio que some da lista fecha o registro.
9. **Correção da revisão (rodada 1):** os quatro botões do registro ("Atualizar", "Mostrar mais antigas", "Registro", "Fechar registro") ganham o modificador `botao--registro` (`min-height: 44px`, só neles; N1); a nova tentativa de "Mostrar mais antigas" tira a falha anterior, para haver um `role="status"` por vez (N4); "Fechar registro" devolve o foco ao "Registro" da linha (N7).
10. **`Painel.tsx`** passa `aoVivo.registro` às duas abas. **`base.css`** ganha o bloco `.registro*` no fim (linha em cartão que quebra por dentro a 320 px, hora com algarismos tabulares, `TESTE` em pílula com `--ink` sobre `--pink-soft`).

**Decisão para o responsável (revisão da T2, N3; decisão do controlador):** aos `MAXIMO_NA_TELA = 500` linhas, "Mostrar mais antigas" fica **desativado** com a frase fixa "A tela mostra as 500 ações mais recentes; as mais antigas continuam guardadas no banco." O cursor continua guardado, mas não é usado. A letra da D6 dizia que o botão continua pedindo pelo cursor e que as mais antigas saem da tela; com o corte em 500 também no "fim", isso faria cada clique **descartar a página que acabou de chegar** (a lista já tem as 500 mais novas), um botão que não faz nada visível. A alternativa de mostrar uma janela que desliza (sair as mais novas) fica para o responsável decidir, se o ensaio pedir.

## Por que esta solução

- **Componentes / GRASP:** um componente só, usado pelas duas abas, que fala só com a porta `LeitorDoRegistro` (o adaptador é a fabricação pura da infraestrutura, VER-073) e com as regras puras do domínio (`juntarEntradas`, `MAXIMO_NA_TELA`); a tela não conhece o Supabase. A aba Ao vivo só passa o que o `useAoVivo` já tem (`estadoNoAr.ultimo`, `canal`); nenhum hook novo.
- **Segurança:** nomes, rótulos e títulos vêm do banco e entram só como texto (`nome-com-html-literal`); os nomes aparecem só quando a função os devolve (D5: `equipe`/`admin`; a apresentadora recebe nulo e vê "membro"/"aparelho").
- **Otimização:** nenhuma consulta periódica do registro (a D5 a descarta; os eventos do estado no ar bastam); no máximo uma leitura a cada 1,5 s, uma por vez, mesmo com rajadas; no máximo 500 linhas no DOM; a página antiga e a resposta de outro episódio são descartadas.
- **Correção:** o cursor e o `cheia` da porta (nunca as entradas filtradas) resolvem as armadilhas das revisões da T2 e da T4; a chave pelo par resolve o clipe; o "recomeço" resolve a lacuna depois de uma queda longa.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Cursor tirado da última entrada (`cursorDepois`) | uma linha descartada pelo leitor estrito no fim da página faz o cursor recuar e a página seguinte repetir linhas (revisão da T2, I1) |
| Esconder "mais antigas" com menos de 50 entradas | uma linha descartada esconderia as mais antigas para sempre; o `cheia` da porta conta as linhas cruas |
| Pedir a próxima página com `cheia` e cursor nulo | `p_antes_*` nulos = primeira página de novo: laço (revisão da T4) |
| Chave da releitura só pelo `comandoId` | o clipe chega `pendente` e depois `ok` com o mesmo id; o `ok` seria descartado (revisão 1, I4; sabotagem s03) |
| Reler a cada estado no ar | `pendente`, `recusado` e `falhou` não gravam; cada republicação do estado faria uma leitura (sabotagem s02) |
| Adiar a agendada a cada ação nova ("a mais nova vence" por adiamento) | uma ação por segundo adiaria a leitura para sempre; aqui o pedido mais novo vira `pendente` e sai no fim da janela |
| Realtime `postgres_changes` em `registro_acoes` | publicação e política novas no Realtime; descartado na D5 |
| Ler dentro do efeito da mudança de prop | viola a restrição dos ouvintes; nos testes, a leitura sairia síncrona (sabotagem s05) |
| Juntar sempre no topo, mesmo sem sobreposição | depois de mais de 50 ações sem leitura, ficaria um buraco invisível entre a página nova e a lista (sabotagem s18) |
| Mensagem de falha em `role="alert"` | a releitura em segundo plano interromperia o leitor de tela no meio do programa; o painel já tem a região de aviso dele (D11) |
| Manter "mais antigas" ativo aos 500 (letra da D6) | com o corte em 500 também no fim, cada clique jogaria fora a página recebida (decisão do controlador; ver Solução) |
| Mostrar o emoji do gesto na linha | a linha do registro não guarda o gesto (D2: só ids, ação, origem, modo e hora); deduzir do mapa atual mentiria se o mapa mudou. A linha diz "gesto" (ver Riscos) |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/app/telas/RegistroDeAcoes.tsx`](../../src/app/telas/RegistroDeAcoes.tsx#L1-L335) | 1–335 | Novo: `TEXTO_DO_REGISTRO` (L10), `ESPERA_DO_REGISTRO_MS` (L30), `RELEITURA_DO_REGISTRO_MS` (L33), `ROTULO_DA_ACAO_NO_REGISTRO` (L39), `RegistroDeAcoes` com `key` (L77), `aplicarTopo` com o recomeço (L97), `horaDoRegistro` (L122), `descricaoDaAcao` (L128), `RegistroDoEpisodio` (L140): `lerTopo` (L162), `pedirReleitura` (L198), efeito do par (L227), efeito do canal (L238), `maisAntigas` (L249; desde a correção da revisão, tira a falha anterior ao começar, N4), lista (L295); `botao--registro` nos dois botões |
| [`src/app/telas/RegistroDeAcoes.test.tsx`](../../src/app/telas/RegistroDeAcoes.test.tsx#L1-L613) | 1–613 | Novo: 26 testes (ver Verificação) |
| [`src/app/telas/AbaAoVivo.tsx`](../../src/app/telas/AbaAoVivo.tsx#L942-L943) | 11, 25, 489, 507–508, 942–943 | `LeitorDoRegistro` no import, import do componente, prop `registro` e o `RegistroDeAcoes` do episódio ativo abaixo dos Comandos |
| [`src/app/telas/AbaAoVivo.test.tsx`](../../src/app/telas/AbaAoVivo.test.tsx#L1844-L1900) | 9–10, 19, 35, 131–139, 670, 677, 1844–1900 | imports; `propsDoAoVivo` e `montarEpisodio` com `registro` (o leitor falso por padrão); bloco `registro de ações` com `registro-na-aba` |
| [`src/app/telas/AbaEpisodios.tsx`](../../src/app/telas/AbaEpisodios.tsx#L663-L701) | 4, 12, 128, 135–136, 150–151, 608–609, 663–676, 684–701 | `LeitorDoRegistro` no import, import do componente, prop `registro`, estado `registroDe`, "Registro" em cada linha (com `refDoBotao` e `botao--registro`), o histórico abaixo da lista com "Fechar registro", que devolve o foco ao "Registro" da linha (N7) |
| [`src/app/telas/AbaEpisodios.test.tsx`](../../src/app/telas/AbaEpisodios.test.tsx#L722-L768) | 7–10, 54–58, 71, 649–657, 722–768 | imports; `abrir` e o render de `falha ao carregar` com `registro`; bloco com `registro-do-episodio` |
| [`src/app/telas/Painel.tsx`](../../src/app/telas/Painel.tsx#L111) | 111, 134 | `registro={aoVivo.registro}` para a aba Episódios (mesma linha) e a aba Ao vivo |
| [`src/shared/styles/base.css`](../../src/shared/styles/base.css#L585-L604) | 585–604 | bloco `.registro*`, `.registro-do-episodio*` e `.botao--registro` (`min-height: 44px`, N1) |
| [`src/app/telas/README.md`](../../src/app/telas/README.md) | 14, 22, 34, 39, 40, 70–75, 132 | arquivos, origem, as duas abas, testes, linhas novas em "Onde" e contagem em "Verificação" |
| [`src/shared/styles/README.md`](../../src/shared/styles/README.md) | 27, 46, 71 | organização, "Onde" e a medida a 320 px |
| [`docs/verificacoes/README.md`](README.md) | 14, 127 | campo "Arquivos" e a linha do VER-074 |

**Âncoras antigas (nenhum arquivo encolheu; `grep -rn "<arquivo>#L" docs`):** `AbaAoVivo.tsx` 1260 → 1266 linhas (a L11 muda no lugar; +1 depois da L24, +1 depois da L487, +2 depois da L504, +2 depois da L937): as âncoras do VER-042 ao VER-067 acima da L24 não mudam, as entre L25 e L487 andam 1, entre L488 e L504 andam 2, entre L505 e L937 andam 4 e depois da L937 andam 6 (por exemplo a L1221 do VER-064 agora é a L1227). `AbaEpisodios.tsx` 859 → 896 (+1 depois da L11, +1 depois da L126, +2 depois da L132, +2 depois da L145, +2 depois da L601, +11 nas L655–657, +18 depois da L664): as âncoras L13 e L24 (VER-030, VER-043) andam 1 e a L372 (VER-046) anda 6. `Painel.tsx` 158 → 159 (+1 depois da L133; as âncoras até a L121 não mudam). `base.css` 584 → 604, só no fim. `AbaAoVivo.test.tsx` 1834 → 1900 (+9 até a L139: as âncoras L563, L906, L989, L1109, L1172, L1521, L1547, L1721 e L1753 andam 9). `AbaEpisodios.test.tsx` 707 → 768 (+6 até a L58, +8 na L649): as âncoras L225 e L229 (VER-030, VER-031) andam 6. `src/app/telas/README.md` 151 → 153 (+2 depois da L71: a L72 do VER-067 agora é a L74 e a L151 dos VER-072 e VER-073 agora é a L153; as L18 e L62 não mudam). `src/shared/styles/README.md` 82 → 83 (+1 depois da L70; nenhuma âncora). `docs/verificacoes/README.md` cresce 1 linha depois da L126 (nenhuma âncora depois dela).

## Lógica

```mermaid
flowchart TD
    A[abre / troca de episódio] -->|key nova| P0[pedirReleitura 0]
    U["estado no ar: ultimo (comandoId, resultado)"] --> V{aoVivo e par não visto?}
    V -- não --> X[nada]
    V -- sim --> W[lembra o par; 200 últimos]
    W --> OK{resultado = ok?}
    OK -- não --> X
    OK -- sim --> P1[pedirReleitura 1500]
    C[canal volta a conectado] -->|aoVivo| P0b[pedirReleitura 0]
    P0 & P1 & P0b --> Q{já há uma agendada?}
    Q -- sim --> PEND[se precisa sair depois dela: pendente]
    Q -- não --> AG["agendar(lerTopo, max(espera, última + 1500 − agora))"]
    AG --> L{leitura em voo?}
    L -- sim --> PEND
    L -- não --> R["pagina(episódio, null)"]
    R -- ok --> T[aplicarTopo: junta no topo ou recomeça; aoResponder]
    R -- falha --> F[frase fixa em status]
    T & F --> FIM{pendente?}
    FIM -- sim --> P2[pedirReleitura 0]
```

| Passo | Antes | Depois |
|---|---|---|
| Registro na aba Ao vivo | não aparecia | abaixo dos Comandos, com o episódio ativo, relido pelos eventos do estado no ar |
| Histórico na aba Episódios | não havia | "Registro" em cada linha, sem releitura automática |
| Clipe (`pendente` → `ok`, mesmo id) | — | uma releitura, no `ok` |
| Cinco ações em 1 s | — | duas leituras: aos 1500 ms da primeira ação e no fim da janela seguinte |
| "Mostrar mais antigas" | — | pelo cursor da porta; some com `cheia: false`; desativado com cursor nulo ou aos 500 |
| Página relida cheia sem sobreposição | — | a lista recomeça nela (cursor e `cheia` dela) |

## Exemplo

- **Clipe pelo toque:** o estado chega com `{ comandoId: C1, resultado: 'pendente' }` (nenhuma leitura em 5 s) e depois `{ C1, 'ok' }`: exatamente uma leitura 1500 ms depois, nenhuma outra em mais 5 s (`releitura-do-clipe`). Com a chave só pelo `comandoId` (s03), o `ok` é descartado: 1 leitura em vez de 2.
- **Rajada:** ações em 0, 250, 500, 750 e 1000 ms → leituras aos 1500 ms e aos 3000 ms, e nenhuma até 13 s; a lista mostra a resposta da segunda (6 linhas, a mais nova primeiro) (`uma-releitura-por-vez`). Sem coalescer (s04): 5 leituras.
- **Páginas:** primeira página com 30 entradas lidas (`cheia`, 20 linhas descartadas), mais 10 páginas de 50: 30 + 500 = 530 → 500 no DOM, a mais antiga na tela é a 501ª mais nova, botão desativado com a frase, 11 chamadas; uma releitura do topo com 49 novas mantém 500 (`maximo-na-tela`). Sem o corte (s06): 530.
- **Hora local:** `2026-11-28T19:00:03.000+00:00` no fuso de São Paulo aparece `16:00:03` (`mostra-as-entradas`); em UTC (s19) apareceria `19:00:03`.
- **320 px:** a linha com o título de aviso longo, o nome de cena sem espaços e o rótulo longo ocupa 352 px de altura dentro de 203 px de largura, e a página não rola na horizontal (claro e escuro).

## Verificação

TDD: os testes do `RegistroDeAcoes.test.tsx` rodaram primeiro sem o componente (arquivo inexistente: o arquivo de teste falha), o `registro-na-aba` falhou sem a aba ligada ("a condição não chegou") e o `registro-do-episodio` falhou sem o botão ("Unable to find … 'Registro'"); depois passaram.

**Testes novos (26):** `RegistroDeAcoes.test.tsx` (24): `mostra-as-entradas` (hora local no fuso de São Paulo, conferida também pelo `Intl`; toque/gesto; "cena: Close", "aviso no ar: …" e nunca "próximo aviso", "som: 👏 aplauso"; `TESTE` em `.registro__teste`; `<ol>` com `aria-live` só na aba Ao vivo), `nome-com-html-literal` (nome, rótulo e título `<img src=x onerror=alert(1)>` como texto; nenhum `img`), `apresentadora-sem-nome`, `vazio`, `falhou` ("Atualizar" tenta de novo), `estilos-do-registro`, `negado`, `mais-antigas` (o cursor da porta, diferente do da última entrada; junta no fim; some com `cheia: false`), `cheia-sem-cursor`, `maximo-na-tela`, `releitura-junta-no-topo-sem-duplicar`, `releitura-com-lacuna-recomeca`, `mais-antigas-descartada-quando-a-lista-recomeca`, `releitura-so-com-acao-nova`, `releitura-do-clipe`, `uma-releitura-por-vez`, `uma-releitura-em-voo`, `releitura-fora-do-ouvinte` (agendador espião: a mudança de prop só agenda, com 0 e 1500 ms), `canal-volta-rele`, `sem-releitura-no-historico`, `troca-de-episodio` (a resposta do episódio antigo, que chega depois, é descartada), `strict-mode`, `desmonta-limpo`, `responder-a-cada-leitura`; `AbaAoVivo.test.tsx`: `registro-na-aba` (abaixo dos Comandos com o episódio ativo; o estado no ar com `ok` pelo `:estado` do episódio relê só depois de `ESPERA_DO_REGISTRO_MS`; troca de episódio → lista nova); `AbaEpisodios.test.tsx`: `registro-do-episodio`. As esperas são por condição (VER-068): um ajudante que dá uma volta de promessas por vez até a condição, com teto, nunca um número fixo de voltas.

**Sabotagens (27/27 pegas na entrega; 31/31 depois da revisão, ver abaixo)** numa cópia (`sdd-e6/t5/copia`, `node_modules` por link), uma por vez, `npx vitest run --no-cache --no-fsModuleCache <testes>`, script `sdd-e6/t5/sabota.py`. A tabela é a da segunda e da terceira rodadas (iguais teste a teste), a terceira sobre o conteúdo final numa cópia renovada (`sab-3.jsonl`); `sha256sum` de `src/`, `supabase/` e `vite.config.ts` da cópia igual antes e depois, e `diff -rq` da cópia contra o repositório igual ao fim:

| # | Sabotagem | Testes que caem |
|---|---|---|
| s01 | nome por `dangerouslySetInnerHTML` (brief) | `nome-com-html-literal` |
| s02 | releitura em todo estado (brief) | `releitura-so-com-acao-nova`, `releitura-do-clipe` |
| s03 | chave só pelo `comandoId` (brief) | `releitura-do-clipe` |
| s04 | sem coalescer (brief) | `uma-releitura-por-vez`, `uma-releitura-em-voo`, `strict-mode` |
| s05 | ler dentro do efeito sem agendar (brief) | `releitura-so-com-acao-nova`, `uma-releitura-por-vez`, `releitura-fora-do-ouvinte`, `desmonta-limpo` |
| s06 | sem corte em `juntarEntradas` (brief) | `maximo-na-tela` |
| s07 | cursor da última entrada | `mais-antigas`, `cheia-sem-cursor` |
| s08 | pede com `cheia` e cursor nulo | `cheia-sem-cursor` |
| s09 | botão pelas entradas, não pelo `cheia` | `mais-antigas` |
| s10 | botão ativo aos 500 | `maximo-na-tela` |
| s11 | `aoResponder` também na falha | `responder-a-cada-leitura` |
| s12 | sem `key` por episódio | `troca-de-episodio` |
| s13 | `aria-live` também no histórico | `mostra-as-entradas` |
| s14 | canal relê em qualquer mudança | `canal-volta-rele` |
| s15 | `proximo_aviso` como "próximo aviso" | `mostra-as-entradas`, `nome-com-html-literal` |
| s16 | nome nulo vira vazio | `apresentadora-sem-nome` |
| s17 | releitura automática no histórico | `sem-releitura-no-historico` |
| s18 | junta no topo sem recomeçar | `releitura-com-lacuna-recomeca`, `mais-antigas-descartada-quando-a-lista-recomeca` |
| s19 | hora em UTC | `mostra-as-entradas` |
| s20 | aba Ao vivo sem o registro | `registro-na-aba` |
| s21 | aba Ao vivo sem o `ultimo` | `registro-na-aba` |
| s22 | aba Episódios com `aoVivo` | `registro-do-episodio` |
| s23 | aba Episódios sem o id do episódio clicado | `registro-do-episodio` |
| s24 | releitura sem a espera de 1500 ms | `registro-na-aba`, `releitura-so-com-acao-nova`, `uma-releitura-por-vez`, `strict-mode` |
| s25 | qualquer `ErroDoAoVivo` como `negado` | `falhou`, `responder-a-cada-leitura` |
| s26 | página do fim sem descartar o recomeço | `mais-antigas-descartada-quando-a-lista-recomeca` |
| s27 | desmontar sem cancelar a agendada | `desmonta-limpo` |

Na primeira rodada, s26 e s27 não derrubavam nada (achados): entraram `mais-antigas-descartada-quando-a-lista-recomeca` e `desmonta-limpo`, e as duas passaram a cair. A s27 sem o teste novo era coberta pela guarda `vivo` (a leitura atrasada não aplica), mas deixava um `setTimeout` pendente.

**Medida a 320 px:** Chrome for Testing 153 sem interface, um `iframe` de 320 px (305 px úteis) com `tokens.css` e `base.css` reais e a marcação **gerada pelo próprio componente** num teste temporário da cópia (50 linhas; título de aviso longo, nome de cena sem espaços, rótulo e nome longos, `TESTE`, nome nulo), `--blink-settings=preferredColorScheme=1` e `=0`: em claro e escuro, `scrollWidth` = `clientWidth` = 305, nenhum elemento além da borda, a linha mais alta com 352 px dentro de 203 px de largura, hora com `tabular-nums`; fundo e texto `rgb(255, 250, 244)`/`rgb(27, 27, 34)` no claro e `rgb(27, 27, 34)`/`rgb(255, 250, 244)` no escuro; `TESTE` `rgb(27, 27, 34)` sobre `rgb(255, 214, 227)` (13,0:1) no claro e `rgb(255, 250, 244)` sobre `rgb(90, 32, 54)` (11,9:1) no escuro; o cinza de origem e autor dá 5,6:1 no claro e 7,3:1 no escuro; capturas conferidas a olho.

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V1 | revisão do diff linha a linha contra o brief, a D5, a D6, a D15 e os encaminhamentos das revisões da T2 e da T4, e a primeira rodada de sabotagens (casos que nenhum teste pegava: StrictMode, desmontagem com uma agendada, página do fim depois do recomeço) | leitura do `git diff` e dos testes; `sabota.py` na cópia | 3 achados: o StrictMode não tinha teste (entrou `strict-mode`, que passa: uma leitura de abertura e a ação já no ar ainda relê) e as sabotagens s26 e s27 sem teste (entraram os dois testes acima). Código de produção sem mudança por esses achados |
| V2 | outra abordagem: suíte inteira, typecheck, sabotagens na cópia renovada e medida no navegador | `npm test`; `npm run typecheck`; `sabota.py` (27, segunda rodada); Chrome a 320 px | suíte: 82 arquivos, 3446 testes, 0 falhas; sabotagens 27/27; 320 px sem rolagem horizontal; **achado:** o `typecheck` recusou o `process.env.TZ` do `mostra-as-entradas` (TS2591: o tsconfig não carrega os tipos do Node). Correção no teste: o ambiente pelo `globalThis`, como no `vite.config.ts`. Mudança de teste: as verificações recomeçaram |
| V3 | depois da correção: sabotagens de novo e os testes das telas | `sabota.py` (27, terceira rodada, cópia renovada); `npx vitest run src/app/telas`; `npm run typecheck` | 27/27, os mesmos testes da rodada 2; 14 arquivos, 498 testes; typecheck 0 erros |
| V4 | outra abordagem: o `npm run check` inteiro sobre o conteúdo final (typecheck, suíte inteira, documentação, segredos, grants, Data API, dependências) | `npm run check` | 0 erros |

Nits corrigidos (não zeram a contagem): o comentário do CSS dizia "rosa claro nos dois modos" (no escuro o `--pink-soft` é rosa escuro): corrigido para "`--ink` sobre `--pink-soft`, que trocam juntos"; reconferido por `estilos-do-registro`.

**Revisão independente, rodada 1** (relatório `sdd-e6/rev-t5/relatorio.txt`; sondas P1–P8 e sabotagens R1–R3 numa cópia própria): spec ✅ e qualidade aprovada, 0 críticos, 0 importantes de produção, **1 importante de teste (I1)** e 7 nits (N1–N7). As sondas confirmaram: o `ok` com leitura em voo relê exatamente 1500 ms depois (P1), 20 erros + `ok` + reconexão dão 2 leituras em 60 s (P2), StrictMode com leitura em voo (P3), "Atualizar" durante a espera (P4), abertura com o canal `conectando` → `conectado` dá 2 leituras (P5, ver Riscos), falha em "mais antigas" mantém a lista e repete o mesmo cursor (P6), topo relido com "mais antigas" em voo sem `id` repetido (P7) e nenhum elemento injetado por nome, rótulo ou emoji (P8). R1 e R2 caíram; **R3 (reler sozinho depois de cada erro) não derrubava nenhum teste**.

**Correção da rodada 1** (teste e três nits; código de produção tocado em N1, N4 e N7, então as verificações recomeçaram):

| Achado | Correção | Prova |
|---|---|---|
| I1 | teste `falha-nao-rele-sozinha`: com erro no histórico, na abertura da aba Ao vivo, no `ok` e na reconexão, cada evento lê uma vez e, avançando 10 s pelo relógio falso, as chamadas ficam em 1, 2 e 3 | a R3 entrou na cópia como s28 e passou a cair (`falha-nao-rele-sozinha`) |
| N1 | modificador `.botao--registro { min-height: 44px; }` só nos quatro botões do registro | `estilos-do-registro` e `registro-do-episodio` conferem a regra e a classe (s31 tira a altura e cai); Chrome 153 a 320 px de novo, claro e escuro: `scrollWidth` = `clientWidth` = 305, 0 elementos fora, os dois botões do componente com 44 px |
| N4 | `setFalha(null)` ao começar a nova tentativa de "mais antigas" | `mais-antigas-uma-frase-por-vez`: com a falha na tela, um `status`; em voo, só "Carregando…"; no sucesso, nenhum (s29 cai) |
| N7 | "Fechar registro" põe o foco pendente no `registro:<id>` (`refDoBotao`, o mecanismo das outras ações da aba) | `registro-do-episodio` confere o `document.activeElement` (s30 cai) |
| N2, N3, N5, N6 | só documentação | Riscos |

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| V5 | sabotagens de novo, numa cópia renovada com o conteúdo corrigido (27 anteriores + s28 R3, s29 N4, s30 N7, s31 N1) | `sabota.py` (`sab-4.jsonl`) | 31/31 pegas; `sha256sum` da cópia igual antes e depois; `diff -rq` igual |
| V6 | outra abordagem: testes das telas, typecheck e o `npm run check` inteiro sobre o conteúdo final | `npx vitest run src/app/telas`; `npm run check` | 14 arquivos, 500 testes; `npm run check` 0 erros |

## Riscos

- **O emoji do gesto não aparece:** a linha do registro não guarda qual gesto disparou a ação (D2), então a origem aparece como "gesto", sem o emoji que o brief cita ("emoji do gesto ou 'toque'"). Mostrar o emoji exigiria uma coluna nova (`gesto`) em `registro_acoes` e em `registro_do_episodio`: item próprio, se o responsável quiser.
- **Decisão do responsável:** aos 500 linhas, "Mostrar mais antigas" fica desativado (ver Solução); as mais antigas só pelo banco (a consulta do guia da Tarefa 8) ou por uma janela deslizante, se for decidida.
- **Uma leitura a mais na abertura:** ao abrir a aba Ao vivo com um estado no ar cujo `ultimo` já é `ok` (o palco republica o estado quando um membro entra), o par ainda não foi visto e o componente relê 1,5 s depois da leitura de abertura. Uma `rpc` a mais por abertura; inofensivo.
- **`av.canal` é o pior dos três canais** (`estudio`, `:controle`, `:estado`; revisão, N3): a volta de qualquer um a `conectado` relê, não só a do `:estado`. Isso vale também **na abertura da aba e na troca de episódio**: o `:controle` novo nasce em `conectando`, e a passagem para `conectado` dá uma leitura a mais logo depois da de abertura (sonda P5: 2 leituras). Coalescida e inofensiva.
- **`aria-live` na lista inteira (revisão, N2):** na aba Ao vivo, as 50 linhas de uma página de "Mostrar mais antigas" e as 50 de um recomeço também são anunciadas pelo leitor de tela. Sugestão futura: uma região de status própria ("N ações novas") e a lista sem `aria-live`. Não verificado com leitor de tela real.
- **`negado` não chama `reavaliar()`:** a interface do componente não tem `reavaliar`; na aba Ao vivo, a perda de acesso já é tratada pelo `useAoVivo` e pelo canal; na aba Episódios, pela própria aba nas leituras dela.
- **`aoResponder` não está ligado:** a aba Ao vivo ainda não passa `aoResponder` (o `useAoVivo` ganha `marcarResposta` na Tarefa 6, D15); o teste `responder-a-cada-leitura` prova só o componente.
- **Não verificado com o app montado no navegador nem com o banco real:** os testes usam o leitor falso e o Realtime falso; a medida de 320 px usou a marcação do componente com as folhas reais, fora do app. A conferência com o app e o banco é da Tarefa 8 da E6.
- **`registro-do-episodio` não prova por tempo a ausência de releitura (revisão, N5):** a aba Episódios passa `aoVivo={false}` fixo, e o `sem-releitura-no-historico` do componente prova que, assim, nada relê; o teste da aba não avança o relógio.
- **Nome do registro (revisão, N6):** o brief previa `docs/verificacoes/AAAA-MM-DD-074-e6-registro-no-painel.md`; o arquivo é `2026-11-28-074-e6-registro-nas-abas.md` (decisão do controlador), e o README desta pasta e o pacote da revisão apontam para ele.
