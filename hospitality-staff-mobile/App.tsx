import './global.css';

import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import {
  api,
  API_URL,
  authApi,
  hotelApi,
  internalRagApi,
  notificationApi,
  staffApi,
  tokenStore,
  type Actor,
  type AppNotification,
  type Hotel,
  type InboxItem,
  type InternalRagQueryResponse,
  type LostFoundStorageLocation,
  type StaffAttendanceRecord,
  type StaffAttendanceToday,
  type StaffAvailability,
} from './src/api/client';
import { formatDateTime, itemTypeLabel, slaLabel, statusLabel } from './src/lib/format';
import { TablesScreen } from './src/screens/TablesScreen';

type Screen = 'active' | 'mine' | 'overdue' | 'ended';
type MainTab = 'work' | 'tables' | 'notifications' | 'knowledge' | 'attendance';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [actor, setActor] = useState<Actor | null>(null);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [hotelSlug, setHotelSlug] = useState('');
  const [items, setItems] = useState<InboxItem[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [availability, setAvailability] = useState<StaffAvailability | null>(null);
  const [attendance, setAttendance] = useState<StaffAttendanceToday | null>(null);
  const [attendanceHistory, setAttendanceHistory] = useState<StaffAttendanceRecord[]>([]);
  const [selectedItem, setSelectedItem] = useState<InboxItem | null>(null);
  const [mainTab, setMainTab] = useState<MainTab>('work');
  const hasPermission = (permission: string) => Boolean(actor?.permissions?.includes(permission) || actor?.permissions?.includes('platform:manage'));
  const tablePermissions = {
    canOpen: hasPermission('miniapp:food_order:status:update'),
    canCollect: hasPermission('miniapp:food_order:payment:update'),
    canClose: hasPermission('miniapp:food_order:status:update') || hasPermission('miniapp:food_order:payment:update'),
  };
  const canSeeTables = hasPermission('miniapp:food_order:read');
  const [screen, setScreen] = useState<Screen>('active');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    tokenStore.get().then(savedToken => {
      setToken(savedToken);
      setBooting(false);
    });
  }, []);

  useEffect(() => {
    if (token) boot();
  }, [token]);

  useEffect(() => {
    if (token && hotelSlug) loadHome();
  }, [hotelSlug, screen]);

  async function boot() {
    setLoading(true);
    try {
      const meRes = await authApi.me();
      setActor(meRes.data);
      const hotelRes = await hotelApi.list().catch(() => ({ data: [] as Hotel[] }));
      const fallbackHotels = (meRes.data.hotelIds ?? []).map(slug => ({ slug, name: slug }));
      const rows = Array.isArray(hotelRes.data) && hotelRes.data.length ? hotelRes.data : fallbackHotels;
      setHotels(rows);
      setHotelSlug(current => current || rows[0]?.slug || '');
    } catch (error) {
      if (api.isUnauthorized(error)) await signOut();
      else Alert.alert('Không tải được hồ sơ', api.errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function loadHome() {
    if (!hotelSlug) return;
    setLoading(true);
    try {
      const [meRes, inboxRes, availabilityRes] = await Promise.all([
        authApi.me(),
        staffApi.inbox({ hotelSlug, statusGroup: screen === 'ended' ? 'ended' : 'active', limit: 80 }),
        staffApi.availability({ hotelSlug }).catch(() => null),
      ]);
      setActor(meRes.data);
      setItems(inboxRes.data.items ?? []);
      setAvailability(availabilityRes?.data ?? null);
      await loadAttendance();
      await loadAttendanceHistory();
      await loadNotifications();
    } catch (error) {
      if (api.isUnauthorized(error)) {
        await signOut();
      } else {
        Alert.alert('Không tải được dữ liệu', 'Vui lòng kiểm tra kết nối hoặc đăng nhập lại.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await loadHome();
    } finally {
      setRefreshing(false);
    }
  }

  async function loadNotifications() {
    if (!hotelSlug) return;
    try {
      const [countRes, listRes] = await Promise.all([
        notificationApi.unreadCount(hotelSlug),
        notificationApi.list({ hotelId: hotelSlug, status: 'unread', limit: 20 }),
      ]);
      setUnreadCount(countRes.data.count ?? 0);
      setNotifications(listRes.data.items ?? []);
    } catch {
      setUnreadCount(0);
      setNotifications([]);
    }
  }

  async function loadAttendance() {
    if (!hotelSlug) return;
    try {
      const res = await staffApi.attendanceToday({ hotelSlug });
      setAttendance(res.data);
    } catch {
      setAttendance(null);
    }
  }

  async function loadAttendanceHistory() {
    if (!hotelSlug) return;
    try {
      const res = await staffApi.attendanceHistory({ hotelSlug, limit: 40, days: 30 });
      setAttendanceHistory(res.data.items ?? []);
    } catch {
      setAttendanceHistory([]);
    }
  }

  async function handleAttendance(type: 'check-in' | 'check-out') {
    if (!hotelSlug) return;
    const settings = attendance?.settings;
    if (!settings?.enabled) {
      Alert.alert('Chưa bật chấm công', 'Khách sạn chưa cấu hình chấm công bằng GPS.');
      return;
    }
    const locationPermission = await Location.requestForegroundPermissionsAsync();
    if (!locationPermission.granted) {
      Alert.alert('Chưa có quyền vị trí', 'Vui lòng cấp quyền vị trí để chấm công.');
      return;
    }
    const requiresPhoto = type === 'check-in' ? settings.requireCheckInPhoto : settings.requireCheckOutPhoto;
    let file: { uri: string; name: string; type: string } | undefined;
    if (requiresPhoto) {
      const cameraPermission = await ImagePicker.requestCameraPermissionsAsync();
      if (!cameraPermission.granted) {
        Alert.alert('Chưa có quyền camera', 'Khách sạn yêu cầu chụp ảnh khi chấm công.');
        return;
      }
      const photo = await ImagePicker.launchCameraAsync({ quality: 0.75 });
      if (photo.canceled || !photo.assets[0]) return;
      const asset = photo.assets[0];
      file = {
        uri: asset.uri,
        name: asset.fileName || `attendance-${type}-${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      };
    }
    setLoading(true);
    try {
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await staffApi.attendanceCheck(type, {
        hotelSlug,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: position.coords.accuracy ?? 0,
        file,
      });
      await loadHome();
      Alert.alert('Chấm công thành công', type === 'check-in' ? 'Bạn đã vào ca.' : 'Bạn đã gửi yêu cầu kết thúc ca/offwork.');
    } catch (error) {
      Alert.alert('Không chấm công được', api.errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    await tokenStore.clear();
    setToken(null);
    setActor(null);
    setItems([]);
  }

  const visibleItems = useMemo(() => {
    if (screen === 'overdue') return items.filter(item => item.sla?.state === 'overdue' || item.sla?.state === 'warning');
    if (screen === 'mine') return items.filter(item => isMine(item, actor));
    return items;
  }, [actor, items, screen]);

  if (booting) {
    return (
      <SafeAreaProvider>
        <SafeAreaView className="flex-1 items-center justify-center bg-slate-950">
          <ActivityIndicator color="#7c3aed" />
          <Text className="mt-3 text-sm font-semibold text-slate-300">Đang khởi động Staff App...</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (!token) {
    return (
      <SafeAreaProvider>
        <LoginScreen onLoggedIn={setToken} />
      </SafeAreaProvider>
    );
  }

  if (selectedItem) {
    return (
      <SafeAreaProvider>
        <DetailScreen
          item={selectedItem}
          actor={actor}
          hotelSlug={hotelSlug}
          onBack={() => setSelectedItem(null)}
          onChanged={async () => {
            await refresh();
            setSelectedItem(null);
          }}
        />
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView className="flex-1 bg-slate-100">
        <StatusBar style="dark" />
        <View className="border-b border-slate-200 bg-white px-5 pb-4 pt-3">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-3">
              <View className="h-12 w-12 items-center justify-center rounded-3xl bg-violet-600 shadow">
                <Text className="text-lg font-black text-white">{initials(actor)}</Text>
              </View>
              <View>
                <Text className="text-lg font-black text-slate-950">Staff Mobile</Text>
                <Text className="text-xs font-semibold text-slate-500">{actorName(actor)}</Text>
              </View>
            </View>
            <TouchableOpacity className="rounded-2xl bg-slate-100 px-4 py-2" onPress={signOut}>
              <Text className="text-xs font-bold text-slate-700">Đăng xuất</Text>
            </TouchableOpacity>
          </View>

          <View className="mt-4 rounded-3xl bg-slate-950 p-4">
            <Text className="text-xs font-bold uppercase tracking-widest text-violet-200">Trạng thái làm việc</Text>
            <View className="mt-2 flex-row items-end justify-between">
              <Text className="text-2xl font-black text-white">{availability?.status ? availabilityLabel(availability.status) : 'Sẵn sàng'}</Text>
              <Text className="text-xs font-semibold text-slate-300">{visibleItems.length} việc hiển thị</Text>
            </View>
            {attendance?.settings.enabled ? (
              <View className="mt-4 flex-row gap-2">
                <TouchableOpacity className="flex-1 rounded-2xl bg-emerald-500 px-3 py-3" onPress={() => handleAttendance('check-in')}>
                  <Text className="text-center text-xs font-black text-white">Vào ca</Text>
                  <Text className="mt-1 text-center text-[10px] font-bold text-emerald-50">
                    {attendance.lastCheckIn ? formatDateTime(attendance.lastCheckIn.createdAt) : 'Chưa check-in'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity className="flex-1 rounded-2xl bg-rose-500 px-3 py-3" onPress={() => handleAttendance('check-out')}>
                  <Text className="text-center text-xs font-black text-white">Ra ca</Text>
                  <Text className="mt-1 text-center text-[10px] font-bold text-rose-50">
                    {attendance.lastCheckOut ? formatDateTime(attendance.lastCheckOut.createdAt) : 'Chưa check-out'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text className="mt-3 text-xs font-semibold text-slate-400">Chấm công GPS chưa bật cho khách sạn này.</Text>
            )}
          </View>

          {hotels.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-4">
              <View className="flex-row gap-2">
                {hotels.map(hotel => (
                  <TouchableOpacity
                    key={hotel.slug}
                    className={`rounded-2xl px-4 py-2 ${hotelSlug === hotel.slug ? 'bg-slate-950' : 'bg-slate-100'}`}
                    onPress={() => setHotelSlug(hotel.slug)}
                  >
                    <Text className={`text-xs font-black ${hotelSlug === hotel.slug ? 'text-white' : 'text-slate-600'}`}>
                      {hotel.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          ) : null}

          <View className="mt-4 flex-row gap-2">
            <FilterChip active={mainTab === 'work'} label="Công việc" onPress={() => setMainTab('work')} />
            {canSeeTables ? <FilterChip active={mainTab === 'tables'} label="Bàn" onPress={() => setMainTab('tables')} /> : null}
            <FilterChip active={mainTab === 'notifications'} label={`Thông báo${unreadCount ? ` (${unreadCount})` : ''}`} onPress={() => setMainTab('notifications')} />
            <FilterChip active={mainTab === 'knowledge'} label="Sổ tay" onPress={() => setMainTab('knowledge')} />
            <FilterChip active={mainTab === 'attendance'} label="Chấm công" onPress={() => setMainTab('attendance')} />
          </View>

          {mainTab === 'work' ? (
          <View className="mt-4 flex-row gap-2">
            <FilterChip active={screen === 'active'} label="Đang mở" onPress={() => setScreen('active')} />
            <FilterChip active={screen === 'mine'} label="Của tôi" onPress={() => setScreen('mine')} />
            <FilterChip active={screen === 'overdue'} label="SLA" onPress={() => setScreen('overdue')} />
            <FilterChip active={screen === 'ended'} label="Đã xong" onPress={() => setScreen('ended')} />
          </View>
          ) : null}
        </View>

        {mainTab === 'tables' && canSeeTables ? (
          <TablesScreen hotelSlug={hotelSlug} permissions={tablePermissions} />
        ) : mainTab === 'notifications' ? (
          <NotificationsScreen hotelSlug={hotelSlug} items={notifications} onRefresh={refresh} onMarkRead={loadNotifications} />
        ) : mainTab === 'knowledge' ? (
          <KnowledgeScreen hotelSlug={hotelSlug} />
        ) : mainTab === 'attendance' ? (
          <AttendanceHistoryScreen items={attendanceHistory} onRefresh={refresh} />
        ) : loading && !refreshing ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator color="#7c3aed" />
            <Text className="mt-3 text-sm font-semibold text-slate-500">Đang tải công việc...</Text>
          </View>
        ) : (
          <FlatList
            data={visibleItems}
            keyExtractor={item => `${item.type}-${item.sourceId || item.id}`}
            contentContainerClassName="gap-3 p-4 pb-8"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
            ListEmptyComponent={
              <View className="mt-16 items-center rounded-3xl bg-white p-8">
                <Text className="text-lg font-black text-slate-900">Không có việc phù hợp</Text>
                <Text className="mt-2 text-center text-sm text-slate-500">Kéo xuống để làm mới hoặc đổi bộ lọc.</Text>
              </View>
            }
            renderItem={({ item }) => <InboxCard item={item} actor={actor} hotelSlug={hotelSlug} onRefresh={refresh} onOpenDetail={setSelectedItem} />}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function LoginScreen({ onLoggedIn }: { onLoggedIn: (token: string) => void }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingApi, setCheckingApi] = useState(false);

  async function login() {
    if (!identifier.trim() || !password.trim()) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập tài khoản và mật khẩu.');
      return;
    }
    setLoading(true);
    try {
      const res = await authApi.login(identifier.trim(), password);
      await tokenStore.set(res.data.accessToken);
      onLoggedIn(res.data.accessToken);
    } catch (error) {
      const status = 'response' in Object(error) ? (error as any).response?.status : undefined;
      Alert.alert(
        status === 401 ? 'Đăng nhập thất bại' : 'Không đăng nhập được',
        status === 401 ? 'Tài khoản hoặc mật khẩu chưa đúng.' : api.errorMessage(error)
      );
    } finally {
      setLoading(false);
    }
  }

  async function checkApi() {
    setCheckingApi(true);
    try {
      await authApi.health();
      Alert.alert('API kết nối tốt', `Đã gọi được ${API_URL}/v1/health`);
    } catch (error) {
      Alert.alert('Không gọi được API', api.errorMessage(error));
    } finally {
      setCheckingApi(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-slate-950">
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-center px-6">
        <View className="mb-8">
          <View className="mb-5 h-16 w-16 items-center justify-center rounded-3xl bg-violet-600">
            <Text className="text-2xl font-black text-white">S</Text>
          </View>
          <Text className="text-3xl font-black text-white">Hospitality Staff</Text>
          <Text className="mt-2 text-sm leading-6 text-slate-300">App mobile cho nhân viên nhận việc, theo dõi SLA và xử lý yêu cầu khách.</Text>
        </View>

        <View className="rounded-3xl bg-white p-5">
          <View className="mb-4 rounded-2xl bg-slate-50 p-3">
            <Text className="text-xs font-bold uppercase tracking-widest text-slate-400">API đang dùng</Text>
            <Text className="mt-1 text-xs font-semibold text-slate-700">{API_URL}</Text>
            <TouchableOpacity disabled={checkingApi} className="mt-3 items-center rounded-xl bg-slate-900 px-3 py-2" onPress={checkApi}>
              <Text className="text-xs font-black text-white">{checkingApi ? 'Đang kiểm tra...' : 'Kiểm tra API'}</Text>
            </TouchableOpacity>
          </View>

          <Text className="mb-2 text-xs font-bold uppercase tracking-widest text-slate-400">Tài khoản</Text>
          <TextInput
            autoCapitalize="none"
            className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-900"
            placeholder="Username, email hoặc số điện thoại"
            value={identifier}
            onChangeText={setIdentifier}
          />
          <Text className="mb-2 mt-4 text-xs font-bold uppercase tracking-widest text-slate-400">Mật khẩu</Text>
          <TextInput
            secureTextEntry
            className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-900"
            placeholder="Mật khẩu"
            value={password}
            onChangeText={setPassword}
          />
          <TouchableOpacity disabled={loading} className="mt-5 items-center rounded-2xl bg-violet-600 px-4 py-4" onPress={login}>
            <Text className="font-black text-white">{loading ? 'Đang đăng nhập...' : 'Đăng nhập'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AttendanceHistoryScreen({ items, onRefresh }: { items: StaffAttendanceRecord[]; onRefresh: () => void }) {
  return (
    <FlatList
      data={items}
      keyExtractor={item => item.id}
      contentContainerClassName="gap-3 p-4 pb-8"
      refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />}
      ListHeaderComponent={
        <View className="mb-1">
          <Text className="text-lg font-black text-slate-950">Lịch sử chấm công</Text>
          <Text className="mt-1 text-sm font-semibold text-slate-500">Hiển thị các lần vào ca/ra ca gần đây của bạn.</Text>
        </View>
      }
      ListEmptyComponent={
        <View className="mt-16 items-center rounded-3xl bg-white p-8">
          <Text className="text-lg font-black text-slate-900">Chưa có lịch sử</Text>
          <Text className="mt-2 text-center text-sm text-slate-500">Sau khi vào ca hoặc ra ca, bản ghi sẽ hiển thị tại đây.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <View className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
          <View className="flex-row items-start justify-between gap-3">
            <View className="flex-1">
              <View className="mb-2 flex-row flex-wrap gap-2">
                <Badge label={item.type === 'check_in' ? 'Vào ca' : 'Ra ca'} tone={item.type === 'check_in' ? 'emerald' : 'violet'} />
                <Badge label={attendanceStatusLabel(item.status)} tone={item.status === 'valid' ? 'emerald' : 'slate'} />
              </View>
              <Text className="text-lg font-black text-slate-950">{formatDateTime(item.createdAt)}</Text>
              <Text className="mt-1 text-sm font-semibold text-slate-500">Bộ phận: {item.departmentKey || 'all'}</Text>
            </View>
            {item.photoUrl ? (
              <Image source={{ uri: item.photoUrl }} className="h-20 w-20 rounded-2xl bg-slate-100" resizeMode="cover" />
            ) : null}
          </View>
          <View className="mt-4 gap-2">
            <InfoRow label="Khoảng cách" value={item.distanceMeters != null ? `${Math.round(Number(item.distanceMeters))}m` : '—'} />
            <InfoRow label="Độ chính xác GPS" value={item.accuracyMeters != null ? `${Math.round(Number(item.accuracyMeters))}m` : '—'} />
            <InfoRow label="Tọa độ" value={item.latitude != null && item.longitude != null ? `${Number(item.latitude).toFixed(6)}, ${Number(item.longitude).toFixed(6)}` : '—'} />
          </View>
          {item.note ? (
            <View className="mt-3 rounded-2xl bg-slate-50 p-3">
              <Text className="text-xs font-bold uppercase text-slate-400">Ghi chú</Text>
              <Text className="mt-1 text-sm font-semibold leading-5 text-slate-700">{item.note}</Text>
            </View>
          ) : null}
        </View>
      )}
    />
  );
}

function NotificationsScreen({
  hotelSlug,
  items,
  onRefresh,
  onMarkRead,
}: {
  hotelSlug: string;
  items: AppNotification[];
  onRefresh: () => void;
  onMarkRead: () => void;
}) {
  async function markAllRead() {
    if (!hotelSlug) return;
    await notificationApi.markAllRead(hotelSlug);
    onMarkRead();
  }

  return (
    <FlatList
      data={items}
      keyExtractor={item => item.id}
      contentContainerClassName="gap-3 p-4 pb-8"
      refreshControl={<RefreshControl refreshing={false} onRefresh={onRefresh} />}
      ListHeaderComponent={
        <View className="mb-1 flex-row items-center justify-between">
          <Text className="text-lg font-black text-slate-950">Thông báo chưa đọc</Text>
          <TouchableOpacity className="rounded-2xl bg-slate-950 px-4 py-2" onPress={markAllRead}>
            <Text className="text-xs font-black text-white">Đã đọc hết</Text>
          </TouchableOpacity>
        </View>
      }
      ListEmptyComponent={
        <View className="mt-16 items-center rounded-3xl bg-white p-8">
          <Text className="text-lg font-black text-slate-900">Không có thông báo mới</Text>
          <Text className="mt-2 text-center text-sm text-slate-500">Kéo xuống để kiểm tra lại.</Text>
        </View>
      }
      renderItem={({ item }) => (
        <TouchableOpacity
          className="rounded-3xl border border-slate-200 bg-white p-4"
          onPress={async () => {
            await notificationApi.markRead(item.id);
            onMarkRead();
          }}
        >
          <View className="mb-2 flex-row gap-2">
            <Badge label={priorityLabel(item.priority)} tone={item.priority === 'urgent' || item.priority === 'high' ? 'violet' : 'slate'} />
            <Badge label={formatDateTime(item.createdAt)} tone="blue" />
          </View>
          <Text className="text-base font-black text-slate-950">{item.title}</Text>
          <Text className="mt-1 text-sm font-semibold leading-5 text-slate-600">{item.body}</Text>
        </TouchableOpacity>
      )}
    />
  );
}

function KnowledgeScreen({ hotelSlug }: { hotelSlug: string }) {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<InternalRagQueryResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function search() {
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await internalRagApi.answer({ hotelId: hotelSlug || 'all', query: query.trim(), lang: 'vi' });
      setResult(res.data);
    } catch (error) {
      Alert.alert('Không tra cứu được', api.errorMessage(error));
    } finally {
      setLoading(false);
    }
  }

  return (
    <ScrollView className="flex-1 p-4" keyboardShouldPersistTaps="handled">
      <View className="rounded-3xl bg-white p-4">
        <Text className="text-lg font-black text-slate-950">Sổ tay nội bộ</Text>
        <Text className="mt-1 text-sm leading-5 text-slate-500">Hỏi quy trình, tips xử lý hoặc kiến thức nội bộ theo khách sạn đang chọn.</Text>
        <TextInput
          multiline
          className="mt-4 min-h-24 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-900"
          placeholder="VD: Quy trình xử lý khách báo mất đồ?"
          value={query}
          onChangeText={setQuery}
        />
        <TouchableOpacity disabled={loading} className="mt-3 items-center rounded-2xl bg-violet-600 px-4 py-3" onPress={search}>
          <Text className="font-black text-white">{loading ? 'Đang tra cứu...' : 'Tra cứu'}</Text>
        </TouchableOpacity>
      </View>

      {result?.answer ? (
        <View className="mt-4 rounded-3xl bg-white p-4">
          <Text className="text-xs font-bold uppercase tracking-widest text-violet-500">Trả lời</Text>
          <Text className="mt-2 text-base font-semibold leading-7 text-slate-800">{result.answer}</Text>
        </View>
      ) : null}

      {result?.chunks?.length ? (
        <View className="mt-4 gap-3">
          <Text className="text-xs font-bold uppercase tracking-widest text-slate-400">Tham chiếu</Text>
          {result.chunks.slice(0, 5).map((chunk, index) => (
            <View key={`${chunk.documentId ?? 'chunk'}-${index}`} className="rounded-3xl bg-white p-4">
              <Text className="text-xs font-bold text-slate-400">{chunk.category || chunk.lang || 'Internal RAG'}</Text>
              <Text className="mt-2 text-sm font-semibold leading-6 text-slate-700">{chunk.content}</Text>
              {chunk.relatedPeople?.length ? (
                <Text className="mt-2 text-xs font-bold text-violet-600">Người liên quan: {chunk.relatedPeople.join(', ')}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

function DetailScreen({
  item,
  actor,
  hotelSlug,
  onBack,
  onChanged,
}: {
  item: InboxItem;
  actor: Actor | null;
  hotelSlug: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState('');
  const [attachments, setAttachments] = useState<Array<Record<string, any>>>([]);
  const [storageLocations, setStorageLocations] = useState<LostFoundStorageLocation[]>([]);
  const [storageLocationId, setStorageLocationId] = useState('');
  const [storageSlot, setStorageSlot] = useState('');
  const [saving, setSaving] = useState(false);
  const raw = item.raw ?? {};
  const timeline = Array.isArray(raw.events) ? raw.events : [];
  const media = [
    ...(Array.isArray(raw.attachments) ? raw.attachments : []),
    ...timeline.flatMap((event: any) => Array.isArray(event.attachments) ? event.attachments : []),
  ];
  const statuses = nextStatusOptions(item);

  useEffect(() => {
    if (item.type !== 'lost_found_case') return;
    staffApi.lostFoundStorageLocations({ hotelSlug })
      .then(res => setStorageLocations(res.data ?? []))
      .catch(() => setStorageLocations([]));
  }, [hotelSlug, item.type]);

  async function pickImage() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Chưa có quyền ảnh', 'Vui lòng cấp quyền truy cập thư viện ảnh.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      quality: 0.8,
    });
    if (result.canceled) return;
    setSaving(true);
    try {
      const uploaded: Array<Record<string, any>> = [];
      for (const asset of result.assets) {
        const fileName = asset.fileName || `staff-mobile-${Date.now()}.jpg`;
        const file = { uri: asset.uri, name: fileName, type: asset.mimeType || 'image/jpeg' };
        const res = item.type === 'lost_found_case'
          ? await staffApi.uploadLostFoundMedia(file, { hotelSlug, resourceType: 'image' })
          : await staffApi.uploadMaintenanceMedia(file, { hotelSlug, resourceType: 'image' });
        uploaded.push(res.data);
      }
      setAttachments(current => [...current, ...uploaded]);
    } catch (error) {
      Alert.alert('Không tải được ảnh', api.errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function saveStatus() {
    setSaving(true);
    try {
      if (item.type === 'maintenance_ticket' && (note.trim() || attachments.length)) {
        await staffApi.addMaintenanceWorkLog(item.sourceId, {
          hotelSlug,
          stage: 'general',
          note: note.trim(),
          attachments,
          nextStatus: status !== item.status ? status : undefined,
        });
      } else {
        await staffApi.updateStatus(item, {
          hotelSlug,
          status,
          note: note.trim(),
          attachments: item.type === 'lost_found_case' ? attachments : undefined,
        });
      }
      await onChanged();
    } catch (error) {
      Alert.alert('Không cập nhật được', api.errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function storeLostFoundCase() {
    if (item.type !== 'lost_found_case') return;
    if (!storageLocationId) {
      Alert.alert('Chưa chọn kho', 'Vui lòng chọn kho lưu trữ trước khi lưu kho.');
      return;
    }
    setSaving(true);
    try {
      await staffApi.storeLostFoundCase(item.sourceId, {
        hotelSlug,
        storageLocationId,
        storageSlot: storageSlot.trim() || undefined,
        note: note.trim() || undefined,
        attachments,
      });
      await onChanged();
    } catch (error) {
      Alert.alert('Không lưu kho được', api.errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function releaseLostFoundCase() {
    if (item.type !== 'lost_found_case') return;
    setSaving(true);
    try {
      await staffApi.releaseLostFoundCase(item.sourceId, {
        hotelSlug,
        note: note.trim() || undefined,
        attachments,
      });
      await onChanged();
    } catch (error) {
      Alert.alert('Không xuất kho được', api.errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-slate-100">
      <StatusBar style="dark" />
      <View className="border-b border-slate-200 bg-white px-5 py-4">
        <View className="flex-row items-center justify-between gap-3">
          <TouchableOpacity className="rounded-2xl bg-slate-100 px-4 py-2" onPress={onBack}>
            <Text className="text-sm font-black text-slate-700">← Quay lại</Text>
          </TouchableOpacity>
          <Text className="flex-1 text-right text-xs font-bold text-slate-500">{actorName(actor)}</Text>
        </View>
        <Text className="mt-4 text-2xl font-black text-slate-950">{item.title}</Text>
        <View className="mt-2 flex-row flex-wrap gap-2">
          <Badge label={itemTypeLabel(item.type)} tone="violet" />
          <Badge label={statusLabel(item.status)} tone="emerald" />
          <Badge label={slaLabel(item.sla?.state)} tone={item.sla?.state === 'overdue' ? 'violet' : 'slate'} />
        </View>
      </View>

      <ScrollView className="flex-1" contentContainerClassName="gap-4 p-4 pb-8" keyboardShouldPersistTaps="handled">
        <ExpandedInfo item={item} />

        {item.type === 'lost_found_case' ? (
          <View className="rounded-3xl bg-amber-50 p-4">
            <Text className="text-lg font-black text-amber-950">Kho lưu trữ</Text>
            <Text className="mt-1 text-sm font-bold text-amber-800">
              {lostFoundStorageStatusLabel(raw.storageStatus)} · {raw.storageCode || raw.storageLocation?.code || 'Chưa có kho'}
              {raw.storageSlot ? ` · ${raw.storageSlot}` : ''}
            </Text>
            {raw.storageNote ? <Text className="mt-2 text-sm font-semibold text-amber-800">{raw.storageNote}</Text> : null}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-4">
              <View className="flex-row gap-2">
                {storageLocations.map(storage => (
                  <TouchableOpacity
                    key={storage.id}
                    className={`rounded-2xl px-4 py-2 ${storageLocationId === storage.id ? 'bg-amber-600' : 'bg-white'}`}
                    onPress={() => setStorageLocationId(storage.id)}
                  >
                    <Text className={`text-xs font-black ${storageLocationId === storage.id ? 'text-white' : 'text-amber-900'}`}>
                      {localizedValue(storage.name) || storage.code}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <TextInput
              className="mt-3 rounded-2xl border border-amber-200 bg-white px-4 py-3 text-base text-slate-900"
              placeholder="Ngăn/kệ"
              value={storageSlot}
              onChangeText={setStorageSlot}
            />
            <View className="mt-3 flex-row gap-2">
              <TouchableOpacity disabled={saving || !storageLocationId} className="flex-1 items-center rounded-2xl bg-amber-600 px-4 py-3" onPress={storeLostFoundCase}>
                <Text className="font-black text-white">Lưu kho</Text>
              </TouchableOpacity>
              <TouchableOpacity disabled={saving || raw.storageStatus !== 'stored'} className="flex-1 items-center rounded-2xl bg-white px-4 py-3" onPress={releaseLostFoundCase}>
                <Text className="font-black text-amber-800">Xuất kho</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <View className="rounded-3xl bg-white p-4">
          <Text className="text-lg font-black text-slate-950">Cập nhật xử lý</Text>
          <Text className="mt-1 text-sm text-slate-500">Chọn trạng thái tiếp theo, thêm ghi chú và ảnh chứng từ nếu cần.</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mt-4">
            <View className="flex-row gap-2">
              {statuses.map(option => (
                <TouchableOpacity
                  key={option}
                  className={`rounded-2xl px-4 py-2 ${status === option ? 'bg-violet-600' : 'bg-slate-100'}`}
                  onPress={() => setStatus(option)}
                >
                  <Text className={`text-xs font-black ${status === option ? 'text-white' : 'text-slate-600'}`}>
                    {statusLabel(option)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
          <TextInput
            multiline
            className="mt-4 min-h-24 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base text-slate-900"
            placeholder="Ghi chú xử lý..."
            value={note}
            onChangeText={setNote}
          />
          {item.type === 'maintenance_ticket' || item.type === 'lost_found_case' ? (
            <TouchableOpacity disabled={saving} className="mt-3 items-center rounded-2xl bg-slate-900 px-4 py-3" onPress={pickImage}>
              <Text className="font-black text-white">{saving ? 'Đang xử lý...' : 'Thêm ảnh chứng từ'}</Text>
            </TouchableOpacity>
          ) : null}
          {attachments.length ? <MediaGrid items={attachments} title="Ảnh mới chọn" /> : null}
          <TouchableOpacity disabled={saving} className="mt-4 items-center rounded-2xl bg-violet-600 px-4 py-4" onPress={saveStatus}>
            <Text className="font-black text-white">{saving ? 'Đang lưu...' : 'Lưu cập nhật'}</Text>
          </TouchableOpacity>
        </View>

        {media.length ? <MediaGrid items={media} title="Ảnh / chứng từ" /> : null}

        <View className="rounded-3xl bg-white p-4">
          <Text className="text-lg font-black text-slate-950">Timeline đầy đủ</Text>
          {timeline.length ? (
            <View className="mt-3 gap-3">
              {timeline.map((event: any, index: number) => (
                <View key={`${event.id ?? index}`} className="rounded-2xl bg-slate-50 p-3">
                  <Text className="text-xs font-bold text-slate-400">{formatDateTime(event.createdAt)}</Text>
                  <Text className="mt-1 text-sm font-black text-slate-800">
                    {event.fromStatus ? `${statusLabel(event.fromStatus)} → ` : ''}{statusLabel(event.toStatus || event.eventType || 'event')}
                  </Text>
                  {event.actor ? <Text className="mt-1 text-xs font-bold text-violet-600">Actor: {event.actor}</Text> : null}
                  {event.note ? <Text className="mt-2 text-sm font-semibold leading-5 text-slate-700">{event.note}</Text> : null}
                </View>
              ))}
            </View>
          ) : (
            <Text className="mt-2 text-sm font-semibold text-slate-500">Chưa có timeline chi tiết trong payload inbox.</Text>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function InboxCard({
  item,
  actor,
  hotelSlug,
  onRefresh,
  onOpenDetail,
}: {
  item: InboxItem;
  actor: Actor | null;
  hotelSlug: string;
  onRefresh: () => void;
  onOpenDetail: (item: InboxItem) => void;
}) {
  const mine = isMine(item, actor);
  const [updating, setUpdating] = useState(false);
  const [expanded, setExpanded] = useState(false);

  async function takeWork() {
    setUpdating(true);
    try {
      await staffApi.takeWork(item, hotelSlug);
      await onRefresh();
    } catch {
      Alert.alert('Chưa nhận được việc', 'Việc này có thể đã được nhận hoặc trạng thái không còn phù hợp.');
    } finally {
      setUpdating(false);
    }
  }

  /** Order `draft` (bàn chưa mở): staff xác nhận khách đang ngồi bàn thì order vào bếp. */
  async function confirmFoodOrder() {
    setUpdating(true);
    try {
      await staffApi.updateStatus(item, { hotelSlug, status: 'submitted', note: 'Xác nhận order tại bàn từ mobile app' });
      await onRefresh();
    } catch (error) {
      Alert.alert('Không xác nhận được order', api.errorMessage(error));
    } finally {
      setUpdating(false);
    }
  }

  const awaitingTableConfirmation = item.type === 'food_order' && item.status === 'draft';

  return (
    <View className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      <View className="flex-row items-start justify-between gap-3">
        <View className="flex-1">
          <View className="mb-2 flex-row flex-wrap gap-2">
            <Badge label={itemTypeLabel(item.type)} tone="violet" />
            <Badge label={statusLabel(item.status)} tone={item.statusGroup === 'ended' ? 'slate' : 'emerald'} />
            {mine ? <Badge label="Của tôi" tone="blue" /> : null}
          </View>
          <Text className="text-lg font-black leading-6 text-slate-950">{item.title}</Text>
          {item.summary ? <Text className="mt-1 text-sm leading-5 text-slate-600">{item.summary}</Text> : null}
        </View>
        <View className={slaClass(item.sla?.state)}>
          <Text className="text-center text-[11px] font-black">{slaLabel(item.sla?.state)}</Text>
        </View>
      </View>

      <View className="mt-4 gap-2">
        <InfoRow label="Nguồn" value={item.sourceApiKeyLabel || item.raw?.source || item.raw?.metadata?.sourceApiKeyLabel || '—'} />
        <InfoRow label="Bộ phận" value={(item.departments ?? [item.department]).filter(Boolean).join(', ') || '—'} />
        <InfoRow label="Thời gian" value={formatDateTime(item.createdAt)} />
      </View>

      {item.raw?.note || item.raw?.guestNote ? (
        <View className="mt-3 rounded-2xl bg-slate-50 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Ghi chú</Text>
          <Text className="mt-1 text-sm font-semibold leading-5 text-slate-700">{item.raw.note ?? item.raw.guestNote}</Text>
        </View>
      ) : null}

      <TouchableOpacity className="mt-3 items-center rounded-2xl bg-slate-100 px-4 py-3" onPress={() => setExpanded(value => !value)}>
        <Text className="text-sm font-black text-slate-700">{expanded ? 'Thu gọn thông tin' : 'Mở rộng thông tin'}</Text>
      </TouchableOpacity>

      {expanded ? <ExpandedInfo item={item} /> : null}

      <TouchableOpacity className="mt-3 items-center rounded-2xl bg-violet-100 px-4 py-3" onPress={() => onOpenDetail(item)}>
        <Text className="text-sm font-black text-violet-700">Mở màn chi tiết</Text>
      </TouchableOpacity>

      {awaitingTableConfirmation ? (
        <View className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <Text className="text-sm font-bold leading-5 text-amber-900">
            Bàn chưa được mở: khách vừa quét QR và gọi món. Kiểm tra khách đang ngồi tại bàn rồi xác nhận; nếu không đúng thì mở chi tiết và chọn huỷ.
          </Text>
          <TouchableOpacity disabled={updating} className="mt-3 items-center rounded-2xl bg-amber-600 px-4 py-3" onPress={confirmFoodOrder}>
            <Text className="font-black text-white">{updating ? 'Đang xác nhận...' : 'Xác nhận order'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!mine && item.statusGroup !== 'ended' && !awaitingTableConfirmation ? (
        <TouchableOpacity disabled={updating} className="mt-4 items-center rounded-2xl bg-slate-950 px-4 py-3" onPress={takeWork}>
          <Text className="font-black text-white">{updating ? 'Đang nhận...' : 'Nhận việc'}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function ExpandedInfo({ item }: { item: InboxItem }) {
  const raw = item.raw ?? {};
  const playbook = raw.service?.metadata?.playbook;
  const lines = Array.isArray(raw.items) ? raw.items : Array.isArray(raw.lines) ? raw.lines : [];
  return (
    <View className="mt-3 gap-3">
      {item.type === 'transport_request' ? <TransportDetail raw={raw} /> : null}
      {item.type === 'maintenance_ticket' ? <MaintenanceDetail raw={raw} /> : null}
      {item.type === 'lost_found_case' ? <LostFoundDetail raw={raw} item={item} /> : null}

      <View className="rounded-2xl bg-slate-50 p-3">
        <Text className="text-xs font-bold uppercase text-slate-400">Thông tin thêm</Text>
        <InfoRow label="Session" value={item.sessionId || raw.sessionId || raw.metadata?.sessionId || '—'} />
        <InfoRow label="API/Tablet" value={item.sourceApiKeyLabel || raw.metadata?.sourceApiKeyLabel || '—'} />
        <InfoRow label="Cập nhật" value={formatDateTime(item.updatedAt)} />
      </View>

      {lines.length ? (
        <View className="rounded-2xl bg-slate-50 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Nội dung đã đặt</Text>
          {lines.slice(0, 8).map((line: any, index: number) => (
            <Text key={`${line.id ?? index}`} className="mt-2 text-sm font-semibold text-slate-700">
              • {lineName(line)} x{line.quantity ?? 1}
            </Text>
          ))}
        </View>
      ) : null}

      {playbook ? (
        <View className="rounded-2xl bg-violet-50 p-3">
          <Text className="text-xs font-bold uppercase text-violet-500">Playbook xử lý</Text>
          {playbook.summary ? <Text className="mt-2 text-sm font-semibold leading-5 text-slate-700">{playbook.summary}</Text> : null}
          {Array.isArray(playbook.checklist) ? playbook.checklist.slice(0, 6).map((step: any, index: number) => (
            <Text key={`${step.key ?? index}`} className="mt-2 text-sm font-semibold text-slate-700">
              {index + 1}. {step.label || step.text || step.key}
            </Text>
          )) : null}
          {Array.isArray(playbook.warnings) && playbook.warnings.length ? (
            <Text className="mt-2 text-sm font-bold text-rose-600">Lưu ý: {playbook.warnings.join(' · ')}</Text>
          ) : null}
          {playbook.completionNoteTemplate ? (
            <Text className="mt-2 text-xs font-bold text-violet-700">Mẫu note: {playbook.completionNoteTemplate}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function TransportDetail({ raw }: { raw: Record<string, any> }) {
  return (
    <View className="gap-2 rounded-2xl bg-sky-50 p-3">
      <View className="flex-row flex-wrap gap-2">
        <Badge label={transportTypeLabel(raw.requestType)} tone="blue" />
        {raw.paymentStatus ? <Badge label={`Thanh toán: ${raw.paymentStatus}`} tone={raw.paymentStatus === 'paid' ? 'emerald' : 'slate'} /> : null}
        {raw.partnerName ? <Badge label={`Nhà xe: ${raw.partnerName}`} tone="slate" /> : null}
      </View>
      <InfoRow label="Khách" value={[raw.guestName, raw.guestPhone, raw.contactMethod].filter(Boolean).join(' · ') || '—'} />
      <InfoRow label="Phòng" value={raw.roomNumber || '—'} />
      <InfoRow label="Điểm đón" value={raw.pickupLocation || '—'} />
      <InfoRow label="Điểm trả" value={raw.dropoffLocation || '—'} />
      <InfoRow label="Giờ đón" value={formatDateTime(raw.pickupTime)} />
      <InfoRow label="Chuyến bay" value={[raw.flightNumber, raw.flightTime ? formatDateTime(raw.flightTime) : ''].filter(Boolean).join(' · ') || '—'} />
      <InfoRow label="Khách / hành lý" value={`${raw.passengerCount ?? 1} / ${raw.luggageCount ?? 0}`} />
      <InfoRow label="Xe yêu cầu" value={[raw.vehiclePreference, raw.vehiclePlate].filter(Boolean).join(' · ') || '—'} />
      <InfoRow label="Giá/chi phí" value={raw.guestPrice ? formatMoney(raw.guestPrice, raw.currency) : '—'} />
      <InfoRow label="Tài xế" value={[raw.driverName, raw.driverPhone].filter(Boolean).join(' · ') || '—'} />
      {raw.internalNote || raw.note ? (
        <View className="rounded-2xl bg-white/80 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Ghi chú điều phối</Text>
          <Text className="mt-1 text-sm font-semibold leading-5 text-slate-700">{raw.internalNote || raw.note}</Text>
        </View>
      ) : null}
    </View>
  );
}

function MaintenanceDetail({ raw }: { raw: Record<string, any> }) {
  const location = raw.locationType === 'room' && raw.roomNumber ? `Phòng ${raw.roomNumber}` : raw.area || raw.locationText || raw.locationType || '—';
  const attachments = Array.isArray(raw.attachments) ? raw.attachments : [];
  const materials = Array.isArray(raw.materials) ? raw.materials : [];
  const events = Array.isArray(raw.events) ? raw.events : [];
  return (
    <View className="gap-2 rounded-2xl bg-amber-50 p-3">
      <View className="flex-row flex-wrap gap-2">
        <Badge label="Phiếu bảo trì" tone="slate" />
        {raw.severity ? <Badge label={severityLabel(raw.severity)} tone={raw.severity === 'urgent' || raw.severity === 'high' ? 'violet' : 'slate'} /> : null}
        {raw.approvalStatus ? <Badge label={`Duyệt: ${raw.approvalStatus}`} tone={raw.approvalStatus === 'approved' ? 'emerald' : 'slate'} /> : null}
      </View>
      <InfoRow label="Mã phiếu" value={raw.ticketCode || raw.code || '—'} />
      <InfoRow label="Vị trí" value={location} />
      <InfoRow label="Thiết bị" value={raw.assetCode || '—'} />
      <InfoRow label="Người báo" value={[raw.reporterName, raw.reporterPhone].filter(Boolean).join(' · ') || '—'} />
      <InfoRow label="Hạn phản hồi" value={raw.respondedAt ? 'Đã phản hồi' : formatDateTime(raw.responseDueAt)} />
      <InfoRow label="Hạn hoàn thành" value={isTerminalMaintenance(raw.status) ? 'Đã kết thúc' : formatDateTime(raw.completionDueAt)} />
      {raw.description ? (
        <View className="rounded-2xl bg-white/80 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Mô tả lỗi</Text>
          <Text className="mt-1 text-sm font-semibold leading-5 text-slate-700">{raw.description}</Text>
        </View>
      ) : null}
      {raw.metadata?.lastWorkNote ? (
        <View className="rounded-2xl bg-white/80 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Worklog gần nhất</Text>
          <Text className="mt-1 text-sm font-semibold leading-5 text-slate-700">{raw.metadata.lastWorkNote}</Text>
        </View>
      ) : null}
      {materials.length ? (
        <View className="rounded-2xl bg-white/80 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Vật tư</Text>
          {materials.slice(0, 5).map((material: any, index: number) => (
            <Text key={`${material.name ?? 'material'}-${index}`} className="mt-2 text-sm font-semibold text-slate-700">
              • {material.name || 'Vật tư'} {material.quantity ? `x${material.quantity}` : ''} {material.cost ? `· ${formatMoney(material.cost, raw.currency)}` : ''}
            </Text>
          ))}
        </View>
      ) : null}
      <MediaSummary items={attachments} label="Ảnh lỗi ban đầu" />
      {events.length ? <TimelineSummary events={events} /> : null}
    </View>
  );
}

function LostFoundDetail({ raw, item }: { raw: Record<string, any>; item: InboxItem }) {
  const tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
  const attachments = Array.isArray(raw.attachments) ? raw.attachments : [];
  const location = raw.locationType === 'room' && raw.roomNumber ? `Phòng ${raw.roomNumber}` : raw.locationText || raw.area || raw.locationType || '—';
  return (
    <View className="gap-2 rounded-2xl bg-indigo-50 p-3">
      <View className="flex-row flex-wrap gap-2">
        <Badge label={raw.type === 'found_item' ? 'Đồ tìm thấy' : 'Khách báo mất'} tone="violet" />
        {raw.itemCategory ? <Badge label={raw.itemCategory} tone="slate" /> : null}
        {tasks.length ? <Badge label={`Task mở: ${tasks.filter((task: any) => !['done', 'cancelled'].includes(task.status)).length}/${tasks.length}`} tone="blue" /> : null}
      </View>
      <InfoRow label="Đồ vật" value={raw.itemName || item.title || '—'} />
      <InfoRow label="Khách" value={[raw.guestName, raw.guestPhone, raw.guestEmail].filter(Boolean).join(' · ') || '—'} />
      <InfoRow label="Vị trí" value={location} />
      <InfoRow label="Bộ phận" value={raw.assignedDepartmentKey || item.department || '—'} />
      {raw.description ? (
        <View className="rounded-2xl bg-white/80 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Mô tả</Text>
          <Text className="mt-1 text-sm font-semibold leading-5 text-slate-700">{raw.description}</Text>
        </View>
      ) : null}
      {tasks.length ? (
        <View className="rounded-2xl bg-white/80 p-3">
          <Text className="text-xs font-bold uppercase text-slate-400">Task liên quan</Text>
          {tasks.slice(0, 5).map((task: any, index: number) => (
            <Text key={`${task.id ?? index}`} className="mt-2 text-sm font-semibold text-slate-700">
              • {task.title || task.type || 'Task'} · {statusLabel(task.status || 'open')}
            </Text>
          ))}
        </View>
      ) : null}
      <MediaSummary items={attachments} label="Ảnh hồ sơ" />
    </View>
  );
}

function localizedValue(value?: string | Record<string, string>) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.vi ?? value.en ?? Object.values(value).find(Boolean) ?? '';
}

function lostFoundStorageStatusLabel(value?: string) {
  if (value === 'stored') return 'Đang lưu kho';
  if (value === 'released') return 'Đã xuất kho';
  if (value === 'disposed') return 'Đã xử lý bỏ';
  return 'Chưa lưu kho';
}

function TimelineSummary({ events }: { events: any[] }) {
  return (
    <View className="rounded-2xl bg-white/80 p-3">
      <Text className="text-xs font-bold uppercase text-slate-400">Timeline gần đây</Text>
      {events.slice(0, 5).map((event, index) => (
        <Text key={`${event.id ?? index}`} className="mt-2 text-sm font-semibold leading-5 text-slate-700">
          • {formatDateTime(event.createdAt)} · {event.eventType || event.toStatus || 'event'}{event.note ? ` · ${event.note}` : ''}
        </Text>
      ))}
    </View>
  );
}

function MediaSummary({ items, label }: { items: any[]; label: string }) {
  const rows = items.filter(item => item?.url);
  if (!rows.length) return null;
  return (
    <View className="rounded-2xl bg-white/80 p-3">
      <Text className="text-xs font-bold uppercase text-slate-400">{label}</Text>
      <Text className="mt-1 text-sm font-semibold text-slate-700">{rows.length} ảnh/video đính kèm. Bản mobile chi tiết ảnh sẽ mở ở bước sau.</Text>
    </View>
  );
}

function MediaGrid({ items, title }: { items: Array<Record<string, any>>; title: string }) {
  const rows = items.filter(item => item?.url || item?.secure_url);
  if (!rows.length) return null;
  return (
    <View className="mt-4 rounded-3xl bg-white p-4">
      <Text className="text-lg font-black text-slate-950">{title}</Text>
      <View className="mt-3 flex-row flex-wrap gap-2">
        {rows.map((item, index) => {
          const url = item.url || item.secure_url;
          return (
            <View key={`${url}-${index}`} className="h-24 w-24 overflow-hidden rounded-2xl bg-slate-100">
              <Image source={{ uri: url }} className="h-full w-full" resizeMode="cover" />
            </View>
          );
        })}
      </View>
    </View>
  );
}

function nextStatusOptions(item: InboxItem) {
  const maps: Record<string, string[]> = {
    service_submission: ['submitted', 'processing', 'completed', 'cancelled'],
    // `draft`: order đầu của bàn chưa mở (T2), chỉ hiện khi order đang ở trạng thái này.
    food_order: [...(item.status === 'draft' ? ['draft'] : []), 'submitted', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled'],
    // Giặt là: chỉ đi tiến (được nhảy bước), huỷ khi chưa kết thúc.
    laundry_order: forwardOnly(item.status, ['submitted', 'accepted', 'inspected', 'processing', 'ready', 'delivered', 'completed']),
    transport_request: [
      'submitted',
      'searching_partner',
      'quoted',
      'guest_confirmed',
      'partner_confirmed',
      'scheduled',
      'in_progress',
      'completed',
      'cancelled',
    ],
    maintenance_ticket: [
      'submitted',
      'inspection_started',
      'approval_required',
      'approved',
      'repair_started',
      'verification_required',
      'verified',
      'completed',
      'cancelled',
    ],
    lost_found_case: ['reported', 'searching', 'not_found', 'found', 'matched', 'returned', 'archived', 'cancelled'],
  };
  return [item.status, ...(maps[item.type] ?? [item.status])].filter((value, index, rows) => value && rows.indexOf(value) === index);
}

function forwardOnly(current: string, sequence: string[]) {
  if (['completed', 'cancelled'].includes(current)) return [current];
  const index = sequence.indexOf(current);
  return [...(index < 0 ? sequence : sequence.slice(index)), 'cancelled'];
}

function FilterChip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity className={`flex-1 items-center rounded-2xl px-3 py-3 ${active ? 'bg-violet-600' : 'bg-slate-100'}`} onPress={onPress}>
      <Text className={`text-xs font-black ${active ? 'text-white' : 'text-slate-600'}`}>{label}</Text>
    </TouchableOpacity>
  );
}

function Badge({ label, tone }: { label: string; tone: 'violet' | 'emerald' | 'blue' | 'slate' }) {
  const bg: Record<typeof tone, string> = {
    violet: 'bg-violet-100',
    emerald: 'bg-emerald-100',
    blue: 'bg-blue-100',
    slate: 'bg-slate-100',
  };
  const text: Record<typeof tone, string> = {
    violet: 'text-violet-700',
    emerald: 'text-emerald-700',
    blue: 'text-blue-700',
    slate: 'text-slate-600',
  };
  return (
    <View className={`rounded-full px-2.5 py-1 ${bg[tone]}`}>
      <Text className={`text-[11px] font-black ${text[tone]}`}>{label}</Text>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-center justify-between rounded-2xl bg-slate-50 px-3 py-2">
      <Text className="text-xs font-bold text-slate-400">{label}</Text>
      <Text className="max-w-[65%] text-right text-xs font-bold text-slate-700">{value}</Text>
    </View>
  );
}

function actorName(actor: Actor | null) {
  return actor?.displayName || actor?.username || actor?.email || 'Nhân viên';
}

function initials(actor: Actor | null) {
  return actorName(actor).trim().slice(0, 1).toUpperCase() || 'S';
}

function isMine(item: InboxItem, actor: Actor | null) {
  const assignedUserId = item.raw?.assignedUserId || item.raw?.metadata?.assignedUserId;
  return Boolean(actor?.userId && assignedUserId === actor.userId);
}

function availabilityLabel(status: string) {
  const labels: Record<string, string> = {
    upcoming_on: 'Sắp vào ca',
    idle: 'Đang rỗi',
    available: 'Đang nhận việc',
    busy: 'Bận',
    off_soon: 'Sắp nghỉ',
    offwork: 'Offwork',
  };
  return labels[status] ?? status;
}

function attendanceStatusLabel(status: string) {
  const labels: Record<string, string> = {
    valid: 'Hợp lệ',
    rejected: 'Bị từ chối',
    pending_review: 'Cần xem xét',
    manual: 'Thủ công',
  };
  return labels[status] ?? status;
}

function priorityLabel(priority: string) {
  const labels: Record<string, string> = {
    urgent: 'Khẩn cấp',
    high: 'Cao',
    normal: 'Bình thường',
    low: 'Thấp',
  };
  return labels[priority] ?? priority;
}

function lineName(line: any) {
  return line.itemSnapshot?.name?.vi ?? line.itemSnapshot?.name?.en ?? line.itemName ?? line.name ?? line.title ?? line.itemId ?? 'Mục';
}

function transportTypeLabel(value?: string) {
  const labels: Record<string, string> = {
    airport_pickup: 'Đón sân bay',
    airport_dropoff: 'Tiễn sân bay',
    point_to_point: 'Điểm đến',
    hourly: 'Thuê theo giờ',
    daily: 'Thuê theo ngày',
    transport: 'Đặt xe',
  };
  return labels[value || 'transport'] ?? value ?? 'Đặt xe';
}

function severityLabel(value: string) {
  const labels: Record<string, string> = {
    low: 'Nhẹ',
    normal: 'Bình thường',
    medium: 'Trung bình',
    high: 'Cao',
    urgent: 'Khẩn cấp',
  };
  return labels[value] ?? value;
}

function isTerminalMaintenance(status?: string) {
  return ['completed', 'cancelled', 'duplicate'].includes(status || '');
}

function formatMoney(value?: string | number, currency = 'VND') {
  const number = Number(value);
  if (!Number.isFinite(number)) return value ? String(value) : '—';
  try {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(number);
  } catch {
    return `${new Intl.NumberFormat('vi-VN').format(number)} ${currency}`;
  }
}

function slaClass(state?: string) {
  if (state === 'overdue') return 'min-w-16 rounded-2xl bg-rose-100 px-3 py-2';
  if (state === 'warning') return 'min-w-16 rounded-2xl bg-amber-100 px-3 py-2';
  return 'min-w-16 rounded-2xl bg-emerald-100 px-3 py-2';
}
