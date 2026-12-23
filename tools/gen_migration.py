"""Sinh migration đầy đủ cho dự án đích từ dump schema-goc/ (chỉ đọc nguồn)."""
import json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = ROOT / 'schema-goc'
L = lambda n: json.loads((D / f'{n}.json').read_text(encoding='utf-8'))

attrs = L('attrs')['attrs']
priv = L('private_schema')
tables = L('tables')
enums = L('enums')
cons = L('constraints') + priv['constraints']
idx = L('indexes') + priv['indexes']
fns = L('functions')
pfns = L('functions_private')
trig = L('triggers')
pols = L('policies')
fgr = {(f['proname'], f['args']): f['acl'] for f in L('grants_functions')}
tgr = L('grants_tables')
pub = L('publications')

FIX_RLS_ON = {'department_work_schedules'}  # quyết định của chủ dự án 23/12/2026

out = []
w = out.append
w('-- Migration nhân bản THEODOIDATA -> Nha khoa Quận 1–3. Sinh tự động bởi tools/gen_migration.py')
w('begin;')
w("set local check_function_bodies = off;")
w('create schema if not exists private;')
w('revoke all on schema private from public;')
for e in ['pgcrypto', 'uuid-ossp', 'pg_net', 'pg_stat_statements', 'supabase_vault']:
    sch = 'extensions' if e not in ('pg_net', 'supabase_vault') else None
    w(f'create extension if not exists "{e}"' + (f' with schema {sch}' if sch else '') + ';')

for e in enums:
    labels = e['labels'] if isinstance(e['labels'], list) else re.findall(r'[^{},]+', e['labels'])
    w(f"create type public.{e['typname']} as enum ({', '.join(repr(x).replace(chr(34), chr(39)) for x in labels)});")

w('create sequence if not exists public.lead_deletion_audit_id_seq;')

# 1. Bảng (chưa có default để tránh phụ thuộc function)
by_tbl = {}
for a in attrs:
    by_tbl.setdefault((a['sch'], a['tbl']), []).append(a)
defaults = []
for (sch, tbl), cols in by_tbl.items():
    parts = []
    for c in cols:
        s = f'"{c["attname"]}" {c["typ"]}'
        if c['ident'] in ('a', 'd'):
            s += ' generated ' + ('always' if c['ident'] == 'a' else 'by default') + ' as identity'
        elif c['gen'] == 's':
            s += f' generated always as ({c["dflt"]}) stored'
        elif c['dflt'] is not None:
            defaults.append(f'alter table {sch}.{tbl} alter column "{c["attname"]}" set default {c["dflt"]};')
        if c['nn']:
            s += ' not null'
        parts.append('  ' + s)
    w(f'create table {sch}.{tbl} (\n' + ',\n'.join(parts) + '\n);')
w('alter sequence public.lead_deletion_audit_id_seq owned by public.lead_deletion_audit.id;')

# 2. Ràng buộc không phải FK (PK, unique, exclusion) trước function – check sau function
for c in cons:
    if c['contype'] in ('p', 'u', 'x'):
        t = c['tbl'] if '.' in c['tbl'] else 'public.' + c['tbl']
        w(f'alter table {t} add constraint "{c["conname"]}" {c["def"]};')

# 3. Views private (phụ thuộc bảng)
for v in priv['views']:
    opts = f" with ({v['opts']})" if v['opts'] else ''
    w(f"create view private.{v['relname']}{opts} as\n{v['def']}")

# 4. Functions
for f in pfns + [dict(f, nspname='public') for f in fns]:
    d = f['def'].rstrip()
    w(d + ('' if d.endswith(';') else ';'))

w('\n'.join(defaults))

for c in cons:
    if c['contype'] in ('c', 'f', 't'):
        if c['contype'] == 't':
            continue  # constraint trigger tạo ở phần trigger
        t = c['tbl'] if '.' in c['tbl'] else 'public.' + c['tbl']
        w(f'alter table {t} add constraint "{c["conname"]}" {c["def"]};')

# 5. Index (bỏ index sinh bởi PK/unique)
conidx = {c['conname'] for c in cons if c['contype'] in ('p', 'u', 'x')}
for i in idx:
    if i['indexname'] not in conidx:
        w(i['indexdef'] + ';')

# 6. Trigger
for t in [t for t in trig if t['sch'] != 'storage']:
    w(t['def'] + ';')

# 7. RLS + policy
for t in tables:
    if t['relkind'] in ('r', 'p') and (t['rls'] or t['relname'] in FIX_RLS_ON):
        w(f"alter table public.{t['relname']} enable row level security;")
    if t.get('force_rls'):
        w(f"alter table public.{t['relname']} force row level security;")
w('alter table private.lead_data_events enable row level security;')
for p in pols:
    roles = p['roles'].strip('{}')
    s = f'create policy "{p["policyname"]}" on {p["schemaname"]}.{p["tablename"]} as {p["permissive"].lower()} for {p["cmd"].lower()} to {roles}'
    if p['qual']:
        s += f' using ({p["qual"]})'
    if p['with_check']:
        s += f' with check ({p["with_check"]})'
    w(s + ';')

# 8. Quyền: sao chép ACL bảng và function của nguồn
ROLES = ('anon', 'authenticated', 'service_role')
PRIV = {'a': 'insert', 'r': 'select', 'w': 'update', 'd': 'delete', 'D': 'truncate', 'x': 'references', 't': 'trigger', 'U': 'usage'}
for g in tgr:
    rel = g['relname']
    kind = 'sequence' if rel.endswith('_seq') else 'table'
    w(f'revoke all on {kind} public.{rel} from anon, authenticated, service_role;')
    for m in re.finditer(r'(\w+)=([a-zA-Z]+)/', g['acl']):
        role, privs = m.groups()
        if role in ROLES:
            ps = sorted({PRIV[ch] for ch in privs if ch in PRIV and (kind == 'table' or PRIV[ch] in ('select', 'update', 'usage'))})
            if ps:
                w(f'grant {", ".join(ps)} on {kind} public.{rel} to {role};')
for f in fns:
    acl = fgr.get((f['proname'], f['args']), 'DEFAULT')
    sig = f'public.{f["proname"]}({f["args"]})'
    w(f'revoke execute on function {sig} from public, anon, authenticated, service_role;')
    if acl == 'DEFAULT':
        w(f'grant execute on function {sig} to public;')
    else:
        for m in re.finditer(r'(\w*)=X', acl):
            role = m.group(1) or 'public'
            if role in ROLES + ('public',):
                w(f'grant execute on function {sig} to {role};')
for f in pfns:
    w(f'revoke execute on function private.{f["proname"]}({f["args"]}) from public;')

# 9. Realtime
for p in pub:
    if p['pubname'] == 'supabase_realtime':
        w(f"alter publication supabase_realtime add table {p['schemaname']}.{p['tablename']};")

w('commit;')
dst = ROOT / 'supabase' / 'migrations' / '20261223000000_theodoidata_baseline.sql'
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text('\n'.join(out) + '\n', encoding='utf-8')
print(dst, len(out), 'statements-ish')
