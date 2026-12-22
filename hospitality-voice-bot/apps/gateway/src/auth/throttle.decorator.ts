import { Throttle, SkipThrottle } from '@nestjs/throttler';

/**
 * Chat endpoint: 30 req / phút
 * Phù hợp cho 1 tablet đang chat liên tục
 */
export const ChatThrottle = () => Throttle({ default: { ttl: 60_000, limit: 30 } });

/**
 * Ingest endpoint: 10 req / phút
 * Upload tài liệu không cần nhanh
 */
export const IngestThrottle = () => Throttle({ default: { ttl: 60_000, limit: 10 } });

/**
 * Mở phiên từ QR bàn (endpoint công khai): 20 req / phút mỗi IP
 */
export const TableQrThrottle = () => Throttle({ default: { ttl: 60_000, limit: 20 } });

/**
 * Health/public endpoints: bỏ qua rate limit
 */
export const NoThrottle = () => SkipThrottle();

export { SkipThrottle };
