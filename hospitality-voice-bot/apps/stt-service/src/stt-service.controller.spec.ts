import { Test, TestingModule } from '@nestjs/testing';
import { SttServiceController } from './stt-service.controller';
import { SttServiceService } from './stt-service.service';

describe('SttServiceController', () => {
  let sttServiceController: SttServiceController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [SttServiceController],
      providers: [SttServiceService],
    }).compile();

    sttServiceController = app.get<SttServiceController>(SttServiceController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(sttServiceController.getHello()).toBe('Hello World!');
    });
  });
});
