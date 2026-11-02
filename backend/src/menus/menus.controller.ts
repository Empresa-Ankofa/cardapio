import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, UseGuards, Req, BadRequestException } from '@nestjs/common';
import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Request } from 'express';
import { AuthGuard } from '../common/auth.guard.js';
import { DatabaseService } from '../database/database.service.js';
import { assertMenuCapacity } from './plan-limits.js';
import { UploadsService } from '../uploads/uploads.service.js';

type UserRequest = Request & { user: { id: number; role: string; company_owner_id?: number | null; can_view_dashboard?: boolean; can_manage_menus?: boolean } };
class MenuDto {
  @IsString() @MinLength(2) @MaxLength(160) name!: string;
  @IsString() @MinLength(2) @MaxLength(160) slug!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) logo_url?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) cover_url?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) video_url?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() address?: string;
}
class CategoryDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() sort_order?: number;
}
class ItemDto {
  @IsString() @MinLength(1) @MaxLength(160) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price!: number;
  @IsOptional() @IsInt() category_id?: number | null;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) image_url?: string;
  @IsOptional() @IsBoolean() is_available?: boolean;
  @IsOptional() @IsInt() sort_order?: number;
}
class MenuUpdateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(160) slug?: string;
  @IsOptional() @IsString() @MaxLength(1500) description?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) logo_url?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) cover_url?: string;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) video_url?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsOptional() @IsString() @MaxLength(300) address?: string;
}
class CategoryUpdateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsInt() sort_order?: number;
}
class ItemUpdateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(160) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) price?: number;
  @IsOptional() @IsInt() category_id?: number | null;
  @IsOptional() @IsUrl({ require_protocol: true }) @MaxLength(2048) image_url?: string;
  @IsOptional() @IsBoolean() is_available?: boolean;
  @IsOptional() @IsInt() sort_order?: number;
}

@Controller()
@UseGuards(AuthGuard)
export class MenusController {
  constructor(private readonly db: DatabaseService, private readonly uploads: UploadsService) {}

  @Get('menus')
  async list(@Req() req: UserRequest) {
    const ownerId = this.ownerId(req, false);
    const data = await this.db.rows(
      `SELECT m.*, COUNT(i.id) AS product_count FROM menus m
       LEFT JOIN menu_items i ON i.menu_id = m.id WHERE m.user_id = ?
      GROUP BY m.id ORDER BY m.updated_at DESC`, [ownerId],
    );
    return { data };
  }

