import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { JwtPayload } from './jwt.strategy';
import { PLATFORM_ADMIN_PERMISSIONS } from '../identity/identity.types';

@Injectable()
export class AuthService {
  private readonly adminUsername: string;
  private readonly adminPasswordHash: string;

  constructor(
    private readonly jwt:    JwtService,
    private readonly config: ConfigService,
  ) {
    this.adminUsername = this.config.get<string>('auth.adminUsername');
    const plain = this.config.get<string>('auth.adminPassword');
    this.adminPasswordHash = bcrypt.hashSync(plain, 10);
  }

  async loginAdmin(username: string, password: string): Promise<{ accessToken: string }> {
    if (username !== this.adminUsername) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!bcrypt.compareSync(password, this.adminPasswordHash)) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const payload: JwtPayload = {
      sub:      'admin',
      type:     'env_admin',
      username: this.adminUsername,
      role:     'admin',
      permissions: [...PLATFORM_ADMIN_PERMISSIONS],
      hotelIds: ['*'],
      departments: {},
    };

    return { accessToken: this.jwt.sign(payload) };
  }

  generateApiKey(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    return 'vbot_' + Array.from({ length: 32 }, () =>
      chars[Math.floor(Math.random() * chars.length)]
    ).join('');
  }
}
