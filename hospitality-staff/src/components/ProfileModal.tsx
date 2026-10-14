import { UserRound, LogOut, X, Save, Lock, MessageSquare } from 'lucide-react';
import { Card, Input, Label, Select, Button } from '@hospitality/ui';
import { type UserProfile } from '../api/client';
import { TEXT } from '../lib/constants';

interface ProfileModalProps {
  profile: UserProfile | null;
  profileForm: {
    displayName: string;
    email: string;
    phone: string;
    avatarUrl: string;
    telegramChatId: string;
    telegramUsername: string;
    zaloUserId: string;
    zaloPhone: string;
    facebookId: string;
    facebookMessengerId: string;
    facebookProfileUrl: string;
    preferredNotifyChannel: string;
    notificationEnabled: boolean;
  };
  passwordForm: { currentPassword: string; newPassword: string };
  loading: boolean;
  onClose: () => void;
  onProfileChange: (form: any) => void;
  onPasswordChange: (form: any) => void;
  onSaveProfile: () => void;
  onChangePassword: () => void;
  onLogout: () => void;
}

export function ProfileModal({
  profile,
  profileForm,
  passwordForm,
  loading,
  onClose,
  onProfileChange,
  onPasswordChange,
  onSaveProfile,
  onChangePassword,
  onLogout,
}: ProfileModalProps) {
  const username = profile?.user?.username || profile?.user?.email || profile?.user?.id || TEXT.staff;
  const avatarUrl = profileForm.avatarUrl || '';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      {/* Background click to close */}
      <div className="absolute inset-0 cursor-default" onClick={onClose} />

      <Card className="relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-3xl border-slate-150 bg-white/95 p-0 shadow-2xl backdrop-blur-xl sm:max-w-2xl sm:rounded-3xl animate-in slide-in-from-bottom sm:zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/80 px-6 py-4.5 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-slate-600 ring-2 ring-slate-100">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Avatar" className="h-full w-full object-cover" />
              ) : (
                <UserRound className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{TEXT.profile}</h2>
              <p className="text-xs font-semibold text-slate-400">@{username}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-extrabold text-rose-600 transition hover:bg-rose-100"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{TEXT.logout}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-100 p-2 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* General Information Section */}
          <div className="space-y-4">
            <h3 className="text-xs font-black uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
              <UserRound className="h-4 w-4" /> Thông tin cơ bản
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.displayName}</Label>
                <Input
                  value={profileForm.displayName}
                  onChange={event => onProfileChange({ ...profileForm, displayName: event.target.value })}
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.email}</Label>
                <Input
                  value={profileForm.email}
                  onChange={event => onProfileChange({ ...profileForm, email: event.target.value })}
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.phone}</Label>
                <Input
                  value={profileForm.phone}
                  onChange={event => onProfileChange({ ...profileForm, phone: event.target.value })}
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">Telegram Username</Label>
                <Input
                  value={profileForm.telegramUsername}
                  onChange={event => onProfileChange({ ...profileForm, telegramUsername: event.target.value })}
                  placeholder="e.g. staff_name"
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.telegramChatId}</Label>
                <Input
                  value={profileForm.telegramChatId}
                  onChange={event => onProfileChange({ ...profileForm, telegramChatId: event.target.value })}
                  placeholder="e.g. 123456789"
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.avatarUrl}</Label>
                <Input
                  value={profileForm.avatarUrl}
                  onChange={event => onProfileChange({ ...profileForm, avatarUrl: event.target.value })}
                  placeholder="https://..."
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <Button
                onClick={onSaveProfile}
                loading={loading}
                className="cursor-pointer rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white hover:bg-indigo-700 shadow-md shadow-indigo-600/10"
              >
                <Save className="mr-1.5 h-4 w-4" /> {TEXT.saveProfile}
              </Button>
            </div>
          </div>

          {/* Social & Notifications Section */}
          <div className="rounded-2xl border border-slate-100 bg-slate-50/50 p-5 space-y-4">
            <h3 className="text-xs font-black uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
              <MessageSquare className="h-4 w-4" /> Kênh liên kết & Thông báo
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.zaloUserId}</Label>
                <Input
                  value={profileForm.zaloUserId}
                  onChange={event => onProfileChange({ ...profileForm, zaloUserId: event.target.value })}
                  className="rounded-xl border-slate-200 bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.zaloPhone}</Label>
                <Input
                  value={profileForm.zaloPhone}
                  onChange={event => onProfileChange({ ...profileForm, zaloPhone: event.target.value })}
                  className="rounded-xl border-slate-200 bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.facebookId}</Label>
                <Input
                  value={profileForm.facebookId}
                  onChange={event => onProfileChange({ ...profileForm, facebookId: event.target.value })}
                  className="rounded-xl border-slate-200 bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.facebookMessengerId}</Label>
                <Input
                  value={profileForm.facebookMessengerId}
                  onChange={event => onProfileChange({ ...profileForm, facebookMessengerId: event.target.value })}
                  className="rounded-xl border-slate-200 bg-white"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-bold text-slate-500">{TEXT.facebookProfileUrl}</Label>
                <Input
                  value={profileForm.facebookProfileUrl}
                  onChange={event => onProfileChange({ ...profileForm, facebookProfileUrl: event.target.value })}
                  className="rounded-xl border-slate-200 bg-white"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-bold text-slate-500">{TEXT.preferredNotifyChannel}</Label>
                <Select
                  value={profileForm.preferredNotifyChannel}
                  onChange={event => onProfileChange({ ...profileForm, preferredNotifyChannel: event.target.value })}
                  className="rounded-xl border-slate-200 bg-white focus:ring-indigo-500/20"
                >
                  <option value="">{TEXT.autoChannel}</option>
                  <option value="telegram">{TEXT.telegramChannel}</option>
                  <option value="zalo">{TEXT.zaloChannel}</option>
                  <option value="facebook">{TEXT.facebookChannel}</option>
                  <option value="email">{TEXT.emailChannel}</option>
                  <option value="phone">{TEXT.phoneChannel}</option>
                </Select>
              </div>
            </div>
            <label className="flex items-center gap-2.5 pt-2 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={profileForm.notificationEnabled}
                onChange={event => onProfileChange({ ...profileForm, notificationEnabled: event.target.checked })}
                className="h-4 w-4 rounded border-slate-350 text-indigo-650 focus:ring-indigo-500/20"
              />
              {TEXT.enablePersonalNotification}
            </label>
          </div>

          {/* Change Password Section */}
          <div className="border-t border-slate-100 pt-5 space-y-4">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Lock className="h-4 w-4" /> {TEXT.changePassword}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.currentPassword}</Label>
                <Input
                  type="password"
                  value={passwordForm.currentPassword}
                  onChange={event => onPasswordChange({ ...passwordForm, currentPassword: event.target.value })}
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-500">{TEXT.newPassword}</Label>
                <Input
                  type="password"
                  value={passwordForm.newPassword}
                  onChange={event => onPasswordChange({ ...passwordForm, newPassword: event.target.value })}
                  className="rounded-xl border-slate-200 bg-slate-50/50 hover:bg-slate-50 focus:bg-white"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button
                className="cursor-pointer rounded-xl bg-slate-900 px-5 text-xs font-bold text-white hover:bg-slate-800"
                onClick={onChangePassword}
                loading={loading}
                disabled={!passwordForm.currentPassword || !passwordForm.newPassword}
              >
                {TEXT.changePassword}
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
