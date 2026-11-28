# VER-068 — Teste estável: `obsWebsocket.test.ts` espera o `Identify` pela condição, e não por 5 voltas do laço

## Cabeçalho

| Campo | Valor |
|---|---|
| Id | VER-068 |
| Título | `obsWebsocket.test.ts > autenticacao` deixa de oscilar sob carga: a espera fixa de 5 `setTimeout(0)` depois do `Hello` vira espera pela condição (o `Identify` saiu), nos 8 pontos do arquivo que a usavam |
| Gravidade | média |
| Tipo | correção · teste instável |
| Data | 2026-11-28 |
| Usuário responsável | TokumoH |
| Status de implementação | implementado |
| Commits | commit que introduz este arquivo — `git log --diff-filter=A --format=%h -- docs/verificacoes/2026-11-28-068-obs-websocket-teste-instavel.md` |
| Arquivos | `src/shared/infra/obsWebsocket.test.ts`, `src/shared/infra/README.md`, `docs/verificacoes/README.md`, este registro (4 arquivos) |

## Problema

1. O teste `autenticacao` de [`obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L77-L95) ([VER-039](2026-11-27-039-e3-integracao-obs-e-palco.md)) falhou duas vezes no `npm run check` completo: na Tarefa 6 da E4 ([VER-054](2026-11-28-054-e4-aba-ao-vivo-video.md), linha 89 de então) e na Tarefa 6 da E5 (pendência N2 do [VER-067](2026-11-28-067-e5-correcoes-da-revisao-final.md)). Nas duas, passou ao rodar de novo; sozinho, passava sempre.
2. A falha é sempre a mesma: `expected [] to deeply equal [ { op: 1, … } ]` (linha 81 de então) ou `quadros()[0]` indefinido (linha 89 de então). Ou seja, quando o teste conferia, o `Identify` (op 1) ainda não tinha sido enviado.
3. Causa raiz: depois do `Hello`, o teste esperava um número fixo de voltas do laço de eventos (`esperar()`: 5 × `setTimeout(0)`). Com senha, o adaptador só manda o `Identify` depois de **dois** `crypto.subtle.digest` encadeados ([`obsWebsocket.ts`, linhas 30–33 e 160–168](../../src/shared/infra/obsWebsocket.ts#L160-L168)). No Node, o `digest` roda no pool de threads do libuv e volta ao laço por um aviso assíncrono; quantas voltas isso leva depende de o sistema operacional agendar a thread do pool. Com 4 CPUs e a suíte inteira (76–78 arquivos em processos `forks`), a primeira chamada do processo (pool ainda frio) passava de 5 voltas.
4. Efeito: um `npm run check` vermelho sem defeito no produto, o que obriga a repetir a execução e enfraquece a regra "`npm run check` com 0 erros sobre o conteúdo do commit". Efeito escondido: o mesmo atraso fazia o `senha-nunca-sai` passar **sem conferir nada** (com o `Identify` atrasado, não havia quadro com o hash para inspecionar; ver Verificação, V3).

## Era proposital?

Não. O `esperar()` entrou com o arquivo, no commit `acf85be` (E3, Tarefa 5, [VER-039](2026-11-27-039-e3-integracao-obs-e-palco.md)), e é o único commit que tocou o teste e o adaptador (`git log -- src/shared/infra/obsWebsocket.test.ts src/shared/infra/obsWebsocket.ts`). Nem o código nem o VER-039 dizem por que 5 voltas; o número foi um palpite que bastava numa máquina ociosa. O [VER-054](2026-11-28-054-e4-aba-ao-vivo-video.md#L194) já apontava a hipótese ("espera fixa de microtarefas contra o `crypto.subtle`") e deixou a correção para item próprio, confirmado como pendência no VER-064, no VER-065 e no VER-067.

O assíncrono do adaptador é proposital e correto: a WebCrypto (`crypto.subtle`) só tem `digest` assíncrono, e a decisão D10 do VER-039 é usar a API nativa, sem biblioteca. O defeito é do teste.

## Solução

Trocar o `esperar()` por `esperarIdentify(s)` ([linhas 52–57](../../src/shared/infra/obsWebsocket.test.ts#L52-L57)): `vi.waitFor(() => expect(s.enviados).toHaveLength(1), { timeout: 4000, interval: 1 })`. O teste espera **o fato** que vai conferir em seguida (o `Identify` saiu), não um número de voltas. Os 8 pontos que chamavam `esperar()` passam a chamar `esperarIdentify` com o socket certo. Nenhuma asserção mudou; o adaptador não mudou.

## Por que esta solução

- **Ataca a causa:** a hipótese de tempo fixo some; a espera termina assim que o quadro existe (1 a 2 voltas numa máquina ociosa) e aguenta atrasos de até 4 s.
- **Não afrouxa nada:** a asserção seguinte continua exata (o quadro completo com o hash de `node:crypto` e o vetor do `protocol.md`). Se o `Identify` nunca sair, o teste falha em 4 s com a asserção `toHaveLength(1)`, abaixo dos 5 s do tempo-limite do Vitest (sabotagem S3).
- **Fecha o caminho vazio do `senha-nunca-sai`:** agora ele sempre inspeciona um `Identify` com o hash, em vez de passar quando o quadro ainda não existia.
- **Reuso:** um só ajudante no arquivo, usado nos 8 pontos; `vi.waitFor` é do próprio Vitest 5.1.0 (sem dependência nova). Mesmo padrão de espera por condição do [VER-045](2026-11-27-045-teste-estavel-aba-biblioteca.md).
- Arquitetura: só teste; o adaptador (fabricação pura da infraestrutura) fica como está.

## Por que não outras soluções

| Opção | Motivo de descarte |
|---|---|
| Aumentar as voltas (10, 50, 100 `setTimeout(0)`) | Continua palpite de tempo; só diminui a taxa. Sob carga maior ou em CI mais lenta, volta a falhar |
| Trocar o `crypto.subtle` por um hash síncrono no adaptador | Muda código de produção para agradar o teste; a WebCrypto do navegador não tem `digest` síncrono, e a D10 decidiu não ter biblioteca |
| Injetar um `digest` falso no adaptador para o teste | O teste deixaria de provar o hash real da WebCrypto contra o vetor do protocolo; enfraquece a prova da autenticação |
| `vi.useFakeTimers()` e avançar o relógio | O `digest` não depende de temporizador; relógio falso não faz a thread do pool terminar |
| `retry` no teste ou na configuração do Vitest | Esconde a instabilidade em vez de corrigir; proibido pelo pedido (não afrouxar) |
| Laço próprio `while (enviados.length === 0) await setTimeout(0)` sem limite | Sem o limite, uma sabotagem que nunca envia vira estouro do tempo-limite do teste, com mensagem pior que a asserção do `vi.waitFor` |

## Onde

| Arquivo | Linhas | O que mudou |
|---|---|---|
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L52-L57) | 52–57 | `esperar()` (5 × `setTimeout(0)`) trocado por `esperarIdentify(s)` (`vi.waitFor` até `s.enviados` ter 1 quadro; limite 4 s, intervalo 1 ms), com o comentário do motivo |
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L62-L69) | 65 | `conectado()`: espera o `Identify` do socket da conexão |
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L77-L95) | 82, 91 | `autenticacao`: as duas esperas (senha de teste e vetor do `protocol.md`) |
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L116-L124) | 120 | `identify-sem-senha` |
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L126-L136) | 130 | `senha-errada` |
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L295-L308) | 300 | `nenhum-pedido-antes-do-identified` |
| [`src/shared/infra/obsWebsocket.test.ts`](../../src/shared/infra/obsWebsocket.test.ts#L310-L338) | 315, 327 | `senha-nunca-sai`: as duas esperas (conexão boa e senha errada) |
| [`src/shared/infra/README.md`](../../src/shared/infra/README.md#L179) | 179 | Linha do `obsWebsocket.test.ts`: a espera por condição desde este registro |
| [`docs/verificacoes/README.md`](README.md#L14) | 14, 121, 144 | Este registro no cabeçalho e na tabela "onde"; o exemplo hipotético avança de 067 para 069 (067 e 068 são registros reais; mesma regra dos registros anteriores) |

## Lógica

```mermaid
sequenceDiagram
    participant T as Teste (thread principal)
    participant A as Adaptador
    participant P as Pool do libuv
    T->>A: receber(Hello com salt e challenge)
    A->>P: digest(senha + salt)
    Note over T: antes: 5 × setTimeout(0) e confere
    P-->>A: hash interno (volta ao laço)
    A->>P: digest(hash + challenge)
    P-->>A: hash final (volta ao laço)
    A->>T: send(Identify)
    Note over T: depois: confere só quando o Identify existe (até 4 s)
```

| Passo | Antes | Depois |
|---|---|---|
| 1 | `Hello` entregue ao socket falso | igual |
| 2 | o adaptador pede dois `digest` ao pool de threads | igual (adaptador intacto) |
| 3 | o teste dá 5 voltas no laço (≈ 5 ms) e confere | o teste repete `expect(s.enviados).toHaveLength(1)` a cada 1 ms, até 4 s |
| 4 | com o pool frio e a CPU disputada, os dois `digest` ainda não voltaram → `[]` → falha | o `Identify` sai em algum momento → a espera termina → a mesma asserção exata do quadro roda |
| 5 | se o `Identify` nunca sair: falha (às vezes pelo motivo errado) | falha em 4 s com `expected [] to have a length of 1` |

## Exemplo

Sonda descartável na cópia (não versionada): 300 conexões seguidas num processo, contando as voltas de `setTimeout(0)` até o `Identify` com senha sair.

| Condição | 1ª conexão do processo (pool frio), 5 processos / 8 processos | Conexões com mais de 5 voltas (de 300) |
|---|---|---|
| Sem carga | 2, 1, 1, 2, 1 voltas | 0 |
| CPU 0 compartilhada com 4 threads ocupadas | 7, 2, 3, 4, 3, 2, 4, 5 voltas | 0 ou 1 por processo (máximo 7) |

Com o `esperar()` antigo, qualquer caso acima de 5 voltas reprova. Com o `esperarIdentify`, 7 voltas são ≈ 7 ms dentro de um limite de 4 000 ms.

## Verificação

Reprodução numa cópia fora do repositório (`git ls-files` copiado para a pasta de rascunho da sessão, `node_modules` por link): o `vitest` e um processo de carga (4 threads em laço infinito) fixados na CPU 0 com `taskset -c 0`; no máximo 2 processos pesados ao mesmo tempo, a carga encerrada ao fim de cada rodada.

| # | Abordagem | Comando / método | Resultado |
|---|---|---|---|
| R0 | sem carga, versão antiga | `npx vitest run src/shared/infra/obsWebsocket.test.ts -t autenticacao --repeats 300` | passou (não reproduz sem carga) |
| Antes-1 | carga, versão antiga, rodadas de 1 execução | 70 rodadas `-t autenticacao` | **8 de 70 falharam (11,4 %)** (4/20 e 4/50), sempre "Identify ainda não saiu" (linhas 81 e 89 de então) |
| Antes-2 | carga, versão antiga, `--repeats 300` | 6 rodadas (1 avulsa + 5) | **3 de 6 rodadas falharam** |
| V1 | carga, versão nova, rodadas de 1 execução | 70 rodadas `-t autenticacao` | **0 de 70** (0/20 e 0/50) |
| V1b | carga, versão nova, `--repeats 300` | 5 rodadas | **0 de 5** (1 500 execuções do teste) |
| V2 | outra abordagem: atraso determinístico | `crypto.subtle.digest` embrulhado com +20 ms antes do teste, nas duas versões | antiga: **2 falhas** (`autenticacao`, `nenhum-pedido-antes-do-identified`); nova: 12 de 12 passando |
| V2b | outro parâmetro: arquivo inteiro sob carga | `taskset -c 0 npx vitest run src/shared/infra/obsWebsocket.test.ts --repeats 100` com a carga | 12 de 12 passando (1 300 execuções) |
| V3 | achado da V2 | na versão antiga com `digest` lento, o `senha-nunca-sai` **passou** sem haver `Identify` para inspecionar | caminho vazio fechado: na nova ele sempre inspeciona o quadro com o hash |
| S1 | sabotagem: ordem do hash trocada (`senha + challenge`, depois `+ salt`) | `obsWebsocket.ts` na cópia | `autenticacao` falhou |
| S2 | sabotagem: um só SHA-256 (`senha + salt + challenge`) | idem | `autenticacao` falhou |
| S3 | sabotagem: o `Identify` nunca é enviado | idem | 8 testes falharam em ≈ 4 s cada (9 na variante da revisão, que corta o envio antes; os mesmos testes mais `create-record-chapter`), pela asserção `toHaveLength(1)` (não por estouro do tempo-limite) |
| S4 | sabotagem: a senha em claro no `Identify` | idem | `autenticacao`, `identify-sem-senha` e `senha-nunca-sai` falharam |
| Restauração | `cmp` do `obsWebsocket.ts` da cópia com o original | — | igual; 12 de 12 passando |
| Check | `npm run check` no repositório | typecheck, `npm test`, `check-docs`, `check-doc-secrets`, `rpc:grants-check`, `data-api:check`, `check-deps-audit` | 0 erros |

As duas verificações seguidas sem erro são a V1 (carga real, mesma reprodução do "antes") e a V2 (atraso determinístico do `digest`, outra abordagem), confirmadas pela V2b (arquivo inteiro, outro parâmetro).

Nits corrigidos (não zeram a contagem): nenhum.

**Revisão independente:** aprovada. Conferiu a causa raiz, que nenhuma asserção mudou e as âncoras; numa cópia sob a mesma carga, o arquivo inteiro com `--repeats 50` em 6 rodadas e `-t autenticacao` em 30 rodadas avulsas, sem falha; 2 sabotagens próprias (hash único; `Identify` nunca enviado) pegas pela asserção. Achados: (a) should-fix de documentação: o exemplo hipotético de `docs/verificacoes/README.md` ainda usava o número 067, já real; avançado para 069 neste item (o VER-067 deixou passar); (b) nit: a contagem da S3 (8 contra 9 na variante da revisão), ajustada na tabela. Reconferência pontual (documentação): `npm run check-docs` e `check-doc-secrets`.

## Riscos

- **Limite de 4 s:** se um dia o `digest` levar mais de 4 s (máquina extremamente sobrecarregada), o teste falha pela asserção. É uma ordem de grandeza mil vezes acima do pior caso medido (7 voltas ≈ 7 ms) e fica abaixo dos 5 s do tempo-limite padrão do Vitest, para a mensagem ser a asserção.
- **A carga da reprodução é sintética** (CPU 0 disputada por 4 threads), não a suíte inteira com 76–78 arquivos; ela reproduz o mesmo sintoma, na mesma linha, pelo mesmo mecanismo (pool de threads atrasado). A taxa na suíte real era bem menor (2 falhas em dezenas de `npm run check`), então a ausência de falha num único `npm run check` não prova nada sozinha; a prova é a V1/V2.
- Outros testes do repositório com espera fixa de voltas do laço não foram varridos neste item.
- O adaptador não mudou: o comportamento no navegador e no OBS real segue como no VER-039.
