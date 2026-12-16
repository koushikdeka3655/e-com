export const permissions = {
  dashboard: 'Dashboard', products: 'Products', categories: 'Categories', collections: 'Collections', orders: 'Orders',
  payments: 'Payment verification', customers: 'Customers', content: 'Homepage and SEO',
  settings: 'Store settings', coupons: 'Coupons', reviews: 'Reviews',
  newsletter: 'Subscribers', campaigns: 'Email campaigns and sender settings',
};

export const isStaff = (profile) => !!profile && !profile.archived &&
  ['admin', 'super_admin'].includes(profile.role);

export function can(profile, permission) {
  if (!Object.hasOwn(permissions, permission)) return false;
  if (!isStaff(profile)) return false;
  if (profile.role === 'super_admin') return true;
  // Existing administrators retain their operational access until permissions are assigned.
  return !Object.hasOwn(profile,"permissions") ||
    (Array.isArray(profile.permissions) && profile.permissions.includes(permission));
}
