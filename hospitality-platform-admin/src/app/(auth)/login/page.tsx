'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import { authApi } from '@/api/client';
import { Button, Card, CardContent, Input } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'user' | 'env_admin'>('user');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = mode === 'user'
        ? await authApi.login({ identifier: account, password })
        : await authApi.legacyLogin({ username: account, password });
      const accessToken = res.data.accessToken;
      const refreshToken = res.data.refreshToken;
      Cookies.set('platform_access_token', accessToken, { sameSite: 'lax' });
      if (refreshToken) Cookies.set('platform_refresh_token', refreshToken, { sameSite: 'lax' });
      if (mode === 'env_admin') Cookies.set('admin_token', accessToken, { sameSite: 'lax' });
      router.push('/');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Đăng nhập không thành công');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6">
      <Card className="w-full max-w-md border-white/10 bg-white">
        <CardContent className="p-8">
          <p className="text-xs uppercase tracking-[0.28em] text-indigo-500">Platform Admin</p>
          <h1 className="mt-3 text-2xl font-bold text-slate-950">Đăng nhập</h1>
          <p className="mt-2 text-sm text-slate-500">Quản trị user, role, quyền và catalog cấp hệ thống.</p>

          <div className="mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-sm">
            <button type="button" onClick={() => setMode('user')} className={`rounded-lg px-3 py-2 ${mode === 'user' ? 'bg-white shadow-sm' : 'text-slate-500'}`}>User</button>
            <button type="button" onClick={() => setMode('env_admin')} className={`rounded-lg px-3 py-2 ${mode === 'env_admin' ? 'bg-white shadow-sm' : 'text-slate-500'}`}>Env admin</button>
          </div>

          <form onSubmit={submit} className="mt-6 space-y-4">
            <Input
              value={account}
              onChange={event => setAccount(event.target.value)}
              placeholder={mode === 'user' ? 'Username / email / phone' : 'Admin username'}
              type="text"
              required
            />
            <Input value={password} onChange={event => setPassword(event.target.value)} placeholder="Mật khẩu" type="password" required />
            {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
            <Button type="submit" disabled={loading} className="w-full">{loading ? 'Đang đăng nhập...' : 'Đăng nhập'}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
