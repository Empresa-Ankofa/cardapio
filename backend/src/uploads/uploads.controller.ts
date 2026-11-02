import { BadRequestException, Controller, ForbiddenException, Param, ParseIntPipe, Post, UploadedFile, UseGuards, UseInterceptors, Req } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Request } from 'express';
import { AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';
import { UploadsService } from './uploads.service.js';

type UserRequest = Request & { user: { id: number; name: string; role: string; company_owner_id?: number | null; can_manage_menus?: boolean; company_name?: string | null } };
const imageUpload = FileInterceptor('file', {
  storage: memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    const accepted = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    callback(accepted ? null : new BadRequestException('Usa uma imagem PNG, JPEG ou WebP.'), accepted);
  },
});
const videoUpload = FileInterceptor('file', {
  storage: memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
  fileFilter: (_request, file, callback) => {
    const accepted = ['video/mp4', 'video/webm'].includes(file.mimetype);
    callback(accepted ? null : new BadRequestException('Usa um vídeo MP4 ou WebM.'), accepted);
  },
});

@Controller('uploads')
@UseGuards(AuthGuard)
export class UploadsController {
  constructor(private readonly db: DatabaseService, private readonly uploads: UploadsService) {}

  @Post('menus/:menuId')
  @UseInterceptors(imageUpload)
  async menuImage(@Param('menuId', ParseIntPipe) menuId: number, @UploadedFile() file: Express.Multer.File, @Req() req: UserRequest) {
    const ownerId = this.menuOwnerId(req);
    const [menu] = await this.db.rows('SELECT id FROM menus WHERE id = ? AND user_id = ?', [menuId, ownerId]);
    if (!menu) throw new BadRequestException('Este menu não pertence à tua conta.');
    return { data: { url: await this.uploads.saveMenuImage(ownerId, menuId, file) } };
  }

  @Post('menus/:menuId/video')
  @UseInterceptors(videoUpload)
  async menuVideo(@Param('menuId', ParseIntPipe) menuId: number, @UploadedFile() file: Express.Multer.File, @Req() req: UserRequest) {
    const ownerId = this.menuOwnerId(req);
    const [menu] = await this.db.rows('SELECT id FROM menus WHERE id = ? AND user_id = ?', [menuId, ownerId]);
    if (!menu) throw new BadRequestException('Este menu não pertence à tua conta.');
    return { data: { url: await this.uploads.saveMenuVideo(ownerId, menuId, file) } };
  }

  @Post('company-logo')
  @UseInterceptors(imageUpload)
  async companyLogo(@UploadedFile() file: Express.Multer.File, @Req() req: UserRequest) {
    const ownerId = req.user.role === 'OWNER' ? Number(req.user.id)
      : req.user.role === 'MANAGER' && req.user.company_owner_id ? Number(req.user.company_owner_id) : null;
    if (!ownerId) throw new ForbiddenException('Apenas o dono ou gerente pode alterar a identidade do restaurante.');
    const [profile] = await this.db.rows('SELECT company_name, logo_url FROM company_profiles WHERE user_id = ?', [ownerId]);
    const url = await this.uploads.saveCompanyLogo(ownerId, file);
    try {
      await this.db.execute(
        `INSERT INTO company_profiles (user_id, company_name, logo_url) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE logo_url = VALUES(logo_url)`,
        [ownerId, profile?.company_name ?? req.user.company_name ?? req.user.name, url],
      );
    } catch (error) {
      await this.uploads.removeCompanyLogo(ownerId, url);
      throw error;
    }
    await this.uploads.removeCompanyLogo(ownerId, profile?.logo_url);
    return { data: { url } };
  }

  @Post('profile')
  @UseInterceptors(imageUpload)
  async profileImage(@UploadedFile() file: Express.Multer.File, @Req() req: UserRequest) {
    const [profile] = await this.db.rows('SELECT company_name, profile_image_url FROM company_profiles WHERE user_id = ?', [req.user.id]);
    const url = await this.uploads.saveProfileImage(req.user.id, file);
    try {
      await this.db.execute(
        `INSERT INTO company_profiles (user_id, company_name, profile_image_url) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE profile_image_url = VALUES(profile_image_url)`,
        [req.user.id, profile?.company_name ?? req.user.company_name ?? req.user.name, url],
      );
    } catch (error) {
      await this.uploads.removeProfileImage(req.user.id, url);
      throw error;
    }
    await this.uploads.removeProfileImage(req.user.id, profile?.profile_image_url);
    return { data: { url } };
  }

  private menuOwnerId(req: UserRequest) {
    if (req.user.role === 'OWNER') return Number(req.user.id);
    if (req.user.role === 'MANAGER' && req.user.company_owner_id) return Number(req.user.company_owner_id);
    if (req.user.role === 'STAFF' && req.user.company_owner_id && req.user.can_manage_menus) return Number(req.user.company_owner_id);
    throw new ForbiddenException('Não tens permissão para editar os menus deste restaurante.');
  }
}
