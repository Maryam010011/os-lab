import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import { Request, Response } from "express";

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { requestId?: string }>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const payload =
      exception instanceof HttpException ? exception.getResponse() : null;

    const message =
      typeof payload === "string"
        ? payload
        : payload && typeof payload === "object" && "message" in payload
          ? (payload as { message: string | string[] }).message
          : exception instanceof Error
            ? exception.message
            : "Internal server error";

    res.status(status).json({
      statusCode: status,
      error: HttpStatus[status] || "Error",
      message,
      requestId: req.requestId || res.getHeader("X-Request-Id") || null,
      timestamp: new Date().toISOString(),
      path: req.path,
    });
  }
}
