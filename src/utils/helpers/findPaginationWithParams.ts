import { Repository } from "typeorm";
import { HttpException } from "@nestjs/common";

type TParams<SortBy> = {
  count?: number;
  page?: number;
  sortWay?: "ASC" | "DESC";
  sortBy?: SortBy;
  like?: string;
  likeBy?: string;
};

type TRelation = string | { select: string; join?: string; condition?: string };

type TOptions = {
  relations?: TRelation[];
  integerLike?: string[];
  dateLike?: string[];
  where?: { match: string; like: any };
};

export const findPaginationWithParams = async <Rep, SortBy>(
  repository: Repository<Rep>,
  params: TParams<SortBy>,
  options?: TOptions,
): Promise<{ list: Rep[]; pages: number }> => {
  try {
    const repo = repository.createQueryBuilder("R");

    if (options?.relations && options?.relations.length > 0) {
      options?.relations.forEach((relation) => {
        repo.leftJoinAndSelect(
          typeof relation === "string" ? `R.${relation}` : relation.join,
          typeof relation === "string" ? `R.${relation}` : relation.select,
          typeof relation === "string" ? undefined : relation?.condition,
        );
      });
    }

    if (params?.count) {
      repo.take(params.count);
    } else {
      repo.take(10);
    }

    if (params?.page) {
      repo.skip((params.page - 1) * (params.count ? params.count : 10));
    } else {
      repo.skip(0);
    }

    if (params?.sortWay) {
      repo.orderBy(
        params?.sortBy ? `${params?.sortBy}` : "R.id",
        params.sortWay,
      );
    } else {
      repo.orderBy(params?.sortBy ? `${params?.sortBy}` : `R.id`, "ASC");
    }

    if (params?.like && params?.likeBy) {
      if (options?.integerLike?.includes(params?.likeBy)) {
        if (!isNaN(+params.like)) {
          repo.where(`${params?.likeBy} = :like`, {
            like: params.like,
          });
        }
      } else if (options?.dateLike?.includes(params?.likeBy)) {
        const date = new Date(params.like);
        if (date instanceof Date) {
          repo.where(`${params?.likeBy} BETWEEN :dateFrom AND :dateTo`, {
            dateFrom: date,
            dateTo: new Date(
              date.getFullYear(),
              date.getMonth(),
              date.getDate() + 1,
            ),
          });
        }
      } else {
        repo.where(`${params?.likeBy} LIKE :like`, {
          like: `%${params.like}%`,
        });
      }
    }

    if (options.where) {
      repo.andWhere(options.where.match, options.where.like);
    }

    return {
      list: await repo.getMany(),
      pages: Math.ceil((await repo.getCount()) / (params.count ?? 10)),
    };
  } catch (e) {
    console.error("Error: ", e);
    throw new HttpException(e.response, e.status);
  }
};
