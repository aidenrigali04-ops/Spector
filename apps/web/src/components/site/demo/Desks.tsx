"use client";

import { useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Landmark,
  ListFilter,
  MessageCircle,
  PanelLeft,
  PenLine,
  Search,
  Send,
  Signature,
  X,
} from 'lucide-react'
import { ProductLogo } from './marks'
import { PdfIcon } from './Agreement'
import { fileName, type Mode } from './matter'

export const clients = [
  {
    name: 'Meridian Labs',
    contact: 'Avery Chen',
    matter: 'Atlas Design services agreement',
    practice: 'Corporate',
    lawyer: 'Rachel Lee',
    status: 'Client',
    last: 'Just now',
  },
  {
    name: 'Northline Studio',
    contact: 'Jules Scott',
    matter: 'Trademark registration',
    practice: 'IP',
    lawyer: 'Daniel Hale',
    status: 'Client',
    last: '15 min ago',
  },
  {
    name: 'Linden Partners',
    contact: 'Hannah Park',
    matter: 'Partnership agreement',
    practice: 'Corporate',
    lawyer: 'Rachel Lee',
    status: 'Lead',
    last: '1 hr ago',
  },
  {
    name: 'Evergreen Foods',
    contact: 'Alex Gardner',
    matter: 'Vendor renewal',
    practice: 'Commercial',
    lawyer: 'Sofia Ortiz',
    status: 'Client',
    last: '2 hrs ago',
  },
  {
    name: 'Birch & Co.',
    contact: 'Jess Ramirez',
    matter: 'Office lease',
    practice: 'Real estate',
    lawyer: 'Rachel Lee',
    status: 'Client',
    last: 'Yesterday',
  },
  {
    name: 'Atlas Ridge',
    contact: 'William Ellis',
    matter: 'Contractor agreement',
    practice: 'Employment',
    lawyer: 'Daniel Hale',
    status: 'Lead',
    last: 'Yesterday',
  },
]
type BaseProps = {
  signed: number
  go: (id: Mode) => void
  preview: () => void
}
type DeskProps = BaseProps & {
  selected: number | null
  selectClient: (i: number | null) => void
  approved: number
}

