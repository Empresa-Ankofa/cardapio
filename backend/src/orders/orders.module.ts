import { Module } from '@nestjs/common';
import { OrdersController } from './orders.controller.js';
import { UploadsModule } from '../uploads/uploads.module.js';

@Module({ imports: [UploadsModule], controllers: [OrdersController] })
export class OrdersModule {}