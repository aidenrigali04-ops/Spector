// Plain constants (no "use client"), so the server page can inline the boot script as a string.

export const SIDEBAR_KEY = "spector:sidebar";
export const SIDEBAR_WIDTH = 256;
export const SIDEBAR_COLLAPSED_WIDTH = 64;

/**
 * The sidebar's stored state, applied before the first paint. React renders the rail open on the server
 * (it can't read localStorage); this script, inlined in the page's HTML ahead of the frame, adds a style
 * that draws an unmounted rail at the collapsed width with its contents hidden. The rail gets
 * `data-mounted` after hydration, when React's own collapsed state takes over, so the rule stops applying.
 * It touches no element React renders, so there is no hydration mismatch.
 */
export const SIDEBAR_BOOT_SCRIPT = `try{if(localStorage.getItem("${SIDEBAR_KEY}")==="collapsed"){var s=document.createElement("style");s.textContent="[data-rail]:not([data-mounted]){width:${SIDEBAR_COLLAPSED_WIDTH}px!important}[data-rail]:not([data-mounted])>*{visibility:hidden}";document.head.appendChild(s)}}catch(e){}`;
