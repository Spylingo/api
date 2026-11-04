import { Controller } from '@nestjs/common';

import { CustomersService } from '@services';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}
}
