'use client';
import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {loginHref,refreshSession,useSessionState} from '@/lib/session';
import {AccountError,accountMessage,commandId} from '@/lib/account-client';
import {ErrorNotice,LoadingNotice} from '@/components/reader/StateNotice';
import {button,card,field,muted,primary} from '@/components/reader/styles';
import type {AccountSession} from '../../../../../shared/account-contracts';
import {EditorialError,actionLabel,actions,executeRetry,latestRequest,missingFields,needsSources,needsTitle,normalizeSourceId,picksCandidate,picksEvent,sourceGuides,sourceProblem,type Action,type LinkedSource,type Source} from './command';
type Event={id:string;title:string;version:number;merged_into:string|null};
type Candidate={id:string;channel_id:string;proposed_name:string;status:string;version:number};
type Preview={body:string;hash:string;warnings:string[];summary:string};
/** `kind` is the step that produced the message: a changed field discards what a preview said, never what an
 * execution did. `open` marks an execution whose result is not known. */
type Outcome={kind:'load'|'preview'|'execute';text:string;failed:boolean;open?:boolean;detail?:string};
const sourceKinds:Record<string,string>={video:'YouTube 影片',daily:'每日分析事件',event:'事件分析',story:'推播故事',article:'新文易數新聞文章'};
const box=card+' min-w-0 p-4 [overflow-wrap:anywhere] sm:p-5',control=field+' w-full font-normal',group='grid min-w-0 gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800';
/** One labelled control. Required fields say so in words, not with a colour or a symbol alone. */
function Field({label,required=false,children}:{label:string;required?:boolean;children:ReactNode}){return <label className="grid min-w-0 gap-1 font-medium"><span>{label}{required&&<Required/>}</span>{children}</label>;}
const Required=()=><span className="ml-1 text-xs font-normal text-red-700 dark:text-red-300">（必填）</span>;
export type Access={mode:'session';session:AccountSession}|{mode:'service';token:string};
export default function EditorialAccess(){
 const {session,loading,error}=useSessionState(),[mode,setMode]=useState<'session'|'service'>('session'),[token,setToken]=useState(''),[revision,setRevision]=useState(0);
 const access:Access|null=mode==='service'?(token?{mode,token}:null):session?.user?.role==='admin'?{mode,session}:null;
 return <div className="grid min-w-0 gap-4"><section className={box+' grid gap-3'} aria-label="操作身分">
  <Field label="操作身分"><select className={control+' sm:max-w-md'} value={mode} onChange={e=>{setMode(e.target.value as 'session'|'service');setToken('');setRevision(n=>n+1);}}><option value="session">Google 管理員帳號</option><option value="service">服務權杖（替代模式）</option></select></Field>
  {mode==='service'?<><Field label="服務權杖" required><input className={control+' sm:max-w-md'} type="password" required autoComplete="off" value={token} onChange={e=>{setToken(e.target.value);setRevision(n=>n+1);}}/></Field><p className={'mb-0 '+muted}>以伺服器設定的服務身份操作，並非個人帳號；稽核顯示服務身份。權杖只保存在此頁記憶體。</p><button type="button" className={button+' w-fit'} disabled={!token} onClick={()=>{setToken('');setRevision(n=>n+1);}}>清除服務權杖</button></>
  :loading&&!session?<LoadingNotice>載入登入狀態…</LoadingNotice>:error?<ErrorNotice className="" message={error} onRetry={()=>void refreshSession()}/>:!session?.enabled?<p className="mb-0">Google 登入尚未開放。服務權杖模式仍須已有服務授權。</p>:!session.user?<p className="mb-0"><a className={primary} href={loginHref('/admin/editorial')}>使用 Google 登入</a></p>:session.user.role!=='admin'?<p role="alert" className="mb-0">此帳號沒有管理員權限。</p>:<p className={'mb-0 '+muted}>操作帳號：{session.user.name??session.user.email}（{session.user.email}） · 個人管理員</p>}
 </section>{access&&<EditorialConsole key={mode+':'+(mode==='session'?session?.user?.id:revision)} access={access}/>}</div>;
}
export function EditorialConsole({access}:{access:Access}){
 const selectionRequest=useRef(0),[previews]=useState(latestRequest),hint=useId(),sourceHint=useId(),idInput=useRef<HTMLInputElement>(null),versionField=useRef<HTMLInputElement>(null);
 const[events,setEvents]=useState<Event[]>([]),[candidates,setCandidates]=useState<Candidate[]>([]),[loaded,setLoaded]=useState(false),[page,setPage]=useState(1),[hasMore,setHasMore]=useState(false);
 const[action,setAction]=useState<Action>('create'),[id,setId]=useState(''),[version,setVersion]=useState(1),[target,setTarget]=useState(''),[targetVersion,setTargetVersion]=useState(1),[title,setTitle]=useState(''),[reason,setReason]=useState(''),[channel,setChannel]=useState('');
 const[sources,setSources]=useState<Source[]>([]),[sourceKind,setSourceKind]=useState('video'),[sourceId,setSourceId]=useState(''),[idLeft,setIdLeft]=useState(false),[sourceTitle,setSourceTitle]=useState(''),[sourceUrl,setSourceUrl]=useState(''),[sourceVersion,setSourceVersion]=useState('');
 const[available,setAvailable]=useState<LinkedSource[]>([]),[linkedOf,setLinkedOf]=useState(''),[selected,setSelected]=useState<string[]>([]);
 const[preview,setPreview]=useState<Preview|null>(null),[outcome,setOutcome]=useState<Outcome|null>(null),[busy,setBusy]=useState<Outcome['kind']|null>(null);
 useEffect(()=>()=>previews.cancel(),[previews]);
 /** Any changed field voids the preview: the one on screen, its server record, and one still on its way. */
 function invalidate(){
  previews.cancel();setPreview(null);setBusy(b=>b==='preview'?null:b);
  const voided=preview!==null||busy==='preview';
  setOutcome(o=>o?.open?{kind:'execute',failed:true,open:true,text:'先前一次異動的結果沒有確認，可能已經寫入。請先按「載入事件與候選」核對，再送出新的異動。'}:voided?{kind:'preview',failed:false,text:'內容已變更，先前的預覽已作廢，請重新預覽。'}:o?.kind==='preview'?null:o);
 }
 async function request(path:string,body?:unknown,signal?:AbortSignal){
  const timeout=AbortSignal.timeout(15000);
  const r=await fetch('/api/ops/editorial'+path,{method:body?'POST':'GET',credentials:'same-origin',headers:{...(access.mode==='service'?{Authorization:'Bearer '+access.token}:body?{'x-csrf-token':access.session.csrfToken!}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  const data=await r.json().catch(()=>null);
  if(!r.ok){if(r.status===401&&access.mode==='session')void refreshSession();throw new EditorialError(typeof data?.error?.code==='string'?data.error.code:'ACCOUNT_UNAVAILABLE',r.status);}
  if(!data)throw new AccountError('ACCOUNT_UNAVAILABLE');return data;
 }
 async function reload(){const data=await request('');setEvents(previous=>[...data.events,...previous.filter(v=>!data.events.some((e:Event)=>e.id===v.id))]);setCandidates(previous=>[...data.candidates,...previous.filter(v=>!data.candidates.some((e:Candidate)=>e.id===v.id))]);const event=data.events.find((v:Event)=>v.id===id);const candidate=data.candidates.find((v:Candidate)=>v.id===id);if(event){setVersion(event.version);const full=await request('/events/'+id);setAvailable(full.sourceDetails);setLinkedOf(id);}else if(candidate)setVersion(candidate.version);setTargetVersion(data.events.find((v:Event)=>v.id===target)?.version??1);}
 async function load(more=false){
  invalidate();setBusy('load');
  try{
   const next=more?page+1:1,data=await request('?page='+next);
   setEvents(more?[...events,...data.events.filter((e:Event)=>!events.some(v=>v.id===e.id))]:data.events);setCandidates(more?[...candidates,...data.candidates.filter((e:Candidate)=>!candidates.some(v=>v.id===e.id))]:data.candidates);
   // The chosen rows follow the versions just read, or the next preview would be refused for the old ones.
   const row=[...data.events,...data.candidates].find((v:{id:string})=>v.id===id),into=data.events.find((v:Event)=>v.id===target);if(row)setVersion(row.version);if(into)setTargetVersion(into.version);
   setPage(next);setHasMore(data.hasMore);setLoaded(true);setOutcome({kind:'load',text:'已載入第 '+next+' 頁事件與頻道候選。',failed:false});
  }catch(e){setOutcome({kind:'load',text:accountMessage(e),failed:true});}finally{setBusy(null);}
 }
 async function selectEvent(value:string){const selection=++selectionRequest.current;setId(value);invalidate();setSelected([]);setAvailable([]);setLinkedOf('');if(value===target)setTarget('');const e=events.find(e=>e.id===value);if(e){setVersion(e.version);setTitle(e.title);try{const full=await request('/events/'+value);if(selection===selectionRequest.current){setAvailable(full.sourceDetails);setLinkedOf(value);}}catch(e){if(selection===selectionRequest.current)setOutcome({kind:'load',text:'無法讀取這個事件的來源。'+accountMessage(e),failed:true});}}}
 function command(){const common={requestId:commandId(),action,reason,id:id||commandId()};if(action==='create')return {...common,title,sources};if(action==='candidate.submit')return {...common,channelId:channel,proposedName:title};if(picksCandidate(action))return {...common,expectedVersion:version};if(action==='rename')return {...common,expectedVersion:version,title};if(action==='attach'||action==='refresh')return {...common,expectedVersion:version,sources};if(action==='merge')return {...common,expectedVersion:version,targetId:target,targetVersion};return {...common,expectedVersion:version,targetId:commandId(),title,sourceIds:selected};}
 /** Names what the confirm button will change, taken from the same values as the command. */
 function summary(){
  const event=events.find(e=>e.id===id),candidate=candidates.find(c=>c.id===id),into=events.find(e=>e.id===target);
  const subject=event?`「${event.title}」（第 ${version} 版）`:candidate?`「${candidate.proposed_name}」（${candidate.channel_id}）`:'';
  return actionLabel(action)+(subject?'：'+subject:'')+(action==='merge'&&into?` → 「${into.title}」（第 ${targetVersion} 版）`:needsTitle(action)?`${subject?' → ':'：'}「${title}」`:'');
 }
 async function runPreview(){
  const attempt=previews.begin();setBusy('preview');setPreview(null);setOutcome(null);
  try{
   const value=command(),text=summary(),data=await request('/preview',{command:value},attempt.signal);if(!attempt.isCurrent())return;
   setPreview({body:JSON.stringify(value),hash:data.previewHash,warnings:data.warnings??[],summary:text});
   setOutcome({kind:'preview',text:'預覽完成，尚未寫入。請核對下方內容後再執行。',failed:false,detail:JSON.stringify(data,null,2)});
  }catch(e){if(attempt.isCurrent())setOutcome({kind:'preview',text:accountMessage(e),failed:true});}
  finally{if(attempt.isCurrent())setBusy(null);}
 }
 async function runExecute(){
  if(!preview)return;setBusy('execute');
  try{
   const done=await request('/execute',{command:JSON.parse(preview.body),previewHash:preview.hash,execute:true});
   setOutcome({kind:'execute',text:'異動已完成，並已寫入審核紀錄。',failed:false,detail:JSON.stringify(done,null,2)});setPreview(null);setSources([]);setSelected([]);
   await reload().catch(()=>setOutcome(previous=>previous&&{...previous,text:'異動已完成，但重新載入清單失敗，請按「載入事件與候選」。'}));
  }catch(e){
   // A retry that is refused says nothing about the attempt before it: that one stays unconfirmed.
   const retry=executeRetry(e),unconfirmed=!!outcome?.open;
   if(retry==='no')setPreview(null);
   setOutcome({kind:'execute',failed:true,open:unconfirmed||retry==='uncertain',text:retry==='uncertain'?'沒有收到確定的結果，異動可能已經寫入。請按「以相同請求重試」確認，不會重複執行。':accountMessage(e)+(retry==='later'?'預覽仍然有效，稍後可再按一次確認。':unconfirmed?'先前那次異動的結果仍未確認，請先按「載入事件與候選」核對。':'這次沒有寫入，請核對後重新預覽。')});
  }finally{setBusy(null);}
 }
 const linked=id&&linkedOf===id?available:null,guide=sourceGuides[sourceKind]!,idProblem=sourceProblem(action,sourceKind,sourceId,sources,linked);
 const added=(s:LinkedSource)=>sources.some(v=>v.kind===s.kind&&v.sourceId===s.source_id);
 const missing=missingFields({action,id,target,title,channel,reason,sources,selected}),listEmpty=!loaded&&(picksEvent(action)||picksCandidate(action)),article=sourceKind==='article';
 const canAdd=!!sourceId.trim()&&!idProblem&&sources.length<25&&(!article||!!(sourceTitle.trim()&&sourceUrl.trim()&&sourceVersion.trim()));
 function addSource(){if(!canAdd)return;setSources([...sources,{kind:sourceKind,sourceId:normalizeSourceId(sourceKind,sourceId),...(article?{headline:sourceTitle,url:sourceUrl,sourceVersion}:{})}]);setSourceId('');invalidate();idInput.current?.focus();}
 /** A cited source is added as it stands. An article also needs its new snapshot version and address, which are
  * never guessed: the form is filled in as far as it is known and the administrator completes it. */
 function pickLinked(s:LinkedSource){
  if(added(s)||sources.length>=25)return;
  if(s.kind==='article'){setSourceKind('article');setSourceId(s.source_id);setSourceTitle(s.headline);setSourceUrl('');setSourceVersion('');requestAnimationFrame(()=>versionField.current?.focus());}
  else setSources([...sources,{kind:s.kind,sourceId:s.source_id}]);
  invalidate();
 }
 return <section className={box} aria-label="審核異動">
  <fieldset disabled={busy==='load'||busy==='execute'} className="grid min-w-0 gap-4" onChange={invalidate}>
   <Field label="審核動作" required><select className={control} value={action} onChange={e=>{selectionRequest.current++;setAction(e.target.value as Action);setId('');setTarget('');setSources([]);setSelected([]);setAvailable([]);setLinkedOf('');}}>{actions.map(([v,label])=><option value={v} key={v}>{label}</option>)}</select></Field>
   {/* The action decides whether the list is needed, so it comes first. */}
   <div className="grid min-w-0 justify-items-start gap-2">
    {!loaded&&<p className={'mb-0 '+muted}>{listEmpty?'請先按「載入事件與候選」，才能選擇要處理的項目。':`「${actionLabel(action)}」不需要先載入清單，可以直接填寫。`}</p>}
   <div className="flex flex-wrap gap-2"><button type="button" className={listEmpty?primary:button} disabled={busy!==null} onClick={()=>void load()}>{busy==='load'?'載入中…':'載入事件與候選'}</button>{hasMore&&<button type="button" className={button} disabled={busy!==null||page>=1000} onClick={()=>void load(true)}>載入較早資料</button>}</div>
   </div>
   {picksCandidate(action)&&<Field label="待審頻道" required><select className={control} required value={id} onChange={e=>{setId(e.target.value);setVersion(candidates.find(c=>c.id===e.target.value)?.version??1);}}><option value="">{loaded?'請選擇':'尚未載入'}</option>{candidates.filter(c=>c.status==='pending').map(c=><option key={c.id} value={c.id}>{c.proposed_name} · {c.channel_id}</option>)}</select></Field>}
   {picksEvent(action)&&<Field label="事件" required><select className={control} required value={id} onChange={e=>void selectEvent(e.target.value)}><option value="">{loaded?'請選擇':'尚未載入'}</option>{events.filter(e=>!e.merged_into).map(e=><option value={e.id} key={e.id}>{e.title} · 第 {e.version} 版</option>)}</select></Field>}
   {needsTitle(action)&&<Field label={action==='candidate.submit'?'頻道名稱':action==='split'?'新事件名稱':'事件名稱'} required><input className={control} required maxLength={300} value={title} onChange={e=>setTitle(e.target.value)}/></Field>}
   {action==='candidate.submit'&&<Field label="YouTube 頻道 ID（UC 開頭）" required><input className={control} required maxLength={24} autoComplete="off" spellCheck={false} value={channel} onChange={e=>setChannel(e.target.value)}/></Field>}
   {action==='merge'&&<><p role="note" className="mb-0 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">合併不可復原；拆分無法還原原事件身分與網址。請先核對預覽中的快照與導向變化。</p><Field label="合併到" required><select className={control} required value={target} onChange={e=>{setTarget(e.target.value);setTargetVersion(events.find(v=>v.id===e.target.value)?.version??1);}}><option value="">請選擇</option>{events.filter(e=>!e.merged_into&&e.id!==id).map(e=><option key={e.id} value={e.id}>{e.title} · 第 {e.version} 版</option>)}</select></Field></>}
   {action==='split'&&<fieldset className={group}><legend className="px-1 font-medium">移至新事件的來源<Required/></legend>{available.map(s=>{const on=selected.includes(s.id);return <label key={s.id} className={'flex min-h-11 items-start gap-3 rounded-lg border px-3 py-2 sm:min-h-9 '+(on?'border-brand-600 bg-brand-50 dark:bg-zinc-800':'border-zinc-200 dark:border-zinc-800')}><input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-brand-700" checked={on} onChange={e=>setSelected(e.target.checked?[...selected,s.id]:selected.filter(v=>v!==s.id))}/><span className="min-w-0">{s.headline} · {sourceKinds[s.kind]??s.kind} · {s.source_id}</span></label>;})}<p className={'mb-0 '+muted}>{available.length?`已選 ${selected.length} / ${available.length} 個來源。`:'選擇事件後，會列出它的來源。'}</p></fieldset>}
   {needsSources(action)&&<fieldset className={group}><legend className="px-1 font-medium">加入確切來源<Required/></legend>
    {action==='refresh'&&id&&<div className="grid min-w-0 gap-2"><p className="mb-0 font-medium" id={sourceHint+'-linked'}>這個事件已引用的來源</p>{!linked?<p className={'mb-0 '+muted}>還沒有讀到這個事件的來源；可以重新選擇事件，或在下方自行填寫編號。</p>:!linked.length?<p className={'mb-0 '+muted}>這個事件還沒有引用任何來源。</p>:<ul className="divide-y divide-zinc-200 dark:divide-zinc-800" aria-labelledby={sourceHint+'-linked'}>{linked.map(s=><li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0 flex-1 basis-48">{s.headline}<span className={'block text-xs '+muted}>{sourceKinds[s.kind]??s.kind} · {s.source_id}</span></span><button type="button" className={button} disabled={added(s)||sources.length>=25} onClick={()=>pickLinked(s)}>{added(s)?'已選取':s.kind==='article'?'帶入表單':'選取'}<span className="sr-only">：{s.headline}</span></button></li>)}</ul>}</div>}
    <Field label="來源類型"><select className={control} value={sourceKind} onChange={e=>setSourceKind(e.target.value)}>{Object.entries(sourceKinds).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></Field>
    <div className="grid min-w-0 gap-1"><Field label="來源編號"><input ref={idInput} className={control} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder={'例如 '+guide.example} aria-describedby={sourceHint} aria-invalid={idLeft&&!!idProblem||undefined} value={sourceId} onChange={e=>{setSourceId(e.target.value);setIdLeft(false);}} onBlur={()=>setIdLeft(true)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();setIdLeft(true);addSource();}}}/></Field>
     <p id={sourceHint} className={'mb-0 '+muted}>{guide.hint}</p>
     <p role="status" className={idLeft&&idProblem?'mb-0 text-red-700 dark:text-red-300':'sr-only'}>{idLeft&&idProblem}</p></div>
    {article&&<><Field label="來源快照版本" required><input ref={versionField} className={control} value={sourceVersion} onChange={e=>setSourceVersion(e.target.value)}/></Field><Field label="轉錄原始標題" required><input className={control} value={sourceTitle} maxLength={1000} onChange={e=>setSourceTitle(e.target.value)}/></Field><Field label="原始報導網址" required><input className={control} type="url" value={sourceUrl} onChange={e=>setSourceUrl(e.target.value)}/></Field><p className={'mb-0 '+muted}>文章編號與標籤依據共享來源快照；標題、網址會標明為編輯轉錄。</p></>}
    <button type="button" className={button+' w-fit'} disabled={!canAdd} onClick={addSource}>加入引用</button>
    {sources.length?<ul className="divide-y divide-zinc-200 dark:divide-zinc-800" aria-label="已加入的來源">{sources.map((s,i)=><li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="min-w-0">{sourceKinds[s.kind]??s.kind} · {s.sourceId}</span><button type="button" className={button} aria-label={`移除 ${sourceKinds[s.kind]??s.kind} ${s.sourceId}`} onClick={()=>{setSources(sources.filter((_,j)=>i!==j));invalidate();}}>移除</button></li>)}</ul>:<p className={'mb-0 '+muted}>還沒有加入來源。{action==='refresh'?'從上方選取，或填好編號':'填好編號'}後按「加入引用」，最多 25 個。</p>}
   </fieldset>}
   <Field label="異動理由" required><textarea className={control} required rows={3} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></Field>
  </fieldset>
  <p className={'mb-0 mt-4 '+muted}>頻道核准後仍須由具授權的資料工作確認來源並納入擷取；不會立即改寫來源頻道。</p>
  {preview&&<div className="mt-4 rounded-lg border border-brand-600 p-3"><p className="mb-0 font-medium">即將執行：{preview.summary}</p>{preview.warnings.map((warning,i)=><p role="note" className="mb-0 mt-2" key={i}><strong>{warning}</strong></p>)}</div>}
  <div className="mt-4 flex flex-wrap gap-2"><button type="button" className={preview?button:primary} aria-describedby={hint} disabled={busy!==null||missing.length>0||!!preview} onClick={()=>void runPreview()}>{busy==='preview'?'預覽中…':'預覽異動'}</button><button type="button" className={preview?primary:button} aria-describedby={hint} disabled={busy!==null||!preview} onClick={()=>void runExecute()}>{busy==='execute'?'執行中…':outcome?.open&&preview?'以相同請求重試':action==='merge'?'確認執行不可復原的合併':'確認執行此異動'}</button></div>
  <p id={hint} className={'mb-0 mt-2 '+muted}>{missing.length?`預覽前還需要：${missing.join('、')}。`:preview?'改動任何欄位，這次預覽就會作廢。':'預覽後才能執行。'}</p>
  {outcome&&<div className="mt-4 grid min-w-0 gap-2">{outcome.failed?<ErrorNotice className="" message={outcome.text}/>:<p role="status" className="mb-0">{outcome.text}</p>}{outcome.detail&&<details open><summary className={'min-h-8 cursor-pointer '+muted}>伺服器回應</summary><pre className="mt-1 max-w-full whitespace-pre-wrap rounded-lg bg-zinc-100 p-3 text-xs [overflow-wrap:anywhere] dark:bg-zinc-800">{outcome.detail}</pre></details>}</div>}
 </section>;
}
