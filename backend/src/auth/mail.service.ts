import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  async sendPasswordReset(to: string, resetUrl: string) {
    const host = this.config.get<string>('SMTP_HOST');
    const user = this.config.get<string>('SMTP_USER');
    const password = this.config.get<string>('SMTP_PASSWORD');
    const port = Number(this.config.get<string>('SMTP_PORT') ?? 465);
    const secure = (this.config.get<string>('SMTP_SECURE') ?? 'true').toLowerCase() === 'true';
    const from = this.config.get<string>('SMTP_FROM') ?? user;

    if (!host || !user || !password || !from) {
      throw new ServiceUnavailableException('O envio de email ainda não está configurado.');
    }

    const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass: password } });
    const safeUrl = resetUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    try {
      await transporter.sendMail({
        from: `Cardápio <${from}>`,
        to,
        subject: 'Redefinição da palavra-passe do Cardápio',
        text: `Recebemos um pedido para redefinir a tua palavra-passe. Abre este link nos próximos 20 minutos: ${resetUrl}\n\nSe não fizeste este pedido, ignora esta mensagem.`,
        html: `<p>Recebemos um pedido para redefinir a tua palavra-passe.</p><p><a href="${safeUrl}">Criar nova palavra-passe</a></p><p>Este link expira em 20 minutos e só pode ser utilizado uma vez.</p><p>Se não fizeste este pedido, ignora esta mensagem.</p>`,
      });
    } catch (error) {
      this.logger.error('Falha ao enviar email de redefinição.');
      throw error;
    } finally {
      transporter.close();
    }
  }
}
