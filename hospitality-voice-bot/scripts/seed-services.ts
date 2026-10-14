import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { Hotel, ServiceRegistry, ServiceSubmission, ServiceSubmissionEvent } from '@app/hotel';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

type LocaleText = Record<'vi' | 'en' | 'zh' | 'ja' | 'ko', string>;

const langs = ['vi', 'en', 'zh', 'ja', 'ko'] as const;

function text(vi: string, en: string, zh: string, ja: string, ko: string): LocaleText {
  return { vi, en, zh, ja, ko };
}

function field(
  key: string,
  type: string,
  label: LocaleText,
  options: Array<{ value: string; label: LocaleText }> = [],
  extra: Record<string, any> = {},
) {
  return {
    key,
    type,
    label,
    placeholder: extra.placeholder ?? {},
    helpText: extra.helpText ?? {},
    required: extra.required ?? false,
    role: extra.role,
    options,
  };
}

const commonFields = {
  guestName: field('guestName', 'text', text('Tên khách', 'Guest name', '客人姓名', 'お客様名', '고객명'), [], {
    required: true,
    role: 'guest_name',
  }),
  roomNumber: field('roomNumber', 'text', text('Số phòng', 'Room number', '房间号', '部屋番号', '객실 번호'), [], {
    required: true,
    role: 'room_number',
  }),
  phone: field('phone', 'phone', text('Số điện thoại', 'Phone number', '电话号码', '電話番号', '전화번호'), [], {
    role: 'guest_phone',
  }),
  serviceDate: field('serviceDate', 'date', text('Ngày phục vụ', 'Service date', '服务日期', 'サービス日', '서비스 날짜'), [], {
    required: true,
    role: 'service_date',
  }),
  serviceTime: field('serviceTime', 'time', text('Giờ phục vụ', 'Service time', '服务时间', 'サービス時間', '서비스 시간'), [], {
    required: true,
    role: 'service_time',
  }),
  quantity: field('quantity', 'number', text('Số lượng khách', 'Number of guests', '人数', '人数', '인원수'), [], {
    required: true,
    role: 'quantity',
  }),
  note: field('note', 'textarea', text('Ghi chú thêm', 'Additional note', '备注', '備考', '추가 요청'), [], {
    role: 'guest_note',
  }),
};

const servicePlaybooks = {
  housekeeping: {
    summary: 'Xác nhận phòng, loại yêu cầu và thời điểm khách muốn được phục vụ trước khi xử lý.',
    checklist: [
      { key: 'confirm_room', label: 'Xác nhận số phòng và tên khách' },
      { key: 'confirm_request', label: 'Kiểm tra loại yêu cầu: dọn phòng, khăn, nước hoặc amenities' },
      { key: 'update_status', label: 'Cập nhật trạng thái sau khi hoàn tất' },
    ],
    warnings: [
      'Không vào phòng nếu khách treo biển không làm phiền.',
      'Nếu thấy đồ giá trị để lộ, báo supervisor trước khi xử lý.',
    ],
    completionNoteTemplate: 'Đã hoàn tất lúc ... bởi ...',
  },
  airportTransfer: {
    summary: 'Xác nhận ngày giờ, tuyến đi, số chuyến bay và thông tin liên hệ trước khi điều phối xe.',
    checklist: [
      { key: 'confirm_schedule', label: 'Xác nhận ngày giờ đón/trả' },
      { key: 'confirm_route', label: 'Xác nhận chiều đi và điểm đón/trả' },
      { key: 'notify_transport', label: 'Chuyển thông tin cho bộ phận/vendor phụ trách xe' },
    ],
    warnings: ['Nếu khách đổi giờ bay, cần cập nhật lại thời gian phục vụ ngay.'],
    completionNoteTemplate: 'Đã điều phối xe lúc ... Ghi chú tài xế/vendor: ...',
  },
  maintenance: {
    summary: 'Ghi nhận sự cố, kiểm tra mức độ khẩn cấp và cập nhật kết quả xử lý cho khách.',
    checklist: [
      { key: 'confirm_issue', label: 'Xác nhận loại sự cố và phòng' },
      { key: 'check_urgency', label: 'Đánh giá mức độ khẩn cấp' },
      { key: 'report_result', label: 'Ghi chú kết quả xử lý hoặc hướng chuyển tiếp' },
    ],
    warnings: ['Sự cố điện/nước/điều hòa nghiêm trọng cần báo quản lý ca.'],
    completionNoteTemplate: 'Đã xử lý sự cố lúc ... Kết quả: ...',
  },
};

