import Link from "next/link";
import { Cover } from "./cover";
import { curly, SECTIONS, type ArticleCard } from "./sections";

/** "Mid-Sized" and "12(b)(6)" stay on one line. */
export const Title = ({ children }: { children: string }) =>
  curly(children)
    .split(/(\S*(?:\w-\w|\)\()\S*)/)
    .map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part));

export function Card({ card, as: H = "h2" }: { card: ArticleCard; as?: "h2" | "h3" }) {
  return (
    <li>
      <Link href={card.path} className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta">
        <span className="block aspect-[8/5] overflow-hidden rounded-xl bg-[#0a4fc4]">
          <Cover slug={card.slug} sizes="(max-width: 639px) 92vw, (max-width: 1023px) 46vw, 380px" className="size-full object-cover transition-transform duration-700 group-hover:scale-[1.03] motion-reduce:transition-none" />
        </span>
        <H className="mt-4 text-[20px] leading-[1.25] font-medium tracking-[-0.025em] text-balance text-ink group-hover:text-cta-ink"><Title>{card.title}</Title></H>
      </Link>
      <p className="mt-2 text-[14px] text-ink-2">
        {SECTIONS[card.section].one}, {card.minutes} min
      </p>
    </li>
  );
}
