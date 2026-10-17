import { Module } from '@nestjs/common';
import { MenusController } from './menus.controller.js';
import { PublicMenuController } from './public-menu.controller.js';
import { UploadsModule } from '../uploads/uploads.module.js';

@Module({ imports: [UploadsModule], controllers: [MenusController, PublicMenuController] })
export class MenusModule {}