const serviceTemplates = [
  {
    serviceKey: 'housekeeping_request',
    name: text('Dọn phòng / Housekeeping', 'Housekeeping', '客房清洁', 'ハウスキーピング', '하우스키핑'),
    description: text(
      'Gửi yêu cầu dọn phòng, bổ sung khăn, nước uống hoặc vật dụng trong phòng.',
      'Request room cleaning, towels, drinking water, or room amenities.',
      '申请客房清洁、毛巾、饮用水或客房用品。',
      '清掃、タオル、水、客室備品をリクエストできます。',
      '객실 청소, 수건, 생수 또는 객실 비품을 요청합니다.',
    ),
    triggers: ['dọn phòng', 'don phong', 'khăn', 'nước uống', 'housekeeping', 'clean room', 'towel', 'amenities', '客房清洁', '清掃', '하우스키핑'],
    priority: 90,
    cta: { label: text('Gửi yêu cầu phòng', 'Request housekeeping', '提交客房服务', '客室サービスを依頼', '객실 서비스 요청') },
    formSchema: [
      commonFields.guestName,
      commonFields.roomNumber,
      field('requestType', 'select', text('Loại yêu cầu', 'Request type', '请求类型', 'リクエスト種別', '요청 유형'), [
        { value: 'clean_room', label: text('Dọn phòng', 'Clean room', '清洁房间', '部屋清掃', '객실 청소') },
        { value: 'towels', label: text('Thêm khăn', 'Extra towels', '加毛巾', 'タオル追加', '수건 추가') },
        { value: 'water', label: text('Thêm nước uống', 'Drinking water', '饮用水', '飲料水', '생수') },
        { value: 'amenities', label: text('Vật dụng khác', 'Other amenities', '其他用品', 'その他備品', '기타 비품') },
      ], { required: true }),
      commonFields.note,
    ],
    metadata: { serviceMode: 'immediate', requiresGuestName: true, requiresServiceTime: false, playbook: servicePlaybooks.housekeeping },
  },
  {
    serviceKey: 'airport_transfer',
    name: text('Đưa đón sân bay', 'Airport transfer', '机场接送', '空港送迎', '공항 픽업/샌딩'),
    description: text(
      'Đăng ký xe đưa đón sân bay hoặc điểm đến trong thành phố.',
      'Book airport pickup/drop-off or city transfer.',
      '预订机场接送或市内用车。',
      '空港送迎または市内移動を予約します。',
      '공항 픽업/샌딩 또는 시내 이동을 예약합니다.',
    ),
    triggers: ['đưa đón sân bay', 'xe sân bay', 'taxi sân bay', 'airport transfer', 'pickup', 'drop off', '机场接送', '空港送迎', '공항 픽업'],
    priority: 80,
    cta: { label: text('Đặt xe', 'Book transfer', '预订接送', '送迎を予約', '차량 예약') },
    formSchema: [
      commonFields.guestName,
      commonFields.roomNumber,
      commonFields.phone,
      field('pickupDate', 'date', text('Ngày đón', 'Pickup date', '接送日期', '送迎日', '픽업 날짜'), [], { required: true, role: 'service_date' }),
      field('pickupTime', 'time', text('Giờ đón', 'Pickup time', '接送时间', '送迎時間', '픽업 시간'), [], { required: true, role: 'service_time' }),
      field('routeType', 'select', text('Loại chuyến', 'Route type', '路线类型', 'ルート種別', '이동 유형'), [
        { value: 'airport_to_hotel', label: text('Sân bay → Khách sạn', 'Airport → Hotel', '机场 → 酒店', '空港 → ホテル', '공항 → 호텔') },
        { value: 'hotel_to_airport', label: text('Khách sạn → Sân bay', 'Hotel → Airport', '酒店 → 机场', 'ホテル → 空港', '호텔 → 공항') },
        { value: 'city_transfer', label: text('Điểm trong thành phố', 'City transfer', '市内用车', '市内移動', '시내 이동') },
      ], { required: true }),
      field('flightNumber', 'text', text('Số hiệu chuyến bay', 'Flight number', '航班号', '便名', '항공편 번호')),
      commonFields.note,
    ],
    metadata: { serviceMode: 'scheduled', requiresGuestName: true, requiresServiceTime: true, warningBeforeMin: 60, urgentBeforeMin: 20, overdueAfterMin: 0, playbook: servicePlaybooks.airportTransfer },
  },
  {
    serviceKey: 'spa_massage',
    name: text('Spa / Massage', 'Spa / Massage', '水疗 / 按摩', 'スパ / マッサージ', '스파 / 마사지'),
    description: text('Đặt lịch spa, massage thư giãn.', 'Book a spa or massage appointment.', '预约水疗或按摩。', 'スパまたはマッサージを予約します。', '스파 또는 마사지 예약.'),
    triggers: ['massage', 'spa', 'mát xa', 'xông hơi', '水疗', '按摩', 'マッサージ', '스파', '마사지'],
    priority: 70,
    cta: { label: text('Đặt lịch spa', 'Book spa', '预约水疗', 'スパ予約', '스파 예약') },
    formSchema: [
      commonFields.guestName,
      commonFields.roomNumber,
      commonFields.serviceDate,
      commonFields.serviceTime,
      field('package', 'select', text('Gói dịch vụ', 'Package', '套餐', 'コース', '패키지'), [
        { value: 'foot_30', label: text('Massage chân 30 phút', 'Foot massage 30 min', '足部按摩30分钟', 'フット30分', '발 마사지 30분') },
        { value: 'body_60', label: text('Body massage 60 phút', 'Body massage 60 min', '全身按摩60分钟', 'ボディ60分', '전신 마사지 60분') },
        { value: 'aroma_90', label: text('Aroma massage 90 phút', 'Aroma massage 90 min', '芳香按摩90分钟', 'アロマ90分', '아로마 마사지 90분') },
      ], { required: true }),
      commonFields.quantity,
      commonFields.note,
    ],
    metadata: { serviceMode: 'scheduled', requiresGuestName: true, requiresServiceTime: true, warningBeforeMin: 30, urgentBeforeMin: 10, overdueAfterMin: 0 },
  },
  {
    serviceKey: 'restaurant_reservation',
    name: text('Đặt bàn nhà hàng', 'Restaurant reservation', '餐厅订位', 'レストラン予約', '레스토랑 예약'),
    description: text('Đặt bàn ăn tại nhà hàng của khách sạn.', 'Reserve a table at the hotel restaurant.', '预订酒店餐厅座位。', 'ホテルレストランを予約します。', '호텔 레스토랑 테이블 예약.'),
    triggers: ['đặt bàn', 'dat ban', 'nhà hàng', 'restaurant', 'table booking', '餐厅', '订位', 'レストラン', '식당 예약'],
    priority: 65,
    cta: { label: text('Đặt bàn', 'Reserve table', '预订餐位', '席を予約', '테이블 예약') },
    formSchema: [
      commonFields.guestName,
      commonFields.roomNumber,
      commonFields.serviceDate,
      commonFields.serviceTime,
      commonFields.quantity,
      field('mealPeriod', 'select', text('Khung bữa', 'Meal period', '用餐时段', '食事時間帯', '식사 시간'), [
        { value: 'breakfast', label: text('Bữa sáng', 'Breakfast', '早餐', '朝食', '조식') },
        { value: 'lunch', label: text('Bữa trưa', 'Lunch', '午餐', '昼食', '점심') },
        { value: 'dinner', label: text('Bữa tối', 'Dinner', '晚餐', '夕食', '저녁') },
      ]),
      commonFields.note,
    ],
    metadata: { serviceMode: 'scheduled', requiresGuestName: true, requiresServiceTime: true, warningBeforeMin: 30, urgentBeforeMin: 10, overdueAfterMin: 0 },
  },
  {
    serviceKey: 'laundry_service',
    name: text('Giặt là', 'Laundry', '洗衣服务', 'ランドリー', '세탁 서비스'),
    description: text('Đăng ký lấy đồ giặt tại phòng.', 'Request laundry pickup from your room.', '申请房间取衣洗衣服务。', '客室からランドリー回収を依頼します。', '객실 세탁물 수거 요청.'),
    triggers: ['giặt là', 'giặt đồ', 'laundry', '洗衣', 'ランドリー', '세탁'],
    priority: 60,
    cta: { label: text('Gửi yêu cầu giặt là', 'Request laundry', '提交洗衣需求', 'ランドリー依頼', '세탁 요청') },
    formSchema: [
      commonFields.guestName,
      commonFields.roomNumber,
      field('pickupDate', 'date', text('Ngày lấy đồ', 'Pickup date', '取衣日期', '回収日', '수거 날짜'), [], { required: true, role: 'service_date' }),
      field('pickupTime', 'time', text('Giờ lấy đồ', 'Pickup time', '取衣时间', '回収時間', '수거 시간'), [], { required: true, role: 'service_time' }),
      field('serviceType', 'select', text('Loại dịch vụ', 'Service type', '服务类型', 'サービス種別', '서비스 유형'), [
        { value: 'normal', label: text('Thông thường', 'Normal', '普通', '通常', '일반') },
        { value: 'express', label: text('Nhanh', 'Express', '加急', '特急', '익스프레스') },
        { value: 'dry_cleaning', label: text('Giặt khô', 'Dry cleaning', '干洗', 'ドライクリーニング', '드라이클리닝') },
      ], { required: true }),
      commonFields.note,
    ],
    metadata: { serviceMode: 'scheduled', requiresGuestName: true, requiresServiceTime: true, warningBeforeMin: 30, urgentBeforeMin: 10, overdueAfterMin: 0 },
  },
  {
    serviceKey: 'tour_booking',
    name: text('Đặt tour / Du lịch', 'Tour booking', '旅游预订', 'ツアー予約', '투어 예약'),
    description: text('Đăng ký tư vấn và đặt tour tham quan.', 'Request advice and book sightseeing tours.', '咨询并预订观光旅游。', '観光ツアーの相談・予約。', '관광 투어 상담 및 예약.'),
    triggers: ['du lịch', 'tour', 'tham quan', 'đi chơi', 'travel', 'sightseeing', '旅游', '观光', 'ツアー', '여행'],
    priority: 55,
    cta: { label: text('Đăng ký tư vấn tour', 'Request tour advice', '咨询旅游', 'ツアー相談', '투어 상담') },
    formSchema: [
      commonFields.guestName,
      commonFields.phone,
      field('tourDate', 'date', text('Ngày muốn đi', 'Preferred date', '出行日期', '希望日', '희망 날짜'), [], { required: true, role: 'service_date' }),
      field('tourTime', 'time', text('Giờ khởi hành', 'Preferred start time', '出发时间', '出発時間', '출발 시간'), [], { role: 'service_time' }),
      field('people', 'number', text('Số người', 'Number of people', '人数', '人数', '인원수'), [], { required: true, role: 'quantity' }),
      field('tourType', 'select', text('Loại tour', 'Tour type', '旅游类型', 'ツアー種別', '투어 유형'), [
        { value: 'city', label: text('Trong thành phố', 'City tour', '城市游', '市内ツアー', '시티 투어') },
        { value: 'culture', label: text('Văn hóa / lịch sử', 'Culture / history', '文化/历史', '文化・歴史', '문화/역사') },
        { value: 'food', label: text('Ẩm thực', 'Food tour', '美食游', 'グルメツアー', '푸드 투어') },
        { value: 'custom', label: text('Tư vấn riêng', 'Custom advice', '定制咨询', '個別相談', '맞춤 상담') },
      ]),
      commonFields.note,
    ],
    metadata: { serviceMode: 'scheduled', requiresGuestName: true, requiresServiceTime: false, warningBeforeMin: 120, urgentBeforeMin: 30, overdueAfterMin: 0 },
  },
  {
    serviceKey: 'maintenance_issue',
    name: text('Báo lỗi / Bảo trì phòng', 'Room maintenance', '房间维修', '客室メンテナンス', '객실 수리 요청'),
    description: text('Báo sự cố điều hòa, điện nước, thiết bị trong phòng.', 'Report AC, electricity, water, or room equipment issues.', '报告空调、水电或房间设备问题。', '空調・電気・水回り・客室設備の不具合を報告します。', '에어컨, 전기, 수도, 객실 설비 문제 신고.'),
    triggers: ['báo lỗi', 'bảo trì', 'hỏng', 'điều hòa', 'maintenance', 'broken', 'repair', '维修', '故障', '修理', '수리'],
    priority: 95,
    cta: { label: text('Báo sự cố', 'Report issue', '报告问题', '不具合を報告', '문제 신고') },
    formSchema: [
      commonFields.guestName,
      commonFields.roomNumber,
      field('issueType', 'select', text('Loại sự cố', 'Issue type', '问题类型', '問題種別', '문제 유형'), [
        { value: 'aircon', label: text('Điều hòa', 'Air conditioner', '空调', 'エアコン', '에어컨') },
        { value: 'electricity', label: text('Điện', 'Electricity', '电力', '電気', '전기') },
        { value: 'water', label: text('Nước / phòng tắm', 'Water / bathroom', '用水/浴室', '水回り/浴室', '수도/욕실') },
        { value: 'other', label: text('Khác', 'Other', '其他', 'その他', '기타') },
      ], { required: true }),
      commonFields.note,
    ],
    metadata: { serviceMode: 'immediate', requiresGuestName: true, requiresServiceTime: false, playbook: servicePlaybooks.maintenance },
  },
];

