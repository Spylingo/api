import "reflect-metadata";
import { DataSource, DataSourceOptions } from "typeorm";
import * as Entities from "./entities";

export const dataSourceOptions: DataSourceOptions = {
  type: "postgres",
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT) || 5432,
  password: process.env.DB_PASSWORD || "root",
  username: process.env.DB_USER || "postgres",
  database: process.env.DB_NAME || "codenames",
  entities: [...Object.keys(Entities).map((keys) => Entities[keys])],
  migrations: [__dirname + "/migrations/*{.ts,.js}"],
  synchronize: false,
  logging: ["error", "warn", "migration"],
};

export default new DataSource(dataSourceOptions);
