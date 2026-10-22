import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { PlatformAdminController } from './platform-admin.controller.js';
import { UploadsModule } from '../uploads/uploads.module.js';

@Module({ imports: [UploadsModule], controllers: [AdminController, PlatformAdminController] })
export class AdminModule {}
