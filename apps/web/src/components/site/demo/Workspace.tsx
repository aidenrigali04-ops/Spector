"use client";

import './demo.css'
import dynamic from 'next/dynamic'
import { usePlayback } from './usePlayback'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronsUpDown,
  ChevronRight,
  CircleAlert,
  Download,
  Ellipsis,
  FileText,
  ListRestart,
  Maximize2,
  MessageSquare,
  PanelLeft,
  Play,
  Plus,
  RotateCcw,
  Search,
  Signature,
  SquarePen,
  TriangleAlert,
  X,
} from 'lucide-react'
import { Agreement, FileHeader, PdfIcon } from './Agreement'
import { Badge, Dialog } from './ui'
import {
  answerFor,
  clauses,
  fileName,
  original,
  people,
  questions,
  recents,
  workflows,
  type Answer,
  type Mode,
} from './matter'

/*
 * The CRM, signing and portal screens appear only after the first workflow has played, so their code loads after the
 * page is up (on idle, below) instead of with the hero.
 */
const loadDesks = () => import('./Desks')
const Desk = dynamic(() => loadDesks().then((m) => m.Desk), {
  ssr: false,
  loading: () => <div className="firm-desk" aria-busy="true" />,
})

type DemoProps = {
  member?: { name: string; firm: string }
  mode: Mode
  launchId: number
  change: (mode: Mode) => void
  touring: boolean
  tour: (active: boolean) => void
}

const blanks = () => clauses.map(() => '')
const initial = () => clauses.map((c) => c.proposal)

function Assistant({ children }: { children: ReactNode }) {
  return (
    <div className="assistant">
      <div className="assistant-id">
        <Badge />
        Spector
        <span className="assistant-meta">
          <FileText aria-hidden="true" />
          Read {fileName}
        </span>
      </div>
      {children}
    </div>
  )
}

