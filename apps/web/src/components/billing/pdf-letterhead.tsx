import { Image, Text, View } from "@react-pdf/renderer";
import { drawnLogo, logoSize, type Letterhead } from "@/lib/billing-letterhead";
import { pdfStyles as s } from "./pdf-styles";

/** Who a billing PDF is from: the firm's logo, or its name in its color, over its contact lines. */
export function PdfLetterhead({ name, letterhead, logoSrc }: { name: string; letterhead?: Letterhead | null; logoSrc?: string | null }) {
  const logo = logoSrc ? drawnLogo(letterhead ?? null) : null;
  return (
    <View style={s.from}>
      {logo && logoSrc ? (
        // eslint-disable-next-line jsx-a11y/alt-text -- a PDF's image takes no alt text; the firm's name is on every page
        <Image src={logoSrc} style={{ ...logoSize(logo, 180, 44), objectFit: "contain", objectPositionX: 0 }} />
      ) : (
        <Text style={letterhead ? [s.firm, { color: letterhead.color }] : s.firm}>{name}</Text>
      )}
      {letterhead?.contact ? <Text style={s.contact}>{letterhead.contact}</Text> : null}
    </View>
  );
}

/** The firm's color on a rule that is black without one. */
export const ruleColor = (letterhead?: Letterhead | null) => (letterhead ? { borderBottomColor: letterhead.color, borderTopColor: letterhead.color } : {});
