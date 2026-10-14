import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StatusCatalog } from '@app/hotel';
import { TransportPartner, TransportRequest, TransportRequestEvent } from './entities/transport.entity';
import { TransportService } from './transport.service';

@Module({
  imports: [TypeOrmModule.forFeature([TransportPartner, TransportRequest, TransportRequestEvent, StatusCatalog])],
  providers: [TransportService],
  exports: [TransportService],
})
export class TransportModule {}
