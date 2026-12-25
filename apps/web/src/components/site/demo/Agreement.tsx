"use client";

import { useEffect, useRef } from 'react'
import { Check, Download, Maximize2 } from 'lucide-react'
import { clauses, fileName, introduction, scope, fees, people, original, type Mode } from './matter'

export type PaperData = {
  mode: Mode
  selected: number
  edits: string[]
  proposals: string[]
  signed: number
  focusId: number
}

function SignatureLines({ signed }: { signed: number }) {
  return (
    <div className="signature-lines">
      {people.map(({ name, company }, i) => (
        <div key={name}>
          <span key={String(signed > i)} className="ink">
            {signed > i ? name : ''}
          </span>
          <strong>{name}</strong>
          <br />
          {company}
        </div>
      ))}
    </div>
  )
}

export function Agreement({ data, expanded = false }: { data: PaperData; expanded?: boolean }) {
  const { mode, selected, edits, proposals, signed, focusId } = data
  const paper = useRef<HTMLDivElement>(null)
  const [introStart, introEnd] = introduction.split(people[0].company)
  useEffect(() => {
    const node = paper.current!
    const id = requestAnimationFrame(() => {
      const current = node.querySelector<HTMLElement>('[data-current=true]')
      const offset = current
        ? current.getBoundingClientRect().top - node.getBoundingClientRect().top + node.scrollTop
        : 0
      const top =
        mode === 'sign'
          ? node.scrollHeight
          : (mode === 'analysis' && !focusId && selected === 2) || mode === 'client'
            ? 0
            : offset - 52
      node.scrollTo({
        top,
        behavior: focusId && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant',
      })
    })
    return () => cancelAnimationFrame(id)
  }, [mode, focusId, selected, expanded])
  return (
    <div
      className={'paper-holder' + (expanded ? ' expanded' : '')}
      ref={paper}
      tabIndex={0}
      aria-label="Sample agreement preview"
    >
      <article className="paper">
        <h3>{fileName}</h3>
        <p>
          {introStart}
          <span className={mode === 'analysis' && !focusId ? 'party' : ''}>{people[0].company}</span>
          {introEnd}
        </p>
        <div data-current={selected === 1}>
          <h4>1. Scope of Services</h4>
          <p className={selected === 1 ? 'marked' : ''}>{scope}</p>
        </div>
        {clauses.map((item, i) => {
          const active = selected === i + 2 && (mode === 'analysis' || mode === 'draft')
          return (
            <div key={item.title} data-current={active}>
              <h4>
                {i + 2}. {item.title}
              </h4>
              {mode === 'draft' && active && !edits[i] ? (
                <p>
                  <del>{original(i)}</del> <ins>{proposals[i]}</ins>
                </p>
              ) : (
                <p>
                  {edits[i] ? (
                    <span className={active ? 'approved' : ''}>{edits[i]}</span>
                  ) : (
                    <>
                      {item.lead}
                      <span className={active || (mode === 'analysis' && !focusId) ? 'marked' : ''}>
                        {item.source}
                      </span>
                    </>
                  )}
                </p>
              )}
            </div>
          )
        })}
        <div data-current={selected === 5}>
          <h4>5. Fees and Payment</h4>
          <p className={selected === 5 ? 'marked' : ''}>{fees}</p>
        </div>
        <h4>6. Signatures</h4>
        <p>By signing below, the parties agree to the terms of this Agreement.</p>
        <SignatureLines signed={signed} />
        <div className="paper-end">SAMPLE AGREEMENT · FOR DEMONSTRATION ONLY</div>
      </article>
    </div>
  )
}

export function PdfIcon() {
  return (
    <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden="true">
      <path
        d="M5 1.5h8l5.5 5.4V21a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 21V3A1.5 1.5 0 0 1 5 1.5Z"
        fill="#fff"
        stroke="#EF5651"
        strokeWidth="1.3"
      />
      <path d="M13 2v4a1.2 1.2 0 0 0 1.2 1.2h4" fill="none" stroke="#EF5651" strokeWidth="1.3" />
      <rect x="0" y="10.2" width="19.5" height="9.2" rx="1.6" fill="#e9433b" />
      <text x="9.7" y="17" textAnchor="middle" fontFamily="Arial" fontWeight="bold" fontSize="6.7" fill="white">
        PDF
      </text>
    </svg>
  )
}

export function FileHeader({
  expand,
  download,
  downloaded,
}: {
  expand?: () => void
  download: () => void
  downloaded: boolean
}) {
  return (
    <header className="file-head window-head">
      <PdfIcon />
      <span>{fileName}.pdf</span>
      <button
        className="icon-button"
        title="Download sample PDF"
        onClick={download}
        aria-label="Download sample PDF"
      >
        {downloaded ? <Check className="success" /> : <Download />}
      </button>
      {expand && (
        <button className="icon-button" aria-label="Expand document" title="Expand document" onClick={expand}>
          <Maximize2 />
        </button>
      )}
    </header>
  )
}
