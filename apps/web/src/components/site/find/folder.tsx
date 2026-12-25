import { Check } from "lucide-react";
import type { FindArea } from "./areas";
import { FolderHands, PrintButton } from "./folder-hands";
import { PaperFace } from "./papers";

/*
 * The folder you'd take to a first meeting: five papers standing in it and, on its front, the list of them. Ticking one
 * drops that paper into the folder; pointing at a line, or tabbing to it, lifts its paper up to look at. All of that is
 * CSS on the checkboxes (find.css), so it works before any script does. What's ticked is kept nowhere.
 */
export function Folder({ area }: { area: FindArea }) {
  return (
    <FolderHands>
      <div aria-hidden="true" className="file-back" />
      <div aria-hidden="true" className="file-papers">
        {area.papers.map((p, i) => (
          <div key={p.name} data-paper={i} className="file-paper">
            <PaperFace look={p.look} />
          </div>
        ))}
      </div>
      <p className="file-done">That’s all of it. You’re ready.</p>
      <div role="group" aria-labelledby="bring-title" className="file-front">
        <div className="file-tab">
          <h2 id="bring-title">Bring these to the first meeting</h2>
          <svg aria-hidden="true" viewBox="0 0 48 40" preserveAspectRatio="none">
            <path d="M0 0h6c12 0 15 7 20 20s8 20 22 20H0z" fill="currentColor" />
          </svg>
        </div>
        <ul>
          {area.papers.map((p) => (
            <li key={p.name}>
              <label>
                <input type="checkbox" className="sr-only" />
                <span aria-hidden="true" className="file-box">
                  <Check strokeWidth={3.2} />
                </span>
                <span className="file-name">{p.name}</span>
                <span className="file-why">{p.why}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="file-foot">
          <p>
            <span className="file-count" /> of {area.papers.length} in the folder
          </p>
          <PrintButton className="file-print">Print the list</PrintButton>
        </div>
      </div>
    </FolderHands>
  );
}
