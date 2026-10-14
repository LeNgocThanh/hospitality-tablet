import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { WebhookModule } from '@app/webhook';
import { Scenario } from './entities/scenario.entity';
import { ScenarioVersion } from './entities/scenario-version.entity';
import { ScenarioService } from './scenario.service';
import { ScenarioMatcher } from './engine/scenario-matcher';
import { ScenarioExecutor } from './engine/scenario-executor';
import { ScenarioExportService } from './scenario-export.service';

@Module({
  imports:   [TypeOrmModule.forFeature([Scenario, ScenarioVersion]), ConfigModule, WebhookModule],
  providers: [ScenarioService, ScenarioMatcher, ScenarioExecutor, ScenarioExportService],
  exports:   [ScenarioService, ScenarioExportService],
})
export class ScenarioModule {}
