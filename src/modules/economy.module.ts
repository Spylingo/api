import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import {
  AcademyTeacherEntity,
  CompanyEntity,
  CompanyGameEntity,
  CompanyGamePlayerEntity,
  CompanyMemberEntity,
  EquippedSlotEntity,
  ItemEntity,
  LedgerEntity,
  PaymentEntity,
  PurchaseEntity,
  SubscriptionEntity,
  UserEntity,
  UserItemEntity,
  UserWordPackEntity,
  EntitlementEntity,
  WalletEntity,
  WordSetEntity,
} from "@entities";
import { AdminShopItemsController, AdminWordPacksController, CompaniesController, PaymentsController, ShopController, WordSetsController } from "@controllers";
import { CompanyService, EconomyService, PaymentsService, SubscriptionService, WordSetService } from "@services";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      AcademyTeacherEntity,
      CompanyEntity,
      CompanyMemberEntity,
      CompanyGameEntity,
      CompanyGamePlayerEntity,
      ItemEntity,
      UserItemEntity,
      EquippedSlotEntity,
      WalletEntity,
      LedgerEntity,
      PurchaseEntity,
      PaymentEntity,
      SubscriptionEntity,
      WordSetEntity,
      UserWordPackEntity,
      EntitlementEntity,
    ]),
  ],
  controllers: [ShopController, AdminShopItemsController, PaymentsController, WordSetsController, AdminWordPacksController],
  providers: [CompanyService, EconomyService, PaymentsService, SubscriptionService, WordSetService],
  exports: [CompanyService, EconomyService, PaymentsService, SubscriptionService, WordSetService],
})
export class EconomyModule {}
