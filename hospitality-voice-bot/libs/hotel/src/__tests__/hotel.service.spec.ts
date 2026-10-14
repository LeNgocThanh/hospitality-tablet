import { HotelService } from '../hotel.service';
import { NotFoundException, ConflictException } from '@nestjs/common';

const mockHotelRepo = {
  find:       jest.fn(),
  findOne:    jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  update:     jest.fn(),
};

const mockApiKeyRepo = {
  find:       jest.fn(),
  findOne:    jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  update:     jest.fn(),
};

const mockLiveApiRepo = {
  find:       jest.fn(),
  delete:     jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
};

const mockServiceRegistryRepo = {
  find:       jest.fn(),
  findOne:    jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  delete:     jest.fn(),
  update:     jest.fn(),
};

const mockServiceCatalogRepo = {
  count:      jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  find:       jest.fn(),
  findOne:    jest.fn(),
};

const mockStatusCatalogRepo = {
  count:      jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  find:       jest.fn(),
};

const mockDepartmentCatalogRepo = {
  count:      jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  find:       jest.fn(),
  findOne:    jest.fn(),
};

const mockMiniAppCatalogRepo = {
  count:      jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  find:       jest.fn(),
  findOne:    jest.fn(),
  delete:     jest.fn(),
};

const mockHotelDepartmentRepo = {
  count:      jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
  find:       jest.fn(),
  delete:     jest.fn(),
};

const mockServiceSubmissionRepo = {
  find:       jest.fn(),
  create:     jest.fn(),
  save:       jest.fn(),
};

const mockServiceSubmissionEventRepo = {
  create:     jest.fn(),
  save:       jest.fn(),
};

function makeHotel(overrides = {}) {
  return {
    id: 'h-id', slug: 'grand-palace', name: 'Grand Palace Hotel',
    address: 'Hà Nội', phone: '024-3822-0000', email: 'info@hotel.com',
    supportedLangs: ['vi', 'en'], isActive: true, settings: {},
    createdAt: new Date(), updatedAt: new Date(), ...overrides,
  };
}

function makeApiKey(overrides = {}) {
  return {
    id: 'k-id', key: 'vbot_test123', label: 'Tablet tầng 1',
    hotelId: 'grand-palace', isActive: true,
    lastUsedAt: null, requestCount: 0, createdAt: new Date(), ...overrides,
  };
}