function Crm({ signed, go, preview, selected, selectClient, approved }: DeskProps) {
  const [tab, setTab] = useState('Clients')
  const [view, setView] = useState('All clients')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [tasks, setTasks] = useState<number[]>([])
  const rows = clients.filter(
    (c, i) =>
      (view === 'All clients' ||
        (view === 'My clients' && c.lawyer === 'Rachel Lee') ||
        (view === 'Leads' && c.status === 'Lead') ||
        (view === 'Needs attention' && [0, 2, 3].includes(i) && !tasks.includes(i))) &&
      (!filter || c.practice === filter) &&
      [c.name, c.contact, c.matter, c.lawyer].some((text) => text.toLowerCase().includes(search.toLowerCase())),
  )
  const active = selected === null ? null : clients[selected]
  return (
    <>
      <div className="desk-nav">
        {['Clients', 'People', 'My tasks'].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              setTab(t)
              selectClient(null)
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="desk-content">
        <h3>
          {tab} <small>{rows.length}</small>
        </h3>
        <div className="saved-views">
          {['All clients', 'My clients', 'Leads', 'Needs attention'].map((item) => (
            <button
              key={item}
              aria-pressed={view === item}
              onClick={() => {
                setView(item)
                selectClient(null)
              }}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="list-tools">
          <label>
            <Search />
            <input
              type="search"
              placeholder={'Search ' + tab.toLowerCase()}
              value={search}
              aria-label="Search CRM"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label>
            <ListFilter />
            <select aria-label="Practice area" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Practice area</option>
              {Array.from(new Set(clients.map((c) => c.practice))).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="crm-table">
          <div className="crm-row crm-labels">
            <span>{tab === 'Clients' ? 'Client name' : tab === 'People' ? 'Contact' : 'Task'}</span>
            <span>Status</span>
            <span>Practice area</span>
            <span>Attorney</span>
            <span>Last activity</span>
          </div>
          {rows.map((c) => {
            const i = clients.indexOf(c)
            return (
              <button
                key={c.name}
                className="crm-row"
                onClick={() => selectClient(i)}
                aria-expanded={selected === i}
              >
                <span>
                  <span className={'avatar color' + i}>{(tab === 'People' ? c.contact : c.name)[0]}</span>
                  {tab === 'Clients' ? c.name : tab === 'People' ? c.contact : 'Follow up · ' + c.name}
                </span>
                <span>
                  <b className={'label ' + (c.status === 'Lead' ? 'pending' : '')}>
                    {tab === 'My tasks' ? (tasks.includes(i) ? 'Done' : 'Open') : c.status}
                  </b>
                </span>
                <span>{c.practice}</span>
                <span>{c.lawyer}</span>
                <span>{c.last}</span>
                <ChevronRight />
              </button>
            )
          })}
          {!rows.length && (
            <p className="empty">
              No matching records.{' '}
              <button
                className="action-link"
                onClick={() => {
                  setView('All clients')
                  setFilter('')
                  setSearch('')
                }}
              >
                Clear filters
              </button>
            </p>
          )}
        </div>
      </div>
      {active && selected !== null && (
        <div
          className="record-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) selectClient(null)
          }}
        >
          <div className="record-sheet">
            <button
              className="icon-button close"
              aria-label="Close client preview"
              onClick={() => selectClient(null)}
            >
              <X />
            </button>
            <div className="client-profile">
              <span className={'avatar color' + selected}>{active.name[0]}</span>
              <div>
                <h3>{active.name}</h3>
                <small>
                  {active.practice} · {active.status}
                </small>
              </div>
            </div>
            <div className="client-record">
              <h4>About this client</h4>
              <dl>
                <dt>Primary contact</dt>
                <dd>{active.contact}</dd>
                <dt>Attorney</dt>
                <dd>{active.lawyer}</dd>
                <dt>Last activity</dt>
                <dd>{active.last}</dd>
              </dl>
              <h4>{active.matter}</h4>
              {selected === 0 && (
                <>
                  <button className="client-file" onClick={preview}>
                    <PdfIcon />
                    {fileName}.pdf <ChevronRight />
                  </button>
                  <button className="record-row" onClick={() => go('draft')}>
                    <PenLine />
                    Revisions accepted <b>{approved} of 3</b>
                    <ChevronRight />
                  </button>
                  <button className="record-row" onClick={() => go('sign')}>
                    <Signature />
                    Signatures <b>{signed} of 2</b>
                    <ChevronRight />
                  </button>
                  <button className="record-row" onClick={() => go('portal')}>
                    <ProductLogo product="portal" />
                    Client Portal <ChevronRight />
                  </button>
                </>
              )}
              <h4>Next task</h4>
              <button
                onClick={() =>
                  setTasks(tasks.includes(selected) ? tasks.filter((i) => i !== selected) : [...tasks, selected])
                }
              >
                {tasks.includes(selected) ? <CircleCheck className="success" /> : <CircleDashed />} Follow up with{' '}
                {active.contact}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function SignatureDesk({ signed, sign, go, preview }: BaseProps & { sign: () => void }) {
  const [template, setTemplate] = useState(0)
  const [filter, setFilter] = useState('All')
  const templates = ['Service agreement', 'Engagement letter', 'Mutual NDA', 'Fee agreement']
  const status = signed === 2 ? 'Completed' : signed === 1 ? 'In progress' : 'Ready to sign'
  return (
    <div className="desk-content signing-desk">
      <h3>Start an agreement</h3>
      <div className="templates">
        {templates.map((title, i) => (
          <button key={title} onClick={() => setTemplate(i)} aria-pressed={template === i}>
            <div className="thumb">
              <div>
                <b>{title}</b>
                <i />
                <i />
                <i />
                <i />
                <i />
                <span className="ink">{i % 2 ? 'Rachel Lee' : 'Avery Chen'}</span>
              </div>
            </div>
            {title}
          </button>
        ))}
      </div>
      {template === 0 ? (
        <>
          <h3>{signed === 2 ? 'Completed' : 'Waiting on you'}</h3>
          <div className="waiting">
            <ProductLogo product="agreements" size={35} />
            <div>
              <strong>{fileName}</strong>
              <small>Meridian Labs · {signed} of 2 signed</small>
            </div>
            <button className="primary small" onClick={sign}>
              <PenLine />
              {signed === 2 ? 'View signed' : 'Review & sign'}
            </button>
          </div>
        </>
      ) : (
        <div className="template-details">
          <h3>{templates[template]}</h3>
          <p>
            {
              [
                '',
                'Outline the scope of representation, fees, and responsibilities for a new client.',
                'Define what both parties must keep confidential and for how long.',
                'Set out billing terms, payment dates, and the retainer amount.',
              ][template]
            }
          </p>
          <button className="action-link" onClick={() => setTemplate(0)}>
            Return to sample agreement <ArrowRight />
          </button>
        </div>
      )}
      <div className="recent-heading">
        <h3>Recent agreements</h3>
        <select aria-label="Filter recent agreements" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {['All', 'Draft', status].map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
      </div>
      {filter !== 'Draft' && (
        <button className="recent-agreement" onClick={preview}>
          <PdfIcon />
          {fileName}
          <span className="label">{status}</span>
          <ChevronRight />
        </button>
      )}
      {(filter === 'All' || filter === 'Draft') && (
        <button className="recent-agreement" onClick={() => go('draft')}>
          <ProductLogo product="docs" />
          Meridian revision<span className="label pending">Draft</span>
          <ChevronRight />
        </button>
      )}
    </div>
  )
}

type PortalProps = BaseProps & {
  sign: () => void
  tab: string
  setTab: (t: string) => void
  draft: string
  setDraft: (s: string) => void
  messages: string[]
  send: () => void
}
function Portal({ signed, sign, preview, tab, setTab, messages, draft, setDraft, send }: PortalProps) {
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (draft.trim()) send()
  }
  return (
    <div className="desk-content portal">
      <div className="portal-brand">
        <Landmark />
        Hale & Ortiz LLP <span className="initials">AC</span>
      </div>
      <h3>Welcome back, Avery</h3>
      <p>Meridian Labs, Inc. &nbsp; / &nbsp; Atlas Design services agreement</p>
      <div className="saved-views">
        {['Overview', 'Documents', 'Messages'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Overview' && (
        <>
          <div className="portal-step">
            <div>
              <small>Next step</small>
              <h4>
                {
                  ['Review and sign your agreement', 'Waiting for Atlas Design', 'Your signed copy is ready'][
                    signed
                  ]
                }
              </h4>
              <button className="primary small" onClick={signed ? preview : sign}>
                {signed ? 'View agreement' : 'Review & sign'} <ArrowRight />
              </button>
            </div>
            <ol>
              {['Agreement prepared', 'Meridian signature', 'Atlas signature'].map((t, i) => (
                <li key={t}>
                  {i <= signed ? <CircleCheck className="success" /> : <CircleDashed />}
                  {t}
                </li>
              ))}
            </ol>
          </div>
          <div className="waiting">
            <span className="initials">RL</span>
            <div>
              Rachel Lee<small>Your attorney</small>
            </div>
            <button className="secondary small" onClick={() => setTab('Messages')}>
              <MessageCircle />
              Message
            </button>
          </div>
        </>
      )}
      {tab !== 'Messages' ? (
        <button className="recent-agreement" onClick={preview}>
          <PdfIcon />
          Master Services Agreement.pdf
          <ChevronRight />
        </button>
      ) : (
        <div className="portal-messages">
          <strong>Rachel Lee</strong>
          <p>
            I’ve shared the services agreement here for your review. Let me know if you have any questions about
            the terms.
          </p>
          {messages.map((m, i) => (
            <div key={i} className="question">
              {m}
            </div>
          ))}
          <form onSubmit={submit}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Sample message"
              maxLength={300}
              placeholder="Reply to Rachel…"
            />
            <button
              disabled={!draft.trim()}
              className="icon-button"
              title="Send sample reply"
              aria-label="Send sample reply"
            >
              <Send />
            </button>
          </form>
          <small>Demo messages stay on this page.</small>
        </div>
      )}
    </div>
  )
}

export function Desk(props: PortalProps & DeskProps & { mode: Mode; expand: () => void; collapsed: boolean }) {
  return (
    <div className="firm-desk">
      <div className="desk-head window-head">
        {props.collapsed && (
          <button className="icon-button restore" onClick={props.expand} aria-label="Show sidebar">
            <PanelLeft />
          </button>
        )}
        <ProductLogo
          product={props.mode === 'client' ? 'clients' : props.mode === 'sign' ? 'agreements' : 'portal'}
          size={26}
        />
        <strong>{props.mode === 'client' ? 'CRM' : props.mode === 'sign' ? 'Signature' : 'Client Portal'}</strong>
        {props.mode === 'portal' && <span className="label">Client view</span>}
        {props.mode === 'sign' && (
          <button className="action-link" onClick={props.sign}>
            <ArrowLeft />
            Signing view
          </button>
        )}
      </div>
      {props.mode === 'client' ? (
        <Crm {...props} />
      ) : props.mode === 'sign' ? (
        <SignatureDesk {...props} />
      ) : (
        <Portal {...props} />
      )}
    </div>
  )
}
