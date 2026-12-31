import { useEffect, useState } from 'react'
import Button from '../components/Button.jsx'
import { api } from '../lib/api.js'

function Row({ label, children }) {
  return (
    <div className="flex justify-between gap-4 py-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-end font-medium">{children}</dd>
    </div>
  )
}

export default function HealthPage() {
  const [state, setState] = useState({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api('/health', { signal: controller.signal })
      .then((data) => setState({ status: 'ready', data }))
      .catch((error) => {
        if (error.name !== 'AbortError') setState({ status: 'error', error })
      })
    return () => controller.abort()
  }, [attempt])

  const retry = () => {
    setState({ status: 'loading' })
    setAttempt((n) => n + 1)
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-12">
      <h1 className="text-2xl font-semibold">Full Stack Lab</h1>
      <p className="mt-1 text-muted">Checks that the page, API and database are connected.</p>

      <section
        aria-live="polite"
        aria-busy={state.status === 'loading'}
        className="mt-6 min-h-56 rounded-lg border border-line bg-surface px-5 py-2"
      >
        {state.status === 'loading' && <p className="py-3 text-muted">Checking the database…</p>}

        {state.status === 'error' && (
          <div className="py-3">
            <p className="font-medium text-danger">{state.error.message}</p>
            <Button className="mt-4" onClick={retry}>
              Try again
            </Button>
          </div>
        )}

        {state.status === 'ready' && (
          <dl className="divide-y divide-line">
            <Row label="Database">
              <span className="text-ok">Connected</span>
            </Row>
            <Row label="PostgreSQL version">{state.data.database.version}</Row>
            <Row label="Database time">
              {new Date(state.data.database.time).toLocaleString()}
            </Row>
            <Row label="Settings">
              {state.data.missing.length ? (
                <span className="text-danger">Missing {state.data.missing.join(', ')}</span>
              ) : (
                'Complete'
              )}
            </Row>
          </dl>
        )}
      </section>
    </main>
  )
}
