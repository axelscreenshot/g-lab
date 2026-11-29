import { useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff, Sparkles } from 'lucide-react'
import { useStore } from '../lib/store'
import { DEMO_EMAIL, DEMO_PASSWORD } from '../lib/demo'
import { Modal } from '../components/ui'

type Mode = 'signin' | 'signup'

export function AuthPage() {
  const { signIn, signUp, requestReset, confirmReset, notify } = useStore()
  const [mode, setMode] = useState<Mode>('signin')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [forgotOpen, setForgotOpen] = useState(false)

  const [signin, setSignin] = useState({ identifier: '', password: '' })
  const [signup, setSignup] = useState({
    name: '',
    email: '',
    username: '',
    password: '',
    confirm: '',
  })

  async function handleSignIn(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const result = await signIn(signin.identifier, signin.password)
    setBusy(false)
    if (!result.ok) setError(result.error ?? 'Could not sign in.')
  }

  async function handleSignUp(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (signup.password !== signup.confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    const result = await signUp({
      name: signup.name,
      email: signup.email,
      username: signup.username,
      password: signup.password,
    })
    setBusy(false)
    if (!result.ok) setError(result.error ?? 'Could not create the account.')
  }

  function fillDemo() {
    setMode('signin')
    setSignin({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD })
    setError('')
    notify('Demo credentials filled in')
  }

  return (
    <main className="min-h-screen bg-white">
      <div className="grid min-h-screen lg:grid-cols-2">
        <section className="flex items-center justify-center p-6 sm:p-10 lg:p-16">
          <div className="w-full max-w-[420px]">
            <div className="mb-12 flex items-center gap-2.5">
              <img src="/glab-logo.png" alt="G-Lab" className="size-10 object-contain" />
              <div>
                <div className="text-[15px] font-extrabold tracking-tight text-slate-900">
                  G-Lab
                </div>
                <div className="text-[9px] font-semibold uppercase tracking-[.17em] text-slate-400">
                  Plan fairly. Deliver together.
                </div>
              </div>
            </div>

            <div className="mb-7">
              <h2 className="text-2xl font-extrabold tracking-tight text-slate-950">
                {mode === 'signin' ? 'Welcome To G-Lab :3' : 'Create your G-Lab account'}
              </h2>
              <p className="mt-2 text-sm text-slate-500">
                {mode === 'signin'
                  ? 'Sign in to continue'
                  : 'Set up your profile and start planning with your team.'}
              </p>
            </div>

            {mode === 'signin' ? (
              <form className="space-y-4" onSubmit={handleSignIn}>
                <label className="field-label">
                  Email or username
                  <input
                    className="field"
                    autoComplete="username"
                    value={signin.identifier}
                    onChange={(event) =>
                      setSignin((prev) => ({ ...prev, identifier: event.target.value }))
                    }
                    placeholder="you@university.edu"
                  />
                </label>

                <label className="field-label">
                  Password
                  <span className="relative block">
                    <input
                      className="field pr-10"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={signin.password}
                      onChange={(event) =>
                        setSignin((prev) => ({ ...prev, password: event.target.value }))
                      }
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 mt-1 grid size-7 -translate-y-1/2 place-items-center text-slate-400 transition hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </span>
                </label>

                <div className="-mt-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setForgotOpen(true)}
                    className="text-xs font-semibold text-teal-600 hover:text-teal-700"
                  >
                    Forgot password?
                  </button>
                </div>

                {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}

                <button type="submit" disabled={busy} className="primary-btn w-full py-3">
                  {busy ? 'Signing in…' : 'Sign in to G-Lab'}
                  <ArrowRight size={16} />
                </button>
              </form>
            ) : (
              <form className="space-y-3.5" onSubmit={handleSignUp}>
                <label className="field-label">
                  Full name
                  <input
                    className="field"
                    value={signup.name}
                    onChange={(event) =>
                      setSignup((prev) => ({ ...prev, name: event.target.value }))
                    }
                    placeholder="Rafael Yosifian"
                    autoComplete="name"
                  />
                </label>
                <label className="field-label">
                  Email
                  <input
                    className="field"
                    type="email"
                    value={signup.email}
                    onChange={(event) =>
                      setSignup((prev) => ({ ...prev, email: event.target.value }))
                    }
                    placeholder="you@university.edu"
                    autoComplete="email"
                  />
                </label>
                <label className="field-label">
                  Username
                  <input
                    className="field"
                    value={signup.username}
                    onChange={(event) =>
                      setSignup((prev) => ({ ...prev, username: event.target.value }))
                    }
                    placeholder="rafael"
                    autoComplete="username"
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="field-label">
                    Password
                    <input
                      className="field"
                      type="password"
                      value={signup.password}
                      onChange={(event) =>
                        setSignup((prev) => ({ ...prev, password: event.target.value }))
                      }
                      placeholder="At least 6 characters"
                      autoComplete="new-password"
                    />
                  </label>
                  <label className="field-label">
                    Confirm password
                    <input
                      className="field"
                      type="password"
                      value={signup.confirm}
                      onChange={(event) =>
                        setSignup((prev) => ({ ...prev, confirm: event.target.value }))
                      }
                      placeholder="Repeat password"
                      autoComplete="new-password"
                    />
                  </label>
                </div>

                {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}

                <button type="submit" disabled={busy} className="primary-btn w-full py-3">
                  {busy ? 'Creating account…' : 'Create account'}
                  <ArrowRight size={16} />
                </button>
              </form>
            )}

            <p className="mt-6 text-center text-sm text-slate-500">
              {mode === 'signin' ? "Don't have an account? " : 'Already have an account? '}
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'signin' ? 'signup' : 'signin')
                  setError('')
                }}
                className="font-semibold text-teal-600 hover:text-teal-700"
              >
                {mode === 'signin' ? 'Create one.' : 'Sign in.'}
              </button>
            </p>

            {mode === 'signin' && (
              <button
                type="button"
                onClick={fillDemo}
                className="mt-6 w-full border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-left text-[11px] leading-relaxed text-slate-500 transition hover:border-teal-300 hover:text-slate-700"
              >
                <span className="font-bold uppercase tracking-[.12em] text-teal-700">
                  Demo account
                </span>
                <br />
                {DEMO_EMAIL} · {DEMO_PASSWORD}
                <span className="ml-1 text-slate-400">(click to fill)</span>
              </button>
            )}
          </div>
        </section>

        <section className="auth-showcase relative hidden min-h-screen flex-col justify-center overflow-hidden bg-gradient-to-br from-teal-50 via-slate-50 to-sky-100 p-14 text-slate-900 lg:flex">
          <div className="relative z-10 mx-auto w-full max-w-xl">
            <p className="eyebrow">Group project, without the guesswork</p>
            <h1 className="mt-3 text-[46px] font-extrabold leading-[1.08] tracking-[-.045em]">
              Smart Web Workspace for Collaborative Projects
            </h1>

            <div className="showcase-card mt-10 rotate-[-1deg] border border-white bg-white/90 p-5 shadow-[0_24px_60px_rgba(15,118,110,.12)] backdrop-blur">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <span className="grid size-7 place-items-center bg-teal-50 text-teal-600">
                    <Sparkles size={14} />
                  </span>
                  AI Balanced Task Split
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-bold text-emerald-700">
                  PREVIEW
                </span>
              </div>

              <div className="mt-5 space-y-3">
                {[
                  { initials: 'RF', name: 'Rafael', color: 'bg-teal-600', value: 34 },
                  { initials: 'YS', name: 'Yosua', color: 'bg-sky-500', value: 58 },
                  { initials: 'AX', name: 'Axel', color: 'bg-emerald-500', value: 72 },
                  { initials: 'IH', name: 'Ihsan', color: 'bg-amber-500', value: 84 },
                ].map((row) => (
                  <div
                    key={row.initials}
                    className="grid grid-cols-[90px_1fr_34px] items-center gap-3"
                  >
                    <div className="flex items-center gap-2">
                      <div
                        title={row.name}
                        className={`profile-avatar grid size-7 place-items-center rounded-full text-[9px] font-bold text-white ${row.color}`}
                      >
                        {row.initials}
                      </div>
                      <span className="text-[11px] font-semibold text-slate-700">{row.name}</span>
                    </div>
                    <div className="h-2 bg-slate-100">
                      <div
                        className="h-2 bg-teal-500"
                        style={{ width: `${row.value}%` }}
                      />
                    </div>
                    <span className="text-right text-[10px] font-bold tabular-nums text-slate-500">
                      {row.value}%
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-[9px] font-semibold uppercase tracking-[.12em] text-slate-400">
                  Workload preview
                </span>
                <span className="text-[9px] font-bold text-teal-700">4 members · 13 tasks</span>
              </div>
            </div>

            <p className="mt-8 max-w-md text-xs leading-relaxed text-slate-500">
              Plan fairly, keep the workload visible, and close every project with a recap your
              team can paste straight into the group chat.
            </p>
          </div>
        </section>
      </div>

      {forgotOpen && (
        <ForgotPasswordModal
          onClose={() => setForgotOpen(false)}
          onRequest={requestReset}
          onConfirm={confirmReset}
          onDone={(identifier) => {
            setForgotOpen(false)
            setMode('signin')
            setSignin((prev) => ({ ...prev, identifier }))
            setError('')
          }}
        />
      )}
    </main>
  )
}

function ForgotPasswordModal({
  onClose,
  onRequest,
  onConfirm,
  onDone,
}: {
  onClose: () => void
  onRequest: (identifier: string) => Promise<{ ok: boolean; error?: string; devCode?: string }>
  onConfirm: (
    identifier: string,
    code: string,
    password: string,
  ) => Promise<{ ok: boolean; error?: string }>
  onDone: (identifier: string) => void
}) {
  const [step, setStep] = useState<'request' | 'reset'>('request')
  const [identifier, setIdentifier] = useState('')
  const [code, setCode] = useState('')
  const [devCode, setDevCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleRequest(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const result = await onRequest(identifier)
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'Could not start the reset.')
      return
    }
    setDevCode(result.devCode ?? '')
    setStep('reset')
  }

  async function handleConfirm(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    const result = await onConfirm(identifier, code, password)
    setBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'Could not reset the password.')
      return
    }
    onDone(identifier)
  }

  const stepOne = step === 'request'

  return (
    <Modal
      title={stepOne ? 'Reset your password' : 'Enter your reset code'}
      subtitle={
        stepOne
          ? 'We create a one-time code for your account. No email is sent in this prototype.'
          : 'Use the 6-digit code from the project server console.'
      }
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="secondary-btn">
            Cancel
          </button>
          <button
            type="submit"
            form="forgot-form"
            disabled={busy || (stepOne ? !identifier.trim() : !code.trim() || !password)}
            className="primary-btn"
          >
            {busy ? 'Working…' : stepOne ? 'Send reset code' : 'Set new password'}
          </button>
        </>
      }
    >
      {stepOne ? (
        <form id="forgot-form" className="space-y-3.5" onSubmit={handleRequest}>
          <label className="field-label">
            Email or username
            <input
              className="field"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder="you@university.edu"
              autoFocus
            />
          </label>
          <p className="text-[10px] leading-relaxed text-slate-400">
            The code expires after 15 minutes and can only be used once.
          </p>
          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
        </form>
      ) : (
        <form id="forgot-form" className="space-y-3.5" onSubmit={handleConfirm}>
          {devCode && (
            <div className="border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-800">
              Development build — your reset code is{' '}
              <strong className="font-bold tracking-[.18em]">{devCode}</strong>
            </div>
          )}
          <label className="field-label">
            6-digit reset code
            <input
              className="field font-bold tracking-[.3em]"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              inputMode="numeric"
              autoFocus
            />
          </label>
          <label className="field-label">
            New password
            <input
              className="field"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              autoComplete="new-password"
            />
          </label>
          <label className="field-label">
            Confirm new password
            <input
              className="field"
              type="password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repeat password"
              autoComplete="new-password"
            />
          </label>
          {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
        </form>
      )}
    </Modal>
  )
}
