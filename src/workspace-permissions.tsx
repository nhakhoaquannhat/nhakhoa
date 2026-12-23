import { createContext, useContext } from 'react';

// Share the effective permissions already loaded by App; do not calculate
// defaults or overrides in the client. Supabase remains authoritative.
export const WorkspacePermissionContext = createContext<{
  compatibilityRole: string | null;
  departmentId: number | null;
  departmentCode: string;
  departmentName: string;
  businessBlock: string | null;
  demoMode: boolean;
  permissions: string[];
}>({ compatibilityRole: null, departmentId: null, departmentCode: '', departmentName: '', businessBlock: null, demoMode: false, permissions: [] });

export const liveMenuPermissions: Record<string, string> = {
  'Tổng quan': 'overview',
  'Trang chủ': 'overview',
  'Phiên Live': 'live_sessions_view',
  'Data Live': 'live_data_view',
  'Báo cáo': 'live_report',
  'Khác': 'live_report',
};

export function useWorkspacePermissions() {
  const context = useContext(WorkspacePermissionContext);
  return {
    ...context,
    has: (permission: string) =>
      context.demoMode || context.permissions.includes(permission),
    // Shared capabilities use effective permissions only. Data scope is resolved by backend ownership, assignment, participation, or explicit management/global scope; compatibilityRole remains legacy metadata only.
    liveCan: (permission: string) =>
      context.demoMode || context.permissions.includes(permission),
  };
}
