import { MigrationInterface, QueryRunner } from "typeorm";

export class InitSchema1792870169256 implements MigrationInterface {
    name = 'InitSchema1792870169256'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "language_entity" ("id" SERIAL NOT NULL, "language" character varying(32) NOT NULL, "show" boolean NOT NULL, "lang" character varying(3) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_2c1abacc8f0eff843045e4a8dd8" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "words_language_entity" ("id" SERIAL NOT NULL, "text" character varying(30) NOT NULL, "language" integer, "word" integer, CONSTRAINT "PK_02f407d9c6eb4b367a72333fc2b" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "words_entity" ("id" SERIAL NOT NULL, "lang" boolean NOT NULL, "identifier" character varying(50), "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9e465383152f5dc8239316ec1a1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "category_word_entity" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "word" integer, CONSTRAINT "PK_507c22374b8c129826fbb16af21" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "category_list_words_entity" ("id" SERIAL NOT NULL, "category" integer, "word" integer, CONSTRAINT "PK_14dbac1f36973dab97e4a4e6d7e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "color_team_entity" ("id" SERIAL NOT NULL, "color" character varying(7) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_b5ac6feb60d28665329c5aa2747" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "count_word_entity" ("id" SERIAL NOT NULL, "count" integer NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_e83342d16db9f8951abc939ac52" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "images_entity" ("id" SERIAL NOT NULL, "path" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_0af204a246849241bba22acbc29" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "type_user_entity" ("id" SERIAL NOT NULL, "type" character varying(30) NOT NULL, "level" integer NOT NULL DEFAULT '0', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_1baa03b4ee5f50dd60ac24fd625" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "room_status_entity" ("id" SERIAL NOT NULL, "typeStatus" character varying(10) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_6e561da527ffb5d008181111135" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "type_words_entity" ("id" SERIAL NOT NULL, "type" character varying(30) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_9ccb0fd9cc393a0b6547f6499ba" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "room_words_entity" ("id" SERIAL NOT NULL, "guessWord" boolean NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "words" integer, "team" integer, "room" integer, "typeWords" integer, CONSTRAINT "PK_9dabbe7337583f039b0af23e0dc" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "player_entity" ("id" SERIAL NOT NULL, "teamId" integer, "roomId" integer, "typeUserId" integer, CONSTRAINT "REL_ebbe7d232b9eb3fcd0053497ae" UNIQUE ("typeUserId"), CONSTRAINT "PK_db4a0b692e54fd8ee0247f40d0d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "team_entity" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "colorTeam" integer, "room" integer, CONSTRAINT "PK_729030db84428f430d098ee9f4d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "room_entity" ("id" SERIAL NOT NULL, "timeForBreak" integer NOT NULL, "timeForStart" integer NOT NULL, "timeForRound" integer NOT NULL, "timeForGuess" integer NOT NULL, "translationCard" boolean NOT NULL, "password" character varying(6), "closeRoom" boolean NOT NULL, "code" character varying(6) NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "creator" integer, "status" integer, "countWords" integer, "categoryWords" integer, "languageWords" integer, "translationWords" integer, CONSTRAINT "UQ_6b8f98e28363242c2ded36142b1" UNIQUE ("code"), CONSTRAINT "PK_fc9fe8e7b09bbbeea55ba770e1a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "friend_entity" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "user" integer, "friend" integer, CONSTRAINT "PK_3cf8c2088f60a62dbe2774b9f51" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "user_entity" ("id" SERIAL NOT NULL, "username" character varying(30) NOT NULL, "password" character varying(255) NOT NULL, "dateRecover" date NOT NULL, "color" character varying(7) NOT NULL, "status" character varying(50), "scores" integer NOT NULL DEFAULT '0', "wins" integer NOT NULL DEFAULT '0', "lose" integer NOT NULL DEFAULT '0', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "type" integer, "avatar" integer, CONSTRAINT "PK_b54f8ea623b17094db7667d8206" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "customers_entity" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "room" integer, "user" integer, CONSTRAINT "PK_6c47c0ed944790dd776a8180b2a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "request_friend_entity" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "user" integer, "requestUser" integer, CONSTRAINT "PK_ed3e00b93f1ce1b37fc82fde264" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "block_entity" ("id" SERIAL NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "user" integer, "block" integer, CONSTRAINT "PK_c3ddd57793960562837e8a402f1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "words_language_entity" ADD CONSTRAINT "FK_5e5113ae54a43be1783a9db7b85" FOREIGN KEY ("language") REFERENCES "language_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "words_language_entity" ADD CONSTRAINT "FK_5e416761368386e080be09ba830" FOREIGN KEY ("word") REFERENCES "words_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "category_word_entity" ADD CONSTRAINT "FK_14acdb8c9886b1ed9026522b4c4" FOREIGN KEY ("word") REFERENCES "words_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "category_list_words_entity" ADD CONSTRAINT "FK_846a96f1f74f619292c167bb5e0" FOREIGN KEY ("category") REFERENCES "category_word_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "category_list_words_entity" ADD CONSTRAINT "FK_b335f1e0e779504ef7faf8e9670" FOREIGN KEY ("word") REFERENCES "words_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" ADD CONSTRAINT "FK_a98143d3c0d6844682043736493" FOREIGN KEY ("words") REFERENCES "words_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" ADD CONSTRAINT "FK_e248302e3b7060424a949fc60a8" FOREIGN KEY ("team") REFERENCES "team_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" ADD CONSTRAINT "FK_b186bf46f91ed0546f7b47260aa" FOREIGN KEY ("room") REFERENCES "room_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" ADD CONSTRAINT "FK_487a693547ec5f58a66df9ccb45" FOREIGN KEY ("typeWords") REFERENCES "type_words_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "player_entity" ADD CONSTRAINT "FK_e7a672c0460093239a1743f91cb" FOREIGN KEY ("teamId") REFERENCES "team_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "player_entity" ADD CONSTRAINT "FK_d3683515b3ba576cd3c93932baf" FOREIGN KEY ("roomId") REFERENCES "room_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "player_entity" ADD CONSTRAINT "FK_ebbe7d232b9eb3fcd0053497ae3" FOREIGN KEY ("typeUserId") REFERENCES "type_user_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "team_entity" ADD CONSTRAINT "FK_9c62c3480d0f163b32d19c36306" FOREIGN KEY ("colorTeam") REFERENCES "color_team_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "team_entity" ADD CONSTRAINT "FK_2a18b33dc86019494dc33f40325" FOREIGN KEY ("room") REFERENCES "room_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_entity" ADD CONSTRAINT "FK_f2145e61acc484da990121183d6" FOREIGN KEY ("creator") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_entity" ADD CONSTRAINT "FK_ec4a795127c10052df98347e158" FOREIGN KEY ("status") REFERENCES "room_status_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_entity" ADD CONSTRAINT "FK_2b4f706c28f6b2eff9e2cfebe87" FOREIGN KEY ("countWords") REFERENCES "count_word_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_entity" ADD CONSTRAINT "FK_9d1c42f2e0e4bf7fea430220141" FOREIGN KEY ("categoryWords") REFERENCES "category_word_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_entity" ADD CONSTRAINT "FK_df53db296abdd761443695e346d" FOREIGN KEY ("languageWords") REFERENCES "language_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "room_entity" ADD CONSTRAINT "FK_6a1404b297566b30bebba947667" FOREIGN KEY ("translationWords") REFERENCES "language_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "friend_entity" ADD CONSTRAINT "FK_7ac54b2b274a1a2acefe41daf29" FOREIGN KEY ("user") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "friend_entity" ADD CONSTRAINT "FK_52b5f30e0cbef9e014b293c60ef" FOREIGN KEY ("friend") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "user_entity" ADD CONSTRAINT "FK_71f85f8dc20294b7ba1f244c87c" FOREIGN KEY ("type") REFERENCES "type_user_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "user_entity" ADD CONSTRAINT "FK_f2240aec55a6648058684583700" FOREIGN KEY ("avatar") REFERENCES "images_entity"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "customers_entity" ADD CONSTRAINT "FK_7aa8d968b6573f42d8276a6bfdf" FOREIGN KEY ("room") REFERENCES "room_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "customers_entity" ADD CONSTRAINT "FK_81311268c604a47951a6df5f92f" FOREIGN KEY ("user") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "request_friend_entity" ADD CONSTRAINT "FK_8a970564c64f0dcdb8d8d45eaab" FOREIGN KEY ("user") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "request_friend_entity" ADD CONSTRAINT "FK_0245c1afaf091b1cbdbba30d58e" FOREIGN KEY ("requestUser") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "block_entity" ADD CONSTRAINT "FK_00a7b6d8abc5359d904d2915bcc" FOREIGN KEY ("user") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "block_entity" ADD CONSTRAINT "FK_2194ff4e725cf3d6644390e3de5" FOREIGN KEY ("block") REFERENCES "user_entity"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "block_entity" DROP CONSTRAINT "FK_2194ff4e725cf3d6644390e3de5"`);
        await queryRunner.query(`ALTER TABLE "block_entity" DROP CONSTRAINT "FK_00a7b6d8abc5359d904d2915bcc"`);
        await queryRunner.query(`ALTER TABLE "request_friend_entity" DROP CONSTRAINT "FK_0245c1afaf091b1cbdbba30d58e"`);
        await queryRunner.query(`ALTER TABLE "request_friend_entity" DROP CONSTRAINT "FK_8a970564c64f0dcdb8d8d45eaab"`);
        await queryRunner.query(`ALTER TABLE "customers_entity" DROP CONSTRAINT "FK_81311268c604a47951a6df5f92f"`);
        await queryRunner.query(`ALTER TABLE "customers_entity" DROP CONSTRAINT "FK_7aa8d968b6573f42d8276a6bfdf"`);
        await queryRunner.query(`ALTER TABLE "user_entity" DROP CONSTRAINT "FK_f2240aec55a6648058684583700"`);
        await queryRunner.query(`ALTER TABLE "user_entity" DROP CONSTRAINT "FK_71f85f8dc20294b7ba1f244c87c"`);
        await queryRunner.query(`ALTER TABLE "friend_entity" DROP CONSTRAINT "FK_52b5f30e0cbef9e014b293c60ef"`);
        await queryRunner.query(`ALTER TABLE "friend_entity" DROP CONSTRAINT "FK_7ac54b2b274a1a2acefe41daf29"`);
        await queryRunner.query(`ALTER TABLE "room_entity" DROP CONSTRAINT "FK_6a1404b297566b30bebba947667"`);
        await queryRunner.query(`ALTER TABLE "room_entity" DROP CONSTRAINT "FK_df53db296abdd761443695e346d"`);
        await queryRunner.query(`ALTER TABLE "room_entity" DROP CONSTRAINT "FK_9d1c42f2e0e4bf7fea430220141"`);
        await queryRunner.query(`ALTER TABLE "room_entity" DROP CONSTRAINT "FK_2b4f706c28f6b2eff9e2cfebe87"`);
        await queryRunner.query(`ALTER TABLE "room_entity" DROP CONSTRAINT "FK_ec4a795127c10052df98347e158"`);
        await queryRunner.query(`ALTER TABLE "room_entity" DROP CONSTRAINT "FK_f2145e61acc484da990121183d6"`);
        await queryRunner.query(`ALTER TABLE "team_entity" DROP CONSTRAINT "FK_2a18b33dc86019494dc33f40325"`);
        await queryRunner.query(`ALTER TABLE "team_entity" DROP CONSTRAINT "FK_9c62c3480d0f163b32d19c36306"`);
        await queryRunner.query(`ALTER TABLE "player_entity" DROP CONSTRAINT "FK_ebbe7d232b9eb3fcd0053497ae3"`);
        await queryRunner.query(`ALTER TABLE "player_entity" DROP CONSTRAINT "FK_d3683515b3ba576cd3c93932baf"`);
        await queryRunner.query(`ALTER TABLE "player_entity" DROP CONSTRAINT "FK_e7a672c0460093239a1743f91cb"`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" DROP CONSTRAINT "FK_487a693547ec5f58a66df9ccb45"`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" DROP CONSTRAINT "FK_b186bf46f91ed0546f7b47260aa"`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" DROP CONSTRAINT "FK_e248302e3b7060424a949fc60a8"`);
        await queryRunner.query(`ALTER TABLE "room_words_entity" DROP CONSTRAINT "FK_a98143d3c0d6844682043736493"`);
        await queryRunner.query(`ALTER TABLE "category_list_words_entity" DROP CONSTRAINT "FK_b335f1e0e779504ef7faf8e9670"`);
        await queryRunner.query(`ALTER TABLE "category_list_words_entity" DROP CONSTRAINT "FK_846a96f1f74f619292c167bb5e0"`);
        await queryRunner.query(`ALTER TABLE "category_word_entity" DROP CONSTRAINT "FK_14acdb8c9886b1ed9026522b4c4"`);
        await queryRunner.query(`ALTER TABLE "words_language_entity" DROP CONSTRAINT "FK_5e416761368386e080be09ba830"`);
        await queryRunner.query(`ALTER TABLE "words_language_entity" DROP CONSTRAINT "FK_5e5113ae54a43be1783a9db7b85"`);
        await queryRunner.query(`DROP TABLE "block_entity"`);
        await queryRunner.query(`DROP TABLE "request_friend_entity"`);
        await queryRunner.query(`DROP TABLE "customers_entity"`);
        await queryRunner.query(`DROP TABLE "user_entity"`);
        await queryRunner.query(`DROP TABLE "friend_entity"`);
        await queryRunner.query(`DROP TABLE "room_entity"`);
        await queryRunner.query(`DROP TABLE "team_entity"`);
        await queryRunner.query(`DROP TABLE "player_entity"`);
        await queryRunner.query(`DROP TABLE "room_words_entity"`);
        await queryRunner.query(`DROP TABLE "type_words_entity"`);
        await queryRunner.query(`DROP TABLE "room_status_entity"`);
        await queryRunner.query(`DROP TABLE "type_user_entity"`);
        await queryRunner.query(`DROP TABLE "images_entity"`);
        await queryRunner.query(`DROP TABLE "count_word_entity"`);
        await queryRunner.query(`DROP TABLE "color_team_entity"`);
        await queryRunner.query(`DROP TABLE "category_list_words_entity"`);
        await queryRunner.query(`DROP TABLE "category_word_entity"`);
        await queryRunner.query(`DROP TABLE "words_entity"`);
        await queryRunner.query(`DROP TABLE "words_language_entity"`);
        await queryRunner.query(`DROP TABLE "language_entity"`);
    }

}
