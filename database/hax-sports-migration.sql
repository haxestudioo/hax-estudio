-- Executar primeiro em Supabase isolado de teste; não alterar a base de produção nesta etapa.
begin;
alter table public.hax_events add column if not exists promotion_enabled boolean not null default false;
alter table public.hax_events add column if not exists promotion_tiers jsonb not null default '[]'::jsonb;
create or replace function public.hax_create_sports_order(
 p_event_id uuid, p_photo_ids uuid[], p_name text, p_whatsapp text, p_email text,
 p_access_hash text
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 v_event public.hax_events%rowtype;
 v_count integer;
 v_customer uuid;
 v_order uuid;
 v_ids uuid[];
 v_price integer;
 v_tier jsonb;
begin
 select * into v_event from public.hax_events where id=p_event_id and published=true;
 if not found then raise exception 'Evento indisponível'; end if;
 select array_agg(distinct id), count(distinct id) into v_ids,v_count
 from public.hax_photos
 where id=any(p_photo_ids) and event_id=p_event_id and status='ready';
 if coalesce(v_count,0)=0 or v_count<>coalesce(array_length(p_photo_ids,1),0) or v_count>100
 then raise exception 'Seleção de fotos inválida'; end if;
 v_price:=v_event.price_cents;
 if v_event.promotion_enabled then
  for v_tier in select value from jsonb_array_elements(v_event.promotion_tiers) order by (value->>'min')::integer loop
   if (v_tier->>'min')::integer<=v_count then v_price:=least(v_price,(v_tier->>'price_cents')::integer); end if;
  end loop;
 end if;
 if v_price<100 then raise exception 'Preço inválido'; end if;
 insert into public.hax_customers(name,whatsapp,email)
 values(p_name,p_whatsapp,p_email)
 on conflict(whatsapp) do update set name=excluded.name,email=excluded.email
 returning id into v_customer;
 insert into public.hax_orders(customer_id,buyer_name,buyer_whatsapp,buyer_email,event_id,access_hash,total_cents)
 values(v_customer,p_name,p_whatsapp,p_email,p_event_id,p_access_hash,v_price*v_count)
 returning id into v_order;
 insert into public.hax_order_items(order_id,photo_id,unit_price_cents,original_key_snapshot,filename_snapshot)
 select v_order,id,v_price,original_key,filename
 from public.hax_photos where id=any(v_ids);
 return jsonb_build_object('id',v_order,'total_cents',v_price*v_count);
end; $$;
revoke all on function public.hax_create_sports_order(uuid,uuid[],text,text,text,text) from public, anon, authenticated;
grant execute on function public.hax_create_sports_order(uuid,uuid[],text,text,text,text) to service_role;

alter table public.hax_orders add column if not exists payment_method text not null default 'pix' check(payment_method in ('pix','card'));
alter table public.hax_orders add column if not exists preference_id text;
create or replace function public.hax_create_sports_card_order(p_event_id uuid,p_photo_ids uuid[],p_name text,p_whatsapp text,p_email text,p_access_hash text)
returns jsonb language plpgsql security definer set search_path=public as $
declare v jsonb;
begin
 v:=public.hax_create_sports_order(p_event_id,p_photo_ids,p_name,p_whatsapp,p_email,p_access_hash);
 update public.hax_orders set payment_method='card' where id=(v->>'id')::uuid;
 return v;
end; $;
revoke all on function public.hax_create_sports_card_order(uuid,uuid[],text,text,text,text) from public,anon,authenticated;
grant execute on function public.hax_create_sports_card_order(uuid,uuid[],text,text,text,text) to service_role;
alter table public.hax_orders add column if not exists traffic_source text;
alter table public.hax_orders add column if not exists traffic_session uuid;
create table if not exists public.hax_traffic (
 event_key text primary key, visitor_id uuid not null, session_id uuid not null,
 area text not null check(area in ('weddings','sports')),
 action text not null check(action in ('visit','event','photo','cart','checkout')),
 event_id uuid references public.hax_events(id) on delete cascade,
 photo_id uuid references public.hax_photos(id) on delete cascade,
 source text not null, selected_count integer not null default 0 check(selected_count between 0 and 100),
 recorded_at timestamptz not null default now()
);
alter table public.hax_traffic enable row level security;
revoke all on public.hax_traffic from anon,authenticated;
grant select,insert,update,delete on public.hax_traffic to service_role;
create index if not exists hax_traffic_time on public.hax_traffic(recorded_at);
create index if not exists hax_traffic_session on public.hax_traffic(session_id,event_id,action);
create or replace function public.hax_traffic_report(p_days integer)
returns jsonb language sql stable security definer set search_path=public as $$
 with t as (select * from public.hax_traffic where recorded_at>=now()-make_interval(days=>greatest(1,least(90,p_days)))),
 visits as (select * from t where action='visit'),
 visitors as (select visitor_id,count(distinct session_id) n from visits group by visitor_id),
 carts as (select * from t where action='cart' and selected_count>0),
 abandoned as (select c.* from carts c where not exists(select 1 from public.hax_orders o where o.traffic_session=c.session_id and o.event_id=c.event_id and o.payment_id is not null) and not exists(select 1 from t x where x.session_id=c.session_id and x.event_id=c.event_id and x.action='checkout')),
 ranking_events as (select e.title label,count(distinct t.session_id) value from t join public.hax_events e on e.id=t.event_id where action='event' group by e.id,e.title order by value desc limit 10),
 ranking_photos as (select e.title||' · '||p.filename label,count(distinct t.session_id) value from t join public.hax_photos p on p.id=t.photo_id join public.hax_events e on e.id=p.event_id where action='photo' group by p.id,e.title,p.filename order by value desc limit 10),
 sources as (select source label,count(distinct session_id) value from visits group by source order by value desc limit 15),
 areas as (select case area when 'sports' then 'Hax Sports' else 'Hax Casamentos / Estúdio' end label,count(distinct session_id) value from visits group by area),
 daily as (select to_char(recorded_at at time zone 'America/Sao_Paulo','DD/MM') label,count(distinct session_id) value,min(recorded_at) d from visits group by (recorded_at at time zone 'America/Sao_Paulo')::date,to_char(recorded_at at time zone 'America/Sao_Paulo','DD/MM') order by d),
 abandoned_groups as (select e.title label,count(distinct a.session_id) value from abandoned a join public.hax_events e on e.id=a.event_id group by e.id,e.title order by value desc limit 10)
 select jsonb_build_object('visits',(select count(distinct session_id) from visits),'visitors',(select count(*) from visitors),'returning',(select count(*) from visitors where n>1),'cartSessions',(select count(distinct session_id) from carts),'abandoned',(select count(distinct session_id) from abandoned),'events',coalesce((select jsonb_agg(to_jsonb(x)) from ranking_events x),'[]'::jsonb),'photos',coalesce((select jsonb_agg(to_jsonb(x)) from ranking_photos x),'[]'::jsonb),'sources',coalesce((select jsonb_agg(to_jsonb(x)) from sources x),'[]'::jsonb),'areas',coalesce((select jsonb_agg(to_jsonb(x)) from areas x),'[]'::jsonb),'daily',coalesce((select jsonb_agg(to_jsonb(x) order by d) from daily x),'[]'::jsonb),'abandonedEvents',coalesce((select jsonb_agg(to_jsonb(x)) from abandoned_groups x),'[]'::jsonb));
$$;
revoke all on function public.hax_traffic_report(integer) from public,anon,authenticated;
grant execute on function public.hax_traffic_report(integer) to service_role;
alter table public.hax_events add column if not exists face_enabled boolean not null default false;
alter table public.hax_events add column if not exists face_expires_at timestamptz;
alter table public.hax_events add column if not exists face_search_limit integer not null default 500 check(face_search_limit between 1 and 10000);
alter table public.hax_events add column if not exists face_search_count integer not null default 0;
create table if not exists public.hax_face_index (
 photo_id uuid primary key references public.hax_photos(id) on delete cascade,
 event_id uuid not null references public.hax_events(id) on delete cascade,
 indexed_at timestamptz not null default now(), faces integer not null default 0
);
create table if not exists public.hax_face_tickets (
 nonce uuid primary key, event_id uuid not null references public.hax_events(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table public.hax_face_index enable row level security;
alter table public.hax_face_tickets enable row level security;
revoke all on public.hax_face_index,public.hax_face_tickets from anon,authenticated;
grant select,insert,update,delete on public.hax_face_index,public.hax_face_tickets to service_role;
create or replace function public.hax_reserve_face_search(p_event uuid,p_nonce uuid)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 insert into public.hax_face_tickets(nonce,event_id) values(p_nonce,p_event) on conflict do nothing;
 if not found then return false; end if;
 update public.hax_events set face_search_count=face_search_count+1 where id=p_event and published and face_enabled and face_expires_at>now() and face_search_count<face_search_limit;
 return found;
end; $$;
revoke all on function public.hax_reserve_face_search(uuid,uuid) from public,anon,authenticated;
grant execute on function public.hax_reserve_face_search(uuid,uuid) to service_role;
commit;
