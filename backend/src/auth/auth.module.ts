import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { MailService } from './mail.service.js';

@Global()
@Module({
  imports: [JwtModule.registerAsync({
    imports: [ConfigModule],
    inject: [ConfigService],
    useFactory: (config: ConfigService) => ({
      secret: config.getOrThrow<string>('JWT_SECRET'),
      signOptions: { expiresIn: (config.get<string>('JWT_EXPIRES_IN') ?? '1h') as never },
    }),
  })],
  controllers: [AuthController],
  providers: [MailService],
  exports: [JwtModule, MailService],
})
export class AuthModule {}
