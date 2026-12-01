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
commit;
