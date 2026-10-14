'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { authApi } from '@/api/client';
import { Button, Input, Label } from '@/components/ui';
import { Activity } from 'lucide-react';

export default function LoginPage() {
  const router   = useRouter();
  const [form, setForm]     = useState({ username: '', password: '' });
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      let res;
      try {
        res = await authApi.login(form.username, form.password);
        if (res.data.refreshToken) localStorage.setItem('admin_refresh_token', res.data.refreshToken);
      } catch {
        res = await authApi.legacyLogin(form.username, form.password);
      }
      localStorage.setItem('admin_token', res.data.accessToken);
      router.push('/hotels');
    } catch {
      setError('Sai tên đăng nhập hoặc mật khẩu');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 bg-indigo-600 rounded-2xl flex items-center justify-center mb-4 shadow-lg shadow-indigo-500/30">
            <Activity className="w-7 h-7 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-white">VBot Admin</h1>
          <p className="text-gray-500 text-sm mt-1">Hospitality Voice AI</p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="bg-gray-900 rounded-2xl p-6 space-y-4 border border-gray-800">
          <div className="space-y-1.5">
            <Label className="text-gray-400">Username, email hoặc số điện thoại</Label>
            <Input
              value={form.username}
              onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
              placeholder="username / email / phone"
              className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-600 focus:ring-indigo-500"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-gray-400">Mật khẩu</Label>
            <Input
              type="password"
              value={form.password}
              onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
              placeholder="••••••••"
              className="bg-gray-800 border-gray-700 text-white placeholder:text-gray-600 focus:ring-indigo-500"
            />
          </div>
          {error && (
            <p className="text-red-400 text-xs bg-red-900/20 border border-red-800 px-3 py-2 rounded-lg">{error}</p>
          )}
          <Button type="submit" loading={loading} className="w-full">
            Đăng nhập
          </Button>
        </form>
      </div>
    </div>
  );
}
