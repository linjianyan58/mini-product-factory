import { useEffect, useRef, useState } from 'react'
import { readRecord, writeRecord } from './storage'

export function useLocalRecord<T>(key: string, initial: () => T, parse: (value: unknown) => T, durable = false) {
  const [value, setValue] = useState(initial)
  const current = useRef(value)
  const revision = useRef(0)
  const queue = useRef(Promise.resolve())
  const [status, setStatus] = useState<'loading' | 'saved' | 'saving' | 'failed' | 'unavailable'>('loading')
  const [attempt, setAttempt] = useState(0)
  const loadPromise = useRef<Promise<boolean>>(Promise.resolve(false))
  useEffect(() => {
    const request = new AbortController()
    const promise = readRecord(key, request.signal, attempt > 0).then(raw => {
      if (request.signal.aborted) return false
      if (raw !== undefined) { current.current = parse(raw); setValue(current.current) }
      setStatus('saved')
      return true
    }).catch(() => {
      if (!request.signal.aborted) setStatus('unavailable')
      return false
    })
    loadPromise.current = promise
    return () => request.abort()
  }, [key, parse, attempt])

  function retry() {
    setStatus('loading')
    setAttempt(count => count + 1)
  }

  function update(change: (previous: T) => T) {
    if (status === 'unavailable') return Promise.resolve(false)
    if (status === 'loading' && !durable) return Promise.resolve(false)
    if (durable) {
      setStatus('saving')
      const token = ++revision.current
      const pending = queue.current.then(async () => {
        if (!(await loadPromise.current)) {
          if (token === revision.current) setStatus('unavailable')
          return false
        }
        try {
          const next = change(current.current)
          await writeRecord(key,next)
          current.current = next
          setValue(next)
          if (token === revision.current) setStatus('saved')
          return true
        } catch {
          if (token === revision.current) setStatus('failed')
          return false
        }
      })
      queue.current = pending.then(() => {})
      return pending
    }
    const next = change(current.current)
    current.current = next
    setValue(next)
    setStatus('saving')
    const token = ++revision.current
    return writeRecord(key, next).then(() => {
      if (token === revision.current) setStatus('saved')
      return true
    }, () => {
      if (token === revision.current) setStatus('failed')
      return false
    })
  }
  return { value, status, update, read: () => current.current, retry }
}
