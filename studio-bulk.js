import { $, esc, modal, close, busy, toast, refresh } from './ui.js';
import { call } from './firebase.js';
import { parseCsv, downloadCsv } from './studio-csv.js';
const fields=['id','title','categorySlug','price','discountPercent','stock','sku','barcode','hsn','gstPercent','lowStockThreshold'];
export async function exportProducts() {
  try {
    const products=await call('studioProductExport');
    downloadCsv('velora-products',[fields,...products.map(p=>fields.map(k=>p[k] ?? ''))]);
  } catch(e){toast(e.message);}
}
export function importProducts(existing) {
  modal('Import products','<form id="csv-import" class="stack"><p>Use up to 100 rows. Include id, title, categorySlug, price and stock columns. Leave id blank to create a product.</p>'+
    '<label>CSV file<input type="file" name="file" accept=".csv,text/csv" required></label><button class="btn">Preview import</button></form>');
  const f=$('#csv-import');
  f.onsubmit=e=>{e.preventDefault();busy(f,async()=>{
    const file=f.elements.file.files[0];if(!file || file.size>1000000)throw Error('Choose a CSV under 1 MB.');
    const parsed=parseCsv(await file.text());
    if(!parsed.length || parsed.length>100)throw Error('Import 1 to 100 rows.');
    const rows=parsed.map(r=>{
      if(Object.keys(r).some(k=>!fields.includes(k))) throw Error('Unknown CSV column.');
      const current=r.id ? existing.find(p=>p.id===r.id) : null;
      if(r.id && !current)throw Error('Unknown product ID: '+r.id);
      const data={title:r.title?.trim(),categorySlug:r.categorySlug?.trim(),price:Number(r.price),stock:Number(r.stock)};
      if(!r.price || !r.stock)throw Error('Price and stock are required.');
      for(const k of ['discountPercent','gstPercent','lowStockThreshold']) if(r[k]!==undefined && r[k]!=='')data[k]=Number(r[k]);
      for(const k of ['sku','barcode','hsn']) if(r[k]!==undefined)data[k]=r[k].trim();
      return {id:r.id || '',data,...(current?{expectedStock:current.stock,expectedPrice:current.price}:{})};
    });
    modal('Confirm product import','<div class="stack"><p>'+rows.length+' rows will be applied. Existing products with matching IDs will be updated.</p>'+
      '<div class="table-wrap"><table><thead><tr><th>Action</th><th>Product</th><th>Price</th><th>Stock</th></tr></thead><tbody>'+
      rows.map(r=>'<tr><td>'+(r.id?'Update':'Create')+'</td><td>'+esc(r.data.title)+'</td><td>'+esc(r.data.price)+'</td><td>'+esc(r.data.stock)+'</td></tr>').join('')+
      '</tbody></table></div><form id="confirm-import"><button class="btn">Confirm import</button></form></div>');
    const confirmForm=$('#confirm-import');confirmForm.onsubmit=ev=>{ev.preventDefault();busy(confirmForm,async()=>{
      await call('studioBulkProducts',{rows,confirm:true});close();toast('Products imported.');refresh();
    });};
  });};
}
