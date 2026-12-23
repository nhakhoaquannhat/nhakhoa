"""Sinh seed dữ liệu cấu hình (đã được chủ dự án duyệt 23/12/2026) từ seed/*.json."""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
ORDER = ['departments', 'permission_catalog', 'role_permission_defaults', 'department_permission_defaults',
         'business_catalog_items', 'kpi_indicators', 'kpi_department_indicators', 
         'department_reporting_schedules', 'department_work_schedules']
USER_REFS = {'updated_by', 'created_by'}  # trỏ tới nhân sự Quảng Ninh -> để trống
attrs = json.loads((ROOT / 'schema-goc' / 'attrs.json').read_text(encoding='utf-8'))['attrs']
ident = {(a['tbl'], a['attname']) for a in attrs if a['ident'] in ('a', 'd')}
out = ['begin;']
for t in ORDER:
    rows = json.loads((ROOT / 'seed' / f'{t}.json').read_text(encoding='utf-8'))
    if not rows:
        continue
    cols = list(rows[0].keys())
    data = [{k: (None if k in USER_REFS else v) for k, v in r.items()} for r in rows]
    lit = json.dumps(data, ensure_ascii=False).replace("'", "''")
    ov = ' overriding system value' if any((t, c) in ident for c in cols) else ''
    collist = ', '.join(f'"{c}"' for c in cols)
    out.append(f"insert into public.{t} ({collist}){ov} select {collist} from json_populate_recordset(null::public.{t}, '{lit}'::json);")
    for c in cols:
        if (t, c) in ident:
            out.append(f"select setval(pg_get_serial_sequence('public.{t}','{c}'), coalesce((select max(\"{c}\") from public.{t}),0)+1, false);")
out.append('commit;')
dst = ROOT / 'supabase' / 'seed' / 'config_seed.sql'
dst.parent.mkdir(parents=True, exist_ok=True)
dst.write_text('\n'.join(out) + '\n', encoding='utf-8')
print(dst)
