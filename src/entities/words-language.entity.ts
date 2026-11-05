import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { LanguageEntity } from './language.entity';
import { WordsEntity } from './words.entity';

@Entity()
export class WordsLanguageEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => LanguageEntity, (language) => language.id, {
    cascade: true,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'language' })
  language: number;

  @ManyToOne(() => WordsEntity, (words) => words.id, {
    cascade: true,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'word' })
  word: number;

  @Column({ type: 'varchar', length: 255, nullable: false })
  text: string;
}
