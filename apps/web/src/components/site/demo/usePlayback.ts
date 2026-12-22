"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { workflows, type Mode } from './matter'

// Preserve elapsed time on interruption. Preview events never submit messages or forms.
const idleDelay = 3200
const interval = 100
const cues: Record<Mode, number[]> = {
  analysis: [3300, 7000, 11000],
  draft: [3400, 7500],
  sign: [3000, 5800, 8500, 11500],
  client: [3900, 8000],
  portal: [4000, 8000],
}

export function usePlayback(
  frame: RefObject<HTMLElement | null>,
  mode: Mode,
  blocked: boolean,
  onCue: (i: number) => void,
  next: (mode: Mode) => void,
) {
  // The demo plays by itself until the visitor clicks or types in it; then it is theirs and stays still. That is also
  // how motion is stopped, as it has no controls of its own. It never plays under the reduced-motion setting.
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false)
  const [taken, setTaken] = useState(false)
  const paused = taken || reducedMotion
  const [visible, setVisible] = useState(false)
  const [idle, setIdle] = useState(true)
  const elapsed = useRef(0)
  const lastInput = useRef(-Infinity)
  const callbacks = useRef({ onCue, next })
  useEffect(() => {
    callbacks.current = { onCue, next }
  })
  useEffect(() => {
    const el = frame.current!
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(el)
    return () => observer.disconnect()
  }, [frame])
  useEffect(() => {
    const el = frame.current!
    function interrupt(e: Event) {
      if (e.type === 'pointerdown' || e.type === 'keydown') setTaken(true)
      lastInput.current = performance.now()
      setIdle(false)
    }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input', 'touchmove', 'focusin']
    for (const event of events) el.addEventListener(event, interrupt, { passive: true })
    return () => {
      for (const event of events) el.removeEventListener(event, interrupt)
    }
  }, [frame])
  useEffect(() => {
    elapsed.current = 0
  }, [mode])
  const playing = !paused && !blocked && visible && idle
  useEffect(() => {
    if (!visible || paused) return
    const timeline = cues[mode]
    const clock = window.setInterval(() => {
      if (document.hidden || blocked || performance.now() - lastInput.current < idleDelay) return
      if (!idle) {
        setIdle(true)
        return
      }
      elapsed.current += interval
      const at = timeline.indexOf(elapsed.current)
      if (at === timeline.length - 1) {
        const current = workflows.findIndex((w) => w.id === mode)
        callbacks.current.next(workflows[(current + 1) % workflows.length].id)
      } else if (at !== -1) callbacks.current.onCue(at)
    }, interval)
    return () => window.clearInterval(clock)
  }, [visible, blocked, paused, idle, mode])
  return { playing }
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
function prefersReducedMotion() {
  return matchMedia(REDUCED_MOTION).matches
}
function subscribeReducedMotion(change: () => void) {
  const query = matchMedia(REDUCED_MOTION)
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}
