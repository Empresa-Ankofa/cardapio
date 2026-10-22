import { Module } from '@nestjs/common';
import { PlansController } from './plans.controller.js';
import { UploadsModule } from '../uploads/uploads.module.js';

@Module({ imports: [UploadsModule], controllers: [PlansController] })
export class PlansModule {}
