export type NavItem = readonly [path: string, label: string]
export const publicLinks: NavItem[] = [
  ['/', 'Home'],
  ['/medicines', 'Medicines'],
  ['/about', 'About'],
  ['/help', 'Help'],
]
export const workspaceLinks: Record<'pharmacy' | 'admin', NavItem[]> = {
  pharmacy: [
    ['/pharmacy', 'Overview'],
    ['/pharmacy/inventory', 'Inventory'],
    ['/pharmacy/branches', 'Branches'],
    ['/pharmacy/staff', 'Staff'],
    ['/pharmacy/history', 'Inventory history'],
    ['/pharmacy/reports', 'Reports'],
    ['/pharmacy/settings', 'Settings'],
  ],
  admin: [
    ['/admin', 'Overview'],
    ['/admin/organizations', 'Pharmacy organizations'],
    ['/admin/branches', 'Branches'],
    ['/admin/catalog', 'Medicine catalog'],
    ['/admin/reports', 'Accuracy reports'],
    ['/admin/users', 'Users'],
    ['/admin/audit', 'Audit logs'],
    ['/admin/settings', 'Settings'],
    ['/admin/verifications', 'Pharmacy verification'],
  ],
}
