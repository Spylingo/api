import { Injectable } from '@nestjs/common';

import { CreatePlayerDto, UpdatePlayerDto } from '@dto/player';
import { DefaultIdDto } from '@utils/class/defaultId.dto';

@Injectable()
export class PlayersService {
  create(createPlayerDto: CreatePlayerDto) {
    return 'This action adds a new player';
  }

  findAll() {
    return `This action returns all players`;
  }

  findOne(id: number) {
    return `This action returns a #${id} player`;
  }

  update(updatePlayerDto: UpdatePlayerDto) {
    return `This action updates a #${updatePlayerDto} player`;
  }

  remove({ id }: DefaultIdDto) {
    return `This action removes a #${id} player`;
  }
}
