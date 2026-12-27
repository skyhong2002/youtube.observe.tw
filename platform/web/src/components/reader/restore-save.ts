import type {AccountSave} from '../../../../shared/account-contracts';
import {AccountError} from '@/lib/account-client';
import {saves} from '@/lib/reader';

type Removed=Pick<AccountSave,'kind'|'target'|'note'>;

/** The server tests for an existing save inside the write transaction. Use the
 * returned list so undo can show both notes if a different tab got there first. */
export async function restoreSave({kind,target,note}:Removed,write=saves.write):Promise<AccountSave|null>{
 const rows=await write({kind,target,note,saved:true,ifAbsent:true});
 const current=rows.find(item=>item.kind===kind&&item.target===target);
 if(!current)throw new AccountError('ACCOUNT_UNAVAILABLE');
 return current.note===note?null:current;
}
