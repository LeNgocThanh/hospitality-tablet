import {
  Controller, Get, Post, Put, Delete, Patch,
  Param, Body, Query, UseGuards, HttpCode, HttpStatus,
  Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiConsumes } from '@nestjs/swagger';
import { IsString, IsNumber, IsBoolean, IsOptional, IsArray, ArrayMinSize } from 'class-validator';

import { JwtAuthGuard } from '../auth/auth.guard';
import { PermissionGuard, RequirePermissions } from '../identity/permission.guard';
import { ScenarioService, ScenarioExportService } from '@app/scenario';
import { ScenarioConfig } from '@app/scenario';

class CreateScenarioDto {
  @IsString()  name: string;
  @IsOptional() @IsString() description?: string;
  @IsNumber()  priority: number;
  @IsArray()   triggers: any[];
  @IsString()  triggerMode: 'any' | 'all';
  @IsArray()   actions: any[];
  @IsOptional() @IsArray() langs?: string[];
  @IsOptional() timeRange?: any;
  @IsBoolean() stopOnMatch: boolean;
}

class ReorderDto {
  @IsArray() items: { id: string; priority: number }[];
}

class CloneScenarioDto {
  @IsString()
  targetSlug: string;
}

class CloneManyScenariosDto {
  @IsArray()
  @ArrayMinSize(1)
  ids: string[];

  @IsString()
  targetSlug: string;
}

@ApiTags('Admin — Scenarios')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequirePermissions('scenario:read')
@Controller('v1/admin/hotels/:slug/scenarios')
export class ScenarioController {
  constructor(
    private readonly scenarios: ScenarioService,
    private readonly exporter:  ScenarioExportService,
  ) {}

  // ── CRUD ────────────────────────────────────────────────────────────────────

  @Get()
  @ApiOperation({ summary: 'Danh sách kịch bản' })
  list(@Param('slug') slug: string) {
    return this.scenarios.findAll(slug);
  }

  @Post()
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Tạo kịch bản mới' })
  create(@Param('slug') slug: string, @Body() dto: CreateScenarioDto) {
    return this.scenarios.create(slug, dto as Partial<ScenarioConfig>);
  }

  @Post(':id/clone')
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Nhân bản kịch bản sang khách sạn khác' })
  clone(
    @Param('id') id: string,
    @Body() dto: CloneScenarioDto,
  ) {
    return this.scenarios.clone(id, dto.targetSlug);
  }

  @Post('clone')
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Nhân bản nhiều kịch bản sang khách sạn khác' })
  cloneMany(
    @Body() dto: CloneManyScenariosDto,
  ) {
    return this.scenarios.cloneMany(dto.ids, dto.targetSlug);
  }

  @Put(':id')
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Cập nhật kịch bản' })
  update(@Param('id') id: string, @Body() dto: Partial<CreateScenarioDto>) {
    return this.scenarios.update(id, dto as Partial<ScenarioConfig>);
  }

  @Delete(':id')
  @RequirePermissions('scenario:manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa kịch bản' })
  delete(@Param('id') id: string) {
    return this.scenarios.delete(id);
  }

  @Patch(':id/toggle')
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Bật/tắt kịch bản' })
  toggle(@Param('id') id: string) {
    return this.scenarios.toggleActive(id);
  }

  @Get(':id/versions')
  @ApiOperation({ summary: 'Danh sách version/snapshot của kịch bản' })
  versions(@Param('id') id: string) {
    return this.scenarios.listVersions(id);
  }

  @Post(':id/versions/:versionId/rollback')
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Rollback kịch bản về một version đã lưu' })
  rollback(
    @Param('id') id: string,
    @Param('versionId') versionId: string,
  ) {
    return this.scenarios.rollbackToVersion(id, versionId);
  }

  @Post('reorder')
  @RequirePermissions('scenario:manage')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sắp xếp lại priority' })
  reorder(@Param('slug') slug: string, @Body() dto: ReorderDto) {
    return this.scenarios.reorder(slug, dto.items);
  }

  // ── Templates ────────────────────────────────────────────────────────────────

  @Get('templates')
  @ApiOperation({ summary: 'Danh sách template có sẵn' })
  getTemplates() {
    return this.scenarios.getTemplates();
  }

  @Post('templates/:templateId')
  @RequirePermissions('scenario:manage')
  @ApiOperation({ summary: 'Tạo kịch bản từ template' })
  createFromTemplate(
    @Param('slug')       slug:       string,
    @Param('templateId') templateId: string,
  ) {
    return this.scenarios.createFromTemplate(slug, templateId);
  }

  // ── Export ───────────────────────────────────────────────────────────────────

  @Get('export')
  @ApiOperation({ summary: 'Export tất cả kịch bản ra file YAML' })
  async exportAll(@Param('slug') slug: string, @Res() res: any) {
    const yaml = await this.exporter.exportAll(slug);
    res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="scenarios-${slug}-${Date.now()}.yaml"`);
    res.send(yaml);
  }

  @Get(':id/export')
  @ApiOperation({ summary: 'Export 1 kịch bản ra YAML' })
  async exportOne(@Param('id') id: string, @Res() res: any) {
    const yaml = await this.exporter.exportOne(id);
    res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="scenario-${id}.yaml"`);
    res.send(yaml);
  }

  // ── Import ───────────────────────────────────────────────────────────────────

  @Post('import')
  @RequirePermissions('scenario:manage')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(FileInterceptor('file'))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import kịch bản từ file YAML' })
  async importFile(
    @Param('slug') slug: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const content = file.buffer.toString('utf-8');
    return this.exporter.importYaml(slug, content);
  }

  @Post('import/text')
  @RequirePermissions('scenario:manage')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Import kịch bản từ YAML text (paste trực tiếp)' })
  async importText(
    @Param('slug') slug: string,
    @Body('yaml') yamlContent: string,
  ) {
    return this.exporter.importYaml(slug, yamlContent);
  }
}
