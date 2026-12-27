'use client';
import {usePathname} from 'next/navigation';
import {useState} from 'react';
import type {AccountFollowKind} from '../../../../shared/account-contracts';
import {follows,setFollow} from '@/lib/reader';
import {loginHref,useSession} from '@/lib/session';
import {pill,pillOff,pillOn} from '@/lib/pill-styles';
export {pill,pillOff,pillOn};
import {accountMessage} from '@/lib/account-client';
import ToggleButton from './ToggleButton';
export default function FollowButton({kind,target}:{kind:AccountFollowKind;target:string}){
 const session=useSession(),list=follows.useValue(),path=usePathname(),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(!session?.enabled)return null;
 if(!session.user)return <a className={pill+' '+pillOff} href={loginHref(path)} title="登入後即可追蹤" onClick={e=>{e.currentTarget.href=loginHref(location.pathname+location.search);}}>＋ 追蹤</a>;
 const on=!!list.data?.some(item=>item.kind===kind&&item.target===target);
 async function toggle(){setBusy(true);setError('');try{await setFollow(kind,target,!on);}catch(e){setError(accountMessage(e));}finally{setBusy(false);}}
 return <ToggleButton on={on} busy={busy} ready={!!list.data} text={on?'✓ 已追蹤':'＋ 追蹤'} error={error||list.error} onToggle={()=>void toggle()} onReload={list.error?()=>void follows.reload():undefined}/>;
}
