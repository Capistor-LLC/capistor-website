import { createContext, useContext } from "react";
import type { DbBlogPost } from "../lib/supabase";
import type { Business, ShopItem } from "./types";
export type BuildContent = { business?: Partial<Business>; posts?: DbBlogPost[]; items?: ShopItem[] };
export const BuildContext = createContext<BuildContent>({});
export const useBuildContent = () => useContext(BuildContext);
