"use client";

import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { SpectorMark } from '@/components/brand/logos'

export function Brand({ light = false }: { light?: boolean }) {
  return (
    <span className="brand" data-light={light || undefined}>
      <SpectorMark size={24} />
      Spector
    </span>
  )
}

export function Badge() {
  return <SpectorMark size={24} />
}

export function Dialog({
  title,
  children,
  close,
  wide,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inner">
        <button type="button" className="icon-button close" aria-label="Close" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}

export function scrollToElement(el: HTMLElement | null, block: ScrollLogicalPosition = 'center') {
  requestAnimationFrame(() =>
    el?.scrollIntoView({
      block,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    }),
  )
}
