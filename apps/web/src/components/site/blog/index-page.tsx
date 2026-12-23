import Link from "next/link";
import { SitePage } from "@/components/directory/site-page";
import { siteButton } from "../buttons";
import { Shell, Soft } from "../heading";
import { Cover } from "./cover";
import { POSTS, postDate, postPath, type Post } from "./posts";

const Facts = ({ post }: { post: Post }) => (
  <p className="text-[14.5px] text-ink-2">
    {post.topic}, <time dateTime={post.date}>{postDate(post)}</time>
  </p>
);

/** The newest post large, with its parts to go straight to; older ones in rows below it. */
export function BlogIndex() {
  const [lead, ...older] = POSTS;
  return (
    <SitePage>
      <Shell className="pt-12 pb-24 md:pt-16 md:pb-32">
        <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h1 className="max-w-[15ch] text-[44px] leading-[1.02] font-medium tracking-[-0.045em] text-balance text-ink md:text-[68px]">
            Written for lawyers, <Soft>sourced like a brief.</Soft>
          </h1>
          <p className="max-w-[36ch] text-[17px] leading-[1.6] text-ink-2 lg:pb-2">Research, drafting and using AI with care. Every fact has its source beside it, down to the page.</p>
        </header>

        {lead ? (
          <article aria-labelledby="lead-title" className="mt-10 md:mt-14">
            <Link href={postPath(lead)} className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta">
              <span className="block aspect-[4/3] overflow-hidden rounded-xl bg-[#0a4fc4] sm:aspect-[2/1] lg:aspect-[2.35/1]">
                <Cover post={lead} priority sizes="(max-width: 1240px) 94vw, 1176px" className="size-full object-cover object-bottom transition-transform duration-700 group-hover:scale-[1.02] motion-reduce:transition-none" />
              </span>
              <h2 id="lead-title" className="mt-8 text-[38px] leading-[1.04] font-medium tracking-[-0.042em] text-balance text-ink group-hover:text-cta-ink md:text-[56px]">
                {lead.title}
              </h2>
            </Link>
            <div className="mt-5 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <div>
                <p className="max-w-[46ch] text-[19px] leading-[1.55] tracking-[-0.01em] text-pretty text-ink-2 md:text-[21px]">{lead.standfirst}</p>
                <div className="mt-5">
                  <Facts post={lead} />
                </div>
                <Link href={postPath(lead)} className={siteButton("primary", "mt-7")}>
                  Read the article
                </Link>
              </div>
              <nav aria-label={`Parts of ${lead.title}`}>
                <ul className="border-t border-line-strong">
                  {lead.sections.map((s) => (
                    <li key={s.id} className="border-b border-line-strong">
                      <Link href={`${postPath(lead)}#${s.id}`} className="block py-3 text-[16px] text-ink hover:text-cta-ink">
                        {s.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </article>
        ) : null}

        {older.length > 0 ? (
          <ul aria-label="Earlier posts" className="mt-20 border-t border-line-strong">
            {older.map((p) => (
              <li key={p.slug} className="border-b border-line-strong">
                <Link href={postPath(p)} className="group grid items-center gap-x-10 gap-y-4 py-7 sm:grid-cols-[220px_minmax(0,1fr)]">
                  <span className="block aspect-[16/10] overflow-hidden rounded-lg bg-[#0a4fc4]">
                    <Cover post={p} sizes="(max-width: 639px) 94vw, 220px" className="size-full object-cover object-bottom" />
                  </span>
                  <span>
                    <span className="block text-[25px] leading-[1.15] font-medium tracking-[-0.03em] text-ink group-hover:text-cta-ink">{p.title}</span>
                    <span className="mt-2 mb-3 block max-w-[60ch] text-[16px] leading-[1.6] text-ink-2">{p.standfirst}</span>
                    <Facts post={p} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </Shell>
    </SitePage>
  );
}
