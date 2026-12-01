-- Migração da etapa E6 (VER-070): registro de ações. A escrita de registro_acoes passa a ser só pela função registrar_acao,
-- que a cada chamada confere a sessão do palco, o episódio ativo, o autor e o alvo, liga cada linha de gesto a um gesto que
-- enviar_gesto publicou de verdade (com a ação do mapa e uma linha por gesto), põe no servidor a origem, o modo teste e a hora
-- e limita a escrita por episódio sob trava; a leitura é pela função paginada registro_do_episodio, só para membros, com os
-- nomes de membro e de dispositivo só para equipe/admin.
-- Modelo e segurança: DES-001, seções 7, 8, 10.1 e 15; decisões D2 a D5 do PLA-007
-- (docs/planos/2026-11-28-e6-registro-checklist-e-ajustes.md), sobre o VER-050 (envio sensível por função, limite com trava)
-- e o VER-060 (enviar_gesto e o payload gesto_id/dispositivo posto pelo servidor). Fonte F7 do PLA-007 (realtime.messages
-- guarda as mensagens de 72 h a 4 dias, com o índice messages_replay_index).
-- Aplicada pelo editor SQL do Supabase depois de 20261128093000_gestos.sql (ver supabase/README.md).
-- Depois de aplicada, NUNCA é editada: qualquer correção vai numa migração nova.
-- Cria duas funções (registrar_acao e registro_do_episodio; EXECUTE só para authenticated), dois índices
-- (registro_acoes_episodio_criado e o único parcial registro_acoes_um_por_gesto) e a coluna anulável gesto_id com o seu check;
-- tira o insert de authenticated e a política do insert do palco (registro_acoes_palco_insere) em registro_acoes: fica só o
-- select de registro_acoes_membros_le. Não cria tabela nem mexe no Realtime (pode_usar_canal e as políticas de
-- realtime.messages ficam como estão). Não contém e-mail. Códigos de erro: 42501 negado, 22023 parâmetro inválido,
-- 55000 o estado não permite, 54000 limite.

-- =====================================================================================
-- Índices e coluna (D3, D4; revisão 1, I6)
-- =====================================================================================

-- As duas contagens do limite e a página do registro (episódio, depois criado_em e id em ordem decrescente) usam este índice.
create index registro_acoes_episodio_criado on public.registro_acoes (episodio_id, criado_em desc, id desc);

-- Uma linha por gesto (revisão 1, I6): só as linhas de gesto gravadas por registrar_acao têm gesto_id (o gesto_id que
-- enviar_gesto publicou); as de gesto gravadas na E5 pelo insert direto e as de toque ficam nulas.
alter table public.registro_acoes add column gesto_id uuid;
alter table public.registro_acoes add constraint registro_acoes_gesto_id_so_gesto check (gesto_id is null or origem = 'gesto');
create unique index registro_acoes_um_por_gesto on public.registro_acoes (gesto_id) where gesto_id is not null;

-- =====================================================================================
-- Escrita só por função (D2): privilégio e política saem juntos (o data-api:check exige os dois andando juntos)
-- =====================================================================================

revoke insert on table public.registro_acoes from authenticated;
drop policy registro_acoes_palco_insere on public.registro_acoes;

