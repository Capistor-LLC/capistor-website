import type { Context } from "./auth.js";
type Actor = Pick<Context, "isAdmin" | "role" | "aal">;
export function canManageOrders(actor: Actor) {
  return actor.isAdmin && actor.aal === "aal2" &&
    ["owner", "admin", "engineer", "sales", "support"].includes(actor.role || "");
}
export function canManageFiles(actor: Actor, project: boolean) {
  const allowed = project ? ["owner","admin","engineer"] : ["owner","admin","engineer","editor"];
  return actor.isAdmin && actor.aal === "aal2" && allowed.includes(actor.role || "");
}
