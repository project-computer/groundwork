import { useState, type FormEvent } from 'react'
import { Lock, PawPrint } from 'lucide-react'
import { Trans, useLingui } from '@lingui/react/macro'
import { useClinic } from '@/lib/vet/store'
import { hasPin, isPinFormat, PIN_MAX_LENGTH } from '@/lib/vet/auth'
import { initials, roleLabel } from '@/lib/vet/format'
import type { StaffUser } from '@/lib/vet/types'

/**
 * Full-screen gate shown when the session is locked. Credential verification
 * is orchestrated by the store (`signInWithPin`, ADR 0024): REST-authoritative
 * when the vetcare backend knows the member, document PBKDF2 otherwise.
 *
 * Every sign-in needs a PIN (issue 0005). A document from before mandatory
 * PINs has no way in, so it gets a one-time bootstrap: when no active member
 * holds a PIN, the operator secures the clinic by setting one for a chosen
 * member. Once any PIN exists there is no PIN-less bypass.
 */
export const LockScreen = () => {
  const { data, session, signInWithPin, bootstrapMemberPin } = useClinic()
  const { t } = useLingui()
  const members = data.users.filter((u) => u.active)
  const [selectedId, setSelectedId] = useState(session.currentUserId)
  const selected =
    members.find((u) => u.id === selectedId) ??
    members.find((u) => u.role === 'admin') ??
    members[0]
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const anyPinConfigured = members.some(hasPin)
  const bootstrap = !data.clinic.demo && !anyPinConfigured

  const choose = (member: StaffUser) => {
    setSelectedId(member.id)
    setPin('')
    setConfirm('')
    setError('')
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!selected) return
    setError('')
    if (!isPinFormat(pin)) {
      setError(t`Enter a 4–8 digit PIN`)
      return
    }
    if (bootstrap && pin !== confirm) {
      setError(t`PINs do not match`)
      return
    }
    setBusy(true)
    if (bootstrap) {
      await bootstrapMemberPin(selected, pin)
      setBusy(false)
      return
    }
    const outcome = await signInWithPin(selected, pin)
    setBusy(false)
    if (outcome !== 'ok') {
      setError(t`Incorrect PIN — try again`)
      setPin('')
    }
  }

  return (
    <div className="lock-screen">
      <form className="lock-card" onSubmit={submit}>
        <div className="lock-brand">
          <div className="brand-mark">
            <PawPrint size={19} />
          </div>
          <div>
            <strong>{data.clinic.name}</strong>
            <span>
              {members.length === 0 ? t`No staff on file` : bootstrap ? t`Secure this clinic` : t`Clinic locked`}
            </span>
          </div>
        </div>

        {members.length === 0 ? (
          <p className="lock-hint"><Trans>No active staff members are on file for this clinic.</Trans></p>
        ) : (
          <>
            <div className="lock-members" role="list" aria-label={t`Staff members`}>
              {members.map((member) => (
                <button
                  key={member.id}
                  type="button"
                  role="listitem"
                  className={`lock-member ${member.id === selected?.id ? 'active' : ''}`}
                  onClick={() => choose(member)}
                >
                  <span className="lock-avatar">{initials(member.name)}</span>
                  <span>
                    <strong>{member.name}</strong>
                    <em>
                      {roleLabel[member.role]}
                      {hasPin(member) ? '' : <> · <Trans>no PIN</Trans></>}
                    </em>
                  </span>
                </button>
              ))}
            </div>

            {selected && bootstrap && (
              <div className="lock-pin">
                <p className="lock-hint">
                  <Trans>
                    No staff PINs are set yet. Set one for this member to secure the clinic; other
                    members can be given PINs from Staff &amp; Permissions afterwards.
                  </Trans>
                </p>
                <label htmlFor="lock-pin-input">
                  <Lock size={14} /> <Trans>New PIN for {selected.name}</Trans>
                </label>
                <input
                  id="lock-pin-input"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={PIN_MAX_LENGTH}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  autoFocus
                />
                <label htmlFor="lock-pin-confirm">
                  <Lock size={14} /> <Trans>Confirm PIN</Trans>
                </label>
                <input
                  id="lock-pin-confirm"
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  maxLength={PIN_MAX_LENGTH}
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                />
                <button className="button primary" type="submit" disabled={busy || !pin || !confirm}>
                  {busy ? t`Saving…` : t`Secure clinic & sign in`}
                </button>
              </div>
            )}

            {selected && !bootstrap && (
              <div className="lock-pin">
                <label htmlFor="lock-pin-input">
                  <Lock size={14} /> <Trans>PIN for {selected.name}</Trans>
                </label>
                {hasPin(selected) ? (
                  <>
                    <input
                      id="lock-pin-input"
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={PIN_MAX_LENGTH}
                      value={pin}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••"
                      autoFocus
                    />
                    <button className="button primary" type="submit" disabled={busy || pin.length < 4}>
                      {busy ? t`Checking…` : t`Unlock`}
                    </button>
                  </>
                ) : (
                  <p className="lock-hint">
                    <Trans>
                      This member has no PIN yet. An administrator can set one in Staff &amp;
                      Permissions.
                    </Trans>
                  </p>
                )}
              </div>
            )}

            {error && (
              <p className="lock-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
      </form>
    </div>
  )
}
