import { BadRequestException } from '@nestjs/common';
import axios from 'axios';
import * as crypto from 'crypto';
import FormData from 'form-data';

export type CloudinaryUploadKind = 'laundry';

const FOLDERS: Record<CloudinaryUploadKind, () => string> = {
  laundry: () => process.env.CLOUDINARY_LAUNDRY_FOLDER || process.env.CLOUDINARY_FOLDER || 'hospitality/laundry',
};

const MAX_BYTES = 10 * 1024 * 1024;

function signature(params: Record<string, string | number | undefined>, apiSecret: string) {
  const payload = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== '')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return crypto.createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
}

function publicId(hotelId: string) {
  const safe = hotelId.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
  const timestamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
  return `${safe}_${timestamp}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Upload ảnh/video lên Cloudinary (ký bằng API secret trong env), cùng cách maintenance/lost-found đang làm.
 * Chỉ nhận ảnh hoặc video, tối đa 10 MB.
 */
export async function uploadToCloudinary(file: Express.Multer.File | undefined, options: { hotelId: string; kind: CloudinaryUploadKind }) {
  if (!file) throw new BadRequestException('Missing file');
  const isVideo = file.mimetype?.startsWith('video/');
  if (!isVideo && !file.mimetype?.startsWith('image/')) throw new BadRequestException('MEDIA_TYPE_NOT_ALLOWED');
  if (file.size > MAX_BYTES) throw new BadRequestException('MEDIA_TOO_LARGE');
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new BadRequestException('Missing Cloudinary env: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET');
  }
  const kind = isVideo ? 'video' : 'image';
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = FOLDERS[options.kind]();
  const id = publicId(options.hotelId);
  const form = new FormData();
  form.append('file', file.buffer, { filename: file.originalname, contentType: file.mimetype });
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', id);
  form.append('signature', signature({ folder, public_id: id, timestamp }, apiSecret));
  const res = await axios.post(`https://api.cloudinary.com/v1_1/${cloudName}/${kind}/upload`, form, { headers: form.getHeaders() });
  return {
    type: kind as 'image' | 'video',
    url: res.data.secure_url as string,
    publicId: res.data.public_id as string,
    resourceType: res.data.resource_type,
    format: res.data.format,
    bytes: res.data.bytes,
    originalName: file.originalname,
  };
}