export function Workspace({ member, mode, change, touring, tour, launchId }: DemoProps) {
  const frame = useRef<HTMLElement>(null)
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => void loadDesks(), { timeout: 4000 })
      return () => window.cancelIdleCallback(id)
    }
    const t = window.setTimeout(() => void loadDesks(), 2500)
    return () => window.clearTimeout(t)
  }, [])
  const [desk, setDesk] = useState(false)
  const [client, setClient] = useState<number | null>(null)
  const [portalTab, setPortalTab] = useState('Overview')
  const [reply, setReply] = useState('')
  const [mail, setMail] = useState<string[]>([])
  const manualSigning = useRef(false)
  const [collapsed, collapse] = useState(false)
  const [overlay, setOverlay] = useState<'search' | 'document' | null>(null)
  const [query, setQuery] = useState('')
  const [menu, setMenu] = useState<'actions' | 'suggestions' | 'modes' | null>(null)
  const [selected, select] = useState(2)
  const [focusId, setFocus] = useState(0)
  const [detail, setDetail] = useState(false)
  const [fresh, setFresh] = useState(false)
  const [messages, setMessages] = useState<{ question: string; answer: Answer }[]>([])
  const [prompt, setPrompt] = useState('')
  const [edits, setEdits] = useState(blanks)
  const [proposals, setProposals] = useState(initial)
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const [signed, setSigned] = useState(0)
  const [downloaded, setDownloaded] = useState(false)
  const [downloadError, setDownloadError] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLInputElement>(null)
  const [pendingSection, setPendingSection] = useState<number | null>(null)
  const workflow = workflows.find((w) => w.id === mode)!
  const index = workflows.indexOf(workflow)
  const which = Math.max(0, Math.min(2, selected - 2))
  const approved = edits.filter(Boolean).length
  const editing =
    writing || (mode === 'analysis' && !!prompt) || (mode === 'portal' && portalTab === 'Messages' && !!reply)
  const playback = usePlayback(
    frame,
    mode,
    Boolean(member || overlay || menu || editing),
    (cue) => {
      if (mode === 'analysis' && !messages.length && !fresh) {
        showRef(cue === 0 && !detail ? selected : selected < 4 ? selected + 1 : 2)
        setDetail(true)
      } else if (mode === 'draft') {
        showRef(selected === 4 ? 2 : selected + 1)
      } else if (mode === 'sign') {
        if (desk) setDesk(false)
        else if (!manualSigning.current) setSigned((n) => Math.min(2, n + 1))
      } else if (mode === 'client') {
        setClient(client === null ? 0 : null)
      } else if (mode === 'portal') setPortalTab(portalTab === 'Overview' ? 'Messages' : 'Overview')
    },
    (next) => {
      if (next === 'analysis' && !manualSigning.current) setSigned(0)
      open(next, next === 'sign')
    },
  )
  const showDesk = mode === 'client' || mode === 'portal' || (mode === 'sign' && desk)
  const sample = { mode, selected, focusId, edits, proposals, signed }

  useEffect(() => {
    if (!menu) return
    const dismiss = (e: Event) => {
      if (!(e.target as Element).closest('[data-popup]')) setMenu(null)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
  // A change of workflow (or a launch from a link outside the demo) resets what the demo shows. Done while rendering,
  // React's pattern for adjusting state to a prop, rather than in an effect (which would render twice).
  const [seen, setSeen] = useState({ mode, touring, launchId })
  if (seen.mode !== mode || seen.touring !== touring || seen.launchId !== launchId) {
    const launched = seen.launchId !== launchId && launchId > 0
    const switched = seen.mode !== mode || seen.touring !== touring
    setSeen({ mode, touring, launchId })
    // Links outside the demo open the product's home, even when it is already selected.
    if (launched) {
      setClient(null)
      setDesk(mode === 'sign' && !touring)
      setPortalTab('Overview')
      if (mode === 'analysis') {
        setFresh(false)
        setDetail(false)
        setFocus(0)
        select(2)
      }
    }
    if (switched) {
      setMenu(null)
      setFresh(false)
      setWriting(false)
      setDetail(false)
      setFocus(0)
      setMessages([])
      setPrompt('')
      select((prev) => (mode === 'draft' && prev >= 2 && prev <= 4 ? prev : 2))
      if (pendingSection !== null && mode === 'analysis') {
        select(pendingSection)
        setFocus((n) => n + 1)
        setDetail(true)
        setPendingSection(null)
      }
    }
  }
  useEffect(() => {
    if (log.current) log.current.scrollTop = 0
  }, [mode, touring])
  useEffect(() => {
    const el = log.current
    if (el && messages.length) el.scrollTop = el.scrollHeight
  }, [messages])
  useEffect(() => {
    const el = log.current
    const active = el?.querySelector('.finding.active')
    if (el && active) {
      const clipping = active.getBoundingClientRect().bottom - el.getBoundingClientRect().bottom
      if (clipping > 0) el.scrollTop += clipping + 12
    }
  }, [detail, selected])
  function showRef(section: number) {
    select(section)
    setFocus((n) => n + 1)
    setWriting(false)
  }
  function open(id: Mode, showIndex = false) {
    setDesk(showIndex && id === 'sign')
    setClient(null)
    setPortalTab('Overview')
    setMenu(null)
    setOverlay(null)
    setWriting(false)
    setFresh(false)
    setDetail(false)
    setMessages([])
    setPrompt('')
    if (log.current) log.current.scrollTop = 0
    if (id === 'analysis') {
      select(2)
      setFocus(0)
    }
    change(id)
  }
  function newChat() {
    open('analysis')
    requestAnimationFrame(() => {
      setFresh(true)
      composer.current?.focus()
    })
  }
  function reset() {
    manualSigning.current = false
    setMail([])
    setReply('')
    setEdits(blanks())
    setProposals(initial())
    setSigned(0)
    open('analysis')
  }
  function ask(question: string) {
    if (!question.trim()) return
    const answer = answerFor(question, edits, signed)
    setMessages((list) => [...list, { question: question.trim(), answer }])
    setPrompt('')
    setMenu(null)
    if (answer.ref) showRef(answer.ref)
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    ask(prompt)
  }
  function updateClause(value: string) {
    setEdits(edits.map((edit, i) => (i === which ? value : edit)))
    manualSigning.current = false
    setSigned(0)
  }
  async function download() {
    setDownloadError(false)
    try {
      const { downloadPdf } = await import('./download')
      await downloadPdf(edits, signed)
      setDownloaded(true)
      setTimeout(() => setDownloaded(false), 1800)
    } catch {
      setDownloadError(true)
    }
  }
  function tourStep(offset: number) {
    const next = workflows[index + offset]
    if (next) open(next.id)
    else tour(false)
  }
  function analysis() {
    return (
      <>
        {!fresh && (
          <>
            <div className="question">Review this agreement and flag any risks for Meridian Labs.</div>
            <Assistant>
              <p className="stream">
                I found <strong>3 clauses</strong> in the Master Services Agreement that need your attention.
              </p>
              <div className="findings">
                {clauses.map((clause, i) => {
                  const active = selected === i + 2 && detail
                  return (
                    <div className={'finding' + (active ? ' active' : '')} key={clause.title}>
                      <button
                        aria-expanded={active}
                        onClick={() => {
                          showRef(i + 2)
                          setDetail(!active)
                        }}
                      >
                        {edits[i] ? (
                          <CheckCircle2 className="success" />
                        ) : i === 0 ? (
                          <TriangleAlert className="risk" />
                        ) : (
                          <CircleAlert className="caution" />
                        )}
                        <span>{clause.issue}</span>
                        <small>§ {i + 2}</small>
                        <ChevronRight className="chev" />
                      </button>
                      {active && (
                        <div className="finding-detail">
                          <p>{edits[i] ? 'Revision accepted in the working copy.' : clause.finding}</p>
                          <button className="action-link" onClick={() => open('draft')}>
                            {edits[i] ? 'View revision' : 'Draft revision'} <ArrowRight />
                          </button>
                          <button className="action-link mobile-source" onClick={() => setOverlay('document')}>
                            View source <FileText />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {!detail && !messages.length && (
                <button className="action-link" onClick={() => open('draft')}>
                  Review revisions <ArrowRight />
                </button>
              )}
            </Assistant>
          </>
        )}
        {fresh && !messages.length && (
          <div className="new-chat">
            <Badge />
            <h3>Ask about this agreement</h3>
            {questions.slice(0, 4).map((q) => (
              <button key={q} onClick={() => ask(q)}>
                {q}
                <ArrowUp />
              </button>
            ))}
          </div>
        )}
        {messages.map(({ question, answer }, i) => (
          <div key={i} className="exchange">
            <div className="question">{question}</div>
            <Assistant>
              <p>{answer.text}</p>
              {answer.ref && (
                <button
                  className="action-link"
                  onClick={() => {
                    showRef(answer.ref!)
                    if (matchMedia('(max-width: 880px)').matches) setOverlay('document')
                  }}
                >
                  View section {answer.ref} <FileText />
                </button>
              )}
              {answer.action && (
                <button className="action-link" onClick={() => open(answer.action!)}>
                  Open {workflows.find((w) => w.id === answer.action)?.name} <ArrowRight />
                </button>
              )}
            </Assistant>
          </div>
        ))}
      </>
    )
  }

  function drafting() {
    return (
      <>
        <div className="question">Revise the flagged clauses for Meridian Labs.</div>
        <Assistant>
          <p>Review each proposed change before adding it to the agreement.</p>
          <div className="clause-tabs">
            {clauses.map((item, i) => (
              <button key={item.title} aria-pressed={i === which} onClick={() => showRef(i + 2)}>
                {edits[i] && <Check />}§ {i + 2}
              </button>
            ))}
          </div>
          <h4>{clauses[which].title}</h4>
          {writing ? (
            <textarea
              aria-label="Edit proposed clause"
              rows={5}
              maxLength={800}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          ) : (
            <p className="proposal">{proposals[which]}</p>
          )}
          <div className="button-row">
            {writing ? (
              <>
                <button
                  className="primary small"
                  disabled={!text.trim()}
                  onClick={() => {
                    setProposals(proposals.map((p, i) => (i === which ? text.trim() : p)))
                    setWriting(false)
                  }}
                >
                  Save proposal
                </button>
                <button className="secondary small" onClick={() => setWriting(false)}>
                  Cancel
                </button>
              </>
            ) : edits[which] ? (
              <>
                <span className="success">
                  <CheckCircle2 /> Accepted
                </span>
                <button className="secondary small" onClick={() => updateClause('')}>
                  Undo
                </button>
              </>
            ) : (
              <>
                <button className="primary small" onClick={() => updateClause(proposals[which])}>
                  <Check /> Accept change
                </button>
                <button
                  className="secondary small"
                  onClick={() => {
                    setText(proposals[which])
                    setWriting(true)
                  }}
                >
                  Edit
                </button>
              </>
            )}
          </div>
          {signed > 0 && <small>Changing the agreement resets sample signatures.</small>}
          <button className="action-link" onClick={() => open('sign')}>
            Prepare for signature <ArrowRight />
          </button>
        </Assistant>
      </>
    )
  }

  function signatures() {
    return (
      <>
        <button className="all-files action-link" onClick={() => setDesk(true)}>
          <ArrowLeft /> All agreements
        </button>
        <div className="question">Prepare the agreement for signature.</div>
        <Assistant>
          <p>
            {signed === 2
              ? 'Both parties have signed. The completed sample is on the client record.'
              : 'The agreement is ready for review. Signers will receive it in this order.'}
          </p>
          <div className="signers">
            {people.map(({ name, company }, i) => (
              <div key={name}>
                <span className="initials">
                  {name
                    .split(' ')
                    .map((n) => n[0])
                    .join('')}
                </span>
                <div>
                  <strong>{name}</strong>
                  <small>{company}</small>
                </div>
                <small className={i < signed ? 'success' : ''}>
                  {i < signed ? 'Signed' : i === signed ? 'Up next' : 'Waiting'}
                </small>
              </div>
            ))}
          </div>
          <div className="button-row">
            {signed < 2 ? (
              <button
                className="primary small"
                onClick={() => {
                  manualSigning.current = true
                  setSigned(signed + 1)
                }}
              >
                <Signature />
                Simulate {people[signed].name.split(' ')[0]}’s signature
              </button>
            ) : (
              <button className="primary small" onClick={download}>
                <Download /> Save sample PDF
              </button>
            )}
            {signed > 0 && (
              <button
                className="icon-button"
                aria-label="Reset signatures"
                title="Reset signatures"
                onClick={() => {
                  manualSigning.current = true
                  setSigned(0)
                }}
              >
                <RotateCcw />
              </button>
            )}
          </div>
          <small>Demo only. No one will receive a document.</small>
          <button
            className="action-link"
            onClick={() => {
              open('client')
              setClient(0)
            }}
          >
            View client record <ArrowRight />
          </button>
        </Assistant>
      </>
    )
  }

  return (
    <section
      id="demo"
      ref={frame}
      className="demo"
      data-playing={playback.playing}
      aria-label={member ? 'Spector trial workspace' : 'Interactive Spector demo'}
      tabIndex={-1}
    >
      {touring && (
        <div className="tour">
          <div>
            <strong>
              {index + 1} / {workflows.length} &nbsp; {workflow.name}
            </strong>
            <p>{workflow.tour}</p>
          </div>
          <div className="button-row">
            <button
              className="icon-button"
              disabled={!index}
              onClick={() => tourStep(-1)}
              aria-label="Previous tour step"
            >
              <ArrowLeft />
            </button>
            <button className="primary small" onClick={() => tourStep(1)}>
              {index === workflows.length - 1 ? 'Finish' : 'Next'}
              <ArrowRight />
            </button>
            <button className="icon-button" onClick={() => tour(false)} aria-label="End tour">
              <X />
            </button>
          </div>
        </div>
      )}
      <div className={'workspace' + (collapsed ? ' collapsed' : '')}>
        <aside>
          <header className="window-head">
            <Badge />
            <b>Spector</b>
            <button
              className="icon-button"
              onClick={() => collapse(!collapsed)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeft />
            </button>
          </header>
          <button className="matter-switch" onClick={() => open('client', true)} title="Open the client record">
            <span className="matter-mono" aria-hidden="true">
              M
            </span>
            <span className="matter-name">
              <b>Meridian Labs, Inc.</b>
              <small>Master services agreement</small>
            </span>
            <ChevronsUpDown aria-hidden="true" />
          </button>
          <div className="side-links">
            <button onClick={newChat}>
              <SquarePen />
              New chat
            </button>
            <button
              onClick={() => {
                setQuery('')
                setOverlay('search')
              }}
            >
              <Search />
              Search
              <kbd aria-hidden="true">⌘K</kbd>
            </button>
            <h4>This matter</h4>
            {workflows.map((w) => (
              <button key={w.id} onClick={() => open(w.id, true)} aria-pressed={mode === w.id && !fresh}>
                <w.icon />
                {w.name}
              </button>
            ))}
            <h4>Chats</h4>
            {recents.map((r) => (
              <button
                key={r.label}
                onClick={() => {
                  open(r.mode)
                  if (r.mode === 'draft') showRef(2)
                }}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="account">
            <span className="initials">
              {member
                ? member.name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((word) => word[0])
                    .join('')
                    .toUpperCase()
                : 'RL'}
            </span>
            <div>
              {member?.name ?? 'Rachel Lee'}
              <small>{member?.firm ?? 'Hale & Ortiz LLP'}</small>
            </div>
          </div>
        </aside>
        <nav className="mobile-tabs" aria-label="Preview tools">
          {workflows.map((w) => (
            <button key={w.id} onClick={() => open(w.id, true)} aria-pressed={mode === w.id}>
              <w.icon />
              {w.short}
            </button>
          ))}
        </nav>
        {showDesk ? (
          <Desk
            key={mode}
            mode={mode}
            signed={signed}
            approved={approved}
            go={open}
            selected={client}
            selectClient={setClient}
            preview={() => setOverlay('document')}
            tab={portalTab}
            setTab={setPortalTab}
            draft={reply}
            setDraft={setReply}
            messages={mail}
            send={() => {
              setMail([...mail, reply.trim()])
              setReply('')
            }}
            sign={() => open('sign')}
            collapsed={collapsed}
            expand={() => collapse(false)}
          />
        ) : (
          <>
            <div className="chat">
              <header className="window-head chat-head">
                {collapsed && (
                  <button
                    className="icon-button restore"
                    onClick={() => collapse(false)}
                    aria-label="Show sidebar"
                  >
                    <PanelLeft />
                  </button>
                )}
                <span className="crumb">Meridian Labs</span>
                <span className="crumb-sep" aria-hidden="true">
                  /
                </span>
                <div data-popup>
                  <button
                    className="mode-button"
                    aria-expanded={menu === 'modes'}
                    onClick={() => setMenu(menu === 'modes' ? null : 'modes')}
                  >
                    {fresh ? 'New chat' : workflow.name}
                    <ChevronDown />
                  </button>
                  {menu === 'modes' && (
                    <div className="pop">
                      {workflows.map((w) => (
                        <button key={w.id} onClick={() => open(w.id, true)}>
                          <w.icon />
                          {w.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div data-popup>
                  <button
                    className="icon-button"
                    title="Demo options"
                    aria-label="Demo options"
                    aria-expanded={menu === 'actions'}
                    onClick={() => setMenu(menu === 'actions' ? null : 'actions')}
                  >
                    <Ellipsis />
                  </button>
                  {menu === 'actions' && (
                    <div className="pop right">
                      <button onClick={newChat}>
                        <SquarePen />
                        New chat
                      </button>
                      <button
                        onClick={() => {
                          setMenu(null)
                          tour(!touring)
                        }}
                      >
                        <Play />
                        {touring ? 'End tour' : 'Product tour'}
                      </button>
                      <button onClick={reset}>
                        <ListRestart />
                        Reset sample
                      </button>
                    </div>
                  )}
                </div>
              </header>
              <button className="view-doc" onClick={() => setOverlay('document')}>
                <PdfIcon />
                {fileName}.pdf <Maximize2 />
              </button>
              <div ref={log} className="chat-log" tabIndex={0} aria-label="Demo conversation">
                <div className="conversation" key={mode} aria-live={playback.playing ? 'off' : 'polite'}>
                  {mode === 'analysis' ? analysis() : mode === 'draft' ? drafting() : signatures()}
                </div>
              </div>
              {mode === 'analysis' && (
                <form className="composer" onSubmit={submit}>
                  <input
                    aria-label="Ask about this sample agreement"
                    ref={composer}
                    value={prompt}
                    maxLength={400}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Ask about this agreement…"
                  />
                  <div className="composer-row">
                  <div data-popup>
                    <button
                      type="button"
                      aria-expanded={menu === 'suggestions'}
                      className="composer-chip"
                      onClick={() => setMenu(menu === 'suggestions' ? null : 'suggestions')}
                    >
                      <Plus />
                      Suggestions
                    </button>
                    {menu === 'suggestions' && (
                      <div className="pop questions">
                        {questions.map((q) => (
                          <button type="button" onClick={() => ask(q)} key={q}>
                            {q}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="composer-source" title="Spector answers from this document">
                    <FileText aria-hidden="true" />
                    {fileName}
                  </span>
                  <button type="submit" aria-label="Ask Spector" className="send" disabled={!prompt.trim()}>
                    <ArrowUp />
                  </button>
                  </div>
                </form>
              )}
            </div>
            <div className="document">
              <FileHeader expand={() => setOverlay('document')} download={download} downloaded={downloaded} />
              <Agreement data={sample} />
            </div>
          </>
        )}
      </div>
      {downloadError && <p role="alert">The PDF could not be downloaded. Try again.</p>}
      {overlay === 'document' && (
        <Dialog title="Sample agreement" close={() => setOverlay(null)} wide>
          <FileHeader download={download} downloaded={downloaded} />
          <Agreement data={sample} expanded />
        </Dialog>
      )}
      {overlay === 'search' && (
        <Dialog title="Search the sample matter" close={() => setOverlay(null)}>
          <h2>Search workspace</h2>
          <input
            type="search"
            className="search"
            autoFocus
            placeholder="Search clauses, chats, or clients"
            aria-label="Search workspace"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="search-list">
            {[
              ...recents,
              { label: 'Meridian Labs, Inc.', mode: 'client' as const },
              ...clauses.map((c, i) => ({
                label: c.title,
                mode: 'analysis' as const,
                content: c.issue + ' ' + original(i),
                section: i + 2,
              })),
            ]
              .filter((row) =>
                (row.label + ('content' in row ? ' ' + row.content : ''))
                  .toLowerCase()
                  .includes(query.trim().toLowerCase()),
              )
              .map((row) => (
                <button
                  key={row.label}
                  onClick={() => {
                    open(row.mode)
                    if ('section' in row) {
                      if (mode === 'analysis') {
                        showRef(row.section)
                        setDetail(true)
                      } else setPendingSection(row.section)
                    }
                  }}
                >
                  {'section' in row ? <FileText /> : row.mode === 'client' ? <Search /> : <MessageSquare />}
                  {row.label}
                </button>
              ))}
            <p>No matches in this sample matter.</p>
          </div>
        </Dialog>
      )}
    </section>
  )
}
