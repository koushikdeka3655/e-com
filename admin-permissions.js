export const permissions = {
  dashboard: 'Dashboard', products: 'Products', categories: 'Categories', collections: 'Collections', orders: 'Orders',
  payments: 'Payment verification', customers: 'Customers', content: 'Homepage and SEO',
  settings: 'Store settings', coupons: 'Coupons', reviews: 'Reviews',
  newsletter: 'Subscribers', campaigns: 'Email campaigns and sender settings',
  inventory: 'Inventory', returns: 'Returns', finance: 'Finance and GST', reports: 'Reports',
  notifications: 'Notifications', media: 'Media library',
};
export const operations = ['view', 'create', 'edit', 'delete', 'export'];
export const rolePresets = {
  'Store Manager': ['dashboard','products','categories','collections','inventory','orders','returns'],
  'Order Manager': ['dashboard','orders','returns'],
  'Inventory Manager': ['dashboard','products','categories','collections','inventory'],
  Accountant: ['dashboard','finance','payments','reports'],
  'Marketing Manager': ['dashboard','coupons','campaigns','newsletter','reviews','content','media'],
  'Customer Support': ['dashboard','customers','orders','returns'],
};
export function validPermission(value) {
  if (typeof value !== 'string') return false;
  const [module, operation, ...rest] = value.split('.');
  return Object.hasOwn(permissions, module) && !rest.length && (value === module || (value === module + '.' + operation && operations.includes(operation)));
}

export const isStaff = (profile) => !!profile && !profile.archived &&
  ['admin', 'super_admin'].includes(profile.role);

export function can(profile, permission) {
  if (!Object.hasOwn(permissions, permission)) return false;
  if (!isStaff(profile)) return false;
  if (profile.role === 'super_admin') return true;
  // Existing administrators retain their operational access until permissions are assigned.
  return canAction(profile, permission, 'view');
}
export function canAction(profile, module, operation) {
  if (!Object.hasOwn(permissions, module) || !operations.includes(operation) || !isStaff(profile)) return false;
  if (profile.role === 'super_admin') return true;
  // Legacy accounts retain their existing modules without inheriting new privileges.
  if (!Object.hasOwn(profile,'permissions')) return ['dashboard','products','categories','collections','orders','payments',
    'customers','content','settings','coupons','reviews','newsletter','campaigns'].includes(module);
  if (!Array.isArray(profile.permissions)) return false;
  return profile.permissions.includes(module) ||
    (profile.permissions.includes(module + '.view') && profile.permissions.includes(module + '.' + operation));
}
