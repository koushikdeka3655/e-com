import test from 'node:test';
import assert from 'node:assert/strict';
import { can, isStaff, permissions } from './admin-permissions.js';
import { requirePermission, requireSuper } from './admin-access.mjs';
import { storePath, studioRoute } from './studio-routes.js';

test('roles and explicit permissions fail closed', () => {
  assert.equal(isStaff(null),false);
  assert.equal(can({role:'customer'},'products'),false);
  assert.equal(can({role:'super_admin',archived:true},'products'),false);
  assert.equal(can({role:'super_admin'},'unknown'),false);
  for (const p of Object.keys(permissions)) assert.equal(can({role:'super_admin'},p),true);
  assert.equal(can({role:'admin',permissions:[]},'products'),false);
  assert.equal(can({role:'admin',permissions:null},'products'),false);
  assert.equal(can({role:'admin',permissions:'products'},'products'),false);
  assert.equal(can({role:'admin',permissions:['products']},'products'),true);
  assert.equal(can({role:'admin',permissions:['products']},'orders'),false);
  assert.equal(can({role:'admin'},'products'),true);
  assert.throws(()=>requirePermission({role:'customer'},'products'),{code:'permission-denied'});
  assert.throws(()=>requireSuper({role:'admin'}),{code:'permission-denied'});
  assert.doesNotThrow(()=>requireSuper({role:'super_admin'}));
});

test('Super Admin console and store workspace have separate routes', () => {
  assert.deepEqual(studioRoute('/admin', 'super_admin'), {area:'console',page:'super'});
  assert.deepEqual(studioRoute('/admin/admins', 'super_admin'), {area:'console',page:'admins'});
  assert.deepEqual(studioRoute('/admin/store', 'super_admin'), {area:'store',page:'overview'});
  assert.deepEqual(studioRoute('/admin/store/products', 'super_admin'), {area:'store',page:'products'});
  assert.equal(storePath('products', 'super_admin'), '/admin/store/products');
  assert.equal(storePath('products', 'admin'), '/admin/products');
  assert.equal(studioRoute('/admin/admins', 'admin'), null);
  assert.equal(studioRoute('/admin/store/products', 'admin'), null);
  assert.equal(studioRoute('/admin/store/admins', 'super_admin'), null);
  assert.equal(studioRoute('/admin', 'customer'), null);
  assert.deepEqual(studioRoute('/admin/products', 'super_admin'), {area:'store',page:'products'});
});
