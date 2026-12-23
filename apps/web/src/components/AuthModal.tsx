'use client';

import { useState } from 'react';
import { KeyRound, ShieldCheck, UserPlus, X } from 'lucide-react';
import { api, tokenStore, type AuthUser } from '@/lib/api';

interface Props {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Organizer Demo',
    email: 'organizer@pitchops.dev',
    badge: 'FULL OPS',
    desc: 'Create cups, reschedule pitches, advance knockout, rosters & audit logs',
    cls: 'border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200',
  },
  {
    label: 'Referee Demo',
    email: 'referee@pitchops.dev',
    badge: 'LIVE SCORING',
    desc: 'Record goals, assists, cards, penalty shootouts & 1-click Undo',
    cls: 'border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200',
  },
  {
    label: 'Spectator Demo',
    email: 'spectator@pitchops.dev',
    badge: 'READ ONLY',
    desc: 'Verify RBAC read-only guard on operator actions',
    cls: 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300',
  },
];

export function AuthModal({ open, onClose, onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('organizer@pitchops.dev');
  const [password, setPassword] = useState('pitchops123');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const submitDemo = async (demoEmail: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(demoEmail, 'pitchops123');
      tokenStore.set(res.accessToken, res.refreshToken);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(name, email, password);
      tokenStore.set(res.accessToken, res.refreshToken);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">PitchOps Staff &amp; RBAC Sign-In</h2>
              <p className="text-[11px] text-slate-400">
                Public fans browse live scores freely; sign in to operate matches or manage cups
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close sign in modal"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              1-Click Demo RBAC Accounts
            </div>
            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={busy}
                  onClick={() => void submitDemo(acc.email)}
                  className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition ${acc.cls} disabled:opacity-50`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold">{acc.label}</span>
                    <span className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px]">
                      {acc.badge}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] opacity-80">{acc.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-800 pt-4">
            <div className="flex gap-2 mb-3">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold ${
                  mode === 'login'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" /> Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold ${
                  mode === 'register'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" /> Register Fan
              </button>
            </div>

            {error && (
              <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
              {mode === 'register' && (
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              )}
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {mode === 'login' ? 'Sign In with Credentials' : 'Create Spectator Account'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
