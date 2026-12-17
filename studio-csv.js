export const csvCell = value => {
  let s=String(value ?? '');
  if (/^[\s=+@-]/.test(s)) s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
};
export const csv = rows => rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
export function parseCsv(text) {
  if (typeof text!=='string' || text.length>1000000) throw Error('CSV must be under 1 MB.');
  text=text.replace(/^\uFEFF/,'');
  const rows=[];let row=[],field='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted) { if(c==='"') {if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}} else field+=c; }
    else if(c==='"' && !field && !closed) quoted=true;
    else if(c===',') {row.push(field);field='';closed=false;}
    else if(c==='\n' || c==='\r') {if(c==='\r' && text[i+1]==='\n')i++;row.push(field);if(row.some(Boolean))rows.push(row);row=[];field='';closed=false;}
    else {if(closed || c==='"')throw Error('Invalid CSV quoting.');field+=c;}
  }
  if(quoted)throw Error('Unclosed CSV quote.');
  if(field || row.length || closed){row.push(field);if(row.some(Boolean))rows.push(row);}
  const headers=rows.shift() || [];
  if(new Set(headers).size!==headers.length)throw Error('Duplicate CSV columns.');
  return rows.map(r=>{if(r.length!==headers.length)throw Error('CSV rows must match the header.');return Object.fromEntries(headers.map((h,i)=>[h,r[i]]));});
}
export function downloadCsv(name,rows) {
  const a=document.createElement('a'), url=URL.createObjectURL(new Blob(['\uFEFF'+csv(rows)],{type:'text/csv;charset=utf-8'}));
  a.href=url;a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
