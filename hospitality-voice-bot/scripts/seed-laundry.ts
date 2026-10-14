import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource, Repository } from 'typeorm';
import { Hotel } from '@app/hotel';
import { LaundryCategory, LaundryItem, LaundryPrice, LaundryServiceType } from '@app/laundry';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

type LocaleText = Record<'vi' | 'en' | 'zh' | 'ja' | 'ko', string>;

function text(vi: string, en: string, zh: string, ja: string, ko: string): LocaleText {
  return { vi, en, zh, ja, ko };
}

const categories = [
  {
    key: 'clothes',
    name: text('Quần áo thường', 'Daily clothes', '日常衣物', '日常衣類', '일상 의류'),
    description: text('Áo, quần và đồ mặc hằng ngày.', 'Shirts, pants and daily wear.', '衬衫、裤子和日常衣物。', 'シャツ、ズボン、日常衣類。', '셔츠, 바지 및 일상 의류.'),
    priority: 10,
  },
  {
    key: 'delicate',
    name: text('Đồ cần chăm sóc', 'Delicate items', '精细衣物', 'デリケート衣類', '섬세 의류'),
    description: text('Đồ vest, váy, áo dài hoặc đồ cần xử lý nhẹ.', 'Suits, dresses and items needing gentle care.', '西装、连衣裙和需轻柔处理的衣物。', 'スーツ、ワンピースなど丁寧な扱いが必要な衣類。', '정장, 원피스 등 섬세한 관리가 필요한 의류.'),
    priority: 20,
  },
  {
    key: 'linen',
    name: text('Đồ vải lớn', 'Large linen', '大件布草', '大型リネン', '대형 린넨'),
    description: text('Khăn, ga, chăn mỏng và đồ vải lớn.', 'Towels, sheets, light blankets and large linen.', '毛巾、床单、薄毯和大件布草。', 'タオル、シーツ、薄手毛布、大型リネン。', '수건, 시트, 얇은 담요 및 대형 린넨.'),
    priority: 30,
  },
];

const items = [
  { sku: 'shirt', categoryKey: 'clothes', name: text('Áo sơ mi', 'Shirt', '衬衫', 'シャツ', '셔츠'), tags: ['daily'] },
  { sku: 'tshirt', categoryKey: 'clothes', name: text('Áo thun', 'T-shirt', 'T恤', 'Tシャツ', '티셔츠'), tags: ['daily'] },
  { sku: 'trousers', categoryKey: 'clothes', name: text('Quần dài', 'Trousers', '长裤', 'ズボン', '긴바지'), tags: ['daily'] },
  { sku: 'dress', categoryKey: 'delicate', name: text('Váy/đầm', 'Dress', '连衣裙', 'ワンピース', '원피스'), tags: ['delicate'] },
  { sku: 'suit', categoryKey: 'delicate', name: text('Bộ vest', 'Suit', '西装套装', 'スーツ', '정장'), tags: ['delicate', 'dry_clean'] },
  { sku: 'ao_dai', categoryKey: 'delicate', name: text('Áo dài', 'Ao dai', '奥黛', 'アオザイ', '아오자이'), tags: ['delicate'] },
  { sku: 'towel', categoryKey: 'linen', name: text('Khăn tắm', 'Bath towel', '浴巾', 'バスタオル', '목욕 수건'), tags: ['linen'] },
  { sku: 'bedsheet', categoryKey: 'linen', name: text('Ga giường', 'Bedsheet', '床单', 'ベッドシーツ', '침대 시트'), tags: ['linen'] },
];

const priceTemplates: Record<string, Partial<Record<LaundryServiceType, number>>> = {
  shirt: { wash: 30000, wash_iron: 45000, iron: 20000, express: 60000 },
  tshirt: { wash: 25000, wash_iron: 35000, iron: 15000, express: 50000 },
  trousers: { wash: 35000, wash_iron: 50000, iron: 25000, express: 70000 },
  dress: { wash: 60000, wash_iron: 80000, dry_clean: 90000, express: 120000 },
  suit: { dry_clean: 150000, iron: 60000, express: 200000 },
  ao_dai: { wash: 80000, wash_iron: 110000, dry_clean: 130000, express: 160000 },
  towel: { wash: 30000, express: 50000 },
  bedsheet: { wash: 70000, express: 100000 },
};

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [Hotel, LaundryCategory, LaundryItem, LaundryPrice],
  synchronize: false,
});

