import { useEffect, useState } from 'react';
import Modal, { FormError, PrimaryButton, Field } from './Modal';
import { Segmented } from './Controls';

const TABS = [
  { value: 'login', label: 'Log in' },
  { value: 'signup', label: 'Sign up' },
];

/** v3 log in / sign up (TRD §21). `reason` says why it opened, e.g. "to send a live report". */
export default function AuthDialog({ open, onClose, desktop, auth, reason, onDone }) {
  const [tab, setTab] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setPassword('');
    }
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tab === 'login') await auth.login(email, password);
      else await auth.signup(name, email, password);
      onClose();
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} desktop={desktop} caption="Your account" title={tab === 'login' ? 'Log in' : 'Create an account'}>
      <p className="t2 text-[12.5px] leading-snug">
        {reason ? `Log in ${reason}. ` : ''}You do not need an account to look at the map. You need one only to send a report, confirm a report, or share your trip.
      </p>
      <div className="mt-3 flex">
        <Segmented id="auth-tab" options={TABS} value={tab} onChange={(v) => { setTab(v); setError(null); }} />
      </div>
      <form onSubmit={submit} className="mt-3 space-y-2.5">
        {tab === 'signup' && <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={60} placeholder="Your name" />}
        <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required placeholder="you@example.com" />
        <Field
          label="Password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
          required
          minLength={tab === 'signup' ? 8 : undefined}
          placeholder={tab === 'signup' ? 'At least 8 characters' : ''}
        />
        <FormError>{error}</FormError>
        <PrimaryButton disabled={busy} className="mt-1">
          {busy ? <span className="probe-spin" /> : tab === 'login' ? 'Log in' : 'Create account'}
        </PrimaryButton>
      </form>
    </Modal>
  );
}
