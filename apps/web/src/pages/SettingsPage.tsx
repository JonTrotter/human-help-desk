import { useId, useState } from 'react'
import { Link } from 'react-router'
import { roleLabel, type Me } from '@/lib/auth-api'
import { setSlashShortcut, useSlashShortcut } from '@/lib/slash-shortcut'
import { setThemeChoice, useThemeChoice, type ThemeChoice } from '@/lib/theme'
import { SignedIn } from '@/pages/AccountPages'

/** Account pages are plain language, no jokes (style guide §3). */
const OPTIONS: { value: ThemeChoice; label: string; announce: string }[] = [
  { value: 'system', label: 'Match my device', announce: 'Theme set to match your device.' },
  { value: 'light', label: 'Light', announce: 'Theme set to Light.' },
  { value: 'dark', label: 'Dark', announce: 'Theme set to Dark.' },
]

/** `/settings` (AC-003-67): signed-in only, like `/account`. It sends no request of its own. */
export function SettingsPage() {
  return <SignedIn returnTo="/settings">{(me) => <Settings me={me} />}</SignedIn>
}

function Settings({ me }: { me: Me }) {
  const id = useId()
  const choice = useThemeChoice()
  const slashOn = useSlashShortcut()
  const [announcement, setAnnouncement] = useState('')

  function choose(option: (typeof OPTIONS)[number]) {
    // Applied at once: nothing is submitted, so there's no Save button.
    setThemeChoice(option.value)
    setAnnouncement(option.announce)
  }

  return (
    <div className="max-w-xl">
      <h1 className="text-h1">Settings</h1>

      <section aria-labelledby={`${id}-theme`} className="mt-6">
        <h2 id={`${id}-theme`} className="text-h2">
          Theme
        </h2>
        <p className="mt-2 text-body text-muted-foreground">
          Choose how Human Help Desk looks on this device. Your choice stays in this browser and isn't sent to us.
        </p>
        <fieldset className="mt-4">
          <legend className="sr-only">Theme</legend>
          <div className="flex flex-col gap-3">
            {OPTIONS.map((o) => (
              <label
                key={o.value}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-2 text-body has-checked:border-primary has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
              >
                <input
                  type="radio"
                  name={`${id}-theme-choice`}
                  value={o.value}
                  checked={choice === o.value}
                  onChange={() => choose(o)}
                  className="size-6 shrink-0 accent-primary"
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>
        <p role="status" aria-live="polite" className="mt-3 text-body empty:hidden">
          {announcement}
        </p>
      </section>

      {/* The "/" shortcut's off switch (AC-003-69, AC-002-61). The checkbox's own state is what's announced. */}
      <section aria-labelledby={`${id}-keys`} className="mt-8">
        <h2 id={`${id}-keys`} className="text-h2">
          Keyboard shortcuts
        </h2>
        <p className="mt-2 text-body text-muted-foreground">
          Press / to open search from any page, unless you're typing in a field. Ctrl K (⌘ K on Apple devices) always
          opens it too. Your choice stays in this browser and isn't sent to us.
        </p>
        <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-2 text-body has-checked:border-primary has-checked:bg-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
          <input
            type="checkbox"
            checked={slashOn}
            onChange={(e) => setSlashShortcut(e.target.checked)}
            className="size-6 shrink-0 accent-primary"
          />
          Open search with /
        </label>
      </section>

      <section aria-labelledby={`${id}-type`} className="mt-8">
        <h2 id={`${id}-type`} className="text-h2">
          Account type
        </h2>
        <p className="mt-2 text-body">Your account type is {roleLabel(me.roles)}.</p>
        <p className="mt-2 text-body">
          <Link to="/account-type" className="inline-flex min-h-11 items-center text-primary underline">
            Change your account type
          </Link>
        </p>
      </section>
    </div>
  )
}
