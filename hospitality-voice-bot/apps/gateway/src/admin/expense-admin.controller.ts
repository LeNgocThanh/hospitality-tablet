import { Body, Controller, Get, Param, Patch, Query, Request, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ExpenseApprovalStatus, ExpenseService, ExpenseSourceType } from '@app/expense';
import { MaintenanceService } from '@app/maintenance';
import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { buildAuditActor, buildAuditActorLabel } from './audit-actor';

@ApiTags('Expense Approvals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('expense_approval:read')
@Controller('v1/admin/hotels/:slug')
export class ExpenseAdminController {
  constructor(
    private readonly expenses: ExpenseService,
    private readonly maintenance: MaintenanceService,
  ) {}

  @Get('expenses')
  @ApiOperation({ summary: 'Danh sách chi phí phát sinh' })
  listRecords(
    @Param('slug') slug: string,
    @Query('status') status?: any,
    @Query('sourceType') sourceType?: ExpenseSourceType,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.expenses.listRecords(slug, { status, sourceType, from, to });
  }

  @Get('expense-approvals')
  @ApiOperation({ summary: 'Danh sách yêu cầu duyệt chi phí' })
  listApprovals(
    @Param('slug') slug: string,
    @Query('status') status?: ExpenseApprovalStatus,
    @Query('sourceType') sourceType?: ExpenseSourceType,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.expenses.listApprovals(slug, { status, sourceType, from, to });
  }

  @Patch('expense-approvals/:id/decision')
  @RequirePermissions('expense_approval:approve')
  @ApiOperation({ summary: 'Duyệt hoặc từ chối chi phí' })
  async decideApproval(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Body() body: { decision: 'approved' | 'rejected'; note?: string },
    @Request() req: any,
  ) {
    const actor = buildAuditActor(req.user);
    const approval = await this.expenses.decideApproval(slug, id, body.decision, {
      userId: actor.userId,
      name: buildAuditActorLabel(req.user),
    }, body.note);
    if (approval.sourceType === 'maintenance_ticket') {
      await this.maintenance.addWorkLog(slug, approval.sourceId, {
        stage: 'approval',
        eventType: `expense_approval.${body.decision}`,
        note: body.note,
        approval: {
          status: body.decision,
          approvalRequestId: approval.id,
          amount: approval.amount,
          currency: approval.currency,
        },
        nextStatus: body.decision === 'approved' ? 'approved' : 'rejected',
        payload: { approvalRequestId: approval.id },
      }, buildAuditActorLabel(req.user));
    }
    return approval;
  }

  @Get('expenses/reports/summary')
  @ApiOperation({ summary: 'Báo cáo tổng hợp chi phí' })
  getReport(@Param('slug') slug: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.expenses.getReport(slug, from, to);
  }
}
