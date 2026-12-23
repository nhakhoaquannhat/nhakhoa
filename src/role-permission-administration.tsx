import { useEffect, useState } from 'react';
import { supabase } from './supabase';

type DepartmentPermissionRow = {
  permission_key: string;
  group_name: string;
  label: string;
  description: string;
  enabled: boolean;
  source: string;
};

type DepartmentOption = {
  id: number;
  name: string;
  code: string;
  active: boolean;
  sort_order: number;
  compatibility_role?: string | null;
  business_block?: 'MARKETING' | 'BUSINESS' | null;
};

export default function RolePermissionAdministration({ demoMode }: { demoMode: boolean }) {
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [departmentId, setDepartmentId] = useState<number | null>(null);
  const [rows, setRows] = useState<DepartmentPermissionRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  async function loadDepartments() {
    if (demoMode) {
      setDepartments([]);
      setRows([]);
      setMessage('Chế độ demo không thay đổi phân quyền thật.');
      return;
    }
    const { data, error } = await supabase.rpc('get_management_departments_v3', { p_active_only: false });
    if (error) {
      setDepartments([]);
      setMessage('Không tải được danh sách bộ phận.');
      return;
    }
    const next = ((data || []) as DepartmentOption[]).sort((a, b) => a.sort_order - b.sort_order);
    setDepartments(next);
    setDepartmentId(current => current && next.some(item => item.id === current) ? current : (next.find(item => item.active)?.id || next[0]?.id || null));
  }

  async function loadPermissions(nextDepartmentId: number | null) {
    if (demoMode || !nextDepartmentId) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('get_admin_department_permissions_v2', { p_department_id: nextDepartmentId });
    setLoading(false);
    if (error) {
      setRows([]);
      setMessage('Không tải được quyền mặc định của bộ phận / vị trí.');
      return;
    }
    setRows((data || []) as DepartmentPermissionRow[]);
    setMessage('');
  }

  useEffect(() => {
    void loadDepartments();
  }, [demoMode]);

  useEffect(() => {
    void loadPermissions(departmentId);
  }, [departmentId, demoMode]);

  async function save() {
    if (demoMode || !departmentId) {
      setMessage('Chế độ demo không thay đổi phân quyền thật.');
      return;
    }
    const department = departments.find(item => item.id === departmentId);
    if (department?.code === 'BGD') {
      setMessage('Quyền mặc định của BGĐ được bảo vệ và không chỉnh tại đây.');
      return;
    }
    setLoading(true);
    const payload = rows.map(item => ({
      permission_key: item.permission_key,
      enabled: item.enabled,
    }));
    const { error } = await supabase.rpc('set_admin_department_permissions_v2', {
      p_department_id: departmentId,
      p_permissions: payload,
    });
    setLoading(false);
    if (error) {
      setMessage('Chưa thể lưu quyền mặc định của bộ phận / vị trí.');
      return;
    }
    setMessage('Đã lưu quyền mặc định cho ' + (department?.name || 'bộ phận') + '.');
    await loadPermissions(departmentId);
  }

  const groups = Array.from(new Set(rows.map(item => item.group_name)));
  const selectedDepartment = departments.find(item => item.id === departmentId);
  const protectedDepartment = selectedDepartment?.code === 'BGD';

  return (
    <section className='panel role-permission-admin'>
      <div className='admin-title'>
        <div>
          <h2>Phân quyền theo Bộ phận / Vị trí</h2>
          <p className='muted'>Bộ phận / Vị trí là nguồn quyền mặc định chính thức. Bộ phận mới bắt đầu với toàn bộ quyền tắt; BGĐ phải bật quyền cần thiết trước khi tạo nhân viên. Không tự cấp quyền theo tên vị trí hoặc role cũ.</p>
        </div>
        <label>
          <span>Bộ phận / Vị trí</span>
          <select value={departmentId ?? ''} onChange={event => setDepartmentId(Number(event.target.value) || null)}>
            {departments.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}{item.active ? '' : ' · Ngừng hoạt động'}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selectedDepartment && (
        <p className='muted'>
          {selectedDepartment.business_block === 'MARKETING' ? 'Khối Marketing' : selectedDepartment.business_block === 'BUSINESS' ? 'Khối Kinh doanh' : 'Không thuộc Khối'}
          {' · '}Mã {selectedDepartment.code}
          {selectedDepartment.compatibility_role ? ' · Có role tương thích cũ' : ' · Không có role tương thích'}
        </p>
      )}
      {loading && rows.length === 0 ? (
        <p className='muted'>Đang tải phân quyền...</p>
      ) : (
        <div className='permission-editor-groups'>
          {groups.map(group => (
            <section key={group}>
              <h3>{group}</h3>
              {rows.filter(item => item.group_name === group).map(item => (
                <label key={item.permission_key}>
                  <input
                    type='checkbox'
                    checked={item.enabled}
                    disabled={protectedDepartment}
                    onChange={event => setRows(current => current.map(row =>
                      row.permission_key === item.permission_key
                        ? { ...row, enabled: event.target.checked, source: 'department' }
                        : row
                    ))}
                  />
                  <span>
                    <b>{item.label}</b>
                    <small>{item.description}</small>
                  </span>
                  <em>{item.enabled ? 'BGĐ đã bật' : 'BGĐ chưa bật'}</em>
                </label>
              ))}
            </section>
          ))}
        </div>
      )}
      <div className='order-modal-actions'>
        <button type='button' className='primary' disabled={loading || protectedDepartment || !departmentId} onClick={() => void save()}>
          {loading ? 'Đang lưu...' : protectedDepartment ? 'BGĐ được bảo vệ' : 'Lưu quyền theo Bộ phận'}
        </button>
      </div>
      {message && <div className={message.startsWith('Đã') ? 'lead-message success' : 'lead-message'}>{message}</div>}
    </section>
  );
}
