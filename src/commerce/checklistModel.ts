export const outcomes = ["pending","passed","completed","attention","na"] as const;
export type DeliveryCheck = {label:string; status:typeof outcomes[number]};
export type CheckReport = {rows:DeliveryCheck[]; updatedAt:string; version:string};
export type CheckRevision = CheckReport & {revision:number};
export const pcbChecks = [
  ["JLCPCB Gerber upload","رفع ملفات جربر إلى JLCPCB"],
  ["JLCPCB BOM upload","رفع قائمة المكوّنات إلى JLCPCB"],
  ["JLCPCB position file upload","رفع ملف مواضع المكوّنات إلى JLCPCB"],
  ["Manual dimension check","التحقق اليدوي من الأبعاد"],
  ["Project requirements review","مراجعة متطلبات المشروع"],
  ["BOM review","مراجعة قائمة المكوّنات"],
  ["Silkscreen verification","التحقق من طباعة اللوحة"],
  ["Component stock and assembly availability","توفّر المكوّنات وإمكانية التجميع"],
  ["Design for manufacturing (DFM)","مراجعة قابلية التصنيع"],
  ["DNP parts excluded from STEP","استبعاد المكوّنات غير المخصّصة للتركيب من ملف STEP"],
] as const;
export function addPCBChecks(rows:DeliveryCheck[]):DeliveryCheck[] {
  const names=new Set(rows.map(r=>r.label.trim().toLowerCase()));
  return [...rows,...pcbChecks.filter(([label])=>!names.has(label.toLowerCase()))
    .map(([label])=>({label,status:"pending" as const}))];
}
