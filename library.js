// The manual bibliography is a separate overlay. It never changes the tree or a reviewed grade.
const LIBKEY='pubplant.library.v3.'+PAYLOAD.fingerprint.slice(0,16);
const dialog=$('manager'), species=all.filter(n=>n.isLeaf);
const families=new Map(PAYLOAD.families.map(f=>[f.latin,byId.get(f.uid)]));
let library={}, savedLib=true;
const updateInfo=PAYLOAD.literature.update||{};
function paperKey(r){
 const url=safeURL(r.url);
 const doi=url.match(/^https?:\/\/(?:dx\.)?doi\.org\/([^?#]+)/i);
 if(doi)return 'doi:'+doi[1].toLowerCase();
 if(url)return url.replace(/\/$/,'');
 return 't:'+titleKey(r);
}
function titleKey(r){return String(r.title||'').toLowerCase().replace(/[\s.,，。:：!！?-]+/g,'');}
function samePaper(a,b){
 const pmid=r=>String(r.pubmed||String(r.url||'').match(/(?:pubmed\.ncbi\.nlm\.nih\.gov\/|europepmc\.org\/article\/MED\/)(\d+)/i)?.[1]||'');
 return paperKey(a)===paperKey(b)||Boolean(pmid(a)&&pmid(a)===pmid(b))||Boolean(titleKey(a)&&titleKey(a)===titleKey(b)&&(!safeURL(a.url)||!safeURL(b.url)));
}
function paperList(n){
 const base=n.assemblyRecords||[], extras=Object.values(library).filter(p=>p.uid===n.uid);
 return [...base,...extras.filter(r=>!base.some(x=>samePaper(x,r)))];
}
function cleanPaper(r){
 const n=byId.get(r.uid);
 if(!n?.isLeaf||n.name!==r.latin||!r.title?.trim()||!Object.hasOwn(LEVELS,r.level))throw Error('缺少物种、标题或有效等级');
 const obj={uid:n.uid,latin:n.name,review:'user-paper',level:r.level,url:safeURL(r.url),checked:null};
 if(r.url&&!obj.url)throw Error('请填写有效的 DOI 或网页链接');
 for(const [k,len] of Object.entries({title:1000,date:10,journal:400,material:500,evidence:4000,abstract:14000,updatedAt:40})){
   obj[k]=String(r[k]||'').trim().slice(0,len);
 }
 if(obj.date&&!isDate(obj.date))throw Error('日期格式应为 YYYY、YYYY-MM 或 YYYY-MM-DD');
 return obj;
}
function isDate(s){
 if(!/^(?:18|19|20)\d\d(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/.test(s))return false;
 return s.length<10||new Date(s+'T00:00Z').toISOString().slice(0,10)===s;
}
function storeLib(){
 try{localStorage.setItem(LIBKEY,JSON.stringify(library));savedLib=true;}
 catch{savedLib=false;message('本地存储不可用，请导出备份或独立 HTML。');}
}
function mergeLibrary(obj,save=true){
 if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('文献备份格式不正确');
 const merged={...library};
 for(const [id,item] of Object.entries(obj)){
   if(!/^p-[0-9a-f-]{10,64}$/i.test(id))throw Error('补录标识无效');
   const r=cleanPaper(item);
   if(merged[id]&&merged[id].updatedAt>=r.updatedAt)continue;
   if(Object.entries(merged).some(([other,x])=>id!==other&&r.uid===x.uid&&samePaper(r,x)))continue;
   merged[id]=r;
 }
 library=merged;if(save)storeLib();
}
try{
 mergeLibrary(JSON.parse($('embedded-library').textContent),false);
 mergeLibrary(JSON.parse(localStorage.getItem(LIBKEY)||'{}'),false);
}catch{savedLib=false;message('文献备份读取异常，请检查存储并导出备份。');}
function feedPanel(){
 const u=updateInfo;
 return `<div class="feed"><div class="row apart"><b>文献动态</b><span class="small">PubMed · ${esc(u.end||PAYLOAD.annotationDate)}</span></div>
 <div class="metrics"><div><strong>${u.newArticles||0}</strong>新增论文</div><div><strong>${u.affected||0}</strong>关联物种</div><div><strong>${Object.keys(library).length}</strong>手动补录</div></div>
 <button id="showLatest" class="primary">查看本次新增</button> <button id="showManual">我的补录</button></div>
 <p class="small">新增按入库批次统计，可能含早期发表的文章。题名和文摘匹配仍需核对。</p>`;
}
$('detail').addEventListener('click',e=>{
 if(e.target.id==='showLatest')browse('batch');
 if(e.target.id==='showManual')browse('mine');
});
function paint(){
 if(selected&&!$('editPanel')?.dataset.dirty)details(byId.get(selected));else if(!selected)welcome();
}
function panel(title,body){
 dialog.innerHTML=`<div class="bar"><h2 id="panelTitle">${esc(title)}</h2><button id="dismiss" aria-label="关闭">×</button></div><section>${body}<p id="notice" role="status"></p></section>`;
 dialog.scrollTop=0;
 $('dismiss').onclick=()=>dialog.close();
 if(!dialog.open)dialog.showModal();
}
dialog.onclose=()=>{if(!dialog.open)dialog.replaceChildren();};
function notify(s){if($('notice'))$('notice').textContent=s;}
function rowsFor(mode,uid){
 let rows=[];
 const batch=new Set((updateInfo.links||[]).map(([id,pmid])=>id+':'+pmid));
 for(const n of species){
  if(uid&&uid!==n.uid)continue;
  if(mode!=='mine')for(const r of n.assemblyRecords||[]){
   if(mode==='batch'&&!batch.has(n.uid+':'+r.pubmed))continue;
   if(mode==='auto'&&!r.addedAt)continue;
   rows.push({r,n});
  }
 }
 if(['all','mine'].includes(mode))for(const [id,r] of Object.entries(library)){
   if(!uid||r.uid===uid)rows.push({r,id,n:byId.get(r.uid)});
 }
 return rows.sort((a,b)=>String(b.r.date||'').localeCompare(String(a.r.date||'')));
}
function browse(initial='all',uid=''){
 const n=byId.get(uid);
 panel(n?'物种文献 · '+(cname(n)||n.name):'文献库',`
 <div class="row"><select id="listMode" aria-label="文献来源"><option value="all">全部文献</option><option value="batch">本次新增关联</option><option value="auto">历次增量</option><option value="mine">我的补录</option></select>
 <input type="search" id="queryPapers" placeholder="题名、DOI、物种、科名"><button id="addInList" class="primary">＋ 添加文章</button></div>
 <div class="row apart" id="pager"><span class="small" id="resultSize"></span><div><button id="prevPage">上一页</button> <button id="nextPage">下一页</button></div></div>
 <div id="results"></div>`);
 $('listMode').value=initial;
 let page=0, rows=rowsFor(initial,uid),size=12;
 function draw(){
  const q=$('queryPapers').value.trim().toLowerCase();
  const filtered=q?rows.filter(({n,r})=>[n.name,cname(n),n.family,cname(families.get(n.family)||{}),r.title,r.url,r.journal,r.material,r.pubmed].join(' ').toLowerCase().includes(q)):rows;
  const pages=Math.max(1,Math.ceil(filtered.length/size));page=Math.min(page,pages-1);
  $('resultSize').textContent=`${filtered.length} 条物种关联 · 按发表日期降序 · ${page+1} / ${pages} 页`;
  $('prevPage').disabled=page===0;$('nextPage').disabled=page+1>=pages;
  const out=$('results');out.replaceChildren();
  if(!filtered.length)out.textContent='暂无匹配记录。可切换来源或手动补录。';
  for(const {n,r,id} of filtered.slice(page*size,(page+1)*size)){
   const wrap=document.createElement('article'),url=safeURL(r.url);
   const dup=id&&(n.assemblyRecords||[]).some(x=>samePaper(x,r));
   wrap.innerHTML=`<div class="row apart"><button class="species">${esc(cname(n)||n.name)} · ${esc(n.name)}</button><small>${esc(r.date||'日期未录')}</small></div>
   <h3>${url?`<a target="_blank" rel="noopener" href="${esc(url)}">${esc(r.title)}</a>`:esc(r.title)}</h3>
   <small>${esc(r.journal)} ${r.pubmed?' · PMID '+esc(r.pubmed):''}</small><div class="row">
   <span class="pill">${esc(LABELS[r.review])}</span><span class="pill">${esc(LEVELS[r.level])}</span>${dup?'<small>系统已有同篇记录，保留个人备注</small>':''}
   <button class="paperBtn">${id?'编辑补录':'查看详情'}</button></div>`;
   wrap.querySelector('.species').onclick=()=>{
    dialog.close();$('familyFilter').value='';fillFamilies();$('scope').value='full';scope='full';render();
    $('search').value=n.name;find();const i=hits.findIndex(h=>h.n.uid===n.uid);if(i>=0){at=i;locate();}
   };
   wrap.querySelector('.paperBtn').onclick=()=>paperForm(n,r,id||'view',()=>browse($('listMode')?.value||initial,uid));
   out.append(wrap);
  }
  dialog.scrollTop=0;
 }
 $('prevPage').onclick=()=>{page--;draw();};$('nextPage').onclick=()=>{page++;draw();};
 $('queryPapers').oninput=()=>{page=0;draw();};
 $('listMode').onchange=()=>{initial=$('listMode').value;rows=rowsFor(initial,uid);page=0;draw();};
 $('addInList').onclick=()=>paperForm(n);draw();
}
function storageNote(){
 return '<p class="small">补录和校准只保存在当前浏览器，不会上传到 GitHub。换浏览器或切换域名前请导出备份。</p>';
}
function paperForm(n,r={},id='',back=null){
 const view=id==='view';
 panel(view?'文献详情':id?'编辑补录':'添加文章',`
 <div class="row apart"><small>${view?'系统题录只读，可通过文献库中的标题访问原文。':'手动补录保留为待核，组装等级可在物种节点单独校准。'}</small>${back?'<button id="back">返回列表</button>':''}</div>
 <label>关联物种 *<input id="paperSpecies" placeholder="输入中文名或学名并选择" value="${esc(n?.name||'')}" list="taxa" autocomplete="off" ${view?'readonly':''}></label><datalist id="taxa"></datalist>
 <label>DOI、PMID 或原文网址</label><div class="row"><input aria-label="DOI、PMID 或原文网址" id="paperURL" value="${esc(r.url||'')}" placeholder="10.… / PMID 编号 / https://…" ${view?'readonly':''}>
 </div>
 <label>论文题目 *<textarea id="paperTitle" maxlength="1000" ${view?'readonly':''}>${esc(r.title)}</textarea></label>
 <div class="pair"><label>发表日期<input id="paperDate" maxlength="10" value="${esc(r.date)}" placeholder="YYYY-MM-DD 或 YYYY" ${view?'readonly':''}></label><label>期刊<input id="paperJournal" value="${esc(r.journal)}" maxlength="400" ${view?'readonly':''}></label></div>
 <div class="pair"><label>组装等级<select id="paperLevel" ${view?'disabled':''}>${Object.entries(LEVELS).map(([k,v])=>`<option value="${k}" ${(r.level||'unknown')===k?'selected':''}>${esc(v)}</option>`).join('')}</select></label>
 <label>材料 / 版本<input id="paperMaterial" maxlength="500" value="${esc(r.material)}" ${view?'readonly':''}></label></div>
 <label>依据与备注<textarea id="paperNote" maxlength="4000" ${view?'readonly':''}>${esc(r.evidence)}</textarea></label>
 ${view?'':`<label>摘要或原文片段（可选）<textarea id="abstract" maxlength="14000" placeholder="可粘贴原文作为个人笔记">${esc(r.abstract)}</textarea></label>${storageNote()}`}
 ${view?'':`<div class="row"><button id="savePaper" class="primary">保存文章</button>${id?'<button id="removePaper">删除此条</button>':''}</div>`}`);
 if(back)$('back').onclick=back;
 const input=$('paperSpecies');
 const match=()=>{
  const s=input.value.toLowerCase().trim();
  return species.filter(x=>x.name.toLowerCase()===s||cname(x)&&cname(x)===s);
 };
 input.oninput=()=>{
  const q=input.value.trim().toLowerCase();
  $('taxa').replaceChildren(...species.filter(x=>(x.name+' '+cname(x)).toLowerCase().includes(q)).slice(0,40).map(x=>new Option(cname(x),x.name)));
 };
 if(view)return;
 $('savePaper').onclick=()=>{
  try{
   const matches=match();if(matches.length!==1)throw Error('请从树中选择唯一的物种，重名时请填写完整学名。');
   const node=matches[0];let url=$('paperURL').value.trim();
   if(/^(?:PMID\s*:\s*)?\d{1,10}$/i.test(url))url='https://pubmed.ncbi.nlm.nih.gov/'+url.match(/\d+/)[0]+'/';
   const item=cleanPaper({uid:node.uid,latin:node.name,url,title:$('paperTitle').value.trim(),journal:$('paperJournal').value,date:$('paperDate').value,level:$('paperLevel').value,material:$('paperMaterial').value,evidence:$('paperNote').value,abstract:$('abstract').value,updatedAt:new Date().toISOString()});
   if((node.assemblyRecords||[]).some(x=>samePaper(x,item))&&!(id&&library[id].uid===node.uid&&samePaper(library[id],item)))throw Error('该物种已有相同论文。请在节点中校准或补充备注。');
   if(Object.entries(library).some(([key,v])=>key!==id&&v.uid===node.uid&&samePaper(v,item)))throw Error('该物种已补录这篇文章，请到“我的补录”编辑。');
   library[id||'p-'+crypto.randomUUID()]=item;storeLib();dialog.close();paint();
   message(savedLib?'文章已保存，可在“文献库 → 我的补录”查看。':'存储不足，请导出备份。');
  }catch(e){notify(e.message);}
 };
 if(id)$('removePaper').onclick=()=>{if(confirm('删除这条手动补录？系统文献和校准将保留。')){delete library[id];storeLib();dialog.close();paint();message('已删除补录。');}};
}

$('articles').onclick=()=>browse();
$('newPaper').onclick=()=>paperForm(byId.get(selected)?.isLeaf?byId.get(selected):null);
$('settings').onclick=()=>panel('更新与个人数据',`
 <h3>文献检索 · ${esc(PAYLOAD.annotationDate)}</h3>
 <p>本网站通过 GitHub Actions 定期从 PubMed 检索基因组组装论文。最近一次筛选了 ${updateInfo.screened||0} 条题录，新增 ${updateInfo.newArticles||0} 篇。</p>
 <p>检索包含延迟收录的文献。查看“文献库 → 历次增量”可浏览以往更新，点击题名可追溯来源。请根据论文正文核对组装对象、完成度和品种信息。</p>
 <h3>个人补录与校准</h3>${storageNote()}
 ${document.querySelector('script[data-cf-beacon]')?'<p>本站使用 <a href="https://www.cloudflare.com/web-analytics/" target="_blank" rel="noopener">Cloudflare Web Analytics</a> 统计页面浏览量、访问来源和加载性能。站内搜索词、个人补录和校准内容不会作为统计事件上报。</p>':''}
 <p>此页面不收集模型密钥。需要 API 辅助判读时，请在本地版中操作。</p>`);
$('dates').textContent='文献检索 '+PAYLOAD.annotationDate+' · PubMed';
startViewer();
