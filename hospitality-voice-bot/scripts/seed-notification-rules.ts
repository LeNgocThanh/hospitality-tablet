import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { Hotel } from '@app/hotel';
import { NotificationRule } from '../apps/gateway/src/notifications/entities/notification-rule.entity';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

const templates = [
  {
    seedKey: 'service-submitted-to-service-department',
    name: 'Service mới → bộ phận phụ trách',
    priority: 10,
    conditions: { eventType: 'service.submitted', sourceType: 'service_submission' },
    targets: [{ type: 'department', departmentKey: 'all' }],
    template: {
      title: 'Yêu cầu dịch vụ mới',
      body: 'Có yêu cầu dịch vụ mới từ khách. Trạng thái: {{status}}.',
    },
  },
  {
    seedKey: 'service-cancelled-to-service-department',
    name: 'Service bị hủy → bộ phận phụ trách',
    priority: 20,
    conditions: { eventType: 'service.cancelled', sourceType: 'service_submission' },
    targets: [{ type: 'department', departmentKey: 'all' }],
    template: {
      title: 'Khách đã hủy yêu cầu dịch vụ',
      body: 'Một yêu cầu dịch vụ đã bị hủy. Trạng thái: {{status}}.',
    },
  },
  {
    seedKey: 'food-order-submitted-to-restaurant',
    name: 'Order món mới → nhà hàng',
    priority: 10,
    conditions: { eventType: 'food_order.submitted', sourceType: 'food_order' },
    targets: [{ type: 'department', departmentKey: 'restaurant' }],
    template: {
      title: 'Order món mới',
      body: 'Có order món mới cần nhà hàng xử lý. Trạng thái: {{status}}.',
    },
  },
  {
    seedKey: 'food-order-paid-to-restaurant',
    name: 'Order đã thanh toán → nhà hàng',
    priority: 30,
    conditions: { eventType: 'food_order.payment.paid', sourceType: 'food_order', paymentStatus: 'paid' },
    targets: [{ type: 'department', departmentKey: 'restaurant' }],
    template: {
      title: 'Order đã thanh toán',
      body: 'Một order đã được ghi nhận thanh toán. Thanh toán: {{paymentStatus}}.',
    },
  },
];

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [Hotel, NotificationRule],
  synchronize: false,
});

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

  await dataSource.initialize();

  try {
    const hotelRepo = dataSource.getRepository(Hotel);
    const ruleRepo = dataSource.getRepository(NotificationRule);
    const hotels = await hotelRepo.find({ where: { isActive: true }, order: { createdAt: 'ASC' } });
    if (!hotels.length) throw new Error('No active hotels found');

    let created = 0;
    let updated = 0;

    for (const hotel of hotels) {
      const existingRules = await ruleRepo.find({ where: { hotelId: hotel.slug } });
      for (const template of templates) {
        const existing = existingRules.find(rule => rule.metadata?.seedKey === template.seedKey);
        const payload = {
          hotelId: hotel.slug,
          name: template.name,
          enabled: true,
          priority: template.priority,
          conditions: template.conditions,
          targets: template.targets,
          channels: ['app'],
          template: template.template,
          metadata: {
            seedKey: template.seedKey,
            seededBy: 'seed-notification-rules',
          },
        };
        if (existing) {
          await ruleRepo.save({ ...existing, ...payload });
          updated += 1;
        } else {
          await ruleRepo.save(ruleRepo.create(payload));
          created += 1;
        }
      }
    }

    console.log(`Seeded notification rules for ${hotels.length} hotels`);
    console.log(`Created: ${created}`);
    console.log(`Updated: ${updated}`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
