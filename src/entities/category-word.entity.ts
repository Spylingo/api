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

  @CreateDateColumn({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;
}
