import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
} from "@nestjs/common";

import { resolveErrorLang, translateError } from "./translateError";

@Catch(HttpException)
export class ValidationFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();
    const lang = resolveErrorLang(ctx.getRequest()?.headers?.["accept-language"]);
    const send = (statusCode: number, message: string) =>
      response
        .status(statusCode)
        .json({ statusCode, message: translateError(message, lang) });

    try {
      if (exception instanceof HttpException) {
        const validationErrors = exception.getResponse()["message"];

        if (Array.isArray(validationErrors) && validationErrors.length !== 0) {
          return send(400, validationErrors.join(". "));
        }

        const res = exception.getResponse() as any;
        // errors with a machine-readable `code` (admin sign-in: LOCKED, NO_ACCESS, …) keep their details
        if (typeof res?.code === "string" && typeof res?.message === "string") {
          return response.status(exception.getStatus()).json({
            ...res,
            statusCode: exception.getStatus(),
            message: translateError(res.message, lang),
          });
        }
        // extra payload for the client (e.g. free usernames on a 409)
        if (Array.isArray(res?.suggestions) && typeof res?.message === "string") {
          return response.status(exception.getStatus()).json({
            statusCode: exception.getStatus(),
            message: translateError(res.message, lang),
            suggestions: res.suggestions,
          });
        }
        if (Object.keys(res).includes("error")) {
          return send(exception.getStatus(), res?.message);
        }
        return send(
          exception.getStatus(),
          typeof res === "string" ? res : "Internal server error",
        );
      }

      return send(500, "Internal server error");
    } catch (e) {
      return send(500, "Internal server error");
    }
  }
}
