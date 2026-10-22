import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { MenusModule } from './menus/menus.module.js';
import { PlansModule } from './plans/plans.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AppController } from './app.controller.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { AuditModule } from './audit/audit.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ReportsModule } from './reports/reports.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), DatabaseModule, AuthModule, AuditModule, UploadsModule, MenusModule, OrdersModule, ReportsModule, PlansModule, AdminModule],
  controllers: [AppController],
})
export class AppModule {}
