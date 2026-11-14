import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Put } from "@nestjs/common";
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from "class-validator";

import { AdminAuth, Auth } from "@middleware";
import { EconomyService, SubscriptionService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

class EquipDto {
  @IsString() @MaxLength(10) slot: string;
  @IsOptional() @IsString() @MaxLength(60) sku?: string | null;
}

/** Seals shop and inventory. Signed-in accounts only; buying also needs the 18+ confirmation. */
@Controller("shop")
export class ShopController {
  constructor(
    private readonly economy: EconomyService,
    private readonly subscription: SubscriptionService,
  ) {}

  /** Packs and items with prices in Seals and dollars, the balance and whether the account is adult. */
  @Auth(1) @Get()
  async shop(@AuthUser() a: AuthPayload) {
    const [catalog, balance, adult] = await Promise.all([
      this.economy.catalog(),
      this.economy.balance(a.sub.id),
      this.economy.adultConfirmed(a.sub.id),
    ]);
    return { ...catalog, balance, adult };
  }

  @Auth(1) @Get("inventory")
  async inventory(@AuthUser() a: AuthPayload) {
    // the image of the month reaches a subscriber the first time they look after the month starts
    if (await this.subscription.isPlus(a.sub.id)) await this.economy.grantMonthly(a.sub.id);
    return this.economy.inventory(a.sub.id);
  }

  @Auth(1) @Get("history")
  history(@AuthUser() a: AuthPayload) { return this.economy.history(a.sub.id); }

  @Auth(1) @Post("items/:sku/buy") @HttpCode(200)
  buy(@AuthUser() a: AuthPayload, @Param("sku") sku: string) { return this.economy.buyItem(a.sub.id, sku); }

  @Auth(1) @Put("equip")
  equip(@AuthUser() a: AuthPayload, @Body() dto: EquipDto) { return this.economy.equip(a.sub.id, dto.slot, dto.sku ?? null); }
}

class ItemDto {
  @IsOptional() @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @IsString() @MaxLength(10) slot?: string;
  @IsString() @MaxLength(80) name: string;
  @IsInt() @Min(0) @Max(1000000) priceSeals: number;
  @IsBoolean() active: boolean;
  @IsInt() @Min(0) @Max(100000) sort: number;
}

/** Admin panel: the shop catalog (names, prices in Seals, visibility, order). */
@Controller("admin/shop-items")
export class AdminShopItemsController {
  constructor(private readonly economy: EconomyService) {}

  @AdminAuth(10) @Get()
  list() { return this.economy.adminItems(); }

  @AdminAuth(10) @Post() @HttpCode(200)
  create(@Body() dto: ItemDto) { return this.economy.adminSaveItem(undefined, dto); }

  @AdminAuth(10) @Put(":id")
  update(@Param("id", ParseIntPipe) id: number, @Body() dto: ItemDto) { return this.economy.adminSaveItem(id, dto); }
}
