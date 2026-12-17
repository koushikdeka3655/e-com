import { $, $$, esc, img, input, modal, close, busy, toast, refresh, compressImageFile, watchPage } from './ui.js';
import { call } from './firebase.js';
import { canAction } from './admin-permissions.js';
const labels={categories:'Categories',new:'New arrivals',trending:'Trending',bestSeller:'Best sellers',banner:'Campaign banner',
  curated:'Curated edit',limited:'Limited editions',featured:'Featured products',story:'Brand story',shopLook:'Shop the look',reviews:'Reviews'};
const area=(name,label,value='')=>'<label>'+esc(label)+'<textarea name="'+name+'" rows="3">'+esc(value)+'</textarea></label>';
const row=(kind,v={})=>'<div class="cms-row studio-card" data-kind="'+kind+'">'+
  (kind==='navigation'?input('label','Label',v.label,'required maxlength="80"')+input('path','Store path',v.path,'required placeholder="/shop"'):
  kind==='pages'?input('slug','Page slug',v.slug,'required pattern="[a-z0-9-]+"')+input('title','Page title',v.title,'required maxlength="150"')+area('body','Page content',v.body):
  input('title','Headline',v.title,'required maxlength="150"')+input('subtitle','Subtitle',v.subtitle,'maxlength="300"')+input('image','Image URL',v.image))+
  '<button type="button" class="under" data-remove-row>Remove</button></div>';
