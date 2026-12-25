"use client";

import { createContext, useContext } from "react";

/**
 * Where one of the app's own addresses leads from here. For a member that is the address itself. The sample firm at
 * /try has its own copy of each page, so a client named in its chat opens the sample's client (components/try/paths.ts).
 */
const AppHref = createContext<(href: string) => string>((href) => href);
export const AppHrefProvider = AppHref.Provider;
export const useAppHref = () => useContext(AppHref);
