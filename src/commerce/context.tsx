import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";
import type { Business, ShopItem } from "./types";
import { starterServices, defaultBusiness } from "./catalog";
import { offers } from "./prototype";
import { api } from "./api";
import { useBuildContent } from "./BuildContent";
type Catalog = {
  items: ShopItem[];
  business: Business;
  available: boolean;
  loading: boolean;
  sandbox: boolean;
};
const initial = {
  items: starterServices,
  business: defaultBusiness,
  available: false,
  loading: true,
  sandbox: import.meta.env.VITE_PAYMENT_MODE !== "live",
};
const CatalogContext = createContext<Catalog>(initial);
export function CatalogProvider({ children }: { children: ReactNode }) {
  const { items, business } = useBuildContent();
  const [data, setData] = useState<Catalog>({
    ...initial,
    business:{...initial.business,...business},
    items: offers(items?.length ? items : initial.items),
    available: !!items?.length,
  });
  useEffect(() => {
    let active = true;
    const refresh = () => {
      api<Omit<Catalog, "loading">>("catalog")
        .then((d) => {
          if (active) setData({ ...d, items: offers(d.items), loading: false });
        })
        .catch(() => {
          if (active) setData(previous => ({ ...previous, available: false, loading: false }));
        });
    };
    refresh();
    window.addEventListener("catalog:refresh", refresh);
    return () => {
      active = false;
      window.removeEventListener("catalog:refresh", refresh);
    };
  }, []);
  return (
    <CatalogContext.Provider value={data}>{children}</CatalogContext.Provider>
  );
}
export const useCatalog = () => useContext(CatalogContext);