export async function cmsPage(profile) {
  const state=await call('studioCMSGet'), c=state.content, editable=canAction(profile,'content','edit');
  const body='<p>Save a private draft, preview changes and publish when ready.</p><form id="cms-form" class="stack">'+
    '<fieldset><legend>Brand</legend>'+input('logo','Logo image URL',c.logo)+input('favicon','Favicon image URL',c.favicon)+area('footer','Footer text',c.footer)+'</fieldset>'+
    '<fieldset><legend>Homepage</legend>'+input('announcement','Announcement',c.announcement)+input('bannerText','Campaign banner headline',c.bannerText)+input('bannerImage','Campaign banner image URL',c.bannerImage)+
    '<h3>Hero slides</h3><div id="cms-hero">'+c.heroSlides.map(v=>row('hero',v)).join('')+'</div><button type="button" class="btn outline" data-add="hero">Add slide</button>'+
    '<h3>Section order</h3><p>Drag sections or use the move buttons.</p><div id="cms-sections">'+c.sections.map(k=>
      '<div class="cms-section" draggable="true" data-section="'+esc(k)+'"><span>'+esc(labels[k]||k)+'</span><button type="button" class="under" data-move="-1">Up</button><button type="button" class="under" data-move="1">Down</button></div>').join('')+'</div></fieldset>'+
    '<fieldset><legend>Navigation menu</legend><div id="cms-navigation">'+c.navigation.map(v=>row('navigation',v)).join('')+'</div><button type="button" class="btn outline" data-add="navigation">Add link</button></fieldset>'+
    '<fieldset><legend>Pages</legend><div id="cms-pages">'+c.pages.map(v=>row('pages',v)).join('')+'</div><button type="button" class="btn outline" data-add="pages">Add page</button></fieldset>'+
    '<fieldset><legend>SEO</legend>'+input('seoTitle','Homepage SEO title',c.seoTitle,'maxlength="150"')+area('seoDescription','Homepage description',c.seoDescription)+'</fieldset>'+
    '<button type="button" class="btn outline" id="open-cms-preview">Open storefront preview</button><details><summary>Live preview</summary><div id="cms-preview" class="studio-card"></div></details>'+
    (editable?'<button class="btn" type="submit">Save draft</button><button type="button" class="btn outline" id="publish-cms">Publish saved draft</button>':'')+'</form>';
  return {body,bind:()=>{
    const f=$('#cms-form');let version=state.version, saved=state.hasDraft, dragging;
    const containers={hero:'#cms-hero',navigation:'#cms-navigation',pages:'#cms-pages'};
    const readRows=kind=>$$(containers[kind]+' .cms-row',f).map(r=>Object.fromEntries($$('input,textarea',r).map(el=>[el.name,el.value.trim()])));
    const read=()=>({logo:f.elements.logo.value.trim(),favicon:f.elements.favicon.value.trim(),footer:f.elements.footer.value,
      announcement:f.elements.announcement.value,bannerText:f.elements.bannerText.value,bannerImage:f.elements.bannerImage.value.trim(),
      seoTitle:f.elements.seoTitle.value,seoDescription:f.elements.seoDescription.value,
      navigation:readRows('navigation'),pages:readRows('pages'),heroSlides:readRows('hero'),sections:$$('[data-section]',f).map(x=>x.dataset.section)});
    const preview=()=>{const v=read(), hero=v.heroSlides[0]||{};
      $('#cms-preview').innerHTML='<strong>'+esc(v.announcement)+'</strong><p>'+v.navigation.map(n=>esc(n.label)).join(' · ')+'</p>'+
        (hero.image?'<img class="cms-preview-image" src="'+img(hero.image)+'" alt="">':'')+'<h2>'+esc(hero.title || 'VELORA')+'</h2><p>'+esc(hero.subtitle)+'</p>'+
        '<p>'+v.sections.map(k=>esc(labels[k]||k)).join(' → ')+'</p>';};
    let channel;
    $('#open-cms-preview').onclick=()=>{
      try {
        const token=crypto.randomUUID();
        if(channel) channel.close();
        channel=new BroadcastChannel('velora-cms-'+token);
        sessionStorage.setItem('velora:cmsPreview',JSON.stringify({token,content:read()}));
        const tab=window.open('/?studioPreview='+token,'_blank');
        sessionStorage.removeItem('velora:cmsPreview');
        if(!tab){channel.close();throw Error('Allow pop-ups to open the preview.');}
        tab.opener=null;
      }catch(e){toast(e.message);}
    };
    watchPage(()=>channel?.close());
    f.oninput=()=>{saved=false;preview();channel?.postMessage(read());};
    f.onclick=e=>{const add=e.target.closest('[data-add]'), remove=e.target.closest('[data-remove-row]'), move=e.target.closest('[data-move]');
      if(add){const kind=add.dataset.add;$(containers[kind]).insertAdjacentHTML('beforeend',row(kind));saved=false;}
      if(remove && confirm('Remove this item from the draft?')){remove.closest('.cms-row').remove();saved=false;preview();}
      if(move){const el=move.closest('[data-section]'),other=Number(move.dataset.move)<0?el.previousElementSibling:el.nextElementSibling;
        if(other){el.parentNode.insertBefore(el,Number(move.dataset.move)<0?other:other.nextSibling);saved=false;preview();}}
    };
    f.ondragstart=e=>{dragging=e.target.closest('[data-section]');};
    f.ondragover=e=>{if(e.target.closest('[data-section]'))e.preventDefault();};
    f.ondrop=e=>{const target=e.target.closest('[data-section]');if(dragging && target && dragging!==target){e.preventDefault();target.before(dragging);saved=false;preview();}dragging=null;};
    f.onsubmit=e=>{e.preventDefault();busy(f,async()=>{await call('studioCMSSave',{content:read(),version,confirm:true});saved=true;toast('Private draft saved.');});};
    if($('#publish-cms'))$('#publish-cms').onclick=async()=>{if(!saved)return toast('Save the current draft first.');
      if(!confirm('Publish the saved content to the storefront?'))return;
      try{const r=await call('studioCMSPublish',{version,confirm:true});version=r.version;saved=false;toast('Content published.');}catch(e){toast(e.message);}};
    if(!editable)$$('input,textarea,button',f).forEach(el=>el.disabled=true);
    preview();
  }};
}
export async function mediaPage(profile) {
  const media=await call('studioMediaList');
  return {body:(canAction(profile,'media','create')?'<form id="media-form" class="stack">'+input('name','Image name','','required maxlength="150"')+
    '<label>Image file<input type="file" name="file" accept="image/jpeg,image/png,image/webp"></label>'+input('url','Or HTTPS image URL','','','url')+'<button class="btn">Add media</button></form>':'')+
    '<div class="studio-charts">'+media.map(m=>'<article class="studio-card"><img class="cms-preview-image" src="'+img(m.url)+'" alt=""><strong>'+esc(m.name)+'</strong><p><button class="under" data-copy-media="'+esc(m.id)+'">Copy image reference</button></p>'+
    (canAction(profile,'media','delete')?'<button class="under" data-delete-media="'+esc(m.id)+'">Remove</button>':'')+'</article>').join('')+'</div>'+
    (!media.length?'<p>No media saved.</p>':''),
    bind:()=>{const f=$('#media-form');if(f) f.onsubmit=e=>{e.preventDefault();busy(f,async d=>{
      const file=f.elements.file.files[0];if(file && (!file.type.startsWith('image/') || file.size>12000000))throw Error('Choose an image under 12 MB.');
      const url=file?await compressImageFile(file,1200,.75):d.url;
      await call('studioMediaSave',{name:d.name,url,confirm:true});toast('Media saved.');refresh();
    });};
    $$('[data-copy-media]').forEach(b=>b.onclick=async()=>{const url=media.find(m=>m.id===b.dataset.copyMedia).url;
      try{await navigator.clipboard.writeText(url);toast('Image reference copied.');}catch{modal('Image reference','<textarea readonly>'+esc(url)+'</textarea>');}});
    $$('[data-delete-media]').forEach(b=>b.onclick=async()=>{if(!confirm('Remove this library entry? Published copies remain unchanged.'))return;
      try{await call('studioMediaDelete',{id:b.dataset.deleteMedia,confirm:true});refresh();toast('Media removed.');}catch(e){toast(e.message);}});
  }};
}
