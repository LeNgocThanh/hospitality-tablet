import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { NotificationsService } from './notifications.service';

class NotificationRuleDto {
  hotelId?: string;
  name?: string;
  enabled?: boolean;
  priority?: number;
  conditions?: Record<string, any>;
  targets?: Array<Record<string, any>>;
  channels?: string[];
  template?: Record<string, any>;
  metadata?: Record<string, any>;
}

@ApiTags('Notifications')
@Controller('v1/notifications')
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('notification:read')
@ApiBearerAuth()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách notification trong app theo user hiện tại' })
  list(
    @Query('hotelId') hotelId: string | undefined,
    @Query('status') status: any,
    @Query('priority') priority: any,
    @Query('page') page: string | undefined,
    @Query('limit') limit: string | undefined,
    @Request() req: any,
  ) {
    return this.notifications.listForActor(req.user, {
      hotelId,
      status,
      priority,
      page: Number(page ?? 1),
      limit: Number(limit ?? 30),
    });
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Số notification chưa đọc' })
  unreadCount(@Query('hotelId') hotelId: string | undefined, @Request() req: any) {
    return this.notifications.countUnreadForActor(req.user, hotelId).then(count => ({ count }));
  }

  @Get('rules')
  @RequirePermissions('notification:rule:manage')
  @ApiOperation({ summary: 'List notification rules by hotel' })
  listRules(@Query('hotelId') hotelId: string, @Request() req: any) {
    return this.notifications.listRules(hotelId, req.user);
  }

  @Post('rules')
  @RequirePermissions('notification:rule:manage')
  @ApiOperation({ summary: 'Create notification rule' })
  createRule(@Body() body: NotificationRuleDto, @Request() req: any) {
    return this.notifications.createRule(req.user, body);
  }

  @Patch('rules/:id')
  @RequirePermissions('notification:rule:manage')
  @ApiOperation({ summary: 'Update notification rule' })
  updateRule(@Param('id') id: string, @Body() body: NotificationRuleDto, @Request() req: any) {
    return this.notifications.updateRule(req.user, id, body);
  }

  @Delete('rules/:id')
  @RequirePermissions('notification:rule:manage')
  @ApiOperation({ summary: 'Delete notification rule' })
  deleteRule(@Param('id') id: string, @Request() req: any) {
    return this.notifications.deleteRule(req.user, id);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Đánh dấu đã đọc một notification' })
  markRead(@Param('id') id: string, @Request() req: any) {
    return this.notifications.markRead(req.user, id);
  }

  @Patch(':id/archive')
  @ApiOperation({ summary: 'Lưu trữ một notification' })
  archive(@Param('id') id: string, @Request() req: any) {
    return this.notifications.archive(req.user, id);
  }

  @Post('mark-all-read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Đánh dấu đã đọc toàn bộ notification đang thấy' })
  markAllRead(@Body() body: { hotelId?: string }, @Request() req: any) {
    return this.notifications.markAllRead(req.user, body.hotelId);
  }
}
