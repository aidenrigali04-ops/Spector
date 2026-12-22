import {
  Briefcase,
  Building2,
  Gavel,
  Globe,
  HeartPulse,
  House,
  KeyRound,
  Landmark,
  Lightbulb,
  Scale,
  ScrollText,
  UsersRound,
} from "lucide-react";
import { Shell } from "./heading";

const AREAS = [
  ["Litigation", Gavel],
  ["Family law", UsersRound],
  ["Estate planning", ScrollText],
  ["Real estate", House],
  ["Employment", Briefcase],
  ["Immigration", Globe],
  ["Personal injury", HeartPulse],
  ["Business", Building2],
  ["Criminal defense", Scale],
  ["Landlord and tenant", KeyRound],
  ["Intellectual property", Lightbulb],
  ["Bankruptcy", Landmark],
] as const;

/** Practice areas drifting past under the hero. The second run is a copy, there only so the loop has no seam. */
export function PracticeMarquee() {
  return (
    <div className="pt-4 pb-10 md:pt-6 md:pb-14">
      <Shell>
        <p className="text-center text-[14px] text-muted">One workspace, whatever you practice</p>
      </Shell>
      <div className="site-marquee mt-4">
        <div>
          {[false, true].map((copy) => (
            <ul key={String(copy)} aria-hidden={copy || undefined} className="flex shrink-0 gap-3 py-2 pr-3">
              {AREAS.map(([name, Icon]) => (
                <li key={name} className="site-label flex h-10 items-center gap-2.5 rounded-full bg-paper pr-4 pl-3.5 text-[14.5px] whitespace-nowrap text-ink">
                  <Icon className="size-[17px] text-cta" strokeWidth={1.75} aria-hidden="true" />
                  {name}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
}
