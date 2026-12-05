-- Apply this once in the Supabase SQL Editor for the registration endpoint.
-- It serializes sign-ups for each event so capacity cannot be exceeded by
-- simultaneous requests, and prevents duplicate registrations.

-- Keep a public profile row for each Supabase Auth user. Existing organizer
-- roles are preserved when an existing profile is encountered.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    insert into public.users (id, email, role)
    values (new.id, new.email, 'student')
    on conflict (id) do update set email = excluded.email;
    return new;
end;
$$;

drop trigger if exists campus_connect_on_auth_user_created on auth.users;
create trigger campus_connect_on_auth_user_created
    after insert on auth.users
    for each row execute procedure public.handle_new_auth_user();

insert into public.users (id, email, role)
select id, email, 'student' from auth.users
on conflict (id) do update set email = excluded.email;

create unique index if not exists registrations_user_event_unique
    on public.registrations (user_id, event_id);

create or replace function public.register_for_event(p_event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    event_row public.events%rowtype;
    registration_row public.registrations%rowtype;
    registered_count bigint;
begin
    if auth.uid() is null then
        return jsonb_build_object('error', 'unauthenticated');
    end if;

    -- A row lock makes capacity checks and registration inserts atomic per event.
    select * into event_row
    from public.events
    where id = p_event_id
    for update;

    if not found then
        return jsonb_build_object('error', 'event_not_found');
    end if;

    if event_row.status is distinct from 'open' then
        return jsonb_build_object('error', 'event_closed');
    end if;

    if exists (
        select 1 from public.registrations
        where user_id = auth.uid() and event_id = p_event_id
    ) then
        return jsonb_build_object('error', 'already_registered');
    end if;

    if event_row.capacity is not null then
        select count(*) into registered_count
        from public.registrations
        where event_id = p_event_id;

        if registered_count >= event_row.capacity then
            return jsonb_build_object('error', 'event_full');
        end if;
    end if;

    insert into public.registrations (user_id, event_id)
    values (auth.uid(), p_event_id)
    returning * into registration_row;

    return jsonb_build_object('registration', to_jsonb(registration_row));
exception
    when unique_violation then
        return jsonb_build_object('error', 'already_registered');
end;
$$;

revoke all on function public.register_for_event(uuid) from public;
revoke all on function public.register_for_event(uuid) from anon;
grant execute on function public.register_for_event(uuid) to authenticated;
