export interface Mailer {
  sendPasswordReset(to: string, link: string): Promise<void>;
}

export class LogMailer implements Mailer {
  constructor(private readonly nodeEnv: string) {}

  async sendPasswordReset(to: string, link: string): Promise<void> {
    if (this.nodeEnv === 'development') {
      console.log(`[mail] link de recuperação de senha: ${link}`);
      return;
    }

    const domain = to.split('@')[1] ?? '';
    console.log(`[mail] e-mail de recuperação enviado para ${domain}`);
  }
}
