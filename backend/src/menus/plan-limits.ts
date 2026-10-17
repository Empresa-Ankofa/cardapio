import { ForbiddenException } from '@nestjs/common';

export function assertMenuCapacity(used: number, limit: number | null) {
  if (limit !== null && used >= limit) {
    throw new ForbiddenException({ code: 'MENU_LIMIT_REACHED', message: 'Atingiste o limite de menus do teu plano.' });
  }
}