-- Só o obs_palco da sessão atual (dispositivo_atual(), lido uma vez; 42501: membro, câmera, obs_camera, sessão anônima,
-- estranho e a sessão antiga de um palco trocado ou revogado). Episódio, comando e ação não nulos, ação diferente de nenhuma e
-- exatamente um autor (22023). Só o episódio ativo (55000 em outro, encerrado ou sem episódio ativo). Alvo coerente com a ação:
-- cena e proxima_cena só com p_cena; som só com p_som; proximo_aviso só com p_aviso, do próprio episódio; ocultar_aviso,
-- clipe e marcador sem alvo (22023). Toque (p_membro): o membro existe e tem papel agora, pela mesma junção de papel_atual()
-- (lower(membros.email) em membros_permitidos; 22023). Gesto (p_dispositivo): a PRIMEIRA publicação, nos últimos 2 min
-- (JANELA_DO_GESTO), de um gesto em gestos:<auth.uid()> (o tópico desta sessão de palco) com event = 'gesto', gesto_id =
-- p_comando e dispositivo = p_dispositivo (o que só enviar_gesto publica, VER-060; o inserted_at é timestamp sem fuso, em UTC,
-- comparado com timezone('utc', now()) como em enviar_gesto), e a ação e o alvo são os do mapa desse gesto (cena: cena_id;
-- som: som_id; proxima_cena: só a coerência acima, porque o destino depende da cena atual do OBS); senão 22023. A primeira
-- publicação (order by inserted_at, id) porque o palco executa só a primeira mensagem de cada id (revisão 2, R1-N3).
-- Depois a trava de transação de chave fixa (D3): sob ela, um gesto_id já gravado dá 22023 (o índice único parcial garante o
-- mesmo contra qualquer caminho, com 23505), e 60 linhas do episódio no último minuto ou 600 na última hora dão 54000; contar
-- e gravar ficam atômicos entre chamadas paralelas. Grava com origem (toque com membro, gesto com dispositivo), teste
-- (modo = 'teste' de episodio_ativo()) e criado_em (o default now()) postos pelo servidor, id gerado pelo banco e, no gesto,
-- gesto_id = p_comando.
create function public.registrar_acao(p_episodio uuid, p_comando uuid, p_acao public.acao_gesto, p_cena uuid, p_som uuid,
  p_aviso uuid, p_membro uuid, p_dispositivo uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_tipo public.tipo_dispositivo := (select d.tipo from public.dispositivo_atual() d);
  v_ativo record; -- (id, modo) de episodio_ativo()
  v_gesto public.gesto; -- o gesto do payload publicado por enviar_gesto
  v_mapa record; -- (acao, cena_id, som_id) da linha do mapa desse gesto
begin
  if v_tipo is distinct from 'obs_palco' then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  if p_episodio is null or p_comando is null or p_acao is null or p_acao = 'nenhuma'
     or pg_catalog.num_nonnulls(p_membro, p_dispositivo) <> 1 then
    raise exception 'parâmetro inválido' using errcode = '22023';
  end if;
  select a.id, a.modo into v_ativo from public.episodio_ativo() a;
  if v_ativo.id is distinct from p_episodio then
    raise exception 'não é o episódio ativo' using errcode = '55000';
  end if;
  -- Os parênteses do "not (case ...)" são obrigatórios: sem eles o PL/pgSQL corta o IF no THEN do CASE (revisão 1, I1).
  if not (case p_acao
      when 'cena' then p_cena is not null and p_som is null and p_aviso is null
      when 'proxima_cena' then p_cena is not null and p_som is null and p_aviso is null
      when 'som' then p_som is not null and p_cena is null and p_aviso is null
      when 'proximo_aviso' then p_aviso is not null and p_cena is null and p_som is null
        and exists (select 1 from public.avisos v where v.id = p_aviso and v.episodio_id = p_episodio)
      else p_cena is null and p_som is null and p_aviso is null
    end) then
    raise exception 'parâmetro inválido' using errcode = '22023';
  end if;
  if p_membro is not null and not exists (
      select 1 from public.membros m join public.membros_permitidos mp on mp.email = pg_catalog.lower(m.email) where m.id = p_membro) then
    raise exception 'parâmetro inválido' using errcode = '22023';
  end if;
  if p_dispositivo is not null then
    select (r.payload ->> 'gesto')::public.gesto into v_gesto
      from realtime.messages r
      where r.topic = 'gestos:' || (select auth.uid())::text and r.extension = 'broadcast' and r.private
        and r.inserted_at > pg_catalog.timezone('utc', pg_catalog.now()) - interval '2 minutes'
        and r.event = 'gesto' and r.payload ->> 'gesto_id' = p_comando::text and r.payload ->> 'dispositivo' = p_dispositivo::text
      order by r.inserted_at asc, r.id asc
      limit 1;
    if v_gesto is null then
      raise exception 'parâmetro inválido' using errcode = '22023';
    end if;
    select g.acao, g.cena_id, g.som_id into v_mapa from public.mapa_gestos g where g.gesto = v_gesto;
    if v_mapa.acao is distinct from p_acao
       or (p_acao = 'cena' and v_mapa.cena_id is distinct from p_cena)
       or (p_acao = 'som' and v_mapa.som_id is distinct from p_som) then
      raise exception 'parâmetro inválido' using errcode = '22023';
    end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('registrar_acao'));
  if p_dispositivo is not null and exists (select 1 from public.registro_acoes x where x.gesto_id = p_comando) then
    raise exception 'parâmetro inválido' using errcode = '22023';
  end if;
  if (select pg_catalog.count(*) from public.registro_acoes x
      where x.episodio_id = p_episodio and x.criado_em > pg_catalog.now() - interval '1 minute') >= 60
     or (select pg_catalog.count(*) from public.registro_acoes x
      where x.episodio_id = p_episodio and x.criado_em > pg_catalog.now() - interval '1 hour') >= 600 then
    raise exception 'limite do registro' using errcode = '54000';
  end if;
  insert into public.registro_acoes (episodio_id, origem, acao, cena_id, som_id, aviso_id, membro_id, dispositivo_id, teste, gesto_id)
  values (p_episodio, case when p_membro is null then 'gesto' else 'toque' end::public.origem_acao, p_acao, p_cena, p_som,
    p_aviso, p_membro, p_dispositivo, v_ativo.modo = 'teste', case when p_dispositivo is null then null else p_comando end);
