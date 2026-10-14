import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FoodCategory } from './entities/food-category.entity';
import { FoodItem } from './entities/food-item.entity';
import { FoodMenu, FoodMenuEntry } from './entities/food-menu.entity';
import { FoodOrder, FoodOrderItem, FoodOrderStatusLog } from './entities/food-order.entity';
import { FoodPromotionRule } from './entities/food-promotion.entity';
import { DiningPayment, DiningSession, DiningSessionEvent } from './entities/dining-session.entity';
import { RestaurantTable } from './entities/restaurant-table.entity';
import { RestaurantService } from './restaurant.service';

@Module({
  imports: [TypeOrmModule.forFeature([
    FoodCategory,
    FoodItem,
    FoodMenu,
    FoodMenuEntry,
    RestaurantTable,
    FoodOrder,
    FoodOrderItem,
    FoodOrderStatusLog,
    FoodPromotionRule,
    DiningSession,
    DiningPayment,
    DiningSessionEvent,
  ])],
  providers: [RestaurantService],
  exports: [RestaurantService],
})
export class RestaurantModule {}
