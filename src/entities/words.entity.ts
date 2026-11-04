import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { WordsLanguageEntity } from './words-language.entity';
import { CategoryListWordsEntity } from './category-list-words.entity';

@Entity()
export class WordsEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'boolean' })
  lang: boolean;

  @Column({ type: 'varchar', length: 50, nullable: true })
  identifier?: string;

  @CreateDateColumn({ type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date;

  @OneToMany(() => WordsLanguageEntity, (word_lang) => word_lang.word, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'languages' })
  languages: WordsLanguageEntity[];

  @OneToMany(() => CategoryListWordsEntity, (cat_list) => cat_list.word, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'categories' })
  categories?: CategoryListWordsEntity[];
}
