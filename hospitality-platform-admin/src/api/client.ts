import axios from 'axios';
import Cookies from 'js-cookie';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(config => {
  const token = Cookies.get('platform_access_token') || Cookies.get('admin_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  response => response,
  error => {
    if (error?.response?.status === 401 && typeof window !== 'undefined' && window.location.pathname !== '/login') {
      Cookies.remove('platform_access_token');
      Cookies.remove('platform_refresh_token');
      Cookies.remove('admin_token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  },
);

export const authApi = {
  login: (data: { identifier: string; password: string }) => api.post('/v1/auth/login', data),
  legacyLogin: (data: { username: string; password: string }) => api.post('/v1/admin/login', data),
  me: () => api.get('/v1/auth/me'),
};

export const platformApi = {
  hotels: () => api.get('/v1/platform/hotels'),
  createHotel: (data: any) => api.post('/v1/platform/hotels', data),
  updateHotel: (slug: string, data: any) => api.put(`/v1/platform/hotels/${slug}`, data),
  deleteHotel: (slug: string) => api.delete(`/v1/platform/hotels/${slug}`),
  users: () => api.get('/v1/platform/users'),
  createUser: (data: any) => api.post('/v1/platform/users', data),
  updateUser: (userId: string, data: any) => api.patch(`/v1/platform/users/${userId}`, data),
  createUserMembership: (userId: string, data: any) => api.post(`/v1/platform/users/${userId}/memberships`, data),
  updateUserMembership: (userId: string, hotelId: string, data: any) => api.patch(`/v1/platform/users/${userId}/memberships/${hotelId}`, data),
  disableUserMembership: (userId: string, hotelId: string) => api.delete(`/v1/platform/users/${userId}/memberships/${hotelId}`),
  permissions: () => api.get('/v1/platform/permissions'),
  roles: () => api.get('/v1/platform/roles'),
  createRole: (data: any) => api.post('/v1/platform/roles', data),
  updateRole: (id: string, data: any) => api.patch(`/v1/platform/roles/${id}`, data),
  deleteRole: (id: string) => api.delete(`/v1/platform/roles/${id}`),
  hotelUsers: (slug: string) => api.get(`/v1/admin/hotels/${slug}/users`),
  createHotelUser: (slug: string, data: any) => api.post(`/v1/admin/hotels/${slug}/users`, data),
  updateHotelUser: (slug: string, userId: string, data: any) => api.patch(`/v1/admin/hotels/${slug}/users/${userId}`, data),
  disableHotelUser: (slug: string, userId: string) => api.delete(`/v1/admin/hotels/${slug}/users/${userId}`),
  departments: () => api.get('/v1/platform/department-catalogs'),
  createDepartment: (data: any) => api.post('/v1/platform/department-catalogs', data),
  updateDepartment: (id: string, data: any) => api.put(`/v1/platform/department-catalogs/${id}`, data),
  deleteDepartment: (id: string) => api.delete(`/v1/platform/department-catalogs/${id}`),
  statuses: () => api.get('/v1/platform/status-catalogs'),
  createStatus: (data: any) => api.post('/v1/platform/status-catalogs', data),
  updateStatus: (id: string, data: any) => api.put(`/v1/platform/status-catalogs/${id}`, data),
  deleteStatus: (id: string) => api.delete(`/v1/platform/status-catalogs/${id}`),
  miniApps: () => api.get('/v1/platform/mini-app-catalogs'),
  createMiniApp: (data: any) => api.post('/v1/platform/mini-app-catalogs', data),
  updateMiniApp: (id: string, data: any) => api.put(`/v1/platform/mini-app-catalogs/${id}`, data),
  deleteMiniApp: (id: string) => api.delete(`/v1/platform/mini-app-catalogs/${id}`),
};
