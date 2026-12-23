"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { workflows, type Mode } from "./demo/matter";
import { Workspace } from "./demo/Workspace";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "./links";
import { HeroSky } from "./sky";
import "./site.css";

/**
 * The hero, carried over from the earlier landing page at the owner's request: the blue sky with the courthouse,
 * the headline with "lawyers" in serif italic, and the workspace demo that plays through five workflows.
 */
export function Hero() {
  const [mode, change] = useState<Mode>(workflows[0].id);
  const [launchId, launch] = useState(0);
  const [touring, setTouring] = useState(false);
  const demo = (id: Mode, tour: boolean) => {
    launch((i) => i + 1);
    change(id);
    setTouring(tour);
    const el = document.getElementById("demo");
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ behavior: "smooth", block: window.innerHeight < 865 ? "start" : "center" });
  };

  return (
    <section className="relative isolate overflow-hidden bg-white pb-20 md:pb-28" aria-labelledby="hero-title">
      <HeroSky />
      <div className="mx-auto max-w-[1200px] px-5 pt-36 text-center text-white md:px-8 md:pt-44">
        <h1
          id="hero-title"
          className="mx-auto max-w-[14ch] text-[44px] leading-[1.02] font-semibold tracking-[-0.04em] sm:max-w-none sm:text-[64px] lg:text-[82px]"
        >
          The AI workspace{" "}
          <span className="whitespace-nowrap">
            for <em className="font-serif font-normal tracking-[-0.02em]">lawyers</em>
          </span>
        </h1>
        <p className="mx-auto mt-6 max-w-[34rem] text-balance text-[17px] leading-7 text-white/90 md:text-[19px] md:leading-8">
          Ask, draft and review in one chat, with your clients, matters and documents beside it. Every citation is checked
          against its source before you rely on it.
        </p>
        <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <Link
            href={SITE_LINKS.startFree}
            className="inline-flex h-12 items-center gap-2 rounded-md bg-white px-6 text-[15px] font-medium text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12),0_8px_24px_-8px_rgb(10_30_90/0.45)] transition-colors hover:bg-white/90"
          >
            {START_TRIAL} <ArrowUpRight className="size-4" />
          </Link>
          <Link
            href={SITE_LINKS.demo}
            className="inline-flex h-12 items-center rounded-md border border-white/45 bg-white/10 px-6 text-[15px] font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/20"
          >
            Try the sample firm
          </Link>
        </div>
        <p className="mt-5 text-[14px] text-white/85">{TRIAL_NOTE}</p>
        <p className="mt-1.5 text-[14px] text-white/85">
          Need a lawyer instead?{" "}
          <Link href={SITE_LINKS.directory} className="font-medium text-white underline decoration-white/50 underline-offset-4 hover:decoration-white">
            Search the directory
          </Link>
        </p>
      </div>
      <div className="site-demo mt-14 px-3 md:mt-16 md:px-8">
        <Workspace launchId={launchId} mode={mode} change={change} touring={touring} tour={(active) => demo(active ? workflows[0].id : mode, active)} />
      </div>
    </section>
  );
}
