import { $, $$, esc, input } from './ui.js';
const keys=['variants','sizes','colors'];
const row = v => '<div class="variant-row studio-card" data-variant="'+esc(v.id || crypto.randomUUID())+'">'+
  keys.map(k=>input('sv-'+k,k,v.selection?.[k] || '')).join('')+
  input('sv-stock','Stock',v.stock??0,'required min="0" step="1"','number')+
  input('sv-price','List price override (₹)',v.price,'min="1" step="1"','number')+
  input('sv-sku','SKU',v.sku,'maxlength="100"')+input('sv-barcode','Barcode',v.barcode,'maxlength="100"')+
  '<button type="button" class="under" data-remove-variant>Remove variant</button></div>';
export function variantFields(product={}) {
  return '<fieldset><legend>Variant inventory</legend><p>Enter matching option names from the fields above. Stock is summed across variant rows.</p>'+
    '<div id="variant-rows">'+(product.stockVariants || []).map(row).join('')+'</div><button type="button" class="btn outline" id="add-variant">Add variant</button></fieldset>';
}
export function bindVariants(form) {
  $('#add-variant',form).onclick=()=>$('#variant-rows',form).insertAdjacentHTML('beforeend',row({}));
  $('#variant-rows',form).onclick=e=>{const b=e.target.closest('[data-remove-variant]');if(b && confirm('Remove this variant row?')) b.closest('[data-variant]').remove();};
  const update=()=>{const n=Number(form.elements.price.value),d=Number(form.elements.discountPercent.value);
    form.elements.sellingPreview.value=Math.round(n*(1-d/100));};
  form.elements.sellingPreview.oninput=()=>{
    const price=Number(form.elements.price.value),selling=Number(form.elements.sellingPreview.value);
    if(price>0 && selling>0 && selling<=price) {
      form.elements.discountPercent.value=Math.round((1-selling/price)*10000)/100;
      form.elements.sellingPreview.setCustomValidity(Number(form.elements.discountPercent.value)>99?'Discount cannot exceed 99%.':'');
    } else form.elements.sellingPreview.setCustomValidity('Selling price must be between 1 and MRP.');
  };
  const refresh=()=>{form.elements.sellingPreview.setCustomValidity('');update();};
  form.elements.price.oninput=refresh;form.elements.discountPercent.oninput=refresh;update();
}
export function readVariants(form,options) {
  return $$('[data-variant]',form).map(r=>{
    const get=k=>$('[name="sv-'+k+'"]',r).value.trim();
    const selection=Object.fromEntries(keys.filter(k=>options[k].length).map(k=>[k,get(k)]));
    return {id:r.dataset.variant,selection,stock:Number(get('stock')),price:get('price')?Number(get('price')):null,sku:get('sku'),barcode:get('barcode')};
  });
}
