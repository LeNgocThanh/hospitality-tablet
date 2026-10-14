import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HotelModule } from '@app/hotel';
import { IdentityController } from './identity.controller';
import { PlatformCatalogController } from './platform-catalog.controller';
import { PlatformHotelController } from './platform-hotel.controller';
import { IdentityService } from './identity.service';
import { PermissionGuard } from './permission.guard';
import { IdentityUser } from './entities/identity-user.entity';
import { IdentityRole } from './entities/identity-role.entity';
import { HotelUserMembership } from './entities/hotel-user-membership.entity';
import { IdentityRefreshToken } from './entities/refresh-token.entity';
import { IdentityUserProfile } from './entities/identity-user-profile.entity';
import { IdentityUserProfileEvent } from './entities/identity-user-profile-event.entity';
import { MiniAppCatalog } from '@app/hotel';

@Module({
  imports: [
    ConfigModule,
    HotelModule,
    TypeOrmModule.forFeature([IdentityUser, IdentityRole, HotelUserMembership, IdentityRefreshToken, IdentityUserProfile, IdentityUserProfileEvent, MiniAppCatalog]),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => ({
        secret: config.get<string>('auth.jwtSecret'),
        signOptions: { expiresIn: '30m' as const },
      }),
    }),
  ],
  controllers: [IdentityController, PlatformCatalogController, PlatformHotelController],
  providers: [IdentityService, PermissionGuard],
  exports: [IdentityService],
})
export class IdentityModule implements OnModuleInit {
  constructor(private readonly identity: IdentityService) {}

  async onModuleInit() {
    await this.identity.ensureDefaultRoles();
  }
}
