export const stages=["planned","quote","ordered","expected","stock","provided","optional"] as const;
export const routes=["shared","ready","build","vision"] as const;
export type PartRow={id:string;name:string;qty:string;group:typeof routes[number];state:typeof stages[number];eta:string};
export type PartsPlan={summary:string;note:string;route:"review"|"ready"|"build";rows:PartRow[]};
export type PartScene={objects:{name:string;kind:"box"|"cylinder";p:number[];s:number[];rot:number[];color:string;moving?:boolean}[];path:{p:number[];at:number;stage:number}[]};
export type PartView={revision:string|null;plan:PartsPlan;editable:boolean;published:string|null;hasScene:boolean;response?:{approved:boolean;comment:string;created_at:string}|null;readOnly:boolean};