async function upsertCategory(repo: Repository<LaundryCategory>, hotelId: string, template: (typeof categories)[number]) {
  const existing = await repo.findOne({ where: { hotelId, key: template.key } });
  const payload = {
    hotelId,
    key: template.key,
    name: template.name,
    description: template.description,
    priority: template.priority,
    enabled: true,
    metadata: { seededBy: 'seed-laundry' },
  };
  return repo.save(existing ? { ...existing, ...payload } : repo.create(payload));
}

async function upsertItem(
  repo: Repository<LaundryItem>,
  hotelId: string,
  categoryIdByKey: Map<string, string>,
  template: (typeof items)[number],
) {
  const existing = await repo.findOne({ where: { hotelId, sku: template.sku } });
  const payload = {
    hotelId,
    sku: template.sku,
    categoryId: categoryIdByKey.get(template.categoryKey),
    name: template.name,
    tags: template.tags,
    enabled: true,
    available: true,
    metadata: { seededBy: 'seed-laundry' },
  };
  return repo.save(existing ? { ...existing, ...payload } : repo.create(payload));
}

async function upsertPrice(
  repo: Repository<LaundryPrice>,
  hotelId: string,
  itemId: string,
  serviceType: LaundryServiceType,
  price: number,
) {
  const existingPrices = await repo.find({ where: { hotelId, itemId, serviceType } });
  const [existing, ...duplicates] = existingPrices;
  if (duplicates.length) {
    await repo.delete(duplicates.map(item => item.id));
  }
  const payload = {
    hotelId,
    itemId,
    serviceType,
    price: price.toFixed(2),
    currency: 'VND',
    expressAvailable: serviceType !== 'express',
    expressPrice: serviceType !== 'express' ? Math.round(price * 1.5).toFixed(2) : undefined,
    enabled: true,
    metadata: { seededBy: 'seed-laundry' },
  };
  return repo.save(existing ? { ...existing, ...payload } : repo.create(payload));
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }

  await dataSource.initialize();

  try {
    const hotelRepo = dataSource.getRepository(Hotel);
    const categoryRepo = dataSource.getRepository(LaundryCategory);
    const itemRepo = dataSource.getRepository(LaundryItem);
    const priceRepo = dataSource.getRepository(LaundryPrice);

    const hotels = await hotelRepo.find({ where: { isActive: true }, order: { createdAt: 'ASC' } });
    if (!hotels.length) {
      throw new Error('No active hotels found. Please create hotels before seeding laundry.');
    }

    let categoryCount = 0;
    let itemCount = 0;
    let priceCount = 0;

    for (const hotel of hotels) {
      const categoryIdByKey = new Map<string, string>();
      for (const category of categories) {
        const saved = await upsertCategory(categoryRepo, hotel.slug, category);
        categoryIdByKey.set(category.key, saved.id);
        categoryCount += 1;
      }

      const itemIdBySku = new Map<string, string>();
      for (const item of items) {
        const saved = await upsertItem(itemRepo, hotel.slug, categoryIdByKey, item);
        itemIdBySku.set(item.sku, saved.id);
        itemCount += 1;
      }

      for (const [sku, prices] of Object.entries(priceTemplates)) {
        const itemId = itemIdBySku.get(sku);
        if (!itemId) continue;
        for (const [serviceType, price] of Object.entries(prices)) {
          await upsertPrice(priceRepo, hotel.slug, itemId, serviceType as LaundryServiceType, Number(price));
          priceCount += 1;
        }
      }
    }

    console.log(`Seeded laundry for ${hotels.length} hotels`);
    console.log(`Categories upserted: ${categoryCount}`);
    console.log(`Items upserted: ${itemCount}`);
    console.log(`Prices upserted: ${priceCount}`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
