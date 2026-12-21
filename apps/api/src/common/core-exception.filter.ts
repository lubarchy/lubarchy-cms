import { Catch, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { CoreError } from "@lubarchy/core";
import { z } from "@lubarchy/plugin-sdk";
import type { FastifyReply } from "fastify";

@Catch(CoreError, z.ZodError)
export class CoreExceptionFilter implements ExceptionFilter {
  catch(exception: CoreError | z.ZodError, host: ArgumentsHost) {
    const reply = host.switchToHttp().getResponse<FastifyReply>();

    if (exception instanceof CoreError) {
      reply.status(exception.statusCode).send({
        error: exception.code,
        message: exception.message,
        ...(exception.details !== undefined ? { details: exception.details } : {}),
      });
      return;
    }

    reply.status(400).send({
      error: "VALIDATION_ERROR",
      message: "Validation failed",
      details: exception.flatten(),
    });
  }
}
