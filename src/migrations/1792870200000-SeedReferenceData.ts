import { MigrationInterface, QueryRunner } from "typeorm";

type Pair = [uk: string, en: string];

export const categories: { name: Pair; words: Pair[] }[] = [
  {
    name: ["тварини", "animals"],
    words: [
      ["собака", "dog"],
      ["кіт", "cat"],
      ["кінь", "horse"],
      ["корова", "cow"],
      ["свиня", "pig"],
      ["вівця", "sheep"],
      ["коза", "goat"],
      ["курка", "chicken"],
      ["качка", "duck"],
      ["гуска", "goose"],
      ["кролик", "rabbit"],
      ["миша", "mouse"],
      ["лисиця", "fox"],
      ["вовк", "wolf"],
      ["ведмідь", "bear"],
      ["заєць", "hare"],
      ["олень", "deer"],
      ["лев", "lion"],
      ["тигр", "tiger"],
      ["слон", "elephant"],
      ["жираф", "giraffe"],
      ["мавпа", "monkey"],
      ["зебра", "zebra"],
      ["крокодил", "crocodile"],
      ["змія", "snake"],
      ["жаба", "frog"],
      ["орел", "eagle"],
      ["сова", "owl"],
      ["дельфін", "dolphin"],
      ["акула", "shark"],
    ],
  },
  {
    name: ["їжа", "food"],
    words: [
      ["хліб", "bread"],
      ["молоко", "milk"],
      ["сир", "cheese"],
      ["масло", "butter"],
      ["яйце", "egg"],
      ["м'ясо", "meat"],
      ["риба", "fish"],
      ["рис", "rice"],
      ["суп", "soup"],
      ["борщ", "borscht"],
      ["салат", "salad"],
      ["піца", "pizza"],
      ["бургер", "burger"],
      ["тістечко", "pastry"],
      ["торт", "cake"],
      ["цукерка", "candy"],
      ["шоколад", "chocolate"],
      ["морозиво", "ice cream"],
      ["яблуко", "apple"],
      ["груша", "pear"],
      ["банан", "banana"],
      ["апельсин", "orange"],
      ["лимон", "lemon"],
      ["виноград", "grapes"],
      ["полуниця", "strawberry"],
      ["картопля", "potato"],
      ["морква", "carrot"],
      ["помідор", "tomato"],
      ["огірок", "cucumber"],
      ["цибуля", "onion"],
    ],
  },
];

export class SeedReferenceData1792870200000 implements MigrationInterface {
  name = "SeedReferenceData1792870200000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO "type_user_entity" ("type", "level") VALUES ('user', 1), ('admin', 10)`,
    );
    await queryRunner.query(
      `INSERT INTO "color_team_entity" ("color") VALUES ('red'), ('blue')`,
    );
    await queryRunner.query(
      `INSERT INTO "type_words_entity" ("type") VALUES ('answer'), ('skip'), ('remove')`,
    );
    await queryRunner.query(
      `INSERT INTO "room_status_entity" ("typeStatus") VALUES ('start'), ('play'), ('end')`,
    );
    await queryRunner.query(
      `INSERT INTO "count_word_entity" ("count") VALUES (20), (24), (28)`,
    );
    await queryRunner.query(
      `INSERT INTO "language_entity" ("language", "show", "lang") VALUES ('Українська', true, 'uk'), ('English', true, 'en')`,
    );

    const [uk] = await queryRunner.query(
      `SELECT id FROM "language_entity" WHERE "lang" = 'uk'`,
    );
    const [en] = await queryRunner.query(
      `SELECT id FROM "language_entity" WHERE "lang" = 'en'`,
    );

    const insertWord = async (isCategory: boolean, [ukText, enText]: Pair) => {
      const [{ id }] = await queryRunner.query(
        `INSERT INTO "words_entity" ("lang") VALUES ($1) RETURNING id`,
        [isCategory],
      );
      await queryRunner.query(
        `INSERT INTO "words_language_entity" ("language", "word", "text") VALUES ($1, $2, $3), ($4, $2, $5)`,
        [uk.id, id, ukText, en.id, enText],
      );
      return id as number;
    };

    for (const category of categories) {
      const categoryWordId = await insertWord(true, category.name);
      const [{ id: categoryId }] = await queryRunner.query(
        `INSERT INTO "category_word_entity" ("word") VALUES ($1) RETURNING id`,
        [categoryWordId],
      );
      for (const pair of category.words) {
        const wordId = await insertWord(false, pair);
        await queryRunner.query(
          `INSERT INTO "category_list_words_entity" ("category", "word") VALUES ($1, $2)`,
          [categoryId, wordId],
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of [
      "category_list_words_entity",
      "category_word_entity",
      "words_language_entity",
      "words_entity",
      "language_entity",
      "count_word_entity",
      "room_status_entity",
      "type_words_entity",
      "color_team_entity",
      "type_user_entity",
    ]) {
      await queryRunner.query(`TRUNCATE TABLE "${table}" RESTART IDENTITY CASCADE`);
    }
  }
}
