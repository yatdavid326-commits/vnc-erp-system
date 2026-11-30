begin;

create function public.create_employee_account(
  p_actor_id uuid, p_auth_id uuid, p_auth_email text, p_employee jsonb,
  p_username text, p_permissions jsonb
) returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  v_profile_id uuid;
  v_employee_id uuid;
  v_permission record;
begin
  if not exists (select 1 from public.user_profiles where id = p_actor_id and role = 'admin' and is_active = true) then
    raise exception 'Administrator required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(lower(p_username)));
  if exists (select 1 from public.user_profiles where lower(username) = lower(p_username)) then
    raise exception 'Username already exists' using errcode = '23505';
  end if;
  insert into public.user_profiles (auth_id, email, username, full_name, role, is_active)
  values (p_auth_id, p_auth_email, p_username, p_employee->>'nombre', 'user', true)
  returning id into v_profile_id;

  insert into public.empleados (nombre, email, "teléfono", puesto, departamento, salario, estado, account_profile_id)
  values (p_employee->>'nombre', nullif(p_employee->>'email', ''), nullif(p_employee->>'telefono', ''),
    nullif(p_employee->>'cargo', ''), nullif(p_employee->>'departamento', ''),
    (p_employee->>'salario')::numeric, true, v_profile_id)
  returning id into v_employee_id;

  for v_permission in
    select * from jsonb_to_recordset(p_permissions) as p(
      module_id uuid, can_view boolean, can_create boolean, can_edit boolean, can_delete boolean)
  loop
    if not exists (select 1 from public.modules where id = v_permission.module_id and is_active = true) then
      raise exception 'Inactive or missing module' using errcode = '23503';
    end if;
    if not v_permission.can_view and (v_permission.can_create or v_permission.can_edit or v_permission.can_delete) then
      raise exception 'Read permission required' using errcode = '23514';
    end if;
    if v_permission.can_view then
      insert into public.user_modules (user_id, module_id, can_view, can_create, can_edit, can_delete)
      values (v_profile_id, v_permission.module_id, v_permission.can_view,
        v_permission.can_create, v_permission.can_edit, v_permission.can_delete);
    end if;
  end loop;

  perform public.write_audit_log(p_actor_id, 'CREATE_EMPLOYEE_ACCOUNT', 'empleados', v_employee_id,
    null, jsonb_build_object('profile_id', v_profile_id, 'username', p_username, 'permissions', p_permissions), null);
  return jsonb_build_object('employee_id', v_employee_id, 'profile_id', v_profile_id);
end;
$$;

revoke all on function public.create_employee_account(uuid,uuid,text,jsonb,text,jsonb) from public, anon, authenticated;
grant execute on function public.create_employee_account(uuid,uuid,text,jsonb,text,jsonb) to service_role;

commit;
