import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Param, Post, Query, Request, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LaundryInspectionService, LaundryService } from '@app/laundry';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActor, buildAuditActorLabel } from '../admin/audit-actor';
import { uploadToCloudinary } from '../common/cloudinary-upload';
import { CreateLaundryIncidentDto, LaundryInspectionDto, LaundryInspectionFacade } from './laundry-inspection.facade';

/** Khách sạn của staff đăng nhập (giống `StaffController.resolveUserHotel`). */
export function resolveStaffHotel(user: any, requestedHotelId?: string): string {
  if (user?.type === 'env_admin' || user?.role === 'admin') {
    if (!requestedHotelId) throw new BadRequestException('hotelSlug is required');
    return requestedHotelId;
  }
  const hotelIds = Array.isArray(user?.hotelIds) ? user.hotelIds : [];
  if (requestedHotelId) {
    if (!hotelIds.includes(requestedHotelId)) throw new ForbiddenException('Hotel is outside actor scope');
    return requestedHotelId;
  }
  if (!hotelIds[0]) throw new ForbiddenException('User has no hotel membership');
  return hotelIds[0];
}

/**
 * Kiểm đồ và báo sự cố giặt là từ staff web (đợt 2c). Staff đăng nhập bằng tài khoản (JWT).
 */
@ApiTags('Staff Laundry')
@UseGuards(JwtAuthGuard, PermissionGuard)
@Controller('v1/staff/me/laundry')
export class StaffLaundryController {
  constructor(
    private readonly laundry: LaundryService,
    private readonly inspection: LaundryInspectionService,
    private readonly facade: LaundryInspectionFacade,
  ) {}

  @Get('catalog')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Món và giá giặt là để staff thêm/đổi lúc kiểm đồ' })
  catalog(@Query('hotelSlug') hotelSlug: string | undefined, @Request() req: any) {
    return this.laundry.getCatalog(resolveStaffHotel(req.user, hotelSlug));
  }

  @Get('orders/:id')
  @RequirePermissions('miniapp:laundry:read')
  @ApiOperation({ summary: 'Chi tiết order giặt là (dòng, tình trạng, đề xuất giá, sự cố)' })
  async order(@Param('id') id: string, @Query('hotelSlug') hotelSlug: string | undefined, @Request() req: any) {
    const hotelId = resolveStaffHotel(req.user, hotelSlug);
    const [order, incidents] = await Promise.all([
      this.laundry.getOrder(hotelId, id),
      this.inspection.listIncidents(hotelId, { orderId: id }),
    ]);
    return { ...order, incidents };
  }

  @Post('orders/:id/inspection')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Staff kiểm đồ: sửa dòng, tình trạng/ảnh (Q32: vượt phạm vi thì chờ khách)' })
  inspect(@Param('id') id: string, @Query('hotelSlug') hotelSlug: string | undefined, @Body() dto: LaundryInspectionDto, @Request() req: any) {
    return this.facade.inspect(resolveStaffHotel(req.user, hotelSlug), id, dto, buildAuditActorLabel(req.user), buildAuditActor(req.user));
  }

  @Post('orders/:id/incidents')
  @RequirePermissions('miniapp:laundry:status:update')
  @ApiOperation({ summary: 'Staff báo sự cố đồ giặt (hư hỏng/thất lạc)' })
  incident(@Param('id') id: string, @Query('hotelSlug') hotelSlug: string | undefined, @Body() dto: CreateLaundryIncidentDto, @Request() req: any) {
    return this.facade.createIncident(resolveStaffHotel(req.user, hotelSlug), id, dto, buildAuditActorLabel(req.user), buildAuditActor(req.user));
  }

  @Post('media/upload')
  @RequirePermissions('miniapp:laundry:status:update')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiOperation({ summary: 'Staff chụp ảnh tình trạng đồ / sự cố' })
  upload(@Query('hotelSlug') hotelSlug: string | undefined, @UploadedFile() file: Express.Multer.File, @Request() req: any) {
    return uploadToCloudinary(file, { hotelId: resolveStaffHotel(req.user, hotelSlug), kind: 'laundry' });
  }
}
