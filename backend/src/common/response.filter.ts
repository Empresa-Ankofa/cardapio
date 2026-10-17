import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';

@Catch()
export class ResponseFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    const isOversizedUpload = typeof exception === 'object' && exception !== null && 'code' in exception && exception.code === 'LIMIT_FILE_SIZE';
    const status = exception instanceof HttpException ? exception.getStatus() : isOversizedUpload ? HttpStatus.PAYLOAD_TOO_LARGE : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : isOversizedUpload ? 'A imagem não pode exceder 5 MB.' : 'Erro interno do servidor.';
    const body = typeof raw === 'object' && raw !== null ? raw as { code?: string; message?: string | string[] } : undefined;
    const message = typeof raw === 'string' ? raw : body?.message;
    response.status(status).json({
      statusCode: status,
      code: status === 500 ? 'INTERNAL_ERROR' : body?.code ?? (isOversizedUpload ? 'FILE_TOO_LARGE' : `HTTP_${status}`),
      message: Array.isArray(message) ? message.join(', ') : message ?? 'Ocorreu um erro.',
    });
  }
}
