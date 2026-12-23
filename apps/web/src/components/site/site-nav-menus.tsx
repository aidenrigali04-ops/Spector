import type { ReactNode } from "react";
import { ProductLogo as BrandLogo, type Product } from "@/components/brand/logos";
import { ProductLogo } from "./demo/marks";
import { SITE_LINKS } from "./links";
import { AUDIENCES, PRODUCT_PAGES, type ProductSlug } from "./product/pages";

/*
 * What the site's bar holds. The site has two kinds of visitor, and each has a bar of their own:
 *  - "software": lawyers choosing Spector. Product, Who it's for, Lawyer profiles, Pricing.
 *  - "clients": people who need a lawyer (the directory, a lawyer's page, a firm's page). No software menus.
 * Each place is linked once. A page says where it is with `at`, and the bar marks it.
 */
export type Side = "software" | "clients";
/** Where a page is: a product or audience page, or one of the bar's plain links. */
export type Place = ProductSlug | "profiles" | "directory";

export interface MenuItem {
  at: ProductSlug;
  href: string;
  title: string;
  body: string;
  /** A product's logo, shown in a tile beside the words. */
  logo?: ReactNode;
}

export interface Menu {
  id: "product" | "for";
  label: string;
  items: MenuItem[];
  /** The panel's width and columns on wide screens. */
  layout: string;
  /** Under the list: the way to look around instead of reading. */
  foot?: { text: string; href: string; action: string };
}

const logo = (product: Product) => <BrandLogo product={product} size={22} />;
const page = (at: ProductSlug, mark?: ReactNode): MenuItem => ({ at, href: PRODUCT_PAGES[at].path, title: PRODUCT_PAGES[at].name, body: PRODUCT_PAGES[at].line, logo: mark });

export const MENUS: readonly [Menu, Menu] = [
  {
    id: "product",
    label: "Product",
    layout: "w-[640px] sm:grid-cols-2",
    // In the order a matter uses them, reading across.
    items: [
      page("clients", logo("clients")),
      page("portal", <ProductLogo product="portal" size={22} />),
      page("agreements", logo("agreements")),
      page("matters", logo("matters")),
      page("docs", logo("docs")),
      page("verify", logo("verify")),
      page("calendar", logo("calendar")),
      page("invoices", logo("invoices")),
    ],
    foot: { text: "Rather look around?", href: SITE_LINKS.demo, action: "Open the sample firm" },
  },
  { id: "for", label: "Who it’s for", layout: "w-[340px]", items: AUDIENCES.map((s) => page(s)) },
];

export const PLAIN = [
  { at: "profiles", href: SITE_LINKS.claim, label: "Lawyer profiles" },
  { at: null, href: "/#plans", label: "Pricing" },
] as const;
