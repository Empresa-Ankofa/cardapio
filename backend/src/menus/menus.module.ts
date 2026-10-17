import { Module } from '@nestjs/common';
import { MenusController } from './menus.controller.js';
import { PublicMenuController } from './public-menu.controller.js';

@Module({ controllers: [MenusController, PublicMenuController] })
export class MenusModule {}