  @Post('menus')
  async create(@Body() input: MenuDto, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const slug = this.normalizeSlug(input.slug);
    this.validateSlug(slug);
    if (input.logo_url || input.cover_url || input.video_url) throw new BadRequestException('Carrega as imagens e o vídeo pelo seletor de ficheiros.');
    try {
      const id = await this.db.transaction(async (connection) => {
        await connection.execute('SELECT id FROM users WHERE id = ? FOR UPDATE', [ownerId]);
        const [subs] = await connection.execute<any[]>(
          `SELECT p.max_menus FROM user_subscriptions s JOIN plans p ON p.id = s.plan_id
           WHERE s.user_id = ? AND s.status = 'ACTIVE' AND (s.expires_at IS NULL OR s.expires_at > NOW())
           FOR UPDATE`, [ownerId],
        );
        if (!subs[0]) throw new ForbiddenException('Não existe uma subscrição ativa.');
        const [counts] = await connection.execute<any[]>('SELECT COUNT(*) AS total FROM menus WHERE user_id = ?', [ownerId]);
        assertMenuCapacity(Number(counts[0].total), subs[0].max_menus === null ? null : Number(subs[0].max_menus));
        const [result] = await connection.execute<any>(
          `INSERT INTO menus (user_id, name, slug, description, logo_url, cover_url, phone, address)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [ownerId, input.name, slug, input.description ?? null, input.logo_url ?? null,
            input.cover_url ?? null, input.phone ?? null, input.address ?? null],
        );
        return result.insertId as number;
      });
      return { data: { id } };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Este endereço público já está em uso.');
      throw error;
    }
  }

  @Get('menus/:id')
  async get(@Param('id', ParseIntPipe) id: number, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const [menu] = await this.db.rows('SELECT * FROM menus WHERE id = ? AND user_id = ?', [id, ownerId]);
    if (!menu) throw new NotFoundException('Menu não encontrado.');
    return { data: menu };
  }

  @Patch('menus/:id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() input: MenuUpdateDto, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const current = await this.ownedMenu(id, ownerId);
    this.validateMenuImage(input.logo_url, ownerId, id, current.logo_url);
    this.validateMenuImage(input.cover_url, ownerId, id, current.cover_url);
    this.validateMenuVideo(input.video_url, ownerId, id, current.video_url);
    if (input.slug !== undefined) {
      input.slug = this.normalizeSlug(input.slug);
      this.validateSlug(input.slug);
    }
    const allowed = ['name', 'slug', 'description', 'logo_url', 'cover_url', 'video_url', 'phone', 'address'];
    const fields = Object.entries(input).filter(([key, value]) => allowed.includes(key) && value !== undefined);
    if (!fields.length) throw new BadRequestException('Indica pelo menos um campo para atualizar.');
    try {
      const sets = fields.map(([key]) => `\`${key}\` = ?`).join(', ');
      await this.db.execute(`UPDATE menus SET ${sets} WHERE id = ? AND user_id = ?`, [...fields.map(([, value]) => value), id, ownerId]);
      if (input.logo_url !== undefined && input.logo_url !== current.logo_url) await this.uploads.removeMenuFile(ownerId, id, current.logo_url);
      if (input.cover_url !== undefined && input.cover_url !== current.cover_url) await this.uploads.removeMenuFile(ownerId, id, current.cover_url);
      if (input.video_url !== undefined && input.video_url !== current.video_url) await this.uploads.removeMenuFile(ownerId, id, current.video_url);
      return { data: { id } };
    } catch (error: any) {
      if (error?.code === 'ER_DUP_ENTRY') throw new ConflictException('Este endereço público já está em uso.');
      throw error;
    }
  }

  @Delete('menus/:id')
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    await this.ownedMenu(id, ownerId);
    await this.db.execute('DELETE FROM menus WHERE id = ? AND user_id = ?', [id, ownerId]);
    await this.uploads.removeMenuDirectory(ownerId, id);
    return { data: { id } };
  }

  @Patch('menus/:id/publish')
  async publish(@Param('id', ParseIntPipe) id: number, @Body() input: { is_published: boolean }, @Req() req: UserRequest) {
    if (typeof input.is_published !== 'boolean') throw new BadRequestException('Indica o estado de publicação.');
    const ownerId = this.ownerId(req);
    await this.ownedMenu(id, ownerId);
    await this.db.execute('UPDATE menus SET is_published = ? WHERE id = ? AND user_id = ?', [input.is_published, id, ownerId]);
    return { data: { id, is_published: input.is_published } };
  }

  @Get('menus/:menuId/categories')
  async categories(@Param('menuId', ParseIntPipe) menuId: number, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    await this.ownedMenu(menuId, ownerId);
    return { data: await this.db.rows('SELECT * FROM menu_categories WHERE menu_id = ? ORDER BY sort_order, name', [menuId]) };
  }

  @Post('menus/:menuId/categories')
  async addCategory(@Param('menuId', ParseIntPipe) menuId: number, @Body() input: CategoryDto, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    await this.ownedMenu(menuId, ownerId);
    const result = await this.db.execute('INSERT INTO menu_categories (menu_id, name, description, sort_order) VALUES (?, ?, ?, ?)',
      [menuId, input.name, input.description ?? null, input.sort_order ?? 0]);
    return { data: { id: result.insertId } };
  }

  @Patch('categories/:id')
  async updateCategory(@Param('id', ParseIntPipe) id: number, @Body() input: CategoryUpdateDto, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const [category] = await this.db.rows('SELECT c.id FROM menu_categories c JOIN menus m ON m.id = c.menu_id WHERE c.id = ? AND m.user_id = ?', [id, ownerId]);
    if (!category) throw new NotFoundException('Categoria não encontrada.');
    await this.updateFields('menu_categories', id, input, ['name', 'description', 'sort_order']);
    return { data: { id } };
  }

  @Delete('categories/:id')
  async deleteCategory(@Param('id', ParseIntPipe) id: number, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const [category] = await this.db.rows('SELECT c.id FROM menu_categories c JOIN menus m ON m.id = c.menu_id WHERE c.id = ? AND m.user_id = ?', [id, ownerId]);
    if (!category) throw new NotFoundException('Categoria não encontrada.');
    await this.db.transaction(async (connection) => {
      await connection.execute('UPDATE menu_items SET category_id = NULL WHERE category_id = ?', [id]);
      await connection.execute('DELETE FROM menu_categories WHERE id = ?', [id]);
    });
    return { data: { id } };
  }

  @Get('menus/:menuId/items')
  async items(@Param('menuId', ParseIntPipe) menuId: number, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    await this.ownedMenu(menuId, ownerId);
    return { data: await this.db.rows('SELECT * FROM menu_items WHERE menu_id = ? ORDER BY sort_order, name', [menuId]) };
  }

  @Post('menus/:menuId/items')
  async addItem(@Param('menuId', ParseIntPipe) menuId: number, @Body() input: ItemDto, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    await this.ownedMenu(menuId, ownerId);
    this.validateMenuImage(input.image_url, ownerId, menuId);
    await this.checkCategory(menuId, input.category_id);
    const result = await this.db.execute(
      `INSERT INTO menu_items (menu_id, category_id, name, description, price, image_url, is_available, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [menuId, input.category_id ?? null, input.name, input.description ?? null, input.price,
        input.image_url ?? null, input.is_available ?? true, input.sort_order ?? 0],
    );
    return { data: { id: result.insertId } };
  }

  @Patch('items/:id')
  async updateItem(@Param('id', ParseIntPipe) id: number, @Body() input: ItemUpdateDto, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const [item] = await this.db.rows('SELECT i.menu_id, i.image_url FROM menu_items i JOIN menus m ON m.id = i.menu_id WHERE i.id = ? AND m.user_id = ?', [id, ownerId]);
    if (!item) throw new NotFoundException('Produto não encontrado.');
    await this.checkCategory(Number(item.menu_id), input.category_id);
    this.validateMenuImage(input.image_url, ownerId, Number(item.menu_id), item.image_url);
    await this.updateFields('menu_items', id, input, ['category_id', 'name', 'description', 'price', 'image_url', 'is_available', 'sort_order']);
    if (input.image_url !== undefined && input.image_url !== item.image_url) await this.uploads.removeMenuFile(ownerId, Number(item.menu_id), item.image_url);
    return { data: { id } };
  }

  @Delete('items/:id')
  async deleteItem(@Param('id', ParseIntPipe) id: number, @Req() req: UserRequest) {
    const ownerId = this.ownerId(req);
    const [item] = await this.db.rows('SELECT i.menu_id, i.image_url FROM menu_items i JOIN menus m ON m.id = i.menu_id WHERE i.id = ? AND m.user_id = ?', [id, ownerId]);
    if (!item) throw new NotFoundException('Produto não encontrado.');
    const result = await this.db.execute('DELETE i FROM menu_items i JOIN menus m ON m.id = i.menu_id WHERE i.id = ? AND m.user_id = ?', [id, ownerId]);
    if (!result.affectedRows) throw new NotFoundException('Produto não encontrado.');
    await this.uploads.removeMenuFile(ownerId, Number(item.menu_id), item.image_url);
    return { data: { id } };
  }

  private async ownedMenu(id: number, userId: number) {
    const [menu] = await this.db.rows('SELECT * FROM menus WHERE id = ? AND user_id = ?', [id, userId]);
    if (!menu) throw new NotFoundException('Menu não encontrado.');
    return menu;
  }

  private ownerId(request: UserRequest, readOnly = false) {
    if (request.user.role === 'OWNER') return Number(request.user.id);
    if (request.user.role === 'MANAGER' && request.user.company_owner_id) return Number(request.user.company_owner_id);
    if (request.user.role === 'STAFF' && request.user.company_owner_id) {
      const allowed = readOnly
        ? request.user.can_view_dashboard || request.user.can_manage_menus
        : request.user.can_manage_menus;
      if (allowed) return Number(request.user.company_owner_id);
    }
    throw new ForbiddenException('Não tens permissão para gerir os menus deste restaurante.');
  }

  private async checkCategory(menuId: number, categoryId?: number | null) {
    if (categoryId == null) return;
    const [category] = await this.db.rows('SELECT id FROM menu_categories WHERE id = ? AND menu_id = ?', [categoryId, menuId]);
    if (!category) throw new BadRequestException('A categoria não pertence a este menu.');
  }

  private validateSlug(slug: string) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new BadRequestException('O endereço público precisa de pelo menos uma letra ou número.');
  }

  private normalizeSlug(value: string) {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  private validateMenuImage(url: string | null | undefined, companyId: number, menuId: number, currentUrl?: string | null) {
    if (!url || url === currentUrl) return;
    if (!this.uploads.isMenuImageUrl(url, companyId, menuId)) {
      throw new BadRequestException('Carrega a imagem pelo seletor de ficheiros deste menu.');
    }
  }

  private validateMenuVideo(url: string | null | undefined, companyId: number, menuId: number, currentUrl?: string | null) {
    if (!url || url === currentUrl) return;
    if (!this.uploads.isMenuVideoUrl(url, companyId, menuId)) {
      throw new BadRequestException('Carrega o vídeo pelo seletor de ficheiros deste menu.');
    }
  }

  private async updateFields(table: string, id: number, input: object, allowed: string[]) {
    const fields = Object.entries(input).filter(([key, value]) => allowed.includes(key) && value !== undefined);
    if (!fields.length) throw new BadRequestException('Indica pelo menos um campo para atualizar.');
    const sets = fields.map(([key]) => `\`${key}\` = ?`).join(', ');
    await this.db.execute(`UPDATE \`${table}\` SET ${sets} WHERE id = ?`, [...fields.map(([, value]) => value), id]);
  }
}
