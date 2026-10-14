import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { HotelModule } from '@app/hotel';
import { AuthService } from './auth.service';
import { ApiKeyStrategy } from './api-key.strategy';
import { JwtStrategy } from './jwt.strategy';

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    HotelModule,
    JwtModule.registerAsync({
      imports:    [ConfigModule],
      inject:     [ConfigService],
      useFactory: async (config: ConfigService) => ({
        secret:      config.get<string>('auth.jwtSecret'),
        signOptions: { expiresIn: '24h' as const },
      }),
    }),
  ],
  providers: [AuthService, ApiKeyStrategy, JwtStrategy],
  exports:   [AuthService, JwtModule],
})
export class AuthModule {}
