import { randomUUID } from 'node:crypto';
import { check, validId } from './commerce.js';
import { requirePermission, audit } from './admin-access.mjs';
export const cmsActions=new Set(['studioCMSGet','studioCMSSave','studioCMSPublish','studioMediaList','studioMediaSave','studioMediaDelete']);
const text=(x,n)=>typeof x==='string' && x.length<=n;
const image=x=>text(x,820000) && (!x || /^https:\/\/[^\s]+$/i.test(x) || /^\/(?!\/)[\w.-]+\.(webp|png|jpg|jpeg)$/i.test(x) || /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(x));
const sections=['categories','new','trending','bestSeller','banner','curated','limited','featured','story','shopLook','reviews'];
const safePath=x=>text(x,200) && /^\/(?:shop(?:\?sort=new)?|story|privacy|terms|shipping|returns|page\/[a-z0-9-]+|category\/[\p{L}\d_-]+|collection\/[\p{L}\d_-]+)?$/u.test(x);
function validate(c) {
  check(c && typeof c==='object' && Object.keys(c).every(k=>['logo','favicon','footer','navigation','pages','sections','heroSlides','announcement','bannerText','bannerImage','seoTitle','seoDescription'].includes(k)),'Invalid CMS fields.');
  check(image(c.logo || '') && image(c.favicon || '') && image(c.bannerImage || '') &&
    text(c.footer || '',2000) && text(c.announcement || '',300) && text(c.bannerText || '',150) &&
    text(c.seoTitle || '',150) && text(c.seoDescription || '',500),'Invalid site content.');
  check(Array.isArray(c.navigation) && c.navigation.length<=20 && c.navigation.every(n=>text(n.label,80) && n.label && safePath(n.path)),'Invalid navigation.');
  check(Array.isArray(c.pages) && c.pages.length<=30 && c.pages.every(p=>/^[a-z0-9-]{1,80}$/.test(p.slug) && text(p.title,150) && text(p.body,30000)) &&
    new Set(c.pages.map(p=>p.slug)).size===c.pages.length,'Invalid pages.');
  check(Array.isArray(c.sections) && c.sections.length===sections.length && new Set(c.sections).size===sections.length &&
    c.sections.every(s=>sections.includes(s)),'Invalid section order.');
  check(Array.isArray(c.heroSlides) && c.heroSlides.length<=8 && c.heroSlides.every(s=>text(s.title,150) && text(s.subtitle,300) && image(s.image || '')),'Invalid hero slides.');
  check(Buffer.byteLength(JSON.stringify(c),'utf8')<900000,'Content exceeds Firestore size limit.');
}
export const defaultCMS=(s={})=>({logo:'',favicon:'',footer:'',navigation:[{label:'New Arrivals',path:'/shop?sort=new'},{label:'Our Story',path:'/story'}],
  pages:[],sections:[...sections],heroSlides:s.heroSlides || [],announcement:s.announcement || '',bannerText:s.bannerText || '',
  bannerImage:s.bannerImage || '',seoTitle:s.seoTitle || '',seoDescription:s.seoDescription || ''});
export async function cmsAction(d,uid,{db,ref,stamp}) {
  const profile=(await ref('users',uid).get()).data();
  const module=d.action.startsWith('studioMedia')?'media':'content';
  const op=['studioCMSGet','studioMediaList'].includes(d.action)?'view':d.action==='studioMediaSave'?'create':d.action==='studioMediaDelete'?'delete':'edit';
  requirePermission(profile,module,op);
  if(d.action==='studioCMSGet') {
    const [live,draft]=await Promise.all([ref('settings','store').get(),ref('_cmsDrafts','store').get()]);
    const store=live.data() || {};
    return {content:draft.data()?.content || store.cms || defaultCMS(store),version:store.cmsVersion || 0,hasDraft:draft.exists,
      hiddenSections:store.hiddenSections || []};
  }
  if(d.action==='studioMediaList') return (await db.collection('_studioMedia').orderBy('createdAt','desc').limit(200).get()).docs.map(x=>({...x.data(),id:x.id,createdAt:x.data().createdAt?.toMillis?.() || null}));
  if(d.action==='studioMediaSave') {
    check(d.confirm===true && text(d.name,150) && d.name.trim() && image(d.url) && d.url,'Invalid media.');
    return db.runTransaction(async tx=>{
      requirePermission((await tx.get(ref('users',uid))).data(),'media','create');
      const id=randomUUID();tx.create(ref('_studioMedia',id),{name:d.name.trim(),url:d.url,createdAt:stamp()});
      audit(tx,db,stamp,uid,'media.create',id);return {ok:true,id};
    });
  }
  if(d.action==='studioMediaDelete') {
    check(d.confirm===true && validId(d.id),'Confirm media removal.');
    return db.runTransaction(async tx=>{
      requirePermission((await tx.get(ref('users',uid))).data(),'media','delete');
      const r=ref('_studioMedia',d.id);check((await tx.get(r)).exists,'Media unavailable.');
      tx.delete(r);audit(tx,db,stamp,uid,'media.delete',d.id);return {ok:true};
    });
  }
  check(d.confirm===true && Number.isInteger(d.version),'Confirm content changes.');
  if(d.action==='studioCMSSave') validate(d.content);
  return db.runTransaction(async tx=>{
    requirePermission((await tx.get(ref('users',uid))).data(),'content','edit');
    const liveRef=ref('settings','store'), live=(await tx.get(liveRef)).data() || {};
    const draftRef=ref('_cmsDrafts','store'), draft=(await tx.get(draftRef)).data();
    check((live.cmsVersion || 0)===d.version,'Published content changed. Reload before saving.');
    if(d.action==='studioCMSSave') tx.set(draftRef,{content:d.content,baseVersion:d.version,updatedAt:stamp(),actor:uid});
    else {
      check(draft && draft.baseVersion===d.version,'Save a current draft before publishing.');
      validate(draft.content);
      const c=draft.content;
      tx.set(liveRef,{cms:c,cmsVersion:d.version+1,heroSlides:c.heroSlides,announcement:c.announcement,bannerText:c.bannerText,
        bannerImage:c.bannerImage,seoTitle:c.seoTitle,seoDescription:c.seoDescription,updatedAt:stamp()},{merge:true});
      tx.delete(draftRef);
    }
    audit(tx,db,stamp,uid,d.action,'store');return {ok:true,version:d.action==='studioCMSPublish'?d.version+1:d.version};
  });
}
