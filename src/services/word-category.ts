import { HttpException, HttpStatus } from "@nestjs/common";
import { EntityManager } from "typeorm";

export interface MaterializeSource {
  /** column of `category_word_entity` that marks the hidden category and links it to its source */
  column: "academyListId" | "wordSetId";
  id: number;
  /** prefix of the `identifier` of the created words, unique per source */
  prefix: string;
  name: string;
  language: string;
  translation: string;
  words: { w: string; t: string }[];
}

/**
 * Turns a list of words into a hidden category, so the game deals cards from it like from any other.
 * Running it again replaces the old copy, so edits count. Returns the category id and the two language ids.
 */
export const materializeCategory = async (m: EntityManager, src: MaterializeSource) => {
  const codes = [...new Set([src.language, src.translation])];
  const langs: { id: number; lang: string }[] = await m.query(`SELECT id, lang FROM language_entity WHERE lang = ANY($1)`, [codes]);
  const idOf = (code: string) => langs.find((l) => l.lang === code)?.id;
  const wordLang = idOf(src.language);
  const transLang = idOf(src.translation);
  if (!wordLang || !transLang) {
    throw new HttpException({ message: "LANGUAGE_UNAVAILABLE", code: "LANGUAGE_UNAVAILABLE" }, HttpStatus.UNPROCESSABLE_ENTITY);
  }

  // the category row points at its name word, so it goes first; entries cascade
  await m.query(`DELETE FROM category_word_entity WHERE "${src.column}" = $1`, [src.id]);
  await m.query(`DELETE FROM words_entity WHERE identifier LIKE $1`, [`${src.prefix}%`]);

  const [{ id: nameWord }] = await m.query(`INSERT INTO words_entity (lang, identifier) VALUES (true, $1) RETURNING id`, [`${src.prefix}name`]);
  for (const lang of new Set([wordLang, transLang])) {
    await m.query(`INSERT INTO words_language_entity ("language", "word", "text") VALUES ($1, $2, $3)`, [lang, nameWord, src.name]);
  }
  const [{ id: category }] = await m.query(
    `INSERT INTO category_word_entity ("word", "isAll", "${src.column}") VALUES ($1, false, $2) RETURNING id`,
    [nameWord, src.id],
  );

  for (let i = 0; i < src.words.length; i++) {
    const row = src.words[i];
    const [{ id: word }] = await m.query(`INSERT INTO words_entity (lang, identifier) VALUES (false, $1) RETURNING id`, [`${src.prefix}${i}`]);
    await m.query(`INSERT INTO words_language_entity ("language", "word", "text") VALUES ($1, $2, $3)`, [wordLang, word, row.w]);
    if (transLang !== wordLang) {
      await m.query(`INSERT INTO words_language_entity ("language", "word", "text") VALUES ($1, $2, $3)`, [transLang, word, row.t]);
    }
    await m.query(`INSERT INTO category_list_words_entity ("category", "word") VALUES ($1, $2)`, [category, word]);
  }
  return { category: Number(category), wordLang: Number(wordLang), transLang: Number(transLang) };
};
