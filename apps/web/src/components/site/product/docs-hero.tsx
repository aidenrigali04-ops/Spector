"use client";

import { clsx } from "clsx";
import { AlignLeft, Bold, Check, Italic, List, ListOrdered, MessageSquare, Superscript, Table, Underline, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { Face } from "../frame";
import { SampleNote, Shell } from "../heading";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, Turn } from "./shell";
import {  } from "../links";

type Choice = "open" | "accepted" | "rejected";

/** A suggested edit in the text: what goes and what comes in, or the result once someone has chosen. */
function Edit({ state, out, into }: { state: Choice; out: string; into: string }) {
  if (state === "accepted") return <>{into}</>;
  if (state === "rejected") return <>{out}</>;
  return (
    <>
      {out ? <del className="text-[#b3152f] decoration-[#b3152f]">{out}</del> : null}
      {out && into ? " " : null}
      {into ? <ins className="bg-[#dcf5e6] text-[#0d6b3a] decoration-[#0d6b3a]/50">{into}</ins> : null}
    </>
  );
}

function Suggestion({ who, tint, initials, says, state, choose }: { who: string; tint: "navy" | "blue"; initials: string; says: ReactNode; state: Choice; choose: (c: Choice) => void }) {
  const act = "grid size-8 place-items-center rounded-md ring-1 ring-[#d9e0ea] ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta";
  return (
    <div className="rounded-lg bg-white p-3.5 text-[13.5px] leading-[1.45] shadow-[0_0_0_1px_rgb(16_34_54/0.06),0_8px_20px_-12px_rgb(24_48_120/0.35)]">
      <div className="flex items-center gap-2">
        <Face initials={initials} tint={tint} className="size-6! text-[9.5px]!" />
        <b className="font-semibold text-[#0f2036]">{who}</b>
        <span className="ml-auto flex gap-1.5">
          {state === "open" ? (
            <>
              <button type="button" aria-label={`Accept ${who}’s edit`} onClick={() => choose("accepted")} className={clsx(act, "text-[#0d6b3a] hover:bg-[#ecfaf1]")}>
                <Check className="size-4" />
              </button>
              <button type="button" aria-label={`Reject ${who}’s edit`} onClick={() => choose("rejected")} className={clsx(act, "text-[#b3152f] hover:bg-[#fff1f3]")}>
                <X className="size-4" />
              </button>
            </>
          ) : (
            <button type="button" onClick={() => choose("open")} className="h-8 rounded-md px-2.5 text-[13px] font-medium text-[#1739a8] hover:bg-[#eef3ff]">
              Undo
            </button>
          )}
        </span>
      </div>
      <p aria-live="polite" className="mt-1.5 text-[#46566c]">
        {state === "open" ? says : state === "accepted" ? "Accepted." : "Rejected."}
      </p>
    </div>
  );
}

const TOOLS = [Bold, Italic, Underline, AlignLeft, List, ListOrdered, Superscript, Table, MessageSquare];

/** The courthouse of paper, with a document lying at its foot. Its suggested edits work. */
export function DocsHero() {
  const [cap, setCap] = useState<Choice>("open");
  const [notice, setNotice] = useState<Choice>("open");
  const open = [cap, notice].filter((x) => x === "open").length;
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white pb-24">
      <HeroScene name="docs" />
      <Shell className="pt-32 md:pt-36">
        <div className="text-white [text-shadow:0_1px_18px_rgb(6_40_150/0.4)] lg:ml-[53%]">
          <h1 id="page-title" className={clsx(H1, "max-w-[11ch] lg:text-[66px]")}>
            The document editor built for <Turn>law</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[31rem]")}>
            Numbering that corrects itself, footnotes that stay put, redlines you can settle one by one. It opens your Word files and gives them back.
          </p>
          <HeroActions className="mt-8" sample="Open sample documents" sampleHref="/try/docs" />
        </div>

        <div className="mt-14 overflow-hidden rounded-[14px] bg-[#eef2f9] text-[#0f2036] shadow-[0_0_0_1px_rgb(16_34_54/0.06),0_50px_100px_-40px_rgb(6_30_120/0.6)] lg:mt-16">
          <div className="flex h-14 items-center gap-3 bg-white px-4 sm:px-6">
            <ProductLogo product="docs" size={22} />
            <span className="truncate text-[15px] font-medium">Lease amendment, 14 Quay Street</span>
            <span className="text-[13.5px] text-[#5f6c80] max-md:hidden">Ellis lease dispute</span>
            <span aria-live="polite" className="ml-auto shrink-0 text-[13.5px] text-[#46566c] max-sm:hidden">
              {open ? `${open} suggested ${open === 1 ? "edit" : "edits"}` : "No edits waiting"}
            </span>
          </div>
          <div aria-hidden="true" className="flex h-11 items-center gap-1 overflow-hidden border-y border-[#0f2036]/8 bg-white px-3 text-[#46566c] sm:px-5">
            <span className="mr-2 rounded-md px-2 text-[13.5px] whitespace-nowrap">Heading 1</span>
            {TOOLS.map((T, i) => (
              <span key={i} className={clsx("grid size-8 shrink-0 place-items-center rounded-md", T === ListOrdered && "bg-[#e3ebff] text-[#1739a8]")}>
                <T className="size-4" strokeWidth={1.9} />
              </span>
            ))}
            <span className="ml-auto rounded-md bg-[#ecfaf1] px-2.5 py-1 text-[13px] font-medium whitespace-nowrap text-[#0d6b3a] max-sm:hidden">Suggesting</span>
          </div>
          <div className="grid justify-center gap-6 px-4 pt-6 pb-8 sm:px-8 sm:pt-9 lg:grid-cols-[minmax(0,740px)_272px]">
            <article className="paper px-6 py-9 font-serif text-[15.5px] leading-[1.85] sm:px-16 sm:py-14 sm:text-[17px]">
              <h2 className="text-center text-[21px] font-semibold tracking-[-0.01em]">First Amendment to Lease</h2>
              <h3 className="mt-8 font-semibold">1. Rent</h3>
              <p className="mt-2 pl-7 -indent-7">
                1.1 Base rent increases on January 1 of each year by <Edit state={cap} out="an amount set by the Landlord" into="no more than 3 percent" />.
              </p>
              <p className="mt-2 pl-7 -indent-7">1.2 Rent is due on the first business day of the month.</p>
              <h3 className="mt-6 font-semibold">2. Entry</h3>
              <p className="mt-2 pl-7 -indent-7">
                2.1 The Landlord may enter the premises <Edit state={notice} out="at any time" into="on 24 hours’ written notice, except in an emergency" />.<sup className="text-[11px]">1</sup>
              </p>
              <p className="mt-8 w-fit border-t border-[#0f2036]/30 pt-2 pr-10 text-[13px] leading-[1.6] text-[#46566c]">
                <sup>1</sup> Replaces Section 9 of the lease dated March 4, 2024.
              </p>
            </article>
            <div className="flex flex-col gap-3 lg:pt-[118px]">
              <Suggestion who="Priya Shah" initials="PS" tint="blue" state={cap} choose={setCap} says="Puts a ceiling on the yearly increase." />
              <div className="lg:mt-[56px]">
                <Suggestion who="Dana Hale" initials="DH" tint="navy" state={notice} choose={setNotice} says="Jordan’s main complaint. Don’t give this one up." />
              </div>
            </div>
          </div>
        </div>
        <SampleNote>A sample document. Accept or reject its edits.</SampleNote>
      </Shell>
    </section>
  );
}
