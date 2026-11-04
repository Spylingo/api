import {
  Entity,
  JoinColumn,
  ManyToMany,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { TeamEntity } from "./team.entity";
import { UserEntity } from "./user.entity";
import { TypeUserEntity } from "./type-user.entity";
import { RoomEntity } from "./room.entity";

@Entity()
export class PlayerEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => TeamEntity, (team) => team.players)
  @JoinColumn()
  team: TeamEntity;

  @ManyToMany(() => UserEntity, (user) => user.id, { onDelete: "CASCADE" })
  @JoinColumn()
  user: UserEntity;

  @ManyToOne(() => RoomEntity, (room) => room.id)
  @JoinColumn()
  room: RoomEntity;

  @OneToOne(() => TypeUserEntity, (type_user) => type_user.id)
  @JoinColumn()
  typeUser: TypeUserEntity;
}
