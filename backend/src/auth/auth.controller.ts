import { Body, Controller, Get, Post, Patch, Req, UseGuards, ConflictException, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { IsEmail, IsString, IsOptional, MinLength, MaxLength } from 'class-validator';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import { DatabaseService } from '../database/database.service.js';
import { AuthGuard } from '../common/auth.guard.js';

class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) company_name?: string;
  @IsEmail() @MaxLength(190) email!: string;
  @IsString() @MinLength(10) @MaxLength(100) password!: string;
}
class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(1) password!: string;
}
class CompanyProfileDto {
  @IsString() @MinLength(2) @MaxLength(160) company_name!: string;
}

@Controller('auth')
export class AuthController {
  private readonly attempts = new Map<string, { count: number; since: number }>();
  constructor(private readonly db: DatabaseService, private readonly jwt: JwtService) {}

  @Post('register')
  async register(@Body() input: RegisterDto) {
    const email = input.email.toLowerCase().trim();
    const passwordHash = await bcrypt.hash(input.password, 12);
    try {
      const user = await this.db.transaction(async (connection) => {
        const [plans] = await connection.execute<any[]>('SELECT id FROM plans WHERE slug = ? AND is_active = 1', ['free']);
        if (!plans[0]) throw new BadRequestException('O plano Free não está configurado.');
        const [result] = await connection.execute<any>(
          'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, \'OWNER\')',
          [input.name.trim(), email, passwordHash],
        );
        await connection.execute('INSERT INTO user_subscriptions (user_id, plan_id) VALUES (?, ?)', [result.insertId, plans[0].id]);
        const companyName = input.company_name?.trim() || input.name.trim();
        await connection.execute('INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)', [result.insertId, companyName]);
        return { id: result.insertId, name: companyName, email, role: 'OWNER', company_name: companyName, company_logo_url: null, avatar_url: null };
      });
      return { data: await this.session(user) };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Este email já está registado.');
      throw error;
    }
  }

  @Post('login')
  async login(@Body() input: LoginDto, @Req() request: Request) {
    const ip = request.ip ?? 'unknown';
    const now = Date.now();
    const attempt = this.attempts.get(ip);
    if (attempt && now - attempt.since < 15 * 60_000 && attempt.count >= 10) {
      throw new UnauthorizedException('Demasiadas tentativas. Aguarda 15 minutos.');
    }
    if (!attempt || now - attempt.since >= 15 * 60_000) this.attempts.set(ip, { count: 0, since: now });
    const [user] = await this.db.rows(
      `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.status, p.company_name,
       p.logo_url AS company_logo_url, p.profile_image_url AS avatar_url
       FROM users u LEFT JOIN company_profiles p ON p.user_id = u.id WHERE u.email = ? LIMIT 1`,
      [input.email.toLowerCase().trim()],
    );
    const valid = user && user.status === 'ACTIVE' && await bcrypt.compare(input.password, user.password_hash);
    if (!valid) {
      const current = this.attempts.get(ip)!;
      current.count += 1;
      throw new UnauthorizedException('Email ou senha incorretos.');
    }
    this.attempts.delete(ip);
    return { data: await this.session({ id: user.id, name: user.name, email: user.email, role: user.role, company_name: user.company_name, company_logo_url: user.company_logo_url, avatar_url: user.avatar_url }) };
  }

  @Get('me')
  @UseGuards(AuthGuard)
  me(@Req() request: Request & { user: any }) { return { data: request.user }; }

  @Patch('profile')
  @UseGuards(AuthGuard)
  async updateProfile(@Body() input: CompanyProfileDto, @Req() request: Request & { user: any }) {
    const companyName = input.company_name.trim();
    await this.db.execute(
      `INSERT INTO company_profiles (user_id, company_name) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE company_name = VALUES(company_name)`, [request.user.id, companyName],
    );
    return { data: { company_name: companyName } };
  }

  private async session(user: { id: number; name: string; email: string; role: string; company_name?: string | null; company_logo_url?: string | null; avatar_url?: string | null }) {
    const accessToken = await this.jwt.signAsync({ sub: user.id });
    return { user, accessToken };
  }
}
