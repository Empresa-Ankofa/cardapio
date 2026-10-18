import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  async sendRegistrationCode(to: string, companyName: string, code: string) {
    const host = this.config.get<string>('SMTP_HOST');
    const user = this.config.get<string>('SMTP_USER');
    const password = this.config.get<string>('SMTP_PASSWORD');
    const port = Number(this.config.get<string>('SMTP_PORT') ?? 465);
    const secure = (this.config.get<string>('SMTP_SECURE') ?? 'true').toLowerCase() === 'true';
    const from = this.config.get<string>('SMTP_FROM') ?? user;
    if (!host || !user || !password || !from) throw new ServiceUnavailableException('O envio de email ainda não está configurado.');

    const safeName = companyName.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
    const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass: password } });
    try {
      await transporter.sendMail({
        from: `Cardápio <${from}>`,
        to,
        subject: 'Confirma o teu email para criar a conta Cardápio',
        text: `Olá, ${companyName}. O teu código de confirmação é ${code}. É válido por 15 minutos. Se não pediste este código, ignora este email.`,
        html: `<!doctype html><html lang="pt"><body style="margin:0;background:#f3f5ef;font-family:Arial,sans-serif;color:#203a2a"><div style="max-width:560px;margin:32px auto;padding:0 16px"><div style="background:#fffefa;border:1px solid #e1e7dc;border-radius:10px;overflow:hidden"><div style="height:6px;background:#23734b"></div><div style="padding:32px"><div style="font-size:13px;font-weight:bold;color:#23734b;letter-spacing:2px">CARDÁPIO</div><h1 style="margin:24px 0 8px;font-family:Georgia,serif;font-size:28px;font-weight:normal;color:#203a2a">Confirma o teu email</h1><p style="font-size:15px;line-height:1.6;color:#627067">Olá, ${safeName}. Usa este código para concluir a criação da tua conta.</p><div style="margin:26px 0;padding:18px;border:1px solid #dce6d9;border-radius:8px;background:#f5f8f1;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;color:#174a31">${code}</div><p style="font-size:13px;line-height:1.6;color:#758077">O código expira em <strong>15 minutos</strong> e só pode ser utilizado uma vez.</p><p style="margin:24px 0 0;font-size:12px;color:#899289">Se não pediste este código, podes ignorar este email.</p></div></div><p style="text-align:center;font-size:11px;color:#899289">Cardápio · Menus digitais para a tua empresa</p></div></body></html>`,
      });
    } catch (error) {
      this.logger.error('Falha ao enviar email de confirmação.');
      throw error;
    } finally { transporter.close(); }
  }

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
        html: `<!doctype html><html lang="pt"><body style="margin:0;background:#f3f5ef;font-family:Arial,sans-serif;color:#203a2a"><div style="max-width:560px;margin:32px auto;padding:0 16px"><div style="background:#fffefa;border:1px solid #e1e7dc;border-radius:10px;overflow:hidden"><div style="height:6px;background:#23734b"></div><div style="padding:32px"><div style="font-size:13px;font-weight:bold;color:#23734b;letter-spacing:2px">CARDÁPIO</div><h1 style="margin:24px 0 8px;font-family:Georgia,serif;font-size:28px;font-weight:normal;color:#203a2a">Redefine a tua palavra-passe</h1><p style="font-size:15px;line-height:1.6;color:#627067">Recebemos um pedido para criar uma nova palavra-passe para a tua conta.</p><p style="margin:25px 0;text-align:center"><a href="${safeUrl}" style="display:inline-block;padding:13px 22px;border-radius:6px;background:#23734b;color:#fffefa;text-decoration:none;font-weight:bold">Criar nova palavra-passe</a></p><p style="font-size:13px;line-height:1.6;color:#758077">O link expira em <strong>20 minutos</strong> e só pode ser utilizado uma vez.</p><p style="margin:24px 0 0;font-size:12px;color:#899289">Se não pediste esta alteração, ignora este email.</p></div></div><p style="text-align:center;font-size:11px;color:#899289">Cardápio · Menus digitais para a tua empresa</p></div></body></html>`,
      });
    } catch (error) {
      this.logger.error('Falha ao enviar email de redefinição.');
      throw error;
    } finally {
      transporter.close();
    }
  }
}
