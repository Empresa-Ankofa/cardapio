import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

@Controller('public/menus')
export class PublicMenuController {
  constructor(private readonly db: DatabaseService) {}

  @Get(':slug')
  async get(@Param('slug') slug: string) {
    const [menu] = await this.db.rows(
          `SELECT m.name, m.slug, m.description, COALESCE(cp.company_name, u.name) AS company_name,
           COALESCE(cp.logo_url, m.logo_url) AS logo_url, m.cover_url, m.video_url, m.phone, m.address,
           COALESCE(cp.offers_delivery, 0) AS offers_delivery, COALESCE(cp.accepts_cash, 0) AS accepts_cash,
           COALESCE(cp.accepts_postpaid, 0) AS accepts_postpaid,
           cp.payment_instructions, p.currency
       FROM menus m JOIN users u ON u.id = m.user_id
       LEFT JOIN company_profiles cp ON cp.user_id = u.id
       LEFT JOIN user_subscriptions s ON s.user_id = u.id AND s.status = 'ACTIVE'
       LEFT JOIN plans p ON p.id = s.plan_id WHERE m.slug = ? AND m.is_published = 1 AND u.status = 'ACTIVE' LIMIT 1`, [slug],
    );
    if (!menu) throw new NotFoundException('Menu não encontrado.');
    const categories = await this.db.rows('SELECT id, name, description, sort_order FROM menu_categories WHERE menu_id = (SELECT id FROM menus WHERE slug = ?) ORDER BY sort_order, name', [slug]);
    const items = await this.db.rows(
      `SELECT i.id, i.name, i.description, i.price, i.image_url, i.is_available, i.sort_order,
       c.name AS category_name FROM menu_items i LEFT JOIN menu_categories c ON c.id = i.category_id
       WHERE i.menu_id = (SELECT id FROM menus WHERE slug = ?) ORDER BY i.sort_order, i.name`, [slug],
    );
    const paymentMethods = await this.db.rows(
      `SELECT id, method_type, label, value, account_holder, sort_order
       FROM company_payment_methods
       WHERE company_owner_id = (SELECT user_id FROM menus WHERE slug = ? LIMIT 1)
       ORDER BY sort_order, id`, [slug],
    );
    const publishedMenus = await this.db.rows(
      `SELECT name, slug FROM menus
       WHERE user_id = (SELECT user_id FROM menus WHERE slug = ? LIMIT 1) AND is_published = 1
       ORDER BY name, id`, [slug],
    );
    return { data: { ...menu, payment_methods: paymentMethods, published_menus: publishedMenus, categories, items } };
  }
}
