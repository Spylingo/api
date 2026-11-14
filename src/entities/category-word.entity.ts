import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { WordsEntity } from './words.entity';

@Entity()
export class CategoryWordEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => WordsEntity, (words) => words.id)
  @JoinColumn({ name: 'word' })
  word: number;

  @Column({ type: 'boolean', default: false })
  isAll: boolean;

  /** set for the hidden category made from an Academy word list; never shown in the room form */
  @Column({ type: 'integer', nullable: true })
  academyListId?: number | null;

  /** set for the hidden category made from a player's word set or a purchased pack; never shown in the room form */
  @Column({ type: 'integer', nullable: true })
  wordSetId?: number | null;

  @CreateDateColumn({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;
}
