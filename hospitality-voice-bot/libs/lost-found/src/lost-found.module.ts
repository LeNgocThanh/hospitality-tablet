import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StatusCatalog } from '@app/hotel';
import { LostFoundCase, LostFoundEvent, LostFoundStorageLocation, LostFoundTask } from './entities/lost-found.entity';
import { LostFoundService } from './lost-found.service';

@Module({
  imports: [TypeOrmModule.forFeature([LostFoundCase, LostFoundTask, LostFoundEvent, LostFoundStorageLocation, StatusCatalog])],
  providers: [LostFoundService],
  exports: [LostFoundService],
})
export class LostFoundModule {}
