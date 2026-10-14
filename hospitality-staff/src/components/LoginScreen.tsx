import React, { useState } from 'react';
import { ShieldCheck, Lock, User } from 'lucide-react';
import { Card, Input, Label, Button } from '@hospitality/ui';
import { authApi } from '../api/client';
import { TEXT } from '../lib/constants';

interface LoginScreenProps {
  onLogin: (token: string) => void;
}

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await authApi.login(identifier.trim(), password);
      localStorage.setItem('staff_token', res.data.accessToken);
      if (res.data.refreshToken) {
        localStorage.setItem('staff_refresh_token', res.data.refreshToken);
      }
      onLogin(res.data.accessToken);
    } catch (err: any) {
      setError(err.response?.data?.message ?? err.message ?? TEXT.loginError);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4 py-12">
      {/* Decorative background glows */}
      <div className="absolute -left-1/4 -top-1/4 h-[600px] w-[600px] rounded-full bg-indigo-500/10 blur-[120px]" />
      <div className="absolute -bottom-1/4 -right-1/4 h-[600px] w-[600px] rounded-full bg-violet-500/10 blur-[120px]" />

      <Card className="glass-panel-dark relative z-10 w-full max-w-md border-white/10 p-8 shadow-2xl transition-all duration-300">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="animate-float mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xl shadow-indigo-500/20">
            <ShieldCheck className="h-8 w-8" />
          </div>
          <h1 className="bg-gradient-to-r from-white via-indigo-200 to-violet-200 bg-clip-text text-2xl font-black tracking-tight text-transparent sm:text-3xl">
            Hospitality Staff
          </h1>
          <p className="mt-2 text-sm font-medium text-slate-400">
            {TEXT.loginHint}
          </p>
        </div>

        <form className="space-y-5" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Username / Email / Phone
            </Label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <User className="h-4.5 w-4.5" />
              </span>
              <Input
                value={identifier}
                onChange={event => setIdentifier(event.target.value)}
                autoFocus
                required
                placeholder="staff_id / email"
                className="w-full border-white/10 bg-slate-900/50 pl-10 text-white placeholder-slate-500 focus:border-indigo-500/80 focus:bg-slate-900 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {TEXT.password}
            </Label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                <Lock className="h-4.5 w-4.5" />
              </span>
              <Input
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                required
                placeholder="••••••••"
                className="w-full border-white/10 bg-slate-900/50 pl-10 text-white placeholder-slate-500 focus:border-indigo-500/80 focus:bg-slate-900 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {error && (
            <div className="animate-pulse-glowing rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-400">
              {error}
            </div>
          )}

          <Button
            type="submit"
            className="w-full cursor-pointer rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-6 text-sm font-bold text-white shadow-lg shadow-indigo-600/20 transition-all duration-300 hover:from-indigo-500 hover:to-violet-500 hover:shadow-indigo-500/30 hover:scale-[1.01] active:scale-[0.99]"
            loading={loading}
          >
            {TEXT.login}
          </Button>
        </form>
      </Card>
    </div>
  );
}
