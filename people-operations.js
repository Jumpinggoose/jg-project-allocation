'use strict';
(async()=>{
 const root=document.getElementById('opsRoot'),cfg=window.JG_SUPABASE,sb=window.supabase.createClient(cfg.url,cfg.publishableKey);
 const management=['piyush@jumpinggoose.com','tuhin@jumpinggoose.com','supriya@jumpinggoose.com','theo@jumpinggoose.com','midhun@jumpinggoose.com','accounts@jumpinggoose.com'];
 let viewerId='',fullHR=false,canAssets=false,reporting=[];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c]));
 const date=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
 const fmt=v=>v?String(v).slice(0,10):'—';
 const message=(m,error=false)=>{const el=document.getElementById('opsMessage');if(el){el.className=error?'ops-error':'ops-success';el.textContent=m;}};
 let staff=[],assets=[],history=[],tasks=[],tab=new URLSearchParams(location.search).get('tab')==='assets'?'assets':'lifecycle',editing=null,loading=false,search='',employeeFilter='';
 const member=id=>staff.find(x=>x.member_id===id)?.display_name||id||'—';
 const options=(value,arr)=>arr.map(([v,t])=>'<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(t)+'</option>').join('');
 const people=value=>options(value,[['','Unassigned'],...staff.filter(x=>x.active).map(x=>[x.member_id,x.display_name||x.member_id])]);
 // Asset tags are permanent identifiers. Increment the highest existing number for each category.
 const assetTypes=[['Laptop','LAP'],['Desktop','DES'],['Monitor','MON'],['Keyboard','KEY'],['Mouse','MOU'],['Tablet','TAB'],['Phone','PHN'],['Camera','CAM'],['Hard Drive / SSD','SSD'],['Headphones','HDP'],['Printer','PRN'],['Accessories','ACC'],['Other','OTH']];
 const assetCode=type=>assetTypes.find(([name])=>name===type)?.[1]||String(type||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,3)||'OTH';
 function nextAssetTag(type){
  if(!type)return '';
  const prefix='JG-'+assetCode(type)+'-';
  const values=assets.filter(a=>String(a.asset_tag||'').startsWith(prefix)).map(a=>Number(String(a.asset_tag).slice(prefix.length))).filter(Number.isSafeInteger);
  return prefix+String(Math.max(0,...values)+1).padStart(3,'0');
 }
 const assetTypeOptions=value=>options(value,[['','Select asset type'],...assetTypes.map(([name])=>[name,name]),...(value&&!assetTypes.some(x=>x[0]===value)?[[value,value]]:[])]);

 function filters(rows){const q=search.trim().toLowerCase();return q?rows.filter(x=>Object.values(x).join(' ').toLowerCase().includes(q)||member(x.assigned_member_id||x.member_id).toLowerCase().includes(q)):rows;}
 async function reload(){
  const [a,b,c,d]=await Promise.all([
   sb.from('user_access').select('member_id,display_name,email,active,employment_status,last_working_date,joining_date,title,access_level').order('display_name'),
   canAssets?sb.from('hr_assets').select('*').order('created_at',{ascending:false}):sb.from('hr_assets').select('id,asset_tag,assigned_member_id,status').eq('assigned_member_id',viewerId),
   canAssets?sb.from('hr_asset_history').select('*').order('action_date',{ascending:false}).limit(100):Promise.resolve({data:[],error:null}),
   sb.from('hr_lifecycle_tasks').select('*').order('created_at',{ascending:false})
  ]);
  for(const r of [a,b,c,d])if(r.error)throw r.error;
  staff=(a.data||[]).filter(x=>fullHR||reporting.some(r=>r.member_id===x.member_id&&r.manager_member_id===viewerId));assets=b.data||[];history=c.data||[];tasks=d.data||[];
 }
 const stat=(label,n)=>'<section class="jg-person-card"><div class="ops-subtle">'+label+'</div><div class="ops-stat">'+n+'</div></section>';
 function assetsView(){
  const rows=filters(assets).filter(x=>!employeeFilter||x.assigned_member_id===employeeFilter),active=assets.filter(x=>x.status==='Assigned').length;
  const record=assets.find(x=>x.id===editing)||{};
  return '<div class="jg-person-grid">'+stat('Total assets',assets.length)+stat('Assigned',active)+stat('Available',assets.filter(x=>x.status==='Available').length)+'</div><div class="ops-layout"><section class="jg-person-card"><div class="ops-toolbar"><div><h2>Asset inventory</h2><div class="ops-subtle">Track equipment and who is responsible for it.</div></div><label class="ops-subtle">Employee <select id="opsEmployeeFilter" aria-label="Filter assets by employee">'+options(employeeFilter,[['','All employees'],...staff.map(x=>[x.member_id,x.display_name||x.member_id])])+'</select></label><input class="ops-search" id="opsSearch" type="search" placeholder="Search assets" value="'+esc(search)+'"></div><div class="ops-subtle" style="margin:12px 0">'+(employeeFilter?esc(member(employeeFilter))+' has '+rows.length+' matching assigned asset(s).':'Select an employee to view their currently assigned assets.')+'</div><div class="ops-table-wrap"><table class="ops-table"><thead><tr><th>Asset</th><th>Details</th><th>Status</th><th>Assigned to</th><th>Actions</th></tr></thead><tbody>'+ (rows.map(x=>'<tr><td><strong>'+esc(x.asset_tag)+'</strong><div class="ops-small">'+esc(x.asset_type)+'</div></td><td>'+esc(x.description)+'<div class="ops-small">'+esc([x.brand,x.model].filter(Boolean).join(' · '))+'</div></td><td>'+esc(x.status)+'</td><td>'+esc(member(x.assigned_member_id))+'</td><td><div class="ops-actions"><button type="button" data-edit-asset="'+esc(x.id)+'">Edit</button>'+(x.status==='Assigned'?'<button type="button" data-return-asset="'+esc(x.id)+'">Return</button>':'')+'</div></td></tr>').join('')||'<tr><td colspan="5">No assets found.</td></tr>')+'</tbody></table></div><h2 style="margin-top:24px">Recent activity</h2><div class="ops-table-wrap"><table class="ops-table"><thead><tr><th>Asset</th><th>Action</th><th>Employee</th><th>Date</th></tr></thead><tbody>'+history.slice(0,15).map(h=>'<tr><td>'+esc(assets.find(a=>a.id===h.asset_id)?.asset_tag||'Unknown')+'</td><td>'+esc(h.action)+'</td><td>'+esc(member(h.member_id))+'</td><td>'+esc(fmt(h.action_date))+'</td></tr>').join('')+'</tbody></table></div></section><section class="jg-person-card"><h2>'+(editing?'Update asset':'Add an asset')+'</h2><form class="ops-form" id="assetForm"><label>Asset Tag · Auto-generated<input name="asset_tag" required readonly maxlength="60" placeholder="Select an asset type" title="Generated from the asset type and existing inventory" value="'+esc(editing?record.asset_tag||'':'')+'"></label><label>Type *<select name="asset_type" required>'+assetTypeOptions(record.asset_type||'')+'</select></label><label class="ops-full">Description *<input name="description" required maxlength="250" value="'+esc(record.description||'')+'"></label><label>Brand<input name="brand" maxlength="80" value="'+esc(record.brand||'')+'"></label><label>Model<input name="model" maxlength="80" value="'+esc(record.model||'')+'"></label><label>Serial number<input name="serial_number" maxlength="120" value="'+esc(record.serial_number||'')+'"></label><label>Acquired on<input name="acquired_on" type="date" value="'+esc(record.acquired_on||'')+'"></label><label>Condition<select name="condition">'+options(record.condition||'Good',['New','Good','Needs repair','Damaged','Retired'].map(x=>[x,x]))+'</select></label><label>Status<select name="status">'+options(record.status||'Available',['Available','Assigned','Maintenance','Retired','Lost'].map(x=>[x,x]))+'</select></label><label>Assigned to<select name="assigned_member_id">'+people(record.assigned_member_id||'')+'</select></label><label>Assigned on<input type="date" name="assigned_on" value="'+esc(record.assigned_on||'')+'"></label><label class="ops-full">Notes<textarea name="notes" maxlength="1000">'+esc(record.notes||'')+'</textarea></label><div class="ops-actions ops-full"><button type="submit">Save asset</button>'+(editing?'<button type="button" id="opsCancel">Cancel</button>':'')+'</div></form></section></div>';
 }

 const onboardSteps=[
   ['Confirm employee information','Profile'],
   ['Confirm account access','Access'],
   ['Confirm equipment setup','Assets'],
   ['Complete orientation','Orientation']
 ];
 const exitSteps=[
   ['Confirm work handover','Manager'],
   ['Confirm asset return','Assets'],
   ['Confirm final HR clearance','HR']
 ];
 const actionAllowed=(id,title)=>{
   if(fullHR)return true;
   return reporting.some(r=>r.member_id===id&&r.manager_member_id===viewerId)
     && (title==='Confirm work handover'||title==='Complete orientation');
 };
 const taskFor=(id,type,title)=>tasks.find(t=>t.member_id===id&&t.lifecycle_type===type&&t.task_title===title);
 const completed=(id,type,title)=>{
   const t=taskFor(id,type,title);
   return t?.status==='Completed'||t?.status==='Not applicable';
 };
 const assetCount=id=>assets.filter(a=>a.assigned_member_id===id&&a.status==='Assigned').length;
 // Onboarding should end when its four milestones are complete, not when a
 // fixed number of days passes. Incomplete started checklists remain visible.
 // Legacy employees with no onboarding activity stay in Active.
 const phase=e=>{
   if(e.employment_status==='Notice Period'||e.employment_status==='Exited')return 'exiting';
   const milestones=tasks.filter(t=>t.member_id===e.member_id&&t.lifecycle_type==='Onboarding'
     && onboardSteps.some(([title])=>title===t.task_title));
   const onboardingComplete=onboardSteps.every(([title])=>completed(e.member_id,'Onboarding',title));
   if(onboardingComplete)return 'active';
   if(milestones.length>0)return 'joining';
   const joiningDate=e.joining_date||'';
   const recentThreshold=new Date(Date.now()-45*86400000).toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'});
   return joiningDate&&joiningDate>=recentThreshold?'joining':'active';
 };
 function lifecycleView(){
   const areas=[['joining','Joining'],['active','Active'],['exiting','Exiting']];
   const stage=window.lifecycleStage||'exiting';
   const visible=staff.filter(e=>phase(e)===stage).filter(e=>!search||e.display_name.toLowerCase().includes(search.toLowerCase()));
   const list=visible.map(e=>{
     const steps=stage==='joining'?onboardSteps:stage==='exiting'?exitSteps:[];
     const marked=steps.filter(([title])=>completed(e.member_id,stage==='joining'?'Onboarding':'Exit',title)).length;
     const status=e.employment_status||'Active';
     const assigned=assetCount(e.member_id);
     const cards=steps.map(([title,who])=>{
       const type=stage==='joining'?'Onboarding':'Exit';
       const done=completed(e.member_id,type,title);
       const can=actionAllowed(e.member_id,title);
       const blocked=title==='Confirm asset return'&&assigned>0;
       return '<label class="ops-clearance-row"><span><strong>'+esc(title)+'</strong><small>'+esc(who==='Manager'?'Reporting manager':who==='HR'?'HR clearance':who==='Assets'?(assigned?assigned+' assigned asset(s) outstanding':'No assigned assets outstanding'):who)+'</small></span>'+
       '<input type="checkbox" data-milestone="'+esc(title)+'" data-person="'+esc(e.member_id)+'" data-lifecycle="'+esc(type)+'" '+(done?'checked ':'')+(!can||blocked?'disabled ':'')+'aria-label="'+esc(title)+' for '+esc(e.display_name)+'"></label>';
     }).join('');
     const progress=steps.length?marked+'/'+steps.length+' confirmed':'';
     return '<section class="jg-person-card ops-employee-card"><div class="ops-employee-head"><div><h2>'+esc(e.display_name)+'</h2><p class="ops-subtle">'+esc(e.title||'Team member')+' · '+esc(status)+'</p></div><span class="ops-employee-status">'+esc(progress||status)+'</span></div>'+
       (stage==='exiting'?'<p class="ops-subtle">Last working day: '+esc(fmt(e.last_working_date))+' · System access '+(status==='Exited'?'disabled':'ends automatically after the last working day')+'</p>':'')+
       (stage==='joining'?'<p class="ops-subtle">Joining date: '+esc(fmt(e.joining_date))+'</p>':'')+
       (stage==='active'?'<p class="ops-subtle">The employee profile is active. Work Logs, attendance and reporting continue in their existing sections.</p>':'<div class="ops-clearance">'+cards+'</div>')+
       (stage==='exiting'&&assigned?'<p class="ops-subtle">Return assets using Asset Management before confirming asset clearance.</p>':'')+
       '</section>';
   }).join('');
   return '<div class="ops-toolbar"><div><h2>People lifecycle</h2><p class="ops-subtle">One employee record. Simple joining and exit milestones. No task generation.</p></div>'+
     '<input class="ops-search" id="opsSearch" type="search" placeholder="Find employee" value="'+esc(search)+'"></div>'+
     '<div class="ops-stage-tabs">'+areas.map(([key,name])=>'<button type="button" data-stage="'+key+'" aria-selected="'+(stage===key)+'">'+name+'</button>').join('')+'</div>'+
     '<div class="ops-lifecycle-grid">'+(list||'<section class="jg-person-card"><p class="ops-subtle">No employees in this stage.</p></section>')+'</div>'+
     '<p class="ops-subtle">Employee status, joining dates and reporting managers are maintained in Team Setup. Exit access is disabled automatically after the last working day, independently of outstanding clearances.</p>';
 }
 function render(){
 root.innerHTML='<div class="ops-tabs" role="tablist">'+
   (canAssets?'<button type="button" data-tab="assets" aria-selected="'+(tab==='assets')+'">Asset Management</button>':'')+
   '<button type="button" data-tab="lifecycle" aria-selected="'+(tab==='lifecycle')+'">People Lifecycle</button></div>'+
   '<div id="opsMessage" role="status"></div>'+(tab==='assets'&&canAssets?assetsView():lifecycleView());
 }
 async function toggleMilestone(person,type,title,checked){
   if(!staff.some(e=>e.member_id===person)||!actionAllowed(person,title))throw Error('You are not authorised for this clearance.');
   if(title==='Confirm asset return'&&assetCount(person)>0)throw Error('Return all assigned assets first.');
   const existing=taskFor(person,type,title);
   const status=checked?'Completed':'Pending';
   const payload={status,completed_on:checked?date():null,updated_at:new Date().toISOString()};
   const r=existing?await sb.from('hr_lifecycle_tasks').update(payload).eq('id',existing.id).select('id').single():
     await sb.from('hr_lifecycle_tasks').insert({member_id:person,lifecycle_type:type,task_title:title,...payload}).select('id').single();
   if(r.error)throw r.error;
   await reload();render();message('Clearance updated.');
 }
 async function saveAsset(form){
  const f=new FormData(form),status=String(f.get('status')),assigned=String(f.get('assigned_member_id')||'');
  if(status==='Assigned'&&!assigned)throw Error('Select an employee for an assigned asset.');
  if(status!=='Assigned'&&assigned)throw Error('An employee is selected. Change Status to Assigned or clear the employee.');
  if(status==='Assigned'&&!staff.some(x=>x.member_id===assigned&&x.active))
    throw Error('Select an active employee to assign this asset.');
  const payload={asset_tag:String(f.get('asset_tag')).trim(),asset_type:String(f.get('asset_type')).trim(),description:String(f.get('description')).trim(),brand:String(f.get('brand')||'').trim()||null,model:String(f.get('model')||'').trim()||null,serial_number:String(f.get('serial_number')||'').trim()||null,acquired_on:f.get('acquired_on')||null,condition:f.get('condition'),status,assigned_member_id:status==='Assigned'?assigned:null,assigned_on:status==='Assigned'?(f.get('assigned_on')||date()):null,notes:String(f.get('notes')||'').trim()||null,updated_at:new Date().toISOString()};
  const before=assets.find(x=>x.id===editing);
  let result;
  if(editing){
   // Never change a previously issued tag, even when updating an asset's type.
   payload.asset_tag=before.asset_tag;
   result=await sb.from('hr_assets').update(payload).eq('id',editing).select('id').single();
  }else{
   // The unique constraint protects concurrent saves. Refresh and retry if another
   // manager saved the displayed number first.
   for(let attempt=0;attempt<4;attempt++){
    const fresh=await sb.from('hr_assets').select('asset_tag,asset_type');
    if(fresh.error)throw fresh.error;
    const prefix='JG-'+assetCode(payload.asset_type)+'-';
    const nums=(fresh.data||[]).filter(a=>String(a.asset_tag).startsWith(prefix)).map(a=>Number(String(a.asset_tag).slice(prefix.length))).filter(Number.isSafeInteger);
    payload.asset_tag=prefix+String(Math.max(0,...nums)+1).padStart(3,'0');
    result=await sb.from('hr_assets').insert(payload).select('id').single();
    if(!result.error||result.error.code!=='23505')break;
   }
  }
  if(result.error)throw result.error;
  const action=!before?'Created':before.status==='Assigned'&&status!=='Assigned'?'Returned':(status==='Assigned'&&before.assigned_member_id!==assigned)?'Assigned':status==='Retired'?'Retired':status==='Lost'?'Lost':'Updated';
  const hist=await sb.from('hr_asset_history').insert({asset_id:result.data.id,action,member_id:status==='Assigned'?assigned:before?.assigned_member_id||null,notes:payload.notes});
  if(hist.error)throw Error('Asset saved, but history could not be recorded: '+hist.error.message);
  editing=null;search='';await reload();render();message(status==='Assigned'?'Asset assigned to '+member(assigned)+' and activity recorded.':'Asset saved and activity recorded.');
 }
 async function returnAsset(id){
  const old=assets.find(x=>x.id===id);if(!old||old.status!=='Assigned')return;
  if(!confirm('Mark '+old.asset_tag+' as returned and available?'))return;
  const r=await sb.from('hr_assets').update({status:'Available',assigned_member_id:null,assigned_on:null,updated_at:new Date().toISOString()}).eq('id',id).eq('status','Assigned').select('id').single();if(r.error)throw r.error;
  const h=await sb.from('hr_asset_history').insert({asset_id:id,action:'Returned',member_id:old.assigned_member_id});
  if(h.error)throw Error('Return recorded, but history failed: '+h.error.message);
  await reload();render();message('Asset marked as returned.');
 }
 async function createTask(form){
  const f=new FormData(form);if(!f.get('member_id'))throw Error('Select an employee.');
  const r=await sb.from('hr_lifecycle_tasks').insert({member_id:f.get('member_id'),lifecycle_type:f.get('lifecycle_type'),task_title:String(f.get('task_title')).trim(),assigned_to_member_id:f.get('assigned_to_member_id')||null,due_on:f.get('due_on')||null,notes:String(f.get('notes')||'').trim()||null}).select('id').single();
  if(r.error)throw r.error;await reload();render();message('Checklist task created.');
 }
 const checklistTemplates={
  Onboarding:['Confirm joining documents','Set up work email and app access','Allocate required equipment','Introduce reporting manager and team','Complete orientation and policy briefing'],
  Exit:['Confirm last working date and handover','Collect assigned equipment','Review outstanding Work Logs and handover','Revoke system access after exit','Complete final HR clearance']
 };
 async function generateChecklist(form){
  const values=new FormData(form),personId=String(values.get('member_id')||''),type=String(values.get('lifecycle_type')||'');
  if(!staff.some(x=>x.member_id===personId))throw Error('Select a valid employee.');
  if(!checklistTemplates[type])throw Error('Choose a valid checklist type.');
  const already=new Set(tasks.filter(x=>x.member_id===personId&&x.lifecycle_type===type).map(x=>x.task_title.trim().toLowerCase()));
  const toCreate=checklistTemplates[type].filter(title=>!already.has(title.toLowerCase())).map(task_title=>({member_id:personId,lifecycle_type:type,task_title,status:'Pending'}));
  if(!toCreate.length){message('This employee already has all standard '+type.toLowerCase()+' tasks.');return;}
  const outstanding=type==='Exit'?assets.filter(x=>x.assigned_member_id===personId&&x.status==='Assigned'):[];
  const r=await sb.from('hr_lifecycle_tasks').insert(toCreate).select('id');
  if(r.error)throw r.error;
  await reload();render();
  message(toCreate.length+' '+type.toLowerCase()+' tasks created for '+member(personId)+(outstanding.length?' · '+outstanding.length+' asset(s) still assigned and needing return.':''));
 }
 async function updateTask(id,status){
  const r=await sb.from('hr_lifecycle_tasks').update({status,completed_on:status==='Completed'?date():null,updated_at:new Date().toISOString()}).eq('id',id).select('id').single();if(r.error)throw r.error;
  await reload();render();message('Task status saved.');
 }
 root.addEventListener('click',async e=>{
  const btn=e.target.closest('button');if(!btn)return;
  if(btn.dataset.tab){tab=btn.dataset.tab;search='';editing=null;window.history.replaceState(null,'','?tab='+tab);render();return;}
  if(btn.dataset.stage){window.lifecycleStage=btn.dataset.stage;search='';render();return;}
  if(btn.dataset.editAsset){editing=btn.dataset.editAsset;render();return;}
  if(btn.id==='opsCancel'){editing=null;render();return;}
  if(btn.dataset.returnAsset){try{await returnAsset(btn.dataset.returnAsset);}catch(err){message(err.message,true);}}
 });
 root.addEventListener('input',e=>{if(e.target.id==='opsSearch'){search=e.target.value;const pos=e.target.selectionStart;render();document.getElementById('opsSearch')?.focus();document.getElementById('opsSearch')?.setSelectionRange(pos,pos);}});
 root.addEventListener('change',async e=>{
  if(e.target.id==='opsEmployeeFilter'){employeeFilter=e.target.value;render();return;}
  if(e.target.name==='assigned_member_id'&&e.target.form?.id==='assetForm'){
    const form=e.target.form;
    const status=form.elements.namedItem('status');
    const assignedOn=form.elements.namedItem('assigned_on');
    if(e.target.value){
      if(status)status.value='Assigned';
      if(assignedOn&&!assignedOn.value)assignedOn.value=date();
    }else if(status?.value==='Assigned'){
      status.value='Available';
      if(assignedOn)assignedOn.value='';
    }
    return;
  }
  if(e.target.name==='status'&&e.target.form?.id==='assetForm'){
    const form=e.target.form;
    const person=form.elements.namedItem('assigned_member_id');
    const assignedOn=form.elements.namedItem('assigned_on');
    if(e.target.value==='Assigned'){
      if(assignedOn&&!assignedOn.value)assignedOn.value=date();
    }else{
      if(person)person.value='';
      if(assignedOn)assignedOn.value='';
    }
    return;
  }
  if(e.target.name==='asset_type'&&!editing){
   const tag=e.target.form?.elements.namedItem('asset_tag');
   if(tag)tag.value=nextAssetTag(e.target.value);
  }
  if(e.target.dataset.milestone){try{await toggleMilestone(e.target.dataset.person,e.target.dataset.lifecycle,e.target.dataset.milestone,e.target.checked);}catch(err){message(err.message,true);e.target.checked=!e.target.checked;}}
 });
 root.addEventListener('submit',async e=>{
  if(!['assetForm','lifecycleForm','checklistForm'].includes(e.target.id))return;e.preventDefault();
  if(loading)return;loading=true;const button=e.target.querySelector('[type="submit"]');if(button)button.disabled=true;
  try{if(e.target.id==='assetForm')await saveAsset(e.target);else if(e.target.id==='checklistForm')await generateChecklist(e.target);else await createTask(e.target);}catch(err){message(err.message,true);}finally{loading=false;if(button?.isConnected)button.disabled=false;}
 });
 try{
  const {data:{user},error}=await sb.auth.getUser();if(error||!user){location.replace('/login.html');return;}
  const email=String(user.email||'').toLowerCase();
  // Authorisation requires an active HR/management account or real direct reports. Never rely on email alone.
  const {data:account,error:err}=await sb.from('user_access').select('member_id,display_name,access_level,active,employment_status').eq('email',email).maybeSingle();
  if(err)throw err;
  if(!account?.active||account.employment_status==='Exited'){root.innerHTML='<div class="jg-person-notice">Your account is not active.</div>';return;}
  viewerId=account.member_id;
  const reports=await sb.from('hr_reporting').select('member_id,manager_member_id');
  if(reports.error)throw reports.error;
  reporting=reports.data||[];
  fullHR=management.includes(email);
  canAssets=fullHR;
  if(!fullHR&&!reporting.some(r=>r.manager_member_id===viewerId)){
    root.innerHTML='<div class="jg-person-notice">No People Lifecycle access for this account.</div>';return;
  }
  if(!canAssets)tab='lifecycle';
  window.JGNav?.setAccess({level:account.access_level,memberId:account.member_id,email,canApprove:reporting.some(r=>r.manager_member_id===viewerId)});
  document.getElementById('personUser').textContent=account.display_name;
  document.getElementById('logoutButton').onclick=async()=>{await sb.auth.signOut();location.replace('/login.html');};
  document.getElementById('historyBack').onclick=()=>history.back();document.getElementById('historyForward').onclick=()=>history.forward();
  await reload();render();
 }catch(err){console.error(err);root.innerHTML='<div class="jg-person-notice">Unable to load People Operations: '+esc(err.message)+'</div>';}
})();