describe('HotelService', () => {
  let service: HotelService;

  beforeEach(() => {
    service = new HotelService(
      mockHotelRepo as any,
      mockApiKeyRepo as any,
      mockLiveApiRepo as any,
      mockServiceRegistryRepo as any,
      mockServiceCatalogRepo as any,
      mockStatusCatalogRepo as any,
      mockDepartmentCatalogRepo as any,
      mockMiniAppCatalogRepo as any,
      mockHotelDepartmentRepo as any,
      mockServiceSubmissionRepo as any,
      mockServiceSubmissionEventRepo as any,
    );
    jest.clearAllMocks();
  });

  // ── findAll ───────────────────────────────────────────────────────────────────

  describe('findAll()', () => {
    it('chỉ lấy hotels đang active', async () => {
      mockHotelRepo.find.mockResolvedValue([makeHotel()]);
      await service.findAll();
      expect(mockHotelRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { isActive: true } }),
      );
    });

    it('sắp xếp theo tên', async () => {
      mockHotelRepo.find.mockResolvedValue([]);
      await service.findAll();
      expect(mockHotelRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ order: { name: 'ASC' } }),
      );
    });
  });

  // ── findBySlug ─────────────────────────────────────────────────────────────────

  describe('findBySlug()', () => {
    it('trả về hotel khi tìm thấy', async () => {
      mockHotelRepo.findOne.mockResolvedValue(makeHotel());
      const result = await service.findBySlug('grand-palace');
      expect(result.slug).toBe('grand-palace');
    });

    it('throw NotFoundException khi không tìm thấy', async () => {
      mockHotelRepo.findOne.mockResolvedValue(null);
      await expect(service.findBySlug('unknown')).rejects.toThrow(NotFoundException);
    });
  });

  // ── create ────────────────────────────────────────────────────────────────────

  describe('create()', () => {
    it('tạo hotel mới thành công', async () => {
      mockHotelRepo.findOne.mockResolvedValue(null); // slug chưa tồn tại
      mockHotelRepo.create.mockImplementation(d => d);
      mockHotelRepo.save.mockResolvedValue(makeHotel());

      const result = await service.create({ slug: 'grand-palace', name: 'Grand Palace' });
      expect(result.slug).toBe('grand-palace');
    });

    it('throw ConflictException khi slug đã tồn tại', async () => {
      mockHotelRepo.findOne.mockResolvedValue(makeHotel());
      await expect(service.create({ slug: 'grand-palace', name: 'Test' }))
        .rejects.toThrow(ConflictException);
    });
  });

  // ── updateSettings ────────────────────────────────────────────────────────────

  describe('updateSettings()', () => {
    it('merge settings mới với settings cũ', async () => {
      const hotel = makeHotel({ settings: { saveConversations: true, ttsSpeed: 1.0 } });
      mockHotelRepo.findOne.mockResolvedValue(hotel);
      mockHotelRepo.save.mockImplementation(h => Promise.resolve(h));

      await service.updateSettings('grand-palace', { ragScoreThreshold: 0.6 });

      const saved = mockHotelRepo.save.mock.calls[0][0];
      expect(saved.settings.saveConversations).toBe(true);   // giữ lại
      expect(saved.settings.ttsSpeed).toBe(1.0);             // giữ lại
      expect(saved.settings.ragScoreThreshold).toBe(0.6);    // thêm mới
    });

    it('throw NotFoundException khi hotel không tồn tại', async () => {
      mockHotelRepo.findOne.mockResolvedValue(null);
      await expect(service.updateSettings('unknown', {})).rejects.toThrow(NotFoundException);
    });
  });

  // ── deactivate ────────────────────────────────────────────────────────────────

  describe('deactivate()', () => {
    it('set isActive=false', async () => {
      mockHotelRepo.update.mockResolvedValue({});
      await service.deactivate('grand-palace');
      expect(mockHotelRepo.update).toHaveBeenCalledWith(
        { slug: 'grand-palace' }, { isActive: false },
      );
    });
  });

  // ── API Keys ──────────────────────────────────────────────────────────────────

  describe('createApiKey()', () => {
    it('tạo API key với prefix vbot_', async () => {
      mockHotelRepo.findOne.mockResolvedValue(makeHotel());
      mockApiKeyRepo.create.mockImplementation(d => d);
      mockApiKeyRepo.save.mockResolvedValue(makeApiKey());

      await service.createApiKey('grand-palace', 'Tablet sảnh');
      const call = mockApiKeyRepo.create.mock.calls[0][0];
      expect(call.key).toMatch(/^vbot_/);
      expect(call.label).toBe('Tablet sảnh');
      expect(call.hotelId).toBe('grand-palace');
    });

    it('key đủ dài (> 20 chars)', async () => {
      mockHotelRepo.findOne.mockResolvedValue(makeHotel());
      mockApiKeyRepo.create.mockImplementation(d => d);
      mockApiKeyRepo.save.mockResolvedValue(makeApiKey());

      await service.createApiKey('grand-palace', 'Test');
      const key = mockApiKeyRepo.create.mock.calls[0][0].key;
      expect(key.length).toBeGreaterThan(20);
    });

    it('mỗi key là unique', async () => {
      mockHotelRepo.findOne.mockResolvedValue(makeHotel());
      mockApiKeyRepo.create.mockImplementation(d => d);
      mockApiKeyRepo.save.mockResolvedValue(makeApiKey());

      await service.createApiKey('grand-palace', 'Tablet 1');
      const key1 = mockApiKeyRepo.create.mock.calls[0][0].key;

      jest.clearAllMocks();
      mockHotelRepo.findOne.mockResolvedValue(makeHotel());
      mockApiKeyRepo.create.mockImplementation(d => d);
      mockApiKeyRepo.save.mockResolvedValue(makeApiKey());

      await service.createApiKey('grand-palace', 'Tablet 2');
      const key2 = mockApiKeyRepo.create.mock.calls[0][0].key;

      expect(key1).not.toBe(key2);
    });
  });

  describe('listApiKeys()', () => {
    it('lọc theo hotelSlug', async () => {
      mockApiKeyRepo.find.mockResolvedValue([makeApiKey()]);
      await service.listApiKeys('grand-palace');
      expect(mockApiKeyRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ where: { hotelId: 'grand-palace' } }),
      );
    });
  });

  describe('revokeApiKey()', () => {
    it('set isActive=false', async () => {
      mockApiKeyRepo.update.mockResolvedValue({});
      await service.revokeApiKey('k-id');
      expect(mockApiKeyRepo.update).toHaveBeenCalledWith('k-id', { isActive: false });
    });
  });

  describe('validateApiKey()', () => {
    it('trả về hotelId khi key hợp lệ', async () => {
      mockApiKeyRepo.findOne.mockResolvedValue(makeApiKey());
      const result = await service.validateApiKey('vbot_test123');
      expect(result).toMatchObject({ hotelId: 'grand-palace', keyId: 'k-id' });
    });

    it('trả về null khi key không tồn tại', async () => {
      mockApiKeyRepo.findOne.mockResolvedValue(null);
      const result = await service.validateApiKey('invalid-key');
      expect(result).toBeNull();
    });

    it('update lastUsedAt và requestCount sau khi validate', async () => {
      mockApiKeyRepo.findOne.mockResolvedValue(makeApiKey());
      mockApiKeyRepo.update.mockResolvedValue({});
      await service.validateApiKey('vbot_test123');
      await new Promise(r => setTimeout(r, 10));
      expect(mockApiKeyRepo.update).toHaveBeenCalled();
    });
  });
});
