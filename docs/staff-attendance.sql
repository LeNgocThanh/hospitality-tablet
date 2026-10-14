CREATE TABLE IF NOT EXISTS staff_attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "hotelId" varchar NOT NULL,
  "userId" varchar NOT NULL,
  "departmentKey" varchar NOT NULL DEFAULT 'all',
  type varchar NOT NULL,
  status varchar NOT NULL DEFAULT 'valid',
  latitude double precision NULL,
  longitude double precision NULL,
  "accuracyMeters" double precision NULL,
  "distanceMeters" double precision NULL,
  "photoUrl" varchar NULL,
  "photoPublicId" varchar NULL,
  source varchar NOT NULL DEFAULT 'mobile',
  note varchar NULL,
  actor jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_hotel_user_created
  ON staff_attendance_records ("hotelId", "userId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_hotel_department_created
  ON staff_attendance_records ("hotelId", "departmentKey", "createdAt" DESC);
