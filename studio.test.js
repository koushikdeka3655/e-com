import test from 'node:test';
import assert from 'node:assert/strict';
import { canAction, validPermission } from './admin-permissions.js';
import { dateRange, metrics } from './studio-metrics.js';
import { stockChange, validateVariants } from './stock.js';
import { quote } from './commerce.js';

test('granular permissions require view and the requested operation',()=>{
  const p={role:'admin',permissions:['products.view','products.edit']};
  assert.equal(canAction(p,'products','view'),true);
  assert.equal(canAction(p,'products','edit'),true);
  assert.equal(canAction(p,'products','delete'),false);
  assert.equal(canAction({...p,permissions:['products.edit']},'products','edit'),false);
  for(const v of ['products.','products.edit.extra','unknown.view',null]) assert.equal(validPermission(v),false);
  for(const v of ['products','products.view','products.export']) assert.equal(validPermission(v),true);
});
test('IST ranges and real metrics handle empty and refunded orders',()=>{
  const now=Date.parse('2026-12-17T01:00:00Z'), r=dateRange('today',null,null,now);
  assert.equal(new Date(r.start).toISOString(),'2026-12-16T18:30:00.000Z');
  assert.throws(()=>dateRange('custom','2026-02-30','2026-03-01',now));
  const orders=[{id:'a',userId:'u',createdAt:r.start+100,status:'Delivered',paymentStatus:'Paid',totalAmount:118,subtotal:100,items:[{title:'Dress',qty:1,unitCost:40}]},
    {id:'b',userId:'u',createdAt:r.start+200,status:'Pending',paymentStatus:'Awaiting payment',totalAmount:200}];
  const m=metrics(orders,[{id:'p',stock:2}], [{id:'u',role:'customer',createdAt:r.start}],r);
  assert.equal(m.current.revenue,118); assert.equal(m.current.orders,2); assert.equal(m.grossProfit,60);
  assert.equal(m.lowCount,1); assert.equal(m.customers,1);
  assert.deepEqual(m.newReturning.map(x=>x.label).sort(),['New','Returning']);
  assert.equal(metrics([],[],[],r).grossProfit,null);
});
test('variant stock and price are authoritative and reversible',()=>{
  const p={title:'Dress',price:1000,discountPercent:10,stock:3,sizes:['S','M'],stockVariants:[
    {id:'s',selection:{sizes:'S'},stock:1,price:null},{id:'m',selection:{sizes:'M'},stock:2,price:1200}]};
  validateVariants(p);
  const q=quote([{productId:'p',qty:2,selection:{sizes:'M'}}],new Map([['p',p]]),{gstPercent:0,shippingCharge:0});
  assert.equal(q.items[0].unitPrice,1080); assert.equal(q.items[0].stockVariantId,'m');
  const changed={...p,...stockChange(p,q.items,-1)};
  assert.equal(changed.stock,1);
  assert.deepEqual(stockChange(changed,q.items,1),{stock:p.stock,stockVariants:p.stockVariants});
  assert.throws(()=>quote([{productId:'p',qty:2,selection:{sizes:'S'}}],new Map([['p',p]]),{gstPercent:0,shippingCharge:0}));
  assert.throws(()=>validateVariants({...p,stock:7}));
  assert.throws(()=>stockChange(p,[{qty:1}],1));
});



import { csv, parseCsv } from './studio-csv.js';
test('CSV quotes, newlines and formula cells are safe',()=>{
  const result=parseCsv(csv([['title','stock'],['Dress, "silk"\nblue',5],['=SUM(A1)',0]]));
  assert.equal(result[0].title,'Dress, "silk"\nblue');
  assert.equal(result[1].title,"'=SUM(A1)");
  assert.throws(()=>parseCsv('a,a\n1,2'));
  assert.throws(()=>parseCsv('a\n"unclosed'));
});
test('mixed product GST and scoped discounts are calculated server-side',()=>{
  const products=new Map([
    ['a',{title:'A',price:100,stock:2,categorySlug:'a',gstPercent:5}],
    ['b',{title:'B',price:200,stock:2,categorySlug:'b',gstPercent:18}]
  ]);
  const q=quote([{productId:'a',qty:1},{productId:'b',qty:1}],products,
    {gstPercent:18,shippingCharge:50,freeShippingThreshold:9999},
    {active:true,type:'fixed',amount:20,productIds:['a'],minimum:0});
  assert.equal(q.discount,20);
  assert.equal(q.items[0].taxableValue,80);
  assert.equal(q.items[1].taxableValue,200);
  assert.equal(q.gst,40);
  assert.equal(q.totalAmount,370);
});
