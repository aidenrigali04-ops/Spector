import { SIGNATURE_STYLES, type SignatureStyle } from "@spector/core/agreements";

/* The hand a typed signature is written in, as a font class; one signed before there was a choice is in script. */

const FONT: Record<SignatureStyle, string> = {
  script: "font-signature",
  formal: "font-signature-formal",
  casual: "font-signature-casual",
};

export const isSignatureStyle = (s: unknown): s is SignatureStyle => typeof s === "string" && (SIGNATURE_STYLES as readonly string[]).includes(s);

export const signatureFont = (style: string | null | undefined): string => FONT[isSignatureStyle(style) ? style : "script"];
