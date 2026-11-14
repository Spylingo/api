import { Body, Controller, Get, HttpCode, Param, Post, Put, RawBodyRequest, Req } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import type { Request } from "express";

import { Auth } from "@middleware";
import { PaymentsService, SubscriptionService } from "@services";
import { AuthPayload } from "@utils/auth";
import { AuthUser } from "@utils/decorators";

class CheckoutDto {
  @IsIn(["paddle", "nowpayments"]) provider: string;
  @IsString() @MaxLength(40) sku: string;
  @IsOptional() @IsString() @MaxLength(30) payCurrency?: string;
}

class SupportPublicDto {
  @IsBoolean() public: boolean;
}

class SubscribeDto {
  @IsString() @MaxLength(20) plan: string;
}

@Controller("payments")
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly subscriptions: SubscriptionService,
  ) {}

  /** Donation tiers and the supporter badge of the signed-in player. */
  @Auth(1) @Get("support")
  support(@AuthUser() a: AuthPayload) {
    return this.payments.support(a.sub.id);
  }

  /** Opt in or out of the public thank-you wall (supporters only). */
  @Auth(1) @Put("support/public")
  setSupportPublic(@AuthUser() a: AuthPayload, @Body() body: SupportPublicDto) {
    return this.payments.setSupportPublic(a.sub.id, body.public);
  }

  /** The thank-you wall: names of supporters who agreed to be listed. */
  @Auth(1) @Get("support/wall")
  supportWall() {
    return this.payments.supportWall();
  }

  /** Agency+ state of the signed-in player and the plans with prices. */
  @Auth(1) @Get("subscription")
  subscription(@AuthUser() a: AuthPayload) {
    return this.subscriptions.status(a.sub.id);
  }

  /** Academy teacher plans with prices. */
  @Auth(1) @Get("academy-plans")
  academyPlans() {
    return this.subscriptions.academyPlans();
  }

  /** Starts an Agency+ subscription at Paddle; returns the hosted checkout url. */
  @Auth(1) @Post("subscribe") @HttpCode(200)
  subscribe(@AuthUser() a: AuthPayload, @Body() dto: SubscribeDto) {
    return this.payments.subscribe(a.sub.id, dto.plan);
  }

  /** Starts a Seal-pack payment: a hosted card page (Paddle) or an address and amount (stablecoins). */
  @Auth(1) @Post("checkout") @HttpCode(200)
  checkout(@AuthUser() a: AuthPayload, @Body() dto: CheckoutDto) {
    return this.payments.checkout(a.sub.id, dto.provider, dto.sku, dto.payCurrency);
  }

  /** Called by the provider, not by a browser: authenticated by the signature over the raw body. */
  @Post("webhook/:provider") @HttpCode(200)
  webhook(@Param("provider") provider: string, @Req() req: RawBodyRequest<Request>) {
    return this.payments.webhook(provider, req.rawBody?.toString("utf8") ?? "", req.headers);
  }
}
