import { consultationSlug } from "./consultation";
import { prototypeSlug } from "./prototype";
import type { ShopItem } from "./types";

const boardPhoto = "/redesign/heater-produced.jpeg";
const detailPhoto = "/service-photos/controller-detail.webp";

const controllerServices = new Set([
  "hardware-idea-review",
  consultationSlug,
  "hourly-engineering",
  "pcb-pre-order-review",
  "custom-pcb-design",
  "pcb-manufacturing-handoff",
  prototypeSlug,
  "prototype-enclosure-design",
]);

const originalImages = new Set([
  "/product_images/Heater_Controller/HEATER CONTROLLER REV_A_Checked_prototype_v1.0_front.png",
  "/product_images/pager/exploded_pager.jpeg",
]);

export function serviceVisual(item: Pick<ShopItem, "kind" | "slug" | "image_url" | "title">) {
  if (item.kind === "service" && controllerServices.has(item.slug) &&
      (!item.image_url || originalImages.has(item.image_url))) {
    const closeUp = item.slug === "hourly-engineering" || item.slug === "pcb-pre-order-review" || item.slug === "pcb-manufacturing-handoff";
    return {
      image: closeUp ? detailPhoto : boardPhoto,
      thumbnail: closeUp ? detailPhoto : "/service-photos/controller-720.webp",
      full: boardPhoto,
      caption: closeUp ? "Component close-up of an assembled Capistor control board" : "Assembled Capistor control board",
    };
  }
  if (item.image_url) return { image: item.image_url, thumbnail: item.image_url, caption: item.title };
}
