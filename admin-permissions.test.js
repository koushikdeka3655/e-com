import test from 'node:test';
import assert from 'node:assert/strict';
import { can, isStaff, permissions } from './admin-permissions.js';
import { requirePermission, requireSuper } from './admin-access.mjs';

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
