import { Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

import { CategoryWordEntity } from './category-word.entity';
import { WordsEntity } from './words.entity';

@Entity()
export class CategoryListWordsEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(
    () => CategoryWordEntity,
    (category_entity) => category_entity.id,
    { cascade: true, eager: true, onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'category' })
  category: number;

  @ManyToOne(() => WordsEntity, (words_entity) => words_entity.id, {
    cascade: true,
    eager: true,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'word' })
  word: number;
}
