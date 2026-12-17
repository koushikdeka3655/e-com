// Run only against a disposable demo project. No production credentials required.
import { initializeApp, deleteApp } from "firebase/app";
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc, runTransaction } from "firebase/firestore";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { initializeApp as initAdmin } from "firebase-admin/app";
import { getFirestore as adminDb } from "firebase-admin/firestore";
import { getAuth as adminAuth } from "firebase-admin/auth";
import assert from "node:assert/strict";
import sharp from "sharp";

const projectId = "demo-velora";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8180";
const db = adminDb(initAdmin({ projectId }));
const apps = [];
async function invoke(data, user) {
  const headers = { "Content-Type": "application/json" };
  if (user) headers.Authorization = "Bearer " + (await user.getIdToken());
  const response = await fetch("http://127.0.0.1:5199/api/store", {
    method: "POST",
    headers,
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(30000),
  });
  const { result, error } = await response.json();
  if (error) {
    assert.equal(response.ok, false);
    throw Object.assign(new Error(error.message), { code: error.status, httpStatus: response.status });
  }
  assert.equal(response.status, 200);
  return result;
}
async function customer() {
  const id = crypto.randomUUID(),
    app = initializeApp({ projectId, apiKey: "demo-only" }, id);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const client = getFirestore(app);
  connectFirestoreEmulator(client, "127.0.0.1", 8180);
  const email = id + "@example.test";
  const password=crypto.randomUUID();
  let { user } = await createUserWithEmailAndPassword(auth, email, password);
  const { uid } = user;
  const profile = doc(client, "users", uid);
  const data = { uid, email, name: "Test", role: "customer", addresses: [] };
  await assert.rejects(setDoc(profile, { ...data, role: "admin" }), { code: "permission-denied" });
  await setDoc(profile, data);
  await assert.rejects(updateDoc(profile, { role: "admin" }), { code: "permission-denied" });
  await updateDoc(profile, { name: "Customer" });
  return {
    uid,
    client,
    signIn: async () => { ({user}=await signInWithEmailAndPassword(auth,email,password)); },
    verify: async () => {
      await adminAuth().updateUser(uid, {emailVerified:true});
      await user.getIdToken(true);
    },
    invoke: (data) => invoke(data, user),
  };
}
try {
  const a = await customer(),
    b = await customer(),
    pid = crypto.randomUUID();
  await db.doc("settings/store").set({
    shippingCharge: 99,
    gstPercent: 18,
    freeShippingThreshold: 1000,
    upiId: "test@example",
    merchantName: "Test Merchant",
  });
  await db
    .doc("products/" + pid)
    .set({ title: "Test", price: 800, stock: 3, variants: ["M", "L"], discountPercent: 10 });
  await assert.rejects(updateDoc(doc(a.client, "products", pid), { stock: 100 }), {
    code: "permission-denied",
  });
  const items = [{ productId: pid, qty: 2, variant: "M", unitPrice: 1 }];
  for (const u of [a, b]) await setDoc(doc(u.client, "carts", u.uid), { items });
  const shippingAddress = {
    fullName: "Test Name",
    phone: "9876543210",
    street: "Test road",
    city: "Kolkata",
    state: "West Bengal",
    pincode: "700001",
  };
  const payload = {
    action: "place",
    items,
    shippingAddress,
    expected: 1699,
    paymentMethod: "UPI",
    id: crypto.randomUUID(),
  };
  await assert.rejects(setDoc(doc(a.client, "orders", payload.id), { userId: a.uid }), {
    code: "permission-denied",
  });
  await assert.rejects(invoke({ ...payload, uid: a.uid, role: "admin" }), {
    code: "UNAUTHENTICATED",
    httpStatus: 401,
  });
  const q = await a.invoke({ action: "quote", items });
  assert.equal(q.totalAmount, 1699);
  await assert.rejects(a.invoke({ ...payload, expected: 1 }), /total has changed/);
  const order = await a.invoke(payload);
  assert.equal(order.totalAmount, 1699);
  assert.equal((await a.invoke(payload)).id, order.id);
  await assert.rejects(b.invoke({ ...payload, id: crypto.randomUUID() }), /Insufficient stock/);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 1);
  console.log("PASS server price, quantity, stock, idempotency and checkout");
  const owned = doc(a.client, "orders", order.id);
  assert.equal((await getDoc(owned)).data().items[0].unitPrice, 720);
  await assert.rejects(getDoc(doc(b.client, "orders", order.id)), { code: "permission-denied" });
  await assert.rejects(updateDoc(owned, { paymentStatus: "Verified" }), { code: "permission-denied" });
  await assert.rejects(a.invoke({ action: "manage", id: order.id, decision: "Verified" }), {
    code: "PERMISSION_DENIED",
  });
  const before = (await getDoc(owned)).data();
  assert.equal(before.paymentStatus, "Awaiting payment");
  assert.equal(before.merchantName, "Test Merchant");
  assert.equal(before.upiId, "test@example");
  const image = (
    await sharp({ create: { width: 38, height: 64, channels: 3, background: "white" } })
      .png()
      .toBuffer()
  ).toString("base64");
  const proof = { action: "proof", id: order.id, image };
  await assert.rejects(a.invoke({ ...payload, paymentMethod: "COD" }), /reference already used/);
  await assert.rejects(b.invoke(proof), /not awaiting/);
  await assert.rejects(a.invoke({ ...proof, image: "" }), /valid JPG/);
  await assert.rejects(a.invoke({ ...proof, image: "YWJj" }), /valid JPG/);
  await assert.rejects(a.invoke({ ...proof, utr: "123" }), /transaction reference/);
  const { proofId } = await a.invoke(proof);
  const submitted = (await getDoc(owned)).data();
  assert.equal(submitted.paymentStatus, "Pending Verification");
  assert.equal(submitted.utrNumber, "");
  assert.ok(submitted.paymentSubmittedAt.seconds);
  assert.equal(submitted.proofId, proofId);
  assert.equal(submitted.paymentScreenshot, undefined);
  await assert.rejects(a.invoke(proof), /not awaiting/);
  const read = { action: "receipt", id: order.id, proofId };
  const receipt = (await a.invoke(read)).image;
  assert.match(receipt, /^data:image\/webp;base64,/);
  await assert.rejects(b.invoke(read), { code: "PERMISSION_DENIED" });
  const privateDoc = db.doc("_receipts/" + order.id);
  const saved = (await privateDoc.get()).data();
  assert.equal(saved.userId, a.uid);
  assert.equal(saved.proofId, proofId);
  assert.ok(saved.submittedAt.seconds);
  assert.ok(saved.bytes.length <= 850 * 1024);
  assert.equal(saved.bytes.toString("base64"), receipt.split(",")[1]);
  await db.doc("users/" + b.uid).update({ role: "admin" });
  await assert.rejects(b.invoke({action:"adminDashboard"}), {code:"PERMISSION_DENIED"});
  await b.verify();
  await assert.rejects(a.invoke({action:"adminDashboard"}), {code:"PERMISSION_DENIED"});
  await db.doc("users/" + b.uid).update({permissions:["dashboard"]});
  assert.ok((await b.invoke({action:"adminDashboard"})).orders >= 1);
  await assert.rejects(b.invoke({action:"adminWrite",group:"products",operation:"update",id:pid,data:{archived:true}}), {code:"PERMISSION_DENIED"});
  await assert.rejects(b.invoke({action:"adminListStaff"}), {code:"PERMISSION_DENIED"});
  await assert.rejects(b.invoke({action:"rulesGet"}), {code:"PERMISSION_DENIED"});
  await assert.rejects(updateDoc(doc(b.client,"products",pid),{stock:100}), {code:"permission-denied"});
  await db.doc("users/" + b.uid).update({permissions:["dashboard","payments","orders","products"]});
  assert.ok((await b.invoke({action:"adminListStores"})).some(s=>s.id==="velora"));
  await assert.rejects(b.invoke({action:"adminStoreWrite",name:"Unauthorized"}), {code:"PERMISSION_DENIED"});
  assert.equal((await b.invoke(read)).image, receipt);
  for (const { client } of [a, b]) {
    const privateRef = doc(client, "_receipts", order.id);
    await assert.rejects(getDoc(privateRef), { code: "permission-denied" });
    await assert.rejects(setDoc(privateRef, { proofId: "invalid" }), { code: "permission-denied" });
  }
  await assert.rejects(updateDoc(doc(b.client, "orders", order.id), { paymentStatus: "Payment Verified" }), {
    code: "permission-denied",
  });
  console.log("PASS authenticated upload, private Firestore receipts and pending status");
  const manage = { action: "manage", id: order.id, proofId };
  await assert.rejects(b.invoke({ ...manage, status: "Delivered" }), /bank credit/);
  await assert.rejects(b.invoke({ ...manage, decision: "Rejected" }), /reason/);
  await b.invoke({ ...manage, decision: "Rejected", reason: "Please include the transaction time." });
  const rejected = (await getDoc(owned)).data();
  assert.equal(rejected.paymentStatus, "Rejected");
  assert.equal(rejected.status, "Pending");
  assert.match(rejected.rejectionReason, /transaction time/);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 1);
  const utr = crypto.randomUUID().replaceAll("-", "");
  const newProof = await a.invoke({ ...proof, utr });
  assert.notEqual(newProof.proofId, proofId);
  assert.equal((await privateDoc.get()).data().proofId, newProof.proofId);
  await assert.rejects(b.invoke({ ...manage, decision: "Verified" }), /changed/);
  await assert.rejects(b.invoke(read), /changed/);
  const approve = { ...manage, decision: "Verified", proofId: newProof.proofId };
  await b.invoke(approve);
  await assert.rejects(b.invoke(approve), /already reviewed/);
  const verified = (await getDoc(owned)).data();
  assert.equal(verified.paymentStatus, "Payment Verified");
  assert.equal(verified.utrNumber, utr.toUpperCase());
  assert.equal(verified.paymentReviewedBy, b.uid);
  await assert.rejects(b.invoke({action:"manage",id:order.id,status:"Delivered"}),/next status/);
  for (const status of ["Packed","Shipped","Out for delivery","Delivered"])
    await b.invoke({action:"manage",id:order.id,status});
  await a.invoke({ action: "review", id: order.id, productId: pid, comment: "Test review", rating: 4 });
  console.log("PASS rejection and resubmission, stale decision, approval, delivery and verified review");

  const single = [{ ...items[0], qty: 1 }];
  const cod = { ...payload, items: single, paymentMethod: "COD", id: crypto.randomUUID(), expected: 949 };
  await db.doc("settings/store").update({ upiId: "", codEnabled: true });
  await setDoc(doc(a.client, "carts", a.uid), { items: single });
  const [first, second] = await Promise.all([a.invoke(cod), a.invoke(cod)]);
  assert.equal(first.id, second.id);
  const codDoc = doc(a.client, "orders", cod.id);
  const unpaid = (await getDoc(codDoc)).data();
  assert.equal(unpaid.paymentStatus, "Unpaid – Cash on Delivery");
  assert.equal(unpaid.upiId, null);
  assert.equal(unpaid.proofId, undefined);
  assert.equal((await db.doc("_receipts/" + cod.id).get()).exists, false);
  assert.equal(unpaid.totalAmount, 949);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 0);
  await assert.rejects(a.invoke({ ...proof, id: cod.id }), /not awaiting/);
  const collect = { action: "manage", id: cod.id, decision: "Collected" };
  await assert.rejects(b.invoke(collect), /delivered/);
  for (const status of ["Confirmed","Processing","Packed","Shipped","Out for delivery","Delivered"])
    await b.invoke({action:"manage",id:cod.id,status});
  await assert.rejects(a.invoke(collect), { code: "PERMISSION_DENIED" });
  await b.invoke(collect);
  await assert.rejects(b.invoke(collect), /unpaid/);
  assert.equal((await getDoc(codDoc)).data().paymentStatus, "Paid");
  console.log("PASS COD without UPI settings, concurrent retries, delivery and one-time admin collection");

  // A fresh shopper keeps the stale-cart check independent of the checkout rate limit.
  const shopper = await customer();
  await db.doc("products/" + pid).update({ stock: 1 });
  await setDoc(doc(shopper.client, "carts", shopper.uid), { items: single });
  const pending = { ...cod, id: crypto.randomUUID() };
  await shopper.invoke(pending);
  const remove = { action: "deleteOrder", id: pending.id, status: "Pending", paymentStatus: "Unpaid – Cash on Delivery" };
  await assert.rejects(shopper.invoke(remove), { code: "PERMISSION_DENIED" });
  await assert.rejects(b.invoke({ ...remove, status: "Delivered" }), /Order changed/);
  await b.invoke(remove);
  await b.invoke(remove);
  assert.equal((await db.doc("orders/" + pending.id).get()).exists, false);
  assert.equal((await db.doc("products/" + pid).get()).data().stock, 1);
  assert.equal((await db.doc("_deletedOrders/" + pending.id).get()).data().order.userId, shopper.uid);
  await assert.rejects(getDoc(doc(b.client, "_deletedOrders", pending.id)), { code: "permission-denied" });
  await assert.rejects(shopper.invoke(pending), /reference already used/);
  console.log("PASS admin-only order deletion, private audit, stock restoration and retry safety");
  await setDoc(doc(shopper.client, "carts", shopper.uid), { items: single });
  const removeProduct = (client) => runTransaction(client, async (tx) => {
    const product = doc(client, "products", pid);
    assert.equal((await tx.get(product)).data().stock, 1);
    tx.delete(product);
  });
  await assert.rejects(removeProduct(shopper.client), { code: "permission-denied" });
  const history = (await getDoc(owned)).data();
  const currentReceipt = { ...read, proofId: newProof.proofId };
  const paidProof = await a.invoke(currentReceipt);
  await assert.rejects(removeProduct(b.client), {code:"permission-denied"});
  await b.invoke({action:"adminWrite",group:"products",operation:"delete",id:pid,confirm:true});
  assert.ok((await db.collection("_adminAudit").get()).size > 0);
  await assert.rejects(getDoc(doc(b.client,"_adminAudit","private")), {code:"permission-denied"});
  assert.equal((await db.doc("products/" + pid).get()).exists, false);
  assert.deepEqual((await getDoc(owned)).data(), history);
  assert.equal((await getDoc(codDoc)).data().paymentStatus, "Paid");
  assert.deepEqual(await a.invoke(currentReceipt), paidProof);
  const stale = { ...cod, id: crypto.randomUUID() };
  await assert.rejects(shopper.invoke(stale), /Check product and quantity/);
  assert.equal((await db.doc("orders/" + stale.id).get()).exists, false);
  console.log("PASS admin-only product deletion, preserved payments and stale-cart rejection");
  await db.doc("users/" + b.uid).update({role:"super_admin"});
  await assert.rejects(b.invoke({action:"rulesGet"}), {code:"FAILED_PRECONDITION"});
  const storeName = "Store " + crypto.randomUUID();
  const store = await b.invoke({action:"adminStoreWrite",name:storeName});
  assert.ok((await b.invoke({action:"adminListStores"})).some(s=>s.id===store.id && s.name===storeName));
  await assert.rejects(b.invoke({action:"adminStoreWrite",name:storeName.toUpperCase()}), /already exists/);
  await b.invoke({action:"adminStoreWrite",id:store.id,name:storeName+" renamed"});
  await assert.rejects(getDoc(doc(b.client,"_stores",store.id)), {code:"permission-denied"});
  const categorySlug = "test-" + crypto.randomUUID();
  const category = await b.invoke({action:"adminWrite",group:"categories",operation:"create",
    data:{name:"Test category",slug:categorySlug,image:""}});
  const product = await b.invoke({action:"adminWrite",group:"products",operation:"create",
    data:{title:"Test product",slug:"test-" + crypto.randomUUID(),categorySlug,price:100,stock:4,images:[],storeId:store.id}});
  await assert.rejects(b.invoke({action:"adminWrite",group:"products",operation:"update",id:product.id,
    data:{storeId:"missing-store"}}), /Choose an existing store/);
  await db.doc("users/" + b.uid).update({role:"admin"});
  await assert.rejects(b.invoke({action:"adminWrite",group:"products",operation:"update",id:product.id,data:{storeId:"velora"}}), {code:"PERMISSION_DENIED"});
  await assert.rejects(b.invoke({action:"adminDraftSave",productId:product.id,expectedStock:4,confirm:true,
    data:{title:"Draft",slug:"draft",categorySlug,price:100,stock:4,storeId:"velora"}}), {code:"PERMISSION_DENIED"});
  await db.doc("users/" + b.uid).update({role:"super_admin"});
  await assert.rejects(b.invoke({action:"adminWrite",group:"products",operation:"update",id:product.id,
    data:{stock:3},expected:{stock:5}}), /Record changed/);
  await b.invoke({action:"adminWrite",group:"products",operation:"update",id:product.id,data:{stock:3},expected:{stock:4}});
  const collection = await b.invoke({action:"adminWrite",group:"collections",operation:"create",
    data:{name:"Test collection",slug:"collection-" + crypto.randomUUID(),productIds:[product.id],image:"",description:""}});
  assert.ok((await db.doc("collections/"+collection.id).get()).exists);
  await assert.rejects(b.invoke({action:"adminWrite",group:"categories",operation:"update",id:category.id,data:{archived:true}}), /Move products/);
  await b.invoke({action:"adminWrite",group:"settings",operation:"update",id:"store",section:"content",data:{seoTitle:"Test SEO"}});
  const newEmail = crypto.randomUUID() + "@example.test";
  await b.invoke({action:"adminManageStaff",email:newEmail,permissions:["products"],confirm:true});
  const newUid = (await adminAuth().getUserByEmail(newEmail)).uid;
  assert.deepEqual((await db.doc("users/"+newUid).get()).data().permissions,["products"]);
  assert.ok((await b.invoke({action:"adminListStaff"})).some(u=>u.id===newUid));
  await assert.rejects(b.invoke({action:"adminManageStaff",id:b.uid,permissions:[],confirm:true}), /own role/);
  await b.invoke({action:"adminManageStaff",id:newUid,permissions:["orders"],confirm:true});
  await b.invoke({action:"adminManageStaff",id:newUid,permissions:[],remove:true,confirm:true});
  assert.equal((await db.doc("users/"+newUid).get()).data().role,"customer");
  await assert.rejects(b.invoke({action:"adminWrite",group:"settings",operation:"update",id:"store",section:"content",data:{upiId:"evil@example"}}));
  await b.invoke({action:"adminCustomerAccess",id:a.uid,archived:true,confirm:true});
  assert.equal((await adminAuth().getUser(a.uid)).disabled,true);
  await b.invoke({action:"adminCustomerAccess",id:a.uid,archived:false,confirm:true});
  assert.equal((await adminAuth().getUser(a.uid)).disabled,false);
  assert.ok((await b.invoke({action:"adminAudit"})).some(e=>e.action==="admin.permissions"));
  assert.ok((await b.invoke({action:"adminAudit"})).some(e=>e.action==="adminListStaff" && e.actor===b.uid));
  console.log("PASS super admin grants, scoped permissions, customer access and audit");
  const role=await b.invoke({action:"studioSaveRole",name:"Test inventory",permissions:["inventory.view","inventory.edit"],confirm:true});
  assert.ok((await b.invoke({action:"studioRoles"})).some(r=>r.id===role.id));
  await b.invoke({action:"adminManageStaff",id:newUid,roleId:role.id,permissions:[],confirm:true});
  assert.deepEqual((await db.doc("users/"+newUid).get()).data().permissions,["inventory.view","inventory.edit"]);
  await assert.rejects(b.invoke({action:"studioDeleteRole",id:role.id,confirm:true}),/Reassign/);
  await b.invoke({action:"adminManageStaff",id:newUid,permissions:[],remove:true,confirm:true});
  await b.invoke({action:"studioDeleteRole",id:role.id,confirm:true});
  const inventory=await b.invoke({action:"studioInventory"});
  assert.ok(inventory.some(p=>p.id===product.id));
  await b.invoke({action:"studioAdjustStock",id:product.id,expected:3,stock:5,reason:"Counted stock",confirm:true});
  await assert.rejects(b.invoke({action:"studioAdjustStock",id:product.id,expected:3,stock:4,reason:"Stale count",confirm:true}),/Stock changed/);
  assert.ok((await b.invoke({action:"studioStockHistory"})).some(x=>x.productId===product.id));
  const draft=await b.invoke({action:"adminDraftSave",productId:product.id,expectedStock:5,confirm:true,
    data:{title:"Draft title",slug:"draft-test",categorySlug,price:110,stock:5,costPrice:45}});
  assert.notEqual((await db.doc("products/"+product.id).get()).data().title,"Draft title");
  await b.invoke({action:"adminDraftPublish",id:draft.id,confirm:true});
  const published=(await db.doc("products/"+product.id).get()).data();
  assert.equal(published.title,"Draft title"); assert.equal(published.costPrice,undefined);
  assert.equal((await db.doc("_productCosts/"+product.id).get()).data().costPrice,45);
  await assert.rejects(getDoc(doc(b.client,"_productCosts",product.id)),{code:"permission-denied"});
  await a.signIn();
  await a.verify();
  const analytics=await b.invoke({action:"studioAnalytics",range:"last30"});
  assert.ok(analytics.current.orders>0);
  await assert.rejects(a.invoke({action:"studioAnalytics",range:"last30"}),{code:"PERMISSION_DENIED"});
  await b.invoke({action:"studioBulkProducts",confirm:true,rows:[{id:product.id,expectedStock:5,expectedPrice:110,
    data:{title:"Bulk title",categorySlug,price:120,stock:6}}]});
  assert.equal((await db.doc("products/"+product.id).get()).data().stock,6);
  console.log("PASS private drafts, cost isolation, granular roles, inventory, analytics and bulk import");
  await assert.rejects(a.invoke({action:"studioBackupPage",collection:"products",confirm:true}),{code:"PERMISSION_DENIED"});
  await assert.rejects(b.invoke({action:"studioBackupPage",collection:"_mailConfig",confirm:true}));
  {
  const batch=db.batch();
  for(let i=0;i<52;i++) batch.set(db.doc("_studioMedia/export-test-"+String(i).padStart(2,"0")),{name:"Test "+i});
  await batch.commit();
  const first=await b.invoke({action:"studioBackupPage",collection:"_studioMedia",confirm:true});
  assert.ok(first.next && first.rows.length===50);
  const second=await b.invoke({action:"studioBackupPage",collection:"_studioMedia",cursor:first.next,cutoff:first.cutoff,confirm:true});
  assert.equal(second.next,null);
  assert.equal(new Set([...first.rows,...second.rows].map(x=>x.id)).size,52);
  console.log("PASS super-admin-only paginated business export and secret exclusion");
  }

  await db.doc("settings/store").set({gstin:"27ABCDE1234F1Z5",businessState:"Maharashtra",businessAddress:"Test business address",storeName:"VELORA"},{merge:true});
  const inv=await b.invoke({action:"studioInvoiceIssue",id:order.id,placeOfSupply:"Maharashtra",hsns:["6109"],confirm:true});
  assert.ok(inv.number.startsWith("VL/"));
  const invoice=(await a.invoke({action:"studioInvoiceRead",id:order.id})).invoice;
  assert.equal(invoice.tax.cgst+invoice.tax.sgst+invoice.tax.igst+invoice.tax.utgst,invoice.gst);
  await assert.rejects(b.invoke({action:"studioInvoiceIssue",id:order.id,placeOfSupply:"Maharashtra",hsns:["6109"],confirm:true}),/already issued/);
  await a.invoke({action:"requestReturn",id:order.id,reason:"Size does not fit",confirm:true});
  await assert.rejects(a.invoke({action:"studioReturns"}),{code:"PERMISSION_DENIED"});
  await b.invoke({action:"studioResolveReturn",id:order.id,state:"Approved",reason:"Approved by store",confirm:true});
  await b.invoke({action:"studioResolveReturn",id:order.id,state:"Received",reason:"Received and inspected",restock:false,confirm:true});
  assert.equal((await db.doc("orders/"+order.id).get()).data().status,"Returned");
  await b.invoke({action:"studioAddOrderNote",id:order.id,note:"Internal test note"});
  assert.equal((await b.invoke({action:"studioOrderNotes",id:order.id})).length,1);
  const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
  const expense=await b.invoke({action:"studioSaveExpense",name:"Courier expense",category:"Shipping",amount:50,date:today,confirm:true});
  await b.invoke({action:"studioCloseExpenses",range:"today",confirm:true});
  let finance=await b.invoke({action:"studioFinance",range:"today"});
  assert.equal(finance.expenseTotal,50); assert.equal(finance.expensesReconciled,true);
  await b.invoke({action:"studioDeleteExpense",id:expense.id,confirm:true});
  finance=await b.invoke({action:"studioFinance",range:"today"});
  assert.equal(finance.expensesReconciled,false);
  const cms=await b.invoke({action:"studioCMSGet"});
  await b.invoke({action:"studioCMSSave",version:cms.version,content:{...cms.content,announcement:"Test announcement"},confirm:true});
  await b.invoke({action:"studioCMSPublish",version:cms.version,confirm:true});
  assert.equal((await db.doc("settings/store").get()).data().announcement,"Test announcement");
  const media=await b.invoke({action:"studioMediaSave",name:"Test image",url:"https://example.test/image.webp",confirm:true});
  await b.invoke({action:"studioMediaDelete",id:media.id,confirm:true});
  console.log("PASS return workflow, invoices, private notes, finance reconciliation, CMS and media");


} finally {
  await Promise.all(apps.map(deleteApp));
  await db.terminate();
}
