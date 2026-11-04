import { Module } from '@nestjs/common';

import { CustomersController } from '@controllers';
import { CustomersService } from '@services';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
