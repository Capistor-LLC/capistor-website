import {prototypeSlug} from "./prototype.js";
export const routes = {
  prototype: [prototypeSlug, "What must the first sample demonstrate, and how many units do you need?", "Agree on a test plan · Design the electronics and enclosure · Assemble a sample · Review the test results"],
  board: ["custom-pcb-design","What should the board connect to, and are there size or power constraints?", "Agree on interfaces · Review the schematic · Check the layout · Prepare manufacturing files"],
  review: ["pcb-pre-order-review","How many components and layers are there? Is there any RF, high speed or mains circuitry?", "Confirm review scope · Inspect schematic and layout · Return prioritised findings"],
  files: ["pcb-manufacturing-handoff","Which design tool and board manufacturer are you using?", "Check the source files · Confirm supplier requirements · Package the release"],
  enclosure: ["prototype-enclosure-design","Which connectors, mounting points and moving parts need clearance?", "Confirm dimensions · Model the case · Review fit and hand over the agreed files"],
  call: ["hardware-idea-review","Which technical decision would you like to make during the call?", "Pick a time after payment · Discuss tradeoffs · Receive a written next step"],
} as const;
export type Intent=keyof typeof routes;
export const hasArabic = (text:string)=>/\p{Script=Arabic}/u.test(text);
export function localIntent(text:string):Intent {
 const plain=text.normalize("NFKD").replace(/\p{M}/gu,"").replace(/ـ/g,"");
 if(/مراجع|افحص|فحص|تدقيق|تحقق من|راجع لي/.test(plain))return "review";
 if(/جيربر|جربر|ملفات (التصنيع|للتصنيع|الانتاج|التجميع)|قائمة المكونات/.test(plain))return "files";
 if(/نموذج اولي|نموذجا اوليا|نموذج شغال|عينة تعمل|جهاز (كامل|يعمل)|منتج (كامل|يعمل)|بروتوتايب/.test(plain))return "prototype";
 if(/علبة|غلاف|حاوية|هيكل|صندوق/.test(plain))return "enclosure";
 if(/استشار|مكالمة|ناقش|دراسة جدوى/.test(plain))return "call";
 if(/لوحة|بورد|دوائر|دارة|دائرة|مخطط كهربائي/.test(plain))return "board";
 if(/working (sample|prototype)|full (device|product)|build (a |me )?(device|prototype)|firmware and/i.test(text))return "prototype";
 if(/gerber|assembly files|pick.and.place/i.test(text))return "files";
 if(/enclosure|housing|case design/i.test(text))return "enclosure";
 if(/review|check my|inspect/i.test(text))return "review";
 if(/pcb|circuit board|layout|schematic/i.test(text))return "board";
 return "call";
}
