-- Supabase Auth's admin "create user" inserts the user first and writes
-- app_metadata in a second UPDATE, so the insert trigger can't see the role.
-- Apply name/role/grade/ESR from app_metadata the first time a role appears
-- there. Only the service role can write app_metadata (users can't), and
-- later changes are made by admins in the app, so this only runs once.
create function bank.handle_user_app_metadata() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r text := new.raw_app_meta_data ->> 'role';
begin
  if r in ('clinician', 'primary_verifier', 'final_verifier', 'admin')
     and (old.raw_app_meta_data ->> 'role') is null then
    update bank.profiles set
      role = r::bank.app_role,
      full_name = coalesce(nullif(new.raw_app_meta_data ->> 'full_name', ''), full_name),
      grade = coalesce(nullif(new.raw_app_meta_data ->> 'grade', ''), grade),
      esr_number = coalesce(nullif(new.raw_app_meta_data ->> 'esr_number', ''), esr_number),
      job_title = coalesce(nullif(new.raw_app_meta_data ->> 'job_title', ''), job_title)
    where id = new.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_app_metadata after update of raw_app_meta_data on auth.users
  for each row execute function bank.handle_user_app_metadata();
