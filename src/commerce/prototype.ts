import type { ShopItem } from "./types.js";
export const prototypeSlug = "electronics-prototype-development";
// Scope variant of the existing custom engineering quote. Never enable direct checkout.
export function prototypeOffer(base: ShopItem): ShopItem {
  if (base.slug !== "custom-pcb-design" || !base.published || base.kind !== "service" || !base.requires_quote)
    throw new Error("Prototype scoping is unavailable");
  return {
    ...base, slug:prototypeSlug, title:"Electronics prototype development",
    category:"Product development", checkout_enabled:false, agreement_required:true,booking_required:false,
    image_url:"/product_images/pager/exploded_pager.jpeg",
    summary:"Turn a sketch or an existing board into a working sample. We agree on what the prototype must demonstrate before quoting.",
    description:"Tell us who will use the device, what it needs to do and how many samples you need. We’ll scope the electronics, firmware, enclosure, supplier work and test plan for your application.",
    scope:"Project proposal with milestones and acceptance criteria\nElectronics, firmware and enclosure work as agreed\nAssembly, test evidence and handover files as specified in the quote",
    exclusions:"Parts, tooling, shipping, additional iterations, certification and production runs require explicit inclusion in the proposal.",
  };
}
export function offers(items: ShopItem[]) {
  const base=items.find(i=>i.slug==="custom-pcb-design" && i.published && i.requires_quote && i.kind==="service");
  return base && !items.some(i=>i.slug===prototypeSlug) ? [...items,prototypeOffer(base)] : items;
}
