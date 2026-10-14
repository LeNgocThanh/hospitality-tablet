'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { authApi, type UserProfile } from '@/api/client';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Empty, Input, Label, Select, Spinner, Toast } from '@/components/ui';
import { Bell, History, KeyRound, Save, Upload, UserRound } from 'lucide-react';
import { formatDate } from '@/lib/utils';

type ProfileForm = Partial<UserProfile> & {
  displayName: string;
  email: string;
  phone: string;
};

const EMPTY_FORM: ProfileForm = {
  displayName: '',
  email: '',
  phone: '',
  avatarUrl: '',
  telegramChatId: '',
  telegramUsername: '',
  zaloUserId: '',
  zaloPhone: '',
  facebookId: '',
  facebookMessengerId: '',
  facebookProfileUrl: '',
  preferredNotifyChannel: '',
  notificationEnabled: true,
};

function cleanText(value?: string | null) {
  const trimmed = `${value ?? ''}`.trim();
  return trimmed || null;
}

export default function AccountPage() {
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [events, setEvents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => { loadProfile(); }, []);

  async function loadProfile() {
    setLoading(true);
    try {
      const [profileRes, eventRes] = await Promise.all([
        authApi.profile(),
        authApi.profileEvents().catch(() => null),
      ]);
      const user = profileRes.data.user ?? {};
      const profile = profileRes.data.profile ?? {};
      setForm({
        displayName: user.displayName ?? '',
        email: user.email ?? '',
        phone: user.phone ?? '',
        avatarUrl: profile.avatarUrl ?? '',
        telegramChatId: profile.telegramChatId ?? '',
        telegramUsername: profile.telegramUsername ?? '',
        zaloUserId: profile.zaloUserId ?? '',
        zaloPhone: profile.zaloPhone ?? '',
        facebookId: profile.facebookId ?? '',
        facebookMessengerId: profile.facebookMessengerId ?? '',
        facebookProfileUrl: profile.facebookProfileUrl ?? '',
        preferredNotifyChannel: profile.preferredNotifyChannel ?? '',
        notificationEnabled: profile.notificationEnabled ?? true,
        metadata: profile.metadata ?? {},
      });
      setEvents(Array.isArray(eventRes?.data) ? eventRes.data : []);
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không tải được tài khoản', type: 'error' });
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile() {
    setSaving(true);
    try {
      await authApi.updateProfile({
        displayName: form.displayName,
        email: cleanText(form.email),
        phone: cleanText(form.phone),
        avatarUrl: cleanText(form.avatarUrl),
        telegramChatId: cleanText(form.telegramChatId),
        telegramUsername: cleanText(form.telegramUsername),
        zaloUserId: cleanText(form.zaloUserId),
        zaloPhone: cleanText(form.zaloPhone),
        facebookId: cleanText(form.facebookId),
        facebookMessengerId: cleanText(form.facebookMessengerId),
        facebookProfileUrl: cleanText(form.facebookProfileUrl),
        preferredNotifyChannel: cleanText(form.preferredNotifyChannel),
        notificationEnabled: !!form.notificationEnabled,
        metadata: form.metadata ?? {},
      });
      setToast({ msg: 'Đã lưu thông tin tài khoản', type: 'success' });
      await loadProfile();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không lưu được tài khoản', type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const res = await authApi.uploadAvatar(file);
      updateField('avatarUrl', res.data.url);
      setToast({ msg: 'Đã upload avatar lên Cloudinary', type: 'success' });
      await loadProfile();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không upload được avatar', type: 'error' });
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function changePassword() {
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setToast({ msg: 'Mật khẩu xác nhận không khớp', type: 'error' });
      return;
    }
    setChangingPassword(true);
    try {
      await authApi.changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      });
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setToast({ msg: 'Đã đổi mật khẩu. Vui lòng đăng nhập lại khi phiên hiện tại hết hạn.', type: 'success' });
      await loadProfile();
    } catch (error: any) {
      setToast({ msg: error.response?.data?.message ?? error.message ?? 'Không đổi được mật khẩu', type: 'error' });
    } finally {
      setChangingPassword(false);
    }
  }

  function updateField(key: keyof ProfileForm, value: any) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  if (loading) return <div className="flex h-96 items-center justify-center"><Spinner /></div>;

  return (
    <div className="space-y-6 p-8">
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <div className="flex items-center gap-4">
        <AvatarPreview avatarUrl={form.avatarUrl} name={form.displayName || form.email} size="lg" />
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <UserRound className="h-6 w-6 text-indigo-600" />
            Tài khoản của tôi
          </h1>
          <p className="mt-1 text-sm text-gray-500">Quản lý thông tin cá nhân, kênh thông báo và mật khẩu đăng nhập.</p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Thông tin cơ bản</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div>
                <Label>Tên hiển thị</Label>
                <Input value={form.displayName} onChange={event => updateField('displayName', event.target.value)} />
              </div>
              <div>
                <Label>Avatar URL</Label>
                <div className="flex gap-2">
                  <Input value={form.avatarUrl ?? ''} onChange={event => updateField('avatarUrl', event.target.value)} placeholder="https://..." />
                  <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50">
                    <Upload className="h-4 w-4" />
                    {uploadingAvatar ? 'Đang tải' : 'Upload'}
                    <input type="file" accept="image/*" className="hidden" onChange={uploadAvatar} disabled={uploadingAvatar} />
                  </label>
                </div>
                <p className="mt-1 text-xs text-gray-500">Upload dùng Cloudinary folder `CLOUDINARY_AVATAR_FOLDER`, mặc định `avatar_images`.</p>
              </div>
              <div>
                <Label>Email</Label>
                <Input value={form.email} onChange={event => updateField('email', event.target.value)} placeholder="name@example.com" />
              </div>
              <div>
                <Label>Số điện thoại</Label>
                <Input value={form.phone} onChange={event => updateField('phone', event.target.value)} placeholder="+84..." />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4" /> Kênh thông báo cá nhân</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              <div>
                <Label>Telegram chat ID</Label>
                <Input value={form.telegramChatId ?? ''} onChange={event => updateField('telegramChatId', event.target.value)} />
              </div>
              <div>
                <Label>Telegram username</Label>
                <Input value={form.telegramUsername ?? ''} onChange={event => updateField('telegramUsername', event.target.value)} placeholder="@username" />
              </div>
              <div>
                <Label>Zalo user ID</Label>
                <Input value={form.zaloUserId ?? ''} onChange={event => updateField('zaloUserId', event.target.value)} />
              </div>
              <div>
                <Label>Zalo phone</Label>
                <Input value={form.zaloPhone ?? ''} onChange={event => updateField('zaloPhone', event.target.value)} />
              </div>
              <div>
                <Label>Facebook ID</Label>
                <Input value={form.facebookId ?? ''} onChange={event => updateField('facebookId', event.target.value)} />
              </div>
              <div>
                <Label>Facebook Messenger ID</Label>
                <Input value={form.facebookMessengerId ?? ''} onChange={event => updateField('facebookMessengerId', event.target.value)} />
              </div>
              <div>
                <Label>Facebook profile URL</Label>
                <Input value={form.facebookProfileUrl ?? ''} onChange={event => updateField('facebookProfileUrl', event.target.value)} placeholder="https://facebook.com/..." />
              </div>
              <div>
                <Label>Kênh ưu tiên</Label>
                <Select value={form.preferredNotifyChannel ?? ''} onChange={event => updateField('preferredNotifyChannel', event.target.value)}>
                  <option value="">Tự động</option>
                  <option value="telegram">Telegram</option>
                  <option value="zalo">Zalo</option>
                  <option value="facebook">Facebook</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone/SMS</option>
                </Select>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={!!form.notificationEnabled}
                  onChange={event => updateField('notificationEnabled', event.target.checked)}
                />
                Bật thông báo cá nhân
              </label>
            </CardContent>
          </Card>

          <Button onClick={saveProfile} loading={saving}>
            <Save className="h-4 w-4" /> Lưu thông tin
          </Button>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><KeyRound className="h-4 w-4" /> Đổi mật khẩu</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label>Mật khẩu hiện tại</Label>
                <Input type="password" value={passwordForm.currentPassword} onChange={event => setPasswordForm(prev => ({ ...prev, currentPassword: event.target.value }))} />
              </div>
              <div>
                <Label>Mật khẩu mới</Label>
                <Input type="password" value={passwordForm.newPassword} onChange={event => setPasswordForm(prev => ({ ...prev, newPassword: event.target.value }))} />
              </div>
              <div>
                <Label>Nhập lại mật khẩu mới</Label>
                <Input type="password" value={passwordForm.confirmPassword} onChange={event => setPasswordForm(prev => ({ ...prev, confirmPassword: event.target.value }))} />
              </div>
              <Button onClick={changePassword} loading={changingPassword} className="w-full">Đổi mật khẩu</Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><History className="h-4 w-4" /> Log thay đổi gần đây</CardTitle>
            </CardHeader>
            <CardContent>
              {!events.length ? <Empty message="Chưa có log thay đổi" /> : (
                <div className="space-y-3">
                  {events.map(event => (
                    <div key={event.id} className="rounded-lg border border-gray-200 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-gray-900">{event.eventType}</p>
                        <Badge variant={event.eventType === 'password.changed' ? 'warning' : 'info'}>{event.changedFields?.length ?? 0} field</Badge>
                      </div>
                      <p className="mt-1 text-xs text-gray-500">{formatDate(event.createdAt)}</p>
                      <p className="mt-2 text-xs text-gray-600">Thay đổi: {(event.changedFields ?? []).join(', ') || '—'}</p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function AvatarPreview({ avatarUrl, name, size = 'md' }: { avatarUrl?: string | null; name?: string; size?: 'md' | 'lg' }) {
  const className = size === 'lg' ? 'h-16 w-16 text-lg' : 'h-9 w-9 text-sm';
  const initial = `${name || 'U'}`.trim().charAt(0).toUpperCase() || 'U';
  if (avatarUrl) {
    return <img src={avatarUrl} alt="Avatar" className={`${className} rounded-2xl object-cover ring-2 ring-indigo-100`} />;
  }
  return (
    <div className={`${className} flex items-center justify-center rounded-2xl bg-indigo-100 font-bold text-indigo-700 ring-2 ring-indigo-100`}>
      {initial}
    </div>
  );
}
