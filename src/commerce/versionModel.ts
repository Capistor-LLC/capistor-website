import type {Order,ProjectFile} from "./types.js";
export const changeTypes=["next","variant","amend","issue","silkscreen","hole"] as const;
export type ChangeKind=typeof changeTypes[number];
export type RevisionLink={parent_id:string;source_id:string;base:string;target:string;kind:ChangeKind;parent_reference:string};
export type RevisionSummary=Pick<Order,"id"|"reference"|"status"|"payment_status"|"created_at"> & {revision:RevisionLink};
export function isPrivateDelivery(o:Order){
  return o.item_snapshot.slug==="private-release-"+o.item_id && o.item_snapshot.kind==="digital";
}
export function supportsVersions(o:Order){
  return o.payment_status==="paid"&&o.status!=="cancelled"&&(isPrivateDelivery(o)||(o.item_snapshot.kind==="service"&&!o.item_snapshot.booking_required));
}
export function versionLabels(files:ProjectFile[]){
  return [...new Set(files.filter(f=>f.status==="approved").map(f=>f.version_label).filter(Boolean))]
    .sort((a,b)=>b.localeCompare(a,"en",{numeric:true,sensitivity:"base"}));
}
export function nextVersion(base:string){
  const match=base.match(/^(.*?)(\d+)(?:\.\d+)?$/);
  if(!match||match[2].length>6)return "";
  return (match[1]||"V")+(Number(match[2])+1)+".0";
}
