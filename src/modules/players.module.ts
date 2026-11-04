import { Module } from '@nestjs/common';

import { PlayersController } from '@controllers';
import { PlayersService } from '@services';

@Module({
  controllers: [PlayersController],
  providers: [PlayersService],
})
export class PlayersModule {}
