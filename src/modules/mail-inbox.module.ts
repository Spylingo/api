import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import * as path from "path";

import { AcademyTeacherEntity, MailAttachmentEntity, MailCampaignEntity, SubscriptionEntity, UserXpEntity, MailMessageEntity, MailThreadEntity, UserEntity } from "@entities";
import { AdminMailController, UnsubscribeController, WebhooksController } from "@controllers";
import { MailCampaignService, MailInboxService, MailReplyService } from "@services";
import {
  INBOUND_SOURCE,
  MAIL_FILES_DIR,
  inboundSourceFactory,
} from "../services/mail-inbox.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MailThreadEntity,
      MailMessageEntity,
      MailAttachmentEntity,
      MailCampaignEntity,
      UserEntity,
      SubscriptionEntity,
      AcademyTeacherEntity,
      UserXpEntity,
    ]),
  ],
  controllers: [WebhooksController, UnsubscribeController, AdminMailController],
  providers: [
    MailInboxService,
    MailReplyService,
    MailCampaignService,
    { provide: INBOUND_SOURCE, useFactory: inboundSourceFactory },
    { provide: MAIL_FILES_DIR, useValue: path.join(process.cwd(), "mail-files") },
  ],
  exports: [MailInboxService],
})
export class MailInboxModule {}