const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [Hotel, ServiceRegistry, ServiceSubmission, ServiceSubmissionEvent],
  synchronize: false,
});

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required');
  }

  await dataSource.initialize();

  try {
    const hotelRepo = dataSource.getRepository(Hotel);
    const registryRepo = dataSource.getRepository(ServiceRegistry);
    const submissionRepo = dataSource.getRepository(ServiceSubmission);
    const eventRepo = dataSource.getRepository(ServiceSubmissionEvent);

    const hotels = await hotelRepo.find({ where: { isActive: true }, order: { createdAt: 'ASC' } });
    if (hotels.length === 0) {
      throw new Error('No active hotels found. Please create hotels before seeding services.');
    }

    const deletedEvents = await eventRepo.createQueryBuilder().delete().where('1=1').execute();
    const deletedSubmissions = await submissionRepo.createQueryBuilder().delete().where('1=1').execute();
    const deletedServices = await registryRepo.createQueryBuilder().delete().where('1=1').execute();

    const records: ServiceRegistry[] = [];
    for (const hotel of hotels) {
      for (const [index, template] of serviceTemplates.entries()) {
        records.push(registryRepo.create({
          hotelId: hotel.slug,
          serviceKey: template.serviceKey,
          name: template.name,
          description: template.description,
          enabled: true,
          priority: template.priority + (serviceTemplates.length - index),
          triggers: template.triggers,
          cta: template.cta,
          formSchema: template.formSchema,
          fallbackText: {
            vi: 'Mình đã mở form dịch vụ phù hợp. Quý khách vui lòng điền thông tin để khách sạn hỗ trợ nhé.',
            en: 'I have opened the matching service form. Please fill it in so the hotel can assist you.',
            zh: '我已打开相应服务表单，请填写信息以便酒店协助您。',
            ja: '該当するサービスフォームを開きました。ホテルが対応できるようご記入ください。',
            ko: '해당 서비스 양식을 열었습니다. 호텔 지원을 위해 정보를 입력해 주세요.',
          },
          metadata: {
            ...template.metadata,
            seededBy: 'seed-services',
            supportedLangs: langs,
          },
        }));
      }
    }

    await registryRepo.save(records);

    console.log(`Deleted service_submission_events: ${deletedEvents.affected ?? 0}`);
    console.log(`Deleted service_submissions: ${deletedSubmissions.affected ?? 0}`);
    console.log(`Deleted service_registries: ${deletedServices.affected ?? 0}`);
    console.log(`Seeded services: ${records.length} (${serviceTemplates.length} templates x ${hotels.length} hotels)`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
