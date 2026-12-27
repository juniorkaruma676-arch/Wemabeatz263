begin;

drop function if exists public.apply_paynow_status(uuid,text,integer,text,text,text,text);

notify pgrst,'reload schema';
commit;