end;
$$;

revoke execute on function public.registrar_acao(uuid, uuid, public.acao_gesto, uuid, uuid, uuid, uuid, uuid) from public, anon, service_role;
grant execute on function public.registrar_acao(uuid, uuid, public.acao_gesto, uuid, uuid, uuid, uuid, uuid) to authenticated;

-- =====================================================================================
-- Leitura paginada (D5)
-- =====================================================================================

-- Só membro com papel (papel_atual(), lido uma vez; 42501: dispositivos, estranho, sessão anônima). Episódio não nulo, p_limite
-- de 1 a 100 (LIMITE_DO_REGISTRO) e o cursor com os dois campos juntos ou nenhum (22023). As linhas do episódio em ordem
-- criado_em desc, id desc, depois do cursor por comparação de linha ((criado_em, id) < (p_antes_em, p_antes_id): estável com
-- duas linhas no mesmo instante; sem cursor, o par infinity/uuid máximo deixa passar toda linha, e o predicado fica uma
-- condição só do índice registro_acoes_episodio_criado). Nomes de cena, som e aviso para todo membro (já leem essas tabelas);
-- membro_nome, dispositivo_tipo e dispositivo_rotulo só para equipe/admin, nulos para apresentadora (o recorte de
-- membros_equipe_le e dispositivos_equipe_le). Nada de midias: o caminho do arquivo não sai.
create function public.registro_do_episodio(p_episodio uuid, p_antes_em timestamptz, p_antes_id uuid, p_limite integer)
returns table (id uuid, criado_em timestamptz, origem public.origem_acao, acao public.acao_gesto, teste boolean,
  cena_id uuid, cena_nome text, som_id uuid, som_rotulo text, som_emoji text, aviso_id uuid, aviso_titulo text,
  membro_id uuid, membro_nome text, dispositivo_id uuid, dispositivo_tipo public.tipo_dispositivo, dispositivo_rotulo text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_papel public.papel_app := (select public.papel_atual());
  v_equipe boolean;
begin
  if v_papel is null then
    raise exception 'sem permissão' using errcode = '42501';
  end if;
  if p_episodio is null or p_limite is null or p_limite < 1 or p_limite > 100
     or (p_antes_em is null) <> (p_antes_id is null) then
    raise exception 'parâmetro inválido' using errcode = '22023';
  end if;
  v_equipe := v_papel in ('equipe', 'admin');
  return query
    select r.id, r.criado_em, r.origem, r.acao, r.teste, r.cena_id, c.nome_exibicao, r.som_id, s.rotulo, s.emoji,
      r.aviso_id, a.titulo, r.membro_id, case when v_equipe then m.nome end, r.dispositivo_id,
      case when v_equipe then d.tipo end, case when v_equipe then d.rotulo end
    from public.registro_acoes r
      left join public.cenas c on c.id = r.cena_id
      left join public.sons s on s.id = r.som_id
      left join public.avisos a on a.id = r.aviso_id
      left join public.membros m on m.id = r.membro_id
      left join public.dispositivos d on d.id = r.dispositivo_id
    where r.episodio_id = p_episodio
      and (r.criado_em, r.id) < (coalesce(p_antes_em, 'infinity'::timestamptz), coalesce(p_antes_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
    order by r.criado_em desc, r.id desc
    limit p_limite;
end;
$$;

revoke execute on function public.registro_do_episodio(uuid, timestamptz, uuid, integer) from public, anon, service_role;
grant execute on function public.registro_do_episodio(uuid, timestamptz, uuid, integer) to authenticated;
