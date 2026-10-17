import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';

@Catch()
export class ResponseFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : 'Erro interno do servidor.';
    const body = typeof raw === 'object' && raw !== null ? raw as { code?: string; message?: string | string[] } : undefined;
    const message = typeof raw === 'string' ? raw : body?.message;
    response.status(status).json({
      statusCode: status,
      code: status === 500 ? 'INTERNAL_ERROR' : body?.code ?? `HTTP_${status}`,
      message: Array.isArray(message) ? message.join(', ') : message ?? 'Ocorreu um erro.',
    });
  }
}
